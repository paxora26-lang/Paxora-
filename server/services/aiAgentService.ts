import crypto from 'node:crypto';
import { GoogleGenAI, Type, type FunctionDeclaration } from '@google/genai';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { AuthUserContext } from '../supabase.ts';
import {
  enqueueEmailBatch,
  getSchoolEmailSettings,
  processEmailQueue,
} from './emailService.ts';

export type PortalScope = 'school' | 'superadmin';

export interface PendingActionSummary {
  id: string;
  action_type: string;
  title: string;
  summary: string;
  payload: Record<string, unknown>;
  status: 'pending' | 'executed' | 'cancelled' | 'expired';
  expires_at: string;
}

export interface AgentChatResult {
  conversationId: string;
  reply: string;
  toolsUsed: string[];
  pendingActions: PendingActionSummary[];
}

export function getGeminiClient(): GoogleGenAI | null {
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

export function getActorUserId(authUser: AuthUserContext, portalScope: PortalScope): string {
  if (portalScope === 'superadmin') {
    return authUser.platformAdminId || authUser.authUserId;
  }
  return authUser.schoolUserId || authUser.authUserId;
}

export function getAllowedToolsForUser(
  authUser: AuthUserContext,
  portalScope: PortalScope
): string[] {
  if (portalScope === 'superadmin') {
    if (!authUser.isPlatformAdmin) return [];
    return [
      'getPlatformSummary',
      'getFailingEmailSchools',
      'getExpiringSchools',
      'getRecentErrorLogs',
      'getAiUsageMetrics',
      'proposeEmailQueueDrain',
      'proposeSchoolStatusNotice',
    ];
  }

  if (authUser.isPlatformAdmin || authUser.role === 'admin' || (authUser.role === 'staff' && authUser.staffRole === 'vice_admin')) {
    return [
      'getSchoolOverview',
      'getAttendanceSummary',
      'getFeeDefaulterSummary',
      'getStudentPerformance',
      'getRecentMessages',
      'getEmailQueueStatus',
      'draftAnnouncement',
      'proposeBulkEmail',
      'proposeFeeReminder',
    ];
  }

  if (authUser.role === 'staff') {
    const base = [
      'getSchoolOverview',
      'getAttendanceSummary',
      'getStudentPerformance',
      'getRecentMessages',
      'getEmailQueueStatus',
      'draftAnnouncement',
    ];
    if (authUser.staffRole === 'account_officer') {
      base.push('getFeeDefaulterSummary');
    }
    return base;
  }

  if (authUser.role === 'parent' || authUser.role === 'student') {
    return ['getStudentPerformance', 'getRecentMessages'];
  }

  return [];
}

export function canConfirmPendingAction(
  action: {
    user_id: string;
    school_id?: string | null;
    portal_scope: PortalScope;
    status: string;
    expires_at: string;
  },
  authUser: AuthUserContext,
  nowMs = Date.now()
): { ok: boolean; reason?: string } {
  const actorId = getActorUserId(authUser, action.portal_scope);
  if (action.portal_scope === 'superadmin' && !authUser.isPlatformAdmin) {
    return { ok: false, reason: 'Platform administrator privileges required' };
  }
  if (action.user_id !== actorId && !authUser.isPlatformAdmin) {
    return { ok: false, reason: 'You can only confirm actions you initiated' };
  }
  if (action.portal_scope === 'school' && !authUser.isPlatformAdmin && action.school_id !== authUser.schoolId) {
    return { ok: false, reason: 'Cross-tenant action confirmation denied' };
  }
  if (action.status !== 'pending') {
    return { ok: false, reason: `Action is already ${action.status}` };
  }
  if (new Date(action.expires_at).getTime() <= nowMs) {
    return { ok: false, reason: 'Pending action has expired' };
  }
  return { ok: true };
}

export function evaluateAiDailyQuota(
  requestsToday: number,
  dailyLimit: number,
  lastUsageDate: string | null | undefined,
  todayUtc = new Date().toISOString().slice(0, 10)
): { allowed: boolean; currentCount: number; limit: number } {
  const limit = Number(dailyLimit ?? 200);
  const currentCount = !lastUsageDate || lastUsageDate.slice(0, 10) !== todayUtc
    ? 0
    : Number(requestsToday ?? 0);
  return {
    allowed: limit <= 0 ? false : currentCount < limit,
    currentCount,
    limit,
  };
}

export async function checkAndIncrementSchoolAiQuota(
  dbClient: SupabaseClient,
  schoolId: string | null
): Promise<{ allowed: boolean; message?: string }> {
  if (!schoolId) return { allowed: true };
  const todayUtc = new Date().toISOString().slice(0, 10);
  try {
    const { data: cfg } = await dbClient
      .from('school_ai_config')
      .select('id,daily_request_limit,requests_today,last_usage_date')
      .eq('school_id', schoolId)
      .maybeSingle();
    if (!cfg) return { allowed: true };

    const check = evaluateAiDailyQuota(
      Number(cfg.requests_today || 0),
      Number(cfg.daily_request_limit ?? 200),
      cfg.last_usage_date,
      todayUtc
    );
    if (!check.allowed) {
      return {
        allowed: false,
        message: `Daily AI request quota reached (${check.currentCount}/${check.limit}).`,
      };
    }

    await dbClient
      .from('school_ai_config')
      .update({
        requests_today: check.currentCount + 1,
        last_usage_date: todayUtc,
      })
      .eq('id', cfg.id);
  } catch {
    // Non-blocking if migration 027 columns do not exist yet
  }
  return { allowed: true };
}

export async function recordAiLog(
  dbClient: SupabaseClient,
  {
    schoolId,
    schoolName = '',
    action,
    success = true,
    durationMs = 0,
    failureReason = null,
    messagesGenerated = 1,
  }: {
    schoolId: string | null;
    schoolName?: string;
    action: string;
    success?: boolean;
    durationMs?: number;
    failureReason?: string | null;
    messagesGenerated?: number;
  }
) {
  if (!schoolId) return;
  try {
    await dbClient.from('ai_log').insert({
      id: crypto.randomUUID(),
      created_date: new Date().toISOString(),
      school_id: schoolId,
      school_name: schoolName,
      action,
      success,
      failure_reason: failureReason,
      duration_ms: durationMs,
      api_calls: 1,
      messages_generated: messagesGenerated,
      timestamp: new Date().toISOString(),
    });
  } catch {
    // Non-blocking
  }
}

const TOOL_DECLARATIONS: Record<string, FunctionDeclaration> = {
  getSchoolOverview: {
    name: 'getSchoolOverview',
    description: 'Get verified counts of students, staff, parents, classes, and recent school metadata for the current school.',
    parameters: { type: Type.OBJECT, properties: {} },
  },
  getAttendanceSummary: {
    name: 'getAttendanceSummary',
    description: 'Get attendance counts (present, absent, late) for a given YYYY-MM-DD date (defaults to today).',
    parameters: {
      type: Type.OBJECT,
      properties: {
        date: { type: Type.STRING, description: 'Optional ISO date YYYY-MM-DD' },
      },
    },
  },
  getFeeDefaulterSummary: {
    name: 'getFeeDefaulterSummary',
    description: 'Summarize unpaid/partial invoices, total balance due, and top student balances in the school.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        limit: { type: Type.NUMBER, description: 'Max students to list (default 10, max 20)' },
      },
    },
  },
  getStudentPerformance: {
    name: 'getStudentPerformance',
    description: 'Inspect recent academic scores and attendance summary for a student (strictly scoped by user role).',
    parameters: {
      type: Type.OBJECT,
      properties: {
        query: { type: Type.STRING, description: 'Optional student name or admission number filter (for staff/admin)' },
      },
    },
  },
  getRecentMessages: {
    name: 'getRecentMessages',
    description: 'List recent announcements/broadcasts published in the school portal.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        limit: { type: Type.NUMBER, description: 'Max messages (default 8)' },
      },
    },
  },
  getEmailQueueStatus: {
    name: 'getEmailQueueStatus',
    description: 'Inspect email delivery counts (delivered, pending, retrying, failed) and recent failures for the school.',
    parameters: { type: Type.OBJECT, properties: {} },
  },
  draftAnnouncement: {
    name: 'draftAnnouncement',
    description: 'Stage an in-app portal announcement (+ optional email broadcast) for user confirmation before publishing.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        title: { type: Type.STRING, description: 'Announcement title' },
        body: { type: Type.STRING, description: 'Announcement message body' },
        target: { type: Type.STRING, description: 'Audience: all, parents, students, or staff' },
        send_email: { type: Type.BOOLEAN, description: 'Whether to also send via email after confirmation' },
      },
      required: ['title', 'body', 'target'],
    },
  },
  proposeBulkEmail: {
    name: 'proposeBulkEmail',
    description: 'Stage a bulk email broadcast to parents, students, staff, or all for administrator confirmation.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        subject: { type: Type.STRING, description: 'Email subject line' },
        body: { type: Type.STRING, description: 'Plain-text email body' },
        target: { type: Type.STRING, description: 'Audience: all, parents, students, or staff' },
      },
      required: ['subject', 'body', 'target'],
    },
  },
  proposeFeeReminder: {
    name: 'proposeFeeReminder',
    description: 'Stage fee reminder emails to parents of students with unpaid or partial invoices for administrator confirmation.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        custom_note: { type: Type.STRING, description: 'Optional note to include in fee reminder emails' },
        max_recipients: { type: Type.NUMBER, description: 'Max students to target (default 50)' },
      },
    },
  },
  getPlatformSummary: {
    name: 'getPlatformSummary',
    description: 'Get platform-wide school counts (active, suspended, disabled, Plan A/B) and global email/AI health.',
    parameters: { type: Type.OBJECT, properties: {} },
  },
  getFailingEmailSchools: {
    name: 'getFailingEmailSchools',
    description: 'List schools experiencing failed or backed-up email notification jobs.',
    parameters: { type: Type.OBJECT, properties: {} },
  },
  getExpiringSchools: {
    name: 'getExpiringSchools',
    description: 'List schools whose subscriptions have expired or expire within the next 14 days.',
    parameters: { type: Type.OBJECT, properties: {} },
  },
  getRecentErrorLogs: {
    name: 'getRecentErrorLogs',
    description: 'Inspect recent critical/error entries from system_log.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        limit: { type: Type.NUMBER, description: 'Max log rows (default 15)' },
      },
    },
  },
  getAiUsageMetrics: {
    name: 'getAiUsageMetrics',
    description: 'Summarize recent AI executions and errors across schools from ai_log and ai_job.',
    parameters: { type: Type.OBJECT, properties: {} },
  },
  proposeEmailQueueDrain: {
    name: 'proposeEmailQueueDrain',
    description: 'Stage a confirmation-gated action to process pending/retrying email queue jobs for one school or all schools.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        school_id: { type: Type.STRING, description: 'Optional specific school ID, or omit for all schools' },
        limit: { type: Type.NUMBER, description: 'Max jobs to process (default 50)' },
      },
    },
  },
  proposeSchoolStatusNotice: {
    name: 'proposeSchoolStatusNotice',
    description: 'Stage a confirmation-gated reminder email + audit notice to a specific school admin (e.g. renewal reminder).',
    parameters: {
      type: Type.OBJECT,
      properties: {
        school_id: { type: Type.STRING, description: 'Target school ID' },
        subject: { type: Type.STRING, description: 'Notice subject' },
        body: { type: Type.STRING, description: 'Notice body' },
      },
      required: ['school_id', 'subject', 'body'],
    },
  },
};

