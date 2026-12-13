import React from 'react';
import { WARNING_STYLES } from '@/lib/subscriptionLimits';

/**
 * A compact progress bar showing current usage vs limit.
 *
 * Props:
 *  - current: number  (current usage)
 *  - max: number     (configured limit)
 *  - label: string   (resource label, e.g. "Students")
 *  - icon: React component (optional)
 *  - compact: boolean (renders inline without label, for table cells)
 */
export default function UsageProgress({ current = 0, max = 0, label, icon: Icon, compact = false }) {
  const pct = max > 0 ? Math.min(100, Math.round((current / max) * 100)) : 0;
  let level = 'normal';
  if (pct >= 100) level = 'exceeded';
  else if (pct >= 90) level = 'critical';
  else if (pct >= 80) level = 'warning';

  const style = WARNING_STYLES[level];

  if (compact) {
    return (
      <div className="flex items-center gap-2">
        <div className="flex-1 h-2 rounded-full bg-muted overflow-hidden min-w-[60px]">
          <div className={`h-full rounded-full transition-all ${style.bar}`} style={{ width: `${pct}%` }} />
        </div>
        <span className={`text-xs font-medium whitespace-nowrap ${style.text}`}>
          {current} / {max}
        </span>
      </div>
    );
  }

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between text-sm">
        <span className="flex items-center gap-2 text-foreground font-medium">
          {Icon && <Icon className="w-4 h-4 text-muted-foreground" />}
          {label}
        </span>
        <span className="text-muted-foreground font-medium">
          <span className="text-foreground">{current.toLocaleString()}</span>
          {' / '}
          {max.toLocaleString()}
        </span>
      </div>
      <div className="h-2.5 rounded-full bg-muted overflow-hidden">
        <div
          className={`h-full rounded-full transition-all duration-500 ${style.bar}`}
          style={{ width: `${pct}%` }}
        />
      </div>
      {level !== 'normal' && (
        <p className={`text-xs font-medium ${style.text}`}>
          {level === 'exceeded' && 'Limit reached — creation blocked'}
          {level === 'critical' && `${pct}% used — approaching limit`}
          {level === 'warning' && `${pct}% used — nearing limit`}
        </p>
      )}
    </div>
  );
}