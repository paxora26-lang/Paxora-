import { apiFetch } from '@/lib/apiClient';

/**
 * Get all notification emails for a student:
 * - The student's own email
 * - Parent emails (if any parent has this student linked)
 */
export function getNotificationEmails(student, parents = []) {
  const emails = new Set();
  if (student?.email) emails.add(student.email);
  parents.forEach(parent => {
    if (parent.student_ids?.includes(student?.id) && parent.email) {
      emails.add(parent.email);
    }
  });
  return [...emails];
}

/**
 * Send a full result summary email for one student to their parents via /api/email/send.
 */
export async function sendFullResultSummary({ student, parents = [], scores = [], session, term, schoolName }) {
  const emails = getNotificationEmails(student, parents);
  if (emails.length === 0) return { delivered: [], failed: [] };

  const overallTotal = scores.reduce((s, r) => s + (r.total || 0), 0);
  const average = scores.length ? Math.round(overallTotal / scores.length) : 0;

  const subjectRows = scores.map(r =>
    `  • ${r.subjectName}: ${r.total} — ${r.grade}`
  ).join('\n');

  const emailSubject = `📋 Term Result Summary — ${student.full_name} (${term} ${session})`;
  const body = `
Dear Parent/Guardian of ${student.full_name},

The ${term} ${session} result for your ward is now available. Below is their full result summary:

Student: ${student.full_name}
Session: ${session}
Term: ${term}

SUBJECT RESULTS:
${subjectRows}

Overall Average: ${average}%
Total Score: ${overallTotal}

Please log in to the portal to view and print the full result card.

Regards,
${schoolName || 'School Management'}
  `.trim();

  return await apiFetch('/api/email/send', {
    method: 'POST',
    body: JSON.stringify({
      to: emails,
      subject: emailSubject,
      body,
      studentName: student.full_name,
      recipientRole: 'parent',
      notificationType: 'result_notification',
    }),
  });
}

/**
 * Send an absence notification to student and linked parents via /api/email/send.
 */
export async function sendAbsenceNotification({ student, parents = [], date, className, schoolName }) {
  const emails = getNotificationEmails(student, parents);
  if (emails.length === 0) return { delivered: [], failed: [] };

  const subject = `⚠️ Absence Alert — ${student.full_name}`;
  const body = `
Dear Parent/Guardian of ${student.full_name},

This is to notify you that your ward was marked ABSENT today.

👤 Student: ${student.full_name}
🏫 Class: ${className}
📅 Date: ${date}

If this is an error or you have already informed the school, please disregard this message.

Regards,
${schoolName || 'School Management'}
  `.trim();

  return await apiFetch('/api/email/send', {
    method: 'POST',
    body: JSON.stringify({
      to: emails,
      subject,
      body,
      studentName: student.full_name,
      recipientRole: 'parent',
      notificationType: 'attendance_alert',
    }),
  });
}