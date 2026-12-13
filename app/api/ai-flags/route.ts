import { NextResponse } from 'next/server';
import { getSessionUser, unauthorizedResponse } from '@/lib/auth';
import { AiModerationError, listAiFlagsWithMetrics } from '@/lib/services/ai-moderation';

export async function GET(request: Request) {
  const user = await getSessionUser(request);
  if (!user) return unauthorizedResponse();

  try {
    const { searchParams } = new URL(request.url);
    const clinicIdRaw = searchParams.get('clinic_id');
    const clinicId = clinicIdRaw && clinicIdRaw !== 'all' ? Number(clinicIdRaw) : null;
    const rawLimit = searchParams.get('limit');
    const parsedLimit = rawLimit !== null && rawLimit !== '' ? Number(rawLimit) : undefined;

    const payload = await listAiFlagsWithMetrics(user, {
      category: searchParams.get('category') || 'all',
      severity: searchParams.get('severity') || 'all',
      clinicId: clinicId && Number.isInteger(clinicId) ? clinicId : null,
      reviewStatus: searchParams.get('review_status') || 'all',
      dateFrom: searchParams.get('date_from') || undefined,
      dateTo: searchParams.get('date_to') || undefined,
      limit:
        parsedLimit !== undefined && Number.isFinite(parsedLimit) && parsedLimit > 0
          ? Math.floor(parsedLimit)
          : undefined,
    });

    return NextResponse.json(payload);
  } catch (error) {
    if (error instanceof AiModerationError) {
      return NextResponse.json({ message: error.message }, { status: error.status });
    }
    console.error('List AI flags error:', error);
    return NextResponse.json({ message: 'Failed to load AI monitoring flags' }, { status: 500 });
  }
}
