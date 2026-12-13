'use client';

import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, getApiErrorMessage } from '@/lib/api';
import { extractZodFieldErrors, healthRecordSchema } from '@/lib/validations';
import type { Pet, RecordType } from '@/types';
import { addMonthsToDate } from '@/lib/format';
import {
  DEWORMER_PRESETS,
  DOSAGE_PRESETS,
  MANUFACTURER_PRESETS,
  VACCINE_PRESETS,
} from '@/lib/constants/veterinary-catalog';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Combobox, type ComboboxOption } from '@/components/ui/combobox';
import { UnitInput } from '@/components/ui/unit-input';
import { useToast } from '@/components/ui/toast-provider';
import { FieldError, FieldLabel, fieldErrorClass } from '@/components/ui/field-label';
import { Textarea } from '@/components/ui/textarea';
import { AlertCircle, AlertTriangle, ClipboardList, Scale, ShieldCheck } from 'lucide-react';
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

function readEmrDraft(petId: number | string | null | undefined, apptId: number | null) {
  if (typeof window === 'undefined' || !petId) return {};
  try {
    const raw = window.localStorage.getItem(`petta_emr_draft_${petId}_${apptId ?? 'walkin'}`);
    return raw ? (JSON.parse(raw) as Record<string, string>) : {};
  } catch {
    return {};
  }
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
  const { toast } = useToast();
  const todayStr = new Date().toISOString().split('T')[0];
  const initialDraft = defaultPet ? readEmrDraft(defaultPet.pet_id, defaultApptId) : {};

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
  const [clinicalFindings, setClinicalFindings] = useState(initialDraft.clinicalFindings || '');
  const [diagnosis, setDiagnosis] = useState(initialDraft.diagnosis || '');
  const [treatmentPlan, setTreatmentPlan] = useState(initialDraft.treatmentPlan || '');
  const [notes, setNotes] = useState(initialDraft.notes || '');
  const [completeAppt, setCompleteAppt] = useState(Boolean(defaultApptId));
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const { data: pets = [] } = useQuery<Pet[]>({
    queryKey: ['clinic-all-pets'],
    queryFn: async () => (await api.get<Pet[]>('/pets')).data,
    enabled: !defaultPet,
  });

  const activePet =
    defaultPet || pets.find((p) => String(p.pet_id) === selectedPetId) || null;
  const draftKey = `petta_emr_draft_${activePet?.pet_id ?? 'select'}_${defaultApptId ?? 'walkin'}`;

  useEffect(() => {
    if (typeof window === 'undefined' || !activePet) return;
    if (!clinicalFindings && !diagnosis && !treatmentPlan && !notes) return;
    window.localStorage.setItem(
      draftKey,
      JSON.stringify({ clinicalFindings, diagnosis, treatmentPlan, notes })
    );
  }, [draftKey, activePet, clinicalFindings, diagnosis, treatmentPlan, notes]);

  const petOptions: ComboboxOption[] = useMemo(
    () =>
      pets.map((p) => ({
        value: String(p.pet_id),
        label: `#${p.pet_id} — ${p.name} (${p.species} • ${p.breed})`,
        subLabel: [
          p.owner_name ? `Owner: ${p.owner_name}` : null,
          p.current_weight_kg ? `${p.current_weight_kg} kg` : null,
        ]
          .filter(Boolean)
          .join(' • '),
      })),
    [pets]
  );

  const handleTypeChange = (next: RecordType) => {
    setRecordType(next);
    setVaccineName('');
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
      if (typeof window !== 'undefined') {
        window.localStorage.removeItem(draftKey);
      }
      queryClient.invalidateQueries({ queryKey: ['clinic-appointments'] });
      queryClient.invalidateQueries({ queryKey: ['clinical-records'] });
      queryClient.invalidateQueries({ queryKey: ['health-records'] });
      queryClient.invalidateQueries({ queryKey: ['pet-weights'] });
      queryClient.invalidateQueries({ queryKey: ['my-pets'] });
      queryClient.invalidateQueries({ queryKey: ['clinic-all-pets'] });
      toast({
        variant: 'success',
        title: 'Medical record committed',
        description: activePet ? `Saved to ${activePet.name}'s verified ledger.` : undefined,
      });
      onSuccess?.();
      onOpenChange(false);
    },
    onError: (err) => {
      setErrorMsg(getApiErrorMessage(err, 'Failed to commit health record'));
    },
  });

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

      {activePet && (
        <div className="flex flex-wrap items-center gap-2 text-[11px]">
          {activePet.current_weight_kg && (
            <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 border border-slate-200 px-2.5 py-0.5 font-medium text-slate-700">
              <Scale className="h-3 w-3 text-emerald-600" />
              Last Weight: <strong>{activePet.current_weight_kg} kg</strong>
            </span>
          )}
          {activePet.allergies && activePet.allergies.toLowerCase() !== 'none known' && (
            <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 border border-amber-200 px-2.5 py-0.5 font-semibold text-amber-900">
              <AlertTriangle className="h-3 w-3 text-amber-600" />
              Allergies: {activePet.allergies}
            </span>
          )}
        </div>
      )}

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
            Attending Veterinarians assigned to an active clinic can insert official clinical
            diagnoses and vaccine batch records. Sign in with an active{' '}
            <span className="font-semibold">Veterinarian</span> account to commit entries.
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
            <Combobox
              value={selectedPetId}
              onChange={(val) => {
                setSelectedPetId(val);
                const matched = pets.find((p) => String(p.pet_id) === val);
                if (matched?.current_weight_kg && !weightKg) {
                  setWeightKg(String(matched.current_weight_kg));
                }
                const saved = readEmrDraft(val, defaultApptId);
                if (saved.clinicalFindings && !clinicalFindings) setClinicalFindings(saved.clinicalFindings);
                if (saved.diagnosis && !diagnosis) setDiagnosis(saved.diagnosis);
                if (saved.treatmentPlan && !treatmentPlan) setTreatmentPlan(saved.treatmentPlan);
                if (saved.notes && !notes) setNotes(saved.notes);
              }}
              options={petOptions}
              placeholder="Search patient by name, owner, or ID..."
              searchPlaceholder="Type pet name, owner, or #ID..."
              invalid={Boolean(fieldErrors.pet_id)}
            />
            <FieldError message={fieldErrors.pet_id} />
          </div>
        )}

        <div className="space-y-1.5">
          <FieldLabel required>Record Type</FieldLabel>
          <div className="grid grid-cols-3 gap-2">
            {[
              { value: 'vaccine' as const, label: 'Vaccine' },
              { value: 'deworming' as const, label: 'Deworming' },
              { value: 'note' as const, label: 'Consultation / Note' },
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
              <Combobox
                value={vaccineName}
                onChange={setVaccineName}
                options={recordType === 'vaccine' ? VACCINE_PRESETS : DEWORMER_PRESETS}
                allowCustom
                customActionLabel="Use product"
                placeholder={
                  recordType === 'vaccine' ? 'Select vaccine...' : 'Select dewormer...'
                }
                searchPlaceholder="Search or type product name..."
                invalid={Boolean(fieldErrors.vaccine_name)}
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
              <Combobox
                value={manufacturer}
                onChange={setManufacturer}
                options={MANUFACTURER_PRESETS}
                allowClear={Boolean(manufacturer)}
                allowCustom
                customActionLabel="Use manufacturer"
                placeholder="Select manufacturer..."
                searchPlaceholder="Search Zoetis, Virbac..."
              />
            </div>
            <div className="space-y-1">
              <FieldLabel optional>Dosage / Route</FieldLabel>
              <Combobox
                value={dosageInfo}
                onChange={setDosageInfo}
                options={DOSAGE_PRESETS}
                allowClear={Boolean(dosageInfo)}
                allowCustom
                customActionLabel="Use dosage"
                placeholder="Select dosage / route..."
                searchPlaceholder="e.g. 1.0 mL SC..."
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
            <FieldLabel optional>Weight</FieldLabel>
            <UnitInput
              unit="kg"
              step="0.01"
              min="0.05"
              max="500"
              value={weightKg}
              onChange={(e) => setWeightKg(e.target.value)}
              placeholder="e.g. 28.5"
              className={fieldErrorClass(Boolean(fieldErrors.weight_kg))}
            />
            <FieldError message={fieldErrors.weight_kg} />
          </div>
          <div className="space-y-1">
            <FieldLabel optional>Temperature</FieldLabel>
            <UnitInput
              unit="°C"
              step="0.1"
              min="30"
              max="45"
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
              <Textarea
                rows={2}
                value={clinicalFindings}
                onChange={(e) => setClinicalFindings(e.target.value)}
                placeholder="Physical exam findings, hydration, mucous membranes..."
              />
            </div>
            <div className="space-y-1">
              <FieldLabel optional>Assessment / Diagnosis</FieldLabel>
              <Textarea
                rows={2}
                value={diagnosis}
                onChange={(e) => setDiagnosis(e.target.value)}
                placeholder="Working assessment or confirmed diagnosis..."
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
            Immutable ledger entry • Draft auto-saved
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
      <DialogContent className="w-[min(calc(100vw-2rem),38rem)] max-h-[85dvh] overflow-y-auto">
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
