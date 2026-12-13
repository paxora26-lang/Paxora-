import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { apiFetch } from '@/lib/apiClient';
import { setSupabaseSession, clearSupabaseSession, getAuthAccessToken } from '@/lib/supabaseClient';
import { queryClientInstance } from '@/lib/query-client';
import { clearTenantClientState } from '@/lib/tenantCache';

const STORAGE_KEY = 'platform_admin_session';
const SESSION_TTL_MS = 12 * 60 * 60 * 1000;

const PlatformAuthContext = createContext(null);

function readInitialPlatformUser() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || !parsed.id || !parsed.email || !parsed.role) {
      localStorage.removeItem(STORAGE_KEY);
      return null;
    }
    if (parsed.session_time && Date.now() - parsed.session_time > SESSION_TTL_MS) {
      localStorage.removeItem(STORAGE_KEY);
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function PlatformAuthProvider({ children }) {
  const [platformUser, setPlatformUser] = useState(() => readInitialPlatformUser());
  const [isLoadingPlatformAuth, setIsLoadingPlatformAuth] = useState(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const parsed = readInitialPlatformUser();
        if (!parsed) return;

        const token = await getAuthAccessToken();
        if (!token) {
          localStorage.removeItem(STORAGE_KEY);
          clearTenantClientState(queryClientInstance);
          if (!cancelled) setPlatformUser(null);
          return;
        }

        try {
          const res = await apiFetch('/api/auth/session', { method: 'GET' });
          if (cancelled) return;
          if (res?.user?.isPlatformAdmin) {
            const refreshed = {
              ...parsed,
              role: res.user.platformRole || parsed.role,
              full_name: res.user.fullName || parsed.full_name,
              status: 'active',
            };
            setPlatformUser(refreshed);
            localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...refreshed, session_time: Date.now() }));
          } else {
            localStorage.removeItem(STORAGE_KEY);
            clearTenantClientState(queryClientInstance);
            setPlatformUser(null);
          }
        } catch (err) {
          if (err?.status === 401) {
            localStorage.removeItem(STORAGE_KEY);
            await clearSupabaseSession();
            clearTenantClientState(queryClientInstance);
            if (!cancelled) setPlatformUser(null);
          }
        }
      } catch {
        localStorage.removeItem(STORAGE_KEY);
      } finally {
        if (!cancelled) setIsLoadingPlatformAuth(false);
      }
    })();
    return () => { cancelled = true; };
  }, []);

  const platformLogin = useCallback(async (email, password) => {
    clearTenantClientState(queryClientInstance);
    const normalizedEmail = String(email).toLowerCase().trim();
    const data = await apiFetch('/api/auth/platform-login', {
      method: 'POST',
      skipAuth: true,
      body: JSON.stringify({ email: normalizedEmail, password }),
    });

    if (data?.session?.access_token) {
      await setSupabaseSession(data.session);
    }

    const admin = data?.user;
    if (!admin) {
      throw new Error('Authentication failed');
    }

    const session = {
      id: admin.id,
      email: admin.email,
      full_name: admin.full_name,
      role: admin.role,
      status: admin.status || 'active',
      profile_photo: admin.profile_photo || null,
      two_factor_enabled: admin.two_factor_enabled || false,
    };

    localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...session, session_time: Date.now() }));
    setPlatformUser(session);
    return session;
  }, []);

  const platformLogout = useCallback(async () => {
    try {
      await apiFetch('/api/auth/logout', { method: 'POST', body: JSON.stringify({}) });
    } catch { /* non-blocking */ }
    localStorage.removeItem(STORAGE_KEY);
    setPlatformUser(null);
    await clearSupabaseSession();
    clearTenantClientState(queryClientInstance);
  }, []);

  return (
    <PlatformAuthContext.Provider value={{
      platformUser,
      isLoadingPlatformAuth,
      platformLogin,
      platformLogout,
    }}>
      {children}
    </PlatformAuthContext.Provider>
  );
}

export function usePlatformAuth() {
  const ctx = useContext(PlatformAuthContext);
  if (!ctx) {
    throw new Error('usePlatformAuth must be used within a PlatformAuthProvider');
  }
  return ctx;
}