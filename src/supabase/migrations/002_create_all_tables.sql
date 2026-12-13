-- ═══════════════════════════════════════════════════════════════════════
-- SUPABASE TABLE CREATION + INDEXES — Full schema migration
--
-- Run this in Supabase SQL Editor (Dashboard → SQL → New query).
-- Creates ALL 49 tables matching Base44 entity schemas, then creates
-- all multi-tenant indexes on school_id / branch_id.
--
-- Idempotent: uses CREATE TABLE IF NOT EXISTS + CREATE INDEX IF NOT EXISTS.
-- Safe to re-run.
--
-- Base44 uses string IDs (MongoDB-style) — all id columns are TEXT.
-- ═══════════════════════════════════════════════════════════════════════

-- ───────────────────────────────────────────────────────────────────────
-- PLATFORM-LEVEL TABLES (no school_id — global)
-- ───────────────────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS school (
  id TEXT PRIMARY KEY,
  created_date TIMESTAMPTZ DEFAULT NOW(),
  updated_date TIMESTAMPTZ DEFAULT NOW(),
  created_by_id TEXT,
  school_name TEXT NOT NULL,
  school_identifier TEXT NOT NULL,
  school_email TEXT,
  school_phone TEXT,
  school_address TEXT,
  school_logo TEXT,
  school_website TEXT,
  status TEXT DEFAULT 'active' CHECK (status IN ('active','suspended','disabled')),
  has_branches BOOLEAN DEFAULT FALSE,
  plan TEXT DEFAULT 'none' CHECK (plan IN ('none','plan_a','plan_b')),
  subscription_start_date DATE,
  subscription_expiry_date DATE,
  max_students INTEGER DEFAULT 500,
  max_staff INTEGER DEFAULT 50,
  max_parents INTEGER DEFAULT 1000,
  max_branches INTEGER DEFAULT 1,
  admin_user_id TEXT
);

CREATE TABLE IF NOT EXISTS platform_admin (
  id TEXT PRIMARY KEY,
  created_date TIMESTAMPTZ DEFAULT NOW(),
  updated_date TIMESTAMPTZ DEFAULT NOW(),
  created_by_id TEXT,
  full_name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  password TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('OWNER','PLATFORM_ADMIN','SUPPORT','FINANCE','AUDITOR','DEVELOPER')),
  status TEXT DEFAULT 'active' CHECK (status IN ('active','inactive','suspended')),
  last_login TIMESTAMPTZ,
  profile_photo TEXT,
  two_factor_enabled BOOLEAN DEFAULT FALSE,
  password_reset_token TEXT,
  password_reset_expiry TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS platform_activity_log (
  id TEXT PRIMARY KEY,
  created_date TIMESTAMPTZ DEFAULT NOW(),
  updated_date TIMESTAMPTZ DEFAULT NOW(),
  created_by_id TEXT,
  admin_id TEXT NOT NULL,
  admin_email TEXT,
  admin_role TEXT,
  action TEXT NOT NULL,
  target_id TEXT,
  target_email TEXT,
  description TEXT,
  ip_address TEXT,
  user_agent TEXT,
  result TEXT CHECK (result IN ('success','failed'))
);

CREATE TABLE IF NOT EXISTS platform_settings (
  id TEXT PRIMARY KEY,
  created_date TIMESTAMPTZ DEFAULT NOW(),
  updated_date TIMESTAMPTZ DEFAULT NOW(),
  created_by_id TEXT,
  platform_name TEXT NOT NULL DEFAULT 'School Management System',
  platform_logo TEXT,
  support_email TEXT,
  support_phone TEXT,
  default_timezone TEXT DEFAULT 'Africa/Lagos',
  default_currency TEXT DEFAULT 'NGN',
  default_currency_symbol TEXT DEFAULT '₦',
  maintenance_mode BOOLEAN DEFAULT FALSE,
  announcement_text TEXT,
  announcement_active BOOLEAN DEFAULT FALSE,
  announcement_type TEXT DEFAULT 'info' CHECK (announcement_type IN ('info','warning','success','error')),
  email_from_name TEXT
);


-- ───────────────────────────────────────────────────────────────────────
-- SCHOOL-SCOPED TABLES (all have school_id)
-- ───────────────────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS school_user (
  id TEXT PRIMARY KEY,
  created_date TIMESTAMPTZ DEFAULT NOW(),
  updated_date TIMESTAMPTZ DEFAULT NOW(),
  created_by_id TEXT,
  school_id TEXT,
  login_id TEXT NOT NULL UNIQUE,
  password TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('admin','staff','student','parent')),
  staff_role TEXT CHECK (staff_role IN ('teacher','vice_admin','class_teacher','subject_teacher','account_officer','receptionist','librarian','inventory_officer')),
  full_name TEXT NOT NULL,
  account_status TEXT DEFAULT 'active' CHECK (account_status IN ('active','inactive','suspended','disabled')),
  plan TEXT DEFAULT 'none' CHECK (plan IN ('none','plan_a','plan_b')),
  plan_start_date DATE,
  plan_expires_at TIMESTAMPTZ,
  auto_deactivated BOOLEAN DEFAULT FALSE,
  has_branches BOOLEAN DEFAULT FALSE,
  school_identifier TEXT,
  max_students INTEGER DEFAULT 500,
  max_staff INTEGER DEFAULT 50,
  max_parents INTEGER DEFAULT 1000,
  max_branches INTEGER DEFAULT 1
);

