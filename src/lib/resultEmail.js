import { base44 } from '@/api/base44Client';
import { apiFetch } from '@/lib/apiClient';

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function isValidEmail(email) {
  return !!email && typeof email === 'string' && EMAIL_REGEX.test(email.trim());
}

/**
 * Resolve all email recipients for a student:
 *  - linked parents with valid emails
 *  - the student's own email (if valid)
 */
export function getStudentRecipients(student, parents = []) {
  if (!student) {
    return { parentEmails: [], studentEmail: null, hasParentEmail: false, hasStudentEmail: false, linkedParents: [] };
  }
  const linkedParents = parents.filter(p => p.student_ids?.includes(student.id));
  const parentEmails = linkedParents
    .filter(p => isValidEmail(p.email))
    .map(p => ({ email: p.email.trim(), name: p.full_name, id: p.id }));
  const studentEmail = isValidEmail(student.email) ? student.email.trim() : null;
  return {
    parentEmails,
    studentEmail,
    hasParentEmail: parentEmails.length > 0,
    hasStudentEmail: !!studentEmail,
    linkedParents,
  };
}

/**
 * Build a professional plain-text result email body.
 */
export function buildResultEmailContent({ student, classObj, department, session, term, scores, average, position, settings }) {
  const schoolName = settings?.school_name || 'School Management';
  const className = classObj?.name || '—';
  const deptName = department?.name || '';
  const admissionNo = student?.admission_number || '';

  const subjectRows = (scores || []).map(s => `  • ${s.subjectName}: ${s.total}% (${s.grade})`).join('\n');
  const positionText = position
    ? typeof position === 'object'
      ? (position.rank || position.overallPosition?.rank || 'N/A')
      : position
    : 'N/A';

  const subject = `📋 Academic Result — ${student.full_name} | ${term} ${session}`;
  const body = `Dear Parent/Guardian,

Your child's academic result has been published.

━━━━━━━━━━━━━━━━━━━━━━
STUDENT DETAILS
━━━━━━━━━━━━━━━━━━━━━━
• Name: ${student.full_name}
• Admission No: ${admissionNo || 'N/A'}
• Class: ${className}
${deptName ? `• Department: ${deptName}\n` : ''}• Session: ${session}
• Term: ${term}

━━━━━━━━━━━━━━━━━━━━━━
SUBJECT RESULTS
━━━━━━━━━━━━━━━━━━━━━━
${subjectRows || 'No scores recorded.'}

━━━━━━━━━━━━━━━━━━━━━━
SUMMARY
━━━━━━━━━━━━━━━━━━━━━━
• Overall Average: ${average}%
• Position: ${positionText}

Please log in to the school portal to view and print the full result card.

Regards,
${schoolName}`;

  return { subject, body };
}

function isConfigOrQuotaError(error) {
  if (error?.code === 'EMAIL_NOT_CONFIGURED' || error?.status === 503) return true;
  const msg = ((error?.message || error?.error || String(error)) + '').toLowerCase();
  return msg.includes('credit') || msg.includes('quota') || msg.includes('exhausted')
    || msg.includes('limit') || msg.includes('unavailable') || msg.includes('not configured');
}

function logEmail({ schoolId, recipient, recipientName, recipientRole, subject, bodyText, status, errorMessage, session, term }) {
  try {
    base44.entities.NotificationJob.create({
      ...(schoolId ? { school_id: schoolId } : {}),
      notification_type: 'result_notification',
      channel: 'email',
      recipient,
      recipient_name: recipientName,
      recipient_role: recipientRole,
      subject,
      body: bodyText || `${session || ''} — ${term || ''}`,
      status,
      error_message: errorMessage,
      sent_time: status === 'delivered' ? new Date().toISOString() : undefined,
    }).catch(() => {});
  } catch { /* ignore */ }
}

/**
 * Send a single result email via server-side /api/email/send.
 */
export async function sendResultEmail({ to, subject, body, studentName, schoolId, recipientRole = 'parent', session, term }) {
  if (!isValidEmail(to)) {
    return { success: false, status: 'no_email', error: 'Invalid email address' };
  }

  try {
    await apiFetch('/api/email/send', {
      method: 'POST',
      body: JSON.stringify({
        to,
        subject,
        body,
        studentName,
        recipientRole,
        notificationType: 'result_notification',
      }),
    });
    return { success: true, status: 'delivered' };
  } catch (error) {
    const status = isConfigOrQuotaError(error) ? 'credit_unavailable' : 'failed';
    const errMsg = error?.message || String(error);
    logEmail({ schoolId, recipient: to, recipientName: studentName, recipientRole, subject, bodyText: body, status: 'failed', errorMessage: errMsg, session, term });
    return { success: false, status, error: errMsg };
  }
}

/**
 * Send result emails in sequence (not parallel) so the browser doesn't freeze
 * and we get accurate progress. Calls onProgress({ sent, failed, total, current }).
 */
export async function sendBulkResultEmails({ recipients, onProgress }) {
  let sent = 0, failed = 0, creditUnavailable = false;
  const failedRecipients = [];

  for (let i = 0; i < recipients.length; i++) {
    const r = recipients[i];
    const result = await sendResultEmail(r);
    if (result.success) {
      sent++;
    } else {
      failed++;
      if (result.status === 'credit_unavailable') creditUnavailable = true;
      failedRecipients.push({ ...r, error: result.error, status: result.status });
    }
    if (onProgress) onProgress({ sent, failed, total: recipients.length, current: i + 1 });
  }

  return { sent, failed, total: recipients.length, creditUnavailable, failedRecipients };
}