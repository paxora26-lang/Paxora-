import { useEffect, useRef } from 'react';
import { toast } from 'sonner';

function isMobileTouchDevice() {
  if (typeof window === 'undefined') return false;
  const isTouch = 'ontouchstart' in window || (navigator.maxTouchPoints || 0) > 0;
  const isMobileViewport = window.matchMedia('(max-width: 1023px)').matches;
  return isTouch && isMobileViewport;
}

// A "root" is the app entry or any portal index (/admin, /staff, /student,
// /parent, /superadmin) — i.e. a single-segment path. At these routes the
// hardware back would otherwise exit the WebView.
function isPortalRoot(pathname) {
  return pathname.split('/').filter(Boolean).length <= 1;
}

/**
 * useAndroidBackHandler — intercepts the native Android hardware back button.
 *
 * Inside a WebView the back button triggers `history.back()`, which fires a
 * `popstate` event that react-router-dom already turns into a route pop. This
 * hook only intervenes at the edge case: when the user is at a portal root
 * with no app history left to pop, where the back button would otherwise exit
 * the WebView. In that case it keeps the user in the app and prompts "Press
 * back again to exit"; a second press within 2s confirms the exit (via a
 * native bridge if present).
 *
 * Only active on mobile touch devices (real WebView), so desktop browsers
 * keep their normal back behavior.
 */
export function useAndroidBackHandler() {
  const lastExitPrompt = useRef(0);

  useEffect(() => {
    if (!isMobileTouchDevice()) return;

    // Push a guard entry at a root page with no history so the FIRST hardware
    // back fires popstate (interceptable) instead of exiting the WebView.
    const pushGuard = () => {
      const st = window.history.state || {};
      window.history.pushState({ ...st, idx: (st.idx ?? 0) + 1 }, '', window.location.href);
    };
    if (isPortalRoot(window.location.pathname) && (window.history.state?.idx ?? 0) === 0) {
      pushGuard();
    }

    const onPopState = () => {
      // In-app back (non-root, or root with history left) — let react-router
      // handle the pop naturally.
      if (!isPortalRoot(window.location.pathname)) return;
      if ((window.history.state?.idx ?? 0) > 0) return;

      // At a portal root with no history — back would exit. Prompt instead.
      const now = Date.now();
      if (now - lastExitPrompt.current < 2000) {
        lastExitPrompt.current = 0;
        if (typeof window.AndroidBridge?.exit === 'function') {
          window.AndroidBridge.exit();
        }
        // else: don't re-push, so the next back exits the WebView.
      } else {
        lastExitPrompt.current = now;
        pushGuard();
        toast('Press back again to exit');
      }
    };

    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);
}