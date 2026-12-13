import { NextResponse } from 'next/server';
import { getSessionUser, unauthorizedResponse } from '@/lib/auth';
import { AiModerationError, reviewAiFlagDecision } from '@/lib/services/ai-moderation';
import { aiFlagReviewSchema, extractZodFieldErrors } from '@/lib/validations';

export async function PATCH(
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
    const body = await request.json();
    const parsed = aiFlagReviewSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          message: parsed.error.issues[0]?.message || 'Invalid review decision',
          fieldErrors: extractZodFieldErrors(parsed.error),
        },
        { status: 400 }
      );
    }

    const updated = await reviewAiFlagDecision(flagId, parsed.data, user);
    return NextResponse.json(updated);
  } catch (error) {
    if (error instanceof AiModerationError) {
      return NextResponse.json({ message: error.message }, { status: error.status });
    }
    console.error('Review AI flag error:', error);
    return NextResponse.json({ message: 'Failed to submit flag review' }, { status: 500 });
  }
}
