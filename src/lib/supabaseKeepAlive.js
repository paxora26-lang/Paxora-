// ─────────────────────────────────────────────────────────────────────────
// CLIENT-SIDE SUPABASE KEEP-ALIVE
//
// The supabaseKeepAlive scheduled automation (every 6 days) is blocked while
// integration credits are exhausted. This client-side replacement fires the
// same backend function on dashboard load — throttled to once per 5 days via
// localStorage so it doesn't fire on every page load.
//
// The backend function does a lightweight SELECT with the service role key
// (not the anon key, which is write-only). No integration credits needed —
// it's a plain fetch to Supabase.
// ─────────────────────────────────────────────────────────────────────────

import { base44 } from '@/api/base44Client';
import { appParams } from '@/lib/app-params';
import { SUPABASE_URL, SUPABASE_ANON_KEY } from '@/lib/supabaseClientConfig';

const STORAGE_KEY = 'supabase_keepalive_last';
const INTERVAL_MS = 5 * 24 * 60 * 60 * 1000; // 5 days (runs before the 7-day pause)

export function pingSupabase() {
  try {
    const last = localStorage.getItem(STORAGE_KEY);
    const now = Date.now();
    if (last && (now - parseInt(last, 10)) < INTERVAL_MS) return;
    localStorage.setItem(STORAGE_KEY, String(now));
    if (appParams.appId) {
      base44.functions.invoke('supabaseKeepAlive', {}).catch(() => {});
    } else {
      fetch(`${SUPABASE_URL}/rest/v1/school?select=id&limit=1`, {
        headers: {
          apikey: SUPABASE_ANON_KEY,
          Authorization: `Bearer ${SUPABASE_ANON_KEY}`,
        },
      }).catch(() => {});
    }
  } catch {
    // localStorage might be unavailable (private mode) — ignore.
  }
}