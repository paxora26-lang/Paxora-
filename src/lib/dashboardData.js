// ─────────────────────────────────────────────────────────────────────────
// DASHBOARD DATA FETCHER — client-side (zero integration credits)
//
// Optimized for minimal payload and maximum concurrency:
// - Uses exact-count queries (`supabaseCount`) instead of downloading full tables
// - Uses column projection (`select`) on list queries
// - Keeps school_id + branch_id scoping intact for tenant isolation
// ─────────────────────────────────────────────────────────────────────────

import { base44 } from '@/api/base44Client';
import { supabaseCount, supabaseRead } from './supabaseClientRead';

function getSessionBranchId() {
  try {
    const raw = localStorage.getItem('school_auth_user');
    if (!raw) return null;
    return JSON.parse(raw)?.branch_id || null;
  } catch {
    return null;
  }
}

// Parse JSONB fields that may come back as strings from older sync records.
function parseJsonStrings(records) {
  for (const record of records || []) {
    if (!record || typeof record !== 'object') continue;
    for (const key of Object.keys(record)) {
      const val = record[key];
      if (typeof val === 'string' && val.length > 1 && (val[0] === '{' || val[0] === '[')) {
        try { record[key] = JSON.parse(val); } catch { /* keep original */ }
      }
    }
  }
  return records || [];
}

export async function fetchAdminDashboard(userId, schoolId) {
  if (!schoolId) return null;
  const today = new Date().toISOString().split('T')[0];
  const branchId = getSessionBranchId();
  const branchFilter = branchId ? { branch_id: branchId } : undefined;

  const [
    recentStudents,
    recentStaff,
    classCount,
    departmentCount,
    presentToday,
    absentToday,
    adminUsers,
    branches,
    supStudentCount,
    supStaffCount,
    supParentCount,
    supBranchCount,
    secPrimary,
    secJSS,
    secSSS,
  ] = await Promise.all([
    supabaseRead('Student', {
      filter: branchFilter,
      sort: '-created_date',
      limit: 5,
      schoolId,
      select: 'id,full_name,admission_number',
    }),
    supabaseRead('StaffMember', {
      filter: branchFilter,
      sort: '-created_date',
      limit: 6,
      schoolId,
      select: 'id,full_name,email',
    }),
    supabaseCount('Class', { filter: branchFilter, schoolId }),
    supabaseCount('Department', { schoolId }),
    supabaseCount('Attendance', { filter: { date: today, status: 'present', ...(branchFilter || {}) }, schoolId }),
    supabaseCount('Attendance', { filter: { date: today, status: 'absent', ...(branchFilter || {}) }, schoolId }),
    supabaseRead('SchoolUser', {
      filter: { role: 'admin' },
      limit: 1,
      schoolId,
      select: 'id,school_id,school_identifier,plan,plan_start_date,plan_expires_at,created_date,has_branches,auto_deactivated,max_students,max_staff,max_parents,max_branches',
    }),
    supabaseRead('Branch', {
      sort: '-created_date',
      limit: 200,
      schoolId,
      select: 'id,branch_name,status,is_default,created_date',
    }),
    supabaseCount('Student', { schoolId }),
    supabaseCount('StaffMember', { schoolId }),
    supabaseCount('Parent', { schoolId }),
    supabaseCount('Branch', { schoolId }),
    supabaseCount('Student', { filter: { section: 'Primary' }, schoolId }),
    supabaseCount('Student', { filter: { section: 'Junior Secondary' }, schoolId }),
    supabaseCount('Student', { filter: { section: 'Senior Secondary' }, schoolId }),
  ]);

  const activeBranches = (branches || []).filter((b) => b.status === 'active' && b.is_default !== true);
  /** @type {Record<string, number>} */
  const branchStudentCounts = {};
  if (activeBranches.length > 0) {
    await Promise.all(
      activeBranches.map(async (b) => {
        branchStudentCounts[b.id] = await supabaseCount('Student', { filter: { branch_id: b.id }, schoolId });
      })
    );
  }

  return {
    role: 'admin',
    students: recentStudents || [],
    studentCount: supStudentCount || 0,
    staff: recentStaff || [],
    staffCount: supStaffCount || 0,
    classCount: classCount || 0,
    departmentCount: departmentCount || 0,
    classes: [],
    departments: [],
    attendance: [],
    presentToday: presentToday || 0,
    absentToday: absentToday || 0,
    parentCount: supParentCount || 0,
    branchCount: supBranchCount || 0,
    adminUser: adminUsers?.[0] || null,
    branches: activeBranches,
    branchStudentCounts,
    sectionCounts: {
      Primary: secPrimary || 0,
      'Junior Secondary': secJSS || 0,
      'Senior Secondary': secSSS || 0,
    },
  };
}

