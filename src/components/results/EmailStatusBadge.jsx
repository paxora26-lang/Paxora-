import React, { useEffect, useState } from 'react';
import { MailCheck, MailWarning } from 'lucide-react';
import { apiFetch } from '@/lib/apiClient';

/**
 * EmailStatusBadge — reports live server email transport status from /api/health.
 */
export default function EmailStatusBadge() {
  const [configured, setConfigured] = useState(null);

  useEffect(() => {
    let active = true;
    apiFetch('/api/health', { method: 'GET', skipAuth: true })
      .then((data) => {
        if (active) setConfigured(Boolean(data?.integrations?.email));
      })
      .catch(() => {
        if (active) setConfigured(false);
      });
    return () => {
      active = false;
    };
  }, []);

  if (configured === false) {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-50 px-2.5 py-1 text-xs font-medium text-amber-700">
        <MailWarning className="w-3.5 h-3.5" />
        Email not configured
      </span>
    );
  }

  return (
    <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-medium text-emerald-700">
      <MailCheck className="w-3.5 h-3.5" />
      {configured === null ? 'Checking email…' : 'Email enabled'}
    </span>
  );
}