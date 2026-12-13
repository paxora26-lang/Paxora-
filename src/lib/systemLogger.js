/**
 * Global system logger — silently logs errors/warnings to SystemLog entity.
 * Never throws; logging failures are swallowed so the app never crashes.
 */
import { base44 } from '@/api/base44Client';

let _pendingLogs = [];
let _flushTimer = null;

async function flush() {
  if (_pendingLogs.length === 0) return;
  const batch = _pendingLogs.splice(0, _pendingLogs.length);
  try {
    await Promise.all(
      batch.map(entry => base44.entities.SystemLog.create(entry))
    );
  } catch {
    // swallow — logging must never break the app
  }
}

function scheduleFlush() {
  if (_flushTimer) return;
  _flushTimer = setTimeout(() => {
    _flushTimer = null;
    flush();
  }, 2000); // batch writes every 2s
}

function getUserContext() {
  try {
    const stored = localStorage.getItem('school_auth_user');
    if (stored) {
      const u = JSON.parse(stored);
      return { user_role: u.role || '', user_id: u.id || '' };
    }
  } catch {}
  return { user_role: '', user_id: '' };
}

export function logError(source, message, details = '') {
  const ctx = getUserContext();
  _pendingLogs.push({
    level: 'error',
    source,
    message: String(message).slice(0, 500),
    details: String(details).slice(0, 1000),
    ...ctx,
  });
  scheduleFlush();
}

export function logWarning(source, message, details = '') {
  const ctx = getUserContext();
  _pendingLogs.push({
    level: 'warning',
    source,
    message: String(message).slice(0, 500),
    details: String(details).slice(0, 1000),
    ...ctx,
  });
  scheduleFlush();
}

export function logInfo(source, message) {
  const ctx = getUserContext();
  _pendingLogs.push({
    level: 'info',
    source,
    message: String(message).slice(0, 500),
    details: '',
    ...ctx,
  });
  scheduleFlush();
}