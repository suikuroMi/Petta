import { NextResponse } from 'next/server';
import { getDb } from '@/lib/db';
import { getSessionUser, unauthorizedResponse } from '@/lib/auth';
import { generateForwardChatSummary } from '@/lib/services/chat-forwarding';
import type { Appointment, Pet } from '@/types';

export async function POST(request: Request) {
  const user = await getSessionUser(request);
  if (!user) return unauthorizedResponse();

  try {
    const body = (await request.json()) as {
      pet_id?: number;
      messages?: Array<{ role?: string; content?: string }>;
    };

    const petId = Number(body.pet_id);
    if (!Number.isInteger(petId) || petId <= 0) {
      return NextResponse.json({ message: 'Please select a pet first' }, { status: 400 });
    }

    const db = await getDb();
    const pet = await db.get<Pet>(
      `SELECT * FROM pets WHERE pet_id = ? AND (? != 'owner' OR owner_id = ?)`,
      [petId, user.role, user.user_id]
    );
    if (!pet) {
      return NextResponse.json({ message: 'Pet not found' }, { status: 404 });
    }

    const rawMessages = Array.isArray(body.messages) ? body.messages : [];
    const userMessages = rawMessages
      .filter((m) => m?.role === 'user' && typeof m.content === 'string')
      .map((m) => m.content!.trim())
      .filter(Boolean);

    const summaryText = generateForwardChatSummary({
      petName: pet.name,
      petSpecies: pet.species,
      userMessages,
    });

    const upcomingAppointments = await db.all<Appointment>(
      `SELECT a.*, c.clinic_name
       FROM appointments a
       JOIN clinics c ON c.clinic_id = a.clinic_id
       WHERE a.pet_id = ?
         AND (? != 'owner' OR a.owner_id = ?)
         AND a.status IN ('Pending', 'Confirmed', 'Checked-In', 'In-Consultation')
       ORDER BY a.schedule_date ASC, a.time_slot ASC`,
      [petId, user.role, user.user_id]
    );

    return NextResponse.json({
      pet_id: pet.pet_id,
      pet_name: pet.name,
      summary_text: summaryText,
      upcoming_appointments: upcomingAppointments,
    });
  } catch (error) {
    console.error('Forward chat preview error:', error);
    return NextResponse.json({ message: 'Failed to generate chat summary' }, { status: 500 });
  }
}
