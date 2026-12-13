-- ═══════════════════════════════════════════════════════════════════════
-- MULTI-TENANT INDEXES — school_id (and branch_id) across all entities
--
-- Run this in your Supabase SQL Editor (Dashboard → SQL → New query).
--
-- This creates B-tree indexes on every school_id column, plus composite
-- (school_id, branch_id) indexes for branch-scoped entities, plus a
-- UNIQUE index on SchoolUser.login_id (queried on every single login).
--
-- Table names below use snake_case. If your Supabase tables use the
-- original PascalCase entity names, do a find-and-replace before running.
-- Reserved words (class, session) are pluralized to classes / sessions.
--
-- Idempotent: uses CREATE INDEX IF NOT EXISTS — safe to re-run.
-- ═══════════════════════════════════════════════════════════════════════


-- ───────────────────────────────────────────────────────────────────────
-- TIER 1 — CRITICAL (highest query volume / biggest performance impact)
-- ───────────────────────────────────────────────────────────────────────

-- SchoolUser: queried on EVERY login. login_id must be globally unique.
CREATE UNIQUE INDEX IF NOT EXISTS idx_school_user_login_id
  ON school_user (login_id);

CREATE INDEX IF NOT EXISTS idx_school_user_school_id
  ON school_user (school_id);

-- Composite: school + role (admin/staff/student/parent lookups)
CREATE INDEX IF NOT EXISTS idx_school_user_school_role
  ON school_user (school_id, role);

-- Student: paginated list, search, class filter
CREATE INDEX IF NOT EXISTS idx_student_school_id
  ON student (school_id);

CREATE INDEX IF NOT EXISTS idx_student_school_branch
  ON student (school_id, branch_id);

CREATE INDEX IF NOT EXISTS idx_student_school_class
  ON student (school_id, class_id);

-- Attendance: highest-volume table (500 students × 180 days = 90k/school/term)
CREATE INDEX IF NOT EXISTS idx_attendance_school_id
  ON attendance (school_id);

CREATE INDEX IF NOT EXISTS idx_attendance_school_branch
  ON attendance (school_id, branch_id);

CREATE INDEX IF NOT EXISTS idx_attendance_school_student_date
  ON attendance (school_id, student_id, date);

CREATE INDEX IF NOT EXISTS idx_attendance_school_class_date
  ON attendance (school_id, class_id, date);

-- Score: results computation joins student + subject + class
CREATE INDEX IF NOT EXISTS idx_score_school_id
  ON score (school_id);

CREATE INDEX IF NOT EXISTS idx_score_school_branch
  ON score (school_id, branch_id);

CREATE INDEX IF NOT EXISTS idx_score_school_student
  ON score (school_id, student_id);

CREATE INDEX IF NOT EXISTS idx_score_school_class_subject
  ON score (school_id, class_id, subject_id);


-- ───────────────────────────────────────────────────────────────────────
-- TIER 2 — HIGH VOLUME (staff, parents, payments, notifications)
-- ───────────────────────────────────────────────────────────────────────

-- StaffMember
CREATE INDEX IF NOT EXISTS idx_staff_member_school_id
  ON staff_member (school_id);

CREATE INDEX IF NOT EXISTS idx_staff_member_school_branch
  ON staff_member (school_id, branch_id);

-- Parent
CREATE INDEX IF NOT EXISTS idx_parent_school_id
  ON parent (school_id);

CREATE INDEX IF NOT EXISTS idx_parent_school_branch
  ON parent (school_id, branch_id);

-- Payment (fees management)
CREATE INDEX IF NOT EXISTS idx_payment_school_id
  ON payment (school_id);

CREATE INDEX IF NOT EXISTS idx_payment_school_branch
  ON payment (school_id, branch_id);

CREATE INDEX IF NOT EXISTS idx_payment_school_student
  ON payment (school_id, student_id);

CREATE INDEX IF NOT EXISTS idx_payment_school_status
  ON payment (school_id, status);

-- NotificationJob (AI-generated notification queue)
CREATE INDEX IF NOT EXISTS idx_notification_job_school_id
  ON notification_job (school_id);

CREATE INDEX IF NOT EXISTS idx_notification_job_school_status
  ON notification_job (school_id, status);

CREATE INDEX IF NOT EXISTS idx_notification_job_school_branch
  ON notification_job (school_id, branch_id);

-- StaffNotification
CREATE INDEX IF NOT EXISTS idx_staff_notification_school_id
  ON staff_notification (school_id);

