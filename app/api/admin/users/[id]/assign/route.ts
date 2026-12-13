import { NextResponse } from 'next/server';
import { getDb } from '@/lib/db';
import { forbiddenResponse, getSessionUser, unauthorizedResponse } from '@/lib/auth';
import { adminAssignPersonnelSchema } from '@/lib/validations';
import type { User } from '@/types';

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const user = await getSessionUser(request);
  if (!user) return unauthorizedResponse();
  if (user.role !== 'admin') {
    return forbiddenResponse('Only system administrators can assign clinic personnel');
  }

  const { id } = await context.params;
  const targetUserId = Number(id);
  if (!Number.isInteger(targetUserId) || targetUserId <= 0) {
    return NextResponse.json({ message: 'Invalid user ID' }, { status: 400 });
  }

  try {
    const body = await request.json();
    const parsed = adminAssignPersonnelSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { message: parsed.error.issues[0]?.message || 'Invalid clinic assignment' },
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
        { message: 'Only veterinarians and clinic staff can be assigned to a clinic' },
        { status: 400 }
      );
    }

    if (parsed.data.clinic_id !== null) {
      const clinic = await db.get<{ clinic_id: number }>(
        'SELECT clinic_id FROM clinics WHERE clinic_id = ?',
        [parsed.data.clinic_id]
      );
      if (!clinic) {
        return NextResponse.json({ message: 'Target clinic not found' }, { status: 404 });
      }
    }

    await db.run('UPDATE users SET clinic_id = ? WHERE user_id = ?', [
      parsed.data.clinic_id,
      targetUserId,
    ]);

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
    console.error('Assign personnel error:', error);
    return NextResponse.json({ message: 'Failed to update clinic assignment' }, { status: 500 });
  }
}
