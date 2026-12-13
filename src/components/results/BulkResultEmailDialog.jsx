import React, { useState, useEffect, useMemo } from 'react';
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Label } from '@/components/ui/label';
import { Loader2, Mail, AlertCircle, CheckCircle2, Users, MailX, RotateCw } from 'lucide-react';
import {
  getStudentRecipients, buildResultEmailContent, sendBulkResultEmails,
} from '@/lib/resultEmail';
import { calcTotal, getGrade, DEFAULT_GRADING_SCALE } from '@/lib/gradeEngine';
import { toast } from 'sonner';

export default function BulkResultEmailDialog({
  open, onOpenChange,
  students, allScores, subjects, classes, departments,
  parents = [], settings, session, term, schoolId = undefined,
}) {
  const [sendToParents, setSendToParents] = useState(true);
  const [sendToStudents, setSendToStudents] = useState(false);
  const [sending, setSending] = useState(false);
  const [progress, setProgress] = useState(null);
  const [result, setResult] = useState(null);

  useEffect(() => {
    if (open) {
      setSending(false);
      setProgress(null);
      setResult(null);
      setSendToParents(true);
      setSendToStudents(false);
    }
  }, [open]);

  const recipientSummary = useMemo(() => {
    let withParentEmail = 0, withoutParentEmail = 0, withStudentEmail = 0;
    students.forEach(s => {
      const r = getStudentRecipients(s, parents);
      if (r.hasParentEmail) withParentEmail++; else withoutParentEmail++;
      if (r.hasStudentEmail) withStudentEmail++;
    });
    return { total: students.length, withParentEmail, withoutParentEmail, withStudentEmail };
  }, [students, parents]);

  const buildRecipients = () => {
    const scale = (settings?.grading_scale?.length > 0) ? settings.grading_scale : DEFAULT_GRADING_SCALE;
    const recipients = [];
    for (const student of students) {
      const myScores = allScores.filter(sc => sc.student_id === student.id);
      if (myScores.length === 0) continue;
      const classObj = classes.find(c => c.id === (myScores[0]?.class_id || student.class_id));
      const department = departments.find(d => d.id === student.department_id);
      const scores = myScores.map(sc => {
        const total = sc.total ?? calcTotal(sc, settings);
        const { grade } = getGrade(total, scale);
        return { subjectName: subjects.find(s => s.id === sc.subject_id)?.name || 'Unknown', total, grade };
      });
      const average = scores.length ? Math.round(scores.reduce((s, r) => s + r.total, 0) / scores.length) : 0;
      const { subject, body } = buildResultEmailContent({
        student, classObj, department, session, term, scores, average, position: null, settings,
      });
      const { parentEmails, studentEmail } = getStudentRecipients(student, parents);
      if (sendToParents) {
        parentEmails.forEach(p => recipients.push({
          to: p.email, studentName: student.full_name, schoolId,
          recipientRole: 'parent', session, term, subject, body,
        }));
      }
      if (sendToStudents && studentEmail) {
        recipients.push({
          to: studentEmail, studentName: student.full_name, schoolId,
          recipientRole: 'student', session, term, subject, body,
        });
      }
    }
    return recipients;
  };

  const handleSend = async () => {
    const recipients = buildRecipients();
    if (recipients.length === 0) {
      toast.error('No valid email recipients found for the selected options.');
      return;
    }
    setSending(true);
    setProgress({ sent: 0, failed: 0, total: recipients.length, current: 0 });
    const res = await sendBulkResultEmails({ recipients, onProgress: setProgress });
    setSending(false);
    setResult(res);
    if (res.sent > 0 && res.failed === 0) toast.success(`Sent ${res.sent} result email(s).`);
    else if (res.sent > 0 && res.failed > 0) toast.warning(`Sent ${res.sent}, failed ${res.failed}.`);
    else if (res.creditUnavailable) toast.error('Email connected, but sending credits are currently unavailable.');
    else toast.error('Email delivery failed.');
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Mail className="w-5 h-5" /> Bulk Send Result Emails
          </DialogTitle>
          <DialogDescription>
            Send result summaries to parents and/or students for {session} — {term}.
          </DialogDescription>
        </DialogHeader>

        {result ? (
          <BulkResultDisplay
            result={result}
            onReset={() => { setResult(null); setProgress(null); }}
            onRetry={handleSend}
            onClose={() => onOpenChange(false)}
          />
        ) : (
          <div className="space-y-4">
            {/* Summary */}
            <div className="rounded-lg bg-muted/50 p-4 space-y-2">
              <div className="flex items-center gap-2 text-sm font-semibold">
                <Users className="w-4 h-4" /> {recipientSummary.total} Students Selected
              </div>
              <div className="grid grid-cols-1 gap-1.5 text-xs">
                <div className="flex items-center gap-1.5">
                  <Mail className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                  {recipientSummary.withParentEmail} parents with valid email
                </div>
                <div className="flex items-center gap-1.5">
                  <MailX className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                  {recipientSummary.withoutParentEmail} students missing parent email
                </div>
                <div className="flex items-center gap-1.5">
                  <Mail className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                  {recipientSummary.withStudentEmail} students with their own email
                </div>
              </div>
            </div>

            {/* Recipient selection */}
            <div className="space-y-3">
              <div className="flex items-center gap-2">
                <Checkbox checked={sendToParents} onCheckedChange={(v) => setSendToParents(Boolean(v))} />
                <Label className="text-sm font-medium">
                  Send to Parents ({recipientSummary.withParentEmail} available)
                </Label>
              </div>
              <div className="flex items-center gap-2">
                <Checkbox checked={sendToStudents} onCheckedChange={(v) => setSendToStudents(Boolean(v))} />
                <Label className="text-sm font-medium">
                  Send to Students ({recipientSummary.withStudentEmail} with email)
                </Label>
              </div>
            </div>

            {/* Progress */}
            {sending && progress && (
              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="flex items-center gap-1.5">
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    Sending {progress.current} of {progress.total}...
                  </span>
                  <span className="text-muted-foreground">{progress.sent} sent · {progress.failed} failed</span>
                </div>
                <div className="h-2 bg-muted rounded-full overflow-hidden">
                  <div
                    className="h-full bg-primary transition-all duration-300"
                    style={{ width: `${(progress.current / progress.total) * 100}%` }}
                  />
                </div>
              </div>
            )}

            <DialogFooter>
              <Button variant="outline" onClick={() => onOpenChange(false)} disabled={sending}>Cancel</Button>
              <Button onClick={handleSend} disabled={sending || (!sendToParents && !sendToStudents)}>
                {sending
                  ? <><Loader2 className="w-4 h-4 mr-2 animate-spin" />Sending...</>
                  : <><Mail className="w-4 h-4 mr-2" />Send Result Email</>}
              </Button>
            </DialogFooter>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

function BulkResultDisplay({ result, onReset, onRetry, onClose }) {
  const { sent, failed, total, creditUnavailable } = result;
  const success = sent > 0 && failed === 0;

  return (
    <div className="space-y-4">
      <div className="flex flex-col items-center text-center py-4">
        <div className={`w-14 h-14 rounded-full flex items-center justify-center mb-3 ${
          success ? 'bg-emerald-100' : creditUnavailable ? 'bg-amber-100' : failed > 0 && sent > 0 ? 'bg-amber-100' : 'bg-red-100'
        }`}>
          {success
            ? <CheckCircle2 className="w-7 h-7 text-emerald-600" />
            : creditUnavailable
            ? <Mail className="w-7 h-7 text-amber-600" />
            : <AlertCircle className="w-7 h-7 text-red-600" />}
        </div>
        <p className="font-semibold text-sm">
          {success ? 'All emails sent' : creditUnavailable ? 'Credits unavailable' : 'Sending complete'}
        </p>
        <p className="text-xs text-muted-foreground mt-1">
          {sent} sent successfully · {failed} failed
        </p>
        {creditUnavailable && (
          <p className="text-xs text-amber-600 mt-2 max-w-xs">
            Email connected, but sending credits are currently unavailable.
            You can still print results or send portal messages.
          </p>
        )}
      </div>

      <DialogFooter>
        {failed > 0 && (
          <Button variant="outline" onClick={onRetry}>
            <RotateCw className="w-4 h-4 mr-1" />Retry Failed ({failed})
          </Button>
        )}
        <Button onClick={onClose}>Done</Button>
      </DialogFooter>
    </div>
  );
}