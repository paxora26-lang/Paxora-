// ─────────────────────────────────────────────────────────────────────────
// Centralized subscription limit enforcement utilities.
//
// Every school's limits (max students / staff / parents / branches) are
// configured by the Platform Super Admin and stored on the school's admin
// SchoolUser record.  These pure functions compute usage percentages,
// warning levels, and whether a creation operation is allowed.
//
// No limits are ever hardcoded — they always come from the school's
// configured subscription.
// ─────────────────────────────────────────────────────────────────────────

export const RESOURCE_LABELS = {
  students: 'Students',
  staff: 'Staff',
  parents: 'Parents',
  branches: 'Branches',
};

export const RESOURCE_ENTITIES = {
  students: 'Student',
  staff: 'StaffMember',
  parents: 'Parent',
  branches: 'Branch',
};

// Default limits used only as a fallback when the admin SchoolUser record
// has no limit set yet (e.g. legacy schools created before this system).
export const DEFAULT_LIMITS = {
  max_students: 500,
  max_staff: 50,
  max_parents: 1000,
  max_branches: 1,
};

/**
 * Returns the effective limit for a resource, falling back to defaults.
 */
export function getLimit(adminUser, resource) {
  if (!adminUser) return DEFAULT_LIMITS[`max_${resource}`] ?? 0;
  const val = adminUser[`max_${resource}`];
  return typeof val === 'number' && val >= 0 ? val : DEFAULT_LIMITS[`max_${resource}`] ?? 0;
}

/**
 * Returns all four limits from the admin SchoolUser.
 */
export function getAllLimits(adminUser) {
  return {
    students: getLimit(adminUser, 'students'),
    staff: getLimit(adminUser, 'staff'),
    parents: getLimit(adminUser, 'parents'),
    branches: getLimit(adminUser, 'branches'),
  };
}

/**
 * Computes usage percentage (0–100+).  Returns 0 when max is 0 or falsy.
 */
export function getUsagePercentage(current, max) {
  if (!max || max <= 0) return 0;
  return Math.round((current / max) * 100);
}

/**
 * Returns a warning level based on usage percentage:
 *   'normal'    — below 80%
 *   'warning'   — 80% to 89%
 *   'critical'  — 90% to 99%
 *   'exceeded'  — 100% or above
 */
export function getWarningLevel(current, max) {
  const pct = getUsagePercentage(current, max);
  if (pct >= 100) return 'exceeded';
  if (pct >= 90) return 'critical';
  if (pct >= 80) return 'warning';
  return 'normal';
}

/**
 * Checks whether creating `count` additional records is allowed.
 * Returns { allowed: boolean, message: string }
 */
export function checkLimit(current, max, count = 1, resourceLabel = 'records') {
  if (!max || max <= 0) {
    return { allowed: false, message: `Maximum ${resourceLabel} limit is not set. Please contact PaxoraEdu to configure your subscription.` };
  }
  if (current + count > max) {
    return {
      allowed: false,
      message: `Maximum ${resourceLabel} limit has been reached for your current subscription. Please contact PaxoraEdu to upgrade your subscription.`,
    };
  }
  return { allowed: true, message: '' };
}

/**
 * Returns a message for CSV import validation.
 */
export function getImportLimitMessage(current, max, importCount, resourceLabel = 'students') {
  const remaining = Math.max(0, max - current);
  return `This import contains ${importCount} ${resourceLabel} but only ${remaining} ${resourceLabel} slots are available.`;
}

/**
 * Color classes for each warning level — used by progress bars and badges.
 */
export const WARNING_STYLES = {
  normal: {
    bar: 'bg-emerald-500',
    text: 'text-emerald-600',
    badge: 'bg-emerald-100 dark:bg-emerald-500/10 text-emerald-700 dark:text-emerald-400',
  },
  warning: {
    bar: 'bg-amber-500',
    text: 'text-amber-600',
    badge: 'bg-amber-100 dark:bg-amber-500/10 text-amber-700 dark:text-amber-400',
  },
  critical: {
    bar: 'bg-orange-500',
    text: 'text-orange-600',
    badge: 'bg-orange-100 dark:bg-orange-500/10 text-orange-700 dark:text-orange-400',
  },
  exceeded: {
    bar: 'bg-red-500',
    text: 'text-red-600',
    badge: 'bg-red-100 dark:bg-red-500/10 text-red-700 dark:text-red-400',
  },
};