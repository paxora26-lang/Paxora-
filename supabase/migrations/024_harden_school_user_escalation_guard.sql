-- ═══════════════════════════════════════════════════════════════════════
-- 024_harden_school_user_escalation_guard.sql (NON-DESTRUCTIVE, IDEMPOTENT)
--
-- Extends prevent_school_user_escalation() from 021 so authenticated non-admin
-- users updating their own school_user profile cannot alter subscription limits,
-- branch flags, expiry dates, login_id, or auth_user_id linkage.
-- ═══════════════════════════════════════════════════════════════════════

CREATE OR REPLACE FUNCTION public.prevent_school_user_escalation()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF auth.role() <> 'service_role' AND NOT public.is_platform_admin() THEN
    IF NEW.school_id IS DISTINCT FROM OLD.school_id THEN
      RAISE EXCEPTION 'Modifying school_id is not permitted';
    END IF;
    IF NEW.auth_user_id IS DISTINCT FROM OLD.auth_user_id THEN
      RAISE EXCEPTION 'Modifying auth_user_id is not permitted';
    END IF;
    IF NOT public.is_school_admin() THEN
      IF NEW.role IS DISTINCT FROM OLD.role
         OR NEW.staff_role IS DISTINCT FROM OLD.staff_role
         OR NEW.account_status IS DISTINCT FROM OLD.account_status
         OR NEW.login_id IS DISTINCT FROM OLD.login_id
         OR NEW.plan IS DISTINCT FROM OLD.plan
         OR NEW.plan_start_date IS DISTINCT FROM OLD.plan_start_date
         OR NEW.plan_expires_at IS DISTINCT FROM OLD.plan_expires_at
         OR NEW.auto_deactivated IS DISTINCT FROM OLD.auto_deactivated
         OR NEW.has_branches IS DISTINCT FROM OLD.has_branches
         OR NEW.max_students IS DISTINCT FROM OLD.max_students
         OR NEW.max_staff IS DISTINCT FROM OLD.max_staff
         OR NEW.max_parents IS DISTINCT FROM OLD.max_parents
         OR NEW.max_branches IS DISTINCT FROM OLD.max_branches THEN
        RAISE EXCEPTION 'Privilege escalation on school_user is not permitted';
      END IF;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_school_user_guard ON public.school_user;
CREATE TRIGGER trg_school_user_guard
  BEFORE UPDATE ON public.school_user
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_school_user_escalation();
