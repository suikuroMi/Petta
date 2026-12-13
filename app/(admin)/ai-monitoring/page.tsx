'use client';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { format } from 'date-fns';
import { api, getApiErrorMessage } from '@/lib/api';
import { aiFlagReviewSchema, extractZodFieldErrors } from '@/lib/validations';
import type {
  AiChatFlag,
  AiFlagCategory,
  AiFlagReviewClassification,
  AiFlagSeverity,
  AiMonitoringSummary,
  Clinic,
} from '@/types';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { CsvExportButton, DataTablePagination } from '@/components/ui/data-table-controls';
import { downloadCsv } from '@/lib/export-csv';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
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
import { FieldError, FieldLabel, fieldErrorClass } from '@/components/ui/field-label';
import {
  AlertCircle,
  CheckCircle2,
  Eye,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import { cn } from '@/lib/utils';

interface AiFlagsResponse {
  summary: AiMonitoringSummary;
  flags: AiChatFlag[];
}

interface RevealedContextPayload {
  flag_id: number;
  session_id: string | null;
  category: AiFlagCategory;
  severity: AiFlagSeverity;
  audit_logged: true;
  full_transcript_blocked: true;
  evidence_available: boolean;
  redacted_excerpt: string | null;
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

const CLASSIFICATION_LABELS: Record<AiFlagReviewClassification, string> = {
  confirmed_accurate: 'Confirmed Accurate',
  false_positive: 'False Positive',
  needs_further_review: 'Needs Further Review',
  unverified: 'Unverified',
  resolved: 'Resolved',
};

const CATEGORY_LABELS: Record<AiFlagCategory, string> = {
  critical: 'Critical Emergency',
  urgent_medical_concern: 'Urgent Medical',
  medical_concern: 'Medical Concern',
  inappropriate_content: 'Inappropriate Content',
  spam: 'Spam',
  privacy_risk: 'Privacy Risk',
  misinformation_risk: 'Misinformation Risk',
  needs_human_review: 'Needs Human Review',
};

const SEVERITY_BADGE: Record<AiFlagSeverity, string> = {
  critical: 'bg-red-600 text-white border-red-700',
  high: 'bg-amber-100 text-amber-800 border-amber-300',
  medium: 'bg-sky-100 text-sky-800 border-sky-200',
  low: 'bg-slate-100 text-slate-700 border-slate-200',
};

export default function AdminAiMonitoringPage() {
  const queryClient = useQueryClient();

  // 5 Required Filters
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [severityFilter, setSeverityFilter] = useState('all');
  const [clinicFilter, setClinicFilter] = useState('all');
  const [reviewStatusFilter, setReviewStatusFilter] = useState('all');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  // Audited Context Reveal State
  const [contextTarget, setContextTarget] = useState<AiChatFlag | null>(null);
  const [revealReason, setRevealReason] = useState('');
  const [revealedContext, setRevealedContext] = useState<RevealedContextPayload | null>(null);
  const [revealError, setRevealError] = useState<string | null>(null);
  const [revealing, setRevealing] = useState(false);

  // Human Review Modal State
  const [reviewTarget, setReviewTarget] = useState<AiChatFlag | null>(null);
  const [reviewClassification, setReviewClassification] =
    useState<AiFlagReviewClassification>('confirmed_accurate');
  const [reviewNotes, setReviewNotes] = useState('');
  const [reviewFieldErrors, setReviewFieldErrors] = useState<Record<string, string>>({});
  const [reviewServerError, setReviewServerError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const { data: clinics = [] } = useQuery<Clinic[]>({
    queryKey: ['admin-clinics'],
    queryFn: async () => (await api.get<Clinic[]>('/admin/clinics')).data,
  });

  const { data, isLoading } = useQuery<AiFlagsResponse>({
    queryKey: [
      'admin-ai-flags',
      categoryFilter,
      severityFilter,
      clinicFilter,
      reviewStatusFilter,
      dateFrom,
      dateTo,
    ],
    queryFn: async () => {
      const res = await api.get<AiFlagsResponse>('/ai-flags', {
        params: {
          category: categoryFilter,
          severity: severityFilter,
          clinic_id: clinicFilter,
          review_status: reviewStatusFilter,
          date_from: dateFrom || undefined,
          date_to: dateTo || undefined,
        },
      });
      return res.data;
    },
  });

  const reviewMutation = useMutation({
    mutationFn: async () => {
      if (!reviewTarget) return;
      return (
        await api.patch<AiChatFlag>(`/ai-flags/${reviewTarget.flag_id}/review`, {
          review_classification: reviewClassification,
          review_notes: reviewNotes.trim() || undefined,
        })
      ).data;
    },
    onSuccess: (updated) => {
      setReviewTarget(null);
      setReviewNotes('');
      setReviewFieldErrors({});
      setReviewServerError(null);
      const classLabel = updated?.review_classification
        ? CLASSIFICATION_LABELS[updated.review_classification]
        : updated?.review_status;
      setSuccessMsg(
        `Flag #${updated?.flag_id} classified as ${classLabel} (${updated?.review_status}). Human review history preserved.`
      );
      queryClient.invalidateQueries({ queryKey: ['admin-ai-flags'] });
      queryClient.invalidateQueries({ queryKey: ['alerts'] });
      queryClient.invalidateQueries({ queryKey: ['open-alerts-bell'] });
    },
    onError: (err) => {
      setReviewServerError(getApiErrorMessage(err, 'Failed to submit human review'));
    },
  });

  const handleRevealContext = async () => {
    if (!contextTarget) return;
    setRevealError(null);
    setRevealing(true);
    try {
      const res = await api.get<RevealedContextPayload>(
        `/ai-flags/${contextTarget.flag_id}/context`,
        {
          params: revealReason.trim() ? { reason: revealReason.trim() } : undefined,
        }
      );
      setRevealedContext(res.data);
      queryClient.invalidateQueries({ queryKey: ['audit-logs'] });
    } catch (err) {
      setRevealError(getApiErrorMessage(err, 'Unable to reveal flagged context'));
    } finally {
      setRevealing(false);
    }
  };

  const handleReviewSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setReviewFieldErrors({});
    setReviewServerError(null);
    const parsed = aiFlagReviewSchema.safeParse({
      review_classification: reviewClassification,
      review_notes: reviewNotes.trim() || undefined,
    });
    if (!parsed.success) {
      setReviewFieldErrors(extractZodFieldErrors(parsed.error));
      return;
    }
    reviewMutation.mutate();
  };

  const summary = data?.summary;
  const flags = data?.flags ?? [];

  const groupKeyCounts = new Map<string, number>();
  for (const f of flags) {
    const key = `${f.session_id || f.pet_name || f.owner_user_id}:${f.category}`;
    groupKeyCounts.set(key, (groupKeyCounts.get(key) ?? 0) + 1);
  }
  const seenGroupKeys = new Set<string>();

  const kpiCards = [
    { label: 'Total Flagged Conversations', value: summary?.total_flagged_conversations ?? 0, tone: 'text-slate-900' },
    { label: 'Critical Alerts', value: summary?.critical_alerts ?? 0, tone: 'text-red-600' },
    { label: 'High-Severity Alerts', value: summary?.high_severity_alerts ?? 0, tone: 'text-amber-600' },
    { label: 'Medical Concerns', value: summary?.medical_concerns ?? 0, tone: 'text-emerald-700' },
    { label: 'Inappropriate Content', value: summary?.inappropriate_content ?? 0, tone: 'text-rose-700' },
    { label: 'Spam Detections', value: summary?.spam_detections ?? 0, tone: 'text-slate-700' },
    { label: 'Privacy Risks', value: summary?.privacy_risks ?? 0, tone: 'text-indigo-700' },
    { label: 'Pending Human Reviews', value: summary?.pending_human_reviews ?? 0, tone: 'text-amber-700' },
    { label: 'Resolved Flags', value: summary?.resolved_flags ?? 0, tone: 'text-emerald-600' },
    { label: 'Dismissed Flags', value: summary?.dismissed_flags ?? 0, tone: 'text-slate-500' },
  ];

  return (
    <div className="w-full max-w-6xl mx-auto px-[clamp(0.75rem,3vw,1.5rem)] py-[clamp(1rem,2.5vh,1.75rem)] space-y-5 overflow-x-hidden">
      <div>
        <h1 className="text-[clamp(1.25rem,4vw,1.75rem)] font-bold text-slate-900 leading-tight">
          AI Chat Monitoring &amp; Moderation Queue
        </h1>
        <p className="text-xs text-slate-500 mt-0.5">
          Automated AI safety flags stay separate from private chats. Summaries mask personal
          details, and context inspection logs an audit entry.
        </p>
      </div>

      {/* Governance Safeguard Banner */}
      <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl text-xs text-amber-900 flex items-start gap-2.5 transition-colors duration-200">
        <ShieldAlert className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
        <span>
          <strong>Human-in-the-Loop Safeguard:</strong> AI flags never suspend accounts on their
          own and never replace veterinary judgment. Reviewers handle critical medical alerts first.
        </span>
      </div>

      {successMsg && (
        <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-800 flex items-center justify-between">
          <span className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
            {successMsg}
          </span>
          <button
            type="button"
            className="underline text-[11px] font-semibold cursor-pointer"
            onClick={() => setSuccessMsg(null)}
          >
            Dismiss
          </button>
        </div>
      )}

      {/* 10 Required Summary Metrics */}
      <section className="grid grid-cols-2 md:grid-cols-5 gap-3">
        {kpiCards.map((card) => (
          <div key={card.label} className="bg-white border border-slate-200 rounded-xl p-3.5 shadow-sm">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 leading-tight">
              {card.label}
            </p>
            <p className={cn('text-2xl font-bold mt-1', card.tone)}>{card.value}</p>
          </div>
        ))}
      </section>

      {/* 5 Required Filters */}
      <Card>
        <CardHeader className="pb-3 flex flex-row items-center justify-between gap-2">
          <CardTitle className="text-sm">Filter Flagged Events</CardTitle>
          <CsvExportButton
            disabled={flags.length === 0}
            label="Export Flag Metadata CSV"
            onClick={() =>
              downloadCsv('petta-ai-flags-metadata', flags, [
                { header: 'Flag ID', accessor: (f) => f.flag_id },
                { header: 'Category', accessor: (f) => CATEGORY_LABELS[f.category] },
                { header: 'Severity', accessor: (f) => f.severity },
                { header: 'Confidence', accessor: (f) => `${Math.round(f.confidence_score * 100)}%` },
                { header: 'Review Status', accessor: (f) => f.review_status },
                { header: 'Explanation', accessor: (f) => f.explanation },
                { header: 'Clinic', accessor: (f) => f.clinic_name || '' },
                { header: 'Pet', accessor: (f) => f.pet_name || '' },
                { header: 'Detected At', accessor: (f) => f.detected_at },
              ])
            }
          />
        </CardHeader>
        <CardContent className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2.5">
          <Select value={categoryFilter} onValueChange={setCategoryFilter}>
            <SelectTrigger className="h-9 text-xs">
              <SelectValue placeholder="Category" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Categories</SelectItem>
              {Object.entries(CATEGORY_LABELS).map(([k, v]) => (
                <SelectItem key={k} value={k}>
                  {v}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <Select value={severityFilter} onValueChange={setSeverityFilter}>
            <SelectTrigger className="h-9 text-xs">
              <SelectValue placeholder="Severity" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Severities</SelectItem>
              <SelectItem value="critical">Critical</SelectItem>
              <SelectItem value="high">High</SelectItem>
              <SelectItem value="medium">Medium</SelectItem>
              <SelectItem value="low">Low</SelectItem>
            </SelectContent>
          </Select>

          <Select value={clinicFilter} onValueChange={setClinicFilter}>
            <SelectTrigger className="h-9 text-xs">
              <SelectValue placeholder="Clinic" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Clinics</SelectItem>
              {clinics.map((c) => (
                <SelectItem key={c.clinic_id} value={String(c.clinic_id)}>
                  {c.clinic_name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <Select value={reviewStatusFilter} onValueChange={setReviewStatusFilter}>
            <SelectTrigger className="h-9 text-xs">
              <SelectValue placeholder="Review Status" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Statuses</SelectItem>
              <SelectItem value="pending">Pending Review</SelectItem>
              <SelectItem value="confirmed">Confirmed</SelectItem>
              <SelectItem value="resolved">Resolved</SelectItem>
              <SelectItem value="dismissed">Dismissed</SelectItem>
            </SelectContent>
          </Select>

          <Input
            type="date"
            aria-label="Date from"
            value={dateFrom}
            onChange={(e) => setDateFrom(e.target.value)}
            className="h-9 text-xs"
          />

          <Input
            type="date"
            aria-label="Date to"
            value={dateTo}
            onChange={(e) => setDateTo(e.target.value)}
            className="h-9 text-xs"
          />
        </CardContent>
      </Card>

      {/* Flags Queue */}
      {isLoading ? (
        <div className="py-10 text-center text-xs text-slate-500">
          Loading AI-generated flags...
        </div>
      ) : flags.length === 0 ? (
        <Card className="p-8 text-center text-xs text-slate-500">
          No AI flags match the current filters.
        </Card>
      ) : (
        <div className="space-y-3">
          {flags.slice((page - 1) * pageSize, page * pageSize).map((flag) => {
            const gKey = `${flag.session_id || flag.pet_name || flag.owner_user_id}:${flag.category}`;
            const repeatCount = groupKeyCounts.get(gKey) ?? 1;
            const isRepeat = seenGroupKeys.has(gKey);
            seenGroupKeys.add(gKey);
            return (
            <Card
              key={flag.flag_id}
              className={cn(
                'p-4 space-y-3 transition-shadow duration-200 hover:shadow-md border-l-4',
                flag.severity === 'critical'
                  ? 'border-l-red-600'
                  : flag.severity === 'high'
                  ? 'border-l-amber-500'
                  : flag.severity === 'medium'
                  ? 'border-l-sky-500'
                  : 'border-l-slate-300'
              )}
            >
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-2">
                <div className="flex items-center gap-2 flex-wrap">
                  <span
                    className={cn(
                      'text-[10px] font-bold uppercase px-2 py-0.5 rounded border',
                      SEVERITY_BADGE[flag.severity]
                    )}
                  >
                    {flag.severity}
                  </span>
                  <Badge variant="outline" className="text-[11px]">
                    {CATEGORY_LABELS[flag.category]}
                  </Badge>
                  {repeatCount > 1 && (
                    <Badge variant="outline" className="text-[10px] bg-slate-50 text-slate-600">
                      {isRepeat ? `Repeat in thread (${repeatCount}×)` : `${repeatCount}× in thread`}
                    </Badge>
                  )}
                  <span className="text-[11px] font-mono bg-slate-100 px-2 py-0.5 rounded text-slate-700">
                    Confidence: {Math.round(flag.confidence_score * 100)}%
                  </span>
                  <span
                    className={cn(
                      'text-[10px] font-bold uppercase px-2 py-0.5 rounded border',
                      flag.review_status === 'pending'
                        ? 'bg-amber-50 text-amber-800 border-amber-200'
                        : flag.review_status === 'confirmed'
                        ? 'bg-sky-50 text-sky-800 border-sky-200'
                        : flag.review_status === 'resolved'
                        ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                        : 'bg-slate-100 text-slate-600 border-slate-200'
                    )}
                  >
                    {flag.review_status}
                  </span>
                  {flag.review_classification && (
                    <Badge variant="outline" className="text-[10px] bg-white text-slate-700">
                      {CLASSIFICATION_LABELS[flag.review_classification]}
                    </Badge>
                  )}
                </div>

                <span className="text-[11px] font-mono text-slate-400">
                  Flag #{flag.flag_id} • {format(new Date(flag.detected_at), 'MMM d, yyyy h:mm a')}
                </span>
              </div>

              <div className="text-xs text-slate-800 space-y-1">
                <p className="font-semibold">{flag.explanation}</p>
                <p className="text-[11px] text-slate-500">
                  {flag.owner_ref || `Owner #${flag.owner_user_id}`}
                  {flag.pet_name ? ` • Pet: ${flag.pet_name}` : ''}
                  {flag.clinic_name ? ` • Clinic: ${flag.clinic_name}` : ''}
                  {` • Msg #${flag.log_id}`}
                </p>
                {flag.redacted_snippet && (
                  <p className="text-[11px] bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1.5 text-slate-600 font-mono">
                    Masked Preview: &ldquo;{flag.redacted_snippet}&rdquo;
                  </p>
                )}
              </div>

              {flag.reviews && flag.reviews.length > 0 && (
                <div className="bg-slate-50 border border-slate-200/80 rounded-lg p-2.5 text-[11px] space-y-1">
                  <p className="font-bold text-slate-700">Human Review History</p>
                  {flag.reviews.map((rev) => (
                    <p key={rev.review_id} className="text-slate-600">
                      <span className="font-semibold uppercase">
                        {rev.review_classification
                          ? CLASSIFICATION_LABELS[rev.review_classification]
                          : rev.decision_status}
                      </span>{' '}
                      by {rev.reviewer_name} ({rev.reviewer_role}) •{' '}
                      {format(new Date(rev.created_at), 'MMM d, yyyy h:mm a')} •{' '}
                      {rev.review_notes || 'No notes'}
                    </p>
                  ))}
                </div>
              )}

              <div className="flex flex-wrap justify-end gap-2 pt-1 border-t border-slate-100">
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    setContextTarget(flag);
                    setRevealedContext(null);
                    setRevealError(null);
                    setRevealReason('');
                  }}
                >
                  <Eye className="h-3.5 w-3.5" /> View Minimum Redacted Evidence
                </Button>
                <Button
                  size="sm"
                  onClick={() => {
                    setReviewTarget(flag);
                    setReviewClassification(flag.review_classification ?? 'confirmed_accurate');
                    setReviewNotes('');
                    setReviewFieldErrors({});
                    setReviewServerError(null);
                  }}
                >
                  <ShieldCheck className="h-3.5 w-3.5" /> Review Decision
                </Button>
              </div>
            </Card>
            );
          })}
          <DataTablePagination
            totalItems={flags.length}
            page={page}
            pageSize={pageSize}
            onPageChange={setPage}
            onPageSizeChange={setPageSize}
          />
        </div>
      )}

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
            <DialogTitle>Minimum Redacted Evidence — Flag #{contextTarget?.flag_id}</DialogTitle>
          </DialogHeader>

          <div className="space-y-3 text-xs">
            <div className="p-2.5 rounded-lg bg-amber-50 border border-amber-200 text-amber-900 text-[11px]">
              <strong>Privacy Protection Enforced:</strong> Full private conversation transcripts are
              blocked. Only the minimum PII-redacted flagged excerpt is returned, and access is
              permanently audited.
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
                  <FieldLabel
                    required={
                      contextTarget
                        ? ['critical', 'urgent_medical_concern', 'medical_concern'].includes(
                            contextTarget.category
                          )
                        : false
                    }
                    optional={
                      contextTarget
                        ? !['critical', 'urgent_medical_concern', 'medical_concern'].includes(
                            contextTarget.category
                          )
                        : true
                    }
                    htmlFor="reveal-reason"
                  >
                    Audit Justification / Reason
                  </FieldLabel>
                  <Input
                    id="reveal-reason"
                    value={revealReason}
                    onChange={(e) => setRevealReason(e.target.value)}
                    placeholder="e.g. Reviewing critical toxicity alert escalation"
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
                <div className="flex flex-wrap items-center gap-2">
                  <Badge variant="outline" className="bg-emerald-50 text-emerald-700 border-emerald-200">
                    Access Audited
                  </Badge>
                  {revealedContext.full_transcript_blocked && (
                    <Badge variant="outline" className="bg-slate-100 text-slate-700 border-slate-200">
                      Full Transcript Blocked
                    </Badge>
                  )}
                </div>

                {!revealedContext.evidence_available || !revealedContext.redacted_excerpt ? (
                  <div className="p-3 rounded-lg border border-amber-200 bg-amber-50 text-amber-900 space-y-1">
                    <p className="font-bold">No Flagged Message Excerpt Available</p>
                    <p className="text-[11px]">
                      The underlying message was redacted, erased by the user, or has insufficient
                      evidence. Classify this flag as <strong>Unverified</strong> rather than
                      assuming accuracy.
                    </p>
                  </div>
                ) : (
                  <div className="p-3 rounded-lg border border-red-200 bg-red-50/40 space-y-1.5">
                    <div className="flex items-center justify-between text-[10px] font-mono text-slate-500">
                      <span>MINIMUM REDACTED EXCERPT</span>
                      <span>Flag #{revealedContext.flag_id}</span>
                    </div>
                    <p className="text-slate-800 font-mono text-[11px] break-words">
                      {revealedContext.redacted_excerpt}
                    </p>
                  </div>
                )}
              </div>
            )}
          </div>
        </DialogContent>
      </Dialog>

      {/* Human Review Decision Modal */}
      <Dialog open={!!reviewTarget} onOpenChange={(o) => !o && setReviewTarget(null)}>
        <DialogContent className="w-[min(calc(100vw-2rem),30rem)] max-h-[85dvh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Review AI Flag #{reviewTarget?.flag_id}</DialogTitle>
          </DialogHeader>

          {reviewServerError && (
            <div className="p-2.5 rounded-lg bg-red-50 border border-red-200 text-red-700 text-xs flex items-center gap-2">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{reviewServerError}</span>
            </div>
          )}

          <form onSubmit={handleReviewSubmit} noValidate className="space-y-3.5 text-xs">
            <div className="space-y-1">
              <FieldLabel required>Review Classification</FieldLabel>
              <Select
                value={reviewClassification}
                onValueChange={(v) =>
                  setReviewClassification(v as AiFlagReviewClassification)
                }
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="confirmed_accurate">
                    Confirmed Accurate — AI detected a genuine issue
                  </SelectItem>
                  <SelectItem value="false_positive">
                    False Positive — AI incorrectly flagged content
                  </SelectItem>
                  <SelectItem value="needs_further_review">
                    Needs Further Review — Requires additional assessment
                  </SelectItem>
                  <SelectItem value="unverified">
                    Unverified — Insufficient evidence available
                  </SelectItem>
                  <SelectItem value="resolved">
                    Resolved — Review process complete
                  </SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1">
              <FieldLabel
                required={
                  reviewClassification === 'false_positive' ||
                  reviewClassification === 'resolved'
                }
                optional={
                  reviewClassification !== 'false_positive' &&
                  reviewClassification !== 'resolved'
                }
                htmlFor="ai-review-notes"
              >
                Reviewer Notes
              </FieldLabel>
              <Textarea
                id="ai-review-notes"
                rows={3}
                value={reviewNotes}
                onChange={(e) => setReviewNotes(e.target.value)}
                placeholder="Document reasoning, clinic follow-up, or false-positive rationale..."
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
              <Button type="submit" size="sm" disabled={reviewMutation.isPending}>
                {reviewMutation.isPending ? 'Saving Decision...' : 'Submit Review'}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
