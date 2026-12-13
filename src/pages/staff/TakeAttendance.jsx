import React, { useState, useEffect } from 'react';
import { useQuery, useQueryClient, useMutation } from '@tanstack/react-query';
import { base44 } from '@/api/base44Client';
import { useSchoolAuth } from '@/lib/schoolAuth.jsx';
import { Button } from '@/components/ui/button';
import { CheckCircle2, XCircle, AlertCircle, Loader2, Save } from 'lucide-react';
import { toast } from 'sonner';
import { format, parseISO } from 'date-fns';
import { sendAbsenceNotification } from '@/lib/notifications';
import { awardPoints } from '@/lib/performanceRewards';
import { useSchoolSettings } from '@/hooks/useSchoolSettings';
import { formatClassName } from '@/lib/classUtils';
import { loadTeacherProfileAndClasses } from '@/lib/staffClassLookup';
import PageHeader from '@/components/shared/PageHeader';

export default function TakeAttendance() {
  const { currentUser } = useSchoolAuth();
  const queryClient = useQueryClient();
  const { settings } = useSchoolSettings();
  const today = new Date().toISOString().split('T')[0];
  const [statuses, setStatuses] = useState({});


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
  const { data: attendance = [] } = useQuery({
    queryKey: ['attendance', assignedClass?.id, today],
    queryFn: () => base44.entities.Attendance.filter({ class_id: assignedClass?.id, date: today }),
    enabled: !!assignedClass?.id,
  });
  const { data: parents = [] } = useQuery({ queryKey: ['parents'], queryFn: () => base44.entities.Parent.list() });

  const myStudents = students;

  const todayRecords = attendance.filter(a => a.class_id === assignedClass?.id && a.date === today);

  useEffect(() => {
    if (myStudents.length === 0) return;
    const initial = {};
    myStudents.forEach(s => {
      const existing = todayRecords.find(r => r.student_id === s.id);
      initial[s.id] = existing?.status || 'present';
    });
    setStatuses(initial);
  }, [students.length, attendance.length, assignedClass?.id]);

  const saveAttendanceMutation = useMutation({
    mutationFn: async () => {
      const notifyPromises = [];
      for (const student of myStudents) {
        const existing = todayRecords.find(r => r.student_id === student.id);
        const status = statuses[student.id] || 'present';
        if (existing) {
          await base44.entities.Attendance.update(existing.id, { status });
        } else {
          await base44.entities.Attendance.create({
            student_id: student.id,
            class_id: assignedClass.id,
            date: today,
            status,
            marked_by: currentUser?.id,
          });
        }
        if (status === 'absent') {
          notifyPromises.push(
            sendAbsenceNotification({
              student,
              parents,
              date: today,
              className: formatClassName(assignedClass),
              schoolName: settings?.school_name,
            })
          );
        }
      }
      await Promise.allSettled(notifyPromises);
      await awardPoints(currentUser, 'attendance_submitted', assignedClass.id + ':' + today, today);
    },
    onMutate: async () => {
      await queryClient.cancelQueries({ queryKey: ['attendance', assignedClass?.id, today] });
      const snapshot = queryClient.getQueryData(['attendance', assignedClass?.id, today]);
      const optimisticRecords = myStudents.map(student => {
        const existing = todayRecords.find(r => r.student_id === student.id);
        const status = statuses[student.id] || 'present';
        return existing
          ? { ...existing, status }
          : {
              id: `optimistic-${student.id}`,
              student_id: student.id,
              class_id: assignedClass.id,
              date: today,
              status,
              marked_by: currentUser?.id,
            };
      });
      queryClient.setQueryData(['attendance', assignedClass?.id, today], optimisticRecords);
      return { snapshot };
    },
    onError: (_err, _vars, ctx) => {
      if (ctx?.snapshot) queryClient.setQueryData(['attendance', assignedClass?.id, today], ctx.snapshot);
      toast.error('Failed to save attendance');
    },
    onSuccess: () => {
      toast.success('Attendance saved');
      queryClient.invalidateQueries({ queryKey: ['attendance'] });
      queryClient.invalidateQueries({ queryKey: ['myPointLogs'] });
    },
  });

  const handleSave = () => {
    if (!assignedClass?.id) return;
    saveAttendanceMutation.mutate();
  };

  const markAll = (status) => {
    const all = {};
    myStudents.forEach(s => { all[s.id] = status; });
    setStatuses(all);
  };

  if (!assignedClass) {
    return (
      <div className="p-12 text-center">
        <AlertCircle className="w-10 h-10 text-muted-foreground mx-auto mb-3" />
        <p className="font-medium">No Class Assigned</p>
        <p className="text-sm text-muted-foreground mt-1">You must be a class teacher to take attendance.</p>
      </div>
    );
  }

  const presentCount = Object.values(statuses).filter(v => v === 'present').length;
  const absentCount = Object.values(statuses).filter(v => v === 'absent').length;

  return (
    <div className="page-container">
      <PageHeader
        title="Take Attendance"
        subtitle={<span><span className="font-semibold text-foreground">{formatClassName(assignedClass)}</span> · {format(parseISO(today), 'PPP')}</span>}
      />

      {/* Attendance summary + bulk toggles */}
      <div className="app-hero-card !p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-4">
          <div>
            <p className="text-[11px] text-slate-300">Present</p>
            <p className="text-2xl font-bold text-emerald-400 tabular-nums">{presentCount}</p>
          </div>
          <div className="w-px h-8 bg-white/15" />
          <div>
            <p className="text-[11px] text-slate-300">Absent</p>
            <p className="text-2xl font-bold text-rose-400 tabular-nums">{absentCount}</p>
          </div>
          <div className="w-px h-8 bg-white/15" />
          <div>
            <p className="text-[11px] text-slate-300">Total</p>
            <p className="text-2xl font-bold text-white tabular-nums">{myStudents.length}</p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            data-compact="true"
            onClick={() => markAll('present')}
            className="h-9 px-3.5 rounded-full bg-white text-slate-900 text-xs font-semibold hover:bg-slate-100 transition-colors"
          >
            All Present
          </button>
          <button
            type="button"
            data-compact="true"
            onClick={() => markAll('absent')}
            className="h-9 px-3.5 rounded-full bg-white/10 text-white border border-white/15 text-xs font-semibold hover:bg-white/15 transition-colors"
          >
            All Absent
          </button>
        </div>
      </div>

      {myStudents.length === 0 ? (
        <div className="card p-12 text-center">
          <p className="text-sm text-muted-foreground">No students in this class</p>
        </div>
      ) : (
        <div className="space-y-2">
          {myStudents.map((s, idx) => {
            const status = statuses[s.id] || 'present';
            const isPresent = status === 'present';
            return (
              <div
                key={s.id}
                className="flex items-center justify-between gap-3 px-3.5 py-3 rounded-2xl bg-card border border-border/80"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <span className="text-xs text-muted-foreground w-5 tabular-nums shrink-0">{idx + 1}.</span>
                  <div
                    className={`w-9 h-9 rounded-full flex items-center justify-center text-xs font-bold shrink-0 ${
                      isPresent ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400' : 'bg-destructive/15 text-destructive'
                    }`}
                  >
                    {s.full_name?.[0]?.toUpperCase()}
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-foreground truncate">{s.full_name}</p>
                    <p className="text-xs text-muted-foreground truncate">{s.admission_number}</p>
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => setStatuses((p) => ({ ...p, [s.id]: 'present' }))}
                    aria-pressed={isPresent}
                    className={`min-h-[40px] px-3 rounded-full text-xs font-semibold flex items-center gap-1.5 transition-colors ${
                      isPresent
                        ? 'bg-emerald-600 text-white shadow-sm'
                        : 'bg-muted/60 text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">Present</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setStatuses((p) => ({ ...p, [s.id]: 'absent' }))}
                    aria-pressed={!isPresent}
                    className={`min-h-[40px] px-3 rounded-full text-xs font-semibold flex items-center gap-1.5 transition-colors ${
                      !isPresent
                        ? 'bg-destructive text-destructive-foreground shadow-sm'
                        : 'bg-muted/60 text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    <XCircle className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">Absent</span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {myStudents.length > 0 && (
        <div className="flex justify-end pt-2">
          <Button
            onClick={handleSave}
            disabled={saveAttendanceMutation.isPending}
            size="lg"
            className="w-full sm:w-auto rounded-full bg-slate-900 text-white dark:bg-primary h-12 px-8"
          >
            {saveAttendanceMutation.isPending ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <Save className="w-4 h-4 mr-2" />}
            Save Attendance
          </Button>
        </div>
      )}
    </div>
  );
}