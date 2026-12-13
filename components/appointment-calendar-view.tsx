'use client';

import { useMemo, useState } from 'react';
import {
  addDays,
  addMonths,
  addWeeks,
  eachDayOfInterval,
  endOfMonth,
  endOfWeek,
  format,
  isSameMonth,
  isToday,
  parseISO,
  startOfMonth,
  startOfWeek,
  subDays,
  subMonths,
  subWeeks,
} from 'date-fns';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { formatDateDisplay, formatTimeDisplay } from '@/lib/format';
import type { Appointment, AppointmentStatus } from '@/types';
import { AppointmentStatusBadge } from '@/components/status-badge';
import { formatAppointmentPetNames } from '@/components/pet-multi-select';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Calendar as CalendarIcon,
  ChevronLeft,
  ChevronRight,
  Clock,
  MapPin,
  RefreshCw,
  Stethoscope,
  X,
} from 'lucide-react';
import { cn } from '@/lib/utils';

type CalendarGranularity = 'month' | 'week' | 'day';

interface ClinicVetOption {
  user_id: number;
  full_name: string;
  specialization?: string | null;
}

interface AppointmentCalendarViewProps {
  appointments: Appointment[];
  monthDate: Date;
  onMonthChange: (nextMonth: Date) => void;
  canManageClinic?: boolean;
  onReschedule?: (appt: Appointment) => void;
  onCancel?: (appt: Appointment) => void;
  onAssignVet?: (apptId: number, vetId: number | null) => Promise<void>;
}

const STATUS_DOT_COLOR: Record<AppointmentStatus, string> = {
  Pending: 'bg-amber-500',
  Confirmed: 'bg-emerald-500',
  'Checked-In': 'bg-sky-500',
  'In-Consultation': 'bg-indigo-500',
  Completed: 'bg-slate-400',
  Cancelled: 'bg-red-400',
};

