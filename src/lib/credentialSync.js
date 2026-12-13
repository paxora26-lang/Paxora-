// ─────────────────────────────────────────────────────────────────────────
// CREDENTIAL SYNC & SUPABASE HELPERS
//
// Authentication verification now runs exclusively server-side through
// /api/auth/* and Supabase Auth (auth.users). Browser code no longer reads
// login_credential or compares password hashes client-side.
// ─────────────────────────────────────────────────────────────────────────

import bcrypt from 'bcryptjs';
import { SUPABASE_URL } from '@/lib/supabaseClientConfig';
import { getAuthHeaders } from '@/lib/supabaseClient';
import { supabaseRead } from '@/lib/supabaseClientRead';
import { supabaseCreate, supabaseUpdate } from '@/lib/supabaseClientWrite';

function fetchWithTimeout(url, options, ms = 5000) {
  return Promise.race([
    fetch(url, options),
    new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), ms)),
  ]);
}

/**
 * Checks whether a school record still exists in Supabase (authenticated session).
 * Returns true if the read is unauthorized or offline so valid sessions are not
 * falsely cleared due to temporary network errors.
 */
export async function schoolExistsInSupabase(schoolId) {
  if (!schoolId) return false;
  try {
    const url = `${SUPABASE_URL}/rest/v1/school?id=eq.${encodeURIComponent(schoolId)}&select=id&limit=1`;
    const headers = await getAuthHeaders();
    const resp = await fetchWithTimeout(url, { headers });
    if (!resp.ok) return true;
    const data = await resp.json();
    return Array.isArray(data) && data.length > 0;
  } catch {
    return true;
  }
}

export async function hashPasswordClient(password) {
  const salt = await bcrypt.genSalt(10);
  return bcrypt.hash(password, salt);
}

/**
 * Client-side password verification has been retired for security.
 */
export async function verifyPasswordClient() {
  return false;
}

/**
 * Synchronizes LoginIndex / LoginCredential metadata when an authenticated admin
 * creates or updates accounts through legacy client workflows.
 */
export async function syncCredential({
  login_id,
  password_hash,
  school_id,
  role,
  account_status,
  full_name,
  staff_role = null,
  branch_id = null,
  has_branches = false,
}) {
  if (!login_id || !password_hash) return;
  const normalizedId = String(login_id).toLowerCase().trim();

  try {
    const existing = await supabaseRead('LoginCredential', { filter: { login_id: normalizedId }, limit: 1 });
    const rec = Array.isArray(existing) && existing.length > 0 ? existing[0] : null;
    if (rec) {
      const updates = { password_hash };
      if (school_id) updates.school_id = school_id;
      if (role) updates.role = role;
      if (account_status) updates.account_status = account_status;
      await supabaseUpdate('LoginCredential', rec.id, updates);
    } else {
      await supabaseCreate('LoginCredential', {
        login_id: normalizedId,
        password_hash,
        school_id: school_id || '',
        role: role || 'user',
        account_status: account_status || 'active',
      }, {});
    }
  } catch (err) {
    console.warn('[credentialSync] Failed to sync credential:', err?.message);
  }

  try {
    const existingIndex = await supabaseRead('LoginIndex', { filter: { login_id: normalizedId }, limit: 1 });
    const idxRec = Array.isArray(existingIndex) && existingIndex.length > 0 ? existingIndex[0] : null;
    if (idxRec) {
      const indexUpdates = {};
      if (school_id) indexUpdates.school_id = school_id;
      if (role) indexUpdates.role = role;
      if (account_status) indexUpdates.account_status = account_status;
      if (full_name !== undefined) indexUpdates.full_name = full_name;
      if (staff_role !== undefined) indexUpdates.staff_role = staff_role;
      if (branch_id !== undefined) indexUpdates.branch_id = branch_id;
      if (has_branches !== undefined) indexUpdates.has_branches = has_branches;
      await supabaseUpdate('LoginIndex', idxRec.id, indexUpdates);
    } else {
      await supabaseCreate('LoginIndex', {
        login_id: normalizedId,
        school_id: school_id || '',
        role: role || 'user',
        account_status: account_status || 'active',
        full_name: full_name || null,
        staff_role: staff_role || null,
        branch_id: branch_id || null,
        has_branches: has_branches || false,
      }, {});
    }
  } catch (err) {
    console.warn('[credentialSync] Failed to sync index:', err?.message);
  }
}

/**
 * Legacy client-side login removed in favor of server-side /api/auth/login.
 */
export async function clientSideLogin() {
  return {
    user: null,
    error: 'Client-side credential verification is disabled. Authentication uses /api/auth/login.',
  };
}