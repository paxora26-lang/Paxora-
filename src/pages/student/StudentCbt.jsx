import React, { useState, useEffect, useRef, useMemo } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { base44 } from '@/api/base44Client';
import { useSchoolAuth } from '@/lib/schoolAuth.jsx';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { Card, CardContent } from '@/components/ui/card';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog';
import { ClipboardList, Clock, CheckCircle2, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import PageHeader from '@/components/shared/PageHeader';

export default function StudentCbt() {
  const { currentUser } = useSchoolAuth();
  const queryClient = useQueryClient();
  const [activeExam, setActiveExam] = useState(null);
  const [answers, setAnswers] = useState({});
  const [timeLeft, setTimeLeft] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const [confirmSubmitOpen, setConfirmSubmitOpen] = useState(false);
  const [submitted, setSubmitted] = useState(null); // result object
  const timerRef = useRef(null);
  const startTimeRef = useRef(null);
  const submittedRef = useRef(false);

  // Load ONLY the current student (1 record) instead of all students.
  const { data: myProfileArr = [] } = useQuery({
    queryKey: ['student', 'me', currentUser?.id],
    queryFn: () => base44.entities.Student.filter({ user_id: currentUser?.id }, undefined, 1),
    enabled: !!currentUser?.id,
    staleTime: 60000,
  });
  const myProfile = myProfileArr?.[0] || null;

  const { data: exams = [], isLoading: examsLoading } = useQuery({
    queryKey: ['cbt_exams'],
    queryFn: () => base44.entities.CbtExam.list('-created_date', 100),
    staleTime: 20000,
    enabled: !!myProfile,
  });

  const { data: mySubmissions = [] } = useQuery({
    queryKey: ['cbt_my_submissions', myProfile?.id],
    queryFn: () => myProfile ? base44.entities.CbtSubmission.filter({ student_id: myProfile.id }) : [],
    staleTime: 20000,
    enabled: !!myProfile,
  });

  const availableExams = useMemo(() =>
    exams.filter(e => e.is_published && e.class_id === myProfile?.class_id),
    [exams, myProfile]
  );

  const submittedIds = useMemo(() =>
    new Set(mySubmissions.filter(s => s.status === 'submitted').map(s => s.exam_id)),
    [mySubmissions]
  );

  // Timer
  useEffect(() => {
    if (!activeExam || timeLeft === null) return;
    if (timeLeft <= 0) { handleSubmit(true); return; }
    timerRef.current = setTimeout(() => setTimeLeft(t => t - 1), 1000);
    return () => clearTimeout(timerRef.current);
  }, [activeExam, timeLeft]);

  const startExam = (exam) => {
    submittedRef.current = false;
    const durationMins = Number(exam.duration_minutes) > 0 ? Number(exam.duration_minutes) : 30;
    setActiveExam({ ...exam, duration_minutes: durationMins });
    setAnswers({});
    setSubmitted(null);
    setConfirmSubmitOpen(false);
    setTimeLeft(durationMins * 60);
    startTimeRef.current = Date.now();
  };

  const handleSubmit = async (autoSubmit = false) => {
    if (!autoSubmit) {
      setConfirmSubmitOpen(true);
      return;
    }
    await executeSubmit(true);
  };

  const executeSubmit = async (autoSubmit = false) => {
    if (submittedRef.current || !activeExam || !myProfile?.id) return;
    submittedRef.current = true;
    setConfirmSubmitOpen(false);
    clearTimeout(timerRef.current);
    setSubmitting(true);

    try {
      const questions = activeExam.questions || [];
      let score = 0;
      questions.forEach((q, i) => {
        if (q.type === 'mcq') {
          const selected = answers[i];
          if (selected !== undefined && q.options?.[selected]?.isCorrect) score++;
        }
      });

      const timeTaken = Math.round((Date.now() - startTimeRef.current) / 60000);
      const answerArray = questions.map((q, i) => ({
        question_index: i,
        selected_option_index: q.type === 'mcq' ? (answers[i] ?? null) : null,
        theory_answer: q.type === 'theory' ? (answers[i] || '') : null,
      }));

      await base44.entities.CbtSubmission.create({
        exam_id: activeExam.id,
        student_id: myProfile.id,
        answers: answerArray,
        score,
        total_questions: questions.length,
        submitted_at: new Date().toISOString(),
        time_taken_minutes: timeTaken,
        status: 'submitted',
      });

      queryClient.invalidateQueries({ queryKey: ['cbt_my_submissions', myProfile?.id] });

      const mcqCount = questions.filter(q => q.type === 'mcq').length;
      setSubmitted({ score, mcqCount, timeTaken });
      setActiveExam(null);
      if (autoSubmit) toast.warning('Time up! Exam auto-submitted.');
      else toast.success('Exam submitted successfully!');
    } catch (err) {
      submittedRef.current = false;
      toast.error(err?.message || 'Could not submit exam. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  const formatTime = (s) => `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;

  // ── Active Exam View ──
  if (activeExam) {
    const questions = activeExam.questions || [];
    const answered = Object.keys(answers).length;
    return (
      <div className="space-y-4 pb-10">
        {/* Sticky header */}
        <div className="sticky top-0 z-10 bg-background/95 backdrop-blur border-b border-border py-3 px-1 -mx-1">
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="font-bold text-foreground truncate">{activeExam.title}</p>
              <p className="text-xs text-muted-foreground">{answered}/{questions.length} answered</p>
            </div>
            <div className={`flex items-center gap-2 font-mono font-bold text-lg ${timeLeft < 60 ? 'text-red-600' : timeLeft < 300 ? 'text-amber-600' : 'text-foreground'}`}>
              <Clock className="w-5 h-5" />
              {timeLeft !== null ? formatTime(timeLeft) : '--:--'}
            </div>
            <Button onClick={() => handleSubmit(false)} disabled={submitting} className="shrink-0">
              {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Submit'}
            </Button>
          </div>
          {timeLeft !== null && (
            <div className="mt-2 h-1.5 bg-muted rounded-full overflow-hidden">
              <div
                className={`h-full rounded-full transition-all ${timeLeft < 60 ? 'bg-red-500' : timeLeft < 300 ? 'bg-amber-500' : 'bg-primary'}`}
                style={{ width: `${(timeLeft / (activeExam.duration_minutes * 60)) * 100}%` }}
              />
            </div>
          )}
        </div>

        {activeExam.description && (
          <div className="bg-muted/40 rounded-lg p-3 text-sm text-muted-foreground border border-border">
            <strong className="text-foreground">Instructions:</strong> {activeExam.description}
          </div>
        )}

        {questions.map((q, qIdx) => (
          <Card key={qIdx} className={`rounded-2xl ${answers[qIdx] !== undefined ? 'border-primary/40' : ''}`}>
            <CardContent className="p-4 sm:p-5 space-y-3">
              <div className="flex gap-2.5">
                <span className="font-bold text-muted-foreground shrink-0 tabular-nums">{qIdx + 1}.</span>
                <p className="font-medium text-foreground leading-relaxed">{q.question}</p>
              </div>
              {q.type === 'mcq' && q.options && (
                <div className="space-y-2 sm:ml-6">
                  {q.options.map((opt, oIdx) => (
                    <button
                      key={oIdx}
                      type="button"
                      onClick={() => setAnswers(a => ({ ...a, [qIdx]: oIdx }))}
                      className={`w-full text-left flex items-center gap-3 p-3.5 min-h-[48px] rounded-xl border-2 transition-all text-sm ${
                        answers[qIdx] === oIdx
                          ? 'border-primary bg-primary/10 font-medium text-primary'
                          : 'border-border hover:border-primary/40 hover:bg-muted/30'
                      }`}
                    >
                      <span className={`w-7 h-7 rounded-full border-2 flex items-center justify-center shrink-0 text-xs font-bold ${answers[qIdx] === oIdx ? 'border-primary bg-primary text-primary-foreground' : 'border-border'}`}>
                        {String.fromCharCode(65 + oIdx)}
                      </span>
                      <span className="min-w-0 flex-1">{opt.text}</span>
                    </button>
                  ))}
                </div>
              )}
              {q.type === 'theory' && (
                <div className="sm:ml-6">
                  <Textarea
                    rows={4}
                    placeholder="Type your answer here..."
                    value={answers[qIdx] || ''}
                    onChange={e => setAnswers(a => ({ ...a, [qIdx]: e.target.value }))}
                  />
                </div>
              )}
            </CardContent>
          </Card>
        ))}

        <div className="flex justify-end">
          <Button size="lg" className="w-full sm:w-auto rounded-full min-h-[46px]" onClick={() => handleSubmit(false)} disabled={submitting}>
            {submitting ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <CheckCircle2 className="w-4 h-4 mr-2" />}
            Submit Exam
          </Button>
        </div>

        <AlertDialog open={confirmSubmitOpen} onOpenChange={setConfirmSubmitOpen}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Submit exam?</AlertDialogTitle>
              <AlertDialogDescription>
                You cannot change your answers after submission. Are you ready to submit?
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel disabled={submitting}>Continue Exam</AlertDialogCancel>
              <AlertDialogAction onClick={() => executeSubmit(false)} disabled={submitting}>
                Submit Answers
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </div>
    );
  }

  // ── Result View (just after submit) ──
  if (submitted) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[60vh] gap-6">
        <div className="text-center">
          <CheckCircle2 className="w-16 h-16 text-emerald-500 mx-auto mb-4" />
          <h2 className="text-2xl font-bold text-foreground">Submitted!</h2>
          <p className="text-muted-foreground mt-1">Your answers have been recorded</p>
        </div>
        {submitted.mcqCount > 0 && (
          <div className="text-center bg-card rounded-xl border border-border p-6 w-full max-w-xs">
            <p className="text-4xl font-bold text-primary">{submitted.score}/{submitted.mcqCount}</p>
            <p className="text-muted-foreground mt-1">MCQ Score · {Math.round((submitted.score / submitted.mcqCount) * 100)}%</p>
          </div>
        )}
        <Button onClick={() => setSubmitted(null)}>Back to Exams</Button>
      </div>
    );
  }

  // ── Exam List ──
  return (
    <div className="space-y-6">
      <PageHeader title="My Exams & Assignments" subtitle="Online CBT exams assigned to your class" />

      {examsLoading ? (
        <div className="flex justify-center py-16"><Loader2 className="w-8 h-8 animate-spin text-muted-foreground" /></div>
      ) : availableExams.length === 0 ? (
        <div className="p-16 text-center bg-card rounded-xl border border-border">
          <ClipboardList className="w-12 h-12 text-muted-foreground mx-auto mb-3" />
          <p className="font-medium text-foreground">No exams available</p>
          <p className="text-sm text-muted-foreground mt-1">Your teacher has not assigned any exams yet</p>
        </div>
      ) : (
        <div className="grid gap-3">
          {availableExams.map(exam => {
            const done = submittedIds.has(exam.id);
            const typeText = exam.type ? `${exam.type.charAt(0).toUpperCase()}${exam.type.slice(1)}` : 'Exam';
            const metaLine = [
              exam.subject,
              typeText,
              `${exam.term || ''} · ${exam.session || ''}`.replace(/^ · | · $/g, ''),
              `${exam.duration_minutes} min`,
              `${exam.questions?.length || 0} Qs`,
            ].filter(Boolean).join(' · ');
            return (
              <Card key={exam.id} className="rounded-2xl">
                <CardContent className="p-4 sm:p-5">
                  <div className="flex flex-col sm:flex-row sm:items-center gap-3.5">
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between gap-2">
                        <p className="font-semibold text-foreground truncate">{exam.title}</p>
                        {done && <span className="text-xs font-semibold text-emerald-600 shrink-0">Submitted</span>}
                      </div>
                      <p className="text-xs text-muted-foreground mt-1 truncate">{metaLine}</p>
                      {exam.description && <p className="text-xs text-muted-foreground mt-1.5 line-clamp-2">{exam.description}</p>}
                    </div>
                    <div className="shrink-0">
                      {done ? (
                        <div className="flex items-center gap-1.5 text-emerald-600 text-sm font-semibold">
                          <CheckCircle2 className="w-4 h-4" /> Completed
                        </div>
                      ) : (
                        <Button onClick={() => startExam(exam)} className="w-full sm:w-auto rounded-full min-h-[44px] px-5">
                          Start Exam
                        </Button>
                      )}
                    </div>
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}