import crypto from 'node:crypto';
import { Router } from 'express';
import { GoogleGenAI } from '@google/genai';
import { z } from 'zod';
import {
  createSupabaseAdminClient,
  createSupabaseUserClient,
  requireAuthUser,
  type AuthenticatedRequest,
} from '../supabase.ts';
import { createRateLimiter } from '../rateLimit.ts';
import {
  canConsumeEmailQuota,
  dispatchEmailMessage,
  enqueueEmailBatch,
  getSchoolEmailSettings,
  getServerEmailCapabilities,
  incrementSchoolSentQuota,
  isChannelEnabledForType,
  processEmailQueue,
  resolveEmailTransport,
  upsertSchoolEmailSettings,
} from '../services/emailService.ts';

const router = Router();

const aiLimiter = createRateLimiter({
  windowMs: 60 * 1000,
  maxRequests: 30,
  message: 'AI rate limit exceeded. Please wait a minute before sending another request.',
});

const emailLimiter = createRateLimiter({
  windowMs: 60 * 1000,
  maxRequests: 40,
  message: 'Email rate limit exceeded. Please wait before sending more emails.',
});

const meetLimiter = createRateLimiter({
  windowMs: 60 * 1000,
  maxRequests: 20,
  message: 'Google Meet creation rate limit exceeded.',
});

const geminiSchema = z.object({
  prompt: z.string().trim().min(1, 'Prompt is required').max(30000),
  systemInstruction: z.string().trim().max(12000).optional(),
  history: z
    .array(
      z.object({
        role: z.enum(['user', 'assistant', 'model']),
        content: z.string().max(12000),
      })
    )
    .max(30)
    .optional(),
  jsonMode: z.boolean().optional(),
  responseSchema: z.record(z.string(), z.unknown()).optional(),
  pdfBase64: z
    .string()
    .max(7_000_000, 'PDF payload exceeds 5 MB limit')
    .optional(),
});

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

router.post('/ai/generate', requireAuthUser, aiLimiter, async (req: AuthenticatedRequest, res) => {
  const parsed = geminiSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid AI request payload' });
    return;
  }

  const ai = getGeminiClient();
  if (!ai) {
    res.status(503).json({
      error: 'Gemini AI is not configured on this server. Add GEMINI_API_KEY to server secrets.',
      code: 'GEMINI_NOT_CONFIGURED',
    });
    return;
  }

  const { prompt, systemInstruction, history, jsonMode, responseSchema, pdfBase64 } = parsed.data;

  if (pdfBase64) {
    const approxBytes = Math.floor((pdfBase64.length * 3) / 4);
    if (approxBytes > 5 * 1024 * 1024) {
      res.status(400).json({ error: 'PDF size exceeds maximum 5 MB limit' });
      return;
    }
  }

  try {
    const parts: Array<Record<string, unknown>> = [];
    if (pdfBase64) {
      const cleaned = pdfBase64.replace(/^data:application\/pdf;base64,/, '');
      parts.push({
        inlineData: {
          mimeType: 'application/pdf',
          data: cleaned,
        },
      });
    }

    const historyText = (history || [])
      .map((m) => `${m.role === 'user' ? 'Student' : 'Coach'}: ${m.content}`)
      .join('\n\n');
    const fullPrompt = historyText
      ? `${historyText}\n\nStudent: ${prompt}\n\nRespond clearly as the Academic Coach.`
      : prompt;

    parts.push({ text: fullPrompt });

    const config: Record<string, unknown> = {
      ...(systemInstruction ? { systemInstruction } : {}),
      ...(jsonMode || responseSchema ? { responseMimeType: 'application/json' } : {}),
      ...(responseSchema ? { responseSchema } : {}),
    };

    const response = await Promise.race([
      ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: [{ role: 'user', parts }],
        config,
      }),
      new Promise<never>((_, reject) => setTimeout(() => reject(new Error('AI request timed out after 30s')), 30000)),
    ]);

    const text = response?.text || '';
    let json: unknown = null;
    if (jsonMode || responseSchema) {
      try {
        json = JSON.parse(text);
      } catch {
        // Return raw text if JSON parsing fails
      }
    }

    res.json({ text, json });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'AI generation failed';
    res.status(msg.includes('timed out') ? 504 : 500).json({ error: msg });
  }
});