export async function buildGroundedStudentContext(
  dbClient: SupabaseClient,
  authUser: AuthUserContext
): Promise<string> {
  if (!authUser.schoolId || authUser.role !== 'student') return '';
  try {
    const { data: student } = await dbClient
      .from('student')
      .select('id,full_name,admission_number,class_id')
      .eq('school_id', authUser.schoolId)
      .or(`user_id.eq.${authUser.schoolUserId || ''},auth_user_id.eq.${authUser.authUserId}`)
      .maybeSingle();

    if (!student) return '';

    const [{ data: scores }, { data: subjects }] = await Promise.all([
      dbClient
        .from('score')
        .select('subject_id,term,session,test1,test2,assignment,exam,total,grade')
        .eq('school_id', authUser.schoolId)
        .eq('student_id', student.id)
        .order('created_date', { ascending: false })
        .limit(40),
      dbClient
        .from('subject')
        .select('id,name')
        .eq('school_id', authUser.schoolId)
        .limit(100),
    ]);

    const subMap = Object.fromEntries((subjects || []).map((s) => [s.id, s.name]));
    const summary = (scores || [])
      .map(
        (s) =>
          `${subMap[s.subject_id] || 'Subject'} (${s.term || ''} ${s.session || ''}): Total=${s.total ?? '-'}, Grade=${s.grade ?? '-'}`
      )
      .join('\n');

    return `Authenticated Student Profile (verified server-side):
Name: ${student.full_name}
Admission Number: ${student.admission_number || 'N/A'}
Recent Academic Records:
${summary || 'No scores recorded yet.'}`;
  } catch {
    return '';
  }
}

