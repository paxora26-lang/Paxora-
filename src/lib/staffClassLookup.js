import { supabaseRead } from '@/lib/supabaseClientRead';

/**
 * Loads the teacher's StaffMember record and all school Classes without
 * branch_id proxy injection so multi-branch teachers always see the classes
 * assigned to them across branches.
 */
export async function loadTeacherProfileAndClasses(currentUser) {
  if (!currentUser?.id || !currentUser?.school_id) {
    return { myStaff: null, classes: [] };
  }

  const schoolId = currentUser.school_id;
  const [byUserId, classes] = await Promise.all([
    supabaseRead('StaffMember', { filter: { user_id: currentUser.id }, schoolId, limit: 1 }),
    supabaseRead('Class', { sort: 'name', limit: 200, schoolId }),
  ]);

  let myStaff = byUserId?.[0] || null;
  if (!myStaff && currentUser.login_id) {
    const byEmail = await supabaseRead('StaffMember', {
      filter: { email: String(currentUser.login_id).toLowerCase() },
      schoolId,
      limit: 1,
    });
    myStaff = byEmail?.[0] || null;
  }

  return {
    myStaff,
    classes: Array.isArray(classes) ? classes : [],
  };
}
