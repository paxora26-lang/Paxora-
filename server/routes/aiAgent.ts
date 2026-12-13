import { Router } from 'express';
import { z } from 'zod';
import {
  createSupabaseAdminClient,
  createSupabaseUserClient,
  requireAuthUser,
  type AuthenticatedRequest,
} from '../supabase.ts';
import { createRateLimiter } from '../rateLimit.ts';
import {
  buildGroundedStudentContext,
  checkAndIncrementSchoolAiQuota,
  executeConfirmedPendingAction,
  getActorUserId,
  getGeminiClient,
  processSchoolAiJobs,
  recordAiLog,
  runAgentConversation,
} from '../services/aiAgentService.ts';

const router = Router();

const aiLimiter = createRateLimiter({
  windowMs: 60 * 1000,
  maxRequests: 30,
  message: 'AI rate limit exceeded. Please wait a minute before sending another request.',
});

const generateSchema = z.object({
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
  pdfBase64: z.string().max(7_000_000, 'PDF payload exceeds 5 MB limit').optional(),
});

const chatSchema = z.object({
  message: z.string().trim().min(1, 'Message is required').max(4000),
  conversationId: z.string().trim().max(100).optional(),
  history: z
    .array(
      z.object({
        role: z.enum(['user', 'assistant']),
        content: z.string().max(6000),
      })
    )
    .max(20)
    .optional(),
});

const confirmActionSchema = z.object({
  actionId: z.string().trim().min(1),
  fallbackAction: z
    .object({
      id: z.string(),
      action_type: z.string(),
      title: z.string(),
      summary: z.string(),
      payload: z.record(z.string(), z.unknown()),
      status: z.enum(['pending', 'executed', 'cancelled', 'expired']),
      expires_at: z.string(),
    })
    .optional(),
});

// ── Hardened Academic Coach / Structured Content Endpoint ────────────────
router.post('/generate', requireAuthUser, aiLimiter, async (req: AuthenticatedRequest, res) => {
  const authUser = req.authUser!;
  const parsed = generateSchema.safeParse(req.body);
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

  const dbClient = createSupabaseAdminClient() || createSupabaseUserClient(authUser.accessToken);
  const quota = await checkAndIncrementSchoolAiQuota(dbClient, authUser.schoolId);
  if (!quota.allowed) {
    res.status(429).json({ error: quota.message || 'Daily AI quota exceeded', code: 'AI_QUOTA_EXCEEDED' });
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

  const startMs = Date.now();
  try {
    let effectiveSystemInstruction = systemInstruction;
    if (authUser.role === 'student' && !jsonMode && !responseSchema && !pdfBase64) {
      const serverContext = await buildGroundedStudentContext(dbClient, authUser);
      effectiveSystemInstruction = `You are a friendly, encouraging AI Academic Coach for PaxoraEdu.
${serverContext || 'Help the student study clearly and step-by-step.'}
Provide specific, actionable study tips, never invent grades outside the verified academic record above, and keep explanations clear and motivating.`;
    }

    const parts: Array<Record<string, unknown>> = [];
    if (pdfBase64) {
      parts.push({
        inlineData: {
          mimeType: 'application/pdf',
          data: pdfBase64.replace(/^data:application\/pdf;base64,/, ''),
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
      ...(effectiveSystemInstruction ? { systemInstruction: effectiveSystemInstruction } : {}),
      ...(jsonMode || responseSchema ? { responseMimeType: 'application/json' } : {}),
      ...(responseSchema ? { responseSchema } : {}),
    };

    const response = await Promise.race([
      ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: [{ role: 'user', parts }],
        config,
      }),
      new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error('AI request timed out after 30s')), 30000)
      ),
    ]);

    const text = response?.text || '';
    let json: unknown = null;
    if (jsonMode || responseSchema) {
      try {
        json = JSON.parse(text);
      } catch {
        // Leave json null if parsing fails
      }
    }

    await recordAiLog(dbClient, {
      schoolId: authUser.schoolId,
      action: pdfBase64 ? 'note_summarizer' : jsonMode ? 'flashcard_generator' : 'academic_coach',
      success: true,
      durationMs: Date.now() - startMs,
    });

    res.json({ text, json });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'AI generation failed';
    await recordAiLog(dbClient, {
      schoolId: authUser.schoolId,
      action: 'academic_coach',
      success: false,
      failureReason: msg.slice(0, 300),
      durationMs: Date.now() - startMs,
    });
    res.status(msg.includes('timed out') ? 504 : 500).json({ error: msg });
  }
});

