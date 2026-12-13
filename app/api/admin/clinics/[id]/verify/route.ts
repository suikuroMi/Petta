import { NextResponse } from 'next/server';
import { forbiddenResponse, getSessionUser, unauthorizedResponse } from '@/lib/auth';
import { GovernanceError, updateClinicWithAudit } from '@/lib/services/clinic-governance';

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const user = await getSessionUser(request);
  if (!user) return unauthorizedResponse();
  if (user.role !== 'admin') {
    return forbiddenResponse('Only system administrators can verify clinics');
  }

  const { id } = await context.params;
  const clinicId = Number(id);
  if (!Number.isInteger(clinicId) || clinicId <= 0) {
    return NextResponse.json({ message: 'Invalid clinic ID' }, { status: 400 });
  }

  try {
    const { verified } = await request.json();
    const updated = await updateClinicWithAudit(
      clinicId,
      { verified: Boolean(verified) },
      user
    );
    return NextResponse.json({ success: true, verified: updated.verified, clinic: updated });
  } catch (error) {
    if (error instanceof GovernanceError) {
      return NextResponse.json({ message: error.message }, { status: error.status });
    }
    console.error('Verify clinic error:', error);
    return NextResponse.json({ message: 'Failed to update clinic verification' }, { status: 500 });
  }
}
