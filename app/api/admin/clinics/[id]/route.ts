import { NextResponse } from 'next/server';
import { getDb } from '@/lib/db';
import { forbiddenResponse, getSessionUser, unauthorizedResponse } from '@/lib/auth';
import { clinicUpdateSchema } from '@/lib/validations';

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const user = await getSessionUser(request);
  if (!user) return unauthorizedResponse();
  if (user.role !== 'admin') {
    return forbiddenResponse('Only system administrators can edit clinics');
  }

  const { id } = await context.params;
  const clinicId = Number(id);
  if (!Number.isInteger(clinicId) || clinicId <= 0) {
    return NextResponse.json({ message: 'Invalid clinic ID' }, { status: 400 });
  }

  try {
    const body = await request.json();
    const parsed = clinicUpdateSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { message: parsed.error.issues[0]?.message || 'Invalid clinic data' },
        { status: 400 }
      );
    }

    const db = await getDb();
    const existing = await db.get<{ clinic_id: number }>(
      'SELECT clinic_id FROM clinics WHERE clinic_id = ?',
      [clinicId]
    );
    if (!existing) {
      return NextResponse.json({ message: 'Clinic not found' }, { status: 404 });
    }

    await db.run(
      `UPDATE clinics
       SET clinic_name = ?, location = ?, address_detail = ?, contact_info = ?, services_offered = ?
       WHERE clinic_id = ?`,
      [
        parsed.data.clinic_name,
        parsed.data.location,
        parsed.data.address_detail || null,
        parsed.data.contact_info,
        parsed.data.services_offered,
        clinicId,
      ]
    );

    const updated = await db.get<Record<string, unknown>>(
      'SELECT * FROM clinics WHERE clinic_id = ?',
      [clinicId]
    );

    return NextResponse.json({
      ...updated,
      verified: Boolean(updated?.verified),
    });
  } catch (error) {
    console.error('Update clinic error:', error);
    return NextResponse.json({ message: 'Failed to update clinic' }, { status: 500 });
  }
}
