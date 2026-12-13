'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { format } from 'date-fns';
import { api, getApiErrorMessage } from '@/lib/api';
import type { AiChatFlag, AlertNotification } from '@/types';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { AlertTriangle, ArrowRight, Bell, CheckCircle2, ShieldAlert } from 'lucide-react';
import { cn } from '@/lib/utils';

const ALERT_CATEGORY_LABELS: Record<string, string> = {
  critical_ai_medical: 'Critical AI Medical',
  urgent_medical_concern: 'Urgent Medical Concern',
  pending_appointment: 'Pending Appointment',
  clinic_update: 'Clinic Update',
  ai_moderation_review: 'AI Moderation Review',
};

const FLAG_CATEGORY_LABELS: Record<string, string> = {
  critical: 'Critical Emergency',
  urgent_medical_concern: 'Urgent Medical Concern',
  medical_concern: 'Medical Concern',
  inappropriate_content: 'Inappropriate Content',
  spam: 'Spam / Promo',
  privacy_risk: 'Privacy Risk',
  misinformation_risk: 'Misinformation Risk',
  needs_human_review: 'Needs Human Review',
};

export default function ClinicAlertsPage() {
  const queryClient = useQueryClient();
  const [statusFilter, setStatusFilter] = useState('all');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const { data: alerts = [], isLoading } = useQuery<AlertNotification[]>({
    queryKey: ['alerts', statusFilter],
    queryFn: async () =>
      (await api.get<AlertNotification[]>('/alerts', { params: { status: statusFilter } })).data,
  });

  const { data: flagPayload } = useQuery<{ flags: AiChatFlag[] }>({
    queryKey: ['clinic-ai-flags'],
    queryFn: async () => (await api.get<{ flags: AiChatFlag[] }>('/ai-flags')).data,
  });

  const alertActionMutation = useMutation({
    mutationFn: async ({
      alertId,
      action,
    }: {
      alertId: number;
      action: 'acknowledge' | 'resolve';
    }) => {
      return (await api.patch<AlertNotification>(`/alerts/${alertId}`, { action })).data;
    },
    onSuccess: (updated) => {
      setErrorMsg(null);
      setSuccessMsg(`Alert #${updated.alert_id} marked as ${updated.review_status}.`);
      queryClient.invalidateQueries({ queryKey: ['alerts'] });
      queryClient.invalidateQueries({ queryKey: ['open-alerts-bell'] });
    },
    onError: (err) => {
      setErrorMsg(getApiErrorMessage(err, 'Failed to update alert status'));
    },
  });

  const reviewFlagMutation = useMutation({
    mutationFn: async ({
      flagId,
      decision,
    }: {
      flagId: number;
      decision: 'confirmed' | 'resolved';
    }) => {
      return (
        await api.patch(`/ai-flags/${flagId}/review`, {
          decision_status: decision,
          review_notes: `Reviewed in Clinic AI Alerts Center (${decision})`,
        })
      ).data;
    },
    onSuccess: () => {
      setErrorMsg(null);
      setSuccessMsg('Medical AI flag review recorded.');
      queryClient.invalidateQueries({ queryKey: ['clinic-ai-flags'] });
      queryClient.invalidateQueries({ queryKey: ['alerts'] });
      queryClient.invalidateQueries({ queryKey: ['open-alerts-bell'] });
    },
    onError: (err) => {
      setErrorMsg(getApiErrorMessage(err, 'Failed to review AI flag'));
    },
  });

  const medicalFlags = flagPayload?.flags ?? [];

  return (
    <div className="w-full max-w-6xl mx-auto px-[clamp(0.75rem,3vw,1.5rem)] py-[clamp(1rem,2.5vh,1.75rem)] space-y-5 overflow-x-hidden">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-[clamp(1.25rem,4vw,1.75rem)] font-bold text-slate-900 leading-tight">
            Urgent Alerts &amp; Clinical AI Triage Flags
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Critical and urgent alerts stay pinned at the top. Resolved alerts stay in history.
          </p>
        </div>

        <Select value={statusFilter} onValueChange={setStatusFilter}>
          <SelectTrigger className="w-44 h-9 text-xs bg-white">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Alerts (Priority)</SelectItem>
            <SelectItem value="open">Open Only</SelectItem>
            <SelectItem value="acknowledged">Acknowledged</SelectItem>
            <SelectItem value="resolved">Resolved History</SelectItem>
          </SelectContent>
        </Select>
      </div>

      {errorMsg && (
        <div className="p-3 bg-red-50 border border-red-200 rounded-xl text-xs text-red-700">
          {errorMsg}
        </div>
      )}
      {successMsg && (
        <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-xl text-xs text-emerald-800 flex items-center gap-2">
          <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
          <span>{successMsg}</span>
        </div>
      )}

      {/* Priority Urgent Alerts */}
      <section className="space-y-3">
        <h2 className="text-sm font-bold text-slate-800 flex items-center gap-2">
          <Bell className="h-4 w-4 text-emerald-600" />
          Clinic Alert Queue ({alerts.length})
        </h2>

        {isLoading ? (
          <div className="py-8 text-center text-xs text-slate-500">Loading urgent alerts...</div>
        ) : alerts.length === 0 ? (
          <Card className="p-8 text-center text-xs text-slate-500">
            No alerts match this filter.
          </Card>
        ) : (
          <div className="space-y-2.5">
            {alerts.map((alert) => {
              const isCritical = alert.severity === 'critical' || alert.severity === 'high';
              return (
                <Card
                  key={alert.alert_id}
                  className={cn(
                    'p-4 space-y-2.5 transition-shadow duration-200 hover:shadow-md',
                    isCritical && alert.review_status !== 'resolved'
                      ? 'border-red-200 border-l-4 border-l-red-600 bg-red-50/40'
                      : alert.review_status === 'resolved'
                      ? 'opacity-85 bg-slate-50/50'
                      : 'border-l-4 border-l-slate-300'
                  )}
                >
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div className="flex items-center gap-2 flex-wrap">
                      {isCritical && <AlertTriangle className="h-4 w-4 text-red-600 shrink-0" />}
                      <span
                        className={cn(
                          'text-[10px] font-bold uppercase px-2 py-0.5 rounded',
                          alert.severity === 'critical'
                            ? 'bg-red-600 text-white'
                            : alert.severity === 'high'
                            ? 'bg-amber-100 text-amber-800 border border-amber-300'
                            : 'bg-slate-100 text-slate-700 border border-slate-200'
                        )}
                      >
                        {alert.severity}
                      </span>
                      <Badge variant="outline" className="text-[10px]">
                        {ALERT_CATEGORY_LABELS[alert.category] ?? alert.category.replace(/_/g, ' ')}
                      </Badge>
                      <span className="text-xs font-bold text-slate-900">{alert.title}</span>
                    </div>
                    <span className="text-[11px] font-mono text-slate-500">
                      {format(new Date(alert.created_at), 'MMM d, yyyy h:mm a')} •{' '}
                      <strong className="uppercase">{alert.review_status}</strong>
                    </span>
                  </div>

                  <p className="text-xs text-slate-700">{alert.message}</p>

                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 pt-1 border-t border-slate-100">
                    <span>
                      {alert.pet_name ? `Pet: ${alert.pet_name} • ` : ''}
                      {alert.assigned_user_name ? `Assigned: ${alert.assigned_user_name} • ` : ''}
                      {alert.session_id
                        ? `Conv: ${alert.session_id.slice(0, 8)}…`
                        : alert.appt_id
                        ? `Appt #${alert.appt_id}`
                        : `Alert #${alert.alert_id}`}
                    </span>

                    <div className="flex flex-wrap items-center gap-2">
                      {alert.pet_id && (
                        <Link
                          href={`/records?petId=${alert.pet_id}&tab=weights`}
                          className="text-xs font-semibold text-emerald-700 hover:underline inline-flex items-center gap-1"
                        >
                          View Pet Ledger <ArrowRight className="h-3 w-3" />
                        </Link>
                      )}
                      {alert.review_status !== 'resolved' && (
                        <>
                          {alert.review_status === 'open' && (
                            <Button
                              size="sm"
                              variant="outline"
                              disabled={alertActionMutation.isPending}
                              onClick={() =>
                                alertActionMutation.mutate({
                                  alertId: alert.alert_id,
                                  action: 'acknowledge',
                                })
                              }
                            >
                              Acknowledge
                            </Button>
                          )}
                          <Button
                            size="sm"
                            disabled={alertActionMutation.isPending}
                            onClick={() =>
                              alertActionMutation.mutate({
                                alertId: alert.alert_id,
                                action: 'resolve',
                              })
                            }
                          >
                            Resolve Alert
                          </Button>
                        </>
                      )}
                    </div>
                  </div>
                </Card>
              );
            })}
          </div>
        )}
      </section>

      {/* Relevant Clinic Medical AI Flags */}
      <section className="space-y-3 pt-2">
        <h2 className="text-sm font-bold text-slate-800 flex items-center gap-2">
          <ShieldAlert className="h-4 w-4 text-amber-600" />
          Clinic Medical AI Flags ({medicalFlags.length})
        </h2>

        {medicalFlags.length === 0 ? (
          <Card className="p-6 text-center text-xs text-slate-500">
            No medical AI chat flags assigned to your clinic right now.
          </Card>
        ) : (
          <div className="space-y-2.5">
            {medicalFlags.map((f) => (
              <Card
                key={f.flag_id}
                className={cn(
                  'p-4 flex flex-col sm:flex-row justify-between gap-3 border-l-4 transition-shadow duration-200 hover:shadow-md',
                  f.severity === 'critical'
                    ? 'border-l-red-600'
                    : f.severity === 'high'
                    ? 'border-l-amber-500'
                    : 'border-l-sky-500'
                )}
              >
                <div className="space-y-1 text-xs">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span
                      className={cn(
                        'text-[10px] font-bold uppercase px-2 py-0.5 rounded',
                        f.severity === 'critical'
                          ? 'bg-red-600 text-white'
                          : f.severity === 'high'
                          ? 'bg-amber-100 text-amber-800 border border-amber-300'
                          : 'bg-slate-100 text-slate-700 border border-slate-200'
                      )}
                    >
                      {f.severity}
                    </span>
                    <span className="font-bold text-slate-900">
                      {FLAG_CATEGORY_LABELS[f.category] ?? f.category.replace(/_/g, ' ')}
                    </span>
                    {f.pet_name && (
                      <span className="text-emerald-700 font-semibold">• {f.pet_name}</span>
                    )}
                    <span className="text-[10px] font-mono text-slate-500">
                      ({Math.round(f.confidence_score * 100)}% conf • {f.review_status})
                    </span>
                  </div>
                  <p className="text-slate-700">{f.explanation}</p>
                  {f.pet_id && (
                    <Link
                      href={`/records?petId=${f.pet_id}&tab=weights`}
                      className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 hover:underline pt-0.5"
                    >
                      Open {f.pet_name || 'Patient'} Ledger <ArrowRight className="h-3 w-3" />
                    </Link>
                  )}
                </div>

                {f.review_status === 'pending' && (
                  <div className="flex items-center gap-2 shrink-0">
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() =>
                        reviewFlagMutation.mutate({ flagId: f.flag_id, decision: 'confirmed' })
                      }
                    >
                      Confirm
                    </Button>
                    <Button
                      size="sm"
                      onClick={() =>
                        reviewFlagMutation.mutate({ flagId: f.flag_id, decision: 'resolved' })
                      }
                    >
                      Resolve
                    </Button>
                  </div>
                )}
              </Card>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