const sendEmailSchema = z.object({
  to: z.union([
    z.string().trim().email('Valid recipient email required'),
    z.array(z.string().trim().email()).min(1).max(50),
  ]),
  subject: z.string().trim().min(1, 'Subject is required').max(300),
  body: z.string().trim().min(1, 'Email body is required').max(50000),
  html: z.string().max(100000).optional(),
  studentName: z.string().trim().max(200).optional(),
  recipientRole: z.enum(['parent', 'staff', 'student', 'admin']).optional(),
  notificationType: z
    .enum([
      'fee_reminder',
      'attendance_alert',
      'result_notification',
      'library_reminder',
      'birthday_message',
      'behaviour_alert',
      'inventory_alert',
      'subscription_reminder',
      'general_message',
    ])
    .optional(),
});

const emailSettingsUpdateSchema = z.object({
  sender_mode: z.enum(['central', 'gmail_workspace']).optional(),
  from_name: z.string().trim().max(120).optional(),
  reply_to_email: z.union([z.string().trim().email(), z.literal('')]).optional(),
  daily_limit: z.number().int().min(0).max(50000).optional(),
  enable_result_emails: z.boolean().optional(),
  enable_fee_reminders: z.boolean().optional(),
  enable_broadcast_emails: z.boolean().optional(),
  google_connected_email: z.union([z.string().trim().email(), z.literal('')]).optional(),
});

const queueEmailSchema = z.object({
  subject: z.string().trim().min(1, 'Subject is required').max(300),
  body: z.string().trim().min(1, 'Email body is required').max(50000),
  target: z.enum(['all', 'parents', 'students', 'staff']).optional(),
  notificationType: z
    .enum([
      'fee_reminder',
      'attendance_alert',
      'result_notification',
      'library_reminder',
      'birthday_message',
      'behaviour_alert',
      'inventory_alert',
      'subscription_reminder',
      'general_message',
    ])
    .optional(),
  recipients: z
    .array(
      z.object({
        email: z.string().trim().email(),
        name: z.string().trim().max(200).optional(),
        role: z.enum(['parent', 'staff', 'student', 'admin']).optional(),
      })
    )
    .max(500)
    .optional(),
  processNow: z.boolean().optional(),
});

router.get('/email/settings', requireAuthUser, async (req: AuthenticatedRequest, res) => {
  const authUser = req.authUser!;
  const isStaffOrAdmin =
    authUser.isPlatformAdmin || authUser.role === 'admin' || authUser.role === 'staff';
  if (!isStaffOrAdmin) {
    res.status(403).json({ error: 'Only school staff or administrators can view email settings' });
    return;
  }

  const schoolId =
    authUser.isPlatformAdmin && typeof req.query.school_id === 'string' && req.query.school_id.trim()
      ? req.query.school_id.trim()
      : authUser.schoolId;

  if (!schoolId) {
    res.json({ settings: null, capabilities: getServerEmailCapabilities() });
    return;
  }

  const dbClient = createSupabaseAdminClient() || createSupabaseUserClient(authUser.accessToken);
  try {
    const settings = await getSchoolEmailSettings(dbClient, schoolId);
    res.json({ settings, capabilities: getServerEmailCapabilities() });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to load email settings' });
  }
});

