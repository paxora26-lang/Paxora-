// ─────────────────────────────────────────────────────────────────────────
// CENTRAL PERMISSION SYSTEM
//
// Single source of truth for:
//   • Role definitions + labels
//   • Staff sub-roles (staff_role on SchoolUser)
//   • Menu visibility per role / sub-role
//   • Plan-based feature gating
//
// Used by usePermissions hook → AdminLayout / StaffLayout / ProtectedRoute.
// ─────────────────────────────────────────────────────────────────────────

import { PLAN_A_DISABLED, isFeatureAvailable as _isFeatureAvailable } from '@/lib/planConfig';

// ── Base role labels (SchoolUser.role) ───────────────────────────────────
export const ROLE_LABELS = {
  admin: 'School Administrator',
  staff: 'Staff Member',
  student: 'Student',
  parent: 'Parent',
};

// ── Staff sub-roles (SchoolUser.staff_role) ───────────────────────────────
// vice_admin is stored as role=admin + staff_role=vice_admin and uses the
// admin portal with restricted settings access.  All others use the staff
// portal with role=staff.
export const STAFF_ROLE_LABELS = {
  teacher: 'Teacher',
  vice_admin: 'Vice Administrator',
  class_teacher: 'Class Teacher',
  subject_teacher: 'Subject Teacher',
  account_officer: 'Account Officer',
  receptionist: 'Receptionist',
  librarian: 'Librarian',
  inventory_officer: 'Inventory Officer',
};

export const STAFF_ROLE_ORDER = [
  'teacher', 'vice_admin', 'class_teacher', 'subject_teacher',
  'account_officer', 'receptionist', 'librarian', 'inventory_officer',
];

// ── Admin paths restricted from Vice Admin ───────────────────────────────
export const VICE_ADMIN_RESTRICTED_PATHS = [
  '/admin/settings',
];

// ── Staff portal menu access by staff_role ───────────────────────────────
// Each list contains the exact paths the role may see in the staff sidebar.
export const STAFF_ROLE_MENU = {
  teacher: [
    '/staff', '/staff/my-students', '/staff/attendance', '/staff/scores',
    '/staff/result-preview', '/staff/cbt', '/staff/messages', '/staff/profile',
    '/staff/super-tools', '/staff/library', '/staff/performance',
    '/staff/bank-details', '/staff/payments', '/staff/zoom',
  ],
  vice_admin: [
    '/staff', '/staff/my-students', '/staff/attendance', '/staff/scores',
    '/staff/result-preview', '/staff/cbt', '/staff/messages', '/staff/profile',
    '/staff/super-tools', '/staff/library',
  ],
  class_teacher: [
    '/staff', '/staff/my-students', '/staff/attendance', '/staff/scores',
    '/staff/result-preview', '/staff/cbt', '/staff/messages', '/staff/profile',
  ],
  subject_teacher: [
    '/staff', '/staff/scores', '/staff/cbt', '/staff/messages', '/staff/profile',
  ],
  account_officer: [
    '/staff', '/staff/payments', '/staff/bank-details', '/staff/messages', '/staff/profile',
  ],
  receptionist: [
    '/staff', '/staff/messages', '/staff/profile',
  ],
  librarian: [
    '/staff', '/staff/library', '/staff/profile',
  ],
  inventory_officer: [
    '/staff', '/staff/profile',
  ],
};

// ── Plan A additional disabled features (extends planConfig.PLAN_A_DISABLED) ─
export const PLAN_A_EXTRA_DISABLED = [
  'branches', 'library', 'cbt', 'analytics', 'bulk_reports',
];

// Combined Plan A disabled features
export const PLAN_A_ALL_DISABLED = [...PLAN_A_DISABLED, ...PLAN_A_EXTRA_DISABLED];

// ── Path → feature key mapping (for plan-based gating on admin menu) ───────
export const ADMIN_PATH_FEATURE_MAP = {
  '/admin/inventory': 'inventory',
  '/admin/fees': 'finance_sheet',
  '/admin/zoom': 'zoom',
  '/admin/rewards': 'rewards',
  '/admin/reward-settings': 'rewards',
  '/admin/bonus-management': 'bonus_management',
  '/admin/payments': 'payment_history',
  '/admin/branches': 'branches',
  '/admin/library': 'library',
  '/admin/cbt': 'cbt',
  '/admin/analytics': 'analytics',
  '/admin/bulk-reports': 'bulk_reports',
};

export const STAFF_PATH_FEATURE_MAP = {
  '/staff/zoom': 'zoom',
  '/staff/performance': 'rewards',
  '/staff/performance-history': 'rewards',
  '/staff/bank-details': 'payment_history',
  '/staff/payments': 'payment_history',
  '/staff/library': 'library',
};

// ── Permission check: can a user with this role/staffRole access this path? ─
export function canAccessPath(role, staffRole, path) {
  if (!path) return true;

  // Admin role — full access except vice_admin restrictions
  if (role === 'admin') {
    if (staffRole === 'vice_admin') {
      return !VICE_ADMIN_RESTRICTED_PATHS.some((p) => path.startsWith(p));
    }
    return true;
  }

  // Staff role — check staff_role menu
  if (role === 'staff') {
    const sr = staffRole || 'teacher';
    const allowed = STAFF_ROLE_MENU[sr] || STAFF_ROLE_MENU.teacher;
    const normalizedPath = path.length > 1 && path.endsWith('/') ? path.slice(0, -1) : path;
    return allowed.some((p) =>
      p === '/staff'
        ? normalizedPath === '/staff'
        : normalizedPath === p || normalizedPath.startsWith(p + '/')
    );
  }

  // Student and parent — layout handles their routes
  return true;
}

// ── Plan-based feature check (centralized) ─────────────────────────────────
export function isPlanFeatureAvailable(plan, feature) {
  if (!plan || plan === 'none' || plan === 'plan_b') return true;
  if (plan === 'plan_a') return !PLAN_A_ALL_DISABLED.includes(feature);
  return true;
}

// ── Combined check: role + plan + path ──────────────────────────────────────
export function canSeeMenuPath(role, staffRole, path, plan, hasBranches) {
  // Role check
  if (!canAccessPath(role, staffRole, path)) return false;

  // Branch check
  if (path === '/admin/branches' && !hasBranches) return false;

  // Plan feature check
  const featureKey = ADMIN_PATH_FEATURE_MAP[path] || STAFF_PATH_FEATURE_MAP[path];
  if (featureKey) {
    return isPlanFeatureAvailable(plan, featureKey);
  }

  return true;
}

// ── Account status helpers ────────────────────────────────────────────────
export const ACCOUNT_STATUS_LABELS = {
  active: 'Active',
  inactive: 'Inactive',
  suspended: 'Suspended',
  disabled: 'Disabled',
};

export const ACCOUNT_STATUS_COLORS = {
  active: { bg: 'bg-emerald-500/10', text: 'text-emerald-600' },
  inactive: { bg: 'bg-muted', text: 'text-muted-foreground' },
  suspended: { bg: 'bg-amber-500/10', text: 'text-amber-600' },
  disabled: { bg: 'bg-destructive/10', text: 'text-destructive' },
};

export function isAccountBlocked(status) {
  return status === 'suspended' || status === 'disabled';
}