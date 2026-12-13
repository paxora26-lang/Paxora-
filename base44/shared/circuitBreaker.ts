// ─────────────────────────────────────────────────────────────────────────
// Circuit breaker for the Supabase read path.
//
// Tracks consecutive Supabase failures.  After FAILURE_THRESHOLD
// consecutive failures the breaker OPENS — subsequent requests skip
// Supabase entirely and go straight to the Base44 fallback, avoiding the
// 1.5s timeout penalty on every single request while Supabase is down.
//
// After COOLDOWN_MS the breaker enters HALF-OPEN — one request is allowed
// through to test recovery.  If it succeeds, the breaker CLOSES and normal
// Supabase traffic resumes.  If it fails, the breaker re-OPENS and the
// cooldown restarts.
//
// This prevents a Supabase outage from cascading into a full app slowdown
// (every request waiting 1.5s) while still auto-recovering when Supabase
// comes back online.
//
// State is per-instance (serverless).  Each instance independently tracks
// Supabase health — a healthy instance keeps using Supabase even if another
// instance has tripped.
// ─────────────────────────────────────────────────────────────────────────

const FAILURE_THRESHOLD = 5;
const COOLDOWN_MS = 30_000; // 30 seconds

type BreakerState = 'closed' | 'open' | 'half-open';

interface Breaker {
  failures: number;
  state: BreakerState;
  openedAt: number;
}

let breaker: Breaker = { failures: 0, state: 'closed', openedAt: 0 };

// Should the caller attempt Supabase, or skip to the fallback?
export function isSupabaseAvailable(): boolean {
  if (breaker.state === 'closed') return true;

  if (breaker.state === 'open') {
    // Check if cooldown has elapsed → move to half-open (allow one test).
    if (Date.now() - breaker.openedAt > COOLDOWN_MS) {
      breaker.state = 'half-open';
      return true;
    }
    return false;
  }

  // half-open: allow the test request through.
  return true;
}

export function recordSuccess(): void {
  if (breaker.state === 'half-open') {
    // Recovery confirmed — close the breaker and reset the failure count.
    breaker = { failures: 0, state: 'closed', openedAt: 0 };
  } else if (breaker.state === 'closed') {
    breaker.failures = 0;
  }
}

export function recordFailure(): void {
  if (breaker.state === 'half-open') {
    // Test request failed — re-open and restart the cooldown.
    breaker = { failures: 0, state: 'open', openedAt: Date.now() };
    return;
  }
  breaker.failures++;
  if (breaker.failures >= FAILURE_THRESHOLD) {
    breaker.state = 'open';
    breaker.openedAt = Date.now();
  }
}

export function getBreakerState(): Breaker {
  return breaker.state;
}