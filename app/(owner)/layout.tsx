'use client';

import { PortalShell } from '@/components/portal-shell';
import { AuthGuard } from '@/components/auth-guard';

const OWNER_NAV = [
  { label: 'Dashboard', shortLabel: 'Home', href: '/overview' },
  { label: 'My Pets', shortLabel: 'Pets', href: '/pets' },
  { label: 'Appointments', shortLabel: 'Visits', href: '/appointments' },
  { label: 'Care Assistant', shortLabel: 'AI Care', href: '/assistant' },
];

export default function OwnerLayout({ children }: { children: React.ReactNode }) {
  return (
    <PortalShell portalTag="OWNER PORTAL" navItems={OWNER_NAV}>
      <AuthGuard allowedRoles={['owner']}>{children}</AuthGuard>
    </PortalShell>
  );
}
