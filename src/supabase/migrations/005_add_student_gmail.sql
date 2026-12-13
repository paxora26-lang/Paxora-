-- Migration 005: Add gmail column to student table
--
-- The gmail field stores a student's Gmail address (must end with @gmail.com)
-- and is used by the message platform to send email notifications.  It is
-- completely separate from the login identifier (admission number).
--
-- The column is nullable so existing records are unaffected.

ALTER TABLE student ADD COLUMN IF NOT EXISTS gmail text;

-- Index for fast lookup by gmail (used when the message platform resolves
-- recipients by their Gmail address).
CREATE INDEX IF NOT EXISTS idx_student_gmail ON student (gmail) WHERE gmail IS NOT NULL;