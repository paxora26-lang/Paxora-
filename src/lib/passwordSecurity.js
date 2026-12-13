// ─────────────────────────────────────────────────────────────────────────
// PASSWORD SECURITY UTILITY
//
// Communicates exclusively with server-side Express + Supabase Auth routes
// (/api/auth/*) for authentication, password changes, and password resets.
// Password hashes are never read or compared in the browser.
// ─────────────────────────────────────────────────────────────────────────

import { apiFetch } from '@/lib/apiClient';
import { setSupabaseSession } from '@/lib/supabaseClient';

/**
 * Hashes a plain-text password with bcrypt when provisioning records via
 * legacy entity forms (prefer /api/admin/users for new account creation).
 */
export async function hashPassword(password) {
  const { hashPasswordClient } = await import('@/lib/credentialSync');
  const hash = await hashPasswordClient(password);
  return { hash };
}

/**
 * Authenticates via server-side Supabase Auth endpoint (/api/auth/login).
 * Establishes a real Supabase JWT session on success.
 */
export async function secureLogin(loginId, password, expectedRole) {
  try {
    const data = await apiFetch('/api/auth/login', {
      method: 'POST',
      skipAuth: true,
      body: JSON.stringify({
        login_id: loginId,
        password,
        ...(expectedRole ? { expected_role: expectedRole } : {}),
      }),
    });

    if (data?.session?.access_token) {
      await setSupabaseSession(data.session);
    }

    return {
      user: data?.user || null,
      session: data?.session || null,
      error: null,
      admin: data?.user ? { has_branches: data.user.has_branches } : null,
      branch_id: data?.user?.branch_id || null,
    };
  } catch (err) {
    return {
      user: null,
      session: null,
      error: err?.message || 'Authentication service unavailable',
      code: err?.code || null,
      admin: null,
      branch_id: null,
    };
  }
}

/**
 * Changes the authenticated user's password via server-side Supabase Auth.
 */
export async function changePassword(_userId, currentPassword, newPassword) {
  try {
    await apiFetch('/api/auth/change-password', {
      method: 'POST',
      body: JSON.stringify({
        current_password: currentPassword,
        new_password: newPassword,
      }),
    });
    return { success: true, error: null };
  } catch (err) {
    return { success: false, error: err?.message || 'Failed to change password' };
  }
}

/**
 * Initiates a Supabase Auth password reset email via /api/auth/password-reset.
 */
export async function requestPasswordReset(email, redirectTo) {
  return await apiFetch('/api/auth/password-reset', {
    method: 'POST',
    body: JSON.stringify({
      email,
      ...(redirectTo ? { redirect_to: redirectTo } : {}),
    }),
  });
}

/**
 * Deprecated client hash verification stub — retained only for backwards
 * import compatibility; always returns false on client.
 */
export async function verifyPassword() {
  return false;
}