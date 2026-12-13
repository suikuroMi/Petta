import type { DbExecutor } from '@/lib/db';
import type { User } from '@/types';

/**
 * Returns all active clinic IDs assigned to a vet or staff user across
 * `veterinarian_clinic_assignments` / `clinic_staff_assignments`, falling back to
 * active `users.clinic_id` when no assignment rows exist yet.
 */
export async function getAssignedActiveClinicIds(
  db: DbExecutor,
  user: Pick<User, 'user_id' | 'role' | 'clinic_id'>
): Promise<number[]> {
  if (user.role === 'admin') {
    const all = await db.all<{ clinic_id: number | string }>(
      `SELECT clinic_id FROM clinics ORDER BY clinic_id ASC`
    );
    return all.map((r) => Number(r.clinic_id));
  }

  if (user.role === 'owner') {
    return [];
  }

  const ids = new Set<number>();

  if (user.role === 'vet') {
    const rows = await db.all<{ clinic_id: number | string }>(
      `SELECT vca.clinic_id
       FROM veterinarian_clinic_assignments vca
       JOIN clinics c ON c.clinic_id = vca.clinic_id
       WHERE vca.vet_id = ? AND vca.is_active = 1 AND c.is_active = 1`,
      [user.user_id]
    );
    for (const r of rows) ids.add(Number(r.clinic_id));
  } else if (user.role === 'staff') {
    const rows = await db.all<{ clinic_id: number | string }>(
      `SELECT csa.clinic_id
       FROM clinic_staff_assignments csa
       JOIN clinics c ON c.clinic_id = csa.clinic_id
       WHERE csa.user_id = ? AND csa.is_active = 1 AND c.is_active = 1`,
      [user.user_id]
    );
    for (const r of rows) ids.add(Number(r.clinic_id));
  }

  // Fallback to legacy users.clinic_id only if user has no explicit assignment table rows
  if (ids.size === 0 && user.clinic_id) {
    const hasAnyAssignmentRow =
      user.role === 'vet'
        ? await db.get<{ assignment_id: number }>(
            `SELECT assignment_id FROM veterinarian_clinic_assignments WHERE vet_id = ? LIMIT 1`,
            [user.user_id]
          )
        : await db.get<{ assignment_id: number }>(
            `SELECT assignment_id FROM clinic_staff_assignments WHERE user_id = ? LIMIT 1`,
            [user.user_id]
          );

    if (!hasAnyAssignmentRow) {
      const activeClinic = await db.get<{ clinic_id: number }>(
        `SELECT clinic_id FROM clinics WHERE clinic_id = ? AND is_active = 1`,
        [user.clinic_id]
      );
      if (activeClinic) {
        ids.add(Number(activeClinic.clinic_id));
      }
    }
  }

  return [...ids];
}

export async function userCanAccessClinic(
  db: DbExecutor,
  user: Pick<User, 'user_id' | 'role' | 'clinic_id'>,
  clinicId: number
): Promise<boolean> {
  if (user.role === 'admin') return true;
  if (user.role === 'owner') return false;
  const assigned = await getAssignedActiveClinicIds(db, user);
  return assigned.includes(Number(clinicId));
}

/**
 * Clinic-scoped patient access:
 * - owner: only own pets
 * - admin: all pets
 * - vet / staff: pets with any appointment, medical_record, or weight_record at an active assigned clinic
 *   (or unassigned walk-in intake when exact lookup is used by clinic personnel)
 */
export async function userCanAccessPet(
  db: DbExecutor,
  user: Pick<User, 'user_id' | 'role' | 'clinic_id'>,
  petId: number
): Promise<boolean> {
  if (user.role === 'admin') return true;

  if (user.role === 'owner') {
    const own = await db.get<{ pet_id: number }>(
      `SELECT pet_id FROM pets WHERE pet_id = ? AND owner_id = ?`,
      [petId, user.user_id]
    );
    return Boolean(own);
  }

  const clinicIds = await getAssignedActiveClinicIds(db, user);
  if (clinicIds.length === 0) return false;
  const placeholders = clinicIds.map(() => '?').join(', ');

  const appt = await db.get<{ appt_id: number }>(
    `SELECT appt_id FROM appointments WHERE pet_id = ? AND clinic_id IN (${placeholders}) LIMIT 1`,
    [petId, ...clinicIds]
  );
  if (appt) return true;

  const mr = await db.get<{ record_id: number }>(
    `SELECT record_id FROM medical_records WHERE pet_id = ? AND clinic_id IN (${placeholders}) LIMIT 1`,
    [petId, ...clinicIds]
  );
  if (mr) return true;

  const wr = await db.get<{ weight_record_id: number }>(
    `SELECT weight_record_id FROM pet_weight_records WHERE pet_id = ? AND clinic_id IN (${placeholders}) LIMIT 1`,
    [petId, ...clinicIds]
  );
  return Boolean(wr);
}
