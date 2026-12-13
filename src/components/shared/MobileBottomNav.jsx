import React, { useMemo, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { LayoutGrid, ChevronRight, Search, LogOut, KeyRound, X } from 'lucide-react';
import { prefetchRoute } from '@/lib/routePrefetch';
import { groupNavItems } from '@/lib/mobileNavGroups';

const MAX_BOTTOM = 4;

/**
 * Floating capsule bottom navigation bar + categorized "More" bottom sheet.
 *
 * @param {Object} props
 * @param {Array<any>} props.items
 * @param {Array<any>=} props.bottomTabs
 * @param {string=} props.role
 * @param {(() => void)=} props.onLogout
 * @param {(() => void)=} props.onChangePassword
 */
export default function MobileBottomNav({
  items = [],
  bottomTabs = undefined,
  role = undefined,
  onLogout = undefined,
  onChangePassword = undefined,
}) {
  const location = useLocation();
  const navigate = useNavigate();
  const [moreOpen, setMoreOpen] = useState(false);
  const [sheetSearch, setSheetSearch] = useState('');

  const tabs = bottomTabs?.length ? bottomTabs.slice(0, MAX_BOTTOM) : items.slice(0, MAX_BOTTOM);
  const tabPaths = new Set(tabs.map((t) => t.path));
  const moreItems = items.filter((i) => !tabPaths.has(i.path));
  const hasMore = moreItems.length > 0;

  const isActive = (path, exact = false) => {
    if (exact) return location.pathname === path;
    return location.pathname === path;
  };
  const anyMoreActive = moreItems.some((i) => location.pathname === i.path);

  const filteredMoreItems = useMemo(() => {
    const q = sheetSearch.trim().toLowerCase();
    if (!q) return moreItems;
    return moreItems.filter((item) => item.label.toLowerCase().includes(q));
  }, [moreItems, sheetSearch]);

  const groupedMore = useMemo(() => groupNavItems(role, filteredMoreItems), [role, filteredMoreItems]);

  const closeMore = () => {
    setMoreOpen(false);
    setSheetSearch('');
  };

  return (
    <>
      <nav
        aria-label="Mobile bottom navigation"
        className="fixed bottom-[max(0.5rem,env(safe-area-inset-bottom,0px))] inset-x-2.5 sm:inset-x-4 mx-auto max-w-[440px] z-50 lg:hidden app-pill-nav p-1.5"
      >
        <div className="flex items-center justify-between gap-0.5 sm:gap-1">
          {tabs.map((item) => {
            const active = isActive(item.path, item.exact);
            const Icon = item.icon;
            return (
              <Link
                key={item.path}
                to={item.path}
                onMouseEnter={() => prefetchRoute(item.path)}
                onFocus={() => prefetchRoute(item.path)}
                onClick={(e) => {
                  if (active) {
                    e.preventDefault();
                    navigate(item.path);
                  }
                }}
                aria-current={active ? 'page' : undefined}
                className={`min-h-[44px] min-w-0 flex-1 flex flex-col items-center justify-center rounded-full px-1 sm:px-2 py-1 transition-colors ${
                  active
                    ? 'bg-slate-900 text-white dark:bg-primary dark:text-primary-foreground shadow-sm'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                {Icon && <Icon className="w-[18px] h-[18px] shrink-0" />}
                <span className="mt-0.5 text-[10px] font-semibold leading-tight tracking-tight truncate max-w-full">
                  {item.short || item.label.split(' ')[0]}
                </span>
              </Link>
            );
          })}

          {hasMore && (
            <button
              type="button"
              onClick={() => setMoreOpen(true)}
              aria-expanded={moreOpen}
              aria-label="More navigation options"
              className={`min-h-[44px] min-w-0 flex-1 flex flex-col items-center justify-center rounded-full px-1 sm:px-2 py-1 transition-colors ${
                anyMoreActive
                  ? 'bg-slate-900 text-white dark:bg-primary dark:text-primary-foreground shadow-sm'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              <LayoutGrid className="w-[18px] h-[18px] shrink-0" />
              <span className="mt-0.5 text-[10px] font-semibold leading-tight tracking-tight truncate max-w-full">
                More
              </span>
            </button>
          )}
        </div>
      </nav>

      {moreOpen && (
        <div
          className="fixed inset-0 bg-black/50 backdrop-blur-[2px] z-50 lg:hidden"
          onClick={closeMore}
          aria-hidden="true"
        />
      )}
      {moreOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="All modules"
          className="fixed bottom-0 inset-x-0 mx-auto w-full max-w-lg z-50 lg:hidden bg-card rounded-t-3xl border-t border-x border-border shadow-2xl safe-area-bottom max-h-[84dvh] flex flex-col overflow-hidden"
        >
          <div className="w-10 h-1.5 bg-border rounded-full mx-auto mt-3 mb-2 shrink-0" />
          <div className="flex items-center justify-between px-5 pb-3 shrink-0">
            <div className="min-w-0">
              <h2 className="text-base font-bold text-foreground tracking-tight">All Modules</h2>
              <p className="text-xs text-muted-foreground">{moreItems.length} quick destinations</p>
            </div>
            <button
              type="button"
              onClick={closeMore}
              aria-label="Close modules menu"
              className="w-11 h-11 rounded-full bg-muted/70 flex items-center justify-center text-foreground hover:bg-muted shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {moreItems.length > 6 && (
            <div className="px-5 pb-3 shrink-0">
              <div className="flex items-center gap-2 h-10 rounded-full bg-muted/50 border border-border px-3.5">
                <Search className="w-4 h-4 text-muted-foreground shrink-0" />
                <input
                  type="search"
                  value={sheetSearch}
                  onChange={(e) => setSheetSearch(e.target.value)}
                  placeholder="Find module..."
                  aria-label="Find module"
                  className="w-full min-w-0 bg-transparent text-sm text-foreground placeholder:text-muted-foreground outline-none"
                />
              </div>
            </div>
          )}

          <div className="px-4 pb-4 space-y-5 flex-1 overflow-y-auto">
            {groupedMore.length === 0 ? (
              <p className="py-8 text-center text-xs text-muted-foreground">No modules match "{sheetSearch}"</p>
            ) : (
              groupedMore.map((group) => (
                <div key={group.title} className="space-y-2">
                  <p className="px-2 text-[11px] font-semibold text-muted-foreground tracking-wide">
                    {group.title}
                  </p>
                  <div className="grid grid-cols-1 gap-1.5">
                    {group.items.map((item) => {
                      const active = location.pathname === item.path;
                      const Icon = item.icon;
                      return (
                        <Link
                          key={item.path}
                          to={item.path}
                          onMouseEnter={() => prefetchRoute(item.path)}
                          onFocus={() => prefetchRoute(item.path)}
                          onClick={closeMore}
                          className={`min-h-[52px] flex items-center gap-3 px-3.5 py-2.5 rounded-2xl transition-colors ${
                            active
                              ? 'bg-slate-900 text-white dark:bg-primary dark:text-primary-foreground'
                              : 'bg-muted/40 text-foreground hover:bg-muted'
                          }`}
                        >
                          <div
                            className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                              active ? 'bg-white/15' : 'bg-card border border-border/70 text-foreground'
                            }`}
                          >
                            {Icon && <Icon className="w-4 h-4" />}
                          </div>
                          <span className="font-medium text-sm flex-1 truncate">{item.label}</span>
                          {!active && <ChevronRight className="w-4 h-4 text-muted-foreground shrink-0" />}
                        </Link>
                      );
                    })}
                  </div>
                </div>
              ))
            )}
          </div>

          {(onChangePassword || onLogout) && (
            <div className="px-4 py-3 border-t border-border bg-card flex items-center gap-2 shrink-0">
              {onChangePassword && (
                <button
                  type="button"
                  onClick={() => {
                    closeMore();
                    onChangePassword();
                  }}
                  className="flex-1 min-h-[44px] flex items-center justify-center gap-2 rounded-xl border border-border text-xs font-semibold text-foreground hover:bg-muted"
                >
                  <KeyRound className="w-4 h-4" />
                  <span>Password</span>
                </button>
              )}
              {onLogout && (
                <button
                  type="button"
                  onClick={() => {
                    closeMore();
                    onLogout();
                  }}
                  className="flex-1 min-h-[44px] flex items-center justify-center gap-2 rounded-xl bg-destructive/10 text-destructive text-xs font-semibold hover:bg-destructive/15"
                >
                  <LogOut className="w-4 h-4" />
                  <span>Sign Out</span>
                </button>
              )}
            </div>
          )}
        </div>
      )}
    </>
  );
}