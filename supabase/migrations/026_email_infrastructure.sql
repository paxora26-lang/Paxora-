-- ═══════════════════════════════════════════════════════════════════════
-- 026_email_infrastructure.sql (NON-DESTRUCTIVE, IDEMPOTENT)
--
-- 1. Per-school email configuration (`school_email_settings`) supporting
--    centralized PaxoraEdu delivery ("School Name via PaxoraEdu" + Reply-To),
--    optional Gmail Workspace delivery, daily quotas, and channel toggles.
-- 2. Upgrade `notification_job` with retry/backoff, provider tracking,
--    batch grouping, and idempotency support.
-- ═══════════════════════════════════════════════════════════════════════

CREATE TABLE IF NOT EXISTS public.school_email_settings (
  id TEXT PRIMARY KEY,
  created_date TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_date TIMESTAMPTZ NOT NULL DEFAULT now(),
  school_id TEXT NOT NULL UNIQUE,
  sender_mode TEXT NOT NULL DEFAULT 'central' CHECK (sender_mode IN ('central', 'gmail_workspace')),
  from_name TEXT,
  reply_to_email TEXT,
  verified_sender_email TEXT,
  daily_limit INT NOT NULL DEFAULT 500 CHECK (daily_limit >= 0 AND daily_limit <= 50000),
  emails_sent_today INT NOT NULL DEFAULT 0 CHECK (emails_sent_today >= 0),
  quota_reset_date DATE NOT NULL DEFAULT CURRENT_DATE,
  enable_result_emails BOOLEAN NOT NULL DEFAULT true,
  enable_fee_reminders BOOLEAN NOT NULL DEFAULT true,
  enable_broadcast_emails BOOLEAN NOT NULL DEFAULT true,
  google_connected_email TEXT,
  last_error TEXT
);

CREATE INDEX IF NOT EXISTS idx_school_email_settings_school
  ON public.school_email_settings (school_id);

ALTER TABLE public.school_email_settings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS school_email_settings_select ON public.school_email_settings;
CREATE POLICY school_email_settings_select ON public.school_email_settings
  FOR SELECT TO authenticated
  USING (
    auth.role() = 'service_role'
    OR public.is_platform_admin()
    OR (school_id = public.jwt_school_id() AND public.is_school_staff_or_admin())
  );

DROP POLICY IF EXISTS school_email_settings_insert ON public.school_email_settings;
CREATE POLICY school_email_settings_insert ON public.school_email_settings
  FOR INSERT TO authenticated
  WITH CHECK (
    auth.role() = 'service_role'
    OR public.is_platform_admin()
    OR (school_id = public.jwt_school_id() AND public.is_school_admin())
  );

DROP POLICY IF EXISTS school_email_settings_update ON public.school_email_settings;
CREATE POLICY school_email_settings_update ON public.school_email_settings
  FOR UPDATE TO authenticated
  USING (
    auth.role() = 'service_role'
    OR public.is_platform_admin()
    OR (school_id = public.jwt_school_id() AND public.is_school_admin())
  )
  WITH CHECK (
    auth.role() = 'service_role'
    OR public.is_platform_admin()
    OR (school_id = public.jwt_school_id() AND public.is_school_admin())
  );

DROP TRIGGER IF EXISTS trg_school_email_settings_prevent_school_move ON public.school_email_settings;
CREATE TRIGGER trg_school_email_settings_prevent_school_move
  BEFORE UPDATE ON public.school_email_settings
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_school_id_mutation();

-- ── Extend notification_job with retry / batch / provider columns ────────
ALTER TABLE public.notification_job ADD COLUMN IF NOT EXISTS retry_count INT NOT NULL DEFAULT 0;
ALTER TABLE public.notification_job ADD COLUMN IF NOT EXISTS next_retry_at TIMESTAMPTZ;
ALTER TABLE public.notification_job ADD COLUMN IF NOT EXISTS provider TEXT;
ALTER TABLE public.notification_job ADD COLUMN IF NOT EXISTS idempotency_key TEXT;
ALTER TABLE public.notification_job ADD COLUMN IF NOT EXISTS batch_id TEXT;
ALTER TABLE public.notification_job ADD COLUMN IF NOT EXISTS sender_email TEXT;
ALTER TABLE public.notification_job ADD COLUMN IF NOT EXISTS updated_date TIMESTAMPTZ DEFAULT now();

CREATE INDEX IF NOT EXISTS idx_notification_job_retry
  ON public.notification_job (status, next_retry_at, school_id)
  WHERE status IN ('pending', 'retrying');

CREATE UNIQUE INDEX IF NOT EXISTS idx_notification_job_idempotency
  ON public.notification_job (idempotency_key)
  WHERE idempotency_key IS NOT NULL;
