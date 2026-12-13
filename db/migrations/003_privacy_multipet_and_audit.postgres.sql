-- Migration 003 (PostgreSQL): Multi-Pet Appointments, Notification Role/Recipient Ownership & Admin AI Classification
-- Executed atomically inside a BEGIN + pg_advisory_xact_lock(73772001) transaction alongside shared TS backfill.

CREATE TABLE appointment_pets (
  appt_id INTEGER NOT NULL REFERENCES appointments(appt_id) ON DELETE CASCADE,
  pet_id INTEGER NOT NULL REFERENCES pets(pet_id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (appt_id, pet_id)
);

CREATE INDEX idx_appointment_pets_pet
  ON appointment_pets (pet_id, appt_id);

ALTER TABLE notification_records ADD COLUMN target_role TEXT CHECK (
  target_role IN ('owner', 'vet', 'staff', 'admin', 'clinic')
);

CREATE INDEX idx_notification_records_target_role
  ON notification_records (target_role, clinic_id, review_status);

CREATE TABLE notification_recipient_states (
  alert_id INTEGER NOT NULL REFERENCES notification_records(alert_id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
  is_read INTEGER NOT NULL DEFAULT 0 CHECK (is_read IN (0, 1)),
  read_at TEXT,
  acknowledged_at TEXT,
  dismissed_at TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (alert_id, user_id)
);

CREATE INDEX idx_notification_recipient_states_user
  ON notification_recipient_states (user_id, is_read);

ALTER TABLE ai_chat_flags ADD COLUMN review_classification TEXT CHECK (
  review_classification IN (
    'confirmed_accurate',
    'false_positive',
    'needs_further_review',
    'unverified',
    'resolved'
  )
);

ALTER TABLE ai_flag_reviews ADD COLUMN review_classification TEXT CHECK (
  review_classification IN (
    'confirmed_accurate',
    'false_positive',
    'needs_further_review',
    'unverified',
    'resolved'
  )
);
