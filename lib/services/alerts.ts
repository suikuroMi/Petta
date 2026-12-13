import { getDb, type DbExecutor } from '@/lib/db';
import { recordAuditLog } from '@/lib/services/audit-log';
import { getAssignedActiveClinicIds, userCanAccessPet } from '@/lib/services/clinic-access';
import type {
  AiFlagSeverity,
  AlertCategory,
  AlertNotification,
  AlertReviewStatus,
  User,
} from '@/types';

export class AlertServiceError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.name = 'AlertServiceError';
    this.status = status;
  }
}

export interface CreateAlertInput {
  dedupeKey?: string | null;
  recipientUserId?: number | null;
  clinicId?: number | null;
  petId?: number | null;
  apptId?: number | null;
  flagId?: number | null;
  sessionId?: string | null;
  assignedUserId?: number | null;
  category: AlertCategory;
  severity: AiFlagSeverity;
  title: string;
  message: string;
}

const SEVERITY_WEIGHT: Record<AiFlagSeverity, number> = {
  critical: 4,
  high: 3,
  medium: 2,
  low: 1,
};

/**
 * Creates a deduplicated alert record in `notification_records`.
 * If an unresolved alert (`open` or `acknowledged`) already exists with the same `dedupeKey`,
 * it updates the existing alert's message/severity if escalated rather than creating duplicates.
 */
export async function createAlertNotification(
  txOrDb: DbExecutor,
  input: CreateAlertInput
): Promise<{ alertId: number; created: boolean }> {
  const dedupeKey = input.dedupeKey?.trim() || null;

  if (dedupeKey) {
    const existing = await txOrDb.get<{
      alert_id: number | string;
      severity: AiFlagSeverity;
      review_status: AlertReviewStatus;
    }>(
      `SELECT alert_id, severity, review_status
       FROM notification_records
       WHERE dedupe_key = ? AND is_unresolved = 1
       LIMIT 1`,
      [dedupeKey]
    );

    if (existing) {
      const existingAlertId = Number(existing.alert_id);
      const nextSeverity =
        SEVERITY_WEIGHT[input.severity] > SEVERITY_WEIGHT[existing.severity]
          ? input.severity
          : existing.severity;

      await txOrDb.run(
        `UPDATE notification_records
         SET severity = ?,
             title = ?,
             message = ?,
             flag_id = COALESCE(?, flag_id),
             updated_at = CURRENT_TIMESTAMP
         WHERE alert_id = ?`,
        [nextSeverity, input.title, input.message, input.flagId ?? null, existingAlertId]
      );

      return { alertId: existingAlertId, created: false };
    }
  }

  const res = await txOrDb.run(
    `INSERT INTO notification_records (
      dedupe_key, recipient_user_id, clinic_id, pet_id, appt_id,
      flag_id, session_id, assigned_user_id, category, severity,
      title, message, review_status, is_unresolved
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'open', 1)`,
    [
      dedupeKey,
      input.recipientUserId ?? null,
      input.clinicId ?? null,
      input.petId ?? null,
      input.apptId ?? null,
      input.flagId ?? null,
      input.sessionId ?? null,
      input.assignedUserId ?? null,
      input.category,
      input.severity,
      input.title,
      input.message,
    ]
  );

  return { alertId: res.lastInsertRowid, created: true };
}

