'use client';

import { useState } from 'react';
import Link from 'next/link';
import { format, startOfMonth } from 'date-fns';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { api, getApiErrorMessage } from '@/lib/api';
import { useAuth } from '@/lib/hooks/use-auth';
import { formatDateDisplay, formatTimeDisplay } from '@/lib/format';
import {
  appointmentBookingSchema,
  appointmentRescheduleSchema,
  extractZodFieldErrors,
} from '@/lib/validations';
import type {
  AlertNotification,
  Appointment,
  AppointmentStatus,
  Clinic,
  ClinicSlotAvailability,
  Pet,
  SharedChatSummary,
} from '@/types';
import { AppointmentStatusBadge } from '@/components/status-badge';
import { AppointmentCalendarView } from '@/components/appointment-calendar-view';
import { AppendRecordModal } from '@/components/append-record-modal';
import { DatePickerTime } from '@/components/date-picker-time';
import { PetMultiSelect, formatAppointmentPetNames } from '@/components/pet-multi-select';
import { Combobox, type ComboboxOption } from '@/components/ui/combobox';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { CsvExportButton } from '@/components/ui/data-table-controls';
import { useToast } from '@/components/ui/toast-provider';
import { downloadCsv } from '@/lib/export-csv';
import { APPOINTMENT_SERVICE_TYPES, CLINIC_SERVICE_PRESETS } from '@/lib/constants/veterinary-catalog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { FieldError, FieldLabel } from '@/components/ui/field-label';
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
import { AlertCircle, AlertTriangle, Plus, CalendarPlus, Search, ClipboardList, Sparkles, Forward, List, CalendarDays, Stethoscope } from 'lucide-react';
import { cn } from '@/lib/utils';

interface ClinicQueuePayload {
  appointments: Appointment[];
  metrics: {
    today: string;
    total_today: number;
    completed_today: number;
    scheduled_today: number;
    cancelled_today: number;
    pending_triage: number;
    capacity_pct: number;
    max_per_slot: number;
    is_closed_today?: boolean;
  };
}

