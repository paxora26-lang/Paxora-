import { useQuery } from '@tanstack/react-query';
import { base44 } from '@/api/base44Client';
import { useSchoolAuth } from '@/lib/schoolAuth.jsx';
import { supabaseCount } from '@/lib/supabaseClientRead';
import { getAllLimits, checkLimit, getUsagePercentage, getWarningLevel } from '@/lib/subscriptionLimits';

/**
 * Central hook for subscription limit enforcement.
 *
 * Fetches the school admin's configured limits and the current usage
 * counts for students, staff, parents, and branches via lightweight
 * exact-count HEAD/range queries (instead of downloading full rows).
 */
export function useSubscriptionLimits() {
  const { currentUser } = useSchoolAuth();
  const schoolId = currentUser?.school_id;

  const { data: adminUsers = [], isLoading: adminLoading } = useQuery({
    queryKey: ['school-plan-admin', schoolId || 'none'],
    queryFn: () => base44.entities.SchoolUser.filter({ role: 'admin' }),
    staleTime: 60000,
    enabled: !!schoolId,
  });

  const adminUser = adminUsers?.[0] || null;
  const limits = getAllLimits(adminUser);

  const { data: studentCount = 0 } = useQuery({
    queryKey: ['student-count', schoolId],
    queryFn: () => supabaseCount('Student', { schoolId }),
    staleTime: 120000,
    enabled: !!adminUser && !!schoolId,
  });

  const { data: staffCount = 0 } = useQuery({
    queryKey: ['staff-count', schoolId],
    queryFn: () => supabaseCount('StaffMember', { schoolId }),
    staleTime: 120000,
    enabled: !!adminUser && !!schoolId,
  });

  const { data: parentCount = 0 } = useQuery({
    queryKey: ['parent-count', schoolId],
    queryFn: () => supabaseCount('Parent', { schoolId }),
    staleTime: 120000,
    enabled: !!adminUser && !!schoolId,
  });

  const { data: branchCount = 0 } = useQuery({
    queryKey: ['branch-count', schoolId],
    queryFn: () => supabaseCount('Branch', { schoolId }),
    staleTime: 120000,
    enabled: !!adminUser && !!schoolId,
  });

  const usage = {
    students: studentCount,
    staff: staffCount,
    parents: parentCount,
    branches: branchCount,
  };

  const isLoading = adminLoading;

  const canCreate = (resource, count = 1) => {
    const labelMap = { students: 'student', staff: 'staff member', parents: 'parent', branches: 'branch' };
    const label = labelMap[resource] || resource;
    return checkLimit(usage[resource] || 0, limits[resource], count, label);
  };

  const getUsageData = (resource) => ({
    current: usage[resource] || 0,
    max: limits[resource] || 0,
    percentage: getUsagePercentage(usage[resource] || 0, limits[resource] || 0),
    level: getWarningLevel(usage[resource] || 0, limits[resource] || 0),
  });

  return {
    limits,
    usage,
    isLoading,
    canCreate,
    getUsageData,
    adminUser,
  };
}