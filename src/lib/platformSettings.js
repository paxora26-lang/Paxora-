// ─────────────────────────────────────────────────────────────────────────
// PLATFORM SETTINGS (frontend, zero integration credits)
//
// Direct Supabase read of the platform_settings row via the public anon key
// (PlatformSettings RLS read = null, so anonymous reads are allowed).  Used
// to enforce maintenance mode on school portals without depending on
// backend functions / integration credits.
// ─────────────────────────────────────────────────────────────────────────
import { SUPABASE_URL, SUPABASE_ANON_KEY } from './supabaseClientConfig';

const HEADERS = {
  apikey: SUPABASE_ANON_KEY,
  Authorization: `Bearer ${SUPABASE_ANON_KEY}`,
};

// Returns the first platform_settings row, or null if unreadable.
export async function getPlatformSettings() {
  try {
    const r = await fetch(
      `${SUPABASE_URL}/rest/v1/platform_settings?select=maintenance_mode,announcement_text,announcement_active,announcement_type,platform_name,support_email&limit=1`,
      { headers: HEADERS }
    );
    if (r.ok) {
      const data = await r.json();
      if (Array.isArray(data) && data[0]) return data[0];
    }
  } catch {
    /* fall through */
  }
  return null;
}

// True when the superadmin has enabled maintenance mode.
export async function getMaintenanceMode() {
  const s = await getPlatformSettings();
  return !!(s && s.maintenance_mode);
}