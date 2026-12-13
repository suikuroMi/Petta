import { NextResponse } from 'next/server';
import { getDb } from '@/lib/db';
import { forbiddenResponse, getSessionUser, unauthorizedResponse } from '@/lib/auth';
import { recordAuditLog } from '@/lib/services/audit-log';
import { userCanAccessClinic } from '@/lib/services/clinic-access';
import { appointmentVetAssignSchema, extractZodFieldErrors } from '@/lib/validations';

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const user = await getSessionUser(request);
  if (!user) return unauthorizedResponse();

  if (!['admin', 'staff', 'vet'].includes(user.role)) {
    return forbiddenResponse('Only administrators or clinic personnel can assign veterinarians');
  }

  const { id } = await context.params;
  const apptId = Number(id);
  if (!Number.isInteger(apptId) || apptId <= 0) {
    return NextResponse.json({ message: 'Invalid appointment ID' }, { status: 400 });
  }

  try {
    const body = await request.json();
    const parsed = appointmentVetAssignSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          message: parsed.error.issues[0]?.message || 'Invalid veterinarian selection',
          fieldErrors: extractZodFieldErrors(parsed.error),
        },
        { status: 400 }
      );
    }

    const db = await getDb();
    const appt = await db.get<{
      appt_id: number;
      pet_id: number;
      clinic_id: number;
      attending_vet_id: number | null;
      status: string;
    }>(`SELECT appt_id, pet_id, clinic_id, attending_vet_id, status FROM appointments WHERE appt_id = ?`, [
      apptId,
    ]);

    if (!appt) {
      return NextResponse.json({ message: 'Appointment not found' }, { status: 404 });
    }

    if (user.role !== 'admin') {
      const hasClinicAccess = await userCanAccessClinic(db, user, Number(appt.clinic_id));
      if (!hasClinicAccess) {
        return forbiddenResponse('You can only manage appointments for your assigned clinic');
      }
    }

    if (appt.status === 'Completed' || appt.status === 'Cancelled') {
      return NextResponse.json(
        { message: `Cannot change veterinarian on a ${appt.status} appointment` },
        { status: 409 }
      );
    }

    const nextVetId = parsed.data.attending_vet_id;
    let nextVetName: string | null = null;

    if (nextVetId !== null) {
      const clinic = await db.get<{ clinic_id: number; is_active: number }>(
        `SELECT clinic_id, is_active FROM clinics WHERE clinic_id = ?`,
        [appt.clinic_id]
      );
      if (!clinic || clinic.is_active === 0) {
        return NextResponse.json(
          { message: 'Cannot assign a veterinarian to an inactive clinic appointment' },
          { status: 400 }
        );
      }

      const vet = await db.get<{
        user_id: number;
        full_name: string;
        role: string;
        is_active: number;
        clinic_id: number | null;
      }>(
        `SELECT user_id, full_name, role, is_active, clinic_id FROM users WHERE user_id = ?`,
        [nextVetId]
      );

      if (!vet || vet.role !== 'vet') {
        return NextResponse.json({ message: 'Selected user is not a veterinarian' }, { status: 400 });
      }
      if (vet.is_active === 0) {
        return NextResponse.json(
          { message: 'Inactive veterinarians cannot be assigned to new appointments' },
          { status: 400 }
        );
      }

      const activeAssign = await db.get<{ assignment_id: number }>(
        `SELECT assignment_id FROM veterinarian_clinic_assignments
         WHERE vet_id = ? AND clinic_id = ? AND is_active = 1`,
        [nextVetId, appt.clinic_id]
      );

      if (!activeAssign && Number(vet.clinic_id) !== Number(appt.clinic_id)) {
        return NextResponse.json(
          { message: 'Selected veterinarian is not actively assigned to this clinic' },
          { status: 400 }
        );
      }

      nextVetName = vet.full_name;
    }

    await db.transaction(async (tx) => {
      await tx.run(
        `UPDATE appointments SET attending_vet_id = ?, updated_at = CURRENT_TIMESTAMP WHERE appt_id = ?`,
        [nextVetId, apptId]
      );

      await recordAuditLog(tx, {
        recordType: 'appointment',
        recordId: apptId,
        action: 'appointment_vet_assigned',
        previousValue: { attending_vet_id: appt.attending_vet_id },
        newValue: { attending_vet_id: nextVetId, vet_name: nextVetName },
        actor: user,
        clinicId: appt.clinic_id,
        petId: appt.pet_id,
      });
    });

    return NextResponse.json({
      appt_id: apptId,
      attending_vet_id: nextVetId,
      vet_name: nextVetName,
    });
  } catch (error) {
    console.error('Assign vet to appointment error:', error);
    return NextResponse.json(
      { message: 'Failed to assign veterinarian to appointment' },
      { status: 500 }
    );
  }
}
