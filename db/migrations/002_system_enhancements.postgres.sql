-- Migration 002 (PostgreSQL): Petta System Enhancements (Weight Tracking, AI Flagging, Governance, Audit Logs, Urgent Alerts)
-- Executed atomically inside a BEGIN + pg_advisory_xact_lock(73772001) transaction alongside shared TS backfill.

ALTER TABLE clinics ADD COLUMN email TEXT;
ALTER TABLE clinics ADD COLUMN operating_hours TEXT;
ALTER TABLE clinics ADD COLUMN is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1));

ALTER TABLE users ADD COLUMN is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1));
ALTER TABLE users ADD COLUMN staff_permissions TEXT;

CREATE TABLE pet_weight_records (
  weight_record_id SERIAL PRIMARY KEY,
  pet_id INTEGER NOT NULL REFERENCES pets(pet_id) ON DELETE CASCADE,
  clinic_id INTEGER REFERENCES clinics(clinic_id) ON DELETE SET NULL,
  recorded_by_user_id INTEGER NOT NULL REFERENCES users(user_id) ON DELETE RESTRICT,
  medical_record_id INTEGER REFERENCES medical_records(record_id) ON DELETE SET NULL,
  weight_kg DOUBLE PRECISION NOT NULL CHECK (weight_kg > 0 AND weight_kg <= 500),
  measured_at TEXT NOT NULL,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX idx_pet_weight_records_pet_measured
  ON pet_weight_records (pet_id, measured_at DESC);

CREATE UNIQUE INDEX idx_pet_weight_records_medical_record
  ON pet_weight_records (medical_record_id)
  WHERE medical_record_id IS NOT NULL;

CREATE TABLE ai_chat_flags (
  flag_id SERIAL PRIMARY KEY,
  log_id INTEGER NOT NULL REFERENCES ai_chat_logs(log_id) ON DELETE CASCADE,
  session_id TEXT REFERENCES assistant_sessions(session_id) ON DELETE SET NULL,
  owner_user_id INTEGER NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
  pet_id INTEGER REFERENCES pets(pet_id) ON DELETE SET NULL,
  clinic_id INTEGER REFERENCES clinics(clinic_id) ON DELETE SET NULL,
  category TEXT NOT NULL CHECK (
    category IN (
      'critical',
      'urgent_medical_concern',
      'medical_concern',
      'inappropriate_content',
      'spam',
      'privacy_risk',
      'misinformation_risk',
      'needs_human_review'
    )
  ),
  severity TEXT NOT NULL CHECK (
    severity IN ('low', 'medium', 'high', 'critical')
  ),
  confidence_score DOUBLE PRECISION NOT NULL CHECK (confidence_score >= 0 AND confidence_score <= 1),
  explanation TEXT NOT NULL,
  redacted_snippet TEXT,
  detector_source TEXT NOT NULL DEFAULT 'deterministic',
  review_status TEXT NOT NULL DEFAULT 'pending' CHECK (
    review_status IN ('pending', 'confirmed', 'dismissed', 'resolved')
  ),
  detected_at TEXT NOT NULL,
  reviewed_at TEXT,
  reviewed_by INTEGER REFERENCES users(user_id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX idx_ai_chat_flags_status_sev
  ON ai_chat_flags (review_status, severity, detected_at DESC);

CREATE INDEX idx_ai_chat_flags_clinic
  ON ai_chat_flags (clinic_id, review_status);

CREATE INDEX idx_ai_chat_flags_session
  ON ai_chat_flags (session_id);

CREATE INDEX idx_ai_chat_flags_log
  ON ai_chat_flags (log_id);

CREATE TABLE ai_flag_reviews (
  review_id SERIAL PRIMARY KEY,
  flag_id INTEGER NOT NULL REFERENCES ai_chat_flags(flag_id) ON DELETE CASCADE,
  reviewer_user_id INTEGER NOT NULL REFERENCES users(user_id) ON DELETE RESTRICT,
  reviewer_role TEXT NOT NULL CHECK (reviewer_role IN ('vet', 'staff', 'admin')),
  previous_status TEXT NOT NULL CHECK (
    previous_status IN ('pending', 'confirmed', 'dismissed', 'resolved')
  ),
  decision_status TEXT NOT NULL CHECK (
    decision_status IN ('confirmed', 'dismissed', 'resolved')
  ),
  review_notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX idx_ai_flag_reviews_flag
  ON ai_flag_reviews (flag_id, created_at DESC);

CREATE TABLE audit_logs (
  audit_id SERIAL PRIMARY KEY,
  record_type TEXT NOT NULL CHECK (
    record_type IN (
      'pet',
      'weight_record',
      'medical_record',
      'vaccination_record',
      'appointment',
      'clinic',
      'user_account',
      'staff_assignment',
      'vet_assignment',
      'ai_flag',
      'ai_flag_review',
      'chat_context_access',
      'alert_notification'
    )
  ),
  record_id TEXT NOT NULL,
  action TEXT NOT NULL,
  previous_value_json TEXT,
  new_value_json TEXT,
  actor_user_id INTEGER REFERENCES users(user_id) ON DELETE SET NULL,
  actor_role TEXT NOT NULL,
  clinic_id INTEGER REFERENCES clinics(clinic_id) ON DELETE SET NULL,
  pet_id INTEGER REFERENCES pets(pet_id) ON DELETE SET NULL,
  metadata_json TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX idx_audit_logs_type_record
  ON audit_logs (record_type, record_id);

CREATE INDEX idx_audit_logs_clinic_created
  ON audit_logs (clinic_id, created_at DESC);

CREATE INDEX idx_audit_logs_pet_created
  ON audit_logs (pet_id, created_at DESC);

CREATE INDEX idx_audit_logs_created
  ON audit_logs (created_at DESC);

CREATE TABLE clinic_staff_assignments (
  assignment_id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
  clinic_id INTEGER NOT NULL REFERENCES clinics(clinic_id) ON DELETE CASCADE,
  role_title TEXT,
  permissions_json TEXT NOT NULL DEFAULT '{}',
  is_primary INTEGER NOT NULL DEFAULT 0 CHECK (is_primary IN (0, 1)),
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
  assigned_by INTEGER REFERENCES users(user_id) ON DELETE SET NULL,
  assigned_at TEXT NOT NULL,
  unassigned_at TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE UNIQUE INDEX idx_clinic_staff_assignments_active_unique
  ON clinic_staff_assignments (user_id, clinic_id)
  WHERE is_active = 1;

CREATE INDEX idx_clinic_staff_assignments_clinic_active
  ON clinic_staff_assignments (clinic_id, is_active);

CREATE TABLE veterinarian_clinic_assignments (
  assignment_id SERIAL PRIMARY KEY,
  vet_id INTEGER NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
  clinic_id INTEGER NOT NULL REFERENCES clinics(clinic_id) ON DELETE CASCADE,
  is_primary INTEGER NOT NULL DEFAULT 0 CHECK (is_primary IN (0, 1)),
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
  assigned_by INTEGER REFERENCES users(user_id) ON DELETE SET NULL,
  assigned_at TEXT NOT NULL,
  unassigned_at TEXT,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE UNIQUE INDEX idx_vet_clinic_assignments_active_unique
  ON veterinarian_clinic_assignments (vet_id, clinic_id)
  WHERE is_active = 1;

CREATE INDEX idx_vet_clinic_assignments_clinic_active
  ON veterinarian_clinic_assignments (clinic_id, is_active);

CREATE TABLE notification_records (
  alert_id SERIAL PRIMARY KEY,
  dedupe_key TEXT,
  recipient_user_id INTEGER REFERENCES users(user_id) ON DELETE CASCADE,
  clinic_id INTEGER REFERENCES clinics(clinic_id) ON DELETE CASCADE,
  pet_id INTEGER REFERENCES pets(pet_id) ON DELETE SET NULL,
  appt_id INTEGER REFERENCES appointments(appt_id) ON DELETE SET NULL,
  flag_id INTEGER REFERENCES ai_chat_flags(flag_id) ON DELETE SET NULL,
  session_id TEXT REFERENCES assistant_sessions(session_id) ON DELETE SET NULL,
  assigned_user_id INTEGER REFERENCES users(user_id) ON DELETE SET NULL,
  category TEXT NOT NULL CHECK (
    category IN (
      'critical_ai_medical',
      'urgent_medical_concern',
      'pending_appointment',
      'clinic_update',
      'ai_moderation_review'
    )
  ),
  severity TEXT NOT NULL CHECK (
    severity IN ('low', 'medium', 'high', 'critical')
  ),
  title TEXT NOT NULL,
  message TEXT NOT NULL,
  review_status TEXT NOT NULL DEFAULT 'open' CHECK (
    review_status IN ('open', 'acknowledged', 'resolved')
  ),
  is_unresolved INTEGER NOT NULL DEFAULT 1 CHECK (is_unresolved IN (0, 1)),
  acknowledged_by INTEGER REFERENCES users(user_id) ON DELETE SET NULL,
  acknowledged_at TEXT,
  resolved_by INTEGER REFERENCES users(user_id) ON DELETE SET NULL,
  resolved_at TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE UNIQUE INDEX idx_notification_records_dedupe_unresolved
  ON notification_records (dedupe_key)
  WHERE dedupe_key IS NOT NULL AND is_unresolved = 1;

CREATE INDEX idx_notification_records_priority
  ON notification_records (review_status, severity, created_at DESC);

CREATE INDEX idx_notification_records_clinic
  ON notification_records (clinic_id, review_status);

CREATE TABLE IF NOT EXISTS shared_chat_summaries (
  summary_id SERIAL PRIMARY KEY,
  session_id TEXT,
  owner_id INTEGER NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
  pet_id INTEGER NOT NULL REFERENCES pets(pet_id) ON DELETE CASCADE,
  clinic_id INTEGER REFERENCES clinics(clinic_id) ON DELETE SET NULL,
  appt_id INTEGER REFERENCES appointments(appt_id) ON DELETE SET NULL,
  summary_text TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_shared_chat_summaries_clinic
  ON shared_chat_summaries (clinic_id, pet_id);