CREATE INDEX IF NOT EXISTS idx_staff_notification_school_staff
  ON staff_notification (school_id, staff_user_id);

-- ParentNotification
CREATE INDEX IF NOT EXISTS idx_parent_notification_school_id
  ON parent_notification (school_id);

CREATE INDEX IF NOT EXISTS idx_parent_notification_school_student
  ON parent_notification (school_id, student_id);


-- ───────────────────────────────────────────────────────────────────────
-- TIER 3 — STANDARD (school_id only, moderate query volume)
-- ───────────────────────────────────────────────────────────────────────

-- Academic structure
CREATE INDEX IF NOT EXISTS idx_classes_school_id  ON classes (school_id);
CREATE INDEX IF NOT EXISTS idx_subject_school_id  ON subject (school_id);
CREATE INDEX IF NOT EXISTS idx_department_school_id ON department (school_id);
CREATE INDEX IF NOT EXISTS idx_branch_school_id   ON branch (school_id);
CREATE INDEX IF NOT EXISTS idx_sessions_school_id ON sessions (school_id);

-- SchoolSettings (one per school, but indexed for fast lookup)
CREATE INDEX IF NOT EXISTS idx_school_settings_school_id
  ON school_settings (school_id);

-- CBT
CREATE INDEX IF NOT EXISTS idx_cbt_exam_school_id        ON cbt_exam (school_id);
CREATE INDEX IF NOT EXISTS idx_cbt_exam_school_class     ON cbt_exam (school_id, class_id);
CREATE INDEX IF NOT EXISTS idx_cbt_submission_school_id   ON cbt_submission (school_id);
CREATE INDEX IF NOT EXISTS idx_cbt_submission_school_exam ON cbt_submission (school_id, exam_id);
CREATE INDEX IF NOT EXISTS idx_cbt_submission_school_student ON cbt_submission (school_id, student_id);

-- Library
CREATE INDEX IF NOT EXISTS idx_library_book_school_id  ON library_book (school_id);
CREATE INDEX IF NOT EXISTS idx_issued_book_school_id  ON issued_book (school_id);
CREATE INDEX IF NOT EXISTS idx_issued_book_school_student ON issued_book (school_id, student_id);

-- Communication
CREATE INDEX IF NOT EXISTS idx_message_school_id       ON message (school_id);
CREATE INDEX IF NOT EXISTS idx_zoom_link_school_id    ON zoom_link (school_id);
CREATE INDEX IF NOT EXISTS idx_zoom_link_school_class  ON zoom_link (school_id, class_id);

-- Super Tools (staff resources)
CREATE INDEX IF NOT EXISTS idx_e_scheme_school_id      ON e_scheme (school_id);
CREATE INDEX IF NOT EXISTS idx_e_note_school_id        ON e_note (school_id);
CREATE INDEX IF NOT EXISTS idx_q_box_school_id         ON q_box (school_id);

-- Inventory
CREATE INDEX IF NOT EXISTS idx_inventory_school_id    ON inventory (school_id);

-- CoachChat (AI academic coach)
CREATE INDEX IF NOT EXISTS idx_coach_chat_school_id    ON coach_chat (school_id);
CREATE INDEX IF NOT EXISTS idx_coach_chat_school_student ON coach_chat (school_id, student_id);


-- ───────────────────────────────────────────────────────────────────────
-- TIER 4 — REWARDS & PERFORMANCE SYSTEM
-- ───────────────────────────────────────────────────────────────────────

CREATE INDEX IF NOT EXISTS idx_reward_config_school_id ON reward_config (school_id);

CREATE INDEX IF NOT EXISTS idx_performance_activity_school_id
  ON performance_activity (school_id);

CREATE INDEX IF NOT EXISTS idx_performance_activity_school_staff
  ON performance_activity (school_id, staff_user_id);

CREATE INDEX IF NOT EXISTS idx_performance_activity_school_staff_month
  ON performance_activity (school_id, staff_user_id, month_key);

CREATE INDEX IF NOT EXISTS idx_point_log_school_id
  ON point_log (school_id);

CREATE INDEX IF NOT EXISTS idx_point_log_school_staff
  ON point_log (school_id, staff_user_id);

CREATE INDEX IF NOT EXISTS idx_point_log_school_staff_month
  ON point_log (school_id, staff_user_id, month_key);

