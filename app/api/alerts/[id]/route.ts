import { NextResponse } from 'next/server';
import { getSessionUser, unauthorizedResponse } from '@/lib/auth';
import { AlertServiceError, updateAlertStatus } from '@/lib/services/alerts';
import { alertActionSchema, extractZodFieldErrors } from '@/lib/validations';

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const user = await getSessionUser(request);
  if (!user) return unauthorizedResponse();

  const { id } = await context.params;
  const alertId = Number(id);
  if (!Number.isInteger(alertId) || alertId <= 0) {
    return NextResponse.json({ message: 'Invalid alert ID' }, { status: 400 });
  }

  try {
    const body = await request.json();
    const parsed = alertActionSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          message: parsed.error.issues[0]?.message || 'Invalid alert action',
          fieldErrors: extractZodFieldErrors(parsed.error),
        },
        { status: 400 }
      );
    }

    const updated = await updateAlertStatus(alertId, parsed.data.action, user);
    return NextResponse.json(updated);
  } catch (error) {
    if (error instanceof AlertServiceError) {
      return NextResponse.json({ message: error.message }, { status: error.status });
    }
    console.error('Update alert error:', error);
    return NextResponse.json({ message: 'Failed to update alert status' }, { status: 500 });
  }
}
