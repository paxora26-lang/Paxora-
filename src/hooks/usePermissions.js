import { useSchoolAuth } from '@/lib/schoolAuth';
import { useSchoolPlan } from '@/hooks/useSchoolPlan';
import { useBranches } from '@/hooks/useBranches';
import {
  canAccessPath, ADMIN_PATH_FEATURE_MAP, STAFF_PATH_FEATURE_MAP, STAFF_ROLE_LABELS,
} from '@/lib/permissions';

/**
 * Central permission hook — combines role + plan + branch context
 * into a single API for menu visibility and feature gating.
 *
 * Usage:
 *   const { can, isFeatureAvailable, staffRole } = usePermissions();
 *   if (can('/admin/settings')) showMenuItem();
 */
export function usePermissions() {
  const { currentUser } = useSchoolAuth();
  const { plan, isFeatureAvailable: planIsAvailable } = useSchoolPlan();
  const { hasBranches } = useBranches();

  const role = currentUser?.role || null;
  const staffRole = currentUser?.staff_role || null;

  // Check if the current user can access a given path (role + plan + branch)
  const can = (path) => {
    if (!canAccessPath(role, staffRole, path)) return false;
    if (path === '/admin/branches' && !hasBranches) return false;
    const featureKey = ADMIN_PATH_FEATURE_MAP[path] || STAFF_PATH_FEATURE_MAP[path];
    if (featureKey) return planIsAvailable(featureKey);
    return true;
  };

  // Check if a feature is available under the current plan (uses existing planConfig)
  const isFeatureAvailable = (feature) => planIsAvailable(feature);

  // Check role-based path access (without plan gating)
  const canAccessRoute = (path) => canAccessPath(role, staffRole, path);

  const isAdmin = role === 'admin';
  const isViceAdmin = role === 'admin' && staffRole === 'vice_admin';
  const isStaff = role === 'staff';
  const isStudent = role === 'student';
  const isParent = role === 'parent';

  return {
    role,
    staffRole,
    staffRoleLabel: STAFF_ROLE_LABELS[staffRole] || (isStaff ? 'Teacher' : ''),
    plan,
    hasBranches,
    can,
    canAccessRoute,
    isFeatureAvailable,
    planIsAvailable,
    isAdmin,
    isViceAdmin,
    isStaff,
    isStudent,
    isParent,
    currentUser,
  };
}