// ─────────────────────────────────────────────────────────────────────────
// CLIENT-SIDE SUPABASE READER (ZERO INTEGRATION CREDITS)
//
// Reads entity data directly from Supabase via the PostgREST REST API
// using the active Supabase session JWT (or public anon key when unauthenticated).
//
// All reads are automatically filtered by school_id for tenant isolation.
// The school_id comes from the logged-in user's session (schoolAuth).
// ─────────────────────────────────────────────────────────────────────────

import { SUPABASE_URL } from './supabaseClientConfig';
import { getAuthHeaders } from './supabaseClient';
import {
  toOrderParam,
  buildFilterParams,
  buildSelectParam,
  buildSearchParam,
  combineOrParams,
  parseContentRangeTotal,
} from './supabaseQueryHelpers';

export { toOrderParam, buildFilterParams, buildSelectParam, buildSearchParam, combineOrParams, parseContentRangeTotal };

export const ENTITY_TABLE_MAP = {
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

function fetchWithTimeout(url, options, ms = 8000) {
  return Promise.race([
    fetch(url, options),
    new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), ms)),
  ]);
}

/**
 * Read entity records from Supabase, filtered by school_id.
 * @param {string} entityName
 * @param {{ filter?: Record<string, any>, sort?: string, limit?: number, skip?: number, schoolId?: string | null, select?: string }} [options]
 */
export async function supabaseRead(entityName, { filter, sort, limit, skip, schoolId, select } = {}) {
  const table = ENTITY_TABLE_MAP[entityName];
  if (!table) throw new Error(`Unknown entity: ${entityName}`);

  const params = [];

  const selectParam = buildSelectParam(select, entityName);
  if (selectParam) params.push(selectParam);

  // Auto-inject school_id filter for tenant isolation (unless explicitly overridden)
  const hasSchoolIdInFilter = filter && Object.prototype.hasOwnProperty.call(filter, 'school_id');
  if (schoolId && !hasSchoolIdInFilter) {
    params.push(`school_id=eq.${encodeURIComponent(schoolId)}`);
  }

  // User-provided filters
  params.push(...buildFilterParams(filter));

  // Sorting
  const order = toOrderParam(sort);
  if (order) params.push(`order=${order}`);

  // Limit + offset
  if (limit) params.push(`limit=${limit}`);
  if (skip) params.push(`offset=${skip}`);

  const url = `${SUPABASE_URL}/rest/v1/${table}?${params.join('&')}`;
  const headers = await getAuthHeaders();
  const resp = await fetchWithTimeout(url, { headers });
  if (!resp.ok) {
    const errText = await resp.text().catch(() => '');
    console.warn(`[supabaseRead] ${entityName} ${resp.status}: ${errText.substring(0, 200)}`);
    return [];
  }
  return await resp.json();
}

/**
 * True server-side paginated query with exact total count in a single PostgREST request.
 * @param {string} entityName
 * @param {{ filter?: Record<string, any>, orFilters?: string[], sort?: string, page?: number, perPage?: number, search?: string, searchFields?: string[], schoolId?: string | null, select?: string }} [options]
 */
export async function supabasePaginate(
  entityName,
  { filter, orFilters, sort, page = 1, perPage = 25, search, searchFields, schoolId, select } = {}
) {
  const table = ENTITY_TABLE_MAP[entityName];
  if (!table) throw new Error(`Unknown entity: ${entityName}`);

  const safePage = Math.max(1, Number(page) || 1);
  const safePerPage = Math.min(200, Math.max(1, Number(perPage) || 25));
  const offset = (safePage - 1) * safePerPage;

  const params = [];
  const selectParam = buildSelectParam(select, entityName);
  if (selectParam) params.push(selectParam);

  const hasSchoolIdInFilter = filter && Object.prototype.hasOwnProperty.call(filter, 'school_id');
  if (schoolId && !hasSchoolIdInFilter) {
    params.push(`school_id=eq.${encodeURIComponent(schoolId)}`);
  }

  params.push(...buildFilterParams(filter));

  const searchExpr = buildSearchParam(search, searchFields);
  const combinedOr = combineOrParams([...(orFilters || []), searchExpr]);
  if (combinedOr) params.push(combinedOr);

  const order = toOrderParam(sort);
  if (order) params.push(`order=${order}`);

  params.push(`limit=${safePerPage}`);
  params.push(`offset=${offset}`);

  const url = `${SUPABASE_URL}/rest/v1/${table}?${params.join('&')}`;
  const headers = await getAuthHeaders({ Prefer: 'count=exact' });
  const resp = await fetchWithTimeout(url, { headers });
  if (!resp.ok) {
    const errText = await resp.text().catch(() => '');
    console.warn(`[supabasePaginate] ${entityName} ${resp.status}: ${errText.substring(0, 200)}`);
    return { records: [], total: 0, page: safePage, perPage: safePerPage, totalPages: 1 };
  }

  const records = await resp.json();
  const total = parseContentRangeTotal(resp.headers.get('content-range'), Array.isArray(records) ? records.length : 0);
  const totalPages = Math.max(1, Math.ceil(total / safePerPage));

  return {
    records: Array.isArray(records) ? records : [],
    total,
    page: safePage,
    perPage: safePerPage,
    totalPages,
  };
}

/**
 * Read a single entity record by id from Supabase.
 */
export async function supabaseGet(entityName, id, schoolId, select) {
  const table = ENTITY_TABLE_MAP[entityName];
  if (!table) throw new Error(`Unknown entity: ${entityName}`);
  if (!id) return null;

  const params = [`id=eq.${encodeURIComponent(id)}`, 'limit=1'];
  const selectParam = buildSelectParam(select, entityName);
  if (selectParam) params.push(selectParam);
  if (schoolId) params.push(`school_id=eq.${encodeURIComponent(schoolId)}`);

  const url = `${SUPABASE_URL}/rest/v1/${table}?${params.join('&')}`;
  const headers = await getAuthHeaders();
  const resp = await fetchWithTimeout(url, { headers });
  if (!resp.ok) return null;
  const data = await resp.json();
  return data?.[0] || null;
}

/**
 * Count entity records in Supabase, filtered by school_id.
 * Uses select=id + Range: 0-0 + Prefer: count=exact for minimal payload.
 * @param {string} entityName
 * @param {{ filter?: Record<string, any>, schoolId?: string | null }} [options]
 */
export async function supabaseCount(entityName, { filter, schoolId } = {}) {
  const table = ENTITY_TABLE_MAP[entityName];
  if (!table) throw new Error(`Unknown entity: ${entityName}`);

  const params = ['select=id'];
  if (schoolId) params.push(`school_id=eq.${encodeURIComponent(schoolId)}`);
  params.push(...buildFilterParams(filter));

  const url = `${SUPABASE_URL}/rest/v1/${table}?${params.join('&')}`;
  const headers = await getAuthHeaders({ Prefer: 'count=exact', Range: '0-0' });
  const resp = await fetchWithTimeout(url, { headers });
  return parseContentRangeTotal(resp.headers.get('content-range'), 0);
}