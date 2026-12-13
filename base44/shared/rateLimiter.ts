// ─────────────────────────────────────────────────────────────────────────
// In-memory sliding-window rate limiter.
//
// Tracks request counts per key (e.g., session_user_id) in a rolling
// 1-minute window.  Per-instance (serverless) — limits burst traffic
// within a single instance.
//
// Default limit: 120 requests/minute per user — generous enough for any
// normal page load (a dashboard triggers 5-10 reads) but blocks runaway
// clients or abuse.
// ─────────────────────────────────────────────────────────────────────────

const WINDOW_MS = 60_000;
const DEFAULT_LIMIT = 120;

const buckets = new Map<string, number[]>();

export function checkRateLimit(
  key: string,
  limit = DEFAULT_LIMIT,
  windowMs = WINDOW_MS
): { allowed: boolean; remaining: number } {
  const now = Date.now();
  let timestamps = buckets.get(key);

  if (!timestamps) {
    timestamps = [now];
    buckets.set(key, timestamps);
    return { allowed: true, remaining: limit - 1 };
  }

  // Prune timestamps outside the rolling window.
  timestamps = timestamps.filter(t => now - t < windowMs);

  if (timestamps.length >= limit) {
    buckets.set(key, timestamps);
    return { allowed: false, remaining: 0 };
  }

  timestamps.push(now);
  buckets.set(key, timestamps);
  return { allowed: true, remaining: limit - timestamps.length };
}