// ── Conversations List & History ─────────────────────────────────────────
router.get('/agent/conversations', requireAuthUser, async (req: AuthenticatedRequest, res) => {
  const authUser = req.authUser!;
  const portalScope = req.query.scope === 'superadmin' ? 'superadmin' : 'school';
  if (portalScope === 'superadmin' && !authUser.isPlatformAdmin) {
    res.status(403).json({ error: 'Platform administrator access required' });
    return;
  }

  const dbClient = createSupabaseAdminClient() || createSupabaseUserClient(authUser.accessToken);
  const actorId = getActorUserId(authUser, portalScope);

  try {
    let query = dbClient
      .from('ai_conversation')
      .select('id,title,portal_scope,last_message_at,created_date')
      .eq('portal_scope', portalScope)
      .eq('user_id', actorId)
      .order('last_message_at', { ascending: false })
      .limit(25);
    if (portalScope === 'school' && authUser.schoolId) {
      query = query.eq('school_id', authUser.schoolId);
    }
    const { data, error } = await query;
    if (error) {
      res.json({ conversations: [] });
      return;
    }
    res.json({ conversations: data || [] });
  } catch {
    res.json({ conversations: [] });
  }
});

router.get('/agent/conversations/:id/messages', requireAuthUser, async (req: AuthenticatedRequest, res) => {
  const authUser = req.authUser!;
  const convId = req.params.id;
  const dbClient = createSupabaseAdminClient() || createSupabaseUserClient(authUser.accessToken);

  try {
    const { data: conv } = await dbClient
      .from('ai_conversation')
      .select('id,user_id,school_id,portal_scope')
      .eq('id', convId)
      .maybeSingle();

    if (!conv) {
      res.status(404).json({ error: 'Conversation not found' });
      return;
    }
    const actorId = getActorUserId(authUser, conv.portal_scope);
    if (conv.user_id !== actorId && !authUser.isPlatformAdmin) {
      res.status(403).json({ error: 'Access denied to this conversation' });
      return;
    }

    const [{ data: messages }, { data: pendingActions }] = await Promise.all([
      dbClient
        .from('ai_message')
        .select('id,role,content,tool_calls,created_date')
        .eq('conversation_id', convId)
        .in('role', ['user', 'assistant'])
        .order('created_date', { ascending: true })
        .limit(60),
      dbClient
        .from('ai_pending_action')
        .select('id,action_type,title,summary,payload,status,expires_at')
        .eq('conversation_id', convId)
        .order('created_date', { ascending: false })
        .limit(10),
    ]);

    res.json({ messages: messages || [], pendingActions: pendingActions || [] });
  } catch {
    res.json({ messages: [], pendingActions: [] });
  }
});

// ── School AI Agent Chat ─────────────────────────────────────────────────
router.post('/agent/chat', requireAuthUser, aiLimiter, async (req: AuthenticatedRequest, res) => {
  const authUser = req.authUser!;
  if (!authUser.schoolId && !authUser.isPlatformAdmin) {
    res.status(400).json({ error: 'School context is required for the School AI Agent' });
    return;
  }

  const parsed = chatSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid message payload' });
    return;
  }

  const dbClient = createSupabaseAdminClient() || createSupabaseUserClient(authUser.accessToken);
  try {
    const result = await runAgentConversation({
      dbClient,
      authUser,
      portalScope: 'school',
      conversationId: parsed.data.conversationId,
      message: parsed.data.message,
      historyFallback: parsed.data.history,
    });
    res.json(result);
  } catch (err) {
    const code = (err as { code?: string })?.code;
    const msg = err instanceof Error ? err.message : 'Agent request failed';
    res.status(code === 'GEMINI_NOT_CONFIGURED' ? 503 : msg.includes('quota') ? 429 : 500).json({
      error: msg,
      code,
    });
  }
});

