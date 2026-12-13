-- ═══════════════════════════════════════════════════════════════════════
-- 022_strict_tenant_rls_policies.sql
--
-- Replaces permissive `anon_all_policy` / `anon_select` / `anon_write` rules
-- with strict Supabase Auth JWT (`auth.uid()` + signed `app_metadata`)
-- tenant-isolated & role-scoped Row Level Security across ALL tables.
--
-- Safe to run once server auth (with SUPABASE_SERVICE_ROLE_KEY) is active.
-- Reversible via 022_rollback_strict_rls.sql.
-- ═══════════════════════════════════════════════════════════════════════

-- ── 1. Enable RLS & drop legacy permissive policies on EVERY public table ──
DO $$
DECLARE
  t TEXT;
  pol RECORD;
BEGIN
  FOR t IN SELECT tablename FROM pg_tables WHERE schemaname = 'public' LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    FOR pol IN
      SELECT policyname
      FROM pg_policies
      WHERE schemaname = 'public' AND tablename = t
    LOOP
      EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', pol.policyname, t);
    END LOOP;
  END LOOP;
END $$;

-- ── 2. Lock down credential tables (service_role only — never client-readable) ──
REVOKE ALL ON public.login_credential FROM anon, authenticated;
REVOKE ALL ON public.login_index FROM anon, authenticated;
CREATE POLICY service_role_only_login_credential
  ON public.login_credential FOR ALL TO service_role USING (true) WITH CHECK (true);
CREATE POLICY service_role_only_login_index
  ON public.login_index FOR ALL TO service_role USING (true) WITH CHECK (true);

-- ── 3. Platform-level tables ─────────────────────────────────────────────
-- platform_settings: public read for maintenance banner, platform_admin write
CREATE POLICY platform_settings_public_read
  ON public.platform_settings FOR SELECT TO anon, authenticated USING (true);
CREATE POLICY platform_settings_admin_write
  ON public.platform_settings FOR ALL TO authenticated
  USING (public.is_platform_admin())
  WITH CHECK (public.is_platform_admin());

-- platform_admin: platform admins read/manage; server service_role handles login
CREATE POLICY platform_admin_self_or_admin_read
  ON public.platform_admin FOR SELECT TO authenticated
  USING (public.is_platform_admin() OR auth_user_id = auth.uid());
CREATE POLICY platform_admin_owner_write
  ON public.platform_admin FOR ALL TO authenticated
  USING (public.is_platform_admin())
  WITH CHECK (public.is_platform_admin());

CREATE POLICY platform_activity_log_admin_only
  ON public.platform_activity_log FOR ALL TO authenticated
  USING (public.is_platform_admin())
  WITH CHECK (public.is_platform_admin());

CREATE POLICY subscription_audit_log_read
  ON public.subscription_audit_log FOR SELECT TO authenticated
  USING (public.is_platform_admin() OR (school_id = public.jwt_school_id() AND public.is_school_admin()));
CREATE POLICY subscription_audit_log_write
  ON public.subscription_audit_log FOR INSERT TO authenticated
  WITH CHECK (public.is_platform_admin());

-- school: platform admin full access; authenticated school member can read own school
CREATE POLICY school_read_own_or_platform
  ON public.school FOR SELECT TO authenticated
  USING (public.is_platform_admin() OR id = public.jwt_school_id());
CREATE POLICY school_platform_write
  ON public.school FOR ALL TO authenticated
  USING (public.is_platform_admin())
  WITH CHECK (public.is_platform_admin());

-- ── 4. User directory & account table ────────────────────────────────────
CREATE POLICY school_user_select
  ON public.school_user FOR SELECT TO authenticated
  USING (
    public.is_platform_admin()
    OR (school_id = public.jwt_school_id() AND (public.is_school_staff_or_admin() OR auth_user_id = auth.uid() OR id = public.jwt_school_user_id()))
  );
CREATE POLICY school_user_insert
  ON public.school_user FOR INSERT TO authenticated
  WITH CHECK (
    public.is_platform_admin()
    OR (school_id = public.jwt_school_id() AND public.is_school_admin())
  );
CREATE POLICY school_user_update
  ON public.school_user FOR UPDATE TO authenticated
  USING (
    public.is_platform_admin()
    OR (school_id = public.jwt_school_id() AND (public.is_school_admin() OR auth_user_id = auth.uid()))
  )
  WITH CHECK (
    public.is_platform_admin()
    OR (school_id = public.jwt_school_id() AND (public.is_school_admin() OR auth_user_id = auth.uid()))
  );
