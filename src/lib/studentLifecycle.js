// ─────────────────────────────────────────────────────────────────────────
// STUDENT LIFECYCLE — graduation, archiving, bulk delete, academic export.
//
// Reuses the existing Student entity + data proxy (school_id auto-injected).
// Graduation/archiving are SOFT status changes — historical scores, results,
// attendance and report cards are preserved untouched.
//
// Permanent deletion removes the student + related auth/score/attendance/
// payment records to avoid orphans, with audit logging.
// ─────────────────────────────────────────────────────────────────────────

import { base44 } from '@/api/base44Client';
import { deleteLoginRecordsBatch } from '@/lib/loginRecordCleanup';
import {
  logStudentGraduated, logStudentsBulkGraduated, logStudentArchived,
  logStudentsBulkDeleted,
} from '@/lib/systemAudit';
import { calcTotal, getGrade, DEFAULT_GRADING_SCALE } from '@/lib/gradeEngine';

/**
 * Detect whether a class is the terminal senior-secondary class (SS3).
 * Matches common naming: SS3, SSS3, SS 3, Grade 12, Year 12, 12th.
 */
export function isTerminalClass(classObj) {
  if (!classObj || classObj.section !== 'Senior Secondary') return false;
  const name = String(classObj.name || '').toLowerCase();
  return /ss\s*s?\s*3|grade\s*12|year\s*12|12th|sss\s*3/.test(name);
}

const BULK_CHUNK = 200;

/**
 * Mark students as Graduated (soft status change).  Historical data preserved.
 * @param {Array} students  — student records (need .id, .full_name, .admission_number)
 * @param {string} session  — academic session they graduated in
 * @param {Object} user     — current user (for audit)
 * @param {string} schoolIdentifier
 */
export async function graduateStudents(students, session, user, schoolIdentifier) {
  if (!students?.length) return { count: 0 };
  const ids = students.map(s => s.id);
  const updates = ids.map(id => ({
    id,
    enrollment_status: 'graduated',
    graduated_session: session || null,
  }));

  // bulkUpdate handles up to 500 per call; chunk for safety.
  for (let i = 0; i < updates.length; i += BULK_CHUNK) {
    await base44.entities.Student.bulkUpdate(updates.slice(i, i + BULK_CHUNK));
  }

  // Audit log (fire-and-forget, one summary entry + per-student is too noisy
  // for large batches, so one summary entry).
  await logStudentsBulkGraduated(user, students.length, session, schoolIdentifier);
  return { count: students.length };
}

/**
 * Archive students (soft status change).  Historical data preserved.
 */
export async function archiveStudents(students, user, schoolIdentifier) {
  if (!students?.length) return { count: 0 };
  const updates = students.map(s => ({
    id: s.id,
    enrollment_status: 'archived',
  }));
  for (let i = 0; i < updates.length; i += BULK_CHUNK) {
    await base44.entities.Student.bulkUpdate(updates.slice(i, i + BULK_CHUNK));
  }
  for (const s of students) {
    await logStudentArchived(user, s, schoolIdentifier);
  }
  return { count: students.length };
}

/**
 * Permanently delete students AND their related records (scores, attendance,
 * payments, auth users, login credentials).  Uses batched deleteMany for
 * performance — safe for hundreds of students without freezing the browser.
 *
 * @returns {Promise<{ deleted: number, failed: string[] }>}
 */
export async function bulkDeleteStudents(students, user, schoolIdentifier) {
  if (!students?.length) return { deleted: 0, failed: [] };

  const ids = students.map(s => s.id).filter(Boolean);
  const userIds = students.map(s => s.user_id).filter(Boolean);
  const loginIds = students.map(s => s.admission_number?.toLowerCase()).filter(Boolean);
  const failed = [];

  // 1. Delete related academic records (avoid orphans) — batched.
  try {
    if (ids.length) await base44.entities.Score.deleteMany({ student_id: { $in: ids } });
  } catch (e) { console.warn('[bulkDelete] scores cleanup failed', e?.message); }
  try {
    if (ids.length) await base44.entities.Attendance.deleteMany({ student_id: { $in: ids } });
  } catch (e) { console.warn('[bulkDelete] attendance cleanup failed', e?.message); }
  try {
    if (ids.length) await base44.entities.Payment.deleteMany({ student_id: { $in: ids } });
  } catch (e) { console.warn('[bulkDelete] payments cleanup failed', e?.message); }

  // 2. Delete the student records themselves — batched.
  try {
    if (ids.length) await base44.entities.Student.deleteMany({ id: { $in: ids } });
  } catch (e) {
    console.error('[bulkDelete] student delete failed', e?.message);
    failed.push(...ids);
  }

  // 3. Delete SchoolUser auth records.
  try {
    if (userIds.length) await base44.entities.SchoolUser.deleteMany({ id: { $in: userIds } });
  } catch (e) { console.warn('[bulkDelete] schooluser cleanup failed', e?.message); }

  // 4. Delete login credentials/indices (direct Supabase, batched).
  await deleteLoginRecordsBatch(loginIds);

  // 5. Audit log.
  const deleted = ids.length - failed.length;
  await logStudentsBulkDeleted(user, deleted, schoolIdentifier);

  return { deleted, failed };
}

