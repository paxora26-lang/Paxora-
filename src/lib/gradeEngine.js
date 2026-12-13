/**
 * Central Grade Engine — all calculations flow through here.
 * Uses settings from SchoolSettings entity for dynamic configuration.
 */

export const DEFAULT_GRADING_SCALE = [
  { min: 70, max: 100, grade: 'A', remark: 'Excellent' },
  { min: 60, max: 69,  grade: 'B', remark: 'Very Good' },
  { min: 50, max: 59,  grade: 'C', remark: 'Good' },
  { min: 45, max: 49,  grade: 'D', remark: 'Pass' },
  { min: 40, max: 44,  grade: 'E', remark: 'Fair' },
  { min: 0,  max: 39,  grade: 'F', remark: 'Fail' },
];

export function getGrade(total, scale = DEFAULT_GRADING_SCALE) {
  const entry = scale.find(s => total >= s.min && total <= s.max);
  return entry ? { grade: entry.grade, remark: entry.remark } : { grade: 'F', remark: 'Fail' };
}

export function calcTotal(row, settings = {}) {
  const t1 = Number(row.test1) || 0;
  const t2 = Number(row.test2) || 0;
  const asgn = Number(row.assignment) || 0;
  const exam = Number(row.exam) || 0;
  return t1 + t2 + asgn + exam;
}

export function getMaxTotal(settings = {}) {
  return (settings.ca1_max || 10) + (settings.ca2_max || 20) + (settings.assignment_max || 10) + (settings.exam_max || 60);
}

export function calcAttendance(attendanceRecords) {
  const total = attendanceRecords.length;
  const present = attendanceRecords.filter(a => a.status === 'present').length;
  const absent = total - present;
  const percentage = total > 0 ? Math.round((present / total) * 100) : 0;
  return { total, present, absent, percentage };
}

export function computePosition(studentScores, allClassScores) {
  // studentScores: [{total}] for this student
  // allClassScores: Map of student_id -> [{total}] for all students in class
  const myTotal = studentScores.reduce((s, r) => s + (r.total || 0), 0);
  let rank = 1;
  for (const [sid, scores] of Object.entries(allClassScores)) {
    const otherTotal = scores.reduce((s, r) => s + (r.total || 0), 0);
    if (otherTotal > myTotal) rank++;
  }
  return rank;
}

export function computeCGPA(scores, maxTotal = 100) {
  if (!scores.length) return 0;
  const avg = scores.reduce((s, r) => s + (r.total || 0), 0) / scores.length;
  return Math.round((avg / maxTotal) * 4 * 10) / 10; // 4.0 scale
}

export function getGradeColor(grade) {
  switch (grade) {
    case 'A': return 'text-emerald-600';
    case 'B': return 'text-blue-600';
    case 'C': return 'text-yellow-600';
    case 'D': return 'text-orange-500';
    case 'E': return 'text-orange-600';
    case 'F': return 'text-red-600';
    default: return 'text-foreground';
  }
}