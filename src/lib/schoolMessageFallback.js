import { base44 } from '@/api/base44Client';
import { apiFetch } from '@/lib/apiClient';

/**
 * Sends an in-app broadcast message (`Message` table) and, when `send_email`
 * is enabled, queues + processes central PaxoraEdu / Gmail email delivery
 * via `POST /api/email/queue`.
 */
export async function sendSchoolBroadcast({
  school_id,
  full_name,
  title,
  body,
  target = 'all',
  send_email = false,
}) {
  if (!school_id) throw new Error('School ID is required');
  if (!title?.trim() || !body?.trim()) throw new Error('Title and message are required');

  const message = await base44.entities.Message.create({
    school_id,
    title: title.trim(),
    body: body.trim(),
    target,
    sent_by: full_name || 'Admin',
  });

  if (!send_email) {
    return {
      in_app: true,
      message_id: message?.id || null,
      queued: 0,
      email_queued: 0,
      delivered: 0,
      failed: 0,
      remaining: 0,
    };
  }

  try {
    const queueRes = await apiFetch('/api/email/queue', {
      method: 'POST',
      body: JSON.stringify({
        subject: title.trim(),
        body: body.trim(),
        target,
        notificationType: 'general_message',
        processNow: true,
      }),
    });

    const queued = Number(queueRes?.queued || 0);
    const delivered = Number(queueRes?.delivered || 0);
    const failed = Number(queueRes?.failed || 0);
    const remaining = Number(queueRes?.remaining || 0);

    let pendingReason = null;
    if (queued > 0 && queueRes?.transportConfigured === false) {
      pendingReason =
        'Email provider is not yet configured on the server; jobs are queued for retry once Resend, SMTP, or Gmail Workspace is connected.';
    }

    return {
      in_app: true,
      message_id: message?.id || null,
      batch_id: queueRes?.batchId || null,
      queued,
      email_queued: queued,
      delivered,
      failed,
      remaining,
      pending_reason: pendingReason,
    };
  } catch (err) {
    return {
      in_app: true,
      message_id: message?.id || null,
      queued: 0,
      email_queued: 0,
      delivered: 0,
      failed: 0,
      pending_reason: err?.message || 'In-app message saved, but email queueing failed.',
    };
  }
}
