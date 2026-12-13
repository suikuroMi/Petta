import { NextResponse } from 'next/server';
import { getSessionUser, unauthorizedResponse } from '@/lib/auth';
import {
  createPetWeightRecord,
  listPetWeightRecords,
  WeightRecordError,
} from '@/lib/services/weight-records';
import { extractZodFieldErrors, weightRecordCreateSchema } from '@/lib/validations';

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

  try {
    const result = await listPetWeightRecords(petId, user);
    return NextResponse.json(result);
  } catch (error) {
    if (error instanceof WeightRecordError) {
      return NextResponse.json({ message: error.message }, { status: error.status });
    }
    console.error('List weight records error:', error);
    return NextResponse.json({ message: 'Failed to load weight records' }, { status: 500 });
  }
}

export async function POST(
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

  try {
    const body = await request.json();
    const parsed = weightRecordCreateSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          message: parsed.error.issues[0]?.message || 'Invalid weight measurement',
          fieldErrors: extractZodFieldErrors(parsed.error),
        },
        { status: 400 }
      );
    }

    const created = await createPetWeightRecord(
      {
        petId,
        weight_kg: parsed.data.weight_kg,
        measured_at: parsed.data.measured_at,
        clinic_id: parsed.data.clinic_id ?? null,
        notes: parsed.data.notes,
      },
      user
    );

    return NextResponse.json(created, { status: 201 });
  } catch (error) {
    if (error instanceof WeightRecordError) {
      return NextResponse.json({ message: error.message }, { status: error.status });
    }
    console.error('Create weight record error:', error);
    return NextResponse.json({ message: 'Failed to record weight measurement' }, { status: 500 });
  }
}
