import { NextResponse } from 'next/server';
import { getDb } from '@/lib/db';
import { forbiddenResponse, getSessionUser, unauthorizedResponse } from '@/lib/auth';
import { hashPassword } from '@/lib/password';
import { adminCreatePersonnelSchema } from '@/lib/validations';
import type { User } from '@/types';

export async function GET(request: Request) {
  const user = await getSessionUser(request);
  if (!user) return unauthorizedResponse();
  if (user.role !== 'admin') {
    return forbiddenResponse('Only system administrators can manage clinic personnel');
  }

  const { searchParams } = new URL(request.url);
  const clinicIdParam = searchParams.get('clinic_id');

  const db = await getDb();
  let sql = `
    SELECT
      u.user_id, u.full_name, u.email, u.phone_number, u.role,
      u.clinic_id, c.clinic_name, u.license_number, u.specialization, u.created_at
    FROM users u
    LEFT JOIN clinics c ON c.clinic_id = u.clinic_id
    WHERE u.role IN ('vet', 'staff')
  `;
  const params: Array<string | number> = [];

  if (clinicIdParam && Number.isInteger(Number(clinicIdParam))) {
    sql += ` AND u.clinic_id = ?`;
    params.push(Number(clinicIdParam));
  }

  sql += ` ORDER BY u.role ASC, u.full_name ASC`;

  const rows = await db.all<User>(sql, params);
  return NextResponse.json(rows);
}

export async function POST(request: Request) {
  const user = await getSessionUser(request);
  if (!user) return unauthorizedResponse();
  if (user.role !== 'admin') {
    return forbiddenResponse('Only system administrators can create clinic personnel');
  }

  try {
    const body = await request.json();
    const parsed = adminCreatePersonnelSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { message: parsed.error.issues[0]?.message || 'Invalid personnel details' },
        { status: 400 }
      );
    }

    const db = await getDb();

    const clinic = await db.get<{ clinic_id: number }>(
      'SELECT clinic_id FROM clinics WHERE clinic_id = ?',
      [parsed.data.clinic_id]
    );
    if (!clinic) {
      return NextResponse.json({ message: 'Target clinic not found' }, { status: 404 });
    }

    const normalizedEmail = parsed.data.email.toLowerCase();
    const existing = await db.get<{ user_id: number }>(
      'SELECT user_id FROM users WHERE LOWER(email) = ?',
      [normalizedEmail]
    );
    if (existing) {
      return NextResponse.json(
        { message: 'An account with this email already exists' },
        { status: 409 }
      );
    }

    const passwordHash = hashPassword(parsed.data.password);
    const res = await db.run(
      `INSERT INTO users (
         full_name, email, password_hash, phone_number, role,
         clinic_id, license_number, specialization
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        parsed.data.full_name,
        normalizedEmail,
        passwordHash,
        parsed.data.phone_number || null,
        parsed.data.role,
        parsed.data.clinic_id,
        parsed.data.role === 'vet' ? parsed.data.license_number || null : null,
        parsed.data.role === 'vet' ? parsed.data.specialization || null : null,
      ]
    );

    const created = await db.get<User>(
      `SELECT
         u.user_id, u.full_name, u.email, u.phone_number, u.role,
         u.clinic_id, c.clinic_name, u.license_number, u.specialization, u.created_at
       FROM users u
       LEFT JOIN clinics c ON c.clinic_id = u.clinic_id
       WHERE u.user_id = ?`,
      [res.lastInsertRowid]
    );

    return NextResponse.json(created, { status: 201 });
  } catch (error) {
    console.error('Admin create personnel error:', error);
    return NextResponse.json({ message: 'Failed to create clinic personnel' }, { status: 500 });
  }
}
