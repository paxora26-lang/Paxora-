import React, { useState, useRef, useEffect, useLayoutEffect, Suspense } from 'react';
import { useOutlet, useLocation } from 'react-router-dom';
import { motion } from 'framer-motion';
import ErrorBoundary from '@/components/ErrorBoundary';

const Spinner = () => (
  <div className="flex items-center justify-center min-h-[300px]">
    <div className="w-8 h-8 border-4 border-muted border-t-primary rounded-full animate-spin"></div>
  </div>
);

// Keep-alive outlet: caches the rendered route elements for the supplied tab
// paths so their internal state (form inputs, expansions, scroll) survives
// switching away and back — mimicking native tab preservation. Non-kept
// routes render normally with a slide-in transition.
export default function KeepAliveOutlet({ keepPaths = [] }) {
  const location = useLocation();
  const outlet = useOutlet();
  const [cache, setCache] = useState({});
  const scrollPositions = useRef({});
  const scrollContainerRef = useRef(null);
  const rootRef = useRef(null);

  // Find the scrollable ancestor (PullToRefresh's scroll container) on mount
  useLayoutEffect(() => {
    let el = rootRef.current?.parentElement;
    while (el) {
      const style = window.getComputedStyle(el);
      if (style.overflowY === 'auto' || style.overflowY === 'scroll') {
        scrollContainerRef.current = el;
        break;
      }
      el = el.parentElement;
    }
  }, []);

  // Track scroll position per path so we can restore it on tab switch
  useEffect(() => {
    const container = scrollContainerRef.current;
    if (!container) return;
    const handleScroll = () => {
      scrollPositions.current[location.pathname] = container.scrollTop;
    };
    container.addEventListener('scroll', handleScroll, { passive: true });
    return () => container.removeEventListener('scroll', handleScroll);
  }, [location.pathname]);

  // Restore scroll position when switching to a kept tab
  useLayoutEffect(() => {
    const container = scrollContainerRef.current;
    if (!container) return;
    const saved = scrollPositions.current[location.pathname] ?? 0;
    requestAnimationFrame(() => { container.scrollTop = saved; });
  }, [location.pathname]);

  const isKept = keepPaths.includes(location.pathname);
  const outletRef = useRef(outlet);
  outletRef.current = outlet;

  useLayoutEffect(() => {
    if (isKept && !(location.pathname in cache)) {
      setCache(prev => (location.pathname in prev ? prev : { ...prev, [location.pathname]: outletRef.current }));
    }
  }, [isKept, location.pathname, cache]);

  return (
    <div ref={rootRef}>
      {Object.entries(cache).map(([path, el]) => {
        const active = path === location.pathname;
        return (
          <div key={path} style={{ display: active ? 'block' : 'none' }}>
            <ErrorBoundary source="KeepAliveOutlet" fallbackMessage="This page encountered an error.">
              <Suspense fallback={<Spinner />}>
                {el}
              </Suspense>
            </ErrorBoundary>
          </div>
        );
      })}
      {!isKept && (
        <motion.div
          key={location.pathname}
          initial={{ opacity: 0, x: 20 }}
          animate={{ opacity: 1, x: 0 }}
          transition={{ duration: 0.22, ease: [0.4, 0, 0.2, 1] }}
        >
          <ErrorBoundary source="KeepAliveOutlet" fallbackMessage="This page encountered an error.">
            <Suspense fallback={<Spinner />}>
              {outlet}
            </Suspense>
          </ErrorBoundary>
        </motion.div>
      )}
    </div>
  );
}