import { secrets } from "base44:runtime";

// Entity name → Supabase table name mapping (all 49 entities)
export const ENTITY_TABLE_MAP: Record<string, string> = {
  School: "school", PlatformAdmin: "platform_admin", PlatformSettings: "platform_settings",
  PlatformActivityLog: "platform_activity_log", SchoolSettings: "school_settings",
  SchoolUser: "school_user", SchoolAIConfig: "school_ai_config", SchoolAIStatus: "school_ai_status",
  Branch: "branch", Department: "department", Class: "classes", Subject: "subject",
  Session: "sessions", Student: "student", StaffMember: "staff_member", Parent: "parent",
  Attendance: "attendance", Score: "score", Payment: "payment", CbtExam: "cbt_exam",
  CbtSubmission: "cbt_submission", LibraryBook: "library_book", IssuedBook: "issued_book",
  Inventory: "inventory", CoachChat: "coach_chat", ZoomLink: "zoom_link", DutyRoster: "duty_roster",
  Message: "message", StaffNotification: "staff_notification", ParentNotification: "parent_notification",
  BonusRequest: "bonus_request", TeacherBankDetail: "teacher_bank_detail",
  PaymentHistory: "payment_history", RewardConfig: "reward_config",
  PerformanceActivity: "performance_activity", PointLog: "point_log",
  AdminActionLog: "admin_action_log", SystemAuditLog: "system_audit_log",
  SystemLog: "system_log", ImportExportLog: "import_export_log",
  SubscriptionAuditLog: "subscription_audit_log", LoginLog: "login_log",
  QBox: "q_box", ENote: "e_note", EScheme: "e_scheme", CardTemplate: "card_template",
  AILog: "ai_log", AIJob: "ai_job", NotificationJob: "notification_job",
  LoginCredential: "login_credential", LoginIndex: "login_index",
  SmsCredit: "sms_credit", SmsTransaction: "sms_transaction",
};

// Transform a Base44 record for PostgREST:
// - Removes undefined fields
// - JSON.stringify objects/arrays for JSONB columns
// - Converts Date objects to ISO strings
// Base44 built-in fields that have no matching column in the Supabase tables.
// Strip these before sending to PostgREST, or the request fails with PGRST204.
const BASE44_ONLY_FIELDS = new Set(["is_sample"]);

function transformRecord(record: Record<string, any>): Record<string, any> {
  const out: Record<string, any> = {};
  for (const [key, value] of Object.entries(record)) {
    if (value === undefined) continue;
    if (BASE44_ONLY_FIELDS.has(key)) continue;
    // Empty strings are invalid for DATE/TIMESTAMPTZ/BOOLEAN columns — send null.
    if (value === "") { out[key] = null; continue; }
    if (value instanceof Date) {
      out[key] = value.toISOString();
    } else {
      // Objects and arrays are sent as native JSON — PostgREST stores them
      // directly in JSONB columns.  (Previously these were JSON.stringify'd,
      // which caused PostgREST to store them as JSONB *string* values instead
      // of JSONB objects/arrays — breaking frontend .map() / property access
      // on read back.)
      out[key] = value;
    }
  }
  return out;
}

// Fetch with a 5-second timeout — prevents the sync from hanging
// indefinitely if Supabase is cold or unresponsive.  The sync is
// non-blocking (waitUntil) so a timeout only means the Supabase copy
// is stale until the next sync, not that the write failed.
const SYNC_TIMEOUT_MS = 5000;

function fetchWithTimeout(url: string, options: RequestInit): Promise<Response> {
  return Promise.race([
    fetch(url, options),
    new Promise<Response>((_, reject) =>
      setTimeout(() => reject(new Error("sync_timeout")), SYNC_TIMEOUT_MS)
    ),
  ]);
}

