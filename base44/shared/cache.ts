// ─────────────────────────────────────────────────────────────────────────
// In-memory TTL cache for reference data.
//
// Reference entities (Class, Subject, Department, Branch, Session,
// SchoolSettings) change rarely but are queried on every page load.  A
// short-lived cache eliminates redundant database hits during traffic
// bursts — e.g. 1,000 students logging in simultaneously all fetch the
// same class list.
//
// In a serverless environment each instance has its own cache, so this
// deduplicates requests within a single instance burst rather than across
// the whole fleet.  That is exactly where the load spike hits, so the
// cache is highly effective at reducing database pressure.
//
// Safety:
//   • Only reference entities are cached — NEVER user-specific data.
//   • TTL is short (60s) so stale data is self-correcting.
//   • supabaseWrite invalidates the affected entity on every write.
//   • The caller always falls back to the database on a cache miss.
// ─────────────────────────────────────────────────────────────────────────

const DEFAULT_TTL_MS = 30_000; // 30 seconds — short enough to self-heal stale per-instance caches

interface CacheEntry {
  data: any;
  expires: number;
}

const cache = new Map<string, CacheEntry>();

// Entities safe to cache — small, rarely-changing reference data.
// NEVER add user-specific or frequently-written entities here.
const CACHEABLE_ENTITIES = new Set([
  'Class', 'Subject', 'Department', 'Branch', 'Session', 'SchoolSettings',
]);

export function isCacheable(entity: string): boolean {
  return CACHEABLE_ENTITIES.has(entity);
}

export function cacheKey(
  entity: string,
  filter: Record<string, any>,
  sort?: string,
  limit?: number,
  skip?: number
): string {
  return `${entity}:${JSON.stringify(filter)}:${sort || ''}:${limit || ''}:${skip || 0}`;
}

export function getCache(key: string): any | null {
  const entry = cache.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expires) {
    cache.delete(key);
    return null;
  }
  return entry.data;
}

export function setCache(key: string, data: any, ttlMs = DEFAULT_TTL_MS): void {
  // Cap the cache size to prevent unbounded growth in long-lived instances.
  if (cache.size > 500) {
    // Evict the oldest entries (simple LRU-ish: clear first 100).
    const keys = Array.from(cache.keys()).slice(0, 100);
    for (const k of keys) cache.delete(k);
  }
  cache.set(key, { data, expires: Date.now() + ttlMs });
}

// Invalidate all cached entries for an entity — called on every write.
export function invalidateEntity(entity: string): void {
  const prefix = `${entity}:`;
  for (const key of Array.from(cache.keys())) {
    if (key.startsWith(prefix)) cache.delete(key);
  }
}

// ── Read-your-writes tracking ───────────────────────────────────────────
// After a write, we set a short-lived flag so the next read on the same
// instance knows to merge Base44 records into the Supabase result.  This
// closes the stale-read window when the 500ms blocking sync times out:
// the new record is in Base44 but not yet in Supabase, so the merge adds
// it to the result.  The 5s window covers the typical refetch-after-write
// pattern.  Per-instance only — but the blocking sync handles cross-
// instance cases in the vast majority of writes.
const RECENT_WRITE_TTL_MS = 5_000;

export function setRecentWrite(entity: string, schoolId: string): void {
  cache.set(`recent_write:${entity}:${schoolId}`, {
    data: true,
    expires: Date.now() + RECENT_WRITE_TTL_MS,
  });
}

export function hasRecentWrite(entity: string, schoolId: string): boolean {
  const key = `recent_write:${entity}:${schoolId}`;
  const entry = cache.get(key);
  if (!entry) return false;
  if (Date.now() > entry.expires) {
    cache.delete(key);
    return false;
  }
  return true;
}