import { getDb } from '@/lib/db';
import { recordAuditLog } from '@/lib/services/audit-log';
import { getAssignedActiveClinicIds, userCanAccessPet } from '@/lib/services/clinic-access';
import { insertWeightRecordInTx } from '@/lib/services/weight-records';
import type { HealthRecord, User } from '@/types';
import type { z } from 'zod';
import type { healthRecordSchema } from '@/lib/validations';

type ParsedHealthRecord = z.infer<typeof healthRecordSchema>;

export class HealthRecordServiceError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

export async function insertImmutableHealthRecord(
  data: ParsedHealthRecord,
  vet: User
): Promise<HealthRecord> {
  if (vet.role !== 'vet') {
    throw new HealthRecordServiceError(
      'Only licensed Attending Veterinarians can insert official clinical or vaccination records',
      403
    );
  }

  const db = await getDb();

  const pet = await db.get<{ pet_id: number; owner_id: number; name: string }>(
    'SELECT pet_id, owner_id, name FROM pets WHERE pet_id = ?',
    [data.pet_id]
  );

  if (!pet) {
    throw new HealthRecordServiceError('Pet not found', 404);
  }

  const assignedClinicIds = await getAssignedActiveClinicIds(db, vet);
  if (assignedClinicIds.length === 0) {
    throw new HealthRecordServiceError(
      'You must hold an active clinic assignment to append clinical records',
      403
    );
  }

  let clinicId: number | null = null;

  if (data.appt_id) {
    const appt = await db.get<{ appt_id: number; pet_id: number; clinic_id: number }>(
      'SELECT appt_id, pet_id, clinic_id FROM appointments WHERE appt_id = ?',
      [data.appt_id]
    );

    if (!appt || Number(appt.pet_id) !== data.pet_id) {
      throw new HealthRecordServiceError('Linked appointment not found for this patient', 404);
    }
    if (!assignedClinicIds.includes(Number(appt.clinic_id))) {
      throw new HealthRecordServiceError(
        'You can only append medical records for appointments at your assigned clinic(s)',
        403
      );
    }
    clinicId = Number(appt.clinic_id);
  } else {
    const canAccessPet = await userCanAccessPet(db, vet, data.pet_id);
    if (!canAccessPet) {
      throw new HealthRecordServiceError(
        'You can only append medical records for patients cared for at your assigned clinic(s)',
        403
      );
    }
    clinicId =
      vet.clinic_id && assignedClinicIds.includes(Number(vet.clinic_id))
        ? Number(vet.clinic_id)
        : assignedClinicIds[0];
  }

  return db.transaction(async (tx) => {
    const recRes = await tx.run(
      `INSERT INTO medical_records (
        appt_id, pet_id, clinic_id, vet_id, record_type, date_administered,
        weight_kg, temperature_c, clinical_findings, diagnosis, treatment_plan, notes
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        data.appt_id ?? null,
        data.pet_id,
        clinicId,
        vet.user_id,
        data.record_type,
        data.date_administered,
        data.weight_kg ?? null,
        data.temperature_c ?? null,
        data.clinical_findings || null,
        data.diagnosis || null,
        data.treatment_plan || null,
        data.notes || null,
      ]
    );

    const recordId = recRes.lastInsertRowid;

    if (data.record_type === 'vaccine' || data.record_type === 'deworming') {
      const productName =
        data.vaccine_name ||
        (data.record_type === 'deworming' ? 'Broad Spectrum Deworming' : 'Immunization');
      const lotNumber =
        data.batch_lot_number || `LOT-${data.date_administered.replace(/-/g, '')}`;

      const vaxRes = await tx.run(
        `INSERT INTO vaccination_ledger (
          record_id, pet_id, vaccine_name, manufacturer, batch_lot_number,
          dosage_info, date_administered, next_due_date
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          recordId,
          data.pet_id,
          productName,
          data.manufacturer || null,
          lotNumber,
          data.dosage_info || null,
          data.date_administered,
          data.next_due_date || null,
        ]
      );

      await recordAuditLog(tx, {
        recordType: 'vaccination_record',
        recordId: vaxRes.lastInsertRowid,
        action: 'vaccination_recorded',
        newValue: {
          record_id: recordId,
          vaccine_name: productName,
          batch_lot_number: lotNumber,
          next_due_date: data.next_due_date || null,
        },
        actor: vet,
        clinicId,
        petId: data.pet_id,
      });

      if (data.next_due_date) {
        const isDeworming = data.record_type === 'deworming';
        await tx.run(
          `INSERT INTO notifications (user_id, pet_id, appt_id, type, title, message, due_date)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
          [
            pet.owner_id,
            pet.pet_id,
            data.appt_id ?? null,
            isDeworming ? 'deworming' : 'booster',
            `${isDeworming ? 'Next Deworming Due' : 'Next Booster Due'} — ${pet.name}`,
            `${productName} follow-up for ${pet.name} is scheduled for ${data.next_due_date}.`,
            data.next_due_date,
          ]
        );
      }
    }

    await recordAuditLog(tx, {
      recordType: 'medical_record',
      recordId,
      action: 'medical_record_created',
      newValue: {
        record_type: data.record_type,
        date_administered: data.date_administered,
        diagnosis: data.diagnosis || null,
        weight_kg: data.weight_kg ?? null,
      },
      actor: vet,
      clinicId,
      petId: data.pet_id,
    });

    if (typeof data.weight_kg === 'number' && data.weight_kg > 0) {
      const measuredAt = /^\d{4}-\d{2}-\d{2}$/.test(data.date_administered)
        ? `${data.date_administered}T${new Date().toISOString().slice(11)}`
        : new Date().toISOString();

      await insertWeightRecordInTx(tx, {
        petId: data.pet_id,
        clinicId,
        recordedBy: vet,
        medicalRecordId: recordId,
        weightKg: data.weight_kg,
        measuredAt,
        notes: data.notes
          ? `Recorded during ${data.record_type}: ${data.notes}`
          : `Recorded during ${data.record_type} consultation`,
      });
    }

    if (data.appt_id && data.complete_appointment) {
      await tx.run(
        `UPDATE appointments
         SET status = 'Completed', attending_vet_id = ?, updated_at = CURRENT_TIMESTAMP
         WHERE appt_id = ?`,
        [vet.user_id, data.appt_id]
      );
    }

    const created = await tx.get<HealthRecord>(
      `SELECT
         m.*, c.clinic_name, u.full_name as vet_name, u.license_number as vet_license,
         v.vaccination_id, v.vaccine_name, v.manufacturer, v.batch_lot_number,
         v.dosage_info, v.next_due_date
       FROM medical_records m
       JOIN clinics c ON c.clinic_id = m.clinic_id
       JOIN users u ON u.user_id = m.vet_id
       LEFT JOIN vaccination_ledger v ON v.record_id = m.record_id
       WHERE m.record_id = ?`,
      [recordId]
    );

    if (!created) {
      throw new Error('Failed to retrieve committed health record');
    }
    return created;
  });
}
