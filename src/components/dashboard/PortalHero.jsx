import React from 'react';
import { Search, Bell } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { AppSearchFilterBar } from '@/components/mobile';

/**
 * PortalHero — desktop/tablet contextual greeting & search bar.
 * On mobile (< lg), AppShell renders the single unified top header with greeting,
 * avatar, and notification bell, so PortalHero suppresses duplicate top chrome
 * on mobile and only exposes the search bar when requested.
 */
export default function PortalHero({
  portalLabel,
  greeting,
  subtitle = undefined,
  branchName = undefined,
  searchValue = '',
  onSearchChange = undefined,
  avatar = undefined,
  firstLetter = 'U',
  notificationCount = 0,
  avatarRoute = undefined,
  notificationRoute = undefined,
}) {
  const navigate = useNavigate();

  return (
    <>
      {onSearchChange && (
        <div className="lg:hidden">
          <AppSearchFilterBar
            value={searchValue}
            onChange={onSearchChange}
            placeholder="Search features and modules..."
          />
        </div>
      )}

      <div className="hidden lg:block rounded-2xl bg-card border border-border p-5 text-foreground">
        <div className="flex items-center justify-between gap-4">
          <div className="min-w-0">
            <p className="text-xs font-medium text-muted-foreground truncate">
              {[portalLabel, branchName].filter(Boolean).join(' · ')}
            </p>
            <h1 className="mt-1 text-2xl font-bold tracking-tight text-foreground">{greeting}</h1>
            {subtitle && <p className="mt-0.5 text-sm text-muted-foreground">{subtitle}</p>}
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {notificationRoute && (
              <button
                type="button"
                onClick={() => navigate(notificationRoute)}
                className="relative flex h-10 w-10 items-center justify-center rounded-full border border-border bg-card text-muted-foreground hover:text-foreground hover:bg-muted transition-colors"
                aria-label="Notifications"
              >
                <Bell className="w-4 h-4" />
                {notificationCount > 0 && (
                  <span className="absolute -top-1 -right-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-destructive px-1 text-[10px] font-bold text-destructive-foreground tabular-nums">
                    {notificationCount > 9 ? '9+' : notificationCount}
                  </span>
                )}
              </button>
            )}
            {avatarRoute && (
              <button
                type="button"
                onClick={() => navigate(avatarRoute)}
                className="flex h-10 w-10 items-center justify-center overflow-hidden rounded-full border border-border bg-slate-900 text-white transition-colors hover:opacity-90"
                aria-label="Profile"
              >
                {avatar ? (
                  <img src={avatar} alt="Profile" className="h-full w-full object-cover" />
                ) : (
                  <span className="text-sm font-bold">{firstLetter.toUpperCase()}</span>
                )}
              </button>
            )}
          </div>
        </div>

        {onSearchChange && (
          <div className="mt-4 flex h-10 items-center gap-2.5 rounded-full border border-border bg-background px-4 transition-colors focus-within:border-primary/50">
            <Search className="h-4 w-4 shrink-0 text-muted-foreground" />
            <input
              type="search"
              value={searchValue || ''}
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder="Search features and modules..."
              className="h-full min-w-0 flex-1 bg-transparent text-sm text-foreground outline-none placeholder:text-muted-foreground"
            />
          </div>
        )}
      </div>
    </>
  );
}