CREATE POLICY school_user_delete
  ON public.school_user FOR DELETE TO authenticated
  USING (
    public.is_platform_admin()
    OR (school_id = public.jwt_school_id() AND public.is_school_admin())
  );

-- ── 5. School settings & structural tables ───────────────────────────────
-- Admin-managed configuration tables (readable by school members, writable by school admins)
DO $$
DECLARE
  t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'school_settings', 'branch', 'department', 'sessions', 'reward_config', 'card_template'
  ] LOOP
    EXECUTE format(
      'CREATE POLICY %I ON public.%I FOR SELECT TO authenticated USING (public.is_platform_admin() OR school_id = public.jwt_school_id())',
      t || '_tenant_select', t
    );
    EXECUTE format(
      'CREATE POLICY %I ON public.%I FOR ALL TO authenticated USING (public.is_platform_admin() OR (school_id = public.jwt_school_id() AND public.is_school_admin())) WITH CHECK (public.is_platform_admin() OR (school_id = public.jwt_school_id() AND public.is_school_admin()))',
      t || '_admin_write', t
    );
  END LOOP;
END $$;

-- Academic/operational tables (readable by school members, writable by school staff or admins)
DO $$
DECLARE
  t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'classes', 'subject', 'library_book', 'inventory', 'zoom_link', 'duty_roster',
    'message', 'q_box', 'e_note', 'e_scheme'
  ] LOOP
    EXECUTE format(
      'CREATE POLICY %I ON public.%I FOR SELECT TO authenticated USING (public.is_platform_admin() OR school_id = public.jwt_school_id())',
      t || '_tenant_select', t
    );
    EXECUTE format(
      'CREATE POLICY %I ON public.%I FOR INSERT TO authenticated WITH CHECK (public.is_platform_admin() OR (school_id = public.jwt_school_id() AND public.is_school_staff_or_admin()))',
      t || '_staff_insert', t
    );
    EXECUTE format(
      'CREATE POLICY %I ON public.%I FOR UPDATE TO authenticated USING (public.is_platform_admin() OR (school_id = public.jwt_school_id() AND public.is_school_staff_or_admin())) WITH CHECK (public.is_platform_admin() OR (school_id = public.jwt_school_id() AND public.is_school_staff_or_admin()))',
      t || '_staff_update', t
    );
    EXECUTE format(
      'CREATE POLICY %I ON public.%I FOR DELETE TO authenticated USING (public.is_platform_admin() OR (school_id = public.jwt_school_id() AND public.is_school_staff_or_admin()))',
      t || '_staff_delete', t
    );
  END LOOP;
END $$;

-- ── 6. Profiles: student, staff_member, parent ───────────────────────────
CREATE POLICY student_tenant_select
  ON public.student FOR SELECT TO authenticated
  USING (
    public.is_platform_admin()
    OR (
      school_id = public.jwt_school_id()
      AND (
        public.is_school_staff_or_admin()
        OR id = public.jwt_student_id()
        OR id = ANY(public.jwt_parent_student_ids())
      )
    )
  );
CREATE POLICY student_staff_write
  ON public.student FOR ALL TO authenticated
  USING (public.is_platform_admin() OR (school_id = public.jwt_school_id() AND public.is_school_staff_or_admin()))
  WITH CHECK (public.is_platform_admin() OR (school_id = public.jwt_school_id() AND public.is_school_staff_or_admin()));

CREATE POLICY staff_member_tenant_select
  ON public.staff_member FOR SELECT TO authenticated
  USING (
    public.is_platform_admin()
    OR (school_id = public.jwt_school_id() AND (public.is_school_staff_or_admin() OR auth_user_id = auth.uid() OR user_id = public.jwt_school_user_id()))
  );
CREATE POLICY staff_member_admin_write
  ON public.staff_member FOR ALL TO authenticated
  USING (public.is_platform_admin() OR (school_id = public.jwt_school_id() AND public.is_school_admin()))
  WITH CHECK (public.is_platform_admin() OR (school_id = public.jwt_school_id() AND public.is_school_admin()));

CREATE POLICY parent_tenant_select
  ON public.parent FOR SELECT TO authenticated
  USING (
    public.is_platform_admin()
    OR (school_id = public.jwt_school_id() AND (public.is_school_staff_or_admin() OR auth_user_id = auth.uid() OR user_id = public.jwt_school_user_id()))
  );
