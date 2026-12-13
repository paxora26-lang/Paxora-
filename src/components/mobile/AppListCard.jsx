import React from 'react';
import { Link } from 'react-router-dom';
import { ChevronRight } from 'lucide-react';

/**
 * Tap-friendly mobile list row / card with left icon, clean unboxed metadata,
 * right value or status text, and optional chevron disclosure.
 *
 * @param {Object} props
 * @param {string} props.title
 * @param {string=} props.subtitle
 * @param {string=} props.meta
 * @param {any=} props.icon
 * @param {string=} props.iconBgClass
 * @param {string | number=} props.rightValue
 * @param {string=} props.rightMeta
 * @param {string=} props.statusText
 * @param {'success'|'warning'|'error'|'info'|'neutral'=} props.statusTone
 * @param {string=} props.to
 * @param {(() => void)=} props.onClick
 * @param {boolean=} props.showChevron
 * @param {React.ReactNode=} props.actions
 * @param {string=} props.className
 */
export default function AppListCard({
  title,
  subtitle = undefined,
  meta = undefined,
  icon: Icon = undefined,
  iconBgClass = 'bg-muted text-foreground',
  rightValue = undefined,
  rightMeta = undefined,
  statusText = undefined,
  statusTone = 'neutral',
  to = undefined,
  onClick = undefined,
  showChevron = false,
  actions = null,
  className = '',
}) {
  const statusColors = {
    success: 'text-emerald-700 dark:text-emerald-400',
    warning: 'text-amber-700 dark:text-amber-400',
    error: 'text-red-600 dark:text-red-400',
    info: 'text-blue-600 dark:text-blue-400',
    neutral: 'text-muted-foreground',
  };

  const inner = (
    <>
      {Icon && (
        <div className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${iconBgClass}`}>
          <Icon className="w-5 h-5" />
        </div>
      )}

      <div className="flex-1 min-w-0 text-left">
        <p className="text-sm font-semibold text-foreground leading-snug truncate">{title}</p>
        {(subtitle || meta) && (
          <p className="mt-0.5 text-xs text-muted-foreground truncate">
            {[subtitle, meta].filter(Boolean).join(' · ')}
          </p>
        )}
      </div>

      {(rightValue !== undefined || rightMeta || statusText) && (
        <div className="shrink-0 max-w-[44%] text-right">
          {rightValue !== undefined && (
            <p className="text-sm font-bold text-foreground tabular-nums leading-snug truncate">
              {rightValue}
            </p>
          )}
          {statusText && (
            <p className={`text-xs font-semibold leading-snug truncate ${statusColors[statusTone] || statusColors.neutral}`}>
              {statusText}
            </p>
          )}
          {rightMeta && (
            <p className="text-[11px] text-muted-foreground tabular-nums mt-0.5">{rightMeta}</p>
          )}
        </div>
      )}

      {actions && (
        <div className="shrink-0 flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
          {actions}
        </div>
      )}

      {(showChevron || to || onClick) && !actions && (
        <ChevronRight className="w-4 h-4 text-muted-foreground shrink-0" aria-hidden="true" />
      )}
    </>
  );

  const baseCls = `app-list-row w-full min-h-[64px] ${className}`;

  if (to) {
    return (
      <Link to={to} className={baseCls}>
        {inner}
      </Link>
    );
  }

  if (onClick) {
    return (
      <button type="button" onClick={onClick} className={baseCls}>
        {inner}
      </button>
    );
  }

  return <div className={baseCls}>{inner}</div>;
}