router.put('/email/settings', requireAuthUser, async (req: AuthenticatedRequest, res) => {
  const authUser = req.authUser!;
  if (!authUser.isPlatformAdmin && authUser.role !== 'admin') {
    res.status(403).json({ error: 'Only school administrators can update email settings' });
    return;
  }

  const parsed = emailSettingsUpdateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid email settings payload' });
    return;
  }

  const schoolId =
    authUser.isPlatformAdmin && typeof req.query.school_id === 'string' && req.query.school_id.trim()
      ? req.query.school_id.trim()
      : authUser.schoolId;

  if (!schoolId) {
    res.status(400).json({ error: 'Missing school context' });
    return;
  }

  const patch = { ...parsed.data };
  if (!authUser.isPlatformAdmin) {
    delete patch.daily_limit;
  }

  const dbClient = createSupabaseAdminClient() || createSupabaseUserClient(authUser.accessToken);
  try {
    const settings = await upsertSchoolEmailSettings(dbClient, schoolId, patch);
    res.json({ settings, capabilities: getServerEmailCapabilities() });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to save email settings' });
  }
});

router.post('/email/test', requireAuthUser, emailLimiter, async (req: AuthenticatedRequest, res) => {
  const authUser = req.authUser!;
  if (!authUser.isPlatformAdmin && authUser.role !== 'admin') {
    res.status(403).json({ error: 'Only school administrators can send test emails' });
    return;
  }

  const parsed = z.object({ to: z.string().trim().email('Valid test recipient email is required') }).safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Valid recipient email required' });
    return;
  }

  const googleAccessToken =
    typeof req.headers['x-google-access-token'] === 'string'
      ? req.headers['x-google-access-token'].trim()
      : '';

  const dbClient = createSupabaseAdminClient() || createSupabaseUserClient(authUser.accessToken);
  const settings = authUser.schoolId ? await getSchoolEmailSettings(dbClient, authUser.schoolId) : null;

  try {
    const result = await dispatchEmailMessage({
      to: parsed.data.to,
      subject: `PaxoraEdu Email Verification — ${settings?.from_name || 'Your School'}`,
      body: `This is a live delivery test from PaxoraEdu.\n\nDelivery mode: ${settings?.sender_mode || 'central'}\nReply-To: ${settings?.reply_to_email || 'Not set'}\n\nIf parents reply to messages from your school, replies go to your configured Reply-To address.`,
      settings,
      googleAccessToken,
    });
    if (authUser.schoolId) {
      await incrementSchoolSentQuota(dbClient, authUser.schoolId, 1, '');
    }
    res.json({ success: true, provider: result.provider, senderHeader: result.senderHeader });
  } catch (err) {
    const code = (err as { code?: string })?.code;
    const msg = err instanceof Error ? err.message : 'Test email failed';
    if (authUser.schoolId) {
      await incrementSchoolSentQuota(dbClient, authUser.schoolId, 0, msg.slice(0, 300));
    }
    res.status(code === 'EMAIL_NOT_CONFIGURED' ? 503 : 502).json({ error: msg, code });
  }
});