CREATE TABLE IF NOT EXISTS school_settings (
  id TEXT PRIMARY KEY,
  created_date TIMESTAMPTZ DEFAULT NOW(),
  updated_date TIMESTAMPTZ DEFAULT NOW(),
  created_by_id TEXT,
  school_id TEXT,
  school_name TEXT,
  school_logo TEXT,
  principal_name TEXT,
  theme_color TEXT DEFAULT '#1a3c6e',
  theme_secondary_color TEXT DEFAULT '#f5a623',
  ca1_max NUMERIC DEFAULT 10,
  ca2_max NUMERIC DEFAULT 20,
  assignment_max NUMERIC DEFAULT 10,
  exam_max NUMERIC DEFAULT 60,
  primary_template TEXT DEFAULT 'classic' CHECK (primary_template IN ('classic','modern','minimal')),
  secondary_template TEXT DEFAULT 'modern' CHECK (secondary_template IN ('classic','modern','minimal')),
  primary_result_mode TEXT DEFAULT 'average' CHECK (primary_result_mode IN ('average','position')),
  secondary_result_mode TEXT DEFAULT 'position' CHECK (secondary_result_mode IN ('average','position','cgpa')),
  primary_show_position BOOLEAN DEFAULT FALSE,
  result_visibility BOOLEAN DEFAULT TRUE,
  grading_scale JSONB,
  next_term_fees TEXT,
  resumption_date DATE
);

CREATE TABLE IF NOT EXISTS student (
  id TEXT PRIMARY KEY,
  created_date TIMESTAMPTZ DEFAULT NOW(),
  updated_date TIMESTAMPTZ DEFAULT NOW(),
  created_by_id TEXT,
  school_id TEXT,
  user_id TEXT NOT NULL,
  full_name TEXT NOT NULL,
  admission_number TEXT NOT NULL,
  class_id TEXT NOT NULL,
  section TEXT NOT NULL CHECK (section IN ('Primary','Junior Secondary','Senior Secondary')),
  branch_id TEXT,
  department_id TEXT,
  email TEXT,
  passport_url TEXT
);

CREATE TABLE IF NOT EXISTS staff_member (
  id TEXT PRIMARY KEY,
  created_date TIMESTAMPTZ DEFAULT NOW(),
  updated_date TIMESTAMPTZ DEFAULT NOW(),
  created_by_id TEXT,
  school_id TEXT,
  user_id TEXT NOT NULL,
  full_name TEXT NOT NULL,
  email TEXT NOT NULL,
  department_id TEXT,
  branch_id TEXT
);

CREATE TABLE IF NOT EXISTS parent (
  id TEXT PRIMARY KEY,
  created_date TIMESTAMPTZ DEFAULT NOW(),
  updated_date TIMESTAMPTZ DEFAULT NOW(),
  created_by_id TEXT,
  school_id TEXT,
  user_id TEXT NOT NULL,
  full_name TEXT NOT NULL,
  email TEXT NOT NULL,
  phone TEXT,
  branch_id TEXT,
  student_ids JSONB
);

CREATE TABLE IF NOT EXISTS classes (
  id TEXT PRIMARY KEY,
  created_date TIMESTAMPTZ DEFAULT NOW(),
  updated_date TIMESTAMPTZ DEFAULT NOW(),
  created_by_id TEXT,
  school_id TEXT,
  name TEXT NOT NULL,
  section_letter TEXT,
  section TEXT NOT NULL CHECK (section IN ('Primary','Junior Secondary','Senior Secondary')),
  branch_id TEXT,
  class_teacher_id TEXT
);

CREATE TABLE IF NOT EXISTS branch (
  id TEXT PRIMARY KEY,
  created_date TIMESTAMPTZ DEFAULT NOW(),
  updated_date TIMESTAMPTZ DEFAULT NOW(),
  created_by_id TEXT,
  school_id TEXT,
  branch_name TEXT NOT NULL,
  branch_identifier TEXT NOT NULL,
  email TEXT,
  phone TEXT,
  address TEXT,
  status TEXT DEFAULT 'active' CHECK (status IN ('active','inactive')),
  is_default BOOLEAN DEFAULT FALSE
);

CREATE TABLE IF NOT EXISTS department (
  id TEXT PRIMARY KEY,
  created_date TIMESTAMPTZ DEFAULT NOW(),
  updated_date TIMESTAMPTZ DEFAULT NOW(),
  created_by_id TEXT,
  school_id TEXT,
  name TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS subject (
  id TEXT PRIMARY KEY,
  created_date TIMESTAMPTZ DEFAULT NOW(),
  updated_date TIMESTAMPTZ DEFAULT NOW(),
  created_by_id TEXT,
  school_id TEXT,
  name TEXT NOT NULL,
  section TEXT CHECK (section IN ('Primary','Junior Secondary','Senior Secondary','All Secondary','Both')),
  department_id TEXT,
  is_active BOOLEAN DEFAULT TRUE
);

CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
  created_date TIMESTAMPTZ DEFAULT NOW(),
  updated_date TIMESTAMPTZ DEFAULT NOW(),
  created_by_id TEXT,
  school_id TEXT,
  name TEXT NOT NULL,
  is_active BOOLEAN DEFAULT FALSE,
  next_term_fees TEXT,
  resumption_date DATE
);

CREATE TABLE IF NOT EXISTS attendance (
  id TEXT PRIMARY KEY,
  created_date TIMESTAMPTZ DEFAULT NOW(),
  updated_date TIMESTAMPTZ DEFAULT NOW(),
  created_by_id TEXT,
  school_id TEXT,
  branch_id TEXT,
  student_id TEXT NOT NULL,
  class_id TEXT NOT NULL,
  date DATE NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('present','absent')),
  marked_by TEXT
);

CREATE TABLE IF NOT EXISTS score (
  id TEXT PRIMARY KEY,
  created_date TIMESTAMPTZ DEFAULT NOW(),
  updated_date TIMESTAMPTZ DEFAULT NOW(),
  created_by_id TEXT,
  school_id TEXT,
  branch_id TEXT,
  student_id TEXT NOT NULL,
  subject_id TEXT NOT NULL,
  class_id TEXT NOT NULL,
  session TEXT NOT NULL,
  term TEXT NOT NULL CHECK (term IN ('First Term','Second Term','Third Term')),
  test1 NUMERIC,
  test2 NUMERIC,
  assignment NUMERIC,
  exam NUMERIC,
  total NUMERIC,
  grade TEXT,
  remark TEXT
);

