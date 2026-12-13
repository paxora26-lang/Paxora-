// ─────────────────────────────────────────────────────────────────────────
// CLIENT-SIDE SUPABASE WRITER (ZERO INTEGRATION CREDITS)
//
// Writes entity data directly to Supabase via the PostgREST REST API using
// the public anon key. Bypasses Base44 RLS — works on the PUBLISHED URL
// where anonymous users can't stamp school_id on Base44 writes.
//
// All writes generate client-side IDs and timestamps so the returned
// record matches what Base44 would return. The data proxy uses these
// functions as the primary write path; Base44 is fire-and-forget backup.
// ─────────────────────────────────────────────────────────────────────────

import { SUPABASE_URL } from './supabaseClientConfig';
import { getAuthHeaders } from './supabaseClient';
import { buildSelectParam } from './supabaseQueryHelpers';

const ENTITY_TABLE_MAP = {
  School: 'school', PlatformAdmin: 'platform_admin', PlatformSettings: 'platform_settings',
  PlatformActivityLog: 'platform_activity_log', SchoolSettings: 'school_settings',
  SchoolUser: 'school_user', SchoolAIConfig: 'school_ai_config', SchoolAIStatus: 'school_ai_status',
  Branch: 'branch', Department: 'department', Class: 'classes', Subject: 'subject',
  Session: 'sessions', Student: 'student', StaffMember: 'staff_member', Parent: 'parent',
  Attendance: 'attendance', Score: 'score', Payment: 'payment', CbtExam: 'cbt_exam',
  CbtSubmission: 'cbt_submission', LibraryBook: 'library_book', IssuedBook: 'issued_book',
  Inventory: 'inventory', CoachChat: 'coach_chat', ZoomLink: 'zoom_link', DutyRoster: 'duty_roster',
  Message: 'message', StaffNotification: 'staff_notification', ParentNotification: 'parent_notification',
  BonusRequest: 'bonus_request', TeacherBankDetail: 'teacher_bank_detail',
  PaymentHistory: 'payment_history', RewardConfig: 'reward_config',
  PerformanceActivity: 'performance_activity', PointLog: 'point_log',
  AdminActionLog: 'admin_action_log', SystemAuditLog: 'system_audit_log',
  SystemLog: 'system_log', ImportExportLog: 'import_export_log',
  SubscriptionAuditLog: 'subscription_audit_log', LoginLog: 'login_log',
  QBox: 'q_box', ENote: 'e_note', EScheme: 'e_scheme', CardTemplate: 'card_template',
  AILog: 'ai_log', AIJob: 'ai_job', NotificationJob: 'notification_job',
  LoginCredential: 'login_credential', LoginIndex: 'login_index',
  SmsCredit: 'sms_credit', SmsTransaction: 'sms_transaction',
  SchoolEmailSettings: 'school_email_settings',
  AIConversation: 'ai_conversation', AIMessage: 'ai_message', AIPendingAction: 'ai_pending_action',
};

const BASE44_ONLY_FIELDS = new Set(['is_sample']);
const SYSTEM_FIELDS = new Set(['id', 'created_date', 'updated_date', 'created_by_id']);

function transformRecord(record) {
  const out = {};
  for (const [key, value] of Object.entries(record)) {
    if (value === undefined) continue;
    if (BASE44_ONLY_FIELDS.has(key)) continue;
    if (value === '') { out[key] = null; continue; }
    if (value instanceof Date) {
      out[key] = value.toISOString();
    } else {
      out[key] = value;
    }
  }
  return out;
}

async function getWriteHeaders(extra = {}) {
  return await getAuthHeaders({ 'Content-Type': 'application/json', ...extra });
}

function fetchWithTimeout(url, options, ms = 10000) {
  return Promise.race([
    fetch(url, options),
    new Promise((_, reject) => setTimeout(() => reject(new Error('write_timeout')), ms)),
  ]);
}

function genId() {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) return crypto.randomUUID();
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => {
    const r = Math.random() * 16 | 0;
    const v = c === 'x' ? r : (r & 0x3 | 0x8);
    return v.toString(16);
  });
}