// Sync a single record operation to Supabase via the PostgREST API.
// Returns { success, error? } — never throws.
export async function syncToSupabase(
  entityName: string,
  operation: "insert" | "update" | "delete" | "bulkInsert",
  data: any
): Promise<{ success: boolean; error?: string }> {
  const url = secrets.get("SUPABASE_URL");
  const key = secrets.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !key) return { success: false, error: "Missing Supabase config" };

  const table = ENTITY_TABLE_MAP[entityName];
  if (!table) return { success: false, error: `Unknown entity: ${entityName}` };

  const headers: Record<string, string> = {
    apikey: key,
    Authorization: `Bearer ${key}`,
    "Content-Type": "application/json",
    Prefer: "return=minimal",
  };

  try {
    if (operation === "insert") {
      const resp = await fetchWithTimeout(`${url}/rest/v1/${table}`, {
        method: "POST",
        headers: { ...headers, Prefer: "return=minimal,resolution=ignore-duplicates" },
        body: JSON.stringify(transformRecord(data)),
      });
      if (!resp.ok) {
        const errText = await resp.text().catch(() => "");
        return { success: false, error: `Insert ${resp.status}: ${errText.substring(0, 200)}` };
      }
      return { success: true };
    }

    if (operation === "update") {
      const { id, ...updates } = data;
      if (!id) return { success: false, error: "Update requires id" };
      const resp = await fetchWithTimeout(`${url}/rest/v1/${table}?id=eq.${encodeURIComponent(id)}`, {
        method: "PATCH",
        headers,
        body: JSON.stringify(transformRecord(updates)),
      });
      if (!resp.ok) {
        const errText = await resp.text().catch(() => "");
        return { success: false, error: `Update ${resp.status}: ${errText.substring(0, 200)}` };
      }
      return { success: true };
    }

    if (operation === "delete") {
      const { id } = data;
      if (!id) return { success: false, error: "Delete requires id" };
      const resp = await fetchWithTimeout(`${url}/rest/v1/${table}?id=eq.${encodeURIComponent(id)}`, {
        method: "DELETE",
        headers,
      });
      if (!resp.ok) return { success: false, error: `Delete ${resp.status}` };
      return { success: true };
    }

    if (operation === "bulkInsert") {
      if (!Array.isArray(data)) return { success: false, error: "bulkInsert requires array" };
      if (data.length === 0) return { success: true };
      const resp = await fetchWithTimeout(`${url}/rest/v1/${table}`, {
        method: "POST",
        headers: { ...headers, Prefer: "return=minimal,resolution=ignore-duplicates" },
        body: JSON.stringify(data.map(transformRecord)),
      });
      if (!resp.ok) {
        const errText = await resp.text().catch(() => "");
        return { success: false, error: `Bulk insert ${resp.status}: ${errText.substring(0, 200)}` };
      }
      return { success: true };
    }

    // Upsert: POST with merge-duplicates — updates existing records by id,
    // inserts new ones. Used by the backfill to reconcile stale Supabase rows.
    if (operation === "bulkUpsert") {
      if (!Array.isArray(data)) return { success: false, error: "bulkUpsert requires array" };
      if (data.length === 0) return { success: true };
      const resp = await fetchWithTimeout(`${url}/rest/v1/${table}`, {
        method: "POST",
        headers: { ...headers, Prefer: "return=minimal,resolution=merge-duplicates" },
        body: JSON.stringify(data.map(transformRecord)),
      });
      if (!resp.ok) {
        const errText = await resp.text().catch(() => "");
        return { success: false, error: `Bulk upsert ${resp.status}: ${errText.substring(0, 200)}` };
      }
      return { success: true };
    }

    return { success: false, error: `Unknown operation: ${operation}` };
  } catch (e: any) {
    return { success: false, error: e.message };
  }
}

// Delete all records matching a login_id from a Supabase table.
// Used by the student/staff/parent delete paths to clean up
// LoginCredential + LoginIndex so the login_id can be reused.
// syncToSupabase's "delete" deletes by id, but Base44 and Supabase
// records may have different ids (client-side writes generate their
// own UUIDs).  Deleting by login_id catches all variants.
export async function deleteByLoginId(
  entityName: string,
  loginId: string
): Promise<{ success: boolean; error?: string }> {
  const url = secrets.get("SUPABASE_URL");
  const key = secrets.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !key) return { success: false, error: "Missing Supabase config" };
  const table = ENTITY_TABLE_MAP[entityName];
  if (!table) return { success: false, error: `Unknown entity: ${entityName}` };
  if (!loginId) return { success: false, error: "loginId is required" };

  try {
    const resp = await fetchWithTimeout(
      `${url}/rest/v1/${table}?login_id=eq.${encodeURIComponent(loginId)}`,
      { method: "DELETE", headers: { apikey: key, Authorization: `Bearer ${key}` } }
    );
    if (!resp.ok) return { success: false, error: `Delete by login_id ${resp.status}` };
    return { success: true };
  } catch (e: any) {
    return { success: false, error: e.message };
  }
}