import { NextResponse } from 'next/server';
import { getSessionUser, unauthorizedResponse } from '@/lib/auth';
import {
  findLatestSessionForPets,
  getAssistantSessionLogs,
  listUserAssistantSessions,
} from '@/lib/services/assistant-orchestrator';

export async function GET(request: Request) {
  const user = await getSessionUser(request);
  if (!user) return unauthorizedResponse();

  const { searchParams } = new URL(request.url);
  const petIdsParam = searchParams.get('pet_ids');

  if (petIdsParam) {
    const petIds = petIdsParam
      .split(',')
      .map((s) => Number(s.trim()))
      .filter((n) => Number.isInteger(n) && n > 0);

    const matchedSession = await findLatestSessionForPets(user, petIds);
    const matchedLogs = matchedSession
      ? await getAssistantSessionLogs(matchedSession.sessionId, user)
      : [];

    return NextResponse.json({
      matchedSession,
      matchedLogs,
    });
  }

  const sessions = await listUserAssistantSessions(user);
  return NextResponse.json({ sessions });
}
