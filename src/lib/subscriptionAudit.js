import { superAdmin } from '@/lib/superAdminClient';

/**
 * Logs a subscription-related change to the SubscriptionAuditLog entity.
 *
 * Called by the Super Admin portal whenever a school's plan, limits,
 * subscription dates, or status are modified.
 *
 * @param {object} params
 * @param {string} params.schoolId     — School.id
 * @param {string} params.schoolName   — school_name at time of action
 * @param {string} params.schoolIdentifier — school_identifier
 * @param {string} params.action       — one of: school_created, plan_changed, limits_changed, subscription_updated, status_changed
 * @param {array}  [params.changes] - [{field, old_value, new_value}, ...]
 * @param {string} [params.previousPlan]
 * @param {string} [params.newPlan]
 * @param {object} [params.previousLimits] - {max_students, max_staff, max_parents, max_branches}
 * @param {object} [params.newLimits]
 * @param {string} [params.previousExpiry]
 * @param {string} [params.newExpiry]
 * @param {string} [params.notes]
 */
export async function logSubscriptionChange({
  schoolId,
  schoolName,
  schoolIdentifier,
  action,
  changes = [],
  previousPlan,
  newPlan,
  previousLimits,
  newLimits,
  previousExpiry,
  newExpiry,
  notes,
}) {
  try {
    // Get the current platform user for attribution
    let superadminName = 'Super Admin';
    let superadminId = '';
    try {
      const raw = localStorage.getItem('platform_admin_session');
      if (raw) {
        const session = JSON.parse(raw);
        if (session?.full_name) superadminName = session.full_name;
        if (session?.id) superadminId = session.id;
      }
    } catch { /* non-blocking */ }

    await superAdmin.entities.SubscriptionAuditLog.create({
      school_id: schoolId,
      school_name: schoolName,
      school_identifier: schoolIdentifier,
      action,
      changes,
      previous_plan: previousPlan || null,
      new_plan: newPlan || null,
      previous_limits: previousLimits || null,
      new_limits: newLimits || null,
      previous_expiry: previousExpiry || null,
      new_expiry: newExpiry || null,
      superadmin_name: superadminName,
      superadmin_id: superadminId,
      notes: notes || null,
    });
  } catch (err) {
    // Audit logging should never block the actual operation
    console.warn('Failed to log subscription change:', err?.message);
  }
}

/**
 * Computes the field-level changes between an old and new form object.
 * Returns an array of {field, old_value, new_value} for fields that differ.
 */
export function computeChanges(oldObj, newObj, fields) {
  const changes = [];
  for (const field of fields) {
    const oldVal = oldObj?.[field] ?? null;
    const newVal = newObj?.[field] ?? null;
    if (String(oldVal) !== String(newVal)) {
      changes.push({ field, old_value: oldVal, new_value: newVal });
    }
  }
  return changes;
}