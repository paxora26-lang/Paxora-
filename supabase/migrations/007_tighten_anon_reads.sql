-- ═══════════════════════════════════════════════════════════════════════
-- TIGHTEN ANON ACCESS — WRITE-ONLY (NO SELECT)
--
-- Run this in Supabase SQL Editor AFTER 006_enable_anon_writes.sql.
-- Replaces the permissive anon_all_policy (full read/write) with
-- write-only policies: the browser can INSERT/UPDATE/DELETE for sync
-- but CANNOT SELECT (read) any data. All reads go through Base44;
-- Supabase is a write-only replica.
--
-- Also creates the login_index table and populates it from
-- login_credential (for client-side login school routing).
--
-- Idempotent: safe to re-run.
-- ═══════════════════════════════════════════════════════════════════════

-- ── 1. Create login_index table ────────────────────────────────────────
CREATE TABLE IF NOT EXISTS login_index (
  id TEXT PRIMARY KEY,
  created_date TIMESTAMPTZ DEFAULT NOW(),
  updated_date TIMESTAMPTZ DEFAULT NOW(),
  created_by_id TEXT,
  login_id TEXT NOT NULL,
  school_id TEXT,
  role TEXT,
  account_status TEXT DEFAULT 'active'
);

CREATE INDEX IF NOT EXISTS idx_login_index_login_id ON login_index(login_id);
CREATE INDEX IF NOT EXISTS idx_login_index_school_id ON login_index(school_id);

-- Populate login_index from login_credential (one-time backfill)
INSERT INTO login_index (id, login_id, school_id, role, account_status, created_date)
SELECT
  gen_random_uuid()::text,
  login_id,
  school_id,
  role,
  account_status,
  COALESCE(created_date, NOW())
FROM login_credential
ON CONFLICT DO NOTHING;

-- ── 2. Replace permissive policies with write-only ─────────────────────
-- Drop the open anon_all_policy (allows SELECT) and create write-only
-- policies (INSERT/UPDATE/DELETE only). The browser never reads from
-- Supabase — all reads go through Base44 (source of truth).
DO $$
DECLARE
    t TEXT;
BEGIN
    FOR t IN SELECT tablename FROM pg_tables WHERE schemaname = 'public' LOOP
        -- Enable RLS (idempotent)
        EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);

        -- Drop old policies (idempotent)
        EXECUTE format('DROP POLICY IF EXISTS anon_all_policy ON public.%I', t);
        EXECUTE format('DROP POLICY IF EXISTS anon_insert ON public.%I', t);
        EXECUTE format('DROP POLICY IF EXISTS anon_update ON public.%I', t);
        EXECUTE format('DROP POLICY IF EXISTS anon_delete ON public.%I', t);

        -- Write-only policies (NO SELECT — browser cannot read any data)
        EXECUTE format('CREATE POLICY anon_insert ON public.%I FOR INSERT TO anon WITH CHECK (true)', t);
        EXECUTE format('CREATE POLICY anon_update ON public.%I FOR UPDATE TO anon USING (true) WITH CHECK (true)', t);
        EXECUTE format('CREATE POLICY anon_delete ON public.%I FOR DELETE TO anon USING (true)', t);
    END LOOP;
END $$;

-- ── 3. Verify ───────────────────────────────────────────────────────────
-- Should show 3 policies per table (insert, update, delete) — no select
SELECT tablename,
  (SELECT COUNT(*) FROM pg_policies WHERE schemaname = 'public' AND tablename = t.tablename AND policyname LIKE 'anon_%') AS anon_policy_count
FROM pg_tables t
WHERE schemaname = 'public'
ORDER BY tablename;