import type { MigrationQueryExecutor } from '@/lib/migrations/001-backfill-identifiers';

export async function backfillPrivacyAndMultiPets(
  tx: MigrationQueryExecutor
): Promise<undefined> {
  // 1. Backfill existing appointments into appointment_pets join table idempotently
  await tx.run(
    `INSERT INTO appointment_pets (appt_id, pet_id)
     SELECT a.appt_id, a.pet_id
     FROM appointments a
     WHERE NOT EXISTS (
       SELECT 1 FROM appointment_pets ap
       WHERE ap.appt_id = a.appt_id AND ap.pet_id = a.pet_id
     )`
  );

  // 2. Backfill role ownership on legacy notification_records:
  //    AI moderation / medical flag alerts belong strictly to System Admins ('admin'),
  //    owner notices belong to 'owner', clinic alerts belong to 'clinic'.
  await tx.run(
    `UPDATE notification_records
     SET target_role = 'admin', clinic_id = NULL
     WHERE category IN ('critical_ai_medical', 'urgent_medical_concern', 'ai_moderation_review')
       AND target_role IS NULL`
  );

  await tx.run(
    `UPDATE notification_records
     SET target_role = 'owner'
     WHERE category IN ('pending_appointment', 'clinic_update')
       AND recipient_user_id IS NOT NULL
       AND target_role IS NULL`
  );

  await tx.run(
    `UPDATE notification_records
     SET target_role = 'clinic'
     WHERE category IN ('pending_appointment', 'clinic_update')
       AND recipient_user_id IS NULL
       AND clinic_id IS NOT NULL
       AND target_role IS NULL`
  );

  // 3. Backfill review_classification on existing ai_chat_flags and ai_flag_reviews
  await tx.run(
    `UPDATE ai_chat_flags
     SET review_classification = CASE review_status
       WHEN 'confirmed' THEN 'confirmed_accurate'
       WHEN 'dismissed' THEN 'false_positive'
       WHEN 'resolved' THEN 'resolved'
       ELSE NULL
     END
     WHERE review_classification IS NULL AND review_status IN ('confirmed', 'dismissed', 'resolved')`
  );

  await tx.run(
    `UPDATE ai_flag_reviews
     SET review_classification = CASE decision_status
       WHEN 'confirmed' THEN 'confirmed_accurate'
       WHEN 'dismissed' THEN 'false_positive'
       WHEN 'resolved' THEN 'resolved'
       ELSE NULL
     END
     WHERE review_classification IS NULL`
  );

  return undefined;
}
