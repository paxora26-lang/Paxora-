-- Migration 004: Add gmail column to staff_member and parent tables
--
-- The gmail field stores a staff/parent's Gmail address (must end with @gmail.com)
-- and is used by the message platform to send email notifications.  It is
-- completely separate from the login email (login_id on SchoolUser).
--
-- The column is nullable so existing records are unaffected.

ALTER TABLE staff_member ADD COLUMN IF NOT EXISTS gmail text;
ALTER TABLE parent ADD COLUMN IF NOT EXISTS gmail text;

-- Index for fast lookup by gmail (used when the message platform resolves
-- recipients by their Gmail address).
CREATE INDEX IF NOT EXISTS idx_staff_member_gmail ON staff_member (gmail) WHERE gmail IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_parent_gmail ON parent (gmail) WHERE gmail IS NOT NULL;