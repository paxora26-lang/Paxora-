// ─────────────────────────────────────────────────────────────────────────
// LOGIN RECORD CLEANUP — direct Supabase delete by login_id
//
// After deleting a student / staff / parent, their LoginCredential and
// LoginIndex records must also be deleted so the login_id (admission
// number / email) can be reused.
//
// Why direct Supabase?  LoginCredential and LoginIndex are in
// NON_SCHOOL_SCOPED_ENTITIES, so the data proxy does Base44-only reads
// for filter operations.  If the records exist only in Supabase (which
// happens when Base44 backup writes fail silently), the data proxy
// finds nothing and the old login_id survives — blocking re-creation
// with the same admission number / email.
// ─────────────────────────────────────────────────────────────────────────

import { SUPABASE_URL, SUPABASE_ANON_KEY } from '@/lib/supabaseClientConfig';

const HEADERS = {
  apikey: SUPABASE_ANON_KEY,
  Authorization: `Bearer ${SUPABASE_ANON_KEY}`,
};

function fetchWithTimeout(url, options, ms = 8000) {
  return Promise.race([
    fetch(url, options),
    new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), ms)),
  ]);
}

/**
 * Delete all LoginCredential + LoginIndex records for a given login_id
 * from Supabase.  Called after deleting a student/staff/parent.
 */
export async function deleteLoginRecords(loginId) {
  if (!loginId) return;
  const normalized = String(loginId).toLowerCase().trim();
  if (!normalized) return;

  try {
    await fetchWithTimeout(
      `${SUPABASE_URL}/rest/v1/login_credential?login_id=eq.${encodeURIComponent(normalized)}`,
      { method: 'DELETE', headers: HEADERS }
    );
    await fetchWithTimeout(
      `${SUPABASE_URL}/rest/v1/login_index?login_id=eq.${encodeURIComponent(normalized)}`,
      { method: 'DELETE', headers: HEADERS }
    );
  } catch (err) {
    console.warn('[loginRecordCleanup] Supabase delete failed:', err?.message);
  }
}

/**
 * Delete LoginCredential + LoginIndex records for many login_ids in one
 * batched Supabase call each (PostgREST `in` filter).  Used by bulk delete.
 */
export async function deleteLoginRecordsBatch(loginIds) {
  const ids = (loginIds || [])
    .map(id => String(id || '').toLowerCase().trim())
    .filter(Boolean);
  if (ids.length === 0) return;
  // PostgREST `in` filter: ?login_id=in.val1,val2,val3
  const inFilter = ids.map(encodeURIComponent).join(',');
  try {
    await fetchWithTimeout(
      `${SUPABASE_URL}/rest/v1/login_credential?login_id=in.${inFilter}`,
      { method: 'DELETE', headers: HEADERS }
    );
    await fetchWithTimeout(
      `${SUPABASE_URL}/rest/v1/login_index?login_id=in.${inFilter}`,
      { method: 'DELETE', headers: HEADERS }
    );
  } catch (err) {
    console.warn('[loginRecordCleanup] Batch Supabase delete failed:', err?.message);
  }
}