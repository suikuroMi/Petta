'use client';

import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/hooks/use-auth';
import { formatAge, formatDateDisplay, formatTimeDisplay } from '@/lib/format';
import { SpeciesAvatar } from '@/components/ui/species-badge';
import type { Appointment, AuditLogEntry, Pet, ReminderNotification } from '@/types';
import { AppointmentStatusBadge } from '@/components/status-badge';
import { formatAppointmentPetNames } from '@/components/pet-multi-select';
import { formatAuditEntry } from '@/lib/audit-formatter';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Bell,
  Bot,
  CalendarPlus,
  Heart,
  History,
  ArrowRight,
  Calendar,
  MapPin,
} from 'lucide-react';

export default function OwnerOverviewPage() {
  const { data: user } = useAuth();

  const { data: pets = [], isLoading: petsLoading } = useQuery<Pet[]>({
    queryKey: ['my-pets'],
    queryFn: async () => (await api.get<Pet[]>('/pets')).data,
  });

  const { data: appointments = [], isLoading: apptsLoading } = useQuery<Appointment[]>({
    queryKey: ['my-appointments'],
    queryFn: async () => (await api.get<Appointment[]>('/appointments')).data,
  });

  const { data: notifications = [], isLoading: notifsLoading } = useQuery<ReminderNotification[]>({
    queryKey: ['notifications', user?.user_id],
    queryFn: async () => (await api.get<ReminderNotification[]>('/notifications')).data,
  });

  const { data: recentActivity = [] } = useQuery<AuditLogEntry[]>({
    queryKey: ['owner-recent-activity', user?.user_id],
    queryFn: async () =>
      (await api.get<AuditLogEntry[]>('/audit-logs', { params: { limit: 6 } })).data,
  });

  const upcomingAppts = appointments.filter(
    (a) => a.status !== 'Completed' && a.status !== 'Cancelled'
  );
  const reminderAlerts = notifications.filter((n) => n.type === 'booster' || n.type === 'deworming');

  return (
    <div className="w-full max-w-6xl mx-auto px-[clamp(1rem,3vw,1.5rem)] py-[clamp(1rem,2.5vh,1.75rem)] space-y-[clamp(1rem,2.5vh,1.5rem)] overflow-x-clip">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-[clamp(0.75rem,2vw,1rem)]">
        <div>
          <h1 className="text-[clamp(1.25rem,4vw,1.75rem)] font-bold text-slate-900 leading-tight">
            Welcome back, {user?.full_name.split(' ')[0] || 'Pet Owner'}
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Track your pets&apos; digital health ledgers, upcoming booster reminders, and clinic visits.
          </p>
        </div>
        <div className="flex flex-wrap sm:flex-nowrap gap-2">
          <Link href="/pets" className="grow sm:grow-0">
            <Button size="sm" variant="outline" className="w-full sm:w-auto">
              Manage Pets
            </Button>
          </Link>
          <Link href="/appointments/book" className="grow sm:grow-0">
            <Button size="sm" className="w-full sm:w-auto">
              <CalendarPlus className="h-4 w-4" /> Book Appointment
            </Button>
          </Link>
        </div>
      </div>

      {/* Summary Cards */}
      <section className="grid grid-cols-1 sm:grid-cols-3 gap-[clamp(0.75rem,2vw,1rem)]">
        <Card>
          <CardContent className="p-4">
            <p className="text-xs font-semibold uppercase text-slate-400">Registered Pets</p>
            {petsLoading ? (
              <div className="h-8 w-32 bg-slate-100 rounded animate-pulse mt-1" />
            ) : (
              <p className="text-2xl font-bold text-slate-900 mt-1">{pets.length} Companions</p>
            )}
            <p className="text-[11px] text-slate-500 mt-0.5">Active digital health passports</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <p className="text-xs font-semibold uppercase text-slate-400">Upcoming Visits</p>
            {apptsLoading ? (
              <div className="h-8 w-28 bg-emerald-50 rounded animate-pulse mt-1" />
            ) : (
              <p className="text-2xl font-bold text-emerald-600 mt-1">
                {upcomingAppts.length} Scheduled
              </p>
            )}
            <p className="text-[11px] text-slate-500 mt-0.5">Real-time clinic reservations</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <p className="text-xs font-semibold uppercase text-slate-400">Preventive Alerts</p>
            {notifsLoading ? (
              <div className="h-8 w-24 bg-amber-50 rounded animate-pulse mt-1" />
            ) : (
              <p className="text-2xl font-bold text-amber-600 mt-1">
                {reminderAlerts.length} Due Soon
              </p>
            )}
            <p className="text-[11px] text-slate-500 mt-0.5">Vaccines &amp; deworming cycles</p>
          </CardContent>
        </Card>
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left: Pets & Upcoming Visits */}
        <div className="lg:col-span-7 space-y-6">
          <Card>
            <CardHeader className="pb-3 flex flex-row items-center justify-between">
              <CardTitle className="flex items-center gap-2 text-sm">
                <Heart className="h-4 w-4 text-emerald-600" /> My Pets
              </CardTitle>
              <Link href="/pets" className="text-xs font-semibold text-emerald-600 hover:underline">
                View All
              </Link>
            </CardHeader>
            <CardContent className="space-y-2.5">
              {petsLoading ? (
                <div className="space-y-2">
                  <div className="h-14 rounded-xl bg-slate-100 animate-pulse" />
                  <div className="h-14 rounded-xl bg-slate-100 animate-pulse" />
                </div>
              ) : pets.length === 0 ? (
                <p className="text-xs text-slate-500 py-3">
                  No pets registered yet. Add your first pet to start tracking vaccinations.
                </p>
              ) : (
                pets.map((pet) => (
                  <div
                    key={pet.pet_id}
                    className="p-3 border border-slate-200 rounded-xl flex items-center justify-between gap-3 hover:border-slate-300 transition-colors"
                  >
                    <div className="flex items-center gap-3">
                      <SpeciesAvatar species={pet.species} size="sm" />
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="text-sm font-bold text-slate-900">{pet.name}</span>
                          <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200">
                            {pet.species}
                          </span>
                        </div>
                        <p className="text-xs text-slate-500">
                          {pet.breed} • {formatAge(pet.date_of_birth)}
                          {pet.current_weight_kg ? ` • ${pet.current_weight_kg} kg` : ''}
                        </p>
                      </div>
                    </div>
                    <Link href={`/pets/${pet.pet_id}/history`}>
                      <Button size="sm" variant="outline">
                        Ledger <ArrowRight className="h-3.5 w-3.5" />
                      </Button>
                    </Link>
                  </div>
                ))
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-3 flex flex-row items-center justify-between">
              <CardTitle className="flex items-center gap-2 text-sm">
                <Calendar className="h-4 w-4 text-emerald-600" /> Active Appointments
              </CardTitle>
              <Link
                href="/appointments"
                className="text-xs font-semibold text-emerald-600 hover:underline"
              >
                Manage All
              </Link>
            </CardHeader>
            <CardContent className="space-y-2.5">
              {apptsLoading ? (
                <div className="space-y-2">
                  <div className="h-14 rounded-xl bg-slate-100 animate-pulse" />
                  <div className="h-14 rounded-xl bg-slate-100 animate-pulse" />
                </div>
              ) : upcomingAppts.length === 0 ? (
                <div className="text-center py-6 space-y-2">
                  <p className="text-xs text-slate-500">No upcoming clinic appointments.</p>
                  <Link href="/appointments/book">
                    <Button size="sm">Book Clinic Visit</Button>
                  </Link>
                </div>
              ) : (
                upcomingAppts.slice(0, 4).map((appt) => (
                  <div
                    key={appt.appt_id}
                    className="p-3 border border-slate-200 rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                  >
                    <div className="space-y-0.5 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-xs font-bold text-slate-900">
                          {formatAppointmentPetNames(appt)}: {appt.service_type}
                        </span>
                        <AppointmentStatusBadge status={appt.status} />
                      </div>
                      <p className="text-xs text-slate-500 flex items-center gap-1.5">
                        <MapPin className="h-3 w-3 shrink-0" /> {appt.clinic_name}
                      </p>
                    </div>
                    <div className="text-xs font-mono font-semibold text-slate-700 whitespace-nowrap shrink-0">
                      {formatDateDisplay(appt.schedule_date)} • {formatTimeDisplay(appt.time_slot)}
                    </div>
                  </div>
                ))
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="flex items-center gap-2 text-sm">
                <History className="h-4 w-4 text-slate-600" /> Recent Activity
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-2">
              {recentActivity.length === 0 ? (
                <p className="text-xs text-slate-500">
                  Your pet profile, weight, and booking activity will appear here.
                </p>
              ) : (
                recentActivity.map((item) => {
                  const formatted = formatAuditEntry(item);
                  return (
                    <div
                      key={item.audit_id}
                      className="flex items-center justify-between gap-3 rounded-lg border border-slate-100 bg-slate-50/70 px-3 py-2 text-xs"
                    >
                      <div className="min-w-0">
                        <p className="font-semibold text-slate-800 truncate">
                          {formatted.title}
                          {item.pet_name ? ` — ${item.pet_name}` : ''}
                        </p>
                        <p className="text-[11px] text-slate-500 truncate">
                          {formatted.summary}
                        </p>
                      </div>
                      <span className="text-[10px] font-mono text-slate-400 whitespace-nowrap shrink-0">
                        {formatDateDisplay(item.created_at.slice(0, 10))}
                      </span>
                    </div>
                  );
                })
              )}
            </CardContent>
          </Card>
        </div>

        {/* Right: Preventive Reminders & AI Care Assistant Phase 2 Card */}
        <div className="lg:col-span-5 space-y-6">
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="flex items-center gap-2 text-sm">
                <Bell className="h-4 w-4 text-amber-600" /> Booster &amp; Care Reminders
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-2.5">
              {notifsLoading ? (
                <div className="space-y-2">
                  <div className="h-14 rounded-xl bg-slate-100 animate-pulse" />
                  <div className="h-14 rounded-xl bg-slate-100 animate-pulse" />
                </div>
              ) : notifications.length === 0 ? (
                <p className="text-xs text-slate-500">Everything is up to date.</p>
              ) : (
                notifications.slice(0, 5).map((n) => (
                  <div
                    key={n.notification_id}
                    className="p-3 rounded-xl border border-slate-200 bg-slate-50/70 space-y-1 text-xs"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-slate-900">{n.title}</span>
                      {n.due_date && (
                        <span className="text-[10px] font-mono font-semibold text-amber-700 bg-amber-50 border border-amber-200 px-1.5 py-0.5 rounded whitespace-nowrap shrink-0">
                          {formatDateDisplay(n.due_date)}
                        </span>
                      )}
                    </div>
                    <p className="text-slate-600 leading-relaxed">{n.message}</p>
                  </div>
                ))
              )}
            </CardContent>
          </Card>

          <Card className="border-emerald-200 bg-emerald-50/40">
            <CardHeader className="pb-2">
              <CardTitle className="flex items-center gap-2 text-sm text-emerald-900">
                <Bot className="h-4 w-4 text-emerald-600" /> AI Care Assistant
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3 text-xs text-emerald-950/80">
              <p className="leading-relaxed">
                Ask symptom questions with allergy safety checks, emergency escalation alerts, and
                instant clinic appointment drafting.
              </p>
              <Link href="/assistant" className="block">
                <Button size="sm" variant="outline" className="w-full bg-white">
                  Open Care Assistant <ArrowRight className="h-3.5 w-3.5" />
                </Button>
              </Link>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
