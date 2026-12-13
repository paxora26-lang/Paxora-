import { useState, useEffect, useCallback, useRef } from 'react';
import { toast } from 'sonner';
import { apiFetch } from '@/lib/apiClient';

export function useGoogleMeet() {
  const [connected, setConnected] = useState(null);
  const [generating, setGenerating] = useState(false);
  const checkingRef = useRef(false);

  const checkConnection = useCallback(async () => {
    if (checkingRef.current) return;
    checkingRef.current = true;
    try {
      const data = await apiFetch('/api/meet/status', { method: 'GET' });
      setConnected(Boolean(data?.connected));
    } catch {
      setConnected(false);
    } finally {
      checkingRef.current = false;
    }
  }, []);

  useEffect(() => {
    checkConnection();
  }, [checkConnection]);

  const connect = useCallback(async () => {
    toast.info('Google Workspace Calendar OAuth is not configured on this deployment. Paste a Meet link manually below.');
  }, []);

  const disconnect = useCallback(async () => {
    setConnected(false);
  }, []);

  const createMeet = useCallback(async (sessionData) => {
    setGenerating(true);
    try {
      const data = await apiFetch('/api/meet/create', {
        method: 'POST',
        body: JSON.stringify(sessionData),
      });
      return data?.meet_url || null;
    } catch (err) {
      toast.error(err?.message || 'Unable to generate Google Meet link');
      return null;
    } finally {
      setGenerating(false);
    }
  }, []);

  return { connected, generating, connect, disconnect, createMeet, checkConnection };
}