import { getDb, type DbExecutor } from '@/lib/db';
import { recordAuditLog } from '@/lib/services/audit-log';
import { getAssignedActiveClinicIds, userCanAccessPet } from '@/lib/services/clinic-access';
import type {
  AiFlagSeverity,
  AlertCategory,
  AlertNotification,
  AlertReviewStatus,
  AlertTargetRole,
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
  targetRole?: AlertTargetRole | null;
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

const AI_ALERT_CATEGORIES: AlertCategory[] = [
  'critical_ai_medical',
  'urgent_medical_concern',
  'ai_moderation_review',
];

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
             target_role = COALESCE(?, target_role),
             updated_at = CURRENT_TIMESTAMP
         WHERE alert_id = ?`,
        [
          nextSeverity,
          input.title,
          input.message,
          input.flagId ?? null,
          input.targetRole ?? null,
          existingAlertId,
        ]
      );

      return { alertId: existingAlertId, created: false };
    }
  }

  const resolvedTargetRole: AlertTargetRole | null =
    input.targetRole ??
    (AI_ALERT_CATEGORIES.includes(input.category)
      ? 'admin'
      : input.recipientUserId
      ? 'owner'
      : input.clinicId
      ? 'clinic'
      : null);

  const res = await txOrDb.run(
    `INSERT INTO notification_records (
      dedupe_key, target_role, recipient_user_id, clinic_id, pet_id, appt_id,
      flag_id, session_id, assigned_user_id, category, severity,
      title, message, review_status, is_unresolved
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'open', 1)`,
    [
      dedupeKey,
      resolvedTargetRole,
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
  const clauses: string[] = [`nrs.dismissed_at IS NULL`];
  const params: Array<string | number> = [actor.user_id];

  if (actor.role === 'owner') {
    clauses.push(
      `(nr.recipient_user_id = ? OR (nr.recipient_user_id IS NULL AND nr.target_role = 'owner' AND nr.pet_id IN (SELECT pet_id FROM pets WHERE owner_id = ?)))`
    );
    params.push(actor.user_id, actor.user_id);
    clauses.push(`nr.category IN ('pending_appointment', 'clinic_update')`);
    clauses.push(`(nr.target_role IS NULL OR nr.target_role = 'owner')`);
  } else if (actor.role === 'vet' || actor.role === 'staff') {
    const clinicIds = await getAssignedActiveClinicIds(db, actor);
    if (clinicIds.length === 0) return [];
    const placeholders = clinicIds.map(() => '?').join(', ');

    // Vets and staff NEVER see AI moderation flags or AI medical alerts
    clauses.push(`nr.category IN ('pending_appointment', 'clinic_update')`);
    clauses.push(`(nr.recipient_user_id IS NULL OR nr.recipient_user_id = ?)`);
    params.push(actor.user_id);

    if (actor.role === 'vet') {
      clauses.push(`(nr.target_role IS NULL OR nr.target_role IN ('vet', 'clinic'))`);
      clauses.push(
        `(nr.clinic_id IN (${placeholders}) OR nr.assigned_user_id = ? OR (nr.category = 'clinic_update' AND nr.clinic_id IS NULL))`
      );
      params.push(...clinicIds, actor.user_id);
    } else {
      clauses.push(`(nr.target_role IS NULL OR nr.target_role IN ('staff', 'clinic'))`);
      clauses.push(
        `(nr.clinic_id IN (${placeholders}) OR (nr.category = 'clinic_update' AND nr.clinic_id IS NULL))`
      );
      params.push(...clinicIds);
    }
  } else if (actor.role === 'admin') {
    clauses.push(`(nr.recipient_user_id IS NULL OR nr.recipient_user_id = ?)`);
    params.push(actor.user_id);
    clauses.push(
      `(nr.target_role = 'admin' OR nr.category = 'ai_moderation_review' OR (nr.category = 'clinic_update' AND nr.recipient_user_id IS NULL))`
    );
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

  const rows = await db.all<AlertNotification & { recipient_is_read?: number | null }>(
    `SELECT
       nr.*,
       COALESCE(nrs.is_read, 0) as recipient_is_read,
       c.clinic_name,
       p.name as pet_name,
       au.full_name as assigned_user_name,
       ack.full_name as acknowledged_by_name,
       res.full_name as resolved_by_name
     FROM notification_records nr
     LEFT JOIN notification_recipient_states nrs
       ON nrs.alert_id = nr.alert_id AND nrs.user_id = ?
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

  return rows.map((r) => ({
    ...r,
    alert_id: Number(r.alert_id),
    is_read: Boolean(r.recipient_is_read),
  }));
}

