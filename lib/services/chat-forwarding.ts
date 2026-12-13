import { getDb, type DbClient } from '@/lib/db';
import { synthesizeClinicalComplaint } from '@/lib/services/assistant-booking';
import { getAssignedActiveClinicIds } from '@/lib/services/clinic-access';
import type { SharedChatSummary, User } from '@/types';

let ensuredTable = false;

export async function ensureSharedChatSummariesTable(dbOverride?: DbClient): Promise<void> {
  if (ensuredTable && !dbOverride) return;
  const db = dbOverride ?? (await getDb());

  if (db.engine === 'postgres') {
    await db.run(`
      CREATE TABLE IF NOT EXISTS shared_chat_summaries (
        summary_id SERIAL PRIMARY KEY,
        session_id TEXT,
        owner_id INTEGER NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
        pet_id INTEGER NOT NULL REFERENCES pets(pet_id) ON DELETE CASCADE,
        clinic_id INTEGER REFERENCES clinics(clinic_id) ON DELETE SET NULL,
        appt_id INTEGER REFERENCES appointments(appt_id) ON DELETE SET NULL,
        summary_text TEXT NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
      )
    `);
  } else {
    await db.run(`
      CREATE TABLE IF NOT EXISTS shared_chat_summaries (
        summary_id INTEGER PRIMARY KEY AUTOINCREMENT,
        session_id TEXT,
        owner_id INTEGER NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
        pet_id INTEGER NOT NULL REFERENCES pets(pet_id) ON DELETE CASCADE,
        clinic_id INTEGER REFERENCES clinics(clinic_id) ON DELETE SET NULL,
        appt_id INTEGER REFERENCES appointments(appt_id) ON DELETE SET NULL,
        summary_text TEXT NOT NULL,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      )
    `);
  }

  if (!dbOverride) {
    ensuredTable = true;
  }
}

export function generateForwardChatSummary(params: {
  petName: string;
  petSpecies?: string;
  userMessages: string[];
}): string {
  const cleaned = params.userMessages.map((m) => m.trim()).filter(Boolean);
  if (cleaned.length === 0) {
    return `Owner consultation summary for ${params.petName}: General wellness inquiry.`;
  }

  const synthesized = synthesizeClinicalComplaint({
    userMessages: cleaned,
    serviceType: 'General Clinical Checkup',
    urgent: false,
  });

  if (synthesized.symptomsDetected) {
    const cleanText = synthesized.chiefComplaint
      .replace(/\s*Triaged via AI Care Assistant[^.]*\.?/i, '')
      .trim();
    return `Patient: ${params.petName}${params.petSpecies ? ` (${params.petSpecies})` : ''}. ${cleanText} Shared by owner from private AI Care Assistant chat.`;
  }

  const latestTopic = cleaned[cleaned.length - 1].slice(0, 220);
  return `Patient: ${params.petName}${params.petSpecies ? ` (${params.petSpecies})` : ''}. Owner shared care inquiry: "${latestTopic}"`;
}

