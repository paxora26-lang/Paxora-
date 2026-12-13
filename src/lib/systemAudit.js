// ─────────────────────────────────────────────────────────────────────────
// System audit logging — records important actions for compliance & tracing.
//
// Creates SystemAuditLog entries with user, school, branch, and action context.
// ─────────────────────────────────────────────────────────────────────────

import { base44 } from '@/api/base44Client';

/**
 * Log a system action to the audit trail.
 *
 * @param {Object} params
 * @param {string} params.action - One of SystemAuditLog.action enum values
 * @param {string} [params.entityType] - Entity type affected (Student, StaffMember, etc.)
 * @param {string} [params.entityId] - ID of affected entity
 * @param {string} [params.entityName] - Display name of affected entity
 * @param {string} [params.description] - Human-readable description
 * @param {Object} [params.user] - Current user from useSchoolAuth
 * @param {Object} [params.changes] - Before/after changes
 * @param {string} [params.schoolIdentifier] - School identifier
 */
export async function logSystemAction({
  action,
  entityType,
  entityId,
  entityName,
  description,
  user,
  changes,
  schoolIdentifier,
}) {
  if (!action) return;
  try {
    await base44.entities.SystemAuditLog.create({
      action,
      entity_type: entityType || null,
      entity_id: entityId || null,
      entity_name: entityName || null,
      description: description || null,
      user_id: user?.id || null,
      user_name: user?.full_name || null,
      user_role: user?.role || null,
      school_id: user?.school_id || null,
      school_identifier: schoolIdentifier || null,
      branch_id: user?.branch_id || null,
      changes: changes || undefined,
    });
  } catch (err) {
    // Audit logging should never break the user flow
    console.warn('[systemAudit] Failed to log action:', action, err?.message);
  }
}

// ── Convenience helpers for common actions ────────────────────────────────
export function logStudentCreated(user, student, schoolIdentifier) {
  return logSystemAction({
    action: 'student_created',
    entityType: 'Student',
    entityId: student?.id,
    entityName: student?.full_name,
    description: `Student "${student?.full_name}" created`,
    user, schoolIdentifier,
  });
}

export function logStudentUpdated(user, student, changes, schoolIdentifier) {
  return logSystemAction({
    action: 'student_updated',
    entityType: 'Student',
    entityId: student?.id,
    entityName: student?.full_name,
    description: `Student "${student?.full_name}" updated`,
    user, changes, schoolIdentifier,
  });
}

export function logStudentDeleted(user, student, schoolIdentifier) {
  return logSystemAction({
    action: 'student_deleted',
    entityType: 'Student',
    entityId: student?.id,
    entityName: student?.full_name,
    description: `Student "${student?.full_name}" deleted`,
    user, schoolIdentifier,
  });
}

export function logStaffCreated(user, staff, schoolIdentifier) {
  return logSystemAction({
    action: 'staff_created',
    entityType: 'StaffMember',
    entityId: staff?.id,
    entityName: staff?.full_name,
    description: `Staff "${staff?.full_name}" created`,
    user, schoolIdentifier,
  });
}

export function logStaffUpdated(user, staff, changes, schoolIdentifier) {
  return logSystemAction({
    action: 'staff_updated',
    entityType: 'StaffMember',
    entityId: staff?.id,
    entityName: staff?.full_name,
    description: `Staff "${staff?.full_name}" updated`,
    user, changes, schoolIdentifier,
  });
}

export function logStaffDeleted(user, staff, schoolIdentifier) {
  return logSystemAction({
    action: 'staff_deleted',
    entityType: 'StaffMember',
    entityId: staff?.id,
    entityName: staff?.full_name,
    description: `Staff "${staff?.full_name}" deleted`,
    user, schoolIdentifier,
  });
}

