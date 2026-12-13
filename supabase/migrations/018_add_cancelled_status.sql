-- Add 'cancelled' to the notification_job status CHECK constraint.
--
-- The Base44 NotificationJob entity accepts status='cancelled' (used by
-- cancel_reminders and manual update_job_status calls), but the Supabase
-- notification_job table's CHECK constraint only allows:
--   pending, sending, delivered, failed, retrying
--
-- This caused update_job_status with status='cancelled' to silently fail
-- the Supabase PATCH — the Base44 mirror showed 'cancelled' but Supabase
-- kept the old status.  This migration adds 'cancelled' to the constraint
-- so both stores stay in sync.
--
-- Run in Supabase SQL Editor (Dashboard → SQL → New query).

ALTER TABLE notification_job DROP CONSTRAINT IF EXISTS notification_job_status_check;

ALTER TABLE notification_job ADD CONSTRAINT notification_job_status_check
  CHECK (status IN ('pending', 'sending', 'delivered', 'failed', 'retrying', 'cancelled'));