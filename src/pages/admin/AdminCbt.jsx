import React, { useState, useMemo } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { base44 } from '@/api/base44Client';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel,
  AlertDialogContent, AlertDialogDescription, AlertDialogFooter,
  AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Plus, Pencil, Trash2, ClipboardList, CheckCircle2, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { useSchoolAuth } from '@/lib/schoolAuth.jsx';
import CbtExamEditor from '@/components/cbt/CbtExamEditor';
import CbtResultsModal from '@/components/cbt/CbtResultsModal';
import { formatClassName } from '@/lib/classUtils';
import PageHeader from '@/components/shared/PageHeader';

export default function AdminCbt() {
  const queryClient = useQueryClient();
  const { currentUser } = useSchoolAuth();
  const [view, setView] = useState('list'); // list | create | edit
  const [editing, setEditing] = useState(null);
  const [resultsExam, setResultsExam] = useState(null);
  const [filterClass, setFilterClass] = useState('all');
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);

  const { data: exams = [], isLoading } = useQuery({
    queryKey: ['cbt_exams'],
    queryFn: () => base44.entities.CbtExam.list('-created_date', 200),
    staleTime: 30000,
  });
  const { data: classes = [] } = useQuery({
    queryKey: ['classes'],
    queryFn: () => base44.entities.Class.list(),
    staleTime: 60000,
  });
  const { data: submissions = [] } = useQuery({
    queryKey: ['cbt_submissions'],
    queryFn: () => base44.entities.CbtSubmission.list('-created_date', 1000),
    staleTime: 60000,
    enabled: true,
  });

  const classMap = useMemo(() => Object.fromEntries(classes.map(c => [c.id, c])), [classes]);

  const filtered = useMemo(() =>
    exams.filter(e => filterClass === 'all' || e.class_id === filterClass),
    [exams, filterClass]
  );

  const getSubmissionCount = (examId) => submissions.filter(s => s.exam_id === examId && s.status === 'submitted').length;

  const togglePublish = async (exam) => {
    try {
      await base44.entities.CbtExam.update(exam.id, { is_published: !exam.is_published });
      queryClient.invalidateQueries({ queryKey: ['cbt_exams'] });
      toast.success(exam.is_published ? 'Exam hidden from students' : 'Exam published to students');
    } catch (err) {
      toast.error(err?.message || 'Failed to toggle publish');
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await base44.entities.CbtExam.delete(deleteTarget.id);
      queryClient.invalidateQueries({ queryKey: ['cbt_exams'] });
      toast.success('Exam deleted');
      setDeleteTarget(null);
    } catch (err) {
      toast.error(err?.message || 'Failed to delete exam');
    } finally {
      setDeleting(false);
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
        classes={classes}
        currentUser={currentUser}
        onSaved={handleSaved}
        onCancel={() => { setView('list'); setEditing(null); }}
      />
    );
  }

  return (
    <div className="space-y-5">
      <PageHeader title="CBT Exams & Assignments" subtitle="Create and manage online exams assigned to classes"
        actions={
          <div className="flex gap-2 items-center w-full sm:w-auto">
            <Select value={filterClass} onValueChange={setFilterClass}>
              <SelectTrigger className="flex-1 sm:w-36 min-h-[42px]"><SelectValue placeholder="All Classes" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Classes</SelectItem>
                {classes.map(c => <SelectItem key={c.id} value={c.id}>{formatClassName(c)}</SelectItem>)}
              </SelectContent>
            </Select>
            <Button onClick={() => { setEditing(null); setView('create'); }} className="rounded-full min-h-[42px] shrink-0">
              <Plus className="w-4 h-4 mr-1.5" /> New Exam
            </Button>
          </div>
        }
      />

      {isLoading ? (
        <div className="flex items-center justify-center py-20"><Loader2 className="w-8 h-8 animate-spin text-muted-foreground" /></div>
      ) : filtered.length === 0 ? (
        <div className="p-16 text-center bg-card rounded-2xl border border-border">
          <ClipboardList className="w-12 h-12 text-muted-foreground mx-auto mb-3" />
          <p className="font-medium text-foreground">No exams yet</p>
          <p className="text-sm text-muted-foreground mt-1">Click "New Exam" to create your first CBT exam</p>
        </div>
      ) : (
        <div className="grid gap-3">
          {filtered.map(exam => {
            const cls = classMap[exam.class_id];
            const subCount = getSubmissionCount(exam.id);
            const qCount = exam.questions?.length || 0;
            const typeText = exam.type ? `${exam.type.charAt(0).toUpperCase()}${exam.type.slice(1)}` : 'Exam';
            const metaLine = [
              formatClassName(cls) || '—',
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
                        <p className="font-semibold text-foreground truncate">{exam.title}</p>
                        <span className={`text-xs font-semibold shrink-0 ${exam.is_published ? 'text-emerald-600' : 'text-muted-foreground'}`}>
                          {exam.is_published ? 'Published' : 'Draft'}
                        </span>
                      </div>
                      <p className="text-xs text-muted-foreground mt-1 truncate">{metaLine}</p>
                      {exam.description && <p className="text-xs text-muted-foreground mt-1 truncate">{exam.description}</p>}
                    </div>
                    <div className="flex items-center justify-between sm:justify-end gap-2 pt-2 sm:pt-0 border-t sm:border-t-0 border-border shrink-0">
                      <div className="flex items-center gap-2">
                        <span className="text-xs text-muted-foreground">{exam.is_published ? 'Live' : 'Draft'}</span>
                        <Switch checked={!!exam.is_published} onCheckedChange={() => togglePublish(exam)} />
                      </div>
                      <div className="flex items-center gap-1">
                        <Button size="icon" variant="ghost" className="h-9 w-9 rounded-full" onClick={() => subCount > 0 && setResultsExam(exam)} disabled={subCount === 0} title="View Results">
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

      {resultsExam && (
        <CbtResultsModal exam={resultsExam} submissions={submissions} onClose={() => setResultsExam(null)} />
      )}

      <AlertDialog open={!!deleteTarget} onOpenChange={(open) => !open && setDeleteTarget(null)}>
        <AlertDialogContent className="max-w-sm">
          <AlertDialogHeader>
            <AlertDialogTitle>Delete exam?</AlertDialogTitle>
            <AlertDialogDescription>
              Delete <strong>{deleteTarget?.title}</strong>? Student submissions will remain untouched.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleting}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleConfirmDelete}
              disabled={deleting}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {deleting ? 'Deleting...' : 'Delete'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}