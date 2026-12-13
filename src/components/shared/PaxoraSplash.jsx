import React, { useEffect, useState } from 'react';

const SPLASH_SEEN_KEY = 'paxora_splash_seen';

function shouldShowInitialSplash() {
  if (typeof window === 'undefined') return false;
  try {
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      return false;
    }
    const params = new URLSearchParams(window.location.search);
    if (params.get('autostart') === '1') {
      return false;
    }
    if (window.sessionStorage.getItem(SPLASH_SEEN_KEY) === '1') {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

/**
 * Brief, native-feeling PaxoraEdu opening sequence (< 900ms total).
 * Respects `prefers-reduced-motion`, skips on `?autostart=1`, plays once per session,
 * and allows immediate tap/click dismissal while never blocking exit pointer events.
 */
export default function PaxoraSplash() {
  const [visible, setVisible] = useState(shouldShowInitialSplash);
  const [exiting, setExiting] = useState(false);

  useEffect(() => {
    if (!visible) return;
    try {
      window.sessionStorage.setItem(SPLASH_SEEN_KEY, '1');
    } catch {
      /* ignore storage errors */
    }

    const exitTimer = window.setTimeout(() => setExiting(true), 620);
    const hideTimer = window.setTimeout(() => setVisible(false), 880);

    return () => {
      window.clearTimeout(exitTimer);
      window.clearTimeout(hideTimer);
    };
  }, [visible]);

  if (!visible) return null;

  const dismissNow = () => {
    setExiting(true);
    window.setTimeout(() => setVisible(false), 180);
  };

  return (
    <div
      role="status"
      aria-label="Loading PaxoraEdu"
      onClick={dismissNow}
      className={`fixed inset-0 z-[100] flex flex-col items-center justify-center bg-slate-950 text-white select-none transition-all duration-300 ease-out ${
        exiting ? 'opacity-0 scale-[1.015] pointer-events-none' : 'opacity-100 scale-100'
      }`}
    >
      <div className="paxora-splash-crest flex flex-col items-center text-center px-6">
        <div className="relative mb-5">
          <div className="w-16 h-16 rounded-2xl bg-gradient-to-br from-blue-600 via-blue-700 to-slate-900 border border-white/15 shadow-2xl shadow-blue-950/60 flex items-center justify-center">
            <svg
              viewBox="0 0 36 36"
              fill="none"
              xmlns="http://www.w3.org/2000/svg"
              className="w-9 h-9"
              aria-hidden="true"
            >
              <path
                d="M18 5L4 11.5L18 18L32 11.5L18 5Z"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                className="text-white"
              />
              <path
                d="M9 14.5V23.5C9 26.2 13 29 18 29C23 29 27 26.2 27 23.5V14.5"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                className="text-blue-200"
              />
              <path
                d="M30 13V22"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                className="text-amber-400"
              />
            </svg>
          </div>
        </div>

        <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-white">
          PaxoraEdu
        </h1>
        <p className="mt-1.5 text-[11px] font-medium uppercase tracking-[0.22em] text-slate-400">
          School Operating Platform
        </p>

        <div className="mt-6 w-28 h-[2px] rounded-full bg-white/10 overflow-hidden">
          <div className="h-full bg-gradient-to-r from-blue-400 to-amber-400 paxora-splash-bar" />
        </div>
      </div>
    </div>
  );
}
