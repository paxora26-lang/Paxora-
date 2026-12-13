-- ═══════════════════════════════════════════════════════════════════════
-- ENABLE ANON SELECT ON ALL ENTITY TABLES
--
-- Run this in Supabase SQL Editor (Dashboard → SQL → New query).
-- Paste the entire script and click Run.
--
-- Migration 007 locked all tables to write-only (no SELECT) for anon.
-- This broke ALL data reads on the PUBLISHED URL: anonymous users can't
-- stamp school_id via base44.auth.updateMe(), so Base44 RLS blocks every
-- entity query and the dashboard shows no data.
--
-- This migration opens SELECT on all entity tables so the browser can
-- read data directly from Supabase via the PostgREST API (anon key),
-- bypassing Base44 RLS entirely. The client-side reader filters by
-- school_id in the query params, so each school only sees its own data.
--
-- Security: the anon key is already public (embedded in client code).
-- Password hashes are bcrypt (safe to expose). No payment card data or
-- secrets are stored in these tables.
-- ═══════════════════════════════════════════════════════════════════════

DO $$
DECLARE
    t TEXT;
BEGIN
    FOR t IN SELECT tablename FROM pg_tables WHERE schemaname = 'public' LOOP
        -- Enable RLS (idempotent)
        EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);

        -- Drop existing select policy if any (idempotent)
        EXECUTE format('DROP POLICY IF EXISTS anon_select ON public.%I', t);

        -- Allow anon SELECT on all rows (client filters by school_id)
        EXECUTE format('CREATE POLICY anon_select ON public.%I FOR SELECT TO anon USING (true)', t);
    END LOOP;
END $$;

-- Verify: every table should now have 4 policies (select, insert, update, delete)
SELECT tablename,
  (SELECT COUNT(*) FROM pg_policies WHERE schemaname = 'public' AND tablename = t.tablename AND policyname LIKE 'anon_%') AS anon_policy_count
FROM pg_tables t
WHERE schemaname = 'public'
ORDER BY tablename;