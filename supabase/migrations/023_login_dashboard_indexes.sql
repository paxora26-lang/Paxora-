-- ═══════════════════════════════════════════════════════════════════════
-- ADDITIVE LOGIN & DASHBOARD PERFORMANCE INDEXES
--
-- Targets hot lookup columns used during authentication, profile resolution,
-- and portal dashboard hydration across all 5 user roles.
-- Safe and idempotent: strictly uses CREATE INDEX IF NOT EXISTS.
-- ═══════════════════════════════════════════════════════════════════════

-- Student & Parent profile lookups by school_user id
CREATE INDEX IF NOT EXISTS idx_student_user_id
  ON student (user_id);

CREATE INDEX IF NOT EXISTS idx_parent_user_id
  ON parent (user_id);

-- Admin Dashboard: recent students, recent staff, section counts, today's attendance
CREATE INDEX IF NOT EXISTS idx_student_school_created_desc
  ON student (school_id, created_date DESC);

CREATE INDEX IF NOT EXISTS idx_student_school_section
  ON student (school_id, section);

CREATE INDEX IF NOT EXISTS idx_staff_member_school_created_desc
  ON staff_member (school_id, created_date DESC);

CREATE INDEX IF NOT EXISTS idx_attendance_school_date_status
  ON attendance (school_id, date, status);

-- Legacy credential lookup fallback on login
CREATE INDEX IF NOT EXISTS idx_login_credential_login_id
  ON login_credential (login_id);

-- SuperAdmin Dashboard sorted lists
CREATE INDEX IF NOT EXISTS idx_school_created_desc
  ON school (created_date DESC);

CREATE INDEX IF NOT EXISTS idx_login_log_login_time_desc
  ON login_log (login_time DESC);

CREATE INDEX IF NOT EXISTS idx_system_audit_log_created_desc
  ON system_audit_log (created_date DESC);
