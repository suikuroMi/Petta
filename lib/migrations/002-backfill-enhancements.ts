import type { MigrationQueryExecutor } from '@/lib/migrations/001-backfill-identifiers';

export async function backfillSystemEnhancements(
  tx: MigrationQueryExecutor
): Promise<undefined> {
  const nowIso = new Date().toISOString();

  // 1. Backfill existing medical_records.weight_kg measurements into append-only pet_weight_records
  const weightRows = await tx.all<{
    record_id: number | string;
    pet_id: number | string;
    clinic_id: number | string;
    vet_id: number | string;
    weight_kg: number | string;
    date_administered: string;
    record_type: string;
  }>(
    `SELECT record_id, pet_id, clinic_id, vet_id, weight_kg, date_administered, record_type
     FROM medical_records
     WHERE weight_kg IS NOT NULL AND weight_kg > 0
     ORDER BY date_administered ASC, record_id ASC`
  );

  for (const row of weightRows) {
    const existing = await tx.get<{ weight_record_id: number | string }>(
      `SELECT weight_record_id FROM pet_weight_records WHERE medical_record_id = ?`,
      [Number(row.record_id)]
    );
    if (existing) continue;

    const dateOnly = String(row.date_administered).slice(0, 10);
    const measuredAt = /^\d{4}-\d{2}-\d{2}$/.test(dateOnly)
      ? `${dateOnly}T09:00:00.000Z`
      : nowIso;

    await tx.run(
      `INSERT INTO pet_weight_records (
        pet_id, clinic_id, recorded_by_user_id, medical_record_id,
        weight_kg, measured_at, notes
      ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [
        Number(row.pet_id),
        Number(row.clinic_id),
        Number(row.vet_id),
        Number(row.record_id),
        Number(row.weight_kg),
        measuredAt,
        `Backfilled from ${row.record_type} medical record #${Number(row.record_id)}`,
      ]
    );
  }

  // 2. Backfill existing clinic staff and veterinarian assignments into relational history tables
  const personnelRows = await tx.all<{
    user_id: number | string;
    role: string;
    clinic_id: number | string | null;
    specialization: string | null;
  }>(
    `SELECT user_id, role, clinic_id, specialization
     FROM users
     WHERE role IN ('vet', 'staff') AND clinic_id IS NOT NULL
     ORDER BY user_id ASC`
  );

  for (const person of personnelRows) {
    const userId = Number(person.user_id);
    const clinicId = Number(person.clinic_id);

    if (person.role === 'vet') {
      const existingVet = await tx.get<{ assignment_id: number | string }>(
        `SELECT assignment_id FROM veterinarian_clinic_assignments
         WHERE vet_id = ? AND clinic_id = ? AND is_active = 1`,
        [userId, clinicId]
      );
      if (!existingVet) {
        await tx.run(
          `INSERT INTO veterinarian_clinic_assignments (
            vet_id, clinic_id, is_primary, is_active, assigned_at, notes
          ) VALUES (?, ?, 1, 1, ?, ?)`,
          [userId, clinicId, nowIso, 'Initial primary clinic assignment']
        );
      }
    } else if (person.role === 'staff') {
      const existingStaff = await tx.get<{ assignment_id: number | string }>(
        `SELECT assignment_id FROM clinic_staff_assignments
         WHERE user_id = ? AND clinic_id = ? AND is_active = 1`,
        [userId, clinicId]
      );
      if (!existingStaff) {
        await tx.run(
          `INSERT INTO clinic_staff_assignments (
            user_id, clinic_id, role_title, permissions_json,
            is_primary, is_active, assigned_at
          ) VALUES (?, ?, ?, ?, 1, 1, ?)`,
          [
            userId,
            clinicId,
            person.specialization || 'Clinic Staff',
            JSON.stringify({
              manage_appointments: true,
              record_weights: true,
              review_alerts: true,
            }),
            nowIso,
          ]
        );
      }
    }
  }

  // 3. Populate default operating_hours summary where unset
  await tx.run(
    `UPDATE clinics
     SET operating_hours = COALESCE(operating_hours, 'Mon-Sat 08:30 AM - 05:30 PM')
     WHERE operating_hours IS NULL`
  );

  return undefined;
}
