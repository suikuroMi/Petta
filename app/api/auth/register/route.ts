import { NextResponse } from 'next/server';
import { getDb } from '@/lib/db';
import { hashPassword } from '@/lib/password';
import { attachSessionCookie, createSession, forbiddenResponse } from '@/lib/auth';
import { recordAuditLog } from '@/lib/services/audit-log';
import { extractZodFieldErrors, registerSchema } from '@/lib/validations';
import type { User } from '@/types';

export async function POST(request: Request) {
  try {
    const body = await request.json();

    if (body && typeof body === 'object' && 'role' in body && body.role && body.role !== 'owner') {
      return forbiddenResponse(
        'Public registration is restricted to Pet Owner accounts. Clinic staff and veterinarians must be provisioned by a System Administrator.'
      );
    }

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

    const { full_name, email, password, phone_number } = parsed.data;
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

    const passwordHash = hashPassword(password);

    const userId = await db.transaction(async (tx) => {
      const result = await tx.run(
        `INSERT INTO users (full_name, email, password_hash, phone_number, role, clinic_id, license_number, is_active)
         VALUES (?, ?, ?, ?, 'owner', NULL, NULL, 1)`,
        [full_name.trim(), normalizedEmail, passwordHash, phone_number?.trim() || null]
      );

      const newUserId = result.lastInsertRowid;

      await recordAuditLog(tx, {
        recordType: 'user_account',
        recordId: newUserId,
        action: 'user_registered',
        newValue: { full_name: full_name.trim(), email: normalizedEmail, role: 'owner' },
        actor: { user_id: newUserId, role: 'owner' },
        clinicId: null,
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
