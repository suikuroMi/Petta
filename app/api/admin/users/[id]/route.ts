import { NextResponse } from 'next/server';
import { forbiddenResponse, getSessionUser, unauthorizedResponse } from '@/lib/auth';
import { GovernanceError, updatePersonnelWithAudit } from '@/lib/services/clinic-governance';
import { adminUpdatePersonnelSchema, extractZodFieldErrors } from '@/lib/validations';

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const user = await getSessionUser(request);
  if (!user) return unauthorizedResponse();
  if (user.role !== 'admin') {
    return forbiddenResponse('Only system administrators can update clinic personnel');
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
        {
          message: parsed.error.issues[0]?.message || 'Invalid personnel details',
          fieldErrors: extractZodFieldErrors(parsed.error),
        },
        { status: 400 }
      );
    }

    const updated = await updatePersonnelWithAudit(targetUserId, parsed.data, user);
    return NextResponse.json(updated);
  } catch (error) {
    if (error instanceof GovernanceError) {
      return NextResponse.json({ message: error.message }, { status: error.status });
    }
    console.error('Update personnel error:', error);
    return NextResponse.json({ message: 'Failed to update personnel account' }, { status: 500 });
  }
}