export function logUserCreated(user, newUserInfo, schoolIdentifier) {
  return logSystemAction({
    action: 'user_created',
    entityType: 'SchoolUser',
    entityId: newUserInfo?.id,
    entityName: newUserInfo?.full_name,
    description: `User "${newUserInfo?.full_name}" (${newUserInfo?.role}) created`,
    user, schoolIdentifier,
  });
}

export function logPasswordReset(user, targetUser, schoolIdentifier) {
  return logSystemAction({
    action: 'password_reset',
    entityType: 'SchoolUser',
    entityId: targetUser?.id,
    entityName: targetUser?.full_name,
    description: `Password reset for "${targetUser?.full_name}"`,
    user, schoolIdentifier,
  });
}

export function logRoleChanged(user, targetUser, oldRole, newRole, schoolIdentifier) {
  return logSystemAction({
    action: 'role_changed',
    entityType: 'SchoolUser',
    entityId: targetUser?.id,
    entityName: targetUser?.full_name,
    description: `Role changed for "${targetUser?.full_name}": ${oldRole} → ${newRole}`,
    user, changes: { old: oldRole, new: newRole }, schoolIdentifier,
  });
}

export function logAccountStatusChanged(user, targetUser, oldStatus, newStatus, schoolIdentifier) {
  return logSystemAction({
    action: newStatus === 'active' ? 'account_activated'
      : newStatus === 'suspended' ? 'account_suspended'
      : newStatus === 'disabled' ? 'account_disabled'
      : 'account_status_changed',
    entityType: 'SchoolUser',
    entityId: targetUser?.id,
    entityName: targetUser?.full_name,
    description: `Account "${targetUser?.full_name}" status: ${oldStatus} → ${newStatus}`,
    user, changes: { old: oldStatus, new: newStatus }, schoolIdentifier,
  });
}

export function logResultPublished(user, context, schoolIdentifier) {
  return logSystemAction({
    action: 'result_published',
    description: `Results published: ${context || ''}`,
    user, schoolIdentifier,
  });
}

export function logAttendanceModified(user, context, schoolIdentifier) {
  return logSystemAction({
    action: 'attendance_modified',
    description: `Attendance modified: ${context || ''}`,
    user, schoolIdentifier,
  });
}

export function logSettingsChanged(user, settingKey, changes, schoolIdentifier) {
  return logSystemAction({
    action: 'settings_changed',
    description: `School setting "${settingKey}" changed`,
    user, changes, schoolIdentifier,
  });
}

export function logStudentGraduated(user, student, session, schoolIdentifier) {
  return logSystemAction({
    action: 'student_graduated',
    entityType: 'Student',
    entityId: student?.id,
    entityName: student?.full_name,
    description: `Student "${student?.full_name}" marked as Graduated${session ? ` (${session})` : ''}`,
    user, schoolIdentifier,
  });
}

export function logStudentsBulkGraduated(user, count, session, schoolIdentifier) {
  return logSystemAction({
    action: 'students_bulk_graduated',
    entityType: 'Student',
    description: `${count} student(s) marked as Graduated${session ? ` (${session})` : ''}`,
    user, changes: { count, session }, schoolIdentifier,
  });
}

export function logStudentArchived(user, student, schoolIdentifier) {
  return logSystemAction({
    action: 'student_archived',
    entityType: 'Student',
    entityId: student?.id,
    entityName: student?.full_name,
    description: `Student "${student?.full_name}" archived`,
    user, schoolIdentifier,
  });
}

export function logStudentsBulkDeleted(user, count, schoolIdentifier) {
  return logSystemAction({
    action: 'students_bulk_deleted',
    entityType: 'Student',
    description: `${count} student(s) permanently deleted`,
    user, changes: { count }, schoolIdentifier,
  });
}

export function logBrandingChanged(user, asset, action, schoolIdentifier) {
  return logSystemAction({
    action: asset === 'signature' ? `school_signature_${action}` : `school_stamp_${action}`,
    description: `School ${asset} ${action}`,
    user, schoolIdentifier,
  });
}