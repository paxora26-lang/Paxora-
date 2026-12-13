-- 013_add_branding_and_enrollment.sql
-- School signature/stamp images + student enrollment lifecycle.
-- All additive, backward compatible, with safe defaults.

-- ── SchoolSettings: branding images ──
ALTER TABLE school_settings ADD COLUMN IF NOT EXISTS school_signature_url text;
ALTER TABLE school_settings ADD COLUMN IF NOT EXISTS school_stamp_url text;

-- ── Student: enrollment lifecycle ──
ALTER TABLE student ADD COLUMN IF NOT EXISTS enrollment_status text DEFAULT 'active';
ALTER TABLE student ADD COLUMN IF NOT EXISTS graduated_session text;

-- Index for the default active-student list query (WHERE enrollment_status = 'active')
CREATE INDEX IF NOT EXISTS idx_student_enrollment_status ON student (school_id, enrollment_status);

-- Reload PostgREST schema cache
NOTIFY pgrst, 'reload schema';