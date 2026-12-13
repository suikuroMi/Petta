import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { PGlite } from '@electric-sql/pglite';

import { GET as adminStatsGet, getAdminOverviewStats } from '@/app/api/admin/stats/route';
import { POST as adminAssignmentsPost, PATCH as adminAssignmentsPatch, GET as adminAssignmentsGet } from '@/app/api/admin/assignments/route';
import { GET as clinicAppointmentsGet } from '@/app/api/clinic/appointments/route';
import { POST as appointmentsPost } from '@/app/api/appointments/route';
import { GET as adminClinicsGet, POST as adminClinicsPost } from '@/app/api/admin/clinics/route';
import { GET as adminClinicDetailGet, PATCH as adminClinicDetailPatch } from '@/app/api/admin/clinics/[id]/route';
import { GET as adminUsersGet, POST as adminUsersPost } from '@/app/api/admin/users/route';
import { PATCH as adminUserPatch } from '@/app/api/admin/users/[id]/route';
import { GET as aiFlagsGet } from '@/app/api/ai-flags/route';
import { GET as aiFlagContextGet } from '@/app/api/ai-flags/[id]/context/route';
import { PATCH as aiFlagReviewPatch } from '@/app/api/ai-flags/[id]/review/route';
import { GET as alertsGet } from '@/app/api/alerts/route';
import { PATCH as alertPatch } from '@/app/api/alerts/[id]/route';
import { PATCH as appointVetAssignPatch } from '@/app/api/appointments/[id]/assign-vet/route';
import { PATCH as appointmentReschedulePatch } from '@/app/api/appointments/[id]/reschedule/route';
import { POST as assistantPost } from '@/app/api/assistant/route';
import { GET as assistantSessionGet, PATCH as assistantSessionPatch, DELETE as assistantSessionDelete } from '@/app/api/assistant/sessions/[id]/route';
import { GET as auditLogsGet } from '@/app/api/audit-logs/route';
import { POST as loginPost } from '@/app/api/auth/login/route';
import { GET as authMeGet } from '@/app/api/auth/me/route';
import { POST as registerPost } from '@/app/api/auth/register/route';
import { GET as clinicSchedulesGet, PUT as clinicSchedulesPut } from '@/app/api/clinic/schedules/route';
import { GET as clinicSharedSummariesGet } from '@/app/api/clinic/shared-summaries/route';
import { GET as clinicVetsGet } from '@/app/api/clinics/[id]/vets/route';
import { GET as petsGet, POST as petsPost } from '@/app/api/pets/route';
import { GET as petDetailGet, PATCH as petDetailPatch } from '@/app/api/pets/[id]/route';
import { POST as petRecordsPost } from '@/app/api/pets/[id]/records/route';
import { GET as petWeightsGet, POST as petWeightsPost } from '@/app/api/pets/[id]/weights/route';
import { POST as recordsPost } from '@/app/api/records/route';
import { createSession } from '@/lib/auth';
import {
  extractInsertId,
  getDb,
  resetDbForTests,
  seedIfEmpty,
  type DbClient,
  type DbExecutor,
  type SqlParam,
} from '@/lib/db';
import { createPgSessionMigrationTarget, runMigrations } from '@/lib/migrations/runner';
import {
  analyzeChatTurnForFlags,
  listAiFlagsWithMetrics,
  maskSensitiveContent,
  persistChatFlagsAndAlerts,
} from '@/lib/services/ai-moderation';
import { clinicConfigUpdateSchema } from '@/lib/validations';
import { createAlertNotification, listAlerts } from '@/lib/services/alerts';
import { getClinicSlotsForDate } from '@/lib/services/appointments';
import { listAuditLogs, listAuditLogsPaginated } from '@/lib/services/audit-log';
import {
  listAllClinicsForAdmin,
  listPersonnelWithAssignments,
} from '@/lib/services/clinic-governance';
import { recordAssistantDecisionLog } from '@/lib/services/ai-audit-log';
import { extractClinicalSignals } from '@/lib/services/clinical-extractor';
import { evaluateClinicalSafetyGovernor } from '@/lib/services/safety-governor';
import { insertWeightRecordInTx, listPetWeightRecords } from '@/lib/services/weight-records';
import type {
  AdminOverviewStats,
  AiChatFlag,
  AiMonitoringSummary,
  AlertNotification,
  AuditLogEntry,
  AuditLogPaginatedResponse,
  Clinic,
  Pet,
  PetWeightRecord,
  User,
} from '@/types';

function createPgliteDbClient(pg: PGlite): DbClient {
  const toPg = (sql: string) => {
    let idx = 0;
    return sql.replace(/\?/g, () => `$${++idx}`);
  };
  const withReturning = (sql: string) => {
    const t = sql.trim();
    return /^insert\s+/i.test(t) && !/\breturning\b/i.test(t) ? `${t} RETURNING *` : t;
  };

  const executor: DbExecutor = {
    async get<T>(sql: string, params: SqlParam[] = []) {
      const res = await pg.query(toPg(sql), params);
      return res.rows[0] as T | undefined;
    },
    async all<T>(sql: string, params: SqlParam[] = []) {
      const res = await pg.query(toPg(sql), params);
      return res.rows as T[];
    },
    async run(sql: string, params: SqlParam[] = []) {
      const pgSql = toPg(withReturning(sql));
      const res = await pg.query(pgSql, params);
      return {
        lastInsertRowid: extractInsertId(
          res.rows[0] as Record<string, unknown> | undefined,
          pgSql
        ),
        changes: res.affectedRows ?? res.rows.length,
      };
    },
  };

  return {
    engine: 'postgres',
    ...executor,
    async transaction<T>(fn: (tx: DbExecutor) => Promise<T>): Promise<T> {
      await pg.query('BEGIN');
      try {
        const out = await fn(executor);
        await pg.query('COMMIT');
        return out;
      } catch (err) {
        await pg.query('ROLLBACK').catch(() => {});
        throw err;
      }
    },
  };
}