export default function ClinicDashboard() {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const { data: user } = useAuth();
  const todayStr = format(new Date(), 'yyyy-MM-dd');

  const [dateFilter, setDateFilter] = useState<string>(todayStr);
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [vetFilter, setVetFilter] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [viewMode, setViewMode] = useState<'list' | 'calendar'>('list');
  const [calendarMonth, setCalendarMonth] = useState<Date>(startOfMonth(new Date()));
  const [adminClinicFilter, setAdminClinicFilter] = useState<string>('all');
  const [actionError, setActionError] = useState<string | null>(null);
  const [cancelTarget, setCancelTarget] = useState<Appointment | null>(null);

  // Append Record modal state
  const [recordModalOpen, setRecordModalOpen] = useState(false);
  const [recordPet, setRecordPet] = useState<Pet | null>(null);
  const [recordApptId, setRecordApptId] = useState<number | null>(null);
  const [recordChiefComplaint, setRecordChiefComplaint] = useState<string | null>(null);

  // Walk-in Booking modal state
  const [walkinOpen, setWalkinOpen] = useState(false);
  const [walkinPetIds, setWalkinPetIds] = useState<number[]>([]);
  const [walkinVetId, setWalkinVetId] = useState('');
  const [walkinService, setWalkinService] = useState('General Checkup');
  const [walkinCustomService, setWalkinCustomService] = useState('');
  const [walkinDateObj, setWalkinDateObj] = useState<Date | undefined>(new Date());
  const [walkinDateStr, setWalkinDateStr] = useState(todayStr);
  const [walkinTime, setWalkinTime] = useState('');
  const [walkinNotes, setWalkinNotes] = useState('');
  const [walkinErrors, setWalkinErrors] = useState<Record<string, string>>({});

  // Reschedule modal state
  const [rescheduleTarget, setRescheduleTarget] = useState<Appointment | null>(null);
  const [rescheduleDateObj, setRescheduleDateObj] = useState<Date | undefined>(undefined);
  const [rescheduleDateStr, setRescheduleDateStr] = useState('');
  const [rescheduleTime, setRescheduleTime] = useState('');
  const [rescheduleErrors, setRescheduleErrors] = useState<Record<string, string>>({});

  const isAdmin = user?.role === 'admin';
  const clinicId =
    isAdmin && adminClinicFilter !== 'all'
      ? Number(adminClinicFilter)
      : user?.clinic_id || 1;

  const monthStr = format(calendarMonth, 'yyyy-MM');

  const { data: clinicsList = [] } = useQuery<Clinic[]>({
    queryKey: ['admin-dashboard-clinics'],
    queryFn: async () => (await api.get<Clinic[]>('/clinics')).data,
  });

  const { data, isLoading } = useQuery<ClinicQueuePayload>({
    queryKey: [
      'clinic-appointments',
      viewMode,
      monthStr,
      dateFilter,
      statusFilter,
      vetFilter,
      searchQuery,
      adminClinicFilter,
    ],
    queryFn: async () => {
      const res = await api.get<ClinicQueuePayload>('/clinic/appointments', {
        params: {
          ...(viewMode === 'calendar'
            ? { month: monthStr }
            : { date: dateFilter || 'all' }),
          ...(isAdmin && adminClinicFilter !== 'all' ? { clinic_id: Number(adminClinicFilter) } : {}),
          ...(vetFilter !== 'all' ? { vet_id: vetFilter } : {}),
          status: statusFilter,
          q: searchQuery || undefined,
        },
      });
      return res.data;
    },
  });

  const { data: urgentAlerts = [] } = useQuery<AlertNotification[]>({
    queryKey: ['clinic-dashboard-urgent-alerts'],
    queryFn: async () =>
      (
        await api.get<AlertNotification[]>('/alerts', {
          params: { status: 'unresolved', limit: 5 },
        })
      ).data,
  });

  const { data: clinicVets = [] } = useQuery<Array<{ user_id: number; full_name: string }>>({
    queryKey: ['clinic-vets', clinicId],
    queryFn: async () =>
      (await api.get<Array<{ user_id: number; full_name: string }>>(`/clinics/${clinicId}/vets`))
        .data,
  });

  const { data: allPets = [] } = useQuery<Pet[]>({
    queryKey: ['clinic-all-pets'],
    queryFn: async () => (await api.get<Pet[]>('/pets')).data,
  });

  const { data: sharedSummariesData } = useQuery<{ summaries: SharedChatSummary[] }>({
    queryKey: ['clinic-shared-summaries'],
    queryFn: async () => (await api.get<{ summaries: SharedChatSummary[] }>('/clinic/shared-summaries')).data,
  });
  const sharedSummaries = sharedSummariesData?.summaries ?? [];

  const { data: walkinSlots, isLoading: walkinSlotsLoading } = useQuery<{
    is_open: boolean;
    day_of_week: string;
    slots: ClinicSlotAvailability[];
  }>({
    queryKey: ['walkin-slots', clinicId, walkinDateStr],
    queryFn: async () => {
      const res = await api.get(`/clinics/${clinicId}/available-slots`, {
        params: { date: walkinDateStr },
      });
      return res.data;
    },
    enabled: walkinOpen && !!walkinDateStr,
  });

  const { data: rescheduleSlots, isLoading: rescheduleSlotsLoading } = useQuery<{
    is_open: boolean;
    day_of_week: string;
    slots: ClinicSlotAvailability[];
  }>({
    queryKey: ['clinic-reschedule-slots', rescheduleTarget?.clinic_id, rescheduleDateStr],
    queryFn: async () => {
      const res = await api.get(
        `/clinics/${rescheduleTarget?.clinic_id}/available-slots`,
        { params: { date: rescheduleDateStr } }
      );
      return res.data;
    },
    enabled: !!rescheduleTarget && !!rescheduleDateStr,
  });

  const updateStatusMutation = useMutation({
    mutationFn: async ({
      appt_id,
      status,
    }: {
      appt_id: number;
      status: AppointmentStatus;
    }) => {
      return (await api.patch(`/appointments/${appt_id}/status`, { status })).data;
    },
    onSuccess: (_data, vars) => {
      setActionError(null);
      setCancelTarget(null);
      toast({ variant: 'success', title: `Appointment updated to ${vars.status}` });
      queryClient.invalidateQueries({ queryKey: ['clinic-appointments'] });
    },
    onError: (err) => {
      setCancelTarget(null);
      setActionError(getApiErrorMessage(err, 'Could not update queue state'));
    },
  });

  const walkinMutation = useMutation({
    mutationFn: async () => {
      return (
        await api.post('/appointments', {
          pet_id: walkinPetIds[0],
          pet_ids: walkinPetIds,
          clinic_id: clinicId,
          attending_vet_id: walkinVetId ? Number(walkinVetId) : undefined,
          service_type: walkinService,
          custom_service_type:
            walkinService === 'Other' ? walkinCustomService.trim() : undefined,
          schedule_date: walkinDateStr,
          time_slot: walkinTime,
          chief_complaint: walkinNotes || 'Walk-in clinic visit',
        })
      ).data;
    },
    onSuccess: () => {
      setActionError(null);
      setWalkinOpen(false);
      setWalkinTime('');
      setWalkinNotes('');
      setWalkinCustomService('');
      toast({ variant: 'success', title: 'Walk-in appointment confirmed' });
      queryClient.invalidateQueries({ queryKey: ['clinic-appointments'] });
    },
    onError: (err) => {
      setActionError(getApiErrorMessage(err, 'Failed to book walk-in slot'));
    },
  });

  const rescheduleMutation = useMutation({
    mutationFn: async () => {
      if (!rescheduleTarget) return;
      return (
        await api.patch(`/appointments/${rescheduleTarget.appt_id}/reschedule`, {
          schedule_date: rescheduleDateStr,
          time_slot: rescheduleTime,
        })
      ).data;
    },
    onSuccess: () => {
      setActionError(null);
      setRescheduleTarget(null);
      queryClient.invalidateQueries({ queryKey: ['clinic-appointments'] });
    },
    onError: (err) => {
      setActionError(getApiErrorMessage(err, 'Could not reschedule appointment'));
    },
  });

  const handleAssignVet = async (apptId: number, vetId: number | null) => {
    try {
      setActionError(null);
      await api.patch(`/appointments/${apptId}/assign-vet`, { attending_vet_id: vetId });
      queryClient.invalidateQueries({ queryKey: ['clinic-appointments'] });
    } catch (err) {
      setActionError(getApiErrorMessage(err, 'Could not assign veterinarian'));
    }
  };

  const openConsultationModal = async (appt: Appointment) => {
    if (appt.status === 'Confirmed' || appt.status === 'Checked-In') {
      await updateStatusMutation.mutateAsync({
        appt_id: appt.appt_id,
        status: 'In-Consultation',
      });
    }
    const matched = allPets.find((p) => p.pet_id === appt.pet_id) || {
      pet_id: appt.pet_id,
      owner_id: appt.owner_id,
      name: appt.pet_name || `Pet #${appt.pet_id}`,
      species: appt.pet_species || 'Canine',
      breed: appt.pet_breed || '',
      sex: 'Unknown' as const,
      date_of_birth: '',
      status: 'Active',
    };
    setRecordPet(matched);
    setRecordApptId(appt.appt_id);
    setRecordChiefComplaint(appt.chief_complaint ?? null);
    setRecordModalOpen(true);
  };

  const metrics = data?.metrics;
  const appointments = data?.appointments || [];
  const isVet = user?.role === 'vet';

  const criticalOrHighAlerts = urgentAlerts.filter(
    (a) => a.severity === 'critical' || a.severity === 'high'
  );

  return (
    <div className="w-full max-w-6xl mx-auto px-[clamp(0.75rem,3vw,1.5rem)] py-[clamp(1rem,2.5vh,1.75rem)] space-y-[clamp(1rem,2.5vh,1.5rem)] overflow-x-hidden">
      {/* Pinned Critical & High-Severity Alerts Strip */}
      {criticalOrHighAlerts.length > 0 && (
        <div className="p-3.5 bg-red-50/90 border border-red-200 border-l-4 border-l-red-600 rounded-xl shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs text-red-900 transition-shadow duration-200 hover:shadow-md">
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="h-4 w-4 text-red-600 shrink-0 mt-0.5" />
            <div className="space-y-0.5">
              <div className="flex items-center gap-2 flex-wrap">
                <p className="font-bold">
                  {criticalOrHighAlerts.length} Urgent Clinic Alert
                  {criticalOrHighAlerts.length === 1 ? '' : 's'} Requiring Attention
                </p>
                <span className="text-[10px] font-bold uppercase px-1.5 py-0.5 rounded bg-red-600 text-white">
                  {criticalOrHighAlerts[0].severity}
                </span>
                <span className="text-[10px] font-bold uppercase px-1.5 py-0.5 rounded bg-white/90 text-red-800 border border-red-200">
                  {criticalOrHighAlerts[0].review_status}
                </span>
              </div>
              <p className="text-red-800">{criticalOrHighAlerts[0].title}</p>
            </div>
          </div>
          <Link href="/alerts" className="shrink-0">
            <Button size="sm" variant="destructive">
              Review Clinic Alerts →
            </Button>
          </Link>
        </div>
      )}

      {/* Metric Cards / Capacity Management */}
      <section className="grid grid-cols-1 sm:grid-cols-3 gap-3 md:gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-sm">
          <p className="text-xs font-semibold uppercase text-slate-400">Today&apos;s Visits</p>
          <p className="text-2xl font-bold text-slate-900 mt-1">
            {metrics?.total_today ?? 0} Bookings
          </p>
          <p className="text-[11px] text-slate-500 mt-0.5">
            {metrics?.completed_today ?? 0} Completed • {metrics?.scheduled_today ?? 0} Scheduled
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-sm">
          <p className="text-xs font-semibold uppercase text-slate-400">Needs Triage</p>
          <p className="text-2xl font-bold text-amber-600 mt-1">
            {metrics?.pending_triage ?? 0} Pending
          </p>
          <p className="text-[11px] text-slate-500 mt-0.5">Requires confirmation</p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-sm">
          <p className="text-xs font-semibold uppercase text-slate-400">Daily Capacity</p>
          <p className="text-2xl font-bold text-emerald-600 mt-1">
            {metrics?.is_closed_today && (metrics?.total_today ?? 0) > 0
              ? `Closed (${metrics.total_today} Override)`
              : `${metrics?.capacity_pct ?? 0}% Quota`}
          </p>
          <p className="text-[11px] text-slate-500 mt-0.5">
            {metrics?.is_closed_today && (metrics?.total_today ?? 0) > 0
              ? 'Closed day • override bookings active'
              : `Max ${metrics?.max_per_slot ?? 3} patients / slot cap`}
          </p>
        </div>
      </section>

      {/* Queue Header & Actions */}
      <div className="flex flex-col lg:flex-row justify-between items-start lg:items-center gap-3">
        <div>
          <h1 className="text-lg font-bold text-slate-900">
            {dateFilter === 'all'
              ? 'All Clinic Appointments'
              : dateFilter === todayStr
              ? "Today's Patient Queue"
              : `Patient Queue — ${formatDateDisplay(dateFilter)}`}
          </h1>
          <p className="text-xs text-slate-500">
            {isAdmin
              ? adminClinicFilter === 'all'
                ? 'All Partner Veterinary Facilities • System-wide live queue monitor'
                : `${
                    clinicsList.find((c) => String(c.clinic_id) === adminClinicFilter)?.clinic_name ||
                    `Clinic #${adminClinicFilter}`
                  } • Filtered live queue monitor`
              : `${user?.clinic_name || 'Healthy Paws Vet Hospital'} • Live capacity-controlled queue`}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 w-full lg:w-auto">
          {isAdmin && clinicsList.length > 0 && (
            <Select value={adminClinicFilter} onValueChange={setAdminClinicFilter}>
              <SelectTrigger className="w-48 h-11 lg:h-9 text-xs bg-white">
                <SelectValue placeholder="All Partner Clinics" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Partner Clinics</SelectItem>
                {clinicsList.map((c) => (
                  <SelectItem key={c.clinic_id} value={String(c.clinic_id)}>
                    {c.clinic_name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}

          <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5">
            <button
              type="button"
              onClick={() => setViewMode('list')}
              className={cn(
                'min-h-[44px] lg:min-h-[34px] px-3 py-1.5 rounded-md text-xs font-medium inline-flex items-center gap-1 cursor-pointer',
                viewMode === 'list' ? 'bg-emerald-600 text-white' : 'text-slate-600 hover:bg-slate-50'
              )}
            >
              <List className="h-3.5 w-3.5" /> List
            </button>
            <button
              type="button"
              onClick={() => setViewMode('calendar')}
              className={cn(
                'min-h-[44px] lg:min-h-[34px] px-3 py-1.5 rounded-md text-xs font-medium inline-flex items-center gap-1 cursor-pointer',
                viewMode === 'calendar' ? 'bg-emerald-600 text-white' : 'text-slate-600 hover:bg-slate-50'
              )}
            >
              <CalendarDays className="h-3.5 w-3.5" /> Calendar
            </button>
          </div>

          <div className="relative min-w-[180px] flex-1 sm:flex-initial sm:w-52">
            <Search className="h-3.5 w-3.5 text-slate-400 absolute left-2.5 top-3.5 lg:top-2.5" />
            <Input
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search pet or owner..."
              className="pl-8 h-11 lg:h-9 text-xs bg-white"
            />
          </div>

          {viewMode === 'list' && (
            <Select
              value={dateFilter === 'all' ? 'all' : dateFilter === todayStr ? 'today' : 'custom'}
              onValueChange={(val) => {
                if (val === 'today') setDateFilter(todayStr);
                if (val === 'all') setDateFilter('all');
              }}
            >
              <SelectTrigger className="w-32 h-11 lg:h-9 text-xs bg-white">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="today">Today</SelectItem>
                <SelectItem value="all">All Dates</SelectItem>
              </SelectContent>
            </Select>
          )}

          <Select value={statusFilter} onValueChange={setStatusFilter}>
            <SelectTrigger className="w-36 h-11 lg:h-9 text-xs bg-white">
              <SelectValue />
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

          {clinicVets.length > 0 && (
            <Select value={vetFilter} onValueChange={setVetFilter}>
              <SelectTrigger className="w-40 h-11 lg:h-9 text-xs bg-white">
                <SelectValue placeholder="All Doctors" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Veterinarians</SelectItem>
                <SelectItem value="unassigned">Unassigned Vet</SelectItem>
                {clinicVets.map((v) => (
                  <SelectItem key={v.user_id} value={String(v.user_id)}>
                    {v.full_name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}

          <CsvExportButton
            disabled={appointments.length === 0}
            onClick={() =>
              downloadCsv(`clinic-queue-${dateFilter}`, appointments, [
                { header: 'Appt ID', accessor: (a) => a.appt_id },
                { header: 'Date', accessor: (a) => a.schedule_date },
                { header: 'Time', accessor: (a) => a.time_slot },
                { header: 'Pet', accessor: (a) => a.pet_name || `#${a.pet_id}` },
                { header: 'Owner', accessor: (a) => a.owner_name || '' },
                { header: 'Service', accessor: (a) => a.service_type },
                { header: 'Attending Vet', accessor: (a) => a.vet_name || 'Unassigned' },
                { header: 'Status', accessor: (a) => a.status },
              ])
            }
          />

          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              setActionError(null);
              setWalkinErrors({});
              if (walkinPetIds.length === 0 && allPets[0]) setWalkinPetIds([allPets[0].pet_id]);
              if (!walkinVetId && user?.role === 'vet') setWalkinVetId(String(user.user_id));
              setWalkinOpen(true);
            }}
          >
            <CalendarPlus className="h-3.5 w-3.5" /> Walk-In
          </Button>

          {isVet && (
            <Button
              size="sm"
              onClick={() => {
                setRecordPet(null);
                setRecordApptId(null);
                setRecordChiefComplaint(null);
                setRecordModalOpen(true);
              }}
            >
              <Plus className="h-3.5 w-3.5" /> Append Record
            </Button>
          )}
        </div>
      </div>

      {actionError && (
        <div className="p-3 bg-red-50 border border-red-200 rounded-xl text-xs text-red-700 flex items-center gap-2">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{actionError}</span>
        </div>
      )}

      {sharedSummaries.length > 0 && (
        <div className="bg-sky-50/70 border border-sky-200 rounded-xl p-3.5 space-y-2">
          <div className="flex items-center gap-1.5 text-xs font-bold text-sky-900">
            <Forward className="h-3.5 w-3.5 text-sky-600" />
            <span>Owner-Forwarded Care Chat Summaries ({sharedSummaries.length})</span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
            {sharedSummaries.slice(0, 4).map((s) => (
              <div
                key={s.summary_id}
                className="bg-white border border-sky-200 rounded-lg p-2.5 text-[11px] space-y-1"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold text-slate-900">
                    {s.pet_name} ({s.pet_species})
                  </span>
                  {s.appt_id ? (
                    <span className="font-mono text-[10px] text-sky-700 bg-sky-50 px-1.5 py-0.5 rounded">
                      Appt #{s.appt_id}
                    </span>
                  ) : (
                    <span className="text-[10px] text-slate-400">Owner: {s.owner_name}</span>
                  )}
                </div>
                <p className="text-slate-700 leading-relaxed">{s.summary_text}</p>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Queue Cards or Calendar View */}
      {isLoading ? (
        <div className="py-12 text-center text-xs text-slate-500">Loading patient queue...</div>
      ) : viewMode === 'calendar' ? (
        <AppointmentCalendarView
          appointments={appointments}
          monthDate={calendarMonth}
          onMonthChange={setCalendarMonth}
          canManageClinic
          onAssignVet={handleAssignVet}
          onReschedule={(appt) => {
            setRescheduleTarget(appt);
            setRescheduleDateObj(undefined);
            setRescheduleDateStr('');
            setRescheduleTime('');
          }}
          onCancel={(appt) => setCancelTarget(appt)}
        />
      ) : appointments.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-10 text-center space-y-2">
          <p className="text-sm font-bold text-slate-900">No appointments match this filter</p>
          <p className="text-xs text-slate-500">
            Switch to &quot;All Dates&quot; or book a walk-in appointment above.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {appointments.map((appt) => (
            <div
              key={appt.appt_id}
              className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col md:flex-row justify-between items-start md:items-center gap-3 shadow-sm"
            >
              <div className="flex items-start gap-3">
                <div className="text-center shrink-0">
                  <span className="text-xs font-mono font-bold px-2.5 py-1 bg-slate-100 text-slate-800 rounded block">
                    {formatTimeDisplay(appt.time_slot)}
                  </span>
                  {dateFilter === 'all' && (
                    <span className="text-[10px] text-slate-400 font-mono mt-1 block">
                      {formatDateDisplay(appt.schedule_date)}
                    </span>
                  )}
                </div>

                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-sm font-bold text-slate-900">
                      {formatAppointmentPetNames(appt)} ({appt.pet_breed})
                    </span>
                    <AppointmentStatusBadge status={appt.status} />
                  </div>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Owner: {appt.owner_name}
                    {appt.owner_phone ? ` (${appt.owner_phone})` : ''} • Service:{' '}
                    <span className="font-medium text-slate-700">{appt.service_type}</span>
                    {' • '}
                    <span className="inline-flex items-center gap-1 text-emerald-700 font-medium">
                      <Stethoscope className="h-3 w-3" />
                      {appt.vet_name || 'Vet Unassigned'}
                    </span>
                  </p>
                  {appt.chief_complaint && (
                    <div
                      className={
                        appt.chief_complaint.includes('AI Care Assistant')
                          ? 'mt-2 rounded-lg bg-emerald-50/80 border border-emerald-200 px-2.5 py-2 text-[11px] text-slate-700 max-w-2xl'
                          : 'mt-2 rounded-lg bg-slate-50 border border-slate-200 px-2.5 py-2 text-[11px] text-slate-600 max-w-2xl'
                      }
                    >
                      <div className="flex items-center gap-1.5 font-semibold text-slate-800 mb-0.5">
                        {appt.chief_complaint.includes('AI Care Assistant') ? (
                          <>
                            <Sparkles className="h-3 w-3 text-emerald-600 shrink-0" />
                            <span className="text-emerald-800">AI-Synthesized Chief Complaint</span>
                          </>
                        ) : (
                          <>
                            <ClipboardList className="h-3 w-3 text-slate-500 shrink-0" />
                            <span>Chief Complaint / Visit Notes</span>
                          </>
                        )}
                      </div>
                      <p className="leading-relaxed">{appt.chief_complaint}</p>
                    </div>
                  )}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 w-full md:w-auto justify-end border-t md:border-none pt-2 md:pt-0">
                {appt.status !== 'Completed' && appt.status !== 'Cancelled' && clinicVets.length > 0 && (
                  <Select
                    value={appt.attending_vet_id ? String(appt.attending_vet_id) : 'unassigned'}
                    onValueChange={(val) =>
                      handleAssignVet(appt.appt_id, val === 'unassigned' ? null : Number(val))
                    }
                  >
                    <SelectTrigger className="h-8 w-40 text-[11px] bg-white">
                      <SelectValue placeholder="Assign Vet" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="unassigned">Unassigned Vet</SelectItem>
                      {clinicVets.map((v) => (
                        <SelectItem key={v.user_id} value={String(v.user_id)}>
                          {v.full_name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}

                {appt.status === 'Pending' && (
                  <>
                    <Button
                      size="sm"
                      onClick={() =>
                        updateStatusMutation.mutate({
                          appt_id: appt.appt_id,
                          status: 'Confirmed',
                        })
                      }
                    >
                      Accept
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      className="text-red-600 border-red-200 hover:bg-red-50"
                      onClick={() => setCancelTarget(appt)}
                    >
                      Reject
                    </Button>
                  </>
                )}

                {appt.status === 'Confirmed' && (
                  <>
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() =>
                        updateStatusMutation.mutate({
                          appt_id: appt.appt_id,
                          status: 'Checked-In',
                        })
                      }
                    >
                      Check-In Patient
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        setRescheduleTarget(appt);
                        setRescheduleDateObj(undefined);
                        setRescheduleDateStr('');
                        setRescheduleTime('');
                      }}
                    >
                      Reschedule
                    </Button>
                  </>
                )}

                {appt.status === 'Checked-In' && (
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => openConsultationModal(appt)}
                  >
                    Start Consultation
                  </Button>
                )}

                {appt.status === 'In-Consultation' && (
                  <>
                    {isVet ? (
                      <Button size="sm" onClick={() => openConsultationModal(appt)}>
                        Log Record &amp; Complete
                      </Button>
                    ) : (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() =>
                          updateStatusMutation.mutate({
                            appt_id: appt.appt_id,
                            status: 'Completed',
                          })
                        }
                      >
                        Mark Completed
                      </Button>
                    )}
                  </>
                )}

                {appt.status === 'Completed' && (
                  <Link href={`/records?petId=${appt.pet_id}`}>
                    <Button size="sm" variant="outline">
                      View Ledger
                    </Button>
                  </Link>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Append Medical Record Modal */}
      <AppendRecordModal
        open={recordModalOpen}
        onOpenChange={setRecordModalOpen}
        defaultPet={recordPet}
        defaultApptId={recordApptId}
        defaultChiefComplaint={recordChiefComplaint}
        canWrite={isVet}
      />

      {/* Walk-In Booking Modal */}
      <Dialog open={walkinOpen} onOpenChange={setWalkinOpen}>
        <DialogContent className="w-[min(calc(100vw-2rem),42rem)] max-h-[85dvh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Register Walk-In Appointment</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 text-xs">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1 sm:col-span-2">
                <FieldLabel required>Patient(s)</FieldLabel>
                <PetMultiSelect
                  pets={allPets}
                  selectedPetIds={walkinPetIds}
                  onChange={(ids) => {
                    setWalkinPetIds(ids);
                    setWalkinErrors((prev) => ({ ...prev, pet_id: '', pet_ids: '' }));
                  }}
                  placeholder="Select one or more patients..."
                  showOwnerSubLabel
                  invalid={Boolean(walkinErrors.pet_id || walkinErrors.pet_ids)}
                />
                <FieldError message={walkinErrors.pet_ids || walkinErrors.pet_id} />
              </div>

              <div className="space-y-1 sm:col-span-2">
                <FieldLabel optional>Attending Veterinarian</FieldLabel>
                <Combobox
                  value={walkinVetId}
                  onChange={setWalkinVetId}
                  allowClear={Boolean(walkinVetId)}
                  options={[
                    { value: '', label: 'Assign Later' },
                    ...clinicVets.map((v) => ({
                      value: String(v.user_id),
                      label: v.full_name,
                    })),
                  ]}
                  placeholder="Select clinic veterinarian..."
                  searchPlaceholder="Filter veterinarians..."
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <FieldLabel required>Service</FieldLabel>
                <Combobox
                  value={walkinService}
                  onChange={(v) => {
                    setWalkinService(v);
                    setWalkinErrors((prev) => ({
                      ...prev,
                      service_type: '',
                      custom_service_type: '',
                    }));
                  }}
                  options={(() => {
                    const clinicObj = clinicsList.find((c) => c.clinic_id === clinicId);
                    const clinicSpecific = clinicObj
                      ? clinicObj.services_offered.split(',').map((s) => s.trim()).filter(Boolean)
                      : CLINIC_SERVICE_PRESETS;
                    const seen = new Set<string>();
                    const combined: ComboboxOption[] = [];
                    for (const opt of APPOINTMENT_SERVICE_TYPES) {
                      if (opt.value === 'Other') continue;
                      seen.add(opt.value.toLowerCase());
                      combined.push(opt);
                    }
                    for (const srv of clinicSpecific) {
                      if (srv.toLowerCase() === 'other' || seen.has(srv.toLowerCase())) continue;
                      seen.add(srv.toLowerCase());
                      combined.push({ value: srv, label: srv });
                    }
                    combined.push(APPOINTMENT_SERVICE_TYPES.find((o) => o.value === 'Other')!);
                    return combined;
                  })()}
                  placeholder="Select service..."
                  invalid={Boolean(walkinErrors.service_type)}
                />
                <FieldError message={walkinErrors.service_type} />
                {walkinService === 'Other' && (
                  <div className="mt-2 space-y-1">
                    <FieldLabel required>Custom Service Name</FieldLabel>
                    <Input
                      value={walkinCustomService}
                      onChange={(e) => {
                        setWalkinCustomService(e.target.value);
                        setWalkinErrors((prev) => ({ ...prev, custom_service_type: '' }));
                      }}
                      placeholder="Specify custom walk-in service..."
                    />
                    <FieldError message={walkinErrors.custom_service_type} />
                  </div>
                )}
              </div>

              <div className="space-y-1">
                <FieldLabel optional>Triage Notes</FieldLabel>
                <Textarea
                  rows={2}
                  value={walkinNotes}
                  onChange={(e) => setWalkinNotes(e.target.value)}
                  placeholder="Reason for walk-in visit..."
                />
                <FieldError message={walkinErrors.chief_complaint} />
              </div>
            </div>

            <DatePickerTime
              selectedDate={walkinDateObj}
              selectedDateStr={walkinDateStr}
              onDateChange={(d) => {
                setWalkinDateObj(d);
                setWalkinDateStr(d ? format(d, 'yyyy-MM-dd') : '');
                setWalkinTime('');
                setWalkinErrors((prev) => ({ ...prev, schedule_date: '', time_slot: '' }));
              }}
              selectedTime={walkinTime}
              onTimeChange={(t) => {
                setWalkinTime(t);
                setWalkinErrors((prev) => ({ ...prev, time_slot: '' }));
              }}
              slots={walkinSlots?.slots || []}
              isOpenDay={walkinSlots?.is_open ?? true}
              dayOfWeek={walkinSlots?.day_of_week}
              isLoadingSlots={walkinSlotsLoading}
            />
            <FieldError message={walkinErrors.schedule_date || walkinErrors.time_slot} />

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
              <Button type="button" variant="outline" size="sm" onClick={() => setWalkinOpen(false)}>
                Cancel
              </Button>
              <Button
                size="sm"
                disabled={walkinMutation.isPending}
                onClick={() => {
                  setWalkinErrors({});
                  const parsed = appointmentBookingSchema.safeParse({
                    pet_id: walkinPetIds[0],
                    pet_ids: walkinPetIds,
                    clinic_id: clinicId,
                    attending_vet_id: walkinVetId ? Number(walkinVetId) : undefined,
                    service_type: walkinService,
                    custom_service_type:
                      walkinService === 'Other' ? walkinCustomService.trim() : undefined,
                    schedule_date: walkinDateStr,
                    time_slot: walkinTime,
                    chief_complaint: walkinNotes || undefined,
                  });
                  if (!parsed.success) {
                    setWalkinErrors(extractZodFieldErrors(parsed.error));
                    return;
                  }
                  walkinMutation.mutate();
                }}
              >
                {walkinMutation.isPending ? 'Booking...' : 'Confirm Walk-In Slot'}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Reschedule Modal */}
      <Dialog
        open={!!rescheduleTarget}
        onOpenChange={(open) => !open && setRescheduleTarget(null)}
      >
        <DialogContent className="w-[min(calc(100vw-2rem),42rem)] max-h-[85dvh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>
              Reschedule Patient — {rescheduleTarget ? formatAppointmentPetNames(rescheduleTarget) : ''}
            </DialogTitle>
          </DialogHeader>
          {rescheduleTarget && (
            <div className="space-y-4">
              <DatePickerTime
                selectedDate={rescheduleDateObj}
                selectedDateStr={rescheduleDateStr}
                onDateChange={(d) => {
                  setRescheduleDateObj(d);
                  setRescheduleDateStr(d ? format(d, 'yyyy-MM-dd') : '');
                  setRescheduleTime('');
                  setRescheduleErrors({});
                }}
                selectedTime={rescheduleTime}
                onTimeChange={(t) => {
                  setRescheduleTime(t);
                  setRescheduleErrors({});
                }}
                slots={rescheduleSlots?.slots || []}
                isOpenDay={rescheduleSlots?.is_open ?? true}
                dayOfWeek={rescheduleSlots?.day_of_week}
                isLoadingSlots={rescheduleSlotsLoading}
              />
              <FieldError message={rescheduleErrors.schedule_date || rescheduleErrors.time_slot} />

              <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setRescheduleTarget(null)}
                >
                  Cancel
                </Button>
                <Button
                  size="sm"
                  disabled={rescheduleMutation.isPending}
                  onClick={() => {
                    setRescheduleErrors({});
                    const parsed = appointmentRescheduleSchema.safeParse({
                      schedule_date: rescheduleDateStr,
                      time_slot: rescheduleTime,
                    });
                    if (!parsed.success) {
                      setRescheduleErrors(extractZodFieldErrors(parsed.error));
                      return;
                    }
                    rescheduleMutation.mutate();
                  }}
                >
                  {rescheduleMutation.isPending ? 'Updating...' : 'Save New Time Slot'}
                </Button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={Boolean(cancelTarget)}
        onOpenChange={(open) => {
          if (!open) setCancelTarget(null);
        }}
        title={`Cancel appointment for ${cancelTarget?.pet_name ?? 'patient'}?`}
        description={
          cancelTarget
            ? `This cancels Appointment #${cancelTarget.appt_id} on ${formatDateDisplay(cancelTarget.schedule_date)} at ${formatTimeDisplay(cancelTarget.time_slot)} and releases the capacity slot.`
            : 'Cancel this appointment.'
        }
        confirmLabel="Cancel Appointment"
        loading={updateStatusMutation.isPending}
        onConfirm={() => {
          if (cancelTarget) {
            updateStatusMutation.mutate({ appt_id: cancelTarget.appt_id, status: 'Cancelled' });
          }
        }}
      />
    </div>
  );
}
