import React, { useEffect } from 'react';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useSessions } from '@/hooks/useSessions';

/**
 * A reusable session dropdown that always pulls from the Sessions table.
 * Falls back to hardcoded sessions if Sessions table is empty.
 */
export default function SessionSelect({ value, onValueChange, className = '' }) {
  const { sessions, activeSessionName } = useSessions();

  const FALLBACK = ['2023/2024', '2024/2025', '2025/2026'];
  const items = sessions.length > 0
    ? sessions.map(s => s.name)
    : FALLBACK;

  const effectiveValue = value || activeSessionName;

  // Sync the default value into the parent form when it's not yet set
  useEffect(() => {
    if (!value && activeSessionName && onValueChange) {
      onValueChange(activeSessionName);
    }
  }, [activeSessionName]);  

  return (
    <Select value={effectiveValue} onValueChange={onValueChange}>
      <SelectTrigger className={className}>
        <SelectValue placeholder="Select session" />
      </SelectTrigger>
      <SelectContent className="max-h-60 overflow-y-auto">
        {items.map(s => (
          <SelectItem key={s} value={s}>{s}</SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}