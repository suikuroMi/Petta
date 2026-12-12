'use client';

import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api, getApiErrorMessage } from '@/lib/api';
import { formatDateDisplay, formatTimeDisplay } from '@/lib/format';
import type { Appointment, Clinic, Pet, SharedChatSummary } from '@/types';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { AlertCircle, CheckCircle2, Forward, Lock, Sparkles } from 'lucide-react';

interface ForwardChatModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  pet: Pet | null;
  clinics: Clinic[];
  sessionId?: string | null;
  initialSummary: string;
  upcomingAppointments: Appointment[];
  onShared?: (summary: SharedChatSummary) => void;
}

export function ForwardChatModal({
  open,
  onOpenChange,
  pet,
  clinics,
  sessionId = null,
  initialSummary,
  upcomingAppointments,
  onShared,
}: ForwardChatModalProps) {
  const queryClient = useQueryClient();

  const [summaryText, setSummaryText] = useState(initialSummary);
  const [selectedApptId, setSelectedApptId] = useState<string>(
    upcomingAppointments[0] ? String(upcomingAppointments[0].appt_id) : 'none'
  );
  const [selectedClinicId, setSelectedClinicId] = useState<string>(
    upcomingAppointments[0]
      ? String(upcomingAppointments[0].clinic_id)
      : clinics[0]
      ? String(clinics[0].clinic_id)
      : 'all'
  );
  const [confirmStep, setConfirmStep] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const shareMutation = useMutation({
    mutationFn: async () => {
      if (!pet) throw new Error('No pet selected');
      const apptId = selectedApptId !== 'none' ? Number(selectedApptId) : null;
      const clinicId =
        selectedClinicId !== 'all' ? Number(selectedClinicId) : null;

      const res = await api.post<SharedChatSummary>('/assistant/forward', {
        pet_id: pet.pet_id,
        clinic_id: clinicId,
        appt_id: apptId,
        session_id: sessionId,
        summary_text: summaryText.trim(),
        confirm_share: true,
      });
      return res.data;
    },
    onSuccess: (created) => {
      setErrorMsg(null);
      queryClient.invalidateQueries({ queryKey: ['clinic-appointments'] });
      queryClient.invalidateQueries({ queryKey: ['clinic-shared-summaries'] });
      queryClient.invalidateQueries({ queryKey: ['my-appointments'] });
      onShared?.(created);
      onOpenChange(false);
    },
    onError: (err) => {
      setErrorMsg(getApiErrorMessage(err, 'Could not forward chat summary'));
    },
  });

  const handleApptChange = (val: string) => {
    setSelectedApptId(val);
    if (val !== 'none') {
      const appt = upcomingAppointments.find((a) => String(a.appt_id) === val);
      if (appt) {
        setSelectedClinicId(String(appt.clinic_id));
      }
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="w-[min(calc(100vw-2rem),38rem)] max-h-[88dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-base">
            <Forward className="h-4 w-4 text-emerald-600" />
            Forward Chat Summary to Veterinarian
          </DialogTitle>
          <DialogDescription className="text-xs">
            Your private chat transcript stays hidden from clinic staff. Edit and confirm the
            summary below to share only what you approve.
          </DialogDescription>
        </DialogHeader>

        <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200 text-[11px] text-slate-600 flex items-start gap-2">
          <Lock className="h-3.5 w-3.5 text-emerald-600 shrink-0 mt-0.5" />
          <span>
            <strong>Privacy Guarantee:</strong> Raw chat logs are never automatically visible to
            veterinarians. Only the summary text you approve below will be shared.
          </span>
        </div>

        {errorMsg && (
          <div className="p-2.5 rounded-lg bg-red-50 border border-red-200 text-red-700 text-xs flex items-center gap-2">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}

        <div className="space-y-3.5 text-xs">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <Label className="text-xs font-semibold text-slate-700">
                Attach to Upcoming Visit (Optional)
              </Label>
              <Select value={selectedApptId} onValueChange={handleApptChange}>
                <SelectTrigger className="h-9 text-xs bg-white">
                  <SelectValue placeholder="Standalone pet summary" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">Standalone summary (no appointment)</SelectItem>
                  {upcomingAppointments.map((appt) => (
                    <SelectItem key={appt.appt_id} value={String(appt.appt_id)}>
                      #{appt.appt_id} • {appt.clinic_name} ({formatDateDisplay(appt.schedule_date)}{' '}
                      {formatTimeDisplay(appt.time_slot)})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1">
              <Label className="text-xs font-semibold text-slate-700">Target Clinic</Label>
              <Select
                value={selectedClinicId}
                onValueChange={setSelectedClinicId}
                disabled={selectedApptId !== 'none'}
              >
                <SelectTrigger className="h-9 text-xs bg-white">
                  <SelectValue placeholder="Select clinic" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">Any Verified Clinic (on Patient Profile)</SelectItem>
                  {clinics.map((c) => (
                    <SelectItem key={c.clinic_id} value={String(c.clinic_id)}>
                      {c.clinic_name} ({c.location})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <Label className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                <Sparkles className="h-3.5 w-3.5 text-emerald-600" />
                Editable Summary for Veterinarian
              </Label>
              <span className="text-[10px] text-slate-400">
                Patient: {pet?.name} ({pet?.species})
              </span>
            </div>
            <Textarea
              rows={4}
              value={summaryText}
              onChange={(e) => {
                setSummaryText(e.target.value);
                setConfirmStep(false);
              }}
              placeholder="Summarize your pet's condition, symptoms, and timeline..."
              className="text-xs leading-relaxed"
            />
          </div>

          {confirmStep && (
            <div className="p-3 rounded-xl border border-emerald-300 bg-emerald-50/80 space-y-2">
              <div className="flex items-center gap-1.5 font-bold text-emerald-900">
                <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                <span>Confirm share?</span>
              </div>
              <p className="text-[11px] text-slate-700 bg-white border border-emerald-200 rounded-lg p-2.5 whitespace-pre-wrap">
                {summaryText.trim()}
              </p>
              <p className="text-[11px] text-emerald-800">
                This exact message will become visible to the attending veterinarian. Your full
                conversation remains private.
              </p>
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => onOpenChange(false)}
            >
              Cancel
            </Button>
            {!confirmStep ? (
              <Button
                type="button"
                size="sm"
                disabled={summaryText.trim().length < 5}
                onClick={() => setConfirmStep(true)}
              >
                Review &amp; Confirm Share
              </Button>
            ) : (
              <Button
                type="button"
                size="sm"
                disabled={shareMutation.isPending || summaryText.trim().length < 5}
                onClick={() => shareMutation.mutate()}
              >
                {shareMutation.isPending ? 'Sharing...' : 'Confirm Share'}
              </Button>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
