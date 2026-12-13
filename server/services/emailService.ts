import crypto from 'node:crypto';
import nodemailer from 'nodemailer';
import type { SupabaseClient } from '@supabase/supabase-js';

export type EmailSenderMode = 'central' | 'gmail_workspace';
export type EmailProviderName = 'resend' | 'smtp' | 'gmail_workspace' | 'none';

export interface SchoolEmailSettings {
  id?: string;
  school_id: string;
  sender_mode: EmailSenderMode;
  from_name: string;
  reply_to_email: string;
  verified_sender_email: string;
  daily_limit: number;
  emails_sent_today: number;
  quota_reset_date: string;
  enable_result_emails: boolean;
  enable_fee_reminders: boolean;
  enable_broadcast_emails: boolean;
  google_connected_email: string;
  last_error: string;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function isValidEmailAddress(value: string | null | undefined): boolean {
  return Boolean(value && EMAIL_RE.test(value.trim()));
}

export function extractEmailAddress(fromHeader: string): string {
  const match = fromHeader.match(/<([^>]+)>/);
  const raw = match ? match[1] : fromHeader;
  return raw.trim();
}

export function formatCentralSenderHeader(
  schoolDisplayName: string | null | undefined,
  baseFromHeader?: string | null
): string {
  const fallbackFrom =
    baseFromHeader?.trim() ||
    process.env.EMAIL_FROM?.trim() ||
    process.env.SMTP_FROM?.trim() ||
    'PaxoraEdu <noreply@paxoraedu.local>';
  const addr = extractEmailAddress(fallbackFrom);
  const cleanName = (schoolDisplayName || '').replace(/[\r\n"<>]/g, '').trim();
  if (!cleanName) return fallbackFrom;
  const label = cleanName.toLowerCase().includes('paxora')
    ? cleanName
    : `${cleanName} via PaxoraEdu`;
  return `"${label}" <${addr}>`;
}

export function computeNextRetryDelayMinutes(retryCount: number): number {
  if (retryCount <= 0) return 2;
  if (retryCount === 1) return 10;
  return 30;
}

export function shouldResetDailyQuota(quotaResetDate: string | null | undefined, todayUtc: string): boolean {
  if (!quotaResetDate) return true;
  return quotaResetDate.slice(0, 10) !== todayUtc;
}

export function canConsumeEmailQuota(
  settings: Pick<SchoolEmailSettings, 'daily_limit' | 'emails_sent_today' | 'quota_reset_date'>,
  todayUtc = new Date().toISOString().slice(0, 10)
): { allowed: boolean; sentToday: number; limit: number } {
  const limit = Number(settings.daily_limit ?? 500);
  const sentToday = shouldResetDailyQuota(settings.quota_reset_date, todayUtc)
    ? 0
    : Number(settings.emails_sent_today ?? 0);
  return {
    allowed: limit <= 0 ? false : sentToday < limit,
    sentToday,
    limit,
  };
}

export function resolveEmailTransport(
  senderMode: EmailSenderMode = 'central',
  googleAccessToken?: string
): EmailProviderName {
  const hasResend = Boolean(process.env.RESEND_API_KEY?.trim());
  const hasSmtp = Boolean(
    process.env.SMTP_HOST?.trim() && process.env.SMTP_USER?.trim() && process.env.SMTP_PASS?.trim()
  );
  const hasGmail = Boolean(googleAccessToken?.trim());

  if (senderMode === 'gmail_workspace' && hasGmail) {
    return 'gmail_workspace';
  }
  if (hasResend) return 'resend';
  if (hasSmtp) return 'smtp';
  if (hasGmail) return 'gmail_workspace';
  return 'none';
}

export function getServerEmailCapabilities() {
  const resendConfigured = Boolean(process.env.RESEND_API_KEY?.trim());
  const smtpConfigured = Boolean(
    process.env.SMTP_HOST?.trim() && process.env.SMTP_USER?.trim() && process.env.SMTP_PASS?.trim()
  );
  return {
    centralConfigured: resendConfigured || smtpConfigured,
    provider: resendConfigured ? 'resend' : smtpConfigured ? 'smtp' : 'none',
    defaultFrom: extractEmailAddress(
      process.env.EMAIL_FROM?.trim() || process.env.SMTP_FROM?.trim() || 'noreply@paxoraedu.local'
    ),
  };
}

export async function getSchoolEmailSettings(
  dbClient: SupabaseClient,
  schoolId: string
): Promise<SchoolEmailSettings> {
  const todayUtc = new Date().toISOString().slice(0, 10);
  const defaults: SchoolEmailSettings = {
    school_id: schoolId,
    sender_mode: 'central',
    from_name: '',
    reply_to_email: '',
    verified_sender_email: '',
    daily_limit: 500,
    emails_sent_today: 0,
    quota_reset_date: todayUtc,
    enable_result_emails: true,
    enable_fee_reminders: true,
    enable_broadcast_emails: true,
    google_connected_email: '',
    last_error: '',
  };

  try {
    const { data, error } = await dbClient
      .from('school_email_settings')
      .select('*')
      .eq('school_id', schoolId)
      .maybeSingle();

    if (!error && data) {
      const resetNeeded = shouldResetDailyQuota(data.quota_reset_date, todayUtc);
      return {
        ...defaults,
        ...data,
        emails_sent_today: resetNeeded ? 0 : Number(data.emails_sent_today ?? 0),
        quota_reset_date: resetNeeded ? todayUtc : String(data.quota_reset_date).slice(0, 10),
      };
    }
  } catch {
    // Table may not exist yet before migration 026 is run — fall back cleanly
  }

  // Enrich default from_name / reply_to_email from school_settings / school record
  try {
    const [schoolRes, settingsRes] = await Promise.all([
      dbClient.from('school').select('school_name,school_email').eq('id', schoolId).maybeSingle(),
      dbClient.from('school_settings').select('school_name').eq('school_id', schoolId).maybeSingle(),
    ]);
    defaults.from_name = settingsRes.data?.school_name || schoolRes.data?.school_name || '';
    defaults.reply_to_email = schoolRes.data?.school_email || '';
  } catch {
    // Non-blocking
  }

  return defaults;
}

export async function upsertSchoolEmailSettings(
  dbClient: SupabaseClient,
  schoolId: string,
  patch: Partial<SchoolEmailSettings>
): Promise<SchoolEmailSettings> {
  const existing = await getSchoolEmailSettings(dbClient, schoolId);
  const now = new Date().toISOString();
  const payload = {
    id: existing.id || crypto.randomUUID(),
    created_date: now,
    updated_date: now,
    school_id: schoolId,
    sender_mode: patch.sender_mode || existing.sender_mode || 'central',
    from_name: patch.from_name !== undefined ? patch.from_name : existing.from_name,
    reply_to_email: patch.reply_to_email !== undefined ? patch.reply_to_email : existing.reply_to_email,
    verified_sender_email:
      patch.verified_sender_email !== undefined ? patch.verified_sender_email : existing.verified_sender_email,
    daily_limit: patch.daily_limit !== undefined ? patch.daily_limit : existing.daily_limit,
    emails_sent_today:
      patch.emails_sent_today !== undefined ? patch.emails_sent_today : existing.emails_sent_today,
    quota_reset_date: patch.quota_reset_date || existing.quota_reset_date || now.slice(0, 10),
    enable_result_emails:
      patch.enable_result_emails !== undefined ? patch.enable_result_emails : existing.enable_result_emails,
    enable_fee_reminders:
      patch.enable_fee_reminders !== undefined ? patch.enable_fee_reminders : existing.enable_fee_reminders,
    enable_broadcast_emails:
      patch.enable_broadcast_emails !== undefined
        ? patch.enable_broadcast_emails
        : existing.enable_broadcast_emails,
    google_connected_email:
      patch.google_connected_email !== undefined ? patch.google_connected_email : existing.google_connected_email,
    last_error: patch.last_error !== undefined ? patch.last_error : existing.last_error,
  };

  const { data, error } = await dbClient
    .from('school_email_settings')
    .upsert(payload, { onConflict: 'school_id' })
    .select('*')
    .single();

  if (error) {
    throw new Error(error.message || 'Failed to save email settings');
  }
  return { ...existing, ...data };
}

async function sendViaGmailApi(
  accessToken: string,
  to: string,
  subject: string,
  body: string,
  replyTo?: string
) {
  const headers = [`To: ${to}`, `Subject: ${subject}`];
  if (replyTo && isValidEmailAddress(replyTo)) {
    headers.push(`Reply-To: ${replyTo}`);
  }
  headers.push('Content-Type: text/plain; charset=utf-8', '', body);
  const mime = headers.join('\r\n');
  const raw = Buffer.from(mime, 'utf-8').toString('base64url');
  const resp = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ raw }),
  });
  if (!resp.ok) {
    const errText = await resp.text().catch(() => '');
    throw new Error(`Gmail API error (${resp.status}): ${errText.slice(0, 200)}`);
  }
}

