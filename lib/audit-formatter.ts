import { format } from 'date-fns';
import type { AuditLogEntry, AuditRecordType } from '@/types';

export type FormattedAuditCategory =
  | 'Created'
  | 'Updated'
  | 'Status Changed'
  | 'Deleted'
  | 'Moderation';

export interface FormattedAuditDiffRow {
  field: string;
  label: string;
  previous: string;
  updated: string;
  changed: boolean;
}

export interface FormattedAuditEntry {
  title: string;
  category: FormattedAuditCategory;
  recordLabel: string;
  summary: string;
  explanation: string;
  formattedTimestamp: string;
  changes: FormattedAuditDiffRow[];
  relatedIds: {
    petId: number | null;
    petName: string | null;
    clinicId: number | null;
    clinicName: string | null;
    apptId: string | null;
    medicalRecordId: string | null;
    staffOrVetRef: string | null;
  };
  metadataItems: Array<{ label: string; value: string }>;
}

const RECORD_TYPE_LABELS: Record<AuditRecordType, string> = {
  pet: 'Pet Profile',
  weight_record: 'Weight Record',
  medical_record: 'Medical Record',
  vaccination_record: 'Vaccination Record',
  appointment: 'Appointment',
  clinic: 'Clinic',
  user_account: 'User / Staff Account',
  staff_assignment: 'Staff Assignment',
  vet_assignment: 'Veterinarian Assignment',
  ai_flag: 'AI Flag',
  ai_flag_review: 'AI Moderation Decision',
  chat_context_access: 'Protected Context Access',
  alert_notification: 'System Alert',
};

const FIELD_LABELS: Record<string, string> = {
  name: 'Pet Name',
  species: 'Species',
  breed: 'Breed',
  sex: 'Sex',
  date_of_birth: 'Date of Birth',
  allergies: 'Allergies',
  current_weight_kg: 'Current Weight',
  weight_kg: 'Measured Weight',
  recorded_at: 'Measured Date & Time',
  notes: 'Notes',
  status: 'Status',
  schedule_date: 'Appointment Date',
  time_slot: 'Time Slot',
  service_type: 'Service Type',
  chief_complaint: 'Visit Notes / Complaint',
  attending_vet_id: 'Attending Veterinarian ID',
  vet_name: 'Attending Veterinarian',
  pet_ids: 'Pets Included',
  clinic_name: 'Clinic Name',
  location: 'Address / Location',
  email: 'Email Address',
  contact_number: 'Contact Number',
  operating_hours: 'Operating Hours',
  services_offered: 'Services Offered',
  is_active: 'Account / Clinic Active',
  verified: 'Clinic Verified',
  full_name: 'Full Name',
  phone_number: 'Phone Number',
  role: 'Role',
  role_title: 'Role Title',
  permissions_json: 'Permissions',
  is_primary: 'Primary Assignment',
  diagnosis: 'Diagnosis',
  findings: 'Clinical Findings',
  treatment_plan: 'Treatment Plan',
  vaccine_name: 'Vaccine Name',
  batch_lot_number: 'Batch / Lot Number',
  next_due_date: 'Next Due Date',
  review_status: 'Review Status',
  decision_status: 'Decision Status',
  review_classification: 'Classification',
  review_notes: 'Review Notes',
  reason: 'Audit Reason',
  redacted_snippet_length: 'Excerpt Length',
};

const IGNORED_TECHNICAL_KEYS = new Set([
  'updated_at',
  'created_at',
  'password_hash',
  'idempotency_key',
  'dedupe_key',
]);

function safeParseRecord(raw?: string | null): Record<string, unknown> | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
    return null;
  } catch {
    return null;
  }
}

