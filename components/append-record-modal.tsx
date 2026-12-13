'use client';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, getApiErrorMessage } from '@/lib/api';
import { extractZodFieldErrors, healthRecordSchema } from '@/lib/validations';
import type { Pet, RecordType } from '@/types';
import { addMonthsToDate } from '@/lib/format';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { FieldError, FieldLabel, fieldErrorClass } from '@/components/ui/field-label';
import { Textarea } from '@/components/ui/textarea';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { AlertCircle, ClipboardList, ShieldCheck } from 'lucide-react';
import { cn } from '@/lib/utils';

interface AppendRecordModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  defaultPet?: Pet | null;
  defaultApptId?: number | null;
  defaultChiefComplaint?: string | null;
  canWrite?: boolean;
  onSuccess?: () => void;
}

function AppendRecordForm({
  onOpenChange,
  defaultPet = null,
  defaultApptId = null,
  defaultChiefComplaint = null,
  canWrite = true,
  onSuccess,
}: Omit<AppendRecordModalProps, 'open'>) {
  const queryClient = useQueryClient();
  const todayStr = new Date().toISOString().split('T')[0];

  const [selectedPetId, setSelectedPetId] = useState<string>(
    defaultPet ? String(defaultPet.pet_id) : ''
  );
  const [recordType, setRecordType] = useState<RecordType>('vaccine');
  const [vaccineName, setVaccineName] = useState('');
  const [manufacturer, setManufacturer] = useState('');
  const [batchLotNumber, setBatchLotNumber] = useState('');
  const [dosageInfo, setDosageInfo] = useState('');
  const [dateAdministered, setDateAdministered] = useState(todayStr);
  const [nextDueDate, setNextDueDate] = useState(addMonthsToDate(todayStr, 12));
  const [weightKg, setWeightKg] = useState(
    defaultPet?.current_weight_kg ? String(defaultPet.current_weight_kg) : ''
  );
  const [temperatureC, setTemperatureC] = useState('');
  const [clinicalFindings, setClinicalFindings] = useState('');
  const [diagnosis, setDiagnosis] = useState('');
  const [treatmentPlan, setTreatmentPlan] = useState('');
  const [notes, setNotes] = useState('');
  const [completeAppt, setCompleteAppt] = useState(Boolean(defaultApptId));
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const { data: pets = [] } = useQuery<Pet[]>({
    queryKey: ['clinic-all-pets'],
    queryFn: async () => (await api.get<Pet[]>('/pets')).data,
    enabled: !defaultPet,
  });

  const handleTypeChange = (next: RecordType) => {
    setRecordType(next);
    if (next === 'vaccine') {
      setNextDueDate(addMonthsToDate(dateAdministered, 12));
    } else if (next === 'deworming') {
      setNextDueDate(addMonthsToDate(dateAdministered, 3));
    } else {
      setNextDueDate('');
    }
  };

  const mutation = useMutation({
    mutationFn: async () => {
      const petId = Number(selectedPetId || defaultPet?.pet_id);
      if (!petId) throw new Error('Please select a patient');

      const res = await api.post('/records', {
        pet_id: petId,
        appt_id: defaultApptId || undefined,
        record_type: recordType,
        date_administered: dateAdministered,
        vaccine_name: vaccineName || undefined,
        manufacturer: manufacturer || undefined,
        batch_lot_number: batchLotNumber || undefined,
        dosage_info: dosageInfo || undefined,
        next_due_date: nextDueDate || undefined,
        weight_kg: weightKg ? Number(weightKg) : undefined,
        temperature_c: temperatureC ? Number(temperatureC) : undefined,
        clinical_findings: clinicalFindings || undefined,
        diagnosis: diagnosis || undefined,
        treatment_plan: treatmentPlan || undefined,
        notes: notes || undefined,
        complete_appointment: completeAppt && Boolean(defaultApptId),
      });
      return res.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['clinic-appointments'] });
      queryClient.invalidateQueries({ queryKey: ['clinical-records'] });
      queryClient.invalidateQueries({ queryKey: ['health-records'] });
      queryClient.invalidateQueries({ queryKey: ['pet-weights'] });
      queryClient.invalidateQueries({ queryKey: ['my-pets'] });
      queryClient.invalidateQueries({ queryKey: ['clinic-all-pets'] });
      onSuccess?.();
      onOpenChange(false);
    },
    onError: (err) => {
      setErrorMsg(getApiErrorMessage(err, 'Failed to commit health record'));
    },
  });

  const activePet =
    defaultPet || pets.find((p) => String(p.pet_id) === selectedPetId) || null;

  return (
    <>
      <DialogHeader className="sticky top-0 z-10 bg-white/95 backdrop-blur-sm border-b border-slate-100 pb-3 pt-1">
        <DialogTitle className="text-base font-bold text-slate-900">
          Append Health Record
        </DialogTitle>
        <DialogDescription className="text-xs text-slate-500">
          {activePet
            ? `Patient: ${activePet.name} (${activePet.species} • ${activePet.breed})${
                activePet.microchip_id ? ` • Chip #${activePet.microchip_id}` : ''
              }`
            : 'Immutable clinical entry written directly to the verified pet ledger.'}
        </DialogDescription>
      </DialogHeader>

      {defaultChiefComplaint && (
        <div className="p-3 bg-emerald-50/80 border border-emerald-200 rounded-lg text-xs text-slate-700 space-y-1">
          <div className="flex items-center gap-1.5 font-bold text-emerald-800">
            <ClipboardList className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
            <span>Preliminary Intake / Chief Complaint</span>
          </div>
          <p className="leading-relaxed">{defaultChiefComplaint}</p>
        </div>
      )}

      {!canWrite && (
        <div className="p-3 bg-amber-50 border border-amber-200 rounded-lg text-xs text-amber-900 flex items-start gap-2">
          <AlertCircle className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
          <div>
            <span className="font-bold">Veterinarian Sign-Off Required:</span> Only licensed
            Attending Veterinarians can insert official clinical diagnoses and vaccine batch
            records. Sign in as <span className="font-semibold">Dr. Renz Cruz, DVM</span> to commit
            entries.
          </div>
        </div>
      )}

      {errorMsg && (
        <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-700 flex items-center gap-2">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      <form
        onSubmit={(e) => {
          e.preventDefault();
          setErrorMsg(null);
          setFieldErrors({});
          const petId = Number(selectedPetId || defaultPet?.pet_id);
          const parsed = healthRecordSchema.safeParse({
            pet_id: petId || undefined,
            appt_id: defaultApptId || undefined,
            record_type: recordType,
            date_administered: dateAdministered,
            vaccine_name: vaccineName || undefined,
            manufacturer: manufacturer || undefined,
            batch_lot_number: batchLotNumber || undefined,
            dosage_info: dosageInfo || undefined,
            next_due_date: nextDueDate || undefined,
            weight_kg: weightKg || undefined,
            temperature_c: temperatureC || undefined,
            clinical_findings: clinicalFindings || undefined,
            diagnosis: diagnosis || undefined,
            treatment_plan: treatmentPlan || undefined,
            notes: notes || undefined,
            complete_appointment: completeAppt && Boolean(defaultApptId),
          });
          if (!parsed.success) {
            setFieldErrors(extractZodFieldErrors(parsed.error));
            setErrorMsg(parsed.error.issues[0]?.message || 'Please fix highlighted fields');
            return;
          }
          mutation.mutate();
        }}
        noValidate
        className="space-y-4 text-xs"
      >
        {!defaultPet && (
          <div className="space-y-1.5">
            <FieldLabel required>Select Patient</FieldLabel>
            <Select value={selectedPetId} onValueChange={setSelectedPetId}>
              <SelectTrigger className={cn('h-9 text-xs', fieldErrorClass(Boolean(fieldErrors.pet_id)))}>
                <SelectValue placeholder="Choose registered patient..." />
              </SelectTrigger>
              <SelectContent>
                {pets.map((p) => (
                  <SelectItem key={p.pet_id} value={String(p.pet_id)}>
                    #{p.pet_id} — {p.name} ({p.species} • {p.owner_name})
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <FieldError message={fieldErrors.pet_id} />
          </div>
        )}

        <div className="space-y-1.5">
          <FieldLabel required>Record Type</FieldLabel>
          <div className="grid grid-cols-3 gap-2">
            {[
              { value: 'vaccine' as const, label: 'Vaccine' },
              { value: 'deworming' as const, label: 'Deworming' },
              { value: 'note' as const, label: 'Surgery / Note' },
            ].map((opt) => (
              <button
                key={opt.value}
                type="button"
                onClick={() => handleTypeChange(opt.value)}
                className={cn(
                  'p-2 rounded-lg font-semibold text-center border transition-colors cursor-pointer',
                  recordType === opt.value
                    ? 'border-emerald-500 bg-emerald-50 text-emerald-800'
                    : 'border-slate-200 text-slate-600 hover:bg-slate-50'
                )}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {(recordType === 'vaccine' || recordType === 'deworming') && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <FieldLabel required={recordType === 'vaccine'} optional={recordType === 'deworming'}>
                {recordType === 'vaccine' ? 'Vaccine Name' : 'Dewormer / Product'}
              </FieldLabel>
              <Input
                value={vaccineName}
                onChange={(e) => setVaccineName(e.target.value)}
                placeholder={
                  recordType === 'vaccine'
                    ? 'e.g. DHPPi+L Booster'
                    : 'e.g. Endogard Broad Spectrum'
                }
                className={fieldErrorClass(Boolean(fieldErrors.vaccine_name))}
              />
              <FieldError message={fieldErrors.vaccine_name} />
            </div>
            <div className="space-y-1">
              <FieldLabel required={recordType === 'vaccine'} optional={recordType === 'deworming'}>
                Batch / Lot Number
              </FieldLabel>
              <Input
                value={batchLotNumber}
                onChange={(e) => setBatchLotNumber(e.target.value)}
                placeholder="e.g. VAC-2026-9981B"
                className={cn('font-mono', fieldErrorClass(Boolean(fieldErrors.batch_lot_number)))}
              />
              <FieldError message={fieldErrors.batch_lot_number} />
            </div>
            <div className="space-y-1">
              <FieldLabel optional>Manufacturer</FieldLabel>
              <Input
                value={manufacturer}
                onChange={(e) => setManufacturer(e.target.value)}
                placeholder="e.g. Zoetis / Virbac"
              />
            </div>
            <div className="space-y-1">
              <FieldLabel optional>Dosage / Route</FieldLabel>
              <Input
                value={dosageInfo}
                onChange={(e) => setDosageInfo(e.target.value)}
                placeholder={recordType === 'vaccine' ? 'e.g. 1.0 mL SC' : 'e.g. 1 Chewable Tab'}
              />
            </div>
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="space-y-1">
            <FieldLabel required>Date Administered</FieldLabel>
            <Input
              type="date"
              value={dateAdministered}
              onChange={(e) => setDateAdministered(e.target.value)}
              className={fieldErrorClass(Boolean(fieldErrors.date_administered))}
            />
            <FieldError message={fieldErrors.date_administered} />
          </div>
          {recordType !== 'note' && (
            <div className="space-y-1">
              <FieldLabel optional>
                {recordType === 'vaccine' ? 'Next Booster Due' : 'Next Cycle Due'}
              </FieldLabel>
              <Input
                type="date"
                value={nextDueDate}
                onChange={(e) => setNextDueDate(e.target.value)}
                className={fieldErrorClass(Boolean(fieldErrors.next_due_date))}
              />
              <FieldError message={fieldErrors.next_due_date} />
            </div>
          )}
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1">
            <FieldLabel optional>Weight (kg)</FieldLabel>
            <Input
              type="number"
              step="0.1"
              value={weightKg}
              onChange={(e) => setWeightKg(e.target.value)}
              placeholder="e.g. 28.5"
              className={fieldErrorClass(Boolean(fieldErrors.weight_kg))}
            />
            <FieldError message={fieldErrors.weight_kg} />
          </div>
          <div className="space-y-1">
            <FieldLabel optional>Temperature (°C)</FieldLabel>
            <Input
              type="number"
              step="0.1"
              value={temperatureC}
              onChange={(e) => setTemperatureC(e.target.value)}
              placeholder="e.g. 38.5"
              className={fieldErrorClass(Boolean(fieldErrors.temperature_c))}
            />
            <FieldError message={fieldErrors.temperature_c} />
          </div>
        </div>

        {recordType === 'note' && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <FieldLabel optional>Clinical Findings</FieldLabel>
              <Input
                value={clinicalFindings}
                onChange={(e) => setClinicalFindings(e.target.value)}
                placeholder="Physical exam findings..."
              />
            </div>
            <div className="space-y-1">
              <FieldLabel optional>Diagnosis</FieldLabel>
              <Input
                value={diagnosis}
                onChange={(e) => setDiagnosis(e.target.value)}
                placeholder="Assessment / diagnosis..."
              />
            </div>
          </div>
        )}

        <div className="space-y-1">
          <FieldLabel optional>Clinical Observation &amp; Treatment Notes</FieldLabel>
          <Textarea
            rows={2}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Weight at visit, clinical observation, post-care instructions..."
          />
        </div>

        {recordType === 'note' && (
          <div className="space-y-1">
            <FieldLabel optional>Treatment Plan / Rx</FieldLabel>
            <Textarea
              rows={2}
              value={treatmentPlan}
              onChange={(e) => setTreatmentPlan(e.target.value)}
              placeholder="Prescriptions, dosage frequency, follow-up instructions..."
            />
          </div>
        )}

        {defaultApptId && (
          <label className="flex items-center gap-2 p-2.5 bg-emerald-50 border border-emerald-200 rounded-lg cursor-pointer">
            <input
              type="checkbox"
              checked={completeAppt}
              onChange={(e) => setCompleteAppt(e.target.checked)}
              className="rounded text-emerald-600 focus:ring-emerald-500"
            />
            <span className="font-semibold text-emerald-900">
              Mark Appointment #{defaultApptId} as COMPLETED after committing record
            </span>
          </label>
        )}

        <div className="sticky bottom-0 z-10 bg-white/95 backdrop-blur-sm flex items-center justify-between pt-3 pb-1 border-t border-slate-100">
          <span className="text-[11px] text-slate-500 hidden sm:flex items-center gap-1">
            <ShieldCheck className="h-3.5 w-3.5 text-emerald-600" />
            Immutable ledger entry
          </span>
          <div className="flex gap-2 ml-auto">
            <Button type="button" variant="outline" size="sm" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" size="sm" disabled={!canWrite || mutation.isPending}>
              {mutation.isPending ? 'Committing...' : 'Commit to Ledger'}
            </Button>
          </div>
        </div>
      </form>
    </>
  );
}

export function AppendRecordModal({
  open,
  onOpenChange,
  defaultPet = null,
  defaultApptId = null,
  defaultChiefComplaint = null,
  canWrite = true,
  onSuccess,
}: AppendRecordModalProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="w-[min(calc(100vw-2rem),36rem)] max-h-[85dvh] overflow-y-auto">
        {open && (
          <AppendRecordForm
            key={`${defaultPet?.pet_id ?? 'none'}-${defaultApptId ?? 'none'}`}
            onOpenChange={onOpenChange}
            defaultPet={defaultPet}
            defaultApptId={defaultApptId}
            defaultChiefComplaint={defaultChiefComplaint}
            canWrite={canWrite}
            onSuccess={onSuccess}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}
