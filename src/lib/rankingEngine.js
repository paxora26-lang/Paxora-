/**
 * Ranking Engine — eligibility-aware grading & ranking for multi-department schools.
 *
 * All three ranking scopes (overall class, department, subject) are computed
 * from the SAME underlying Score records. There is ONE authoritative score per
 * student-subject-session-term; rankings are derived views, never duplicated.
 *
 * Eligibility — a subject participates in a student's average/ranking only if:
 *   1. The subject's section matches the student's class section, AND
 *   2. The subject's department scope includes the student's department.
 *      General subjects (no department_ids and no department_id) apply to all.
 *
 * Rankings are by AVERAGE of eligible subjects (not raw total) so a student
 * with fewer subjects is not unfairly penalized.
 *
 * School isolation is enforced upstream by the data proxy (school_id injection
 * + RLS). This engine operates only on records already scoped to one school.
 */

import { calcTotal } from '@/lib/gradeEngine';

/** Section match between a subject and a class section. */
function sectionMatches(subject, classSection) {
  const s = subject.section;
  if (s === 'Both') return true;
  if (s === 'All Secondary') return classSection === 'Junior Secondary' || classSection === 'Senior Secondary';
  if (s === classSection) return true;
  // Legacy "Secondary" maps to both junior & senior
  if (s === 'Secondary') return classSection === 'Junior Secondary' || classSection === 'Senior Secondary';
  return false;
}

/**
 * A subject is eligible for a student when section matches AND department matches.
 * General subjects (no department_ids and no department_id) apply to all depts.
 */
export function isSubjectEligibleForStudent(subject, student, classObj) {
  if (!subject || !student) return false;
  if (subject.is_active === false) return false;
  const classSection = classObj?.section || student.section;
  if (!sectionMatches(subject, classSection)) return false;
  const deptIds = Array.isArray(subject.department_ids) ? subject.department_ids : [];
  const singleDept = subject.department_id;
  const isGeneral = deptIds.length === 0 && !singleDept;
  if (isGeneral) return true;
  const studentDept = student.department_id;
  if (!studentDept) return false;
  if (deptIds.length > 0) return deptIds.includes(studentDept);
  return singleDept === studentDept;
}

export function getStudentEligibleSubjects(student, subjects, classObj) {
  return (subjects || []).filter(sub => isSubjectEligibleForStudent(sub, student, classObj));
}

/**
 * Rank a student within a set of entries using the configured tie method.
 * @param {string} studentId
 * @param {Array<{studentId, value}>} entries — must include the target student
 * @param {'standard'|'dense'|'modified'} tieMethod
 *   standard  → 1, 1, 3  (competition, default)
 *   dense     → 1, 1, 2
 *   modified  → 1, 2, 3  (ordinal)
 * @returns {{rank, outOf}}
 */
function rankStudent(studentId, entries, tieMethod) {
  const entry = entries.find(e => e.studentId === studentId);
  if (!entry) return { rank: null, outOf: entries.length };
  const myValue = entry.value;
  const greater = entries.filter(e => e.value > myValue);
  let rank;
  if (tieMethod === 'dense') {
    rank = new Set(greater.map(e => e.value)).size + 1;
  } else if (tieMethod === 'modified') {
    const sorted = [...entries].sort((a, b) => b.value - a.value);
    rank = sorted.findIndex(e => e.studentId === studentId) + 1;
  } else {
    rank = greater.length + 1; // standard competition
  }
  return { rank, outOf: entries.length };
}

/**
 * Compute all three ranking scopes for one student from shared score data.
 *
 * @returns {{
 *   eligibleScores, totalScore, average,
 *   overallPosition:    {rank, outOf},
 *   departmentPosition: {rank, outOf},
 *   subjectPositions:   Record<string, {rank: number|null, outOf: number}>
 * }}
 */
export function computeRankings({ student, classObj, classStudents, allScores, subjects, settings }) {
  const tieMethod = settings?.ranking_tie_method || 'standard';
  const minCompletionPct = Number(settings?.ranking_min_completion_pct) || 0;

  const eligibleIdsByStudent = {};
  const avgByStudent = {};
  const completionByStudent = {};

  for (const s of classStudents) {
    const eligibleSubs = getStudentEligibleSubjects(s, subjects, classObj);
    const eligibleIds = new Set(eligibleSubs.map(x => x.id));
    eligibleIdsByStudent[s.id] = eligibleIds;
    const myScores = (allScores || []).filter(sc => sc.student_id === s.id && eligibleIds.has(sc.subject_id));
    const total = myScores.reduce((sum, sc) => sum + (sc.total ?? calcTotal(sc, settings) ?? 0), 0);
    const cnt = myScores.length;
    avgByStudent[s.id] = cnt ? total / cnt : 0;
    completionByStudent[s.id] = { scored: cnt, expected: eligibleIds.size };
  }

  // A student is rankable when they have at least one eligible score and meet
  // the configured minimum completion threshold.
  const isRankable = (sid) => {
    const c = completionByStudent[sid];
    if (!c || c.scored === 0) return false;
    if (minCompletionPct > 0 && c.expected > 0) {
      return (c.scored / c.expected) * 100 >= minCompletionPct;
    }
    return true;
  };

  // ── Overall class position (all rankable students in the class) ──
  const overallEntries = classStudents
    .filter(s => isRankable(s.id))
    .map(s => ({ studentId: s.id, value: avgByStudent[s.id] }));
  const overallPosition = rankStudent(student.id, overallEntries, tieMethod);

  // ── Department position (rankable students in the same department) ──
  const deptStudents = classStudents.filter(s => s.department_id === student.department_id);
  const deptEntries = deptStudents
    .filter(s => isRankable(s.id))
    .map(s => ({ studentId: s.id, value: avgByStudent[s.id] }));
  const departmentPosition = rankStudent(student.id, deptEntries, tieMethod);

  // ── Subject positions (per subject, among eligible students with a score) ──
  /** @type {Record<string, { rank: number | null, outOf: number }>} */
  const subjectPositions = {};
  const myScores = (allScores || []).filter(sc => sc.student_id === student.id);
  for (const sc of myScores) {
    const subject = (subjects || []).find(x => x.id === sc.subject_id);
    if (!subject) continue;
    const eligibleStudentIds = new Set(
      classStudents.filter(s => isSubjectEligibleForStudent(subject, s, classObj)).map(s => s.id)
    );
    const subjectEntries = (allScores || [])
      .filter(x => x.subject_id === sc.subject_id && eligibleStudentIds.has(x.student_id))
      .map(x => ({ studentId: x.student_id, value: x.total ?? calcTotal(x, settings) ?? 0 }));
    subjectPositions[sc.subject_id] = rankStudent(student.id, subjectEntries, tieMethod);
  }

  const myEligibleIds = eligibleIdsByStudent[student.id] || new Set();
  const eligibleScores = myScores.filter(sc => myEligibleIds.has(sc.subject_id));
  const totalScore = eligibleScores.reduce((sum, sc) => sum + (sc.total ?? calcTotal(sc, settings) ?? 0), 0);
  const average = eligibleScores.length ? Math.round(totalScore / eligibleScores.length) : 0;

  return {
    eligibleScores,
    totalScore,
    average,
    overallPosition,
    departmentPosition,
    subjectPositions,
  };
}