// ─────────────────────────────────────────────────────────────────────────
// Entity scope constants — shared between the frontend data proxy
// (src/api/base44Client.js) and backend functions (supabaseRead,
// supabaseWrite).  Keeping these in one place prevents drift when new
// platform entities are added — a constant changed here is automatically
// picked up by every consumer.
// ─────────────────────────────────────────────────────────────────────────

// Entities WITHOUT a school_id column — platform-level data.  School is
// the tenant root itself; PlatformAdmin / PlatformActivityLog /
// PlatformSettings are platform-level; SystemAuditLog /
// SubscriptionAuditLog / ImportExportLog / LoginLog are cross-school
// audit tables; User is the built-in auth entity.  Accessing these through
// the data proxy must NOT inject school_id into the filter, or the query
// returns zero results and the operation fails.
export const NON_SCHOOL_SCOPED_ENTITIES = new Set([
  'School', 'PlatformAdmin', 'PlatformActivityLog', 'PlatformSettings',
  'SystemAuditLog', 'SubscriptionAuditLog', 'ImportExportLog', 'LoginLog',
  'User', 'LoginCredential', 'LoginIndex',
]);

// Entities scoped by branch_id — when a school has multi-branch enabled,
// these entities are filtered by the user's assigned branch so staff and
// students only see their own branch's data.
export const BRANCH_SCOPED_ENTITIES = new Set([
  'Student', 'Class', 'StaffMember', 'Parent',
]);