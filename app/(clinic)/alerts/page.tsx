'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { format } from 'date-fns';
import { api, getApiErrorMessage } from '@/lib/api';
import { aiFlagReviewSchema, extractZodFieldErrors } from '@/lib/validations';
import type { AiChatFlag, AiFlagCategory, AiFlagSeverity, AlertNotification } from '@/types';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { FieldError, FieldLabel, fieldErrorClass } from '@/components/ui/field-label';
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
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  Bell,
  CheckCircle2,
  Eye,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import { cn } from '@/lib/utils';

interface RevealedContextPayload {
  flag_id: number;
  session_id: string | null;
  category: AiFlagCategory;
  severity: AiFlagSeverity;
  audit_logged: true;
  turns: Array<{
    log_id: number;
    is_flagged_turn: boolean;
    redacted: boolean;
    user_prompt: string | null;
    ai_response: string | null;
    clinical_urgency: string;
    created_at: string;
  }>;
}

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

  // Audited context reveal dialog state
  const [contextTarget, setContextTarget] = useState<AiChatFlag | null>(null);
  const [revealReason, setRevealReason] = useState('');
  const [revealError, setRevealError] = useState<string | null>(null);
  const [revealing, setRevealing] = useState(false);
  const [revealedContext, setRevealedContext] = useState<RevealedContextPayload | null>(null);

  // Clinic AI flag human review modal state
  const [reviewTarget, setReviewTarget] = useState<AiChatFlag | null>(null);
  const [decisionStatus, setDecisionStatus] = useState<'confirmed' | 'dismissed' | 'resolved'>('resolved');
  const [reviewNotes, setReviewNotes] = useState('');
  const [reviewFieldErrors, setReviewFieldErrors] = useState<Record<string, string>>({});
  const [reviewServerError, setReviewServerError] = useState<string | null>(null);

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
      notes,
    }: {
      flagId: number;
      decision: 'confirmed' | 'dismissed' | 'resolved';
      notes?: string;
    }) => {
      return (
        await api.patch(`/ai-flags/${flagId}/review`, {
          decision_status: decision,
          review_notes:
            notes?.trim() || `Reviewed in Clinic AI Alerts Center (${decision})`,
        })
      ).data;
    },
    onSuccess: (_data, variables) => {
      setErrorMsg(null);
      setReviewServerError(null);
      setReviewFieldErrors({});
      setReviewTarget(null);
      setReviewNotes('');
      setSuccessMsg(`Medical AI flag #${variables.flagId} marked as ${variables.decision}.`);
      queryClient.invalidateQueries({ queryKey: ['clinic-ai-flags'] });
      queryClient.invalidateQueries({ queryKey: ['alerts'] });
      queryClient.invalidateQueries({ queryKey: ['open-alerts-bell'] });
    },
    onError: (err) => {
      const msg = getApiErrorMessage(err, 'Failed to review AI flag');
      setErrorMsg(msg);
      setReviewServerError(msg);
    },
  });

  const handleRevealContext = async () => {
    if (!contextTarget) return;
    setRevealError(null);
    if (!revealReason.trim()) {
      setRevealError('Audit justification reason is required to inspect patient chat context.');
      return;
    }
    setRevealing(true);
    try {
      const res = await api.get<RevealedContextPayload>(
        `/ai-flags/${contextTarget.flag_id}/context`,
        { params: { reason: revealReason.trim() } }
      );
      setRevealedContext(res.data);
      queryClient.invalidateQueries({ queryKey: ['audit-logs'] });
    } catch (err) {
      setRevealError(getApiErrorMessage(err, 'Unable to reveal flagged context'));
    } finally {
      setRevealing(false);
    }
  };

  const handleReviewModalSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!reviewTarget) return;
    setReviewFieldErrors({});
    setReviewServerError(null);
    const parsed = aiFlagReviewSchema.safeParse({
      decision_status: decisionStatus,
      review_notes: reviewNotes.trim() || undefined,
    });
    if (!parsed.success) {
      setReviewFieldErrors(extractZodFieldErrors(parsed.error));
      return;
    }
    reviewFlagMutation.mutate({
      flagId: reviewTarget.flag_id,
      decision: parsed.data.decision_status,
      notes: parsed.data.review_notes,
    });
  };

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

                <div className="flex flex-wrap items-center gap-2 shrink-0 self-start sm:self-center">
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      setContextTarget(f);
                      setRevealedContext(null);
                      setRevealError(null);
                      setRevealReason('');
                    }}
                  >
                    <Eye className="h-3.5 w-3.5" /> Inspect Context (Audited)
                  </Button>
                  {(f.review_status === 'pending' || f.review_status === 'confirmed') && (
                    <>
                      {f.review_status === 'pending' && (
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={reviewFlagMutation.isPending}
                          onClick={() =>
                            reviewFlagMutation.mutate({ flagId: f.flag_id, decision: 'confirmed' })
                          }
                        >
                          Confirm
                        </Button>
                      )}
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={reviewFlagMutation.isPending}
                        onClick={() => {
                          setReviewTarget(f);
                          setDecisionStatus('dismissed');
                          setReviewNotes('');
                          setReviewFieldErrors({});
                          setReviewServerError(null);
                        }}
                      >
                        Dismiss
                      </Button>
                      <Button
                        size="sm"
                        disabled={reviewFlagMutation.isPending}
                        onClick={() => {
                          setReviewTarget(f);
                          setDecisionStatus('resolved');
                          setReviewNotes('');
                          setReviewFieldErrors({});
                          setReviewServerError(null);
                        }}
                      >
                        <ShieldCheck className="h-3.5 w-3.5" /> Resolve
                      </Button>
                    </>
                  )}
                </div>
              </Card>
            ))}
          </div>
        )}
      </section>

      {/* Audited Context Reveal Modal */}
      <Dialog
        open={!!contextTarget}
        onOpenChange={(o) => {
          if (!o) {
            setContextTarget(null);
            setRevealedContext(null);
          }
        }}
      >
        <DialogContent className="w-[min(calc(100vw-2rem),38rem)] max-h-[85dvh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Audited Flagged Context — Flag #{contextTarget?.flag_id}</DialogTitle>
          </DialogHeader>

          <div className="space-y-3 text-xs">
            <div className="p-2.5 rounded-lg bg-amber-50 border border-amber-200 text-amber-900 text-[11px]">
              Inspecting medical flag chat context records a permanent{' '}
              <code>chat_context_access</code> entry in the audit log.
            </div>

            {revealError && (
              <div className="p-2.5 rounded-lg bg-red-50 border border-red-200 text-red-700 flex items-center gap-2">
                <AlertCircle className="h-4 w-4 shrink-0" />
                <span>{revealError}</span>
              </div>
            )}

            {!revealedContext ? (
              <div className="space-y-3">
                <div className="space-y-1">
                  <FieldLabel required htmlFor="clinic-reveal-reason">
                    Clinical Review Justification
                  </FieldLabel>
                  <Input
                    id="clinic-reveal-reason"
                    value={revealReason}
                    onChange={(e) => setRevealReason(e.target.value)}
                    placeholder="e.g. Triaging urgent symptom escalation for scheduled clinic patient"
                    className={fieldErrorClass(Boolean(revealError))}
                  />
                </div>
                <div className="flex justify-end gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setContextTarget(null)}
                  >
                    Cancel
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    disabled={revealing}
                    onClick={handleRevealContext}
                  >
                    {revealing ? 'Logging & Loading...' : 'Log Access & Reveal Context'}
                  </Button>
                </div>
              </div>
            ) : (
              <div className="space-y-2.5">
                <Badge variant="outline" className="bg-emerald-50 text-emerald-700 border-emerald-200">
                  Access Logged to Audit Trail
                </Badge>
                {revealedContext.turns.map((turn) => (
                  <div
                    key={turn.log_id}
                    className={cn(
                      'p-3 rounded-lg border space-y-1.5',
                      turn.is_flagged_turn
                        ? 'border-red-300 bg-red-50/40'
                        : 'border-slate-200 bg-slate-50'
                    )}
                  >
                    <div className="flex items-center justify-between text-[10px] font-mono text-slate-500">
                      <span>
                        Turn #{turn.log_id} {turn.is_flagged_turn ? '• FLAGGED MESSAGE' : ''}
                      </span>
                      <span>{turn.clinical_urgency}</span>
                    </div>
                    <p className="text-slate-800">
                      <strong>Owner:</strong> {turn.user_prompt || '[None]'}
                    </p>
                    <p className="text-slate-600">
                      <strong>AI Reply:</strong> {turn.ai_response || '[None]'}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </div>
        </DialogContent>
      </Dialog>

      {/* Clinic Human Review Decision Modal */}
      <Dialog open={!!reviewTarget} onOpenChange={(o) => !o && setReviewTarget(null)}>
        <DialogContent className="w-[min(calc(100vw-2rem),30rem)] max-h-[85dvh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Review Clinical AI Flag #{reviewTarget?.flag_id}</DialogTitle>
          </DialogHeader>

          {reviewServerError && (
            <div className="p-2.5 rounded-lg bg-red-50 border border-red-200 text-red-700 text-xs flex items-center gap-2">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{reviewServerError}</span>
            </div>
          )}

          <form onSubmit={handleReviewModalSubmit} noValidate className="space-y-3.5 text-xs">
            <div className="space-y-1">
              <FieldLabel required>Review Decision</FieldLabel>
              <Select
                value={decisionStatus}
                onValueChange={(v) =>
                  setDecisionStatus(v as 'confirmed' | 'dismissed' | 'resolved')
                }
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="confirmed">Confirmed (Valid Concern)</SelectItem>
                  <SelectItem value="resolved">Resolved (Clinical Action Taken)</SelectItem>
                  <SelectItem value="dismissed">Dismissed (False Positive)</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1">
              <FieldLabel
                required={decisionStatus === 'dismissed' || decisionStatus === 'resolved'}
                optional={decisionStatus === 'confirmed'}
                htmlFor="clinic-review-notes"
              >
                Clinical Review Notes
              </FieldLabel>
              <Textarea
                id="clinic-review-notes"
                rows={3}
                value={reviewNotes}
                onChange={(e) => setReviewNotes(e.target.value)}
                placeholder="Document clinic follow-up, call outcome, or false-positive rationale..."
                className={fieldErrorClass(Boolean(reviewFieldErrors.review_notes))}
              />
              <FieldError message={reviewFieldErrors.review_notes} />
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setReviewTarget(null)}
              >
                Cancel
              </Button>
              <Button type="submit" size="sm" disabled={reviewFlagMutation.isPending}>
                {reviewFlagMutation.isPending ? 'Saving...' : 'Submit Review'}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
