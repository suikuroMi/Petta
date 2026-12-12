import { NextResponse } from 'next/server';
import { getSessionUser, unauthorizedResponse } from '@/lib/auth';
import { createSharedChatSummary } from '@/lib/services/chat-forwarding';

export async function POST(request: Request) {
  const user = await getSessionUser(request);
  if (!user) return unauthorizedResponse();

  try {
    const body = (await request.json()) as {
      pet_id?: number;
      clinic_id?: number | null;
      appt_id?: number | null;
      session_id?: string | null;
      summary_text?: string;
      confirm_share?: boolean;
    };

    if (body.confirm_share !== true) {
      return NextResponse.json(
        { message: 'Explicit confirmation (confirm_share: true) is required before sharing with a veterinarian.' },
        { status: 400 }
      );
    }

    const petId = Number(body.pet_id);
    if (!Number.isInteger(petId) || petId <= 0) {
      return NextResponse.json({ message: 'Valid pet_id is required' }, { status: 400 });
    }

    const summaryText = String(body.summary_text || '').trim();
    if (summaryText.length < 5) {
      return NextResponse.json(
        { message: 'Summary text must be at least 5 characters' },
        { status: 400 }
      );
    }

    const created = await createSharedChatSummary({
      owner: user,
      petId,
      clinicId: body.clinic_id ? Number(body.clinic_id) : null,
      apptId: body.appt_id ? Number(body.appt_id) : null,
      sessionId: body.session_id || null,
      summaryText,
    });

    return NextResponse.json(created, { status: 201 });
  } catch (error) {
    const msg = error instanceof Error ? error.message : 'Failed to share chat summary';
    const status = msg.includes('not found') ? 404 : msg.includes('only') ? 403 : 400;
    return NextResponse.json({ message: msg }, { status });
  }
}
