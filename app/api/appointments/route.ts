import { NextResponse } from 'next/server';
import { getDb } from '@/lib/db';
import { getSessionUser, unauthorizedResponse } from '@/lib/auth';
import { getAssignedActiveClinicIds } from '@/lib/services/clinic-access';
import { appointmentBookingSchema, extractZodFieldErrors } from '@/lib/validations';
import {
  AppointmentConflictError,
  createTransactionalAppointmentWithMeta,
  hydrateAppointmentsWithPets,
} from '@/lib/services/appointments';
import type { Appointment } from '@/types';

export async function GET(request: Request) {
  const user = await getSessionUser(request);
  if (!user) return unauthorizedResponse();

  const db = await getDb();

  if (user.role === 'owner') {
    const rows = await db.all<Appointment>(
      `SELECT
         a.*, p.name as pet_name, p.species as pet_species, p.breed as pet_breed,
         o.full_name as owner_name, o.phone_number as owner_phone,
         c.clinic_name, c.location as clinic_location,
         v.full_name as vet_name
       FROM appointments a
       JOIN pets p ON p.pet_id = a.pet_id
       JOIN users o ON o.user_id = a.owner_id
       JOIN clinics c ON c.clinic_id = a.clinic_id
       LEFT JOIN users v ON v.user_id = a.attending_vet_id
       WHERE a.owner_id = ?
       ORDER BY a.schedule_date DESC, a.time_slot DESC`,
      [user.user_id]
    );

    return NextResponse.json(await hydrateAppointmentsWithPets(db, rows));
  }

  if (user.role === 'admin') {
    const rows = await db.all<Appointment>(
      `SELECT
         a.*, p.name as pet_name, p.species as pet_species, p.breed as pet_breed,
         o.full_name as owner_name, o.phone_number as owner_phone,
         c.clinic_name, c.location as clinic_location,
         v.full_name as vet_name
       FROM appointments a
       JOIN pets p ON p.pet_id = a.pet_id
       JOIN users o ON o.user_id = a.owner_id
       JOIN clinics c ON c.clinic_id = a.clinic_id
       LEFT JOIN users v ON v.user_id = a.attending_vet_id
       ORDER BY a.schedule_date ASC, a.time_slot ASC`
    );
    return NextResponse.json(await hydrateAppointmentsWithPets(db, rows));
  }

  const clinicIds = await getAssignedActiveClinicIds(db, user);
  if (clinicIds.length === 0) {
    return NextResponse.json([]);
  }
  const placeholders = clinicIds.map(() => '?').join(', ');
  const rows = await db.all<Appointment>(
    `SELECT
       a.*, p.name as pet_name, p.species as pet_species, p.breed as pet_breed,
       o.full_name as owner_name, o.phone_number as owner_phone,
       c.clinic_name, c.location as clinic_location,
       v.full_name as vet_name
     FROM appointments a
     JOIN pets p ON p.pet_id = a.pet_id
     JOIN users o ON o.user_id = a.owner_id
     JOIN clinics c ON c.clinic_id = a.clinic_id
     LEFT JOIN users v ON v.user_id = a.attending_vet_id
     WHERE a.clinic_id IN (${placeholders})
     ORDER BY a.schedule_date ASC, a.time_slot ASC`,
    clinicIds
  );

  return NextResponse.json(await hydrateAppointmentsWithPets(db, rows));
}

export async function POST(request: Request) {
  const user = await getSessionUser(request);
  if (!user) return unauthorizedResponse();

  try {
    const body = await request.json();
    const headerKey = request.headers.get('idempotency-key')?.trim() || undefined;
    const bodyKey =
      typeof body?.idempotency_key === 'string'
        ? body.idempotency_key.trim() || undefined
        : undefined;

    if (headerKey && bodyKey && headerKey !== bodyKey) {
      return NextResponse.json(
        { message: 'Conflicting Idempotency-Key header and body idempotency_key' },
        { status: 400 }
      );
    }

    const effectiveKey = headerKey ?? bodyKey;
    const parsed = appointmentBookingSchema.safeParse({
      ...body,
      ...(effectiveKey !== undefined ? { idempotency_key: effectiveKey } : {}),
    });

    if (!parsed.success) {
      return NextResponse.json(
        {
          message: parsed.error.issues[0]?.message || 'Invalid appointment details',
          fieldErrors: extractZodFieldErrors(parsed.error),
        },
        { status: 400 }
      );
    }

    const { appointment, replayed } = await createTransactionalAppointmentWithMeta(
      parsed.data,
      user
    );
    return NextResponse.json(appointment, {
      status: replayed ? 200 : 201,
      headers: replayed ? { 'X-Idempotent-Replay': 'true' } : undefined,
    });
  } catch (error) {
    if (error instanceof AppointmentConflictError) {
      return NextResponse.json(
        {
          message: error.message,
          ...(error.code ? { code: error.code } : {}),
        },
        { status: error.status }
      );
    }
    console.error('Create appointment error:', error);
    return NextResponse.json({ message: 'Failed to create appointment' }, { status: 500 });
  }
}
