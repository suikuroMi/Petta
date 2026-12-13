import { NextResponse } from 'next/server';
import { getDb } from '@/lib/db';
import { getSessionUser, unauthorizedResponse } from '@/lib/auth';

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const user = await getSessionUser(request);
  if (!user) return unauthorizedResponse();

  const { id } = await context.params;
  const clinicId = Number(id);
  if (!Number.isInteger(clinicId) || clinicId <= 0) {
    return NextResponse.json({ message: 'Invalid clinic ID' }, { status: 400 });
  }

  const db = await getDb();
  const rows = await db.all<{
    user_id: number;
    full_name: string;
    license_number: string | null;
    specialization: string | null;
    is_primary: number;
  }>(
    `SELECT DISTINCT
       u.user_id, u.full_name, u.license_number, u.specialization,
       COALESCE(vca.is_primary, 0) as is_primary
     FROM users u
     JOIN veterinarian_clinic_assignments vca
       ON vca.vet_id = u.user_id AND vca.clinic_id = ? AND vca.is_active = 1
     JOIN clinics c ON c.clinic_id = vca.clinic_id AND c.is_active = 1
     WHERE u.role = 'vet' AND u.is_active = 1
     ORDER BY is_primary DESC, u.full_name ASC`,
    [clinicId]
  );

  return NextResponse.json(
    rows.map((r) => ({
      user_id: Number(r.user_id),
      full_name: r.full_name,
      license_number: r.license_number,
      specialization: r.specialization,
      is_primary: Boolean(r.is_primary),
    }))
  );
}
