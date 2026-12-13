import React from 'react';
import { Search, SlidersHorizontal, X } from 'lucide-react';

/**
 * Rounded search input paired with an optional circular filter button (Reference 2).
 *
 * @param {Object} props
 * @param {string} props.value
 * @param {(val: string) => void} props.onChange
 * @param {string=} props.placeholder
 * @param {(() => void)=} props.onFilterClick
 * @param {number=} props.activeFilterCount
 * @param {string=} props.filterLabel
 * @param {string=} props.className
 */
export default function AppSearchFilterBar({
  value,
  onChange,
  placeholder = 'Search...',
  onFilterClick = undefined,
  activeFilterCount = 0,
  filterLabel = 'Filter options',
  className = '',
}) {
  return (
    <div className={`flex items-center gap-2.5 ${className}`}>
      <div className="flex-1 min-w-0 flex items-center gap-2.5 h-11 rounded-full bg-card border border-border px-4 shadow-[0_1px_2px_rgba(15,23,42,0.03)] focus-within:border-primary/60 transition-colors">
        <Search className="w-4 h-4 text-muted-foreground shrink-0" aria-hidden="true" />
        <input
          type="search"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          aria-label={placeholder}
          className="w-full min-w-0 bg-transparent text-sm text-foreground placeholder:text-muted-foreground outline-none"
        />
        {value && (
          <button
            type="button"
            onClick={() => onChange('')}
            aria-label="Clear search"
            data-compact="true"
            className="w-6 h-6 rounded-full flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-muted shrink-0"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      {onFilterClick && (
        <button
          type="button"
          onClick={onFilterClick}
          aria-label={filterLabel}
          className="relative w-11 h-11 rounded-full bg-slate-900 text-white dark:bg-primary dark:text-primary-foreground flex items-center justify-center shrink-0 shadow-sm hover:opacity-90 transition-opacity"
        >
          <SlidersHorizontal className="w-4 h-4" />
          {activeFilterCount > 0 && (
            <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-amber-500 text-white text-[10px] font-bold flex items-center justify-center tabular-nums">
              {activeFilterCount}
            </span>
          )}
        </button>
      )}
    </div>
  );
}