async function createPendingActionRow(
  dbClient: SupabaseClient,
  {
    schoolId,
    conversationId,
    userId,
    portalScope,
    actionType,
    title,
    summary,
    payload,
  }: {
    schoolId: string | null;
    conversationId: string;
    userId: string;
    portalScope: PortalScope;
    actionType: string;
    title: string;
    summary: string;
    payload: Record<string, unknown>;
  }
): Promise<PendingActionSummary> {
  const id = crypto.randomUUID();
  const expiresAt = new Date(Date.now() + 15 * 60 * 1000).toISOString();
  const row = {
    id,
    created_date: new Date().toISOString(),
    expires_at: expiresAt,
    school_id: schoolId,
    conversation_id: conversationId,
    user_id: userId,
    portal_scope: portalScope,
    action_type: actionType,
    title,
    summary,
    payload,
    status: 'pending' as const,
  };

  try {
    await dbClient.from('ai_pending_action').insert(row);
  } catch {
    // Graceful fallback if migration 027 not yet run
  }

  return {
    id,
    action_type: actionType,
    title,
    summary,
    payload,
    status: 'pending',
    expires_at: expiresAt,
  };
}

async function executeAgentTool({
  toolName,
  args,
  dbClient,
  authUser,
  portalScope,
  conversationId,
  pendingActionsOut,
}: {
  toolName: string;
  args: Record<string, unknown>;
  dbClient: SupabaseClient;
  authUser: AuthUserContext;
  portalScope: PortalScope;
  conversationId: string;
  pendingActionsOut: PendingActionSummary[];
}): Promise<Record<string, unknown>> {
  const schoolId = authUser.schoolId;
  const actorId = getActorUserId(authUser, portalScope);

  switch (toolName) {
    case 'getSchoolOverview': {
      if (!schoolId) return { error: 'Missing school context' };
      const [studentsRes, staffRes, parentsRes, classesRes, schoolRes] = await Promise.all([
        dbClient.from('student').select('id', { count: 'exact', head: true }).eq('school_id', schoolId),
        dbClient.from('staff_member').select('id', { count: 'exact', head: true }).eq('school_id', schoolId),
        dbClient.from('parent').select('id', { count: 'exact', head: true }).eq('school_id', schoolId),
        dbClient.from('classes').select('id', { count: 'exact', head: true }).eq('school_id', schoolId),
        dbClient.from('school').select('school_name,school_identifier,plan,status,subscription_expiry_date').eq('id', schoolId).maybeSingle(),
      ]);
      return {
        schoolName: schoolRes.data?.school_name || 'School',
        schoolIdentifier: schoolRes.data?.school_identifier || '',
        plan: schoolRes.data?.plan || 'unknown',
        status: schoolRes.data?.status || 'active',
        subscriptionExpiryDate: schoolRes.data?.subscription_expiry_date || null,
        studentsCount: studentsRes.count ?? 0,
        staffCount: staffRes.count ?? 0,
        parentsCount: parentsRes.count ?? 0,
        classesCount: classesRes.count ?? 0,
      };
    }

    case 'getAttendanceSummary': {
      if (!schoolId) return { error: 'Missing school context' };
      const targetDate =
        typeof args.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(args.date)
          ? args.date
          : new Date().toISOString().slice(0, 10);
      const [presentRes, absentRes, lateRes] = await Promise.all([
        dbClient
          .from('attendance')
          .select('id', { count: 'exact', head: true })
          .eq('school_id', schoolId)
          .eq('date', targetDate)
          .eq('status', 'present'),
        dbClient
          .from('attendance')
          .select('id', { count: 'exact', head: true })
          .eq('school_id', schoolId)
          .eq('date', targetDate)
          .eq('status', 'absent'),
        dbClient
          .from('attendance')
          .select('id', { count: 'exact', head: true })
          .eq('school_id', schoolId)
          .eq('date', targetDate)
          .eq('status', 'late'),
      ]);
      return {
        date: targetDate,
        present: presentRes.count ?? 0,
        absent: absentRes.count ?? 0,
        late: lateRes.count ?? 0,
      };
    }

    case 'getFeeDefaulterSummary': {
      if (!schoolId) return { error: 'Missing school context' };
      const maxStudents = Math.min(Math.max(1, Number(args.limit || 10)), 20);
      const { data: rows } = await dbClient
        .from('payment')
        .select('student_id,amount_due,amount_paid,status')
        .eq('school_id', schoolId)
        .neq('status', 'paid')
        .limit(1000);

      let totalOutstanding = 0;
      const byStudent = new Map<string, number>();
      for (const r of rows || []) {
        const bal = Math.max(0, Number(r.amount_due || 0) - Number(r.amount_paid || 0));
        totalOutstanding += bal;
        if (r.student_id && bal > 0) {
          byStudent.set(r.student_id, (byStudent.get(r.student_id) || 0) + bal);
        }
      }
      const top = Array.from(byStudent.entries())
        .sort((a, b) => b[1] - a[1])
        .slice(0, maxStudents);
      const ids = top.map((t) => t[0]);
      let nameMap: Record<string, string> = {};
      if (ids.length > 0) {
        const { data: students } = await dbClient
          .from('student')
          .select('id,full_name')
          .eq('school_id', schoolId)
          .in('id', ids);
        nameMap = Object.fromEntries((students || []).map((s) => [s.id, s.full_name]));
      }
      return {
        unpaidInvoicesSampled: rows?.length || 0,
        studentsWithBalance: byStudent.size,
        totalOutstanding,
        topDefaulters: top.map(([id, balance]) => ({
          studentId: id,
          name: nameMap[id] || id,
          balance,
        })),
      };
    }

    case 'getStudentPerformance': {
      if (!schoolId) return { error: 'Missing school context' };
      let targetStudentIds: string[] = [];

      if (authUser.role === 'student') {
        const { data: me } = await dbClient
          .from('student')
          .select('id')
          .eq('school_id', schoolId)
          .or(`user_id.eq.${authUser.schoolUserId || ''},auth_user_id.eq.${authUser.authUserId}`)
          .limit(1);
        targetStudentIds = (me || []).map((s) => s.id);
      } else if (authUser.role === 'parent') {
        const { data: parent } = await dbClient
          .from('parent')
          .select('student_ids')
          .eq('school_id', schoolId)
          .or(`user_id.eq.${authUser.schoolUserId || ''},auth_user_id.eq.${authUser.authUserId}`)
          .maybeSingle();
        targetStudentIds = Array.isArray(parent?.student_ids) ? parent.student_ids : [];
      } else {
        const q = typeof args.query === 'string' ? args.query.trim() : '';
        let stQuery = dbClient
          .from('student')
          .select('id,full_name,admission_number')
          .eq('school_id', schoolId)
          .limit(5);
        if (q) {
          stQuery = stQuery.ilike('full_name', `%${q}%`);
        }
        const { data: found } = await stQuery;
        targetStudentIds = (found || []).map((s) => s.id);
      }

      if (targetStudentIds.length === 0) {
        return { message: 'No matching student profile found for your account.' };
      }

      const [{ data: students }, { data: scores }, { data: subjects }] = await Promise.all([
        dbClient.from('student').select('id,full_name,admission_number').eq('school_id', schoolId).in('id', targetStudentIds),
        dbClient
          .from('score')
          .select('student_id,subject_id,term,session,total,grade')
          .eq('school_id', schoolId)
          .in('student_id', targetStudentIds)
          .order('created_date', { ascending: false })
          .limit(40),
        dbClient.from('subject').select('id,name').eq('school_id', schoolId).limit(100),
      ]);
      const subMap = Object.fromEntries((subjects || []).map((s) => [s.id, s.name]));
      return {
        students: students || [],
        scores: (scores || []).map((s) => ({
          ...s,
          subjectName: subMap[s.subject_id] || 'Subject',
        })),
      };
    }

    case 'getRecentMessages': {
      if (!schoolId) return { error: 'Missing school context' };
      const lim = Math.min(Math.max(1, Number(args.limit || 8)), 20);
      const { data: msgs } = await dbClient
        .from('message')
        .select('id,title,body,target,sent_by,created_date')
        .eq('school_id', schoolId)
        .order('created_date', { ascending: false })
        .limit(lim);
      return { messages: msgs || [] };
    }

    case 'getEmailQueueStatus': {
      if (!schoolId) return { error: 'Missing school context' };
      const [deliveredRes, pendingRes, retryingRes, failedRes, settings] = await Promise.all([
        dbClient.from('notification_job').select('id', { count: 'exact', head: true }).eq('school_id', schoolId).eq('status', 'delivered'),
        dbClient.from('notification_job').select('id', { count: 'exact', head: true }).eq('school_id', schoolId).eq('status', 'pending'),
        dbClient.from('notification_job').select('id', { count: 'exact', head: true }).eq('school_id', schoolId).eq('status', 'retrying'),
        dbClient.from('notification_job').select('id', { count: 'exact', head: true }).eq('school_id', schoolId).eq('status', 'failed'),
        getSchoolEmailSettings(dbClient, schoolId),
      ]);
      return {
        delivered: deliveredRes.count ?? 0,
        pending: pendingRes.count ?? 0,
        retrying: retryingRes.count ?? 0,
        failed: failedRes.count ?? 0,
        dailySent: settings.emails_sent_today,
        dailyLimit: settings.daily_limit,
        replyTo: settings.reply_to_email || null,
      };
    }

    case 'draftAnnouncement': {
      const title = String(args.title || 'School Announcement').trim();
      const body = String(args.body || '').trim();
      const target = ['all', 'parents', 'students', 'staff'].includes(String(args.target))
        ? String(args.target)
        : 'all';
      const sendEmail = Boolean(args.send_email);
      const pending = await createPendingActionRow(dbClient, {
        schoolId: schoolId || null,
        conversationId,
        userId: actorId,
        portalScope,
        actionType: 'publish_announcement',
        title: `Publish announcement: ${title}`,
        summary: `Post "${title}" to ${target}${sendEmail ? ' and queue emails' : ' (in-app inbox)'}.`,
        payload: { title, body, target, send_email: sendEmail },
      });
      pendingActionsOut.push(pending);
      return { status: 'awaiting_user_confirmation', pendingActionId: pending.id, summary: pending.summary };
    }

    case 'proposeBulkEmail': {
      const subject = String(args.subject || 'School Update').trim();
      const body = String(args.body || '').trim();
      const target = ['all', 'parents', 'students', 'staff'].includes(String(args.target))
        ? String(args.target)
        : 'parents';
      const pending = await createPendingActionRow(dbClient, {
        schoolId: schoolId || null,
        conversationId,
        userId: actorId,
        portalScope,
        actionType: 'queue_bulk_email',
        title: `Queue email broadcast: ${subject}`,
        summary: `Queue central PaxoraEdu email "${subject}" to audience: ${target}.`,
        payload: { subject, body, target },
      });
      pendingActionsOut.push(pending);
      return { status: 'awaiting_user_confirmation', pendingActionId: pending.id, summary: pending.summary };
    }

    case 'proposeFeeReminder': {
      const customNote = String(args.custom_note || '').trim();
      const maxRecipients = Math.min(Math.max(1, Number(args.max_recipients || 50)), 200);
      const pending = await createPendingActionRow(dbClient, {
        schoolId: schoolId || null,
        conversationId,
        userId: actorId,
        portalScope,
        actionType: 'queue_fee_reminders',
        title: 'Send Outstanding Fee Reminders',
        summary: `Queue fee balance reminder emails for up to ${maxRecipients} students with unpaid/partial invoices.`,
        payload: { custom_note: customNote, max_recipients: maxRecipients },
      });
      pendingActionsOut.push(pending);
      return { status: 'awaiting_user_confirmation', pendingActionId: pending.id, summary: pending.summary };
    }

    case 'getPlatformSummary': {
      const [totalSchools, activeSchools, suspendedSchools, disabledSchools, planB, pendingEmails, failedEmails] =
        await Promise.all([
          dbClient.from('school').select('id', { count: 'exact', head: true }),
          dbClient.from('school').select('id', { count: 'exact', head: true }).eq('status', 'active'),
          dbClient.from('school').select('id', { count: 'exact', head: true }).eq('status', 'suspended'),
          dbClient.from('school').select('id', { count: 'exact', head: true }).eq('status', 'disabled'),
          dbClient.from('school').select('id', { count: 'exact', head: true }).eq('plan', 'plan_b'),
          dbClient.from('notification_job').select('id', { count: 'exact', head: true }).in('status', ['pending', 'retrying']),
          dbClient.from('notification_job').select('id', { count: 'exact', head: true }).eq('status', 'failed'),
        ]);
      return {
        totalSchools: totalSchools.count ?? 0,
        activeSchools: activeSchools.count ?? 0,
        suspendedSchools: suspendedSchools.count ?? 0,
        disabledSchools: disabledSchools.count ?? 0,
        planBSchools: planB.count ?? 0,
        pendingOrRetryingEmails: pendingEmails.count ?? 0,
        failedEmails: failedEmails.count ?? 0,
      };
    }

    case 'getFailingEmailSchools': {
      const { data: failedJobs } = await dbClient
        .from('notification_job')
        .select('school_id,error_message,status,created_date')
        .in('status', ['failed', 'retrying'])
        .order('created_date', { ascending: false })
        .limit(200);
      const grouped = new Map<string, { school_id: string; count: number; latestError: string }>();
      for (const j of failedJobs || []) {
        if (!j.school_id) continue;
        const curr = grouped.get(j.school_id) || {
          school_id: j.school_id,
          count: 0,
          latestError: j.error_message || '',
        };
        curr.count++;
        grouped.set(j.school_id, curr);
      }
      return { failingSchools: Array.from(grouped.values()).sort((a, b) => b.count - a.count).slice(0, 15) };
    }

    case 'getExpiringSchools': {
      const in14Days = new Date(Date.now() + 14 * 86400 * 1000).toISOString().slice(0, 10);
      const { data: schools } = await dbClient
        .from('school')
        .select('id,school_name,school_identifier,school_email,plan,status,subscription_expiry_date')
        .not('subscription_expiry_date', 'is', null)
        .lte('subscription_expiry_date', in14Days)
        .order('subscription_expiry_date', { ascending: true })
        .limit(30);
      return { expiringOrExpired: schools || [] };
    }

    case 'getRecentErrorLogs': {
      const lim = Math.min(Math.max(1, Number(args.limit || 15)), 40);
      const { data: logs } = await dbClient
        .from('system_log')
        .select('id,school_id,level,source,message,created_date')
        .in('level', ['error', 'warning'])
        .order('created_date', { ascending: false })
        .limit(lim);
      return { logs: logs || [] };
    }

    case 'getAiUsageMetrics': {
      const [logsRes, pendingAiRes, failedAiRes] = await Promise.all([
        dbClient
          .from('ai_log')
          .select('school_id,school_name,action,success,failure_reason,timestamp')
          .order('timestamp', { ascending: false })
          .limit(30),
        dbClient.from('ai_job').select('id', { count: 'exact', head: true }).eq('status', 'pending'),
        dbClient.from('ai_job').select('id', { count: 'exact', head: true }).eq('status', 'failed'),
      ]);
      return {
        pendingAiJobs: pendingAiRes.count ?? 0,
        failedAiJobs: failedAiRes.count ?? 0,
        recentLogs: logsRes.data || [],
      };
    }

    case 'proposeEmailQueueDrain': {
      const targetSid = typeof args.school_id === 'string' && args.school_id.trim() ? args.school_id.trim() : null;
      const lim = Math.min(Math.max(1, Number(args.limit || 50)), 100);
      const pending = await createPendingActionRow(dbClient, {
        schoolId: targetSid,
        conversationId,
        userId: actorId,
        portalScope: 'superadmin',
        actionType: 'platform_drain_email_queue',
        title: targetSid ? `Drain email queue for ${targetSid}` : 'Process All Pending Email Queues',
        summary: `Process up to ${lim} pending/retrying email jobs ${targetSid ? `for school ${targetSid}` : 'across all schools'}.`,
        payload: { school_id: targetSid, limit: lim },
      });
      pendingActionsOut.push(pending);
      return { status: 'awaiting_user_confirmation', pendingActionId: pending.id, summary: pending.summary };
    }

    case 'proposeSchoolStatusNotice': {
      const targetSid = String(args.school_id || '').trim();
      const subject = String(args.subject || 'PaxoraEdu Platform Notice').trim();
      const body = String(args.body || '').trim();
      const pending = await createPendingActionRow(dbClient, {
        schoolId: targetSid || null,
        conversationId,
        userId: actorId,
        portalScope: 'superadmin',
        actionType: 'platform_school_notice',
        title: `Send platform notice to ${targetSid}`,
        summary: `Email notice "${subject}" to school ${targetSid}'s primary admin contact.`,
        payload: { school_id: targetSid, subject, body },
      });
      pendingActionsOut.push(pending);
      return { status: 'awaiting_user_confirmation', pendingActionId: pending.id, summary: pending.summary };
    }

    default:
      return { error: `Unknown tool: ${toolName}` };
  }
}

