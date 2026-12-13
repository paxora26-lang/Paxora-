import React, { useEffect } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { base44 } from '@/api/base44Client';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Badge } from '@/components/ui/badge';
import { Loader2 } from 'lucide-react';

export default function CbtResultsModal({ exam, submissions, onClose }) {
  const queryClient = useQueryClient();
  const examSubs = submissions.filter(s => s.exam_id === exam.id && s.status === 'submitted');

  // Refresh in real-time when new submissions arrive while dialog is open
  useEffect(() => {
    const unsub = base44.entities.CbtSubmission.subscribe(() => {
      queryClient.invalidateQueries({ queryKey: ['cbt_submissions'] });
    });
    return unsub;
  }, [queryClient]);

  const { data: students = [], isLoading } = useQuery({
    queryKey: ['students'],
    queryFn: () => base44.entities.Student.list(),
    staleTime: 60000,
  });

  const studentMap = Object.fromEntries(students.map(s => [s.id, s]));
  const mcqCount = (exam.questions || []).filter(q => q.type === 'mcq').length;

  return (
    <Dialog open onOpenChange={onClose}>
      <DialogContent className="max-w-xl max-h-[80vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Results — {exam.title}</DialogTitle>
        </DialogHeader>
        {isLoading ? (
          <div className="flex justify-center py-10"><Loader2 className="w-6 h-6 animate-spin text-muted-foreground" /></div>
        ) : examSubs.length === 0 ? (
          <p className="text-center text-muted-foreground py-8">No submissions yet.</p>
        ) : (
          <div className="space-y-3">
            <p className="text-sm text-muted-foreground">{examSubs.length} submission(s) · {mcqCount} MCQ question(s)</p>
            {examSubs
              .sort((a, b) => (b.score || 0) - (a.score || 0))
              .map((sub, i) => {
                const student = studentMap[sub.student_id];
                const pct = mcqCount > 0 ? Math.round(((sub.score || 0) / mcqCount) * 100) : null;
                return (
                  <div key={sub.id} className="flex items-center gap-3 p-3 bg-muted/30 rounded-lg">
                    <span className="text-sm font-bold text-muted-foreground w-6">{i + 1}.</span>
                    <div className="flex-1 min-w-0">
                      <p className="font-medium text-sm">{student?.full_name || '—'}</p>
                      <p className="text-xs text-muted-foreground">{student?.admission_number}</p>
                    </div>
                    <div className="text-right">
                      {mcqCount > 0 && (
                        <>
                          <p className="font-bold text-sm">{sub.score || 0}/{mcqCount}</p>
                          <p className="text-xs text-muted-foreground">{pct}%</p>
                        </>
                      )}
                      <p className="text-xs text-muted-foreground">{sub.time_taken_minutes}min</p>
                    </div>
                    <Badge className={pct >= 50 ? 'bg-emerald-100 text-emerald-700' : 'bg-red-100 text-red-700'}>
                      {pct >= 50 ? 'Pass' : 'Fail'}
                    </Badge>
                  </div>
                );
              })
            }
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}