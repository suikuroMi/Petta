import { NextResponse } from 'next/server';
import { getDb } from '@/lib/db';
import { forbiddenResponse, getSessionUser, unauthorizedResponse } from '@/lib/auth';
import { recordAuditLog } from '@/lib/services/audit-log';
import { userCanAccessClinic } from '@/lib/services/clinic-access';
import { appointmentStatusSchema, extractZodFieldErrors } from '@/lib/validations';
import { formatTime12h } from '@/lib/slots';

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const user = await getSessionUser(request);
  if (!user) return unauthorizedResponse();

  const { id } = await context.params;
  const apptId = Number(id);
  if (!Number.isInteger(apptId) || apptId <= 0) {
    return NextResponse.json({ message: 'Invalid appointment ID' }, { status: 400 });
  }

  try {
    const body = await request.json();
    const parsed = appointmentStatusSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          message: parsed.error.issues[0]?.message || 'Invalid appointment status',
          fieldErrors: extractZodFieldErrors(parsed.error),
        },
        { status: 400 }
      );
    }

    const nextStatus = parsed.data.status;
    const db = await getDb();

    const appt = await db.get<{
      appt_id: number;
      pet_id: number;
      owner_id: number;
      clinic_id: number;
      attending_vet_id: number | null;
      schedule_date: string;
      time_slot: string;
      service_type: string;
      status: string;
      pet_name: string;
      clinic_name: string;
    }>(
      `SELECT a.*, p.name as pet_name, c.clinic_name
       FROM appointments a
       JOIN pets p ON p.pet_id = a.pet_id
       JOIN clinics c ON c.clinic_id = a.clinic_id
       WHERE a.appt_id = ?`,
      [apptId]
    );

    if (!appt) {
      return NextResponse.json({ message: 'Appointment not found' }, { status: 404 });
    }

    if (user.role === 'owner') {
      if (appt.owner_id !== user.user_id) {
        return forbiddenResponse('You can only cancel your own appointments');
      }
      if (nextStatus !== 'Cancelled') {
        return forbiddenResponse('Pet owners can only cancel appointments');
      }
      if (appt.status === 'Completed' || appt.status === 'In-Consultation') {
        return NextResponse.json(
          { message: `Cannot cancel an appointment that is ${appt.status}` },
          { status: 409 }
        );
      }
    } else if (user.role === 'vet' || user.role === 'staff') {
      const hasClinicAccess = await userCanAccessClinic(db, user, Number(appt.clinic_id));
      if (!hasClinicAccess) {
        return forbiddenResponse('You can only update appointments for your assigned clinic(s)');
      }
    } else if (user.role !== 'admin') {
      return forbiddenResponse();
    }

    const nextVetId =
      user.role === 'vet' && (nextStatus === 'In-Consultation' || nextStatus === 'Completed')
        ? user.user_id
        : appt.attending_vet_id;

    const nowIso = new Date().toISOString();

    await db.transaction(async (tx) => {
      await tx.run(
        `UPDATE appointments
         SET status = ?, attending_vet_id = ?, updated_at = CURRENT_TIMESTAMP
         WHERE appt_id = ?`,
        [nextStatus, nextVetId, apptId]
      );

      if (nextStatus === 'Confirmed' || nextStatus === 'Cancelled') {
        await tx.run(
          `INSERT INTO notifications (user_id, pet_id, appt_id, type, title, message, due_date)
           VALUES (?, ?, ?, 'appointment', ?, ?, ?)`,
          [
            appt.owner_id,
            appt.pet_id,
            apptId,
            `Appointment ${nextStatus} — ${appt.pet_name}`,
            `${appt.service_type} at ${appt.clinic_name} (${appt.schedule_date} at ${formatTime12h(appt.time_slot)}) is now ${nextStatus}.`,
            appt.schedule_date,
          ]
        );
      }

      if (nextStatus !== 'Pending') {
        await tx.run(
          `UPDATE notification_records
           SET review_status = 'resolved',
               is_unresolved = 0,
               resolved_by = ?,
               resolved_at = ?,
               updated_at = CURRENT_TIMESTAMP
           WHERE appt_id = ? AND category = 'pending_appointment' AND is_unresolved = 1`,
          [user.user_id, nowIso, apptId]
        );
      }

      await recordAuditLog(tx, {
        recordType: 'appointment',
        recordId: apptId,
        action: 'appointment_status_updated',
        previousValue: { status: appt.status, attending_vet_id: appt.attending_vet_id },
        newValue: { status: nextStatus, attending_vet_id: nextVetId },
        actor: user,
        clinicId: appt.clinic_id,
        petId: appt.pet_id,
      });
    });

    return NextResponse.json({ success: true, status: nextStatus });
  } catch (error) {
    console.error('Update appointment status error:', error);
    return NextResponse.json({ message: 'Failed to update appointment status' }, { status: 500 });
  }
}