export async function listAlerts(
  actor: User,
  filters: {
    status?: string;
    category?: string;
    severity?: string;
    clinicId?: number | null;
    limit?: number;
  } = {},
  dbOverride?: DbExecutor
): Promise<AlertNotification[]> {
  const db = dbOverride ?? (await getDb());
  const clauses: string[] = [];
  const params: Array<string | number> = [];

  if (actor.role === 'owner') {
    clauses.push(
      `(nr.recipient_user_id = ? OR nr.pet_id IN (SELECT pet_id FROM pets WHERE owner_id = ?))`
    );
    params.push(actor.user_id, actor.user_id);
    clauses.push(`nr.category IN ('pending_appointment', 'clinic_update')`);
  } else if (actor.role === 'vet' || actor.role === 'staff') {
    const clinicIds = await getAssignedActiveClinicIds(db, actor);
    if (clinicIds.length === 0) return [];
    const placeholders = clinicIds.map(() => '?').join(', ');
    clauses.push(
      `(nr.clinic_id IN (${placeholders}) OR nr.assigned_user_id = ? OR (nr.category = 'clinic_update' AND nr.clinic_id IS NULL) OR (nr.clinic_id IS NULL AND nr.pet_id IN (
        SELECT pet_id FROM appointments WHERE clinic_id IN (${placeholders})
        UNION
        SELECT pet_id FROM medical_records WHERE clinic_id IN (${placeholders})
        UNION
        SELECT pet_id FROM pet_weight_records WHERE clinic_id IN (${placeholders})
      )))`
    );
    clauses.push(
      `(nr.category != 'ai_moderation_review' OR EXISTS (
        SELECT 1 FROM ai_chat_flags acf
        WHERE acf.flag_id = nr.flag_id
          AND acf.category IN ('critical', 'urgent_medical_concern', 'medical_concern', 'misinformation_risk', 'needs_human_review')
      ))`
    );
    params.push(...clinicIds, actor.user_id, ...clinicIds, ...clinicIds, ...clinicIds);
  }

  if (filters.status && filters.status !== 'all') {
    if (filters.status === 'unresolved') {
      clauses.push(`nr.is_unresolved = 1`);
    } else {
      clauses.push(`nr.review_status = ?`);
      params.push(filters.status);
    }
  }

  if (filters.category && filters.category !== 'all') {
    clauses.push(`nr.category = ?`);
    params.push(filters.category);
  }

  if (filters.severity && filters.severity !== 'all') {
    clauses.push(`nr.severity = ?`);
    params.push(filters.severity);
  }

  if (filters.clinicId) {
    clauses.push(`nr.clinic_id = ?`);
    params.push(filters.clinicId);
  }

  const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
  const parsedLimit = Number(filters.limit ?? 100);
  const limit = Math.min(
    200,
    Math.max(1, Number.isFinite(parsedLimit) && parsedLimit > 0 ? Math.floor(parsedLimit) : 100)
  );

  return db.all<AlertNotification>(
    `SELECT
       nr.*,
       c.clinic_name,
       p.name as pet_name,
       au.full_name as assigned_user_name,
       ack.full_name as acknowledged_by_name,
       res.full_name as resolved_by_name
     FROM notification_records nr
     LEFT JOIN clinics c ON c.clinic_id = nr.clinic_id
     LEFT JOIN pets p ON p.pet_id = nr.pet_id
     LEFT JOIN users au ON au.user_id = nr.assigned_user_id
     LEFT JOIN users ack ON ack.user_id = nr.acknowledged_by
     LEFT JOIN users res ON res.user_id = nr.resolved_by
     ${whereSql}
     ORDER BY
       CASE nr.review_status
         WHEN 'open' THEN 0
         WHEN 'acknowledged' THEN 1
         ELSE 2
       END ASC,
       CASE nr.severity
         WHEN 'critical' THEN 0
         WHEN 'high' THEN 1
         WHEN 'medium' THEN 2
         ELSE 3
       END ASC,
       nr.created_at DESC,
       nr.alert_id DESC
     LIMIT ?`,
    [...params, limit]
  );
}

