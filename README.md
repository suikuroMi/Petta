# Petta — Centralized Pet Health Record & Clinic Appointment System

Full-stack Pet Health Record, Clinical Triage, AI Safety Monitoring, and Clinic Governance platform built with **Next.js 16 (App Router) + React 19 + TypeScript + Tailwind CSS v4 + SQLite (`node:sqlite`) / PostgreSQL (`pg`)**.

## Key Features

- **Role-Based Authentication & Portals (`/login`, `/register`, `/`)**
  - Password hashing (`crypto.scryptSync` + per-user salt) & `HttpOnly` session cookies (`petta_session`).
  - Strict server-side RBAC across **Pet Owners (`owner`)**, **Attending Veterinarians (`vet`)**, **Clinic Staff (`staff`)**, and **System Administrators (`admin`)**.
  - Account activation checks prevent deactivated clinic accounts from signing in or receiving assignments.
- **Pet Owner Portal (`/overview`, `/pets`, `/pets/[id]/history`, `/appointments`, `/appointments/book`, `/assistant`)**
  - Manage pet profiles (species, breed, sex, DOB, initial weight, allergies, microchip ID).
  - Immutable **Digital Health & Vaccination Ledger** plus dedicated **Pet Weight Records & Progression Line Chart** (kg measurements, measurement timestamps, responsible vet/staff, deltas, optional notes, and historical preservation).
  - **Capacity-Controlled Appointment Booking & Monthly Calendar** (`/appointments`) with Previous/Next Month navigation, Today button, preserved view/filter state, clinic & assigned veterinarian details, rescheduling, and cancellation.
  - **AI Care Assistant (`/assistant`)** with clinical safety governor, clinic ranking, owner-only private session history (`/api/assistant/sessions/[id]`), and automatic 8-category safety/moderation analysis.
- **Clinic & Veterinarian Portal (`/dashboard`, `/alerts`, `/records`, `/schedule`, `/history`)**
  - Live patient queue and monthly calendar (`/dashboard`) with walk-in booking, vet assignment, status transitions (`Pending` -> `Confirmed` -> `Checked-In` -> `In-Consultation` -> `Completed` / `Cancelled`), and Sunday/closed-day override indicators.
  - **Urgent Alerts & Clinical AI Triage Queue (`/alerts`)** pinning Critical/Urgent alerts to the top with Acknowledge/Resolve history, plus clinic-scoped medical AI flag reviews (`Confirm`, `Resolve`, `Dismiss`) and audited chat context inspection.
  - **Immutable Clinical EMR & Weight Ledger (`/records`)** with vet-only medical record appending and vet/staff historical weight measurement logging.
  - **Capacity & Slot Configuration (`/schedule`)** scoped strictly to assigned clinic(s) (`userCanAccessClinic`).
  - **Clinic Audit History (`/history`)** displaying chronological, filterable changes for assigned clinic(s).
- **System Admin Portal (`/clinics`, `/ai-monitoring`, `/audit-history`)**
  - **Clinic, Staff & Veterinarian Governance (`/clinics`)**: Register/edit/activate/deactivate/verify clinics; add/edit/activate/deactivate clinic staff & veterinarians; manage historical `clinic_staff_assignments` and `veterinarian_clinic_assignments` while preventing duplicates or inactive targets.
  - **AI Monitoring & Moderation Queue (`/ai-monitoring`)**: 10 summary metrics, 5 filters (category, severity, clinic, review status, date range), masked PII snippets (`maskSensitiveContent`), audited context reveal (`/api/ai-flags/[id]/context`), and human moderation reviews (`Confirmed`, `Dismissed`, `Resolved`) that never auto-suspend or auto-diagnose.
  - **System Audit Trail (`/audit-history`)**: Chronological, filterable ledger across 13 record types (`pet`, `weight_record`, `medical_record`, `vaccination_record`, `appointment`, `clinic`, `user_account`, `staff_assignment`, `vet_assignment`, `ai_flag`, `ai_flag_review`, `chat_context_access`, `alert_notification`).

## Database Schema & Migrations

