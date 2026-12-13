'use client';

import { useMemo, useState } from 'react';
import type { Clinic } from '@/types';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import {
  ColumnVisibilityMenu,
  CsvExportButton,
  DataTablePagination,
  SortableHead,
  type SortDirection,
} from '@/components/ui/data-table-controls';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { downloadCsv } from '@/lib/export-csv';
import { CheckCircle2, Eye, Pencil, XCircle } from 'lucide-react';
import { cn } from '@/lib/utils';

type ClinicSortKey = 'clinic_name' | 'location' | 'personnel' | 'status';

const OPTIONAL_COLUMNS = [
  { key: 'location', label: 'Location & Contact' },
  { key: 'hours', label: 'Operating Hours' },
  { key: 'personnel', label: 'Personnel Count' },
  { key: 'status', label: 'Status Badges' },
];

interface ClinicsManagementTabProps {
  clinics: Clinic[];
  isLoading: boolean;
  onViewDetails: (clinic: Clinic) => void;
  onEditClinic: (clinic: Clinic) => void;
  onToggleFlags: (params: { clinic_id: number; verified?: boolean; is_active?: boolean }) => void;
}

export function ClinicsManagementTab({
  clinics,
  isLoading,
  onViewDetails,
  onEditClinic,
  onToggleFlags,
}: ClinicsManagementTabProps) {
  const [sortKey, setSortKey] = useState<ClinicSortKey>('clinic_name');
  const [sortDir, setSortDir] = useState<SortDirection>('asc');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [hiddenCols, setHiddenCols] = useState<string[]>([]);
  const [confirmDeactivate, setConfirmDeactivate] = useState<Clinic | null>(null);

  const toggleSort = (key: ClinicSortKey) => {
    if (sortKey === key) {
      setSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortKey(key);
      setSortDir('asc');
    }
    setPage(1);
  };

  const sortedClinics = useMemo(() => {
    const copy = [...clinics];
    copy.sort((a, b) => {
      let cmp = 0;
      if (sortKey === 'clinic_name') cmp = a.clinic_name.localeCompare(b.clinic_name);
      else if (sortKey === 'location') cmp = a.location.localeCompare(b.location);
      else if (sortKey === 'personnel') {
        const aTotal = (a.vet_count ?? 0) + (a.staff_count ?? 0);
        const bTotal = (b.vet_count ?? 0) + (b.staff_count ?? 0);
        cmp = aTotal - bTotal;
      } else {
        const aRank = (a.is_active !== false ? 2 : 0) + (a.verified ? 1 : 0);
        const bRank = (b.is_active !== false ? 2 : 0) + (b.verified ? 1 : 0);
        cmp = aRank - bRank;
      }
      return sortDir === 'asc' ? cmp : -cmp;
    });
    return copy;
  }, [clinics, sortKey, sortDir]);

  const paginated = sortedClinics.slice((page - 1) * pageSize, page * pageSize);
  const isVisible = (key: string) => !hiddenCols.includes(key);

  return (
    <>
      <Card>
        <CardHeader className="pb-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <CardTitle className="text-base">
            Registered Veterinary Facilities ({sortedClinics.length})
          </CardTitle>
          <div className="flex items-center gap-2">
            <ColumnVisibilityMenu
              columns={OPTIONAL_COLUMNS}
              hiddenKeys={hiddenCols}
              onToggle={(key) =>
                setHiddenCols((prev) =>
                  prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]
                )
              }
            />
            <CsvExportButton
              disabled={sortedClinics.length === 0}
              onClick={() =>
                downloadCsv('petta-clinics', sortedClinics, [
                  { header: 'Clinic ID', accessor: (c) => c.clinic_id },
                  { header: 'Clinic Name', accessor: (c) => c.clinic_name },
                  { header: 'Location', accessor: (c) => c.location },
                  { header: 'Address', accessor: (c) => c.address_detail || '' },
                  { header: 'Contact', accessor: (c) => c.contact_info },
                  { header: 'Email', accessor: (c) => c.email || '' },
                  { header: 'Hours', accessor: (c) => c.operating_hours || '' },
                  { header: 'Services', accessor: (c) => c.services_offered },
                  { header: 'Verified', accessor: (c) => (c.verified ? 'Yes' : 'Pending') },
                  { header: 'Status', accessor: (c) => (c.is_active !== false ? 'Active' : 'Inactive') },
                ])
              }
            />
          </div>
        </CardHeader>

        <CardContent>
          {isLoading ? (
            <div className="py-6 text-center text-xs text-slate-500">Loading clinics...</div>
          ) : sortedClinics.length === 0 ? (
            <div className="py-8 text-center text-xs text-slate-500 border border-dashed border-slate-200 rounded-xl">
              No clinics match the current search filter.
            </div>
          ) : (
            <>
              <div className="lg:hidden space-y-3">
                {paginated.map((clinic) => (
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
                    <p className="text-xs text-slate-600 line-clamp-2">{clinic.services_offered}</p>
                    <div className="text-xs text-slate-500 flex flex-wrap gap-x-3 gap-y-1">
                      <span>{clinic.operating_hours || 'Mon-Sat 08:30 AM - 05:30 PM'}</span>
                      <span>
                        {clinic.vet_count ?? 0} {clinic.vet_count === 1 ? 'Vet' : 'Vets'} •{' '}
                        {clinic.staff_count ?? 0} Staff
                      </span>
                    </div>
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      <Button
                        size="sm"
                        variant="outline"
                        className="text-xs"
                        onClick={() => onViewDetails(clinic)}
                      >
                        <Eye className="h-3.5 w-3.5" /> Details
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        className="text-xs"
                        onClick={() => onEditClinic(clinic)}
                      >
                        <Pencil className="h-3.5 w-3.5" /> Edit
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        className="text-xs"
                        onClick={() =>
                          onToggleFlags({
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
                        onClick={() => {
                          if (clinic.is_active !== false) {
                            setConfirmDeactivate(clinic);
                          } else {
                            onToggleFlags({ clinic_id: clinic.clinic_id, is_active: true });
                          }
                        }}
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
                      <TableHead>
                        <SortableHead
                          label="Facility"
                          active={sortKey === 'clinic_name'}
                          direction={sortDir}
                          onClick={() => toggleSort('clinic_name')}
                        />
                      </TableHead>
                      {isVisible('location') && (
                        <TableHead>
                          <SortableHead
                            label="Location & Contact"
                            active={sortKey === 'location'}
                            direction={sortDir}
                            onClick={() => toggleSort('location')}
                          />
                        </TableHead>
                      )}
                      {isVisible('hours') && <TableHead>Hours</TableHead>}
                      {isVisible('personnel') && (
                        <TableHead>
                          <SortableHead
                            label="Personnel"
                            active={sortKey === 'personnel'}
                            direction={sortDir}
                            onClick={() => toggleSort('personnel')}
                          />
                        </TableHead>
                      )}
                      {isVisible('status') && (
                        <TableHead>
                          <SortableHead
                            label="Status"
                            active={sortKey === 'status'}
                            direction={sortDir}
                            onClick={() => toggleSort('status')}
                          />
                        </TableHead>
                      )}
                      <TableHead className="text-right">Actions</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {paginated.map((clinic) => (
                      <TableRow key={clinic.clinic_id}>
                        <TableCell className="text-xs">
                          <div className="font-bold text-slate-900">
                            #{clinic.clinic_id} {clinic.clinic_name}
                          </div>
                          <div className="text-[11px] text-slate-500 truncate max-w-[14rem]">
                            {clinic.services_offered}
                          </div>
                        </TableCell>
                        {isVisible('location') && (
                          <TableCell className="text-xs">
                            <div>{clinic.location}</div>
                            <div className="text-[11px] text-slate-500">{clinic.contact_info}</div>
                            {clinic.email && (
                              <div className="text-[11px] text-slate-400">{clinic.email}</div>
                            )}
                          </TableCell>
                        )}
                        {isVisible('hours') && (
                          <TableCell className="text-[11px] text-slate-600">
                            {clinic.operating_hours || 'Mon-Sat 08:30 AM - 05:30 PM'}
                          </TableCell>
                        )}
                        {isVisible('personnel') && (
                          <TableCell className="text-[11px] text-slate-600">
                            {clinic.vet_count ?? 0} {clinic.vet_count === 1 ? 'Vet' : 'Vets'} •{' '}
                            {clinic.staff_count ?? 0} Staff
                          </TableCell>
                        )}
                        {isVisible('status') && (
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
                        )}
                        <TableCell className="text-right">
                          <div className="flex flex-wrap justify-end gap-1.5">
                            <Button
                              size="sm"
                              variant="outline"
                              className="h-7 text-[11px]"
                              onClick={() => onViewDetails(clinic)}
                            >
                              <Eye className="h-3 w-3" /> Details
                            </Button>
                            <Button
                              size="sm"
                              variant="outline"
                              className="h-7 text-[11px]"
                              onClick={() => onEditClinic(clinic)}
                            >
                              <Pencil className="h-3 w-3" /> Edit
                            </Button>
                            <Button
                              size="sm"
                              variant="outline"
                              className="h-7 text-[11px]"
                              onClick={() =>
                                onToggleFlags({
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
                              onClick={() => {
                                if (clinic.is_active !== false) {
                                  setConfirmDeactivate(clinic);
                                } else {
                                  onToggleFlags({ clinic_id: clinic.clinic_id, is_active: true });
                                }
                              }}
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

              <div className="pt-2">
                <DataTablePagination
                  totalItems={sortedClinics.length}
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

      <ConfirmDialog
        open={Boolean(confirmDeactivate)}
        onOpenChange={(open) => {
          if (!open) setConfirmDeactivate(null);
        }}
        title={`Deactivate ${confirmDeactivate?.clinic_name ?? 'clinic'}?`}
        description="Inactive clinics cannot receive new bookings, new staff assignments, or new veterinarian assignments. Existing medical records and history remain preserved."
        confirmLabel="Deactivate Clinic"
        onConfirm={() => {
          if (confirmDeactivate) {
            onToggleFlags({ clinic_id: confirmDeactivate.clinic_id, is_active: false });
            setConfirmDeactivate(null);
          }
        }}
      />
    </>
  );
}