function buildPostgrestFilter(filter) {
  if (!filter || typeof filter !== 'object') return '';
  const parts = [];
  for (const [key, value] of Object.entries(filter)) {
    if (value === undefined || value === null) continue;
    if (typeof value === 'object' && !Array.isArray(value)) {
      if (value.$in && Array.isArray(value.$in)) {
        const vals = value.$in.map(v => encodeURIComponent(String(v))).join(',');
        parts.push(`${key}=in.(${vals})`);
      }
      continue;
    }
    parts.push(`${key}=eq.${encodeURIComponent(String(value))}`);
  }
  return parts.length ? `?${parts.join('&')}` : '';
}

/**
 * Create a single record in Supabase. Generates id/timestamps client-side.
 * Returns the full record (matching Base44's create return shape).
 */
export async function supabaseCreate(entityName, data, session) {
  const table = ENTITY_TABLE_MAP[entityName];
  if (!table) throw new Error(`Unknown entity: ${entityName}`);

  const now = new Date().toISOString();
  const record = {
    id: genId(),
    created_date: now,
    updated_date: now,
    created_by_id: session?.user_id || session?.id || null,
    ...data,
  };

  const selectParam = buildSelectParam(null, entityName);
  const url = `${SUPABASE_URL}/rest/v1/${table}${selectParam ? `?${selectParam}` : ''}`;

  const resp = await fetchWithTimeout(url, {
    method: 'POST',
    headers: await getWriteHeaders({ Prefer: 'return=representation,resolution=ignore-duplicates' }),
    body: JSON.stringify(transformRecord(record)),
  });

  if (!resp.ok) {
    const errText = await resp.text().catch(() => '');
    throw new Error(`Supabase create failed (${resp.status}): ${errText.substring(0, 200)}`);
  }

  const result = await resp.json();
  // PostgREST returns an array with return=representation; empty array on ignore-duplicates indicates conflict
  if (Array.isArray(result)) {
    if (result.length === 0) {
      throw new Error(`A matching record already exists in ${entityName}`);
    }
    return result[0];
  }
  return result || record;
}

/**
 * Update a single record by id in Supabase.
 * Returns the updated record.
 */
export async function supabaseUpdate(entityName, id, updates) {
  const table = ENTITY_TABLE_MAP[entityName];
  if (!table) throw new Error(`Unknown entity: ${entityName}`);
  if (!id) throw new Error('Update requires an id');

  const record = {
    ...updates,
    updated_date: new Date().toISOString(),
  };

  const selectParam = buildSelectParam(null, entityName);
  const qs = [`id=eq.${encodeURIComponent(id)}`, ...(selectParam ? [selectParam] : [])].join('&');

  const resp = await fetchWithTimeout(
    `${SUPABASE_URL}/rest/v1/${table}?${qs}`,
    {
      method: 'PATCH',
      headers: await getWriteHeaders({ Prefer: 'return=representation' }),
      body: JSON.stringify(transformRecord(record)),
    }
  );

  if (!resp.ok) {
    const errText = await resp.text().catch(() => '');
    throw new Error(`Supabase update failed (${resp.status}): ${errText.substring(0, 200)}`);
  }

  const result = await resp.json();
  if (Array.isArray(result)) {
    return result[0] || { id, ...record };
  }
  return result || { id, ...record };
}

/**
 * Delete a single record by id from Supabase.
 */
export async function supabaseDelete(entityName, id) {
  const table = ENTITY_TABLE_MAP[entityName];
  if (!table) throw new Error(`Unknown entity: ${entityName}`);
  if (!id) throw new Error('Delete requires an id');

  const resp = await fetchWithTimeout(
    `${SUPABASE_URL}/rest/v1/${table}?id=eq.${encodeURIComponent(id)}`,
    { method: 'DELETE', headers: await getWriteHeaders() }
  );

  if (!resp.ok) {
    const errText = await resp.text().catch(() => '');
    throw new Error(`Supabase delete failed (${resp.status}): ${errText.substring(0, 200)}`);
  }
  return { id };
}

/**
 * Bulk create records in Supabase. Generates id/timestamps for each.
 * Returns the created records.
 */
