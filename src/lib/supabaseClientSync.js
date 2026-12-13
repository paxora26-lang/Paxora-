// ─────────────────────────────────────────────────────────────────────────
// CLIENT-SIDE SUPABASE SYNC (ZERO INTEGRATION CREDITS)
//
// Mirrors data changes directly to Supabase via the PostgREST REST API
// from the browser. Uses the public anon key (safe — protected by RLS,
// not secrecy). No backend function calls, no integration credits.
//
// Fire-and-forget: if a sync fails, the error is logged and Base44
// remains the source of truth. The supabaseBackfill function can
// reconcile any missed records periodically.
//
// Concurrency-limited (max 6 simultaneous requests) to avoid Supabase
// rate limits (429) at scale. Excess requests queue and drain as slots
// free up. On 429 or any error, the request is dropped silently.
// ─────────────────────────────────────────────────────────────────────────

import { SUPABASE_URL } from './supabaseClientConfig';
import { getAuthHeaders } from './supabaseClient';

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
};

const BASE44_ONLY_FIELDS = new Set(['is_sample']);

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

async function getSyncHeaders(extra = {}) {
  return await getAuthHeaders({
    'Content-Type': 'application/json',
    Prefer: 'return=minimal',
    ...extra,
  });
}

// 5-second timeout — prevents sync from hanging if Supabase is cold.
function fetchWithTimeout(url, options) {
  return Promise.race([
    fetch(url, options),
    new Promise((_, reject) =>
      setTimeout(() => reject(new Error('sync_timeout')), 5000)
    ),
  ]);
}

// ── Concurrency limiter — prevents Supabase rate limits (429) at scale ──
// Max 6 concurrent sync requests. Excess requests queue and drain as
// slots free up. Fire-and-forget: on 429 or any error, the request is
// dropped silently (Base44 is the source of truth; backfill reconciles).
const MAX_CONCURRENT = 6;
let _active = 0;
const _queue = [];
function schedule(task) {
  return new Promise((resolve) => {
    const run = () => {
      _active++;
      task().then(resolve).catch(resolve).finally(() => {
        _active--;
        if (_queue.length) _queue.shift()();
      });
    };
    if (_active < MAX_CONCURRENT) run();
    else _queue.push(run);
  });
}

// Convert simple equality filters to PostgREST query params.
// Complex operators ($in, $ne, $gt, etc.) are skipped — the backfill
// function reconciles those periodically.
function buildPostgrestFilter(filter) {
  if (!filter || typeof filter !== 'object') return '';
  const parts = [];
  for (const [key, value] of Object.entries(filter)) {
    if (value === undefined || value === null) continue;
    if (typeof value === 'object') continue; // skip operators/arrays
    parts.push(`${key}=eq.${encodeURIComponent(String(value))}`);
  }
  return parts.length ? `?${parts.join('&')}` : '';
}

export async function syncToSupabaseClient(entityName, operation, data) {
  const table = ENTITY_TABLE_MAP[entityName];
  if (!table) return;

  try {
    const baseHeaders = await getSyncHeaders();
    if (operation === 'insert') {
      await schedule(() => fetchWithTimeout(`${SUPABASE_URL}/rest/v1/${table}`, {
        method: 'POST',
        headers: { ...baseHeaders, Prefer: 'return=minimal,resolution=ignore-duplicates' },
        body: JSON.stringify(transformRecord(data)),
      }));
    } else if (operation === 'update') {
      const { id, ...updates } = data;
      if (!id) return;
      await schedule(() => fetchWithTimeout(`${SUPABASE_URL}/rest/v1/${table}?id=eq.${encodeURIComponent(id)}`, {
        method: 'PATCH',
        headers: baseHeaders,
        body: JSON.stringify(transformRecord(updates)),
      }));
    } else if (operation === 'delete') {
      const { id } = data;
      if (!id) return;
      await schedule(() => fetchWithTimeout(`${SUPABASE_URL}/rest/v1/${table}?id=eq.${encodeURIComponent(id)}`, {
        method: 'DELETE',
        headers: baseHeaders,
      }));
    } else if (operation === 'bulkInsert') {
      if (!Array.isArray(data) || data.length === 0) return;
      await schedule(() => fetchWithTimeout(`${SUPABASE_URL}/rest/v1/${table}`, {
        method: 'POST',
        headers: { ...baseHeaders, Prefer: 'return=minimal,resolution=ignore-duplicates' },
        body: JSON.stringify(data.map(transformRecord)),
      }));
    } else if (operation === 'bulkUpsert') {
      if (!Array.isArray(data) || data.length === 0) return;
      await schedule(() => fetchWithTimeout(`${SUPABASE_URL}/rest/v1/${table}`, {
        method: 'POST',
        headers: { ...baseHeaders, Prefer: 'return=minimal,resolution=merge-duplicates' },
        body: JSON.stringify(data.map(transformRecord)),
      }));
    } else if (operation === 'updateMany') {
      const { filter, $set } = data;
      if (!filter || !$set) return;
      const filterStr = buildPostgrestFilter(filter);
      if (!filterStr) return; // safety: never update all rows
      await schedule(() => fetchWithTimeout(`${SUPABASE_URL}/rest/v1/${table}${filterStr}`, {
        method: 'PATCH',
        headers: baseHeaders,
        body: JSON.stringify(transformRecord($set)),
      }));
    } else if (operation === 'deleteMany') {
      const { filter } = data;
      if (!filter) return;
      const filterStr = buildPostgrestFilter(filter);
      if (!filterStr) return; // safety: never delete all rows
      await schedule(() => fetchWithTimeout(`${SUPABASE_URL}/rest/v1/${table}${filterStr}`, {
        method: 'DELETE',
        headers: baseHeaders,
      }));
    }
  } catch (err) {
    // Silent fail — Base44 is the source of truth, Supabase is a secondary replica.
    console.warn('[SupabaseClientSync]', entityName, operation, err?.message);
  }
}