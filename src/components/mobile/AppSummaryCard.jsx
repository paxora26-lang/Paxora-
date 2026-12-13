import React from 'react';
import { Link } from 'react-router-dom';

/**
 * @typedef {Object} SummaryAction
 * @property {string} label
 * @property {any=} icon
 * @property {string=} to
 * @property {(() => void)=} onClick
 * @property {'primary'|'secondary'=} variant
 */

/**
 * High-contrast dark summary hero card inspired by the mobile UI references.
 * Displays primary metric, optional secondary metrics row, progress bar, and up to 2 action pills.
 *
 * @param {Object} props
 * @param {string} props.label
 * @param {string | number} props.value
 * @param {string=} props.subtitle
 * @param {string=} props.badgeText
 * @param {(() => void)=} props.onBadgeClick
 * @param {Array<{ label: string, value: string | number }>=} props.metrics
 * @param {{ percent: number, label?: string, rightLabel?: string }=} props.progress
 * @param {SummaryAction[]=} props.actions
 * @param {string=} props.className
 */
export default function AppSummaryCard({
  label,
  value,
  subtitle = undefined,
  badgeText = undefined,
  onBadgeClick = undefined,
  metrics = undefined,
  progress = undefined,
  actions = undefined,
  className = '',
}) {
  return (
    <section
      aria-label={label}
      className={`app-hero-card relative overflow-hidden ${className}`}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-medium text-slate-300 tracking-wide">{label}</p>
          <p className="mt-1.5 text-2xl sm:text-3xl font-bold text-white tabular-nums tracking-tight leading-none">
            {value}
          </p>
          {subtitle && (
            <p className="mt-2 text-xs text-slate-300 leading-relaxed truncate">{subtitle}</p>
          )}
        </div>

        {badgeText && (
          onBadgeClick ? (
            <button
              type="button"
              onClick={onBadgeClick}
              data-compact="true"
              className="shrink-0 rounded-full bg-white text-slate-900 px-3.5 py-1.5 text-xs font-semibold hover:bg-slate-100 transition-colors whitespace-nowrap"
            >
              {badgeText}
            </button>
          ) : (
            <span className="shrink-0 text-xs font-semibold text-amber-300 tracking-wide whitespace-nowrap">
              {badgeText}
            </span>
          )
        )}
      </div>

      {Array.isArray(metrics) && metrics.length > 0 && (
        <div className={`mt-4 pt-3.5 border-t border-white/10 grid gap-2 sm:gap-3 ${metrics.length === 2 ? 'grid-cols-2' : 'grid-cols-3'}`}>
          {metrics.map((m) => (
            <div key={m.label} className="min-w-0">
              <p className="text-base sm:text-lg font-bold text-white tabular-nums leading-tight truncate">
                {m.value}
              </p>
              <p className="text-[11px] text-slate-400 truncate mt-0.5">{m.label}</p>
            </div>
          ))}
        </div>
      )}

      {progress && (
        <div className="mt-4">
          <div className="h-1.5 w-full rounded-full bg-white/15 overflow-hidden">
            <div
              className="h-full rounded-full bg-amber-400 transition-all duration-300"
              style={{ width: `${Math.min(100, Math.max(0, Number(progress.percent) || 0))}%` }}
            />
          </div>
          {(progress.label || progress.rightLabel) && (
            <div className="mt-1.5 flex items-center justify-between gap-2 text-[11px] text-slate-300">
              <span className="truncate min-w-0">{progress.label || ''}</span>
              <span className="tabular-nums font-medium shrink-0">{progress.rightLabel || ''}</span>
            </div>
          )}
        </div>
      )}

      {Array.isArray(actions) && actions.length > 0 && (
        <div className={`mt-4 grid gap-2 sm:gap-2.5 ${actions.length === 1 ? 'grid-cols-1' : 'grid-cols-2'}`}>
          {actions.slice(0, 2).map((act) => {
            const Icon = act.icon;
            const isPrimary = act.variant !== 'secondary';
            const cls = `min-w-0 flex items-center justify-center gap-1.5 sm:gap-2 rounded-full h-11 px-2.5 sm:px-4 text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap ${
              isPrimary
                ? 'bg-white text-slate-900 hover:bg-slate-100'
                : 'bg-white/10 text-white border border-white/15 hover:bg-white/15'
            }`;

            if (act.to) {
              return (
                <Link key={act.label} to={act.to} className={cls}>
                  {Icon && <Icon className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />}
                  <span className="truncate">{act.label}</span>
                </Link>
              );
            }

            return (
              <button key={act.label} type="button" onClick={act.onClick} className={cls}>
                {Icon && <Icon className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />}
                <span className="truncate">{act.label}</span>
              </button>
            );
          })}
        </div>
      )}
    </section>
  );
}