CREATE TABLE IF NOT EXISTS payment (
  id TEXT PRIMARY KEY,
  created_date TIMESTAMPTZ DEFAULT NOW(),
  updated_date TIMESTAMPTZ DEFAULT NOW(),
  created_by_id TEXT,
  school_id TEXT,
  branch_id TEXT,
  student_id TEXT NOT NULL,
  invoice_number TEXT,
  description TEXT NOT NULL,
  amount_due NUMERIC NOT NULL,
  amount_paid NUMERIC DEFAULT 0,
  session TEXT NOT NULL,
  term TEXT NOT NULL CHECK (term IN ('First Term','Second Term','Third Term')),
  due_date DATE,
  payment_date DATE,
  payment_method TEXT CHECK (payment_method IN ('cash','bank_transfer','online','cheque')),
  status TEXT DEFAULT 'unpaid' CHECK (status IN ('unpaid','partial','paid')),
  notes TEXT
);

CREATE TABLE IF NOT EXISTS message (
  id TEXT PRIMARY KEY,
  created_date TIMESTAMPTZ DEFAULT NOW(),
  updated_date TIMESTAMPTZ DEFAULT NOW(),
  created_by_id TEXT,
  school_id TEXT,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  target TEXT NOT NULL CHECK (target IN ('all','staff','students')),
  sent_by TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS staff_notification (
  id TEXT PRIMARY KEY,
  created_date TIMESTAMPTZ DEFAULT NOW(),
  updated_date TIMESTAMPTZ DEFAULT NOW(),
  created_by_id TEXT,
  school_id TEXT,
  staff_user_id TEXT NOT NULL,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  type TEXT DEFAULT 'general' CHECK (type IN ('bonus_approved','bonus_paid','general')),
  is_read BOOLEAN DEFAULT FALSE,
  bonus_amount NUMERIC,
  month_key TEXT,
  payment_date TIMESTAMPTZ,
  reference_number TEXT
);

CREATE TABLE IF NOT EXISTS parent_notification (
  id TEXT PRIMARY KEY,
  created_date TIMESTAMPTZ DEFAULT NOW(),
  updated_date TIMESTAMPTZ DEFAULT NOW(),
  created_by_id TEXT,
  school_id TEXT,
  student_id TEXT NOT NULL,
  event_type TEXT NOT NULL CHECK (event_type IN ('attendance','payment_reminder','result_uploaded')),
  event_date DATE NOT NULL,
  event_ref_id TEXT,
  parent_id TEXT,
  message_sent TEXT,
  channel TEXT DEFAULT 'in_app' CHECK (channel IN ('email','sms','whatsapp','in_app'))
);

CREATE TABLE IF NOT EXISTS library_book (
  id TEXT PRIMARY KEY,
  created_date TIMESTAMPTZ DEFAULT NOW(),
  updated_date TIMESTAMPTZ DEFAULT NOW(),
  created_by_id TEXT,
  school_id TEXT,
  title TEXT NOT NULL,
  author TEXT NOT NULL,
  isbn TEXT,
  subject TEXT,
  section TEXT CHECK (section IN ('Primary','Junior Secondary','Senior Secondary','General','Staff')),
  type TEXT DEFAULT 'Physical' CHECK (type IN ('Physical','Digital')),
  total_copies INTEGER DEFAULT 1,
  available_copies INTEGER DEFAULT 1,
  file_url TEXT,
  cover_url TEXT,
  description TEXT
);

CREATE TABLE IF NOT EXISTS issued_book (
  id TEXT PRIMARY KEY,
  created_date TIMESTAMPTZ DEFAULT NOW(),
  updated_date TIMESTAMPTZ DEFAULT NOW(),
  created_by_id TEXT,
  school_id TEXT,
  book_id TEXT NOT NULL,
  book_title TEXT NOT NULL,
  student_id TEXT,
  student_name TEXT NOT NULL,
  admission_number TEXT,
  issued_date DATE NOT NULL,
  due_date DATE,
  returned_date DATE,
  status TEXT DEFAULT 'issued' CHECK (status IN ('issued','returned','overdue')),
  issued_by TEXT
);

CREATE TABLE IF NOT EXISTS cbt_exam (
  id TEXT PRIMARY KEY,
  created_date TIMESTAMPTZ DEFAULT NOW(),
  updated_date TIMESTAMPTZ DEFAULT NOW(),
  created_by_id TEXT,
  school_id TEXT,
  title TEXT NOT NULL,
  description TEXT,
  type TEXT DEFAULT 'exam' CHECK (type IN ('exam','assignment','quiz')),
  class_id TEXT NOT NULL,
  session TEXT NOT NULL,
  term TEXT NOT NULL CHECK (term IN ('First Term','Second Term','Third Term')),
  subject TEXT,
  duration_minutes INTEGER DEFAULT 30,
  questions JSONB,
  is_published BOOLEAN DEFAULT FALSE,
  created_by_id_ref TEXT,
  created_by_name TEXT
);

CREATE TABLE IF NOT EXISTS cbt_submission (
  id TEXT PRIMARY KEY,
  created_date TIMESTAMPTZ DEFAULT NOW(),
  updated_date TIMESTAMPTZ DEFAULT NOW(),
  created_by_id TEXT,
  school_id TEXT,
  exam_id TEXT NOT NULL,
  student_id TEXT NOT NULL,
  answers JSONB,
  score NUMERIC,
  total_questions INTEGER,
  submitted_at TEXT,
  time_taken_minutes NUMERIC,
  status TEXT DEFAULT 'in_progress' CHECK (status IN ('in_progress','submitted'))
);

CREATE TABLE IF NOT EXISTS inventory (
  id TEXT PRIMARY KEY,
  created_date TIMESTAMPTZ DEFAULT NOW(),
  updated_date TIMESTAMPTZ DEFAULT NOW(),
  created_by_id TEXT,
  school_id TEXT,
  item_name TEXT NOT NULL,
  quantity NUMERIC NOT NULL,
  description TEXT,
  date DATE
);

CREATE TABLE IF NOT EXISTS coach_chat (
  id TEXT PRIMARY KEY,
  created_date TIMESTAMPTZ DEFAULT NOW(),
  updated_date TIMESTAMPTZ DEFAULT NOW(),
  created_by_id TEXT,
  school_id TEXT,
  student_id TEXT NOT NULL,
  messages JSONB
);

CREATE TABLE IF NOT EXISTS zoom_link (
  id TEXT PRIMARY KEY,
  created_date TIMESTAMPTZ DEFAULT NOW(),
  updated_date TIMESTAMPTZ DEFAULT NOW(),
  created_by_id TEXT,
  school_id TEXT,
  title TEXT NOT NULL,
  zoom_url TEXT NOT NULL,
  class_id TEXT NOT NULL,
  subject TEXT,
  scheduled_date DATE NOT NULL,
  scheduled_time TEXT,
  duration_minutes INTEGER DEFAULT 60,
  description TEXT,
  created_by_id_ref TEXT,
  created_by_name TEXT,
  is_active BOOLEAN DEFAULT TRUE
);

CREATE TABLE IF NOT EXISTS duty_roster (
  id TEXT PRIMARY KEY,
  created_date TIMESTAMPTZ DEFAULT NOW(),
  updated_date TIMESTAMPTZ DEFAULT NOW(),
  created_by_id TEXT,
  school_id TEXT,
  branch_id TEXT,
  staff_id TEXT NOT NULL,
  staff_name TEXT NOT NULL,
  department_id TEXT,
  duty_date DATE NOT NULL,
  duty_type TEXT NOT NULL CHECK (duty_type IN ('Gate Duty','Morning Assembly','Lunch Supervision','Library Duty','Exam Invigilation','General Supervision')),
  notes TEXT,
  notified BOOLEAN DEFAULT FALSE
);

CREATE TABLE IF NOT EXISTS system_log (
  id TEXT PRIMARY KEY,
  created_date TIMESTAMPTZ DEFAULT NOW(),
  updated_date TIMESTAMPTZ DEFAULT NOW(),
  created_by_id TEXT,
  school_id TEXT,
  level TEXT NOT NULL CHECK (level IN ('error','warning','info')),
  source TEXT NOT NULL,
  message TEXT NOT NULL,
  details TEXT,
  user_role TEXT,
  user_id TEXT
);

CREATE TABLE IF NOT EXISTS q_box (
  id TEXT PRIMARY KEY,
  created_date TIMESTAMPTZ DEFAULT NOW(),
  updated_date TIMESTAMPTZ DEFAULT NOW(),
  created_by_id TEXT,
  school_id TEXT,
  title TEXT NOT NULL,
  subject TEXT NOT NULL,
  class_id TEXT,
  section TEXT CHECK (section IN ('Primary','Junior Secondary','Senior Secondary','All')),
  type TEXT DEFAULT 'Past Questions' CHECK (type IN ('Past Questions','Quiz','Practice Test','Exam Questions')),
  questions JSONB,
  file_url TEXT,
  created_by_id_ref TEXT,
  created_by_name TEXT,
  is_published BOOLEAN DEFAULT TRUE
);

CREATE TABLE IF NOT EXISTS e_note (
  id TEXT PRIMARY KEY,
  created_date TIMESTAMPTZ DEFAULT NOW(),
  updated_date TIMESTAMPTZ DEFAULT NOW(),
  created_by_id TEXT,
  school_id TEXT,
  title TEXT NOT NULL,
  subject TEXT NOT NULL,
  class_id TEXT,
  section TEXT CHECK (section IN ('Primary','Junior Secondary','Senior Secondary','All')),
  content TEXT,
  file_url TEXT,
  created_by_id_ref TEXT,
  created_by_name TEXT,
  is_published BOOLEAN DEFAULT TRUE
);

CREATE TABLE IF NOT EXISTS e_scheme (
  id TEXT PRIMARY KEY,
  created_date TIMESTAMPTZ DEFAULT NOW(),
  updated_date TIMESTAMPTZ DEFAULT NOW(),
  created_by_id TEXT,
  school_id TEXT,
  title TEXT NOT NULL,
  subject TEXT NOT NULL,
  class_id TEXT,
  section TEXT CHECK (section IN ('Primary','Junior Secondary','Senior Secondary','All')),
  term TEXT CHECK (term IN ('First Term','Second Term','Third Term','Full Year')),
  session TEXT,
  file_url TEXT,
  description TEXT,
  created_by_id_ref TEXT,
  created_by_name TEXT,
  is_published BOOLEAN DEFAULT TRUE
);

CREATE TABLE IF NOT EXISTS card_template (
  id TEXT PRIMARY KEY,
  created_date TIMESTAMPTZ DEFAULT NOW(),
  updated_date TIMESTAMPTZ DEFAULT NOW(),
  created_by_id TEXT,
  school_id TEXT,
  name TEXT NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('id_card_student','id_card_staff','certificate_achievement','certificate_best_student','testimonial','award')),
  bg_color TEXT DEFAULT '#1a3c6e',
  accent_color TEXT DEFAULT '#f5a623',
  text_color TEXT DEFAULT '#ffffff',
  header_text TEXT,
  footer_text TEXT,
  show_logo BOOLEAN DEFAULT TRUE,
  show_passport BOOLEAN DEFAULT TRUE,
  show_barcode BOOLEAN DEFAULT FALSE,
  custom_fields JSONB,
  is_default BOOLEAN DEFAULT FALSE
);

