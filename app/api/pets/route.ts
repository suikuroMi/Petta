import { NextResponse } from 'next/server';
import { getDb } from '@/lib/db';
import { getSessionUser, unauthorizedResponse } from '@/lib/auth';
import { recordAuditLog } from '@/lib/services/audit-log';
import { getAssignedActiveClinicIds } from '@/lib/services/clinic-access';
import {
  IdentifierServiceError,
  syncLegacyMicrochipInputInTx,
} from '@/lib/services/pet-identifiers';
import { extractZodFieldErrors, petSchema } from '@/lib/validations';
import type { Pet } from '@/types';

export async function GET(request: Request) {
  const user = await getSessionUser(request);
  if (!user) return unauthorizedResponse();

  const { searchParams } = new URL(request.url);
  const q = (searchParams.get('q') || '').trim().toLowerCase();
  const lookup = (searchParams.get('lookup') || '').trim();
  const db = await getDb();

  let rows: Pet[];

  if (user.role === 'owner') {
    rows = await db.all<Pet>(
      `SELECT p.*, u.full_name as owner_name, u.phone_number as owner_phone
       FROM pets p
       JOIN users u ON u.user_id = p.owner_id
       WHERE p.owner_id = ?
       ORDER BY p.pet_id DESC`,
      [user.user_id]
    );
  } else if (user.role === 'admin') {
    rows = await db.all<Pet>(
      `SELECT p.*, u.full_name as owner_name, u.phone_number as owner_phone
       FROM pets p
       JOIN users u ON u.user_id = p.owner_id
       ORDER BY p.pet_id DESC`
    );
  } else {
    // Clinic personnel (`vet`, `staff`): require at least one active clinic assignment before lookup or roster queries.
    const clinicIds = await getAssignedActiveClinicIds(db, user);
    if (clinicIds.length === 0) {
      return NextResponse.json([]);
    }

    // Optional exact Pet ID or microchip lookup for walk-in intake at an assigned clinic.
    if (lookup) {
      const compactChip = lookup.replace(/[\s-]+/g, '').toLowerCase();
      const numericId = Number(lookup);
      const exactRows = await db.all<Pet>(
        `SELECT DISTINCT p.*, u.full_name as owner_name, u.phone_number as owner_phone
         FROM pets p
         JOIN users u ON u.user_id = p.owner_id
         LEFT JOIN pet_identifiers pi ON pi.pet_id = p.pet_id AND pi.status = 'active'
         WHERE p.pet_id = ?
            OR LOWER(REPLACE(REPLACE(COALESCE(p.microchip_id, ''), '-', ''), ' ', '')) = ?
            OR LOWER(COALESCE(pi.identifier_value, '')) = ?
         ORDER BY p.pet_id DESC`,
        [Number.isInteger(numericId) && numericId > 0 ? numericId : -1, compactChip, compactChip]
      );
      return NextResponse.json(exactRows);
    }

    const placeholders = clinicIds.map(() => '?').join(', ');
    rows = await db.all<Pet>(
      `SELECT DISTINCT p.*, u.full_name as owner_name, u.phone_number as owner_phone
       FROM pets p
       JOIN users u ON u.user_id = p.owner_id
       WHERE p.pet_id IN (
         SELECT pet_id FROM appointments WHERE clinic_id IN (${placeholders})
         UNION
         SELECT pet_id FROM medical_records WHERE clinic_id IN (${placeholders})
         UNION
         SELECT pet_id FROM pet_weight_records WHERE clinic_id IN (${placeholders})
       )
       ORDER BY p.pet_id DESC`,
      [...clinicIds, ...clinicIds, ...clinicIds]
    );
  }

  if (q) {
    rows = rows.filter(
      (p) =>
        String(p.pet_id).includes(q) ||
        String(p.name || '').toLowerCase().includes(q) ||
        String(p.breed || '').toLowerCase().includes(q) ||
        String(p.microchip_id || '').toLowerCase().includes(q) ||
        String(p.owner_name || '').toLowerCase().includes(q)
    );
  }

  return NextResponse.json(rows);
}

export async function POST(request: Request) {
  const user = await getSessionUser(request);
  if (!user) return unauthorizedResponse();

  try {
    const body = await request.json();
    const parsed = petSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        {
          message: parsed.error.issues[0]?.message || 'Invalid pet details',
          fieldErrors: extractZodFieldErrors(parsed.error),
        },
        { status: 400 }
      );
    }

    const db = await getDb();
    const ownerId =
      user.role === 'owner'
        ? user.user_id
        : Number(body.owner_id) > 0
        ? Number(body.owner_id)
        : user.user_id;

    const {
      name,
      species,
      breed,
      sex,
      date_of_birth,
      current_weight_kg,
      allergies,
      microchip_id,
    } = parsed.data;

    const createdPetId = await db.transaction(async (tx) => {
      const res = await tx.run(
        `INSERT INTO pets (
          owner_id, name, species, breed, sex, date_of_birth,
          current_weight_kg, allergies, microchip_id
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL)`,
        [
          ownerId,
          name,
          species,
          breed,
          sex,
          date_of_birth,
          current_weight_kg ?? null,
          allergies || null,
        ]
      );

      if (microchip_id && microchip_id.trim()) {
        await syncLegacyMicrochipInputInTx(tx, {
          petId: res.lastInsertRowid,
          rawMicrochipInput: microchip_id,
          actor: user,
        });
      }

      await recordAuditLog(tx, {
        recordType: 'pet',
        recordId: res.lastInsertRowid,
        action: 'pet_registered',
        newValue: {
          name,
          species,
          breed,
          sex,
          date_of_birth,
          current_weight_kg: current_weight_kg ?? null,
          allergies: allergies || null,
        },
        actor: user,
        clinicId: user.clinic_id ?? null,
        petId: res.lastInsertRowid,
      });

      return res.lastInsertRowid;
    });

    const created = await db.get<Pet>(
      `SELECT p.*, u.full_name as owner_name, u.phone_number as owner_phone
       FROM pets p
       JOIN users u ON u.user_id = p.owner_id
       WHERE p.pet_id = ?`,
      [createdPetId]
    );

    return NextResponse.json(created, { status: 201 });
  } catch (error) {
    if (error instanceof IdentifierServiceError) {
      return NextResponse.json({ message: error.message }, { status: error.status });
    }
    console.error('Create pet error:', error);
    return NextResponse.json({ message: 'Failed to register pet' }, { status: 500 });
  }
}
