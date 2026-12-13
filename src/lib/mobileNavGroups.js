/**
 * Pure navigation, greeting, and role-destination helpers for the mobile-first AppShell.
 */

/**
 * @typedef {Object} NavItem
 * @property {string} path
 * @property {string} label
 * @property {string=} short
 * @property {any=} icon
 * @property {boolean=} exact
 * @property {string=} permission
 */

/**
 * @typedef {Object} NavGroup
 * @property {string} title
 * @property {NavItem[]} items
 */

/**
 * Returns a natural time-of-day greeting for the signed-in user.
 * @param {string=} fullName
 * @param {Date=} now
 * @returns {string}
 */
export function getTimeGreeting(fullName = '', now = new Date()) {
  const hour = now.getHours();
  let prefix = 'Good morning';
  if (hour >= 12 && hour < 17) prefix = 'Good afternoon';
  else if (hour >= 17 || hour < 4) prefix = 'Good evening';

  const firstName = String(fullName || '').trim().split(/\s+/)[0];
  return firstName ? `${prefix}, ${firstName}` : prefix;
}

/**
 * Resolves notification, profile, and primary action destinations per role.
 * @param {string=} role
 */
export function getPortalDestinations(role) {
  switch (role) {
    case 'admin':
      return {
        homePath: '/admin',
        notificationPath: '/admin/messages',
        profilePath: '/admin/settings',
        quickActionPath: '/admin/add-student',
        quickActionLabel: 'Add Student',
      };
    case 'staff':
      return {
        homePath: '/staff',
        notificationPath: '/staff/messages',
        profilePath: '/staff/profile',
        quickActionPath: '/staff/attendance',
        quickActionLabel: 'Take Attendance',
      };
    case 'student':
      return {
        homePath: '/student',
        notificationPath: '/student/messages',
        profilePath: '/student/profile',
        quickActionPath: '/student/results',
        quickActionLabel: 'My Results',
      };
    case 'parent':
      return {
        homePath: '/parent',
        notificationPath: '/parent/notifications',
        profilePath: '/parent/profile',
        quickActionPath: '/parent/results',
        quickActionLabel: 'Report Cards',
      };
    case 'superadmin':
      return {
        homePath: '/superadmin',
        notificationPath: '/superadmin/audit-logs',
        profilePath: '/superadmin/platform-settings',
        quickActionPath: '/superadmin/add-school',
        quickActionLabel: 'Add School',
      };
    default:
      return {
        homePath: '/',
        notificationPath: '',
        profilePath: '',
        quickActionPath: '',
        quickActionLabel: '',
      };
  }
}

const ADMIN_GROUPS = [
  {
    title: 'People',
    paths: ['/admin/students', '/admin/add-student', '/admin/staff', '/admin/add-staff', '/admin/parents', '/admin/add-parent', '/admin/promotions'],
  },
  {
    title: 'Academics & Exams',
    paths: ['/admin/classes', '/admin/subjects', '/admin/departments', '/admin/sessions', '/admin/attendance', '/admin/add-scores', '/admin/results', '/admin/print-results', '/admin/bulk-reports', '/admin/cbt', '/admin/library', '/admin/zoom'],
  },
  {
    title: 'Finance & Operations',
    paths: ['/admin/fees', '/admin/payments', '/admin/bonus-management', '/admin/rewards', '/admin/inventory', '/admin/analytics', '/admin/duty-roster', '/admin/cards', '/admin/branches'],
  },
  {
    title: 'Communication & Settings',
    paths: ['/admin/messages', '/admin/settings', '/admin/user-permissions', '/admin/export', '/admin/system-logs'],
  },
];

const STAFF_GROUPS = [
  {
    title: 'Teaching & Attendance',
    paths: ['/staff/my-students', '/staff/attendance', '/staff/scores', '/staff/result-preview', '/staff/cbt', '/staff/zoom', '/staff/library', '/staff/super-tools'],
  },
  {
    title: 'Rewards & Payments',
    paths: ['/staff/performance', '/staff/bank-details', '/staff/payments'],
  },
  {
    title: 'Communication & Profile',
    paths: ['/staff/messages', '/staff/profile'],
  },
];

const STUDENT_GROUPS = [
  {
    title: 'Academics',
    paths: ['/student/attendance', '/student/results', '/student/progress', '/student/subjects', '/student/cbt'],
  },
  {
    title: 'Tools & Connect',
    paths: ['/student/coach', '/student/zoom', '/student/resources', '/student/messages', '/student/profile'],
  },
];

const SUPERADMIN_GROUPS = [
  {
    title: 'Schools & Plans',
    paths: ['/superadmin/schools', '/superadmin/add-school', '/superadmin/subscriptions', '/superadmin/suspended', '/superadmin/disabled'],
  },
  {
    title: 'Platform & Tools',
    paths: ['/superadmin/admins', '/superadmin/ai', '/superadmin/sms-credits', '/superadmin/performance', '/superadmin/audit-logs', '/superadmin/platform-settings'],
  },
];

/**
 * Groups overflow or sidebar navigation items into logical sections for a role.
 * Preserves every input item, placing unrecognized paths in "Other".
 * @param {string=} role
 * @param {NavItem[]} items
 * @returns {NavGroup[]}
 */
export function groupNavItems(role, items = []) {
  if (!Array.isArray(items) || items.length === 0) return [];

  let defs = [];
  if (role === 'admin') defs = ADMIN_GROUPS;
  else if (role === 'staff') defs = STAFF_GROUPS;
  else if (role === 'student') defs = STUDENT_GROUPS;
  else if (role === 'superadmin') defs = SUPERADMIN_GROUPS;

  if (defs.length === 0) {
    return [{ title: 'Navigation', items }];
  }

  const byPath = new Map(items.map((item) => [item.path, item]));
  const used = new Set();
  /** @type {NavGroup[]} */
  const groups = [];

  for (const def of defs) {
    /** @type {NavItem[]} */
    const groupItems = [];
    for (const p of def.paths) {
      const match = byPath.get(p);
      if (match) {
        groupItems.push(match);
        used.add(p);
      }
    }
    if (groupItems.length > 0) {
      groups.push({ title: def.title, items: groupItems });
    }
  }

  const remaining = items.filter((item) => !used.has(item.path));
  if (remaining.length > 0) {
    groups.push({ title: groups.length > 0 ? 'More' : 'Navigation', items: remaining });
  }

  return groups;
}
