-- ═══════════════════════════════════════════════════════════════════════
-- 027_ai_agent_memory_and_quotas.sql (NON-DESTRUCTIVE, IDEMPOTENT)
--
-- 1. Persistent conversation memory (`ai_conversation`, `ai_message`).
-- 2. Confirmation-gated action staging (`ai_pending_action`) so neither the
--    School AI Agent nor the Super Admin AI Agent mutates records without
--    explicit authenticated user confirmation.
-- 3. Per-school AI request quotas and persona configuration columns on
--    `public.school_ai_config`.
-- ═══════════════════════════════════════════════════════════════════════

CREATE TABLE IF NOT EXISTS public.ai_conversation (
  id TEXT PRIMARY KEY,
  created_date TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_date TIMESTAMPTZ NOT NULL DEFAULT now(),
  school_id TEXT,
  user_id TEXT NOT NULL,
  user_role TEXT NOT NULL,
  portal_scope TEXT NOT NULL CHECK (portal_scope IN ('school', 'superadmin')),
  title TEXT NOT NULL DEFAULT 'New Conversation',
  last_message_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_ai_conversation_owner
  ON public.ai_conversation (portal_scope, school_id, user_id, last_message_at DESC);

CREATE TABLE IF NOT EXISTS public.ai_message (
  id TEXT PRIMARY KEY,
  created_date TIMESTAMPTZ NOT NULL DEFAULT now(),
  conversation_id TEXT NOT NULL REFERENCES public.ai_conversation(id) ON DELETE CASCADE,
  school_id TEXT,
  role TEXT NOT NULL CHECK (role IN ('user', 'assistant', 'tool')),
  content TEXT NOT NULL,
  tool_calls JSONB,
  tokens_used INT NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_ai_message_conv_created
  ON public.ai_message (conversation_id, created_date ASC);

CREATE TABLE IF NOT EXISTS public.ai_pending_action (
  id TEXT PRIMARY KEY,
  created_date TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at TIMESTAMPTZ NOT NULL,
  school_id TEXT,
  conversation_id TEXT REFERENCES public.ai_conversation(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL,
  portal_scope TEXT NOT NULL CHECK (portal_scope IN ('school', 'superadmin')),
  action_type TEXT NOT NULL,
  title TEXT NOT NULL,
  summary TEXT NOT NULL,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'executed', 'cancelled', 'expired')),
  executed_at TIMESTAMPTZ,
  execution_result JSONB
);

CREATE INDEX IF NOT EXISTS idx_ai_pending_action_owner
  ON public.ai_pending_action (user_id, status, expires_at DESC);

ALTER TABLE public.ai_conversation ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ai_message ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ai_pending_action ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS ai_conversation_owner_policy ON public.ai_conversation;
CREATE POLICY ai_conversation_owner_policy ON public.ai_conversation
  FOR ALL TO authenticated
  USING (
    auth.role() = 'service_role'
    OR public.is_platform_admin()
    OR (
      portal_scope = 'school'
      AND school_id = public.jwt_school_id()
      AND user_id = public.jwt_school_user_id()
    )
  )
  WITH CHECK (
    auth.role() = 'service_role'
    OR public.is_platform_admin()
    OR (
      portal_scope = 'school'
      AND school_id = public.jwt_school_id()
      AND user_id = public.jwt_school_user_id()
    )
  );

DROP POLICY IF EXISTS ai_message_owner_policy ON public.ai_message;
CREATE POLICY ai_message_owner_policy ON public.ai_message
  FOR ALL TO authenticated
  USING (
    auth.role() = 'service_role'
    OR public.is_platform_admin()
    OR EXISTS (
      SELECT 1 FROM public.ai_conversation c
      WHERE c.id = ai_message.conversation_id
        AND c.portal_scope = 'school'
        AND c.school_id = public.jwt_school_id()
        AND c.user_id = public.jwt_school_user_id()
    )
  )
  WITH CHECK (
    auth.role() = 'service_role'
    OR public.is_platform_admin()
    OR EXISTS (
      SELECT 1 FROM public.ai_conversation c
      WHERE c.id = ai_message.conversation_id
        AND c.portal_scope = 'school'
        AND c.school_id = public.jwt_school_id()
        AND c.user_id = public.jwt_school_user_id()
    )
  );

DROP POLICY IF EXISTS ai_pending_action_owner_policy ON public.ai_pending_action;
CREATE POLICY ai_pending_action_owner_policy ON public.ai_pending_action
  FOR ALL TO authenticated
  USING (
    auth.role() = 'service_role'
    OR public.is_platform_admin()
    OR (
      portal_scope = 'school'
      AND school_id = public.jwt_school_id()
      AND user_id = public.jwt_school_user_id()
    )
  )
  WITH CHECK (
    auth.role() = 'service_role'
    OR public.is_platform_admin()
    OR (
      portal_scope = 'school'
      AND school_id = public.jwt_school_id()
      AND user_id = public.jwt_school_user_id()
    )
  );

DROP TRIGGER IF EXISTS trg_ai_conversation_prevent_school_move ON public.ai_conversation;
CREATE TRIGGER trg_ai_conversation_prevent_school_move
  BEFORE UPDATE ON public.ai_conversation
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_school_id_mutation();

DROP TRIGGER IF EXISTS trg_ai_pending_action_prevent_school_move ON public.ai_pending_action;
CREATE TRIGGER trg_ai_pending_action_prevent_school_move
  BEFORE UPDATE ON public.ai_pending_action
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_school_id_mutation();

-- ── AI Quota & Persona columns on school_ai_config ──────────────────────
ALTER TABLE public.school_ai_config ADD COLUMN IF NOT EXISTS monthly_token_limit INT NOT NULL DEFAULT 250000;
ALTER TABLE public.school_ai_config ADD COLUMN IF NOT EXISTS daily_request_limit INT NOT NULL DEFAULT 200;
ALTER TABLE public.school_ai_config ADD COLUMN IF NOT EXISTS requests_today INT NOT NULL DEFAULT 0;
ALTER TABLE public.school_ai_config ADD COLUMN IF NOT EXISTS last_usage_date DATE NOT NULL DEFAULT CURRENT_DATE;
ALTER TABLE public.school_ai_config ADD COLUMN IF NOT EXISTS ai_persona_notes TEXT;