async function upsertRecipientState(
  tx: DbExecutor,
  alertId: number,
  userId: number,
  updates: {
    markRead?: boolean;
    markAcknowledged?: boolean;
    markDismissed?: boolean;
  },
  nowIso: string
) {
  const existingState = await tx.get<{ alert_id: number }>(
    `SELECT alert_id FROM notification_recipient_states WHERE alert_id = ? AND user_id = ?`,
    [alertId, userId]
  );

  if (!existingState) {
    await tx.run(
      `INSERT INTO notification_recipient_states (
        alert_id, user_id, is_read, read_at, acknowledged_at, dismissed_at
      ) VALUES (?, ?, ?, ?, ?, ?)`,
      [
        alertId,
        userId,
        updates.markRead || updates.markAcknowledged || updates.markDismissed ? 1 : 0,
        updates.markRead || updates.markAcknowledged ? nowIso : null,
        updates.markAcknowledged ? nowIso : null,
        updates.markDismissed ? nowIso : null,
      ]
    );
    return;
  }

  await tx.run(
    `UPDATE notification_recipient_states
     SET is_read = CASE WHEN ? = 1 THEN 1 ELSE is_read END,
         read_at = CASE WHEN ? = 1 THEN COALESCE(read_at, ?) ELSE read_at END,
         acknowledged_at = CASE WHEN ? = 1 THEN COALESCE(acknowledged_at, ?) ELSE acknowledged_at END,
         dismissed_at = CASE WHEN ? = 1 THEN COALESCE(dismissed_at, ?) ELSE dismissed_at END,
         updated_at = CURRENT_TIMESTAMP
     WHERE alert_id = ? AND user_id = ?`,
    [
      updates.markRead || updates.markAcknowledged || updates.markDismissed ? 1 : 0,
      updates.markRead || updates.markAcknowledged ? 1 : 0,
      nowIso,
      updates.markAcknowledged ? 1 : 0,
      nowIso,
      updates.markDismissed ? 1 : 0,
      nowIso,
      alertId,
      userId,
    ]
  );
}

