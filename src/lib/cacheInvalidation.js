/**
 * Centralized React Query cache invalidation.
 *
 * Every page that creates, updates, or deletes an entity MUST call the
 * matching helper below.  This ensures ALL pages that display that entity
 * — dashboards, management tables, subscription usage widgets, count
 * badges — refresh immediately.  Without this, each page uses its own
 * query key and invalidating one leaves the others stale for up to 5
 * minutes (the default staleTime).
 *
 * Usage:
 *   import { invalidateStudents } from '@/lib/cacheInvalidation';
 *   invalidateStudents(queryClient);
 */

export function invalidateStudents(queryClient) {
  queryClient.invalidateQueries({ queryKey: ['students-all'] });
  queryClient.invalidateQueries({ queryKey: ['students-paginated'] });
  queryClient.invalidateQueries({ queryKey: ['dashboard-students'] });
  queryClient.invalidateQueries({ queryKey: ['student-count'] });
  queryClient.invalidateQueries({ queryKey: ['school-users'] });
}

export function invalidateStaff(queryClient) {
  queryClient.invalidateQueries({ queryKey: ['staff-all'] });
  queryClient.invalidateQueries({ queryKey: ['staff-paginated'] });
  queryClient.invalidateQueries({ queryKey: ['dashboard-staff'] });
  queryClient.invalidateQueries({ queryKey: ['staff-count'] });
  queryClient.invalidateQueries({ queryKey: ['staff'] });
  queryClient.invalidateQueries({ queryKey: ['school-users'] });
  queryClient.invalidateQueries({ queryKey: ['classes'] });
}

export function invalidateParents(queryClient) {
  queryClient.invalidateQueries({ queryKey: ['parents-all'] });
  queryClient.invalidateQueries({ queryKey: ['parents-paginated'] });
  queryClient.invalidateQueries({ queryKey: ['parents'] });
  queryClient.invalidateQueries({ queryKey: ['parent-count'] });
  queryClient.invalidateQueries({ queryKey: ['school-users'] });
}

export function invalidateClasses(queryClient) {
  queryClient.invalidateQueries({ queryKey: ['classes'] });
}

export function invalidateDepartments(queryClient) {
  queryClient.invalidateQueries({ queryKey: ['departments'] });
}

export function invalidateAttendance(queryClient) {
  queryClient.invalidateQueries({ queryKey: ['attendance-today'] });
}

export function invalidateBranches(queryClient) {
  queryClient.invalidateQueries({ queryKey: ['branch-count'] });
  queryClient.invalidateQueries({ queryKey: ['branches'] });
}