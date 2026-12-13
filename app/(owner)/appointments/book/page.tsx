'use client';

import { Suspense, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { format } from 'date-fns';
import { api, getApiErrorMessage } from '@/lib/api';
import { formatAge, formatDateDisplay, formatTimeDisplay } from '@/lib/format';
import { appointmentBookingSchema, extractZodFieldErrors } from '@/lib/validations';
import type { Clinic, ClinicSlotAvailability, Pet } from '@/types';
import { DatePickerTime } from '@/components/date-picker-time';
import { PetMultiSelect } from '@/components/pet-multi-select';
import { Combobox, type ComboboxOption } from '@/components/ui/combobox';
import { APPOINTMENT_SERVICE_TYPES } from '@/lib/constants/veterinary-catalog';
import { useToast } from '@/components/ui/toast-provider';
import { Button } from '@/components/ui/button';
import { FieldError, FieldLabel, fieldErrorClass } from '@/components/ui/field-label';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { AlertCircle, AlertTriangle, ArrowLeft, CheckCircle2, Info, Scale, Stethoscope } from 'lucide-react';
import { cn } from '@/lib/utils';

interface ClinicVetOption {
  user_id: number;
  full_name: string;
  license_number: string | null;
  specialization: string | null;
  is_primary: boolean;
}

const BOOKING_DRAFT_KEY = 'petta_booking_form_draft_v1';

function BookAppointmentContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const queryClient = useQueryClient();
  const { toast } = useToast();

  const preselectedPetId = searchParams.get('petId') || '';

  const [petIdsState, setPetIdsState] = useState<number[] | null>(() => {
    const parsed = Number(preselectedPetId);
    return Number.isInteger(parsed) && parsed > 0 ? [parsed] : null;
  });
  const [clinicIdState, setClinicId] = useState<string>('');
  const [vetIdState, setVetIdState] = useState<string>('');
  const [serviceTypeState, setServiceType] = useState<string>('General Checkup');
  const [customServiceType, setCustomServiceType] = useState<string>('');
  const [chiefComplaint, setChiefComplaint] = useState<string>('');
  const [selectedDateObj, setSelectedDateObj] = useState<Date | undefined>(new Date());
  const [selectedDateStr, setSelectedDateStr] = useState<string>(format(new Date(), 'yyyy-MM-dd'));
  const [selectedTime, setSelectedTime] = useState<string>('');
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [draftRestored, setDraftRestored] = useState(false);
  const idempotencyRef = useRef<{ signature: string; key: string } | null>(null);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const timer = window.setTimeout(() => {
      try {
        const raw = window.localStorage.getItem(BOOKING_DRAFT_KEY);
        if (!raw) return;
        const parsed = JSON.parse(raw) as {
          petId?: string;
          petIds?: number[];
          clinicId?: string;
          vetId?: string;
          serviceType?: string;
          customServiceType?: string;
          chiefComplaint?: string;
        };
        if (!preselectedPetId) {
          if (Array.isArray(parsed.petIds) && parsed.petIds.length > 0) {
            setPetIdsState(Array.from(new Set(parsed.petIds.filter((n) => Number.isInteger(n) && n > 0))));
          } else if (parsed.petId && Number(parsed.petId) > 0) {
            setPetIdsState([Number(parsed.petId)]);
          }
        }
        if (parsed.clinicId) setClinicId(parsed.clinicId);
        if (parsed.vetId) setVetIdState(parsed.vetId);
        if (parsed.serviceType) setServiceType(parsed.serviceType);
        if (parsed.customServiceType) setCustomServiceType(parsed.customServiceType);
        if (parsed.chiefComplaint) setChiefComplaint(parsed.chiefComplaint);
        if (parsed.clinicId || parsed.chiefComplaint || parsed.customServiceType) {
          setDraftRestored(true);
        }
      } catch {
        // Ignore malformed draft
      }
    }, 0);
    return () => window.clearTimeout(timer);
  }, [preselectedPetId]);

  const getStableIdempotencyKey = (signature: string) => {
    if (idempotencyRef.current && idempotencyRef.current.signature === signature) {
      return idempotencyRef.current.key;
    }
    const nextKey =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `petta-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
    idempotencyRef.current = { signature, key: nextKey };
    return nextKey;
  };

  const { data: pets = [] } = useQuery<Pet[]>({
    queryKey: ['my-pets'],
    queryFn: async () => (await api.get<Pet[]>('/pets')).data,
  });

  const { data: clinics = [] } = useQuery<Clinic[]>({
    queryKey: ['clinics'],
    queryFn: async () => (await api.get<Clinic[]>('/clinics')).data,
  });

  const selectedPetIds = useMemo(() => {
    if (petIdsState !== null) {
      const validIds = new Set(pets.map((p) => p.pet_id));
      return validIds.size > 0 ? petIdsState.filter((id) => validIds.has(id)) : petIdsState;
    }
    return pets[0] ? [pets[0].pet_id] : [];
  }, [petIdsState, pets]);
  const clinicId = clinicIdState || (clinics[0] ? String(clinics[0].clinic_id) : '');

  const { data: clinicVets = [], isLoading: vetsLoading } = useQuery<ClinicVetOption[]>({
    queryKey: ['clinic-vets', clinicId],
    queryFn: async () => (await api.get<ClinicVetOption[]>(`/clinics/${clinicId}/vets`)).data,
    enabled: Boolean(clinicId),
  });

  const activeClinic = clinics.find((c) => String(c.clinic_id) === clinicId) || null;
  const selectedPets = useMemo(
    () =>
      selectedPetIds
        .map((id) => pets.find((p) => p.pet_id === id))
        .filter((p): p is Pet => Boolean(p)),
    [pets, selectedPetIds]
  );
  const activePet = selectedPets[0] || null;
  const serviceOptions: ComboboxOption[] = useMemo(() => {
    const clinicSpecific = activeClinic
      ? activeClinic.services_offered
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean)
      : [];
    const seen = new Set<string>();
    const combined: ComboboxOption[] = [];
    for (const opt of APPOINTMENT_SERVICE_TYPES) {
      if (opt.value === 'Other') continue;
      seen.add(opt.value.toLowerCase());
      combined.push(opt);
    }
    for (const srv of clinicSpecific) {
      if (srv.toLowerCase() === 'other') continue;
      if (!seen.has(srv.toLowerCase())) {
        seen.add(srv.toLowerCase());
        combined.push({ value: srv, label: srv, subLabel: 'Clinic-offered specialty' });
      }
    }
    const otherOpt = APPOINTMENT_SERVICE_TYPES.find((o) => o.value === 'Other')!;
    combined.push(otherOpt);
    return combined;
  }, [activeClinic]);

  const serviceType = serviceTypeState || serviceOptions[0]?.value || 'General Checkup';
  const resolvedServiceLabel =
    serviceType === 'Other' ? customServiceType.trim() : serviceType;
  const selectedVet =
    clinicVets.find((v) => String(v.user_id) === vetIdState) || null;

  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (selectedPetIds.length === 0 && !clinicId && !chiefComplaint && !customServiceType) return;
    window.localStorage.setItem(
      BOOKING_DRAFT_KEY,
      JSON.stringify({
        petIds: selectedPetIds,
        clinicId,
        vetId: vetIdState,
        serviceType,
        customServiceType,
        chiefComplaint,
      })
    );
  }, [selectedPetIds, clinicId, vetIdState, serviceType, customServiceType, chiefComplaint]);

  const activeStep: 1 | 2 | 3 = selectedTime
    ? 3
    : selectedPetIds.length > 0 && clinicId && resolvedServiceLabel && selectedDateStr
    ? 2
    : 1;

  const { data: slotPayload, isLoading: slotsLoading } = useQuery<{
    is_open: boolean;
    day_of_week: string;
    slots: ClinicSlotAvailability[];
  }>({
    queryKey: ['clinic-slots', clinicId, selectedDateStr],
    queryFn: async () => {
      const res = await api.get(`/clinics/${clinicId}/available-slots`, {
        params: { date: selectedDateStr },
      });
      return res.data;
    },
    enabled: !!clinicId && !!selectedDateStr,
  });

  const clinicOptions: ComboboxOption[] = useMemo(
    () =>
      clinics.map((c) => ({
        value: String(c.clinic_id),
        label: c.clinic_name,
        subLabel: `${c.location}${c.operating_hours ? ` • ${c.operating_hours}` : ''}`,
      })),
    [clinics]
  );

  const vetOptions: ComboboxOption[] = useMemo(
    () => [
      {
        value: '',
        label: 'Any Available Veterinarian',
        subLabel: 'Assigned at clinic check-in based on doctor availability',
      },
      ...clinicVets.map((v) => ({
        value: String(v.user_id),
        label: v.full_name,
        subLabel: [v.specialization, v.license_number ? `PRC ${v.license_number}` : null]
          .filter(Boolean)
          .join(' • ') || (v.is_primary ? 'Primary Attending Veterinarian' : 'Clinic Veterinarian'),
      })),
    ],
    [clinicVets]
  );

  const bookingMutation = useMutation({
    mutationFn: async () => {
      const signature = `${selectedPetIds.join(',')}|${clinicId}|${vetIdState}|${resolvedServiceLabel}|${selectedDateStr}|${selectedTime}`;
      const idempotencyKey = getStableIdempotencyKey(signature);
      const res = await api.post(
        '/appointments',
        {
          pet_id: selectedPetIds[0],
          pet_ids: selectedPetIds,
          clinic_id: Number(clinicId),
          attending_vet_id: selectedVet ? selectedVet.user_id : undefined,
          service_type: serviceType,
          custom_service_type: serviceType === 'Other' ? customServiceType.trim() : undefined,
          schedule_date: selectedDateStr,
          time_slot: selectedTime,
          chief_complaint: chiefComplaint || undefined,
          idempotency_key: idempotencyKey,
        },
        {
          headers: { 'Idempotency-Key': idempotencyKey },
        }
      );
      return res.data;
    },
    onSuccess: () => {
      if (typeof window !== 'undefined') {
        window.localStorage.removeItem(BOOKING_DRAFT_KEY);
      }
      queryClient.invalidateQueries({ queryKey: ['my-appointments'] });
      queryClient.invalidateQueries({ queryKey: ['clinic-slots'] });
      queryClient.invalidateQueries({ queryKey: ['notifications'] });
      const petLabel =
        selectedPets.length > 0 ? selectedPets.map((p) => p.name).join(', ') : 'Pet';
      toast({
        variant: 'success',
        title: 'Appointment request submitted',
        description: `${petLabel} booked at ${activeClinic?.clinic_name ?? 'clinic'} for ${formatDateDisplay(selectedDateStr)}.`,
      });
      router.push('/appointments');
    },
    onError: (err) => {
      setSubmitError(getApiErrorMessage(err, 'Could not reserve slot'));
      queryClient.invalidateQueries({ queryKey: ['clinic-slots', clinicId, selectedDateStr] });
    },
  });

  const handleClinicChange = (newClinicId: string) => {
    setClinicId(newClinicId);
    setVetIdState('');
    setSelectedTime('');
  };

  return (
    <div className="w-full max-w-4xl mx-auto px-[clamp(0.75rem,3vw,1.5rem)] py-[clamp(1rem,2.5vh,1.75rem)] space-y-[clamp(1rem,2.5vh,1.5rem)] overflow-x-hidden">
      <div>
        <Link
          href="/appointments"
          className="text-xs font-semibold text-slate-500 hover:text-emerald-600 inline-flex items-center gap-1"
        >
          <ArrowLeft className="h-3.5 w-3.5" /> Back to Appointments
        </Link>
        <div className="flex flex-wrap items-center justify-between gap-2 mt-2">
          <div>
            <h1 className="text-[clamp(1.25rem,4vw,1.75rem)] font-bold text-slate-900 leading-tight">
              Book a Clinic Appointment
            </h1>
            <p className="text-xs text-slate-500">
              Select your pet, verified clinic, preferred doctor, and reserve a capacity-controlled slot.
            </p>
          </div>
          {draftRestored && (
            <button
              type="button"
              onClick={() => {
                if (typeof window !== 'undefined') {
                  window.localStorage.removeItem(BOOKING_DRAFT_KEY);
                }
                setChiefComplaint('');
                setVetIdState('');
                setDraftRestored(false);
              }}
              className="text-[11px] font-medium text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-full px-2.5 py-1 hover:bg-emerald-100 cursor-pointer"
            >
              Draft restored • Clear draft
            </button>
          )}
        </div>
      </div>

      {/* Step Progress Bar (updates dynamically from selections) */}
      <div className="grid grid-cols-3 gap-2 text-center text-xs font-semibold">
        {[
          { num: 1 as const, label: '1. Patient & Clinic' },
          { num: 2 as const, label: '2. Date & Time Slot' },
          { num: 3 as const, label: '3. Confirmation' },
        ].map((item) => (
          <div
            key={item.num}
            className={cn(
              'pb-2 border-b-2 transition-colors',
              activeStep >= item.num
                ? 'border-emerald-600 text-emerald-700'
                : 'border-slate-200 text-slate-400'
            )}
          >
            {item.label}
          </div>
        ))}
      </div>

      {submitError && (
        <div className="p-3 bg-red-50 border border-red-200 rounded-xl text-xs text-red-700 flex items-center gap-2">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{submitError}</span>
        </div>
      )}

      {/* Step 1: Appointment Details */}
      <section className="bg-white border border-slate-200 rounded-xl p-4 md:p-6 space-y-4 shadow-sm">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-xs font-bold uppercase tracking-wider text-slate-600">
            1. Patient, Clinic &amp; Doctor
          </h2>
          {activePet && (
            <div className="hidden sm:flex items-center gap-2 text-[11px] text-slate-600 bg-slate-50 border border-slate-200 rounded-full px-3 py-1">
              <span>{activePet.species} • {formatAge(activePet.date_of_birth)}</span>
              {activePet.current_weight_kg && (
                <span className="inline-flex items-center gap-1 font-semibold text-emerald-700">
                  <Scale className="h-3 w-3" /> {activePet.current_weight_kg} kg
                </span>
              )}
            </div>
          )}
        </div>

        {pets.length === 0 ? (
          <div className="p-4 bg-slate-50 border border-slate-200 rounded-lg text-xs text-slate-600 flex items-center justify-between">
            <span>You need to register a pet profile before booking a clinic visit.</span>
            <Link href="/pets">
              <Button size="sm">Register Pet</Button>
            </Link>
          </div>
        ) : (
          <>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
              <div className="space-y-1.5 md:col-span-2">
                <FieldLabel required>Select Pet(s) for This Visit</FieldLabel>
                <PetMultiSelect
                  pets={pets}
                  selectedPetIds={selectedPetIds}
                  onChange={(ids) => {
                    setPetIdsState(ids);
                    setFieldErrors((prev) => ({ ...prev, pet_id: '', pet_ids: '' }));
                  }}
                  placeholder="Select one or more of your pets..."
                  invalid={Boolean(fieldErrors.pet_id || fieldErrors.pet_ids)}
                />
                <FieldError message={fieldErrors.pet_ids || fieldErrors.pet_id} />
              </div>

              <div className="space-y-1.5">
                <FieldLabel required>Select Veterinary Clinic</FieldLabel>
                <Combobox
                  value={clinicId}
                  onChange={handleClinicChange}
                  options={clinicOptions}
                  placeholder="Search verified clinic or city..."
                  searchPlaceholder="Type clinic name or city..."
                  invalid={Boolean(fieldErrors.clinic_id)}
                />
                <FieldError message={fieldErrors.clinic_id} />
              </div>

              <div className="space-y-1.5">
                <FieldLabel required>Service Type</FieldLabel>
                <Combobox
                  value={serviceType}
                  onChange={(val) => {
                    setServiceType(val);
                    setFieldErrors((prev) => ({ ...prev, service_type: '', custom_service_type: '' }));
                  }}
                  options={serviceOptions}
                  placeholder="Select service type..."
                  searchPlaceholder="Search service types..."
                  invalid={Boolean(fieldErrors.service_type)}
                />
                <FieldError message={fieldErrors.service_type} />
                {serviceType === 'Other' && (
                  <div className="mt-2 space-y-1">
                    <FieldLabel required>Custom Service Name</FieldLabel>
                    <Input
                      value={customServiceType}
                      onChange={(e) => {
                        setCustomServiceType(e.target.value);
                        setFieldErrors((prev) => ({ ...prev, custom_service_type: '' }));
                      }}
                      placeholder="e.g., Microchip Implant & Registry"
                      className={fieldErrorClass(Boolean(fieldErrors.custom_service_type))}
                    />
                    <FieldError message={fieldErrors.custom_service_type} />
                  </div>
                )}
              </div>

              <div className="space-y-1.5 md:col-span-2">
                <FieldLabel optional>Preferred Veterinarian (Filtered by Clinic)</FieldLabel>
                <Combobox
                  value={vetIdState}
                  onChange={setVetIdState}
                  options={vetOptions}
                  loading={vetsLoading}
                  allowClear={Boolean(vetIdState)}
                  placeholder="Any Available Veterinarian"
                  searchPlaceholder="Filter clinic veterinarians..."
                />
              </div>
            </div>

            {selectedPets
              .filter((p) => p.allergies && p.allergies.toLowerCase() !== 'none known')
              .map((pet) => (
                <div
                  key={pet.pet_id}
                  className="p-2.5 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900 flex items-center gap-2"
                >
                  <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0" />
                  <span>
                    <strong>Recorded Allergy Alert for {pet.name}:</strong> {pet.allergies}
                  </span>
                </div>
              ))}
          </>
        )}

        <div className="space-y-1.5 text-xs">
          <FieldLabel optional>Visit Notes / Symptoms</FieldLabel>
          <Textarea
            rows={2}
            value={chiefComplaint}
            onChange={(e) => setChiefComplaint(e.target.value)}
            placeholder="Brief note for the clinic or attending veterinarian (e.g., due for annual booster, mild ear scratching)..."
          />
        </div>
      </section>

      {/* Step 2: Date & Available Slots */}
      <section className="bg-white border border-slate-200 rounded-xl p-4 md:p-6 space-y-4 shadow-sm">
        <div className="flex justify-between items-center">
          <h2 className="text-xs font-bold uppercase tracking-wider text-slate-600">
            2. Select Schedule Slot
          </h2>
          <span className="text-[11px] bg-slate-100 text-slate-600 px-2 py-0.5 rounded font-mono">
            Capacity Enforced
          </span>
        </div>

        <DatePickerTime
          selectedDate={selectedDateObj}
          selectedDateStr={selectedDateStr}
          onDateChange={(d) => {
            setSelectedDateObj(d);
            setSelectedDateStr(d ? format(d, 'yyyy-MM-dd') : '');
            setSelectedTime('');
          }}
          selectedTime={selectedTime}
          onTimeChange={(t) => {
            setSelectedTime(t);
          }}
          slots={slotPayload?.slots || []}
          isOpenDay={slotPayload?.is_open ?? true}
          dayOfWeek={slotPayload?.day_of_week}
          isLoadingSlots={slotsLoading}
        />
      </section>

      {/* Step 3 Summary Card */}
      {selectedTime && selectedPets.length > 0 && activeClinic && (
        <section className="bg-emerald-50/70 border border-emerald-200 rounded-xl p-4 md:p-5 space-y-2 text-xs">
          <div className="flex items-center gap-2 font-bold text-emerald-900">
            <CheckCircle2 className="h-4 w-4 text-emerald-600" />
            <span>3. Booking Summary Ready</span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-5 gap-3 pt-1 text-slate-700">
            <div>
              <span className="text-[10px] uppercase text-slate-500 block">
                {selectedPets.length > 1 ? `Patients (${selectedPets.length})` : 'Patient'}
              </span>
              <strong>{selectedPets.map((p) => p.name).join(', ')}</strong>
            </div>
            <div>
              <span className="text-[10px] uppercase text-slate-500 block">Clinic</span>
              <strong>{activeClinic.clinic_name}</strong>
            </div>
            <div>
              <span className="text-[10px] uppercase text-slate-500 block">Veterinarian</span>
              <strong className="inline-flex items-center gap-1">
                <Stethoscope className="h-3 w-3 text-emerald-700 shrink-0" />
                {selectedVet ? selectedVet.full_name : 'Any Available'}
              </strong>
            </div>
            <div>
              <span className="text-[10px] uppercase text-slate-500 block">Service</span>
              <strong>{resolvedServiceLabel || serviceType}</strong>
            </div>
            <div>
              <span className="text-[10px] uppercase text-slate-500 block">Reserved Slot</span>
              <strong>
                {formatDateDisplay(selectedDateStr)} at {formatTimeDisplay(selectedTime)}
              </strong>
            </div>
          </div>
        </section>
      )}

      {/* Scope / Delimitation Callout */}
      <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl text-xs text-amber-900 flex items-start gap-2">
        <Info className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
        <div>
          <span className="font-bold">In-Person Settlement Policy:</span> Consultation and
          treatment fees are settled directly at the veterinary clinic desk upon appointment
          completion. Online payments are not processed through Petta.
        </div>
      </div>

      {/* Footer Actions */}
      <div className="flex justify-end gap-3 pt-1">
        <Link href="/appointments">
          <Button variant="outline" size="sm">
            Cancel
          </Button>
        </Link>
        <Button
          size="sm"
          disabled={bookingMutation.isPending}
          onClick={() => {
            setSubmitError(null);
            setFieldErrors({});
            const parsed = appointmentBookingSchema.safeParse({
              pet_id: selectedPetIds[0],
              pet_ids: selectedPetIds,
              clinic_id: clinicId ? Number(clinicId) : undefined,
              attending_vet_id: selectedVet ? selectedVet.user_id : undefined,
              service_type: serviceType,
              custom_service_type: serviceType === 'Other' ? customServiceType.trim() : undefined,
              schedule_date: selectedDateStr,
              time_slot: selectedTime,
              chief_complaint: chiefComplaint || undefined,
            });
            if (!parsed.success) {
              setFieldErrors(extractZodFieldErrors(parsed.error));
              setSubmitError(parsed.error.issues[0]?.message || 'Please complete all required fields');
              return;
            }
            bookingMutation.mutate();
          }}
        >
          {bookingMutation.isPending
            ? 'Reserving Slot...'
            : 'Review & Confirm Booking →'}
        </Button>
      </div>
    </div>
  );
}

export default function BookAppointmentPage() {
  return (
    <Suspense
      fallback={
        <div className="max-w-4xl mx-auto p-6 text-center text-xs text-slate-500">
          Loading booking scheduler...
        </div>
      }
    >
      <BookAppointmentContent />
    </Suspense>
  );
}
