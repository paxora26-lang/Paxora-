import { useEffect } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { base44 } from '@/api/base44Client';
import { useSchoolAuth } from '@/lib/schoolAuth';
import { getAllLimits } from '@/lib/subscriptionLimits';
import {
  isFeatureAvailable as _isFeatureAvailable,
  isPlanExpired as _isPlanExpired,
  computePlanExpiry,
} from '@/lib/planConfig';

// Guards against deactivating the same admin record more than once
// before the query invalidation lands across components.
let _deactivatedIds = new Set();

/**
 * The school's plan + limits live on the ADMIN SchoolUser record (set by
 * the platform owner via the Super Admin portal, not by the school admin).
 * That single record drives feature access, student/staff/parent/branch
 * limits, and portal expiry across every portal (students, staff, parents,
 * admin).
 */
export function useSchoolPlan() {
  const queryClient = useQueryClient();
  const { currentUser } = useSchoolAuth();
  const schoolId = currentUser?.school_id;
  const { data: adminUsers = [], isLoading } = useQuery({
    queryKey: ['school-plan-admin', schoolId || 'none'],
    queryFn: () => base44.entities.SchoolUser.filter({ role: 'admin' }),
    staleTime: 30000,
    enabled: !!schoolId,
  });

  const planUser = adminUsers?.[0] || null;
  const plan = planUser?.plan || 'none';

  // Limits are read from the admin SchoolUser — never hardcoded.
  const limits = getAllLimits(planUser);

  const start = planUser?.plan_start_date || planUser?.created_date;
  const expiry = planUser?.plan_expires_at || computePlanExpiry(plan, start);
  const isExpired = plan !== 'none' && !!expiry && new Date() >= new Date(expiry);
  const autoDeactivated = planUser?.auto_deactivated === true;
  const portalInactive = isExpired && autoDeactivated;

  // Auto-mark the admin record deactivated the moment the plan expires.
  // Cleared when the plan is renewed (auto_deactivated reset to false),
  // so a future expiry can trigger deactivation again.
  useEffect(() => {
    if (!planUser) return;
    if (!planUser.auto_deactivated) _deactivatedIds.delete(planUser.id);
    if (plan === 'none' || !isExpired || planUser.auto_deactivated) return;
    if (_deactivatedIds.has(planUser.id)) return;
    _deactivatedIds.add(planUser.id);
    base44.entities.SchoolUser.update(planUser.id, { auto_deactivated: true })
      .then(() => queryClient.invalidateQueries({ queryKey: ['school-plan-admin', schoolId || 'none'] }))
      .catch(() => { _deactivatedIds.delete(planUser.id); });
  }, [planUser, plan, isExpired, queryClient, schoolId]);

  const isFeatureAvailable = (feature) => _isFeatureAvailable({ plan }, feature);
  const isPlanExpired = () => _isPlanExpired({ plan, plan_expires_at: expiry });

  return {
    planUser,
    plan,
    limits,
    maxStudents: limits.students,
    maxStaff: limits.staff,
    maxParents: limits.parents,
    maxBranches: limits.branches,
    isExpired,
    portalInactive,
    isFeatureAvailable,
    isPlanExpired,
    isLoading,
  };
}