-- ═══════════════════════════════════════════════════════════════════════
-- ADD `sections` COLUMN TO `branch` TABLE
--
-- The Branch entity schema (base44/entities/Branch.jsonc) defines `sections`
-- as an array of strings (e.g. ['A', 'B', 'C']) used in admission numbers.
-- The original table creation migration (002) did not include this column,
-- causing branch creation from the Superadmin panel to fail with:
--   PGRST204: Could not find the 'sections' column of 'branch' in the schema cache
--
-- This migration adds the missing column. Idempotent (safe to re-run).
-- ═══════════════════════════════════════════════════════════════════════

ALTER TABLE branch ADD COLUMN IF NOT EXISTS sections JSONB DEFAULT '[]'::jsonb;

-- Backfill any existing rows with an empty array
UPDATE branch SET sections = '[]'::jsonb WHERE sections IS NULL;