import React from 'react';
import { useLocation } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { useIsMobile } from '@/hooks/use-mobile';

/**
 * PageTransition — wraps the Routes tree with a Framer Motion AnimatePresence
 * that adds a horizontal slide-in/slide-out animation on cross-portal route
 * changes (e.g. /student → /parent).
 *
 * Only activates when useIsMobile() is true, preserving the desktop layout
 * (which already animates within-portal transitions via AnimatedOutlet).
 *
 * The motion.div is keyed by the first path segment (the "portal" segment)
 * so that within-portal navigations (e.g. /admin → /admin/students) do NOT
 * remount the layout — those are handled by the in-portal AnimatedOutlet /
 * KeepAliveOutlet. Only portal-level switches trigger this transition.
 */
export default function PageTransition({ children }) {
  const isMobile = useIsMobile();
  const location = useLocation();
  const portalKey = location.pathname.split('/').filter(Boolean)[0] || 'root';

  if (!isMobile) return children;

  return (
    <AnimatePresence mode="wait">
      <motion.div
        key={portalKey}
        initial={{ opacity: 0, x: 24 }}
        animate={{ opacity: 1, x: 0 }}
        exit={{ opacity: 0, x: -24 }}
        transition={{ duration: 0.24, ease: [0.4, 0, 0.2, 1] }}
        style={{ willChange: 'transform, opacity' }}
      >
        {children}
      </motion.div>
    </AnimatePresence>
  );
}