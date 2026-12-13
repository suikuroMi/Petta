import { getDb, type DbExecutor } from '@/lib/db';
import { hashPassword } from '@/lib/password';
import { createAlertNotification } from '@/lib/services/alerts';
import { recordAuditLog } from '@/lib/services/audit-log';
import { DAYS_OF_WEEK } from '@/lib/validations';
import type {
  Clinic,
  ClinicStaffAssignment,
  User,
  VetClinicAssignment,
} from '@/types';

export class GovernanceError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.name = 'GovernanceError';
    this.status = status;
  }
}

export async function listAllClinicsForAdmin(dbOverride?: DbExecutor): Promise<Clinic[]> {
  const db = dbOverride ?? (await getDb());
  const rows = await db.all<Record<string, unknown>>(
    `SELECT c.*,
       (SELECT COUNT(*) FROM appointments a WHERE a.clinic_id = c.clinic_id) as total_appointments,
       (SELECT COUNT(*) FROM clinic_staff_assignments csa WHERE csa.clinic_id = c.clinic_id AND csa.is_active = 1) as staff_count,
       (SELECT COUNT(*) FROM veterinarian_clinic_assignments vca WHERE vca.clinic_id = c.clinic_id AND vca.is_active = 1) as vet_count
     FROM clinics c
     ORDER BY c.is_active DESC, c.verified ASC, c.clinic_id ASC`
  );

  return rows.map((c) => ({
    ...(c as unknown as Clinic),
    clinic_id: Number(c.clinic_id),
    verified: Boolean(c.verified),
    is_active: c.is_active === undefined || c.is_active === null ? true : Boolean(c.is_active),
    total_appointments: Number(c.total_appointments ?? 0),
    staff_count: Number(c.staff_count ?? 0),
    vet_count: Number(c.vet_count ?? 0),
  }));
}

