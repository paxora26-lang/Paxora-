import React from 'react';

/**
 * @typedef {Object} SegmentedTabItem
 * @property {string} value
 * @property {string} label
 * @property {(string | number)=} count
 */

/**
 * Horizontal scrollable segmented filter buttons inspired by Reference 1.
 *
 * @param {Object} props
 * @param {SegmentedTabItem[]} props.items
 * @param {string} props.value
 * @param {(val: string) => void} props.onChange
 * @param {string=} props.className
 */
export default function AppSegmentedTabs({
  items = [],
  value,
  onChange,
  className = '',
}) {
  return (
    <div
      role="tablist"
      className={`flex items-center gap-2 overflow-x-auto pb-1 no-scrollbar ${className}`}
    >
      {items.map((item) => {
        const active = item.value === value;
        return (
          <button
            key={item.value}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(item.value)}
            data-compact="true"
            className={`min-h-[38px] px-4 py-1.5 rounded-full text-xs sm:text-sm font-semibold whitespace-nowrap shrink-0 transition-colors ${
              active
                ? 'bg-slate-900 text-white dark:bg-primary dark:text-primary-foreground shadow-sm'
                : 'bg-card text-muted-foreground border border-border hover:text-foreground hover:bg-muted/50'
            }`}
          >
            <span>{item.label}</span>
            {item.count !== undefined && (
              <span className={`ml-1.5 tabular-nums text-[11px] ${active ? 'text-slate-300 dark:text-primary-foreground/80' : 'text-muted-foreground'}`}>
                {item.count}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}