router.post('/email/queue', requireAuthUser, emailLimiter, async (req: AuthenticatedRequest, res) => {
  const authUser = req.authUser!;
  const isStaffOrAdmin =
    authUser.isPlatformAdmin || authUser.role === 'admin' || authUser.role === 'staff';
  if (!isStaffOrAdmin) {
    res.status(403).json({ error: 'Only school staff or administrators can queue emails' });
    return;
  }
  if (!authUser.schoolId) {
    res.status(400).json({ error: 'Missing school context' });
    return;
  }

  const parsed = queueEmailSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid queue payload' });
    return;
  }

  const dbClient = createSupabaseAdminClient() || createSupabaseUserClient(authUser.accessToken);
  const { subject, body, target, notificationType, processNow } = parsed.data;
  let recipients = parsed.data.recipients || [];

  try {
    if (recipients.length === 0 && target) {
      const gathered: Array<{ email: string; name?: string; role?: 'parent' | 'staff' | 'student' | 'admin' }> = [];
      if (target === 'parents' || target === 'all') {
        const { data: parents } = await dbClient
          .from('parent')
          .select('full_name,email,gmail')
          .eq('school_id', authUser.schoolId)
          .limit(2000);
        for (const p of parents || []) {
          const email = String(p.gmail || p.email || '').trim();
          if (email) gathered.push({ email, name: p.full_name || '', role: 'parent' });
        }
      }
      if (target === 'students' || target === 'all') {
        const { data: students } = await dbClient
          .from('student')
          .select('full_name,email,gmail')
          .eq('school_id', authUser.schoolId)
          .limit(2000);
        for (const s of students || []) {
          const email = String(s.gmail || s.email || '').trim();
          if (email) gathered.push({ email, name: s.full_name || '', role: 'student' });
        }
      }
      if (target === 'staff' || target === 'all') {
        const { data: staff } = await dbClient
          .from('staff_member')
          .select('full_name,email')
          .eq('school_id', authUser.schoolId)
          .limit(1000);
        for (const s of staff || []) {
          const email = String(s.email || '').trim();
          if (email) gathered.push({ email, name: s.full_name || '', role: 'staff' });
        }
      }
      recipients = gathered;
    }

    if (recipients.length === 0) {
      res.json({ batchId: null, queued: 0, processed: 0, delivered: 0, failed: 0, retrying: 0, remaining: 0 });
      return;
    }

    const { batchId, queuedCount } = await enqueueEmailBatch({
      dbClient,
      schoolId: authUser.schoolId,
      recipients,
      subject,
      body,
      notificationType: notificationType || 'general_message',
    });

    const googleAccessToken =
      typeof req.headers['x-google-access-token'] === 'string'
        ? req.headers['x-google-access-token'].trim()
        : '';
    const settings = await getSchoolEmailSettings(dbClient, authUser.schoolId);
    const transport = resolveEmailTransport(settings.sender_mode, googleAccessToken);

    let queueResult = { processed: 0, delivered: 0, failed: 0, retrying: 0, remaining: queuedCount };
    if (processNow !== false && transport !== 'none') {
      queueResult = await processEmailQueue({
        dbClient,
        schoolId: authUser.schoolId,
        limit: 25,
        googleAccessToken,
      });
    }

    res.json({
      batchId,
      queued: queuedCount,
      transportConfigured: transport !== 'none',
      ...queueResult,
    });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to queue emails' });
  }
});

router.post('/email/queue/process', requireAuthUser, emailLimiter, async (req: AuthenticatedRequest, res) => {
  const authUser = req.authUser!;
  const isStaffOrAdmin =
    authUser.isPlatformAdmin || authUser.role === 'admin' || authUser.role === 'staff';
  if (!isStaffOrAdmin) {
    res.status(403).json({ error: 'Only school staff, administrators, or platform admins can process email queues' });
    return;
  }

  const targetSchoolId = authUser.isPlatformAdmin
    ? (typeof req.body?.school_id === 'string' && req.body.school_id.trim() ? req.body.school_id.trim() : null)
    : authUser.schoolId;

  if (!authUser.isPlatformAdmin && !targetSchoolId) {
    res.status(400).json({ error: 'Missing school context' });
    return;
  }

  const limit = Math.min(Math.max(1, Number(req.body?.limit || 40)), 100);
  const googleAccessToken =
    typeof req.headers['x-google-access-token'] === 'string'
      ? req.headers['x-google-access-token'].trim()
      : '';

  const dbClient = createSupabaseAdminClient() || createSupabaseUserClient(authUser.accessToken);
  try {
    const result = await processEmailQueue({
      dbClient,
      schoolId: targetSchoolId,
      limit,
      googleAccessToken,
    });
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Queue processing failed' });
  }
});