export async function fetchStaffDashboard(userId, schoolId, loginId) {
  if (!schoolId || !userId) return null;
  const currentMonth = new Date().toISOString().slice(0, 7);
  const branchId = getSessionBranchId();
  const branchFilter = branchId ? { branch_id: branchId } : undefined;

  const [staffArr, classes, messages, myLogs, monthLogs, configArr] = await Promise.all([
    supabaseRead('StaffMember', {
      filter: { user_id: userId },
      limit: 1,
      schoolId,
      select: 'id,user_id,full_name,email,branch_id,department_id',
    }),
    supabaseRead('Class', {
      filter: branchFilter,
      sort: 'name',
      limit: 200,
      schoolId,
      select: 'id,name,section,class_teacher_id,branch_id',
    }),
    supabaseRead('Message', {
      sort: '-created_date',
      limit: 20,
      schoolId,
      select: 'id,title,body,target,created_date',
    }),
    supabaseRead('PointLog', {
      filter: { staff_user_id: userId },
      sort: '-created_date',
      limit: 250,
      schoolId,
      select: 'id,staff_user_id,points,month_key,created_date',
    }),
    supabaseRead('PointLog', {
      filter: { month_key: currentMonth },
      sort: '-created_date',
      limit: 200,
      schoolId,
      select: 'id,staff_user_id,points,month_key',
    }),
    supabaseRead('RewardConfig', {
      limit: 1,
      schoolId,
      select: 'id,enabled,max_monthly_bonus,bonus_levels',
    }),
  ]);

  let staffProfile = staffArr?.[0] || null;
  if (!staffProfile && loginId) {
    try {
      const byEmail = await supabaseRead('StaffMember', {
        filter: { email: String(loginId).toLowerCase().trim() },
        limit: 1,
        schoolId,
        select: 'id,user_id,full_name,email,branch_id,department_id',
      });
      staffProfile = byEmail?.[0] || null;
    } catch { /* keep null */ }
  }
  const classList = classes || [];

  let students = [];
  let assignedClass = null;
  if (staffProfile) {
    assignedClass = classList.find((c) => c.class_teacher_id === staffProfile.id);
    if (!assignedClass) {
      try {
        const classArr = await supabaseRead('Class', {
          filter: { class_teacher_id: staffProfile.id },
          limit: 1,
          schoolId,
          select: 'id,name,section,class_teacher_id,branch_id',
        });
        assignedClass = classArr?.[0] || null;
      } catch { /* keep null */ }
    }
    if (assignedClass) {
      students = await supabaseRead('Student', {
        filter: { class_id: assignedClass.id },
        sort: 'full_name',
        limit: 200,
        schoolId,
        select: 'id,full_name,admission_number,class_id',
      });
    }
  }

  return {
    role: 'staff',
    staffProfile,
    classes: classList,
    assignedClass,
    students: students || [],
    messages: messages || [],
    myLogs: myLogs || [],
    monthLogs: monthLogs || [],
    rewardConfig: configArr?.[0] || null,
  };
}

