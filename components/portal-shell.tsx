'use client';

import { useState, type ReactNode } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { getInitials } from '@/lib/format';
import { useAuth, useLogout } from '@/lib/hooks/use-auth';
import type { AlertNotification, ReminderNotification } from '@/types';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Button } from '@/components/ui/button';
import {
  AlertTriangle,
  Bell,
  Bot,
  Building2,
  CalendarDays,
  ChevronRight,
  ClipboardList,
  Clock,
  FileHeart,
  History,
  LayoutDashboard,
  LogOut,
  Menu,
  PawPrint,
  ShieldAlert,
  X,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { cn } from '@/lib/utils';

const NAV_ICON_MAP: Record<string, LucideIcon> = {
  '/overview': LayoutDashboard,
  '/pets': PawPrint,
  '/appointments': CalendarDays,
  '/assistant': Bot,
  '/dashboard': ClipboardList,
  '/alerts': AlertTriangle,
  '/records': FileHeart,
  '/schedule': Clock,
  '/history': History,
  '/clinics': Building2,
  '/ai-monitoring': ShieldAlert,
  '/audit-history': History,
};

export interface NavLinkItem {
  label: string;
  shortLabel?: string;
  href: string;
}

interface PortalShellProps {
  portalTag?: string;
  navItems: NavLinkItem[];
  children: ReactNode;
}

interface BreadcrumbSegment {
  label: string;
  href?: string;
}

function buildBreadcrumbs(
  pathname: string,
  portalTag: string | undefined,
  navItems: NavLinkItem[]
): BreadcrumbSegment[] {
  const rootLabel = portalTag
    ? portalTag
        .toLowerCase()
        .replace(/\b\w/g, (c) => c.toUpperCase())
    : 'Owner Portal';
  const rootHref = navItems[0]?.href ?? '/';
  const crumbs: BreadcrumbSegment[] = [{ label: rootLabel, href: rootHref }];

  const matchedNav = navItems.find(
    (item) => pathname === item.href || pathname.startsWith(item.href + '/')
  );

  if (matchedNav) {
    crumbs.push({ label: matchedNav.label, href: matchedNav.href });
    if (pathname !== matchedNav.href) {
      if (pathname.endsWith('/history')) {
        crumbs.push({ label: 'Medical & Weight History' });
      } else if (pathname.endsWith('/book')) {
        crumbs.push({ label: 'Book Appointment' });
      }
    }
  } else if (pathname.includes('/history')) {
    crumbs.push({ label: 'Medical & Weight History' });
  } else if (pathname.includes('/book')) {
    crumbs.push({ label: 'Book Appointment' });
  }

  return crumbs;
}

export function PortalShell({ portalTag, navItems, children }: PortalShellProps) {
  const pathname = usePathname();
  const queryClient = useQueryClient();
  const { data: user } = useAuth();
  const logout = useLogout();
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);

  const { data: notifications = [] } = useQuery<ReminderNotification[]>({
    queryKey: ['notifications', user?.user_id],
    queryFn: async () => {
      const res = await api.get<ReminderNotification[]>('/notifications');
      return res.data;
    },
    enabled: !!user,
  });

  const { data: openAlerts = [] } = useQuery<AlertNotification[]>({
    queryKey: ['open-alerts-bell', user?.user_id],
    queryFn: async () => {
      const res = await api.get<AlertNotification[]>('/alerts', {
        params: { status: 'unresolved', limit: 15 },
      });
      return res.data;
    },
    enabled: !!user,
  });

  const markReadMutation = useMutation({
    mutationFn: async (notificationId?: number) => {
      await api.patch('/notifications', notificationId ? { notification_id: notificationId } : {});
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['notifications'] });
    },
  });

  const ackAlertMutation = useMutation({
    mutationFn: async ({
      alertId,
      action,
    }: {
      alertId: number;
      action: 'read' | 'acknowledge' | 'dismiss';
    }) => {
      await api.patch(`/alerts/${alertId}`, { action });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['open-alerts-bell'] });
      queryClient.invalidateQueries({ queryKey: ['alerts'] });
    },
  });

  const unreadCount = notifications.filter((n) => !n.is_read).length;
  const unreadAlertCount = openAlerts.filter((a) => !a.is_read).length;
  const criticalOrHighAlerts = openAlerts.filter(
    (a) => a.severity === 'critical' || a.severity === 'high'
  );
  const totalBadgeCount = unreadCount + unreadAlertCount;
  const hasCriticalAlert = criticalOrHighAlerts.length > 0;
  const alertsHref =
    user?.role === 'admin'
      ? '/ai-monitoring'
      : user?.role === 'vet' || user?.role === 'staff'
      ? '/alerts'
      : '/appointments';
  const alertSectionHeading =
    user?.role === 'admin'
      ? 'Admin & Moderation Alerts'
      : user?.role === 'vet' || user?.role === 'staff'
      ? 'Clinic Alerts'
      : 'Appointment & Care Alerts';

  const breadcrumbs = buildBreadcrumbs(pathname, portalTag, navItems);

  const renderNavLinks = (onNavigate?: () => void) => (
    <nav aria-label="Portal navigation" className="space-y-1">
      {navItems.map((item) => {
        const active =
          pathname === item.href ||
          (item.href !== '/' &&
            item.href !== '/overview' &&
            pathname.startsWith(item.href + '/'));
        const Icon = NAV_ICON_MAP[item.href] ?? PawPrint;
        return (
          <Link
            key={item.href}
            href={item.href}
            onClick={onNavigate}
            aria-current={active ? 'page' : undefined}
            className={cn(
              'group flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition-colors',
              active
                ? 'bg-emerald-50 text-emerald-800 font-semibold border border-emerald-200/80 shadow-2xs'
                : 'text-slate-600 hover:bg-slate-100/80 hover:text-slate-900 border border-transparent'
            )}
          >
            <Icon
              className={cn(
                'h-4 w-4 shrink-0 transition-colors',
                active ? 'text-emerald-600' : 'text-slate-400 group-hover:text-slate-700'
              )}
              aria-hidden="true"
            />
            <span className="truncate">{item.label}</span>
          </Link>
        );
      })}
    </nav>
  );

  return (
    <div className="min-h-[100dvh] w-full max-w-[100vw] overflow-x-clip flex bg-slate-50 text-slate-900">
      {/* Desktop Left Sidebar */}
      <aside className="no-print hidden lg:flex lg:w-64 lg:shrink-0 lg:flex-col border-r border-slate-200 bg-white sticky top-0 h-[100dvh]">
        <div className="flex h-16 items-center justify-between gap-2 border-b border-slate-100 px-5">
          <Link
            href="/"
            className="text-xl font-extrabold text-emerald-600 tracking-tight flex items-center gap-2 hover:text-emerald-700 transition-colors"
          >
            <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-600 text-white shadow-xs">
              <PawPrint className="h-4 w-4" aria-hidden="true" />
            </span>
            <span>Petta</span>
          </Link>
          {portalTag && (
            <span className="text-[10px] bg-slate-100 border border-slate-200 text-slate-600 font-bold px-2 py-0.5 rounded uppercase tracking-wider">
              {portalTag.replace(' PORTAL', '')}
            </span>
          )}
        </div>

        <div className="flex-1 overflow-y-auto px-3 py-4 space-y-4">
          <div className="px-2">
            <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
              {portalTag || 'OWNER PORTAL'}
            </p>
          </div>
          {renderNavLinks()}
        </div>

        {user && (
          <div className="border-t border-slate-100 p-3 space-y-2 bg-slate-50/60">
            <div className="flex items-center gap-2.5 rounded-xl border border-slate-200 bg-white px-2.5 py-2">
              <div className="w-8 h-8 rounded-full bg-emerald-600 text-white font-bold flex items-center justify-center text-xs shrink-0">
                {getInitials(user.full_name)}
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-xs font-semibold text-slate-900 truncate">{user.full_name}</p>
                <p className="text-[10px] text-slate-500 uppercase tracking-wide font-semibold">
                  {user.role}
                </p>
              </div>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="w-full justify-start text-xs text-red-600 border-red-200/80 hover:bg-red-50 bg-white"
              onClick={() => logout.mutate()}
            >
              <LogOut className="h-3.5 w-3.5 mr-1.5" /> Sign Out
            </Button>
          </div>
        )}
      </aside>

      {/* Main Content Column */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="no-print bg-white/95 backdrop-blur-md border-b border-slate-200 sticky top-0 z-30 w-full">
          <div className="h-14 lg:h-16 px-[clamp(0.75rem,3vw,1.5rem)] flex items-center justify-between gap-2 w-full">
            <div className="flex items-center gap-2.5 min-w-0">
              {/* Mobile Sidebar Drawer Toggle */}
              <button
                type="button"
                onClick={() => setMobileDrawerOpen(true)}
                aria-label="Open navigation menu"
                className="lg:hidden min-w-[40px] min-h-[40px] inline-flex items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 cursor-pointer shrink-0"
              >
                <Menu className="h-4 w-4" />
              </button>

              <Link
                href="/"
                className="lg:hidden text-lg font-extrabold text-emerald-600 tracking-tight flex items-center gap-1.5 shrink-0"
              >
                <PawPrint className="h-5 w-5 text-emerald-600 shrink-0" aria-hidden="true" />
                <span>Petta</span>
              </Link>

              {/* Dynamic Breadcrumbs (Desktop + Tablet) */}
              <nav aria-label="Breadcrumb" className="hidden sm:flex items-center gap-1.5 text-xs min-w-0">
                {breadcrumbs.map((crumb, index) => {
                  const isLast = index === breadcrumbs.length - 1;
                  return (
                    <span key={`${crumb.label}-${index}`} className="flex items-center gap-1.5 min-w-0">
                      {index > 0 && <ChevronRight className="h-3.5 w-3.5 text-slate-400 shrink-0" />}
                      {crumb.href && !isLast ? (
                        <Link
                          href={crumb.href}
                          className="text-slate-500 hover:text-emerald-700 transition-colors truncate"
                        >
                          {crumb.label}
                        </Link>
                      ) : (
                        <span
                          className={cn(
                            'truncate',
                            isLast ? 'font-semibold text-slate-900' : 'text-slate-500'
                          )}
                        >
                          {crumb.label}
                        </span>
                      )}
                    </span>
                  );
                })}
              </nav>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {user ? (
                <>
                  <Popover>
                    <PopoverTrigger asChild>
                      <button
                        type="button"
                        className={cn(
                          'relative min-w-[40px] min-h-[40px] p-2 rounded-lg border hover:bg-slate-50 cursor-pointer flex items-center justify-center transition-colors',
                          hasCriticalAlert
                            ? 'border-red-300 bg-red-50/70 text-red-700'
                            : 'border-slate-200 text-slate-600 bg-white'
                        )}
                        aria-label="Reminders and Notifications"
                      >
                        <Bell className="h-4 w-4" />
                        {totalBadgeCount > 0 && (
                          <span
                            className={cn(
                              'absolute -top-1 -right-1 h-4 min-w-4 px-1 rounded-full text-white text-[10px] font-bold flex items-center justify-center',
                              hasCriticalAlert ? 'bg-red-600' : 'bg-amber-500'
                            )}
                          >
                            {totalBadgeCount}
                          </span>
                        )}
                      </button>
                    </PopoverTrigger>
                    <PopoverContent
                      align="end"
                      className="w-[min(22rem,calc(100vw-1.5rem))] max-w-[calc(100vw-1.5rem)] p-0 overflow-hidden bg-white/95 backdrop-blur-md shadow-xl border-slate-200"
                    >
                      <div className="flex items-center justify-between px-3.5 py-2.5 border-b border-slate-100 bg-white sticky top-0 z-10">
                        <span className="text-xs font-bold text-slate-900">
                          Alerts &amp; Reminders ({totalBadgeCount})
                        </span>
                        {unreadCount > 0 && (
                          <button
                            type="button"
                            onClick={() => markReadMutation.mutate(undefined)}
                            className="text-[11px] font-semibold text-emerald-600 hover:underline cursor-pointer"
                          >
                            Mark reminders read
                          </button>
                        )}
                      </div>
                      <div className="max-h-[min(22rem,55dvh)] overflow-y-auto divide-y divide-slate-100 bg-white">
                        {openAlerts.length > 0 && (
                          <div className="bg-red-50/50 divide-y divide-red-100">
                            <div className="px-3.5 py-1.5 flex items-center justify-between bg-red-100/70">
                              <span className="text-[10px] font-bold uppercase tracking-wider text-red-800 flex items-center gap-1">
                                <AlertTriangle className="h-3 w-3" /> {alertSectionHeading} ({openAlerts.length})
                              </span>
                              <Link
                                href={alertsHref}
                                className="text-[10px] font-bold text-red-700 hover:underline"
                              >
                                Open Center →
                              </Link>
                            </div>
                            {openAlerts.slice(0, 5).map((alert) => (
                              <div
                                key={alert.alert_id}
                                className={cn(
                                  'p-3 text-xs space-y-1',
                                  alert.is_read ? 'opacity-75' : 'bg-red-50/40'
                                )}
                              >
                                <div className="flex items-center justify-between gap-2">
                                  <span className="font-bold text-red-900">{alert.title}</span>
                                  <span className="text-[9px] font-bold uppercase px-1.5 py-0.5 rounded bg-red-600 text-white shrink-0">
                                    {alert.severity}
                                  </span>
                                </div>
                                <p className="text-red-800/90 leading-relaxed line-clamp-2">
                                  {alert.message}
                                </p>
                                <div className="flex items-center gap-3">
                                  {!alert.is_read && (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        ackAlertMutation.mutate({
                                          alertId: alert.alert_id,
                                          action: 'read',
                                        })
                                      }
                                      className="text-[10px] font-semibold text-emerald-700 hover:underline cursor-pointer"
                                    >
                                      Mark read
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    onClick={() =>
                                      ackAlertMutation.mutate({
                                        alertId: alert.alert_id,
                                        action: user.role === 'owner' ? 'dismiss' : 'acknowledge',
                                      })
                                    }
                                    className="text-[10px] font-semibold text-red-700 hover:underline cursor-pointer"
                                  >
                                    {user.role === 'owner' ? 'Dismiss' : 'Acknowledge'}
                                  </button>
                                </div>
                              </div>
                            ))}
                          </div>
                        )}

                        {notifications.length === 0 && openAlerts.length === 0 ? (
                          <p className="p-4 text-xs text-slate-500 text-center">
                            No active alerts or reminders right now.
                          </p>
                        ) : (
                          notifications.map((n) => (
                            <div
                              key={n.notification_id}
                              onClick={() => !n.is_read && markReadMutation.mutate(n.notification_id)}
                              className={cn(
                                'p-3 text-xs space-y-1 cursor-pointer hover:bg-slate-50',
                                !n.is_read && 'bg-emerald-50/40'
                              )}
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span className="font-bold text-slate-900">{n.title}</span>
                                {!n.is_read && (
                                  <span className="h-2 w-2 rounded-full bg-emerald-500 shrink-0" />
                                )}
                              </div>
                              <p className="text-slate-600 leading-relaxed">{n.message}</p>
                            </div>
                          ))
                        )}
                      </div>
                    </PopoverContent>
                  </Popover>

                  <Popover>
                    <PopoverTrigger asChild>
                      <button
                        type="button"
                        className="flex items-center gap-2 min-h-[40px] px-2.5 py-1 rounded-full bg-slate-100 border border-slate-200 hover:bg-slate-200/70 transition-colors cursor-pointer"
                        aria-label={user.full_name}
                      >
                        <span className="text-xs font-medium text-slate-700 hidden md:inline whitespace-nowrap">
                          {user.full_name}
                        </span>
                        <div className="w-7 h-7 rounded-full bg-emerald-600 text-white font-bold flex items-center justify-center text-xs shrink-0">
                          {getInitials(user.full_name)}
                        </div>
                      </button>
                    </PopoverTrigger>
                    <PopoverContent
                      align="end"
                      className="w-[min(16rem,calc(100vw-1.5rem))] max-w-[calc(100vw-1.5rem)] p-3 space-y-3 bg-white/95 backdrop-blur-md shadow-xl border-slate-200"
                    >
                      <div className="border-b border-slate-100 pb-2">
                        <p className="text-xs font-bold text-slate-900">{user.full_name}</p>
                        <p className="text-[11px] text-slate-500 truncate">{user.email}</p>
                        <span className="inline-block mt-1 text-[10px] font-bold uppercase px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200">
                          Role: {user.role}
                        </span>
                      </div>
                      <Button
                        variant="outline"
                        size="sm"
                        className="w-full text-xs text-red-600 border-red-200 hover:bg-red-50"
                        onClick={() => logout.mutate()}
                      >
                        <LogOut className="h-3.5 w-3.5 mr-1.5" /> Sign Out / Switch Account
                      </Button>
                    </PopoverContent>
                  </Popover>
                </>
              ) : (
                <div className="flex items-center gap-2">
                  <Link href="/login">
                    <Button size="sm" variant="outline">
                      Sign In
                    </Button>
                  </Link>
                  <Link href="/register">
                    <Button size="sm">Register</Button>
                  </Link>
                </div>
              )}
            </div>
          </div>

          {/* Mobile quick tab bar */}
          <nav
            className="lg:hidden border-t border-slate-100 bg-slate-50/70 grid px-1 w-full"
            style={{ gridTemplateColumns: `repeat(${Math.max(1, navItems.length)}, minmax(0, 1fr))` }}
          >
            {navItems.map((item) => {
              const active =
                pathname === item.href ||
                (item.href !== '/' &&
                  item.href !== '/overview' &&
                  pathname.startsWith(item.href + '/'));
              const Icon = NAV_ICON_MAP[item.href] ?? PawPrint;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={cn(
                    'flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium min-h-[44px] px-1 py-1 border-b-2 transition-colors text-center',
                    active
                      ? 'text-emerald-700 font-semibold border-emerald-600 bg-white/80'
                      : 'text-slate-600 border-transparent hover:text-slate-900'
                  )}
                >
                  <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span className="leading-tight whitespace-nowrap truncate max-w-full">
                    {item.shortLabel || item.label}
                  </span>
                </Link>
              );
            })}
          </nav>
        </header>

        {/* Mobile Drawer */}
        {mobileDrawerOpen && (
          <div className="no-print lg:hidden fixed inset-0 z-50 flex">
            <div
              className="fixed inset-0 bg-black/50 backdrop-blur-xs"
              onClick={() => setMobileDrawerOpen(false)}
            />
            <div className="relative z-10 flex w-72 max-w-[85vw] flex-col bg-white shadow-2xl h-full">
              <div className="flex h-14 items-center justify-between border-b border-slate-100 px-4">
                <span className="font-extrabold text-emerald-700 flex items-center gap-2">
                  <PawPrint className="h-4 w-4" /> Petta
                </span>
                <button
                  type="button"
                  onClick={() => setMobileDrawerOpen(false)}
                  aria-label="Close navigation menu"
                  className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <div className="flex-1 overflow-y-auto p-3 space-y-3">
                <p className="px-2 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                  {portalTag || 'OWNER PORTAL'}
                </p>
                {renderNavLinks(() => setMobileDrawerOpen(false))}
              </div>
              {user && (
                <div className="border-t border-slate-100 p-3">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="w-full justify-start text-xs text-red-600 border-red-200 hover:bg-red-50"
                    onClick={() => {
                      setMobileDrawerOpen(false);
                      logout.mutate();
                    }}
                  >
                    <LogOut className="h-3.5 w-3.5 mr-1.5" /> Sign Out
                  </Button>
                </div>
              )}
            </div>
          </div>
        )}

        <main className="flex-1 pb-10 w-full min-w-0 overflow-x-hidden">{children}</main>
      </div>
    </div>
  );
}
