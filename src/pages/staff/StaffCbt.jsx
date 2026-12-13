import React, { useState, useMemo, useEffect } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { base44 } from '@/api/base44Client';
import { useSchoolAuth } from '@/lib/schoolAuth.jsx';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Switch } from '@/components/ui/switch';
import { Plus, Pencil, Trash2, ClipboardList, CheckCircle2, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import CbtExamEditor from '@/components/cbt/CbtExamEditor';
import CbtResultsModal from '@/components/cbt/CbtResultsModal';
import { formatClassName } from '@/lib/classUtils';
import PageHeader from '@/components/shared/PageHeader';
import { loadTeacherProfileAndClasses } from '@/lib/staffClassLookup';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog';

export default function StaffCbt() {
  const { currentUser } = useSchoolAuth();
  const queryClient = useQueryClient();
  const [view, setView] = useState('list');
  const [editing, setEditing] = useState(null);
  const [resultsExam, setResultsExam] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);

  const { data: teacherLookup } = useQuery({
    queryKey: ['staff-profile-classes', currentUser?.id, currentUser?.school_id],
    queryFn: () => loadTeacherProfileAndClasses(currentUser),
    enabled: !!currentUser?.id,
    staleTime: 60000,
  });
  const myProfile = teacherLookup?.myStaff || null;
  const classes = teacherLookup?.classes || [];
  const assignedClass = useMemo(() => myProfile ? classes.find(c => c.class_teacher_id === myProfile.id) : null, [myProfile, classes]);

  const { data: exams = [], isLoading } = useQuery({
    queryKey: ['cbt_exams'],
    queryFn: () => base44.entities.CbtExam.list('-created_date', 200),
    staleTime: 30000,
  });
  const { data: submissions = [] } = useQuery({
    queryKey: ['cbt_submissions'],
    queryFn: () => base44.entities.CbtSubmission.list('-created_date', 1000),
    staleTime: 0,
  });

  // Real-time: refresh submissions whenever a student submits
  useEffect(() => {
    const unsub = base44.entities.CbtSubmission.subscribe(() => {
      queryClient.invalidateQueries({ queryKey: ['cbt_submissions'] });
    });
    return unsub;
  }, [queryClient]);

  // Staff sees only exams they created
  const myExams = useMemo(() => exams.filter(e => e.created_by_name === currentUser?.full_name || e.class_id === assignedClass?.id), [exams, currentUser, assignedClass]);
  const classMap = useMemo(() => Object.fromEntries(classes.map(c => [c.id, c])), [classes]);
  const getSubCount = (examId) => submissions.filter(s => s.exam_id === examId && s.status === 'submitted').length;

  const togglePublish = async (exam) => {
    try {
      await base44.entities.CbtExam.update(exam.id, { is_published: !exam.is_published });
      queryClient.invalidateQueries({ queryKey: ['cbt_exams'] });
      toast.success(exam.is_published ? 'Hidden from students' : 'Published to students');
    } catch (err) {
      toast.error(err?.message || 'Failed to update exam');
    }
  };

  const confirmDelete = async () => {
    const id = deleteTarget?.id;
    if (!id) return;
    setDeleteTarget(null);
    try {
      await base44.entities.CbtExam.delete(id);
      queryClient.invalidateQueries({ queryKey: ['cbt_exams'] });
      toast.success('Deleted');
    } catch (err) {
      toast.error(err?.message || 'Failed to delete exam');
    }
  };

  const handleSaved = () => {
    queryClient.invalidateQueries({ queryKey: ['cbt_exams'] });
    setView('list');
    setEditing(null);
  };

  if (view === 'create' || view === 'edit') {
    return (
      <CbtExamEditor
        exam={editing}
        classes={assignedClass ? [assignedClass] : classes}
        currentUser={currentUser}
        onSaved={handleSaved}
        onCancel={() => { setView('list'); setEditing(null); }}
      />
    );
  }

  return (
    <div className="space-y-5">
      <PageHeader title="CBT Exams"
        subtitle={assignedClass ? `Class: ${formatClassName(assignedClass)}` : 'Exams you created'}
        actions={
          <Button onClick={() => { setEditing(null); setView('create'); }} className="w-full sm:w-auto rounded-full min-h-[42px]">
            <Plus className="w-4 h-4 mr-1.5" /> New Exam
          </Button>
        }
      />

      {isLoading ? (
        <div className="flex justify-center py-16"><Loader2 className="w-8 h-8 animate-spin text-muted-foreground" /></div>
      ) : myExams.length === 0 ? (
        <div className="p-16 text-center bg-card rounded-2xl border border-border">
          <ClipboardList className="w-12 h-12 text-muted-foreground mx-auto mb-3" />
          <p className="font-medium">No exams yet</p>
          <p className="text-sm text-muted-foreground mt-1">Create your first CBT exam</p>
        </div>
      ) : (
        <div className="grid gap-3">
          {myExams.map(exam => {
            const cls = classMap[exam.class_id];
            const subCount = getSubCount(exam.id);
            const qCount = exam.questions?.length || 0;
            const typeText = exam.type ? `${exam.type.charAt(0).toUpperCase()}${exam.type.slice(1)}` : 'Exam';
            const metaLine = [
              formatClassName(cls),
              exam.subject,
              typeText,
              `${exam.duration_minutes}m`,
              `${qCount} Qs`,
              `${subCount} submitted`,
            ].filter(Boolean).join(' · ');

            return (
              <Card key={exam.id} className="rounded-2xl">
                <CardContent className="p-4 space-y-3">
                  <div className="flex flex-col sm:flex-row sm:items-center gap-3">
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between gap-2">
                        <p className="font-semibold truncate">{exam.title}</p>
                        <span className={`text-xs font-semibold shrink-0 ${exam.is_published ? 'text-emerald-600' : 'text-muted-foreground'}`}>
                          {exam.is_published ? 'Published' : 'Draft'}
                        </span>
                      </div>
                      <p className="text-xs text-muted-foreground mt-1 truncate">{metaLine}</p>
                    </div>
                    <div className="flex items-center justify-between sm:justify-end gap-2 pt-2 sm:pt-0 border-t sm:border-t-0 border-border shrink-0">
                      <div className="flex items-center gap-2">
                        <span className="text-xs text-muted-foreground">{exam.is_published ? 'Live' : 'Draft'}</span>
                        <Switch checked={!!exam.is_published} onCheckedChange={() => togglePublish(exam)} />
                      </div>
                      <div className="flex items-center gap-1">
                        <Button size="icon" variant="ghost" className="h-9 w-9 rounded-full" onClick={() => subCount > 0 && setResultsExam(exam)} disabled={subCount === 0}>
                          <CheckCircle2 className="w-4 h-4" />
                        </Button>
                        <Button size="icon" variant="ghost" className="h-9 w-9 rounded-full" onClick={() => { setEditing(exam); setView('edit'); }}>
                          <Pencil className="w-4 h-4" />
                        </Button>
                        <Button size="icon" variant="ghost" className="h-9 w-9 rounded-full text-destructive" onClick={() => setDeleteTarget(exam)}>
                          <Trash2 className="w-4 h-4" />
                        </Button>
                      </div>
                    </div>
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      {resultsExam && <CbtResultsModal exam={resultsExam} submissions={submissions} onClose={() => setResultsExam(null)} />}

      <AlertDialog open={!!deleteTarget} onOpenChange={(open) => !open && setDeleteTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete "{deleteTarget?.title}"?</AlertDialogTitle>
            <AlertDialogDescription>
              This exam and its questions will be permanently removed.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={confirmDelete} className="bg-destructive text-destructive-foreground hover:bg-destructive/90">
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}