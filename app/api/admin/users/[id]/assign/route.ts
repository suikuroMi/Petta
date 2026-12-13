import { NextResponse } from 'next/server';
import { getDb } from '@/lib/db';
import { forbiddenResponse, getSessionUser, unauthorizedResponse } from '@/lib/auth';
import {
  assignPersonnelToClinic,
  endClinicAssignment,
  GovernanceError,
  listPersonnelWithAssignments,
} from '@/lib/services/clinic-governance';
import { adminAssignPersonnelSchema, extractZodFieldErrors } from '@/lib/validations';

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
        {
          message: parsed.error.issues[0]?.message || 'Invalid clinic assignment',
          fieldErrors: extractZodFieldErrors(parsed.error),
        },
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

    if (parsed.data.clinic_id === null) {
      if (targetUser.role === 'vet') {
        const activeRows = await db.all<{ assignment_id: number }>(
          `SELECT assignment_id FROM veterinarian_clinic_assignments WHERE vet_id = ? AND is_active = 1`,
          [targetUserId]
        );
        for (const row of activeRows) {
          await endClinicAssignment({ role: 'vet', assignmentId: Number(row.assignment_id) }, user);
        }
      } else {
        const activeRows = await db.all<{ assignment_id: number }>(
          `SELECT assignment_id FROM clinic_staff_assignments WHERE user_id = ? AND is_active = 1`,
          [targetUserId]
        );
        for (const row of activeRows) {
          await endClinicAssignment(
            { role: 'staff', assignmentId: Number(row.assignment_id) },
            user
          );
        }
      }
      await db.run(`UPDATE users SET clinic_id = NULL WHERE user_id = ?`, [targetUserId]);
    } else {
      await assignPersonnelToClinic(
        {
          userId: targetUserId,
          clinicId: parsed.data.clinic_id,
          isPrimary: parsed.data.is_primary ?? true,
          roleTitle: parsed.data.role_title,
          permissionsJson: parsed.data.permissions_json,
          notes: parsed.data.notes,
        },
        user
      );
    }

    const all = await listPersonnelWithAssignments(db);
    const updated = all.find((u) => u.user_id === targetUserId);
    return NextResponse.json(updated);
  } catch (error) {
    if (error instanceof GovernanceError) {
      return NextResponse.json({ message: error.message }, { status: error.status });
    }
    console.error('Assign personnel error:', error);
    return NextResponse.json({ message: 'Failed to update clinic assignment' }, { status: 500 });
  }
}
