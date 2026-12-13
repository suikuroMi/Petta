import crypto from 'node:crypto';
import { getDb, type DbClient, type DbExecutor } from '@/lib/db';
import { createAlertNotification } from '@/lib/services/alerts';
import { recordAuditLog } from '@/lib/services/audit-log';
import { userCanAccessClinic } from '@/lib/services/clinic-access';
import {
  formatTime12h,
  generateTimeSlots,
  getDayOfWeekFromDate,
  toMinutes,
} from '@/lib/slots';
import type { Appointment, ClinicSlotAvailability, User } from '@/types';

export async function getClinicSlotsForDate(
  clinicId: number,
  scheduleDate: string
): Promise<{
  clinic_id: number;
  date: string;
  day_of_week: string;
  is_open: boolean;
  slot_duration_minutes: number;
  slots: ClinicSlotAvailability[];
} | null> {
  const db = await getDb();

  const clinic = await db.get<{
    clinic_id: number;
    slot_duration_minutes: number;
    default_max_per_slot: number;
    verified: number;
  }>(
    `SELECT clinic_id, slot_duration_minutes, default_max_per_slot, verified
     FROM clinics WHERE clinic_id = ?`,
    [clinicId]
  );

  if (!clinic) return null;

  const dayOfWeek = getDayOfWeekFromDate(scheduleDate);
  const schedule = await db.get<{
    is_open: number;
    open_time: string;
    close_time: string;
    max_slots_per_hour: number;
  }>(
    `SELECT is_open, open_time, close_time, max_slots_per_hour
     FROM clinic_schedules
     WHERE clinic_id = ? AND day_of_week = ?`,
    [clinicId, dayOfWeek]
  );

  if (!schedule || !schedule.is_open) {
    return {
      clinic_id: clinicId,
      date: scheduleDate,
      day_of_week: dayOfWeek,
      is_open: false,
      slot_duration_minutes: clinic.slot_duration_minutes,
      slots: [],
    };
  }

  const slotStrings = generateTimeSlots(
    schedule.open_time,
    schedule.close_time,
    clinic.slot_duration_minutes
  );

  const countRows = await db.all<{ time_slot: string; booked_count: number | string }>(
    `SELECT time_slot, COUNT(*) as booked_count
     FROM appointments
     WHERE clinic_id = ? AND schedule_date = ? AND status != 'Cancelled'
     GROUP BY time_slot`,
    [clinicId, scheduleDate]
  );

  const countMap = new Map(countRows.map((r) => [r.time_slot, Number(r.booked_count)]));
  const maxCapacity = schedule.max_slots_per_hour || clinic.default_max_per_slot || 3;

  const slots: ClinicSlotAvailability[] = slotStrings.map((timeSlot) => {
    const booked = countMap.get(timeSlot) ?? 0;
    const remaining = Math.max(0, maxCapacity - booked);
    return {
      time_slot: timeSlot,
      label: formatTime12h(timeSlot),
      period: toMinutes(timeSlot) < 12 * 60 ? 'morning' : 'afternoon',
      max_capacity: maxCapacity,
      booked_count: booked,
      remaining,
      available: remaining > 0,
    };
  });

  return {
    clinic_id: clinicId,
    date: scheduleDate,
    day_of_week: dayOfWeek,
    is_open: true,
    slot_duration_minutes: clinic.slot_duration_minutes,
    slots,
  };
}

