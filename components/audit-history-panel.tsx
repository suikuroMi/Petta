'use client';

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { format } from 'date-fns';
import { api } from '@/lib/api';
import type { AuditLogEntry } from '@/types';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { History, Search, ShieldCheck } from 'lucide-react';

interface AuditHistoryPanelProps {
  title?: string;
  subtitle?: string;
  petId?: number;
  clinicId?: number;
}

const RECORD_TYPE_OPTIONS = [
  { value: 'all', label: 'All Record Types' },
  { value: 'pet', label: 'Pet Profiles' },
  { value: 'weight_record', label: 'Weight Measurements' },
  { value: 'medical_record', label: 'Medical Records' },
  { value: 'vaccination_record', label: 'Vaccination Records' },
  { value: 'appointment', label: 'Appointments' },
  { value: 'clinic', label: 'Clinics' },
  { value: 'user_account', label: 'Staff & User Accounts' },
  { value: 'staff_assignment', label: 'Staff Assignments' },
  { value: 'vet_assignment', label: 'Vet Assignments' },
  { value: 'ai_flag', label: 'AI Flags' },
  { value: 'ai_flag_review', label: 'AI Moderation Decisions' },
  { value: 'chat_context_access', label: 'Audited Chat Reveals' },
  { value: 'alert_notification', label: 'Urgent Alerts' },
];

function formatAuditTimestamp(ts: string): string {
  const parsed = new Date(ts);
  if (Number.isNaN(parsed.getTime())) return ts;
  return format(parsed, 'MMM d, yyyy • h:mm:ss a');
}

function formatJsonPreview(raw?: string | null): string {
  if (!raw) return '—';
  try {
    const obj = JSON.parse(raw) as Record<string, unknown>;
    return Object.entries(obj)
      .map(([k, v]) => `${k}: ${v === null ? 'null' : String(v)}`)
      .join(' • ');
  } catch {
    return raw;
  }
}

export function AuditHistoryPanel({
  title = 'Complete Record History & Audit Trail',
  subtitle = 'Immutable chronological ledger of clinical, governance, moderation, and access events.',
  petId,
  clinicId,
}: AuditHistoryPanelProps) {
  const [recordType, setRecordType] = useState('all');
  const [searchText, setSearchText] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');

  const { data: logs = [], isLoading } = useQuery<AuditLogEntry[]>({
    queryKey: ['audit-logs', recordType, searchText, dateFrom, dateTo, petId, clinicId],
    queryFn: async () => {
      const res = await api.get<AuditLogEntry[]>('/audit-logs', {
        params: {
          record_type: recordType,
          q: searchText || undefined,
          date_from: dateFrom || undefined,
          date_to: dateTo || undefined,
          pet_id: petId || undefined,
          clinic_id: clinicId || undefined,
          limit: 150,
        },
      });
      return res.data;
    },
  });

  return (
    <Card>
      <CardHeader className="pb-3 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <CardTitle className="text-base flex items-center gap-2">
              <History className="h-4 w-4 text-emerald-600" />
              {title}
            </CardTitle>
            <p className="text-xs text-slate-500 mt-0.5">{subtitle}</p>
          </div>
          <Badge variant="outline" className="text-[11px] bg-slate-50 w-fit">
            <ShieldCheck className="h-3 w-3 mr-1 text-emerald-600" />
            Append-Only Ledger ({logs.length})
          </Badge>
        </div>

        {/* Search & Filters */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
          <div className="relative">
            <Search className="h-3.5 w-3.5 text-slate-400 absolute left-2.5 top-2.5" />
            <Input
              value={searchText}
              onChange={(e) => setSearchText(e.target.value)}
              placeholder="Search ID, action, user..."
              className="pl-8 h-9 text-xs"
            />
          </div>

          <Select value={recordType} onValueChange={setRecordType}>
            <SelectTrigger className="h-9 text-xs">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {RECORD_TYPE_OPTIONS.map((opt) => (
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
            onChange={(e) => setDateFrom(e.target.value)}
            className="h-9 text-xs"
          />

          <Input
            type="date"
            aria-label="Filter to date"
            value={dateTo}
            onChange={(e) => setDateTo(e.target.value)}
            className="h-9 text-xs"
          />
        </div>
      </CardHeader>

      <CardContent>
        {isLoading ? (
          <div className="py-8 text-center text-xs text-slate-500">
            Loading chronological audit trail...
          </div>
        ) : logs.length === 0 ? (
          <div className="py-8 text-center text-xs text-slate-500 border border-dashed border-slate-200 rounded-xl">
            No history entries match the selected filters.
          </div>
        ) : (
          <div className="space-y-2.5">
            {logs.map((entry) => (
              <div
                key={entry.audit_id}
                className="p-3.5 rounded-xl border border-slate-200 bg-white hover:border-slate-300 transition-colors text-xs space-y-2"
              >
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1.5">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-mono text-[10px] font-bold px-2 py-0.5 rounded bg-slate-100 text-slate-700 border border-slate-200 uppercase">
                      {entry.record_type.replace(/_/g, ' ')} #{entry.record_id}
                    </span>
                    <span className="font-bold text-slate-900">
                      {entry.action.replace(/_/g, ' ')}
                    </span>
                    {entry.pet_name && (
                      <span className="text-[11px] text-emerald-700 font-semibold">
                        • Pet: {entry.pet_name}
                      </span>
                    )}
                    {entry.clinic_name && (
                      <span className="text-[11px] text-slate-500">
                        • {entry.clinic_name}
                      </span>
                    )}
                  </div>
                  <span className="text-[11px] font-mono text-slate-400">
                    {formatAuditTimestamp(entry.created_at)}
                  </span>
                </div>

                <div className="text-[11px] text-slate-600">
                  Performed by:{' '}
                  <strong className="text-slate-800">
                    {entry.actor_name || 'Automated System'}
                  </strong>{' '}
                  <span className="uppercase text-[10px] font-mono bg-slate-100 px-1.5 py-0.5 rounded">
                    {entry.actor_role}
                  </span>
                </div>

                {(entry.previous_value_json || entry.new_value_json) && (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2 pt-1">
                    {entry.previous_value_json && (
                      <div className="p-2 rounded-lg bg-amber-50/70 border border-amber-200/70 text-[11px]">
                        <span className="font-bold text-amber-900 block text-[10px] uppercase">
                          Previous Value
                        </span>
                        <span className="text-amber-800 break-words">
                          {formatJsonPreview(entry.previous_value_json)}
                        </span>
                      </div>
                    )}
                    {entry.new_value_json && (
                      <div className="p-2 rounded-lg bg-emerald-50/70 border border-emerald-200/70 text-[11px]">
                        <span className="font-bold text-emerald-900 block text-[10px] uppercase">
                          New Value
                        </span>
                        <span className="text-emerald-800 break-words">
                          {formatJsonPreview(entry.new_value_json)}
                        </span>
                      </div>
                    )}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
