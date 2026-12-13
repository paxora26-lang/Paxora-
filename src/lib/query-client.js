import { QueryClient } from '@tanstack/react-query';
import { logError } from '@/lib/systemLogger';

// Tuned for a school with ~1500 students, ~1500 parents, ~80 staff.
// Data is rarely updated mid-session, so we cache aggressively.
export const queryClientInstance = new QueryClient({
  defaultOptions: {
    queries: {
      refetchOnWindowFocus: false,
      retry: 1,
      staleTime: 5 * 60 * 1000,   // data fresh for 5 min — avoids re-fetching on every mount
      gcTime: 15 * 60 * 1000,     // keep unused cache for 15 min
    },
  },
  // Silently log all query/mutation errors to SystemLog
  mutationCache: undefined,
  queryCache: undefined,
});

// Global error handler — logs failed queries to SystemLog
queryClientInstance.getQueryCache().subscribe(event => {
  if (event.type === 'updated' && event.query.state.status === 'error') {
    const err = event.query.state.error;
    logError(
      `Query:${String(event.query.queryKey?.[0] || 'unknown')}`,
      err?.message || 'Query failed',
      ''
    );
  }
});