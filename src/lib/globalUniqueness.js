import { SUPABASE_URL } from '@/lib/supabaseClientConfig';
import { getAuthHeaders } from '@/lib/supabaseClient';
import { apiFetch } from '@/lib/apiClient';

function fetchWithTimeout(url, options, ms = 5000) {
  return Promise.race([
    fetch(url, options),
    new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), ms)),
  ]);
}

/**
 * Checks whether a login_id is globally unique across ALL schools.
 * Prefers server-side /api/auth/check-uniqueness (works under strict RLS).
 */
export async function isLoginIdUnique(loginId) {
  if (!loginId || typeof loginId !== 'string') return true;
  const normalized = String(loginId).toLowerCase().trim();

  try {
    const res = await apiFetch('/api/auth/check-uniqueness', {
      method: 'POST',
      body: JSON.stringify({ login_ids: [normalized] }),
    });
    return !(res?.duplicates || []).includes(normalized);
  } catch (apiErr) {
    // Fallback to authenticated Supabase read only if service role isn't configured yet
    if (apiErr?.code !== 'SERVER_CONFIG_MISSING' && apiErr?.status !== 503 && apiErr?.status !== 401) {
      return false;
    }
  }

  try {
    const url = `${SUPABASE_URL}/rest/v1/login_index?login_id=eq.${encodeURIComponent(normalized)}&select=id&limit=1`;
    const headers = await getAuthHeaders();
    const resp = await fetchWithTimeout(url, { headers });
    if (!resp.ok) return false;
    const rows = await resp.json();
    return !rows || rows.length === 0;
  } catch {
    return false;
  }
}

export async function validateLoginUniqueness(loginId, identifierLabel = 'email') {
  const unique = await isLoginIdUnique(loginId);
  if (!unique) {
    return {
      valid: false,
      error: `This ${identifierLabel} is already registered on the platform. Please use a different ${identifierLabel}.`,
    };
  }
  return { valid: true, error: null };
}

export async function batchCheckLoginUniqueness(loginIds) {
  if (!Array.isArray(loginIds) || loginIds.length === 0) return new Set();
  const normalized = loginIds.map((id) => String(id).toLowerCase().trim());

  try {
    const duplicates = new Set();
    const BATCH = 150;
    for (let i = 0; i < normalized.length; i += BATCH) {
      const batch = normalized.slice(i, i + BATCH);
      const res = await apiFetch('/api/auth/check-uniqueness', {
        method: 'POST',
        body: JSON.stringify({ login_ids: batch }),
      });
      for (const dup of res?.duplicates || []) {
        duplicates.add(String(dup).toLowerCase().trim());
      }
    }
    return duplicates;
  } catch (apiErr) {
    if (apiErr?.code !== 'SERVER_CONFIG_MISSING' && apiErr?.status !== 503 && apiErr?.status !== 401) {
      throw new Error(apiErr?.message || 'Unable to verify login ID uniqueness. Import aborted for safety.');
    }
  }

  try {
    const duplicates = new Set();
    const BATCH = 50;
    const headers = await getAuthHeaders();
    for (let i = 0; i < normalized.length; i += BATCH) {
      const batch = normalized.slice(i, i + BATCH);
      const inFilter = batch.map((id) => encodeURIComponent(id)).join(',');
      const url = `${SUPABASE_URL}/rest/v1/login_index?login_id=in.(${inFilter})&select=login_id`;
      const resp = await fetchWithTimeout(url, { headers });
      if (!resp.ok) throw new Error('Uniqueness check failed');
      const rows = await resp.json();
      for (const rec of rows) {
        duplicates.add(String(rec.login_id).toLowerCase().trim());
      }
    }
    return duplicates;
  } catch (err) {
    throw new Error(err?.message || 'Unable to verify login ID uniqueness. Import aborted for safety.');
  }
}