export async function supabaseBulkCreate(entityName, records, session) {
  const table = ENTITY_TABLE_MAP[entityName];
  if (!table) throw new Error(`Unknown entity: ${entityName}`);
  if (!Array.isArray(records) || records.length === 0) return [];

  const now = new Date().toISOString();
  const userId = session?.user_id || session?.id || null;
  const enriched = records.map(r => ({
    id: genId(),
    created_date: now,
    updated_date: now,
    created_by_id: userId,
    ...r,
  }));

  const selectParam = buildSelectParam(null, entityName);
  const url = `${SUPABASE_URL}/rest/v1/${table}${selectParam ? `?${selectParam}` : ''}`;

  const resp = await fetchWithTimeout(url, {
    method: 'POST',
    headers: await getWriteHeaders({ Prefer: 'return=representation,resolution=ignore-duplicates' }),
    body: JSON.stringify(enriched.map(transformRecord)),
  });

  if (!resp.ok) {
    const errText = await resp.text().catch(() => '');
    throw new Error(`Supabase bulkCreate failed (${resp.status}): ${errText.substring(0, 200)}`);
  }

  const result = await resp.json();
  return Array.isArray(result) ? result : enriched;
}

/**
 * Update many records matching a filter in Supabase.
 */
export async function supabaseUpdateMany(entityName, filter, setValues) {
  const table = ENTITY_TABLE_MAP[entityName];
  if (!table) throw new Error(`Unknown entity: ${entityName}`);

  const filterStr = buildPostgrestFilter(filter);
  if (!filterStr) throw new Error('updateMany requires a non-empty filter');

  const record = { ...setValues, updated_date: new Date().toISOString() };

  const resp = await fetchWithTimeout(`${SUPABASE_URL}/rest/v1/${table}${filterStr}`, {
    method: 'PATCH',
    headers: await getWriteHeaders({ Prefer: 'return=minimal' }),
    body: JSON.stringify(transformRecord(record)),
  });

  if (!resp.ok) {
    const errText = await resp.text().catch(() => '');
    throw new Error(`Supabase updateMany failed (${resp.status}): ${errText.substring(0, 200)}`);
  }
  return { success: true };
}

/**
 * Delete many records matching a filter from Supabase.
 */
export async function supabaseDeleteMany(entityName, filter) {
  const table = ENTITY_TABLE_MAP[entityName];
  if (!table) throw new Error(`Unknown entity: ${entityName}`);

  const filterStr = buildPostgrestFilter(filter);
  if (!filterStr) throw new Error('deleteMany requires a non-empty filter');

  const resp = await fetchWithTimeout(`${SUPABASE_URL}/rest/v1/${table}${filterStr}`, {
    method: 'DELETE',
    headers: await getWriteHeaders(),
  });

  if (!resp.ok) {
    const errText = await resp.text().catch(() => '');
    throw new Error(`Supabase deleteMany failed (${resp.status}): ${errText.substring(0, 200)}`);
  }
  return { success: true };
}

/**
 * Bulk upsert records in Supabase (merge duplicates by id).
 */
export async function supabaseBulkUpdate(entityName, items) {
  const table = ENTITY_TABLE_MAP[entityName];
  if (!table) throw new Error(`Unknown entity: ${entityName}`);
  if (!Array.isArray(items) || items.length === 0) return [];

  const now = new Date().toISOString();

  // Update each record individually via PATCH by id.  This avoids the
  // on_conflict unique-constraint requirement that POST upserts need,
  // and works reliably with UUID primary keys.
  const results = await Promise.all(items.map(async (item) => {
    const { id, ...updates } = item;
    if (!id) return item;
    const record = { ...updates, updated_date: now };
    const resp = await fetchWithTimeout(
      `${SUPABASE_URL}/rest/v1/${table}?id=eq.${encodeURIComponent(id)}`,
      {
        method: 'PATCH',
        headers: await getWriteHeaders({ Prefer: 'return=minimal' }),
        body: JSON.stringify(transformRecord(record)),
      }
    );
    if (!resp.ok) {
      const errText = await resp.text().catch(() => '');
      throw new Error(`Supabase bulkUpdate failed (${resp.status}): ${errText.substring(0, 200)}`);
    }
    return { ...item, updated_date: now };
  }));

  return results;
}