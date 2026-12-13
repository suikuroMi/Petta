import { NextResponse } from 'next/server';
import { forbiddenResponse, getSessionUser, unauthorizedResponse } from '@/lib/auth';
import {
  createClinicWithAudit,
  GovernanceError,
  listAllClinicsForAdmin,
} from '@/lib/services/clinic-governance';
import { clinicCreateSchema, extractZodFieldErrors } from '@/lib/validations';

export async function GET(request: Request) {
  const user = await getSessionUser(request);
  if (!user) return unauthorizedResponse();
  if (user.role !== 'admin') {
    return forbiddenResponse('Only system administrators can access clinic governance');
  }

  const clinics = await listAllClinicsForAdmin();
  return NextResponse.json(clinics);
}

export async function POST(request: Request) {
  const user = await getSessionUser(request);
  if (!user) return unauthorizedResponse();
  if (user.role !== 'admin') {
    return forbiddenResponse('Only system administrators can register clinics');
  }

  try {
    const body = await request.json();
    const parsed = clinicCreateSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          message: parsed.error.issues[0]?.message || 'Invalid clinic data',
          fieldErrors: extractZodFieldErrors(parsed.error),
        },
        { status: 400 }
      );
    }

    const created = await createClinicWithAudit(parsed.data, user);
    return NextResponse.json(created, { status: 201 });
  } catch (error) {
    if (error instanceof GovernanceError) {
      return NextResponse.json({ message: error.message }, { status: error.status });
    }
    console.error('Create clinic error:', error);
    return NextResponse.json({ message: 'Failed to create clinic' }, { status: 500 });
  }
}
