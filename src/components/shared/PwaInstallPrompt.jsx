import React, { useEffect, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Zap, X, Share, Plus } from 'lucide-react';

// Shows a bottom-sheet PWA install prompt 2 seconds after a first-time mobile
// visitor loads the app. On Android/Chrome it triggers the native install
// (beforeinstallprompt); on iOS it shows "Add to Home Screen" instructions.
// Gated by localStorage so it appears only once per user (dismissed or installed).

const DISMISSED_KEY = 'pwa_install_dismissed';
const INSTALLED_KEY = 'pwa_installed';

export default function PwaInstallPrompt() {
  const [visible, setVisible] = useState(false);
  const [isIOS, setIsIOS] = useState(false);
  const deferredRef = useRef(null);

  useEffect(() => {
    // Already dismissed or installed — never show again.
    if (localStorage.getItem(DISMISSED_KEY) || localStorage.getItem(INSTALLED_KEY)) return;
    // Already running as an installed PWA — don't prompt.
    if (window.matchMedia('(display-mode: standalone)').matches) return;

    const ua = navigator.userAgent || '';
    const isMobile = /android|iphone|ipad|ipod|mobile/i.test(ua);
    if (!isMobile) return; // phone-only, per request

    const ios = /iphone|ipad|ipod/i.test(ua) && !/crios|fxios/i.test(ua);
    setIsIOS(ios);

    const onBeforeInstall = (e) => {
      e.preventDefault();
      deferredRef.current = e;
    };
    const onInstalled = () => {
      localStorage.setItem(INSTALLED_KEY, '1');
      setVisible(false);
    };

    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    window.addEventListener('appinstalled', onInstalled);

    // Show 2s after load. iOS shows instructions; others show only if the
    // browser has signaled the app is installable (deferred prompt captured).
    const timer = setTimeout(() => {
      if (ios || deferredRef.current) setVisible(true);
    }, 2000);

    return () => {
      clearTimeout(timer);
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, []);

  const dismiss = () => {
    localStorage.setItem(DISMISSED_KEY, '1');
    setVisible(false);
  };

  const handleInstall = async () => {
    const dp = deferredRef.current;
    if (dp) {
      dp.prompt();
      try {
        const { outcome } = await dp.userChoice;
        if (outcome === 'accepted') localStorage.setItem(INSTALLED_KEY, '1');
      } catch { /* ignore */ }
      deferredRef.current = null;
      setVisible(false);
    } else {
      // iOS (no native prompt) — instructions already visible, just close.
      dismiss();
    }
  };

  return (
    <AnimatePresence>
      {visible && (
        <motion.div
          className="fixed inset-0 z-[100] flex items-end justify-center bg-black/40 px-4 pb-6 safe-area-bottom"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={dismiss}
        >
          <motion.div
            className="relative w-full max-w-sm bg-white rounded-3xl p-6 shadow-2xl"
            initial={{ y: 64, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: 64, opacity: 0 }}
            transition={{ type: 'spring', stiffness: 300, damping: 30 }}
            onClick={(e) => e.stopPropagation()}
          >
            <button
              onClick={dismiss}
              aria-label="Close"
              className="absolute top-4 right-4 w-8 h-8 flex items-center justify-center rounded-full text-gray-400 hover:text-gray-600 transition-colors"
            >
              <X className="w-5 h-5" />
            </button>

            <div className="flex flex-col items-center text-center pt-2">
              <div className="w-16 h-16 rounded-2xl bg-gradient-to-br from-green-500 to-emerald-600 flex items-center justify-center mb-4 shadow-lg shadow-green-500/30">
                <Zap className="w-8 h-8 text-white" fill="white" />
              </div>

              <h2 className="text-lg font-bold text-black">Install PaxoraEdu</h2>
              <p className="text-sm text-gray-600 mt-2 leading-relaxed">
                Add the app to your home screen for instant access to your school portal.
              </p>

              {isIOS && (
                <div className="mt-4 w-full rounded-xl bg-gray-50 p-3 text-left text-xs text-gray-600 space-y-1.5">
                  <p className="flex items-center gap-2">
                    <Share className="w-3.5 h-3.5 shrink-0" /> Tap the Share button in Safari
                  </p>
                  <p className="flex items-center gap-2">
                    <Plus className="w-3.5 h-3.5 shrink-0" /> Choose “Add to Home Screen”
                  </p>
                </div>
              )}

              <button
                onClick={handleInstall}
                className="mt-5 w-full h-12 rounded-full bg-black text-white text-sm font-semibold active:scale-[0.98] transition"
              >
                {isIOS ? 'Got it' : 'Install App'}
              </button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}