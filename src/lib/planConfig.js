// ─────────────────────────────────────────────────────────────────────────
// Central plan configuration shared across the app.
//
// Plans control which FEATURES are available.  Numeric limits (max students,
// max staff, max parents, max branches) are NOT hardcoded here — they are
// individually configured per school by the Platform Super Admin and
// stored on the school's admin SchoolUser record.
//
// See useSubscriptionLimits hook + subscriptionLimits lib for limit
// enforcement.
// ─────────────────────────────────────────────────────────────────────────

export const PLAN_LABELS = {
  none: 'No Plan',
  plan_a: 'Plan A',
  plan_b: 'Plan B',
};

// Features NOT available under Plan A.  Plan B and "No Plan" get everything.
export const PLAN_A_DISABLED = [
  'inventory',
  'ai_coach',
  'finance_sheet',
  'zoom',
  'rewards',
  'bonus_management',
  'payment_history',
];

// True when a feature is available for the school's current plan.
export function isFeatureAvailable(settings, feature) {
  const plan = settings?.plan || 'none';
  if (plan !== 'plan_a') return true; // none & plan_b unlock everything
  return !PLAN_A_DISABLED.includes(feature);
}

// True when the selected plan's duration has elapsed.
export function isPlanExpired(settings) {
  if (!settings || !settings.plan || settings.plan === 'none') return false;
  if (!settings.plan_expires_at) return false;
  return new Date() >= new Date(settings.plan_expires_at);
}

// Returns an ISO datetime string for when the plan expires, or null.
// Only used as a fallback when plan_expires_at is not explicitly set.
export function computePlanExpiry(plan, startDateStr) {
  if (!plan || plan === 'none' || !startDateStr) return null;
  const d = new Date(startDateStr);
  if (Number.isNaN(d.getTime())) return null;
  // Plan A = 4 months, Plan B = 12 months (fallback only — actual
  // expiry is set explicitly by the Super Admin via subscription_expiry_date)
  const months = plan === 'plan_a' ? 4 : plan === 'plan_b' ? 12 : null;
  if (!months) return null;
  d.setMonth(d.getMonth() + months);
  return d.toISOString();
}