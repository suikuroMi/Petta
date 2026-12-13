'use client';

import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import type { AdminOverviewStats } from '@/types';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Activity,
  AlertTriangle,
  Building2,
  Calendar,
  PawPrint,
  ShieldAlert,
  Users,
} from 'lucide-react';

export function AdminStatsOverview() {
  const { data: stats, isLoading } = useQuery<AdminOverviewStats>({
    queryKey: ['admin-overview-stats'],
    queryFn: async () => (await api.get<AdminOverviewStats>('/admin/stats')).data,
  });

  if (isLoading) {
    return (
      <div className="grid grid-cols-2 lg:grid-cols-6 gap-3">
        {Array.from({ length: 6 }).map((_, i) => (
          <div
            key={i}
            className="h-24 rounded-xl border border-slate-200 bg-white p-4 animate-pulse"
          />
        ))}
      </div>
    );
  }

  if (!stats) return null;

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
        <Card>
          <CardContent className="p-3.5 space-y-1">
            <div className="flex items-center justify-between text-slate-400">
              <span className="text-[10px] font-bold uppercase tracking-wider">Total Users</span>
              <Users className="h-3.5 w-3.5 text-emerald-600" />
            </div>
            <p className="text-2xl font-bold text-slate-900">{stats.users.total}</p>
            <p className="text-[11px] text-slate-500">
              {stats.users.vets} Vets • {stats.users.staff} Staff • {stats.users.owners} Owners
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-3.5 space-y-1">
            <div className="flex items-center justify-between text-slate-400">
              <span className="text-[10px] font-bold uppercase tracking-wider">Clinics</span>
              <Building2 className="h-3.5 w-3.5 text-emerald-600" />
            </div>
            <p className="text-2xl font-bold text-slate-900">{stats.clinics.total}</p>
            <p className="text-[11px] text-slate-500">
              {stats.clinics.active} Active • {stats.clinics.verified} Verified
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-3.5 space-y-1">
            <div className="flex items-center justify-between text-slate-400">
              <span className="text-[10px] font-bold uppercase tracking-wider">Registered Pets</span>
              <PawPrint className="h-3.5 w-3.5 text-emerald-600" />
            </div>
            <p className="text-2xl font-bold text-slate-900">{stats.pets.total}</p>
            <p className="text-[11px] text-slate-500">Active patient passports</p>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-3.5 space-y-1">
            <div className="flex items-center justify-between text-slate-400">
              <span className="text-[10px] font-bold uppercase tracking-wider">Appointments</span>
              <Calendar className="h-3.5 w-3.5 text-sky-600" />
            </div>
            <p className="text-2xl font-bold text-slate-900">{stats.appointments.total}</p>
            <p className="text-[11px] text-slate-500">
              {stats.appointments.today} Today • {stats.appointments.pending} Pending
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-3.5 space-y-1">
            <div className="flex items-center justify-between text-slate-400">
              <span className="text-[10px] font-bold uppercase tracking-wider">AI Flags</span>
              <ShieldAlert className="h-3.5 w-3.5 text-amber-600" />
            </div>
            <p className="text-2xl font-bold text-amber-700">{stats.ai_monitoring.pending_review}</p>
            <p className="text-[11px] text-slate-500">
              Pending • {stats.ai_monitoring.total_flags} Total
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-3.5 space-y-1">
            <div className="flex items-center justify-between text-slate-400">
              <span className="text-[10px] font-bold uppercase tracking-wider">Urgent Alerts</span>
              <AlertTriangle className="h-3.5 w-3.5 text-red-600" />
            </div>
            <p className="text-2xl font-bold text-red-600">{stats.alerts.open_alerts}</p>
            <p className="text-[11px] text-slate-500">
              {stats.alerts.critical_alerts} Critical •{' '}
              <Link href="/ai-monitoring" className="text-emerald-700 font-semibold hover:underline">
                Review
              </Link>
            </p>
          </CardContent>
        </Card>
      </div>

      {stats.clinic_activity.length > 0 && (
        <Card>
          <CardHeader className="pb-2.5 flex flex-row items-center justify-between">
            <CardTitle className="text-sm flex items-center gap-2">
              <Activity className="h-4 w-4 text-emerald-600" />
              Partner Clinic Activity Snapshot
            </CardTitle>
            <Link href="/audit-history" className="text-xs font-semibold text-emerald-700 hover:underline">
              View System Audit Logs →
            </Link>
          </CardHeader>
          <CardContent>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
              {stats.clinic_activity.slice(0, 4).map((ca) => (
                <div
                  key={ca.clinic_id}
                  className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 text-xs space-y-1"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-slate-900 truncate">{ca.clinic_name}</span>
                    <Badge
                      variant="outline"
                      className={
                        ca.is_active
                          ? 'text-[10px] bg-emerald-50 text-emerald-700 border-emerald-200'
                          : 'text-[10px] bg-red-50 text-red-700 border-red-200'
                      }
                    >
                      {ca.is_active ? 'Active' : 'Inactive'}
                    </Badge>
                  </div>
                  <p className="text-[11px] text-slate-500 truncate">{ca.location}</p>
                  <p className="text-[11px] font-medium text-slate-700">
                    {ca.appointment_count} Visits • {ca.vet_count} Vets • {ca.staff_count} Staff
                  </p>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