CREATE TABLE IF NOT EXISTS reward_config (
  id TEXT PRIMARY KEY,
  created_date TIMESTAMPTZ DEFAULT NOW(),
  updated_date TIMESTAMPTZ DEFAULT NOW(),
  created_by_id TEXT,
  school_id TEXT,
  enabled BOOLEAN DEFAULT TRUE,
  max_monthly_bonus NUMERIC DEFAULT 500,
  task_points JSONB,
  tasks_enabled JSONB,
  bonus_levels JSONB
);

CREATE TABLE IF NOT EXISTS performance_activity (
  id TEXT PRIMARY KEY,
  created_date TIMESTAMPTZ DEFAULT NOW(),
  updated_date TIMESTAMPTZ DEFAULT NOW(),
  created_by_id TEXT,
  school_id TEXT,
  staff_user_id TEXT NOT NULL,
  staff_name TEXT,
  task_type TEXT NOT NULL CHECK (task_type IN ('daily_login','attendance_submitted','lesson_note_uploaded','assignment_uploaded','student_result_uploaded','weekly_report_submitted','announcement_read','training_completed','admin_bonus')),
  task_name TEXT,
  reference_id TEXT,
  points NUMERIC NOT NULL,
  task_date DATE NOT NULL,
  month_key TEXT,
  status TEXT DEFAULT 'completed'
);

