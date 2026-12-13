import React, { useState, useRef } from 'react';
import { Loader2, ArrowDown } from 'lucide-react';

const THRESHOLD = 70;

// Mobile pull-to-refresh wrapper. Renders a pull indicator above a scrollable
// container; when the user pulls down from the top and releases past the
// threshold, onRefresh is called (used to refetch dashboard data).
export default function PullToRefresh({ onRefresh, className = '', children }) {
  const [pull, setPull] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const startY = useRef(null);
  const scrollRef = useRef(null);

  const onTouchStart = (e) => {
    e.stopPropagation();
    if (scrollRef.current && scrollRef.current.scrollTop <= 0) {
      startY.current = e.touches[0].clientY;
    } else {
      startY.current = null;
    }
  };

  const onTouchMove = (e) => {
    e.stopPropagation();
    if (startY.current === null || refreshing) return;
    const delta = e.touches[0].clientY - startY.current;
    if (delta > 0) setPull(Math.min(delta * 0.5, 100));
  };

  const onTouchEnd = async (e) => {
    if (e) e.stopPropagation();
    if (startY.current === null) return;
    if (pull >= THRESHOLD && !refreshing) {
      setRefreshing(true);
      setPull(THRESHOLD);
      try {
        await onRefresh?.();
      } finally {
        setRefreshing(false);
        setPull(0);
      }
    } else {
      setPull(0);
    }
    startY.current = null;
  };

  const indicatorHeight = refreshing ? THRESHOLD : pull;

  return (
    <div className="relative flex flex-1 min-h-0 min-w-0 w-full flex-col overflow-hidden">
      <div
        style={{
          height: indicatorHeight,
          transition: refreshing ? 'none' : 'height 0.2s ease',
        }}
        className="flex items-center justify-center overflow-hidden shrink-0"
      >
        {refreshing ? (
          <Loader2 className="w-6 h-6 text-primary animate-spin" />
        ) : pull > 8 ? (
          <ArrowDown
            className="w-5 h-5 text-muted-foreground transition-transform duration-150"
            style={{ transform: `rotate(${pull >= THRESHOLD ? 180 : 0}deg)` }}
          />
        ) : null}
      </div>
      <div
        ref={scrollRef}
        onTouchStart={onTouchStart}
        onTouchMove={onTouchMove}
        onTouchEnd={onTouchEnd}
        className={`flex-1 min-h-0 min-w-0 w-full overflow-y-auto overflow-x-hidden overscroll-none no-scrollbar ${className}`}
      >
        {children}
      </div>
    </div>
  );
}