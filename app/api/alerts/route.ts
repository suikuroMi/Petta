import { NextResponse } from 'next/server';
import { getSessionUser, unauthorizedResponse } from '@/lib/auth';
import { listAlerts } from '@/lib/services/alerts';

export async function GET(request: Request) {
  const user = await getSessionUser(request);
  if (!user) return unauthorizedResponse();

  try {
    const { searchParams } = new URL(request.url);
    const clinicRaw = searchParams.get('clinic_id');

    const alerts = await listAlerts(user, {
      status: searchParams.get('status') || 'all',
      category: searchParams.get('category') || 'all',
      severity: searchParams.get('severity') || 'all',
      clinicId: clinicRaw && clinicRaw !== 'all' ? Number(clinicRaw) : null,
      limit: searchParams.get('limit') ? Number(searchParams.get('limit')) : undefined,
    });

    return NextResponse.json(alerts);
  } catch (error) {
    console.error('List alerts error:', error);
    return NextResponse.json({ message: 'Failed to load urgent alerts' }, { status: 500 });
  }
}