CREATE TABLE IF NOT EXISTS point_log (
  id TEXT PRIMARY KEY,
  created_date TIMESTAMPTZ DEFAULT NOW(),
  updated_date TIMESTAMPTZ DEFAULT NOW(),
  created_by_id TEXT,
  school_id TEXT,
  staff_user_id TEXT NOT NULL,
  staff_name TEXT,
  action_type TEXT CHECK (action_type IN ('award','admin_add','admin_deduct','reset')),
  task_type TEXT,
  points NUMERIC NOT NULL,
  reason TEXT,
  performed_by TEXT,
  performed_by_name TEXT,
  month_key TEXT
);

CREATE TABLE IF NOT EXISTS bonus_request (
  id TEXT PRIMARY KEY,
  created_date TIMESTAMPTZ DEFAULT NOW(),
  updated_date TIMESTAMPTZ DEFAULT NOW(),
  created_by_id TEXT,
  school_id TEXT,
  staff_user_id TEXT NOT NULL,
  staff_name TEXT,
  staff_id TEXT,
  department TEXT,
  month_key TEXT NOT NULL,
  bonus_amount NUMERIC,
  total_points NUMERIC,
  bank_name TEXT,
  account_number TEXT,
  account_name TEXT,
  status TEXT DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected','paid')),
  request_date TIMESTAMPTZ,
  reference_number TEXT,
  paid_date TIMESTAMPTZ,
  admin_note TEXT
);

CREATE TABLE IF NOT EXISTS teacher_bank_detail (
  id TEXT PRIMARY KEY,
  created_date TIMESTAMPTZ DEFAULT NOW(),
  updated_date TIMESTAMPTZ DEFAULT NOW(),
  created_by_id TEXT,
  school_id TEXT,
  staff_user_id TEXT NOT NULL,
  staff_name TEXT,
  bank_name TEXT,
  account_number TEXT,
  account_name TEXT,
  phone_number TEXT
);

CREATE TABLE IF NOT EXISTS payment_history (
  id TEXT PRIMARY KEY,
  created_date TIMESTAMPTZ DEFAULT NOW(),
  updated_date TIMESTAMPTZ DEFAULT NOW(),
  created_by_id TEXT,
  school_id TEXT,
  staff_user_id TEXT NOT NULL,
  staff_name TEXT,
  staff_id TEXT,
  department TEXT,
  month_key TEXT,
  points NUMERIC,
  bonus_amount NUMERIC NOT NULL,
  payment_date TIMESTAMPTZ NOT NULL,
  reference_number TEXT,
  bank_name TEXT,
  account_number TEXT,
  paid_by_name TEXT,
  admin_note TEXT,
  status TEXT DEFAULT 'paid'
);

CREATE TABLE IF NOT EXISTS admin_action_log (
  id TEXT PRIMARY KEY,
  created_date TIMESTAMPTZ DEFAULT NOW(),
  updated_date TIMESTAMPTZ DEFAULT NOW(),
  created_by_id TEXT,
  school_id TEXT,
  admin_user_id TEXT NOT NULL,
  admin_name TEXT,
  action TEXT NOT NULL CHECK (action IN ('add_points','deduct_points','reset_monthly','approve_bonus','reject_bonus','mark_paid')),
  target_staff_id TEXT,
  target_staff_name TEXT,
  details TEXT,
  points NUMERIC
);

CREATE TABLE IF NOT EXISTS system_audit_log (
  id TEXT PRIMARY KEY,
  created_date TIMESTAMPTZ DEFAULT NOW(),
  updated_date TIMESTAMPTZ DEFAULT NOW(),
  created_by_id TEXT,
  school_id TEXT,
  school_identifier TEXT,
  branch_id TEXT,
  action TEXT NOT NULL,
  entity_type TEXT,
  entity_id TEXT,
  entity_name TEXT,
  description TEXT,
  user_id TEXT,
  user_name TEXT,
  user_role TEXT,
  changes JSONB
);

CREATE TABLE IF NOT EXISTS import_export_log (
  id TEXT PRIMARY KEY,
  created_date TIMESTAMPTZ DEFAULT NOW(),
  updated_date TIMESTAMPTZ DEFAULT NOW(),
  created_by_id TEXT,
  school_id TEXT,
  school_identifier TEXT,
  branch_id TEXT,
  branch_name TEXT,
  operation_type TEXT NOT NULL CHECK (operation_type IN ('import','export')),
  module TEXT NOT NULL CHECK (module IN ('students','staff','parents','classes','subjects','scores','payments','sessions','departments','attendance','full_backup')),
  user_name TEXT,
  user_role TEXT,
  records_total INTEGER,
  records_imported INTEGER DEFAULT 0,
  records_skipped INTEGER DEFAULT 0,
  records_exported INTEGER DEFAULT 0,
  result TEXT NOT NULL CHECK (result IN ('success','partial','failed','rejected')),
  error_summary TEXT,
  filters_applied JSONB,
  file_format TEXT CHECK (file_format IN ('csv','json')),
  operation_time TIMESTAMPTZ NOT NULL
);