export function AppointmentCalendarView({
  appointments,
  monthDate,
  onMonthChange,
  canManageClinic = false,
  onReschedule,
  onCancel,
  onAssignVet,
}: AppointmentCalendarViewProps) {
  const [granularity, setGranularity] = useState<CalendarGranularity>('month');
  const [selectedDateStr, setSelectedDateStr] = useState<string>(
    format(new Date(), 'yyyy-MM-dd')
  );
  const [inlineStatusFilter, setInlineStatusFilter] = useState<string>('all');
  const [inlineVetFilter, setInlineVetFilter] = useState<string>('all');
  const [inlineClinicFilter, setInlineClinicFilter] = useState<string>('all');
  const [detailAppt, setDetailAppt] = useState<Appointment | null>(null);
  const [assigningVet, setAssigningVet] = useState(false);

  const selectedDateObj = useMemo(() => {
    const parsed = parseISO(selectedDateStr);
    return Number.isNaN(parsed.getTime()) ? new Date() : parsed;
  }, [selectedDateStr]);

  const distinctClinics = useMemo(() => {
    const map = new Map<string, string>();
    for (const a of appointments) {
      if (a.clinic_id && a.clinic_name) {
        map.set(String(a.clinic_id), a.clinic_name);
      }
    }
    return Array.from(map.entries());
  }, [appointments]);

  const distinctVets = useMemo(() => {
    const map = new Map<string, string>();
    for (const a of appointments) {
      if (a.attending_vet_id && a.vet_name) {
        map.set(String(a.attending_vet_id), a.vet_name);
      }
    }
    return Array.from(map.entries());
  }, [appointments]);

  const filteredAppointments = useMemo(() => {
    return appointments.filter((a) => {
      if (inlineStatusFilter !== 'all' && a.status !== inlineStatusFilter) return false;
      if (inlineClinicFilter !== 'all' && String(a.clinic_id) !== inlineClinicFilter) return false;
      if (inlineVetFilter === 'unassigned' && a.attending_vet_id != null) return false;
      if (
        inlineVetFilter !== 'all' &&
        inlineVetFilter !== 'unassigned' &&
        String(a.attending_vet_id ?? '') !== inlineVetFilter
      ) {
        return false;
      }
      return true;
    });
  }, [appointments, inlineStatusFilter, inlineClinicFilter, inlineVetFilter]);

  const monthStart = startOfMonth(monthDate);
  const monthEnd = endOfMonth(monthDate);
  const gridStart = startOfWeek(monthStart, { weekStartsOn: 0 });
  const gridEnd = endOfWeek(monthEnd, { weekStartsOn: 0 });
  const monthDays = eachDayOfInterval({ start: gridStart, end: gridEnd });

  const weekStart = startOfWeek(selectedDateObj, { weekStartsOn: 0 });
  const weekEnd = endOfWeek(selectedDateObj, { weekStartsOn: 0 });
  const weekDays = eachDayOfInterval({ start: weekStart, end: weekEnd });

  const appointmentsByDate = useMemo(() => {
    const map = new Map<string, Appointment[]>();
    for (const appt of filteredAppointments) {
      const key = appt.schedule_date.slice(0, 10);
      const list = map.get(key) ?? [];
      list.push(appt);
      map.set(key, list);
    }
    for (const [, list] of map) {
      list.sort((a, b) => a.time_slot.localeCompare(b.time_slot));
    }
    return map;
  }, [filteredAppointments]);

  const selectedDayAppointments = appointmentsByDate.get(selectedDateStr) ?? [];

  const { data: clinicVets = [] } = useQuery<ClinicVetOption[]>({
    queryKey: ['clinic-vets', detailAppt?.clinic_id],
    queryFn: async () =>
      (await api.get<ClinicVetOption[]>(`/clinics/${detailAppt!.clinic_id}/vets`)).data,
    enabled: Boolean(detailAppt && canManageClinic),
  });

  const handleTodayClick = () => {
    const now = new Date();
    onMonthChange(startOfMonth(now));
    setSelectedDateStr(format(now, 'yyyy-MM-dd'));
  };

  const handlePrev = () => {
    if (granularity === 'month') {
      const prev = subMonths(monthStart, 1);
      onMonthChange(prev);
      return;
    }
    if (granularity === 'week') {
      const prev = subWeeks(selectedDateObj, 1);
      setSelectedDateStr(format(prev, 'yyyy-MM-dd'));
      if (!isSameMonth(prev, monthStart)) onMonthChange(startOfMonth(prev));
      return;
    }
    const prev = subDays(selectedDateObj, 1);
    setSelectedDateStr(format(prev, 'yyyy-MM-dd'));
    if (!isSameMonth(prev, monthStart)) onMonthChange(startOfMonth(prev));
  };

  const handleNext = () => {
    if (granularity === 'month') {
      const next = addMonths(monthStart, 1);
      onMonthChange(next);
      return;
    }
    if (granularity === 'week') {
      const next = addWeeks(selectedDateObj, 1);
      setSelectedDateStr(format(next, 'yyyy-MM-dd'));
      if (!isSameMonth(next, monthStart)) onMonthChange(startOfMonth(next));
      return;
    }
    const next = addDays(selectedDateObj, 1);
    setSelectedDateStr(format(next, 'yyyy-MM-dd'));
    if (!isSameMonth(next, monthStart)) onMonthChange(startOfMonth(next));
  };

  const headerTitle =
    granularity === 'month'
      ? format(monthStart, 'MMMM yyyy')
      : granularity === 'week'
      ? `${format(weekStart, 'MMM d')} – ${format(weekEnd, 'MMM d, yyyy')}`
      : format(selectedDateObj, 'EEEE, MMM d, yyyy');

  return (
    <div className="space-y-4">
      <div className="bg-white border border-slate-200 rounded-xl shadow-sm overflow-hidden">
        {/* Calendar Header Controls */}
        <div className="px-4 py-3 border-b border-slate-200 flex flex-col gap-3 bg-slate-50/70">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-8 w-8 p-0 bg-white"
                aria-label="Previous Period"
                onClick={handlePrev}
              >
                <ChevronLeft className="h-4 w-4" />
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-8 w-8 p-0 bg-white"
                aria-label="Next Period"
                onClick={handleNext}
              >
                <ChevronRight className="h-4 w-4" />
              </Button>
              <h2 className="text-sm md:text-base font-bold text-slate-900 ml-1">
                {headerTitle}
              </h2>
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              {/* Month / Week / Day View Switcher */}
              <div
                role="group"
                aria-label="Calendar view mode"
                className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5"
              >
                {(['month', 'week', 'day'] as const).map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => setGranularity(mode)}
                    className={cn(
                      'px-2.5 py-1 rounded-md text-xs font-medium capitalize transition-colors cursor-pointer',
                      granularity === mode
                        ? 'bg-emerald-600 text-white'
                        : 'text-slate-600 hover:bg-slate-50'
                    )}
                  >
                    {mode}
                  </button>
                ))}
              </div>

              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-8 text-xs bg-white"
                onClick={handleTodayClick}
              >
                Today
              </Button>
            </div>
          </div>

          {/* Inline Calendar Legend + Preserved Local Filters */}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-slate-200/70">
            <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-600">
              <span className="inline-flex items-center gap-1">
                <span className="h-2 w-2 rounded-full bg-amber-500" /> Pending
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="h-2 w-2 rounded-full bg-emerald-500" /> Confirmed
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="h-2 w-2 rounded-full bg-sky-500" /> Checked-In
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="h-2 w-2 rounded-full bg-slate-400" /> Completed
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Select value={inlineStatusFilter} onValueChange={setInlineStatusFilter}>
                <SelectTrigger className="h-8 w-36 text-xs bg-white" aria-label="Filter calendar by status">
                  <SelectValue placeholder="All Statuses" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Statuses</SelectItem>
                  <SelectItem value="Pending">Pending</SelectItem>
                  <SelectItem value="Confirmed">Confirmed</SelectItem>
                  <SelectItem value="Checked-In">Checked-In</SelectItem>
                  <SelectItem value="In-Consultation">In-Consultation</SelectItem>
                  <SelectItem value="Completed">Completed</SelectItem>
                  <SelectItem value="Cancelled">Cancelled</SelectItem>
                </SelectContent>
              </Select>

              {distinctClinics.length > 1 && (
                <Select value={inlineClinicFilter} onValueChange={setInlineClinicFilter}>
                  <SelectTrigger className="h-8 w-44 text-xs bg-white" aria-label="Filter calendar by clinic">
                    <SelectValue placeholder="All Clinics" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All Clinics</SelectItem>
                    {distinctClinics.map(([id, name]) => (
                      <SelectItem key={id} value={id}>
                        {name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}

              {distinctVets.length > 0 && (
                <Select value={inlineVetFilter} onValueChange={setInlineVetFilter}>
                  <SelectTrigger className="h-8 w-44 text-xs bg-white" aria-label="Filter calendar by veterinarian">
                    <SelectValue placeholder="All Veterinarians" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All Veterinarians</SelectItem>
                    <SelectItem value="unassigned">Unassigned</SelectItem>
                    {distinctVets.map(([id, name]) => (
                      <SelectItem key={id} value={id}>
                        {name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            </div>
          </div>
        </div>

        {/* Month View */}
        {granularity === 'month' && (
          <>
            <div className="grid grid-cols-7 border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-500 text-center">
              {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d) => (
                <div key={d} className="py-2">
                  {d}
                </div>
              ))}
            </div>

            <div className="grid grid-cols-7 divide-x divide-y divide-slate-100">
              {monthDays.map((day) => {
                const iso = format(day, 'yyyy-MM-dd');
                const dayAppts = appointmentsByDate.get(iso) ?? [];
                const inMonth = isSameMonth(day, monthStart);
                const selected = selectedDateStr === iso;
                const today = isToday(day);

                return (
                  <div
                    key={iso}
                    onClick={() => setSelectedDateStr(iso)}
                    className={cn(
                      'min-h-[4.75rem] sm:min-h-[5.75rem] p-1.5 text-left flex flex-col justify-between transition-colors cursor-pointer hover:bg-emerald-50/40',
                      !inMonth && 'bg-slate-50/60 text-slate-400',
                      selected && 'bg-emerald-50/70 ring-2 ring-inset ring-emerald-500'
                    )}
                  >
                    <div className="flex items-center justify-between w-full">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setSelectedDateStr(iso);
                        }}
                        aria-label={`Select ${iso}`}
                        className={cn(
                          'text-[11px] font-semibold w-6 h-6 rounded-full flex items-center justify-center cursor-pointer',
                          today && 'bg-emerald-600 text-white font-bold',
                          !today && selected && 'text-emerald-800 font-bold'
                        )}
                      >
                        {format(day, 'd')}
                      </button>
                      {dayAppts.length > 0 && (
                        <span className="text-[11px] font-mono font-bold text-slate-500">
                          {dayAppts.length}
                        </span>
                      )}
                    </div>

                    {dayAppts.length > 0 && (
                      <div className="flex sm:hidden flex-wrap items-center gap-1 mt-1" aria-label={`${dayAppts.length} appointments`}>
                        {dayAppts.slice(0, 4).map((a) => (
                          <button
                            key={a.appt_id}
                            type="button"
                            aria-label={`${a.time_slot} ${formatAppointmentPetNames(a)}`}
                            onClick={(e) => {
                              e.stopPropagation();
                              setSelectedDateStr(iso);
                              setDetailAppt(a);
                            }}
                            title={`${a.time_slot} ${formatAppointmentPetNames(a)}`}
                            className={cn(
                              'h-2.5 w-2.5 rounded-full shrink-0 cursor-pointer',
                              STATUS_DOT_COLOR[a.status]
                            )}
                          />
                        ))}
                        {dayAppts.length > 4 && (
                          <span className="text-[10px] font-bold text-emerald-700">
                            +{dayAppts.length - 4}
                          </span>
                        )}
                      </div>
                    )}

                    <div className="hidden sm:block space-y-0.5 w-full mt-1">
                      {dayAppts.slice(0, 2).map((a) => (
                        <button
                          key={a.appt_id}
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setSelectedDateStr(iso);
                            setDetailAppt(a);
                          }}
                          className="w-full text-left flex items-center gap-1 rounded px-1 py-0.5 bg-white border border-slate-200/80 text-[11px] text-slate-700 truncate hover:border-emerald-400 cursor-pointer"
                        >
                          <span
                            className={cn(
                              'h-1.5 w-1.5 rounded-full shrink-0',
                              STATUS_DOT_COLOR[a.status]
                            )}
                          />
                          <span className="truncate font-medium">
                            {a.time_slot} {formatAppointmentPetNames(a)}
                          </span>
                        </button>
                      ))}
                      {dayAppts.length > 2 && (
                        <div className="text-[10px] font-semibold text-emerald-700 px-1">
                          +{dayAppts.length - 2} more
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </>
        )}

        {/* Week View */}
        {granularity === 'week' && (
          <div className="grid grid-cols-1 md:grid-cols-7 divide-y md:divide-y-0 md:divide-x divide-slate-200">
            {weekDays.map((day) => {
              const iso = format(day, 'yyyy-MM-dd');
              const dayAppts = appointmentsByDate.get(iso) ?? [];
              const selected = selectedDateStr === iso;
              const today = isToday(day);
              return (
                <div
                  key={iso}
                  onClick={() => setSelectedDateStr(iso)}
                  className={cn(
                    'min-h-[10rem] p-2.5 space-y-2 cursor-pointer transition-colors',
                    selected ? 'bg-emerald-50/40' : 'hover:bg-slate-50/70'
                  )}
                >
                  <div className="flex items-center justify-between border-b border-slate-100 pb-1.5">
                    <div className="flex items-center gap-1.5">
                      <span className="text-[11px] font-semibold text-slate-500">
                        {format(day, 'EEE')}
                      </span>
                      <span
                        className={cn(
                          'text-xs font-bold w-6 h-6 rounded-full inline-flex items-center justify-center',
                          today ? 'bg-emerald-600 text-white' : 'text-slate-900'
                        )}
                      >
                        {format(day, 'd')}
                      </span>
                    </div>
                    {dayAppts.length > 0 && (
                      <span className="text-[10px] font-mono font-bold text-slate-500">
                        {dayAppts.length}
                      </span>
                    )}
                  </div>

                  {dayAppts.length === 0 ? (
                    <p className="text-[11px] text-slate-400 italic py-2">No visits</p>
                  ) : (
                    <div className="space-y-1.5">
                      {dayAppts.map((a) => (
                        <button
                          key={a.appt_id}
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setSelectedDateStr(iso);
                            setDetailAppt(a);
                          }}
                          className="w-full text-left rounded-lg border border-slate-200 bg-white p-2 text-[11px] space-y-0.5 hover:border-emerald-400 cursor-pointer shadow-2xs"
                        >
                          <div className="flex items-center justify-between gap-1">
                            <span className="font-mono font-bold text-slate-800">
                              {formatTimeDisplay(a.time_slot)}
                            </span>
                            <span className={cn('h-2 w-2 rounded-full', STATUS_DOT_COLOR[a.status])} />
                          </div>
                          <p className="font-semibold text-slate-900 truncate">{formatAppointmentPetNames(a)}</p>
                          <p className="text-[10px] text-slate-500 truncate">
                            {a.vet_name || a.service_type}
                          </p>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {/* Day View */}
        {granularity === 'day' && (
          <div className="p-4 space-y-3">
            {selectedDayAppointments.length === 0 ? (
              <div className="py-10 text-center text-xs text-slate-500 border border-dashed border-slate-200 rounded-xl">
                No appointments scheduled for {formatDateDisplay(selectedDateStr)} under active filters.
              </div>
            ) : (
              <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
                {selectedDayAppointments.map((appt) => (
                  <div
                    key={appt.appt_id}
                    className="p-3.5 bg-white hover:bg-slate-50/70 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
                  >
                    <div className="flex items-start gap-3">
                      <span className="font-mono font-bold text-emerald-800 bg-emerald-50 border border-emerald-200 px-2.5 py-1 rounded-lg shrink-0">
                        {formatTimeDisplay(appt.time_slot)}
                      </span>
                      <div className="space-y-0.5">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-bold text-slate-900">
                            {formatAppointmentPetNames(appt)} • {appt.service_type}
                          </span>
                          <AppointmentStatusBadge status={appt.status} />
                        </div>
                        <p className="text-[11px] text-slate-500">
                          {appt.clinic_name}
                          {appt.vet_name ? ` • Attending: ${appt.vet_name}` : ' • Vet: Unassigned'}
                          {appt.owner_name ? ` • Owner: ${appt.owner_name}` : ''}
                        </p>
                      </div>
                    </div>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="h-8 text-xs shrink-0"
                      onClick={() => setDetailAppt(appt)}
                    >
                      Inspect Visit
                    </Button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Selected Day Schedule Panel (shown in Month/Week view) */}
      {granularity !== 'day' && (
        <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-sm space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700 flex items-center gap-1.5">
              <CalendarIcon className="h-3.5 w-3.5 text-emerald-600" />
              Appointments on {formatDateDisplay(selectedDateStr)} ({selectedDayAppointments.length})
            </h3>
            <button
              type="button"
              onClick={() => setGranularity('day')}
              className="text-[11px] font-semibold text-emerald-700 hover:underline cursor-pointer"
            >
              Open Day View →
            </button>
          </div>

          {selectedDayAppointments.length === 0 ? (
            <p className="text-xs text-slate-500 py-3">
              No scheduled appointments on this date under current filters.
            </p>
          ) : (
            <div className="space-y-2">
              {selectedDayAppointments.map((appt) => (
                <div
                  key={appt.appt_id}
                  className="p-3 rounded-lg border border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2 hover:border-emerald-300 transition-colors"
                >
                  <div className="space-y-0.5 text-xs">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-mono font-bold text-slate-800 bg-slate-100 px-2 py-0.5 rounded">
                        {formatTimeDisplay(appt.time_slot)}
                      </span>
                      <span className="font-bold text-slate-900">
                        {formatAppointmentPetNames(appt)} • {appt.service_type}
                      </span>
                      <AppointmentStatusBadge status={appt.status} />
                    </div>
                    <p className="text-[11px] text-slate-500">
                      Clinic: {appt.clinic_name}
                      {appt.vet_name ? ` • Attending Vet: ${appt.vet_name}` : ' • Vet: Unassigned'}
                    </p>
                  </div>

                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="h-8 text-xs shrink-0"
                    onClick={() => setDetailAppt(appt)}
                  >
                    View Details
                  </Button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Appointment Detail Modal */}
      <Dialog open={!!detailAppt} onOpenChange={(o) => !o && setDetailAppt(null)}>
        <DialogContent className="w-[min(calc(100vw-2rem),32rem)] max-h-[85dvh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>
              Appointment #{detailAppt?.appt_id} — {detailAppt ? formatAppointmentPetNames(detailAppt) : ''}
            </DialogTitle>
          </DialogHeader>

          {detailAppt && (
            <div className="space-y-4 text-xs">
              <div className="flex items-center justify-between flex-wrap gap-2">
                <AppointmentStatusBadge status={detailAppt.status} />
                <span className="font-mono text-slate-500">
                  {formatDateDisplay(detailAppt.schedule_date)} •{' '}
                  {formatTimeDisplay(detailAppt.time_slot)}
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 bg-slate-50 border border-slate-200 rounded-lg p-3">
                {detailAppt.pet_names && detailAppt.pet_names.length > 1 && (
                  <div className="sm:col-span-2">
                    <span className="text-[10px] font-semibold uppercase text-slate-400 block">
                      Patients ({detailAppt.pet_names.length})
                    </span>
                    <span className="font-semibold text-slate-800 block mt-0.5">
                      {detailAppt.pet_names.join(', ')}
                    </span>
                  </div>
                )}
                <div>
                  <span className="text-[10px] font-semibold uppercase text-slate-400 block">
                    Clinic
                  </span>
                  <span className="font-semibold text-slate-800 flex items-center gap-1 mt-0.5">
                    <MapPin className="h-3.5 w-3.5 text-emerald-600" />
                    {detailAppt.clinic_name}
                  </span>
                </div>
                <div>
                  <span className="text-[10px] font-semibold uppercase text-slate-400 block">
                    Service
                  </span>
                  <span className="font-semibold text-slate-800 flex items-center gap-1 mt-0.5">
                    <Clock className="h-3.5 w-3.5 text-emerald-600" />
                    {detailAppt.service_type}
                  </span>
                </div>
                <div>
                  <span className="text-[10px] font-semibold uppercase text-slate-400 block">
                    Owner
                  </span>
                  <span className="font-medium text-slate-800 mt-0.5 block">
                    {detailAppt.owner_name}
                  </span>
                </div>
                <div>
                  <span className="text-[10px] font-semibold uppercase text-slate-400 block">
                    Assigned Veterinarian
                  </span>
                  <span className="font-medium text-slate-800 flex items-center gap-1 mt-0.5">
                    <Stethoscope className="h-3.5 w-3.5 text-emerald-600" />
                    {detailAppt.vet_name || 'Not assigned yet'}
                  </span>
                </div>
              </div>

              {detailAppt.chief_complaint && (
                <div className="p-3 rounded-lg border border-slate-200 bg-white">
                  <span className="text-[10px] font-semibold uppercase text-slate-400 block mb-1">
                    Chief Complaint / Visit Notes
                  </span>
                  <p className="text-slate-700 leading-relaxed">{detailAppt.chief_complaint}</p>
                </div>
              )}

              {canManageClinic &&
                onAssignVet &&
                detailAppt.status !== 'Completed' &&
                detailAppt.status !== 'Cancelled' && (
                  <div className="space-y-1.5 pt-1">
                    <label className="text-[11px] font-semibold text-slate-700 block">
                      Assign / Reassign Attending Veterinarian
                    </label>
                    <Select
                      value={
                        detailAppt.attending_vet_id
                          ? String(detailAppt.attending_vet_id)
                          : 'unassigned'
                      }
                      disabled={assigningVet}
                      onValueChange={async (val) => {
                        setAssigningVet(true);
                        try {
                          const nextVetId = val === 'unassigned' ? null : Number(val);
                          await onAssignVet(detailAppt.appt_id, nextVetId);
                          const matchedVet = clinicVets.find((v) => v.user_id === nextVetId);
                          setDetailAppt({
                            ...detailAppt,
                            attending_vet_id: nextVetId,
                            vet_name: matchedVet?.full_name ?? null,
                          });
                        } finally {
                          setAssigningVet(false);
                        }
                      }}
                    >
                      <SelectTrigger className="h-9 text-xs">
                        <SelectValue placeholder="Choose veterinarian..." />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="unassigned">Unassigned</SelectItem>
                        {clinicVets.map((v) => (
                          <SelectItem key={v.user_id} value={String(v.user_id)}>
                            {v.full_name}
                            {v.specialization ? ` (${v.specialization})` : ''}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                )}

              {(detailAppt.status === 'Pending' || detailAppt.status === 'Confirmed') && (
                <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                  {onReschedule && (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        const target = detailAppt;
                        setDetailAppt(null);
                        onReschedule(target);
                      }}
                    >
                      <RefreshCw className="h-3.5 w-3.5" /> Reschedule
                    </Button>
                  )}
                  {onCancel && (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="text-red-600 border-red-200 hover:bg-red-50"
                      onClick={() => {
                        const target = detailAppt;
                        setDetailAppt(null);
                        onCancel(target);
                      }}
                    >
                      <X className="h-3.5 w-3.5" /> Cancel Visit
                    </Button>
                  )}
                </div>
              )}
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
