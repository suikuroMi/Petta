import { NextResponse } from 'next/server';
import { forbiddenResponse, getSessionUser, unauthorizedResponse } from '@/lib/auth';
import {
  createPersonnelWithAssignment,
  GovernanceError,
  listPersonnelWithAssignments,
} from '@/lib/services/clinic-governance';
import { adminCreatePersonnelSchema, extractZodFieldErrors } from '@/lib/validations';

export async function GET(request: Request) {
  const user = await getSessionUser(request);
  if (!user) return unauthorizedResponse();
  if (user.role !== 'admin') {
    return forbiddenResponse('Only system administrators can manage clinic personnel');
  }

  const { searchParams } = new URL(request.url);
  const clinicIdParam = searchParams.get('clinic_id');
  const roleParam = searchParams.get('role');

  let rows = await listPersonnelWithAssignments();

  if (clinicIdParam && Number.isInteger(Number(clinicIdParam))) {
    const cid = Number(clinicIdParam);
    rows = rows.filter(
      (u) => u.clinic_id === cid || u.assigned_clinics?.some((ac) => ac.clinic_id === cid)
    );
  }

  if (roleParam === 'vet' || roleParam === 'staff') {
    rows = rows.filter((u) => u.role === roleParam);
  }

  return NextResponse.json(rows);
}

export async function POST(request: Request) {
  const user = await getSessionUser(request);
  if (!user) return unauthorizedResponse();
  if (user.role !== 'admin') {
    return forbiddenResponse('Only system administrators can create clinic personnel');
  }

  try {
    const body = await request.json();
    const parsed = adminCreatePersonnelSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          message: parsed.error.issues[0]?.message || 'Invalid personnel details',
          fieldErrors: extractZodFieldErrors(parsed.error),
        },
        { status: 400 }
      );
    }

    const created = await createPersonnelWithAssignment(parsed.data, user);
    return NextResponse.json(created, { status: 201 });
  } catch (error) {
    if (error instanceof GovernanceError) {
      return NextResponse.json({ message: error.message }, { status: error.status });
    }
    console.error('Admin create personnel error:', error);
    return NextResponse.json({ message: 'Failed to create clinic personnel' }, { status: 500 });
  }
}
