import { NextResponse } from 'next/server';
import { getDb } from '@/lib/db';
import { forbiddenResponse, getSessionUser, unauthorizedResponse } from '@/lib/auth';
import { GovernanceError, updateClinicWithAudit } from '@/lib/services/clinic-governance';
import { clinicUpdateSchema, extractZodFieldErrors } from '@/lib/validations';
import type { Clinic } from '@/types';

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const user = await getSessionUser(request);
  if (!user) return unauthorizedResponse();
  if (user.role !== 'admin') {
    return forbiddenResponse('Only system administrators can inspect full clinic details');
  }

  const { id } = await context.params;
  const clinicId = Number(id);
  if (!Number.isInteger(clinicId) || clinicId <= 0) {
    return NextResponse.json({ message: 'Invalid clinic ID' }, { status: 400 });
  }

  const db = await getDb();
  const clinic = await db.get<Record<string, unknown>>(
    `SELECT c.*,
       (SELECT COUNT(*) FROM appointments a WHERE a.clinic_id = c.clinic_id) as total_appointments,
       (SELECT COUNT(*) FROM clinic_staff_assignments csa WHERE csa.clinic_id = c.clinic_id AND csa.is_active = 1) as staff_count,
       (SELECT COUNT(*) FROM veterinarian_clinic_assignments vca WHERE vca.clinic_id = c.clinic_id AND vca.is_active = 1) as vet_count
     FROM clinics c
     WHERE c.clinic_id = ?`,
    [clinicId]
  );

  if (!clinic) {
    return NextResponse.json({ message: 'Clinic not found' }, { status: 404 });
  }

  return NextResponse.json({
    ...(clinic as unknown as Clinic),
    clinic_id: Number(clinic.clinic_id),
    verified: Boolean(clinic.verified),
    is_active: clinic.is_active !== 0,
    total_appointments: Number(clinic.total_appointments ?? 0),
    staff_count: Number(clinic.staff_count ?? 0),
    vet_count: Number(clinic.vet_count ?? 0),
  });
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const user = await getSessionUser(request);
  if (!user) return unauthorizedResponse();
  if (user.role !== 'admin') {
    return forbiddenResponse('Only system administrators can update clinics');
  }

  const { id } = await context.params;
  const clinicId = Number(id);
  if (!Number.isInteger(clinicId) || clinicId <= 0) {
    return NextResponse.json({ message: 'Invalid clinic ID' }, { status: 400 });
  }

  try {
    const body = await request.json();
    const parsed = clinicUpdateSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          message: parsed.error.issues[0]?.message || 'Invalid clinic details',
          fieldErrors: extractZodFieldErrors(parsed.error),
        },
        { status: 400 }
      );
    }

    const updated = await updateClinicWithAudit(clinicId, parsed.data, user);
    return NextResponse.json(updated);
  } catch (error) {
    if (error instanceof GovernanceError) {
      return NextResponse.json({ message: error.message }, { status: error.status });
    }
    console.error('Update clinic error:', error);
    return NextResponse.json({ message: 'Failed to update clinic' }, { status: 500 });
  }
}
