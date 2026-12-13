'use client';

import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/hooks/use-auth';
import { formatAuditEntry, type FormattedAuditCategory } from '@/lib/audit-formatter';
import type { AuditLogEntry, AuditLogPaginatedResponse, User } from '@/types';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { CsvExportButton } from '@/components/ui/data-table-controls';
import { downloadCsv } from '@/lib/export-csv';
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
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Eye,
  FileText,
  History,
  RotateCcw,
  Search,
  ShieldCheck,
  User as UserIcon,
} from 'lucide-react';
import { cn } from '@/lib/utils';

interface AuditHistoryPanelProps {
  title?: string;
  subtitle?: string;
  petId?: number;
  clinicId?: number;
}

const BASE_RECORD_TYPE_OPTIONS = [
  { value: 'all', label: 'All Activity Types' },
  { value: 'pet', label: 'Pet Profiles' },
  { value: 'weight_record', label: 'Weight Measurements' },
  { value: 'medical_record', label: 'Medical Records' },
  { value: 'vaccination_record', label: 'Vaccination Records' },
  { value: 'appointment', label: 'Appointments' },
  { value: 'clinic', label: 'Clinics' },
  { value: 'user_account', label: 'Staff & User Accounts' },
  { value: 'staff_assignment', label: 'Staff Assignments' },
  { value: 'vet_assignment', label: 'Vet Assignments' },
  { value: 'alert_notification', label: 'Operational Alerts' },
];

const CATEGORY_BADGE_STYLES: Record<FormattedAuditCategory, string> = {
  Created: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  Updated: 'bg-sky-50 text-sky-800 border-sky-200',
  'Status Changed': 'bg-amber-50 text-amber-800 border-amber-200',
  Deleted: 'bg-red-50 text-red-700 border-red-200',
  Moderation: 'bg-purple-50 text-purple-800 border-purple-200',
};

