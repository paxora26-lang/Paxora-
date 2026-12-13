import React, { createContext, useContext, useState, useEffect } from 'react';
import { useSchoolSettings } from '@/hooks/useSchoolSettings';
import { logLoginAttempt, logLogout } from '@/lib/loginAudit';
import { secureLogin } from '@/lib/passwordSecurity';
import { clearTenantClientState } from '@/lib/tenantCache';
import { queryClientInstance } from '@/lib/query-client';
import { supabase, clearSupabaseSession, getAuthAccessToken } from '@/lib/supabaseClient';
import { apiFetch } from '@/lib/apiClient';

const SchoolAuthContext = createContext(null);

const STORAGE_KEY = 'school_auth_user';
const SESSION_TTL_MS = 12 * 60 * 60 * 1000;

function readInitialStoredUser() {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (!stored) return null;
    const parsed = JSON.parse(stored);
    if (!parsed || !parsed.id || !parsed.role || !parsed.school_id) {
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

export function SchoolAuthProvider({ children }) {
  const [currentUser, setCurrentUser] = useState(() => readInitialStoredUser());
  const [isLoading, setIsLoading] = useState(false);

  useSchoolSettings(currentUser);

  // Listen for Supabase Auth session changes (expiration / refresh / sign-out)
  useEffect(() => {
    const { data: listener } = supabase.auth.onAuthStateChange((event) => {
      if (event === 'SIGNED_OUT') {
        localStorage.removeItem(STORAGE_KEY);
        clearTenantClientState(queryClientInstance);
        setCurrentUser(null);
      }
    });
    return () => {
      listener?.subscription?.unsubscribe();
    };
  }, []);

  // Revalidate active Supabase session in background without blocking initial paint
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const parsed = readInitialStoredUser();
        if (!parsed) {
          return;
        }

        const token = await getAuthAccessToken();
        if (!token) {
          localStorage.removeItem(STORAGE_KEY);
          clearTenantClientState(queryClientInstance);
          if (!cancelled) setCurrentUser(null);
          return;
        }
        try {
          const res = await apiFetch('/api/auth/session', { method: 'GET' });
          if (!cancelled && res?.user && !res.user.isPlatformAdmin) {
            const refreshedUser = {
              id: res.user.schoolUserId || parsed.id,
              login_id: parsed.login_id,
              role: res.user.role || parsed.role,
              staff_role: res.user.staffRole ?? parsed.staff_role ?? null,
              full_name: res.user.fullName || parsed.full_name,
              school_id: res.user.schoolId || parsed.school_id,
              branch_id: res.user.branchId ?? parsed.branch_id ?? null,
              has_branches: Boolean(res.user.hasBranches ?? parsed.has_branches),
            };
            setCurrentUser(refreshedUser);
            localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...refreshedUser, session_time: Date.now() }));
          }
        } catch (err) {
          if (err?.status === 401) {
            localStorage.removeItem(STORAGE_KEY);
            await clearSupabaseSession();
            clearTenantClientState(queryClientInstance);
            if (!cancelled) setCurrentUser(null);
          }
        }
      } catch {
        localStorage.removeItem(STORAGE_KEY);
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, []);

  const login = async (rawLoginId, password, expectedRole) => {
    if (!rawLoginId || !password) throw new Error('Please enter your login details');

    localStorage.removeItem(STORAGE_KEY);
    clearTenantClientState(queryClientInstance);

    const trimmed = rawLoginId.trim();
    const userAgent = typeof navigator !== 'undefined' ? navigator.userAgent : '';

    // Server /api/auth/login checks platform_settings.maintenance_mode atomically
    // in parallel with user lookup — no redundant client pre-check needed.
    const { user, error: loginError } = await secureLogin(trimmed, password, expectedRole);
    if (!user) {
      const reason = loginError || 'Invalid login credentials';
      throw new Error(reason);
    }

    const userData = {
      id: user.id,
      login_id: user.login_id,
      role: user.role,
      staff_role: user.staff_role || null,
      full_name: user.full_name,
      school_id: user.school_id,
      branch_id: user.branch_id || null,
      has_branches: Boolean(user.has_branches),
    };

    // Seed maintenance cache as false since /api/auth/login just verified it
    queryClientInstance.setQueryData(['platform-maintenance'], false);
    setCurrentUser(userData);
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...userData, session_time: Date.now() }));

    logLoginAttempt({
      loginId: userData.login_id,
      role: userData.role,
      schoolId: userData.school_id,
      branchId: userData.branch_id,
      status: 'success',
      userAgent,
    });

    return userData;
  };

  const logout = async () => {
    const u = currentUser;
    try {
      await apiFetch('/api/auth/logout', { method: 'POST', body: JSON.stringify({}) });
    } catch { /* non-blocking */ }
    setCurrentUser(null);
    localStorage.removeItem(STORAGE_KEY);
    await clearSupabaseSession();
    clearTenantClientState(queryClientInstance);
    if (u) {
      logLogout({ loginId: u.login_id, role: u.role, schoolId: u.school_id, branchId: u.branch_id }).catch(() => {});
    }
  };

  return (
    <SchoolAuthContext.Provider value={{ currentUser, isLoading, login, logout }}>
      {children}
    </SchoolAuthContext.Provider>
  );
}

export function useSchoolAuth() {
  const ctx = useContext(SchoolAuthContext);
  if (!ctx) throw new Error('useSchoolAuth must be used within SchoolAuthProvider');
  return ctx;
}