CREATE INDEX IF NOT EXISTS idx_bonus_request_school_id
  ON bonus_request (school_id);

CREATE INDEX IF NOT EXISTS idx_bonus_request_school_staff
  ON bonus_request (school_id, staff_user_id);

CREATE INDEX IF NOT EXISTS idx_bonus_request_school_status
  ON bonus_request (school_id, status);

CREATE INDEX IF NOT EXISTS idx_teacher_bank_detail_school_id
  ON teacher_bank_detail (school_id);

CREATE INDEX IF NOT EXISTS idx_teacher_bank_detail_school_staff
  ON teacher_bank_detail (school_id, staff_user_id);

CREATE INDEX IF NOT EXISTS idx_payment_history_school_id
  ON payment_history (school_id);

CREATE INDEX IF NOT EXISTS idx_payment_history_school_staff
  ON payment_history (school_id, staff_user_id);


-- ───────────────────────────────────────────────────────────────────────
-- TIER 5 — DUTY ROSTER (branch-scoped)
-- ───────────────────────────────────────────────────────────────────────

CREATE INDEX IF NOT EXISTS idx_duty_roster_school_id
  ON duty_roster (school_id);

CREATE INDEX IF NOT EXISTS idx_duty_roster_school_branch
  ON duty_roster (school_id, branch_id);

CREATE INDEX IF NOT EXISTS idx_duty_roster_school_date
  ON duty_roster (school_id, duty_date);


-- ───────────────────────────────────────────────────────────────────────
-- TIER 6 — AUDIT & LOGGING (high insert, moderate read)
-- ───────────────────────────────────────────────────────────────────────

CREATE INDEX IF NOT EXISTS idx_admin_action_log_school_id
  ON admin_action_log (school_id);

CREATE INDEX IF NOT EXISTS idx_admin_action_log_school_admin
  ON admin_action_log (school_id, admin_user_id);

CREATE INDEX IF NOT EXISTS idx_system_audit_log_school_id
  ON system_audit_log (school_id);

CREATE INDEX IF NOT EXISTS idx_system_audit_log_school_branch
  ON system_audit_log (school_id, branch_id);

CREATE INDEX IF NOT EXISTS idx_system_log_school_id
  ON system_log (school_id);

CREATE INDEX IF NOT EXISTS idx_import_export_log_school_id
  ON import_export_log (school_id);

CREATE INDEX IF NOT EXISTS idx_import_export_log_school_branch
  ON import_export_log (school_id, branch_id);

CREATE INDEX IF NOT EXISTS idx_subscription_audit_log_school_id
  ON subscription_audit_log (school_id);

CREATE INDEX IF NOT EXISTS idx_login_log_school_id
  ON login_log (school_id);

CREATE INDEX IF NOT EXISTS idx_login_log_school_branch
  ON login_log (school_id, branch_id);

CREATE INDEX IF NOT EXISTS idx_login_log_login_id
  ON login_log (user_login_id);


-- ───────────────────────────────────────────────────────────────────────
-- TIER 7 — AI LAYER (school-scoped AI config, status, jobs, logs)
-- ───────────────────────────────────────────────────────────────────────

CREATE INDEX IF NOT EXISTS idx_school_ai_config_school_id
  ON school_ai_config (school_id);

CREATE INDEX IF NOT EXISTS idx_school_ai_status_school_id
  ON school_ai_status (school_id);

CREATE INDEX IF NOT EXISTS idx_ai_job_school_id
  ON ai_job (school_id);

CREATE INDEX IF NOT EXISTS idx_ai_job_school_branch
  ON ai_job (school_id, branch_id);

CREATE INDEX IF NOT EXISTS idx_ai_job_school_status
  ON ai_job (school_id, status);

CREATE INDEX IF NOT EXISTS idx_ai_log_school_id
  ON ai_log (school_id);

CREATE INDEX IF NOT EXISTS idx_ai_log_school_timestamp
  ON ai_log (school_id, timestamp DESC);

-- CardTemplate
CREATE INDEX IF NOT EXISTS idx_card_template_school_id
  ON card_template (school_id);


-- ═══════════════════════════════════════════════════════════════════════
-- VERIFICATION — run after to confirm all indexes were created
-- ═══════════════════════════════════════════════════════════════════════
-- SELECT indexname, tablename
-- FROM pg_indexes
-- WHERE schemaname = 'public'
--   AND indexname LIKE 'idx_%'
-- ORDER BY tablename, indexname;