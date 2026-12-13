-- ═══════════════════════════════════════════════════════════════════════
-- ENABLE ANON WRITE ACCESS FOR CLIENT-SIDE SUPABASE SYNC
--
-- Run this in Supabase SQL Editor (Dashboard → SQL → New query).
-- Paste the entire script and click Run.
--
-- This does two things:
-- 1. Creates the login_credential table (for client-side login)
-- 2. Enables RLS with permissive policies for the anon role on ALL
--    tables, allowing the browser to sync data directly to Supabase
--    via the PostgREST API using the public anon key — ZERO credits.
--
-- Base44 remains the source of truth; Supabase is a secondary replica.
-- Idempotent: safe to re-run.
-- ═══════════════════════════════════════════════════════════════════════

-- ── 1. Create login_credential table (if it doesn't exist) ─────────────
CREATE TABLE IF NOT EXISTS login_credential (
  id TEXT PRIMARY KEY,
  created_date TIMESTAMPTZ DEFAULT NOW(),
  updated_date TIMESTAMPTZ DEFAULT NOW(),
  created_by_id TEXT,
  login_id TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  school_id TEXT,
  role TEXT CHECK (role IN ('admin','staff','student','parent')),
  account_status TEXT DEFAULT 'active' CHECK (account_status IN ('active','inactive','suspended','disabled'))
);

CREATE INDEX IF NOT EXISTS idx_login_credential_login_id ON login_credential(login_id);
CREATE INDEX IF NOT EXISTS idx_login_credential_school_id ON login_credential(school_id);

-- ── 2. Enable RLS + permissive anon policies on ALL public tables ──────
-- This allows the anon key (embedded in the client app) to INSERT, UPDATE,
-- DELETE, and SELECT on every table. The anon key is public by design;
-- RLS policies control what it can do. These permissive policies allow
-- full sync from the browser without backend function calls.
DO $$
DECLARE
    t TEXT;
BEGIN
    FOR t IN SELECT tablename FROM pg_tables WHERE schemaname = 'public' LOOP
        -- Enable RLS on the table
        EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);

        -- Drop existing anon policy if any (idempotent)
        EXECUTE format('DROP POLICY IF EXISTS anon_all_policy ON public.%I', t);

        -- Create permissive policy for anon role (full read/write access)
        EXECUTE format(
            'CREATE POLICY anon_all_policy ON public.%I FOR ALL TO anon USING (true) WITH CHECK (true)',
            t
        );
    END LOOP;
END $$;

-- ── 3. Verify ──────────────────────────────────────────────────────────
-- Should return a row for every table with rls_enabled = true
SELECT tablename, rowsecurity AS rls_enabled
FROM pg_tables
WHERE schemaname = 'public'
ORDER BY tablename;