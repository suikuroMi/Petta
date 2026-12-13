import { NextResponse } from 'next/server';
import { getSessionUser, unauthorizedResponse } from '@/lib/auth';
import { AiModerationError, revealFlaggedChatContext } from '@/lib/services/ai-moderation';

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const user = await getSessionUser(request);
  if (!user) return unauthorizedResponse();

  const { id } = await context.params;
  const flagId = Number(id);
  if (!Number.isInteger(flagId) || flagId <= 0) {
    return NextResponse.json({ message: 'Invalid flag ID' }, { status: 400 });
  }

  try {
    const { searchParams } = new URL(request.url);
    const reason = searchParams.get('reason') || undefined;
    const payload = await revealFlaggedChatContext(flagId, user, reason);
    return NextResponse.json(payload);
  } catch (error) {
    if (error instanceof AiModerationError) {
      return NextResponse.json({ message: error.message }, { status: error.status });
    }
    console.error('Reveal flagged context error:', error);
    return NextResponse.json(
      { message: 'Failed to retrieve audited flagged context' },
      { status: 500 }
    );
  }
}
