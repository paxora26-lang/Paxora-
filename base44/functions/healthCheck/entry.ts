import { createClientFromRequest } from 'npm:@base44/sdk@0.8.40';
import { secrets } from "base44:runtime";
import { getBreakerState } from "../../shared/circuitBreaker.ts";

// ─────────────────────────────────────────────────────────────────────────
// HEALTH CHECK — infrastructure observability endpoint (Step 12).
//
// Reports the health of all dependent services:
//   • Supabase connectivity + latency
//   • Base44 entity API connectivity
//   • Circuit breaker state (per-instance)
//
// Can be called by the SuperAdmin monitoring page or an external uptime
// monitor.  Returns 200 if all healthy, 503 if any service is down.
// No sensitive data is exposed — only connectivity status and latency.
// ─────────────────────────────────────────────────────────────────────────

export default async function (req: Request) {
  const health = {
    timestamp: new Date().toISOString(),
    supabase: { status: 'unknown', latency_ms: null as number | null },
    base44: { status: 'unknown' as string },
    circuit_breaker: getBreakerState(),
  };

  // ── Test Supabase connectivity ──────────────────────────────────────
  const url = secrets.get("SUPABASE_READ_REPLICA_URL") || secrets.get("SUPABASE_URL");
  const key = secrets.get("SUPABASE_SERVICE_ROLE_KEY");
  if (url && key) {
    const start = Date.now();
    try {
      const resp = await Promise.race([
        fetch(`${url}/rest/v1/school?select=id&limit=1`, {
          headers: { apikey: key, Authorization: `Bearer ${key}`, Accept: 'application/json' },
        }),
        new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), 3000)),
      ]);
      health.supabase = {
        status: resp.ok ? 'healthy' : `http_${resp.status}`,
        latency_ms: Date.now() - start,
      };
    } catch {
      health.supabase = { status: 'unreachable', latency_ms: Date.now() - start };
    }
  } else {
    health.supabase = { status: 'not_configured', latency_ms: null };
  }

  // ── Test Base44 entity API ──────────────────────────────────────────
  try {
    const base44 = createClientFromRequest(req);
    await base44.asServiceRole.entities.School.list(undefined, 1);
    health.base44 = { status: 'healthy' };
  } catch {
    health.base44 = { status: 'unreachable' };
  }

  const allHealthy = health.supabase.status === 'healthy' && health.base44.status === 'healthy';
  return Response.json(health, { status: allHealthy ? 200 : 503 });
}