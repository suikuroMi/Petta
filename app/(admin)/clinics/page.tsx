'use client';

import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { api, getApiErrorMessage } from '@/lib/api';
import type { Clinic, User } from '@/types';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Card, CardHeader, CardTitle, CardContent } from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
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
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { cn } from '@/lib/utils';
import {
  AlertCircle,
  Building2,
  Check,
  CheckCircle2,
  ChevronDown,
  Pencil,
  Plus,
  Search,
  Stethoscope,
  UserMinus,
  UserPlus,
  Users,
  XCircle,
} from 'lucide-react';

const STANDARD_CLINIC_SERVICES = [
  'Routine Vaccination Booster',
  'Deworming Treatment',
  'General Clinical Checkup',
  'Minor Surgical Consultation',
  'Dental Prophylaxis',
  'Grooming & Wellness',
  'Emergency & Urgent Care',
] as const;

interface AdminClinicRow extends Clinic {
  total_appointments?: number;
  vet_count?: number;
  staff_count?: number;
}

type DirectoryTab = 'clinics' | 'vets' | 'staff';

export default function AdminClinicsVerificationPage() {
  const queryClient = useQueryClient();
  const [activeTab, setActiveTab] = useState<DirectoryTab>('clinics');
  const [searchQuery, setSearchQuery] = useState('');

  const [addOpen, setAddOpen] = useState(false);
  const [clinicName, setClinicName] = useState('');
  const [location, setLocation] = useState('');
  const [addressDetail, setAddressDetail] = useState('');
  const [contactInfo, setContactInfo] = useState('');
  const [selectedServices, setSelectedServices] = useState<string[]>([
    'Routine Vaccination Booster',
    'Deworming Treatment',
    'General Clinical Checkup',
  ]);
  const [servicesDropdownOpen, setServicesDropdownOpen] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const toggleService = (service: string) => {
    setSelectedServices((prev) =>
      prev.includes(service) ? prev.filter((s) => s !== service) : [...prev, service]
    );
  };

  // Edit Clinic Modal state
  const [editClinic, setEditClinic] = useState<AdminClinicRow | null>(null);
  const [editClinicName, setEditClinicName] = useState('');
  const [editLocation, setEditLocation] = useState('');
  const [editAddressDetail, setEditAddressDetail] = useState('');
  const [editContactInfo, setEditContactInfo] = useState('');
  const [editSelectedServices, setEditSelectedServices] = useState<string[]>([]);
  const [editServicesDropdownOpen, setEditServicesDropdownOpen] = useState(false);
  const [editClinicError, setEditClinicError] = useState<string | null>(null);

  const openEditClinic = (clinic: AdminClinicRow) => {
    setEditClinic(clinic);
    setEditClinicName(clinic.clinic_name);
    setEditLocation(clinic.location);
    setEditAddressDetail(clinic.address_detail || '');
    setEditContactInfo(clinic.contact_info);
    setEditSelectedServices(
      clinic.services_offered
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
    );
    setEditClinicError(null);
  };

  const toggleEditService = (service: string) => {
    setEditSelectedServices((prev) =>
      prev.includes(service) ? prev.filter((s) => s !== service) : [...prev, service]
    );
  };

  // Edit Personnel Modal state
  const [editPerson, setEditPerson] = useState<User | null>(null);
  const [editPersonName, setEditPersonName] = useState('');
  const [editPersonEmail, setEditPersonEmail] = useState('');
  const [editPersonPhone, setEditPersonPhone] = useState('');
  const [editPersonRole, setEditPersonRole] = useState<'vet' | 'staff'>('vet');
  const [editPersonLicense, setEditPersonLicense] = useState('');
  const [editPersonSpec, setEditPersonSpec] = useState('');
  const [editPersonError, setEditPersonError] = useState<string | null>(null);

  const openEditPerson = (person: User) => {
    setEditPerson(person);
    setEditPersonName(person.full_name);
    setEditPersonEmail(person.email);
    setEditPersonPhone(person.phone_number || '');
    setEditPersonRole(person.role === 'staff' ? 'staff' : 'vet');
    setEditPersonLicense(person.license_number || '');
    setEditPersonSpec(person.specialization || '');
    setEditPersonError(null);
  };

  // Clinic Personnel Modal state
  const [staffClinic, setStaffClinic] = useState<AdminClinicRow | null>(null);
  const [assignEmailInput, setAssignEmailInput] = useState('');
  const [staffError, setStaffError] = useState<string | null>(null);
  const [newFullName, setNewFullName] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [newPhone, setNewPhone] = useState('');
  const [newRole, setNewRole] = useState<'vet' | 'staff'>('vet');
  const [newLicense, setNewLicense] = useState('');
  const [newSpecialization, setNewSpecialization] = useState('');

  const { data: clinics = [], isLoading } = useQuery<AdminClinicRow[]>({
    queryKey: ['admin-clinics'],
    queryFn: async () => (await api.get<AdminClinicRow[]>('/admin/clinics')).data,
  });

  const { data: allPersonnel = [], isLoading: personnelLoading } = useQuery<User[]>({
    queryKey: ['admin-personnel'],
    queryFn: async () => (await api.get<User[]>('/admin/users')).data,
  });

  const toggleVerificationMutation = useMutation({
    mutationFn: async ({
      clinic_id,
      verified,
    }: {
      clinic_id: number;
      verified: boolean;
    }) => {
      return (await api.patch(`/admin/clinics/${clinic_id}/verify`, { verified })).data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['admin-clinics'] });
      queryClient.invalidateQueries({ queryKey: ['clinics'] });
    },
  });

  const createClinicMutation = useMutation({
    mutationFn: async () => {
      return (
        await api.post('/admin/clinics', {
          clinic_name: clinicName,
          location,
          address_detail: addressDetail || undefined,
          contact_info: contactInfo,
          services_offered: selectedServices.join(', '),
          verified: true,
        })
      ).data;
    },
    onSuccess: () => {
      setAddOpen(false);
      setClinicName('');
      setLocation('');
      setAddressDetail('');
      setContactInfo('');
      setSelectedServices([
        'Routine Vaccination Booster',
        'Deworming Treatment',
        'General Clinical Checkup',
      ]);
      setErrorMsg(null);
      queryClient.invalidateQueries({ queryKey: ['admin-clinics'] });
      queryClient.invalidateQueries({ queryKey: ['clinics'] });
    },
    onError: (err) => {
      setErrorMsg(getApiErrorMessage(err, 'Failed to register clinic'));
    },
  });

  const updateClinicMutation = useMutation({
    mutationFn: async () => {
      if (!editClinic) return;
      return (
        await api.patch(`/admin/clinics/${editClinic.clinic_id}`, {
          clinic_name: editClinicName,
          location: editLocation,
          address_detail: editAddressDetail || null,
          contact_info: editContactInfo,
          services_offered: editSelectedServices.join(', '),
        })
      ).data;
    },
    onSuccess: () => {
      setEditClinic(null);
      setEditClinicError(null);
      queryClient.invalidateQueries({ queryKey: ['admin-clinics'] });
      queryClient.invalidateQueries({ queryKey: ['clinics'] });
    },
    onError: (err) => {
      setEditClinicError(getApiErrorMessage(err, 'Failed to update clinic'));
    },
  });

  const updatePersonnelMutation = useMutation({
    mutationFn: async () => {
      if (!editPerson) return;
      return (
        await api.patch(`/admin/users/${editPerson.user_id}`, {
          full_name: editPersonName,
          email: editPersonEmail,
          phone_number: editPersonPhone || null,
          role: editPersonRole,
          license_number: editPersonRole === 'vet' ? editPersonLicense || null : null,
          specialization: editPersonRole === 'vet' ? editPersonSpec || null : null,
        })
      ).data;
    },
    onSuccess: () => {
      setEditPerson(null);
      setEditPersonError(null);
      queryClient.invalidateQueries({ queryKey: ['admin-personnel'] });
      queryClient.invalidateQueries({ queryKey: ['admin-clinics'] });
    },
    onError: (err) => {
      setEditPersonError(getApiErrorMessage(err, 'Failed to update personnel'));
    },
  });

  const assignMutation = useMutation({
    mutationFn: async ({
      user_id,
      clinic_id,
    }: {
      user_id: number;
      clinic_id: number | null;
    }) => {
      return (await api.patch(`/admin/users/${user_id}/assign`, { clinic_id })).data;
    },
    onSuccess: () => {
      setStaffError(null);
      setAssignEmailInput('');
      queryClient.invalidateQueries({ queryKey: ['admin-personnel'] });
      queryClient.invalidateQueries({ queryKey: ['admin-clinics'] });
    },
    onError: (err) => {
      setStaffError(getApiErrorMessage(err, 'Failed to update personnel assignment'));
    },
  });

  const createPersonnelMutation = useMutation({
    mutationFn: async () => {
      if (!staffClinic) return;
      return (
        await api.post('/admin/users', {
          full_name: newFullName,
          email: newEmail,
          password: newPassword,
          phone_number: newPhone || undefined,
          role: newRole,
          clinic_id: staffClinic.clinic_id,
          license_number: newRole === 'vet' ? newLicense || undefined : undefined,
          specialization: newRole === 'vet' ? newSpecialization || undefined : undefined,
        })
      ).data;
    },
    onSuccess: () => {
      setStaffError(null);
      setNewFullName('');
      setNewEmail('');
      setNewPassword('');
      setNewPhone('');
      setNewLicense('');
      setNewSpecialization('');
      queryClient.invalidateQueries({ queryKey: ['admin-personnel'] });
      queryClient.invalidateQueries({ queryKey: ['admin-clinics'] });
    },
    onError: (err) => {
      setStaffError(getApiErrorMessage(err, 'Failed to create clinic personnel'));
    },
  });

  const allVets = allPersonnel.filter((u) => u.role === 'vet');
  const allStaff = allPersonnel.filter((u) => u.role === 'staff');

  const q = searchQuery.trim().toLowerCase();
  const filteredClinics = q
    ? clinics.filter(
        (c) =>
          c.clinic_name.toLowerCase().includes(q) ||
          c.location.toLowerCase().includes(q) ||
          (c.address_detail || '').toLowerCase().includes(q) ||
          c.services_offered.toLowerCase().includes(q)
      )
    : clinics;

  const filteredVets = q
    ? allVets.filter(
        (v) =>
          v.full_name.toLowerCase().includes(q) ||
          v.email.toLowerCase().includes(q) ||
          (v.clinic_name || 'unassigned').toLowerCase().includes(q) ||
          (v.license_number || '').toLowerCase().includes(q) ||
          (v.specialization || '').toLowerCase().includes(q)
      )
    : allVets;

  const filteredStaff = q
    ? allStaff.filter(
        (s) =>
          s.full_name.toLowerCase().includes(q) ||
          s.email.toLowerCase().includes(q) ||
          (s.clinic_name || 'unassigned').toLowerCase().includes(q)
      )
    : allStaff;

  const assignedToClinic = staffClinic
    ? allPersonnel.filter((u) => u.clinic_id === staffClinic.clinic_id)
    : [];

  const normalizedEmail = assignEmailInput.trim().toLowerCase();
  const matchedAssignUser = normalizedEmail
    ? allPersonnel.find((u) => u.email.toLowerCase() === normalizedEmail) ?? null
    : null;
  const isAlreadyInClinic =
    Boolean(matchedAssignUser && staffClinic && matchedAssignUser.clinic_id === staffClinic.clinic_id);

  const verifiedCount = clinics.filter((c) => c.verified).length;
  const unassignedVetsCount = allVets.filter((v) => !v.clinic_id).length;
  const unassignedStaffCount = allStaff.filter((s) => !s.clinic_id).length;

  return (
    <div className="w-full max-w-6xl mx-auto px-[clamp(0.75rem,3vw,1.5rem)] py-[clamp(1rem,2.5vh,1.75rem)] space-y-[clamp(1rem,2.5vh,1.5rem)] overflow-x-hidden">
      <div className="flex flex-col sm:flex-row justify-between sm:items-center gap-3">
        <div>
          <h1 className="text-[clamp(1.25rem,4vw,1.75rem)] font-bold text-slate-900 leading-tight">
            Admin Directory &amp; Clinic Governance
          </h1>
          <p className="text-xs text-slate-500">
            Oversee verified facilities, attending veterinarians, and clinic staff.
          </p>
        </div>

        <Button size="sm" onClick={() => setAddOpen(true)}>
          <Plus className="h-4 w-4" /> Register Partner Clinic
        </Button>
      </div>

      {/* Summary Metric Cards */}
      <section className="grid grid-cols-1 sm:grid-cols-3 gap-3 md:gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-sm">
          <div className="flex items-center justify-between">
            <p className="text-xs font-semibold uppercase text-slate-400">Partner Clinics</p>
            <Building2 className="h-4 w-4 text-emerald-600" />
          </div>
          <p className="text-2xl font-bold text-slate-900 mt-1">{clinics.length} Clinics</p>
          <p className="text-[11px] text-slate-500 mt-0.5">
            {verifiedCount} Verified • {clinics.length - verifiedCount} Pending
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-sm">
          <div className="flex items-center justify-between">
            <p className="text-xs font-semibold uppercase text-slate-400">Veterinarians</p>
            <Stethoscope className="h-4 w-4 text-emerald-600" />
          </div>
          <p className="text-2xl font-bold text-slate-900 mt-1">{allVets.length} Vets</p>
          <p className="text-[11px] text-slate-500 mt-0.5">
            {allVets.length - unassignedVetsCount} Assigned • {unassignedVetsCount} Unassigned
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-sm">
          <div className="flex items-center justify-between">
            <p className="text-xs font-semibold uppercase text-slate-400">Clinic Staff</p>
            <Users className="h-4 w-4 text-emerald-600" />
          </div>
          <p className="text-2xl font-bold text-slate-900 mt-1">{allStaff.length} Staff</p>
          <p className="text-[11px] text-slate-500 mt-0.5">
            {allStaff.length - unassignedStaffCount} Assigned • {unassignedStaffCount} Unassigned
          </p>
        </div>
      </section>

      {/* Directory Tabs & Search */}
      <Card className="overflow-hidden">
        <CardHeader className="pb-3 space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex gap-1.5 overflow-x-auto text-xs pb-1 sm:pb-0">
              {(
                [
                  { id: 'clinics', label: 'Clinics', count: clinics.length },
                  { id: 'vets', label: 'Veterinarians', count: allVets.length },
                  { id: 'staff', label: 'Clinic Staff', count: allStaff.length },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={cn(
                    'px-3 py-1.5 rounded-lg font-semibold whitespace-nowrap transition-colors cursor-pointer',
                    activeTab === tab.id
                      ? 'bg-emerald-600 text-white'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  )}
                >
                  {tab.label} ({tab.count})
                </button>
              ))}
            </div>

            <div className="relative w-full sm:w-64">
              <Search className="h-3.5 w-3.5 text-slate-400 absolute left-2.5 top-2.5" />
              <Input
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search name, email, clinic..."
                className="pl-8 h-9 text-xs bg-white"
              />
            </div>
          </div>

          <CardTitle className="text-sm text-slate-700">
            {activeTab === 'clinics'
              ? 'Registered Veterinary Facilities'
              : activeTab === 'vets'
              ? 'Attending Veterinarians Directory'
              : 'Clinic Staff Directory'}
          </CardTitle>
        </CardHeader>

        <CardContent className="min-w-0">
          {activeTab === 'clinics' && (
            <>
              {isLoading ? (
                <div className="py-6 text-center text-xs text-slate-500">
                  Loading clinic registry...
                </div>
              ) : filteredClinics.length === 0 ? (
                <div className="py-6 text-center text-xs text-slate-500">
                  No clinics match this filter.
                </div>
              ) : (
                <>
                  {/* Responsive Cards on mobile / tablet (< lg) */}
                  <div className="space-y-3 lg:hidden">
                    {filteredClinics.map((clinic) => (
                      <div
                        key={clinic.clinic_id}
                        className="rounded-xl border border-slate-200 bg-white p-3.5 space-y-2.5 text-xs"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <p className="font-bold text-sm text-slate-900">{clinic.clinic_name}</p>
                            <p className="text-slate-600">
                              {clinic.location}
                              {clinic.address_detail ? ` • ${clinic.address_detail}` : ''}
                            </p>
                          </div>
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

                        <div className="text-[11px] text-slate-500 space-y-1">
                          <p>
                            <strong className="text-slate-700">Contact:</strong> {clinic.contact_info}
                          </p>
                          <p className="line-clamp-2">
                            <strong className="text-slate-700">Services:</strong>{' '}
                            {clinic.services_offered}
                          </p>
                          <p className="inline-flex items-center gap-1.5 font-medium text-slate-700">
                            <Stethoscope className="h-3.5 w-3.5 text-emerald-600" />
                            {clinic.vet_count ?? 0} Vet{(clinic.vet_count ?? 0) === 1 ? '' : 's'}
                            <span className="text-slate-300">•</span>
                            {clinic.staff_count ?? 0} Staff
                          </p>
                        </div>

                        <div className="flex flex-wrap gap-2 pt-2 border-t border-slate-100">
                          <Button
                            size="sm"
                            variant="outline"
                            className="h-8 text-xs"
                            title="Edit Clinic"
                            onClick={() => openEditClinic(clinic)}
                          >
                            <Pencil className="h-3.5 w-3.5" /> Edit
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            className="h-8 text-xs"
                            onClick={() => {
                              setStaffError(null);
                              setAssignEmailInput('');
                              setStaffClinic(clinic);
                            }}
                          >
                            <Users className="h-3.5 w-3.5" /> Manage Staff
                          </Button>
                          {clinic.verified ? (
                            <Button
                              size="sm"
                              variant="outline"
                              className="h-8 text-xs text-red-600 border-red-200 hover:bg-red-50"
                              onClick={() =>
                                toggleVerificationMutation.mutate({
                                  clinic_id: clinic.clinic_id,
                                  verified: false,
                                })
                              }
                            >
                              <XCircle className="h-3.5 w-3.5" /> Deactivate
                            </Button>
                          ) : (
                            <Button
                              size="sm"
                              variant="outline"
                              className="h-8 text-xs text-emerald-700 border-emerald-200 hover:bg-emerald-50"
                              onClick={() =>
                                toggleVerificationMutation.mutate({
                                  clinic_id: clinic.clinic_id,
                                  verified: true,
                                })
                              }
                            >
                              <CheckCircle2 className="h-3.5 w-3.5" /> Verify Clinic
                            </Button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>

                  {/* Compact Table on desktop (lg+) */}
                  <div className="hidden lg:block overflow-x-auto">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>Facility Name</TableHead>
                          <TableHead>Address</TableHead>
                          <TableHead>Contact</TableHead>
                          <TableHead>Services</TableHead>
                          <TableHead>Personnel</TableHead>
                          <TableHead>Status</TableHead>
                          <TableHead className="text-right">Action</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {filteredClinics.map((clinic) => (
                          <TableRow key={clinic.clinic_id}>
                            <TableCell className="font-semibold text-xs">
                              {clinic.clinic_name}
                            </TableCell>
                            <TableCell className="text-xs max-w-[12rem]">
                              <span className="block text-slate-800">{clinic.location}</span>
                              {clinic.address_detail && (
                                <span className="text-[11px] text-slate-400 block truncate">
                                  {clinic.address_detail}
                                </span>
                              )}
                            </TableCell>
                            <TableCell className="text-xs whitespace-nowrap">
                              {clinic.contact_info}
                            </TableCell>
                            <TableCell className="text-xs max-w-[11rem] truncate">
                              {clinic.services_offered}
                            </TableCell>
                            <TableCell className="text-xs whitespace-nowrap">
                              <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-slate-700">
                                <Stethoscope className="h-3.5 w-3.5 text-emerald-600" />
                                {clinic.vet_count ?? 0} Vet
                                {(clinic.vet_count ?? 0) === 1 ? '' : 's'}
                                <span className="text-slate-300">•</span>
                                {clinic.staff_count ?? 0} Staff
                              </span>
                            </TableCell>
                            <TableCell>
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
                            </TableCell>
                            <TableCell className="text-right">
                              <div className="inline-flex items-center justify-end gap-1.5 whitespace-nowrap">
                                <Button
                                  size="sm"
                                  variant="outline"
                                  className="h-8 w-8 p-0"
                                  title="Edit Clinic"
                                  aria-label={`Edit ${clinic.clinic_name}`}
                                  onClick={() => openEditClinic(clinic)}
                                >
                                  <Pencil className="h-3.5 w-3.5" />
                                </Button>
                                <Button
                                  size="sm"
                                  variant="outline"
                                  className="h-8 text-xs"
                                  onClick={() => {
                                    setStaffError(null);
                                    setAssignEmailInput('');
                                    setStaffClinic(clinic);
                                  }}
                                >
                                  <Users className="h-3.5 w-3.5" /> Manage Staff
                                </Button>
                                {clinic.verified ? (
                                  <Button
                                    size="sm"
                                    variant="outline"
                                    className="h-8 text-xs text-red-600 border-red-200 hover:bg-red-50"
                                    onClick={() =>
                                      toggleVerificationMutation.mutate({
                                        clinic_id: clinic.clinic_id,
                                        verified: false,
                                      })
                                    }
                                  >
                                    <XCircle className="h-3.5 w-3.5" /> Deactivate
                                  </Button>
                                ) : (
                                  <Button
                                    size="sm"
                                    variant="outline"
                                    className="h-8 text-xs text-emerald-700 border-emerald-200 hover:bg-emerald-50"
                                    onClick={() =>
                                      toggleVerificationMutation.mutate({
                                        clinic_id: clinic.clinic_id,
                                        verified: true,
                                      })
                                    }
                                  >
                                    <CheckCircle2 className="h-3.5 w-3.5" /> Verify Clinic
                                  </Button>
                                )}
                              </div>
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>
                </>
              )}
            </>
          )}

          {activeTab === 'vets' && (
            <>
              {personnelLoading ? (
                <div className="py-6 text-center text-xs text-slate-500">
                  Loading veterinarians directory...
                </div>
              ) : filteredVets.length === 0 ? (
                <div className="py-6 text-center text-xs text-slate-500">
                  No veterinarians match this filter.
                </div>
              ) : (
                <>
                  <div className="space-y-2.5 lg:hidden">
                    {filteredVets.map((vet) => (
                      <div
                        key={vet.user_id}
                        className="rounded-xl border border-slate-200 bg-white p-3.5 space-y-1.5 text-xs"
                      >
                        <div className="flex items-center justify-between gap-2 flex-wrap">
                          <span className="font-bold text-slate-900">{vet.full_name}</span>
                          <div className="flex items-center gap-1.5">
                            <Badge variant="default" className="text-[10px]">
                              Veterinarian
                            </Badge>
                            <Button
                              size="sm"
                              variant="outline"
                              className="h-7 w-7 p-0"
                              title="Edit Veterinarian"
                              aria-label={`Edit ${vet.full_name}`}
                              onClick={() => openEditPerson(vet)}
                            >
                              <Pencil className="h-3 w-3" />
                            </Button>
                          </div>
                        </div>
                        <p className="text-[11px] text-slate-600">
                          Assigned:{' '}
                          {vet.clinic_name ? (
                            <span className="font-medium text-emerald-700">{vet.clinic_name}</span>
                          ) : (
                            <span className="text-amber-700 font-medium">Unassigned</span>
                          )}
                        </p>
                        {(vet.license_number || vet.specialization) && (
                          <p className="text-[11px] text-slate-500">
                            {vet.license_number ? `PRC #${vet.license_number}` : ''}
                            {vet.license_number && vet.specialization ? ' • ' : ''}
                            {vet.specialization || ''}
                          </p>
                        )}
                        <p className="text-[11px] text-slate-500">
                          {vet.email}
                          {vet.phone_number ? ` • ${vet.phone_number}` : ''}
                        </p>
                      </div>
                    ))}
                  </div>

                  <div className="hidden lg:block overflow-x-auto">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>Name</TableHead>
                          <TableHead>Role</TableHead>
                          <TableHead>Assigned Clinic</TableHead>
                          <TableHead>License / Specialization</TableHead>
                          <TableHead>Contact</TableHead>
                          <TableHead className="text-right">Action</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {filteredVets.map((vet) => (
                          <TableRow key={vet.user_id}>
                            <TableCell className="font-semibold text-xs">{vet.full_name}</TableCell>
                            <TableCell>
                              <Badge variant="default" className="text-[10px]">
                                Veterinarian
                              </Badge>
                            </TableCell>
                            <TableCell className="text-xs">
                              {vet.clinic_name ? (
                                <span className="font-medium text-emerald-700">
                                  {vet.clinic_name}
                                </span>
                              ) : (
                                <Badge
                                  variant="outline"
                                  className="text-[10px] bg-amber-50 text-amber-700 border-amber-200"
                                >
                                  Unassigned
                                </Badge>
                              )}
                            </TableCell>
                            <TableCell className="text-xs text-slate-600">
                              {vet.license_number ? `PRC #${vet.license_number}` : '—'}
                              {vet.specialization ? ` • ${vet.specialization}` : ''}
                            </TableCell>
                            <TableCell className="text-xs text-slate-600">
                              <span className="block">{vet.email}</span>
                              {vet.phone_number && (
                                <span className="text-[11px] text-slate-400">
                                  {vet.phone_number}
                                </span>
                              )}
                            </TableCell>
                            <TableCell className="text-right">
                              <Button
                                size="sm"
                                variant="outline"
                                className="h-8 w-8 p-0"
                                title="Edit Veterinarian"
                                aria-label={`Edit ${vet.full_name}`}
                                onClick={() => openEditPerson(vet)}
                              >
                                <Pencil className="h-3.5 w-3.5" />
                              </Button>
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>
                </>
              )}
            </>
          )}

          {activeTab === 'staff' && (
            <>
              {personnelLoading ? (
                <div className="py-6 text-center text-xs text-slate-500">
                  Loading clinic staff directory...
                </div>
              ) : filteredStaff.length === 0 ? (
                <div className="py-6 text-center text-xs text-slate-500">
                  No clinic staff match this filter.
                </div>
              ) : (
                <>
                  <div className="space-y-2.5 lg:hidden">
                    {filteredStaff.map((member) => (
                      <div
                        key={member.user_id}
                        className="rounded-xl border border-slate-200 bg-white p-3.5 space-y-1.5 text-xs"
                      >
                        <div className="flex items-center justify-between gap-2 flex-wrap">
                          <span className="font-bold text-slate-900">{member.full_name}</span>
                          <div className="flex items-center gap-1.5">
                            <Badge variant="outline" className="text-[10px]">
                              Clinic Staff
                            </Badge>
                            <Button
                              size="sm"
                              variant="outline"
                              className="h-7 w-7 p-0"
                              title="Edit Staff"
                              aria-label={`Edit ${member.full_name}`}
                              onClick={() => openEditPerson(member)}
                            >
                              <Pencil className="h-3 w-3" />
                            </Button>
                          </div>
                        </div>
                        <p className="text-[11px] text-slate-600">
                          Assigned:{' '}
                          {member.clinic_name ? (
                            <span className="font-medium text-emerald-700">
                              {member.clinic_name}
                            </span>
                          ) : (
                            <span className="text-amber-700 font-medium">Unassigned</span>
                          )}
                        </p>
                        <p className="text-[11px] text-slate-500">
                          {member.email}
                          {member.phone_number ? ` • ${member.phone_number}` : ''}
                        </p>
                      </div>
                    ))}
                  </div>

                  <div className="hidden lg:block overflow-x-auto">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>Name</TableHead>
                          <TableHead>Role</TableHead>
                          <TableHead>Assigned Clinic</TableHead>
                          <TableHead>Contact</TableHead>
                          <TableHead className="text-right">Action</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {filteredStaff.map((member) => (
                          <TableRow key={member.user_id}>
                            <TableCell className="font-semibold text-xs">
                              {member.full_name}
                            </TableCell>
                            <TableCell>
                              <Badge variant="outline" className="text-[10px]">
                                Clinic Staff
                              </Badge>
                            </TableCell>
                            <TableCell className="text-xs">
                              {member.clinic_name ? (
                                <span className="font-medium text-emerald-700">
                                  {member.clinic_name}
                                </span>
                              ) : (
                                <Badge
                                  variant="outline"
                                  className="text-[10px] bg-amber-50 text-amber-700 border-amber-200"
                                >
                                  Unassigned
                                </Badge>
                              )}
                            </TableCell>
                            <TableCell className="text-xs text-slate-600">
                              <span className="block">{member.email}</span>
                              {member.phone_number && (
                                <span className="text-[11px] text-slate-400">
                                  {member.phone_number}
                                </span>
                              )}
                            </TableCell>
                            <TableCell className="text-right">
                              <Button
                                size="sm"
                                variant="outline"
                                className="h-8 w-8 p-0"
                                title="Edit Staff"
                                aria-label={`Edit ${member.full_name}`}
                                onClick={() => openEditPerson(member)}
                              >
                                <Pencil className="h-3.5 w-3.5" />
                              </Button>
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>
                </>
              )}
            </>
          )}
        </CardContent>
      </Card>

      {/* Register Partner Clinic Dialog */}
      <Dialog open={addOpen} onOpenChange={setAddOpen}>
        <DialogContent className="w-[min(calc(100vw-2rem),30rem)] max-h-[85dvh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Register Partner Clinic</DialogTitle>
          </DialogHeader>

          {errorMsg && (
            <div className="p-2.5 rounded-lg bg-red-50 border border-red-200 text-red-700 text-xs flex items-center gap-2">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (selectedServices.length === 0) {
                setErrorMsg('Please select at least one service offered.');
                return;
              }
              setErrorMsg(null);
              createClinicMutation.mutate();
            }}
            className="space-y-3.5 text-xs"
          >
            <div className="space-y-1">
              <Label className="text-xs font-semibold">Facility Name *</Label>
              <Input
                value={clinicName}
                onChange={(e) => setClinicName(e.target.value)}
                placeholder="e.g. Bicol Pet Wellness Clinic"
                required
              />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label className="text-xs font-semibold">City / Municipality *</Label>
                <Input
                  value={location}
                  onChange={(e) => setLocation(e.target.value)}
                  placeholder="e.g. Naga City"
                  required
                />
              </div>
              <div className="space-y-1">
                <Label className="text-xs font-semibold">Contact *</Label>
                <Input
                  value={contactInfo}
                  onChange={(e) => setContactInfo(e.target.value)}
                  placeholder="+63 917..."
                  required
                />
              </div>
            </div>
            <div className="space-y-1">
              <Label className="text-xs font-semibold">Street Address</Label>
              <Input
                value={addressDetail}
                onChange={(e) => setAddressDetail(e.target.value)}
                placeholder="Building, street, barangay..."
              />
            </div>
            <div className="space-y-1">
              <Label className="text-xs font-semibold">Services Offered *</Label>
              <Popover open={servicesDropdownOpen} onOpenChange={setServicesDropdownOpen}>
                <PopoverTrigger asChild>
                  <Button
                    type="button"
                    variant="outline"
                    className="w-full justify-between h-9 px-3 text-xs font-normal bg-white"
                  >
                    <span className="truncate text-left">
                      {selectedServices.length > 0
                        ? selectedServices.join(', ')
                        : 'Select services offered...'}
                    </span>
                    <ChevronDown className="h-3.5 w-3.5 text-slate-400 shrink-0 ml-2" />
                  </Button>
                </PopoverTrigger>
                <PopoverContent
                  align="start"
                  className="w-[var(--radix-popover-trigger-width)] p-1.5"
                >
                  <div className="space-y-0.5 max-h-56 overflow-y-auto">
                    {STANDARD_CLINIC_SERVICES.map((service) => {
                      const checked = selectedServices.includes(service);
                      return (
                        <button
                          key={service}
                          type="button"
                          onClick={() => toggleService(service)}
                          className="w-full flex items-center gap-2 px-2.5 py-2 rounded-md text-xs text-left hover:bg-slate-100 transition-colors cursor-pointer"
                        >
                          <span
                            className={
                              checked
                                ? 'w-4 h-4 rounded border border-emerald-600 bg-emerald-600 text-white flex items-center justify-center shrink-0'
                                : 'w-4 h-4 rounded border border-slate-300 bg-white flex items-center justify-center shrink-0'
                            }
                          >
                            {checked && <Check className="h-3 w-3" />}
                          </span>
                          <span className="text-slate-800">{service}</span>
                        </button>
                      );
                    })}
                  </div>
                </PopoverContent>
              </Popover>
              <p className="text-[10px] text-slate-400">
                {selectedServices.length} service{selectedServices.length === 1 ? '' : 's'} selected
              </p>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" size="sm" onClick={() => setAddOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" size="sm" disabled={createClinicMutation.isPending}>
                {createClinicMutation.isPending ? 'Saving...' : 'Create & Verify Clinic'}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* Manage Clinic Personnel Dialog */}
      <Dialog open={!!staffClinic} onOpenChange={(open) => !open && setStaffClinic(null)}>
        <DialogContent className="w-[min(92vw,42rem)] max-h-[88dvh] overflow-y-auto overflow-x-hidden">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Users className="h-4 w-4 text-emerald-600" />
              Manage Personnel — {staffClinic?.clinic_name}
            </DialogTitle>
            <DialogDescription className="text-xs">
              Assign existing veterinarians and staff by their email address or create new clinic
              accounts scoped to {staffClinic?.clinic_name}.
            </DialogDescription>
          </DialogHeader>

          {staffError && (
            <div className="p-2.5 rounded-lg bg-red-50 border border-red-200 text-red-700 text-xs flex items-center gap-2">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{staffError}</span>
            </div>
          )}

          <div className="space-y-5 text-xs min-w-0">
            {/* 1. Currently Assigned Doctors & Staff */}
            <div className="space-y-2">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-600">
                Assigned Doctors &amp; Staff ({assignedToClinic.length})
              </h3>
              {personnelLoading ? (
                <p className="text-slate-500 py-2">Loading personnel...</p>
              ) : assignedToClinic.length === 0 ? (
                <div className="p-3 rounded-lg border border-dashed border-slate-200 bg-slate-50 text-slate-500">
                  No veterinarians or staff assigned to this clinic yet.
                </div>
              ) : (
                <div className="space-y-2">
                  {assignedToClinic.map((member) => (
                    <div
                      key={member.user_id}
                      className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 p-2.5 rounded-lg border border-slate-200 bg-white"
                    >
                      <div className="space-y-0.5">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-semibold text-slate-900">{member.full_name}</span>
                          <Badge
                            variant={member.role === 'vet' ? 'default' : 'outline'}
                            className="text-[10px]"
                          >
                            {member.role === 'vet' ? 'Veterinarian' : 'Clinic Staff'}
                          </Badge>
                        </div>
                        <p className="text-[11px] text-slate-500">
                          {member.email}
                          {member.phone_number ? ` • ${member.phone_number}` : ''}
                        </p>
                        {member.role === 'vet' && (member.license_number || member.specialization) && (
                          <p className="text-[11px] text-emerald-700 font-medium">
                            {member.license_number ? `PRC #${member.license_number}` : ''}
                            {member.license_number && member.specialization ? ' • ' : ''}
                            {member.specialization || ''}
                          </p>
                        )}
                      </div>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="h-7 text-[11px] text-red-600 border-red-200 hover:bg-red-50 self-start sm:self-center"
                        disabled={assignMutation.isPending}
                        onClick={() =>
                          assignMutation.mutate({ user_id: member.user_id, clinic_id: null })
                        }
                      >
                        <UserMinus className="h-3 w-3" /> Unassign
                      </Button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* 2. Assign Existing Vet / Staff by Email */}
            <div className="space-y-2 pt-3 border-t border-slate-100">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-600">
                Assign Existing Vet or Staff by Email
              </h3>
              <div className="flex flex-col sm:flex-row gap-2">
                <Input
                  type="email"
                  value={assignEmailInput}
                  onChange={(e) => {
                    setAssignEmailInput(e.target.value);
                    setStaffError(null);
                  }}
                  placeholder="Enter vet or staff email (e.g. doctor@clinic.ph)"
                  className="h-9 text-xs bg-white flex-1"
                />
                <Button
                  type="button"
                  size="sm"
                  disabled={
                    !matchedAssignUser ||
                    !staffClinic ||
                    isAlreadyInClinic ||
                    assignMutation.isPending
                  }
                  onClick={() => {
                    if (!staffClinic || !matchedAssignUser) return;
                    assignMutation.mutate({
                      user_id: matchedAssignUser.user_id,
                      clinic_id: staffClinic.clinic_id,
                    });
                  }}
                >
                  <UserPlus className="h-3.5 w-3.5" /> Assign to Clinic
                </Button>
              </div>

              {assignEmailInput.trim() !== '' && (
                <div className="rounded-lg border p-2.5 text-[11px]">
                  {!matchedAssignUser ? (
                    <span className="text-slate-500">
                      No Veterinarian or Clinic Staff account matches &ldquo;{assignEmailInput.trim()}
                      &rdquo;.
                    </span>
                  ) : isAlreadyInClinic ? (
                    <span className="text-amber-700">
                      <strong>{matchedAssignUser.full_name}</strong> is already assigned to{' '}
                      {staffClinic?.clinic_name}.
                    </span>
                  ) : (
                    <div className="flex items-center justify-between gap-2 flex-wrap text-slate-700">
                      <span>
                        Matched: <strong>{matchedAssignUser.full_name}</strong> (
                        {matchedAssignUser.role === 'vet' ? 'Veterinarian' : 'Clinic Staff'}) •{' '}
                        {matchedAssignUser.email}
                      </span>
                      <Badge variant="outline" className="text-[10px]">
                        {matchedAssignUser.clinic_name
                          ? `Currently: ${matchedAssignUser.clinic_name}`
                          : 'Unassigned'}
                      </Badge>
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* 3. Create & Assign New Vet / Staff */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                setStaffError(null);
                createPersonnelMutation.mutate();
              }}
              className="space-y-3 pt-3 border-t border-slate-100"
            >
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-600">
                Create &amp; Assign New Account
              </h3>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <Label className="text-xs font-semibold">Full Name *</Label>
                  <Input
                    value={newFullName}
                    onChange={(e) => setNewFullName(e.target.value)}
                    placeholder="e.g. Dr. Elena Santos, DVM"
                    required
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs font-semibold">Role *</Label>
                  <Select
                    value={newRole}
                    onValueChange={(v) => setNewRole(v as 'vet' | 'staff')}
                  >
                    <SelectTrigger className="h-9 text-xs bg-white">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="vet">Attending Veterinarian (Vet)</SelectItem>
                      <SelectItem value="staff">Clinic Staff / Reception</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1">
                  <Label className="text-xs font-semibold">Email *</Label>
                  <Input
                    type="email"
                    value={newEmail}
                    onChange={(e) => setNewEmail(e.target.value)}
                    placeholder="doctor@clinic.ph"
                    required
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs font-semibold">Initial Password *</Label>
                  <Input
                    type="password"
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder="Minimum 6 characters"
                    minLength={6}
                    required
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs font-semibold">Phone Number</Label>
                  <Input
                    value={newPhone}
                    onChange={(e) => setNewPhone(e.target.value)}
                    placeholder="+63 917..."
                  />
                </div>

                {newRole === 'vet' && (
                  <>
                    <div className="space-y-1">
                      <Label className="text-xs font-semibold">PRC License Number</Label>
                      <Input
                        value={newLicense}
                        onChange={(e) => setNewLicense(e.target.value)}
                        placeholder="e.g. PRC-0098421"
                      />
                    </div>
                    <div className="space-y-1 sm:col-span-2">
                      <Label className="text-xs font-semibold">Specialization</Label>
                      <Input
                        value={newSpecialization}
                        onChange={(e) => setNewSpecialization(e.target.value)}
                        placeholder="e.g. Small Animal Internal Medicine & Surgery"
                      />
                    </div>
                  </>
                )}
              </div>

              <div className="flex justify-end gap-2 pt-1">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setStaffClinic(null)}
                >
                  Close
                </Button>
                <Button type="submit" size="sm" disabled={createPersonnelMutation.isPending}>
                  {createPersonnelMutation.isPending
                    ? 'Creating...'
                    : `Create & Assign ${newRole === 'vet' ? 'Veterinarian' : 'Staff'}`}
                </Button>
              </div>
            </form>
          </div>
        </DialogContent>
      </Dialog>

      {/* Edit Clinic Dialog */}
      <Dialog open={!!editClinic} onOpenChange={(open) => !open && setEditClinic(null)}>
        <DialogContent className="w-[min(92vw,32rem)] max-h-[88dvh] overflow-y-auto overflow-x-hidden">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Pencil className="h-4 w-4 text-emerald-600" />
              Edit Clinic Record
            </DialogTitle>
          </DialogHeader>

          {editClinicError && (
            <div className="p-2.5 rounded-lg bg-red-50 border border-red-200 text-red-700 text-xs flex items-center gap-2">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{editClinicError}</span>
            </div>
          )}

          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (editSelectedServices.length === 0) {
                setEditClinicError('Please select at least one service offered.');
                return;
              }
              setEditClinicError(null);
              updateClinicMutation.mutate();
            }}
            className="space-y-3.5 text-xs min-w-0 w-full"
          >
            <div className="space-y-1">
              <Label className="text-xs font-semibold">Facility Name *</Label>
              <Input
                value={editClinicName}
                onChange={(e) => setEditClinicName(e.target.value)}
                required
              />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label className="text-xs font-semibold">City / Municipality *</Label>
                <Input
                  value={editLocation}
                  onChange={(e) => setEditLocation(e.target.value)}
                  required
                />
              </div>
              <div className="space-y-1">
                <Label className="text-xs font-semibold">Contact *</Label>
                <Input
                  value={editContactInfo}
                  onChange={(e) => setEditContactInfo(e.target.value)}
                  required
                />
              </div>
            </div>
            <div className="space-y-1">
              <Label className="text-xs font-semibold">Street Address</Label>
              <Input
                value={editAddressDetail}
                onChange={(e) => setEditAddressDetail(e.target.value)}
              />
            </div>
            <div className="space-y-1 min-w-0">
              <Label className="text-xs font-semibold">Services Offered *</Label>
              <Popover open={editServicesDropdownOpen} onOpenChange={setEditServicesDropdownOpen}>
                <PopoverTrigger asChild>
                  <Button
                    type="button"
                    variant="outline"
                    className="w-full min-w-0 max-w-full justify-between h-9 px-3 text-xs font-normal bg-white overflow-hidden"
                  >
                    <span className="truncate text-left flex-1 min-w-0">
                      {editSelectedServices.length > 0
                        ? editSelectedServices.join(', ')
                        : 'Select services offered...'}
                    </span>
                    <ChevronDown className="h-3.5 w-3.5 text-slate-400 shrink-0 ml-2" />
                  </Button>
                </PopoverTrigger>
                <PopoverContent
                  align="start"
                  className="w-[var(--radix-popover-trigger-width)] p-1.5"
                >
                  <div className="space-y-0.5 max-h-56 overflow-y-auto">
                    {Array.from(
                      new Set([...STANDARD_CLINIC_SERVICES, ...editSelectedServices])
                    ).map((service) => {
                      const checked = editSelectedServices.includes(service);
                      return (
                        <button
                          key={service}
                          type="button"
                          onClick={() => toggleEditService(service)}
                          className="w-full flex items-center gap-2 px-2.5 py-2 rounded-md text-xs text-left hover:bg-slate-100 transition-colors cursor-pointer"
                        >
                          <span
                            className={
                              checked
                                ? 'w-4 h-4 rounded border border-emerald-600 bg-emerald-600 text-white flex items-center justify-center shrink-0'
                                : 'w-4 h-4 rounded border border-slate-300 bg-white flex items-center justify-center shrink-0'
                            }
                          >
                            {checked && <Check className="h-3 w-3" />}
                          </span>
                          <span className="text-slate-800">{service}</span>
                        </button>
                      );
                    })}
                  </div>
                </PopoverContent>
              </Popover>
              <p className="text-[10px] text-slate-400">
                {editSelectedServices.length} service
                {editSelectedServices.length === 1 ? '' : 's'} selected
              </p>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setEditClinic(null)}
              >
                Cancel
              </Button>
              <Button type="submit" size="sm" disabled={updateClinicMutation.isPending}>
                {updateClinicMutation.isPending ? 'Saving...' : 'Save Changes'}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* Edit Personnel Dialog */}
      <Dialog open={!!editPerson} onOpenChange={(open) => !open && setEditPerson(null)}>
        <DialogContent className="w-[min(92vw,32rem)] max-h-[88dvh] overflow-y-auto overflow-x-hidden">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Pencil className="h-4 w-4 text-emerald-600" />
              Edit Personnel Record
            </DialogTitle>
          </DialogHeader>

          {editPersonError && (
            <div className="p-2.5 rounded-lg bg-red-50 border border-red-200 text-red-700 text-xs flex items-center gap-2">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{editPersonError}</span>
            </div>
          )}

          <form
            onSubmit={(e) => {
              e.preventDefault();
              setEditPersonError(null);
              updatePersonnelMutation.mutate();
            }}
            className="space-y-3.5 text-xs min-w-0 w-full"
          >
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label className="text-xs font-semibold">Full Name *</Label>
                <Input
                  value={editPersonName}
                  onChange={(e) => setEditPersonName(e.target.value)}
                  required
                />
              </div>
              <div className="space-y-1">
                <Label className="text-xs font-semibold">Role *</Label>
                <Select
                  value={editPersonRole}
                  onValueChange={(v) => setEditPersonRole(v as 'vet' | 'staff')}
                >
                  <SelectTrigger className="h-9 text-xs bg-white">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="vet">Attending Veterinarian (Vet)</SelectItem>
                    <SelectItem value="staff">Clinic Staff / Reception</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1">
                <Label className="text-xs font-semibold">Email *</Label>
                <Input
                  type="email"
                  value={editPersonEmail}
                  onChange={(e) => setEditPersonEmail(e.target.value)}
                  required
                />
              </div>
              <div className="space-y-1">
                <Label className="text-xs font-semibold">Phone Number</Label>
                <Input
                  value={editPersonPhone}
                  onChange={(e) => setEditPersonPhone(e.target.value)}
                />
              </div>
              {editPersonRole === 'vet' && (
                <>
                  <div className="space-y-1">
                    <Label className="text-xs font-semibold">PRC License Number</Label>
                    <Input
                      value={editPersonLicense}
                      onChange={(e) => setEditPersonLicense(e.target.value)}
                    />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs font-semibold">Specialization</Label>
                    <Input
                      value={editPersonSpec}
                      onChange={(e) => setEditPersonSpec(e.target.value)}
                    />
                  </div>
                </>
              )}
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setEditPerson(null)}
              >
                Cancel
              </Button>
              <Button type="submit" size="sm" disabled={updatePersonnelMutation.isPending}>
                {updatePersonnelMutation.isPending ? 'Saving...' : 'Save Changes'}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
