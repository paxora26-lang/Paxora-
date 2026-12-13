import React from 'react';
import { Check } from 'lucide-react';

/**
 * @typedef {Object} TimelineEvent
 * @property {string=} id
 * @property {string} time
 * @property {string=} date
 * @property {string} title
 * @property {string=} description
 * @property {boolean=} completed
 */

/**
 * Vertical chronological timeline inspired by Reference 2's Details screen.
 *
 * @param {Object} props
 * @param {TimelineEvent[]} props.events
 * @param {string=} props.emptyText
 * @param {string=} props.className
 */
export default function AppTimeline({
  events = [],
  emptyText = 'No recent activity recorded.',
  className = '',
}) {
  if (!events || events.length === 0) {
    return (
      <div className={`rounded-2xl border border-border bg-card p-6 text-center text-xs text-muted-foreground ${className}`}>
        {emptyText}
      </div>
    );
  }

  return (
    <div className={`rounded-2xl border border-border bg-card p-4 space-y-0 ${className}`}>
      {events.map((ev, idx) => {
        const isLast = idx === events.length - 1;
        const done = ev.completed !== false;
        return (
          <div key={ev.id || `${ev.title}-${idx}`} className="flex gap-3">
            <div className="w-16 shrink-0 pt-0.5 text-left">
              <p className="text-xs font-semibold text-foreground tabular-nums leading-tight">{ev.time}</p>
              {ev.date && (
                <p className="text-[11px] text-muted-foreground tabular-nums mt-0.5">{ev.date}</p>
              )}
            </div>

            <div className="flex flex-col items-center shrink-0">
              <div
                className={`w-5 h-5 rounded-full flex items-center justify-center shrink-0 ${
                  done
                    ? 'bg-slate-900 text-white dark:bg-primary dark:text-primary-foreground'
                    : 'border-2 border-border bg-background text-muted-foreground'
                }`}
              >
                {done && <Check className="w-3 h-3" />}
              </div>
              {!isLast && <div className="w-px flex-1 min-h-[24px] border-l border-dashed border-border my-1" />}
            </div>

            <div className={`flex-1 min-w-0 ${isLast ? 'pb-0' : 'pb-4'}`}>
              <p className="text-xs sm:text-sm font-medium text-foreground leading-snug">{ev.title}</p>
              {ev.description && (
                <p className="text-xs text-muted-foreground mt-0.5 leading-relaxed">{ev.description}</p>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}
