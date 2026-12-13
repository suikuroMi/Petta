import { getDb, type DbExecutor } from '@/lib/db';
import { recordAuditLog } from '@/lib/services/audit-log';
import { getAssignedActiveClinicIds, userCanAccessPet } from '@/lib/services/clinic-access';
import type { PetWeightRecord, User, UserRole } from '@/types';

export class WeightRecordError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.name = 'WeightRecordError';
    this.status = status;
  }
}

export async function listPetWeightRecords(
  petId: number,
  actor: User,
  dbOverride?: DbExecutor
): Promise<{
  pet_id: number;
  latest_weight_kg: number | null;
  latest_measured_at: string | null;
  records: PetWeightRecord[];
}> {
  const db = dbOverride ?? (await getDb());

  const pet = await db.get<{ pet_id: number; owner_id: number; current_weight_kg: number | null }>(
    `SELECT pet_id, owner_id, current_weight_kg FROM pets WHERE pet_id = ?`,
    [petId]
  );

  if (!pet) {
    throw new WeightRecordError('Pet not found', 404);
  }

  const canAccess = await userCanAccessPet(db, actor, petId);
  if (!canAccess) {
    throw new WeightRecordError('You do not have permission to view this pet weight history', 403);
  }

  const rows = await db.all<{
    weight_record_id: number | string;
    pet_id: number | string;
    clinic_id: number | string | null;
    clinic_name: string | null;
    recorded_by_user_id: number | string;
    recorded_by_name: string | null;
    recorded_by_role: UserRole | null;
    medical_record_id: number | string | null;
    weight_kg: number | string;
    measured_at: string;
    notes: string | null;
    created_at: string | Date;
  }>(
    `SELECT
       w.*,
       c.clinic_name,
       u.full_name as recorded_by_name,
       u.role as recorded_by_role
     FROM pet_weight_records w
     LEFT JOIN clinics c ON c.clinic_id = w.clinic_id
     LEFT JOIN users u ON u.user_id = w.recorded_by_user_id
     WHERE w.pet_id = ?
     ORDER BY w.measured_at ASC, w.weight_record_id ASC`,
    [petId]
  );

  // Compute chronological increases/decreases first, then return newest-first for display
  const chronological: PetWeightRecord[] = rows.map((r, idx) => {
    const weight = Number(r.weight_kg);
    const prevWeight = idx > 0 ? Number(rows[idx - 1].weight_kg) : null;
    const deltaKg =
      prevWeight !== null ? Number((weight - prevWeight).toFixed(2)) : null;
    const deltaPct =
      prevWeight !== null && prevWeight > 0
        ? Number((((weight - prevWeight) / prevWeight) * 100).toFixed(1))
        : null;

    return {
      weight_record_id: Number(r.weight_record_id),
      pet_id: Number(r.pet_id),
      clinic_id: r.clinic_id === null || r.clinic_id === undefined ? null : Number(r.clinic_id),
      clinic_name: r.clinic_name,
      recorded_by_user_id: Number(r.recorded_by_user_id),
      recorded_by_name: r.recorded_by_name ?? `User #${r.recorded_by_user_id}`,
      recorded_by_role: r.recorded_by_role ?? 'staff',
      medical_record_id:
        r.medical_record_id === null || r.medical_record_id === undefined
          ? null
          : Number(r.medical_record_id),
      weight_kg: weight,
      measured_at: String(r.measured_at),
      notes: r.notes,
      created_at:
        r.created_at instanceof Date ? r.created_at.toISOString() : String(r.created_at),
      delta_kg: deltaKg,
      delta_pct: deltaPct,
    };
  });

  const newestFirst = [...chronological].reverse();
  const latest = newestFirst[0] ?? null;

  return {
    pet_id: petId,
    latest_weight_kg: latest ? latest.weight_kg : pet.current_weight_kg ?? null,
    latest_measured_at: latest ? latest.measured_at : null,
    records: newestFirst,
  };
}