export async function createSharedChatSummary(params: {
  owner: User;
  petId: number;
  clinicId?: number | null;
  apptId?: number | null;
  sessionId?: string | null;
  summaryText: string;
}): Promise<SharedChatSummary> {
  const db = await getDb();
  await ensureSharedChatSummariesTable(db);

  const pet = await db.get<{ pet_id: number; owner_id: number; name: string }>(
    'SELECT pet_id, owner_id, name FROM pets WHERE pet_id = ?',
    [params.petId]
  );
  if (!pet) {
    throw new Error('Pet not found');
  }
  if (params.owner.role === 'owner' && Number(pet.owner_id) !== params.owner.user_id) {
    throw new Error('You can only share chat summaries for your own pets');
  }

  let resolvedClinicId = params.clinicId ?? null;
  if (params.apptId) {
    const appt = await db.get<{
      appt_id: number;
      owner_id: number;
      pet_id: number;
      clinic_id: number;
      chief_complaint: string | null;
    }>('SELECT appt_id, owner_id, pet_id, clinic_id, chief_complaint FROM appointments WHERE appt_id = ?', [
      params.apptId,
    ]);

    if (!appt || Number(appt.pet_id) !== params.petId) {
      throw new Error('Linked appointment not found for this pet');
    }
    if (params.owner.role === 'owner' && Number(appt.owner_id) !== params.owner.user_id) {
      throw new Error('You can only attach summaries to your own appointments');
    }
    resolvedClinicId = resolvedClinicId ?? Number(appt.clinic_id);

    const updatedComplaint = appt.chief_complaint
      ? `${appt.chief_complaint}\n\n[Forwarded Chat Summary]: ${params.summaryText}`
      : `[Forwarded Chat Summary]: ${params.summaryText}`;

    await db.run(
      'UPDATE appointments SET chief_complaint = ?, updated_at = CURRENT_TIMESTAMP WHERE appt_id = ?',
      [updatedComplaint, params.apptId]
    );
  }

  const res = await db.run(
    `INSERT INTO shared_chat_summaries (
       session_id, owner_id, pet_id, clinic_id, appt_id, summary_text
     ) VALUES (?, ?, ?, ?, ?, ?)`,
    [
      params.sessionId || null,
      params.owner.user_id,
      params.petId,
      resolvedClinicId,
      params.apptId || null,
      params.summaryText.trim(),
    ]
  );

  const created = await db.get<SharedChatSummary>(
    `SELECT
       s.*, p.name as pet_name, p.species as pet_species,
       o.full_name as owner_name, c.clinic_name
     FROM shared_chat_summaries s
     JOIN pets p ON p.pet_id = s.pet_id
     JOIN users o ON o.user_id = s.owner_id
     LEFT JOIN clinics c ON c.clinic_id = s.clinic_id
     WHERE s.summary_id = ?`,
    [res.lastInsertRowid]
  );

  if (!created) {
    throw new Error('Failed to load shared chat summary');
  }

  return created;
}

export async function listSharedSummariesForClinic(params: {
  actor: User;
  petId?: number | null;
}): Promise<SharedChatSummary[]> {
  const db = await getDb();
  await ensureSharedChatSummariesTable(db);

  if (params.actor.role === 'owner') {
    const sqlParams: Array<string | number> = [params.actor.user_id];
    let sql = `
      SELECT
        s.*, p.name as pet_name, p.species as pet_species,
        o.full_name as owner_name, c.clinic_name
      FROM shared_chat_summaries s
      JOIN pets p ON p.pet_id = s.pet_id
      JOIN users o ON o.user_id = s.owner_id
      LEFT JOIN clinics c ON c.clinic_id = s.clinic_id
      WHERE s.owner_id = ?
    `;
    if (params.petId) {
      sql += ` AND s.pet_id = ?`;
      sqlParams.push(params.petId);
    }
    sql += ` ORDER BY s.created_at DESC, s.summary_id DESC LIMIT 50`;
    return db.all<SharedChatSummary>(sql, sqlParams);
  }

  let sql = `
    SELECT
      s.*, p.name as pet_name, p.species as pet_species,
      o.full_name as owner_name, c.clinic_name
    FROM shared_chat_summaries s
    JOIN pets p ON p.pet_id = s.pet_id
    JOIN users o ON o.user_id = s.owner_id
    LEFT JOIN clinics c ON c.clinic_id = s.clinic_id
    WHERE 1=1
  `;
  const sqlParams: Array<string | number> = [];

  if (params.actor.role !== 'admin') {
    const clinicIds = await getAssignedActiveClinicIds(db, params.actor);
    if (clinicIds.length === 0) {
      return [];
    }
    const placeholders = clinicIds.map(() => '?').join(', ');
    sql += `
      AND (
        s.clinic_id IN (${placeholders})
        OR (s.clinic_id IS NULL AND s.pet_id IN (
          SELECT pet_id FROM appointments WHERE clinic_id IN (${placeholders})
          UNION
          SELECT pet_id FROM medical_records WHERE clinic_id IN (${placeholders})
          UNION
          SELECT pet_id FROM pet_weight_records WHERE clinic_id IN (${placeholders})
        ))
      )
    `;
    sqlParams.push(...clinicIds, ...clinicIds, ...clinicIds, ...clinicIds);
  }

  if (params.petId) {
    sql += ` AND s.pet_id = ?`;
    sqlParams.push(params.petId);
  }

  sql += ` ORDER BY s.created_at DESC, s.summary_id DESC LIMIT 50`;

  return db.all<SharedChatSummary>(sql, sqlParams);
}