// ── Super Admin AI Agent Chat ────────────────────────────────────────────
router.post('/superadmin/chat', requireAuthUser, aiLimiter, async (req: AuthenticatedRequest, res) => {
  const authUser = req.authUser!;
  if (!authUser.isPlatformAdmin) {
    res.status(403).json({ error: 'Only platform administrators can access PaxoraOps AI' });
    return;
  }

  const parsed = chatSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid message payload' });
    return;
  }

  const dbClient = createSupabaseAdminClient() || createSupabaseUserClient(authUser.accessToken);
  try {
    const result = await runAgentConversation({
      dbClient,
      authUser,
      portalScope: 'superadmin',
      conversationId: parsed.data.conversationId,
      message: parsed.data.message,
      historyFallback: parsed.data.history,
    });
    res.json(result);
  } catch (err) {
    const code = (err as { code?: string })?.code;
    const msg = err instanceof Error ? err.message : 'Super Admin AI request failed';
    res.status(code === 'GEMINI_NOT_CONFIGURED' ? 503 : 500).json({ error: msg, code });
  }
});

// ── Confirmation-Gated Action Execution & Cancellation ───────────────────
router.post('/agent/confirm', requireAuthUser, async (req: AuthenticatedRequest, res) => {
  const authUser = req.authUser!;
  const parsed = confirmActionSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Valid actionId is required' });
    return;
  }

  const googleAccessToken =
    typeof req.headers['x-google-access-token'] === 'string'
      ? req.headers['x-google-access-token'].trim()
      : '';
  const dbClient = createSupabaseAdminClient() || createSupabaseUserClient(authUser.accessToken);

  try {
    const out = await executeConfirmedPendingAction({
      dbClient,
      authUser,
      actionId: parsed.data.actionId,
      fallbackAction: parsed.data.fallbackAction as never,
      googleAccessToken,
    });
    res.json(out);
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Action confirmation failed';
    res.status(msg.includes('denied') || msg.includes('required') ? 403 : 400).json({ error: msg });
  }
});

router.post('/agent/cancel', requireAuthUser, async (req: AuthenticatedRequest, res) => {
  const authUser = req.authUser!;
  const actionId = typeof req.body?.actionId === 'string' ? req.body.actionId.trim() : '';
  if (!actionId) {
    res.status(400).json({ error: 'actionId is required' });
    return;
  }
  const dbClient = createSupabaseAdminClient() || createSupabaseUserClient(authUser.accessToken);
  try {
    const { data: existing } = await dbClient
      .from('ai_pending_action')
      .select('id,user_id,portal_scope,school_id')
      .eq('id', actionId)
      .maybeSingle();
    if (existing) {
      const actorId = getActorUserId(authUser, existing.portal_scope);
      if (existing.user_id !== actorId && !authUser.isPlatformAdmin) {
        res.status(403).json({ error: 'Cannot cancel another user action' });
        return;
      }
      await dbClient.from('ai_pending_action').update({ status: 'cancelled' }).eq('id', actionId);
    }
    res.json({ status: 'cancelled' });
  } catch {
    res.json({ status: 'cancelled' });
  }
});

// ── Background AI Job Processor ──────────────────────────────────────────
router.post('/jobs/process', requireAuthUser, async (req: AuthenticatedRequest, res) => {
  const authUser = req.authUser!;
  const isAllowed = authUser.isPlatformAdmin || authUser.role === 'admin' || authUser.role === 'staff';
  if (!isAllowed) {
    res.status(403).json({ error: 'Only school admins/staff or platform admins can process AI jobs' });
    return;
  }

  const targetSchoolId = authUser.isPlatformAdmin
    ? (typeof req.body?.school_id === 'string' && req.body.school_id.trim() ? req.body.school_id.trim() : null)
    : authUser.schoolId;

  const limit = Math.min(Math.max(1, Number(req.body?.limit || 20)), 50);
  const dbClient = createSupabaseAdminClient() || createSupabaseUserClient(authUser.accessToken);

  try {
    const result = await processSchoolAiJobs(dbClient, targetSchoolId, limit);
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'AI job processing failed' });
  }
});

export default router;