export async function dispatchEmailMessage({
  to,
  subject,
  body,
  html,
  settings,
  googleAccessToken,
}: {
  to: string;
  subject: string;
  body: string;
  html?: string;
  settings?: SchoolEmailSettings | null;
  googleAccessToken?: string;
}): Promise<{ provider: EmailProviderName; senderHeader: string }> {
  const mode: EmailSenderMode = settings?.sender_mode === 'gmail_workspace' ? 'gmail_workspace' : 'central';
  const provider = resolveEmailTransport(mode, googleAccessToken);

  if (provider === 'none') {
    const err = new Error(
      'Email sending is not configured on this server. Configure RESEND_API_KEY, SMTP_HOST/SMTP_USER/SMTP_PASS, or connect Gmail Workspace.'
    ) as Error & { code?: string };
    err.code = 'EMAIL_NOT_CONFIGURED';
    throw err;
  }

  const baseFrom = settings?.verified_sender_email?.trim() || undefined;
  const senderHeader = formatCentralSenderHeader(settings?.from_name, baseFrom);
  const replyTo = isValidEmailAddress(settings?.reply_to_email) ? settings!.reply_to_email.trim() : undefined;

  if (provider === 'gmail_workspace' && googleAccessToken) {
    await sendViaGmailApi(googleAccessToken, to, subject, body, replyTo);
    return {
      provider: 'gmail_workspace',
      senderHeader: settings?.google_connected_email || 'Gmail Workspace',
    };
  }

  if (provider === 'resend') {
    const resp = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${process.env.RESEND_API_KEY!.trim()}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: senderHeader,
        to: [to],
        ...(replyTo ? { reply_to: replyTo } : {}),
        subject,
        text: body,
        ...(html ? { html } : {}),
      }),
    });
    if (!resp.ok) {
      const errText = await resp.text().catch(() => '');
      throw new Error(`Resend API error (${resp.status}): ${errText.slice(0, 200)}`);
    }
    return { provider: 'resend', senderHeader };
  }

  // SMTP via Nodemailer
  const port = Number(process.env.SMTP_PORT || 587);
  const transporter = nodemailer.createTransport({
    host: process.env.SMTP_HOST!.trim(),
    port,
    secure: port === 465,
    auth: {
      user: process.env.SMTP_USER!.trim(),
      pass: process.env.SMTP_PASS!.trim(),
    },
  });
  await transporter.sendMail({
    from: senderHeader,
    to,
    ...(replyTo ? { replyTo } : {}),
    subject,
    text: body,
    ...(html ? { html } : {}),
  });
  return { provider: 'smtp', senderHeader };
}

