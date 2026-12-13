import { getDb, type DbExecutor } from '@/lib/db';
import { getAssignedActiveClinicIds } from '@/lib/services/clinic-access';
import type { AuditLogEntry, AuditLogPaginatedResponse, AuditRecordType, User } from '@/types';

export interface RecordAuditLogInput {
  recordType: AuditRecordType;
  recordId: string | number;
  action: string;
  previousValue?: unknown;
  newValue?: unknown;
  actor: Pick<User, 'user_id' | 'role'> | { user_id: number | null; role: string };
  clinicId?: number | null;
  petId?: number | null;
  metadata?: unknown;
}

export async function recordAuditLog(
  txOrDb: DbExecutor,
  input: RecordAuditLogInput
): Promise<number> {
  const res = await txOrDb.run(
    `INSERT INTO audit_logs (
      record_type, record_id, action, previous_value_json, new_value_json,
      actor_user_id, actor_role, clinic_id, pet_id, metadata_json
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      input.recordType,
      String(input.recordId),
      input.action,
      input.previousValue !== undefined && input.previousValue !== null
        ? JSON.stringify(input.previousValue)
        : null,
      input.newValue !== undefined && input.newValue !== null
        ? JSON.stringify(input.newValue)
        : null,
      input.actor.user_id ?? null,
      input.actor.role,
      input.clinicId ?? null,
      input.petId ?? null,
      input.metadata !== undefined && input.metadata !== null
        ? JSON.stringify(input.metadata)
        : null,
    ]
  );

  return res.lastInsertRowid;
}

export interface AuditLogFilters {
  recordType?: string;
  action?: string;
  clinicId?: number | null;
  petId?: number | null;
  actorUserId?: number | null;
  dateFrom?: string;
  dateTo?: string;
  q?: string;
  limit?: number;
  page?: number;
  pageSize?: number;
}

async function buildAuditWhereClause(
  db: DbExecutor,
  actor: User,
  filters: AuditLogFilters
): Promise<{ whereSql: string; params: Array<string | number>; empty: boolean }> {
  const clauses: string[] = [];
  const params: Array<string | number> = [];

  // Never expose raw AI chat monitoring spam (`ai_flag`) or transcript reveal entries in record history
  clauses.push(`a.record_type NOT IN ('ai_flag', 'chat_context_access')`);

  if (actor.role === 'owner') {
    clauses.push(
      `(a.pet_id IN (SELECT pet_id FROM pets WHERE owner_id = ?) OR (a.actor_user_id = ? AND a.record_type IN ('appointment', 'pet')))`
    );
    params.push(actor.user_id, actor.user_id);
    clauses.push(
      `a.record_type IN ('pet', 'weight_record', 'medical_record', 'vaccination_record', 'appointment')`
    );
  } else if (actor.role === 'vet' || actor.role === 'staff') {
    const clinicIds = await getAssignedActiveClinicIds(db, actor);
    if (clinicIds.length === 0) {
      return { whereSql: '', params: [], empty: true };
    }
    const placeholders = clinicIds.map(() => '?').join(', ');
    clauses.push(`a.clinic_id IN (${placeholders})`);
    params.push(...clinicIds);
    // Clinic personnel see medical, pet, appointment, clinic, and assignment history (no AI moderation records)
    clauses.push(`a.record_type != 'ai_flag_review'`);
  }

  if (filters.recordType && filters.recordType !== 'all') {
    clauses.push(`a.record_type = ?`);
    params.push(filters.recordType);
  }

  if (filters.action && filters.action !== 'all') {
    clauses.push(`LOWER(a.action) LIKE ?`);
    params.push(`%${filters.action.toLowerCase()}%`);
  }

  if (filters.clinicId) {
    clauses.push(`a.clinic_id = ?`);
    params.push(filters.clinicId);
  }

  if (filters.petId) {
    clauses.push(`a.pet_id = ?`);
    params.push(filters.petId);
  }

  if (actor.role === 'admin' && filters.actorUserId) {
    clauses.push(`a.actor_user_id = ?`);
    params.push(filters.actorUserId);
  }

  if (filters.dateFrom) {
    clauses.push(`SUBSTR(CAST(a.created_at AS TEXT), 1, 10) >= ?`);
    params.push(filters.dateFrom);
  }

  if (filters.dateTo) {
    clauses.push(`SUBSTR(CAST(a.created_at AS TEXT), 1, 10) <= ?`);
    params.push(filters.dateTo);
  }

  const q = (filters.q || '').trim().toLowerCase();
  if (q) {
    const pattern = `%${q}%`;
    clauses.push(
      `(LOWER(CAST(a.record_id AS TEXT)) LIKE ? OR LOWER(a.record_type) LIKE ? OR REPLACE(LOWER(a.record_type), '_', ' ') LIKE ? OR LOWER(a.action) LIKE ? OR REPLACE(LOWER(a.action), '_', ' ') LIKE ? OR LOWER(COALESCE(u.full_name, '')) LIKE ? OR LOWER(COALESCE(p.name, '')) LIKE ? OR LOWER(COALESCE(c.clinic_name, '')) LIKE ? OR LOWER(COALESCE(a.new_value_json, '')) LIKE ? OR LOWER(COALESCE(a.previous_value_json, '')) LIKE ?)`
    );
    params.push(
      pattern,
      pattern,
      pattern,
      pattern,
      pattern,
      pattern,
      pattern,
      pattern,
      pattern,
      pattern
    );
  }

  const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
  return { whereSql, params, empty: false };
}

export async function listAuditLogs(
  actor: User,
  filters: AuditLogFilters = {},
  dbOverride?: DbExecutor
): Promise<AuditLogEntry[]> {
  const db = dbOverride ?? (await getDb());
  const { whereSql, params, empty } = await buildAuditWhereClause(db, actor, filters);
  if (empty) return [];

  const parsedLimit = Number(filters.limit ?? 100);
  const limit = Math.min(
    200,
    Math.max(1, Number.isFinite(parsedLimit) && parsedLimit > 0 ? Math.floor(parsedLimit) : 100)
  );

  return db.all<AuditLogEntry>(
    `SELECT
       a.*,
       u.full_name as actor_name,
       c.clinic_name,
       p.name as pet_name
     FROM audit_logs a
     LEFT JOIN users u ON u.user_id = a.actor_user_id
     LEFT JOIN clinics c ON c.clinic_id = a.clinic_id
     LEFT JOIN pets p ON p.pet_id = a.pet_id
     ${whereSql}
     ORDER BY a.created_at DESC, a.audit_id DESC
     LIMIT ?`,
    [...params, limit]
  );
}

export async function listAuditLogsPaginated(
  actor: User,
  filters: AuditLogFilters = {},
  dbOverride?: DbExecutor
): Promise<AuditLogPaginatedResponse> {
  const db = dbOverride ?? (await getDb());
  const parsedPage = Number(filters.page ?? 1);
  const parsedPageSize = Number(filters.pageSize ?? filters.limit ?? 15);
  const pageSize = Math.min(
    50,
    Math.max(1, Number.isFinite(parsedPageSize) && parsedPageSize > 0 ? Math.floor(parsedPageSize) : 15)
  );

  const { whereSql, params, empty } = await buildAuditWhereClause(db, actor, filters);
  if (empty) {
    return {
      items: [],
      total: 0,
      page: 1,
      page_size: pageSize,
      total_pages: 1,
      summary: { total: 0, created: 0, updated: 0, status_changed: 0 },
    };
  }

  const counts = await db.get<{
    total: number | string;
    created_cnt: number | string;
    updated_cnt: number | string;
    status_cnt: number | string;
  }>(
    `SELECT
       COUNT(*) as total,
       COALESCE(SUM(CASE WHEN LOWER(a.action) LIKE '%created%' OR LOWER(a.action) LIKE '%recorded%' OR LOWER(a.action) LIKE '%registered%' THEN 1 ELSE 0 END), 0) as created_cnt,
       COALESCE(SUM(CASE WHEN LOWER(a.action) LIKE '%updated%' THEN 1 ELSE 0 END), 0) as updated_cnt,
       COALESCE(SUM(CASE WHEN LOWER(a.action) LIKE '%status%' OR LOWER(a.action) LIKE '%rescheduled%' OR LOWER(a.action) LIKE '%ended%' OR LOWER(a.action) LIKE '%resolved%' OR LOWER(a.action) LIKE '%flag_%' THEN 1 ELSE 0 END), 0) as status_cnt
     FROM audit_logs a
     LEFT JOIN users u ON u.user_id = a.actor_user_id
     LEFT JOIN clinics c ON c.clinic_id = a.clinic_id
     LEFT JOIN pets p ON p.pet_id = a.pet_id
     ${whereSql}`,
    params
  );

  const total = Number(counts?.total ?? 0);
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const safePage = Math.min(
    totalPages,
    Math.max(1, Number.isFinite(parsedPage) && parsedPage > 0 ? Math.floor(parsedPage) : 1)
  );
  const offset = (safePage - 1) * pageSize;

  const items = await db.all<AuditLogEntry>(
    `SELECT
       a.*,
       u.full_name as actor_name,
       c.clinic_name,
       p.name as pet_name
     FROM audit_logs a
     LEFT JOIN users u ON u.user_id = a.actor_user_id
     LEFT JOIN clinics c ON c.clinic_id = a.clinic_id
     LEFT JOIN pets p ON p.pet_id = a.pet_id
     ${whereSql}
     ORDER BY a.created_at DESC, a.audit_id DESC
     LIMIT ? OFFSET ?`,
    [...params, pageSize, offset]
  );

  return {
    items: items.map((row) => ({ ...row, audit_id: Number(row.audit_id) })),
    total,
    page: safePage,
    page_size: pageSize,
    total_pages: totalPages,
    summary: {
      total,
      created: Number(counts?.created_cnt ?? 0),
      updated: Number(counts?.updated_cnt ?? 0),
      status_changed: Number(counts?.status_cnt ?? 0),
    },
  };
}
