'use client';

import { PortalShell } from '@/components/portal-shell';
import { AuthGuard } from '@/components/auth-guard';

const ADMIN_NAV = [
  { label: 'Clinic Governance', shortLabel: 'Clinics', href: '/clinics' },
  { label: 'AI Monitoring', shortLabel: 'AI Flags', href: '/ai-monitoring' },
  { label: 'Audit History', shortLabel: 'History', href: '/audit-history' },
  { label: 'Queue Monitor', shortLabel: 'Queue', href: '/dashboard' },
];

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  return (
    <PortalShell portalTag="ADMIN PORTAL" navItems={ADMIN_NAV}>
      <AuthGuard allowedRoles={['admin']}>{children}</AuthGuard>
    </PortalShell>
  );
}