router.post('/email/send', requireAuthUser, emailLimiter, async (req: AuthenticatedRequest, res) => {
  const authUser = req.authUser!;
  const isStaffOrAdmin =
    authUser.isPlatformAdmin || authUser.role === 'admin' || authUser.role === 'staff';
  if (!isStaffOrAdmin) {
    res.status(403).json({ error: 'Only school staff or administrators can send emails' });
    return;
  }

  const parsed = sendEmailSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid email payload' });
    return;
  }

  const googleAccessToken =
    typeof req.headers['x-google-access-token'] === 'string'
      ? req.headers['x-google-access-token'].trim()
      : '';

  const dbClient = createSupabaseAdminClient() || createSupabaseUserClient(authUser.accessToken);
  const settings = authUser.schoolId ? await getSchoolEmailSettings(dbClient, authUser.schoolId) : null;
  const transport = resolveEmailTransport(settings?.sender_mode || 'central', googleAccessToken);

  if (transport === 'none') {
    res.status(503).json({
      error:
        'Email sending is not configured on this server. Configure RESEND_API_KEY, SMTP_HOST/SMTP_USER/SMTP_PASS, or connect Gmail Workspace OAuth.',
      code: 'EMAIL_NOT_CONFIGURED',
    });
    return;
  }

  const recipients = Array.isArray(parsed.data.to) ? parsed.data.to : [parsed.data.to];
  const { subject, body, html, studentName, recipientRole, notificationType } = parsed.data;

  if (settings && !isChannelEnabledForType(settings, notificationType)) {
    res.status(403).json({
      error: `Email delivery for ${notificationType || 'this category'} is disabled in school email settings.`,
      code: 'EMAIL_CHANNEL_DISABLED',
    });
    return;
  }

  if (settings) {
    const quota = canConsumeEmailQuota(settings);
    if (!quota.allowed || quota.sentToday + recipients.length > quota.limit) {
      res.status(429).json({
        error: `Daily school email quota reached (${quota.sentToday}/${quota.limit}).`,
        code: 'EMAIL_QUOTA_EXCEEDED',
      });
      return;
    }
  }

  const delivered: string[] = [];
  const failed: Array<{ email: string; error: string }> = [];
  let usedProvider: string = transport;
  let usedSender = '';

  for (const recipient of recipients) {
    try {
      const result = await dispatchEmailMessage({
        to: recipient,
        subject,
        body,
        html,
        settings,
        googleAccessToken,
      });
      usedProvider = result.provider;
      usedSender = result.senderHeader;
      delivered.push(recipient);
    } catch (err) {
      failed.push({
        email: recipient,
        error: err instanceof Error ? err.message : 'Delivery failed',
      });
    }
  }

  if (authUser.schoolId) {
    await incrementSchoolSentQuota(
      dbClient,
      authUser.schoolId,
      delivered.length,
      failed[0]?.error ? failed[0].error.slice(0, 300) : ''
    );
    const now = new Date().toISOString();
    const jobRows: Array<Record<string, unknown>> = [
      ...delivered.map((recipient) => ({
        id: crypto.randomUUID(),
        created_date: now,
        updated_date: now,
        school_id: authUser.schoolId!,
        notification_type: notificationType || 'general_message',
        channel: 'email',
        recipient,
        recipient_name: studentName || null,
        recipient_role: recipientRole || 'parent',
        subject,
        body,
        status: 'delivered',
        provider: usedProvider,
        sender_email: usedSender,
        sent_time: now,
      })),
      ...failed.map((f) => ({
        id: crypto.randomUUID(),
        created_date: now,
        updated_date: now,
        school_id: authUser.schoolId!,
        notification_type: notificationType || 'general_message',
        channel: 'email',
        recipient: f.email,
        recipient_name: studentName || null,
        recipient_role: recipientRole || 'parent',
        subject,
        body,
        status: 'failed',
        provider: usedProvider,
        error_message: f.error,
      })),
    ];
    if (jobRows.length > 0) {
      try {
        const { error: insertErr } = await dbClient.from('notification_job').insert(jobRows);
        if (insertErr) {
          const fallbackRows = jobRows.map(({ provider: _p, sender_email: _se, updated_date: _ud, ...rest }) => rest);
          await dbClient.from('notification_job').insert(fallbackRows);
        }
      } catch {
        // Non-blocking audit logging
      }
    }
  }

  if (delivered.length === 0 && failed.length > 0) {
    res.status(502).json({
      success: false,
      delivered,
      failed,
      error: failed[0].error,
    });
    return;
  }

  res.json({
    success: true,
    status: 'delivered',
    provider: usedProvider,
    delivered,
    failed,
  });
});

