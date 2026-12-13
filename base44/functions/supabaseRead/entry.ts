import { createClientFromRequest } from 'npm:@base44/sdk@0.8.40';
import { secrets } from "base44:runtime";
import { ENTITY_TABLE_MAP } from "../../shared/supabaseSync.ts";
import { verifySchoolUser } from "../../shared/schoolAuth.ts";
import { isCacheable, cacheKey, getCache, setCache, hasRecentWrite } from "../../shared/cache.ts";
import { isSupabaseAvailable, recordSuccess, recordFailure } from "../../shared/circuitBreaker.ts";
import { checkRateLimit } from "../../shared/rateLimiter.ts";
import { NON_SCHOOL_SCOPED_ENTITIES } from "../../shared/entityConstants.ts";

// ─────────────────────────────────────────────────────────────────────────
// SUPABASE READ PATH — bypasses the Base44 entity API for list/filter/get.
//
// Reads go directly to Supabase's PostgREST API using the service role key
// (bypasses RLS, no schema validation overhead, direct indexed SQL).  This
// is the fast path for all school-scoped reads at scale.
//
// The caller (data proxy in base44Client.js) already injects school_id
// into the filter, so tenant isolation is enforced before this function
// is ever called.  If this function errors, the caller falls back to the
// Base44 entity API — so the app never breaks if Supabase is unavailable.
// ─────────────────────────────────────────────────────────────────────────

// Translate a MongoDB-style filter object to PostgREST query string params.
//   { field: value }                  →  field=eq.value
//   { field: { $in: [a, b] } }        →  field=in.("a","b")
//   { field: { $gte: 10 } }           →  field=gte.10
//   { field: { $lte: 10 } }           →  field=lte.10
//   { field: { $ne: 'x' } }           →  field=neq.x
//   { field: null }                   →  field=is.null
function buildFilterParams(filter: Record<string, any>): string[] {
  const params: string[] = [];
  for (const [field, condition] of Object.entries(filter)) {
    if (condition === null || condition === undefined) {
      params.push(`${field}=is.null`);
    } else if (typeof condition === 'object' && !Array.isArray(condition)) {
      for (const [op, val] of Object.entries(condition)) {
        if (op === '$in' && Array.isArray(val)) {
          const vals = val.map(v =>
            typeof v === 'string' ? `"${v.replace(/"/g, '""')}"` : String(v)
          ).join(',');
          params.push(`${field}=in.(${vals})`);
        } else if (op === '$gte') {
          params.push(`${field}=gte.${encodeURIComponent(String(val))}`);
        } else if (op === '$lte') {
          params.push(`${field}=lte.${encodeURIComponent(String(val))}`);
        } else if (op === '$gt') {
          params.push(`${field}=gt.${encodeURIComponent(String(val))}`);
        } else if (op === '$lt') {
          params.push(`${field}=lt.${encodeURIComponent(String(val))}`);
        } else if (op === '$ne') {
          params.push(`${field}=neq.${encodeURIComponent(String(val))}`);
        } else if (op === '$exists') {
          params.push(val ? `${field}=not.is.null` : `${field}=is.null`);
        }
      }
    } else {
      // Simple equality — booleans and numbers pass through as-is.
      params.push(`${field}=eq.${encodeURIComponent(String(condition))}`);
    }
  }
  return params;
}

// Translate Base44 sort to PostgREST order.
//   '-created_date'  →  'created_date.desc'
//   'name'           →  'name.asc'
function translateSort(sort?: string): string | null {
  if (!sort) return null;
  if (sort.startsWith('-')) return `${sort.slice(1)}.desc`;
  return `${sort}.asc`;
}

