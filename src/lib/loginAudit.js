import { base44 } from '@/api/base44Client';

/**
 * Audit logging for login activity.
 * Records user, school, branch, role, timestamps, device info and status.
 * At login time there is no localStorage session yet, so the data proxy
 * passes through without school_id injection — we pass school_id explicitly.
 */

export async function logLoginAttempt({ loginId, role, schoolId, branchId, status, reason = '', userAgent = '' }) {
  try {
    await base44.entities.LoginLog.create({
      user_login_id: loginId || '',
      user_role: role || 'unknown',
      school_id: schoolId || null,
      branch_id: branchId || null,
      login_time: new Date().toISOString(),
      user_agent: userAgent || (typeof navigator !== 'undefined' ? navigator.userAgent : ''),
      login_status: status,
      failure_reason: reason || '',
    });
  } catch (e) {
    // Never block login on audit failure
    console.error('Failed to write login audit log:', e?.message || e);
  }
}

export async function logLogout({ loginId, role, schoolId, branchId }) {
  try {
    // Find the most recent successful login for this user in this school
    // and stamp the logout time.
    const logs = await base44.entities.LoginLog.filter(
      { user_login_id: loginId, login_status: 'success' },
      '-login_time',
      1
    );
    if (logs?.[0]?.id) {
      await base44.entities.LoginLog.update(logs[0].id, {
        logout_time: new Date().toISOString(),
      });
    }
  } catch (e) {
    console.error('Failed to write logout audit log:', e?.message || e);
  }
}