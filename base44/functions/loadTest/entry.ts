import { createClientFromRequest } from 'npm:@base44/sdk@0.8.40';
import { secrets } from "base44:runtime";
import { ENTITY_TABLE_MAP } from "../../shared/supabaseSync.ts";

// ─────────────────────────────────────────────────────────────────────────
// LOAD TEST — simulates concurrent reads across up to 1,000 schools, each
// with hundreds of active students, to validate the Supabase read path
// holds up under realistic large-scale concurrency.
//
// ADMIN-ONLY (requires a PlatformAdmin session).  Read-only — no writes.
//
// Usage (POST body):
//   {
//     "concurrent_schools": 1000,  // schools to simulate (1–1000)
//     "requests_per_school": 8,    // reads per school (1–100)
//     "entity": "Student",         // entity to query (school-scoped)
//     "limit": 20,                 // page size per read
//     "profile": "single"          // "single" = one entity, "mixed" = student dashboard mix
//   }
//
// Execution: requests are fired in waves of `wave_size` (default 250) to
// avoid exhausting memory/sockets on a single Promise.all.  This closely
// models real-world arrival — bursts of concurrent users, not one giant spike.
//
// Returns:
//   {
//     total_requests, successful, failed,
//     latency_ms: { p50, p95, p99, min, max, avg },
//     throughput_rps, duration_ms, waves,
//     target: { ... },
//     read_replica_used, errors: [{error, count}]
//   }
// ─────────────────────────────────────────────────────────────────────────

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.ceil((p / 100) * sorted.length) - 1;
  return sorted[Math.max(0, Math.min(idx, sorted.length - 1))];
}

async function verifyPlatformAdmin(base44: any, sessionUserId: string | undefined) {
  if (!sessionUserId) return false;
  try {
    const admins = await base44.asServiceRole.entities.PlatformAdmin.list(undefined, 500);
    return admins.some((a: any) => a.id === sessionUserId || a.user_id === sessionUserId);
  } catch {
    return false;
  }
}

async function singleRead(
  supabaseUrl: string,
  serviceKey: string,
  table: string,
  schoolId: string,
  limit: number
): Promise<{ ok: boolean; latency: number; error?: string }> {
  const start = Date.now();
  try {
    const resp = await Promise.race([
      fetch(
        `${supabaseUrl}/rest/v1/${table}?select=id,school_id&school_id=eq.${schoolId}&limit=${limit}`,
        {
          headers: {
            apikey: serviceKey,
            Authorization: `Bearer ${serviceKey}`,
            Accept: 'application/json',
          },
        }
      ),
      new Promise((_, reject) =>
        setTimeout(() => reject(new Error('supabase_timeout_2000')), 2000)
      ),
    ]) as Response;
    const latency = Date.now() - start;
    if (!resp.ok) {
      return { ok: false, latency, error: `http_${resp.status}` };
    }
    return { ok: true, latency };
  } catch (err: any) {
    return { ok: false, latency: Date.now() - start, error: err?.message || 'fetch_failed' };
  }
}

// Mixed profile simulates a student dashboard load: 4 entity reads per "student".
const MIXED_ENTITIES = ['Student', 'Attendance', 'Score', 'Class'];