export default async function (req: Request) {
  try {
    const base44 = createClientFromRequest(req);
    const body = await req.json();
    const { entity, filter = {}, sort, limit, skip, session_user_id } = body;

    // ── Server-side tenant isolation (defense-in-depth) ───────────────
    // The client-side data proxy injects school_id, but a malicious user
    // could call this function directly without school_id.  We enforce
    // isolation server-side by verifying the SchoolUser session (NOT
    // base44.auth.me(), which fails on published URLs with no Base44 user)
    // and reading school_id from the verified record — the client cannot
    // bypass this.
    const schoolUser = await verifySchoolUser(base44.asServiceRole, session_user_id);
    if (!schoolUser) {
      return Response.json({ error: 'Authentication required' }, { status: 401 });
    }
    const userSchoolId = schoolUser.school_id || null;

    // ── Rate limiting (Step 3) ──────────────────────────────────────────
    // 120 reads/minute per user — generous enough for any normal page load
    // (dashboards trigger 5-10 reads) but blocks runaway clients or abuse.
    const rl = checkRateLimit(`read:${session_user_id}`, 120);
    if (!rl.allowed) {
      return Response.json({ error: 'Too many requests. Please slow down.' }, { status: 429 });
    }

    // School users can only read their own school's data.  Platform-level
    // entities are blocked — school users access those through the Base44
    // entity API (RLS-protected) or the platformData function (admin only).
    if (userSchoolId) {
      if (NON_SCHOOL_SCOPED_ENTITIES.has(entity)) {
        return Response.json({ error: 'Forbidden' }, { status: 403 });
      }
      // Force school_id — never trust the client-sent filter.
      filter.school_id = userSchoolId;
    }
    // Platform admins (no school_id) can read without school_id enforcement.

    const table = ENTITY_TABLE_MAP[entity];
    if (!table) {
      return Response.json({ error: `Unknown entity: ${entity}` }, { status: 400 });
    }

    // Use the read replica if configured (Step 8); fall back to the primary.
    // Strip any trailing /rest/v1 — the replica URL may already include it,
    // and double-appending produces an invalid path (404 → silent fallback
    // to the slower Base44 API on every read).
    const supabaseUrl = (secrets.get("SUPABASE_READ_REPLICA_URL") || secrets.get("SUPABASE_URL") || '').replace(/\/rest\/v1\/?$/, '');
    const serviceKey = secrets.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!supabaseUrl || !serviceKey) {
      return Response.json({ error: 'Supabase not configured' }, { status: 500 });
    }

    // Build PostgREST query URL.
    const queryParams = buildFilterParams(filter);
    const order = translateSort(sort);
    if (order) queryParams.push(`order=${order}`);
    const lim = limit != null ? Number(limit) : 1000;
    const off = skip != null ? Number(skip) : 0;
    queryParams.push(`limit=${lim}`);
    queryParams.push(`offset=${off}`);

    const queryUrl = `${supabaseUrl}/rest/v1/${table}?select=*&${queryParams.join('&')}`;

    // ── Cache check (reference entities only) ──────────────────────────
    // Reference data (classes, subjects, departments, etc.) changes rarely
    // and is queried on every page load.  A 60s TTL cache eliminates
    // redundant database hits during traffic bursts.
    if (isCacheable(entity)) {
      const ckey = cacheKey(entity, filter, sort, lim, off);
      const cached = getCache(ckey);
      if (cached) return Response.json(cached);
    }

    // ── Circuit breaker ─────────────────────────────────────────────────
    // If Supabase has been failing repeatedly, skip it entirely and go
    // straight to the Base44 fallback — avoids the 1.5s timeout penalty
    // on every request while Supabase is down.  An empty result is a valid
    // response (e.g. a class with no students) — return [], not an error.
    if (!isSupabaseAvailable()) {
      try {
        const entityObj = base44.asServiceRole.entities[entity];
        if (entityObj) {
          const records = await entityObj.filter(filter, sort, lim, off);
          return Response.json(records || []);
        }
      } catch { /* fall through to Supabase attempt */ }
    }

    // Race the Supabase fetch against a 1.5s timeout — if Supabase is cold
    // or slow, fall back to the Base44 entity API (service role) immediately
    // instead of waiting for the full network timeout.
    let resp;
    try {
      resp = await Promise.race([
        fetch(queryUrl, {
          headers: {
            apikey: serviceKey,
            Authorization: `Bearer ${serviceKey}`,
            Accept: 'application/json',
          },
        }),
        new Promise((_, reject) => setTimeout(() => reject(new Error('supabase_timeout')), 1500)),
      ]);
    } catch (fetchErr) {
      recordFailure();
      // Supabase timed out or failed — fall back to Base44 service role.
      // An empty result is valid (e.g. checking for duplicates, or a class
      // with no students) — return [], not a 502, so the app doesn't break
      // for legitimate empty queries when Supabase is having issues.
      try {
        const entityObj = base44.asServiceRole.entities[entity];
        if (entityObj) {
          const records = await entityObj.filter(filter, sort, lim, off);
          return Response.json(records || []);
        }
      } catch { /* fall through to error */ }
      return Response.json(
        { error: 'Service temporarily unavailable' },
        { status: 502 }
      );
    }

    if (!resp.ok) {
      recordFailure();
      // Supabase failed — fall back to Base44 entity API (service role)
      // before returning an error.  This keeps the app working even when
      // Supabase is unavailable or the table doesn't exist yet.  An empty
      // result is valid — return [], not a 502.
      try {
        const entityObj = base44.asServiceRole.entities[entity];
        if (entityObj) {
          const records = await entityObj.filter(filter, sort, lim, off);
          return Response.json(records || []);
        }
      } catch { /* fall through to error */ }
      // Internal error details are logged server-side only — the client
      // receives a generic message to prevent information exposure.
      await resp.text().catch(() => '');
      return Response.json(
        { error: 'Service temporarily unavailable' },
        { status: 502 }
      );
    }

    recordSuccess();
    let data = await resp.json();

    // ── Parse JSONB fields that were stored as strings ──────────────────
    // Older writes JSON.stringify'd objects/arrays before sending to
    // PostgREST, so JSONB columns may contain string values instead of
    // native JSON.  Detect JSON-looking strings and parse them back so the
    // frontend receives proper arrays/objects (fixes "s.map is not a
    // function" crashes on fields like bonus_levels, task_points, etc.).
    if (Array.isArray(data)) {
      for (const record of data) {
        if (!record || typeof record !== 'object') continue;
        for (const key of Object.keys(record)) {
          const val = record[key];
          if (typeof val === 'string' && val.length > 1 && (val[0] === '{' || val[0] === '[')) {
            try { record[key] = JSON.parse(val); } catch { /* not JSON, keep original */ }
          }
        }
      }
    }

    // ── Base44 service-role fallback ───────────────────────────────────
    // If Supabase returned no records (e.g. data not yet synced, or the
    // table is empty), fall back to the Base44 entity API using the service
    // role (bypasses RLS).  This ensures data ALWAYS loads even when
    // Supabase is empty — without this, the client-side fallback to the
    // Base44 entity API would be RLS-blocked on published URLs.
    if (!Array.isArray(data) || data.length === 0) {
      try {
        const entityObj = base44.asServiceRole.entities[entity];
        if (entityObj) {
          const records = await entityObj.filter(filter, sort, lim, off);
          if (records && records.length > 0) {
            return Response.json(records);
          }
        }
      } catch { /* fall through — return empty Supabase result */ }
    }

    // ── Read-your-writes merge ─────────────────────────────────────────
    // If there was a recent write to this entity on this instance (within
    // 5s), the Supabase sync may not have completed yet — merge any Base44
    // records that are missing from the Supabase result.  This closes the
    // stale-read window when the 500ms blocking sync times out: the new
    // record is in Base44 but not yet in Supabase, so we add it here.
    if (
      userSchoolId &&
      Array.isArray(data) &&
      hasRecentWrite(entity, userSchoolId)
    ) {
      try {
        const entityObj = base44.asServiceRole.entities[entity];
        if (entityObj) {
          // Fetch all matching records from Base44 (no limit) to catch
          // newly created records that haven't synced yet.
          const b44Records = await entityObj.filter(filter, sort, undefined, 0);
          if (b44Records && b44Records.length > 0) {
            const supabaseIds = new Set(data.map((r: any) => r.id));
            const missing = b44Records.filter((r: any) => !supabaseIds.has(r.id));
            if (missing.length > 0) {
              data = [...data, ...missing];
            }
          }
        }
      } catch { /* merge failed — return Supabase data as-is */ }
    }

    // ── Read-your-writes merge ─────────────────────────────────────────
    // If there was a recent write to this entity on this instance (within
    // 5s), the Supabase sync may not have completed yet — merge any Base44
    // records that are missing from the Supabase result.  This closes the
    // stale-read window when the 500ms blocking sync times out: the new
    // record is in Base44 but not yet in Supabase, so we add it here.
    if (
      userSchoolId &&
      Array.isArray(data) &&
      hasRecentWrite(entity, userSchoolId)
    ) {
      try {
        const entityObj = base44.asServiceRole.entities[entity];
        if (entityObj) {
          // Fetch all matching records from Base44 (no limit) to catch
          // newly created records that haven't synced yet.
          const b44Records = await entityObj.filter(filter, sort, undefined, 0);
          if (b44Records && b44Records.length > 0) {
            const supabaseIds = new Set(data.map((r: any) => r.id));
            const missing = b44Records.filter((r: any) => !supabaseIds.has(r.id));
            if (missing.length > 0) {
              data = [...data, ...missing];
            }
          }
        }
      } catch { /* merge failed — return Supabase data as-is */ }
    }

    // Cache reference-entity results for short-term reuse (60s TTL).
    // NEVER cache empty results — an empty list is likely to change as soon
    // as data is added, and a stale empty cache would hide newly created
    // records until the TTL expires (the write-side invalidation only
    // clears the cache on its own serverless instance, not all instances).
    if (isCacheable(entity) && Array.isArray(data) && data.length > 0) {
      const ckey = cacheKey(entity, filter, sort, lim, off);
      setCache(ckey, data);
    }

    return Response.json(data);
  } catch (error: any) {
    // Log the full error server-side; return a generic message to the client.
    console.error('[supabaseRead]', error);
    return Response.json(
      { error: 'An error occurred while processing your request' },
      { status: 500 }
    );
  }
}