export async function runAgentConversation({
  dbClient,
  authUser,
  portalScope,
  conversationId,
  message,
  historyFallback,
}: {
  dbClient: SupabaseClient;
  authUser: AuthUserContext;
  portalScope: PortalScope;
  conversationId?: string;
  message: string;
  historyFallback?: Array<{ role: 'user' | 'assistant'; content: string }>;
}): Promise<AgentChatResult> {
  const ai = getGeminiClient();
  if (!ai) {
    const err = new Error(
      'Gemini AI is not configured on this server. Add GEMINI_API_KEY to server secrets.'
    ) as Error & { code?: string };
    err.code = 'GEMINI_NOT_CONFIGURED';
    throw err;
  }

  const allowedToolNames = getAllowedToolsForUser(authUser, portalScope);
  if (allowedToolNames.length === 0) {
    throw new Error('You do not have permission to use this AI agent.');
  }

  if (portalScope === 'school') {
    const quotaCheck = await checkAndIncrementSchoolAiQuota(dbClient, authUser.schoolId);
    if (!quotaCheck.allowed) {
      throw new Error(quotaCheck.message || 'School daily AI quota exceeded.');
    }
  }

  const actorId = getActorUserId(authUser, portalScope);
  const convId = conversationId || crypto.randomUUID();
  const now = new Date().toISOString();
  const startTime = Date.now();

  // Persist or verify conversation (with graceful fallback if 027 not yet migrated)
  let priorHistory: Array<{ role: 'user' | 'assistant'; content: string }> = historyFallback || [];
  try {
    const { data: existingConv } = await dbClient
      .from('ai_conversation')
      .select('id,user_id,school_id,portal_scope')
      .eq('id', convId)
      .maybeSingle();

    if (existingConv) {
      if (existingConv.user_id !== actorId && !authUser.isPlatformAdmin) {
        throw new Error('Access denied to this conversation');
      }
      const { data: dbMsgs } = await dbClient
        .from('ai_message')
        .select('role,content')
        .eq('conversation_id', convId)
        .in('role', ['user', 'assistant'])
        .order('created_date', { ascending: true })
        .limit(20);
      if (dbMsgs && dbMsgs.length > 0) {
        priorHistory = dbMsgs.map((m) => ({
          role: m.role === 'assistant' ? 'assistant' : 'user',
          content: m.content,
        }));
      }
      await dbClient
        .from('ai_conversation')
        .update({ last_message_at: now, updated_date: now })
        .eq('id', convId);
    } else {
      await dbClient.from('ai_conversation').insert({
        id: convId,
        created_date: now,
        updated_date: now,
        school_id: portalScope === 'school' ? authUser.schoolId : null,
        user_id: actorId,
        user_role: portalScope === 'superadmin' ? (authUser.platformRole || 'platform_admin') : (authUser.role || 'user'),
        portal_scope: portalScope,
        title: message.slice(0, 60),
        last_message_at: now,
      });
    }

    await dbClient.from('ai_message').insert({
      id: crypto.randomUUID(),
      created_date: now,
      conversation_id: convId,
      school_id: portalScope === 'school' ? authUser.schoolId : null,
      role: 'user',
      content: message,
    });
  } catch (err) {
    if (err instanceof Error && err.message.includes('Access denied')) throw err;
    // Migration 027 tables might not exist yet; continue cleanly with historyFallback
  }

  const declarations = allowedToolNames
    .map((name) => TOOL_DECLARATIONS[name])
    .filter(Boolean);

  const systemInstruction =
    portalScope === 'superadmin'
      ? `You are PaxoraOps AI, the Super Admin Operations Copilot for PaxoraEdu (a multi-tenant school management SaaS).
Signed-in operator role: ${authUser.platformRole || 'platform_admin'}.
Always query live database metrics with tools before quoting counts, failing schools, or error logs.
Never fabricate tool output. For any write/broadcast/queue-drain action, invoke the propose* tool which stages a confirmation card for the human operator.`
      : `You are Paxora AI, the School Operations Assistant for PaxoraEdu.
Verified signed-in user role: ${authUser.role || 'member'}${authUser.staffRole ? ` (${authUser.staffRole})` : ''}.
Verified school_id: ${authUser.schoolId || 'none'}.
Rules:
1. Always rely on tool outputs for live school counts, attendance, fees, or student scores. Never invent records.
2. Respect role boundaries strictly; you only have access to tools permitted for this user.
3. For publishing announcements, queueing bulk emails, or sending fee reminders, ALWAYS use the confirmation-gated tool (draftAnnouncement / proposeBulkEmail / proposeFeeReminder) and tell the user to click Confirm on the staged action card.`;

  const contents: Array<Record<string, unknown>> = [
    ...priorHistory.slice(-14).map((m) => ({
      role: m.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: m.content }],
    })),
    { role: 'user', parts: [{ text: message }] },
  ];

  const toolsUsed: string[] = [];
  const pendingActions: PendingActionSummary[] = [];
  let finalReply = '';

  for (let step = 0; step < 4; step++) {
    const response = await Promise.race([
      ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: contents as never,
        config: {
          systemInstruction,
          ...(declarations.length > 0 ? { tools: [{ functionDeclarations: declarations }] } : {}),
        },
      }),
      new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error('AI agent timed out after 30s')), 30000)
      ),
    ]);

    const functionCalls = response.functionCalls || [];
    if (functionCalls.length === 0) {
      finalReply = response.text || 'Done.';
      break;
    }

    const modelParts = response.candidates?.[0]?.content?.parts || [];
    if (modelParts.length > 0) {
      contents.push({ role: 'model', parts: modelParts });
    }

    const responseParts: Array<Record<string, unknown>> = [];
    for (const call of functionCalls) {
      const name = call.name || '';
      if (!name || !allowedToolNames.includes(name)) {
        responseParts.push({
          functionResponse: {
            name: name || 'unknown',
            response: { error: 'Tool not permitted for your role' },
          },
        });
        continue;
      }

      toolsUsed.push(name);
      const toolOutput = await executeAgentTool({
        toolName: name,
        args: (call.args as Record<string, unknown>) || {},
        dbClient,
        authUser,
        portalScope,
        conversationId: convId,
        pendingActionsOut: pendingActions,
      });

      responseParts.push({
        functionResponse: {
          name,
          response: toolOutput,
        },
      });
    }

    contents.push({ role: 'user', parts: responseParts });
  }

  if (!finalReply) {
    finalReply = 'Completed your request using live workspace tools.';
  }

  try {
    await dbClient.from('ai_message').insert({
      id: crypto.randomUUID(),
      created_date: new Date().toISOString(),
      conversation_id: convId,
      school_id: portalScope === 'school' ? authUser.schoolId : null,
      role: 'assistant',
      content: finalReply,
      tool_calls: toolsUsed.length > 0 ? { tools: toolsUsed } : null,
    });
  } catch {
    // Graceful if 027 not yet migrated
  }

  await recordAiLog(dbClient, {
    schoolId: authUser.schoolId,
    action: portalScope === 'superadmin' ? 'superadmin_copilot' : 'school_agent_chat',
    success: true,
    durationMs: Date.now() - startTime,
  });

  return {
    conversationId: convId,
    reply: finalReply,
    toolsUsed: Array.from(new Set(toolsUsed)),
    pendingActions,
  };
}

