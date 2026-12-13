// ─────────────────────────────────────────────────────────────────────────
// Entity scope constants — FRONTEND copy.
//
// The browser bundle must never import from `base44/shared/` (backend-only,
// not served to the browser → 403). Keep this in sync with
// base44/shared/entityConstants.ts, which is the backend's copy.
// ─────────────────────────────────────────────────────────────────────────

// Entities WITHOUT a school_id column — platform-level data.
export const NON_SCHOOL_SCOPED_ENTITIES = new Set([
  'School', 'PlatformAdmin', 'PlatformActivityLog', 'PlatformSettings',
  'SystemAuditLog', 'SubscriptionAuditLog', 'ImportExportLog', 'LoginLog',
  'User', 'LoginCredential', 'LoginIndex',
]);

// Entities scoped by branch_id.
export const BRANCH_SCOPED_ENTITIES = new Set([
  'Student', 'Class', 'StaffMember', 'Parent',
]);