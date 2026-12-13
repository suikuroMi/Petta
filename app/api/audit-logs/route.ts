import { NextResponse } from 'next/server';
import { getSessionUser, unauthorizedResponse } from '@/lib/auth';
import { listAuditLogs } from '@/lib/services/audit-log';

export async function GET(request: Request) {
  const user = await getSessionUser(request);
  if (!user) return unauthorizedResponse();

  try {
    const { searchParams } = new URL(request.url);
    const clinicRaw = searchParams.get('clinic_id');
    const petRaw = searchParams.get('pet_id');

    const logs = await listAuditLogs(user, {
      recordType: searchParams.get('record_type') || 'all',
      action: searchParams.get('action') || 'all',
      clinicId: clinicRaw && clinicRaw !== 'all' ? Number(clinicRaw) : null,
      petId: petRaw && petRaw !== 'all' ? Number(petRaw) : null,
      dateFrom: searchParams.get('date_from') || undefined,
      dateTo: searchParams.get('date_to') || undefined,
      q: searchParams.get('q') || undefined,
      limit: searchParams.get('limit') ? Number(searchParams.get('limit')) : undefined,
    });

    return NextResponse.json(logs);
  } catch (error) {
    console.error('List audit logs error:', error);
    return NextResponse.json({ message: 'Failed to load audit history' }, { status: 500 });
  }
}