export async function executeConfirmedPendingAction({
  dbClient,
  authUser,
  actionId,
  fallbackAction,
  googleAccessToken,
}: {
  dbClient: SupabaseClient;
  authUser: AuthUserContext;
  actionId: string;
  fallbackAction?: PendingActionSummary;
  googleAccessToken?: string;
}): Promise<{ status: 'executed'; result: Record<string, unknown> }> {
  let actionRecord:
    | {
        id: string;
        school_id: string | null;
        user_id: string;
        portal_scope: PortalScope;
        action_type: string;
        title: string;
        payload: Record<string, unknown>;
        status: string;
        expires_at: string;
      }
    | null = null;

  try {
    const { data } = await dbClient
      .from('ai_pending_action')
      .select('*')
      .eq('id', actionId)
      .maybeSingle();
    if (data) actionRecord = data;
  } catch {
    // Table may not exist yet
  }

  if (!actionRecord && fallbackAction) {
    actionRecord = {
      id: fallbackAction.id,
      school_id: authUser.schoolId,
      user_id: getActorUserId(authUser, authUser.isPlatformAdmin && !authUser.schoolId ? 'superadmin' : 'school'),
      portal_scope: authUser.isPlatformAdmin && !authUser.schoolId ? 'superadmin' : 'school',
      action_type: fallbackAction.action_type,
      title: fallbackAction.title,
      payload: fallbackAction.payload || {},
      status: 'pending',
      expires_at: fallbackAction.expires_at || new Date(Date.now() + 600000).toISOString(),
    };
  }

  if (!actionRecord) {
    throw new Error('Pending action not found or expired');
  }

  const check = canConfirmPendingAction(actionRecord, authUser);
  if (!check.ok) {
    throw new Error(check.reason || 'Action confirmation denied');
  }

  let result: Record<string, unknown> = {};
  const payload = actionRecord.payload || {};
  const schoolId = actionRecord.school_id || authUser.schoolId;

  if (actionRecord.action_type === 'publish_announcement') {
    if (!schoolId) throw new Error('Missing school context');
    const title = String(payload.title || 'Announcement');
    const body = String(payload.body || '');
    const target = String(payload.target || 'all');
    const sendEmail = Boolean(payload.send_email);

    const msgId = crypto.randomUUID();
    await dbClient.from('message').insert({
      id: msgId,
      created_date: new Date().toISOString(),
      school_id: schoolId,
      title,
      body,
      target,
      sent_by: authUser.fullName || 'School Admin',
    });

    let queueStats: Record<string, unknown> = {};
    if (sendEmail) {
      const recipients = await gatherRecipientsByTarget(dbClient, schoolId, target);
      if (recipients.length > 0) {
        const batch = await enqueueEmailBatch({
          dbClient,
          schoolId,
          recipients,
          subject: title,
          body,
          notificationType: 'general_message',
        });
        const processed = await processEmailQueue({ dbClient, schoolId, limit: 25, googleAccessToken });
        queueStats = { queued: batch.queuedCount, ...processed };
      }
    }
    result = { messageId: msgId, published: true, ...queueStats };
  } else if (actionRecord.action_type === 'queue_bulk_email') {
    if (!schoolId) throw new Error('Missing school context');
    const subject = String(payload.subject || 'School Broadcast');
    const body = String(payload.body || '');
    const target = String(payload.target || 'parents');
    const recipients = await gatherRecipientsByTarget(dbClient, schoolId, target);
    const batch = await enqueueEmailBatch({
      dbClient,
      schoolId,
      recipients,
      subject,
      body,
      notificationType: 'general_message',
    });
    const processed = await processEmailQueue({ dbClient, schoolId, limit: 25, googleAccessToken });
    result = { batchId: batch.batchId, queued: batch.queuedCount, ...processed };
  } else if (actionRecord.action_type === 'queue_fee_reminders') {
    if (!schoolId) throw new Error('Missing school context');
    const maxRecipients = Math.min(Math.max(1, Number(payload.max_recipients || 50)), 200);
    const customNote = String(payload.custom_note || '').trim();
    const { data: unpaid } = await dbClient
      .from('payment')
      .select('student_id,amount_due,amount_paid')
      .eq('school_id', schoolId)
      .neq('status', 'paid')
      .limit(1000);

    const balByStudent = new Map<string, number>();
    for (const p of unpaid || []) {
      const bal = Math.max(0, Number(p.amount_due || 0) - Number(p.amount_paid || 0));
      if (p.student_id && bal > 0) {
        balByStudent.set(p.student_id, (balByStudent.get(p.student_id) || 0) + bal);
      }
    }
    const targetIds = Array.from(balByStudent.keys()).slice(0, maxRecipients);
    const recipients: Array<{ email: string; name?: string; role?: string }> = [];
    if (targetIds.length > 0) {
      const { data: parents } = await dbClient
        .from('parent')
        .select('full_name,email,gmail,student_ids')
        .eq('school_id', schoolId)
        .limit(1000);
      const idSet = new Set(targetIds);
      for (const p of parents || []) {
        const linked = Array.isArray(p.student_ids) && p.student_ids.some((sid: string) => idSet.has(sid));
        if (!linked) continue;
        const email = String(p.gmail || p.email || '').trim();
        if (email) recipients.push({ email, name: p.full_name || '', role: 'parent' });
      }
    }
    const settings = await getSchoolEmailSettings(dbClient, schoolId);
    const schoolLabel = settings.from_name || 'Your School';
    const subject = `Fee Balance Reminder — ${schoolLabel}`;
    const body = `Dear Parent/Guardian,\n\nThis is a friendly reminder regarding an outstanding school fee balance.\n${
      customNote ? `\n${customNote}\n` : ''
    }\nPlease log into the Parent Portal or contact the school bursar for invoice details.\n\nRegards,\n${schoolLabel}`;
    const batch = await enqueueEmailBatch({
      dbClient,
      schoolId,
      recipients,
      subject,
      body,
      notificationType: 'fee_reminder',
    });
    const processed = await processEmailQueue({ dbClient, schoolId, limit: 25, googleAccessToken });
    result = { targetedStudents: targetIds.length, queued: batch.queuedCount, ...processed };
  } else if (actionRecord.action_type === 'platform_drain_email_queue') {
    if (!authUser.isPlatformAdmin) throw new Error('Platform admin required');
    const targetSid = typeof payload.school_id === 'string' && payload.school_id.trim() ? payload.school_id.trim() : null;
    const lim = Math.min(Math.max(1, Number(payload.limit || 50)), 100);
    result = await processEmailQueue({ dbClient, schoolId: targetSid, limit: lim, googleAccessToken });
  } else if (actionRecord.action_type === 'platform_school_notice') {
    if (!authUser.isPlatformAdmin) throw new Error('Platform admin required');
    const targetSid = String(payload.school_id || '');
    const subject = String(payload.subject || 'PaxoraEdu Platform Notice');
    const body = String(payload.body || '');
    const { data: school } = await dbClient
      .from('school')
      .select('id,school_name,school_email')
      .eq('id', targetSid)
      .maybeSingle();
    if (!school?.school_email) throw new Error('School admin contact email not found');
    const batch = await enqueueEmailBatch({
      dbClient,
      schoolId: targetSid,
      recipients: [{ email: school.school_email, name: school.school_name || 'School Admin', role: 'admin' }],
      subject,
      body,
      notificationType: 'subscription_reminder',
    });
    const processed = await processEmailQueue({ dbClient, schoolId: targetSid, limit: 5, googleAccessToken });
    result = { schoolId: targetSid, queued: batch.queuedCount, ...processed };
  } else {
    throw new Error(`Unsupported pending action type: ${actionRecord.action_type}`);
  }

  try {
    await dbClient
      .from('ai_pending_action')
      .update({
        status: 'executed',
        executed_at: new Date().toISOString(),
        execution_result: result,
      })
      .eq('id', actionRecord.id);
  } catch {
    // Non-blocking
  }

  try {
    await dbClient.from('system_audit_log').insert({
      id: crypto.randomUUID(),
      created_date: new Date().toISOString(),
      school_id: schoolId || 'platform',
      user_id: getActorUserId(authUser, actionRecord.portal_scope),
      user_name: authUser.fullName || 'User',
      user_role: actionRecord.portal_scope === 'superadmin' ? (authUser.platformRole || 'superadmin') : (authUser.role || 'admin'),
      action: `ai_${actionRecord.action_type}`,
      description: actionRecord.title,
      changes: result,
    });
  } catch {
    // Non-blocking
  }

  return { status: 'executed', result };
}

