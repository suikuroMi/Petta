'use client';

import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, getApiErrorMessage } from '@/lib/api';
import {
  adminCreatePersonnelSchema,
  adminUpdatePersonnelSchema,
  clinicCreateSchema,
  clinicUpdateSchema,
  extractZodFieldErrors,
} from '@/lib/validations';
import {
  CLINIC_SERVICE_PRESETS,
  OPERATING_HOURS_PRESETS,
  STAFF_PERMISSION_PRESETS,
} from '@/lib/constants/veterinary-catalog';
import type {
  Appointment,
  Clinic,
  ClinicStaffAssignment,
  User,
  VetClinicAssignment,
} from '@/types';
import { AdminStatsOverview } from '@/components/admin/admin-stats-overview';
import { ClinicsManagementTab } from '@/components/admin/clinics-management-tab';
import { PersonnelManagementTab } from '@/components/admin/personnel-management-tab';
import { Button } from '@/components/ui/button';
import { Combobox } from '@/components/ui/combobox';
import { Input } from '@/components/ui/input';
import { MultiSelect, joinCsvList, parseCsvList } from '@/components/ui/multi-select';
import { PasswordInput } from '@/components/ui/password-input';
import { useToast } from '@/components/ui/toast-provider';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { FieldError, FieldLabel, fieldErrorClass } from '@/components/ui/field-label';
import {
  AlertCircle,
  Building2,
  CheckCircle2,
  Plus,
  Search,
  Stethoscope,
  UserPlus,
  Users,
} from 'lucide-react';
import { cn } from '@/lib/utils';

type GovernanceTab = 'clinics' | 'staff' | 'vets';

interface AssignmentsResponse {
  staffAssignments: ClinicStaffAssignment[];
  vetAssignments: VetClinicAssignment[];
}

