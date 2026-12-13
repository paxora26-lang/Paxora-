import React, { useMemo, useState, useEffect, Suspense } from 'react';
import { Link, Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  Bell,
  ChevronLeft,
  ChevronRight,
  GraduationCap,
  KeyRound,
  LogOut,
  Menu,
  X,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import ErrorBoundary from '@/components/ErrorBoundary';
import AnimatedOutlet from '@/components/shared/AnimatedOutlet';
import PullToRefresh from '@/components/shared/PullToRefresh';
import KeepAliveOutlet from '@/components/shared/KeepAliveOutlet';
import MobileBottomNav from '@/components/shared/MobileBottomNav';
import { prefetchRoute } from '@/lib/routePrefetch';
import { getTimeGreeting, groupNavItems } from '@/lib/mobileNavGroups';

/**
 * Unified mobile-first & desktop-capable AppShell across all 5 PaxoraEdu portals
 * (Admin, Staff, Student, Parent, Super Admin).
 *
 * @param {Object} props
 * @param {string} props.role
 * @param {string} props.title
 * @param {string} props.brandName
 * @param {string=} props.brandSubtitle
 * @param {string=} props.brandLogo
 * @param {any=} props.BrandIcon
 * @param {{ full_name?: string, subtitle?: string, avatar?: string, badge?: string }=} props.user
 * @param {Array<any>} props.navItems
 * @param {Array<any>=} props.bottomTabs
 * @param {string=} props.rootPath
 * @param {string=} props.notificationPath
 * @param {string=} props.profilePath
 * @param {React.ReactNode=} props.notificationSlot
 * @param {React.ReactNode=} props.sidebarHeaderExtra
 * @param {React.ReactNode=} props.banners
 * @param {React.ReactNode=} props.floatingSlot
 * @param {boolean=} props.useKeepAlive
 * @param {(() => Promise<void>)=} props.onRefresh
 * @param {() => void} props.onLogout
 * @param {(() => void)=} props.onChangePassword
 */
export default function AppShell({
  role,
  title,
  brandName,
  brandSubtitle = undefined,
  brandLogo = undefined,
  BrandIcon = GraduationCap,
  user = undefined,
  navItems = [],
  bottomTabs = undefined,
  rootPath = undefined,
  notificationPath = undefined,
  profilePath = undefined,
  notificationSlot = null,
  sidebarHeaderExtra = null,
  banners = null,
  floatingSlot = null,
  useKeepAlive = false,
  onRefresh = undefined,
  onLogout,
  onChangePassword = undefined,
}) {
  const location = useLocation();
  const navigate = useNavigate();
  const [drawerOpen, setDrawerOpen] = useState(false);

  useEffect(() => {
    setDrawerOpen(false);
  }, [location.pathname]);

  const effectiveRoot = rootPath || navItems[0]?.path || '/';
  const isHomeRoute = location.pathname === effectiveRoot;

  const isActive = (item) => {
    if (item.exact) return location.pathname === item.path;
    return location.pathname === item.path;
  };

  const pageTitle =
    [...navItems]
      .reverse()
      .find((item) => (item.exact ? location.pathname === item.path : location.pathname.startsWith(item.path)))
      ?.label || title;

  const bottomTabPaths = (bottomTabs?.length ? bottomTabs : navItems.slice(0, 4)).map((i) => i.path);
  const groupedSidebar = useMemo(() => groupNavItems(role, navItems), [role, navItems]);
  const userInitial = user?.full_name?.charAt(0)?.toUpperCase() || 'U';
  const greeting = getTimeGreeting(user?.full_name || '');

  const renderAvatar = (sizeCls = 'w-9 h-9') => {
    const content = user?.avatar ? (
      <img src={user.avatar} alt={user?.full_name || 'Profile'} className="w-full h-full object-cover" />
    ) : (
      <span className="text-xs font-bold">{userInitial}</span>
    );

    if (profilePath) {
      return (
        <Link
          to={profilePath}
          aria-label="Open profile"
          data-compact="true"
          className={`${sizeCls} rounded-full bg-slate-900 text-white dark:bg-primary dark:text-primary-foreground flex items-center justify-center overflow-hidden shrink-0 shadow-sm`}
        >
          {content}
        </Link>
      );
    }

    return (
      <div
        className={`${sizeCls} rounded-full bg-slate-900 text-white dark:bg-primary dark:text-primary-foreground flex items-center justify-center overflow-hidden shrink-0`}
      >
        {content}
      </div>
    );
  };

  const renderBell = () => {
    if (notificationSlot) return notificationSlot;
    if (!notificationPath) return null;
    return (
      <Link
        to={notificationPath}
        aria-label="Notifications and alerts"
        data-compact="true"
        className="w-11 h-11 rounded-full flex items-center justify-center shrink-0 transition-colors hover:bg-muted/50"
      >
        <span className="w-9 h-9 rounded-full bg-muted/60 text-foreground flex items-center justify-center">
          <Bell className="w-4 h-4" />
        </span>
      </Link>
    );
  };

  const mainFallback = (
    <div className="flex items-center justify-center min-h-[260px]">
      <div className="w-8 h-8 border-4 border-muted border-t-primary rounded-full animate-spin" />
    </div>
  );

  return (
    <>
      {/* ════════════════════════════════════════════════
          DESKTOP SHELL (lg and above)
      ════════════════════════════════════════════════ */}
      <div className="hidden lg:flex min-h-screen w-full overflow-x-clip bg-background">
        <aside className="fixed inset-y-0 left-0 z-40 w-64 bg-card border-r border-border flex flex-col">
          <div className="p-4 border-b border-border space-y-3">
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-xl bg-slate-900 text-white dark:bg-primary dark:text-primary-foreground flex items-center justify-center overflow-hidden shrink-0">
                {brandLogo ? (
                  <img src={brandLogo} alt={brandName} className="w-full h-full object-cover" />
                ) : (
                  <BrandIcon className="w-4 h-4" />
                )}
              </div>
              <div className="min-w-0">
                <p className="font-semibold text-sm text-foreground truncate">{brandName}</p>
                <p className="text-xs text-muted-foreground truncate">{brandSubtitle || title}</p>
              </div>
            </div>
            {sidebarHeaderExtra}
          </div>

          <nav aria-label="Sidebar navigation" className="flex-1 p-3 space-y-4 overflow-y-auto">
            {groupedSidebar.map((group) => (
              <div key={group.title} className="space-y-1">
                {groupedSidebar.length > 1 && (
                  <p className="px-3 pt-1 pb-0.5 text-[11px] font-semibold text-muted-foreground tracking-wide">
                    {group.title}
                  </p>
                )}
                {group.items.map((item) => {
                  const active = isActive(item);
                  const Icon = item.icon;
                  return (
                    <Link
                      key={item.path}
                      to={item.path}
                      onMouseEnter={() => prefetchRoute(item.path)}
                      onFocus={() => prefetchRoute(item.path)}
                      className={`flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition-colors ${
                        active
                          ? 'bg-slate-900 text-white dark:bg-primary dark:text-primary-foreground shadow-sm'
                          : 'text-muted-foreground hover:text-foreground hover:bg-muted/70'
                      }`}
                    >
                      {Icon && <Icon className="w-4 h-4 shrink-0" />}
                      <span className="truncate">{item.label}</span>
                    </Link>
                  );
                })}
              </div>
            ))}
          </nav>

          <div className="p-3 border-t border-border space-y-1.5">
            <div className="flex items-center gap-2.5 px-2.5 py-2 rounded-xl bg-muted/40">
              {renderAvatar('w-8 h-8')}
              <div className="min-w-0 flex-1">
                <p className="text-xs font-semibold text-foreground truncate">{user?.full_name || 'User'}</p>
                <p className="text-[11px] text-muted-foreground truncate">
                  {user?.badge || user?.subtitle || role}
                </p>
              </div>
            </div>
            {onChangePassword && (
              <Button
                variant="ghost"
                className="w-full justify-start text-muted-foreground hover:text-foreground h-9 px-3 rounded-xl"
                onClick={onChangePassword}
              >
                <KeyRound className="w-4 h-4 mr-2" />
                Change Password
              </Button>
            )}
            <Button
              variant="ghost"
              className="w-full justify-start text-muted-foreground hover:text-destructive h-9 px-3 rounded-xl"
              onClick={onLogout}
            >
              <LogOut className="w-4 h-4 mr-2" />
              Sign Out
            </Button>
          </div>
        </aside>

        <div className="flex-1 min-w-0 ml-64 flex flex-col min-h-screen">
          <header className="sticky top-0 z-30 bg-background/85 backdrop-blur-md border-b border-border px-4 lg:px-6 h-14 flex items-center justify-between gap-4">
            <div className="min-w-0">
              <h1 className="text-base font-semibold text-foreground tracking-tight truncate">{pageTitle}</h1>
            </div>
            <div className="flex items-center gap-3 shrink-0">
              {renderBell()}
              <div className="flex items-center gap-2.5">
                {renderAvatar('w-8 h-8')}
                <span className="text-sm font-medium text-foreground hidden xl:inline truncate max-w-[180px]">
                  {user?.full_name}
                </span>
              </div>
            </div>
          </header>

          <main className="p-4 lg:p-6 flex-1 min-w-0 overflow-x-hidden overscroll-none">
            {banners}
            <ErrorBoundary key={location.pathname} source="AppShell" fallbackMessage="This page encountered an error.">
              <Suspense fallback={mainFallback}>
                {useKeepAlive ? <AnimatedOutlet /> : <Outlet />}
              </Suspense>
            </ErrorBoundary>
          </main>
        </div>
      </div>

      {/* ════════════════════════════════════════════════
          MOBILE APPLICATION SHELL (below lg / 1024px)
      ════════════════════════════════════════════════ */}
      <div className="flex flex-col lg:hidden h-[100dvh] w-full max-w-full bg-background overflow-hidden">
        <header className="shrink-0 z-40 bg-background/95 backdrop-blur-md border-b border-border/70 safe-area-top">
          <div className="flex items-center justify-between gap-2 h-14 px-3 sm:px-4">
            {isHomeRoute ? (
              <>
                <div className="flex items-center gap-2.5 min-w-0 flex-1">
                  {renderAvatar('w-10 h-10')}
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-bold text-foreground leading-tight truncate">
                      {greeting}
                    </p>
                    <p className="text-[11px] text-muted-foreground leading-tight truncate">
                      {brandName}{brandSubtitle ? ` · ${brandSubtitle}` : ''}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-0.5 shrink-0">
                  {renderBell()}
                  <button
                    type="button"
                    onClick={() => setDrawerOpen(true)}
                    aria-label="Open menu"
                    data-compact="true"
                    className="w-11 h-11 flex items-center justify-center rounded-full hover:bg-muted/50 text-foreground transition-colors"
                  >
                    <span className="w-9 h-9 rounded-full bg-muted/60 flex items-center justify-center">
                      <Menu className="w-4 h-4" />
                    </span>
                  </button>
                </div>
              </>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => navigate(-1)}
                  aria-label="Back"
                  data-compact="true"
                  className="w-11 h-11 flex items-center justify-center rounded-full hover:bg-muted/50 text-foreground transition-colors shrink-0"
                >
                  <span className="w-9 h-9 rounded-full bg-muted/60 flex items-center justify-center">
                    <ChevronLeft className="w-5 h-5" />
                  </span>
                </button>
                <h1 className="text-sm font-semibold text-foreground truncate text-center flex-1 min-w-0">
                  {pageTitle}
                </h1>
                <div className="flex items-center gap-0.5 shrink-0">
                  {renderBell()}
                  <button
                    type="button"
                    onClick={() => setDrawerOpen(true)}
                    aria-label="Open menu"
                    data-compact="true"
                    className="w-11 h-11 flex items-center justify-center rounded-full hover:bg-muted/50 text-foreground transition-colors"
                  >
                    <span className="w-9 h-9 rounded-full bg-muted/60 flex items-center justify-center">
                      <Menu className="w-4 h-4" />
                    </span>
                  </button>
                </div>
              </>
            )}
          </div>
        </header>

        <div
          className={
            onRefresh
              ? 'flex-1 min-h-0 min-w-0 w-full flex flex-col overflow-hidden'
              : 'flex-1 min-h-0 min-w-0 w-full overflow-y-auto overflow-x-hidden overscroll-contain no-scrollbar'
          }
        >
          {onRefresh ? (
            <PullToRefresh
              onRefresh={onRefresh}
              className="px-3 sm:px-4 pt-3.5 pb-[calc(6.25rem+env(safe-area-inset-bottom,0px))]"
            >
              {banners}
              {useKeepAlive ? (
                <KeepAliveOutlet keepPaths={bottomTabPaths} />
              ) : (
                <ErrorBoundary key={location.pathname} source="AppShellMobile" fallbackMessage="This page encountered an error.">
                  <Suspense fallback={mainFallback}>
                    <Outlet />
                  </Suspense>
                </ErrorBoundary>
              )}
            </PullToRefresh>
          ) : (
            <div className="min-w-0 w-full px-3 sm:px-4 pt-3.5 pb-[calc(6.25rem+env(safe-area-inset-bottom,0px))]">
              {banners}
              <ErrorBoundary key={location.pathname} source="AppShellMobile" fallbackMessage="This page encountered an error.">
                <Suspense fallback={mainFallback}>
                  <Outlet />
                </Suspense>
              </ErrorBoundary>
            </div>
          )}
        </div>

        <MobileBottomNav
          items={navItems}
          bottomTabs={bottomTabs}
          role={role}
          onLogout={onLogout}
          onChangePassword={onChangePassword}
        />
      </div>

      {/* ── Mobile Navigation Drawer (from top-right Menu button) ── */}
      {drawerOpen && (
        <div
          className="fixed inset-0 bg-black/50 backdrop-blur-[2px] z-50 lg:hidden"
          onClick={() => setDrawerOpen(false)}
          aria-hidden="true"
        />
      )}
      {drawerOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Portal menu"
          className="fixed inset-y-0 right-0 z-50 w-72 max-w-[85vw] bg-card shadow-2xl flex flex-col lg:hidden safe-area-bottom"
        >
          <div className="flex items-center justify-between px-4 py-3.5 border-b border-border safe-area-top">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-8 h-8 shrink-0 rounded-xl bg-slate-900 text-white dark:bg-primary dark:text-primary-foreground flex items-center justify-center overflow-hidden">
                {brandLogo ? (
                  <img src={brandLogo} alt={brandName} className="w-full h-full object-cover" />
                ) : (
                  <BrandIcon className="w-4 h-4" />
                )}
              </div>
              <div className="min-w-0">
                <p className="font-semibold text-sm text-foreground truncate">{brandName}</p>
                <p className="text-xs text-muted-foreground truncate">{brandSubtitle || title}</p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setDrawerOpen(false)}
              aria-label="Close menu"
              className="shrink-0 w-11 h-11 flex items-center justify-center rounded-full hover:bg-muted"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="mx-3.5 mt-3.5 p-3.5 rounded-2xl bg-slate-900 text-white dark:bg-slate-800 flex items-center gap-3">
            {renderAvatar('w-10 h-10')}
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold truncate">{user?.full_name || 'User'}</p>
              <p className="text-xs text-slate-300 truncate">{user?.badge || user?.subtitle || role}</p>
            </div>
          </div>

          <nav aria-label="Drawer navigation" className="flex-1 p-3.5 space-y-4 overflow-y-auto">
            {groupedSidebar.map((group) => (
              <div key={group.title} className="space-y-1">
                {groupedSidebar.length > 1 && (
                  <p className="px-2 text-[11px] font-semibold text-muted-foreground tracking-wide">
                    {group.title}
                  </p>
                )}
                {group.items.map((item) => {
                  const active = isActive(item);
                  const Icon = item.icon;
                  return (
                    <Link
                      key={item.path}
                      to={item.path}
                      onMouseEnter={() => prefetchRoute(item.path)}
                      onFocus={() => prefetchRoute(item.path)}
                      onClick={() => setDrawerOpen(false)}
                      className={`min-h-[44px] flex items-center gap-3 px-3.5 py-2.5 rounded-xl transition-colors ${
                        active
                          ? 'bg-slate-900 text-white dark:bg-primary dark:text-primary-foreground'
                          : 'text-foreground hover:bg-muted'
                      }`}
                    >
                      {Icon && <Icon className="w-4 h-4 shrink-0" />}
                      <span className="font-medium text-sm flex-1 truncate">{item.label}</span>
                      {!active && <ChevronRight className="w-4 h-4 text-muted-foreground shrink-0" />}
                    </Link>
                  );
                })}
              </div>
            ))}
          </nav>

          <div className="px-3.5 py-3 border-t border-border space-y-1">
            {onChangePassword && (
              <button
                type="button"
                onClick={() => {
                  setDrawerOpen(false);
                  onChangePassword();
                }}
                className="w-full min-h-[44px] flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-foreground hover:bg-muted transition-colors"
              >
                <KeyRound className="w-4 h-4 shrink-0" />
                <span className="font-medium text-sm">Change Password</span>
              </button>
            )}
            <button
              type="button"
              onClick={onLogout}
              className="w-full min-h-[44px] flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-destructive hover:bg-destructive/10 transition-colors"
            >
              <LogOut className="w-4 h-4 shrink-0" />
              <span className="font-medium text-sm">Sign Out</span>
            </button>
          </div>
        </div>
      )}
      {floatingSlot}
    </>
  );
}