async function gatherRecipientsByTarget(
  dbClient: SupabaseClient,
  schoolId: string,
  target: string
): Promise<Array<{ email: string; name?: string; role?: string }>> {
  const out: Array<{ email: string; name?: string; role?: string }> = [];
  if (target === 'parents' || target === 'all') {
    const { data } = await dbClient.from('parent').select('full_name,email,gmail').eq('school_id', schoolId).limit(2000);
    for (const p of data || []) {
      const email = String(p.gmail || p.email || '').trim();
      if (email) out.push({ email, name: p.full_name || '', role: 'parent' });
    }
  }
  if (target === 'students' || target === 'all') {
    const { data } = await dbClient.from('student').select('full_name,email,gmail').eq('school_id', schoolId).limit(2000);
    for (const s of data || []) {
      const email = String(s.gmail || s.email || '').trim();
      if (email) out.push({ email, name: s.full_name || '', role: 'student' });
    }
  }
  if (target === 'staff' || target === 'all') {
    const { data } = await dbClient.from('staff_member').select('full_name,email').eq('school_id', schoolId).limit(1000);
    for (const s of data || []) {
      const email = String(s.email || '').trim();
      if (email) out.push({ email, name: s.full_name || '', role: 'staff' });
    }
  }
  return out;
}

export async function processSchoolAiJobs(
  dbClient: SupabaseClient,
  schoolId: string | null = null,
  limit = 20
): Promise<{ processed: number; completed: number; failed: number }> {
  let query = dbClient
    .from('ai_job')
    .select('*')
    .eq('status', 'pending')
    .order('created_time', { ascending: true })
    .limit(Math.min(Math.max(1, limit), 50));

  if (schoolId) {
    query = query.eq('school_id', schoolId);
  }

  const { data: jobs, error } = await query;
  if (error) {
    throw new Error(error.message || 'Failed to read ai_job queue');
  }

  let processed = 0;
  let completed = 0;
  let failed = 0;

  for (const job of jobs || []) {
    processed++;
    const sid = String(job.school_id || '');
    const nowIso = new Date().toISOString();
    try {
      let summaryNote = `Processed ${job.job_type}`;
      if (job.job_type === 'attendance_scan' && sid) {
        const today = nowIso.slice(0, 10);
        const { count: absentCount } = await dbClient
          .from('attendance')
          .select('id', { count: 'exact', head: true })
          .eq('school_id', sid)
          .eq('date', today)
          .eq('status', 'absent');
        summaryNote = `Attendance scan (${today}): ${absentCount ?? 0} absent record(s) found.`;
      } else if (job.job_type === 'outstanding_fee_scan' && sid) {
        const { count: unpaidCount } = await dbClient
          .from('payment')
          .select('id', { count: 'exact', head: true })
          .eq('school_id', sid)
          .neq('status', 'paid');
        summaryNote = `Fee scan: ${unpaidCount ?? 0} unpaid or partial invoice(s) active.`;
      } else if (job.job_type === 'library_reminder' && sid) {
        const { count: overdueCount } = await dbClient
          .from('issued_book')
          .select('id', { count: 'exact', head: true })
          .eq('school_id', sid)
          .eq('status', 'issued');
        summaryNote = `Library scan: ${overdueCount ?? 0} active borrowed book(s) checked.`;
      } else if (job.job_type === 'inventory_alert' && sid) {
        const { count: itemCount } = await dbClient
          .from('inventory')
          .select('id', { count: 'exact', head: true })
          .eq('school_id', sid);
        summaryNote = `Inventory check completed across ${itemCount ?? 0} catalog item(s).`;
      }

      await dbClient
        .from('ai_job')
        .update({
          status: 'completed',
          completed_time: nowIso,
          error_message: null,
          payload: { ...(job.payload || {}), summary: summaryNote },
        })
        .eq('id', job.id);

      await recordAiLog(dbClient, {
        schoolId: sid || null,
        action: `job_${job.job_type}`,
        success: true,
        messagesGenerated: 1,
      });
      completed++;
    } catch (err) {
      failed++;
      const msg = err instanceof Error ? err.message : 'Job execution failed';
      await dbClient
        .from('ai_job')
        .update({
          status: 'failed',
          completed_time: nowIso,
          error_message: msg.slice(0, 400),
        })
        .eq('id', job.id);
    }
  }

  return { processed, completed, failed };
}
