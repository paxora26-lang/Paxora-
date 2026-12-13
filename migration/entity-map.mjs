 
// ─────────────────────────────────────────────────────────────────────────
// ID-MAPPING METADATA — Base44 → Supabase reconciliation
//
// `key`      : columns that identify the SAME real-world record in BOTH
//              databases (used to pair a Base44 row with its Supabase twin).
// `fk`       : scalar columns that hold another entity's id → remapped to the
//              Supabase id before insert, so references stay valid.
// `fkArrays` : array columns holding lists of another entity's ids.
// `mode`     : 'merge' (default) or 'skip'.
//
// ORDER MATTERS. A row's foreign-key targets must be listed before the row,
// so their id maps exist when it is processed.
//
// These keys are sensible defaults — review them per entity before an --apply.
// ─────────────────────────────────────────────────────────────────────────

export const ENTITIES = [
  // ── Identity / top-level ────────────────────────────────────────────────
  { entity: 'School',         table: 'school',          key: ['school_identifier'], fk: {} },
  { entity: 'SchoolUser',     table: 'school_user',     key: ['login_id'],          fk: { school_id: 'School' } },
  { entity: 'SchoolSettings', table: 'school_settings', key: ['school_id'],         fk: { school_id: 'School' } },
  { entity: 'Branch',         table: 'branch',          key: ['school_id', 'branch_identifier'], fk: { school_id: 'School' } },
  { entity: 'Department',     table: 'department',      key: ['school_id', 'name'], fk: { school_id: 'School' } },
  { entity: 'StaffMember',    table: 'staff_member',    key: ['school_id', 'email'], fk: { school_id: 'School', user_id: 'SchoolUser', department_id: 'Department', branch_id: 'Branch' } },
  { entity: 'Class',          table: 'classes',         key: ['school_id', 'name', 'branch_id'], fk: { school_id: 'School', branch_id: 'Branch', class_teacher_id: 'StaffMember' } },
  { entity: 'Subject',        table: 'subject',         key: ['school_id', 'name', 'section'], fk: { school_id: 'School', department_id: 'Department' } },
  { entity: 'Session',        table: 'sessions',        key: ['school_id', 'name'], fk: { school_id: 'School' } },
  { entity: 'Student',        table: 'student',         key: ['school_id', 'admission_number'], fk: { school_id: 'School', user_id: 'SchoolUser', class_id: 'Class', branch_id: 'Branch', department_id: 'Department' } },
  { entity: 'Parent',         table: 'parent',          key: ['school_id', 'email'], fk: { school_id: 'School', user_id: 'SchoolUser', branch_id: 'Branch' }, fkArrays: { student_ids: 'Student' } },

  // ── Dependent records ───────────────────────────────────────────────────
  { entity: 'Attendance',     table: 'attendance',      key: ['school_id', 'student_id', 'date'], fk: { school_id: 'School', student_id: 'Student', class_id: 'Class', branch_id: 'Branch' } },
  { entity: 'Score',          table: 'score',           key: ['school_id', 'student_id', 'subject_id', 'session', 'term'], fk: { school_id: 'School', student_id: 'Student', subject_id: 'Subject', class_id: 'Class', branch_id: 'Branch' } },
  { entity: 'Payment',        table: 'payment',         key: ['school_id', 'student_id', 'invoice_number'], fk: { school_id: 'School', student_id: 'Student', branch_id: 'Branch' } },
  { entity: 'Message',        table: 'message',         key: ['school_id', 'title', 'sent_by'], fk: { school_id: 'School' } },
  { entity: 'PointLog',       table: 'point_log',       key: ['school_id', 'staff_user_id', 'month_key', 'points', 'reason'], fk: { school_id: 'School', staff_user_id: 'SchoolUser' } },
  { entity: 'PaymentHistory', table: 'payment_history', key: ['school_id', 'staff_user_id', 'month_key', 'bonus_amount'], fk: { school_id: 'School', staff_user_id: 'SchoolUser' } },
  { entity: 'CbtExam',        table: 'cbt_exam',        key: ['school_id', 'title', 'class_id', 'term'], fk: { school_id: 'School', class_id: 'Class' } },
  { entity: 'CbtSubmission',  table: 'cbt_submission',  key: ['school_id', 'exam_id', 'student_id'], fk: { school_id: 'School', exam_id: 'CbtExam', student_id: 'Student' } },

  // ── Library / resources ─────────────────────────────────────────────────
  { entity: 'LibraryBook',    table: 'library_book',    key: ['school_id', 'title', 'author'], fk: { school_id: 'School' } },
  { entity: 'IssuedBook',     table: 'issued_book',     key: ['school_id', 'book_id', 'student_id', 'issued_date'], fk: { school_id: 'School', book_id: 'LibraryBook', student_id: 'Student' } },
  { entity: 'Inventory',      table: 'inventory',       key: ['school_id', 'item_name', 'date'], fk: { school_id: 'School' } },
  { entity: 'ZoomLink',       table: 'zoom_link',       key: ['school_id', 'title', 'scheduled_date', 'class_id'], fk: { school_id: 'School', class_id: 'Class', branch_id: 'Branch' } },
  { entity: 'DutyRoster',     table: 'duty_roster',     key: ['school_id', 'staff_id', 'duty_date', 'duty_type'], fk: { school_id: 'School', staff_id: 'StaffMember', department_id: 'Department', branch_id: 'Branch' } },
  { entity: 'QBox',           table: 'q_box',           key: ['school_id', 'title', 'subject'], fk: { school_id: 'School', class_id: 'Class' } },
  { entity: 'ENote',          table: 'e_note',          key: ['school_id', 'title', 'subject'], fk: { school_id: 'School', class_id: 'Class' } },
  { entity: 'EScheme',        table: 'e_scheme',        key: ['school_id', 'title', 'subject'], fk: { school_id: 'School', class_id: 'Class' } },
  { entity: 'CoachChat',      table: 'coach_chat',      key: ['school_id', 'student_id'], fk: { school_id: 'School', student_id: 'Student' } },

  // ── Notifications / rewards ─────────────────────────────────────────────
  { entity: 'StaffNotification',  table: 'staff_notification',  key: ['school_id', 'staff_user_id', 'title'], fk: { school_id: 'School', staff_user_id: 'SchoolUser' } },
  { entity: 'ParentNotification', table: 'parent_notification', key: ['school_id', 'student_id', 'event_type', 'event_date'], fk: { school_id: 'School', student_id: 'Student', parent_id: 'Parent' } },
  { entity: 'RewardConfig',       table: 'reward_config',       key: ['school_id'], fk: { school_id: 'School' } },
  { entity: 'PerformanceActivity', table: 'performance_activity', key: ['school_id', 'staff_user_id', 'task_type', 'task_date'], fk: { school_id: 'School', staff_user_id: 'SchoolUser' } },
  { entity: 'TeacherBankDetail',  table: 'teacher_bank_detail', key: ['school_id', 'staff_user_id'], fk: { school_id: 'School', staff_user_id: 'SchoolUser' } },
  { entity: 'BonusRequest',       table: 'bonus_request',       key: ['school_id', 'staff_user_id', 'month_key'], fk: { school_id: 'School', staff_user_id: 'SchoolUser' } },
  { entity: 'CardTemplate',       table: 'card_template',       key: ['school_id', 'name', 'type'], fk: { school_id: 'School' } },

  // ── AI layer ────────────────────────────────────────────────────────────
  { entity: 'SchoolAIConfig', table: 'school_ai_config', key: ['school_id'], fk: { school_id: 'School' } },
  { entity: 'SchoolAIStatus', table: 'school_ai_status', key: ['school_id'], fk: { school_id: 'School' } },

  // ── Transient / log data — NOT merged by default ────────────────────────
  // Merging a live job queue can cause duplicate sends. Flip mode to 'merge'
  // only after reviewing the consequences.
  { entity: 'NotificationJob', table: 'notification_job', key: ['school_id', 'recipient', 'notification_type', 'subject'], fk: { school_id: 'School', branch_id: 'Branch' }, mode: 'skip' },
  { entity: 'AIJob',   table: 'ai_job',   key: ['id'], fk: {}, mode: 'skip' },
  { entity: 'AILog',   table: 'ai_log',   key: ['id'], fk: {}, mode: 'skip' },
  { entity: 'SystemLog', table: 'system_log', key: ['id'], fk: {}, mode: 'skip' },
  { entity: 'LoginLog',  table: 'login_log',  key: ['id'], fk: {}, mode: 'skip' },
];