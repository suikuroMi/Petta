'use client';

import { formatDateDisplay } from '@/lib/format';
import type { HealthRecord, Pet } from '@/types';
import { Scale, TrendingDown, TrendingUp, Minus } from 'lucide-react';

interface PetWeightHistoryProps {
  pet: Pet;
  records: HealthRecord[];
}

export function PetWeightHistory({ pet, records }: PetWeightHistoryProps) {
  // Filter records that have a valid weight measurement, ordered newest first
  const weightRecords = records
    .filter((r) => typeof r.weight_kg === 'number' && r.weight_kg > 0)
    .sort((a, b) => {
      const dateCmp = b.date_administered.localeCompare(a.date_administered);
      if (dateCmp !== 0) return dateCmp;
      return b.record_id - a.record_id;
    });

  const latestRecord = weightRecords[0] ?? null;
  const previousRecord = weightRecords[1] ?? null;
  const earliestRecord = weightRecords[weightRecords.length - 1] ?? null;

  const currentWeight = latestRecord?.weight_kg ?? pet.current_weight_kg ?? null;
  const latestDelta =
    latestRecord?.weight_kg && previousRecord?.weight_kg
      ? Number((latestRecord.weight_kg - previousRecord.weight_kg).toFixed(2))
      : null;

  // Chronological (oldest -> newest) for sparkline
  const chronological = [...weightRecords].reverse();
  const minW = chronological.length > 0 ? Math.min(...chronological.map((r) => r.weight_kg!)) : 0;
  const maxW = chronological.length > 0 ? Math.max(...chronological.map((r) => r.weight_kg!)) : 0;
  const range = Math.max(0.5, maxW - minW);

  const svgPoints =
    chronological.length >= 2
      ? chronological
          .map((r, idx) => {
            const x = 12 + (idx / (chronological.length - 1)) * 276;
            const y = 52 - (((r.weight_kg! - minW) / range) * 38 + 4);
            return `${x.toFixed(1)},${y.toFixed(1)}`;
          })
          .join(' ')
      : '';

  return (
    <div className="space-y-4">
      {/* Weight Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              Current Weight
            </span>
            <Scale className="h-4 w-4 text-emerald-600" />
          </div>
          <div className="flex items-baseline gap-2 mt-1">
            <span className="text-2xl font-bold text-slate-900">
              {currentWeight !== null ? `${currentWeight} kg` : 'Not recorded'}
            </span>
            {latestDelta !== null && (
              <span
                className={
                  latestDelta > 0
                    ? 'inline-flex items-center gap-0.5 text-[11px] font-semibold text-emerald-700 bg-emerald-50 px-1.5 py-0.5 rounded'
                    : latestDelta < 0
                    ? 'inline-flex items-center gap-0.5 text-[11px] font-semibold text-amber-700 bg-amber-50 px-1.5 py-0.5 rounded'
                    : 'inline-flex items-center gap-0.5 text-[11px] font-semibold text-slate-500 bg-slate-100 px-1.5 py-0.5 rounded'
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
              </span>
            )}
          </div>
          <p className="text-[11px] text-slate-500 mt-0.5">
            {latestRecord
              ? `Last weighed ${formatDateDisplay(latestRecord.date_administered)}`
              : 'From pet profile'}
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-sm">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 block">
            First Recorded Weight
          </span>
          <p className="text-2xl font-bold text-slate-900 mt-1">
            {earliestRecord?.weight_kg ? `${earliestRecord.weight_kg} kg` : '—'}
          </p>
          <p className="text-[11px] text-slate-500 mt-0.5">
            {earliestRecord
              ? `On ${formatDateDisplay(earliestRecord.date_administered)}`
              : 'No clinic weigh-ins yet'}
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-sm">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 block">
            Weight Trend ({weightRecords.length} {weightRecords.length === 1 ? 'entry' : 'entries'})
          </span>
          {chronological.length >= 2 ? (
            <svg viewBox="0 0 300 60" className="w-full h-12 mt-1 overflow-visible">
              <polyline
                fill="none"
                stroke="#059669"
                strokeWidth="2.5"
                strokeLinecap="round"
                strokeLinejoin="round"
                points={svgPoints}
              />
              {chronological.map((r, idx) => {
                const x = 12 + (idx / (chronological.length - 1)) * 276;
                const y = 52 - (((r.weight_kg! - minW) / range) * 38 + 4);
                return (
                  <circle
                    key={r.record_id}
                    cx={x}
                    cy={y}
                    r="3.5"
                    fill="#059669"
                    stroke="#ffffff"
                    strokeWidth="1.5"
                  />
                );
              })}
            </svg>
          ) : (
            <p className="text-xs text-slate-500 mt-2">
              Trend chart appears after 2+ clinic weight records.
            </p>
          )}
        </div>
      </div>

      {/* Chronological Weight History */}
      {weightRecords.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-8 text-center text-xs text-slate-500 space-y-1">
          <p className="font-semibold text-slate-700">No historical clinic weight records yet</p>
          <p>
            {pet.current_weight_kg
              ? `Profile weight is currently set to ${pet.current_weight_kg} kg. Future clinic visits with weight measurements will appear here chronologically.`
              : 'Weight measurements logged by veterinarians during clinic visits will appear here automatically.'}
          </p>
        </div>
      ) : (
        <div className="bg-white border border-slate-200 rounded-xl divide-y divide-slate-100 shadow-sm overflow-hidden">
          {weightRecords.map((r, idx) => {
            const prev = weightRecords[idx + 1];
            const delta =
              prev && typeof prev.weight_kg === 'number'
                ? Number((r.weight_kg! - prev.weight_kg).toFixed(2))
                : null;
            const isCurrent = idx === 0;

            return (
              <div
                key={r.record_id}
                className="p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
              >
                <div className="flex items-center gap-3">
                  <div className="w-9 h-9 rounded-lg bg-emerald-50 border border-emerald-200 flex items-center justify-center shrink-0">
                    <Scale className="h-4 w-4 text-emerald-700" />
                  </div>
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-sm font-bold text-slate-900">
                        {r.weight_kg} kg
                      </span>
                      {isCurrent && (
                        <span className="text-[10px] font-bold uppercase px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800">
                          Current
                        </span>
                      )}
                      {delta !== null && (
                        <span
                          className={
                            delta > 0
                              ? 'text-[11px] font-semibold text-emerald-700'
                              : delta < 0
                              ? 'text-[11px] font-semibold text-amber-700'
                              : 'text-[11px] text-slate-400'
                          }
                        >
                          ({delta > 0 ? `+${delta}` : delta} kg)
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-slate-500">
                      {r.record_type === 'vaccine'
                        ? `Vaccination${r.vaccine_name ? ` — ${r.vaccine_name}` : ''}`
                        : r.record_type === 'deworming'
                        ? `Deworming${r.vaccine_name ? ` — ${r.vaccine_name}` : ''}`
                        : r.diagnosis || 'Clinical Checkup'}{' '}
                      • {r.clinic_name || 'Verified Clinic'}
                    </p>
                  </div>
                </div>

                <div className="text-left sm:text-right text-[11px] text-slate-500 pl-12 sm:pl-0">
                  <span className="font-mono font-medium text-slate-700 block">
                    {formatDateDisplay(r.date_administered)}
                  </span>
                  <span>{r.vet_name || `Vet #${r.vet_id}`}</span>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
