import { clearThemeColor } from './themeColor';

/**
 * Generates a tenant-isolated React Query cache key so cached records
 * from one school can never be served when switching sessions or schools.
 * @param {string | null | undefined} schoolId
 * @param {...unknown} parts
 * @returns {unknown[]}
 */
export function tenantKey(schoolId, ...parts) {
  return ['tenant', schoolId || 'none', ...parts];
}

/**
 * Clears all client-side caches, query caches, and school-specific theme
 * storage on login, logout, or session invalidation.
 * @param {{ clear: () => void } | null | undefined} queryClient
 */
export function clearTenantClientState(queryClient) {
  try {
    if (queryClient && typeof queryClient.clear === 'function') {
      queryClient.clear();
    }
  } catch { /* ignore */ }

  clearThemeColor();

  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem('schoolThemeCache');
    }
  } catch { /* ignore */ }

  try {
    if (typeof sessionStorage !== 'undefined') {
      const keysToRemove = [];
      for (let i = 0; i < sessionStorage.length; i++) {
        const k = sessionStorage.key(i);
        if (k && (k.startsWith('paxora_cache_') || k.startsWith('paxora_google_'))) {
          keysToRemove.push(k);
        }
      }
      for (const k of keysToRemove) {
        sessionStorage.removeItem(k);
      }
    }
  } catch { /* ignore */ }
}