export async function incrementSchoolSentQuota(
  dbClient: SupabaseClient,
  schoolId: string,
  count: number,
  lastError = ''
): Promise<void> {
  if (!schoolId) return;
  const todayUtc = new Date().toISOString().slice(0, 10);
  try {
    const current = await getSchoolEmailSettings(dbClient, schoolId);
    const baseCount = shouldResetDailyQuota(current.quota_reset_date, todayUtc)
      ? 0
      : Number(current.emails_sent_today || 0);
    await upsertSchoolEmailSettings(dbClient, schoolId, {
      emails_sent_today: baseCount + Math.max(0, count),
      quota_reset_date: todayUtc,
      ...(lastError !== undefined ? { last_error: lastError } : {}),
    });
  } catch {
    // Non-blocking when table migration is not yet applied
  }
}

export function isChannelEnabledForType(
  settings: SchoolEmailSettings,
  notificationType?: string | null
): boolean {
  if (notificationType === 'result_notification') return settings.enable_result_emails !== false;
  if (notificationType === 'fee_reminder') return settings.enable_fee_reminders !== false;
  if (notificationType === 'general_message') return settings.enable_broadcast_emails !== false;
  return true;
}

export async function enqueueEmailBatch({
  dbClient,
  schoolId,
  recipients,
  subject,
  body,
  notificationType = 'general_message',
  priority = 5,
}: {
  dbClient: SupabaseClient;
  schoolId: string;
  recipients: Array<{ email: string; name?: string; role?: string }>;
  subject: string;
  body: string;
  notificationType?: string;
  priority?: number;
}): Promise<{ batchId: string; queuedCount: number }> {
  const batchId = crypto.randomUUID();
  const now = new Date().toISOString();
  const uniqueMap = new Map<string, { email: string; name: string; role: string }>();
  for (const r of recipients) {
    const email = (r.email || '').trim().toLowerCase();
    if (!isValidEmailAddress(email)) continue;
    if (!uniqueMap.has(email)) {
      uniqueMap.set(email, {
        email,
        name: (r.name || '').trim(),
        role: r.role || 'parent',
      });
    }
  }

  const uniqueRecipients = Array.from(uniqueMap.values()).slice(0, 500);
  if (uniqueRecipients.length === 0) {
    return { batchId, queuedCount: 0 };
  }

  const rows = uniqueRecipients.map((r) => ({
    id: crypto.randomUUID(),
    created_date: now,
    updated_date: now,
    school_id: schoolId,
    notification_type: notificationType,
    channel: 'email',
    recipient: r.email,
    recipient_name: r.name || null,
    recipient_role: r.role,
    subject: subject.trim(),
    body: body.trim(),
    status: 'pending',
    priority,
    retry_count: 0,
    batch_id: batchId,
    idempotency_key: `${batchId}:${r.email}`,
  }));

  const chunkSize = 100;
  let inserted = 0;
  for (let i = 0; i < rows.length; i += chunkSize) {
    const chunk = rows.slice(i, i + chunkSize);
    const { error } = await dbClient.from('notification_job').insert(chunk);
    if (error) {
      // Retry without new columns if migration 026 is not yet applied
      const fallbackChunk = chunk.map(
        ({ retry_count: _rc, batch_id: _b, idempotency_key: _ik, updated_date: _ud, ...rest }) => rest
      );
      const { error: fallbackErr } = await dbClient.from('notification_job').insert(fallbackChunk);
      if (fallbackErr) {
        throw new Error(fallbackErr.message || 'Failed to enqueue email jobs');
      }
    }
    inserted += chunk.length;
  }

  return { batchId, queuedCount: inserted };
}

