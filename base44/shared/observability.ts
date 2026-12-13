// ─────────────────────────────────────────────────────────────────────────
// Lightweight observability — logs significant infrastructure events to
// the SystemLog entity.
//
// Only use for RARE events (outages, state transitions) to avoid write
// amplification.  Non-blocking: never throws or breaks the caller — if
// the log write fails, the event is silently dropped.
// ─────────────────────────────────────────────────────────────────────────

export async function logSystemEvent(
  svc: any,
  event: {
    level: 'error' | 'warning' | 'info';
    source: string;
    message: string;
    details?: string;
    school_id?: string;
  }
): Promise<void> {
  try {
    await svc.entities.SystemLog.create({
      level: event.level,
      source: event.source,
      message: event.message,
      details: event.details || '',
      school_id: event.school_id || '',
    });
  } catch {
    // Observability must never break the app — swallow errors silently.
  }
}

// Throttle helper — ensures we don't log the same event more than once
// per THROTTLE_MS.  Returns true if the event should be logged.
const lastLogTime = new Map<string, number>();
const THROTTLE_MS = 60_000; // 1 minute

export function shouldLog(eventKey: string): boolean {
  const now = Date.now();
  const last = lastLogTime.get(eventKey) || 0;
  if (now - last < THROTTLE_MS) return false;
  lastLogTime.set(eventKey, now);
  return true;
}