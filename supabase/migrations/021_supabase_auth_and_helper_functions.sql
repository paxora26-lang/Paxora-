-- ═══════════════════════════════════════════════════════════════════════
-- 021_supabase_auth_and_helper_functions.sql (NON-DESTRUCTIVE, IDEMPOTENT)
--
-- Links application profiles to authoritative Supabase Auth (`auth.users`)
-- and provides JWT claim helper functions and privilege-escalation guards.
-- ═══════════════════════════════════════════════════════════════════════

-- 1. Non-destructively add auth_user_id foreign-key reference columns
ALTER TABLE public.school_user ADD COLUMN IF NOT EXISTS auth_user_id UUID;
ALTER TABLE public.platform_admin ADD COLUMN IF NOT EXISTS auth_user_id UUID;
ALTER TABLE public.staff_member ADD COLUMN IF NOT EXISTS auth_user_id UUID;
ALTER TABLE public.student ADD COLUMN IF NOT EXISTS auth_user_id UUID;
ALTER TABLE public.parent ADD COLUMN IF NOT EXISTS auth_user_id UUID;

CREATE UNIQUE INDEX IF NOT EXISTS idx_school_user_auth_user_id
  ON public.school_user (auth_user_id) WHERE auth_user_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS idx_platform_admin_auth_user_id
  ON public.platform_admin (auth_user_id) WHERE auth_user_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_staff_member_auth_user_id
  ON public.staff_member (auth_user_id) WHERE auth_user_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_student_auth_user_id
  ON public.student (auth_user_id) WHERE auth_user_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_parent_auth_user_id
  ON public.parent (auth_user_id) WHERE auth_user_id IS NOT NULL;

-- 2. JWT claim extraction helpers (reads server-signed app_metadata ONLY,
--    never user_metadata which a client user can modify)
CREATE OR REPLACE FUNCTION public.jwt_app_meta()
RETURNS JSONB
LANGUAGE SQL
STABLE
AS $$
  SELECT COALESCE(auth.jwt() -> 'app_metadata', '{}'::jsonb);
$$;

CREATE OR REPLACE FUNCTION public.is_platform_admin()
RETURNS BOOLEAN
LANGUAGE SQL
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE((public.jwt_app_meta() ->> 'is_platform_admin')::boolean, false)
    AND EXISTS (
      SELECT 1 FROM public.platform_admin pa
      WHERE (pa.auth_user_id = auth.uid() OR pa.id = (public.jwt_app_meta() ->> 'platform_admin_id'))
        AND pa.status = 'active'
    );
$$;

CREATE OR REPLACE FUNCTION public.jwt_school_id()
RETURNS TEXT
LANGUAGE SQL
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(
    NULLIF(public.jwt_app_meta() ->> 'school_id', ''),
    (SELECT su.school_id FROM public.school_user su WHERE su.auth_user_id = auth.uid() LIMIT 1)
  );
$$;

CREATE OR REPLACE FUNCTION public.jwt_school_user_id()
RETURNS TEXT
LANGUAGE SQL
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(
    NULLIF(public.jwt_app_meta() ->> 'school_user_id', ''),
    (SELECT su.id FROM public.school_user su WHERE su.auth_user_id = auth.uid() LIMIT 1)
  );
$$;

CREATE OR REPLACE FUNCTION public.jwt_role()
RETURNS TEXT
LANGUAGE SQL
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(
    NULLIF(public.jwt_app_meta() ->> 'role', ''),
    (SELECT su.role FROM public.school_user su WHERE su.auth_user_id = auth.uid() LIMIT 1),
    'anonymous'
  );
$$;

CREATE OR REPLACE FUNCTION public.jwt_staff_role()
RETURNS TEXT
LANGUAGE SQL
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(
    NULLIF(public.jwt_app_meta() ->> 'staff_role', ''),
    (SELECT su.staff_role FROM public.school_user su WHERE su.auth_user_id = auth.uid() LIMIT 1)
  );
$$;

CREATE OR REPLACE FUNCTION public.jwt_branch_id()
RETURNS TEXT
LANGUAGE SQL
STABLE
AS $$
  SELECT NULLIF(public.jwt_app_meta() ->> 'branch_id', '');
$$;

CREATE OR REPLACE FUNCTION public.is_school_admin()
RETURNS BOOLEAN
LANGUAGE SQL
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.is_platform_admin()
    OR public.jwt_role() = 'admin'
    OR (public.jwt_role() = 'staff' AND public.jwt_staff_role() = 'vice_admin');
$$;

CREATE OR REPLACE FUNCTION public.is_school_staff_or_admin()
RETURNS BOOLEAN
LANGUAGE SQL
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.is_platform_admin()
    OR public.jwt_role() IN ('admin', 'staff');
$$;

CREATE OR REPLACE FUNCTION public.jwt_student_id()
RETURNS TEXT
LANGUAGE SQL
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT s.id
  FROM public.student s
  WHERE s.school_id = public.jwt_school_id()
    AND (s.auth_user_id = auth.uid() OR s.user_id = public.jwt_school_user_id())
  LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.jwt_parent_student_ids()
RETURNS TEXT[]
LANGUAGE SQL
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(
    ARRAY(
      SELECT jsonb_array_elements_text(COALESCE(p.student_ids, '[]'::jsonb))
      FROM public.parent p
      WHERE p.school_id = public.jwt_school_id()
        AND (p.auth_user_id = auth.uid() OR p.user_id = public.jwt_school_user_id())
      LIMIT 1
    ),
    ARRAY[]::TEXT[]
  );
$$;

-- 3. Trigger guards preventing client-side tenant transfer or role escalation
CREATE OR REPLACE FUNCTION public.prevent_school_id_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF auth.role() <> 'service_role' AND NOT public.is_platform_admin() THEN
    IF NEW.school_id IS DISTINCT FROM OLD.school_id THEN
      RAISE EXCEPTION 'Modifying school_id is not permitted';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.prevent_school_user_escalation()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF auth.role() <> 'service_role' AND NOT public.is_platform_admin() THEN
    IF NEW.school_id IS DISTINCT FROM OLD.school_id THEN
      RAISE EXCEPTION 'Modifying school_id is not permitted';
    END IF;
    IF NOT public.is_school_admin() THEN
      IF NEW.role IS DISTINCT FROM OLD.role
         OR NEW.staff_role IS DISTINCT FROM OLD.staff_role
         OR NEW.account_status IS DISTINCT FROM OLD.account_status
         OR NEW.plan IS DISTINCT FROM OLD.plan THEN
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
