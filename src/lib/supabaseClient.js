import { createClient } from '@supabase/supabase-js';
import { SUPABASE_URL, SUPABASE_ANON_KEY } from './supabaseClientConfig';

export const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true,
  },
  realtime: { enabled: false },
});

const TOKEN_STORAGE_KEY = 'paxora_auth_token';

// In-memory token cache prevents 10+ concurrent REST queries from all waiting
// on supabase.auth.getSession() web-locks simultaneously on dashboard load.
let cachedAccessToken = null;
let cachedExpiresAtMs = 0;
let inFlightSessionLookup = null;

function updateMemoryToken(session) {
  if (session?.access_token) {
    cachedAccessToken = session.access_token;
    cachedExpiresAtMs = session.expires_at ? Number(session.expires_at) * 1000 : 0;
    try {
      sessionStorage.setItem(TOKEN_STORAGE_KEY, session.access_token);
      localStorage.setItem(TOKEN_STORAGE_KEY, session.access_token);
    } catch { /* ignore */ }
  } else {
    cachedAccessToken = null;
    cachedExpiresAtMs = 0;
    try {
      sessionStorage.removeItem(TOKEN_STORAGE_KEY);
      localStorage.removeItem(TOKEN_STORAGE_KEY);
    } catch { /* ignore */ }
  }
}

supabase.auth.onAuthStateChange((_event, session) => {
  if (session?.access_token) {
    updateMemoryToken(session);
  } else if (_event === 'SIGNED_OUT') {
    updateMemoryToken(null);
  }
});

export async function setSupabaseSession(session) {
  if (!session?.access_token) return null;
  updateMemoryToken(session);
  try {
    const { data } = await supabase.auth.setSession({
      access_token: session.access_token,
      refresh_token: session.refresh_token || '',
    });
    if (data?.session) updateMemoryToken(data.session);
    return data?.session || null;
  } catch {
    return null;
  }
}

export async function clearSupabaseSession() {
  updateMemoryToken(null);
  try {
    await supabase.auth.signOut();
  } catch { /* ignore */ }
}

export async function getAuthAccessToken() {
  // Return cached access token immediately if still valid (with 30s safety buffer)
  if (cachedAccessToken && (!cachedExpiresAtMs || Date.now() < cachedExpiresAtMs - 30000)) {
    return cachedAccessToken;
  }

  if (!inFlightSessionLookup) {
    inFlightSessionLookup = (async () => {
      try {
        const { data } = await supabase.auth.getSession();
        if (data?.session?.access_token) {
          updateMemoryToken(data.session);
          return data.session.access_token;
        }
      } catch { /* ignore */ }
      try {
        const stored = sessionStorage.getItem(TOKEN_STORAGE_KEY) || localStorage.getItem(TOKEN_STORAGE_KEY) || null;
        if (stored) cachedAccessToken = stored;
        return stored;
      } catch {
        return null;
      }
    })().finally(() => {
      inFlightSessionLookup = null;
    });
  }

  return inFlightSessionLookup;
}

export async function getAuthHeaders(extraHeaders = {}) {
  const token = await getAuthAccessToken();
  return {
    apikey: SUPABASE_ANON_KEY,
    Authorization: `Bearer ${token || SUPABASE_ANON_KEY}`,
    Accept: 'application/json',
    ...extraHeaders,
  };
}
