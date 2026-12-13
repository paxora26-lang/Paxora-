import { secrets } from "base44:runtime";

// ─────────────────────────────────────────────────────────────────────────
// SMS BILLING — shared backend module for the SMS credit system.
//
// The cost per SMS is NOT hardcoded — it is read from the platform_settings
// table (sms_cost_per_message, editable by the superadmin anytime) and
// cached for 60 seconds.  Falls back to DEFAULT_SMS_COST (6) if the setting
// is missing or unreadable.
//
// This module is the single source of truth for balance checks and
// deductions.  It operates directly on the Supabase `sms_credit` and
// `sms_transaction` tables with the service role (bypasses RLS), so it
// works regardless of Base44 integration-credit availability.
//
// Used by the SMS sender backend functions (httpSmsSender, termiiSender):
//   - hasSmsBalance(schoolId)            → pre-check before sending
//   - deductSmsCredit(schoolId, details) → atomic deduction on success
//
// School isolation: every query is filtered by school_id, so School A can
// never consume School B's SMS credit.
// ─────────────────────────────────────────────────────────────────────────

export const DEFAULT_SMS_COST = 6;

let _cachedCost: number | null = null;
let _cachedAt = 0;

function baseUrl(): string {
  return (secrets.get("SUPABASE_URL") || "").replace(/\/rest\/v1\/?$/, "");
}

function headers(): Record<string, string> {
  const key = secrets.get("SUPABASE_SERVICE_ROLE_KEY") || "";
  return {
    apikey: key,
    Authorization: `Bearer ${key}`,
    "Content-Type": "application/json",
  };
}

// Read the per-SMS cost from platform_settings (cached for 60s so a batch
// of sends doesn't hit the table once per message).  The superadmin can
// change this anytime; the new value applies on the next sender run.
export async function getSmsCost(): Promise<number> {
  const now = Date.now();
  if (_cachedCost !== null && now - _cachedAt < 60000) return _cachedCost;
  try {
    const resp = await fetch(
      `${baseUrl()}/rest/v1/platform_settings?select=sms_cost_per_message&limit=1`,
      { headers: headers() }
    );
    if (resp.ok) {
      const data = await resp.json();
      const val = Array.isArray(data) && data[0] ? Number(data[0].sms_cost_per_message) : NaN;
      if (Number.isFinite(val) && val > 0) {
        _cachedCost = val;
        _cachedAt = now;
        return val;
      }
    }
  } catch {
    /* fall back to default */
  }
  return DEFAULT_SMS_COST;
}

// Read the school's SMS credit row (or null).
export async function getSmsCredit(schoolId: string): Promise<any | null> {
  if (!schoolId) return null;
  try {
    const resp = await fetch(
      `${baseUrl()}/rest/v1/sms_credit?school_id=eq.${encodeURIComponent(schoolId)}&limit=1`,
      { headers: headers() }
    );
    if (!resp.ok) return null;
    const data = await resp.json();
    return Array.isArray(data) && data.length > 0 ? data[0] : null;
  } catch {
    return null;
  }
}

// Create a zero-balance credit row for a school if one doesn't exist yet.
export async function ensureSmsCredit(
  schoolId: string,
  schoolIdentifier?: string,
  schoolName?: string
): Promise<any> {
  const existing = await getSmsCredit(schoolId);
  if (existing) return existing;
  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  const row = {
    id,
    school_id: schoolId,
    school_identifier: schoolIdentifier || null,
    school_name: schoolName || null,
    balance: 0,
    total_allocated: 0,
    total_used: 0,
    created_date: now,
    updated_date: now,
  };
  await fetch(`${baseUrl()}/rest/v1/sms_credit`, {
    method: "POST",
    headers: { ...headers(), Prefer: "return=minimal,resolution=ignore-duplicates" },
    body: JSON.stringify(row),
  });
  return row;
}

// Pre-check: does the school have at least one SMS credit available?
export async function hasSmsBalance(
  schoolId: string
): Promise<{ ok: boolean; balance: number; cost: number }> {
  const cost = await getSmsCost();
  const credit = await getSmsCredit(schoolId);
  const balance = credit ? Number(credit.balance) || 0 : 0;
  return { ok: balance >= cost, balance, cost };
}

// Atomic deduction + ledger entry.  Only call AFTER a message is
// successfully sent.  Uses optimistic locking (balance=eq.<old>) so a
// concurrent deduction can't over-spend; retries once on contention.
export async function deductSmsCredit(
  schoolId: string,
  details: {
    schoolIdentifier?: string;
    schoolName?: string;
    agentId?: string;
    agentName?: string;
    recipient?: string;
    recipientName?: string;
    recipientRole?: string;
    messageType?: string;
    subject?: string;
    body?: string;
    relatedJobId?: string;
  }
): Promise<{ success: boolean; remainingBalance?: number; error?: string }> {
  const cost = await getSmsCost();
  let credit = await getSmsCredit(schoolId);
  if (!credit) {
    credit = await ensureSmsCredit(schoolId, details.schoolIdentifier, details.schoolName);
  }
  let prevBalance = Number(credit.balance) || 0;
  let totalUsed = Number(credit.total_used) || 0;

  if (prevBalance < cost) {
    return { success: false, error: "insufficient_balance", remainingBalance: prevBalance };
  }

  for (let attempt = 0; attempt < 2; attempt++) {
    const newBalance = prevBalance - cost;
    const filter = `school_id=eq.${encodeURIComponent(schoolId)}&balance=eq.${prevBalance}`;
    const resp = await fetch(`${baseUrl()}/rest/v1/sms_credit?${filter}`, {
      method: "PATCH",
      headers: { ...headers(), Prefer: "return=representation" },
      body: JSON.stringify({
        balance: newBalance,
        total_used: totalUsed + cost,
        updated_date: new Date().toISOString(),
      }),
    });
    if (!resp.ok) {
      return { success: false, error: `deduct_failed_${resp.status}`, remainingBalance: prevBalance };
    }
    const updated = await resp.json();
    if (Array.isArray(updated) && updated.length > 0) {
      const remaining = Number(updated[0].balance);
      const txnId = crypto.randomUUID();
      const now = new Date().toISOString();
      await fetch(`${baseUrl()}/rest/v1/sms_transaction`, {
        method: "POST",
        headers: { ...headers(), Prefer: "return=minimal" },
        body: JSON.stringify({
          id: txnId,
          school_id: schoolId,
          school_identifier: details.schoolIdentifier || credit.school_identifier || null,
          school_name: details.schoolName || credit.school_name || null,
          transaction_type: "usage",
          agent_id: details.agentId || null,
          agent_name: details.agentName || "SuperAgent",
          recipient: details.recipient || null,
          recipient_name: details.recipientName || null,
          recipient_role: details.recipientRole || null,
          message_type: details.messageType || null,
          subject: details.subject || null,
          body: details.body || null,
          amount: cost,
          previous_balance: prevBalance,
          new_balance: remaining,
          status: "delivered",
          related_job_id: details.relatedJobId || null,
          sent_at: now,
          created_date: now,
          updated_date: now,
        }),
      });
      return { success: true, remainingBalance: remaining };
    }
    // Contention — re-read and retry once.
    credit = await getSmsCredit(schoolId);
    if (!credit) return { success: false, error: "credit_row_missing" };
    prevBalance = Number(credit.balance) || 0;
    totalUsed = Number(credit.total_used) || 0;
    if (prevBalance < cost) {
      return { success: false, error: "insufficient_balance", remainingBalance: prevBalance };
    }
  }
  return { success: false, error: "deduct_contention", remainingBalance: prevBalance };
}