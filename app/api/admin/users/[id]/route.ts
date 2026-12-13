import { NextResponse } from 'next/server';
import { getDb } from '@/lib/db';
import { forbiddenResponse, getSessionUser, unauthorizedResponse } from '@/lib/auth';
import { adminUpdatePersonnelSchema } from '@/lib/validations';
import type { User } from '@/types';

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const user = await getSessionUser(request);
  if (!user) return unauthorizedResponse();
  if (user.role !== 'admin') {
    return forbiddenResponse('Only system administrators can edit clinic personnel');
  }

  const { id } = await context.params;
  const targetUserId = Number(id);
  if (!Number.isInteger(targetUserId) || targetUserId <= 0) {
    return NextResponse.json({ message: 'Invalid user ID' }, { status: 400 });
  }

  try {
    const body = await request.json();
    const parsed = adminUpdatePersonnelSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { message: parsed.error.issues[0]?.message || 'Invalid personnel details' },
        { status: 400 }
      );
    }

    const db = await getDb();
    const targetUser = await db.get<{ user_id: number; role: string }>(
      'SELECT user_id, role FROM users WHERE user_id = ?',
      [targetUserId]
    );
    if (!targetUser) {
      return NextResponse.json({ message: 'User not found' }, { status: 404 });
    }
    if (targetUser.role !== 'vet' && targetUser.role !== 'staff') {
      return NextResponse.json(
        { message: 'Only veterinarians and clinic staff can be edited here' },
        { status: 400 }
      );
    }

    const normalizedEmail = parsed.data.email.toLowerCase();
    const conflict = await db.get<{ user_id: number }>(
      'SELECT user_id FROM users WHERE LOWER(email) = ? AND user_id != ?',
      [normalizedEmail, targetUserId]
    );
    if (conflict) {
      return NextResponse.json(
        { message: 'Another account with this email already exists' },
        { status: 409 }
      );
    }

    await db.run(
      `UPDATE users
       SET full_name = ?, email = ?, phone_number = ?, role = ?,
           license_number = ?, specialization = ?
       WHERE user_id = ?`,
      [
        parsed.data.full_name,
        normalizedEmail,
        parsed.data.phone_number || null,
        parsed.data.role,
        parsed.data.role === 'vet' ? parsed.data.license_number || null : null,
        parsed.data.role === 'vet' ? parsed.data.specialization || null : null,
        targetUserId,
      ]
    );

    const updated = await db.get<User>(
      `SELECT
         u.user_id, u.full_name, u.email, u.phone_number, u.role,
         u.clinic_id, c.clinic_name, u.license_number, u.specialization, u.created_at
       FROM users u
       LEFT JOIN clinics c ON c.clinic_id = u.clinic_id
       WHERE u.user_id = ?`,
      [targetUserId]
    );

    return NextResponse.json(updated);
  } catch (error) {
    console.error('Update personnel error:', error);
    return NextResponse.json({ message: 'Failed to update clinic personnel' }, { status: 500 });
  }
}
