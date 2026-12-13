-- ═══════════════════════════════════════════════════════════════════════
-- 021a_preflight_integrity_audit.sql (READ-ONLY)
--
-- Run this audit BEFORE applying 021/022 migrations in Supabase SQL Editor.
-- Verifies tenant integrity, login ID uniqueness, and existing RLS policies
-- without modifying or deleting any data.
-- ═══════════════════════════════════════════════════════════════════════

-- 1. Check current RLS status & permissive anon policies across public schema
SELECT
  t.tablename,
  t.rowsecurity AS rls_enabled,
  COALESCE(p.policy_count, 0) AS policy_count,
  COALESCE(p.anon_permissive_count, 0) AS anon_permissive_count
FROM pg_tables t
LEFT JOIN (
  SELECT
    tablename,
    COUNT(*) AS policy_count,
    COUNT(*) FILTER (
      WHERE 'anon' = ANY(roles) AND (qual = 'true' OR with_check = 'true')
    ) AS anon_permissive_count
  FROM pg_policies
  WHERE schemaname = 'public'
  GROUP BY tablename
) p ON p.tablename = t.tablename
WHERE t.schemaname = 'public'
ORDER BY t.tablename;

-- 2. Check school_user records missing school_id or referencing deleted schools
SELECT
  su.id,
  su.login_id,
  su.role,
  su.school_id,
  CASE WHEN s.id IS NULL THEN 'ORPHAN_SCHOOL' ELSE 'OK' END AS integrity_status
FROM public.school_user su
LEFT JOIN public.school s ON s.id = su.school_id
WHERE su.school_id IS NULL OR s.id IS NULL;

-- 3. Check duplicate normalized login_ids in school_user
SELECT
  LOWER(TRIM(login_id)) AS normalized_login_id,
  COUNT(*) AS duplicate_count
FROM public.school_user
GROUP BY LOWER(TRIM(login_id))
HAVING COUNT(*) > 1;

-- 4. Check staff_member / student / parent profiles missing valid school_user links
SELECT 'staff_member' AS table_name, COUNT(*) AS orphan_profiles
FROM public.staff_member sm
LEFT JOIN public.school_user su ON su.id = sm.user_id
WHERE su.id IS NULL
UNION ALL
SELECT 'student' AS table_name, COUNT(*) AS orphan_profiles
FROM public.student st
LEFT JOIN public.school_user su ON su.id = st.user_id
WHERE su.id IS NULL
UNION ALL
SELECT 'parent' AS table_name, COUNT(*) AS orphan_profiles
FROM public.parent pa
LEFT JOIN public.school_user su ON su.id = pa.user_id
WHERE su.id IS NULL;
