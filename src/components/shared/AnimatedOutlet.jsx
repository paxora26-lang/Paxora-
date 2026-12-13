import React, { useRef } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';

// Wraps <Outlet/> with a direction-aware, hardware-accelerated slide
// transition keyed to the route path. Deeper navigations (push) slide the
// new screen in from the right (right→left); shallower navigations (back/pop)
// slide it in from the left (left→right) — mimicking native mobile navigation.
export default function AnimatedOutlet() {
  const location = useLocation();
  const prevDepth = useRef(location.pathname.split('/').filter(Boolean).length);

  const depth = location.pathname.split('/').filter(Boolean).length;
  // push when staying at the same depth or going deeper; pop when going back.
  const isPush = depth >= prevDepth.current;
  prevDepth.current = depth;

  const variants = {
    enter: (push) => ({ opacity: 0, x: push ? 28 : -28 }),
    center: { opacity: 1, x: 0 },
    exit: (push) => ({ opacity: 0, x: push ? -28 : 28 }),
  };

  return (
    <AnimatePresence mode="wait" initial={false} custom={isPush}>
      <motion.div
        key={location.pathname}
        custom={isPush}
        initial="enter"
        animate="center"
        exit="exit"
        variants={variants}
        transition={{ duration: 0.24, ease: [0.4, 0, 0.2, 1] }}
        style={{ willChange: 'transform, opacity' }}
      >
        <Outlet />
      </motion.div>
    </AnimatePresence>
  );
}