/**
 * Build CSV rows for a Student Information export (demographic/enrollment).
 * One row per student.
 */
export function buildStudentInfoRows(students, classMap, deptMap) {
  return students.map(s => ({
    full_name: s.full_name || '',
    admission_number: s.admission_number || '',
    section: s.section || '',
    class_name: classMap[s.class_id] ? formatCls(classMap[s.class_id]) : '',
    department: s.department_id ? (deptMap[s.department_id]?.name || '') : '',
    email: s.email || '',
    gmail: s.gmail || '',
    enrollment_status: s.enrollment_status || 'active',
    graduated_session: s.graduated_session || '',
  }));
}

export const STUDENT_INFO_HEADERS = [
  'full_name', 'admission_number', 'section', 'class_name',
  'department', 'email', 'gmail', 'enrollment_status', 'graduated_session',
];

/**
 * Build CSV rows for an Academic Results export.
 * One row per student-per-subject, plus a summary row per student.
 *
 * @param {Array} students
 * @param {Array} scores   — pre-fetched scores for these students
 * @param {Array} subjects
 * @param {Object} settings
 * @param {Object} classMap
 * @param {Object} deptMap
 */
export function buildAcademicResultRows(students, scores, subjects, settings, classMap, deptMap) {
  const scale = (settings?.grading_scale?.length > 0) ? settings.grading_scale : DEFAULT_GRADING_SCALE;
  const subjectMap = Object.fromEntries(subjects.map(s => [s.id, s]));
  const rows = [];

  for (const student of students) {
    const myScores = scores.filter(sc => sc.student_id === student.id);
    const className = classMap[student.class_id] ? formatCls(classMap[student.class_id]) : '';
    const dept = student.department_id ? (deptMap[student.department_id]?.name || '') : '';

    if (myScores.length === 0) {
      rows.push({
        full_name: student.full_name || '',
        admission_number: student.admission_number || '',
        class_name: className,
        department: dept,
        session: '', term: '', subject: '',
        ca1: '', ca2: '', assignment: '', exam: '',
        total: '', grade: '', average: '',
      });
      continue;
    }

    // Group by session+term
    const groups = {};
    for (const sc of myScores) {
      const key = `${sc.session || ''}|${sc.term || ''}`;
      if (!groups[key]) groups[key] = [];
      groups[key].push(sc);
    }

    for (const [key, groupScores] of Object.entries(groups)) {
      const [session, term] = key.split('|');
      const totals = groupScores.map(sc => sc.total ?? calcTotal(sc, settings));
      const avg = totals.length ? Math.round(totals.reduce((a, b) => a + b, 0) / totals.length) : 0;
      const { grade: avgGrade } = getGrade(avg, scale);

      for (const sc of groupScores) {
        const total = sc.total ?? calcTotal(sc, settings);
        const { grade, remark } = getGrade(total, scale);
        rows.push({
          full_name: student.full_name || '',
          admission_number: student.admission_number || '',
          class_name: className,
          department: dept,
          session: session || '',
          term: term || '',
          subject: subjectMap[sc.subject_id]?.name || 'Unknown',
          ca1: sc.test1 ?? '',
          ca2: sc.test2 ?? '',
          assignment: sc.assignment ?? '',
          exam: sc.exam ?? '',
          total,
          grade,
          average: '',
        });
      }
      // Summary row for this session+term
      rows.push({
        full_name: student.full_name || '',
        admission_number: student.admission_number || '',
        class_name: className,
        department: dept,
        session: session || '',
        term: term || '',
        subject: '— SUMMARY —',
        ca1: '', ca2: '', assignment: '', exam: '',
        total: '', grade: avgGrade,
        average: `${avg}%`,
      });
    }
  }
  return rows;
}

export const ACADEMIC_RESULT_HEADERS = [
  'full_name', 'admission_number', 'class_name', 'department',
  'session', 'term', 'subject',
  'ca1', 'ca2', 'assignment', 'exam', 'total', 'grade', 'average',
];

function formatCls(c) {
  return c.section_letter ? `${c.name} ${c.section_letter}` : c.name;
}