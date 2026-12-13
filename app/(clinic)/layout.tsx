'use client';

import { PortalNavbar } from '@/components/portal-navbar';
import { AuthGuard } from '@/components/auth-guard';
import { useAuth } from '@/lib/hooks/use-auth';

const CLINIC_NAV = [
  { label: 'Queue Dashboard', shortLabel: 'Queue', href: '/dashboard' },
  { label: 'AI Alerts', shortLabel: 'Alerts', href: '/alerts' },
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
    <div className="min-h-[100dvh] w-full max-w-[100vw] overflow-x-hidden flex flex-col bg-slate-50 text-slate-900">
      <PortalNavbar
        portalTag={isAdmin ? 'ADMIN PORTAL' : 'CLINIC PORTAL'}
        navItems={isAdmin ? ADMIN_NAV : CLINIC_NAV}
      />
      <main className="flex-1 pb-8 w-full max-w-[100vw] overflow-x-hidden">
        <AuthGuard allowedRoles={['vet', 'staff', 'admin']}>{children}</AuthGuard>
      </main>
    </div>
  );
}