export function AuditHistoryPanel({
  title = 'Complete Record History & Audit Trail',
  subtitle = 'Immutable, human-readable chronological history across pet care and clinic operations.',
  petId,
  clinicId,
}: AuditHistoryPanelProps) {
  const { data: user } = useAuth();
  const isAdmin = user?.role === 'admin';

  const [recordType, setRecordType] = useState('all');
  const [actorUserId, setActorUserId] = useState('all');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [selectedEntry, setSelectedEntry] = useState<AuditLogEntry | null>(null);

  const recordTypeOptions = useMemo(() => {
    if (!isAdmin) return BASE_RECORD_TYPE_OPTIONS;
    return [
      ...BASE_RECORD_TYPE_OPTIONS,
      { value: 'ai_flag_review', label: 'AI Moderation Decisions' },
    ];
  }, [isAdmin]);

  const { data: adminUsers = [] } = useQuery<User[]>({
    queryKey: ['audit-filter-users'],
    queryFn: async () => (await api.get<User[]>('/admin/users')).data,
    enabled: isAdmin,
  });

  const { data, isLoading, isFetching } = useQuery<AuditLogPaginatedResponse>({
    queryKey: [
      'audit-logs',
      'paginated',
      recordType,
      actorUserId,
      dateFrom,
      dateTo,
      search,
      petId ?? null,
      clinicId ?? null,
      page,
      pageSize,
    ],
    queryFn: async () => {
      const res = await api.get<AuditLogPaginatedResponse>('/audit-logs', {
        params: {
          paginated: 'true',
          page,
          page_size: pageSize,
          record_type: recordType,
          actor_user_id: isAdmin && actorUserId !== 'all' ? actorUserId : undefined,
          date_from: dateFrom || undefined,
          date_to: dateTo || undefined,
          pet_id: petId ?? undefined,
          clinic_id: clinicId ?? undefined,
          q: search.trim() || undefined,
        },
      });
      return res.data;
    },
    placeholderData: (prev) => prev,
  });

  const items = useMemo(() => data?.items ?? [], [data?.items]);
  const total = data?.total ?? 0;
  const totalPages = Math.max(1, data?.total_pages ?? 1);
  const summary = data?.summary ?? { total: 0, created: 0, updated: 0, status_changed: 0 };

  const formattedRows = useMemo(
    () => items.map((entry) => ({ entry, formatted: formatAuditEntry(entry) })),
    [items]
  );

  const selectedFormatted = useMemo(
    () => (selectedEntry ? formatAuditEntry(selectedEntry) : null),
    [selectedEntry]
  );

  const hasActiveFilters =
    recordType !== 'all' ||
    actorUserId !== 'all' ||
    dateFrom !== '' ||
    dateTo !== '' ||
    search.trim() !== '';

  const resetFilters = () => {
    setRecordType('all');
    setActorUserId('all');
    setDateFrom('');
    setDateTo('');
    setSearch('');
    setPage(1);
  };

  return (
    <>
      <Card className="border-slate-200 shadow-sm">
        <CardHeader className="pb-3 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <CardTitle className="text-base font-bold text-slate-900 flex items-center gap-2">
                <History className="h-4 w-4 text-emerald-600" />
                {title}
              </CardTitle>
              <p className="text-xs text-slate-500 mt-0.5">{subtitle}</p>
            </div>
            <div className="flex items-center gap-2">
              <CsvExportButton
                disabled={formattedRows.length === 0}
                label="Export Page CSV"
                onClick={() =>
                  downloadCsv('petta-record-history', formattedRows, [
                    { header: 'Audit ID', accessor: (r) => r.entry.audit_id },
                    { header: 'Activity', accessor: (r) => r.formatted.title },
                    { header: 'Category', accessor: (r) => r.formatted.category },
                    { header: 'Record Type', accessor: (r) => r.formatted.recordLabel },
                    { header: 'Record ID', accessor: (r) => r.entry.record_id },
                    { header: 'Pet', accessor: (r) => r.entry.pet_name || '' },
                    { header: 'Clinic', accessor: (r) => r.entry.clinic_name || '' },
                    {
                      header: 'Performed By',
                      accessor: (r) => r.entry.actor_name || `User #${r.entry.actor_user_id ?? ''}`,
                    },
                    { header: 'Role', accessor: (r) => r.entry.actor_role },
                    { header: 'Timestamp', accessor: (r) => r.formatted.formattedTimestamp },
                    { header: 'Summary', accessor: (r) => r.formatted.summary },
                  ])
                }
              />
              <Badge variant="outline" className="text-[11px] bg-slate-50">
                <ShieldCheck className="h-3 w-3 mr-1 text-emerald-600" /> Immutable
              </Badge>
            </div>
          </div>

          {/* Summary Statistic Cards */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 text-xs">
            <div className="rounded-lg border border-slate-200 bg-slate-50/70 px-3 py-2">
              <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-500 block">
                Matching Records
              </span>
              <span className="text-lg font-bold text-slate-900">{summary.total}</span>
            </div>
            <div className="rounded-lg border border-emerald-200/80 bg-emerald-50/50 px-3 py-2">
              <span className="text-[10px] font-semibold uppercase tracking-wider text-emerald-700 block">
                Created
              </span>
              <span className="text-lg font-bold text-emerald-800">{summary.created}</span>
            </div>
            <div className="rounded-lg border border-sky-200/80 bg-sky-50/50 px-3 py-2">
              <span className="text-[10px] font-semibold uppercase tracking-wider text-sky-700 block">
                Updated
              </span>
              <span className="text-lg font-bold text-sky-800">{summary.updated}</span>
            </div>
            <div className="rounded-lg border border-amber-200/80 bg-amber-50/50 px-3 py-2">
              <span className="text-[10px] font-semibold uppercase tracking-wider text-amber-700 block">
                Status Changes
              </span>
              <span className="text-lg font-bold text-amber-800">{summary.status_changed}</span>
            </div>
          </div>

          {/* Filter Toolbar */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2">
            <div className="relative lg:col-span-2">
              <Search className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <Input
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(1);
                }}
                placeholder="Search pet, user, clinic, action, or field changes..."
                className="pl-8 text-xs h-9"
              />
            </div>

            <Select
              value={recordType}
              onValueChange={(val) => {
                setRecordType(val);
                setPage(1);
              }}
            >
              <SelectTrigger className="h-9 text-xs bg-white">
                <SelectValue placeholder="Activity Type" />
              </SelectTrigger>
              <SelectContent>
                {recordTypeOptions.map((opt) => (
                  <SelectItem key={opt.value} value={opt.value}>
                    {opt.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>

            <Input
              type="date"
              aria-label="Filter from date"
              value={dateFrom}
              onChange={(e) => {
                setDateFrom(e.target.value);
                setPage(1);
              }}
              className="h-9 text-xs bg-white"
            />

            <Input
              type="date"
              aria-label="Filter to date"
              value={dateTo}
              onChange={(e) => {
                setDateTo(e.target.value);
                setPage(1);
              }}
              className="h-9 text-xs bg-white"
            />
          </div>

          {(isAdmin || hasActiveFilters) && (
            <div className="flex flex-wrap items-center justify-between gap-2">
              {isAdmin ? (
                <div className="flex items-center gap-2 min-w-[14rem]">
                  <span className="text-[11px] font-medium text-slate-500 whitespace-nowrap">
                    Performed By:
                  </span>
                  <Select
                    value={actorUserId}
                    onValueChange={(val) => {
                      setActorUserId(val);
                      setPage(1);
                    }}
                  >
                    <SelectTrigger className="h-8 text-xs bg-white w-56">
                      <SelectValue placeholder="All Users" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">All Users</SelectItem>
                      {adminUsers.map((u) => (
                        <SelectItem key={u.user_id} value={String(u.user_id)}>
                          {u.full_name} ({u.role})
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              ) : (
                <div />
              )}

              {hasActiveFilters && (
                <Button type="button" size="sm" variant="outline" className="h-8 text-xs" onClick={resetFilters}>
                  <RotateCcw className="h-3 w-3 mr-1" /> Reset Filters
                </Button>
              )}
            </div>
          )}
        </CardHeader>

        <CardContent className="space-y-3">
          {isLoading ? (
            <div className="py-10 text-center text-xs text-slate-500">
              Loading chronological record history...
            </div>
          ) : formattedRows.length === 0 ? (
            <div className="py-10 text-center text-xs text-slate-500 border border-dashed border-slate-200 rounded-xl">
              No historical record entries match these filters.
            </div>
          ) : (
            <>
              {/* Desktop Compact Table */}
              <div className="hidden md:block overflow-x-auto border border-slate-200 rounded-xl">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 text-[11px] uppercase tracking-wider text-slate-500 border-b border-slate-200">
                    <tr>
                      <th className="px-3.5 py-2.5 font-semibold">Activity</th>
                      <th className="px-3 py-2.5 font-semibold">Record / Subject</th>
                      <th className="px-3 py-2.5 font-semibold">Performed By</th>
                      <th className="px-3 py-2.5 font-semibold">Summary</th>
                      <th className="px-3 py-2.5 font-semibold whitespace-nowrap">Date &amp; Time</th>
                      <th className="px-3 py-2.5 text-right font-semibold">Details</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 bg-white">
                    {formattedRows.map(({ entry, formatted }) => (
                      <tr
                        key={entry.audit_id}
                        onClick={() => setSelectedEntry(entry)}
                        className="hover:bg-slate-50/90 transition-colors cursor-pointer"
                      >
                        <td className="px-3.5 py-2.5 align-top">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span
                              className={cn(
                                'text-[10px] font-bold uppercase px-1.5 py-0.5 rounded border',
                                CATEGORY_BADGE_STYLES[formatted.category]
                              )}
                            >
                              {formatted.category}
                            </span>
                            <span className="font-semibold text-slate-900">
                              {formatted.title}
                            </span>
                          </div>
                        </td>
                        <td className="px-3 py-2.5 align-top text-slate-700">
                          <div className="font-medium">
                            {entry.pet_name || entry.clinic_name || formatted.recordLabel}
                          </div>
                          <div className="text-[10px] font-mono text-slate-400">
                            {formatted.recordLabel} #{entry.record_id}
                          </div>
                        </td>
                        <td className="px-3 py-2.5 align-top">
                          <div className="font-medium text-slate-800">
                            {entry.actor_name || `User #${entry.actor_user_id ?? 'System'}`}
                          </div>
                          <div className="text-[10px] uppercase text-slate-500 font-semibold">
                            {entry.actor_role}
                          </div>
                        </td>
                        <td className="px-3 py-2.5 align-top text-slate-600 max-w-xs">
                          <p className="line-clamp-2">{formatted.summary}</p>
                        </td>
                        <td className="px-3 py-2.5 align-top font-mono text-[11px] text-slate-500 whitespace-nowrap">
                          {formatted.formattedTimestamp}
                        </td>
                        <td className="px-3 py-2.5 align-top text-right">
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            className="h-7 text-[11px]"
                            onClick={(e) => {
                              e.stopPropagation();
                              setSelectedEntry(entry);
                            }}
                          >
                            <Eye className="h-3 w-3 mr-1" /> Inspect
                          </Button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Mobile Compact Cards */}
              <div className="md:hidden space-y-2">
                {formattedRows.map(({ entry, formatted }) => (
                  <button
                    key={entry.audit_id}
                    type="button"
                    onClick={() => setSelectedEntry(entry)}
                    className="w-full text-left rounded-xl border border-slate-200 bg-white p-3 space-y-1.5 hover:border-emerald-300 transition-colors cursor-pointer"
                  >
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <span
                        className={cn(
                          'text-[10px] font-bold uppercase px-1.5 py-0.5 rounded border',
                          CATEGORY_BADGE_STYLES[formatted.category]
                        )}
                      >
                        {formatted.category}
                      </span>
                      <span className="text-[10px] font-mono text-slate-400">
                        {formatted.formattedTimestamp}
                      </span>
                    </div>
                    <p className="text-xs font-bold text-slate-900">{formatted.title}</p>
                    <p className="text-[11px] text-slate-600 line-clamp-2">{formatted.summary}</p>
                    <div className="flex items-center justify-between text-[11px] text-slate-500 pt-1 border-t border-slate-100">
                      <span>
                        {entry.pet_name ? `${entry.pet_name} • ` : ''}
                        {entry.actor_name || `User #${entry.actor_user_id ?? 'System'}`} (
                        {entry.actor_role})
                      </span>
                      <span className="font-semibold text-emerald-700">Details →</span>
                    </div>
                  </button>
                ))}
              </div>

              {/* Server-Side Pagination Controls */}
              <div className="flex flex-col sm:flex-row items-center justify-between gap-3 pt-2 border-t border-slate-100 text-xs text-slate-600">
                <div className="flex items-center gap-2">
                  <span>
                    Showing page <strong>{page}</strong> of <strong>{totalPages}</strong> ({total}{' '}
                    record{total === 1 ? '' : 's'})
                  </span>
                  {isFetching && (
                    <span className="text-[11px] text-emerald-700 font-medium">Updating...</span>
                  )}
                </div>

                <div className="flex items-center gap-2">
                  <Select
                    value={String(pageSize)}
                    onValueChange={(v) => {
                      setPageSize(Number(v));
                      setPage(1);
                    }}
                  >
                    <SelectTrigger className="h-8 w-24 text-xs bg-white">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="10">10 / page</SelectItem>
                      <SelectItem value="15">15 / page</SelectItem>
                      <SelectItem value="25">25 / page</SelectItem>
                    </SelectContent>
                  </Select>

                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="h-8"
                    disabled={page <= 1}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                  >
                    <ChevronLeft className="h-3.5 w-3.5 mr-1" /> Previous
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="h-8"
                    disabled={page >= totalPages}
                    onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  >
                    Next <ChevronRight className="h-3.5 w-3.5 ml-1" />
                  </Button>
                </div>
              </div>
            </>
          )}
        </CardContent>
      </Card>

      {/* 4-Section Detailed Record History Modal */}
      <Dialog
        open={!!selectedEntry && !!selectedFormatted}
        onOpenChange={(open) => {
          if (!open) setSelectedEntry(null);
        }}
      >
        <DialogContent className="w-[min(calc(100vw-2rem),42rem)] max-h-[85dvh] overflow-y-auto">
          {selectedEntry && selectedFormatted && (
            <>
              <DialogHeader>
                <DialogTitle className="flex items-center gap-2 flex-wrap">
                  <span>{selectedFormatted.title}</span>
                  <span
                    className={cn(
                      'text-[10px] font-bold uppercase px-2 py-0.5 rounded border',
                      CATEGORY_BADGE_STYLES[selectedFormatted.category]
                    )}
                  >
                    {selectedFormatted.category}
                  </span>
                </DialogTitle>
              </DialogHeader>

              <div className="space-y-4 text-xs">
                {/* 1. Activity Information */}
                <section className="rounded-lg border border-slate-200 bg-slate-50/70 p-3.5 space-y-2">
                  <h3 className="text-[11px] font-bold uppercase tracking-wider text-slate-600 flex items-center gap-1.5">
                    <FileText className="h-3.5 w-3.5 text-emerald-600" />
                    1. Activity Information
                  </h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div>
                      <span className="text-[10px] uppercase text-slate-400 block">Activity ID</span>
                      <strong className="font-mono text-slate-900">#{selectedEntry.audit_id}</strong>
                    </div>
                    <div>
                      <span className="text-[10px] uppercase text-slate-400 block">Category &amp; Type</span>
                      <strong className="text-slate-900">
                        {selectedFormatted.category} • {selectedFormatted.recordLabel}
                      </strong>
                    </div>
                    <div>
                      <span className="text-[10px] uppercase text-slate-400 block">Date &amp; Time</span>
                      <strong className="text-slate-900">{selectedFormatted.formattedTimestamp}</strong>
                    </div>
                    <div>
                      <span className="text-[10px] uppercase text-slate-400 block">Performed By</span>
                      <strong className="text-slate-900 inline-flex items-center gap-1">
                        <UserIcon className="h-3 w-3 text-slate-500" />
                        {selectedEntry.actor_name || `User #${selectedEntry.actor_user_id ?? 'System'}`}{' '}
                        ({selectedEntry.actor_role})
                      </strong>
                    </div>
                  </div>
                </section>

                {/* 2. Record Information */}
                <section className="rounded-lg border border-slate-200 bg-white p-3.5 space-y-2">
                  <h3 className="text-[11px] font-bold uppercase tracking-wider text-slate-600">
                    2. Record Information
                  </h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {selectedFormatted.relatedIds.petName && (
                      <div>
                        <span className="text-[10px] uppercase text-slate-400 block">Related Pet</span>
                        <strong className="text-slate-900">
                          {selectedFormatted.relatedIds.petName} (#{selectedFormatted.relatedIds.petId})
                        </strong>
                      </div>
                    )}
                    {selectedFormatted.relatedIds.clinicName && (
                      <div>
                        <span className="text-[10px] uppercase text-slate-400 block">Related Clinic</span>
                        <strong className="text-slate-900">
                          {selectedFormatted.relatedIds.clinicName} (#{selectedFormatted.relatedIds.clinicId})
                        </strong>
                      </div>
                    )}
                    {selectedFormatted.relatedIds.apptId && (
                      <div>
                        <span className="text-[10px] uppercase text-slate-400 block">Appointment</span>
                        <strong className="font-mono text-slate-900">
                          Appt #{selectedFormatted.relatedIds.apptId}
                        </strong>
                      </div>
                    )}
                    {selectedFormatted.relatedIds.medicalRecordId && (
                      <div>
                        <span className="text-[10px] uppercase text-slate-400 block">Medical / Vaccine Record</span>
                        <strong className="font-mono text-slate-900">
                          Record #{selectedFormatted.relatedIds.medicalRecordId}
                        </strong>
                      </div>
                    )}
                    {selectedFormatted.relatedIds.staffOrVetRef && (
                      <div>
                        <span className="text-[10px] uppercase text-slate-400 block">
                          Staff / Veterinarian
                        </span>
                        <strong className="text-slate-900">
                          {selectedFormatted.relatedIds.staffOrVetRef}
                        </strong>
                      </div>
                    )}
                    <div>
                      <span className="text-[10px] uppercase text-slate-400 block">Target Record ID</span>
                      <strong className="font-mono text-slate-900">
                        {selectedFormatted.recordLabel} #{selectedEntry.record_id}
                      </strong>
                    </div>
                  </div>
                </section>

                {/* 3. Change Details */}
                <section className="rounded-lg border border-slate-200 bg-white p-3.5 space-y-2.5">
                  <h3 className="text-[11px] font-bold uppercase tracking-wider text-slate-600">
                    3. Change Details
                  </h3>
                  <p className="text-slate-700 leading-relaxed bg-slate-50 border border-slate-200/80 rounded-md px-2.5 py-2">
                    {selectedFormatted.explanation}
                  </p>

                  {selectedFormatted.changes.length === 0 ? (
                    <p className="text-[11px] text-slate-500">
                      No field-level diffs recorded for this action.
                    </p>
                  ) : (
                    <div className="border border-slate-200 rounded-lg overflow-hidden">
                      <table className="w-full text-left text-[11px]">
                        <thead className="bg-slate-50 text-[10px] uppercase text-slate-500 border-b border-slate-200">
                          <tr>
                            <th className="px-2.5 py-1.5 font-semibold">Field</th>
                            <th className="px-2.5 py-1.5 font-semibold">Previous Value</th>
                            <th className="px-2.5 py-1.5 font-semibold">Updated Value</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {selectedFormatted.changes
                            .filter((c) => c.changed || !selectedEntry.previous_value_json)
                            .map((row) => (
                              <tr key={row.field} className={row.changed ? 'bg-emerald-50/30' : ''}>
                                <td className="px-2.5 py-1.5 font-semibold text-slate-800">
                                  {row.label}
                                </td>
                                <td className="px-2.5 py-1.5 text-slate-500">{row.previous}</td>
                                <td className="px-2.5 py-1.5 font-medium text-slate-900">
                                  {row.updated}
                                </td>
                              </tr>
                            ))}
                        </tbody>
                      </table>
                    </div>
                  )}

                  {selectedFormatted.changes.some((c) => !c.changed) &&
                    Boolean(selectedEntry.previous_value_json) && (
                      <details className="rounded-md border border-slate-200 bg-slate-50/50 px-2.5 py-1.5">
                        <summary className="cursor-pointer text-[11px] font-medium text-slate-600 flex items-center gap-1">
                          <ChevronDown className="h-3 w-3" /> Unchanged Fields (
                          {selectedFormatted.changes.filter((c) => !c.changed).length})
                        </summary>
                        <div className="mt-2 space-y-1 text-[11px] text-slate-600">
                          {selectedFormatted.changes
                            .filter((c) => !c.changed)
                            .map((c) => (
                              <div key={c.field} className="flex justify-between gap-2">
                                <span className="font-medium">{c.label}:</span>
                                <span>{c.updated}</span>
                              </div>
                            ))}
                        </div>
                      </details>
                    )}
                </section>

                {/* 4. Audit Information */}
                <section className="rounded-lg border border-slate-200 bg-slate-50/70 p-3.5 space-y-2">
                  <h3 className="text-[11px] font-bold uppercase tracking-wider text-slate-600">
                    4. Audit Information
                  </h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px]">
                    <div>
                      <span className="text-[10px] uppercase text-slate-400 block">Actor User ID</span>
                      <span className="font-mono text-slate-800">
                        {selectedEntry.actor_user_id ?? 'System'}
                      </span>
                    </div>
                    <div>
                      <span className="text-[10px] uppercase text-slate-400 block">Actor Role</span>
                      <span className="uppercase font-semibold text-slate-800">
                        {selectedEntry.actor_role}
                      </span>
                    </div>
                    <div>
                      <span className="text-[10px] uppercase text-slate-400 block">Recorded At (ISO)</span>
                      <span className="font-mono text-slate-700">{selectedEntry.created_at}</span>
                    </div>
                    <div>
                      <span className="text-[10px] uppercase text-slate-400 block">Action Code</span>
                      <span className="font-mono text-slate-700">{selectedEntry.action}</span>
                    </div>
                  </div>
                  {selectedFormatted.metadataItems.length > 0 && (
                    <div className="pt-1.5 border-t border-slate-200/80 flex flex-wrap gap-1.5">
                      {selectedFormatted.metadataItems.map((m) => (
                        <Badge key={m.label} variant="outline" className="text-[10px] bg-white">
                          {m.label}: {m.value}
                        </Badge>
                      ))}
                    </div>
                  )}
                </section>
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
