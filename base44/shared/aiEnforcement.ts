// ── AI Platform: Plan Enforcement & Security Rules ──────────────────
// Shared across all AI-related backend functions to guarantee consistent
// plan enforcement, tenant isolation, and forbidden-action guardrails.
// No AI agent or function can bypass these rules.

// All valid AI job types — jobs outside this list are rejected.
export const AI_JOB_TYPES = [
  'attendance_scan',
  'outstanding_fee_scan',
  'result_notification',
  'library_reminder',
  'birthday_reminder',
  'performance_reward',
  'behaviour_monitoring',
  'subscription_reminder',
  'inventory_alert',
  'message_generation',
];

// AI is ONLY available on Plan B. Plan A and ungraded schools are blocked.
export function isAIPlanEligible(plan) {
  return plan === 'plan_b';
}

// Actions the AI is NEVER allowed to perform, regardless of permissions.
// These are hard-coded guardrails — no configuration can override them.
export const AI_FORBIDDEN_ACTIONS = new Set([
  'delete_school',
  'delete_student',
  'delete_staff',
  'delete_parent',
  'delete_result',
  'modify_system_settings',
  'modify_subscription_plan',
  'modify_other_schools',
  'cross_school_access',
]);

export function isActionForbidden(action) {
  return AI_FORBIDDEN_ACTIONS.has(action);
}

// Check if the current time falls within the school's allowed sending window.
// Times are HH:mm strings in 24h format. Returns true if within window
// (or if no window is configured — defaults to allowing).
export function isWithinSendingWindow(startTime, endTime) {
  if (!startTime || !endTime) return true;
  const now = new Date();
  const currentMin = now.getHours() * 60 + now.getMinutes();
  const [sH, sM] = startTime.split(':').map(Number);
  const [eH, eM] = endTime.split(':').map(Number);
  const startMin = sH * 60 + sM;
  const endMin = eH * 60 + eM;
  if (startMin <= endMin) {
    return currentMin >= startMin && currentMin < endMin;
  }
  // Overnight window (e.g. 22:00–06:00)
  return currentMin >= startMin || currentMin < endMin;
}

// AI permission keys — these map to SchoolAIConfig boolean fields.
export const AI_PERMISSION_KEYS = [
  'can_read_students',
  'can_read_attendance',
  'can_read_finance',
  'can_read_results',
  'can_read_parents',
  'can_read_staff',
  'can_generate_reports',
  'can_queue_notifications',
  'can_send_email',
  'can_send_sms',
  'can_update_job_status',
];

// Map AI module flags → job types for force_scan
export const MODULE_TO_JOB_TYPE = {
  attendance_ai: 'attendance_scan',
  finance_ai: 'outstanding_fee_scan',
  result_ai: 'result_notification',
  library_ai: 'library_reminder',
  behaviour_ai: 'behaviour_monitoring',
  inventory_ai: 'inventory_alert',
  reward_ai: 'performance_reward',
};