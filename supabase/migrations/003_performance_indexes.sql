-- ═══════════════════════════════════════════════════════════════════════
-- PERFORMANCE & SEARCH INDEXES — Step 9 & 10
--
-- Additional composite indexes for common query patterns not covered by
-- 001_school_id_indexes.sql, plus GIN trigram indexes for fast ILIKE
-- text search (student / staff name search).
--
-- Run this in your Supabase SQL Editor (Dashboard → SQL → New query).
-- Idempotent: uses CREATE INDEX IF NOT EXISTS — safe to re-run.
-- ═══════════════════════════════════════════════════════════════════════


-- ───────────────────────────────────────────────────────────────────────
-- COMPOSITE INDEXES — common multi-column filter patterns
-- ───────────────────────────────────────────────────────────────────────

-- Score: results & analytics filter by class + session + term
-- (the single most common score query pattern)
CREATE INDEX IF NOT EXISTS idx_score_school_class_session_term
  ON score (school_id, class_id, session, term);

CREATE INDEX IF NOT EXISTS idx_score_school_student_session_term
  ON score (school_id, student_id, session, term);

-- Attendance: individual student history (student → date → status)
CREATE INDEX IF NOT EXISTS idx_attendance_school_student_date_status
  ON attendance (school_id, student_id, date, status);

-- Payment: fees dashboard filters by term + status
CREATE INDEX IF NOT EXISTS idx_payment_school_term_status
  ON payment (school_id, term, status);

-- IssuedBook: overdue queries (status + due_date)
CREATE INDEX IF NOT EXISTS idx_issued_book_school_status_due
  ON issued_book (school_id, status, due_date);

-- Message: inbox sorted by created_date (most recent first)
CREATE INDEX IF NOT EXISTS idx_message_school_created
  ON message (school_id, created_date DESC);

-- StaffMember: profile lookup by user_id (every staff page load)
CREATE INDEX IF NOT EXISTS idx_staff_member_user_id
  ON staff_member (user_id);

-- Parent: lookup by email (login verification)
CREATE INDEX IF NOT EXISTS idx_parent_email
  ON parent (email);

-- Student: admission number search (globally unique)
CREATE INDEX IF NOT EXISTS idx_student_admission_number
  ON student (admission_number);


-- ───────────────────────────────────────────────────────────────────────
-- SEARCH INDEXES — fast ILIKE text search (Step 10)
--
-- pg_trgm enables trigram-based GIN indexes that make ILIKE '%query%'
-- fast even on tables with thousands of rows.  Without these, every
-- student/staff name search does a full table scan.
-- ───────────────────────────────────────────────────────────────────────

CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- Student name search (admin "Manage Students" + "Generate Results")
CREATE INDEX IF NOT EXISTS idx_student_full_name_trgm
  ON student USING gin (full_name gin_trgm_ops);

-- Staff name search (admin "Manage Staff")
CREATE INDEX IF NOT EXISTS idx_staff_member_full_name_trgm
  ON staff_member USING gin (full_name gin_trgm_ops);

-- Parent name search (admin "Manage Parents")
CREATE INDEX IF NOT EXISTS idx_parent_full_name_trgm
  ON parent USING gin (full_name gin_trgm_ops);


-- ═══════════════════════════════════════════════════════════════════════
-- VERIFICATION — run after to confirm all indexes were created
-- ═══════════════════════════════════════════════════════════════════════
-- SELECT indexname, tablename
-- FROM pg_indexes
-- WHERE schemaname = 'public'
--   AND indexname LIKE 'idx_%'
-- ORDER BY tablename, indexname;