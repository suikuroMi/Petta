'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useMutation, useQuery } from '@tanstack/react-query';
import { api, getApiErrorMessage } from '@/lib/api';
import type {
  Appointment,
  AssistantBookingDraft,
  AssistantSessionLogEntry,
  AssistantSessionRecord,
  Clinic,
  DisambiguationPetOption,
  GovernorDecision,
  PatientClinicalSnapshot,
  Pet,
} from '@/types';
import { AssistantBookingCard } from '@/components/assistant-booking-card';
import { ClinicalContextInspector } from '@/components/clinical-context-inspector';
import { ForwardChatModal } from '@/components/forward-chat-modal';
import { GovernorDecisionCard } from '@/components/governor-decision-card';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { useToast } from '@/components/ui/toast-provider';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import {
  AlertTriangle,
  Bot,
  Check,
  Forward,
  History,
  Lock,
  PawPrint,
  RotateCcw,
  Send,
  ShieldAlert,
  Sparkles,
  Trash2,
} from 'lucide-react';

interface ChatMessage {
  id: string;
  sender: 'user' | 'assistant';
  text: string;
  urgent?: boolean;
  source?: string;
  bookingDraft?: AssistantBookingDraft | null;
  governorDecision?: GovernorDecision | null;
  disambiguationPets?: DisambiguationPetOption[];
}

const SESSION_STORAGE_KEY = 'petta_assistant_session_id';
const MANUAL_NEW_SESSION_FLAG = 'petta_assistant_manual_new';

const INTRO_MESSAGE: ChatMessage = {
  id: 'intro',
  sender: 'assistant',
  text: 'Kumusta! I am the Petta AI Care Assistant (powered by fine-tuned Qwen2.5-3B + Petta safety guardrails). Ask me pet wellness, nutrition, or hygiene questions in English, Taglish, or Filipino dialects.',
};

const SAMPLE_PROMPTS = [
  'Milo has been coughing for the last 2 days, especially at night, and he seems lethargic. Can we book a visit at Healthy Paws for tomorrow morning?',
  'Just book an annual booster at Healthy Paws for tomorrow morning.',
  'Pwede ba magbigay ng kanin at manok sa aso kong may konting diarrhea?',
  'Nangingisay yung aso ko tapos nakakain ng dark chocolate!',
];