function formatFieldValue(key: string, value: unknown): string {
  if (value === null || value === undefined || value === '') return 'None';
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  if (Array.isArray(value)) {
    return value.length === 0 ? 'None' : value.join(', ');
  }
  if (typeof value === 'object') {
    return Object.entries(value as Record<string, unknown>)
      .map(([k, v]) => `${k.replace(/_/g, ' ')}: ${String(v)}`)
      .join(', ');
  }
  const str = String(value);
  if (key.includes('weight_kg')) {
    return `${str} kg`;
  }
  if (key === 'decision_status' || key === 'review_classification') {
    return str.replace(/_/g, ' ').replace(/\b\w/g, (m) => m.toUpperCase());
  }
  return str;
}

function classifyAction(entry: AuditLogEntry): FormattedAuditCategory {
  const act = entry.action.toLowerCase();
  if (entry.record_type === 'ai_flag_review' || act.includes('flag') || act.includes('review')) {
    return 'Moderation';
  }
  if (act.includes('delete') || act.includes('remove') || act.includes('unassign') || act.includes('redact')) {
    return 'Deleted';
  }
  if (act.includes('status') || act.includes('cancel') || act.includes('reschedule') || act.includes('activate') || act.includes('deactivate') || act.includes('verify')) {
    return 'Status Changed';
  }
  if (act.includes('create') || act.includes('register') || act.includes('add') || act.includes('record') || act.includes('book') || act.includes('append') || act.includes('assign')) {
    return 'Created';
  }
  return 'Updated';
}

function buildHumanTitle(entry: AuditLogEntry, category: FormattedAuditCategory): string {
  const act = entry.action.toLowerCase();
  switch (entry.record_type) {
    case 'pet':
      return category === 'Created' ? 'Pet Profile Registered' : 'Pet Profile Updated';
    case 'weight_record':
      return 'Pet Weight Recorded';
    case 'medical_record':
      return category === 'Created' ? 'Medical Record Added' : 'Medical Record Updated';
    case 'vaccination_record':
      return category === 'Created' ? 'Vaccination / Deworming Recorded' : 'Vaccination Record Updated';
    case 'appointment':
      if (act.includes('cancel')) return 'Appointment Cancelled';
      if (act.includes('reschedule')) return 'Appointment Rescheduled';
      if (act.includes('status')) return 'Appointment Status Updated';
      if (act.includes('assign')) return 'Veterinarian Assigned to Appointment';
      return category === 'Created' ? 'Appointment Scheduled' : 'Appointment Updated';
    case 'clinic':
      if (act.includes('verify')) return 'Clinic Verification Updated';
      if (act.includes('status') || act.includes('activate') || act.includes('deactivate')) {
        return 'Clinic Activation Status Updated';
      }
      return category === 'Created' ? 'Clinic Registered' : 'Clinic Profile Updated';
    case 'user_account':
      if (act.includes('status')) return 'Account Status Updated';
      return category === 'Created' ? 'Staff / Veterinarian Account Created' : 'Account Profile Updated';
    case 'staff_assignment':
      return category === 'Deleted' ? 'Staff Assignment Removed' : 'Staff Assigned to Clinic';
    case 'vet_assignment':
      return category === 'Deleted' ? 'Veterinarian Assignment Removed' : 'Veterinarian Assigned to Clinic';
    case 'ai_flag_review':
      return 'AI Moderation Flag Reviewed';
    case 'alert_notification':
      return 'Alert Status Updated';
    default:
      return `${RECORD_TYPE_LABELS[entry.record_type] || 'Record'} ${category}`;
  }
}

export function formatAuditTimestamp(iso: string): string {
  try {
    return format(new Date(iso), 'MMM d, yyyy h:mm a');
  } catch {
    return iso;
  }
}

