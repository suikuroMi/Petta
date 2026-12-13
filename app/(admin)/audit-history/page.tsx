'use client';

import { AuditHistoryPanel } from '@/components/audit-history-panel';

export default function AdminAuditHistoryPage() {
  return (
    <div className="w-full max-w-6xl mx-auto px-[clamp(0.75rem,3vw,1.5rem)] py-[clamp(1rem,2.5vh,1.75rem)] space-y-5 overflow-x-hidden">
      <div>
        <h1 className="text-[clamp(1.25rem,4vw,1.75rem)] font-bold text-slate-900 leading-tight">
          System Audit &amp; Record History
        </h1>
        <p className="text-xs text-slate-500 mt-0.5">
          Immutable, server-paginated record history covering clinics, personnel accounts,
          assignments, medical records, weights, appointments, and moderation decisions (private AI
          conversations excluded).
        </p>
      </div>

      <AuditHistoryPanel />
    </div>
  );
}
