import { NextResponse } from 'next/server';
import { getDb, type DbClient } from '@/lib/db';
import { forbiddenResponse, getSessionUser, unauthorizedResponse } from '@/lib/auth';
import { formatLocalDate } from '@/lib/slots';
import type { AdminOverviewStats } from '@/types';

export async function getAdminOverviewStats(dbOverride?: DbClient): Promise<AdminOverviewStats> {
  const db = dbOverride ?? (await getDb());
  const today = formatLocalDate(new Date());

  const userCounts = await db.get<{
    total: number | string;
    active_users: number | string;
    owners: number | string;
    vets: number | string;
    staff: number | string;
    admins: number | string;
  }>(
    `SELECT
       COUNT(*) as total,
       COALESCE(SUM(CASE WHEN COALESCE(is_active, 1) = 1 THEN 1 ELSE 0 END), 0) as active_users,
       COALESCE(SUM(CASE WHEN role = 'owner' THEN 1 ELSE 0 END), 0) as owners,
       COALESCE(SUM(CASE WHEN role = 'vet' THEN 1 ELSE 0 END), 0) as vets,
       COALESCE(SUM(CASE WHEN role = 'staff' THEN 1 ELSE 0 END), 0) as staff,
       COALESCE(SUM(CASE WHEN role = 'admin' THEN 1 ELSE 0 END), 0) as admins
     FROM users`
  );

  const clinicCounts = await db.get<{
    total: number | string;
    active: number | string;
    verified: number | string;
    unverified: number | string;
  }>(
    `SELECT
       COUNT(*) as total,
       COALESCE(SUM(CASE WHEN COALESCE(is_active, 1) = 1 THEN 1 ELSE 0 END), 0) as active,
       COALESCE(SUM(CASE WHEN verified = 1 THEN 1 ELSE 0 END), 0) as verified,
       COALESCE(SUM(CASE WHEN verified = 0 THEN 1 ELSE 0 END), 0) as unverified
     FROM clinics`
  );

  const petCount = await db.get<{ total: number | string }>(
    `SELECT COUNT(*) as total FROM pets`
  );

  const apptCounts = await db.get<{
    total: number | string;
    today_total: number | string;
    pending: number | string;
    confirmed: number | string;
    completed: number | string;
    cancelled: number | string;
  }>(
    `SELECT
       COUNT(*) as total,
       COALESCE(SUM(CASE WHEN schedule_date = ? AND status != 'Cancelled' THEN 1 ELSE 0 END), 0) as today_total,
       COALESCE(SUM(CASE WHEN status = 'Pending' THEN 1 ELSE 0 END), 0) as pending,
       COALESCE(SUM(CASE WHEN status IN ('Confirmed', 'Checked-In', 'In-Consultation') THEN 1 ELSE 0 END), 0) as confirmed,
       COALESCE(SUM(CASE WHEN status = 'Completed' THEN 1 ELSE 0 END), 0) as completed,
       COALESCE(SUM(CASE WHEN status = 'Cancelled' THEN 1 ELSE 0 END), 0) as cancelled
     FROM appointments`,
    [today]
  );

  const flagCounts = await db.get<{
    total_flags: number | string;
    critical_open: number | string;
    pending_review: number | string;
    resolved: number | string;
  }>(
    `SELECT
       COUNT(*) as total_flags,
       COALESCE(SUM(CASE WHEN severity = 'critical' AND review_status IN ('pending', 'confirmed') THEN 1 ELSE 0 END), 0) as critical_open,
       COALESCE(SUM(CASE WHEN review_status = 'pending' THEN 1 ELSE 0 END), 0) as pending_review,
       COALESCE(SUM(CASE WHEN review_status = 'resolved' THEN 1 ELSE 0 END), 0) as resolved
     FROM ai_chat_flags`
  );

  const alertCounts = await db.get<{
    open_alerts: number | string;
    critical_alerts: number | string;
  }>(
    `SELECT
       COALESCE(SUM(CASE WHEN review_status != 'resolved' THEN 1 ELSE 0 END), 0) as open_alerts,
       COALESCE(SUM(CASE WHEN review_status != 'resolved' AND severity = 'critical' THEN 1 ELSE 0 END), 0) as critical_alerts
     FROM notification_records`
  );

  const clinicActivityRows = await db.all<{
    clinic_id: number | string;
    clinic_name: string;
    location: string;
    is_active: number | string;
    verified: number | string;
    appointment_count: number | string;
    vet_count: number | string;
    staff_count: number | string;
  }>(
    `SELECT
       c.clinic_id,
       c.clinic_name,
       c.location,
       COALESCE(c.is_active, 1) as is_active,
       c.verified,
       (SELECT COUNT(*) FROM appointments a WHERE a.clinic_id = c.clinic_id AND a.status != 'Cancelled') as appointment_count,
       (SELECT COUNT(*) FROM veterinarian_clinic_assignments vca WHERE vca.clinic_id = c.clinic_id AND vca.is_active = 1) as vet_count,
       (SELECT COUNT(*) FROM clinic_staff_assignments csa WHERE csa.clinic_id = c.clinic_id AND csa.is_active = 1) as staff_count
     FROM clinics c
     ORDER BY appointment_count DESC, c.clinic_id ASC
     LIMIT 8`
  );

  return {
    today,
    users: {
      total: Number(userCounts?.total ?? 0),
      active_users: Number(userCounts?.active_users ?? 0),
      owners: Number(userCounts?.owners ?? 0),
      vets: Number(userCounts?.vets ?? 0),
      staff: Number(userCounts?.staff ?? 0),
      admins: Number(userCounts?.admins ?? 0),
    },
    clinics: {
      total: Number(clinicCounts?.total ?? 0),
      active: Number(clinicCounts?.active ?? 0),
      verified: Number(clinicCounts?.verified ?? 0),
      unverified: Number(clinicCounts?.unverified ?? 0),
    },
    pets: {
      total: Number(petCount?.total ?? 0),
    },
    appointments: {
      total: Number(apptCounts?.total ?? 0),
      today: Number(apptCounts?.today_total ?? 0),
      pending: Number(apptCounts?.pending ?? 0),
      confirmed: Number(apptCounts?.confirmed ?? 0),
      completed: Number(apptCounts?.completed ?? 0),
      cancelled: Number(apptCounts?.cancelled ?? 0),
    },
    ai_monitoring: {
      total_flags: Number(flagCounts?.total_flags ?? 0),
      critical_open: Number(flagCounts?.critical_open ?? 0),
      pending_review: Number(flagCounts?.pending_review ?? 0),
      resolved: Number(flagCounts?.resolved ?? 0),
    },
    alerts: {
      open_alerts: Number(alertCounts?.open_alerts ?? 0),
      critical_alerts: Number(alertCounts?.critical_alerts ?? 0),
    },
    clinic_activity: clinicActivityRows.map((r) => ({
      clinic_id: Number(r.clinic_id),
      clinic_name: r.clinic_name,
      location: r.location,
      is_active: Number(r.is_active) !== 0,
      verified: Number(r.verified) !== 0,
      appointment_count: Number(r.appointment_count),
      vet_count: Number(r.vet_count),
      staff_count: Number(r.staff_count),
    })),
  };
}

export async function GET(request: Request) {
  const user = await getSessionUser(request);
  if (!user) return unauthorizedResponse();
  if (user.role !== 'admin') {
    return forbiddenResponse('Only administrators can view system-wide analytics');
  }

  try {
    const stats = await getAdminOverviewStats();
    return NextResponse.json(stats);
  } catch (error) {
    console.error('Admin stats error:', error);
    return NextResponse.json({ message: 'Failed to load admin overview statistics' }, { status: 500 });
  }
}
