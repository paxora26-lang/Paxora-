import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { base44 } from '@/api/base44Client';
import { useSchoolAuth } from '@/lib/schoolAuth';
import { calcTotal, calcAttendance, getGrade, DEFAULT_GRADING_SCALE } from '@/lib/gradeEngine';
import { computeRankings } from '@/lib/rankingEngine';

/**
 * Hook to compute a complete result for one student.
 *
 * Uses the centralized ranking engine (src/lib/rankingEngine) which:
 *  - filters each student's scores to only ELIGIBLE subjects (section + department)
 *  - computes average from eligible subjects only (not raw total)
 *  - produces THREE independent ranking scopes from the same Score data:
 *      overallPosition   — rank within the whole class
 *      departmentPosition — rank within the class + same department
 *      subjectPositions   — rank per subject among eligible students
 *
 * Position ranking uses the HISTORICAL class (class_id recorded on the score
 * records, not the student's current class) so a promoted student's old report
 * ranks them against their former classmates.
 *
 * School isolation is enforced by the data proxy (school_id auto-injected).
 */
export function useResultData({ studentId, student: passedStudent, classId, session, term, settings }) {
  const scale = (settings?.grading_scale?.length > 0) ? settings.grading_scale : DEFAULT_GRADING_SCALE;
  const { currentUser } = useSchoolAuth();

  // 1. The student's scores for this session/term.
  const { data: myScores = [] } = useQuery({
    queryKey: ['student-result-scores', studentId, session, term],
    queryFn: () => base44.entities.Score.filter({ student_id: studentId, session, term }),
    enabled: !!studentId && !!session && !!term,
  });

  // 2. Historical class id (from the score records, not the student's current class).
  const resultClassId = useMemo(() => myScores?.[0]?.class_id || classId || null, [myScores, classId]);

  // 3. ALL scores in the historical class for this session/term — ranking peers.
  const { data: classScores = [] } = useQuery({
    queryKey: ['student-result-class-scores', resultClassId, session, term],
    queryFn: () => base44.entities.Score.filter({ class_id: resultClassId, session, term }),
    enabled: !!resultClassId && !!session && !!term,
  });

  // 4. Student records for everyone who has a score in this class — needed for
  //    department_id (department + subject ranking). Derived from classScores so
  //    promoted students are still ranked against their former classmates.
  const classStudentIds = useMemo(
    () => [...new Set((classScores || []).map(sc => sc.student_id))],
    [classScores]
  );
  const { data: classStudents = [] } = useQuery({
    queryKey: ['class-students-by-ids', classStudentIds.join(',')],
    queryFn: () => classStudentIds.length ? base44.entities.Student.filter({ id: { $in: classStudentIds } }) : [],
    enabled: classStudentIds.length > 0,
  });

  // 5. The historical class object (for section-based eligibility).
  const { data: classArr = [] } = useQuery({
    queryKey: ['class', 'byId', resultClassId],
    queryFn: () => resultClassId ? base44.entities.Class.filter({ id: resultClassId }, undefined, 1) : [],
    enabled: !!resultClassId,
  });
  const classObj = classArr?.[0] || null;

  // 6. The target student record (for department_id) — skip fetch if passed in.
  const { data: studentArr = [] } = useQuery({
    queryKey: ['student', 'byId', studentId],
    queryFn: () => studentId ? base44.entities.Student.filter({ id: studentId }, undefined, 1) : [],
    enabled: !!studentId && !passedStudent,
  });
  const student = passedStudent || studentArr?.[0] || null;

  // 7. Subjects for name enrichment + eligibility.
  const { data: subjects = [] } = useQuery({
    queryKey: ['subjects'],
    queryFn: () => base44.entities.Subject.list(),
    staleTime: 60000,
  });

  // 8. Attendance for this student.
  const { data: myAttendance = [] } = useQuery({
    queryKey: ['attendance', studentId],
    queryFn: () => base44.entities.Attendance.filter({ student_id: studentId }, '-date', 1000),
    enabled: !!studentId,
  });

  // Compute all three rankings via the engine.
  const rankings = useMemo(() => {
    if (!student || !classObj || !classStudents.length || !classScores.length) return null;
    return computeRankings({
      student, classObj, classStudents, allScores: classScores, subjects, settings,
    });
  }, [student, classObj, classStudents, classScores, subjects, settings]);

  // Enrich the ELIGIBLE scores (only subjects the student is eligible for).
  const enrichedScores = useMemo(() => {
    const eligible = rankings?.eligibleScores || [];
    return eligible.map(sc => {
      const total = sc.total ?? calcTotal(sc, settings);
      const { grade, remark } = getGrade(total, scale);
      return {
        ...sc, total,
        grade: sc.grade || grade,
        remark: sc.remark || remark,
        subjectName: subjects.find(s => s.id === sc.subject_id)?.name || 'Unknown',
      };
    });
  }, [rankings, subjects, scale, settings]);

  const totalScore = rankings?.totalScore ?? 0;
  const average = rankings?.average ?? 0;
  const attendanceSummary = useMemo(() => calcAttendance(myAttendance), [myAttendance]);

  const overallPosition = rankings?.overallPosition ?? null;
  const departmentPosition = rankings?.departmentPosition ?? null;
  const subjectPositions = rankings?.subjectPositions ?? {};

  // Backward-compat: a single `position` value (overall rank) for any consumer
  // that still reads the old field.
  const position = overallPosition?.rank ?? null;

  return {
    enrichedScores, totalScore, average, attendanceSummary,
    overallPosition, departmentPosition, subjectPositions,
    position, resultClassId,
  };
}