CREATE TABLE IF NOT EXISTS subscription_audit_log (
  id TEXT PRIMARY KEY,
  created_date TIMESTAMPTZ DEFAULT NOW(),
  updated_date TIMESTAMPTZ DEFAULT NOW(),
  created_by_id TEXT,
  school_id TEXT NOT NULL,
  school_name TEXT,
  school_identifier TEXT,
  action TEXT NOT NULL CHECK (action IN ('school_created','plan_changed','limits_changed','subscription_updated','status_changed','feature_config_changed')),
  changes JSONB,
  previous_plan TEXT,
  new_plan TEXT,
  previous_limits JSONB,
  new_limits JSONB,
  previous_expiry TEXT,
  new_expiry TEXT,
  superadmin_name TEXT,
  superadmin_id TEXT,
  notes TEXT
);

CREATE TABLE IF NOT EXISTS login_log (
  id TEXT PRIMARY KEY,
  created_date TIMESTAMPTZ DEFAULT NOW(),
  updated_date TIMESTAMPTZ DEFAULT NOW(),
  created_by_id TEXT,
  school_id TEXT,
  branch_id TEXT,
  user_login_id TEXT NOT NULL,
  user_role TEXT NOT NULL CHECK (user_role IN ('admin','staff','student','parent','superadmin','unknown')),
  login_time TIMESTAMPTZ NOT NULL,
  logout_time TIMESTAMPTZ,
  user_agent TEXT,
  login_status TEXT NOT NULL CHECK (login_status IN ('success','failed')),
  failure_reason TEXT
);

-- ───────────────────────────────────────────────────────────────────────
-- AI LAYER TABLES
-- ───────────────────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS school_ai_config (
  id TEXT PRIMARY KEY,
  created_date TIMESTAMPTZ DEFAULT NOW(),
  updated_date TIMESTAMPTZ DEFAULT NOW(),
  created_by_id TEXT,
  school_id TEXT NOT NULL,
  school_identifier TEXT,
  school_name TEXT,
  plan TEXT DEFAULT 'none' CHECK (plan IN ('none','plan_a','plan_b')),
  ai_enabled BOOLEAN DEFAULT FALSE,
  agent_enabled BOOLEAN DEFAULT FALSE,
  agent_name TEXT,
  agent_id TEXT,
  scan_interval INTEGER DEFAULT 60,
  next_scan TIMESTAMPTZ,
  last_scan TIMESTAMPTZ,
  timezone TEXT DEFAULT 'Africa/Lagos',
  attendance_ai BOOLEAN DEFAULT TRUE,
  finance_ai BOOLEAN DEFAULT TRUE,
  result_ai BOOLEAN DEFAULT TRUE,
  library_ai BOOLEAN DEFAULT TRUE,
  behaviour_ai BOOLEAN DEFAULT TRUE,
  inventory_ai BOOLEAN DEFAULT TRUE,
  reward_ai BOOLEAN DEFAULT TRUE,
  email_enabled BOOLEAN DEFAULT TRUE,
  sms_enabled BOOLEAN DEFAULT FALSE,
  whatsapp_enabled BOOLEAN DEFAULT FALSE,
  allowed_sending_start_time TEXT DEFAULT '08:00',
  allowed_sending_end_time TEXT DEFAULT '18:00',
  retry_limit INTEGER DEFAULT 3,
  max_messages_per_batch INTEGER DEFAULT 50,
  can_read_students BOOLEAN DEFAULT TRUE,
  can_read_attendance BOOLEAN DEFAULT TRUE,
  can_read_finance BOOLEAN DEFAULT TRUE,
  can_read_results BOOLEAN DEFAULT TRUE,
  can_read_parents BOOLEAN DEFAULT TRUE,
  can_read_staff BOOLEAN DEFAULT TRUE,
  can_generate_reports BOOLEAN DEFAULT TRUE,
  can_queue_notifications BOOLEAN DEFAULT TRUE,
  can_send_email BOOLEAN DEFAULT TRUE,
  can_send_sms BOOLEAN DEFAULT FALSE,
  can_update_job_status BOOLEAN DEFAULT TRUE
);

CREATE TABLE IF NOT EXISTS school_ai_status (
  id TEXT PRIMARY KEY,
  created_date TIMESTAMPTZ DEFAULT NOW(),
  updated_date TIMESTAMPTZ DEFAULT NOW(),
  created_by_id TEXT,
  school_id TEXT NOT NULL,
  school_identifier TEXT,
  school_name TEXT,
  status TEXT DEFAULT 'offline' CHECK (status IN ('online','offline','sleeping','running','paused','disabled')),
  last_successful_scan TIMESTAMPTZ,
  last_failed_scan TIMESTAMPTZ,
  failure_reason TEXT,
  total_jobs_completed INTEGER DEFAULT 0,
  total_jobs_failed INTEGER DEFAULT 0,
  average_scan_duration NUMERIC DEFAULT 0
);

CREATE TABLE IF NOT EXISTS ai_job (
  id TEXT PRIMARY KEY,
  created_date TIMESTAMPTZ DEFAULT NOW(),
  updated_date TIMESTAMPTZ DEFAULT NOW(),
  created_by_id TEXT,
  school_id TEXT NOT NULL,
  branch_id TEXT,
  job_type TEXT NOT NULL CHECK (job_type IN ('attendance_scan','outstanding_fee_scan','result_notification','library_reminder','birthday_reminder','performance_reward','behaviour_monitoring','subscription_reminder','inventory_alert','message_generation')),
  priority INTEGER DEFAULT 5,
  status TEXT DEFAULT 'pending' CHECK (status IN ('pending','running','completed','failed','retrying','cancelled')),
  created_time TIMESTAMPTZ,
  scheduled_time TIMESTAMPTZ,
  started_time TIMESTAMPTZ,
  completed_time TIMESTAMPTZ,
  retry_count INTEGER DEFAULT 0,
  error_message TEXT,
  payload JSONB
);