export default function AdminClinicsGovernancePage() {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [activeTab, setActiveTab] = useState<GovernanceTab>('clinics');
  const [searchText, setSearchText] = useState('');
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  // Clinic Create/Edit/Details Modal State (structured address subfields serialize cleanly into location + address_detail)
  const [clinicModalMode, setClinicModalMode] = useState<'create' | 'edit' | null>(null);
  const [editingClinicId, setEditingClinicId] = useState<number | null>(null);
  const [detailClinic, setDetailClinic] = useState<Clinic | null>(null);
  const [clinicForm, setClinicForm] = useState({
    clinic_name: '',
    street_address: '',
    city_municipality: '',
    province_region: '',
    contact_info: '',
    email: '',
    operating_hours: 'Mon-Sat 8:00 AM - 6:00 PM',
    services_offered: 'General Consultation, Annual Vaccination, Deworming & Parasite Control',
  });
  const [clinicFieldErrors, setClinicFieldErrors] = useState<Record<string, string>>({});
  const [clinicServerError, setClinicServerError] = useState<string | null>(null);

  // Personnel Create/Edit Modal State
  const [personModalMode, setPersonModalMode] = useState<'create' | 'edit' | null>(null);
  const [editingPersonId, setEditingPersonId] = useState<number | null>(null);
  const [personForm, setPersonForm] = useState({
    full_name: '',
    email: '',
    password: '',
    phone_number: '',
    role: 'staff' as 'vet' | 'staff',
    clinic_id: '',
    license_number: '',
    specialization: '',
    staff_permissions: 'appointments:manage, patients:read, patients:weight',
  });
  const [personFieldErrors, setPersonFieldErrors] = useState<Record<string, string>>({});
  const [personServerError, setPersonServerError] = useState<string | null>(null);

  // Clinic Assignment Modal State
  const [assignTarget, setAssignTarget] = useState<User | null>(null);
  const [assignClinicId, setAssignClinicId] = useState('');
  const [assignIsPrimary, setAssignIsPrimary] = useState(true);
  const [assignError, setAssignError] = useState<string | null>(null);

  const { data: clinics = [], isLoading: clinicsLoading } = useQuery<Clinic[]>({
    queryKey: ['admin-clinics'],
    queryFn: async () => (await api.get<Clinic[]>('/admin/clinics')).data,
  });

  const { data: personnel = [], isLoading: personnelLoading } = useQuery<User[]>({
    queryKey: ['admin-personnel'],
    queryFn: async () => (await api.get<User[]>('/admin/users')).data,
  });

  const { data: assignmentsData } = useQuery<AssignmentsResponse>({
    queryKey: ['admin-assignments'],
    queryFn: async () => (await api.get<AssignmentsResponse>('/admin/assignments')).data,
  });

  const { data: appointments = [] } = useQuery<Appointment[]>({
    queryKey: ['admin-appointments-list'],
    queryFn: async () => (await api.get<Appointment[]>('/appointments')).data,
    enabled: activeTab === 'vets',
  });

  const invalidateAllGovernance = () => {
    queryClient.invalidateQueries({ queryKey: ['admin-clinics'] });
    queryClient.invalidateQueries({ queryKey: ['clinics'] });
    queryClient.invalidateQueries({ queryKey: ['admin-personnel'] });
    queryClient.invalidateQueries({ queryKey: ['admin-assignments'] });
    queryClient.invalidateQueries({ queryKey: ['admin-overview-stats'] });
    queryClient.invalidateQueries({ queryKey: ['audit-logs'] });
  };

  const composedLocation = [clinicForm.city_municipality.trim(), clinicForm.province_region.trim()]
    .filter(Boolean)
    .join(', ');

  const saveClinicMutation = useMutation({
    mutationFn: async () => {
      if (clinicModalMode === 'edit' && editingClinicId) {
        return (
          await api.patch(`/admin/clinics/${editingClinicId}`, {
            clinic_name: clinicForm.clinic_name,
            location: composedLocation,
            address_detail: clinicForm.street_address.trim() || null,
            contact_info: clinicForm.contact_info,
            email: clinicForm.email || null,
            operating_hours: clinicForm.operating_hours || null,
            services_offered: clinicForm.services_offered,
          })
        ).data;
      }
      return (
        await api.post('/admin/clinics', {
          clinic_name: clinicForm.clinic_name,
          location: composedLocation,
          address_detail: clinicForm.street_address.trim() || undefined,
          contact_info: clinicForm.contact_info,
          email: clinicForm.email || undefined,
          operating_hours: clinicForm.operating_hours || undefined,
          services_offered: clinicForm.services_offered,
          verified: true,
          is_active: true,
        })
      ).data;
    },
    onSuccess: () => {
      const msg =
        clinicModalMode === 'edit'
          ? 'Clinic details updated successfully.'
          : 'New partner clinic registered and verified.';
      setSuccessMsg(msg);
      toast({ variant: 'success', title: msg });
      setClinicModalMode(null);
      setEditingClinicId(null);
      setClinicFieldErrors({});
      setClinicServerError(null);
      invalidateAllGovernance();
    },
    onError: (err) => {
      setClinicServerError(getApiErrorMessage(err, 'Failed to save clinic'));
    },
  });

  const toggleClinicFlagsMutation = useMutation({
    mutationFn: async (params: {
      clinic_id: number;
      verified?: boolean;
      is_active?: boolean;
    }) => {
      return (
        await api.patch(`/admin/clinics/${params.clinic_id}`, {
          ...(params.verified !== undefined ? { verified: params.verified } : {}),
          ...(params.is_active !== undefined ? { is_active: params.is_active } : {}),
        })
      ).data;
    },
    onSuccess: () => {
      setActionError(null);
      setSuccessMsg('Clinic status updated.');
      toast({ variant: 'success', title: 'Clinic status updated' });
      invalidateAllGovernance();
    },
    onError: (err) => {
      setActionError(getApiErrorMessage(err, 'Failed to update clinic status'));
    },
  });

  const savePersonMutation = useMutation({
    mutationFn: async () => {
      if (personModalMode === 'edit' && editingPersonId) {
        return (
          await api.patch(`/admin/users/${editingPersonId}`, {
            full_name: personForm.full_name,
            email: personForm.email,
            phone_number: personForm.phone_number || null,
            role: personForm.role,
            license_number: personForm.role === 'vet' ? personForm.license_number || null : null,
            specialization: personForm.specialization || null,
            staff_permissions:
              personForm.role === 'staff' ? personForm.staff_permissions || null : null,
          })
        ).data;
      }
      return (
        await api.post('/admin/users', {
          full_name: personForm.full_name,
          email: personForm.email,
          password: personForm.password,
          phone_number: personForm.phone_number,
          role: personForm.role,
          clinic_id: Number(personForm.clinic_id),
          license_number: personForm.role === 'vet' ? personForm.license_number : undefined,
          specialization: personForm.specialization || undefined,
          staff_permissions:
            personForm.role === 'staff' ? personForm.staff_permissions || undefined : undefined,
        })
      ).data;
    },
    onSuccess: () => {
      const msg =
        personModalMode === 'edit'
          ? 'Personnel account updated.'
          : `${personForm.role === 'vet' ? 'Veterinarian' : 'Clinic staff'} account created and assigned.`;
      setSuccessMsg(msg);
      toast({ variant: 'success', title: msg });
      setPersonModalMode(null);
      setEditingPersonId(null);
      setPersonFieldErrors({});
      setPersonServerError(null);
      invalidateAllGovernance();
    },
    onError: (err) => {
      setPersonServerError(getApiErrorMessage(err, 'Failed to save personnel account'));
    },
  });

  const togglePersonActiveMutation = useMutation({
    mutationFn: async ({ user_id, is_active }: { user_id: number; is_active: boolean }) => {
      return (await api.patch(`/admin/users/${user_id}`, { is_active })).data;
    },
    onSuccess: () => {
      setActionError(null);
      setSuccessMsg('Account activation status updated.');
      toast({ variant: 'success', title: 'Account status updated' });
      invalidateAllGovernance();
    },
    onError: (err) => {
      setActionError(getApiErrorMessage(err, 'Failed to update account status'));
    },
  });

  const createAssignmentMutation = useMutation({
    mutationFn: async () => {
      if (!assignTarget) return;
      return (
        await api.post('/admin/assignments', {
          user_id: assignTarget.user_id,
          clinic_id: Number(assignClinicId),
          is_primary: assignIsPrimary,
        })
      ).data;
    },
    onSuccess: () => {
      setAssignTarget(null);
      setAssignClinicId('');
      setAssignError(null);
      setSuccessMsg('Clinic assignment recorded.');
      toast({ variant: 'success', title: 'Clinic assignment recorded' });
      invalidateAllGovernance();
    },
    onError: (err) => {
      setAssignError(getApiErrorMessage(err, 'Could not assign clinic'));
    },
  });

  const endAssignmentMutation = useMutation({
    mutationFn: async (params: { role: 'vet' | 'staff'; assignment_id: number }) => {
      return (await api.patch('/admin/assignments', params)).data;
    },
    onSuccess: () => {
      setActionError(null);
      setSuccessMsg('Clinic assignment ended (history preserved).');
      toast({ variant: 'info', title: 'Clinic assignment ended' });
      invalidateAllGovernance();
    },
    onError: (err) => {
      setActionError(getApiErrorMessage(err, 'Failed to end clinic assignment'));
    },
  });

  const assignApptVetMutation = useMutation({
    mutationFn: async ({ appt_id, vet_id }: { appt_id: number; vet_id: number | null }) => {
      return (await api.patch(`/appointments/${appt_id}/assign-vet`, { attending_vet_id: vet_id }))
        .data;
    },
    onSuccess: () => {
      setActionError(null);
      setSuccessMsg('Appointment veterinarian updated.');
      toast({ variant: 'success', title: 'Appointment doctor assigned' });
      queryClient.invalidateQueries({ queryKey: ['admin-appointments-list'] });
    },
    onError: (err) => {
      setActionError(getApiErrorMessage(err, 'Failed to assign veterinarian to appointment'));
    },
  });

  const q = searchText.trim().toLowerCase();
  const filteredClinics = clinics.filter(
    (c) =>
      !q ||
      c.clinic_name.toLowerCase().includes(q) ||
      c.location.toLowerCase().includes(q) ||
      (c.email || '').toLowerCase().includes(q)
  );

  const staffList = personnel.filter(
    (u) =>
      u.role === 'staff' &&
      (!q ||
        u.full_name.toLowerCase().includes(q) ||
        u.email.toLowerCase().includes(q) ||
        (u.clinic_name || '').toLowerCase().includes(q))
  );

  const vetsList = personnel.filter(
    (u) =>
      u.role === 'vet' &&
      (!q ||
        u.full_name.toLowerCase().includes(q) ||
        u.email.toLowerCase().includes(q) ||
        (u.license_number || '').toLowerCase().includes(q))
  );

  const activeClinics = clinics.filter((c) => c.is_active !== false);
  const activeClinicOptions = useMemo(
    () =>
      activeClinics.map((c) => ({
        value: String(c.clinic_id),
        label: c.clinic_name,
        subLabel: c.location,
      })),
    [activeClinics]
  );

  const openCreateClinic = () => {
    setClinicModalMode('create');
    setEditingClinicId(null);
    setClinicFieldErrors({});
    setClinicServerError(null);
    setClinicForm({
      clinic_name: '',
      street_address: '',
      city_municipality: '',
      province_region: '',
      contact_info: '',
      email: '',
      operating_hours: 'Mon-Sat 8:00 AM - 6:00 PM',
      services_offered: 'General Consultation, Annual Vaccination, Deworming & Parasite Control',
    });
  };

  const openEditClinic = (c: Clinic) => {
    setClinicModalMode('edit');
    setEditingClinicId(c.clinic_id);
    setClinicFieldErrors({});
    setClinicServerError(null);
    const [cityPart = '', ...provParts] = c.location.split(',');
    setClinicForm({
      clinic_name: c.clinic_name,
      street_address: c.address_detail || '',
      city_municipality: cityPart.trim(),
      province_region: provParts.join(',').trim(),
      contact_info: c.contact_info,
      email: c.email || '',
      operating_hours: c.operating_hours || 'Mon-Sat 8:00 AM - 6:00 PM',
      services_offered: c.services_offered,
    });
  };

  const openCreatePerson = (role: 'vet' | 'staff') => {
    setPersonModalMode('create');
    setEditingPersonId(null);
    setPersonFieldErrors({});
    setPersonServerError(null);
    setPersonForm({
      full_name: '',
      email: '',
      password: '',
      phone_number: '',
      role,
      clinic_id: activeClinics[0] ? String(activeClinics[0].clinic_id) : '',
      license_number: '',
      specialization: '',
      staff_permissions: 'appointments:manage, patients:read, patients:weight',
    });
  };

  const openEditPerson = (u: User) => {
    setPersonModalMode('edit');
    setEditingPersonId(u.user_id);
    setPersonFieldErrors({});
    setPersonServerError(null);
    setPersonForm({
      full_name: u.full_name,
      email: u.email,
      password: '',
      phone_number: u.phone_number || '',
      role: u.role === 'vet' ? 'vet' : 'staff',
      clinic_id: u.clinic_id ? String(u.clinic_id) : '',
      license_number: u.license_number || '',
      specialization: u.specialization || '',
      staff_permissions: u.staff_permissions || '',
    });
  };

  const handleClinicSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setClinicFieldErrors({});
    setClinicServerError(null);
    const schema = clinicModalMode === 'edit' ? clinicUpdateSchema : clinicCreateSchema;
    const parsed = schema.safeParse({
      clinic_name: clinicForm.clinic_name,
      location: composedLocation,
      address_detail: clinicForm.street_address.trim() || undefined,
      contact_info: clinicForm.contact_info,
      email: clinicForm.email.trim() || undefined,
      operating_hours: clinicForm.operating_hours.trim() || undefined,
      services_offered: clinicForm.services_offered,
    });
    if (!parsed.success) {
      setClinicFieldErrors(extractZodFieldErrors(parsed.error));
      return;
    }
    saveClinicMutation.mutate();
  };

  const handlePersonSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setPersonFieldErrors({});
    setPersonServerError(null);

    if (personModalMode === 'edit') {
      const parsed = adminUpdatePersonnelSchema.safeParse({
        full_name: personForm.full_name,
        email: personForm.email,
        phone_number: personForm.phone_number || undefined,
        role: personForm.role,
        license_number: personForm.role === 'vet' ? personForm.license_number || undefined : undefined,
        specialization: personForm.specialization || undefined,
        staff_permissions: personForm.staff_permissions || undefined,
      });
      if (!parsed.success) {
        setPersonFieldErrors(extractZodFieldErrors(parsed.error));
        return;
      }
    } else {
      const parsed = adminCreatePersonnelSchema.safeParse({
        ...personForm,
        clinic_id: personForm.clinic_id ? Number(personForm.clinic_id) : undefined,
      });
      if (!parsed.success) {
        setPersonFieldErrors(extractZodFieldErrors(parsed.error));
        return;
      }
    }
    savePersonMutation.mutate();
  };

  return (
    <div className="w-full max-w-6xl mx-auto px-[clamp(0.75rem,3vw,1.5rem)] py-[clamp(1rem,2.5vh,1.75rem)] space-y-5 overflow-x-hidden">
      <div className="flex flex-col sm:flex-row justify-between sm:items-center gap-3">
        <div>
          <h1 className="text-[clamp(1.25rem,4vw,1.75rem)] font-bold text-slate-900 leading-tight">
            Admin System Overview &amp; Clinic Governance
          </h1>
          <p className="text-xs text-slate-500">
            Real-time platform KPIs, veterinary facilities, personnel permissions, and multi-clinic
            assignments.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="outline" onClick={() => openCreatePerson('staff')}>
            <UserPlus className="h-3.5 w-3.5" /> Add Staff
          </Button>
          <Button size="sm" variant="outline" onClick={() => openCreatePerson('vet')}>
            <Stethoscope className="h-3.5 w-3.5" /> Add Veterinarian
          </Button>
          <Button size="sm" onClick={openCreateClinic}>
            <Plus className="h-4 w-4" /> Register Clinic
          </Button>
        </div>
      </div>

      {/* Live Real-Data Admin KPI Overview */}
      <AdminStatsOverview />

      {successMsg && (
        <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-800 flex items-center justify-between">
          <span className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
            {successMsg}
          </span>
          <button
            type="button"
            className="text-[11px] font-semibold underline cursor-pointer"
            onClick={() => setSuccessMsg(null)}
          >
            Dismiss
          </button>
        </div>
      )}

      {actionError && (
        <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700 flex items-center gap-2">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{actionError}</span>
        </div>
      )}

      {/* Navigation Tabs + Search */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-200 pb-2">
        <div className="flex flex-wrap gap-1.5 text-xs">
          {[
            { id: 'clinics' as const, label: `Clinics (${clinics.length})`, icon: Building2 },
            { id: 'staff' as const, label: `Clinic Staff (${staffList.length})`, icon: Users },
            { id: 'vets' as const, label: `Veterinarians (${vetsList.length})`, icon: Stethoscope },
          ].map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={cn(
                  'px-3.5 py-2 rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors',
                  active
                    ? 'bg-emerald-600 text-white font-semibold'
                    : 'text-slate-600 hover:bg-slate-100'
                )}
              >
                <Icon className="h-3.5 w-3.5" />
                {tab.label}
              </button>
            );
          })}
        </div>

        <div className="relative w-full sm:w-64">
          <Search className="h-3.5 w-3.5 text-slate-400 absolute left-2.5 top-2.5" />
          <Input
            value={searchText}
            onChange={(e) => setSearchText(e.target.value)}
            placeholder="Filter by name, email, city..."
            className="pl-8 h-9 text-xs bg-white"
          />
        </div>
      </div>

      {activeTab === 'clinics' && (
        <ClinicsManagementTab
          clinics={filteredClinics}
          isLoading={clinicsLoading}
          onViewDetails={setDetailClinic}
          onEditClinic={openEditClinic}
          onToggleFlags={(params) => toggleClinicFlagsMutation.mutate(params)}
        />
      )}

      {activeTab === 'staff' && (
        <PersonnelManagementTab
          role="staff"
          personnel={staffList}
          isLoading={personnelLoading}
          staffAssignments={assignmentsData?.staffAssignments ?? []}
          onCreatePerson={() => openCreatePerson('staff')}
          onEditPerson={openEditPerson}
          onAssignClinic={(u) => {
            setAssignTarget(u);
            setAssignClinicId(activeClinics[0] ? String(activeClinics[0].clinic_id) : '');
            setAssignError(null);
          }}
          onToggleActive={(params) => togglePersonActiveMutation.mutate(params)}
          onEndAssignment={(params) => endAssignmentMutation.mutate(params)}
        />
      )}

      {activeTab === 'vets' && (
        <PersonnelManagementTab
          role="vet"
          personnel={vetsList}
          isLoading={personnelLoading}
          vetAssignments={assignmentsData?.vetAssignments ?? []}
          appointments={appointments}
          onCreatePerson={() => openCreatePerson('vet')}
          onEditPerson={openEditPerson}
          onAssignClinic={(u) => {
            setAssignTarget(u);
            setAssignClinicId(activeClinics[0] ? String(activeClinics[0].clinic_id) : '');
            setAssignError(null);
          }}
          onToggleActive={(params) => togglePersonActiveMutation.mutate(params)}
          onEndAssignment={(params) => endAssignmentMutation.mutate(params)}
          onAssignAppointmentVet={(params) => assignApptVetMutation.mutate(params)}
        />
      )}

      {/* Clinic Details Dialog */}
      <Dialog open={!!detailClinic} onOpenChange={(o) => !o && setDetailClinic(null)}>
        <DialogContent className="w-[min(calc(100vw-2rem),32rem)] max-h-[85dvh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{detailClinic?.clinic_name}</DialogTitle>
          </DialogHeader>
          {detailClinic && (
            <div className="space-y-2.5 text-xs">
              <p><strong>City / Region:</strong> {detailClinic.location}</p>
              <p><strong>Street Address:</strong> {detailClinic.address_detail || 'Not provided'}</p>
              <p><strong>Contact Phone:</strong> {detailClinic.contact_info}</p>
              <p><strong>Email:</strong> {detailClinic.email || 'Not provided'}</p>
              <p><strong>Operating Hours:</strong> {detailClinic.operating_hours || 'Standard'}</p>
              <p><strong>Services:</strong> {detailClinic.services_offered}</p>
              <p>
                <strong>Counts:</strong> {detailClinic.vet_count ?? 0} Vets •{' '}
                {detailClinic.staff_count ?? 0} Staff • {detailClinic.total_appointments ?? 0} Total
                Appointments
              </p>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Clinic Create / Edit Dialog */}
      <Dialog open={!!clinicModalMode} onOpenChange={(o) => !o && setClinicModalMode(null)}>
        <DialogContent className="w-[min(calc(100vw-2rem),34rem)] max-h-[85dvh] overflow-y-auto">
          <DialogHeader className="sticky top-0 z-10 bg-white/95 backdrop-blur-sm pb-2 border-b border-slate-100">
            <DialogTitle>
              {clinicModalMode === 'edit' ? 'Edit Clinic Information' : 'Register Partner Clinic'}
            </DialogTitle>
          </DialogHeader>

          {clinicServerError && (
            <div className="p-2.5 rounded-lg bg-red-50 border border-red-200 text-red-700 text-xs flex items-center gap-2">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{clinicServerError}</span>
            </div>
          )}

          <form onSubmit={handleClinicSubmit} noValidate className="space-y-3 text-xs">
            <div className="space-y-1">
              <FieldLabel required htmlFor="clinic-name">Facility Name</FieldLabel>
              <Input
                id="clinic-name"
                value={clinicForm.clinic_name}
                onChange={(e) => setClinicForm({ ...clinicForm, clinic_name: e.target.value })}
                placeholder="e.g. Healthy Paws Animal Clinic"
                className={fieldErrorClass(Boolean(clinicFieldErrors.clinic_name))}
              />
              <FieldError message={clinicFieldErrors.clinic_name} />
            </div>

            <div className="space-y-1">
              <FieldLabel optional htmlFor="clinic-street">Street / Building Address</FieldLabel>
              <Input
                id="clinic-street"
                value={clinicForm.street_address}
                onChange={(e) => setClinicForm({ ...clinicForm, street_address: e.target.value })}
                placeholder="e.g. Unit 2B, Magnolia St."
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <FieldLabel required htmlFor="clinic-city">City / Municipality</FieldLabel>
                <Input
                  id="clinic-city"
                  value={clinicForm.city_municipality}
                  onChange={(e) =>
                    setClinicForm({ ...clinicForm, city_municipality: e.target.value })
                  }
                  placeholder="e.g. Naga City"
                  className={fieldErrorClass(Boolean(clinicFieldErrors.location))}
                />
                <FieldError message={clinicFieldErrors.location} />
              </div>
              <div className="space-y-1">
                <FieldLabel optional htmlFor="clinic-province">Province / Region</FieldLabel>
                <Input
                  id="clinic-province"
                  value={clinicForm.province_region}
                  onChange={(e) =>
                    setClinicForm({ ...clinicForm, province_region: e.target.value })
                  }
                  placeholder="e.g. Camarines Sur"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <FieldLabel required htmlFor="clinic-contact">Contact Number</FieldLabel>
                <Input
                  id="clinic-contact"
                  value={clinicForm.contact_info}
                  onChange={(e) => setClinicForm({ ...clinicForm, contact_info: e.target.value })}
                  placeholder="+63 917 555 0100"
                  className={fieldErrorClass(Boolean(clinicFieldErrors.contact_info))}
                />
                <FieldError message={clinicFieldErrors.contact_info} />
              </div>
              <div className="space-y-1">
                <FieldLabel optional htmlFor="clinic-email">Clinic Email</FieldLabel>
                <Input
                  id="clinic-email"
                  type="email"
                  value={clinicForm.email}
                  onChange={(e) => setClinicForm({ ...clinicForm, email: e.target.value })}
                  placeholder="desk@clinic.vet"
                  className={fieldErrorClass(Boolean(clinicFieldErrors.email))}
                />
                <FieldError message={clinicFieldErrors.email} />
              </div>
            </div>

            <div className="space-y-1">
              <FieldLabel optional>Operating Hours</FieldLabel>
              <Combobox
                value={clinicForm.operating_hours}
                onChange={(val) => setClinicForm({ ...clinicForm, operating_hours: val })}
                options={OPERATING_HOURS_PRESETS}
                allowCustom
                customActionLabel="Use custom schedule"
                placeholder="Select operating hours..."
              />
            </div>

            <div className="space-y-1">
              <FieldLabel required>Services Offered</FieldLabel>
              <MultiSelect
                values={parseCsvList(clinicForm.services_offered)}
                onChange={(vals) =>
                  setClinicForm({ ...clinicForm, services_offered: joinCsvList(vals) })
                }
                options={CLINIC_SERVICE_PRESETS}
                placeholder="Choose clinic services..."
                invalid={Boolean(clinicFieldErrors.services_offered)}
              />
              <FieldError message={clinicFieldErrors.services_offered} />
            </div>

            <div className="sticky bottom-0 z-10 bg-white/95 backdrop-blur-sm flex justify-end gap-2 pt-3 pb-1 border-t border-slate-100">
              <Button type="button" variant="outline" size="sm" onClick={() => setClinicModalMode(null)}>
                Cancel
              </Button>
              <Button type="submit" size="sm" disabled={saveClinicMutation.isPending}>
                {saveClinicMutation.isPending ? 'Saving...' : 'Save Clinic'}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* Personnel Create / Edit Dialog */}
      <Dialog open={!!personModalMode} onOpenChange={(o) => !o && setPersonModalMode(null)}>
        <DialogContent className="w-[min(calc(100vw-2rem),32rem)] max-h-[85dvh] overflow-y-auto">
          <DialogHeader className="sticky top-0 z-10 bg-white/95 backdrop-blur-sm pb-2 border-b border-slate-100">
            <DialogTitle>
              {personModalMode === 'edit'
                ? 'Edit Personnel Account'
                : personForm.role === 'vet'
                ? 'Add Veterinarian'
                : 'Add Clinic Staff'}
            </DialogTitle>
          </DialogHeader>

          {personServerError && (
            <div className="p-2.5 rounded-lg bg-red-50 border border-red-200 text-red-700 text-xs flex items-center gap-2">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{personServerError}</span>
            </div>
          )}

          <form onSubmit={handlePersonSubmit} noValidate className="space-y-3 text-xs">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <FieldLabel required htmlFor="person-name">Full Name</FieldLabel>
                <Input
                  id="person-name"
                  value={personForm.full_name}
                  onChange={(e) => setPersonForm({ ...personForm, full_name: e.target.value })}
                  className={fieldErrorClass(Boolean(personFieldErrors.full_name))}
                />
                <FieldError message={personFieldErrors.full_name} />
              </div>
              <div className="space-y-1">
                <FieldLabel required htmlFor="person-email">Email</FieldLabel>
                <Input
                  id="person-email"
                  type="email"
                  value={personForm.email}
                  onChange={(e) => setPersonForm({ ...personForm, email: e.target.value })}
                  className={fieldErrorClass(Boolean(personFieldErrors.email))}
                />
                <FieldError message={personFieldErrors.email} />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <FieldLabel
                  required={personModalMode === 'create'}
                  optional={personModalMode === 'edit'}
                  htmlFor="person-phone"
                >
                  Phone Number
                </FieldLabel>
                <Input
                  id="person-phone"
                  value={personForm.phone_number}
                  onChange={(e) => setPersonForm({ ...personForm, phone_number: e.target.value })}
                  placeholder="+63 917 555 0105"
                  className={fieldErrorClass(Boolean(personFieldErrors.phone_number))}
                />
                <FieldError message={personFieldErrors.phone_number} />
              </div>

              {personModalMode === 'create' && (
                <div className="space-y-1">
                  <FieldLabel required htmlFor="person-password">Temporary Password</FieldLabel>
                  <PasswordInput
                    id="person-password"
                    showStrength
                    value={personForm.password}
                    onChange={(e) => setPersonForm({ ...personForm, password: e.target.value })}
                    className={fieldErrorClass(Boolean(personFieldErrors.password))}
                  />
                  <FieldError message={personFieldErrors.password} />
                </div>
              )}
            </div>

            {personModalMode === 'create' && (
              <div className="space-y-1">
                <FieldLabel required>Initial Assigned Clinic</FieldLabel>
                <Combobox
                  value={personForm.clinic_id}
                  onChange={(val) => setPersonForm({ ...personForm, clinic_id: val })}
                  options={activeClinicOptions}
                  placeholder="Search active clinic..."
                  searchPlaceholder="Type clinic name or city..."
                  invalid={Boolean(personFieldErrors.clinic_id)}
                />
                <FieldError message={personFieldErrors.clinic_id} />
              </div>
            )}

            {personForm.role === 'vet' ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <FieldLabel required htmlFor="person-license">License Number</FieldLabel>
                  <Input
                    id="person-license"
                    value={personForm.license_number}
                    onChange={(e) =>
                      setPersonForm({ ...personForm, license_number: e.target.value })
                    }
                    className={fieldErrorClass(Boolean(personFieldErrors.license_number))}
                  />
                  <FieldError message={personFieldErrors.license_number} />
                </div>
                <div className="space-y-1">
                  <FieldLabel optional htmlFor="person-spec">Specialization</FieldLabel>
                  <Input
                    id="person-spec"
                    value={personForm.specialization}
                    onChange={(e) =>
                      setPersonForm({ ...personForm, specialization: e.target.value })
                    }
                    placeholder="e.g. Small Animal Medicine"
                  />
                </div>
              </div>
            ) : (
              <div className="space-y-3">
                <div className="space-y-1">
                  <FieldLabel optional htmlFor="person-role-title">Role Title</FieldLabel>
                  <Input
                    id="person-role-title"
                    value={personForm.specialization}
                    onChange={(e) =>
                      setPersonForm({ ...personForm, specialization: e.target.value })
                    }
                    placeholder="Front-Desk Operations"
                  />
                </div>
                <div className="space-y-1">
                  <FieldLabel optional>Staff Permissions</FieldLabel>
                  <MultiSelect
                    values={parseCsvList(personForm.staff_permissions)}
                    onChange={(vals) =>
                      setPersonForm({ ...personForm, staff_permissions: joinCsvList(vals) })
                    }
                    options={STAFF_PERMISSION_PRESETS}
                    placeholder="Select staff permissions..."
                  />
                </div>
              </div>
            )}

            <div className="sticky bottom-0 z-10 bg-white/95 backdrop-blur-sm flex justify-end gap-2 pt-3 pb-1 border-t border-slate-100">
              <Button type="button" variant="outline" size="sm" onClick={() => setPersonModalMode(null)}>
                Cancel
              </Button>
              <Button type="submit" size="sm" disabled={savePersonMutation.isPending}>
                {savePersonMutation.isPending ? 'Saving...' : 'Save Account'}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* Assign Personnel to Clinic Modal */}
      <Dialog open={!!assignTarget} onOpenChange={(o) => !o && setAssignTarget(null)}>
        <DialogContent className="w-[min(calc(100vw-2rem),28rem)]">
          <DialogHeader>
            <DialogTitle>Assign Clinic — {assignTarget?.full_name}</DialogTitle>
          </DialogHeader>

          {assignError && (
            <div className="p-2.5 rounded-lg bg-red-50 border border-red-200 text-red-700 text-xs flex items-center gap-2">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{assignError}</span>
            </div>
          )}

          <div className="space-y-3 text-xs">
            <div className="space-y-1">
              <FieldLabel required>Active Clinic</FieldLabel>
              <Combobox
                value={assignClinicId}
                onChange={setAssignClinicId}
                options={activeClinicOptions}
                placeholder="Search active clinic..."
                searchPlaceholder="Type clinic name or city..."
              />
            </div>

            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={assignIsPrimary}
                onChange={(e) => setAssignIsPrimary(e.target.checked)}
                className="rounded border-slate-300"
              />
              <span>Set as primary clinic</span>
            </label>

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
              <Button type="button" variant="outline" size="sm" onClick={() => setAssignTarget(null)}>
                Cancel
              </Button>
              <Button
                type="button"
                size="sm"
                disabled={!assignClinicId || createAssignmentMutation.isPending}
                onClick={() => createAssignmentMutation.mutate()}
              >
                {createAssignmentMutation.isPending ? 'Assigning...' : 'Confirm Assignment'}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
