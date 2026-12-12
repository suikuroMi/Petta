import { NextResponse } from 'next/server';
import { forbiddenResponse, getSessionUser, hasRole, unauthorizedResponse } from '@/lib/auth';
import { listSharedSummariesForClinic } from '@/lib/services/chat-forwarding';

export async function GET(request: Request) {
  const user = await getSessionUser(request);
  if (!user) return unauthorizedResponse();

  if (!hasRole(user, ['vet', 'staff', 'admin'])) {
    return forbiddenResponse('Only clinic personnel can view shared clinical summaries');
  }

  const { searchParams } = new URL(request.url);
  const petIdParam = searchParams.get('pet_id');
  const petId = petIdParam && Number.isInteger(Number(petIdParam)) ? Number(petIdParam) : null;

  const summaries = await listSharedSummariesForClinic({ actor: user, petId });
  return NextResponse.json({ summaries });
}
