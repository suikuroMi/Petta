'use client';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, getApiErrorMessage } from '@/lib/api';
import {
  adminCreatePersonnelSchema,
  adminUpdatePersonnelSchema,
  clinicCreateSchema,
  clinicUpdateSchema,
  extractZodFieldErrors,
} from '@/lib/validations';
import type {
  Appointment,
  Clinic,
  ClinicStaffAssignment,
  User,
  VetClinicAssignment,
} from '@/types';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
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
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { FieldError, FieldLabel, fieldErrorClass } from '@/components/ui/field-label';
import {
  AlertCircle,
  Building2,
  CheckCircle2,
  Eye,
  Pencil,
  Plus,
  Search,
  Stethoscope,
  UserPlus,
  Users,
  XCircle,
} from 'lucide-react';
import { cn } from '@/lib/utils';

type GovernanceTab = 'clinics' | 'staff' | 'vets';

interface AssignmentsResponse {
  staffAssignments: ClinicStaffAssignment[];
  vetAssignments: VetClinicAssignment[];
}

export default function AdminClinicsGovernancePage() {
  const queryClient = useQueryClient();
  const [activeTab, setActiveTab] = useState<GovernanceTab>('clinics');
  const [searchText, setSearchText] = useState('');
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  // Clinic Create/Edit/Details Modal State
  const [clinicModalMode, setClinicModalMode] = useState<'create' | 'edit' | null>(null);
  const [editingClinicId, setEditingClinicId] = useState<number | null>(null);
  const [detailClinic, setDetailClinic] = useState<Clinic | null>(null);
  const [clinicForm, setClinicForm] = useState({
    clinic_name: '',
    location: '',
    address_detail: '',
    contact_info: '',
    email: '',
    operating_hours: 'Mon-Sat 08:30 AM - 05:30 PM',
    services_offered: 'Routine Vaccination Booster, Deworming Treatment, General Clinical Checkup',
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
    staff_permissions: 'manage_appointments, record_weights, review_alerts',
  });
  const [personFieldErrors, setPersonFieldErrors] = useState<Record<string, string>>({});
  const [personServerError, setPersonServerError] = useState<string | null>(null);

  // Clinic Assignment Modal State
  const [assignTarget, setAssignTarget] = useState<User | null>(null);
  const [assignClinicId, setAssignClinicId] = useState('');
  const [assignIsPrimary, setAssignIsPrimary] = useState(true);
  const [assignError, setAssignError] = useState<string | null>(null);

  // Queries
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
    queryClient.invalidateQueries({ queryKey: ['audit-logs'] });
  };

  // Clinic Mutations
  const saveClinicMutation = useMutation({
    mutationFn: async () => {
      if (clinicModalMode === 'edit' && editingClinicId) {
        return (
          await api.patch(`/admin/clinics/${editingClinicId}`, {
            clinic_name: clinicForm.clinic_name,
            location: clinicForm.location,
            address_detail: clinicForm.address_detail || null,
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
          location: clinicForm.location,
          address_detail: clinicForm.address_detail || undefined,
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
      setSuccessMsg(
        clinicModalMode === 'edit'
          ? 'Clinic details updated successfully.'
          : 'New partner clinic registered and verified.'
      );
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
      invalidateAllGovernance();
    },
    onError: (err) => {
      setActionError(getApiErrorMessage(err, 'Failed to update clinic status'));
    },
  });

  // Personnel Mutations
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
      setSuccessMsg(
        personModalMode === 'edit'
          ? 'Personnel account updated.'
          : `${personForm.role === 'vet' ? 'Veterinarian' : 'Clinic staff'} account created and assigned.`
      );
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
  const staffAssignments = assignmentsData?.staffAssignments ?? [];
  const vetAssignments = assignmentsData?.vetAssignments ?? [];

  const openCreateClinic = () => {
    setClinicModalMode('create');
    setEditingClinicId(null);
    setClinicFieldErrors({});
    setClinicServerError(null);
    setClinicForm({
      clinic_name: '',
      location: '',
      address_detail: '',
      contact_info: '',
      email: '',
      operating_hours: 'Mon-Sat 08:30 AM - 05:30 PM',
      services_offered: 'Routine Vaccination Booster, Deworming Treatment, General Clinical Checkup',
    });
  };

  const openEditClinic = (c: Clinic) => {
    setClinicModalMode('edit');
    setEditingClinicId(c.clinic_id);
    setClinicFieldErrors({});
    setClinicServerError(null);
    setClinicForm({
      clinic_name: c.clinic_name,
      location: c.location,
      address_detail: c.address_detail || '',
      contact_info: c.contact_info,
      email: c.email || '',
      operating_hours: c.operating_hours || 'Mon-Sat 08:30 AM - 05:30 PM',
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
      staff_permissions: 'manage_appointments, record_weights, review_alerts',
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
      ...clinicForm,
      email: clinicForm.email.trim() || undefined,
      address_detail: clinicForm.address_detail.trim() || undefined,
      operating_hours: clinicForm.operating_hours.trim() || undefined,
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
            Clinic, Staff &amp; Veterinarian Governance
          </h1>
          <p className="text-xs text-slate-500">
            Manage veterinary facilities, clinic personnel permissions, multi-clinic assignments,
            and appointment doctor rosters.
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

      {/* TAB 1: CLINICS */}
      {activeTab === 'clinics' && (
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-base">Registered Veterinary Facilities</CardTitle>
          </CardHeader>
          <CardContent>
            {clinicsLoading ? (
              <div className="py-6 text-center text-xs text-slate-500">Loading clinics...</div>
            ) : (
              <>
                <div className="lg:hidden space-y-3">
                  {filteredClinics.map((clinic) => (
                    <div
                      key={clinic.clinic_id}
                      className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/50 space-y-2.5 text-xs"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="font-bold text-slate-900">
                            #{clinic.clinic_id} {clinic.clinic_name}
                          </div>
                          <div className="text-xs text-slate-600">
                            {clinic.location} • {clinic.contact_info}
                          </div>
                          {clinic.email && (
                            <div className="text-xs text-slate-500">{clinic.email}</div>
                          )}
                        </div>
                        <div className="flex flex-col items-end gap-1 shrink-0">
                          {clinic.verified ? (
                            <Badge variant="default">Verified</Badge>
                          ) : (
                            <Badge
                              variant="outline"
                              className="bg-amber-50 text-amber-700 border-amber-200"
                            >
                              Pending
                            </Badge>
                          )}
                          <Badge
                            variant="outline"
                            className={
                              clinic.is_active !== false
                                ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                : 'bg-red-50 text-red-700 border-red-200'
                            }
                          >
                            {clinic.is_active !== false ? 'Active' : 'Inactive'}
                          </Badge>
                        </div>
                      </div>
                      <p className="text-xs text-slate-600 line-clamp-2">
                        {clinic.services_offered}
                      </p>
                      <div className="text-xs text-slate-500 flex flex-wrap gap-x-3 gap-y-1">
                        <span>{clinic.operating_hours || 'Mon-Sat 08:30 AM - 05:30 PM'}</span>
                        <span>
                          {clinic.vet_count ?? 0} {clinic.vet_count === 1 ? 'Vet' : 'Vets'} • {clinic.staff_count ?? 0} Staff
                        </span>
                      </div>
                      <div className="flex flex-wrap gap-1.5 pt-1">
                        <Button
                          size="sm"
                          variant="outline"
                          className="text-xs"
                          onClick={() => setDetailClinic(clinic)}
                        >
                          <Eye className="h-3.5 w-3.5" /> Details
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          className="text-xs"
                          onClick={() => openEditClinic(clinic)}
                        >
                          <Pencil className="h-3.5 w-3.5" /> Edit
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          className="text-xs"
                          onClick={() =>
                            toggleClinicFlagsMutation.mutate({
                              clinic_id: clinic.clinic_id,
                              verified: !clinic.verified,
                            })
                          }
                        >
                          {clinic.verified ? 'Unverify' : 'Verify'}
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          className={cn(
                            'text-xs',
                            clinic.is_active !== false
                              ? 'text-red-600 border-red-200 hover:bg-red-50'
                              : 'text-emerald-700 border-emerald-200 hover:bg-emerald-50'
                          )}
                          onClick={() =>
                            toggleClinicFlagsMutation.mutate({
                              clinic_id: clinic.clinic_id,
                              is_active: clinic.is_active === false,
                            })
                          }
                        >
                          {clinic.is_active !== false ? 'Deactivate' : 'Activate'}
                        </Button>
                      </div>
                    </div>
                  ))}
                </div>
                <div className="hidden lg:block">
                  <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Facility</TableHead>
                    <TableHead>Location &amp; Contact</TableHead>
                    <TableHead>Hours</TableHead>
                    <TableHead>Personnel</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="text-right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filteredClinics.map((clinic) => (
                    <TableRow key={clinic.clinic_id}>
                      <TableCell className="text-xs">
                        <div className="font-bold text-slate-900">
                          #{clinic.clinic_id} {clinic.clinic_name}
                        </div>
                        <div className="text-[11px] text-slate-500 truncate max-w-[14rem]">
                          {clinic.services_offered}
                        </div>
                      </TableCell>
                      <TableCell className="text-xs">
                        <div>{clinic.location}</div>
                        <div className="text-[11px] text-slate-500">{clinic.contact_info}</div>
                        {clinic.email && (
                          <div className="text-[11px] text-slate-400">{clinic.email}</div>
                        )}
                      </TableCell>
                      <TableCell className="text-[11px] text-slate-600">
                        {clinic.operating_hours || 'Mon-Sat 08:30 AM - 05:30 PM'}
                      </TableCell>
                      <TableCell className="text-[11px] text-slate-600">
                        {clinic.vet_count ?? 0} {clinic.vet_count === 1 ? 'Vet' : 'Vets'} • {clinic.staff_count ?? 0} Staff
                      </TableCell>
                      <TableCell className="space-y-1">
                        <div>
                          {clinic.verified ? (
                            <Badge variant="default">Verified</Badge>
                          ) : (
                            <Badge
                              variant="outline"
                              className="bg-amber-50 text-amber-700 border-amber-200"
                            >
                              Pending
                            </Badge>
                          )}
                        </div>
                        <div>
                          {clinic.is_active !== false ? (
                            <Badge
                              variant="outline"
                              className="bg-emerald-50 text-emerald-700 border-emerald-200 text-[10px]"
                            >
                              Active
                            </Badge>
                          ) : (
                            <Badge
                              variant="outline"
                              className="bg-red-50 text-red-700 border-red-200 text-[10px]"
                            >
                              Inactive
                            </Badge>
                          )}
                        </div>
                      </TableCell>
                      <TableCell className="text-right">
                        <div className="flex flex-wrap justify-end gap-1.5">
                          <Button
                            size="sm"
                            variant="outline"
                            className="h-7 text-[11px]"
                            onClick={() => setDetailClinic(clinic)}
                          >
                            <Eye className="h-3 w-3" /> Details
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            className="h-7 text-[11px]"
                            onClick={() => openEditClinic(clinic)}
                          >
                            <Pencil className="h-3 w-3" /> Edit
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            className="h-7 text-[11px]"
                            onClick={() =>
                              toggleClinicFlagsMutation.mutate({
                                clinic_id: clinic.clinic_id,
                                verified: !clinic.verified,
                              })
                            }
                          >
                            {clinic.verified ? 'Unverify' : 'Verify'}
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            className={cn(
                              'h-7 text-[11px]',
                              clinic.is_active !== false
                                ? 'text-red-600 border-red-200 hover:bg-red-50'
                                : 'text-emerald-700 border-emerald-200 hover:bg-emerald-50'
                            )}
                            onClick={() =>
                              toggleClinicFlagsMutation.mutate({
                                clinic_id: clinic.clinic_id,
                                is_active: clinic.is_active === false,
                              })
                            }
                          >
                            {clinic.is_active !== false ? (
                              <>
                                <XCircle className="h-3 w-3" /> Deactivate
                              </>
                            ) : (
                              <>
                                <CheckCircle2 className="h-3 w-3" /> Activate
                              </>
                            )}
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
                </div>
              </>
            )}
          </CardContent>
        </Card>
      )}

      {/* TAB 2: CLINIC STAFF */}
      {activeTab === 'staff' && (
        <div className="space-y-4">
          <Card>
            <CardHeader className="pb-3 flex flex-row items-center justify-between">
              <CardTitle className="text-base">Clinic Staff Accounts</CardTitle>
              <Button size="sm" onClick={() => openCreatePerson('staff')}>
                <Plus className="h-3.5 w-3.5" /> Add Staff Member
              </Button>
            </CardHeader>
            <CardContent>
              {personnelLoading ? (
                <div className="py-6 text-center text-xs text-slate-500">Loading staff...</div>
              ) : (
                <>
                  <div className="lg:hidden space-y-3">
                    {staffList.map((staff) => (
                      <div
                        key={staff.user_id}
                        className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/50 space-y-2 text-xs"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <div className="font-bold text-slate-900">{staff.full_name}</div>
                            <div className="text-slate-600">{staff.email}</div>
                            {staff.phone_number && (
                              <div className="text-slate-500">{staff.phone_number}</div>
                            )}
                          </div>
                          <Badge
                            variant="outline"
                            className={
                              staff.is_active !== false
                                ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                : 'bg-red-50 text-red-700 border-red-200'
                            }
                          >
                            {staff.is_active !== false ? 'Active' : 'Inactive'}
                          </Badge>
                        </div>
                        <div className="flex flex-wrap gap-1">
                          {staff.assigned_clinics && staff.assigned_clinics.length > 0 ? (
                            staff.assigned_clinics.map((ac) => (
                              <Badge key={ac.clinic_id} variant="outline" className="text-xs">
                                {ac.clinic_name}
                                {ac.is_primary ? ' (Primary)' : ''}
                              </Badge>
                            ))
                          ) : (
                            <span className="text-slate-400">Unassigned</span>
                          )}
                        </div>
                        <div className="flex flex-wrap gap-1.5 pt-1">
                          <Button
                            size="sm"
                            variant="outline"
                            className="text-xs"
                            onClick={() => openEditPerson(staff)}
                          >
                            <Pencil className="h-3.5 w-3.5" /> Edit
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            className="text-xs"
                            disabled={staff.is_active === false}
                            onClick={() => {
                              setAssignTarget(staff);
                              setAssignClinicId(
                                activeClinics[0] ? String(activeClinics[0].clinic_id) : ''
                              );
                              setAssignError(null);
                            }}
                          >
                            Assign Clinic
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            className={cn(
                              'text-xs',
                              staff.is_active !== false
                                ? 'text-red-600 border-red-200'
                                : 'text-emerald-700 border-emerald-200'
                            )}
                            onClick={() =>
                              togglePersonActiveMutation.mutate({
                                user_id: staff.user_id,
                                is_active: staff.is_active === false,
                              })
                            }
                          >
                            {staff.is_active !== false ? 'Deactivate' : 'Activate'}
                          </Button>
                        </div>
                      </div>
                    ))}
                  </div>
                  <div className="hidden lg:block">
                    <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Name &amp; Contact</TableHead>
                      <TableHead>Role / Permissions</TableHead>
                      <TableHead>Assigned Clinic(s)</TableHead>
                      <TableHead>Account Status</TableHead>
                      <TableHead className="text-right">Actions</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {staffList.map((staff) => (
                      <TableRow key={staff.user_id}>
                        <TableCell className="text-xs">
                          <div className="font-bold text-slate-900">{staff.full_name}</div>
                          <div className="text-[11px] text-slate-500">{staff.email}</div>
                          {staff.phone_number && (
                            <div className="text-[11px] text-slate-400">{staff.phone_number}</div>
                          )}
                        </TableCell>
                        <TableCell className="text-[11px] text-slate-600">
                          <div className="font-semibold">{staff.specialization || 'Clinic Staff'}</div>
                          {staff.staff_permissions && (
                            <div className="text-slate-400 max-w-xs truncate">
                              {staff.staff_permissions}
                            </div>
                          )}
                        </TableCell>
                        <TableCell className="text-xs">
                          {staff.assigned_clinics && staff.assigned_clinics.length > 0 ? (
                            <div className="flex flex-wrap gap-1">
                              {staff.assigned_clinics.map((ac) => (
                                <Badge key={ac.clinic_id} variant="outline" className="text-[10px]">
                                  {ac.clinic_name}
                                  {ac.is_primary ? ' (Primary)' : ''}
                                </Badge>
                              ))}
                            </div>
                          ) : (
                            <span className="text-slate-400">Unassigned</span>
                          )}
                        </TableCell>
                        <TableCell>
                          <Badge
                            variant="outline"
                            className={
                              staff.is_active !== false
                                ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                : 'bg-red-50 text-red-700 border-red-200'
                            }
                          >
                            {staff.is_active !== false ? 'Active' : 'Inactive'}
                          </Badge>
                        </TableCell>
                        <TableCell className="text-right">
                          <div className="flex flex-wrap justify-end gap-1.5">
                            <Button
                              size="sm"
                              variant="outline"
                              className="h-7 text-[11px]"
                              onClick={() => openEditPerson(staff)}
                            >
                              <Pencil className="h-3 w-3" /> Edit
                            </Button>
                            <Button
                              size="sm"
                              variant="outline"
                              className="h-7 text-[11px]"
                              disabled={staff.is_active === false}
                              onClick={() => {
                                setAssignTarget(staff);
                                setAssignClinicId(
                                  activeClinics[0] ? String(activeClinics[0].clinic_id) : ''
                                );
                                setAssignError(null);
                              }}
                            >
                              Assign Clinic
                            </Button>
                            <Button
                              size="sm"
                              variant="outline"
                              className={cn(
                                'h-7 text-[11px]',
                                staff.is_active !== false
                                  ? 'text-red-600 border-red-200'
                                  : 'text-emerald-700 border-emerald-200'
                              )}
                              onClick={() =>
                                togglePersonActiveMutation.mutate({
                                  user_id: staff.user_id,
                                  is_active: staff.is_active === false,
                                })
                              }
                            >
                              {staff.is_active !== false ? 'Deactivate' : 'Activate'}
                            </Button>
                          </div>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
                  </div>
                </>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-sm">Staff Clinic Assignment History</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2">
              {staffAssignments.length === 0 ? (
                <p className="text-xs text-slate-500">No staff assignment records yet.</p>
              ) : (
                staffAssignments.map((a) => (
                  <div
                    key={a.assignment_id}
                    className="p-2.5 rounded-lg border border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs"
                  >
                    <div>
                      <strong>{a.user_name}</strong> → {a.clinic_name}{' '}
                      <Badge
                        variant="outline"
                        className={cn(
                          'ml-1 text-[10px]',
                          a.is_active
                            ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                            : 'bg-slate-100 text-slate-500'
                        )}
                      >
                        {a.is_active ? 'Active' : 'Ended'}
                      </Badge>
                      <span className="text-[11px] text-slate-400 block">
                        Assigned: {a.assigned_at.slice(0, 10)}
                        {a.unassigned_at ? ` • Ended: ${a.unassigned_at.slice(0, 10)}` : ''}
                      </span>
                    </div>
                    {a.is_active && (
                      <Button
                        size="sm"
                        variant="outline"
                        className="h-7 text-[11px] text-red-600 border-red-200"
                        onClick={() =>
                          endAssignmentMutation.mutate({
                            role: 'staff',
                            assignment_id: a.assignment_id,
                          })
                        }
                      >
                        End Assignment
                      </Button>
                    )}
                  </div>
                ))
              )}
            </CardContent>
          </Card>
        </div>
      )}

      {/* TAB 3: VETERINARIANS */}
      {activeTab === 'vets' && (
        <div className="space-y-4">
          <Card>
            <CardHeader className="pb-3 flex flex-row items-center justify-between">
              <CardTitle className="text-base">Licensed Veterinarians</CardTitle>
              <Button size="sm" onClick={() => openCreatePerson('vet')}>
                <Plus className="h-3.5 w-3.5" /> Add Veterinarian
              </Button>
            </CardHeader>
            <CardContent>
              <div className="lg:hidden space-y-3">
                {vetsList.map((vet) => (
                  <div
                    key={vet.user_id}
                    className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/50 space-y-2 text-xs"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="font-bold text-slate-900">{vet.full_name}</div>
                        <div className="text-slate-600">{vet.email}</div>
                        <div className="font-mono text-slate-500">
                          {vet.license_number || 'Pending PRC'} • {vet.specialization || 'General Practice'}
                        </div>
                      </div>
                      <Badge
                        variant="outline"
                        className={
                          vet.is_active !== false
                            ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                            : 'bg-red-50 text-red-700 border-red-200'
                        }
                      >
                        {vet.is_active !== false ? 'Active' : 'Inactive'}
                      </Badge>
                    </div>
                    <div className="flex flex-wrap gap-1">
                      {vet.assigned_clinics && vet.assigned_clinics.length > 0 ? (
                        vet.assigned_clinics.map((ac) => (
                          <Badge key={ac.clinic_id} variant="outline" className="text-xs">
                            {ac.clinic_name}
                            {ac.is_primary ? ' (Primary)' : ''}
                          </Badge>
                        ))
                      ) : (
                        <span className="text-slate-400">Unassigned</span>
                      )}
                    </div>
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      <Button
                        size="sm"
                        variant="outline"
                        className="text-xs"
                        onClick={() => openEditPerson(vet)}
                      >
                        <Pencil className="h-3.5 w-3.5" /> Edit
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        className="text-xs"
                        disabled={vet.is_active === false}
                        onClick={() => {
                          setAssignTarget(vet);
                          setAssignClinicId(
                            activeClinics[0] ? String(activeClinics[0].clinic_id) : ''
                          );
                          setAssignError(null);
                        }}
                      >
                        Assign Clinic
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        className={cn(
                          'text-xs',
                          vet.is_active !== false
                            ? 'text-red-600 border-red-200'
                            : 'text-emerald-700 border-emerald-200'
                        )}
                        onClick={() =>
                          togglePersonActiveMutation.mutate({
                            user_id: vet.user_id,
                            is_active: vet.is_active === false,
                          })
                        }
                      >
                        {vet.is_active !== false ? 'Deactivate' : 'Activate'}
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
              <div className="hidden lg:block">
                <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Veterinarian</TableHead>
                    <TableHead>License &amp; Specialization</TableHead>
                    <TableHead>Assigned Clinic(s)</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="text-right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {vetsList.map((vet) => (
                    <TableRow key={vet.user_id}>
                      <TableCell className="text-xs">
                        <div className="font-bold text-slate-900">{vet.full_name}</div>
                        <div className="text-[11px] text-slate-500">{vet.email}</div>
                        {vet.phone_number && (
                          <div className="text-[11px] text-slate-400">{vet.phone_number}</div>
                        )}
                      </TableCell>
                      <TableCell className="text-xs">
                        <div className="font-mono text-[11px]">
                          {vet.license_number || 'Pending PRC'}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {vet.specialization || 'General Practice'}
                        </div>
                      </TableCell>
                      <TableCell className="text-xs">
                        {vet.assigned_clinics && vet.assigned_clinics.length > 0 ? (
                          <div className="flex flex-wrap gap-1">
                            {vet.assigned_clinics.map((ac) => (
                              <Badge key={ac.clinic_id} variant="outline" className="text-[10px]">
                                {ac.clinic_name}
                                {ac.is_primary ? ' (Primary)' : ''}
                              </Badge>
                            ))}
                          </div>
                        ) : (
                          <span className="text-slate-400">Unassigned</span>
                        )}
                      </TableCell>
                      <TableCell>
                        <Badge
                          variant="outline"
                          className={
                            vet.is_active !== false
                              ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                              : 'bg-red-50 text-red-700 border-red-200'
                          }
                        >
                          {vet.is_active !== false ? 'Active' : 'Inactive'}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-right">
                        <div className="flex flex-wrap justify-end gap-1.5">
                          <Button
                            size="sm"
                            variant="outline"
                            className="h-7 text-[11px]"
                            onClick={() => openEditPerson(vet)}
                          >
                            <Pencil className="h-3 w-3" /> Edit
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            className="h-7 text-[11px]"
                            disabled={vet.is_active === false}
                            onClick={() => {
                              setAssignTarget(vet);
                              setAssignClinicId(
                                activeClinics[0] ? String(activeClinics[0].clinic_id) : ''
                              );
                              setAssignError(null);
                            }}
                          >
                            Assign Clinic
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            className={cn(
                              'h-7 text-[11px]',
                              vet.is_active !== false
                                ? 'text-red-600 border-red-200'
                                : 'text-emerald-700 border-emerald-200'
                            )}
                            onClick={() =>
                              togglePersonActiveMutation.mutate({
                                user_id: vet.user_id,
                                is_active: vet.is_active === false,
                              })
                            }
                          >
                            {vet.is_active !== false ? 'Deactivate' : 'Activate'}
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
              </div>
            </CardContent>
          </Card>

          {/* Appointment Vet Assignment Panel */}
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-sm">Assign Veterinarians to Active Appointments</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2">
              {appointments
                .filter((a) => a.status !== 'Completed' && a.status !== 'Cancelled')
                .slice(0, 12)
                .map((appt) => {
                  const eligibleVets = vetsList.filter(
                    (v) =>
                      v.is_active !== false &&
                      v.assigned_clinics?.some((ac) => ac.clinic_id === appt.clinic_id)
                  );
                  return (
                    <div
                      key={appt.appt_id}
                      className="p-2.5 rounded-lg border border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                    >
                      <div>
                        <span className="font-bold text-slate-900">
                          #{appt.appt_id} {appt.pet_name}
                        </span>{' '}
                        • {appt.clinic_name} • {appt.schedule_date} {appt.time_slot} ({appt.status})
                      </div>
                      <Select
                        value={appt.attending_vet_id ? String(appt.attending_vet_id) : 'unassigned'}
                        onValueChange={(val) =>
                          assignApptVetMutation.mutate({
                            appt_id: appt.appt_id,
                            vet_id: val === 'unassigned' ? null : Number(val),
                          })
                        }
                      >
                        <SelectTrigger className="h-8 w-52 text-[11px]">
                          <SelectValue placeholder="Assign veterinarian" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="unassigned">Unassigned</SelectItem>
                          {eligibleVets.map((v) => (
                            <SelectItem key={v.user_id} value={String(v.user_id)}>
                              {v.full_name}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                  );
                })}
            </CardContent>
          </Card>

          {/* Vet Assignment History */}
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-sm">Veterinarian Clinic Assignment History</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2">
              {vetAssignments.length === 0 ? (
                <p className="text-xs text-slate-500">No veterinarian assignment records yet.</p>
              ) : (
                vetAssignments.map((a) => (
                  <div
                    key={a.assignment_id}
                    className="p-2.5 rounded-lg border border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs"
                  >
                    <div>
                      <strong>{a.vet_name}</strong> → {a.clinic_name}{' '}
                      <Badge
                        variant="outline"
                        className={cn(
                          'ml-1 text-[10px]',
                          a.is_active
                            ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                            : 'bg-slate-100 text-slate-500'
                        )}
                      >
                        {a.is_active ? 'Active' : 'Ended'}
                      </Badge>
                      <span className="text-[11px] text-slate-400 block">
                        Assigned: {a.assigned_at.slice(0, 10)}
                        {a.unassigned_at ? ` • Ended: ${a.unassigned_at.slice(0, 10)}` : ''}
                      </span>
                    </div>
                    {a.is_active && (
                      <Button
                        size="sm"
                        variant="outline"
                        className="h-7 text-[11px] text-red-600 border-red-200"
                        onClick={() =>
                          endAssignmentMutation.mutate({
                            role: 'vet',
                            assignment_id: a.assignment_id,
                          })
                        }
                      >
                        End Assignment
                      </Button>
                    )}
                  </div>
                ))
              )}
            </CardContent>
          </Card>
        </div>
      )}

      {/* Clinic Details Dialog */}
      <Dialog open={!!detailClinic} onOpenChange={(o) => !o && setDetailClinic(null)}>
        <DialogContent className="w-[min(calc(100vw-2rem),32rem)] max-h-[85dvh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{detailClinic?.clinic_name}</DialogTitle>
          </DialogHeader>
          {detailClinic && (
            <div className="space-y-2.5 text-xs">
              <p><strong>Location:</strong> {detailClinic.location}</p>
              <p><strong>Address:</strong> {detailClinic.address_detail || 'Not provided'}</p>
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
        <DialogContent className="w-[min(calc(100vw-2rem),32rem)] max-h-[85dvh] overflow-y-auto">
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
                className={fieldErrorClass(Boolean(clinicFieldErrors.clinic_name))}
              />
              <FieldError message={clinicFieldErrors.clinic_name} />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <FieldLabel required htmlFor="clinic-loc">City / Municipality</FieldLabel>
                <Input
                  id="clinic-loc"
                  value={clinicForm.location}
                  onChange={(e) => setClinicForm({ ...clinicForm, location: e.target.value })}
                  className={fieldErrorClass(Boolean(clinicFieldErrors.location))}
                />
                <FieldError message={clinicFieldErrors.location} />
              </div>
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
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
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
              <div className="space-y-1">
                <FieldLabel optional htmlFor="clinic-hours">Operating Hours</FieldLabel>
                <Input
                  id="clinic-hours"
                  value={clinicForm.operating_hours}
                  onChange={(e) => setClinicForm({ ...clinicForm, operating_hours: e.target.value })}
                />
              </div>
            </div>

            <div className="space-y-1">
              <FieldLabel optional htmlFor="clinic-address">Street Address</FieldLabel>
              <Input
                id="clinic-address"
                value={clinicForm.address_detail}
                onChange={(e) => setClinicForm({ ...clinicForm, address_detail: e.target.value })}
              />
            </div>

            <div className="space-y-1">
              <FieldLabel required htmlFor="clinic-services">Services Offered</FieldLabel>
              <Input
                id="clinic-services"
                value={clinicForm.services_offered}
                onChange={(e) => setClinicForm({ ...clinicForm, services_offered: e.target.value })}
                className={fieldErrorClass(Boolean(clinicFieldErrors.services_offered))}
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
                <FieldLabel required={personModalMode === 'create'} optional={personModalMode === 'edit'} htmlFor="person-phone">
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
                  <Input
                    id="person-password"
                    type="password"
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
                <Select
                  value={personForm.clinic_id}
                  onValueChange={(val) => setPersonForm({ ...personForm, clinic_id: val })}
                >
                  <SelectTrigger className={fieldErrorClass(Boolean(personFieldErrors.clinic_id))}>
                    <SelectValue placeholder="Choose active clinic..." />
                  </SelectTrigger>
                  <SelectContent>
                    {activeClinics.map((c) => (
                      <SelectItem key={c.clinic_id} value={String(c.clinic_id)}>
                        {c.clinic_name} ({c.location})
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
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
                  />
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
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
                  <FieldLabel optional htmlFor="person-perms">Permissions</FieldLabel>
                  <Input
                    id="person-perms"
                    value={personForm.staff_permissions}
                    onChange={(e) =>
                      setPersonForm({ ...personForm, staff_permissions: e.target.value })
                    }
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
              <Select value={assignClinicId} onValueChange={setAssignClinicId}>
                <SelectTrigger>
                  <SelectValue placeholder="Choose clinic..." />
                </SelectTrigger>
                <SelectContent>
                  {activeClinics.map((c) => (
                    <SelectItem key={c.clinic_id} value={String(c.clinic_id)}>
                      {c.clinic_name} ({c.location})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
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
