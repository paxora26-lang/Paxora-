// ─────────────────────────────────────────────────────────────────────────
// SHARED MULTI-TENANT AUTH + HELPERS
//
// Used by every server-verified school backend function so the verify
// logic is never duplicated.  school_id is resolved SERVER-SIDE from the
// acting user's own SchoolUser record — it is NEVER trusted from the
// request body or the browser.
//
// Import from a function:  import { verifyAdmin, generateAdmissionNumber } from "../../shared/schoolAuth.ts";
// ─────────────────────────────────────────────────────────────────────────

// Verify the acting user is an active admin of a school. Returns the
// SchoolUser record (which carries school_id, school_identifier,
// has_branches, max_* limits) or null.
export async function verifyAdmin(svc, id) {
  if (!id) return null;
  try {
    const users = await svc.entities.SchoolUser.filter({ id });
    if (!users || !users.length) return null;
    const u = users[0];
    if (u.role !== 'admin') return null;
    if (u.account_status === 'suspended' || u.account_status === 'disabled') return null;
    return u;
  } catch { return null; }
}

// ── Session verification cache ──────────────────────────────────────────
// verifySchoolUser is called on EVERY read and write.  A dashboard loading
// 8 entities in parallel triggers 8 identical SchoolUser DB lookups for the
// same user.  A 30s in-memory cache deduplicates these within a burst — the
// first request verifies against the database, the rest hit the cache.
//
// Security: 30s TTL means a suspended/disabled user is caught within 30
// seconds.  This is the same trust window as a short-lived JWT.  The cache
// is per-instance (serverless), so it only deduplicates within a single
// instance's burst, not globally — exactly where the load spike hits.
const SESSION_TTL_MS = 30_000;
const sessionCache = new Map<string, { user: any; expires: number }>();

// Cap to prevent unbounded growth in long-lived instances.
const SESSION_CACHE_MAX = 500;

export function invalidateSessionCache(userId?: string): void {
  if (userId) {
    sessionCache.delete(userId);
  } else {
    sessionCache.clear();
  }
}

// Verify the acting user is an active school user (any role — admin,
// staff, student, parent).  Returns the SchoolUser record (which carries
// school_id, branch_id, role, etc.) or null.  Used by supabaseRead and
// supabaseWrite to verify the session server-side WITHOUT relying on
// base44.auth.me() (which fails on published URLs with no Base44 user).
export async function verifySchoolUser(svc, id) {
  if (!id) return null;

  // Fast path — cached session (within 30s of last verification).
  const cached = sessionCache.get(id);
  if (cached && Date.now() < cached.expires) {
    return cached.user;
  }

  try {
    const users = await svc.entities.SchoolUser.filter({ id });
    if (!users || !users.length) return null;
    const u = users[0];
    if (u.account_status === 'suspended' || u.account_status === 'disabled') {
      // Don't cache invalid sessions — the user may be re-activated.
      sessionCache.delete(id);
      return null;
    }
    // Cache the verified session for 30s to skip redundant DB lookups
    // during parallel request bursts (e.g. dashboard loading 8 entities).
    if (sessionCache.size >= SESSION_CACHE_MAX) {
      const oldest = sessionCache.keys().next().value;
      if (oldest) sessionCache.delete(oldest);
    }
    sessionCache.set(id, { user: u, expires: Date.now() + SESSION_TTL_MS });
    return u;
  } catch { return null; }
}

// Verify the acting user is an active staff member. Returns the
// SchoolUser record or null.
export async function verifyStaff(svc, id) {
  if (!id) return null;
  try {
    const users = await svc.entities.SchoolUser.filter({ id });
    if (!users || !users.length) return null;
    const u = users[0];
    if (u.account_status === 'suspended' || u.account_status === 'disabled') return null;
    return u;
  } catch { return null; }
}

// Build a globally-unique admission number from the school + branch
// identifiers + admin-entered suffix. Mirrors the frontend generator so
// the server never trusts a client-supplied prefix.
//   Schools without branches:  SchoolIdentifier/Suffix   → ACHS/01/2025
//   Schools with branches:     SchoolId+BranchCode/Suffix → PHIOB/01/2025
export function generateAdmissionNumber(schoolIdentifier, branchIdentifier, suffix, sectionLetter) {
  const cleanSuffix = String(suffix || '').trim();
  const school = String(schoolIdentifier || '').trim().toUpperCase();
  const branch = String(branchIdentifier || '').trim().toUpperCase();
  const sec = String(sectionLetter || '').trim().toUpperCase();
  const prefix = branch ? school + branch : school;
  return `${prefix}/${sec}${cleanSuffix}`;
}

// Normalizes a CSV admission-number value to its full form, prepending the
// school/branch prefix ONLY when it isn't already present.  Accepts either
// the suffix ("01/2021") or the full admission number ("FSC/01/2021"), so
// bulk imports never produce double-prefixed values like "FSC/FSC/01/2021".
export function normalizeAdmissionNumber(schoolIdentifier, branchIdentifier, value, sectionLetter) {
  const raw = String(value || '').trim();
  const school = String(schoolIdentifier || '').trim().toUpperCase();
  const branch = String(branchIdentifier || '').trim().toUpperCase();
  const sec = String(sectionLetter || '').trim().toUpperCase();
  const prefix = branch ? school + branch : school;
  const prefixWithSlash = prefix + '/';
  if (raw.toUpperCase().startsWith(prefixWithSlash)) {
    return prefixWithSlash + raw.slice(prefixWithSlash.length);
  }
  return prefixWithSlash + sec + raw;
}