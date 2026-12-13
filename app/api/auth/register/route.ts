import { NextResponse } from 'next/server';
import { getDb } from '@/lib/db';
import { hashPassword } from '@/lib/password';
import { attachSessionCookie, createSession } from '@/lib/auth';
import { recordAuditLog } from '@/lib/services/audit-log';
import { extractZodFieldErrors, registerSchema } from '@/lib/validations';
import type { User } from '@/types';

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const parsed = registerSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        {
          message: parsed.error.issues[0]?.message || 'Invalid registration data',
          fieldErrors: extractZodFieldErrors(parsed.error),
        },
        { status: 400 }
      );
    }

    const { full_name, email, password, phone_number, role, clinic_id, license_number } =
      parsed.data;
    const normalizedEmail = email.trim().toLowerCase();
    const db = await getDb();

    const existing = await db.get<{ user_id: number }>(
      'SELECT user_id FROM users WHERE LOWER(email) = ?',
      [normalizedEmail]
    );

    if (existing) {
      return NextResponse.json(
        {
          message: 'An account with this email already exists',
          fieldErrors: { email: 'An account with this email already exists' },
        },
        { status: 409 }
      );
    }

    let resolvedClinicId: number | null = null;
    if (role === 'vet' || role === 'staff') {
      if (clinic_id) {
        const clinic = await db.get<{ clinic_id: number; is_active: number }>(
          'SELECT clinic_id, is_active FROM clinics WHERE clinic_id = ?',
          [clinic_id]
        );
        if (!clinic) {
          return NextResponse.json({ message: 'Selected clinic was not found' }, { status: 400 });
        }
        if (clinic.is_active === 0) {
          return NextResponse.json(
            { message: 'Cannot register personnel under an inactive clinic' },
            { status: 400 }
          );
        }
        resolvedClinicId = clinic.clinic_id;
      } else {
        const defaultClinic = await db.get<{ clinic_id: number }>(
          'SELECT clinic_id FROM clinics WHERE verified = 1 AND is_active = 1 ORDER BY clinic_id ASC LIMIT 1'
        );
        resolvedClinicId = defaultClinic?.clinic_id ?? null;
      }
    }

    const passwordHash = hashPassword(password);
    const nowIso = new Date().toISOString();

    const userId = await db.transaction(async (tx) => {
      const result = await tx.run(
        `INSERT INTO users (full_name, email, password_hash, phone_number, role, clinic_id, license_number, is_active)
         VALUES (?, ?, ?, ?, ?, ?, ?, 1)`,
        [
          full_name.trim(),
          normalizedEmail,
          passwordHash,
          phone_number?.trim() || null,
          role,
          resolvedClinicId,
          role === 'vet' ? license_number?.trim() || 'PRC-DVM-PENDING' : null,
        ]
      );

      const newUserId = result.lastInsertRowid;

      if (resolvedClinicId && role === 'vet') {
        await tx.run(
          `INSERT INTO veterinarian_clinic_assignments (
            vet_id, clinic_id, is_primary, is_active, assigned_at, notes
          ) VALUES (?, ?, 1, 1, ?, 'Self-registered clinic assignment')`,
          [newUserId, resolvedClinicId, nowIso]
        );
      } else if (resolvedClinicId && role === 'staff') {
        await tx.run(
          `INSERT INTO clinic_staff_assignments (
            user_id, clinic_id, role_title, permissions_json, is_primary, is_active, assigned_at
          ) VALUES (?, ?, 'Clinic Staff', '{}', 1, 1, ?)`,
          [newUserId, resolvedClinicId, nowIso]
        );
      }

      await recordAuditLog(tx, {
        recordType: 'user_account',
        recordId: newUserId,
        action: 'user_registered',
        newValue: { full_name: full_name.trim(), email: normalizedEmail, role, clinic_id: resolvedClinicId },
        actor: { user_id: newUserId, role },
        clinicId: resolvedClinicId,
      });

      return newUserId;
    });

    const user = await db.get<User>(
      `SELECT u.user_id, u.full_name, u.email, u.phone_number, u.role,
              u.clinic_id, c.clinic_name, u.license_number, u.specialization,
              u.is_active, u.created_at
       FROM users u
       LEFT JOIN clinics c ON c.clinic_id = u.clinic_id
       WHERE u.user_id = ?`,
      [userId]
    );

    const sessionId = await createSession(userId);
    const response = NextResponse.json({ user, token: sessionId }, { status: 201 });
    attachSessionCookie(response, sessionId);
    return response;
  } catch (error) {
    console.error('Register error:', error);
    return NextResponse.json({ message: 'Failed to register account' }, { status: 500 });
  }
}