export default function CareAssistantPage() {
  const { data: pets = [] } = useQuery<Pet[]>({
    queryKey: ['my-pets'],
    queryFn: async () => (await api.get<Pet[]>('/pets')).data,
  });

  const { data: clinics = [] } = useQuery<Clinic[]>({
    queryKey: ['clinics'],
    queryFn: async () => (await api.get<Clinic[]>('/clinics')).data,
  });

  const [selectedPetIdsState, setSelectedPetIdsState] = useState<number[] | null>(null);
  const [input, setInput] = useState('');
  const [activeSession, setActiveSession] = useState<AssistantSessionRecord | null>(null);
  const [sessionNotice, setSessionNotice] = useState<string | null>(null);
  const [forwardOpen, setForwardOpen] = useState(false);
  const [confirmRedactOpen, setConfirmRedactOpen] = useState(false);
  const { toast } = useToast();
  const [forwardPreview, setForwardPreview] = useState<{
    summary_text: string;
    upcoming_appointments: Appointment[];
  } | null>(null);
  const [switchingSession, setSwitchingSession] = useState(false);
  const msgSeqRef = useRef(0);
  const chatScrollRef = useRef<HTMLDivElement>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([INTRO_MESSAGE]);

  const selectedPetIds: number[] =
    selectedPetIdsState && selectedPetIdsState.length > 0
      ? selectedPetIdsState
      : pets[0]
      ? [pets[0].pet_id]
      : [];

  const selectedPets = pets.filter((p) => selectedPetIds.includes(p.pet_id));
  const activePet = selectedPets[0] || pets[0] || null;

  const { data: clinicalSnapshot, isLoading: isSnapshotLoading } =
    useQuery<PatientClinicalSnapshot>({
      queryKey: ['clinical-snapshot', activePet?.pet_id],
      queryFn: async () =>
        (
          await api.get<PatientClinicalSnapshot>(
            `/pets/${activePet!.pet_id}/clinical-snapshot`
          )
        ).data,
      enabled: Boolean(activePet?.pet_id),
    });

  const persistSessionId = (id: string | null) => {
    if (typeof window === 'undefined') return;
    if (id) {
      window.localStorage.setItem(SESSION_STORAGE_KEY, id);
      window.sessionStorage.setItem(SESSION_STORAGE_KEY, id);
      window.sessionStorage.removeItem(MANUAL_NEW_SESSION_FLAG);
    } else {
      window.localStorage.removeItem(SESSION_STORAGE_KEY);
      window.sessionStorage.removeItem(SESSION_STORAGE_KEY);
    }
  };

  const resetSessionLocal = (notice?: string) => {
    persistSessionId(null);
    if (typeof window !== 'undefined') {
      window.sessionStorage.setItem(MANUAL_NEW_SESSION_FLAG, '1');
    }
    setActiveSession(null);
    setMessages([INTRO_MESSAGE]);
    setSessionNotice(notice ?? null);
  };

  const applyRestoredSession = (
    session: AssistantSessionRecord,
    logs: AssistantSessionLogEntry[]
  ) => {
    setActiveSession(session);
    persistSessionId(session.sessionId);
    if (
      session.collectedEntities.selectedPetIds &&
      session.collectedEntities.selectedPetIds.length > 0
    ) {
      setSelectedPetIdsState(session.collectedEntities.selectedPetIds);
    } else if (session.petId) {
      setSelectedPetIdsState([session.petId]);
    }
    const restored: ChatMessage[] = [INTRO_MESSAGE];
    for (const log of logs) {
      if (log.userPrompt) {
        msgSeqRef.current += 1;
        restored.push({
          id: `u-restored-${log.logId}`,
          sender: 'user',
          text: log.userPrompt,
        });
      }
      if (log.aiResponse) {
        msgSeqRef.current += 1;
        restored.push({
          id: `a-restored-${log.logId}`,
          sender: 'assistant',
          text: log.aiResponse,
          urgent: log.flaggedUrgent,
        });
      }
    }
    if (
      session.collectedEntities.lastBookingDraft &&
      restored.length > 1 &&
      restored[restored.length - 1].sender === 'assistant'
    ) {
      restored[restored.length - 1].bookingDraft =
        session.collectedEntities.lastBookingDraft;
    }
    setMessages(restored);
  };

  // Restore persistent assistant session & conversation turns across navigation / reloads
  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (window.sessionStorage.getItem(MANUAL_NEW_SESSION_FLAG) === '1') {
      return;
    }

    const savedId =
      window.localStorage.getItem(SESSION_STORAGE_KEY) ||
      window.sessionStorage.getItem(SESSION_STORAGE_KEY);

    let cancelled = false;
    void (async () => {
      try {
        let targetId = savedId;
        if (targetId) {
          try {
            const res = await api.get<{
              session: AssistantSessionRecord;
              logs: AssistantSessionLogEntry[];
            }>(`/assistant/sessions/${targetId}`);
            if (cancelled) return;
            if (res.data.session.stage !== 'CANCELLED' && res.data.session.stage !== 'EXPIRED') {
              applyRestoredSession(res.data.session, res.data.logs);
              return;
            }
          } catch {
            persistSessionId(null);
            targetId = null;
          }
        }

        if (!targetId) {
          const listRes = await api.get<{ sessions: AssistantSessionRecord[] }>('/assistant/sessions');
          if (cancelled) return;
          const active = (listRes.data.sessions || []).find(
            (s) => s.stage !== 'CANCELLED' && s.stage !== 'EXPIRED'
          );
          if (!active) return;

          const detailRes = await api.get<{
            session: AssistantSessionRecord;
            logs: AssistantSessionLogEntry[];
          }>(`/assistant/sessions/${active.sessionId}`);
          if (cancelled) return;
          applyRestoredSession(detailRes.data.session, detailRes.data.logs);
        }
      } catch {
        // Ignore transient restore errors
      }
    })();

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handlePetSelectionChange = async (nextPetIds: number[]) => {
    if (nextPetIds.length === 0 || chatMutation.isPending || switchingSession) return;
    const deduplicated = Array.from(new Set(nextPetIds));
    setSelectedPetIdsState(deduplicated);

    const namesLabel = pets
      .filter((p) => deduplicated.includes(p.pet_id))
      .map((p) => p.name)
      .join(', ');

    if (!activeSession) {
      setSessionNotice(`Selected ${namesLabel} for your conversation context.`);
      return;
    }

    setSwitchingSession(true);
    try {
      const res = await api.patch<{ session: AssistantSessionRecord }>(
        `/assistant/sessions/${activeSession.sessionId}`,
        {
          action: 'UPDATE_PET_CONTEXT',
          state_version: activeSession.stateVersion,
          pet_ids: deduplicated,
        }
      );
      if (res.data?.session) {
        setActiveSession(res.data.session);
      }
      setSessionNotice(`Updated pet context to ${namesLabel}. Conversation history kept intact.`);
    } catch {
      setSessionNotice(`Updated pet context to ${namesLabel} for your next message.`);
    } finally {
      setSwitchingSession(false);
    }
  };

  const togglePetInSelection = (petId: number) => {
    const exists = selectedPetIds.includes(petId);
    if (exists && selectedPetIds.length === 1) return;
    const next = exists
      ? selectedPetIds.filter((id) => id !== petId)
      : [...selectedPetIds, petId];
    void handlePetSelectionChange(next);
  };

  const chatMutation = useMutation({
    mutationFn: async (params: { query: string; overridePetId?: number | null }) => {
      const history = messages
        .filter((m) => m.id !== 'intro')
        .slice(-6)
        .map((m) => ({
          role: m.sender === 'user' ? ('user' as const) : ('assistant' as const),
          content: m.text,
        }));

      const res = await api.post<{
        reply: string;
        urgent: boolean;
        source: string;
        booking_draft?: AssistantBookingDraft | null;
        governor_decision?: GovernorDecision | null;
        disambiguation_pets?: DisambiguationPetOption[];
        session?: AssistantSessionRecord;
      }>('/assistant', {
        pet_id:
          params.overridePetId !== undefined
            ? params.overridePetId
            : activeSession?.stage === 'CONTEXT_VALIDATION' &&
              activeSession?.collectedEntities.pendingBookingMessage
            ? null
            : activePet?.pet_id,
        pet_ids:
          params.overridePetId !== undefined
            ? params.overridePetId
              ? [params.overridePetId]
              : []
            : activeSession?.stage === 'CONTEXT_VALIDATION' &&
              activeSession?.collectedEntities.pendingBookingMessage
            ? []
            : selectedPetIds,
        message: params.query,
        history,
        session_id: activeSession?.sessionId ?? undefined,
        state_version: activeSession?.stateVersion ?? undefined,
      });
      return res.data;
    },
    onSuccess: (data) => {
      setSessionNotice(null);
      if (data.session) {
        setActiveSession(data.session);
        persistSessionId(data.session.sessionId);
        if (
          data.session.collectedEntities.selectedPetIds &&
          data.session.collectedEntities.selectedPetIds.length > 0
        ) {
          setSelectedPetIdsState(data.session.collectedEntities.selectedPetIds);
        } else if (data.session.petId) {
          setSelectedPetIdsState([data.session.petId]);
        }
      }
      msgSeqRef.current += 1;
      setMessages((prev) => [
        ...prev,
        {
          id: `a-${msgSeqRef.current}`,
          sender: 'assistant',
          text: data.reply,
          urgent: data.urgent,
          source: data.source,
          bookingDraft: data.booking_draft ?? null,
          governorDecision: data.governor_decision ?? null,
          disambiguationPets: data.disambiguation_pets,
        },
      ]);
    },
    onError: (err) => {
      const msg = getApiErrorMessage(
        err,
        'Could not reach the Petta AI assistant right now. Please try again in a moment.'
      );
      msgSeqRef.current += 1;
      setMessages((prev) => [
        ...prev,
        {
          id: `a-${msgSeqRef.current}`,
          sender: 'assistant',
          text: msg,
        },
      ]);
    },
  });

  useEffect(() => {
    const el = chatScrollRef.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
    }
  }, [messages, chatMutation.isPending]);

  const resumeDraftMutation = useMutation({
    mutationFn: async () => {
      if (!activeSession) throw new Error('No active session');
      const res = await api.patch<{ session: AssistantSessionRecord }>(
        `/assistant/sessions/${activeSession.sessionId}`,
        {
          action: 'RESUME_SUSPENDED_DRAFT',
          state_version: activeSession.stateVersion,
        }
      );
      return res.data.session;
    },
    onSuccess: (updated) => {
      setActiveSession(updated);
      setSessionNotice('Resumed your suspended routine booking draft.');
      const resumedDraft = updated.collectedEntities.lastBookingDraft ?? null;
      if (resumedDraft) {
        msgSeqRef.current += 1;
        setMessages((prev) => [
          ...prev,
          {
            id: `a-resumed-${msgSeqRef.current}`,
            sender: 'assistant',
            text: `Resumed your suspended routine appointment draft for ${resumedDraft.pet_name} at ${resumedDraft.clinic_name}.`,
            urgent: false,
            bookingDraft: resumedDraft,
          },
        ]);
      }
    },
    onError: (err) => {
      setSessionNotice(getApiErrorMessage(err, 'Could not resume suspended draft.'));
    },
  });

  const redactSessionMutation = useMutation({
    mutationFn: async () => {
      if (!activeSession) return null;
      const res = await api.delete<{
        redacted: boolean;
        redacted_log_count: number;
      }>(`/assistant/sessions/${activeSession.sessionId}`);
      return res.data;
    },
    onSuccess: (data) => {
      const count = data?.redacted_log_count ?? 0;
      setConfirmRedactOpen(false);
      toast({
        variant: 'info',
        title: 'Chat transcripts erased',
        description: `${count} turn(s) redacted from your session history.`,
      });
      resetSessionLocal(
        `Session chat transcripts erased (${count} log record(s) scrubbed; anonymized safety-rule telemetry retained).`
      );
    },
    onError: (err) => {
      setConfirmRedactOpen(false);
      setSessionNotice(getApiErrorMessage(err, 'Could not redact assistant session.'));
    },
  });

  const forwardPreviewMutation = useMutation({
    mutationFn: async () => {
      if (!activePet) throw new Error('Select a pet first');
      const userAndAssistant = messages
        .filter((m) => m.id !== 'intro')
        .map((m) => ({
          role: m.sender === 'user' ? 'user' : 'assistant',
          content: m.text,
        }));
      const res = await api.post<{
        pet_id: number;
        pet_name: string;
        summary_text: string;
        upcoming_appointments: Appointment[];
      }>('/assistant/forward/preview', {
        pet_id: activePet.pet_id,
        messages: userAndAssistant,
      });
      return res.data;
    },
    onSuccess: (data) => {
      setForwardPreview({
        summary_text: data.summary_text,
        upcoming_appointments: data.upcoming_appointments,
      });
      setForwardOpen(true);
    },
    onError: (err) => {
      setSessionNotice(getApiErrorMessage(err, 'Could not prepare chat summary to forward.'));
    },
  });

  const handleSend = (promptText?: string, overridePetId?: number | null) => {
    const query = (promptText ?? input).trim();
    if (!query || chatMutation.isPending) return;

    msgSeqRef.current += 1;
    setMessages((prev) => [
      ...prev,
      {
        id: `u-${msgSeqRef.current}`,
        sender: 'user',
        text: query,
      },
    ]);

    if (!promptText) setInput('');
    chatMutation.mutate({ query, overridePetId });
  };

  return (
    <div className="w-full max-w-4xl mx-auto px-[clamp(0.75rem,3vw,1.5rem)] py-[clamp(1rem,2.5vh,1.75rem)] space-y-[clamp(0.75rem,2vh,1.25rem)] overflow-x-hidden">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2 flex-wrap">
            <h1 className="text-[clamp(1.25rem,4vw,1.75rem)] font-bold text-slate-900 leading-tight">
              AI Care Assistant
            </h1>
            <Badge variant="default">Qwen2.5-3B + Safety Guardrails</Badge>
          </div>
          <p className="text-xs text-slate-500 mt-0.5">
            Non-diagnostic pet-care guidance in English &amp; Taglish with automatic emergency triage.
          </p>
        </div>

        {pets.length > 0 && (
          <div className="flex flex-col items-start sm:items-end gap-1">
            <div className="flex flex-wrap gap-1.5">
              {pets.map((p) => {
                const isSelected = selectedPetIds.includes(p.pet_id);
                return (
                  <button
                    key={p.pet_id}
                    type="button"
                    disabled={chatMutation.isPending || switchingSession}
                    onClick={() => togglePetInSelection(p.pet_id)}
                    className={
                      isSelected
                        ? 'inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-full text-xs font-semibold bg-emerald-600 text-white shadow-sm transition-colors cursor-pointer disabled:opacity-60'
                        : 'inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-full text-xs font-medium bg-white text-slate-700 border border-slate-200 hover:border-emerald-300 hover:bg-emerald-50 transition-colors cursor-pointer disabled:opacity-60'
                    }
                  >
                    {isSelected ? (
                      <Check className="h-3 w-3 shrink-0" />
                    ) : (
                      <PawPrint className="h-3 w-3 shrink-0" />
                    )}
                    <span>{p.name}</span>
                  </button>
                );
              })}
            </div>
            <span className="text-[10px] text-slate-400">
              {selectedPets.length > 1
                ? `${selectedPets.length} pets selected • Context updates in your active chat`
                : 'Select 1 or more pets • Switching pets updates context without resetting your chat'}
            </span>
          </div>
        )}
      </div>

      {/* Safety Guardrail & Privacy Disclosure Banners */}
      <div className="space-y-2">
        <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl text-xs text-amber-900 flex items-start gap-2.5">
          <ShieldAlert className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
          <div>
            <span className="font-bold">
              PROVISIONAL / NON-DIAGNOSTIC PROTOTYPE (Pending Formal Veterinarian Sign-Off):
            </span>{' '}
            This assistant does not diagnose diseases or prescribe medications. Clinical rules are
            derived from cited veterinary references and surface immediate emergency and
            contraindication holds prior to language-model generation.
          </div>
        </div>

        <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl text-[11px] text-slate-700 flex items-start gap-2.5">
          <Lock className="h-3.5 w-3.5 text-emerald-700 shrink-0 mt-0.5" />
          <div>
            <span className="font-bold text-slate-900">Conversation Privacy &amp; Purpose Notice:</span>{' '}
            Your chat belongs solely to your account and is never visible to veterinarians or clinic
            staff unless you explicitly forward a visit summary. Ordinary pet health questions are
            not monitored or logged in general audit history; limited automated checks exist strictly
            for severe platform safety risks (harassment, spam, sensitive PII, or dangerous
            misinformation), with full transcripts withheld from moderation review. You can erase your
            chat anytime using controls supporting your data privacy rights under the Philippine Data
            Privacy Act of 2012 (RA 10173).
          </div>
        </div>
      </div>

      {/* Persistent Session & Privacy Control Strip (Milestone 4) */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50/90 px-3 py-2 text-[11px] text-slate-700">
        <div className="flex flex-wrap items-center gap-2">
          <History className="h-3.5 w-3.5 text-slate-500" />
          <span className="font-semibold">Session:</span>
          <span className="rounded bg-white border border-slate-200 px-1.5 py-0.5 font-mono text-[10px]">
            {activeSession ? `${activeSession.stage} • v${activeSession.stateVersion}` : 'NEW'}
          </span>
          {sessionNotice && <span className="text-emerald-700 font-medium">{sessionNotice}</span>}
        </div>
        <div className="flex items-center gap-1.5">
          {activePet && messages.some((m) => m.sender === 'user') && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-7 text-[11px] bg-white text-emerald-700 border-emerald-200 hover:bg-emerald-50"
              disabled={forwardPreviewMutation.isPending || chatMutation.isPending}
              onClick={() => forwardPreviewMutation.mutate()}
            >
              <Forward className="h-3 w-3 mr-1" />
              {forwardPreviewMutation.isPending ? 'Summarizing...' : 'Forward Chat'}
            </Button>
          )}
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-7 text-[11px] bg-white"
            disabled={chatMutation.isPending}
            onClick={() => resetSessionLocal('Started a new assistant session.')}
          >
            <RotateCcw className="h-3 w-3 mr-1" /> New Conversation
          </Button>
          {activeSession && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-7 text-[11px] bg-white text-red-700 hover:text-red-800 border-red-200 hover:bg-red-50"
              disabled={redactSessionMutation.isPending}
              onClick={() => setConfirmRedactOpen(true)}
            >
              <Trash2 className="h-3 w-3 mr-1" />
              {redactSessionMutation.isPending ? 'Erasing...' : 'Erase Chat (Redact)'}
            </Button>
          )}
        </div>
      </div>

      {/* Suspended Routine Draft Banner (HS-24 Mid-Booking Emergency Interruption Recovery) */}
      {activeSession?.suspendedDraft && (
        <div className="p-3 bg-sky-50 border border-sky-200 rounded-xl text-xs text-sky-900 flex flex-wrap items-center justify-between gap-2">
          <div>
            <span className="font-bold">Suspended Routine Draft Preserved:</span> Booking for{' '}
            <span className="font-semibold">{activeSession.suspendedDraft.pet_name}</span> at{' '}
            <span className="font-semibold">{activeSession.suspendedDraft.clinic_name}</span> was
            safely held during urgent escalation.
          </div>
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="h-7 text-[11px] bg-white border-sky-300 text-sky-800"
            disabled={resumeDraftMutation.isPending}
            onClick={() => resumeDraftMutation.mutate()}
          >
            {resumeDraftMutation.isPending ? 'Resuming...' : 'Resume Routine Draft'}
          </Button>
        </div>
      )}

      {/* Collapsible Temporal Clinical Context & Provenance Inspector (Milestone 2b) */}
      <ClinicalContextInspector
        snapshot={clinicalSnapshot}
        isLoading={isSnapshotLoading}
      />

      <Card className="overflow-hidden">
        <CardHeader className="border-b border-slate-100 py-3.5 px-4 flex flex-row items-center justify-between">
          <CardTitle className="text-sm flex items-center gap-2 flex-wrap">
            <Bot className="h-4 w-4 text-emerald-600" />
            Petta Care Chat
            {selectedPets.length > 0 && (
              <span className="text-xs font-normal text-slate-500">
                • Context:{' '}
                {selectedPets.map((p) => `${p.name} (${p.breed})`).join(', ')}
              </span>
            )}
          </CardTitle>
          <span className="text-[11px] font-mono text-slate-400">
            MinamiYuki1/petta-qwen2.5-3b-lora
          </span>
        </CardHeader>

        <CardContent className="p-4 space-y-4">
          <div ref={chatScrollRef} className="space-y-3 min-h-[34vh] max-h-[58dvh] overflow-y-auto pr-1">
            {messages.map((m) => (
              <div
                key={m.id}
                className={m.sender === 'user' ? 'flex justify-end' : 'flex justify-start'}
              >
                <div
                  className={
                    m.sender === 'user'
                      ? 'max-w-[min(85%,28rem)] rounded-xl px-3.5 py-2.5 text-xs bg-emerald-600 text-white whitespace-pre-wrap'
                      : m.urgent
                      ? 'max-w-[min(95%,36rem)] rounded-xl px-3.5 py-3 text-xs bg-red-50 border border-red-200 text-red-900 space-y-2 whitespace-pre-wrap'
                      : 'max-w-[min(95%,36rem)] rounded-xl px-3.5 py-2.5 text-xs bg-slate-100 text-slate-800 whitespace-pre-wrap'
                  }
                >
                  {m.urgent && (
                    <div className="flex items-center gap-1.5 font-bold text-red-700">
                      <AlertTriangle className="h-4 w-4" /> Immediate Veterinary Attention Advised
                    </div>
                  )}
                  <p className="leading-relaxed">{m.text}</p>
                  {m.disambiguationPets && m.disambiguationPets.length > 0 && (
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {m.disambiguationPets.map((candidate) => (
                        <button
                          key={candidate.pet_id}
                          type="button"
                          disabled={chatMutation.isPending}
                          onClick={() => {
                            setSelectedPetIdsState([candidate.pet_id]);
                            handleSend(`For ${candidate.name}`, candidate.pet_id);
                          }}
                          className="rounded-full border border-emerald-300 bg-white hover:bg-emerald-50 px-2.5 py-1 text-[11px] font-medium text-emerald-800 cursor-pointer"
                        >
                          Select {candidate.name} ({candidate.species})
                        </button>
                      ))}
                    </div>
                  )}
                  {m.governorDecision && (
                    <GovernorDecisionCard decision={m.governorDecision} />
                  )}
                  {m.bookingDraft && (
                    <AssistantBookingCard
                      draft={m.bookingDraft}
                      pets={pets}
                      clinics={clinics}
                      urgent={m.urgent}
                      sessionId={m.bookingDraft.session_id ?? activeSession?.sessionId ?? null}
                      stateVersion={
                        m.bookingDraft.state_version ?? activeSession?.stateVersion ?? null
                      }
                      onBookingConfirmed={() => {
                        setActiveSession((prev) =>
                          prev
                            ? {
                                ...prev,
                                stage: 'COMPLETED',
                                stateVersion: prev.stateVersion + 1,
                              }
                            : prev
                        );
                      }}
                    />
                  )}
                  {m.urgent && !m.bookingDraft && (
                    <Link href="/appointments/book" className="inline-block pt-1">
                      <Button size="sm" variant="destructive">
                        Book Urgent Clinic Visit →
                      </Button>
                    </Link>
                  )}
                </div>
              </div>
            ))}

            {chatMutation.isPending && (
              <div className="flex justify-start">
                <div className="rounded-xl px-3.5 py-2.5 text-xs bg-slate-100 text-slate-600 inline-flex items-center gap-2">
                  <span className="inline-flex gap-1" aria-hidden="true">
                    <span className="h-1.5 w-1.5 rounded-full bg-emerald-600 animate-bounce [animation-delay:0ms]" />
                    <span className="h-1.5 w-1.5 rounded-full bg-emerald-600 animate-bounce [animation-delay:150ms]" />
                    <span className="h-1.5 w-1.5 rounded-full bg-emerald-600 animate-bounce [animation-delay:300ms]" />
                  </span>
                  <span>Evaluating safety rules &amp; composing guidance...</span>
                </div>
              </div>
            )}
          </div>

          {/* Sample Prompt Chips */}
          <div className="flex flex-wrap gap-1.5 pt-2 border-t border-slate-100">
            <span className="text-[11px] text-slate-400 flex items-center gap-1 mr-1">
              <Sparkles className="h-3 w-3" /> Try asking:
            </span>
            {SAMPLE_PROMPTS.map((q) => (
              <button
                key={q}
                type="button"
                disabled={chatMutation.isPending}
                onClick={() => handleSend(q)}
                className="text-[11px] px-2.5 py-1 rounded-full bg-slate-100 hover:bg-emerald-50 hover:text-emerald-700 border border-slate-200 transition-colors cursor-pointer disabled:opacity-50"
              >
                {q}
              </button>
            ))}
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleSend();
            }}
            className="flex gap-2"
          >
            <Input
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Ask in English, Taglish, or Filipino..."
              disabled={chatMutation.isPending}
            />
            <Button type="submit" size="sm" disabled={chatMutation.isPending || !input.trim()}>
              <Send className="h-3.5 w-3.5" /> Send
            </Button>
          </form>
        </CardContent>
      </Card>

      {forwardPreview && (
        <ForwardChatModal
          key={`${activePet?.pet_id ?? 'none'}-${forwardPreview.summary_text.slice(0, 24)}`}
          open={forwardOpen}
          onOpenChange={setForwardOpen}
          pet={activePet}
          clinics={clinics}
          sessionId={activeSession?.sessionId ?? null}
          initialSummary={forwardPreview.summary_text}
          upcomingAppointments={forwardPreview.upcoming_appointments}
          onShared={(shared) => {
            setSessionNotice(
              shared.appt_id
                ? `Shared approved chat summary with veterinarian (attached to Appointment #${shared.appt_id}).`
                : `Shared approved chat summary for ${activePet?.name || 'patient'} with clinic.`
            );
          }}
        />
      )}

      <ConfirmDialog
        open={confirmRedactOpen}
        onOpenChange={setConfirmRedactOpen}
        title="Erase & redact chat transcript?"
        description="This permanently scrubs all conversation messages in this session while retaining anonymized safety telemetry. Cancelled drafts cannot be recovered."
        confirmLabel="Erase Transcript"
        loading={redactSessionMutation.isPending}
        onConfirm={() => redactSessionMutation.mutate()}
      />
    </div>
  );
}