export async function createClinicWithAudit(
  data: {
    clinic_name: string;
    location: string;
    address_detail?: string;
    contact_info: string;
    email?: string;
    operating_hours?: string;
    services_offered: string;
    verified?: boolean;
    is_active?: boolean;
  },
  actor: User
): Promise<Clinic> {
  const db = await getDb();

  const dup = await db.get<{ clinic_id: number }>(
    `SELECT clinic_id FROM clinics WHERE LOWER(clinic_name) = ? AND LOWER(location) = ?`,
    [data.clinic_name.trim().toLowerCase(), data.location.trim().toLowerCase()]
  );
  if (dup) {
    throw new GovernanceError(
      `A clinic named "${data.clinic_name}" already exists in ${data.location}`,
      409
    );
  }

  const created = await db.transaction(async (tx) => {
    const res = await tx.run(
      `INSERT INTO clinics (
        clinic_name, location, address_detail, contact_info, email,
        operating_hours, services_offered, verified, is_active
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        data.clinic_name.trim(),
        data.location.trim(),
        data.address_detail?.trim() || null,
        data.contact_info.trim(),
        data.email?.trim() || null,
        data.operating_hours?.trim() || 'Mon-Sat 08:30 AM - 05:30 PM',
        data.services_offered.trim(),
        data.verified ? 1 : 0,
        data.is_active === false ? 0 : 1,
      ]
    );

    const clinicId = res.lastInsertRowid;
    for (const day of DAYS_OF_WEEK) {
      await tx.run(
        `INSERT INTO clinic_schedules (clinic_id, day_of_week, is_open, open_time, close_time, max_slots_per_hour)
         VALUES (?, ?, ?, '08:30', '17:30', 3)`,
        [clinicId, day, day === 'Sunday' ? 0 : 1]
      );
    }

    await recordAuditLog(tx, {
      recordType: 'clinic',
      recordId: clinicId,
      action: 'clinic_registered',
      newValue: data,
      actor,
      clinicId,
    });

    await createAlertNotification(tx, {
      dedupeKey: `clinic_registered:${clinicId}`,
      targetRole: 'clinic',
      clinicId,
      category: 'clinic_update',
      severity: 'low',
      title: `New Partner Clinic Registered — ${data.clinic_name}`,
      message: `${data.clinic_name} (${data.location}) was added to the Petta registry.`,
    });

    return tx.get<Record<string, unknown>>(
      'SELECT * FROM clinics WHERE clinic_id = ?',
      [clinicId]
    );
  });

  if (!created) throw new GovernanceError('Failed to load created clinic', 500);
  return {
    ...(created as unknown as Clinic),
    clinic_id: Number(created.clinic_id),
    verified: Boolean(created.verified),
    is_active: created.is_active !== 0,
  };
}

export async function updateClinicWithAudit(
  clinicId: number,
  updates: {
    clinic_name?: string;
    location?: string;
    address_detail?: string | null;
    contact_info?: string;
    email?: string | null;
    operating_hours?: string | null;
    services_offered?: string;
    verified?: boolean;
    is_active?: boolean;
  },
  actor: User
): Promise<Clinic> {
  const db = await getDb();
  const existing = await db.get<Record<string, unknown>>(
    `SELECT * FROM clinics WHERE clinic_id = ?`,
    [clinicId]
  );
  if (!existing) {
    throw new GovernanceError('Clinic not found', 404);
  }

  const nextName = updates.clinic_name?.trim() ?? String(existing.clinic_name);
  const nextLocation = updates.location?.trim() ?? String(existing.location);
  const nextAddress =
    updates.address_detail !== undefined
      ? updates.address_detail?.trim() || null
      : (existing.address_detail as string | null);
  const nextContact = updates.contact_info?.trim() ?? String(existing.contact_info);
  const nextEmail =
    updates.email !== undefined ? updates.email?.trim() || null : (existing.email as string | null);
  const nextHours =
    updates.operating_hours !== undefined
      ? updates.operating_hours?.trim() || null
      : (existing.operating_hours as string | null);
  const nextServices = updates.services_offered?.trim() ?? String(existing.services_offered);
  const nextVerified =
    updates.verified !== undefined ? (updates.verified ? 1 : 0) : Number(existing.verified);
  const nextActive =
    updates.is_active !== undefined ? (updates.is_active ? 1 : 0) : Number(existing.is_active ?? 1);

  const dup = await db.get<{ clinic_id: number }>(
    `SELECT clinic_id FROM clinics
     WHERE LOWER(clinic_name) = ? AND LOWER(location) = ? AND clinic_id != ?`,
    [nextName.toLowerCase(), nextLocation.toLowerCase(), clinicId]
  );
  if (dup) {
    throw new GovernanceError(
      `Another clinic named "${nextName}" already exists in ${nextLocation}`,
      409
    );
  }

  await db.transaction(async (tx) => {
    await tx.run(
      `UPDATE clinics
       SET clinic_name = ?, location = ?, address_detail = ?, contact_info = ?,
           email = ?, operating_hours = ?, services_offered = ?, verified = ?, is_active = ?
       WHERE clinic_id = ?`,
      [
        nextName,
        nextLocation,
        nextAddress,
        nextContact,
        nextEmail,
        nextHours,
        nextServices,
        nextVerified,
        nextActive,
        clinicId,
      ]
    );

    const action =
      updates.is_active !== undefined && updates.is_active !== Boolean(existing.is_active ?? 1)
        ? updates.is_active
          ? 'clinic_activated'
          : 'clinic_deactivated'
        : updates.verified !== undefined && updates.verified !== Boolean(existing.verified)
        ? updates.verified
          ? 'clinic_verified'
          : 'clinic_unverified'
        : 'clinic_updated';

    await recordAuditLog(tx, {
      recordType: 'clinic',
      recordId: clinicId,
      action,
      previousValue: {
        clinic_name: existing.clinic_name,
        location: existing.location,
        contact_info: existing.contact_info,
        email: existing.email,
        operating_hours: existing.operating_hours,
        verified: Boolean(existing.verified),
        is_active: existing.is_active !== 0,
      },
      newValue: {
        clinic_name: nextName,
        location: nextLocation,
        contact_info: nextContact,
        email: nextEmail,
        operating_hours: nextHours,
        verified: Boolean(nextVerified),
        is_active: Boolean(nextActive),
      },
      actor,
      clinicId,
    });

    if (action === 'clinic_deactivated' || action === 'clinic_activated') {
      await createAlertNotification(tx, {
        dedupeKey: `clinic_status:${clinicId}:${nextActive}`,
        targetRole: 'clinic',
        clinicId,
        category: 'clinic_update',
        severity: nextActive ? 'low' : 'high',
        title: `${nextName} ${nextActive ? 'Activated' : 'Deactivated'}`,
        message: nextActive
          ? `${nextName} is now active for scheduling and clinic operations.`
          : `${nextName} was deactivated. New assignments and bookings are paused.`,
      });
    }
  });

  const updated = await db.get<Record<string, unknown>>(
    `SELECT * FROM clinics WHERE clinic_id = ?`,
    [clinicId]
  );
  return {
    ...(updated as unknown as Clinic),
    clinic_id: Number(updated!.clinic_id),
    verified: Boolean(updated!.verified),
    is_active: updated!.is_active !== 0,
  };
}

export async function listPersonnelWithAssignments(dbOverride?: DbExecutor): Promise<User[]> {
  const db = dbOverride ?? (await getDb());
  const users = await db.all<Record<string, unknown>>(
    `SELECT
       u.user_id, u.full_name, u.email, u.phone_number, u.role,
       u.clinic_id, c.clinic_name, u.license_number, u.specialization,
       u.is_active, u.staff_permissions, u.created_at
     FROM users u
     LEFT JOIN clinics c ON c.clinic_id = u.clinic_id
     WHERE u.role IN ('vet', 'staff')
     ORDER BY u.is_active DESC, u.role ASC, u.full_name ASC`
  );

  const staffAssignments = await db.all<{
    user_id: number | string;
    clinic_id: number | string;
    clinic_name: string;
    is_primary: number | string;
    is_active: number | string;
  }>(
    `SELECT csa.user_id, csa.clinic_id, c.clinic_name, csa.is_primary, csa.is_active
     FROM clinic_staff_assignments csa
     JOIN clinics c ON c.clinic_id = csa.clinic_id
     WHERE csa.is_active = 1`
  );

  const vetAssignments = await db.all<{
    vet_id: number | string;
    clinic_id: number | string;
    clinic_name: string;
    is_primary: number | string;
    is_active: number | string;
  }>(
    `SELECT vca.vet_id, vca.clinic_id, c.clinic_name, vca.is_primary, vca.is_active
     FROM veterinarian_clinic_assignments vca
     JOIN clinics c ON c.clinic_id = vca.clinic_id
     WHERE vca.is_active = 1`
  );

  return users.map((u) => {
    const uid = Number(u.user_id);
    const assignedClinics =
      u.role === 'vet'
        ? vetAssignments
            .filter((v) => Number(v.vet_id) === uid)
            .map((v) => ({
              clinic_id: Number(v.clinic_id),
              clinic_name: v.clinic_name,
              is_primary: Boolean(v.is_primary),
              is_active: Boolean(v.is_active),
            }))
        : staffAssignments
            .filter((s) => Number(s.user_id) === uid)
            .map((s) => ({
              clinic_id: Number(s.clinic_id),
              clinic_name: s.clinic_name,
              is_primary: Boolean(s.is_primary),
              is_active: Boolean(s.is_active),
            }));

    return {
      user_id: uid,
      full_name: String(u.full_name),
      email: String(u.email),
      phone_number: (u.phone_number as string | null) ?? null,
      role: u.role as User['role'],
      clinic_id: u.clinic_id === null || u.clinic_id === undefined ? null : Number(u.clinic_id),
      clinic_name: (u.clinic_name as string | null) ?? null,
      license_number: (u.license_number as string | null) ?? null,
      specialization: (u.specialization as string | null) ?? null,
      is_active: u.is_active !== 0,
      staff_permissions: (u.staff_permissions as string | null) ?? null,
      assigned_clinics: assignedClinics,
      created_at:
        u.created_at instanceof Date ? u.created_at.toISOString() : String(u.created_at),
    };
  });
}

export async function createPersonnelWithAssignment(
  data: {
    full_name: string;
    email: string;
    password: string;
    phone_number: string;
    role: 'vet' | 'staff';
    clinic_id: number;
    license_number?: string;
    specialization?: string;
    staff_permissions?: string;
  },
  actor: User
): Promise<User> {
  const db = await getDb();

  const clinic = await db.get<{ clinic_id: number; clinic_name: string; is_active: number }>(
    `SELECT clinic_id, clinic_name, is_active FROM clinics WHERE clinic_id = ?`,
    [data.clinic_id]
  );
  if (!clinic) {
    throw new GovernanceError('Target clinic not found', 404);
  }
  if (clinic.is_active === 0) {
    throw new GovernanceError('Cannot assign personnel to an inactive clinic', 400);
  }

  const normalizedEmail = data.email.trim().toLowerCase();
  const existing = await db.get<{ user_id: number }>(
    `SELECT user_id FROM users WHERE LOWER(email) = ?`,
    [normalizedEmail]
  );
  if (existing) {
    throw new GovernanceError('An account with this email already exists', 409);
  }

  if (data.role === 'vet' && data.license_number?.trim()) {
    const dupLicense = await db.get<{ user_id: number }>(
      `SELECT user_id FROM users WHERE LOWER(license_number) = ?`,
      [data.license_number.trim().toLowerCase()]
    );
    if (dupLicense) {
      throw new GovernanceError('A veterinarian with this license number already exists', 409);
    }
  }

  const passwordHash = hashPassword(data.password);
  const nowIso = new Date().toISOString();

  const createdUserId = await db.transaction(async (tx) => {
    const res = await tx.run(
      `INSERT INTO users (
        full_name, email, password_hash, phone_number, role,
        clinic_id, license_number, specialization, is_active, staff_permissions
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?)`,
      [
        data.full_name.trim(),
        normalizedEmail,
        passwordHash,
        data.phone_number.trim(),
        data.role,
        data.clinic_id,
        data.role === 'vet' ? data.license_number?.trim() || null : null,
        data.specialization?.trim() || null,
        data.staff_permissions?.trim() || null,
      ]
    );

    const newUserId = res.lastInsertRowid;

    if (data.role === 'vet') {
      const assignRes = await tx.run(
        `INSERT INTO veterinarian_clinic_assignments (
          vet_id, clinic_id, is_primary, is_active, assigned_by, assigned_at, notes
        ) VALUES (?, ?, 1, 1, ?, ?, ?)`,
        [newUserId, data.clinic_id, actor.user_id, nowIso, 'Initial clinic assignment']
      );
      await recordAuditLog(tx, {
        recordType: 'vet_assignment',
        recordId: assignRes.lastInsertRowid,
        action: 'vet_assigned_to_clinic',
        newValue: { vet_id: newUserId, clinic_id: data.clinic_id, is_primary: true },
        actor,
        clinicId: data.clinic_id,
      });
    } else {
      const assignRes = await tx.run(
        `INSERT INTO clinic_staff_assignments (
          user_id, clinic_id, role_title, permissions_json,
          is_primary, is_active, assigned_by, assigned_at
        ) VALUES (?, ?, ?, ?, 1, 1, ?, ?)`,
        [
          newUserId,
          data.clinic_id,
          data.specialization?.trim() || 'Clinic Staff',
          data.staff_permissions?.trim() ||
            JSON.stringify({ manage_appointments: true, record_weights: true }),
          actor.user_id,
          nowIso,
        ]
      );
      await recordAuditLog(tx, {
        recordType: 'staff_assignment',
        recordId: assignRes.lastInsertRowid,
        action: 'staff_assigned_to_clinic',
        newValue: { user_id: newUserId, clinic_id: data.clinic_id, is_primary: true },
        actor,
        clinicId: data.clinic_id,
      });
    }

    await recordAuditLog(tx, {
      recordType: 'user_account',
      recordId: newUserId,
      action: `${data.role}_account_created`,
      newValue: {
        full_name: data.full_name.trim(),
        email: normalizedEmail,
        role: data.role,
        clinic_id: data.clinic_id,
      },
      actor,
      clinicId: data.clinic_id,
    });

    return newUserId;
  });

  const all = await listPersonnelWithAssignments(db);
  const created = all.find((u) => u.user_id === createdUserId);
  if (!created) throw new GovernanceError('Failed to load created personnel', 500);
  return created;
}

export async function updatePersonnelWithAudit(
  targetUserId: number,
  updates: {
    full_name?: string;
    email?: string;
    phone_number?: string | null;
    role?: 'vet' | 'staff';
    license_number?: string | null;
    specialization?: string | null;
    staff_permissions?: string | null;
    is_active?: boolean;
  },
  actor: User
): Promise<User> {
  const db = await getDb();
  const existing = await db.get<Record<string, unknown>>(
    `SELECT * FROM users WHERE user_id = ?`,
    [targetUserId]
  );
  if (!existing) {
    throw new GovernanceError('Staff/veterinarian account not found', 404);
  }
  if (existing.role !== 'vet' && existing.role !== 'staff') {
    throw new GovernanceError('Only clinic staff and veterinarians can be edited here', 400);
  }

  const nextName = updates.full_name?.trim() ?? String(existing.full_name);
  const nextEmail = updates.email?.trim().toLowerCase() ?? String(existing.email);
  const nextPhone =
    updates.phone_number !== undefined
      ? updates.phone_number?.trim() || null
      : (existing.phone_number as string | null);
  const nextRole = updates.role ?? (existing.role as 'vet' | 'staff');
  const nextLicense =
    nextRole === 'vet'
      ? updates.license_number !== undefined
        ? updates.license_number?.trim() || null
        : (existing.license_number as string | null)
      : null;
  const nextSpec =
    updates.specialization !== undefined
      ? updates.specialization?.trim() || null
      : (existing.specialization as string | null);
  const nextPerms =
    updates.staff_permissions !== undefined
      ? updates.staff_permissions?.trim() || null
      : (existing.staff_permissions as string | null);
  const nextActive =
    updates.is_active !== undefined ? (updates.is_active ? 1 : 0) : Number(existing.is_active ?? 1);

  if (nextEmail !== String(existing.email).toLowerCase()) {
    const dupEmail = await db.get<{ user_id: number }>(
      `SELECT user_id FROM users WHERE LOWER(email) = ? AND user_id != ?`,
      [nextEmail, targetUserId]
    );
    if (dupEmail) {
      throw new GovernanceError('Another user already uses this email address', 409);
    }
  }

  if (nextRole === 'vet' && existing.role !== 'vet' && !nextLicense) {
    throw new GovernanceError(
      'Veterinary license number is required when switching a staff member to veterinarian',
      400
    );
  }

  const nowIso = new Date().toISOString();

  await db.transaction(async (tx) => {
    await tx.run(
      `UPDATE users
       SET full_name = ?, email = ?, phone_number = ?, role = ?,
           license_number = ?, specialization = ?, staff_permissions = ?, is_active = ?
       WHERE user_id = ?`,
      [
        nextName,
        nextEmail,
        nextPhone,
        nextRole,
        nextLicense,
        nextSpec,
        nextPerms,
        nextActive,
        targetUserId,
      ]
    );

    // Migrate active clinic assignments cleanly when switching between vet <-> staff
    if (existing.role === 'vet' && nextRole === 'staff') {
      const activeVets = await tx.all<{
        assignment_id: number;
        clinic_id: number;
        is_primary: number;
      }>(
        `SELECT assignment_id, clinic_id, is_primary FROM veterinarian_clinic_assignments
         WHERE vet_id = ? AND is_active = 1`,
        [targetUserId]
      );
      for (const row of activeVets) {
        await tx.run(
          `UPDATE veterinarian_clinic_assignments
           SET is_active = 0, unassigned_at = ?, updated_at = CURRENT_TIMESTAMP
           WHERE assignment_id = ?`,
          [nowIso, row.assignment_id]
        );
        const existingStaff = await tx.get<{ assignment_id: number }>(
          `SELECT assignment_id FROM clinic_staff_assignments
           WHERE user_id = ? AND clinic_id = ? AND is_active = 1`,
          [targetUserId, row.clinic_id]
        );
        if (!existingStaff) {
          await tx.run(
            `INSERT INTO clinic_staff_assignments (
               user_id, clinic_id, role_title, permissions_json, is_primary, is_active, assigned_by, assigned_at
             ) VALUES (?, ?, 'Clinic Staff', ?, ?, 1, ?, ?)`,
            [
              targetUserId,
              row.clinic_id,
              nextPerms || '{}',
              row.is_primary ? 1 : 0,
              actor.user_id,
              nowIso,
            ]
          );
        }
      }
    } else if (existing.role === 'staff' && nextRole === 'vet') {
      const activeStaff = await tx.all<{
        assignment_id: number;
        clinic_id: number;
        is_primary: number;
      }>(
        `SELECT assignment_id, clinic_id, is_primary FROM clinic_staff_assignments
         WHERE user_id = ? AND is_active = 1`,
        [targetUserId]
      );
      for (const row of activeStaff) {
        await tx.run(
          `UPDATE clinic_staff_assignments
           SET is_active = 0, unassigned_at = ?, updated_at = CURRENT_TIMESTAMP
           WHERE assignment_id = ?`,
          [nowIso, row.assignment_id]
        );
        const existingVet = await tx.get<{ assignment_id: number }>(
          `SELECT assignment_id FROM veterinarian_clinic_assignments
           WHERE vet_id = ? AND clinic_id = ? AND is_active = 1`,
          [targetUserId, row.clinic_id]
        );
        if (!existingVet) {
          await tx.run(
            `INSERT INTO veterinarian_clinic_assignments (
               vet_id, clinic_id, is_primary, is_active, assigned_by, assigned_at, notes
             ) VALUES (?, ?, ?, 1, ?, ?, ?)`,
            [
              targetUserId,
              row.clinic_id,
              row.is_primary ? 1 : 0,
              actor.user_id,
              nowIso,
              'Migrated from clinic staff assignment on role switch',
            ]
          );
        }
      }
    }

    if (nextActive === 0) {
      await tx.run(`DELETE FROM sessions WHERE user_id = ?`, [targetUserId]);
    }

    const action =
      updates.is_active !== undefined && updates.is_active !== Boolean(existing.is_active ?? 1)
        ? updates.is_active
          ? 'account_activated'
          : 'account_deactivated'
        : 'account_updated';

    await recordAuditLog(tx, {
      recordType: 'user_account',
      recordId: targetUserId,
      action,
      previousValue: {
        full_name: existing.full_name,
        email: existing.email,
        role: existing.role,
        is_active: existing.is_active !== 0,
      },
      newValue: {
        full_name: nextName,
        email: nextEmail,
        role: nextRole,
        is_active: Boolean(nextActive),
      },
      actor,
      clinicId: existing.clinic_id ? Number(existing.clinic_id) : null,
    });
  });

  const all = await listPersonnelWithAssignments(db);
  const updated = all.find((u) => u.user_id === targetUserId);
  if (!updated) throw new GovernanceError('Failed to reload updated account', 500);
  return updated;
}

export async function assignPersonnelToClinic(
  params: {
    userId: number;
    clinicId: number;
    isPrimary?: boolean;
    roleTitle?: string;
    permissionsJson?: string;
    notes?: string;
  },
  actor: User
): Promise<{ assignment_id: number; role: 'vet' | 'staff' }> {
  const db = await getDb();

  const targetUser = await db.get<{
    user_id: number;
    role: string;
    is_active: number | null;
    clinic_id: number | null;
  }>(`SELECT user_id, role, is_active, clinic_id FROM users WHERE user_id = ?`, [params.userId]);

  if (!targetUser) {
    throw new GovernanceError('User not found', 404);
  }
  if (targetUser.role !== 'vet' && targetUser.role !== 'staff') {
    throw new GovernanceError('Only veterinarians and clinic staff can be assigned to clinics', 400);
  }
  if (targetUser.is_active === 0) {
    throw new GovernanceError('Cannot assign an inactive user account to a clinic', 400);
  }

  const clinic = await db.get<{ clinic_id: number; is_active: number | null }>(
    `SELECT clinic_id, is_active FROM clinics WHERE clinic_id = ?`,
    [params.clinicId]
  );
  if (!clinic) {
    throw new GovernanceError('Target clinic not found', 404);
  }
  if (clinic.is_active === 0) {
    throw new GovernanceError('Cannot assign personnel to an inactive clinic', 400);
  }

  const nowIso = new Date().toISOString();

  const assignmentId = await db.transaction(async (tx) => {
    if (targetUser.role === 'vet') {
      const dup = await tx.get<{ assignment_id: number }>(
        `SELECT assignment_id FROM veterinarian_clinic_assignments
         WHERE vet_id = ? AND clinic_id = ? AND is_active = 1`,
        [params.userId, params.clinicId]
      );
      if (dup) {
        throw new GovernanceError(
          'This veterinarian already has an active assignment at the selected clinic',
          409
        );
      }

      const makePrimary = params.isPrimary || !targetUser.clinic_id;
      if (makePrimary) {
        await tx.run(
          `UPDATE veterinarian_clinic_assignments SET is_primary = 0 WHERE vet_id = ? AND is_active = 1`,
          [params.userId]
        );
        await tx.run(`UPDATE users SET clinic_id = ? WHERE user_id = ?`, [
          params.clinicId,
          params.userId,
        ]);
      }

      const res = await tx.run(
        `INSERT INTO veterinarian_clinic_assignments (
          vet_id, clinic_id, is_primary, is_active, assigned_by, assigned_at, notes
        ) VALUES (?, ?, ?, 1, ?, ?, ?)`,
        [
          params.userId,
          params.clinicId,
          makePrimary ? 1 : 0,
          actor.user_id,
          nowIso,
          params.notes?.trim() || null,
        ]
      );

      await recordAuditLog(tx, {
        recordType: 'vet_assignment',
        recordId: res.lastInsertRowid,
        action: 'vet_assigned_to_clinic',
        newValue: {
          vet_id: params.userId,
          clinic_id: params.clinicId,
          is_primary: makePrimary,
        },
        actor,
        clinicId: params.clinicId,
      });

      return res.lastInsertRowid;
    }

    // Staff assignment
    const dup = await tx.get<{ assignment_id: number }>(
      `SELECT assignment_id FROM clinic_staff_assignments
       WHERE user_id = ? AND clinic_id = ? AND is_active = 1`,
      [params.userId, params.clinicId]
    );
    if (dup) {
      throw new GovernanceError(
        'This staff member already has an active assignment at the selected clinic',
        409
      );
    }

    const makePrimary = params.isPrimary || !targetUser.clinic_id;
    if (makePrimary) {
      await tx.run(
        `UPDATE clinic_staff_assignments SET is_primary = 0 WHERE user_id = ? AND is_active = 1`,
        [params.userId]
      );
      await tx.run(`UPDATE users SET clinic_id = ? WHERE user_id = ?`, [
        params.clinicId,
        params.userId,
      ]);
    }

    const res = await tx.run(
      `INSERT INTO clinic_staff_assignments (
        user_id, clinic_id, role_title, permissions_json,
        is_primary, is_active, assigned_by, assigned_at
      ) VALUES (?, ?, ?, ?, ?, 1, ?, ?)`,
      [
        params.userId,
        params.clinicId,
        params.roleTitle?.trim() || 'Clinic Staff',
        params.permissionsJson?.trim() || '{}',
        makePrimary ? 1 : 0,
        actor.user_id,
        nowIso,
      ]
    );

    await recordAuditLog(tx, {
      recordType: 'staff_assignment',
      recordId: res.lastInsertRowid,
      action: 'staff_assigned_to_clinic',
      newValue: {
        user_id: params.userId,
        clinic_id: params.clinicId,
        is_primary: makePrimary,
      },
      actor,
      clinicId: params.clinicId,
    });

    return res.lastInsertRowid;
  });

  return { assignment_id: assignmentId, role: targetUser.role as 'vet' | 'staff' };
}

export async function endClinicAssignment(
  params: { role: 'vet' | 'staff'; assignmentId: number },
  actor: User
): Promise<void> {
  const db = await getDb();
  const nowIso = new Date().toISOString();

  await db.transaction(async (tx) => {
    if (params.role === 'vet') {
      const existing = await tx.get<{
        assignment_id: number;
        vet_id: number;
        clinic_id: number;
        is_primary: number;
        is_active: number;
      }>(`SELECT * FROM veterinarian_clinic_assignments WHERE assignment_id = ?`, [
        params.assignmentId,
      ]);
      if (!existing) throw new GovernanceError('Veterinarian assignment not found', 404);
      if (existing.is_active === 0) {
        throw new GovernanceError('Assignment is already inactive', 409);
      }

      await tx.run(
        `UPDATE veterinarian_clinic_assignments
         SET is_active = 0, is_primary = 0, unassigned_at = ?, updated_at = CURRENT_TIMESTAMP
         WHERE assignment_id = ?`,
        [nowIso, params.assignmentId]
      );

      if (existing.is_primary === 1) {
        const nextPrimary = await tx.get<{ assignment_id: number; clinic_id: number }>(
          `SELECT assignment_id, clinic_id FROM veterinarian_clinic_assignments
           WHERE vet_id = ? AND is_active = 1
           ORDER BY assignment_id ASC LIMIT 1`,
          [existing.vet_id]
        );
        if (nextPrimary) {
          await tx.run(
            `UPDATE veterinarian_clinic_assignments SET is_primary = 1 WHERE assignment_id = ?`,
            [nextPrimary.assignment_id]
          );
          await tx.run(`UPDATE users SET clinic_id = ? WHERE user_id = ?`, [
            nextPrimary.clinic_id,
            existing.vet_id,
          ]);
        } else {
          await tx.run(`UPDATE users SET clinic_id = NULL WHERE user_id = ?`, [existing.vet_id]);
        }
      }

      await recordAuditLog(tx, {
        recordType: 'vet_assignment',
        recordId: params.assignmentId,
        action: 'vet_unassigned_from_clinic',
        previousValue: { vet_id: existing.vet_id, clinic_id: existing.clinic_id, is_active: true },
        newValue: { vet_id: existing.vet_id, clinic_id: existing.clinic_id, is_active: false },
        actor,
        clinicId: existing.clinic_id,
      });
      return;
    }

    const existing = await tx.get<{
      assignment_id: number;
      user_id: number;
      clinic_id: number;
      is_primary: number;
      is_active: number;
    }>(`SELECT * FROM clinic_staff_assignments WHERE assignment_id = ?`, [params.assignmentId]);
    if (!existing) throw new GovernanceError('Staff assignment not found', 404);
    if (existing.is_active === 0) {
      throw new GovernanceError('Assignment is already inactive', 409);
    }

    await tx.run(
      `UPDATE clinic_staff_assignments
       SET is_active = 0, is_primary = 0, unassigned_at = ?, updated_at = CURRENT_TIMESTAMP
       WHERE assignment_id = ?`,
      [nowIso, params.assignmentId]
    );

    if (existing.is_primary === 1) {
      const nextPrimary = await tx.get<{ assignment_id: number; clinic_id: number }>(
        `SELECT assignment_id, clinic_id FROM clinic_staff_assignments
         WHERE user_id = ? AND is_active = 1
         ORDER BY assignment_id ASC LIMIT 1`,
        [existing.user_id]
      );
      if (nextPrimary) {
        await tx.run(
          `UPDATE clinic_staff_assignments SET is_primary = 1 WHERE assignment_id = ?`,
          [nextPrimary.assignment_id]
        );
        await tx.run(`UPDATE users SET clinic_id = ? WHERE user_id = ?`, [
          nextPrimary.clinic_id,
          existing.user_id,
        ]);
      } else {
        await tx.run(`UPDATE users SET clinic_id = NULL WHERE user_id = ?`, [existing.user_id]);
      }
    }

    await recordAuditLog(tx, {
      recordType: 'staff_assignment',
      recordId: params.assignmentId,
      action: 'staff_unassigned_from_clinic',
      previousValue: { user_id: existing.user_id, clinic_id: existing.clinic_id, is_active: true },
      newValue: { user_id: existing.user_id, clinic_id: existing.clinic_id, is_active: false },
      actor,
      clinicId: existing.clinic_id,
    });
  });
}

export async function listAllClinicAssignmentHistory(dbOverride?: DbExecutor): Promise<{
  staffAssignments: ClinicStaffAssignment[];
  vetAssignments: VetClinicAssignment[];
}> {
  const db = dbOverride ?? (await getDb());

  const staffRows = await db.all<Record<string, unknown>>(
    `SELECT
       csa.*,
       u.full_name as user_name, u.email as user_email, u.is_active as user_active,
       c.clinic_name, c.is_active as clinic_active,
       ab.full_name as assigned_by_name
     FROM clinic_staff_assignments csa
     JOIN users u ON u.user_id = csa.user_id
     JOIN clinics c ON c.clinic_id = csa.clinic_id
     LEFT JOIN users ab ON ab.user_id = csa.assigned_by
     ORDER BY csa.is_active DESC, csa.assigned_at DESC, csa.assignment_id DESC`
  );

  const vetRows = await db.all<Record<string, unknown>>(
    `SELECT
       vca.*,
       u.full_name as vet_name, u.email as vet_email, u.license_number, u.specialization, u.is_active as vet_active,
       c.clinic_name, c.is_active as clinic_active,
       ab.full_name as assigned_by_name
     FROM veterinarian_clinic_assignments vca
     JOIN users u ON u.user_id = vca.vet_id
     JOIN clinics c ON c.clinic_id = vca.clinic_id
     LEFT JOIN users ab ON ab.user_id = vca.assigned_by
     ORDER BY vca.is_active DESC, vca.assigned_at DESC, vca.assignment_id DESC`
  );

  return {
    staffAssignments: staffRows.map((r) => ({
      ...(r as unknown as ClinicStaffAssignment),
      assignment_id: Number(r.assignment_id),
      user_id: Number(r.user_id),
      clinic_id: Number(r.clinic_id),
      is_primary: Boolean(r.is_primary),
      is_active: Boolean(r.is_active),
      user_active: r.user_active !== 0,
      clinic_active: r.clinic_active !== 0,
    })),
    vetAssignments: vetRows.map((r) => ({
      ...(r as unknown as VetClinicAssignment),
      assignment_id: Number(r.assignment_id),
      vet_id: Number(r.vet_id),
      clinic_id: Number(r.clinic_id),
      is_primary: Boolean(r.is_primary),
      is_active: Boolean(r.is_active),
      vet_active: r.vet_active !== 0,
      clinic_active: r.clinic_active !== 0,
    })),
  };
}
