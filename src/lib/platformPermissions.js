export const PLATFORM_ROLES = {
  OWNER: 'OWNER',
  PLATFORM_ADMIN: 'PLATFORM_ADMIN',
  SUPPORT: 'SUPPORT',
  FINANCE: 'FINANCE',
  AUDITOR: 'AUDITOR',
  DEVELOPER: 'DEVELOPER',
};

export const ROLE_LABELS = {
  OWNER: 'Owner',
  PLATFORM_ADMIN: 'Platform Admin',
  SUPPORT: 'Support',
  FINANCE: 'Finance',
  AUDITOR: 'Auditor',
  DEVELOPER: 'Developer',
};

export const ROLE_COLORS = {
  OWNER: 'bg-purple-100 text-purple-700',
  PLATFORM_ADMIN: 'bg-blue-100 text-blue-700',
  SUPPORT: 'bg-green-100 text-green-700',
  FINANCE: 'bg-amber-100 text-amber-700',
  AUDITOR: 'bg-slate-100 text-slate-700',
  DEVELOPER: 'bg-cyan-100 text-cyan-700',
};

const ALL_ROLES = Object.values(PLATFORM_ROLES);

// ── Centralized RBAC permission matrix ───────────────────────────────────
// Each permission maps to the roles that are allowed to perform it.
// Add new permissions or roles here — the UI and route guards read from
// this single source of truth.
export const PLATFORM_PERMISSIONS = {
  // Dashboard
  'dashboard.view': ALL_ROLES,

  // School Management
  'schools.view': [PLATFORM_ROLES.OWNER, PLATFORM_ROLES.PLATFORM_ADMIN, PLATFORM_ROLES.SUPPORT, PLATFORM_ROLES.AUDITOR],
  'schools.create': [PLATFORM_ROLES.OWNER, PLATFORM_ROLES.PLATFORM_ADMIN],
  'schools.edit': [PLATFORM_ROLES.OWNER, PLATFORM_ROLES.PLATFORM_ADMIN],
  'schools.suspend': [PLATFORM_ROLES.OWNER, PLATFORM_ROLES.PLATFORM_ADMIN],
  'schools.activate': [PLATFORM_ROLES.OWNER, PLATFORM_ROLES.PLATFORM_ADMIN],
  'schools.disable': [PLATFORM_ROLES.OWNER],

  // Subscription Management
  'subscriptions.view': [PLATFORM_ROLES.OWNER, PLATFORM_ROLES.PLATFORM_ADMIN, PLATFORM_ROLES.FINANCE, PLATFORM_ROLES.AUDITOR],
  'subscriptions.edit': [PLATFORM_ROLES.OWNER, PLATFORM_ROLES.PLATFORM_ADMIN],

  // Platform Admin Management
  'admins.view': [PLATFORM_ROLES.OWNER],
  'admins.create': [PLATFORM_ROLES.OWNER],
  'admins.edit': [PLATFORM_ROLES.OWNER],
  'admins.delete': [PLATFORM_ROLES.OWNER],

  // Audit & System Logs
  'audit.view': [PLATFORM_ROLES.OWNER, PLATFORM_ROLES.PLATFORM_ADMIN, PLATFORM_ROLES.AUDITOR],
  'logs.view': [PLATFORM_ROLES.OWNER, PLATFORM_ROLES.PLATFORM_ADMIN, PLATFORM_ROLES.AUDITOR, PLATFORM_ROLES.DEVELOPER],

  // Platform Settings
  'settings.view': [PLATFORM_ROLES.OWNER, PLATFORM_ROLES.PLATFORM_ADMIN, PLATFORM_ROLES.DEVELOPER],
  'settings.edit': [PLATFORM_ROLES.OWNER],

  // Support Tools
  'support.view': [PLATFORM_ROLES.OWNER, PLATFORM_ROLES.SUPPORT],

  // System Diagnostics
  'diagnostics.view': [PLATFORM_ROLES.OWNER, PLATFORM_ROLES.DEVELOPER],
};

// ── Permission helpers ───────────────────────────────────────────────────
export function hasPermission(role, permission) {
  const allowed = PLATFORM_PERMISSIONS[permission];
  if (!allowed) return false;
  return allowed.includes(role);
}

export function getPermissionsForRole(role) {
  return Object.entries(PLATFORM_PERMISSIONS)
    .filter(([, roles]) => roles.includes(role))
    .map(([perm]) => perm);
}