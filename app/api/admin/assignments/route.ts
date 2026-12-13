import { NextResponse } from 'next/server';
import { z } from 'zod';
import { forbiddenResponse, getSessionUser, unauthorizedResponse } from '@/lib/auth';
import {
  assignPersonnelToClinic,
  endClinicAssignment,
  GovernanceError,
  listAllClinicAssignmentHistory,
} from '@/lib/services/clinic-governance';
import { extractZodFieldErrors } from '@/lib/validations';

const createAssignmentSchema = z.object({
  user_id: z.coerce.number().int().positive('User is required'),
  clinic_id: z.coerce.number().int().positive('Clinic is required'),
  is_primary: z.boolean().optional(),
  role_title: z.string().trim().max(100).optional(),
  permissions_json: z.string().trim().optional(),
  notes: z.string().trim().max(300).optional(),
});

const endAssignmentSchema = z.object({
  role: z.enum(['vet', 'staff']),
  assignment_id: z.coerce.number().int().positive('Assignment ID is required'),
});

export async function GET(request: Request) {
  const user = await getSessionUser(request);
  if (!user) return unauthorizedResponse();
  if (user.role !== 'admin') {
    return forbiddenResponse('Only system administrators can view clinic assignment history');
  }

  try {
    const history = await listAllClinicAssignmentHistory();
    return NextResponse.json(history);
  } catch (error) {
    console.error('List assignments error:', error);
    return NextResponse.json({ message: 'Failed to load clinic assignments' }, { status: 500 });
  }
}

export async function POST(request: Request) {
  const user = await getSessionUser(request);
  if (!user) return unauthorizedResponse();
  if (user.role !== 'admin') {
    return forbiddenResponse('Only system administrators can create clinic assignments');
  }

  try {
    const body = await request.json();
    const parsed = createAssignmentSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          message: parsed.error.issues[0]?.message || 'Invalid assignment parameters',
          fieldErrors: extractZodFieldErrors(parsed.error),
        },
        { status: 400 }
      );
    }

    const result = await assignPersonnelToClinic(
      {
        userId: parsed.data.user_id,
        clinicId: parsed.data.clinic_id,
        isPrimary: parsed.data.is_primary,
        roleTitle: parsed.data.role_title,
        permissionsJson: parsed.data.permissions_json,
        notes: parsed.data.notes,
      },
      user
    );

    return NextResponse.json(result, { status: 201 });
  } catch (error) {
    if (error instanceof GovernanceError) {
      return NextResponse.json({ message: error.message }, { status: error.status });
    }
    console.error('Create assignment error:', error);
    return NextResponse.json({ message: 'Failed to assign user to clinic' }, { status: 500 });
  }
}

export async function PATCH(request: Request) {
  const user = await getSessionUser(request);
  if (!user) return unauthorizedResponse();
  if (user.role !== 'admin') {
    return forbiddenResponse('Only system administrators can end clinic assignments');
  }

  try {
    const body = await request.json();
    const parsed = endAssignmentSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          message: parsed.error.issues[0]?.message || 'Invalid assignment update',
          fieldErrors: extractZodFieldErrors(parsed.error),
        },
        { status: 400 }
      );
    }

    await endClinicAssignment(
      {
        role: parsed.data.role,
        assignmentId: parsed.data.assignment_id,
      },
      user
    );

    return NextResponse.json({ success: true });
  } catch (error) {
    if (error instanceof GovernanceError) {
      return NextResponse.json({ message: error.message }, { status: error.status });
    }
    console.error('End assignment error:', error);
    return NextResponse.json({ message: 'Failed to end clinic assignment' }, { status: 500 });
  }
}
