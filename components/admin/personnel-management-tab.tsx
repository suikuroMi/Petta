'use client';

import { useMemo, useState } from 'react';
import type {
  Appointment,
  ClinicStaffAssignment,
  User,
  VetClinicAssignment,
} from '@/types';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import {
  CsvExportButton,
  DataTablePagination,
  SortableHead,
  type SortDirection,
} from '@/components/ui/data-table-controls';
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
import { downloadCsv } from '@/lib/export-csv';
import { Pencil, Plus } from 'lucide-react';
import { cn } from '@/lib/utils';

type PersonSortKey = 'full_name' | 'status';

interface PersonnelManagementTabProps {
  role: 'staff' | 'vet';
  personnel: User[];
  isLoading: boolean;
  staffAssignments?: ClinicStaffAssignment[];
  vetAssignments?: VetClinicAssignment[];
  appointments?: Appointment[];
  onCreatePerson: () => void;
  onEditPerson: (user: User) => void;
  onAssignClinic: (user: User) => void;
  onToggleActive: (params: { user_id: number; is_active: boolean }) => void;
  onEndAssignment: (params: { role: 'vet' | 'staff'; assignment_id: number }) => void;
  onAssignAppointmentVet?: (params: { appt_id: number; vet_id: number | null }) => void;
}

