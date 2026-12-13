import { useQuery } from '@tanstack/react-query';
import { base44 } from '@/api/base44Client';
import { useSchoolAuth } from '@/lib/schoolAuth';

/**
 * Central hook for Branch Management state.
 */
export function useBranches() {
  const { currentUser } = useSchoolAuth();
  const schoolId = currentUser?.school_id;

  // Share the exact cache settings with useSchoolPlan and useSubscriptionLimits
  // so this query is not re-fetched redundantly on every route navigation.
  const { data: adminUsers = [] } = useQuery({
    queryKey: ['school-plan-admin', schoolId || 'none'],
    queryFn: () => base44.entities.SchoolUser.filter({ role: 'admin' }),
    staleTime: 60000,
    enabled: !!schoolId,
  });

  const admin = adminUsers[0];
  const hasBranches = admin?.has_branches === true;

  const { data: branches = [], isLoading: branchesLoading } = useQuery({
    queryKey: ['branches', schoolId],
    queryFn: () => base44.entities.Branch.list('-created_date', 200),
    enabled: !!schoolId,
    staleTime: 60000,
  });

  const defaultBranch = branches.find((b) => b.is_default === true);
  const defaultBranchId = defaultBranch?.id || null;

  const activeBranches = branches.filter((b) => b.status === 'active' && b.is_default !== true);
  const visibleBranches = branches.filter((b) => b.is_default !== true);

  return {
    hasBranches,
    branches,
    activeBranches,
    visibleBranches,
    schoolIdentifier: admin?.school_identifier || '',
    defaultBranchId,
    schoolId,
    isLoading: branchesLoading,
  };
}