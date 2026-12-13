import { useQuery } from '@tanstack/react-query';
import { base44 } from '@/api/base44Client';

export function useSessions() {
  const { data: sessions = [], isLoading } = useQuery({
    queryKey: ['sessions'],
    queryFn: () => base44.entities.Session.list('name', 100),
    staleTime: 60000,
  });

  const activeSession = sessions.find(s => s.is_active) || sessions[0] || null;
  const activeSessionName = activeSession?.name || '2024/2025';

  return { sessions, activeSession, activeSessionName, isLoading };
}