export async function updateAlertStatus(
  alertId: number,
  action: 'acknowledge' | 'resolve',
  actor: User
): Promise<AlertNotification> {
  if (!['owner', 'vet', 'staff', 'admin'].includes(actor.role)) {
    throw new AlertServiceError('Unauthorized alert action', 403);
  }

  const db = await getDb();
  const existing = await db.get<AlertNotification>(
    `SELECT * FROM notification_records WHERE alert_id = ?`,
    [alertId]
  );

  if (!existing) {
    throw new AlertServiceError('Alert notification not found', 404);
  }

  if (actor.role === 'owner') {
    if (action !== 'acknowledge') {
      throw new AlertServiceError('Pet owners cannot resolve clinic or AI moderation alerts', 403);
    }
    if (!['pending_appointment', 'clinic_update'].includes(existing.category)) {
      throw new AlertServiceError('This clinical alert requires clinic review', 403);
    }
    const ownsTarget =
      (existing.recipient_user_id && Number(existing.recipient_user_id) === actor.user_id) ||
      (existing.pet_id ? await userCanAccessPet(db, actor, Number(existing.pet_id)) : false);
    if (!ownsTarget) {
      throw new AlertServiceError('You can only dismiss notices for your own account or pets', 403);
    }
  } else if (actor.role !== 'admin') {
    const clinicIds = await getAssignedActiveClinicIds(db, actor);
    if (clinicIds.length === 0) {
      throw new AlertServiceError('You do not have permission for alerts in this clinic', 403);
    }
    if (existing.category === 'ai_moderation_review' && existing.flag_id) {
      const linkedFlag = await db.get<{ category: string }>(
        `SELECT category FROM ai_chat_flags WHERE flag_id = ?`,
        [existing.flag_id]
      );
      if (
        !linkedFlag ||
        !['critical', 'urgent_medical_concern', 'medical_concern', 'misinformation_risk', 'needs_human_review'].includes(
          linkedFlag.category
        )
      ) {
        throw new AlertServiceError(
          'Non-medical AI moderation alerts must be reviewed by a System Administrator',
          403
        );
      }
    } else if (existing.category === 'ai_moderation_review') {
      throw new AlertServiceError(
        'Non-medical AI moderation alerts must be reviewed by a System Administrator',
        403
      );
    }

    const hasAccess = existing.clinic_id
      ? clinicIds.includes(Number(existing.clinic_id))
      : existing.pet_id
      ? await userCanAccessPet(db, actor, Number(existing.pet_id))
      : existing.category === 'clinic_update';
    if (!hasAccess) {
      throw new AlertServiceError('You do not have permission for alerts in this clinic', 403);
    }
  }

  if (existing.review_status === 'resolved') {
    throw new AlertServiceError('Resolved alerts are preserved in history and cannot be reopened', 409);
  }

  const nowIso = new Date().toISOString();

  await db.transaction(async (tx) => {
    if (action === 'acknowledge') {
      await tx.run(
        `UPDATE notification_records
         SET review_status = 'acknowledged',
             acknowledged_by = COALESCE(acknowledged_by, ?),
             acknowledged_at = COALESCE(acknowledged_at, ?),
             updated_at = CURRENT_TIMESTAMP
         WHERE alert_id = ?`,
        [actor.user_id, nowIso, alertId]
      );
    } else {
      await tx.run(
        `UPDATE notification_records
         SET review_status = 'resolved',
             is_unresolved = 0,
             acknowledged_by = COALESCE(acknowledged_by, ?),
             acknowledged_at = COALESCE(acknowledged_at, ?),
             resolved_by = ?,
             resolved_at = ?,
             updated_at = CURRENT_TIMESTAMP
         WHERE alert_id = ?`,
        [actor.user_id, nowIso, actor.user_id, nowIso, alertId]
      );
    }

    await recordAuditLog(tx, {
      recordType: 'alert_notification',
      recordId: alertId,
      action: action === 'acknowledge' ? 'alert_acknowledged' : 'alert_resolved',
      previousValue: { review_status: existing.review_status },
      newValue: {
        review_status: action === 'acknowledge' ? 'acknowledged' : 'resolved',
      },
      actor,
      clinicId: existing.clinic_id ?? null,
      petId: existing.pet_id ?? null,
    });
  });

  const updated = await db.get<AlertNotification>(
    `SELECT
       nr.*,
       c.clinic_name,
       p.name as pet_name,
       au.full_name as assigned_user_name,
       ack.full_name as acknowledged_by_name,
       res.full_name as resolved_by_name
     FROM notification_records nr
     LEFT JOIN clinics c ON c.clinic_id = nr.clinic_id
     LEFT JOIN pets p ON p.pet_id = nr.pet_id
     LEFT JOIN users au ON au.user_id = nr.assigned_user_id
     LEFT JOIN users ack ON ack.user_id = nr.acknowledged_by
     LEFT JOIN users res ON res.user_id = nr.resolved_by
     WHERE nr.alert_id = ?`,
    [alertId]
  );

  if (!updated) throw new AlertServiceError('Failed to reload alert notification', 500);
  return updated;
}
