import { NextResponse } from 'next/server';
import { getDb } from '@/lib/db';

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const includeUnverified = searchParams.get('all') === 'true';
  const db = await getDb();

  const rows = await db.all<Record<string, unknown>>(
    includeUnverified
      ? `SELECT * FROM clinics WHERE is_active = 1 ORDER BY verified DESC, clinic_name ASC`
      : `SELECT * FROM clinics WHERE verified = 1 AND is_active = 1 ORDER BY clinic_name ASC`
  );

  const clinics = rows.map((c) => ({
    ...c,
    verified: Boolean(c.verified),
    is_active: c.is_active !== 0,
  }));

  return NextResponse.json(clinics);
}