export async function insertWeightRecordInTx(
  tx: DbExecutor,
  params: {
    petId: number;
    clinicId: number | null;
    recordedBy: Pick<User, 'user_id' | 'role'>;
    medicalRecordId?: number | null;
    weightKg: number;
    measuredAt: string;
    notes?: string | null;
  }
): Promise<PetWeightRecord> {
  const res = await tx.run(
    `INSERT INTO pet_weight_records (
      pet_id, clinic_id, recorded_by_user_id, medical_record_id,
      weight_kg, measured_at, notes
    ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [
      params.petId,
      params.clinicId,
      params.recordedBy.user_id,
      params.medicalRecordId ?? null,
      Number(params.weightKg),
      params.measuredAt,
      params.notes || null,
    ]
  );

  // Determine the chronologically latest weight to update pets.current_weight_kg safely
  const latestRow = await tx.get<{ weight_kg: number | string }>(
    `SELECT weight_kg
     FROM pet_weight_records
     WHERE pet_id = ?
     ORDER BY measured_at DESC, weight_record_id DESC
     LIMIT 1`,
    [params.petId]
  );

  const prevPet = await tx.get<{ current_weight_kg: number | null }>(
    `SELECT current_weight_kg FROM pets WHERE pet_id = ?`,
    [params.petId]
  );

  if (latestRow) {
    await tx.run(`UPDATE pets SET current_weight_kg = ? WHERE pet_id = ?`, [
      Number(latestRow.weight_kg),
      params.petId,
    ]);
  }

  await recordAuditLog(tx, {
    recordType: 'weight_record',
    recordId: res.lastInsertRowid,
    action: 'weight_recorded',
    previousValue: { current_weight_kg: prevPet?.current_weight_kg ?? null },
    newValue: {
      weight_record_id: res.lastInsertRowid,
      weight_kg: Number(params.weightKg),
      measured_at: params.measuredAt,
      notes: params.notes || null,
      medical_record_id: params.medicalRecordId ?? null,
    },
    actor: params.recordedBy,
    clinicId: params.clinicId,
    petId: params.petId,
  });

  const created = await tx.get<PetWeightRecord>(
    `SELECT
       w.*,
       c.clinic_name,
       u.full_name as recorded_by_name,
       u.role as recorded_by_role
     FROM pet_weight_records w
     LEFT JOIN clinics c ON c.clinic_id = w.clinic_id
     LEFT JOIN users u ON u.user_id = w.recorded_by_user_id
     WHERE w.weight_record_id = ?`,
    [res.lastInsertRowid]
  );

  if (!created) {
    throw new Error('Failed to load created weight measurement');
  }

  return {
    ...created,
    weight_record_id: Number(created.weight_record_id),
    pet_id: Number(created.pet_id),
    clinic_id:
      created.clinic_id === null || created.clinic_id === undefined
        ? null
        : Number(created.clinic_id),
    recorded_by_user_id: Number(created.recorded_by_user_id),
    weight_kg: Number(created.weight_kg),
  };
}

export async function createPetWeightRecord(
  params: {
    petId: number;
    weight_kg: number;
    measured_at: string;
    clinic_id?: number | null;
    notes?: string;
  },
  actor: User
): Promise<PetWeightRecord> {
  if (!['vet', 'staff', 'admin'].includes(actor.role)) {
    throw new WeightRecordError(
      'Only authorized veterinarians or clinic staff may record weight measurements',
      403
    );
  }

  const db = await getDb();

  const pet = await db.get<{ pet_id: number; name: string }>(
    `SELECT pet_id, name FROM pets WHERE pet_id = ?`,
    [params.petId]
  );
  if (!pet) {
    throw new WeightRecordError('Pet not found', 404);
  }

  const assignedClinics = await getAssignedActiveClinicIds(db, actor);
  const targetClinicId = params.clinic_id ?? actor.clinic_id ?? assignedClinics[0] ?? null;

  if (actor.role !== 'admin') {
    if (!targetClinicId || !assignedClinics.includes(Number(targetClinicId))) {
      throw new WeightRecordError(
        'You can only record weight measurements for an active clinic assigned to your account',
        403
      );
    }
  } else if (targetClinicId) {
    const clinic = await db.get<{ clinic_id: number; is_active: number }>(
      `SELECT clinic_id, is_active FROM clinics WHERE clinic_id = ?`,
      [targetClinicId]
    );
    if (!clinic) {
      throw new WeightRecordError('Selected clinic not found', 404);
    }
    if (clinic.is_active === 0) {
      throw new WeightRecordError('Cannot record measurements under an inactive clinic', 400);
    }
  }

  // Ensure pet is either in active clinic care or accessed by authorized clinic personnel
  const canAccess = await userCanAccessPet(db, actor, params.petId);
  if (!canAccess && actor.role !== 'admin') {
    // Allow clinic personnel only if the pet has an appointment or they specify their active clinic
    const anyClinicAppt = await db.get<{ appt_id: number }>(
      `SELECT appt_id FROM appointments WHERE pet_id = ? AND clinic_id = ? LIMIT 1`,
      [params.petId, targetClinicId]
    );
    if (!anyClinicAppt) {
      throw new WeightRecordError(
        'Pet does not belong to your assigned clinic care roster. Book or check in an appointment first.',
        403
      );
    }
  }

  const normalizedIso = new Date(params.measured_at).toISOString();

  return db.transaction(async (tx) => {
    return insertWeightRecordInTx(tx, {
      petId: params.petId,
      clinicId: targetClinicId,
      recordedBy: actor,
      weightKg: params.weight_kg,
      measuredAt: normalizedIso,
      notes: params.notes,
    });
  });
}