Petta supports both **SQLite (`node:sqlite`)** and **PostgreSQL (`pg` / `@electric-sql/pglite`)** with atomic migrations under `db/migrations/`:

- **Baseline Schema:** `db/schema.sql` / `db/schema.postgres.sql` (`users`, `clinics`, `pets`, `clinic_schedules`, `appointments`, `medical_records`, `ai_chat_logs`, `notifications`).
- **Migration `001_clinical_intelligence_foundation`:** Clinical extraction, temporal EHR metrics, assistant sessions (`assistant_sessions`, `assistant_decision_logs`), and booking idempotency/locks.
- **Migration `002_system_enhancements`:**
  - Extended columns: `clinics` (`email`, `operating_hours`, `is_active`), `users` (`is_active`, `staff_permissions`).
  - New tables: `pet_weight_records`, `ai_chat_flags`, `ai_flag_reviews`, `audit_logs`, `clinic_staff_assignments`, `veterinarian_clinic_assignments`, `notification_records`, `shared_chat_summaries`.

## Seeded Accounts (Password: `password123`)

- **Pet Owner (Milo & Luna):** `maria.santos@petta.local`
- **Pet Owner (Bantay):** `carlos.cruz@petta.local`
- **Attending Veterinarian (Healthy Paws):** `dr.renz@healthypaws.vet`
- **Clinic Staff (Healthy Paws):** `marco.staff@healthypaws.vet`
- **Attending Veterinarian (Metro Vet):** `dr.claire@metrovet.vet`
- **System Admin:** `admin@petta.local`

## Local Development (Zero-Config SQLite)

```bash
npm install
npm run dev
```

When `DATABASE_URL` is unset, Petta initializes `data/petta.db`, applies pending migrations (`001` and `002`) with advisory backfill, and seeds demo accounts automatically.

## PostgreSQL Setup & Migration Instructions

> **Important:** `npm run db:init` only applies baseline `db/schema.postgres.sql` and does **not** run Migrations `001` and `002`. Always use `npm run db:migrate` to provision or upgrade a PostgreSQL database.

1. Set `DATABASE_URL` to your PostgreSQL connection string:
   ```powershell
   $env:DATABASE_URL="postgresql://USER:PASSWORD@HOST:5432/petta_db"
   npm run db:migrate:dry-run
   npm run db:migrate -- --accept-database-url
   ```
2. Start the Next.js server (`npm run build && npm start`); `seedIfEmpty()` will populate demo accounts safely on an empty database.

## Environment Variables (`.env.example`)

- `DATABASE_URL` *(optional)* — PostgreSQL connection string; omit for local SQLite (`data/petta.db`).
- `PETTA_DB_PATH` *(optional)* — Custom SQLite database file path.
- `PETTA_AI_URL` / `PETTA_AI_SECRET` *(optional)* — Hosted Petta LoRA inference endpoint for clinical Q&A.
- `PETTA_MODERATION_API_URL` / `PETTA_MODERATION_API_KEY` *(optional)* — External moderation API endpoint for optional enrichment.
- `GEMINI_API_KEY` / `GEMINI_MODERATION_MODEL` *(optional)* — Optional Google Gemini moderation enrichment (defaults to `gemini-2.5-flash`). Deterministic offline 8-category safety analysis always runs even when external keys are unset.

## Verification & Known Limitations

- **Tests:** `npm test` runs all M1–M7 test suites sequentially against both in-memory SQLite (`node:sqlite`) and embedded PostgreSQL (`@electric-sql/pglite`), plus `node verify/check-petta-properties.mjs` for explicit-state property checks.
- **Lint & Build:** `npm run lint` and `npm run build` verify ESLint compliance and Turbopack production bundling across all 43 routes.
- **Known Limitations:**
  - Clinic scheduling currently operates on clinic-level operating hours and `concurrent_vets` slot quotas rather than per-veterinarian individual shift calendars.
  - External LLM response generation and Gemini moderation enrichment require network connectivity and configured API environment variables; offline deterministic clinical safety governance and 8-category flagging remain active at all times.