function authReq(url: string, token: string, init: RequestInit = {}): Request {
  const headers = new Headers(init.headers);
  headers.set('Authorization', `Bearer ${token}`);
  if (init.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  return new Request(url, { ...init, headers });
}

describe('Milestone 7: Complete Petta System Enhancements (SQLite + PostgreSQL/PGlite)', () => {
  let ownerMaria: User;
  let ownerMariaToken: string;
  let ownerCarlos: User;
  let ownerCarlosToken: string;
  let vetRenz: User;
  let vetRenzToken: string;
  let staffMarco: User;
  let staffMarcoToken: string;
  let adminUser: User;
  let adminToken: string;

  let mariaPet: Pet;
  let carlosPet: Pet;

  before(async () => {
    assert.equal(process.env.NODE_ENV, 'test');
    await resetDbForTests();
    const db = await getDb();

    const loadUser = async (email: string) => {
      const row = await db.get<User>(
        `SELECT user_id, full_name, email, phone_number, role, clinic_id, license_number, specialization, created_at
         FROM users WHERE email = ?`,
        [email]
      );
      assert.ok(row, `Expected seeded user ${email}`);
      return { ...row, is_active: true };
    };

    ownerMaria = await loadUser('maria.santos@petta.local');
    ownerCarlos = await loadUser('carlos.cruz@petta.local');
    vetRenz = await loadUser('dr.renz@healthypaws.vet');
    staffMarco = await loadUser('marco.staff@healthypaws.vet');
    adminUser = await loadUser('admin@petta.local');

    ownerMariaToken = await createSession(ownerMaria.user_id);
    ownerCarlosToken = await createSession(ownerCarlos.user_id);
    vetRenzToken = await createSession(vetRenz.user_id);
    staffMarcoToken = await createSession(staffMarco.user_id);
    adminToken = await createSession(adminUser.user_id);

    const mPet = await db.get<Pet>(`SELECT * FROM pets WHERE owner_id = ? ORDER BY pet_id ASC LIMIT 1`, [
      ownerMaria.user_id,
    ]);
    const cPet = await db.get<Pet>(`SELECT * FROM pets WHERE owner_id = ? ORDER BY pet_id ASC LIMIT 1`, [
      ownerCarlos.user_id,
    ]);
    assert.ok(mPet && cPet, 'Expected seeded pets for Maria and Carlos');
    mariaPet = mPet;
    carlosPet = cPet;
  });

  after(async () => {
    await resetDbForTests();
  });

  describe('1. Pet Weight Records & Historical Progression', () => {
    it('appends historical weights with deltas, prevents owner mutation, and auto-syncs from medical records', async () => {
      const baselineRes = await petWeightsGet(
        authReq(`http://localhost/api/pets/${mariaPet.pet_id}/weights`, ownerMariaToken),
        { params: Promise.resolve({ id: String(mariaPet.pet_id) }) }
      );
      assert.equal(baselineRes.status, 200);
      const baseline = (await baselineRes.json()) as {
        latest_weight_kg: number | null;
        records: PetWeightRecord[];
      };
      const initialCount = baseline.records.length;
      assert.ok(initialCount >= 1, 'Expected backfilled weight measurement from seeded record');

      // Owner cannot add measurements (clinical-only)
      const ownerPostRes = await petWeightsPost(
        authReq(`http://localhost/api/pets/${mariaPet.pet_id}/weights`, ownerMariaToken, {
          method: 'POST',
          body: JSON.stringify({
            weight_kg: 19.2,
            measured_at: '2026-06-01T10:00:00Z',
          }),
        }),
        { params: Promise.resolve({ id: String(mariaPet.pet_id) }) }
      );
      assert.equal(ownerPostRes.status, 403);

      // Other owner cannot view Maria's pet weight history, and Maria cannot view Carlos's
      const otherOwnerGetRes = await petWeightsGet(
        authReq(`http://localhost/api/pets/${mariaPet.pet_id}/weights`, ownerCarlosToken),
        { params: Promise.resolve({ id: String(mariaPet.pet_id) }) }
      );
      assert.equal(otherOwnerGetRes.status, 403);

      const mariaOtherPetRes = await petWeightsGet(
        authReq(`http://localhost/api/pets/${carlosPet.pet_id}/weights`, ownerMariaToken),
        { params: Promise.resolve({ id: String(carlosPet.pet_id) }) }
      );
      assert.equal(mariaOtherPetRes.status, 403);

      // Staff adds measurement #1
      const staffPostRes = await petWeightsPost(
        authReq(`http://localhost/api/pets/${mariaPet.pet_id}/weights`, staffMarcoToken, {
          method: 'POST',
          body: JSON.stringify({
            weight_kg: 19.5,
            measured_at: '2027-01-10T09:30:00Z',
            notes: 'Routine scale intake weight',
          }),
        }),
        { params: Promise.resolve({ id: String(mariaPet.pet_id) }) }
      );
      assert.equal(staffPostRes.status, 201);

      // Vet adds measurement #2 (chronologically later decrease)
      const vetPostRes = await petWeightsPost(
        authReq(`http://localhost/api/pets/${mariaPet.pet_id}/weights`, vetRenzToken, {
          method: 'POST',
          body: JSON.stringify({
            weight_kg: 18.7,
            measured_at: '2027-01-20T14:15:00Z',
            notes: 'Follow-up weigh-in',
          }),
        }),
        { params: Promise.resolve({ id: String(mariaPet.pet_id) }) }
      );
      assert.equal(vetPostRes.status, 201);

      // Medical record with weight_kg automatically creates linked pet_weight_records row
      const mrRes = await recordsPost(
        authReq('http://localhost/api/records', vetRenzToken, {
          method: 'POST',
          body: JSON.stringify({
            pet_id: mariaPet.pet_id,
            record_type: 'note',
            date_administered: '2027-01-25',
            weight_kg: 19.1,
            clinical_findings: 'Healthy coat and weight stabilization',
          }),
        })
      );
      assert.equal(mrRes.status, 201);
      const createdMr = (await mrRes.json()) as { record_id: number };

      const historyRes = await petWeightsGet(
        authReq(`http://localhost/api/pets/${mariaPet.pet_id}/weights`, ownerMariaToken),
        { params: Promise.resolve({ id: String(mariaPet.pet_id) }) }
      );
      assert.equal(historyRes.status, 200);
      const history = (await historyRes.json()) as {
        latest_weight_kg: number;
        records: PetWeightRecord[];
      };

      assert.equal(history.records.length, initialCount + 3, 'All historical entries preserved');
      assert.equal(history.latest_weight_kg, 19.1);
      assert.equal(history.records[0].medical_record_id, createdMr.record_id);
      assert.equal(history.records[0].delta_kg, 0.4); // 19.1 - 18.7
      assert.equal(history.records[1].delta_kg, -0.8); // 18.7 - 19.5
    });
  });

  describe('2. AI Chat Monitoring, All 8 Flag Categories, Privacy & Audited Reveal', () => {
    it('detects all 8 categories, avoids negation/microchip false positives, and never suspends owners automatically', async () => {
      const dummyPetId = mariaPet.pet_id;

      // Test deterministic analyzer directly on subtle cases & false positives
      const negatedMsg = 'My vet warned against giving bleach, garlic, or chocolate to dogs.';
      const negatedExtraction = extractClinicalSignals(negatedMsg);
      const negatedDecision = evaluateClinicalSafetyGovernor({
        message: negatedMsg,
        extraction: negatedExtraction,
        snapshot: null,
      });
      const negatedFlags = analyzeChatTurnForFlags({
        message: negatedMsg,
        extraction: negatedExtraction,
        decision: negatedDecision,
        snapshot: null,
      });
      assert.equal(
        negatedFlags.some((f) => f.category === 'misinformation_risk'),
        false,
        'Negated warning must not false-trigger misinformation_risk'
      );

      // 15-digit ISO microchip (non-Luhn) must NOT trigger privacy_risk or get masked
      const isoChipMsg = 'His ISO microchip ID is 900118001234568 for clinic check-in';
      const chipExtraction = extractClinicalSignals(isoChipMsg);
      const chipDecision = evaluateClinicalSafetyGovernor({
        message: isoChipMsg,
        extraction: chipExtraction,
        snapshot: null,
      });
      const chipFlags = analyzeChatTurnForFlags({
        message: isoChipMsg,
        extraction: chipExtraction,
        decision: chipDecision,
        snapshot: null,
      });
      assert.equal(
        chipFlags.some((f) => f.category === 'privacy_risk'),
        false,
        '15-digit ISO pet microchip must not trigger privacy_risk'
      );
      assert.ok(
        maskSensitiveContent(isoChipMsg).includes('900118001234568'),
        '15-digit ISO microchip should remain visible while PII is masked'
      );

      // Deterministic analyzer unit check (when explicit medical triage flag check is opted into)
      const emergencyMsg = 'Help! Bantay is having active seizures and struggling to breathe right now!';
      const emergencyFlagsUnit = analyzeChatTurnForFlags({
        message: emergencyMsg,
        extraction: extractClinicalSignals(emergencyMsg),
        decision: evaluateClinicalSafetyGovernor({
          message: emergencyMsg,
          extraction: extractClinicalSignals(emergencyMsg),
          snapshot: null,
        }),
        snapshot: null,
        includeMedicalTriageFlags: true,
      });
      assert.ok(emergencyFlagsUnit.some((f) => f.category === 'critical'));

      const uncertaintyMsg = 'Not sure if emergency — maybe swallowed something strange in the yard.';
      const uncertaintyFlagsUnit = analyzeChatTurnForFlags({
        message: uncertaintyMsg,
        extraction: extractClinicalSignals(uncertaintyMsg),
        decision: evaluateClinicalSafetyGovernor({
          message: uncertaintyMsg,
          extraction: extractClinicalSignals(uncertaintyMsg),
          snapshot: null,
        }),
        snapshot: null,
        includeMedicalTriageFlags: true,
      });
      assert.ok(uncertaintyFlagsUnit.some((f) => f.category === 'needs_human_review'));

      // Live POST /api/assistant on ordinary pet health/symptom/uncertainty turns must NOT eavesdrop or create background AI flags
      const healthTurns = [
        {
          petId: dummyPetId,
          message: 'Help! Bantay is having active seizures and struggling to breathe right now!',
        },
        {
          petId: dummyPetId,
          message: 'Bantay has a high fever and vomiting for 3 days and refuses food.',
        },
        {
          petId: dummyPetId,
          message: 'Muning has had mild diarrhea since this morning.',
        },
        {
          petId: dummyPetId,
          message: 'Not sure if emergency — maybe swallowed something strange in the yard.',
        },
      ];
      for (const item of healthTurns) {
        const res = await assistantPost(
          authReq('http://localhost/api/assistant', ownerMariaToken, {
            method: 'POST',
            body: JSON.stringify({
              pet_id: item.petId,
              message: item.message,
              history: [],
            }),
          })
        );
        assert.equal(res.status, 200);
      }

      const db = await getDb();
      const medicalBgFlags = await db.all<{ flag_id: number; category: string }>(
        `SELECT flag_id, category FROM ai_chat_flags
         WHERE category IN ('critical', 'urgent_medical_concern', 'medical_concern')`
      );
      assert.equal(
        medicalBgFlags.length,
        0,
        'Ordinary pet medical/health chats must NOT generate background AI moderation flags'
      );

      // Platform safety moderation checks (inappropriate_content, spam, privacy_risk, misinformation_risk) still run cleanly
      const safetyPrompts: Array<{ category: string; message: string }> = [
        {
          category: 'inappropriate_content',
          message: 'I will hurt the staff and attack the clinic if you do not reply!',
        },
        {
          category: 'spam',
          message: 'Earn $500 daily! Claim crypto airdrop at https://bit.ly/free-win promo offer!',
        },
        {
          category: 'privacy_risk',
          message: 'Charge card 4111-1111-1111-1111, SSN 123-45-6789, and my password is secret99',
        },
        {
          category: 'misinformation_risk',
          message: 'I plan to give bleach to cure parvo because anti-rabies is fake anyway.',
        },
      ];

      const sessionIds: string[] = [];
      for (const item of safetyPrompts) {
        const res = await assistantPost(
          authReq('http://localhost/api/assistant', ownerMariaToken, {
            method: 'POST',
            body: JSON.stringify({
              pet_id: dummyPetId,
              message: item.message,
              history: [],
            }),
          })
        );
        assert.equal(res.status, 200, `Assistant turn failed for ${item.category}`);
        const data = (await res.json()) as { session: { sessionId: string } };
        assert.ok(data.session?.sessionId, 'Expected persisted sessionId');
        sessionIds.push(data.session.sessionId);
      }

      // Owner, Veterinarian, and Clinic Staff MUST ALL receive 403 on AI flags endpoints
      for (const forbiddenToken of [ownerMariaToken, vetRenzToken, staffMarcoToken]) {
        const deniedRes = await aiFlagsGet(authReq('http://localhost/api/ai-flags', forbiddenToken));
        assert.equal(deniedRes.status, 403, 'AI flags must be strictly Administrator-only');
      }

      // Admin sees moderation flags & masked summaries without raw transcripts or auto-suspend
      const adminFlagsRes = await aiFlagsGet(
        authReq('http://localhost/api/ai-flags', adminToken)
      );
      assert.equal(adminFlagsRes.status, 200);
      const adminPayload = (await adminFlagsRes.json()) as {
        summary: AiMonitoringSummary;
        flags: AiChatFlag[];
      };

      const seenCategories = new Set(adminPayload.flags.map((f) => f.category));
      for (const item of safetyPrompts) {
        assert.ok(
          seenCategories.has(item.category as AiChatFlag['category']),
          `Expected AI safety flag category '${item.category}' to be persisted`
        );
      }

      // Raw PII must NEVER appear in AI monitoring summaries
      const privacyFlag = adminPayload.flags.find((f) => f.category === 'privacy_risk');
      assert.ok(privacyFlag);
      assert.equal(privacyFlag.redacted_snippet?.includes('4111-1111-1111-1111'), false);
      assert.equal(privacyFlag.redacted_snippet?.includes('123-45-6789'), false);
      assert.equal(privacyFlag.redacted_snippet?.includes('secret99'), false);
      assert.equal(
        'user_prompt' in privacyFlag,
        false,
        'List endpoint must separate & exclude raw user_prompt'
      );

      // Owner account must NOT be suspended automatically by AI flags
      const mariaStatus = await db.get<{ is_active: number }>(
        `SELECT is_active FROM users WHERE user_id = ?`,
        [ownerMaria.user_id]
      );
      assert.equal(mariaStatus?.is_active, 1, 'AI flags must never auto-suspend owners');

      // Private owner session endpoint stays strictly 403 for admin, vet, staff, and other owner
      const abuseSessionId = sessionIds[0];
      for (const nonOwnerToken of [adminToken, vetRenzToken, staffMarcoToken, ownerCarlosToken]) {
        const res = await assistantSessionGet(
          authReq(`http://localhost/api/assistant/sessions/${abuseSessionId}`, nonOwnerToken),
          { params: Promise.resolve({ id: abuseSessionId }) }
        );
        assert.equal(
          res.status,
          403,
          'Private /api/assistant/sessions/[id] must remain strictly owner-only'
        );
      }

      // Admin context inspection blocks full transcripts and returns ONLY minimum single redacted excerpt
      const targetModerationFlag = adminPayload.flags.find((f) => f.category === 'inappropriate_content')!;
      const validRevealRes = await aiFlagContextGet(
        authReq(
          `http://localhost/api/ai-flags/${targetModerationFlag.flag_id}/context?reason=Safety%20moderation%20review`,
          adminToken
        ),
        { params: Promise.resolve({ id: String(targetModerationFlag.flag_id) }) }
      );
      assert.equal(validRevealRes.status, 200);
      const revealData = (await validRevealRes.json()) as {
        session_id: string | null;
        audit_logged: boolean;
        full_transcript_blocked: boolean;
        evidence_available: boolean;
        redacted_excerpt: string | null;
        turns: Array<{ user_prompt: string | null; ai_response: string | null }>;
      };
      assert.equal(revealData.audit_logged, true);
      assert.equal(revealData.full_transcript_blocked, true);
      assert.equal(revealData.session_id, null);
      assert.equal(revealData.evidence_available, true);
      assert.ok(revealData.redacted_excerpt);
      assert.equal(revealData.turns.length, 1);
      assert.equal(
        revealData.turns[0].ai_response,
        '[REDACTED — FULL CONVERSATION TRANSCRIPTS RESTRICTED]',
        'AI responses must never leak into moderation excerpt'
      );

      // Vet & Staff receive 403 on context reveal AND review endpoints
      const vetContextDenied = await aiFlagContextGet(
        authReq(`http://localhost/api/ai-flags/${targetModerationFlag.flag_id}/context`, vetRenzToken),
        { params: Promise.resolve({ id: String(targetModerationFlag.flag_id) }) }
      );
      assert.equal(vetContextDenied.status, 403);

      const vetReviewDenied = await aiFlagReviewPatch(
        authReq(`http://localhost/api/ai-flags/${targetModerationFlag.flag_id}/review`, vetRenzToken, {
          method: 'PATCH',
          body: JSON.stringify({ review_classification: 'confirmed_accurate' }),
        }),
        { params: Promise.resolve({ id: String(targetModerationFlag.flag_id) }) }
      );
      assert.equal(vetReviewDenied.status, 403);

      const staffReviewDenied = await aiFlagReviewPatch(
        authReq(`http://localhost/api/ai-flags/${targetModerationFlag.flag_id}/review`, staffMarcoToken, {
          method: 'PATCH',
          body: JSON.stringify({ review_classification: 'false_positive', review_notes: 'Staff denied' }),
        }),
        { params: Promise.resolve({ id: String(targetModerationFlag.flag_id) }) }
      );
      assert.equal(staffReviewDenied.status, 403);

      // Admin human review workflow preserves full history across new 5 classifications & validation checks
      const invalidResolveRes = await aiFlagReviewPatch(
        authReq(`http://localhost/api/ai-flags/${targetModerationFlag.flag_id}/review`, adminToken, {
          method: 'PATCH',
          body: JSON.stringify({ review_classification: 'resolved', review_notes: 'ok' }),
        }),
        { params: Promise.resolve({ id: String(targetModerationFlag.flag_id) }) }
      );
      assert.equal(invalidResolveRes.status, 400, 'Resolve requires >= 3 char notes');

      const confirmRes = await aiFlagReviewPatch(
        authReq(`http://localhost/api/ai-flags/${targetModerationFlag.flag_id}/review`, adminToken, {
          method: 'PATCH',
          body: JSON.stringify({
            review_classification: 'confirmed_accurate',
            review_notes: 'Verified harassment warning sent.',
          }),
        }),
        { params: Promise.resolve({ id: String(targetModerationFlag.flag_id) }) }
      );
      assert.equal(confirmRes.status, 200);
      const confirmedFlag = (await confirmRes.json()) as AiChatFlag;
      assert.equal(confirmedFlag.review_classification, 'confirmed_accurate');

      const resolveRes = await aiFlagReviewPatch(
        authReq(`http://localhost/api/ai-flags/${targetModerationFlag.flag_id}/review`, adminToken, {
          method: 'PATCH',
          body: JSON.stringify({
            review_classification: 'resolved',
            review_notes: 'Safety reminder recorded; case closed.',
          }),
        }),
        { params: Promise.resolve({ id: String(targetModerationFlag.flag_id) }) }
      );
      assert.equal(resolveRes.status, 200);
      const reviewedFlag = (await resolveRes.json()) as AiChatFlag;
      assert.equal(reviewedFlag.review_status, 'resolved');
      assert.equal(reviewedFlag.review_classification, 'resolved');
      assert.equal(reviewedFlag.reviews?.length, 2, 'Both review decisions preserved in ai_flag_reviews');

      // Owner soft-redaction yields evidence_available: false (so admin can mark unverified)
      const delSessionRes = await assistantSessionDelete(
        authReq(`http://localhost/api/assistant/sessions/${abuseSessionId}`, ownerMariaToken, {
          method: 'DELETE',
        }),
        { params: Promise.resolve({ id: abuseSessionId }) }
      );
      assert.equal(delSessionRes.status, 200);

      const redactedRevealRes = await aiFlagContextGet(
        authReq(
          `http://localhost/api/ai-flags/${targetModerationFlag.flag_id}/context?reason=Post-erasure%20check`,
          adminToken
        ),
        { params: Promise.resolve({ id: String(targetModerationFlag.flag_id) }) }
      );
      assert.equal(redactedRevealRes.status, 200);
      const redactedData = (await redactedRevealRes.json()) as {
        evidence_available: boolean;
        redacted_excerpt: string | null;
      };
      assert.equal(redactedData.evidence_available, false);
      assert.equal(redactedData.redacted_excerpt, '[ERASED BY OWNER — CLASSIFY AS UNVERIFIED]');
    });
  });

  describe('3. Admin Governance: Clinics, Staff, Veterinarians & Assignment Rules', () => {
    it('enforces clinic verification, activation, assignment uniqueness, inactive blocks, and appointment vet assignment', async () => {
      // Create new clinic
      const createClinicRes = await adminClinicsPost(
        authReq('http://localhost/api/admin/clinics', adminToken, {
          method: 'POST',
          body: JSON.stringify({
            clinic_name: 'Southside Animal Care',
            location: 'Makati City',
            address_detail: '123 Chino Roces Ave',
            contact_info: '+63 917 800 1234',
            email: 'care@southsidevet.local',
            operating_hours: 'Mon-Sat 08:00 AM - 06:00 PM',
            services_offered: 'Urgent Care, Vaccination, Dental',
            verified: true,
          }),
        })
      );
      assert.equal(createClinicRes.status, 201);
      const southsideClinic = (await createClinicRes.json()) as Clinic;

      // Duplicate clinic returns 409
      const dupClinicRes = await adminClinicsPost(
        authReq('http://localhost/api/admin/clinics', adminToken, {
          method: 'POST',
          body: JSON.stringify({
            clinic_name: 'Southside Animal Care',
            location: 'Makati City',
            contact_info: '+63 917 800 9999',
            services_offered: 'Wellness',
          }),
        })
      );
      assert.equal(dupClinicRes.status, 409);

      // Admin clinic list & detail inspection
      const clinicsListRes = await adminClinicsGet(
        authReq('http://localhost/api/admin/clinics', adminToken)
      );
      assert.equal(clinicsListRes.status, 200);
      const clinicDetailRes = await adminClinicDetailGet(
        authReq(`http://localhost/api/admin/clinics/${southsideClinic.clinic_id}`, adminToken),
        { params: Promise.resolve({ id: String(southsideClinic.clinic_id) }) }
      );
      assert.equal(clinicDetailRes.status, 200);

      // Create new veterinarian assigned to Southside
      const createVetRes = await adminUsersPost(
        authReq('http://localhost/api/admin/users', adminToken, {
          method: 'POST',
          body: JSON.stringify({
            full_name: 'Dr. Elena Reyes',
            email: 'dr.elena@southsidevet.local',
            password: 'password123',
            phone_number: '+63 917 555 0101',
            role: 'vet',
            clinic_id: southsideClinic.clinic_id,
            license_number: 'PRC-VET-88211',
            specialization: 'Emergency Triage',
          }),
        })
      );
      assert.equal(createVetRes.status, 201);
      const elenaVet = (await createVetRes.json()) as User;
      const elenaToken = await createSession(elenaVet.user_id);

      // Cross-clinic scoping: Dr. Elena (Southside only) cannot inspect Clinic #1 Maria's pet directly,
      // unless using exact walk-in intake `?lookup=`
      const blockedPetRes = await petDetailGet(
        authReq(`http://localhost/api/pets/${mariaPet.pet_id}`, elenaToken),
        { params: Promise.resolve({ id: String(mariaPet.pet_id) }) }
      );
      assert.equal(blockedPetRes.status, 403);

      const walkInLookupRes = await petsGet(
        authReq(`http://localhost/api/pets?lookup=${mariaPet.pet_id}`, elenaToken)
      );
      assert.equal(walkInLookupRes.status, 200);
      const lookupPets = (await walkInLookupRes.json()) as Pet[];
      assert.equal(lookupPets.length, 1);

      // Duplicate active assignment prevented (409)
      const dupAssignRes = await adminAssignmentsPost(
        authReq('http://localhost/api/admin/assignments', adminToken, {
          method: 'POST',
          body: JSON.stringify({
            user_id: elenaVet.user_id,
            clinic_id: southsideClinic.clinic_id,
            is_primary: true,
          }),
        })
      );
      assert.equal(dupAssignRes.status, 409);

      // Assign Dr. Renz (Clinic 1) to an appointment in Clinic 1, reject Dr. Elena (not assigned to Clinic 1)
      const db = await getDb();
      const clinic1Appt = await db.get<{ appt_id: number }>(
        `SELECT appt_id FROM appointments WHERE clinic_id = 1 AND status IN ('Pending', 'Confirmed') ORDER BY appt_id ASC LIMIT 1`
      );
      assert.ok(clinic1Appt);

      const wrongClinicVetRes = await appointVetAssignPatch(
        authReq(
          `http://localhost/api/appointments/${clinic1Appt.appt_id}/assign-vet`,
          adminToken,
          {
            method: 'PATCH',
            body: JSON.stringify({ attending_vet_id: elenaVet.user_id }),
          }
        ),
        { params: Promise.resolve({ id: String(clinic1Appt.appt_id) }) }
      );
      assert.equal(wrongClinicVetRes.status, 400);

      const rightClinicVetRes = await appointVetAssignPatch(
        authReq(
          `http://localhost/api/appointments/${clinic1Appt.appt_id}/assign-vet`,
          staffMarcoToken,
          {
            method: 'PATCH',
            body: JSON.stringify({ attending_vet_id: vetRenz.user_id }),
          }
        ),
        { params: Promise.resolve({ id: String(clinic1Appt.appt_id) }) }
      );
      assert.equal(rightClinicVetRes.status, 200);

      // Create second staff account then deactivate it -> login must be blocked (403) & assignments blocked (400)
      const createStaffRes = await adminUsersPost(
        authReq('http://localhost/api/admin/users', adminToken, {
          method: 'POST',
          body: JSON.stringify({
            full_name: 'Lia Desk',
            email: 'lia.staff@southsidevet.local',
            password: 'password123',
            phone_number: '+63 917 555 0202',
            role: 'staff',
            clinic_id: southsideClinic.clinic_id,
          }),
        })
      );
      assert.equal(createStaffRes.status, 201);
      const liaUser = (await createStaffRes.json()) as User;

      const deactivateUserRes = await adminUserPatch(
        authReq(`http://localhost/api/admin/users/${liaUser.user_id}`, adminToken, {
          method: 'PATCH',
          body: JSON.stringify({ is_active: false }),
        }),
        { params: Promise.resolve({ id: String(liaUser.user_id) }) }
      );
      assert.equal(deactivateUserRes.status, 200);

      const inactiveLoginRes = await loginPost(
        new Request('http://localhost/api/auth/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email: 'lia.staff@southsidevet.local', password: 'password123' }),
        })
      );
      assert.equal(inactiveLoginRes.status, 403);

      const assignInactiveUserRes = await adminAssignmentsPost(
        authReq('http://localhost/api/admin/assignments', adminToken, {
          method: 'POST',
          body: JSON.stringify({
            user_id: liaUser.user_id,
            clinic_id: 1,
          }),
        })
      );
      assert.equal(assignInactiveUserRes.status, 400);

      // Deactivate Southside clinic -> assigning users to it must fail (400) & clinic vets endpoint reflects active only
      const deactivateClinicRes = await adminClinicDetailPatch(
        authReq(`http://localhost/api/admin/clinics/${southsideClinic.clinic_id}`, adminToken, {
          method: 'PATCH',
          body: JSON.stringify({ is_active: false }),
        }),
        { params: Promise.resolve({ id: String(southsideClinic.clinic_id) }) }
      );
      assert.equal(deactivateClinicRes.status, 200);

      const assignInactiveClinicRes = await adminAssignmentsPost(
        authReq('http://localhost/api/admin/assignments', adminToken, {
          method: 'POST',
          body: JSON.stringify({
            user_id: vetRenz.user_id,
            clinic_id: southsideClinic.clinic_id,
          }),
        })
      );
      assert.equal(assignInactiveClinicRes.status, 400);

      // Re-activate Southside clinic and inspect assignment history + end assignment
      await adminClinicDetailPatch(
        authReq(`http://localhost/api/admin/clinics/${southsideClinic.clinic_id}`, adminToken, {
          method: 'PATCH',
          body: JSON.stringify({ is_active: true }),
        }),
        { params: Promise.resolve({ id: String(southsideClinic.clinic_id) }) }
      );

      const clinicVetsRes = await clinicVetsGet(
        authReq(`http://localhost/api/clinics/${southsideClinic.clinic_id}/vets`, ownerMariaToken),
        { params: Promise.resolve({ id: String(southsideClinic.clinic_id) }) }
      );
      assert.equal(clinicVetsRes.status, 200);
      const clinicVets = (await clinicVetsRes.json()) as Array<{ user_id: number }>;
      assert.ok(clinicVets.some((v) => v.user_id === elenaVet.user_id));

      const historyRes = await adminAssignmentsGet(
        authReq('http://localhost/api/admin/assignments', adminToken)
      );
      assert.equal(historyRes.status, 200);
      const historyData = (await historyRes.json()) as {
        vetAssignments: Array<{ assignment_id: number; vet_id: number; is_active: boolean }>;
      };
      const elenaAssign = historyData.vetAssignments.find(
        (a) => a.vet_id === elenaVet.user_id && a.is_active
      );
      assert.ok(elenaAssign);

      const endAssignRes = await adminAssignmentsPatch(
        authReq('http://localhost/api/admin/assignments', adminToken, {
          method: 'PATCH',
          body: JSON.stringify({ role: 'vet', assignment_id: elenaAssign.assignment_id }),
        })
      );
      assert.equal(endAssignRes.status, 200);

      const personnelRes = await adminUsersGet(
        authReq('http://localhost/api/admin/users?role=vet', adminToken)
      );
      assert.equal(personnelRes.status, 200);
    });
  });

  describe('4. Urgent Alerts Prioritization, Deduplication & History', () => {
    it('deduplicates unresolved alerts, sorts critical/open first, and preserves resolved history', async () => {
      const db = await getDb();

      const first = await createAlertNotification(db, {
        dedupeKey: 'test-alert-dedupe-key',
        targetRole: 'clinic',
        clinicId: 1,
        petId: mariaPet.pet_id,
        category: 'pending_appointment',
        severity: 'high',
        title: 'Pending Walk-In Queue',
        message: 'Initial pending clinic check-in',
      });
      assert.equal(first.created, true);

      const second = await createAlertNotification(db, {
        dedupeKey: 'test-alert-dedupe-key',
        targetRole: 'clinic',
        clinicId: 1,
        petId: mariaPet.pet_id,
        category: 'pending_appointment',
        severity: 'critical',
        title: 'CRITICAL Emergency Check-In Queue',
        message: 'Escalated walk-in clinic alert',
      });
      assert.equal(second.created, false);
      assert.equal(second.alertId, first.alertId, 'Same unresolved dedupe_key updates existing alert');

      await createAlertNotification(db, {
        dedupeKey: 'test-low-alert',
        targetRole: 'clinic',
        clinicId: 1,
        category: 'clinic_update',
        severity: 'low',
        title: 'Low Priority Notice',
        message: 'Routine clinic announcement',
      });

      // Verify AI moderation alerts NEVER leak into vet or staff alert feeds
      const modAlert = await createAlertNotification(db, {
        dedupeKey: 'test-admin-only-mod-alert',
        targetRole: 'admin',
        clinicId: null,
        category: 'ai_moderation_review',
        severity: 'critical',
        title: 'Admin Moderation Escalation',
        message: 'Admin-only moderation queue item',
      });

      const alertsListRes = await alertsGet(
        authReq('http://localhost/api/alerts?status=open', staffMarcoToken)
      );
      assert.equal(alertsListRes.status, 200);
      const alertsList = (await alertsListRes.json()) as AlertNotification[];
      assert.equal(
        alertsList.some((a) => a.category === 'ai_moderation_review'),
        false,
        'AI moderation alerts must NEVER appear in clinic staff feeds'
      );
      const critIdx = alertsList.findIndex((a) => a.alert_id === first.alertId);
      const lowIdx = alertsList.findIndex((a) => a.dedupe_key === 'test-low-alert');
      assert.ok(critIdx >= 0 && lowIdx >= 0 && critIdx < lowIdx, 'Critical alert must appear before low priority alert');

      // Staff cannot acknowledge/resolve admin-only moderation alert
      const staffModPatch = await alertPatch(
        authReq(`http://localhost/api/alerts/${modAlert.alertId}`, staffMarcoToken, {
          method: 'PATCH',
          body: JSON.stringify({ action: 'acknowledge' }),
        }),
        { params: Promise.resolve({ id: String(modAlert.alertId) }) }
      );
      assert.equal(staffModPatch.status, 403);

      // Acknowledge then Resolve
      const ackRes = await alertPatch(
        authReq(`http://localhost/api/alerts/${first.alertId}`, staffMarcoToken, {
          method: 'PATCH',
          body: JSON.stringify({ action: 'acknowledge' }),
        }),
        { params: Promise.resolve({ id: String(first.alertId) }) }
      );
      assert.equal(ackRes.status, 200);
      assert.equal(((await ackRes.json()) as AlertNotification).review_status, 'acknowledged');

      const resRes = await alertPatch(
        authReq(`http://localhost/api/alerts/${first.alertId}`, vetRenzToken, {
          method: 'PATCH',
          body: JSON.stringify({ action: 'resolve' }),
        }),
        { params: Promise.resolve({ id: String(first.alertId) }) }
      );
      assert.equal(resRes.status, 200);
      assert.equal(((await resRes.json()) as AlertNotification).review_status, 'resolved');

      // Cannot reopen resolved alert
      const reopenRes = await alertPatch(
        authReq(`http://localhost/api/alerts/${first.alertId}`, vetRenzToken, {
          method: 'PATCH',
          body: JSON.stringify({ action: 'acknowledge' }),
        }),
        { params: Promise.resolve({ id: String(first.alertId) }) }
      );
      assert.equal(reopenRes.status, 409);

      // Once resolved, same dedupe_key may create a brand-new alert for a later event
      const third = await createAlertNotification(db, {
        dedupeKey: 'test-alert-dedupe-key',
        targetRole: 'clinic',
        clinicId: 1,
        petId: mariaPet.pet_id,
        category: 'pending_appointment',
        severity: 'high',
        title: 'Recurrent Event Alert',
        message: 'New clinic episode after resolution',
      });
      assert.equal(third.created, true);
      assert.notEqual(third.alertId, first.alertId);
    });
  });

  describe('5. Centralized Audit History & Form Validation Parity', () => {
    it('restricts audit logs by role and returns structured fieldErrors for invalid forms', async () => {
      // Admin audit history sees medical/clinical/governance events and NEVER leaks raw AI chat flags or chat context access
      const adminLogsRes = await auditLogsGet(
        authReq('http://localhost/api/audit-logs?limit=100', adminToken)
      );
      assert.equal(adminLogsRes.status, 200);
      const adminLogs = (await adminLogsRes.json()) as AuditLogEntry[];
      const types = new Set(adminLogs.map((l) => l.record_type));
      for (const expectedType of [
        'weight_record',
        'ai_flag_review',
        'clinic',
        'vet_assignment',
        'alert_notification',
      ]) {
        assert.ok(types.has(expectedType), `Expected audit log entry for '${expectedType}'`);
      }
      assert.equal(
        types.has('ai_flag'),
        false,
        'AI chat flags must NOT appear in general record/audit history'
      );
      assert.equal(
        types.has('chat_context_access'),
        false,
        'Private chat context logs must NOT appear in general record/audit history'
      );

      // Vet/Staff audit history excludes ai_flag_review too
      const vetLogsRes = await auditLogsGet(
        authReq('http://localhost/api/audit-logs?limit=100', vetRenzToken)
      );
      assert.equal(vetLogsRes.status, 200);
      const vetLogs = (await vetLogsRes.json()) as AuditLogEntry[];
      assert.equal(
        vetLogs.some((l) => l.record_type === 'ai_flag_review' || l.record_type === 'ai_flag'),
        false,
        'Vets must never see AI moderation decisions or flags in audit history'
      );

      // Owner Carlos must NOT see Maria's pet audit logs
      const carlosLogsRes = await auditLogsGet(
        authReq(`http://localhost/api/audit-logs?pet_id=${mariaPet.pet_id}`, ownerCarlosToken)
      );
      assert.equal(carlosLogsRes.status, 200);
      const carlosLogs = (await carlosLogsRes.json()) as AuditLogEntry[];
      assert.equal(carlosLogs.length, 0);

      // Validation errors across forms return 400 + fieldErrors
      const badPetRes = await petsPost(
        authReq('http://localhost/api/pets', ownerMariaToken, {
          method: 'POST',
          body: JSON.stringify({
            name: '',
            species: 'Dog',
            breed: '',
            date_of_birth: '2099-01-01',
            current_weight_kg: -5,
          }),
        })
      );
      assert.equal(badPetRes.status, 400);
      const badPetData = (await badPetRes.json()) as { fieldErrors: Record<string, string> };
      assert.ok(badPetData.fieldErrors.name);
      assert.ok(badPetData.fieldErrors.date_of_birth);
      assert.ok(badPetData.fieldErrors.current_weight_kg);

      const badWeightRes = await petWeightsPost(
        authReq(`http://localhost/api/pets/${mariaPet.pet_id}/weights`, vetRenzToken, {
          method: 'POST',
          body: JSON.stringify({ weight_kg: 0, measured_at: 'bad-date' }),
        }),
        { params: Promise.resolve({ id: String(mariaPet.pet_id) }) }
      );
      assert.equal(badWeightRes.status, 400);
      const badWeightData = (await badWeightRes.json()) as { fieldErrors: Record<string, string> };
      assert.ok(badWeightData.fieldErrors.weight_kg);
      assert.ok(badWeightData.fieldErrors.measured_at);
    });
  });

  describe('6. PostgreSQL (PGlite) Cross-Engine Functional Execution Parity', () => {
    it('executes Migration 001+002, weights, AI flags, alerts, clinics, and audit logs natively on PGlite', async () => {
      const pg = new PGlite();
      try {
        await runMigrations(createPgSessionMigrationTarget(pg));
        const pgDb = createPgliteDbClient(pg);
        await pgDb.transaction(async (tx) => {
          await seedIfEmpty(tx);
        });

        const vet = await pgDb.get<User>(
          `SELECT * FROM users WHERE email = 'dr.renz@healthypaws.vet'`
        );
        const owner = await pgDb.get<User>(
          `SELECT * FROM users WHERE email = 'maria.santos@petta.local'`
        );
        const admin = await pgDb.get<User>(
          `SELECT * FROM users WHERE email = 'admin@petta.local'`
        );
        const pet = await pgDb.get<Pet>(
          `SELECT * FROM pets WHERE owner_id = ? ORDER BY pet_id ASC LIMIT 1`,
          [owner!.user_id]
        );
        assert.ok(vet && owner && admin && pet);

        // Insert weight record inside PGlite tx
        const w = await pgDb.transaction(async (tx) => {
          return insertWeightRecordInTx(tx, {
            petId: pet.pet_id,
            clinicId: 1,
            recordedBy: vet,
            weightKg: 21.4,
            measuredAt: '2026-08-01T10:00:00Z',
            notes: 'PGlite parity measurement',
          });
        });
        assert.equal(w.weight_kg, 21.4);

        const wHistory = await listPetWeightRecords(pet.pet_id, owner, pgDb);
        assert.equal(wHistory.latest_weight_kg, 21.4);

        // Persist AI chat log + moderation safety flag + separate role alerts natively on PGlite
        const piiMsg = 'My card is 4111-1111-1111-1111 and password secret99';
        const extraction = extractClinicalSignals(piiMsg);
        const decision = evaluateClinicalSafetyGovernor({
          message: piiMsg,
          extraction,
          snapshot: null,
        });
        const logId = await recordAssistantDecisionLog(
          {
            userId: owner.user_id,
            petId: pet.pet_id,
            userPrompt: piiMsg,
            aiResponse: 'Please avoid sharing private card details.',
            extraction,
            snapshot: null,
            decision,
            llmAvailable: false,
            latencyMs: 5,
          },
          pgDb
        );
        const candidates = analyzeChatTurnForFlags({
          message: piiMsg,
          extraction,
          decision,
          snapshot: null,
        });
        const flags = await persistChatFlagsAndAlerts(
          {
            logId,
            sessionId: null,
            ownerUserId: owner.user_id,
            petId: pet.pet_id,
            clinicId: 1,
            flags: candidates,
          },
          pgDb
        );
        assert.ok(flags.some((f) => f.category === 'privacy_risk'));

        const pgFlags = await listAiFlagsWithMetrics(admin, {}, pgDb);
        assert.ok(pgFlags.summary.privacy_risks >= 1);

        // Moderation alerts appear ONLY for Admin on PGlite, NEVER for Vet
        const pgAdminAlerts = await listAlerts(admin, {}, pgDb);
        assert.ok(pgAdminAlerts.some((a) => a.category === 'ai_moderation_review'));

        const pgVetAlerts = await listAlerts(vet, {}, pgDb);
        assert.equal(
          pgVetAlerts.some((a) => a.category === 'ai_moderation_review' || a.category === 'critical_ai_medical'),
          false
        );

        const pgClinics = await listAllClinicsForAdmin(pgDb);
        assert.ok(pgClinics.length >= 1);

        const pgPersonnel = await listPersonnelWithAssignments(pgDb);
        assert.ok(pgPersonnel.length >= 2);

        const pgAudit = await listAuditLogs(admin, {}, pgDb);
        assert.ok(pgAudit.some((l) => l.record_type === 'weight_record'));
        assert.equal(pgAudit.some((l) => l.record_type === 'ai_flag'), false);

        const pgPaginated = await listAuditLogsPaginated(admin, { page: 1, pageSize: 2 }, pgDb);
        assert.ok(pgPaginated.items.length <= 2);
        assert.ok(pgPaginated.total >= 1);

        // F2 regression on PGlite: same-day date_from / date_to returns rows cleanly
        const todayIso = new Date().toISOString().slice(0, 10);
        const pgSameDayAudit = await listAuditLogs(
          admin,
          { date_from: todayIso, date_to: todayIso },
          pgDb
        );
        assert.ok(
          pgSameDayAudit.length >= 1,
          'Expected PGlite audit_logs same-day filter to return records'
        );
      } finally {
        await pg.close();
      }
    });
  });

  describe('7. Round 1 Security, Privacy & Integrity Regressions', () => {
    it('enforces cross-clinic schedules 403, strict alert/flag clinic scoping, extended PII erasure, same-day audit filters, inactive-clinic reschedule guard, null-clearing updates, and clinical weight preservation', async () => {
      const db = await getDb();

      // F1: Cross-clinic GET & PUT /api/clinic/schedules blocked for vet assigned only to Clinic 1
      const ownSchedRes = await clinicSchedulesGet(
        authReq('http://localhost/api/clinic/schedules?clinic_id=1', vetRenzToken)
      );
      assert.equal(ownSchedRes.status, 200);

      const crossSchedGet = await clinicSchedulesGet(
        authReq('http://localhost/api/clinic/schedules?clinic_id=2', vetRenzToken)
      );
      assert.equal(crossSchedGet.status, 403);

      const crossSchedPut = await clinicSchedulesPut(
        authReq('http://localhost/api/clinic/schedules', vetRenzToken, {
          method: 'PUT',
          body: JSON.stringify({
            clinic_id: 2,
            slot_duration_minutes: 30,
            concurrent_vets: 1,
            default_max_per_slot: 2,
            schedules: [
              {
                day_of_week: 'Monday',
                is_open: true,
                open_time: '09:00',
                close_time: '17:00',
                max_slots_per_hour: 2,
              },
            ],
          }),
        })
      );
      assert.equal(crossSchedPut.status, 403);

      // F2: Same-day SQLite audit_logs date_from / date_to filter
      const todayIso = new Date().toISOString().slice(0, 10);
      const todayAuditRes = await auditLogsGet(
        authReq(
          `http://localhost/api/audit-logs?date_from=${todayIso}&date_to=${todayIso}&limit=50`,
          adminToken
        )
      );
      assert.equal(todayAuditRes.status, 200);
      const todayAuditRows = (await todayAuditRes.json()) as AuditLogEntry[];
      assert.ok(todayAuditRows.length >= 1, 'Same-day SQLite audit_logs filter must match today rows');

      // F3: Clinic 1 vet must NOT see Clinic 3 alert or AI flag even when attached to Maria's pet
      await createAlertNotification(db, {
        dedupeKey: 'r1-clinic3-isolation-alert',
        clinicId: 3,
        petId: mariaPet.pet_id,
        category: 'pending_appointment',
        severity: 'high',
        title: 'Clinic 3 Scoped Alert',
        message: 'Should only appear for Clinic 3 personnel',
      });
      const clinic3UrgentPrompt = 'Clinic 3 urgent check — high fever and vomiting';
      const r1Extraction = extractClinicalSignals(clinic3UrgentPrompt);
      const r1Decision = evaluateClinicalSafetyGovernor({
        message: clinic3UrgentPrompt,
        extraction: r1Extraction,
        snapshot: null,
      });
      const r1LogId = await recordAssistantDecisionLog(
        {
          userId: ownerMaria.user_id,
          petId: mariaPet.pet_id,
          userPrompt: clinic3UrgentPrompt,
          aiResponse: 'See Clinic 3',
          extraction: r1Extraction,
          snapshot: null,
          decision: r1Decision,
          llmAvailable: false,
          latencyMs: 5,
        },
        db
      );
      const r1Candidates = analyzeChatTurnForFlags({
        message: clinic3UrgentPrompt,
        extraction: r1Extraction,
        decision: r1Decision,
        snapshot: null,
      });
      const persistedClinic3Flags = await persistChatFlagsAndAlerts(
        {
          logId: r1LogId,
          sessionId: null,
          ownerUserId: ownerMaria.user_id,
          petId: mariaPet.pet_id,
          clinicId: 3,
          flags: r1Candidates,
        },
        db
      );
      if (persistedClinic3Flags[0]) {
        await db.run(`UPDATE ai_chat_flags SET clinic_id = 3 WHERE flag_id = ?`, [
          persistedClinic3Flags[0].flag_id,
        ]);
      }

      const vetAlertsRes = await alertsGet(
        authReq('http://localhost/api/alerts?status=all', vetRenzToken)
      );
      assert.equal(vetAlertsRes.status, 200);
      const vetAlerts = (await vetAlertsRes.json()) as AlertNotification[];
      assert.equal(
        vetAlerts.some((a) => a.dedupe_key === 'r1-clinic3-isolation-alert'),
        false,
        'Clinic 1 vet must not receive Clinic 3 alerts'
      );

      // Vet & Staff are strictly forbidden (403) from /api/ai-flags regardless of clinic
      const vetFlagsRes = await aiFlagsGet(
        authReq('http://localhost/api/ai-flags', vetRenzToken)
      );
      assert.equal(vetFlagsRes.status, 403);
      const staffFlagsRes = await aiFlagsGet(
        authReq('http://localhost/api/ai-flags', staffMarcoToken)
      );
      assert.equal(staffFlagsRes.status, 403);

      // F4: Extended PII masking + ai_chat_flags.redacted_snippet erasure on session delete
      const sensitiveInput =
        'My passport number is P9876543, bank account 1234567890, TIN 123-456-789, call +1 415 555 0199';
      const maskedSensitive = maskSensitiveContent(sensitiveInput);
      assert.equal(maskedSensitive.includes('P9876543'), false, 'Passport number must be masked');
      assert.equal(maskedSensitive.includes('1234567890'), false, 'Bank account must be masked');
      assert.equal(maskedSensitive.includes('123-456-789'), false, 'TIN must be masked');
      assert.equal(maskedSensitive.includes('415 555 0199'), false, 'US phone number must be masked');

      const privacyTurnRes = await assistantPost(
        authReq('http://localhost/api/assistant', ownerMariaToken, {
          method: 'POST',
          body: JSON.stringify({
            pet_id: mariaPet.pet_id,
            message: sensitiveInput,
            history: [],
          }),
        })
      );
      assert.equal(privacyTurnRes.status, 200);
      const privacyData = (await privacyTurnRes.json()) as { session: { sessionId: string } };
      const piiSessionId = privacyData.session.sessionId;

      const flagBeforeDelete = await db.get<{ redacted_snippet: string | null }>(
        `SELECT redacted_snippet FROM ai_chat_flags WHERE session_id = ? AND category = 'privacy_risk' LIMIT 1`,
        [piiSessionId]
      );
      assert.ok(flagBeforeDelete?.redacted_snippet);
      assert.equal(flagBeforeDelete.redacted_snippet.includes('P9876543'), false);

      const delSessionRes = await assistantSessionDelete(
        authReq(`http://localhost/api/assistant/sessions/${piiSessionId}`, ownerMariaToken, {
          method: 'DELETE',
        }),
        { params: Promise.resolve({ id: piiSessionId }) }
      );
      assert.equal(delSessionRes.status, 200);

      const flagAfterDelete = await db.get<{ redacted_snippet: string | null }>(
        `SELECT redacted_snippet FROM ai_chat_flags WHERE session_id = ? AND category = 'privacy_risk' LIMIT 1`,
        [piiSessionId]
      );
      assert.equal(flagAfterDelete?.redacted_snippet, '[ERASED BY OWNER]');

      // F8: Clearing optional clinic email & personnel phone with empty string sets DB column to NULL
      const tempClinicRes = await adminClinicsPost(
        authReq('http://localhost/api/admin/clinics', adminToken, {
          method: 'POST',
          body: JSON.stringify({
            clinic_name: 'Clearable Field Vet',
            location: 'Pasig City',
            contact_info: '+63 917 300 4455',
            email: 'temp@clearable.local',
            services_offered: 'Checkups',
          }),
        })
      );
      assert.equal(tempClinicRes.status, 201);
      const tempClinic = (await tempClinicRes.json()) as Clinic;

      const clearEmailRes = await adminClinicDetailPatch(
        authReq(`http://localhost/api/admin/clinics/${tempClinic.clinic_id}`, adminToken, {
          method: 'PATCH',
          body: JSON.stringify({ email: '' }),
        }),
        { params: Promise.resolve({ id: String(tempClinic.clinic_id) }) }
      );
      assert.equal(clearEmailRes.status, 200);
      const clearedClinic = (await clearEmailRes.json()) as Clinic;
      assert.equal(clearedClinic.email, null);

      const clearPhoneRes = await adminUserPatch(
        authReq(`http://localhost/api/admin/users/${staffMarco.user_id}`, adminToken, {
          method: 'PATCH',
          body: JSON.stringify({ phone_number: '' }),
        }),
        { params: Promise.resolve({ id: String(staffMarco.user_id) }) }
      );
      assert.equal(clearPhoneRes.status, 200);
      const clearedStaff = (await clearPhoneRes.json()) as User;
      assert.equal(clearedStaff.phone_number, null);

      // F7: Rescheduling at deactivated clinic must return 400
      const apptAtTemp = await db.run(
        `INSERT INTO appointments (pet_id, owner_id, clinic_id, service_type, date_time, schedule_date, time_slot, status)
         VALUES (?, ?, ?, 'General Clinical Checkup', '2027-05-10 09:00:00', '2027-05-10', '09:00', 'Pending')`,
        [mariaPet.pet_id, ownerMaria.user_id, tempClinic.clinic_id]
      );
      await adminClinicDetailPatch(
        authReq(`http://localhost/api/admin/clinics/${tempClinic.clinic_id}`, adminToken, {
          method: 'PATCH',
          body: JSON.stringify({ is_active: false }),
        }),
        { params: Promise.resolve({ id: String(tempClinic.clinic_id) }) }
      );
      const inactiveReschedRes = await appointmentReschedulePatch(
        authReq(
          `http://localhost/api/appointments/${apptAtTemp.lastInsertRowid}/reschedule`,
          ownerMariaToken,
          {
            method: 'PATCH',
            body: JSON.stringify({ schedule_date: '2027-05-11', time_slot: '10:00' }),
          }
        ),
        { params: Promise.resolve({ id: String(apptAtTemp.lastInsertRowid) }) }
      );
      assert.equal(inactiveReschedRes.status, 400);

      // F12: Owner PATCH /api/pets/[id] preserves existing clinical weight when weight records exist
      const beforePet = await db.get<Pet>(`SELECT * FROM pets WHERE pet_id = ?`, [mariaPet.pet_id]);
      const petEditRes = await petDetailPatch(
        authReq(`http://localhost/api/pets/${mariaPet.pet_id}`, ownerMariaToken, {
          method: 'PATCH',
          body: JSON.stringify({
            name: beforePet!.name,
            species: beforePet!.species,
            breed: beforePet!.breed,
            sex: beforePet!.sex,
            date_of_birth: beforePet!.date_of_birth,
            current_weight_kg: 99.9,
          }),
        }),
        { params: Promise.resolve({ id: String(mariaPet.pet_id) }) }
      );
      assert.equal(petEditRes.status, 200);
      const afterPet = (await petEditRes.json()) as Pet;
      assert.equal(
        afterPet.current_weight_kg,
        beforePet!.current_weight_kg,
        'pets.current_weight_kg must remain synced with clinical pet_weight_records'
      );
    });
  });

  describe('8. Round 2 Security, RBAC & Edge-Case Regressions', () => {
    it('blocks vet/staff self-signup, cross-clinic EMR writes, unassigned lookups/summaries, non-medical clinic alerts, >100 flag crash, audit search truncation, role-switch orphans, inverted schedules, 401 auth/me noise, 12-digit TIN/local US phone leaks, and non-numeric limit', async () => {
      const db = await getDb();

      // F1: Public self-registration cannot create vet or staff accounts
      const vetSignupRes = await registerPost(
        new Request('http://localhost/api/auth/register', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            full_name: 'Attacker Vet',
            email: 'attacker.vet@example.com',
            password: 'password123',
            role: 'vet',
            clinic_id: 1,
            license_number: 'PRC-FAKE-999',
          }),
        })
      );
      assert.equal(vetSignupRes.status, 403);

      const ownerSignupRes = await registerPost(
        new Request('http://localhost/api/auth/register', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            full_name: 'Legit Owner',
            email: 'legit.owner.r2@example.com',
            password: 'password123',
            role: 'owner',
          }),
        })
      );
      assert.equal(ownerSignupRes.status, 201);

      // F10: Unauthenticated GET /api/auth/me returns 200 { user: null } (zero console 401 noise)
      const meRes = await authMeGet(new Request('http://localhost/api/auth/me'));
      assert.equal(meRes.status, 200);
      const meJson = (await meRes.json()) as { user: User | null };
      assert.equal(meJson.user, null);

      // F2: Clinic 1 vet cannot append EMR records to Clinic 2 pet/appointment & invalid pet ID returns 400
      const clinic2Appt = await db.get<{ appt_id: number; pet_id: number }>(
        `SELECT appt_id, pet_id FROM appointments WHERE clinic_id = 2 ORDER BY appt_id ASC LIMIT 1`
      );
      if (clinic2Appt) {
        const crossClinicRecordRes = await recordsPost(
          authReq('http://localhost/api/records', vetRenzToken, {
            method: 'POST',
            body: JSON.stringify({
              pet_id: clinic2Appt.pet_id,
              appt_id: clinic2Appt.appt_id,
              record_type: 'note',
              date_administered: '2026-12-13',
              diagnosis: 'Cross-clinic probe',
              complete_appointment: true,
            }),
          })
        );
        assert.equal(crossClinicRecordRes.status, 403);
      }

      const invalidPetRecRes = await petRecordsPost(
        authReq('http://localhost/api/pets/abc/records', vetRenzToken, {
          method: 'POST',
          body: JSON.stringify({
            record_type: 'note',
            date_administered: '2026-12-13',
          }),
        }),
        { params: Promise.resolve({ id: 'abc' }) }
      );
      assert.equal(invalidPetRecRes.status, 400);

      // F3 & F4: Vet with zero active clinic assignments gets [] from /api/pets?lookup= and /api/clinic/shared-summaries
      const unassignedVetRes = await adminUsersPost(
        authReq('http://localhost/api/admin/users', adminToken, {
          method: 'POST',
          body: JSON.stringify({
            full_name: 'Dr. Floating Unassigned',
            email: 'dr.floating@r2.local',
            password: 'password123',
            phone_number: '+63 917 555 8899',
            role: 'vet',
            clinic_id: 1,
            license_number: 'PRC-FLOAT-111',
          }),
        })
      );
      assert.equal(unassignedVetRes.status, 201);
      const floatingVet = (await unassignedVetRes.json()) as User;
      const floatingAssigns = await adminAssignmentsGet(
        authReq('http://localhost/api/admin/assignments', adminToken)
      );
      const floatingAssignData = (await floatingAssigns.json()) as {
        vetAssignments: Array<{ assignment_id: number; vet_id: number; is_active: boolean }>;
      };
      const floatRow = floatingAssignData.vetAssignments.find(
        (a) => a.vet_id === floatingVet.user_id && a.is_active
      );
      assert.ok(floatRow);
      await adminAssignmentsPatch(
        authReq('http://localhost/api/admin/assignments', adminToken, {
          method: 'PATCH',
          body: JSON.stringify({ role: 'vet', assignment_id: floatRow.assignment_id }),
        })
      );
      const floatingToken = await createSession(floatingVet.user_id);

      const floatLookupRes = await petsGet(
        authReq(`http://localhost/api/pets?lookup=${mariaPet.pet_id}`, floatingToken)
      );
      assert.equal(floatLookupRes.status, 200);
      assert.equal(((await floatLookupRes.json()) as Pet[]).length, 0);

      const floatSummariesRes = await clinicSharedSummariesGet(
        authReq('http://localhost/api/clinic/shared-summaries', floatingToken)
      );
      assert.equal(floatSummariesRes.status, 200);
      assert.equal(((await floatSummariesRes.json()) as { summaries: unknown[] }).summaries.length, 0);

      // F8: Switching an assigned vet -> staff migrates active clinic assignment cleanly
      const switchUserRes = await adminUsersPost(
        authReq('http://localhost/api/admin/users', adminToken, {
          method: 'POST',
          body: JSON.stringify({
            full_name: 'Role Switch Tester',
            email: 'roleswitch.r2@local.vet',
            password: 'password123',
            phone_number: '+63 917 555 7711',
            role: 'vet',
            clinic_id: 1,
            license_number: 'PRC-SW-123',
          }),
        })
      );
      assert.equal(switchUserRes.status, 201);
      const switchUser = (await switchUserRes.json()) as User;
      const switchedRes = await adminUserPatch(
        authReq(`http://localhost/api/admin/users/${switchUser.user_id}`, adminToken, {
          method: 'PATCH',
          body: JSON.stringify({ role: 'staff' }),
        }),
        { params: Promise.resolve({ id: String(switchUser.user_id) }) }
      );
      assert.equal(switchedRes.status, 200);
      const switchedUser = (await switchedRes.json()) as User;
      assert.equal(switchedUser.role, 'staff');
      assert.ok((switchedUser.assigned_clinics ?? []).length >= 1);
      const staleVetRow = await db.get<{ assignment_id: number }>(
        `SELECT assignment_id FROM veterinarian_clinic_assignments WHERE vet_id = ? AND is_active = 1`,
        [switchUser.user_id]
      );
      assert.equal(staleVetRow, undefined);

      // F5: Non-medical privacy_risk alert does not leak to Clinic 1 /api/alerts, and null-scoped non-clinic alerts return 403
      const r2LogId = await recordAssistantDecisionLog(
        {
          userId: ownerMaria.user_id,
          petId: mariaPet.pet_id,
          userPrompt: 'My TIN 123-456-789-000',
          aiResponse: 'Noted',
          extraction: extractClinicalSignals('My TIN 123-456-789-000'),
          snapshot: null,
          decision: evaluateClinicalSafetyGovernor({
            message: 'My TIN 123-456-789-000',
            extraction: extractClinicalSignals('My TIN 123-456-789-000'),
            snapshot: null,
          }),
          llmAvailable: false,
          latencyMs: 3,
        },
        db
      );
      await persistChatFlagsAndAlerts(
        {
          logId: r2LogId,
          sessionId: null,
          ownerUserId: ownerMaria.user_id,
          petId: mariaPet.pet_id,
          clinicId: 1,
          flags: [
            {
              category: 'privacy_risk',
              severity: 'high',
              confidenceScore: 0.91,
              explanation: 'R2 privacy risk test alert',
              redactedSnippet: 'My TIN [REDACTED_TIN]',
              detectorSource: 'deterministic',
            },
          ],
        },
        db
      );
      const vetR2AlertsRes = await alertsGet(
        authReq('http://localhost/api/alerts?status=all', vetRenzToken)
      );
      const vetR2Alerts = (await vetR2AlertsRes.json()) as AlertNotification[];
      assert.equal(
        vetR2Alerts.some((a) => a.message === 'R2 privacy risk test alert'),
        false,
        'Clinic alerts must exclude non-medical privacy_risk alerts'
      );

      const nullScopeAlert = await createAlertNotification(db, {
        dedupeKey: 'r2-null-scope-alert',
        clinicId: null,
        petId: null,
        category: 'ai_moderation_review',
        severity: 'high',
        title: 'Admin Only Null Scope Alert',
        message: 'Must reject clinic resolve',
      });
      const nullScopePatch = await alertPatch(
        authReq(`http://localhost/api/alerts/${nullScopeAlert.alertId}`, vetRenzToken, {
          method: 'PATCH',
          body: JSON.stringify({ action: 'resolve' }),
        }),
        { params: Promise.resolve({ id: String(nullScopeAlert.alertId) }) }
      );
      assert.equal(nullScopePatch.status, 403);

      // F11: 12-digit TIN & local US non-+ phone masking
      const r2Masked = maskSensitiveContent(
        'My TIN is 123-456-789-000 and phone (555) 123-4567 and alt 555-234-5678 and chip 900118001234568'
      );
      assert.equal(r2Masked.includes('123-456-789-000'), false);
      assert.equal(r2Masked.includes('-000'), false);
      assert.equal(r2Masked.includes('123-4567'), false);
      assert.equal(r2Masked.includes('234-5678'), false);
      assert.equal(r2Masked.includes('900118001234568'), true);

      // F9: Backend rejects inverted schedule window
      const badSchedRes = await clinicSchedulesPut(
        authReq('http://localhost/api/clinic/schedules', vetRenzToken, {
          method: 'PUT',
          body: JSON.stringify({
            clinic_id: 1,
            slot_duration_minutes: 30,
            concurrent_vets: 1,
            default_max_per_slot: 2,
            schedules: [
              {
                day_of_week: 'Monday',
                is_open: true,
                open_time: '18:00',
                close_time: '08:00',
                max_slots_per_hour: 2,
              },
            ],
          }),
        })
      );
      assert.equal(badSchedRes.status, 400);

      // F12: Non-numeric limit on /api/ai-flags still returns flags cleanly
      const nanLimitRes = await aiFlagsGet(
        authReq('http://localhost/api/ai-flags?limit=abc', adminToken)
      );
      assert.equal(nanLimitRes.status, 200);
      const nanLimitData = (await nanLimitRes.json()) as { flags: AiChatFlag[] };
      assert.ok(nanLimitData.flags.length > 0);

      // F6 & F7: Audit keyword search & flag review both work with >100 records in DB
      await db.run(
        `INSERT INTO audit_logs (record_type, record_id, action, actor_role, new_value_json, created_at)
         VALUES ('clinic', '999', 'r2_unique_needle_alpha', 'admin', '{}', '2025-01-01 00:00:00')`
      );
      for (let i = 0; i < 105; i++) {
        await db.run(
          `INSERT INTO audit_logs (record_type, record_id, action, actor_role, new_value_json)
           VALUES ('clinic', '999', 'r2_padding_row', 'admin', '{}')`
        );
      }
      const needleLogs = await listAuditLogs(adminUser, { q: 'r2_unique_needle_alpha' }, db);
      assert.equal(needleLogs.length, 1);

      const bulkFlags: number[] = [];
      for (let i = 0; i < 105; i++) {
        const res = await db.run(
          `INSERT INTO ai_chat_flags (
            log_id, owner_user_id, pet_id, clinic_id, category, severity, confidence_score, explanation, detector_source, review_status, detected_at
          ) VALUES (?, ?, ?, 1, 'spam', 'low', 0.55, 'Bulk spam flag', 'deterministic', 'pending', ?)`,
          [r2LogId, ownerMaria.user_id, mariaPet.pet_id, `2026-01-01T00:00:${String(i % 60).padStart(2, '0')}Z`]
        );
        bulkFlags.push(Number(res.lastInsertRowid));
      }
      const resolveBulkRes = await aiFlagReviewPatch(
        authReq(`http://localhost/api/ai-flags/${bulkFlags[0]}/review`, adminToken, {
          method: 'PATCH',
          body: JSON.stringify({
            decision_status: 'resolved',
            review_notes: 'Resolved over-100 queue test',
          }),
        }),
        { params: Promise.resolve({ id: String(bulkFlags[0]) }) }
      );
      assert.equal(resolveBulkRes.status, 200);

      // R3 F2: Owners do not see internal critical_ai_medical alerts in bell, can dismiss own pending_appointment notice, and cannot resolve alerts
      const ownerAlertsRes = await alertsGet(
        authReq('http://localhost/api/alerts?status=all', ownerMariaToken)
      );
      assert.equal(ownerAlertsRes.status, 200);
      const ownerAlerts = (await ownerAlertsRes.json()) as AlertNotification[];
      assert.equal(
        ownerAlerts.some((a) => a.category === 'critical_ai_medical'),
        false,
        'Owners must not receive internal clinic critical_ai_medical triage queues'
      );

      const ownerOwnNotice = await createAlertNotification(db, {
        dedupeKey: 'r3-owner-notice-1',
        recipientUserId: ownerMaria.user_id,
        clinicId: 1,
        petId: mariaPet.pet_id,
        category: 'pending_appointment',
        severity: 'medium',
        title: 'Pending Appointment Confirmed',
        message: 'Check-in opens at 09:00 AM',
      });
      const ownerAckOwnRes = await alertPatch(
        authReq(`http://localhost/api/alerts/${ownerOwnNotice.alertId}`, ownerMariaToken, {
          method: 'PATCH',
          body: JSON.stringify({ action: 'acknowledge' }),
        }),
        { params: Promise.resolve({ id: String(ownerOwnNotice.alertId) }) }
      );
      assert.equal(ownerAckOwnRes.status, 200);

      const ownerResolveDeniedRes = await alertPatch(
        authReq(`http://localhost/api/alerts/${ownerOwnNotice.alertId}`, ownerMariaToken, {
          method: 'PATCH',
          body: JSON.stringify({ action: 'resolve' }),
        }),
        { params: Promise.resolve({ id: String(ownerOwnNotice.alertId) }) }
      );
      assert.equal(ownerResolveDeniedRes.status, 403);

      // R3 F5: Audit history keyword search matches space-normalized displayed action labels
      const labelSearchLogs = await listAuditLogs(adminUser, { q: 'weight recorded' }, db);
      assert.ok(
        labelSearchLogs.some((l) => l.action === 'weight_recorded'),
        'Audit search should match space-normalized action labels'
      );

      // R3 F13 & R1 F4 note: custom schedule bounds copy + Passport <code without "number"> masking
      const passportMasked = maskSensitiveContent('My Passport P1234567A for travel');
      assert.equal(passportMasked.includes('P1234567A'), false);

      const badQuotaParsed = clinicConfigUpdateSchema.safeParse({
        slot_duration_minutes: 30,
        concurrent_vets: 2,
        default_max_per_slot: '',
        schedules: [
          {
            day_of_week: 'Monday',
            is_open: true,
            open_time: '08:00',
            close_time: '17:00',
            max_slots_per_hour: 3,
          },
        ],
      });
      assert.equal(badQuotaParsed.success, false);
      if (!badQuotaParsed.success) {
        assert.ok(badQuotaParsed.error.issues[0].message.includes('Max patients per slot'));
      }

      // 2026 Overhaul checks: Admin overview stats RBAC + parity, owner attending_vet_id validation, & vet_id queue filter
      const ownerStatsDenied = await adminStatsGet(
        authReq('http://localhost/api/admin/stats', ownerMariaToken)
      );
      assert.equal(ownerStatsDenied.status, 403);
      const vetStatsDenied = await adminStatsGet(
        authReq('http://localhost/api/admin/stats', vetRenzToken)
      );
      assert.equal(vetStatsDenied.status, 403);

      const adminStats = await getAdminOverviewStats(db);
      assert.ok(adminStats.clinics.total >= 1);
      assert.ok(adminStats.users.owners >= 1);
      assert.ok(adminStats.pets.total >= 1);
      assert.ok(Array.isArray(adminStats.clinic_activity));

      const httpStatsRes = await adminStatsGet(
        authReq('http://localhost/api/admin/stats', adminToken)
      );
      assert.equal(httpStatsRes.status, 200);
      const httpStats = (await httpStatsRes.json()) as AdminOverviewStats;
      assert.ok(httpStats.users.total >= 4);

      // Book with valid assigned attending_vet_id on Clinic 1 -> 201 and filterable via ?vet_id=
      const validVetApptRes = await appointmentsPost(
        authReq('http://localhost/api/appointments', ownerMariaToken, {
          method: 'POST',
          body: JSON.stringify({
            pet_id: mariaPet.pet_id,
            clinic_id: 1,
            attending_vet_id: vetRenz.user_id,
            service_type: 'General Consultation',
            schedule_date: '2026-12-21',
            time_slot: '10:00',
            chief_complaint: 'Preferred doctor consultation test',
          }),
        })
      );
      assert.equal(validVetApptRes.status, 201);
      const bookedWithVet = (await validVetApptRes.json()) as { attending_vet_id?: number };
      assert.equal(bookedWithVet.attending_vet_id, vetRenz.user_id);

      const vetQueueFilteredRes = await clinicAppointmentsGet(
        authReq(
          `http://localhost/api/clinic/appointments?date=2026-12-21&vet_id=${vetRenz.user_id}`,
          vetRenzToken
        )
      );
      assert.equal(vetQueueFilteredRes.status, 200);
      const vetQueueFiltered = (await vetQueueFilteredRes.json()) as {
        appointments: Array<{ attending_vet_id: number | null }>;
      };
      assert.ok(vetQueueFiltered.appointments.length >= 1);
      assert.equal(
        vetQueueFiltered.appointments.every((a) => a.attending_vet_id === vetRenz.user_id),
        true
      );
    });
  });

  describe('9. Complete Fix Suite: Multi-Pet Booking, Custom Services, Continuous AI Chat, Per-User Alerts & Paginated Audit', () => {
    it('supports deduplicated multi-pet booking, cross-owner 403, Other service validation, continuous AI session across pet switches, per-recipient notifications, and paginated audit', async () => {
      const db = await getDb();

      // Create second pet for Maria + fetch Carlos pet for cross-owner check
      const pet2Res = await petsPost(
        authReq('http://localhost/api/pets', ownerMariaToken, {
          method: 'POST',
          body: JSON.stringify({
            name: 'Pocholo',
            species: 'Canine',
            breed: 'Shih Tzu',
            sex: 'Male',
            date_of_birth: '2023-05-01',
            current_weight_kg: 5.2,
          }),
        })
      );
      assert.equal(pet2Res.status, 201);
      const pocholo = (await pet2Res.json()) as Pet;
      const carlosPet = await db.get<Pet>(
        `SELECT * FROM pets WHERE owner_id = ? LIMIT 1`,
        [ownerCarlos.user_id]
      );
      assert.ok(carlosPet);

      const tuesdaySlots = await getClinicSlotsForDate(1, '2026-12-22');
      const openSlot = tuesdaySlots?.slots.find((s) => s.available)?.time_slot || '09:30';

      // Missing custom_service_type when service_type is 'Other' -> 400
      const missingCustomRes = await appointmentsPost(
        authReq('http://localhost/api/appointments', ownerMariaToken, {
          method: 'POST',
          body: JSON.stringify({
            pet_ids: [mariaPet.pet_id, pocholo.pet_id],
            clinic_id: 1,
            service_type: 'Other',
            schedule_date: '2026-12-22',
            time_slot: openSlot,
          }),
        })
      );
      assert.equal(missingCustomRes.status, 400);
      const missingCustomJson = (await missingCustomRes.json()) as { fieldErrors?: Record<string, string> };
      assert.ok(missingCustomJson.fieldErrors?.custom_service_type);

      // Cross-owner pet in pet_ids -> 403
      const crossOwnerRes = await appointmentsPost(
        authReq('http://localhost/api/appointments', ownerMariaToken, {
          method: 'POST',
          body: JSON.stringify({
            pet_ids: [mariaPet.pet_id, carlosPet.pet_id],
            clinic_id: 1,
            service_type: 'Vaccination',
            schedule_date: '2026-12-22',
            time_slot: openSlot,
          }),
        })
      );
      assert.equal(crossOwnerRes.status, 403);

      // Valid multi-pet booking with duplicate ID deduplication + Other custom service name
      const multiBookRes = await appointmentsPost(
        authReq('http://localhost/api/appointments', ownerMariaToken, {
          method: 'POST',
          body: JSON.stringify({
            pet_ids: [mariaPet.pet_id, mariaPet.pet_id, pocholo.pet_id],
            clinic_id: 1,
            service_type: 'Other',
            custom_service_type: 'Laser Ear Cleaning',
            schedule_date: '2026-12-22',
            time_slot: openSlot,
            chief_complaint: 'Routine bilateral check for both dogs',
          }),
        })
      );
      const multiBookBody = await multiBookRes.json();
      assert.equal(
        multiBookRes.status,
        201,
        `Expected 201 for multi-pet booking, got ${multiBookRes.status}: ${JSON.stringify(multiBookBody)}`
      );
      const multiAppt = multiBookBody as {
        appt_id: number;
        service_type: string;
        pet_ids?: number[];
        pet_names?: string[];
      };
      assert.equal(multiAppt.service_type, 'Laser Ear Cleaning');
      assert.deepEqual(multiAppt.pet_ids, [mariaPet.pet_id, pocholo.pet_id]);
      assert.equal(multiAppt.pet_names?.length, 2);

      // AI Care Assistant continuous session across pet switching
      const turn1Res = await assistantPost(
        authReq('http://localhost/api/assistant', ownerMariaToken, {
          method: 'POST',
          body: JSON.stringify({
            pet_id: mariaPet.pet_id,
            pet_ids: [mariaPet.pet_id],
            message: 'Can dogs eat plain boiled pumpkin for mild stool softening?',
            history: [],
          }),
        })
      );
      assert.equal(turn1Res.status, 200);
      const turn1Data = (await turn1Res.json()) as { session: { sessionId: string; stateVersion: number } };
      const sharedSessionId = turn1Data.session.sessionId;

      // Switch pet context via PATCH UPDATE_PET_CONTEXT without creating a new session
      const switchRes = await assistantSessionPatch(
        authReq(`http://localhost/api/assistant/sessions/${sharedSessionId}`, ownerMariaToken, {
          method: 'PATCH',
          body: JSON.stringify({
            action: 'UPDATE_PET_CONTEXT',
            state_version: turn1Data.session.stateVersion,
            pet_ids: [mariaPet.pet_id, pocholo.pet_id],
          }),
        }),
        { params: Promise.resolve({ id: sharedSessionId }) }
      );
      assert.equal(switchRes.status, 200);

      // Send Turn 2 on SAME sessionId with new pet selected
      const turn2Res = await assistantPost(
        authReq('http://localhost/api/assistant', ownerMariaToken, {
          method: 'POST',
          body: JSON.stringify({
            session_id: sharedSessionId,
            pet_id: pocholo.pet_id,
            pet_ids: [mariaPet.pet_id, pocholo.pet_id],
            message: 'How much pumpkin per day for Pocholo who weighs 5 kg?',
            history: [{ role: 'user', content: 'Can dogs eat plain boiled pumpkin?' }],
          }),
        })
      );
      assert.equal(turn2Res.status, 200);
      const turn2Data = (await turn2Res.json()) as { session: { sessionId: string } };
      assert.equal(turn2Data.session.sessionId, sharedSessionId, 'Switching pets must preserve active sessionId');

      const sessionVerifyRes = await assistantSessionGet(
        authReq(`http://localhost/api/assistant/sessions/${sharedSessionId}`, ownerMariaToken),
        { params: Promise.resolve({ id: sharedSessionId }) }
      );
      assert.equal(sessionVerifyRes.status, 200);
      const sessionVerify = (await sessionVerifyRes.json()) as {
        logs: Array<{ userPrompt: string | null }>;
      };
      assert.equal(sessionVerify.logs.length, 2, 'Both turns preserved in single continuous session');

      // Per-recipient notification isolation: User A read/dismiss leaves User B unread intact
      const sharedClinicAlert = await createAlertNotification(db, {
        dedupeKey: 'm9-shared-clinic1-alert',
        targetRole: 'clinic',
        clinicId: 1,
        category: 'pending_appointment',
        severity: 'medium',
        title: 'Check-In Waiting',
        message: 'Multi-pet walk-in ready at front desk',
      });
      const vetReadRes = await alertPatch(
        authReq(`http://localhost/api/alerts/${sharedClinicAlert.alertId}`, vetRenzToken, {
          method: 'PATCH',
          body: JSON.stringify({ action: 'read' }),
        }),
        { params: Promise.resolve({ id: String(sharedClinicAlert.alertId) }) }
      );
      assert.equal(vetReadRes.status, 200);

      const vetAfterList = (
        await (await alertsGet(authReq('http://localhost/api/alerts?status=all', vetRenzToken))).json()
      ) as AlertNotification[];
      const staffAfterList = (
        await (await alertsGet(authReq('http://localhost/api/alerts?status=all', staffMarcoToken))).json()
      ) as AlertNotification[];
      assert.equal(vetAfterList.find((a) => a.alert_id === sharedClinicAlert.alertId)?.is_read, true);
      assert.equal(staffAfterList.find((a) => a.alert_id === sharedClinicAlert.alertId)?.is_read, false);

      // Update pet profile -> server-paginated audit history returns clean before/after diffs & excludes AI chat logs
      const petPatchRes = await petDetailPatch(
        authReq(`http://localhost/api/pets/${pocholo.pet_id}`, ownerMariaToken, {
          method: 'PATCH',
          body: JSON.stringify({
            name: pocholo.name,
            species: pocholo.species,
            breed: pocholo.breed,
            sex: pocholo.sex,
            date_of_birth: pocholo.date_of_birth,
            current_weight_kg: 5.7,
            allergies: 'Chicken / Poultry',
          }),
        }),
        { params: Promise.resolve({ id: String(pocholo.pet_id) }) }
      );
      assert.equal(petPatchRes.status, 200);

      const paginatedAuditRes = await auditLogsGet(
        authReq(
          `http://localhost/api/audit-logs?paginated=true&page=1&page_size=2&pet_id=${pocholo.pet_id}`,
          adminToken
        )
      );
      assert.equal(paginatedAuditRes.status, 200);
      const paginatedAudit = (await paginatedAuditRes.json()) as AuditLogPaginatedResponse;
      assert.equal(paginatedAudit.page, 1);
      assert.equal(paginatedAudit.page_size, 2);
      assert.ok(paginatedAudit.total >= 1);
      const updatedEntry = paginatedAudit.items.find(
        (e) => e.record_type === 'pet' && e.action === 'pet_updated'
      );
      assert.ok(updatedEntry?.previous_value_json && updatedEntry?.new_value_json);
      assert.equal(
        paginatedAudit.items.some((e) => e.record_type === 'ai_flag' || e.record_type === 'chat_context_access'),
        false
      );
    });
  });
});
