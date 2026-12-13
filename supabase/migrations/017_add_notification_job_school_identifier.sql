-- ═══════════════════════════════════════════════════════════════════════
-- NOTIFICATION JOB — Add school_identifier column
--
-- The Base44 NotificationJob entity includes school_identifier (denormalized
-- for the external SuperAgent to filter by without resolving the internal
-- school_id UUID).  The Supabase notification_job table was created without
-- this column, so syncToSupabase's bulkInsert was silently failing with a
-- PostgREST "unknown column" error — causing all broadcast email jobs to
-- land in Base44 but never reach Supabase (where the external SuperAgent
-- reads via agentSchoolData).
--
-- This migration adds the column + index.  Already applied via direct
-- connection on 2026-09-10; this file documents the change for replay.
-- ═══════════════════════════════════════════════════════════════════════

ALTER TABLE notification_job ADD COLUMN IF NOT EXISTS school_identifier TEXT;
CREATE INDEX IF NOT EXISTS idx_notification_job_identifier ON notification_job(school_identifier);