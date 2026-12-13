/**
 * Simple hook to wrap async operations with error handling + logging.
 * Returns { run, loading, error }
 */
import { useState, useCallback } from 'react';
import { logError } from '@/lib/systemLogger';
import { toast } from 'sonner';

export function useAsyncOp(source) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  const run = useCallback(
    /**
     * @param {() => Promise<any>} fn
     * @param {{ onSuccess?: (result: any) => void, onError?: (err: any) => void, successMsg?: string, errorMsg?: string }} [options]
     */
    async (fn, { onSuccess, onError, successMsg, errorMsg } = {}) => {
    setLoading(true);
    setError(null);
    try {
      const result = await fn();
      if (successMsg) toast.success(successMsg);
      if (onSuccess) onSuccess(result);
      return result;
    } catch (err) {
      const msg = err?.message || 'An unexpected error occurred';
      setError(msg);
      logError(source, msg, err?.stack || '');
      if (onError) {
        onError(err);
      } else {
        toast.error(errorMsg || msg);
      }
      return null;
    } finally {
      setLoading(false);
    }
  }, [source]);

  return { run, loading, error, clearError: () => setError(null) };
}