export function formatAuditEntry(entry: AuditLogEntry): FormattedAuditEntry {
  const category = classifyAction(entry);
  const title = buildHumanTitle(entry, category);
  const recordLabel = RECORD_TYPE_LABELS[entry.record_type] || entry.record_type;

  const prevObj = safeParseRecord(entry.previous_value_json);
  const nextObj = safeParseRecord(entry.new_value_json);
  const metaObj = safeParseRecord(entry.metadata_json);

  const keys = Array.from(
    new Set([
      ...(prevObj ? Object.keys(prevObj) : []),
      ...(nextObj ? Object.keys(nextObj) : []),
    ])
  ).filter((k) => !IGNORED_TECHNICAL_KEYS.has(k));

  const changes: FormattedAuditDiffRow[] = keys.map((key) => {
    const prevRaw = prevObj?.[key];
    const nextRaw = nextObj?.[key];
    const previous = prevObj ? formatFieldValue(key, prevRaw) : 'Not previously set';
    const updated = nextObj ? formatFieldValue(key, nextRaw) : 'Removed';
    const changed = JSON.stringify(prevRaw ?? null) !== JSON.stringify(nextRaw ?? null);
    return {
      field: key,
      label:
        FIELD_LABELS[key] ||
        key.replace(/_/g, ' ').replace(/\b\w/g, (m) => m.toUpperCase()),
      previous,
      updated,
      changed,
    };
  });

  // Sort actually-changed fields first for cleaner review
  changes.sort((a, b) => Number(b.changed) - Number(a.changed));

  const changedOnly = changes.filter((c) => c.changed);
  let summary = '';
  if (changedOnly.length > 0 && prevObj && nextObj) {
    const previewParts = changedOnly.slice(0, 2).map((c) => `${c.label}: ${c.previous} → ${c.updated}`);
    summary = previewParts.join(' • ');
    if (changedOnly.length > 2) {
      summary += ` (+${changedOnly.length - 2} more field${changedOnly.length - 2 === 1 ? '' : 's'})`;
    }
  } else if (nextObj) {
    const highlights = changes.slice(0, 3).map((c) => `${c.label}: ${c.updated}`);
    summary = highlights.length > 0 ? highlights.join(' • ') : `${title} (${recordLabel} #${entry.record_id})`;
  } else {
    summary = `${title} (${recordLabel} #${entry.record_id})`;
  }

  const actorDisplay = entry.actor_name || `User #${entry.actor_user_id ?? 'System'}`;
  const petTarget = entry.pet_name ? ` for ${entry.pet_name}` : '';
  const clinicTarget = entry.clinic_name ? ` at ${entry.clinic_name}` : '';
  const explanation =
    changedOnly.length > 0 && prevObj && nextObj
      ? `${actorDisplay} updated ${changedOnly.map((c) => c.label.toLowerCase()).join(', ')} on ${recordLabel.toLowerCase()} #${entry.record_id}${petTarget}${clinicTarget}.`
      : `${actorDisplay} performed "${entry.action.replace(/_/g, ' ')}" on ${recordLabel.toLowerCase()} #${entry.record_id}${petTarget}${clinicTarget}.`;

  const metadataItems: Array<{ label: string; value: string }> = metaObj
    ? Object.entries(metaObj).map(([k, v]) => ({
        label: FIELD_LABELS[k] || k.replace(/_/g, ' ').replace(/\b\w/g, (m) => m.toUpperCase()),
        value: formatFieldValue(k, v),
      }))
    : [];

  const staffOrVetRef =
    entry.record_type === 'staff_assignment' ||
    entry.record_type === 'vet_assignment' ||
    entry.record_type === 'user_account'
      ? (nextObj?.full_name as string) ||
        (nextObj?.vet_name as string) ||
        (nextObj?.user_name as string) ||
        (entry.record_id ? `Account #${entry.record_id}` : null)
      : (nextObj?.vet_name as string) ||
        (metaObj?.vet_name as string) ||
        null;

  return {
    title,
    category,
    recordLabel,
    summary,
    explanation,
    formattedTimestamp: formatAuditTimestamp(entry.created_at),
    changes,
    relatedIds: {
      petId: entry.pet_id ?? null,
      petName: entry.pet_name ?? null,
      clinicId: entry.clinic_id ?? null,
      clinicName: entry.clinic_name ?? null,
      apptId: entry.record_type === 'appointment' ? entry.record_id : null,
      medicalRecordId:
        entry.record_type === 'medical_record' || entry.record_type === 'vaccination_record'
          ? entry.record_id
          : null,
      staffOrVetRef,
    },
    metadataItems,
  };
}
