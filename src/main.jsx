import React from 'react'
import ReactDOM from 'react-dom/client'
import App from '@/App.jsx'
import '@/index.css'
import { applyThemeColor } from '@/lib/themeColor'

// Apply the last-saved brand theme colors synchronously, before React renders,
// so the saved colors appear immediately on load instead of after the
// settings fetch resolves — but ONLY when a school session is actually
// active. Without this guard, a logged-out school's saved colors would
// leak onto the public login screen on reload.
try {
  const sessionRaw = localStorage.getItem('school_auth_user')
  if (sessionRaw) {
    const session = JSON.parse(sessionRaw)
    const cached = JSON.parse(localStorage.getItem('schoolThemeCache') || 'null')
    // Only apply the cached theme if it belongs to the SAME school as the
    // active session — otherwise a stale cache from a previous school
    // (or a previously-changed color) would flash the wrong colors on reload.
    if (cached && session?.school_id && cached.schoolId === session.school_id) {
      applyThemeColor(cached.primary, cached.secondary)
    }
  }
} catch { /* ignore */ }

// ── System dark mode sync ────────────────────────────────────────────
// Mirror the OS color-scheme preference onto the .dark class so the
// Tailwind dark tokens apply automatically (Android WebView / native).
try {
  const mql = window.matchMedia('(prefers-color-scheme: dark)');
  const applyDark = (isDark) => document.documentElement.classList.toggle('dark', isDark);
  applyDark(mql.matches);
  mql.addEventListener('change', (e) => applyDark(e.matches));
} catch { /* matchMedia unavailable — ignore */ }

// ── Global dynamic-import failure handler ────────────────────────────
// "Failed to fetch dynamically imported module" errors can escape React's
// ErrorBoundary in some cases (the rejection happens outside the render
// cycle), leaving a blank page. Catch them here and reload once so the
// browser re-fetches a fresh module graph. A sessionStorage guard
// prevents infinite reload loops.
function isDynamicImportError(err) {
  const msg = (err?.message || String(err || '')).toLowerCase();
  return msg.includes('failed to fetch dynamically imported module') ||
         msg.includes('importing a module script failed') ||
         msg.includes('error loading dynamically imported module');
}

function handleImportFailure() {
  try {
    const last = sessionStorage.getItem('global-import-reload');
    const now = Date.now();
    if (!last || now - parseInt(last, 10) > 5000) {
      sessionStorage.setItem('global-import-reload', String(now));
      window.location.reload();
    }
  } catch { /* ignore */ }
}

window.addEventListener('error', (e) => {
  if (isDynamicImportError(e.error || e.message)) handleImportFailure();
});
window.addEventListener('unhandledrejection', (e) => {
  if (isDynamicImportError(e.reason)) handleImportFailure();
});

ReactDOM.createRoot(document.getElementById('root')).render(
  <App />
)