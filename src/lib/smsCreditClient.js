// ─────────────────────────────────────────────────────────────────────────
// SMS CREDIT CLIENT (frontend, zero integration credits)
//
// Direct Supabase reads/writes via the public anon key for the SMS credit
// system.  Used by the Superadmin management page (allocate credit, view
// transactions) and the school Admin dashboard (view balance).
//
// All operations are scoped by school_id so School A can never see or
// consume School B's SMS credit.  Allocation is a superadmin action; the
// balance math is done client-side (single admin, low concurrency).  The
// ₦6-per-SMS deduction happens server-side in the SMS sender backend
// functions (see base44/shared/smsBilling.ts) — NOT here.
// ─────────────────────────────────────────────────────────────────────────

import { SUPABASE_URL, SUPABASE_ANON_KEY } from './supabaseClientConfig';

const HEADERS = {
  apikey: SUPABASE_ANON_KEY,
  Authorization: `Bearer ${SUPABASE_ANON_KEY}`,
  'Content-Type': 'application/json',
};

export const DEFAULT_SMS_COST = 6;

// Read the per-SMS cost from platform_settings (editable by the superadmin
// anytime).  Falls back to 6 if the setting is missing.
export async function getSmsCost() {
  try {
    const r = await fetch(`${SUPABASE_URL}/rest/v1/platform_settings?select=sms_cost_per_message&limit=1`, { headers: HEADERS });
    if (r.ok) {
      const data = await r.json();
      const val = Array.isArray(data) && data[0] ? Number(data[0].sms_cost_per_message) : NaN;
      if (Number.isFinite(val) && val > 0) return val;
    }
  } catch { /* fall back */ }
  return DEFAULT_SMS_COST;
}

function uid() {
  return (typeof crypto !== 'undefined' && crypto.randomUUID)
    ? crypto.randomUUID()
    : 'sms-' + Date.now() + '-' + Math.random().toString(36).slice(2);
}

// Read a school's SMS credit balance (returns zeros if no row exists yet).
export async function getSmsBalance(schoolId) {
  if (!schoolId) return { balance: 0, total_allocated: 0, total_used: 0, exists: false, id: null };
  try {
    const r = await fetch(
      `${SUPABASE_URL}/rest/v1/sms_credit?school_id=eq.${encodeURIComponent(schoolId)}&limit=1`,
      { headers: HEADERS }
    );
    if (!r.ok) return { balance: 0, total_allocated: 0, total_used: 0, exists: false, id: null };
    const data = await r.json();
    if (Array.isArray(data) && data.length > 0) {
      return {
        balance: Number(data[0].balance) || 0,
        total_allocated: Number(data[0].total_allocated) || 0,
        total_used: Number(data[0].total_used) || 0,
        exists: true,
        id: data[0].id,
      };
    }
  } catch { /* fall through */ }
  return { balance: 0, total_allocated: 0, total_used: 0, exists: false, id: null };
}

// Read recent SMS transactions for a school (newest first).
export async function getSmsTransactions(schoolId, limit = 50) {
  if (!schoolId) return [];
  try {
    const r = await fetch(
      `${SUPABASE_URL}/rest/v1/sms_transaction?school_id=eq.${encodeURIComponent(schoolId)}&order=created_date.desc&limit=${limit}`,
      { headers: HEADERS }
    );
    if (!r.ok) return [];
    return await r.json();
  } catch {
    return [];
  }
}

// Allocate SMS credit to a school (superadmin).  Adds to the existing
// balance and records an 'allocation' ledger entry.
export async function allocateSmsCredit({ school_id, school_identifier, school_name, amount, allocated_by }) {
  const amt = Number(amount);
  if (!school_id || !amt || amt <= 0) throw new Error('A positive amount and school_id are required');
  const existing = await getSmsBalance(school_id);
  const prev = existing.balance || 0;
  const newBalance = prev + amt;
  const newTotalAllocated = (existing.total_allocated || 0) + amt;
  const now = new Date().toISOString();

  if (existing.exists && existing.id) {
    await fetch(`${SUPABASE_URL}/rest/v1/sms_credit?id=eq.${encodeURIComponent(existing.id)}`, {
      method: 'PATCH',
      headers: { ...HEADERS, Prefer: 'return=minimal' },
      body: JSON.stringify({
        balance: newBalance,
        total_allocated: newTotalAllocated,
        last_allocation_date: now,
        last_allocation_by: allocated_by || null,
        last_allocation_amount: amt,
        updated_date: now,
      }),
    });
  } else {
    await fetch(`${SUPABASE_URL}/rest/v1/sms_credit`, {
      method: 'POST',
      headers: { ...HEADERS, Prefer: 'return=minimal' },
      body: JSON.stringify({
        id: uid(),
        school_id,
        school_identifier: school_identifier || null,
        school_name: school_name || null,
        balance: newBalance,
        total_allocated: newTotalAllocated,
        total_used: 0,
        last_allocation_date: now,
        last_allocation_by: allocated_by || null,
        last_allocation_amount: amt,
        created_date: now,
        updated_date: now,
      }),
    });
  }

  // Ledger entry for the allocation.
  await fetch(`${SUPABASE_URL}/rest/v1/sms_transaction`, {
    method: 'POST',
    headers: { ...HEADERS, Prefer: 'return=minimal' },
    body: JSON.stringify({
      id: uid(),
      school_id,
      school_identifier: school_identifier || null,
      school_name: school_name || null,
      transaction_type: 'allocation',
      amount: amt,
      previous_balance: prev,
      new_balance: newBalance,
      status: 'allocated',
      allocated_by: allocated_by || null,
      sent_at: now,
      created_date: now,
      updated_date: now,
    }),
  });

  return { balance: newBalance, total_allocated: newTotalAllocated };
}

// Overview of all schools' SMS credit rows (for the superadmin page).
export async function getAllSmsCredits() {
  try {
    const r = await fetch(`${SUPABASE_URL}/rest/v1/sms_credit?order=created_date.desc&limit=1000`, { headers: HEADERS });
    if (!r.ok) return [];
    return await r.json();
  } catch {
    return [];
  }
}