CREATE POLICY parent_admin_write
  ON public.parent FOR ALL TO authenticated
  USING (public.is_platform_admin() OR (school_id = public.jwt_school_id() AND public.is_school_admin()))
  WITH CHECK (public.is_platform_admin() OR (school_id = public.jwt_school_id() AND public.is_school_admin()));

-- ── 7. Student records: score, attendance, payment, issued_book, parent_notification ──
DO $$
DECLARE
  t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['score', 'attendance', 'issued_book', 'parent_notification'] LOOP
    EXECUTE format(
      'CREATE POLICY %I ON public.%I FOR SELECT TO authenticated USING (public.is_platform_admin() OR (school_id = public.jwt_school_id() AND (public.is_school_staff_or_admin() OR student_id = public.jwt_student_id() OR student_id = ANY(public.jwt_parent_student_ids()))))',
      t || '_scoped_select', t
    );
    EXECUTE format(
      'CREATE POLICY %I ON public.%I FOR ALL TO authenticated USING (public.is_platform_admin() OR (school_id = public.jwt_school_id() AND public.is_school_staff_or_admin())) WITH CHECK (public.is_platform_admin() OR (school_id = public.jwt_school_id() AND public.is_school_staff_or_admin()))',
      t || '_staff_write', t
    );
  END LOOP;
END $$;

-- payment: strictly readable by admin, account_officer, student, or linked parent; writable by admin or account_officer
CREATE POLICY payment_scoped_select
  ON public.payment FOR SELECT TO authenticated
  USING (
    public.is_platform_admin()
    OR (
      school_id = public.jwt_school_id()
      AND (
        public.is_school_admin()
        OR (public.jwt_role() = 'staff' AND public.jwt_staff_role() = 'account_officer')
        OR student_id = public.jwt_student_id()
        OR student_id = ANY(public.jwt_parent_student_ids())
      )
    )
  );
CREATE POLICY payment_officer_write
  ON public.payment FOR ALL TO authenticated
  USING (
    public.is_platform_admin()
    OR (
      school_id = public.jwt_school_id()
      AND (public.is_school_admin() OR (public.jwt_role() = 'staff' AND public.jwt_staff_role() = 'account_officer'))
    )
  )
  WITH CHECK (
    public.is_platform_admin()
    OR (
      school_id = public.jwt_school_id()
      AND (public.is_school_admin() OR (public.jwt_role() = 'staff' AND public.jwt_staff_role() = 'account_officer'))
    )
  );

-- ── 8. CBT & Academic Coach ──────────────────────────────────────────────
CREATE POLICY cbt_exam_scoped_select
  ON public.cbt_exam FOR SELECT TO authenticated
  USING (
    public.is_platform_admin()
    OR (
      school_id = public.jwt_school_id()
      AND (public.is_school_staff_or_admin() OR (public.jwt_role() = 'student' AND is_published = true))
    )
  );
CREATE POLICY cbt_exam_staff_write
  ON public.cbt_exam FOR ALL TO authenticated
  USING (public.is_platform_admin() OR (school_id = public.jwt_school_id() AND public.is_school_staff_or_admin()))
  WITH CHECK (public.is_platform_admin() OR (school_id = public.jwt_school_id() AND public.is_school_staff_or_admin()));

CREATE POLICY cbt_submission_scoped_select
  ON public.cbt_submission FOR SELECT TO authenticated
  USING (
    public.is_platform_admin()
    OR (school_id = public.jwt_school_id() AND (public.is_school_staff_or_admin() OR student_id = public.jwt_student_id()))
  );
CREATE POLICY cbt_submission_scoped_write
  ON public.cbt_submission FOR INSERT TO authenticated
  WITH CHECK (
    public.is_platform_admin()
    OR (school_id = public.jwt_school_id() AND (public.is_school_staff_or_admin() OR student_id = public.jwt_student_id()))
  );
CREATE POLICY cbt_submission_scoped_update
  ON public.cbt_submission FOR UPDATE TO authenticated
  USING (
    public.is_platform_admin()
    OR (school_id = public.jwt_school_id() AND (public.is_school_staff_or_admin() OR student_id = public.jwt_student_id()))
  )
  WITH CHECK (
    public.is_platform_admin()
    OR (school_id = public.jwt_school_id() AND (public.is_school_staff_or_admin() OR student_id = public.jwt_student_id()))
  );

