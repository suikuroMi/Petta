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
import {
  AlertCircle,
  Check,
  CheckCircle2,
  ChevronDown,
  Plus,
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

export default function AdminClinicsVerificationPage() {
  const queryClient = useQueryClient();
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

  // Clinic Personnel Modal state
  const [staffClinic, setStaffClinic] = useState<AdminClinicRow | null>(null);
  const [assignUserId, setAssignUserId] = useState('');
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
      setAssignUserId('');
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

  const assignedToClinic = staffClinic
    ? allPersonnel.filter((u) => u.clinic_id === staffClinic.clinic_id)
    : [];
  const assignablePersonnel = staffClinic
    ? allPersonnel.filter((u) => u.clinic_id !== staffClinic.clinic_id)
    : [];

  return (
    <div className="w-full max-w-6xl mx-auto px-[clamp(0.75rem,3vw,1.5rem)] py-[clamp(1rem,2.5vh,1.75rem)] space-y-[clamp(1rem,2.5vh,1.5rem)] overflow-x-hidden">
      <div className="flex flex-col sm:flex-row justify-between sm:items-center gap-3">
        <div>
          <h1 className="text-[clamp(1.25rem,4vw,1.75rem)] font-bold text-slate-900 leading-tight">
            Clinic Governance &amp; Verification
          </h1>
          <p className="text-xs text-slate-500">
            Verify licensed veterinary facilities and assign attending veterinarians and clinic staff.
          </p>
        </div>

        <Button size="sm" onClick={() => setAddOpen(true)}>
          <Plus className="h-4 w-4" /> Register Partner Clinic
        </Button>
      </div>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">Registered Veterinary Facilities</CardTitle>
        </CardHeader>
        <CardContent>
          {isLoading ? (
            <div className="py-6 text-center text-xs text-slate-500">
              Loading clinic registry...
            </div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-[70px]">ID</TableHead>
                  <TableHead>Facility Name</TableHead>
                  <TableHead>Location</TableHead>
                  <TableHead>Contact</TableHead>
                  <TableHead>Services</TableHead>
                  <TableHead>Personnel</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="text-right">Action</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {clinics.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={8} className="text-center py-6 text-xs text-slate-500">
                      No clinics registered.
                    </TableCell>
                  </TableRow>
                ) : (
                  clinics.map((clinic) => (
                    <TableRow key={clinic.clinic_id}>
                      <TableCell className="font-mono text-xs">#{clinic.clinic_id}</TableCell>
                      <TableCell className="font-semibold text-xs">
                        {clinic.clinic_name}
                      </TableCell>
                      <TableCell className="text-xs">{clinic.location}</TableCell>
                      <TableCell className="text-xs">{clinic.contact_info}</TableCell>
                      <TableCell className="text-xs max-w-xs truncate">
                        {clinic.services_offered}
                      </TableCell>
                      <TableCell className="text-xs">
                        <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-slate-700">
                          <Stethoscope className="h-3.5 w-3.5 text-emerald-600" />
                          {clinic.vet_count ?? 0} Vet{(clinic.vet_count ?? 0) === 1 ? '' : 's'}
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
                        <div className="inline-flex items-center justify-end gap-2">
                          <Button
                            size="sm"
                            variant="outline"
                            className="h-8 text-xs"
                            onClick={() => {
                              setStaffError(null);
                              setAssignUserId('');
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
                  ))
                )}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      {/* Register Partner Clinic Dialog */}
      <Dialog open={addOpen} onOpenChange={setAddOpen}>
        <DialogContent className="w-[min(92vw,32rem)] max-h-[88dvh] overflow-y-auto overflow-x-hidden">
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
            className="space-y-3.5 text-xs min-w-0 w-full"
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
            <div className="grid grid-cols-2 gap-3">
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
            <div className="space-y-1 min-w-0">
              <Label className="text-xs font-semibold">Services Offered *</Label>
              <Popover open={servicesDropdownOpen} onOpenChange={setServicesDropdownOpen}>
                <PopoverTrigger asChild>
                  <Button
                    type="button"
                    variant="outline"
                    className="w-full min-w-0 max-w-full justify-between h-9 px-3 text-xs font-normal bg-white overflow-hidden"
                  >
                    <span className="truncate text-left flex-1 min-w-0">
                      {selectedServices.length > 0
                        ? selectedServices.join(', ')
                        : 'Select services offered...'}
                    </span>
                    <ChevronDown className="h-3.5 w-3.5 text-slate-400 shrink-0 ml-2" />
                  </Button>
                </PopoverTrigger>
                <PopoverContent align="start" className="w-[var(--radix-popover-trigger-width)] p-1.5">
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
        <DialogContent className="w-[min(calc(100vw-2rem),42rem)] max-h-[88dvh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Users className="h-4 w-4 text-emerald-600" />
              Manage Personnel — {staffClinic?.clinic_name}
            </DialogTitle>
            <DialogDescription className="text-xs">
              Assign existing veterinarians and staff or create new clinic accounts scoped to{' '}
              {staffClinic?.clinic_name}.
            </DialogDescription>
          </DialogHeader>

          {staffError && (
            <div className="p-2.5 rounded-lg bg-red-50 border border-red-200 text-red-700 text-xs flex items-center gap-2">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{staffError}</span>
            </div>
          )}

          <div className="space-y-5 text-xs">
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

            {/* 2. Assign Existing Vet / Staff */}
            <div className="space-y-2 pt-3 border-t border-slate-100">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-600">
                Assign Existing Vet or Staff
              </h3>
              <div className="flex flex-col sm:flex-row gap-2">
                <div className="flex-1">
                  <Select value={assignUserId} onValueChange={setAssignUserId}>
                    <SelectTrigger className="h-9 text-xs bg-white">
                      <SelectValue
                        placeholder={
                          assignablePersonnel.length === 0
                            ? 'No other vets/staff available to assign'
                            : 'Select a veterinarian or staff member...'
                        }
                      />
                    </SelectTrigger>
                    <SelectContent>
                      {assignablePersonnel.map((u) => (
                        <SelectItem key={u.user_id} value={String(u.user_id)}>
                          {u.full_name} ({u.role === 'vet' ? 'Vet' : 'Staff'}) —{' '}
                          {u.clinic_name ? `Currently: ${u.clinic_name}` : 'Unassigned'}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <Button
                  type="button"
                  size="sm"
                  disabled={!assignUserId || !staffClinic || assignMutation.isPending}
                  onClick={() => {
                    if (!staffClinic || !assignUserId) return;
                    assignMutation.mutate({
                      user_id: Number(assignUserId),
                      clinic_id: staffClinic.clinic_id,
                    });
                  }}
                >
                  <UserPlus className="h-3.5 w-3.5" /> Assign to Clinic
                </Button>
              </div>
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
    </div>
  );
}