const createMeetSchema = z.object({
  title: z.string().trim().min(1, 'Session title is required').max(200),
  scheduled_date: z.string().trim().min(4).max(30),
  scheduled_time: z.string().trim().max(20).optional(),
  duration_minutes: z.number().int().min(5).max(480).optional(),
  description: z.string().trim().max(2000).optional(),
  attendees: z.array(z.string().trim().email()).max(100).optional(),
});

router.get('/meet/status', requireAuthUser, (req: AuthenticatedRequest, res) => {
  const headerToken =
    typeof req.headers['x-google-access-token'] === 'string'
      ? req.headers['x-google-access-token'].trim()
      : '';
  const serverToken = process.env.GOOGLE_CALENDAR_ACCESS_TOKEN?.trim() || '';
  const connected = Boolean(headerToken || serverToken);
  res.json({
    connected,
    oauthConfigured: connected,
  });
});

router.post('/meet/create', requireAuthUser, meetLimiter, async (req: AuthenticatedRequest, res) => {
  const authUser = req.authUser!;
  const isStaffOrAdmin =
    authUser.isPlatformAdmin || authUser.role === 'admin' || authUser.role === 'staff';
  if (!isStaffOrAdmin) {
    res.status(403).json({ error: 'Only school staff or administrators can create Google Meet sessions' });
    return;
  }

  const parsed = createMeetSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid Google Meet payload' });
    return;
  }

  const headerToken =
    typeof req.headers['x-google-access-token'] === 'string'
      ? req.headers['x-google-access-token'].trim()
      : '';
  const accessToken = headerToken || process.env.GOOGLE_CALENDAR_ACCESS_TOKEN?.trim() || '';

  if (!accessToken) {
    res.status(503).json({
      error:
        'Google Workspace Calendar OAuth is not configured. Connect Google Workspace OAuth or paste a Meet link manually.',
      code: 'GOOGLE_MEET_NOT_CONFIGURED',
    });
    return;
  }

  const { title, scheduled_date, scheduled_time, duration_minutes, description, attendees } = parsed.data;
  const timePart = scheduled_time && /^\d{2}:\d{2}/.test(scheduled_time) ? `${scheduled_time}:00` : '09:00:00';
  const startDt = new Date(`${scheduled_date}T${timePart}`);
  if (Number.isNaN(startDt.getTime())) {
    res.status(400).json({ error: 'Invalid scheduled date or time' });
    return;
  }
  const endDt = new Date(startDt.getTime() + (duration_minutes || 60) * 60 * 1000);

  try {
    const resp = await fetch(
      'https://www.googleapis.com/calendar/v3/calendars/primary/events?conferenceDataVersion=1',
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          summary: title,
          description: description || 'PaxoraEdu live class session',
          start: { dateTime: startDt.toISOString() },
          end: { dateTime: endDt.toISOString() },
          conferenceData: {
            createRequest: {
              requestId: crypto.randomUUID(),
              conferenceSolutionKey: { type: 'hangoutsMeet' },
            },
          },
          ...(attendees && attendees.length > 0
            ? { attendees: attendees.map((email) => ({ email })) }
            : {}),
        }),
      }
    );

    if (!resp.ok) {
      const errText = await resp.text().catch(() => '');
      res.status(resp.status === 401 ? 401 : 502).json({
        error: `Google Calendar API returned ${resp.status}: ${errText.slice(0, 200)}`,
      });
      return;
    }

    const event = (await resp.json()) as {
      id?: string;
      hangoutLink?: string;
      conferenceData?: { entryPoints?: Array<{ uri?: string; entryPointType?: string }> };
    };
    const meetUrl =
      event.hangoutLink ||
      event.conferenceData?.entryPoints?.find((e) => e.entryPointType === 'video')?.uri ||
      null;

    if (!meetUrl) {
      res.status(502).json({ error: 'Google Calendar event created without a Meet link' });
      return;
    }

    res.status(201).json({
      meet_url: meetUrl,
      event_id: event.id || null,
    });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Google Meet creation failed' });
  }
});

export default router;
