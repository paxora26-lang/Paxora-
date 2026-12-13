-- ═══════════════════════════════════════════════════════════════════════
-- 025_security_rls_and_indexes.sql (NON-DESTRUCTIVE, IDEMPOTENT)
--
-- 1. Column-level security: never expose password hashes or reset tokens
--    on school_user or platform_admin to anon/authenticated PostgREST roles.
-- 2. Attach prevent_school_id_mutation() trigger to ALL tenant child tables
--    so authenticated clients cannot reassign school_id on existing rows.
-- 3. Composite indexes for fast server-side pagination, dashboard metrics,
--    and email/AI job queues at 1,000+ schools x 5,000 students scale.
-- ═══════════════════════════════════════════════════════════════════════

-- ── 1. Column-level protection on credential columns ─────────────────────
REVOKE SELECT (password) ON public.school_user FROM anon, authenticated;
REVOKE SELECT (password, password_reset_token, password_reset_expiry) ON public.platform_admin FROM anon, authenticated;

-- ── 2. Prevent school_id mutation across all tenant tables ───────────────
DO $$
DECLARE
  t TEXT;
  tenant_tables TEXT[] := ARRAY[
    'student', 'staff_member', 'parent', 'school_settings', 'branch',
    'department', 'classes', 'subject', 'sessions', 'score', 'attendance',
    'payment', 'cbt_exam', 'cbt_submission', 'library_book', 'issued_book',
    'inventory', 'coach_chat', 'zoom_link', 'duty_roster', 'message',
    'q_box', 'e_note', 'e_scheme', 'card_template', 'reward_config',
    'staff_notification', 'parent_notification', 'bonus_request',
    'teacher_bank_detail', 'payment_history', 'performance_activity',
    'point_log', 'admin_action_log', 'system_audit_log', 'system_log',
    'import_export_log', 'login_log', 'notification_job',
    'school_ai_config', 'school_ai_status', 'ai_job', 'ai_log',
    'sms_credit', 'sms_transaction'
  ];
BEGIN
  FOREACH t IN ARRAY tenant_tables LOOP
    IF to_regclass(format('public.%I', t)) IS NOT NULL THEN
      EXECUTE format('DROP TRIGGER IF EXISTS trg_%I_prevent_school_move ON public.%I', t, t);
      EXECUTE format(
        'CREATE TRIGGER trg_%I_prevent_school_move BEFORE UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.prevent_school_id_mutation()',
        t, t
      );
    END IF;
  END LOOP;
END $$;

-- ── 3. Composite tenant indexes for pagination, metrics & queues ─────────
CREATE INDEX IF NOT EXISTS idx_student_school_full_name
  ON public.student (school_id, full_name);

CREATE INDEX IF NOT EXISTS idx_student_school_class
  ON public.student (school_id, class_id);

CREATE INDEX IF NOT EXISTS idx_staff_member_school_full_name
  ON public.staff_member (school_id, full_name);

CREATE INDEX IF NOT EXISTS idx_parent_school_full_name
  ON public.parent (school_id, full_name);

CREATE INDEX IF NOT EXISTS idx_payment_school_status_created
  ON public.payment (school_id, status, created_date DESC);

CREATE INDEX IF NOT EXISTS idx_attendance_school_date_status
  ON public.attendance (school_id, date, status);

CREATE INDEX IF NOT EXISTS idx_message_school_created
  ON public.message (school_id, created_date DESC);

CREATE INDEX IF NOT EXISTS idx_notification_job_queue
  ON public.notification_job (status, school_id, created_date DESC);

CREATE INDEX IF NOT EXISTS idx_ai_log_school_created
  ON public.ai_log (school_id, created_date DESC);

CREATE INDEX IF NOT EXISTS idx_system_log_school_created
  ON public.system_log (school_id, created_date DESC);
