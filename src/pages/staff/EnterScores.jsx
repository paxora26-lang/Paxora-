import React, { useState, useEffect, useRef } from 'react';
import { useQuery, useQueryClient, useMutation } from '@tanstack/react-query';
import { base44 } from '@/api/base44Client';
import { useSchoolAuth } from '@/lib/schoolAuth.jsx';
import { useSchoolSettings } from '@/hooks/useSchoolSettings';
import { calcTotal, getGrade, DEFAULT_GRADING_SCALE } from '@/lib/gradeEngine';
import { getRelevantSubjects } from '@/lib/subjectUtils';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { AlertCircle, Save, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { awardPoints } from '@/lib/performanceRewards';
import PageHeader from '@/components/shared/PageHeader';
import SessionSelect from '@/components/shared/SessionSelect';
import { useSessions } from '@/hooks/useSessions';
import { formatClassName } from '@/lib/classUtils';
import { loadTeacherProfileAndClasses } from '@/lib/staffClassLookup';

export default function EnterScores() {
  const { currentUser } = useSchoolAuth();
  const queryClient = useQueryClient();
  const { settings } = useSchoolSettings();
  const { activeSessionName } = useSessions();
  const [session, setSession] = useState('');
  const [term, setTerm] = useState('First Term');
  const effectiveSession = session || activeSessionName;
  const [selectedSubject, setSelectedSubject] = useState('');
  const [rows, setRows] = useState({});
  const [saving, setSaving] = useState(false);
  const selectionKey = `${selectedSubject}|${effectiveSession}|${term}`;
  const lastSelectionKey = useRef('');

  const scale = (settings?.grading_scale?.length > 0) ? settings.grading_scale : DEFAULT_GRADING_SCALE;

  // Load teacher profile + all school classes without branch_id proxy filtering.
  const { data: teacherLookup } = useQuery({
    queryKey: ['staff-profile-classes', currentUser?.id, currentUser?.school_id],
    queryFn: () => loadTeacherProfileAndClasses(currentUser),
    enabled: !!currentUser?.id,
  });

  const myProfile = teacherLookup?.myStaff || null;
  const classes = teacherLookup?.classes || [];
  const assignedClass = myProfile ? classes.find(c => c.class_teacher_id === myProfile.id) : null;

  // Load ONLY students in the assigned class (~30-50) instead of all
  // students in the school (potentially thousands).
  const { data: students = [] } = useQuery({
    queryKey: ['students', 'byClass', assignedClass?.id],
    queryFn: () => base44.entities.Student.filter({ class_id: assignedClass?.id }),
    enabled: !!assignedClass?.id,
  });
  const { data: subjects = [] } = useQuery({ queryKey: ['subjects'], queryFn: () => base44.entities.Subject.list('name', 200) });
  const { data: scores = [] } = useQuery({
    queryKey: ['scores', assignedClass?.id, effectiveSession, term],
    queryFn: () => base44.entities.Score.filter({ class_id: assignedClass?.id, session: effectiveSession, term }),
    enabled: !!assignedClass?.id && !!effectiveSession,
  });

  const myStudents = students;

  const sampleStudent = myStudents[0];
  const relevantSubjects = getRelevantSubjects(subjects, assignedClass, sampleStudent);

  useEffect(() => {
    if (!selectedSubject || myStudents.length === 0) return;

    if (lastSelectionKey.current !== selectionKey) {
      // Selection changed — full reset from current scores data.  When
      // scores finish loading for the new selection, scores.length changes
      // and the merge branch below fills in the saved values.
      lastSelectionKey.current = selectionKey;
      const init = {};
      myStudents.forEach(s => {
        const existing = scores.find(sc => sc.student_id === s.id && sc.subject_id === selectedSubject && sc.session === effectiveSession && sc.term === term);
        init[s.id] = {
          id: existing?.id || null,
          test1: existing?.test1 ?? '',
          test2: existing?.test2 ?? '',
          assignment: existing?.assignment ?? '',
          exam: existing?.exam ?? '',
        };
      });
      setRows(init);
    } else {
      // Scores refetched (same selection — e.g. after a save).  Only merge
      // in IDs / saved values for rows that don't have them yet; never
      // overwrite values the user is currently editing.
      setRows(prev => {
        let changed = false;
        const next = { ...prev };
        myStudents.forEach(s => {
          const existing = scores.find(sc => sc.student_id === s.id && sc.subject_id === selectedSubject && sc.session === effectiveSession && sc.term === term);
          if (!next[s.id]) {
            next[s.id] = {
              id: existing?.id || null,
              test1: existing?.test1 ?? '',
              test2: existing?.test2 ?? '',
              assignment: existing?.assignment ?? '',
              exam: existing?.exam ?? '',
            };
            changed = true;
          } else if (existing && !next[s.id].id) {
            const hasUserInput = ['test1', 'test2', 'assignment', 'exam'].some(f => next[s.id][f] !== '' && next[s.id][f] != null);
            if (!hasUserInput) {
              next[s.id] = {
                id: existing.id,
                test1: existing.test1 ?? '',
                test2: existing.test2 ?? '',
                assignment: existing.assignment ?? '',
                exam: existing.exam ?? '',
              };
            } else {
              next[s.id] = { ...next[s.id], id: existing.id };
            }
            changed = true;
          }
        });
        return changed ? next : prev;
      });
    }
  }, [selectedSubject, effectiveSession, term, scores.length, myStudents.length]);

  // ── Optimistic save — scores cache updates instantly, rolls back on error ──
  const saveScoresMutation = useMutation({
    mutationFn: /** @param {{ rowsToUpdate: any[], rowsToCreate: any[], optimisticScores: any[], scoresKey: any[] }} vars */ async ({ rowsToUpdate, rowsToCreate }) => {
      if (rowsToUpdate.length > 0) await base44.entities.Score.bulkUpdate(rowsToUpdate);
      let created = [];
      if (rowsToCreate.length > 0) created = await base44.entities.Score.bulkCreate(rowsToCreate);
      return { created };
    },
    onMutate: async ({ scoresKey, optimisticScores }) => {
      await queryClient.cancelQueries({ queryKey: ['scores'] });
      const snapshot = queryClient.getQueryData(scoresKey);
      queryClient.setQueryData(scoresKey, /** @param {any[] | undefined} old */ (old) => {
        const map = new Map((old || []).map((sc) => [sc.student_id + '|' + sc.subject_id, sc]));
        for (const ns of optimisticScores) {
          const k = ns.student_id + '|' + ns.subject_id;
          const prev = map.get(k);
          map.set(k, prev ? { ...prev, ...ns } : ns);
        }
        return Array.from(map.values());
      });
      return { snapshot, scoresKey };
    },
    onError: (err, _p, ctx) => {
      if (ctx && ctx.snapshot !== undefined) queryClient.setQueryData(ctx.scoresKey, ctx.snapshot);
      toast.error(err?.message || 'Could not save scores');
    },
    onSuccess: async ({ created }) => {
      // Update local rows with the newly assigned IDs so the next save uses
      // bulkUpdate (not bulkCreate) — prevents duplicate / lost scores.
      setRows((prev) => {
        const next = { ...prev };
        for (const rec of created) {
          if (rec.student_id && next[rec.student_id]) next[rec.student_id] = { ...next[rec.student_id], id: rec.id };
        }
        return next;
      });
      queryClient.invalidateQueries({ queryKey: ['scores'] });
      queryClient.invalidateQueries({ queryKey: ['student-result'] });
      toast.success('Scores saved');
      try {
        await awardPoints(currentUser, 'student_result_uploaded', assignedClass.id + ':' + selectedSubject + ':' + effectiveSession + ':' + term, new Date().toISOString().split('T')[0]);
        queryClient.invalidateQueries({ queryKey: ['myPointLogs'] });
      } catch {}
    },
  });

  const handleSave = () => {
    if (!assignedClass?.id || !selectedSubject) {
      toast.error('Select a subject first');
      return;
    }
    const maxCA1 = settings?.ca1_max || 10;
    const maxCA2 = settings?.ca2_max || 20;
    const maxAsgn = settings?.assignment_max || 10;
    const maxExam = settings?.exam_max || 60;
    const limits = [
      { key: 'test1', label: 'CA1', max: maxCA1 },
      { key: 'test2', label: 'CA2', max: maxCA2 },
      { key: 'assignment', label: 'Assignment', max: maxAsgn },
      { key: 'exam', label: 'Exam', max: maxExam },
    ];
    for (const student of myStudents) {
      const row = rows[student.id];
      if (!row) continue;
      for (const { key, label, max } of limits) {
        if (row[key] !== '' && row[key] != null) {
          const val = Number(row[key]);
          if (!Number.isFinite(val) || val < 0 || val > max) {
            toast.error(`${student.full_name}: ${label} must be between 0 and ${max}`);
            return;
          }
        }
      }
    }

    setSaving(true);
    const numOrNull = (v) => (v === '' || v == null) ? null : Number(v);
    const batchRows = myStudents
      .map(student => {
        const row = rows[student.id];
        if (!row) return null;
        const t1 = numOrNull(row.test1);
        const t2 = numOrNull(row.test2);
        const asgn = numOrNull(row.assignment);
        const exm = numOrNull(row.exam);
        const allEmpty = t1 == null && t2 == null && asgn == null && exm == null;
        if (allEmpty && !row.id) return null;
        const total = calcTotal(row, settings);
        const { grade, remark } = getGrade(total, scale);
        return {
          id: row.id || null,
          student_id: student.id,
          test1: t1, test2: t2, assignment: asgn, exam: exm,
          total: allEmpty ? null : total,
          grade: allEmpty ? null : grade,
          remark: allEmpty ? null : remark,
        };
      })
      .filter(Boolean);
    const rowsToUpdate = batchRows.filter(r => r.id);
    const rowsToCreate = batchRows.filter(r => !r.id).map(r => ({
      student_id: r.student_id,
      test1: r.test1, test2: r.test2, assignment: r.assignment, exam: r.exam,
      total: r.total, grade: r.grade, remark: r.remark,
      class_id: assignedClass.id,
      subject_id: selectedSubject,
      session: effectiveSession,
      term,
    }));
    const optimisticScores = batchRows.map(r => ({
      student_id: r.student_id, subject_id: selectedSubject, session: effectiveSession, term,
      class_id: assignedClass.id,
      test1: r.test1, test2: r.test2, assignment: r.assignment, exam: r.exam,
      total: r.total, grade: r.grade, remark: r.remark,
    }));
    const scoresKey = ['scores', assignedClass?.id, effectiveSession, term];
    saveScoresMutation.mutateAsync({ rowsToUpdate, rowsToCreate, optimisticScores, scoresKey })
      .catch(() => {})
      .finally(() => setSaving(false));
  };

  if (!assignedClass) {
    return (
      <div className="p-12 text-center">
        <AlertCircle className="w-10 h-10 text-muted-foreground mx-auto mb-3" />
        <p className="font-medium">No Class Assigned</p>
        <p className="text-sm text-muted-foreground mt-1">You must be a class teacher to enter scores.</p>
      </div>
    );
  }

  const ca1Max = settings?.ca1_max || 10;
  const ca2Max = settings?.ca2_max || 20;
  const asgnMax = settings?.assignment_max || 10;
  const examMax = settings?.exam_max || 60;

  return (
    <div className="space-y-6">
      <PageHeader title="Enter Scores" subtitle={<span>Class: <span className="font-medium text-primary">{formatClassName(assignedClass)}</span></span>} />

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="space-y-2">
          <Label>Session</Label>
          <SessionSelect value={effectiveSession} onValueChange={setSession} />
        </div>
        <div className="space-y-2">
          <Label>Term</Label>
          <Select value={term} onValueChange={setTerm}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="First Term">First Term</SelectItem>
              <SelectItem value="Second Term">Second Term</SelectItem>
              <SelectItem value="Third Term">Third Term</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-2">
          <Label>Subject</Label>
          <Select value={selectedSubject} onValueChange={setSelectedSubject}>
            <SelectTrigger><SelectValue placeholder="Select subject" /></SelectTrigger>
            <SelectContent className="max-h-60 overflow-y-auto">
              {relevantSubjects.map(s => <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
      </div>

      {/* Score scheme hint */}
      <div className="flex flex-wrap gap-2 text-xs text-muted-foreground">
        <span className="bg-muted px-2 py-1 rounded">CA1: max {ca1Max}</span>
        <span className="bg-muted px-2 py-1 rounded">CA2: max {ca2Max}</span>
        <span className="bg-muted px-2 py-1 rounded">Assignment: max {asgnMax}</span>
        <span className="bg-muted px-2 py-1 rounded">Exam: max {examMax}</span>
        <span className="bg-primary/10 text-primary px-2 py-1 rounded font-medium">Total: {ca1Max + ca2Max + asgnMax + examMax}</span>
      </div>

      {selectedSubject && myStudents.length > 0 && (
        <>
          {/* Mobile score entry cards */}
          <div className="md:hidden space-y-3">
            {myStudents.map(s => {
              const row = rows[s.id] || {};
              const hasAnyScore = ['test1', 'test2', 'assignment', 'exam'].some(f => row[f] !== '' && row[f] != null);
              const total = calcTotal(row, settings);
              const { grade, remark } = hasAnyScore ? getGrade(total, scale) : { grade: null, remark: null };
              return (
                <div key={s.id} className="bg-card rounded-2xl border border-border p-4 space-y-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="font-semibold text-sm text-foreground truncate">{s.full_name}</p>
                      <p className="text-xs text-muted-foreground mt-0.5">
                        {hasAnyScore ? `${remark || 'Scored'}` : 'Not entered yet'}
                      </p>
                    </div>
                    <div className="text-right shrink-0">
                      <p className="text-base font-bold text-primary tabular-nums leading-none">
                        {hasAnyScore ? total : '—'}
                      </p>
                      <p className={`text-xs font-semibold mt-1 ${grade === 'A' ? 'text-emerald-600' : grade === 'F' ? 'text-red-500' : 'text-muted-foreground'}`}>
                        {hasAnyScore ? `Grade ${grade}` : '—'}
                      </p>
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-2.5">
                    {[
                      { field: 'test1', label: 'CA1', max: ca1Max },
                      { field: 'test2', label: 'CA2', max: ca2Max },
                      { field: 'assignment', label: 'Asgn', max: asgnMax },
                      { field: 'exam', label: 'Exam', max: examMax },
                    ].map(({ field, label, max }) => (
                      <div key={field} className="space-y-1">
                        <label className="text-[11px] font-medium text-muted-foreground flex items-center justify-between">
                          <span>{label}</span>
                          <span className="tabular-nums">/{max}</span>
                        </label>
                        <Input
                          type="number"
                          min="0"
                          max={max}
                          inputMode="decimal"
                          className="h-11 rounded-xl text-center tabular-nums"
                          value={row[field] ?? ''}
                          onChange={e => setRows(p => ({ ...p, [s.id]: { ...p[s.id], [field]: e.target.value } }))}
                        />
                      </div>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Desktop table */}
          <div className="hidden md:block overflow-x-auto bg-card rounded-2xl border border-border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Student</TableHead>
                  <TableHead>CA1 <span className="text-xs text-muted-foreground">/{ca1Max}</span></TableHead>
                  <TableHead>CA2 <span className="text-xs text-muted-foreground">/{ca2Max}</span></TableHead>
                  <TableHead>Asgn <span className="text-xs text-muted-foreground">/{asgnMax}</span></TableHead>
                  <TableHead>Exam <span className="text-xs text-muted-foreground">/{examMax}</span></TableHead>
                  <TableHead>Total</TableHead>
                  <TableHead>Grade</TableHead>
                  <TableHead>Remark</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {myStudents.map(s => {
                  const row = rows[s.id] || {};
                  const hasAnyScore = ['test1', 'test2', 'assignment', 'exam'].some(f => row[f] !== '' && row[f] != null);
                  const total = calcTotal(row, settings);
                  const { grade, remark } = hasAnyScore ? getGrade(total, scale) : { grade: null, remark: null };
                  return (
                    <TableRow key={s.id}>
                      <TableCell className="font-medium whitespace-nowrap">{s.full_name}</TableCell>
                      {[
                        { field: 'test1', max: ca1Max },
                        { field: 'test2', max: ca2Max },
                        { field: 'assignment', max: asgnMax },
                        { field: 'exam', max: examMax },
                      ].map(({ field, max }) => (
                        <TableCell key={field}>
                          <Input
                            type="number" min="0" max={max}
                            className="w-16 text-center tabular-nums"
                            value={row[field] ?? ''}
                            onChange={e => setRows(p => ({ ...p, [s.id]: { ...p[s.id], [field]: e.target.value } }))}
                          />
                        </TableCell>
                      ))}
                      <TableCell><span className="font-bold text-primary tabular-nums">{hasAnyScore ? total : '—'}</span></TableCell>
                      <TableCell>
                        <span className={`font-bold ${grade === 'A' ? 'text-emerald-600' : grade === 'F' ? 'text-red-500' : 'text-foreground'}`}>{hasAnyScore ? grade : '—'}</span>
                      </TableCell>
                      <TableCell className="text-sm text-muted-foreground">{hasAnyScore ? remark : '—'}</TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
          <div className="flex justify-end">
            <Button onClick={handleSave} disabled={saving} size="lg" className="w-full sm:w-auto rounded-full h-11">
              {saving ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <Save className="w-4 h-4 mr-2" />}
              Save Scores
            </Button>
          </div>
        </>
      )}
      {selectedSubject && myStudents.length === 0 && (
        <div className="p-8 text-center text-muted-foreground">No students in this class.</div>
      )}
    </div>
  );
}