CREATE TABLE IF NOT EXISTS ai_log (
  id TEXT PRIMARY KEY,
  created_date TIMESTAMPTZ DEFAULT NOW(),
  updated_date TIMESTAMPTZ DEFAULT NOW(),
  created_by_id TEXT,
  school_id TEXT NOT NULL,
  school_name TEXT,
  agent_name TEXT,
  agent_id TEXT,
  job_id TEXT,
  action TEXT NOT NULL,
  duration_ms NUMERIC,
  success BOOLEAN,
  failure_reason TEXT,
  api_calls INTEGER DEFAULT 0,
  messages_generated INTEGER DEFAULT 0,
  sms_sent INTEGER DEFAULT 0,
  emails_sent INTEGER DEFAULT 0,
  errors TEXT,
  timestamp TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS notification_job (
  id TEXT PRIMARY KEY,
  created_date TIMESTAMPTZ DEFAULT NOW(),
  updated_date TIMESTAMPTZ DEFAULT NOW(),
  created_by_id TEXT,
  school_id TEXT NOT NULL,
  branch_id TEXT,
  notification_type TEXT NOT NULL CHECK (notification_type IN ('fee_reminder','attendance_alert','result_notification','library_reminder','birthday_message','behaviour_alert','inventory_alert','subscription_reminder','general_message')),
  channel TEXT DEFAULT 'email' CHECK (channel IN ('email','sms','whatsapp')),
  recipient TEXT NOT NULL,
  recipient_name TEXT,
  recipient_role TEXT CHECK (recipient_role IN ('parent','staff','student','admin')),
  subject TEXT,
  body TEXT,
  status TEXT DEFAULT 'pending' CHECK (status IN ('pending','sending','delivered','failed','retrying')),
  priority INTEGER DEFAULT 5,
  scheduled_time TIMESTAMPTZ,
  sent_time TIMESTAMPTZ,
  retry_count INTEGER DEFAULT 0,
  error_message TEXT,
  related_job_id TEXT
);


-- ═══════════════════════════════════════════════════════════════════════
-- INDEXES (from 001_school_id_indexes.sql — included here for one-shot run)
-- ═══════════════════════════════════════════════════════════════════════

-- TIER 1 — CRITICAL
CREATE UNIQUE INDEX IF NOT EXISTS idx_school_user_login_id ON school_user (login_id);
CREATE INDEX IF NOT EXISTS idx_school_user_school_id ON school_user (school_id);
CREATE INDEX IF NOT EXISTS idx_school_user_school_role ON school_user (school_id, role);
CREATE INDEX IF NOT EXISTS idx_student_school_id ON student (school_id);
CREATE INDEX IF NOT EXISTS idx_student_school_branch ON student (school_id, branch_id);
CREATE INDEX IF NOT EXISTS idx_student_school_class ON student (school_id, class_id);
CREATE INDEX IF NOT EXISTS idx_attendance_school_id ON attendance (school_id);
CREATE INDEX IF NOT EXISTS idx_attendance_school_branch ON attendance (school_id, branch_id);
CREATE INDEX IF NOT EXISTS idx_attendance_school_student_date ON attendance (school_id, student_id, date);
CREATE INDEX IF NOT EXISTS idx_attendance_school_class_date ON attendance (school_id, class_id, date);
CREATE INDEX IF NOT EXISTS idx_score_school_id ON score (school_id);
CREATE INDEX IF NOT EXISTS idx_score_school_branch ON score (school_id, branch_id);
CREATE INDEX IF NOT EXISTS idx_score_school_student ON score (school_id, student_id);
CREATE INDEX IF NOT EXISTS idx_score_school_class_subject ON score (school_id, class_id, subject_id);

-- TIER 2 — HIGH VOLUME
CREATE INDEX IF NOT EXISTS idx_staff_member_school_id ON staff_member (school_id);
CREATE INDEX IF NOT EXISTS idx_staff_member_school_branch ON staff_member (school_id, branch_id);
CREATE INDEX IF NOT EXISTS idx_parent_school_id ON parent (school_id);
CREATE INDEX IF NOT EXISTS idx_parent_school_branch ON parent (school_id, branch_id);
CREATE INDEX IF NOT EXISTS idx_payment_school_id ON payment (school_id);
CREATE INDEX IF NOT EXISTS idx_payment_school_branch ON payment (school_id, branch_id);
CREATE INDEX IF NOT EXISTS idx_payment_school_student ON payment (school_id, student_id);
CREATE INDEX IF NOT EXISTS idx_payment_school_status ON payment (school_id, status);
CREATE INDEX IF NOT EXISTS idx_notification_job_school_id ON notification_job (school_id);
CREATE INDEX IF NOT EXISTS idx_notification_job_school_status ON notification_job (school_id, status);
CREATE INDEX IF NOT EXISTS idx_notification_job_school_branch ON notification_job (school_id, branch_id);
CREATE INDEX IF NOT EXISTS idx_staff_notification_school_id ON staff_notification (school_id);
CREATE INDEX IF NOT EXISTS idx_staff_notification_school_staff ON staff_notification (school_id, staff_user_id);
CREATE INDEX IF NOT EXISTS idx_parent_notification_school_id ON parent_notification (school_id);
CREATE INDEX IF NOT EXISTS idx_parent_notification_school_student ON parent_notification (school_id, student_id);

-- TIER 3 — STANDARD
CREATE INDEX IF NOT EXISTS idx_classes_school_id ON classes (school_id);
CREATE INDEX IF NOT EXISTS idx_subject_school_id ON subject (school_id);
CREATE INDEX IF NOT EXISTS idx_department_school_id ON department (school_id);
CREATE INDEX IF NOT EXISTS idx_branch_school_id ON branch (school_id);
CREATE INDEX IF NOT EXISTS idx_sessions_school_id ON sessions (school_id);
CREATE INDEX IF NOT EXISTS idx_school_settings_school_id ON school_settings (school_id);
CREATE INDEX IF NOT EXISTS idx_cbt_exam_school_id ON cbt_exam (school_id);
CREATE INDEX IF NOT EXISTS idx_cbt_exam_school_class ON cbt_exam (school_id, class_id);
CREATE INDEX IF NOT EXISTS idx_cbt_submission_school_id ON cbt_submission (school_id);
CREATE INDEX IF NOT EXISTS idx_cbt_submission_school_exam ON cbt_submission (school_id, exam_id);
CREATE INDEX IF NOT EXISTS idx_cbt_submission_school_student ON cbt_submission (school_id, student_id);
CREATE INDEX IF NOT EXISTS idx_library_book_school_id ON library_book (school_id);
CREATE INDEX IF NOT EXISTS idx_issued_book_school_id ON issued_book (school_id);
CREATE INDEX IF NOT EXISTS idx_issued_book_school_student ON issued_book (school_id, student_id);
CREATE INDEX IF NOT EXISTS idx_message_school_id ON message (school_id);
CREATE INDEX IF NOT EXISTS idx_zoom_link_school_id ON zoom_link (school_id);
CREATE INDEX IF NOT EXISTS idx_zoom_link_school_class ON zoom_link (school_id, class_id);
CREATE INDEX IF NOT EXISTS idx_e_scheme_school_id ON e_scheme (school_id);
CREATE INDEX IF NOT EXISTS idx_e_note_school_id ON e_note (school_id);
CREATE INDEX IF NOT EXISTS idx_q_box_school_id ON q_box (school_id);
CREATE INDEX IF NOT EXISTS idx_inventory_school_id ON inventory (school_id);
CREATE INDEX IF NOT EXISTS idx_coach_chat_school_id ON coach_chat (school_id);
CREATE INDEX IF NOT EXISTS idx_coach_chat_school_student ON coach_chat (school_id, student_id);

-- TIER 4 — REWARDS
CREATE INDEX IF NOT EXISTS idx_reward_config_school_id ON reward_config (school_id);
CREATE INDEX IF NOT EXISTS idx_performance_activity_school_id ON performance_activity (school_id);
CREATE INDEX IF NOT EXISTS idx_performance_activity_school_staff ON performance_activity (school_id, staff_user_id);
CREATE INDEX IF NOT EXISTS idx_performance_activity_school_staff_month ON performance_activity (school_id, staff_user_id, month_key);
CREATE INDEX IF NOT EXISTS idx_point_log_school_id ON point_log (school_id);
CREATE INDEX IF NOT EXISTS idx_point_log_school_staff ON point_log (school_id, staff_user_id);
CREATE INDEX IF NOT EXISTS idx_point_log_school_staff_month ON point_log (school_id, staff_user_id, month_key);
CREATE INDEX IF NOT EXISTS idx_bonus_request_school_id ON bonus_request (school_id);
CREATE INDEX IF NOT EXISTS idx_bonus_request_school_staff ON bonus_request (school_id, staff_user_id);
CREATE INDEX IF NOT EXISTS idx_bonus_request_school_status ON bonus_request (school_id, status);
CREATE INDEX IF NOT EXISTS idx_teacher_bank_detail_school_id ON teacher_bank_detail (school_id);
CREATE INDEX IF NOT EXISTS idx_teacher_bank_detail_school_staff ON teacher_bank_detail (school_id, staff_user_id);
CREATE INDEX IF NOT EXISTS idx_payment_history_school_id ON payment_history (school_id);
CREATE INDEX IF NOT EXISTS idx_payment_history_school_staff ON payment_history (school_id, staff_user_id);

-- TIER 5 — DUTY ROSTER
CREATE INDEX IF NOT EXISTS idx_duty_roster_school_id ON duty_roster (school_id);
CREATE INDEX IF NOT EXISTS idx_duty_roster_school_branch ON duty_roster (school_id, branch_id);
CREATE INDEX IF NOT EXISTS idx_duty_roster_school_date ON duty_roster (school_id, duty_date);

-- TIER 6 — AUDIT & LOGGING
CREATE INDEX IF NOT EXISTS idx_admin_action_log_school_id ON admin_action_log (school_id);
CREATE INDEX IF NOT EXISTS idx_admin_action_log_school_admin ON admin_action_log (school_id, admin_user_id);
CREATE INDEX IF NOT EXISTS idx_system_audit_log_school_id ON system_audit_log (school_id);
CREATE INDEX IF NOT EXISTS idx_system_audit_log_school_branch ON system_audit_log (school_id, branch_id);
CREATE INDEX IF NOT EXISTS idx_system_log_school_id ON system_log (school_id);
CREATE INDEX IF NOT EXISTS idx_import_export_log_school_id ON import_export_log (school_id);
CREATE INDEX IF NOT EXISTS idx_import_export_log_school_branch ON import_export_log (school_id, branch_id);
CREATE INDEX IF NOT EXISTS idx_subscription_audit_log_school_id ON subscription_audit_log (school_id);
CREATE INDEX IF NOT EXISTS idx_login_log_school_id ON login_log (school_id);
CREATE INDEX IF NOT EXISTS idx_login_log_school_branch ON login_log (school_id, branch_id);
CREATE INDEX IF NOT EXISTS idx_login_log_login_id ON login_log (user_login_id);

-- TIER 7 — AI LAYER
CREATE INDEX IF NOT EXISTS idx_school_ai_config_school_id ON school_ai_config (school_id);
CREATE INDEX IF NOT EXISTS idx_school_ai_status_school_id ON school_ai_status (school_id);
CREATE INDEX IF NOT EXISTS idx_ai_job_school_id ON ai_job (school_id);
CREATE INDEX IF NOT EXISTS idx_ai_job_school_branch ON ai_job (school_id, branch_id);
CREATE INDEX IF NOT EXISTS idx_ai_job_school_status ON ai_job (school_id, status);
CREATE INDEX IF NOT EXISTS idx_ai_log_school_id ON ai_log (school_id);
CREATE INDEX IF NOT EXISTS idx_ai_log_school_timestamp ON ai_log (school_id, timestamp DESC);
CREATE INDEX IF NOT EXISTS idx_card_template_school_id ON card_template (school_id);


-- ═══════════════════════════════════════════════════════════════════════
-- VERIFICATION
-- ═══════════════════════════════════════════════════════════════════════
-- SELECT tablename, COUNT(*) AS index_count
-- FROM pg_indexes
-- WHERE schemaname = 'public'
-- GROUP BY tablename
-- ORDER BY tablename;