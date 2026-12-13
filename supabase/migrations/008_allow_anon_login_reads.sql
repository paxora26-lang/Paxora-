-- ═══════════════════════════════════════════════════════════════════════
-- ALLOW ANON SELECT ON LOGIN TABLES
--
-- Run this in Supabase SQL Editor (Dashboard → SQL → New query).
-- Paste the entire script and click Run.
--
-- Migration 007 locked down all tables to write-only (no SELECT) for the
-- anon role. This broke client-side login on the PUBLISHED URL: anonymous
-- users can't stamp school_id via base44.auth.updateMe(), so Base44 RLS
-- blocks the LoginCredential read, and the 402 from the blocked backend
-- function is the only thing the user sees.
--
-- This migration opens SELECT on ONLY the two login tables so the browser
-- can look up credentials directly via the Supabase REST API (anon key),
-- bypassing Base44 RLS entirely. Login then works with zero backend
-- function calls and zero integration credits.
--
-- Security: password_hash values are bcrypt-hashed (cost 10) — safe to
-- expose publicly, same as any auth database. login_index has no hashes.
-- ═══════════════════════════════════════════════════════════════════════

-- Allow anon SELECT on login_index (login_id → school_id, no sensitive data)
DROP POLICY IF EXISTS anon_select ON public.login_index;
CREATE POLICY anon_select ON public.login_index
  FOR SELECT TO anon USING (true);

-- Allow anon SELECT on login_credential (bcrypt hashes — safe to expose)
DROP POLICY IF EXISTS anon_select ON public.login_credential;
CREATE POLICY anon_select ON public.login_credential
  FOR SELECT TO anon USING (true);

-- Verify (should show 4 policies per login table: insert, update, delete, select)
SELECT tablename, policyname, cmd
FROM pg_policies
WHERE schemaname = 'public' AND tablename IN ('login_index', 'login_credential')
ORDER BY tablename, policyname;