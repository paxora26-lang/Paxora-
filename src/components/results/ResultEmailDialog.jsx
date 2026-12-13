import React, { useState, useEffect, useMemo } from 'react';
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Checkbox } from '@/components/ui/checkbox';
import { Loader2, Mail, AlertCircle, CheckCircle2, MailCheck, RotateCw } from 'lucide-react';
import {
  getStudentRecipients, buildResultEmailContent, sendResultEmail, isValidEmail,
} from '@/lib/resultEmail';
import { toast } from 'sonner';

export default function ResultEmailDialog({
  open, onOpenChange,
  student, classObj, department = undefined, session, term,
  scores, average, position = undefined, settings,
  parents = [], schoolId = undefined,
}) {
  const { parentEmails, studentEmail, hasParentEmail, hasStudentEmail } = useMemo(
    () => getStudentRecipients(student, parents),
    [student, parents],
  );

  const [editParentEmail, setEditParentEmail] = useState('');
  const [editStudentEmail, setEditStudentEmail] = useState('');
  const [sendToParent, setSendToParent] = useState(true);
  const [sendToStudent, setSendToStudent] = useState(false);
  const [sending, setSending] = useState(false);
  const [result, setResult] = useState(null);

  useEffect(() => {
    if (open) {
      setEditParentEmail(parentEmails[0]?.email || '');
      setEditStudentEmail(studentEmail || '');
      setSendToParent(hasParentEmail);
      setSendToStudent(false);
      setResult(null);
    }
  }, [open]);  

  if (!student) return null;

  const { subject, body } = buildResultEmailContent({
    student, classObj, department, session, term, scores, average, position, settings,
  });

  const handleSend = async () => {
    const recipients = [];
    if (sendToParent && isValidEmail(editParentEmail)) {
      recipients.push({ to: editParentEmail, studentName: student.full_name, schoolId, recipientRole: 'parent', session, term, subject, body });
    }
    if (sendToStudent && isValidEmail(editStudentEmail)) {
      recipients.push({ to: editStudentEmail, studentName: student.full_name, schoolId, recipientRole: 'student', session, term, subject, body });
    }
    if (recipients.length === 0) {
      toast.error('No valid email recipients selected.');
      return;
    }
    setSending(true);
    let sent = 0, failed = 0, creditErr = false;
    for (const r of recipients) {
      const res = await sendResultEmail(r);
      if (res.success) sent++;
      else { failed++; if (res.status === 'credit_unavailable') creditErr = true; }
    }
    setSending(false);
    if (sent > 0 && failed === 0) {
      setResult({ type: 'success', sent, failed });
    } else if (sent > 0 && failed > 0) {
      setResult({ type: 'partial', sent, failed });
    } else if (creditErr) {
      setResult({ type: 'credit', sent, failed });
    } else {
      setResult({ type: 'failed', sent, failed });
    }
  };

  const canSend = (sendToParent && isValidEmail(editParentEmail)) || (sendToStudent && isValidEmail(editStudentEmail));

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Mail className="w-5 h-5" /> Send Result by Email
          </DialogTitle>
          <DialogDescription>
            Send {student.full_name}'s result summary directly to parent or student email.
          </DialogDescription>
        </DialogHeader>

        {/* Student info */}
        <div className="rounded-lg bg-muted/50 p-4 space-y-1">
          <p className="font-semibold text-sm">{student.full_name}</p>
          <p className="text-xs text-muted-foreground">
            {classObj?.name || '—'} · {session} · {term}
          </p>
          <p className="text-xs text-muted-foreground">
            Average: {average}%{position ? ` · Position: ${typeof position === 'object' ? (position.rank || 'N/A') : position}` : ''}
          </p>
        </div>

        {result ? (
          <ResultDisplay result={result} onReset={() => setResult(null)} onClose={() => onOpenChange(false)} />
        ) : (
          <div className="space-y-4">
            {/* Parent email */}
            <div className="space-y-2">
              <div className="flex items-center gap-2">
                <Checkbox
                  checked={sendToParent}
                  onCheckedChange={(v) => setSendToParent(Boolean(v))}
                  disabled={!hasParentEmail && !isValidEmail(editParentEmail)}
                />
                <Label className="text-sm font-medium">Send to Parent</Label>
              </div>
              {hasParentEmail || isValidEmail(editParentEmail) ? (
                <Input
                  value={editParentEmail}
                  onChange={e => setEditParentEmail(e.target.value)}
                  placeholder="parent@email.com"
                />
              ) : (
                <div className="flex items-center gap-2 text-xs text-amber-600 bg-amber-50 p-2.5 rounded-md">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  No parent email linked to this student.
                </div>
              )}
            </div>

            {/* Student email */}
            <div className="space-y-2">
              <div className="flex items-center gap-2">
                <Checkbox
                  checked={sendToStudent}
                  onCheckedChange={(v) => setSendToStudent(Boolean(v))}
                  disabled={!hasStudentEmail && !isValidEmail(editStudentEmail)}
                />
                <Label className="text-sm font-medium">Send to Student</Label>
              </div>
              {hasStudentEmail || isValidEmail(editStudentEmail) ? (
                <Input
                  value={editStudentEmail}
                  onChange={e => setEditStudentEmail(e.target.value)}
                  placeholder="student@email.com"
                />
              ) : (
                <p className="text-xs text-muted-foreground px-1">No student email on file.</p>
              )}
            </div>

            <DialogFooter>
              <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
              <Button onClick={handleSend} disabled={!canSend || sending}>
                {sending
                  ? <><Loader2 className="w-4 h-4 mr-2 animate-spin" />Sending...</>
                  : <><Mail className="w-4 h-4 mr-2" />Confirm and Send Email</>}
              </Button>
            </DialogFooter>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

function ResultDisplay({ result, onReset, onClose }) {
  if (result.type === 'success') {
    return (
      <div className="space-y-4">
        <div className="flex flex-col items-center text-center py-4">
          <div className="w-14 h-14 rounded-full bg-emerald-100 flex items-center justify-center mb-3">
            <CheckCircle2 className="w-7 h-7 text-emerald-600" />
          </div>
          <p className="font-semibold text-sm">Email sent successfully</p>
          <p className="text-xs text-muted-foreground mt-1">Result delivered to {result.sent} recipient(s).</p>
        </div>
        <DialogFooter>
          <Button onClick={onClose} className="w-full">Done</Button>
        </DialogFooter>
      </div>
    );
  }
  if (result.type === 'partial') {
    return (
      <div className="space-y-4">
        <div className="flex flex-col items-center text-center py-4">
          <div className="w-14 h-14 rounded-full bg-amber-100 flex items-center justify-center mb-3">
            <AlertCircle className="w-7 h-7 text-amber-600" />
          </div>
          <p className="font-semibold text-sm">Partially sent</p>
          <p className="text-xs text-muted-foreground mt-1">{result.sent} sent · {result.failed} failed</p>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onReset}>Try Again</Button>
          <Button onClick={onClose}>Done</Button>
        </DialogFooter>
      </div>
    );
  }
  if (result.type === 'credit') {
    return (
      <div className="space-y-4">
        <div className="flex flex-col items-center text-center py-4">
          <div className="w-14 h-14 rounded-full bg-amber-100 flex items-center justify-center mb-3">
            <MailCheck className="w-7 h-7 text-amber-600" />
          </div>
          <p className="font-semibold text-sm">Email connected, but credits unavailable</p>
          <p className="text-xs text-muted-foreground mt-1 max-w-xs">
            The email service is connected, but sending credits are currently unavailable.
            You can still print results or send portal messages.
          </p>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onReset}>Try Again</Button>
          <Button onClick={onClose}>Done</Button>
        </DialogFooter>
      </div>
    );
  }
  return (
    <div className="space-y-4">
      <div className="flex flex-col items-center text-center py-4">
        <div className="w-14 h-14 rounded-full bg-red-100 flex items-center justify-center mb-3">
          <AlertCircle className="w-7 h-7 text-red-600" />
        </div>
        <p className="font-semibold text-sm">Email delivery failed</p>
        <p className="text-xs text-muted-foreground mt-1">The email could not be sent. Please try again.</p>
      </div>
      <DialogFooter>
        <Button variant="outline" onClick={onReset}><RotateCw className="w-4 h-4 mr-1" />Retry</Button>
        <Button onClick={onClose}>Done</Button>
      </DialogFooter>
    </div>
  );
}