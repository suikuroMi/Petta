'use client';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { format } from 'date-fns';
import { api, getApiErrorMessage } from '@/lib/api';
import { formatDateDisplay } from '@/lib/format';
import { extractZodFieldErrors, weightRecordCreateSchema } from '@/lib/validations';
import type { Pet, PetWeightRecord } from '@/types';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { UnitInput } from '@/components/ui/unit-input';
import { CsvExportButton, DataTablePagination } from '@/components/ui/data-table-controls';
import { downloadCsv } from '@/lib/export-csv';
import { Textarea } from '@/components/ui/textarea';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { FieldError, FieldLabel, fieldErrorClass } from '@/components/ui/field-label';
import {
  AlertCircle,
  CheckCircle2,
  Minus,
  Plus,
  Scale,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';

interface PetWeightHistoryProps {
  pet: Pet;
  canRecord?: boolean;
  clinicId?: number | null;
}

interface WeightPayload {
  pet_id: number;
  latest_weight_kg: number | null;
  latest_measured_at: string | null;
  records: PetWeightRecord[];
}

function formatDateTimeDisplay(iso: string): string {
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) {
    return formatDateDisplay(iso);
  }
  return format(parsed, 'MMM d, yyyy • h:mm a');
}

export function PetWeightHistory({
  pet,
  canRecord = false,
  clinicId = null,
}: PetWeightHistoryProps) {
  const queryClient = useQueryClient();
  const [modalOpen, setModalOpen] = useState(false);
  const [weightKg, setWeightKg] = useState('');
  const [measuredDate, setMeasuredDate] = useState(format(new Date(), 'yyyy-MM-dd'));
  const [measuredTime, setMeasuredTime] = useState(format(new Date(), 'HH:mm'));
  const [notes, setNotes] = useState('');
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [serverError, setServerError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  const { data, isLoading } = useQuery<WeightPayload>({
    queryKey: ['pet-weights', pet.pet_id],
    queryFn: async () => (await api.get<WeightPayload>(`/pets/${pet.pet_id}/weights`)).data,
  });

  const createWeightMutation = useMutation({
    mutationFn: async (payload: {
      weight_kg: number;
      measured_at: string;
      clinic_id?: number | null;
      notes?: string;
    }) => {
      return (await api.post<PetWeightRecord>(`/pets/${pet.pet_id}/weights`, payload)).data;
    },
    onSuccess: (created) => {
      setModalOpen(false);
      setWeightKg('');
      setNotes('');
      setFieldErrors({});
      setServerError(null);
      setSuccessMsg(`Recorded ${created.weight_kg} kg measurement for ${pet.name}.`);
      queryClient.invalidateQueries({ queryKey: ['pet-weights', pet.pet_id] });
      queryClient.invalidateQueries({ queryKey: ['pet', String(pet.pet_id)] });
      queryClient.invalidateQueries({ queryKey: ['clinical-pet', pet.pet_id] });
      queryClient.invalidateQueries({ queryKey: ['clinical-snapshot', pet.pet_id] });
    },
    onError: (err) => {
      setServerError(getApiErrorMessage(err, 'Failed to record weight measurement'));
    },
  });

  const records = data?.records ?? [];
  const latestRecord = records[0] ?? null;
  const currentWeight = data?.latest_weight_kg ?? pet.current_weight_kg ?? null;
  const latestDelta = latestRecord?.delta_kg ?? null;
  const latestDeltaPct = latestRecord?.delta_pct ?? null;

  const chronological = [...records].reverse();
  const minW = chronological.length > 0 ? Math.min(...chronological.map((r) => r.weight_kg)) : 0;
  const maxW = chronological.length > 0 ? Math.max(...chronological.map((r) => r.weight_kg)) : 0;
  const pad = Math.max(0.4, (maxW - minW) * 0.2);
  const chartMin = Math.max(0, minW - pad);
  const chartMax = maxW + pad;
  const chartRange = Math.max(0.5, chartMax - chartMin);

  const chartCoords = chronological.map((r, idx) => {
    const x =
      chronological.length === 1
        ? 250
        : 46 + (idx / (chronological.length - 1)) * 416;
    const y = 136 - ((r.weight_kg - chartMin) / chartRange) * 108;
    return { x, y, record: r };
  });

  const polylinePoints = chartCoords.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
  const activePoint =
    hoveredIdx !== null && chartCoords[hoveredIdx]
      ? chartCoords[hoveredIdx]
      : chartCoords[chartCoords.length - 1] ?? null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setFieldErrors({});
    setServerError(null);

    const measuredAtIso =
      measuredDate && measuredTime
        ? new Date(`${measuredDate}T${measuredTime}:00`).toISOString()
        : '';

    const parsed = weightRecordCreateSchema.safeParse({
      weight_kg: weightKg,
      measured_at: measuredAtIso,
      clinic_id: clinicId ?? undefined,
      notes: notes.trim() || undefined,
    });

    if (!parsed.success) {
      setFieldErrors(extractZodFieldErrors(parsed.error));
      return;
    }

    createWeightMutation.mutate({
      weight_kg: parsed.data.weight_kg,
      measured_at: parsed.data.measured_at,
      clinic_id: parsed.data.clinic_id ?? null,
      notes: parsed.data.notes,
    });
  };

  return (
    <div className="space-y-4">
      {successMsg && (
        <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-800 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
            <span>{successMsg}</span>
          </div>
          <button
            type="button"
            className="text-[11px] font-semibold underline cursor-pointer"
            onClick={() => setSuccessMsg(null)}
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Header Action Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-bold text-slate-900">
            Weight Progression &amp; Measurement Ledger
          </h3>
          <p className="text-[11px] text-slate-500">
            Historical entries are preserved chronologically and never overwritten.
          </p>
        </div>
        {canRecord && (
          <Button
            size="sm"
            onClick={() => {
              setFieldErrors({});
              setServerError(null);
              setMeasuredDate(format(new Date(), 'yyyy-MM-dd'));
              setMeasuredTime(format(new Date(), 'HH:mm'));
              setModalOpen(true);
            }}
          >
            <Plus className="h-3.5 w-3.5" /> Record Weight Measurement
          </Button>
        )}
      </div>

      {/* Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              Latest Recorded Weight
            </span>
            <Scale className="h-4 w-4 text-emerald-600" />
          </div>
          <div className="flex items-baseline gap-2 mt-1 flex-wrap">
            <span className="text-2xl font-bold text-slate-900">
              {currentWeight !== null ? `${currentWeight} kg` : 'Not recorded'}
            </span>
            {latestDelta !== null && (
              <span
                className={
                  latestDelta > 0
                    ? 'inline-flex items-center gap-0.5 text-[11px] font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 px-1.5 py-0.5 rounded'
                    : latestDelta < 0
                    ? 'inline-flex items-center gap-0.5 text-[11px] font-semibold text-amber-700 bg-amber-50 border border-amber-200 px-1.5 py-0.5 rounded'
                    : 'inline-flex items-center gap-0.5 text-[11px] font-semibold text-slate-600 bg-slate-100 border border-slate-200 px-1.5 py-0.5 rounded'
                }
              >
                {latestDelta > 0 ? (
                  <TrendingUp className="h-3 w-3" />
                ) : latestDelta < 0 ? (
                  <TrendingDown className="h-3 w-3" />
                ) : (
                  <Minus className="h-3 w-3" />
                )}
                {latestDelta > 0 ? `+${latestDelta}` : latestDelta} kg
                {latestDeltaPct !== null ? ` (${latestDelta > 0 ? '+' : ''}${latestDeltaPct}%)` : ''}
              </span>
            )}
          </div>
          <p className="text-[11px] text-slate-500 mt-0.5">
            {latestRecord ? formatDateTimeDisplay(latestRecord.measured_at) : 'Awaiting measurement'}
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-sm">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            Observed Weight Range
          </span>
          <p className="text-xl font-bold text-slate-900 mt-1">
            {chronological.length > 0 ? `${minW} – ${maxW} kg` : '—'}
          </p>
          <p className="text-[11px] text-slate-500 mt-0.5">
            Across {records.length} historical {records.length === 1 ? 'entry' : 'entries'}
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-sm">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            Last Measured By
          </span>
          <p className="text-sm font-bold text-slate-900 mt-1 truncate">
            {latestRecord?.recorded_by_name ?? '—'}
          </p>
          <p className="text-[11px] text-slate-500 mt-0.5 truncate">
            {latestRecord?.clinic_name ?? (canRecord ? 'Authorized clinic entry' : 'Read-only owner view')}
          </p>
        </div>
      </div>

      {/* Weight Progression Line Chart */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-sm space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h4 className="text-xs font-bold text-slate-800 uppercase tracking-wider">
              Weight Progression Chart (kg)
            </h4>
            <p className="text-[11px] text-slate-500">
              Hover or tap any point to inspect exact timestamp, change, and clinician notes.
            </p>
          </div>
          {activePoint && (
            <div className="text-[11px] bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1.5 text-slate-700">
              <strong className="text-emerald-700">{activePoint.record.weight_kg} kg</strong>
              {' • '}
              {formatDateTimeDisplay(activePoint.record.measured_at)}
              {activePoint.record.delta_kg !== null && activePoint.record.delta_kg !== undefined && (
                <span className="ml-1.5 font-semibold">
                  ({activePoint.record.delta_kg > 0 ? '+' : ''}
                  {activePoint.record.delta_kg} kg)
                </span>
              )}
            </div>
          )}
        </div>

        {isLoading ? (
          <div className="py-10 text-center text-xs text-slate-500">
            Loading weight progression...
          </div>
        ) : chronological.length === 0 ? (
          <div className="py-10 text-center text-xs text-slate-500 border border-dashed border-slate-200 rounded-lg">
            No historical weight measurements recorded yet.
          </div>
        ) : (
          <div className="w-full">
            <svg
              viewBox="0 0 500 188"
              className="w-full h-52 sm:h-48 select-none"
              role="img"
              aria-label={`Weight progression chart for ${pet.name}`}
            >
              <defs>
                <linearGradient id="pettaWeightFill" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#059669" stopOpacity="0.18" />
                  <stop offset="100%" stopColor="#059669" stopOpacity="0.01" />
                </linearGradient>
              </defs>

              {/* Horizontal Gridlines & Y-axis Labels */}
              {[0, 0.5, 1].map((t) => {
                const y = 28 + t * 108;
                const val = chartMax - t * chartRange;
                return (
                  <g key={t}>
                    <line
                      x1="46"
                      y1={y}
                      x2="484"
                      y2={y}
                      stroke="#e2e8f0"
                      strokeDasharray={t === 1 ? undefined : '3 3'}
                    />
                    <text
                      x="40"
                      y={y + 4}
                      textAnchor="end"
                      fontSize="12"
                      className="fill-slate-500 font-mono"
                    >
                      {val.toFixed(1)}
                    </text>
                  </g>
                );
              })}

              {/* Subtle gradient area fill + line path */}
              {chronological.length >= 2 && (
                <>
                  <polygon
                    fill="url(#pettaWeightFill)"
                    points={`${chartCoords[0].x.toFixed(1)},136 ${polylinePoints} ${chartCoords[
                      chartCoords.length - 1
                    ].x.toFixed(1)},136`}
                  />
                  <polyline
                    fill="none"
                    stroke="#059669"
                    strokeWidth="2.5"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    points={polylinePoints}
                  />
                </>
              )}

              {/* Data Points */}
              {chartCoords.map((pt, idx) => {
                const isActive =
                  hoveredIdx === idx || (hoveredIdx === null && idx === chartCoords.length - 1);
                const isLoss = (pt.record.delta_kg ?? 0) < 0;
                return (
                  <g
                    key={pt.record.weight_record_id}
                    className="cursor-pointer"
                    onMouseEnter={() => setHoveredIdx(idx)}
                    onClick={() => setHoveredIdx(idx)}
                  >
                    {isActive && (
                      <circle
                        cx={pt.x}
                        cy={pt.y}
                        r={10}
                        fill={isLoss ? '#d97706' : '#059669'}
                        fillOpacity="0.16"
                      />
                    )}
                    <circle
                      cx={pt.x}
                      cy={pt.y}
                      r={isActive ? 6 : 4.5}
                      fill={isLoss ? '#d97706' : '#059669'}
                      stroke="#ffffff"
                      strokeWidth="2"
                    />
                    <text
                      x={pt.x}
                      y={170}
                      textAnchor="middle"
                      fontSize="12"
                      className="fill-slate-500 font-mono"
                    >
                      {pt.record.measured_at.slice(5, 10)}
                    </text>
                  </g>
                );
              })}
            </svg>
          </div>
        )}
      </div>

      {/* Complete Historical Measurements Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-sm">
        <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between gap-2">
          <h4 className="text-xs font-bold text-slate-800 uppercase tracking-wider">
            Complete Weight History ({records.length})
          </h4>
          <CsvExportButton
            disabled={records.length === 0}
            onClick={() =>
              downloadCsv(`weight-history-${pet.name.toLowerCase()}`, records, [
                { header: 'Entry ID', accessor: (r) => r.weight_record_id },
                { header: 'Pet', accessor: () => pet.name },
                { header: 'Weight (kg)', accessor: (r) => r.weight_kg },
                { header: 'Delta (kg)', accessor: (r) => r.delta_kg ?? '' },
                { header: 'Delta (%)', accessor: (r) => r.delta_pct ?? '' },
                { header: 'Measured At', accessor: (r) => r.measured_at },
                { header: 'Recorded By', accessor: (r) => r.recorded_by_name },
                { header: 'Clinic', accessor: (r) => r.clinic_name || '' },
                { header: 'Notes', accessor: (r) => r.notes || '' },
              ])
            }
          />
        </div>

        {records.length === 0 ? (
          <div className="p-6 text-center text-xs text-slate-500">
            No weight records found for {pet.name}.
          </div>
        ) : (
          <>
            <div className="divide-y divide-slate-100">
              {records.slice((page - 1) * pageSize, page * pageSize).map((entry) => (
                <div
                  key={entry.weight_record_id}
                  className="p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs hover:bg-slate-50/70"
                >
                  <div className="space-y-0.5">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-sm font-bold text-slate-900">
                        {entry.weight_kg} kg
                      </span>
                      {entry.delta_kg !== null && entry.delta_kg !== undefined && (
                        <span
                          className={
                            entry.delta_kg > 0
                              ? 'inline-flex items-center gap-0.5 text-[10px] font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 px-1.5 py-0.5 rounded'
                              : entry.delta_kg < 0
                              ? 'inline-flex items-center gap-0.5 text-[10px] font-semibold text-amber-700 bg-amber-50 border border-amber-200 px-1.5 py-0.5 rounded'
                              : 'inline-flex items-center gap-0.5 text-[10px] font-semibold text-slate-500 bg-slate-100 border border-slate-200 px-1.5 py-0.5 rounded'
                          }
                        >
                          {entry.delta_kg > 0 ? '+' : ''}
                          {entry.delta_kg} kg
                          {entry.delta_pct !== null && entry.delta_pct !== undefined
                            ? ` (${entry.delta_kg > 0 ? '+' : ''}${entry.delta_pct}%)`
                            : ''}
                        </span>
                      )}
                      {entry.medical_record_id && (
                        <span className="text-[10px] font-mono bg-slate-100 text-slate-600 px-1.5 py-0.5 rounded">
                          EMR #{entry.medical_record_id}
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-slate-500">
                      Measured: <strong>{formatDateTimeDisplay(entry.measured_at)}</strong>
                      {' • '}By {entry.recorded_by_name} ({entry.recorded_by_role})
                      {entry.clinic_name ? ` • ${entry.clinic_name}` : ''}
                    </p>
                    {entry.notes && (
                      <p className="text-[11px] text-slate-600 italic">{entry.notes}</p>
                    )}
                  </div>
                  <span className="text-[10px] font-mono text-slate-400 shrink-0">
                    Entry #{entry.weight_record_id}
                  </span>
                </div>
              ))}
            </div>
            {records.length > pageSize && (
              <div className="px-4 pb-3">
                <DataTablePagination
                  totalItems={records.length}
                  page={page}
                  pageSize={pageSize}
                  onPageChange={setPage}
                  onPageSizeChange={setPageSize}
                />
              </div>
            )}
          </>
        )}
      </div>

      {/* Add Weight Measurement Modal (Clinicians & Staff Only) */}
      <Dialog open={modalOpen} onOpenChange={setModalOpen}>
        <DialogContent className="w-[min(calc(100vw-2rem),28rem)] max-h-[85dvh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Record Weight Measurement — {pet.name}</DialogTitle>
          </DialogHeader>

          {serverError && (
            <div className="p-2.5 rounded-lg bg-red-50 border border-red-200 text-red-700 text-xs flex items-center gap-2">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{serverError}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} noValidate className="space-y-3.5 text-xs">
            <div className="space-y-1">
              <FieldLabel required htmlFor="weight-kg-input">
                Weight
              </FieldLabel>
              <UnitInput
                id="weight-kg-input"
                unit="kg"
                step="0.01"
                min="0.05"
                max="500"
                value={weightKg}
                onChange={(e) => setWeightKg(e.target.value)}
                placeholder="e.g. 28.75"
                className={fieldErrorClass(Boolean(fieldErrors.weight_kg))}
              />
              <FieldError message={fieldErrors.weight_kg} />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <FieldLabel required htmlFor="weight-date-input">
                  Date
                </FieldLabel>
                <Input
                  id="weight-date-input"
                  type="date"
                  value={measuredDate}
                  onChange={(e) => setMeasuredDate(e.target.value)}
                  className={fieldErrorClass(Boolean(fieldErrors.measured_at))}
                />
              </div>
              <div className="space-y-1">
                <FieldLabel required htmlFor="weight-time-input">
                  Time
                </FieldLabel>
                <Input
                  id="weight-time-input"
                  type="time"
                  value={measuredTime}
                  onChange={(e) => setMeasuredTime(e.target.value)}
                  className={fieldErrorClass(Boolean(fieldErrors.measured_at))}
                />
              </div>
            </div>
            <FieldError message={fieldErrors.measured_at} />

            <div className="space-y-1">
              <FieldLabel optional htmlFor="weight-notes-input">
                Clinical / Scale Notes
              </FieldLabel>
              <Textarea
                id="weight-notes-input"
                rows={2}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="e.g. Pre-vaccination digital scale check"
                className={fieldErrorClass(Boolean(fieldErrors.notes))}
              />
              <FieldError message={fieldErrors.notes} />
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setModalOpen(false)}
              >
                Cancel
              </Button>
              <Button type="submit" size="sm" disabled={createWeightMutation.isPending}>
                {createWeightMutation.isPending ? 'Saving...' : 'Save Measurement'}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
