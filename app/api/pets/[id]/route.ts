import { NextResponse } from 'next/server';
import { getDb } from '@/lib/db';
import { forbiddenResponse, getSessionUser, unauthorizedResponse } from '@/lib/auth';
import { recordAuditLog } from '@/lib/services/audit-log';
import { userCanAccessPet } from '@/lib/services/clinic-access';
import {
  IdentifierServiceError,
  syncLegacyMicrochipInputInTx,
} from '@/lib/services/pet-identifiers';
import { extractZodFieldErrors, petSchema } from '@/lib/validations';
import type { Pet } from '@/types';

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const user = await getSessionUser(request);
  if (!user) return unauthorizedResponse();

  const { id } = await context.params;
  const petId = Number(id);
  if (!Number.isInteger(petId) || petId <= 0) {
    return NextResponse.json({ message: 'Invalid pet ID' }, { status: 400 });
  }

  const db = await getDb();
  const pet = await db.get<Pet>(
    `SELECT p.*, u.full_name as owner_name, u.phone_number as owner_phone
     FROM pets p
     JOIN users u ON u.user_id = p.owner_id
     WHERE p.pet_id = ?`,
    [petId]
  );

  if (!pet) {
    return NextResponse.json({ message: 'Pet not found' }, { status: 404 });
  }

  if (user.role === 'owner' && pet.owner_id !== user.user_id) {
    return forbiddenResponse('You can only access your own pet profiles');
  }

  if (user.role === 'vet' || user.role === 'staff') {
    const canAccess = await userCanAccessPet(db, user, petId);
    if (!canAccess) {
      return forbiddenResponse('You can only view patients belonging to your assigned clinic(s)');
    }
  }

  return NextResponse.json(pet);
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const user = await getSessionUser(request);
  if (!user) return unauthorizedResponse();

  const { id } = await context.params;
  const petId = Number(id);
  if (!Number.isInteger(petId) || petId <= 0) {
    return NextResponse.json({ message: 'Invalid pet ID' }, { status: 400 });
  }

  const db = await getDb();

  const existing = await db.get<Pet>(
    'SELECT * FROM pets WHERE pet_id = ?',
    [petId]
  );

  if (!existing) {
    return NextResponse.json({ message: 'Pet not found' }, { status: 404 });
  }

  if (user.role === 'owner' && existing.owner_id !== user.user_id) {
    return forbiddenResponse('You can only edit your own pet profiles');
  }

  if (user.role === 'vet' || user.role === 'staff') {
    const canAccess = await userCanAccessPet(db, user, petId);
    if (!canAccess) {
      return forbiddenResponse('You can only edit patients belonging to your assigned clinic(s)');
    }
  }

  try {
    const body = await request.json();
    const parsed = petSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          message: parsed.error.issues[0]?.message || 'Invalid pet data',
          fieldErrors: extractZodFieldErrors(parsed.error),
        },
        { status: 400 }
      );
    }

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

    const existingWeightHistory = await db.get<{ weight_record_id: number }>(
      'SELECT weight_record_id FROM pet_weight_records WHERE pet_id = ? LIMIT 1',
      [petId]
    );

    const nextWeightKg = existingWeightHistory
      ? existing.current_weight_kg ?? null
      : current_weight_kg ?? existing.current_weight_kg ?? null;

    await db.transaction(async (tx) => {
      await tx.run(
        `UPDATE pets
         SET name = ?, species = ?, breed = ?, sex = ?, date_of_birth = ?,
             current_weight_kg = ?, allergies = ?
         WHERE pet_id = ?`,
        [
          name,
          species,
          breed,
          sex,
          date_of_birth,
          nextWeightKg,
          allergies || null,
          petId,
        ]
      );

      await syncLegacyMicrochipInputInTx(tx, {
        petId,
        rawMicrochipInput: microchip_id,
        actor: user,
      });

      await recordAuditLog(tx, {
        recordType: 'pet',
        recordId: petId,
        action: 'pet_updated',
        previousValue: {
          name: existing.name,
          species: existing.species,
          breed: existing.breed,
          sex: existing.sex,
          date_of_birth: existing.date_of_birth,
          current_weight_kg: existing.current_weight_kg ?? null,
          allergies: existing.allergies ?? null,
        },
        newValue: {
          name,
          species,
          breed,
          sex,
          date_of_birth,
          current_weight_kg: nextWeightKg,
          allergies: allergies || null,
        },
        actor: user,
        clinicId: user.clinic_id ?? null,
        petId,
      });
    });

    const updated = await db.get<Pet>(
      `SELECT p.*, u.full_name as owner_name, u.phone_number as owner_phone
       FROM pets p
       JOIN users u ON u.user_id = p.owner_id
       WHERE p.pet_id = ?`,
      [petId]
    );

    return NextResponse.json(updated);
  } catch (error) {
    if (error instanceof IdentifierServiceError) {
      return NextResponse.json({ message: error.message }, { status: error.status });
    }
    console.error('Update pet error:', error);
    return NextResponse.json({ message: 'Failed to update pet profile' }, { status: 500 });
  }
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const user = await getSessionUser(request);
  if (!user) return unauthorizedResponse();

  const { id } = await context.params;
  const petId = Number(id);
  const db = await getDb();

  const existing = await db.get<Pet>(
    'SELECT * FROM pets WHERE pet_id = ?',
    [petId]
  );

  if (!existing) {
    return NextResponse.json({ message: 'Pet not found' }, { status: 404 });
  }

  if (user.role === 'owner' && existing.owner_id !== user.user_id) {
    return forbiddenResponse('You can only delete your own pet profiles');
  }

  if (user.role === 'vet' || user.role === 'staff') {
    const canAccess = await userCanAccessPet(db, user, petId);
    if (!canAccess) {
      return forbiddenResponse('You do not have permission to delete this pet');
    }
  }

  const recordCount = await db.get<{ c: number | string }>(
    'SELECT COUNT(*) as c FROM medical_records WHERE pet_id = ?',
    [petId]
  );

  if (Number(recordCount?.c ?? 0) > 0) {
    return NextResponse.json(
      {
        message:
          'Cannot delete a pet with verified medical or vaccination records. Clinical ledgers are retained for audit integrity.',
      },
      { status: 409 }
    );
  }

  await db.transaction(async (tx) => {
    await recordAuditLog(tx, {
      recordType: 'pet',
      recordId: petId,
      action: 'pet_deleted',
      previousValue: { name: existing.name, species: existing.species, breed: existing.breed },
      actor: user,
      clinicId: user.clinic_id ?? null,
      petId: null,
    });
    await tx.run('DELETE FROM pets WHERE pet_id = ?', [petId]);
  });

  return NextResponse.json({ success: true });
}
