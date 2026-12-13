import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { base44 } from '@/api/base44Client';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Plus, Trash2, ChevronLeft, Loader2, Check } from 'lucide-react';
import { toast } from 'sonner';
import CbtCsvImport from './CbtCsvImport';
import { useSessions } from '@/hooks/useSessions';
import { formatClassName } from '@/lib/classUtils';

const emptyQuestion = () => ({
  question: '',
  type: 'mcq',
  options: [
    { text: '', isCorrect: false },
    { text: '', isCorrect: false },
    { text: '', isCorrect: false },
    { text: '', isCorrect: false },
  ],
});

export default function CbtExamEditor({ exam, classes, currentUser, onSaved, onCancel }) {
  const isEdit = !!exam;
  const { sessions, activeSessionName } = useSessions();
  const { data: subjects = [] } = useQuery({ queryKey: ['subjects'], queryFn: () => base44.entities.Subject.list('name', 200), staleTime: 60000 });

  const [form, setForm] = useState({
    title: exam?.title || '',
    description: exam?.description || '',
    type: exam?.type || 'exam',
    class_id: exam?.class_id || '',
    subject: exam?.subject || '',
    session: exam?.session || activeSessionName,
    term: exam?.term || '',
    duration_minutes: exam?.duration_minutes || 30,
    is_published: exam?.is_published || false,
  });
  const [questions, setQuestions] = useState(
    exam?.questions?.length ? exam.questions : [emptyQuestion()]
  );
  const [saving, setSaving] = useState(false);

  const setQ = (idx, field, value) => {
    setQuestions(qs => qs.map((q, i) => i === idx ? { ...q, [field]: value } : q));
  };

  const setOption = (qIdx, oIdx, field, value) => {
    setQuestions(qs => qs.map((q, i) => {
      if (i !== qIdx) return q;
      const opts = q.options.map((o, j) => {
        if (j !== oIdx) return field === 'isCorrect' && value ? { ...o, isCorrect: false } : o;
        return { ...o, [field]: value };
      });
      return { ...q, options: opts };
    }));
  };

  const addQuestion = () => setQuestions(qs => [...qs, emptyQuestion()]);
  const removeQuestion = (idx) => setQuestions(qs => qs.filter((_, i) => i !== idx));

  const handleSave = async (publishState = form.is_published) => {
    if (!form.title || !form.class_id || !form.session || !form.term) {
      toast.error('Please fill all required fields (title, class, session, term)'); return;
    }
    const validQuestions = questions.filter(q => q.question.trim());
    if (validQuestions.length === 0) { toast.error('Add at least one question'); return; }

    setSaving(true);
    try {
      const data = {
        ...form,
        is_published: publishState,
        duration_minutes: Math.max(1, Number(form.duration_minutes) || 30),
        questions: validQuestions,
        created_by_name: currentUser?.full_name || 'Admin',
      };
      setForm(f => ({ ...f, is_published: publishState }));
      if (isEdit) {
        await base44.entities.CbtExam.update(exam.id, data);
        toast.success('Exam updated');
      } else {
        await base44.entities.CbtExam.create(data);
        toast.success('Exam created');
      }
      onSaved();
    } catch (err) {
      toast.error(err?.message || 'Failed to save exam');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6 pb-10">
      <div className="flex items-center gap-3">
        <Button variant="ghost" size="icon" onClick={onCancel}><ChevronLeft className="w-5 h-5" /></Button>
        <div>
          <h1 className="text-xl font-bold text-foreground">{isEdit ? 'Edit Exam' : 'New CBT Exam'}</h1>
          <p className="text-muted-foreground text-sm">Google Form-style exam builder</p>
        </div>
      </div>

      {/* Exam settings */}
      <Card>
        <CardHeader><CardTitle className="text-base">Exam Details</CardTitle></CardHeader>
        <CardContent className="space-y-4">
          <div className="space-y-2">
            <Label>Title *</Label>
            <Input placeholder="e.g. Mathematics Mid-Term Exam" value={form.title} onChange={e => setForm(f => ({ ...f, title: e.target.value }))} />
          </div>
          <div className="space-y-2">
            <Label>Instructions / Description</Label>
            <Textarea rows={2} placeholder="Instructions for students..." value={form.description} onChange={e => setForm(f => ({ ...f, description: e.target.value }))} />
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-4">
            <div className="space-y-2">
              <Label>Type *</Label>
              <Select value={form.type} onValueChange={v => setForm(f => ({ ...f, type: v }))}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="exam">Exam</SelectItem>
                  <SelectItem value="assignment">Assignment</SelectItem>
                  <SelectItem value="quiz">Quiz</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label>Class *</Label>
              <Select value={form.class_id} onValueChange={v => setForm(f => ({ ...f, class_id: v }))}>
                <SelectTrigger><SelectValue placeholder="Select class" /></SelectTrigger>
                <SelectContent>
                  {classes.map(c => <SelectItem key={c.id} value={c.id}>{formatClassName(c)}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label>Subject</Label>
              {subjects.length === 0 ? (
                <p className="text-xs text-amber-600 bg-amber-50 border border-amber-200 rounded p-2">No subjects available. Please add subjects first.</p>
              ) : (
                <Select value={form.subject} onValueChange={v => setForm(f => ({ ...f, subject: v }))}>
                  <SelectTrigger><SelectValue placeholder="Select subject" /></SelectTrigger>
                  <SelectContent>
                    {subjects.filter(s => s.is_active !== false).map(s => <SelectItem key={s.id} value={s.name}>{s.name}</SelectItem>)}
                  </SelectContent>
                </Select>
              )}
            </div>
            <div className="space-y-2">
              <Label>Session *</Label>
              <Select value={form.session} onValueChange={v => setForm(f => ({ ...f, session: v }))}>
                <SelectTrigger><SelectValue placeholder="Select session" /></SelectTrigger>
                <SelectContent>
                  {sessions.length > 0
                    ? sessions.map(s => <SelectItem key={s.id} value={s.name}>{s.name}{s.is_active ? ' (Active)' : ''}</SelectItem>)
                    : ['2023/2024', '2024/2025', '2025/2026'].map(s => <SelectItem key={s} value={s}>{s}</SelectItem>)
                  }
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label>Term *</Label>
              <Select value={form.term} onValueChange={v => setForm(f => ({ ...f, term: v }))}>
                <SelectTrigger><SelectValue placeholder="Select term" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="First Term">First Term</SelectItem>
                  <SelectItem value="Second Term">Second Term</SelectItem>
                  <SelectItem value="Third Term">Third Term</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label>Duration (minutes)</Label>
              <Input type="number" min="1" value={form.duration_minutes} onChange={e => setForm(f => ({ ...f, duration_minutes: e.target.value }))} />
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Questions */}
      <div className="space-y-4">
        {questions.map((q, qIdx) => (
          <Card key={qIdx} className="border-2 border-border focus-within:border-primary/40 transition-colors">
            <CardContent className="p-5 space-y-4">
              <div className="flex items-start gap-3">
                <span className="mt-2 text-sm font-bold text-muted-foreground w-6 shrink-0">{qIdx + 1}.</span>
                <div className="flex-1 space-y-3">
                  <div className="flex gap-3">
                    <Textarea
                      className="flex-1 min-h-[60px]"
                      placeholder="Type your question here..."
                      value={q.question}
                      onChange={e => setQ(qIdx, 'question', e.target.value)}
                    />
                    <div className="shrink-0 w-32">
                      <Select value={q.type} onValueChange={v => setQ(qIdx, 'type', v)}>
                        <SelectTrigger className="h-9 text-xs"><SelectValue /></SelectTrigger>
                        <SelectContent>
                          <SelectItem value="mcq">MCQ</SelectItem>
                          <SelectItem value="theory">Theory</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                  </div>

                  {q.type === 'mcq' && (
                    <div className="space-y-2">
                      <p className="text-xs text-muted-foreground font-medium">Options — click ✓ to mark correct answer</p>
                      {q.options.map((opt, oIdx) => (
                        <div key={oIdx} className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => setOption(qIdx, oIdx, 'isCorrect', true)}
                            className={`w-6 h-6 rounded-full border-2 flex items-center justify-center shrink-0 transition-colors ${opt.isCorrect ? 'bg-emerald-500 border-emerald-500 text-white' : 'border-border hover:border-emerald-400'}`}
                          >
                            {opt.isCorrect && <Check className="w-3 h-3" />}
                          </button>
                          <Input
                            className="flex-1 h-8 text-sm"
                            placeholder={`Option ${String.fromCharCode(65 + oIdx)}`}
                            value={opt.text}
                            onChange={e => setOption(qIdx, oIdx, 'text', e.target.value)}
                          />
                        </div>
                      ))}
                    </div>
                  )}

                  {q.type === 'theory' && (
                    <p className="text-xs text-muted-foreground italic">Students will type their answer in a text box.</p>
                  )}
                </div>
                <Button
                  size="icon"
                  variant="ghost"
                  className="text-destructive mt-1 shrink-0"
                  onClick={() => removeQuestion(qIdx)}
                  disabled={questions.length === 1}
                >
                  <Trash2 className="w-4 h-4" />
                </Button>
              </div>
            </CardContent>
          </Card>
        ))}

        <div className="flex gap-2">
          <Button variant="outline" className="flex-1 border-dashed" onClick={addQuestion}>
            <Plus className="w-4 h-4 mr-2" /> Add Question
          </Button>
          <CbtCsvImport onImport={(imported) => setQuestions((qs) => [...qs, ...imported])} />
        </div>
      </div>

      <div className="flex gap-3 pt-2">
        <Button variant="outline" onClick={onCancel}>Cancel</Button>
        <Button onClick={() => handleSave(false)} disabled={saving} variant="outline">
          Save as Draft
        </Button>
        <Button onClick={() => handleSave(true)} disabled={saving} className="flex-1">
          {saving ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : null}
          Save & Publish to Students
        </Button>
      </div>
    </div>
  );
}