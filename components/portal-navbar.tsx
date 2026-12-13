'use client';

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
  ClipboardList,
  Clock,
  FileHeart,
  History,
  LayoutDashboard,
  LogOut,
  PawPrint,
  ShieldAlert,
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

interface NavLinkItem {
  label: string;
  shortLabel?: string;
  href: string;
}

interface PortalNavbarProps {
  portalTag?: string;
  navItems: NavLinkItem[];
}

export function PortalNavbar({ portalTag, navItems }: PortalNavbarProps) {
  const pathname = usePathname();
  const queryClient = useQueryClient();
  const { data: user } = useAuth();
  const logout = useLogout();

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
    mutationFn: async (alertId: number) => {
      await api.patch(`/alerts/${alertId}`, { action: 'acknowledge' });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['open-alerts-bell'] });
      queryClient.invalidateQueries({ queryKey: ['alerts'] });
    },
  });

  const unreadCount = notifications.filter((n) => !n.is_read).length;
  const criticalOrHighAlerts = openAlerts.filter(
    (a) => a.severity === 'critical' || a.severity === 'high'
  );
  const totalBadgeCount = unreadCount + openAlerts.length;
  const hasCriticalAlert = criticalOrHighAlerts.length > 0;
  const alertsHref =
    user?.role === 'admin'
      ? '/ai-monitoring'
      : user?.role === 'vet' || user?.role === 'staff'
      ? '/alerts'
      : '/appointments';

  return (
    <header className="no-print bg-white/95 backdrop-blur-md border-b border-slate-200 sticky top-0 z-30 w-full max-w-[100vw]">
      <div className="px-[clamp(0.75rem,3vw,1.5rem)] py-[clamp(0.375rem,1.2vh,0.625rem)] flex items-center justify-between gap-2 w-full">
        <div className="flex items-center gap-3 lg:gap-5 min-w-0">
          <Link
            href="/"
            className="text-lg md:text-xl font-bold text-emerald-600 tracking-tight flex items-center gap-1.5 shrink-0 transition-colors duration-150 hover:text-emerald-700"
          >
            <PawPrint className="h-5 w-5 text-emerald-600 shrink-0" aria-hidden="true" />
            <span>Petta</span>
          </Link>

          {portalTag && (
            <span className="hidden min-[360px]:inline-block text-xs bg-slate-100 border border-slate-200 text-slate-700 font-bold px-2 py-0.5 rounded uppercase tracking-wider shrink-0">
              {portalTag}
            </span>
          )}

          <nav className="hidden lg:flex items-center gap-4 xl:gap-5 text-sm font-medium min-w-0">
            {navItems.map((item) => {
              const active =
                pathname === item.href ||
                (item.href !== '/' &&
                  item.href !== '/overview' &&
                  pathname.startsWith(item.href + '/'));
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={cn(
                    'py-1 border-b-2 transition-colors duration-150 hover:text-emerald-600 whitespace-nowrap',
                    active
                      ? 'border-emerald-600 text-emerald-600 font-semibold'
                      : 'border-transparent text-slate-600'
                  )}
                >
                  {item.label}
                </Link>
              );
            })}
          </nav>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {user && (
            <>
              <Popover>
                <PopoverTrigger asChild>
                  <button
                    type="button"
                    className={cn(
                      'relative min-w-[44px] min-h-[44px] p-2.5 rounded-lg border hover:bg-slate-50 cursor-pointer flex items-center justify-center',
                      hasCriticalAlert
                        ? 'border-red-300 bg-red-50/70 text-red-700'
                        : 'border-slate-200 text-slate-600'
                    )}
                    aria-label="Reminders and Notifications"
                  >
                    <Bell className="h-4 w-4" />
                    {totalBadgeCount > 0 && (
                      <span
                        className={cn(
                          'absolute -top-1 -right-1 h-4 min-w-4 px-1 rounded-full text-white text-xs font-bold flex items-center justify-center',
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
                    {/* Pinned Priority Urgent Alerts (never hidden by low-priority reminders) */}
                    {openAlerts.length > 0 && (
                      <div className="bg-red-50/50 divide-y divide-red-100">
                        <div className="px-3.5 py-1.5 flex items-center justify-between bg-red-100/70">
                          <span className="text-[10px] font-bold uppercase tracking-wider text-red-800 flex items-center gap-1">
                            <AlertTriangle className="h-3 w-3" /> Urgent Alerts ({openAlerts.length})
                          </span>
                          <Link
                            href={alertsHref}
                            className="text-[10px] font-bold text-red-700 hover:underline"
                          >
                            Open Center →
                          </Link>
                        </div>
                        {openAlerts.slice(0, 5).map((alert) => (
                          <div key={alert.alert_id} className="p-3 text-xs space-y-1">
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-bold text-red-900">{alert.title}</span>
                              <span className="text-[9px] font-bold uppercase px-1.5 py-0.5 rounded bg-red-600 text-white shrink-0">
                                {alert.severity}
                              </span>
                            </div>
                            <p className="text-red-800/90 leading-relaxed line-clamp-2">
                              {alert.message}
                            </p>
                            {user.role !== 'owner' && (
                              <button
                                type="button"
                                onClick={() => ackAlertMutation.mutate(alert.alert_id)}
                                className="text-[10px] font-semibold text-red-700 hover:underline cursor-pointer"
                              >
                                Acknowledge
                              </button>
                            )}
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
                    className="flex items-center gap-2 min-h-[44px] px-2 py-1 rounded-full bg-slate-100 border border-slate-200 hover:bg-slate-200/70 transition-colors cursor-pointer"
                    aria-label={user.full_name}
                  >
                    <span className="text-xs font-medium text-slate-700 hidden xl:inline whitespace-nowrap">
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
          )}

          {!user && (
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

      {/* Mobile & Tablet sub-header navigation (sits cleanly inside sticky header, never overlapping page buttons) */}
      <nav
        className="lg:hidden border-t border-slate-100 bg-slate-50/70 grid px-1 w-full max-w-[100vw]"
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
                'flex flex-col items-center justify-center gap-0.5 text-xs font-medium min-h-[44px] px-1 py-1 border-b-2 transition-colors duration-150 text-center',
                active
                  ? 'text-emerald-700 font-semibold border-emerald-600 bg-white/80'
                  : 'text-slate-600 border-transparent hover:text-slate-900'
              )}
            >
              <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span className="leading-tight whitespace-nowrap">{item.shortLabel || item.label}</span>
            </Link>
          );
        })}
      </nav>
    </header>
  );
}
