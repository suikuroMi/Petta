'use client';

import { PortalShell } from '@/components/portal-shell';
import { AuthGuard } from '@/components/auth-guard';
import { useAuth } from '@/lib/hooks/use-auth';

const CLINIC_NAV = [
  { label: 'Queue Dashboard', shortLabel: 'Queue', href: '/dashboard' },
  { label: 'Clinic Alerts', shortLabel: 'Alerts', href: '/alerts' },
  { label: 'Patient Ledger', shortLabel: 'Records', href: '/records' },
  { label: 'Capacity & Schedules', shortLabel: 'Schedule', href: '/schedule' },
  { label: 'Record History', shortLabel: 'History', href: '/history' },
];

const ADMIN_NAV = [
  { label: 'Clinic Governance', shortLabel: 'Clinics', href: '/clinics' },
  { label: 'AI Monitoring', shortLabel: 'AI Flags', href: '/ai-monitoring' },
  { label: 'Audit History', shortLabel: 'History', href: '/audit-history' },
  { label: 'Queue Monitor', shortLabel: 'Queue', href: '/dashboard' },
];

export default function ClinicLayout({ children }: { children: React.ReactNode }) {
  const { data: user } = useAuth();
  const isAdmin = user?.role === 'admin';

  return (
    <PortalShell
      portalTag={isAdmin ? 'ADMIN PORTAL' : 'CLINIC PORTAL'}
      navItems={isAdmin ? ADMIN_NAV : CLINIC_NAV}
    >
      <AuthGuard allowedRoles={['vet', 'staff', 'admin']}>{children}</AuthGuard>
    </PortalShell>
  );
}
