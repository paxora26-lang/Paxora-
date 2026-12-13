import { getAuthAccessToken } from './supabaseClient';

const DEFAULT_TIMEOUT_MS = 15000;
const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL || '').trim().replace(/\/+$/, '');

/** @typedef {Error & { status?: number, code?: string | null, data?: unknown }} ApiError */

/**
 * Resolves relative `/api/...` paths against optional `VITE_API_BASE_URL`
 * for split frontend/backend deployments, defaulting to same-origin.
 * @param {string} path
 * @returns {string}
 */
export function resolveApiUrl(path) {
  if (!API_BASE_URL || /^https?:\/\//i.test(path)) return path;
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  return `${API_BASE_URL}${normalizedPath}`;
}

/**
 * @param {string} path
 * @param {RequestInit & { timeoutMs?: number, skipAuth?: boolean }} [options]
 */
export async function apiFetch(path, options = {}) {
  const { timeoutMs = DEFAULT_TIMEOUT_MS, skipAuth = false, ...fetchOptions } = options;
  const token = skipAuth ? null : await getAuthAccessToken();
  const headers = {
    'Content-Type': 'application/json',
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...(fetchOptions.headers || {}),
  };

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  let resp;
  try {
    resp = await fetch(resolveApiUrl(path), {
      ...fetchOptions,
      headers,
      signal: fetchOptions.signal || controller.signal,
    });
  } catch (err) {
    clearTimeout(timer);
    if (err?.name === 'AbortError') {
      /** @type {ApiError} */
      const timeoutErr = new Error('Request timed out. Please check your connection and try again.');
      timeoutErr.code = 'TIMEOUT';
      throw timeoutErr;
    }
    throw err;
  }
  clearTimeout(timer);

  const text = await resp.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = { error: text || `Request failed with status ${resp.status}` };
  }

  if (!resp.ok) {
    /** @type {ApiError} */
    const err = new Error(data?.error || `Request failed (${resp.status})`);
    err.status = resp.status;
    err.code = data?.code || null;
    err.data = data;
    throw err;
  }

  return data;
}