CREATE POLICY coach_chat_student_scoped
  ON public.coach_chat FOR ALL TO authenticated
  USING (
    public.is_platform_admin()
    OR (school_id = public.jwt_school_id() AND (public.is_school_admin() OR student_id = public.jwt_student_id()))
  )
  WITH CHECK (
    public.is_platform_admin()
    OR (school_id = public.jwt_school_id() AND (public.is_school_admin() OR student_id = public.jwt_student_id()))
  );

-- ── 9. Staff rewards, notifications, and bank details ────────────────────
DO $$
DECLARE
  t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'staff_notification', 'bonus_request', 'teacher_bank_detail',
    'payment_history', 'performance_activity', 'point_log'
  ] LOOP
    EXECUTE format(
      'CREATE POLICY %I ON public.%I FOR SELECT TO authenticated USING (public.is_platform_admin() OR (school_id = public.jwt_school_id() AND (public.is_school_admin() OR staff_user_id = public.jwt_school_user_id())))',
      t || '_staff_select', t
    );
    EXECUTE format(
      'CREATE POLICY %I ON public.%I FOR INSERT TO authenticated WITH CHECK (public.is_platform_admin() OR (school_id = public.jwt_school_id() AND (public.is_school_admin() OR staff_user_id = public.jwt_school_user_id())))',
      t || '_staff_insert', t
    );
    EXECUTE format(
      'CREATE POLICY %I ON public.%I FOR UPDATE TO authenticated USING (public.is_platform_admin() OR (school_id = public.jwt_school_id() AND (public.is_school_admin() OR staff_user_id = public.jwt_school_user_id()))) WITH CHECK (public.is_platform_admin() OR (school_id = public.jwt_school_id() AND (public.is_school_admin() OR staff_user_id = public.jwt_school_user_id())))',
      t || '_staff_update', t
    );
    EXECUTE format(
      'CREATE POLICY %I ON public.%I FOR DELETE TO authenticated USING (public.is_platform_admin() OR (school_id = public.jwt_school_id() AND public.is_school_admin()))',
      t || '_admin_delete', t
    );
  END LOOP;
END $$;

-- ── 10. Audit, operational logs, AI & SMS tables ─────────────────────────
DO $$
DECLARE
  t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'admin_action_log', 'system_audit_log', 'system_log', 'import_export_log',
    'login_log', 'notification_job'
  ] LOOP
    EXECUTE format(
      'CREATE POLICY %I ON public.%I FOR SELECT TO authenticated USING (public.is_platform_admin() OR (school_id = public.jwt_school_id() AND public.is_school_staff_or_admin()))',
      t || '_tenant_select', t
    );
    EXECUTE format(
      'CREATE POLICY %I ON public.%I FOR INSERT TO authenticated WITH CHECK (public.is_platform_admin() OR school_id = public.jwt_school_id())',
      t || '_tenant_insert', t
    );
    EXECUTE format(
      'CREATE POLICY %I ON public.%I FOR UPDATE TO authenticated USING (public.is_platform_admin() OR (school_id = public.jwt_school_id() AND public.is_school_admin())) WITH CHECK (public.is_platform_admin() OR (school_id = public.jwt_school_id() AND public.is_school_admin()))',
      t || '_admin_update', t
    );
  END LOOP;
END $$;

DO $$
DECLARE
  t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'school_ai_config', 'school_ai_status', 'ai_job', 'ai_log', 'sms_credit', 'sms_transaction'
  ] LOOP
    EXECUTE format(
      'CREATE POLICY %I ON public.%I FOR SELECT TO authenticated USING (public.is_platform_admin() OR (school_id = public.jwt_school_id() AND public.is_school_staff_or_admin()))',
      t || '_tenant_select', t
    );
    EXECUTE format(
      'CREATE POLICY %I ON public.%I FOR ALL TO authenticated USING (public.is_platform_admin()) WITH CHECK (public.is_platform_admin())',
      t || '_platform_write', t
    );
  END LOOP;
END $$;

-- Allow service_role full bypass explicitly (belt-and-suspenders)
DO $$
DECLARE
  t TEXT;
BEGIN
  FOR t IN SELECT tablename FROM pg_tables WHERE schemaname = 'public' LOOP
    EXECUTE format(
      'CREATE POLICY service_role_bypass_%I ON public.%I FOR ALL TO service_role USING (true) WITH CHECK (true)',
      t, t
    );
  END LOOP;
END $$;
