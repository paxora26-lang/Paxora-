-- ═══════════════════════════════════════════════════════════════════════
-- ADD USER FIELDS TO login_index
--
-- Run this in Supabase SQL Editor (Dashboard → SQL → New query).
-- Paste the entire script and click Run.
--
-- Adds full_name, staff_role, branch_id, has_branches to login_index
-- so client-side login can return a complete user object WITHOUT reading
-- the RLS-protected SchoolUser entity from Base44 (which fails on the
-- published URL for anonymous users).
-- ═══════════════════════════════════════════════════════════════════════

ALTER TABLE public.login_index
  ADD COLUMN IF NOT EXISTS full_name TEXT,
  ADD COLUMN IF NOT EXISTS staff_role TEXT,
  ADD COLUMN IF NOT EXISTS branch_id TEXT,
  ADD COLUMN IF NOT EXISTS has_branches BOOLEAN DEFAULT false;

-- Verify
SELECT column_name, data_type
FROM information_schema.columns
WHERE table_schema = 'public' AND table_name = 'login_index'
ORDER BY ordinal_position;