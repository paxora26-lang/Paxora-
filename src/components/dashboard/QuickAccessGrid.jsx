import React from 'react';
import { Link } from 'react-router-dom';
import { ChevronRight } from 'lucide-react';

function QuickAccessCard({ item }) {
  const Icon = item.icon;

  return (
    <Link
      to={item.to}
      className="group relative flex w-full min-w-0 flex-col justify-between rounded-2xl border border-border/80 bg-card p-3.5 sm:p-4 transition-all duration-150 hover:border-primary/40 hover:bg-muted/20 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 shadow-[0_1px_2px_rgba(15,23,42,0.03)]"
    >
      <div className="flex items-center justify-between gap-2 mb-2.5 sm:mb-3 min-w-0">
        <div className="flex h-9 w-9 sm:h-10 sm:w-10 shrink-0 items-center justify-center rounded-xl bg-muted/60 text-foreground group-hover:bg-slate-900 group-hover:text-white dark:group-hover:bg-primary transition-colors">
          <Icon className="w-4 h-4" />
        </div>
        {item.badge ? (
          <span className="text-[11px] font-semibold text-primary tabular-nums truncate">
            {item.badge}
          </span>
        ) : (
          <ChevronRight className="w-4 h-4 shrink-0 text-muted-foreground/60 transition-transform duration-150 group-hover:translate-x-0.5 group-hover:text-foreground" />
        )}
      </div>

      <div className="min-w-0">
        <p className="text-sm font-semibold text-foreground leading-snug truncate">{item.title}</p>
        <p className="mt-0.5 text-xs text-muted-foreground line-clamp-1">{item.subtitle}</p>
      </div>
    </Link>
  );
}

/**
 * QuickAccessGrid — enterprise responsive grid of functional modules.
 * Items: [{ title, subtitle, icon, to, badge? }]
 */
export default function QuickAccessGrid({ items }) {
  return (
    <section className="grid grid-cols-2 gap-2.5 sm:gap-4 sm:grid-cols-3 lg:grid-cols-4 min-w-0">
      {items.map((item) => (
        <QuickAccessCard key={item.to} item={item} />
      ))}
    </section>
  );
}