export default async function (req: Request) {
  try {
    const base44 = createClientFromRequest(req);
    const body = await req.json().catch(() => ({}));
    const { session_user_id } = body;

    // ── Admin-only gate ──────────────────────────────────────────────────
    const isAdmin = await verifyPlatformAdmin(base44.asServiceRole, session_user_id);
    if (!isAdmin) {
      return Response.json({ error: 'Forbidden — platform admin only' }, { status: 403 });
    }

    const concurrentSchools = Math.min(Math.max(Number(body.concurrent_schools) || 50, 1), 1000);
    const requestsPerSchool = Math.min(Math.max(Number(body.requests_per_school) || 4, 1), 100);
    const entity = body.entity || 'Student';
    const limit = Math.min(Math.max(Number(body.limit) || 20, 1), 100);
    const profile = body.profile === 'mixed' ? 'mixed' : 'single';
    const waveSize = Math.min(Math.max(Number(body.wave_size) || 250, 50), 500);

    // Validate entity table
    if (profile === 'single') {
      if (!ENTITY_TABLE_MAP[entity]) {
        return Response.json({ error: `Unknown entity: ${entity}` }, { status: 400 });
      }
    } else {
      for (const e of MIXED_ENTITIES) {
        if (!ENTITY_TABLE_MAP[e]) {
          return Response.json({ error: `Mixed profile requires entity: ${e}` }, { status: 400 });
        }
      }
    }

    const supabaseUrl = secrets.get("SUPABASE_READ_REPLICA_URL") || secrets.get("SUPABASE_URL");
    const serviceKey = secrets.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!supabaseUrl || !serviceKey) {
      return Response.json({ error: 'Supabase not configured' }, { status: 500 });
    }

    // ── Gather real school IDs ──────────────────────────────────────────
    let schoolIds: string[] = [];
    try {
      const schools = await base44.asServiceRole.entities.School.list(undefined, 1000);
      schoolIds = schools.map((s: any) => s.id);
    } catch { /* fall through to synthetic */ }
    if (schoolIds.length === 0) {
      schoolIds = Array.from({ length: concurrentSchools }, (_, i) => `loadtest-school-${i}`);
    }

    // ── Build the full workload as a flat list of read descriptors ────────
    type ReadTask = { table: string; schoolId: string; limit: number };
    const tasks: ReadTask[] = [];

    for (let s = 0; s < concurrentSchools; s++) {
      const schoolId = schoolIds[s % schoolIds.length];
      for (let r = 0; r < requestsPerSchool; r++) {
        if (profile === 'mixed') {
          // Each "request" is a 4-entity student dashboard load.
          const entityName = MIXED_ENTITIES[r % MIXED_ENTITIES.length];
          tasks.push({ table: ENTITY_TABLE_MAP[entityName], schoolId, limit });
        } else {
          tasks.push({ table: ENTITY_TABLE_MAP[entity], schoolId, limit });
        }
      }
    }

    // Shuffle so schools/tables are interleaved within each wave (realistic mix).
    for (let i = tasks.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [tasks[i], tasks[j]] = [tasks[j], tasks[i]];
    }

    const totalRequests = tasks.length;
    const allResults: { ok: boolean; latency: number; error?: string }[] = [];
    const testStart = Date.now();
    let waves = 0;

    // ── Execute in waves to avoid one giant Promise.all ──────────────────
    for (let i = 0; i < tasks.length; i += waveSize) {
      const wave = tasks.slice(i, i + waveSize);
      const waveResults = await Promise.all(
        wave.map((t) => singleRead(supabaseUrl, serviceKey, t.table, t.schoolId, t.limit))
      );
      allResults.push(...waveResults);
      waves++;
    }

    const durationMs = Date.now() - testStart;

    // ── Aggregate metrics ────────────────────────────────────────────────
    const latencies = allResults.map((r) => r.latency).sort((a, b) => a - b);
    const successful = allResults.filter((r) => r.ok).length;
    const failed = allResults.length - successful;
    const errorSet = new Map<string, number>();
    for (const r of allResults) {
      if (!r.ok && r.error) {
        errorSet.set(r.error, (errorSet.get(r.error) || 0) + 1);
      }
    }

    const avg = latencies.length
      ? Math.round(latencies.reduce((a, b) => a + b, 0) / latencies.length)
      : 0;

    return Response.json({
      total_requests: totalRequests,
      successful,
      failed,
      latency_ms: {
        p50: percentile(latencies, 50),
        p95: percentile(latencies, 95),
        p99: percentile(latencies, 99),
        min: latencies[0] || 0,
        max: latencies[latencies.length - 1] || 0,
        avg,
      },
      throughput_rps: durationMs > 0 ? Math.round((totalRequests / durationMs) * 1000) : 0,
      duration_ms: durationMs,
      waves,
      wave_size: waveSize,
      target: {
        concurrent_schools: concurrentSchools,
        requests_per_school: requestsPerSchool,
        entity: profile === 'mixed' ? 'mixed (Student+Attendance+Score+Class)' : entity,
        limit,
        profile,
      },
      read_replica_used: Boolean(secrets.get("SUPABASE_READ_REPLICA_URL")),
      errors: Array.from(errorSet.entries()).map(([err, count]) => ({ error: err, count })),
    });
  } catch (error: any) {
    console.error('[loadTest]', error);
    return Response.json(
      { error: 'Load test failed', detail: error?.message || 'Unknown error' },
      { status: 500 }
    );
  }
}