export function PersonnelManagementTab({
  role,
  personnel,
  isLoading,
  staffAssignments = [],
  vetAssignments = [],
  appointments = [],
  onCreatePerson,
  onEditPerson,
  onAssignClinic,
  onToggleActive,
  onEndAssignment,
  onAssignAppointmentVet,
}: PersonnelManagementTabProps) {
  const [sortKey, setSortKey] = useState<PersonSortKey>('full_name');
  const [sortDir, setSortDir] = useState<SortDirection>('asc');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [confirmDeactivateUser, setConfirmDeactivateUser] = useState<User | null>(null);
  const [confirmEndAssignment, setConfirmEndAssignment] = useState<{
    role: 'vet' | 'staff';
    assignment_id: number;
    label: string;
  } | null>(null);

  const toggleSort = (key: PersonSortKey) => {
    if (sortKey === key) {
      setSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortKey(key);
      setSortDir('asc');
    }
    setPage(1);
  };

  const sortedPersonnel = useMemo(() => {
    const copy = [...personnel];
    copy.sort((a, b) => {
      const cmp =
        sortKey === 'full_name'
          ? a.full_name.localeCompare(b.full_name)
          : Number(b.is_active !== false) - Number(a.is_active !== false);
      return sortDir === 'asc' ? cmp : -cmp;
    });
    return copy;
  }, [personnel, sortKey, sortDir]);

  const paginated = sortedPersonnel.slice((page - 1) * pageSize, page * pageSize);

  const activeAppointments = useMemo(
    () =>
      appointments
        .filter((a) => a.status !== 'Completed' && a.status !== 'Cancelled')
        .slice(0, 12),
    [appointments]
  );

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader className="pb-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <CardTitle className="text-base">
            {role === 'vet' ? 'Licensed Veterinarians' : 'Clinic Staff Accounts'} (
            {sortedPersonnel.length})
          </CardTitle>
          <div className="flex items-center gap-2">
            <CsvExportButton
              disabled={sortedPersonnel.length === 0}
              onClick={() =>
                downloadCsv(`petta-${role}-roster`, sortedPersonnel, [
                  { header: 'User ID', accessor: (u) => u.user_id },
                  { header: 'Name', accessor: (u) => u.full_name },
                  { header: 'Email', accessor: (u) => u.email },
                  { header: 'Phone', accessor: (u) => u.phone_number || '' },
                  {
                    header: role === 'vet' ? 'License Number' : 'Title',
                    accessor: (u) =>
                      role === 'vet' ? u.license_number || '' : u.specialization || 'Clinic Staff',
                  },
                  {
                    header: 'Assigned Clinics',
                    accessor: (u) =>
                      u.assigned_clinics?.map((c) => c.clinic_name).join('; ') || 'Unassigned',
                  },
                  { header: 'Status', accessor: (u) => (u.is_active !== false ? 'Active' : 'Inactive') },
                ])
              }
            />
            <Button size="sm" onClick={onCreatePerson}>
              <Plus className="h-3.5 w-3.5" />
              {role === 'vet' ? 'Add Veterinarian' : 'Add Staff Member'}
            </Button>
          </div>
        </CardHeader>

        <CardContent>
          {isLoading ? (
            <div className="py-6 text-center text-xs text-slate-500">Loading personnel...</div>
          ) : sortedPersonnel.length === 0 ? (
            <div className="py-8 text-center text-xs text-slate-500 border border-dashed border-slate-200 rounded-xl">
              No {role === 'vet' ? 'veterinarians' : 'staff accounts'} match the current search.
            </div>
          ) : (
            <>
              <div className="lg:hidden space-y-3">
                {paginated.map((person) => (
                  <div
                    key={person.user_id}
                    className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/50 space-y-2 text-xs"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="font-bold text-slate-900">{person.full_name}</div>
                        <div className="text-slate-600">{person.email}</div>
                        {role === 'vet' ? (
                          <div className="font-mono text-slate-500">
                            {person.license_number || 'Pending PRC'} •{' '}
                            {person.specialization || 'General Practice'}
                          </div>
                        ) : (
                          person.phone_number && (
                            <div className="text-slate-500">{person.phone_number}</div>
                          )
                        )}
                      </div>
                      <Badge
                        variant="outline"
                        className={
                          person.is_active !== false
                            ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                            : 'bg-red-50 text-red-700 border-red-200'
                        }
                      >
                        {person.is_active !== false ? 'Active' : 'Inactive'}
                      </Badge>
                    </div>
                    <div className="flex flex-wrap gap-1">
                      {person.assigned_clinics && person.assigned_clinics.length > 0 ? (
                        person.assigned_clinics.map((ac) => (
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
                        onClick={() => onEditPerson(person)}
                      >
                        <Pencil className="h-3.5 w-3.5" /> Edit
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        className="text-xs"
                        disabled={person.is_active === false}
                        onClick={() => onAssignClinic(person)}
                      >
                        Assign Clinic
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        className={cn(
                          'text-xs',
                          person.is_active !== false
                            ? 'text-red-600 border-red-200'
                            : 'text-emerald-700 border-emerald-200'
                        )}
                        onClick={() => {
                          if (person.is_active !== false) {
                            setConfirmDeactivateUser(person);
                          } else {
                            onToggleActive({ user_id: person.user_id, is_active: true });
                          }
                        }}
                      >
                        {person.is_active !== false ? 'Deactivate' : 'Activate'}
                      </Button>
                    </div>
                  </div>
                ))}
              </div>

              <div className="hidden lg:block">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>
                        <SortableHead
                          label={role === 'vet' ? 'Veterinarian' : 'Name & Contact'}
                          active={sortKey === 'full_name'}
                          direction={sortDir}
                          onClick={() => toggleSort('full_name')}
                        />
                      </TableHead>
                      <TableHead>
                        {role === 'vet' ? 'License & Specialization' : 'Role / Permissions'}
                      </TableHead>
                      <TableHead>Assigned Clinic(s)</TableHead>
                      <TableHead>
                        <SortableHead
                          label="Status"
                          active={sortKey === 'status'}
                          direction={sortDir}
                          onClick={() => toggleSort('status')}
                        />
                      </TableHead>
                      <TableHead className="text-right">Actions</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {paginated.map((person) => (
                      <TableRow key={person.user_id}>
                        <TableCell className="text-xs">
                          <div className="font-bold text-slate-900">{person.full_name}</div>
                          <div className="text-[11px] text-slate-500">{person.email}</div>
                          {person.phone_number && (
                            <div className="text-[11px] text-slate-400">{person.phone_number}</div>
                          )}
                        </TableCell>
                        <TableCell className="text-xs">
                          {role === 'vet' ? (
                            <>
                              <div className="font-mono text-[11px]">
                                {person.license_number || 'Pending PRC'}
                              </div>
                              <div className="text-[11px] text-slate-500">
                                {person.specialization || 'General Practice'}
                              </div>
                            </>
                          ) : (
                            <>
                              <div className="font-semibold text-[11px]">
                                {person.specialization || 'Clinic Staff'}
                              </div>
                              {person.staff_permissions && (
                                <div className="text-[11px] text-slate-400 max-w-xs truncate">
                                  {person.staff_permissions}
                                </div>
                              )}
                            </>
                          )}
                        </TableCell>
                        <TableCell className="text-xs">
                          {person.assigned_clinics && person.assigned_clinics.length > 0 ? (
                            <div className="flex flex-wrap gap-1">
                              {person.assigned_clinics.map((ac) => (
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
                              person.is_active !== false
                                ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                : 'bg-red-50 text-red-700 border-red-200'
                            }
                          >
                            {person.is_active !== false ? 'Active' : 'Inactive'}
                          </Badge>
                        </TableCell>
                        <TableCell className="text-right">
                          <div className="flex flex-wrap justify-end gap-1.5">
                            <Button
                              size="sm"
                              variant="outline"
                              className="h-7 text-[11px]"
                              onClick={() => onEditPerson(person)}
                            >
                              <Pencil className="h-3 w-3" /> Edit
                            </Button>
                            <Button
                              size="sm"
                              variant="outline"
                              className="h-7 text-[11px]"
                              disabled={person.is_active === false}
                              onClick={() => onAssignClinic(person)}
                            >
                              Assign Clinic
                            </Button>
                            <Button
                              size="sm"
                              variant="outline"
                              className={cn(
                                'h-7 text-[11px]',
                                person.is_active !== false
                                  ? 'text-red-600 border-red-200'
                                  : 'text-emerald-700 border-emerald-200'
                              )}
                              onClick={() => {
                                if (person.is_active !== false) {
                                  setConfirmDeactivateUser(person);
                                } else {
                                  onToggleActive({ user_id: person.user_id, is_active: true });
                                }
                              }}
                            >
                              {person.is_active !== false ? 'Deactivate' : 'Activate'}
                            </Button>
                          </div>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>

              <div className="pt-2">
                <DataTablePagination
                  totalItems={sortedPersonnel.length}
                  page={page}
                  pageSize={pageSize}
                  onPageChange={setPage}
                  onPageSizeChange={setPageSize}
                />
              </div>
            </>
          )}
        </CardContent>
      </Card>

      {role === 'vet' && onAssignAppointmentVet && (
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-sm">Assign Veterinarians to Active Appointments</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            {activeAppointments.length === 0 ? (
              <p className="text-xs text-slate-500">No open appointments awaiting assignment.</p>
            ) : (
              activeAppointments.map((appt) => {
                const eligibleVets = personnel.filter(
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
                        onAssignAppointmentVet({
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
              })
            )}
          </CardContent>
        </Card>
      )}

      {/* Assignment History */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-sm">
            {role === 'vet' ? 'Veterinarian' : 'Staff'} Clinic Assignment History
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-2">
          {role === 'staff' ? (
            staffAssignments.length === 0 ? (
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
                        setConfirmEndAssignment({
                          role: 'staff',
                          assignment_id: a.assignment_id,
                          label: `${a.user_name ?? 'Staff'} at ${a.clinic_name ?? 'Clinic'}`,
                        })
                      }
                    >
                      End Assignment
                    </Button>
                  )}
                </div>
              ))
            )
          ) : vetAssignments.length === 0 ? (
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
                      setConfirmEndAssignment({
                        role: 'vet',
                        assignment_id: a.assignment_id,
                        label: `${a.vet_name ?? 'Doctor'} at ${a.clinic_name ?? 'Clinic'}`,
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

      <ConfirmDialog
        open={Boolean(confirmDeactivateUser)}
        onOpenChange={(open) => {
          if (!open) setConfirmDeactivateUser(null);
        }}
        title={`Deactivate ${confirmDeactivateUser?.full_name ?? 'account'}?`}
        description="Deactivated accounts cannot sign in or receive new clinic appointments. Historical clinical and audit records remain intact."
        confirmLabel="Deactivate Account"
        onConfirm={() => {
          if (confirmDeactivateUser) {
            onToggleActive({ user_id: confirmDeactivateUser.user_id, is_active: false });
            setConfirmDeactivateUser(null);
          }
        }}
      />

      <ConfirmDialog
        open={Boolean(confirmEndAssignment)}
        onOpenChange={(open) => {
          if (!open) setConfirmEndAssignment(null);
        }}
        title="End clinic assignment?"
        description={
          confirmEndAssignment
            ? `End active assignment for ${confirmEndAssignment.label}? Assignment history is preserved in the audit log.`
            : 'End assignment?'
        }
        confirmLabel="End Assignment"
        onConfirm={() => {
          if (confirmEndAssignment) {
            onEndAssignment({
              role: confirmEndAssignment.role,
              assignment_id: confirmEndAssignment.assignment_id,
            });
            setConfirmEndAssignment(null);
          }
        }}
      />
    </div>
  );
}