export async function fetchStudentDashboard(userId, schoolId) {
  if (!schoolId || !userId) return null;

  const studentArr = await supabaseRead('Student', {
    filter: { user_id: userId },
    limit: 1,
    schoolId,
    select: 'id,user_id,full_name,admission_number,class_id,department_id,branch_id,passport_url,section',
  });
  const student = studentArr?.[0] || null;

  if (!student) {
    return { role: 'student', student: null, myClass: null, myDept: null, attendance: [], scores: [], messages: [] };
  }

  const [classArr, deptArr, attendance, scores, messages] = await Promise.all([
    student.class_id
      ? supabaseRead('Class', { filter: { id: student.class_id }, limit: 1, schoolId, select: 'id,name,section' })
      : Promise.resolve([]),
    student.department_id
      ? supabaseRead('Department', { filter: { id: student.department_id }, limit: 1, schoolId, select: 'id,name' })
      : Promise.resolve([]),
    supabaseRead('Attendance', {
      filter: { student_id: student.id },
      sort: '-date',
      limit: 365,
      schoolId,
      select: 'id,student_id,date,status',
    }),
    supabaseRead('Score', {
      filter: { student_id: student.id },
      sort: '-created_date',
      limit: 200,
      schoolId,
      select: 'id,student_id,subject_id,total,grade,session,term,created_date',
    }),
    supabaseRead('Message', {
      filter: { target: { $in: ['all', 'students'] } },
      sort: '-created_date',
      limit: 15,
      schoolId,
      select: 'id,title,body,target,created_date',
    }),
  ]);

  return {
    role: 'student',
    student,
    myClass: classArr?.[0] || null,
    myDept: deptArr?.[0] || null,
    attendance: attendance || [],
    scores: scores || [],
    messages: messages || [],
  };
}

export async function fetchParentDashboard(userId, schoolId) {
  if (!schoolId || !userId) return null;

  const parentArr = await supabaseRead('Parent', {
    filter: { user_id: userId },
    limit: 1,
    schoolId,
    select: 'id,user_id,full_name,email,gmail,student_ids,branch_id',
  });
  const parent = parseJsonStrings(parentArr || [])?.[0] || null;

  if (!parent || !parent.student_ids || parent.student_ids.length === 0) {
    return { role: 'parent', parent, students: [], classes: [], scores: [], attendance: [], messages: [] };
  }

  const children = await supabaseRead('Student', {
    filter: { id: { $in: parent.student_ids } },
    sort: 'full_name',
    limit: 50,
    schoolId,
    select: 'id,full_name,admission_number,class_id,branch_id',
  });
  const childIds = (children || []).map((c) => c.id).filter(Boolean);
  const classIds = [...new Set((children || []).map((c) => c.class_id).filter(Boolean))];

  const [classes, scores, attendance, messages] = await Promise.all([
    classIds.length > 0
      ? supabaseRead('Class', { filter: { id: { $in: classIds } }, limit: 100, schoolId, select: 'id,name,section' })
      : Promise.resolve([]),
    childIds.length > 0
      ? supabaseRead('Score', { filter: { student_id: { $in: childIds } }, sort: '-created_date', limit: 300, schoolId, select: 'id,student_id,total,created_date' })
      : Promise.resolve([]),
    childIds.length > 0
      ? supabaseRead('Attendance', { filter: { student_id: { $in: childIds } }, sort: '-date', limit: 500, schoolId, select: 'id,student_id,date,status' })
      : Promise.resolve([]),
    supabaseRead('Message', {
      filter: { target: { $in: ['all', 'students'] } },
      sort: '-created_date',
      limit: 10,
      schoolId,
      select: 'id,title,body,target,created_date',
    }),
  ]);

  return {
    role: 'parent',
    parent,
    students: children || [],
    classes: classes || [],
    scores: scores || [],
    attendance: attendance || [],
    messages: messages || [],
  };
}