async function safeUpdateJob(
  dbClient: SupabaseClient,
  jobId: string,
  payload: Record<string, unknown>
) {
  const { error } = await dbClient.from('notification_job').update(payload).eq('id', jobId);
  if (error) {
    const corePayload: Record<string, unknown> = {};
    if (payload.status !== undefined) corePayload.status = payload.status;
    if (payload.sent_time !== undefined) corePayload.sent_time = payload.sent_time;
    if (payload.error_message !== undefined) corePayload.error_message = payload.error_message;
    if (Object.keys(corePayload).length > 0) {
      await dbClient.from('notification_job').update(corePayload).eq('id', jobId);
    }
  }
}

export async function processEmailQueue({
  dbClient,
  schoolId = null,
  limit = 25,
  googleAccessToken,
}: {
  dbClient: SupabaseClient;
  schoolId?: string | null;
  limit?: number;
  googleAccessToken?: string;
}): Promise<{ processed: number; delivered: number; failed: number; retrying: number; remaining: number }> {
  const nowIso = new Date().toISOString();
  const safeLimit = Math.min(Math.max(1, limit), 100);

  let query = dbClient
    .from('notification_job')
    .select('*')
    .eq('channel', 'email')
    .in('status', ['pending', 'retrying'])
    .order('created_date', { ascending: true })
    .limit(safeLimit);

  if (schoolId) {
    query = query.eq('school_id', schoolId);
  }

  const { data: jobs, error } = await query;
  if (error) {
    throw new Error(error.message || 'Failed to query email queue');
  }

  const dueJobs = (jobs || []).filter(
    (j) => !j.next_retry_at || String(j.next_retry_at) <= nowIso
  );

  const settingsCache = new Map<string, SchoolEmailSettings>();
  const deliveredCounts = new Map<string, number>();

  let processed = 0;
  let delivered = 0;
  let failed = 0;
  let retrying = 0;

  for (const job of dueJobs) {
    processed++;
    const sid = String(job.school_id || '');
    if (!sid || !isValidEmailAddress(job.recipient)) {
      failed++;
      await safeUpdateJob(dbClient, job.id, {
        status: 'failed',
        error_message: 'Missing school context or invalid recipient email',
      });
      continue;
    }

    let settings = settingsCache.get(sid);
    if (!settings) {
      settings = await getSchoolEmailSettings(dbClient, sid);
      settingsCache.set(sid, settings);
    }

    if (!isChannelEnabledForType(settings, job.notification_type)) {
      failed++;
      await safeUpdateJob(dbClient, job.id, {
        status: 'failed',
        error_message: `Email channel disabled for ${job.notification_type || 'this message type'}`,
      });
      continue;
    }

    const quota = canConsumeEmailQuota(settings);
    const alreadySentThisRun = deliveredCounts.get(sid) || 0;
    if (!quota.allowed || quota.sentToday + alreadySentThisRun >= quota.limit) {
      retrying++;
      const nextRetry = new Date(Date.now() + 60 * 60 * 1000).toISOString();
      await safeUpdateJob(dbClient, job.id, {
        status: 'retrying',
        next_retry_at: nextRetry,
        error_message: `Daily school email quota reached (${quota.limit})`,
      });
      continue;
    }

    try {
      const result = await dispatchEmailMessage({
        to: job.recipient,
        subject: job.subject || 'PaxoraEdu Notification',
        body: job.body || '',
        settings,
        googleAccessToken,
      });

      delivered++;
      deliveredCounts.set(sid, alreadySentThisRun + 1);
      await safeUpdateJob(dbClient, job.id, {
        status: 'delivered',
        sent_time: new Date().toISOString(),
        provider: result.provider,
        sender_email: result.senderHeader,
        error_message: null,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Email delivery failed';
      const currentRetries = Number(job.retry_count || 0);
      const isConfigMissing = (err as { code?: string })?.code === 'EMAIL_NOT_CONFIGURED';
      if (!isConfigMissing && currentRetries < 2) {
        retrying++;
        const nextRetry = new Date(
          Date.now() + computeNextRetryDelayMinutes(currentRetries) * 60 * 1000
        ).toISOString();
        await safeUpdateJob(dbClient, job.id, {
          status: 'retrying',
          retry_count: currentRetries + 1,
          next_retry_at: nextRetry,
          error_message: msg.slice(0, 500),
        });
      } else {
        failed++;
        await safeUpdateJob(dbClient, job.id, {
          status: 'failed',
          retry_count: currentRetries + 1,
          error_message: msg.slice(0, 500),
        });
      }
    }
  }

  for (const [sid, count] of deliveredCounts.entries()) {
    await incrementSchoolSentQuota(dbClient, sid, count, '');
  }

  let countQuery = dbClient
    .from('notification_job')
    .select('id', { count: 'exact', head: true })
    .eq('channel', 'email')
    .in('status', ['pending', 'retrying']);
  if (schoolId) countQuery = countQuery.eq('school_id', schoolId);
  const { count: remaining } = await countQuery;

  return {
    processed,
    delivered,
    failed,
    retrying,
    remaining: remaining ?? 0,
  };
}