export async function updateAlertStatus(
  alertId: number,
  action: 'read' | 'acknowledge' | 'dismiss' | 'resolve',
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
    if (action === 'resolve') {
      throw new AlertServiceError('Pet owners cannot resolve clinic or operational alerts', 403);
    }
    if (!['pending_appointment', 'clinic_update'].includes(existing.category)) {
      throw new AlertServiceError('This alert is not accessible to pet owners', 403);
    }
    if (existing.recipient_user_id && Number(existing.recipient_user_id) !== actor.user_id) {
      throw new AlertServiceError('You can only update notifications addressed to your account', 403);
    }
    const ownsTarget =
      (existing.recipient_user_id && Number(existing.recipient_user_id) === actor.user_id) ||
      (existing.target_role === 'owner' &&
        existing.pet_id &&
        (await userCanAccessPet(db, actor, Number(existing.pet_id))));
    if (!ownsTarget) {
      throw new AlertServiceError('You can only update notifications for your own account or pets', 403);
    }
  } else if (actor.role === 'vet' || actor.role === 'staff') {
    if (AI_ALERT_CATEGORIES.includes(existing.category) || existing.target_role === 'admin') {
      throw new AlertServiceError(
        'AI moderation alerts are restricted to System Administrators',
        403
      );
    }
    if (existing.recipient_user_id && Number(existing.recipient_user_id) !== actor.user_id) {
      throw new AlertServiceError('You cannot modify private notifications belonging to another user', 403);
    }
    if (existing.target_role && !['clinic', actor.role].includes(existing.target_role)) {
      throw new AlertServiceError('This notification is not assigned to your role', 403);
    }
    const clinicIds = await getAssignedActiveClinicIds(db, actor);
    if (clinicIds.length === 0) {
      throw new AlertServiceError('You do not have permission for alerts in this clinic', 403);
    }
    const hasAccess = existing.clinic_id
      ? clinicIds.includes(Number(existing.clinic_id))
      : existing.assigned_user_id
      ? Number(existing.assigned_user_id) === actor.user_id
      : existing.category === 'clinic_update';
    if (!hasAccess) {
      throw new AlertServiceError('You do not have permission for alerts in this clinic', 403);
    }
  } else if (actor.role === 'admin') {
    if (existing.recipient_user_id && Number(existing.recipient_user_id) !== actor.user_id) {
      throw new AlertServiceError('Cannot modify another user private notification', 403);
    }
  }

  if ((action === 'acknowledge' || action === 'resolve') && existing.review_status === 'resolved') {
    throw new AlertServiceError('Resolved alerts are preserved in history and cannot be reopened', 409);
  }

  const nowIso = new Date().toISOString();

  await db.transaction(async (tx) => {
    if (action === 'read') {
      await upsertRecipientState(tx, alertId, actor.user_id, { markRead: true }, nowIso);
    } else if (action === 'dismiss') {
      await upsertRecipientState(
        tx,
        alertId,
        actor.user_id,
        { markRead: true, markDismissed: true },
        nowIso
      );
    } else if (action === 'acknowledge') {
      await upsertRecipientState(
        tx,
        alertId,
        actor.user_id,
        { markRead: true, markAcknowledged: true },
        nowIso
      );
      if (actor.role !== 'owner' && existing.review_status === 'open') {
        await tx.run(
          `UPDATE notification_records
           SET review_status = 'acknowledged',
               acknowledged_by = COALESCE(acknowledged_by, ?),
               acknowledged_at = COALESCE(acknowledged_at, ?),
               updated_at = CURRENT_TIMESTAMP
           WHERE alert_id = ?`,
          [actor.user_id, nowIso, alertId]
        );
      }
    } else {
      await upsertRecipientState(
        tx,
        alertId,
        actor.user_id,
        { markRead: true, markAcknowledged: true },
        nowIso
      );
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

      await recordAuditLog(tx, {
        recordType: 'alert_notification',
        recordId: alertId,
        action: 'alert_resolved',
        previousValue: { review_status: existing.review_status },
        newValue: { review_status: 'resolved' },
        actor,
        clinicId: existing.clinic_id ?? null,
        petId: existing.pet_id ?? null,
      });
    }
  });

  const updated = await db.get<AlertNotification & { recipient_is_read?: number | null }>(
    `SELECT
       nr.*,
       COALESCE(nrs.is_read, 0) as recipient_is_read,
       c.clinic_name,
       p.name as pet_name,
       au.full_name as assigned_user_name,
       ack.full_name as acknowledged_by_name,
       res.full_name as resolved_by_name
     FROM notification_records nr
     LEFT JOIN notification_recipient_states nrs
       ON nrs.alert_id = nr.alert_id AND nrs.user_id = ?
     LEFT JOIN clinics c ON c.clinic_id = nr.clinic_id
     LEFT JOIN pets p ON p.pet_id = nr.pet_id
     LEFT JOIN users au ON au.user_id = nr.assigned_user_id
     LEFT JOIN users ack ON ack.user_id = nr.acknowledged_by
     LEFT JOIN users res ON res.user_id = nr.resolved_by
     WHERE nr.alert_id = ?`,
    [actor.user_id, alertId]
  );

  if (!updated) throw new AlertServiceError('Failed to reload alert notification', 500);
  return {
    ...updated,
    alert_id: Number(updated.alert_id),
    is_read: Boolean(updated.recipient_is_read),
  };
}