export class AppointmentConflictError extends Error {
  status: number;
  code?: string;
  constructor(message: string, status = 409, code?: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export async function hydrateAppointmentsWithPets<
  T extends { appt_id: number | string; pet_id?: number | string; pet_name?: string }
>(db: DbExecutor, rows: T[]): Promise<Array<T & { pet_ids: number[]; pet_names: string[] }>> {
  if (rows.length === 0) return [];
  const apptIds = Array.from(new Set(rows.map((r) => Number(r.appt_id))));
  const placeholders = apptIds.map(() => '?').join(', ');

  const linkRows = await db.all<{
    appt_id: number | string;
    pet_id: number | string;
    pet_name: string;
  }>(
    `SELECT ap.appt_id, ap.pet_id, p.name as pet_name
     FROM appointment_pets ap
     JOIN pets p ON p.pet_id = ap.pet_id
     WHERE ap.appt_id IN (${placeholders})
     ORDER BY ap.pet_id ASC`,
    apptIds
  );

  const byAppt = new Map<number, Array<{ pet_id: number; pet_name: string }>>();
  for (const link of linkRows) {
    const aId = Number(link.appt_id);
    const list = byAppt.get(aId) ?? [];
    list.push({ pet_id: Number(link.pet_id), pet_name: link.pet_name });
    byAppt.set(aId, list);
  }

  return rows.map((row) => {
    const aId = Number(row.appt_id);
    const linked = byAppt.get(aId);
    const pet_ids =
      linked && linked.length > 0
        ? linked.map((l) => l.pet_id)
        : row.pet_id
        ? [Number(row.pet_id)]
        : [];
    const pet_names =
      linked && linked.length > 0
        ? linked.map((l) => l.pet_name)
        : row.pet_name
        ? [String(row.pet_name)]
        : [];
    return {
      ...row,
      appt_id: aId,
      pet_id: row.pet_id ? Number(row.pet_id) : pet_ids[0] ?? 0,
      pet_ids,
      pet_names,
    };
  });
}

export function resolveNormalizedServiceType(
  serviceType: string,
  customServiceType?: string
): string {
  const trimmed = String(serviceType || '').trim();
  if (trimmed === 'Other' && customServiceType && customServiceType.trim()) {
    return customServiceType.trim().replace(/\s+/g, ' ');
  }
  return trimmed.replace(/\s+/g, ' ');
}

export function normalizePetIdsInput(input: {
  pet_id?: number;
  pet_ids?: number[];
}): number[] {
  const combined = [...(input.pet_ids ?? []), ...(input.pet_id ? [input.pet_id] : [])]
    .map((n) => Number(n))
    .filter((n) => Number.isInteger(n) && n > 0);
  return Array.from(new Set(combined));
}

export function computeBookingPayloadHash(input: {
  clinic_id: number;
  pet_id?: number;
  pet_ids?: number[];
  schedule_date: string;
  service_type: string;
  custom_service_type?: string;
  time_slot: string;
}): string {
  const petIds = normalizePetIdsInput(input).sort((a, b) => a - b);
  const service = resolveNormalizedServiceType(input.service_type, input.custom_service_type);
  const canonicalPayload = {
    clinic_id: Number(input.clinic_id),
    pet_id: petIds[0] ?? Number(input.pet_id ?? 0),
    ...(petIds.length > 1 ? { pet_ids: petIds } : {}),
    schedule_date: String(input.schedule_date).trim(),
    service_type: service,
    time_slot: String(input.time_slot).trim(),
  };
  return crypto
    .createHash('sha256')
    .update(JSON.stringify(canonicalPayload))
    .digest('hex');
}

export function encodeCanonicalBookingLockDate(scheduleDate: string): number {
  const numeric = Number(String(scheduleDate).trim().replaceAll('-', ''));
  if (!Number.isInteger(numeric) || numeric < 19000101 || numeric > 29991231) {
    throw new AppointmentConflictError('Invalid schedule_date for booking lock', 400);
  }
  return numeric;
}

export async function acquireCanonicalBookingLock(
  tx: DbExecutor,
  engine: 'sqlite' | 'postgres',
  clinicId: number,
  scheduleDate: string,
  onLockAcquired?: (info: {
    engine: 'sqlite' | 'postgres';
    clinicId: number;
    dateKey: number;
  }) => void
): Promise<void> {
  const dateKey = encodeCanonicalBookingLockDate(scheduleDate);
  if (engine === 'postgres') {
    await tx.get('SELECT pg_advisory_xact_lock(?, ?) AS locked', [clinicId, dateKey]);
  }
  onLockAcquired?.({ engine, clinicId, dateKey });
}

const JOINED_APPOINTMENT_SELECT = `
  SELECT
    a.*, p.name as pet_name, p.species as pet_species, p.breed as pet_breed,
    o.full_name as owner_name, o.phone_number as owner_phone,
    c.clinic_name, c.location as clinic_location,
    v.full_name as vet_name
  FROM appointments a
  JOIN pets p ON p.pet_id = a.pet_id
  JOIN users o ON o.user_id = a.owner_id
  JOIN clinics c ON c.clinic_id = a.clinic_id
  LEFT JOIN users v ON v.user_id = a.attending_vet_id
  WHERE a.appt_id = ?
`;

export interface CreateBookingInput {
  pet_id?: number;
  pet_ids?: number[];
  clinic_id: number;
  attending_vet_id?: number | null;
  service_type: string;
  custom_service_type?: string;
  schedule_date: string;
  time_slot: string;
  chief_complaint?: string;
  idempotency_key?: string;
}

export interface BookingLockOptions {
  dbOverride?: DbClient;
  enableIdempotency?: boolean;
  onLockAcquired?: (info: {
    engine: 'sqlite' | 'postgres';
    clinicId: number;
    dateKey: number;
  }) => void;
  onAfterAppointmentInsertHook?: (tx: DbExecutor, apptId: number) => Promise<void>;
}

function isIdempotencyUniqueViolation(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const err = error as { code?: string; message?: string };
  if (err.code === '23505') return true;
  if (typeof err.message === 'string') {
    return /idx_appointments_user_idempotency|unique constraint failed:\s*appointments/i.test(
      err.message
    );
  }
  return false;
}

export async function createTransactionalAppointmentWithMeta(
  input: CreateBookingInput,
  actor: User,
  options?: BookingLockOptions
): Promise<{ appointment: Appointment; replayed: boolean }> {
  const db = options?.dbOverride ?? (await getDb());
  const engine: 'sqlite' | 'postgres' =
    db.engine ?? (process.env.DATABASE_URL ? 'postgres' : 'sqlite');

  const petIds = normalizePetIdsInput(input);
  if (petIds.length === 0) {
    throw new AppointmentConflictError('Please select at least one pet', 400);
  }
  const effectiveServiceType = resolveNormalizedServiceType(
    input.service_type,
    input.custom_service_type
  );

  const rawIdempotencyKey =
    options?.enableIdempotency === false ? null : input.idempotency_key?.trim() || null;
  const payloadHash = rawIdempotencyKey ? computeBookingPayloadHash(input) : null;

  try {
    return await db.transaction(async (tx) => {
      // 1. Canonical (clinic_id, schedule_date) transaction lock acquired FIRST
      await acquireCanonicalBookingLock(
        tx,
        engine,
        input.clinic_id,
        input.schedule_date,
        options?.onLockAcquired
      );

      // 2. User-scoped, payload-bound idempotency check inside lock
      if (rawIdempotencyKey && payloadHash) {
        const existingIdem = await tx.get<{
          appt_id: number | string;
          idempotency_payload_hash: string | null;
        }>(
          `SELECT appt_id, idempotency_payload_hash
           FROM appointments
           WHERE booked_by_user_id = ? AND idempotency_key = ?`,
          [actor.user_id, rawIdempotencyKey]
        );

        if (existingIdem) {
          if (existingIdem.idempotency_payload_hash !== payloadHash) {
            throw new AppointmentConflictError(
              'Idempotency key reused with different booking parameters',
              422,
              'IDEMPOTENCY_PAYLOAD_MISMATCH'
            );
          }

          const existingAppt = await tx.get<Appointment>(JOINED_APPOINTMENT_SELECT, [
            Number(existingIdem.appt_id),
          ]);
          if (!existingAppt) {
            throw new Error('Failed to load existing idempotent appointment');
          }
          const [hydratedExisting] = await hydrateAppointmentsWithPets(tx, [existingAppt]);
          return { appointment: hydratedExisting, replayed: true };
        }
      }

      // 3. Revalidate ALL selected pets (ownership + existence), clinic, schedule, duplicate active slots, and capacity AFTER lock
      const petPlaceholders = petIds.map(() => '?').join(', ');
      const petRows = await tx.all<{ pet_id: number | string; owner_id: number | string; name: string }>(
        `SELECT pet_id, owner_id, name FROM pets WHERE pet_id IN (${petPlaceholders})`,
        petIds
      );
      const petById = new Map(
        petRows.map((r) => [
          Number(r.pet_id),
          { pet_id: Number(r.pet_id), owner_id: Number(r.owner_id), name: r.name },
        ])
      );

      const selectedPets = petIds.map((pid) => {
        const found = petById.get(pid);
        if (!found) {
          throw new AppointmentConflictError('Selected pet was not found', 404);
        }
        if (actor.role === 'owner' && found.owner_id !== actor.user_id) {
          throw new AppointmentConflictError(
            'You can only book appointments for your own pets',
            403
          );
        }
        return found;
      });

      const primaryPet = selectedPets[0];
      const uniqueOwners = new Set(selectedPets.map((p) => p.owner_id));
      if (uniqueOwners.size > 1) {
        throw new AppointmentConflictError(
          'All pets in a single appointment must belong to the same owner account',
          400
        );
      }
      const allPetNamesLabel = selectedPets.map((p) => p.name).join(', ');

      const clinic = await tx.get<{
        clinic_id: number;
        clinic_name: string;
        verified: number;
        is_active: number | null;
        slot_duration_minutes: number;
        default_max_per_slot: number;
      }>(
        `SELECT clinic_id, clinic_name, verified, is_active, slot_duration_minutes, default_max_per_slot
         FROM clinics WHERE clinic_id = ?`,
        [input.clinic_id]
      );

      if (!clinic) {
        throw new AppointmentConflictError('Selected clinic was not found', 404);
      }

      if (clinic.is_active === 0) {
        throw new AppointmentConflictError('Selected clinic is currently inactive', 400);
      }

      if (!clinic.verified) {
        throw new AppointmentConflictError('Selected clinic is pending verification', 400);
      }

      const dayOfWeek = getDayOfWeekFromDate(input.schedule_date);
      const schedule = await tx.get<{
        is_open: number;
        open_time: string;
        close_time: string;
        max_slots_per_hour: number;
      }>(
        `SELECT is_open, open_time, close_time, max_slots_per_hour
         FROM clinic_schedules
         WHERE clinic_id = ? AND day_of_week = ?`,
        [input.clinic_id, dayOfWeek]
      );

      if (!schedule || !schedule.is_open) {
        throw new AppointmentConflictError(
          `${clinic.clinic_name} is closed on ${dayOfWeek}`,
          409
        );
      }

      const validSlots = generateTimeSlots(
        schedule.open_time,
        schedule.close_time,
        clinic.slot_duration_minutes
      );
      if (!validSlots.includes(input.time_slot)) {
        throw new AppointmentConflictError(
          `Time slot ${formatTime12h(input.time_slot)} is outside clinic operating windows`,
          400
        );
      }

      for (const petItem of selectedPets) {
        const dupRow = await tx.get<{ appt_id: number }>(
          `SELECT a.appt_id
           FROM appointments a
           LEFT JOIN appointment_pets ap ON ap.appt_id = a.appt_id
           WHERE (a.pet_id = ? OR ap.pet_id = ?)
             AND a.schedule_date = ? AND a.time_slot = ? AND a.status != 'Cancelled'
           LIMIT 1`,
          [petItem.pet_id, petItem.pet_id, input.schedule_date, input.time_slot]
        );

        if (dupRow) {
          throw new AppointmentConflictError(
            `${petItem.name} already has an active appointment at this date and time`,
            409
          );
        }
      }

      const countRow = await tx.get<{ booked_count: number | string }>(
        `SELECT COUNT(*) as booked_count FROM appointments
         WHERE clinic_id = ? AND schedule_date = ? AND time_slot = ? AND status != 'Cancelled'`,
        [input.clinic_id, input.schedule_date, input.time_slot]
      );

      const maxCapacity = schedule.max_slots_per_hour || clinic.default_max_per_slot || 3;
      if (Number(countRow?.booked_count ?? 0) >= maxCapacity) {
        throw new AppointmentConflictError(
          `Selected slot (${formatTime12h(input.time_slot)}) is at full capacity (${maxCapacity}/${maxCapacity}). Please choose another time slot.`,
          409
        );
      }

      const initialStatus =
        actor.role === 'staff' || actor.role === 'vet' ? 'Confirmed' : 'Pending';
      let attendingVetId: number | null = actor.role === 'vet' ? actor.user_id : null;

      if (input.attending_vet_id) {
        const vetRow = await tx.get<{
          user_id: number;
          role: string;
          is_active: number | null;
          clinic_id: number | null;
        }>(
          `SELECT user_id, role, is_active, clinic_id FROM users WHERE user_id = ?`,
          [input.attending_vet_id]
        );
        if (!vetRow || vetRow.role !== 'vet') {
          throw new AppointmentConflictError('Selected attending veterinarian was not found', 400);
        }
        if (vetRow.is_active === 0) {
          throw new AppointmentConflictError(
            'Inactive veterinarians cannot receive new appointments',
            400
          );
        }
        const activeAssign = await tx.get<{ assignment_id: number }>(
          `SELECT assignment_id FROM veterinarian_clinic_assignments
           WHERE vet_id = ? AND clinic_id = ? AND is_active = 1`,
          [input.attending_vet_id, input.clinic_id]
        );
        if (!activeAssign && Number(vetRow.clinic_id) !== Number(input.clinic_id)) {
          throw new AppointmentConflictError(
            'Selected veterinarian is not actively assigned to this clinic',
            400
          );
        }
        attendingVetId = input.attending_vet_id;
      }
      const dateTime = `${input.schedule_date}T${input.time_slot}:00`;

      // 4. Insert primary appointment + appointment_pets rows
      const res = await tx.run(
        `INSERT INTO appointments (
          pet_id, owner_id, clinic_id, attending_vet_id, service_type,
          schedule_date, time_slot, date_time, chief_complaint, status,
          booked_by_user_id, idempotency_key, idempotency_payload_hash
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          primaryPet.pet_id,
          primaryPet.owner_id,
          input.clinic_id,
          attendingVetId,
          effectiveServiceType,
          input.schedule_date,
          input.time_slot,
          dateTime,
          input.chief_complaint || null,
          initialStatus,
          rawIdempotencyKey ? actor.user_id : null,
          rawIdempotencyKey,
          payloadHash,
        ]
      );

      const apptId = res.lastInsertRowid;

      for (const petItem of selectedPets) {
        await tx.run(
          `INSERT INTO appointment_pets (appt_id, pet_id)
           SELECT ?, ?
           WHERE NOT EXISTS (
             SELECT 1 FROM appointment_pets WHERE appt_id = ? AND pet_id = ?
           )`,
          [apptId, petItem.pet_id, apptId, petItem.pet_id]
        );
      }

      // 5. Optional test seam for verifying full atomic rollback after appointment row insert
      if (options?.onAfterAppointmentInsertHook) {
        await options.onAfterAppointmentInsertHook(tx, apptId);
      }

      await tx.run(
        `INSERT INTO notifications (user_id, pet_id, appt_id, type, title, message, due_date)
         VALUES (?, ?, ?, 'appointment', ?, ?, ?)`,
        [
          primaryPet.owner_id,
          primaryPet.pet_id,
          apptId,
          initialStatus === 'Confirmed'
            ? `Appointment Confirmed — ${allPetNamesLabel}`
            : `Appointment Request Submitted — ${allPetNamesLabel}`,
          `${effectiveServiceType} at ${clinic.clinic_name} on ${input.schedule_date} at ${formatTime12h(input.time_slot)}.`,
          input.schedule_date,
        ]
      );

      if (initialStatus === 'Pending') {
        await createAlertNotification(tx, {
          dedupeKey: `appt-pending:${apptId}`,
          targetRole: 'clinic',
          clinicId: input.clinic_id,
          petId: primaryPet.pet_id,
          apptId,
          assignedUserId: attendingVetId,
          category: 'pending_appointment',
          severity: 'medium',
          title: `Pending Appointment Request — ${allPetNamesLabel}`,
          message: `${effectiveServiceType} requested for ${input.schedule_date} at ${formatTime12h(input.time_slot)}.`,
        });
      }

      await recordAuditLog(tx, {
        recordType: 'appointment',
        recordId: apptId,
        action: 'appointment_created',
        newValue: {
          pet_id: primaryPet.pet_id,
          pet_ids: selectedPets.map((p) => p.pet_id),
          pet_names: selectedPets.map((p) => p.name),
          clinic_id: input.clinic_id,
          attending_vet_id: attendingVetId,
          service_type: effectiveServiceType,
          schedule_date: input.schedule_date,
          time_slot: input.time_slot,
          status: initialStatus,
        },
        actor,
        clinicId: input.clinic_id,
        petId: primaryPet.pet_id,
      });

      const created = await tx.get<Appointment>(JOINED_APPOINTMENT_SELECT, [apptId]);
      if (!created) {
        throw new Error('Failed to load created appointment');
      }
      const [hydratedCreated] = await hydrateAppointmentsWithPets(tx, [created]);
      return { appointment: hydratedCreated, replayed: false };
    });
  } catch (err) {
    // Handle cross-(clinic,date) concurrent duplicate-idempotency-key race cleanly after tx rollback
    if (rawIdempotencyKey && payloadHash && isIdempotencyUniqueViolation(err)) {
      const winner = await db.get<{
        appt_id: number | string;
        idempotency_payload_hash: string | null;
      }>(
        `SELECT appt_id, idempotency_payload_hash
         FROM appointments
         WHERE booked_by_user_id = ? AND idempotency_key = ?`,
        [actor.user_id, rawIdempotencyKey]
      );
      if (winner) {
        if (winner.idempotency_payload_hash !== payloadHash) {
          throw new AppointmentConflictError(
            'Idempotency key reused with different booking parameters',
            422,
            'IDEMPOTENCY_PAYLOAD_MISMATCH'
          );
        }
        const existingAppt = await db.get<Appointment>(JOINED_APPOINTMENT_SELECT, [
          Number(winner.appt_id),
        ]);
        if (existingAppt) {
          const [hydratedExisting] = await hydrateAppointmentsWithPets(db, [existingAppt]);
          return { appointment: hydratedExisting, replayed: true };
        }
      }
    }
    throw err;
  }
}

export async function createTransactionalAppointment(
  input: CreateBookingInput,
  actor: User,
  options?: BookingLockOptions
): Promise<Appointment> {
  const { appointment } = await createTransactionalAppointmentWithMeta(input, actor, options);
  return appointment;
}

export async function rescheduleTransactionalAppointment(
  apptId: number,
  input: { schedule_date: string; time_slot: string },
  actor: User,
  options?: {
    dbOverride?: DbClient;
    onLockAcquired?: (info: {
      engine: 'sqlite' | 'postgres';
      clinicId: number;
      dateKey: number;
    }) => void;
    onAfterRescheduleUpdateHook?: (tx: DbExecutor, apptId: number) => Promise<void>;
  }
): Promise<Appointment> {
  const db = options?.dbOverride ?? (await getDb());
  const engine: 'sqlite' | 'postgres' =
    db.engine ?? (process.env.DATABASE_URL ? 'postgres' : 'sqlite');

  return db.transaction(async (tx) => {
    // 1. Lookup clinic_id for canonical (clinic_id, new_schedule_date) lock
    const lookup = await tx.get<{ clinic_id: number | string }>(
      'SELECT clinic_id FROM appointments WHERE appt_id = ?',
      [apptId]
    );
    if (!lookup) {
      throw new AppointmentConflictError('Appointment not found', 404);
    }

    const clinicId = Number(lookup.clinic_id);
    await acquireCanonicalBookingLock(
      tx,
      engine,
      clinicId,
      input.schedule_date,
      options?.onLockAcquired
    );

    // 2. Re-read full appointment row AFTER acquiring lock
    const existing = await tx.get<
      Appointment & {
        pet_name: string;
        clinic_name: string;
        clinic_is_active: number | null;
        slot_duration_minutes: number;
        default_max_per_slot: number;
      }
    >(
      `SELECT a.*, p.name as pet_name, c.clinic_name, c.is_active as clinic_is_active,
              c.slot_duration_minutes, c.default_max_per_slot
       FROM appointments a
       JOIN pets p ON p.pet_id = a.pet_id
       JOIN clinics c ON c.clinic_id = a.clinic_id
       WHERE a.appt_id = ?`,
      [apptId]
    );

    if (!existing) {
      throw new AppointmentConflictError('Appointment not found', 404);
    }

    if (existing.clinic_is_active === 0) {
      throw new AppointmentConflictError('Selected clinic is currently inactive', 400);
    }

    if (actor.role === 'owner' && Number(existing.owner_id) !== actor.user_id) {
      throw new AppointmentConflictError('You can only reschedule your own appointments', 403);
    }

    if ((actor.role === 'vet' || actor.role === 'staff') && !(await userCanAccessClinic(tx, actor, clinicId))) {
      throw new AppointmentConflictError(
        'You can only reschedule appointments for your assigned clinic(s)',
        403
      );
    }

    if (existing.status === 'Completed' || existing.status === 'Cancelled') {
      throw new AppointmentConflictError(
        `Cannot reschedule an appointment that is already ${existing.status}`,
        409
      );
    }

    const dayOfWeek = getDayOfWeekFromDate(input.schedule_date);
    const schedule = await tx.get<{
      is_open: number;
      open_time: string;
      close_time: string;
      max_slots_per_hour: number;
    }>(
      `SELECT is_open, open_time, close_time, max_slots_per_hour
       FROM clinic_schedules
       WHERE clinic_id = ? AND day_of_week = ?`,
      [existing.clinic_id, dayOfWeek]
    );

    if (!schedule || !schedule.is_open) {
      throw new AppointmentConflictError(`${existing.clinic_name} is closed on ${dayOfWeek}`, 409);
    }

    const validSlots = generateTimeSlots(
      schedule.open_time,
      schedule.close_time,
      existing.slot_duration_minutes
    );
    if (!validSlots.includes(input.time_slot)) {
      throw new AppointmentConflictError(
        `Time slot ${formatTime12h(input.time_slot)} is outside clinic operating windows`,
        400
      );
    }

    const linkedPets = await tx.all<{ pet_id: number | string; name: string }>(
      `SELECT ap.pet_id, p.name
       FROM appointment_pets ap
       JOIN pets p ON p.pet_id = ap.pet_id
       WHERE ap.appt_id = ?`,
      [apptId]
    );
    const petsToCheck =
      linkedPets.length > 0
        ? linkedPets.map((lp) => ({ pet_id: Number(lp.pet_id), name: lp.name }))
        : [{ pet_id: existing.pet_id, name: existing.pet_name }];

    for (const petItem of petsToCheck) {
      const dupRow = await tx.get<{ appt_id: number }>(
        `SELECT a.appt_id
         FROM appointments a
         LEFT JOIN appointment_pets ap ON ap.appt_id = a.appt_id
         WHERE (a.pet_id = ? OR ap.pet_id = ?)
           AND a.schedule_date = ? AND a.time_slot = ?
           AND a.status != 'Cancelled' AND a.appt_id != ?
         LIMIT 1`,
        [petItem.pet_id, petItem.pet_id, input.schedule_date, input.time_slot, apptId]
      );
      if (dupRow) {
        throw new AppointmentConflictError(
          `${petItem.name} already has an active appointment at this date and time`,
          409
        );
      }
    }

    const countRow = await tx.get<{ booked_count: number | string }>(
      `SELECT COUNT(*) as booked_count FROM appointments
       WHERE clinic_id = ? AND schedule_date = ? AND time_slot = ?
         AND status != 'Cancelled' AND appt_id != ?`,
      [existing.clinic_id, input.schedule_date, input.time_slot, apptId]
    );

    const maxCapacity = schedule.max_slots_per_hour || existing.default_max_per_slot || 3;
    if (Number(countRow?.booked_count ?? 0) >= maxCapacity) {
      throw new AppointmentConflictError(
        `Target slot (${formatTime12h(input.time_slot)}) is at full capacity`,
        409
      );
    }

    const nextDateTime = `${input.schedule_date}T${input.time_slot}:00`;
    const nextStatus = actor.role === 'owner' ? 'Pending' : existing.status;

    await tx.run(
      `UPDATE appointments
       SET schedule_date = ?, time_slot = ?, date_time = ?, status = ?, updated_at = CURRENT_TIMESTAMP
       WHERE appt_id = ?`,
      [input.schedule_date, input.time_slot, nextDateTime, nextStatus, apptId]
    );

    if (options?.onAfterRescheduleUpdateHook) {
      await options.onAfterRescheduleUpdateHook(tx, apptId);
    }

    await tx.run(
      `INSERT INTO notifications (user_id, pet_id, appt_id, type, title, message, due_date)
       VALUES (?, ?, ?, 'appointment', ?, ?, ?)`,
      [
        existing.owner_id,
        existing.pet_id,
        apptId,
        `Appointment Rescheduled — ${existing.pet_name}`,
        `Visit moved to ${input.schedule_date} at ${formatTime12h(input.time_slot)} (${existing.clinic_name}).`,
        input.schedule_date,
      ]
    );

    await recordAuditLog(tx, {
      recordType: 'appointment',
      recordId: apptId,
      action: 'appointment_rescheduled',
      previousValue: {
        schedule_date: existing.schedule_date,
        time_slot: existing.time_slot,
        status: existing.status,
      },
      newValue: {
        schedule_date: input.schedule_date,
        time_slot: input.time_slot,
        status: nextStatus,
      },
      actor,
      clinicId: existing.clinic_id,
      petId: existing.pet_id,
    });

    const updated = await tx.get<Appointment>(JOINED_APPOINTMENT_SELECT, [apptId]);
    if (!updated) {
      throw new Error('Failed to load rescheduled appointment');
    }
    const [hydratedUpdated] = await hydrateAppointmentsWithPets(tx, [updated]);
    return hydratedUpdated;
  });
}
