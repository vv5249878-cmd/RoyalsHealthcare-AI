# Intelligent Healthcare Administrative Automation Agent — Complete Project Specification

## 1. Project Purpose & Scope

A complete, single-hospital healthcare administration web application designed for **one hospital or clinic only**.

### Strict Architectural Rules
- Single-hospital system (no multi-hospital tenant switching or hospital registration).
- **Exactly one administrator account** enforced at both the database level (`CHECK (id = 1)`) and backend API level.
- **No doctor login system** — doctors are managed exclusively by the administrator inside the directory.
- **No preloaded fake patient accounts** — patients register themselves with any unique valid email address.
- Essential appointment booking always remains available on the **Free Plan (₹0/month)**; paid plans provide administrative convenience features only and never grant clinical priority.
- The AI assistant is strictly **administrative only** and never diagnoses conditions, recommends treatments, or prescribes medication.

---

## 2. Technology Stack & Structure

This workspace runs as a lightweight full-stack TypeScript application served on port `3000`:

| Layer | Technology |
| --- | --- |
| Frontend | React 19, TypeScript, Tailwind CSS v4, Chart.js, Lucide icons |
| Backend | Node.js 22, Express 4, Zod validation |
| Database | SQLite (`node:sqlite` `DatabaseSync`, WAL mode, foreign keys enforced, migrations table) |
| Authentication | `crypto.scrypt` salted password hashing, SHA-256 hashed opaque session tokens, HttpOnly/Secure/SameSite=None/Partitioned cookies + in-memory Bearer token |
| Email Notifications | Nodemailer (optional SMTP via env vars; transparent Demo/Simulation log when unset) |
| AI Assistant | Rule-based intent/entity engine with role scoping + optional server-side Gemini enhancement (`@google/genai`, `gemini-helium`) |
| Unit Testing | Node built-in test runner (`node:test` + `node:assert/strict`) executed via `tsx --test` |

### Key Files
```text
server.ts                     # Express entry point + Vite dev middleware / static prod serve
server/
  db.ts                       # SQLite schema, migrations, singleton constraints, non-patient seeds
  auth.ts                     # scrypt hashing, session handling, CSRF check, rate limiter, admin claim check
  email.ts                    # Optional SMTP relay + transparent simulated notification logging
  ai.ts                       # Role-scoped rule-based + optional Gemini administrative assistant
  routes.ts                   # Complete REST API for public, patient, admin, uploads, AI, and CSV exports
src/
  shared/
    healthcareRules.ts        # Pure business logic (slot conflicts, overlaps, INR totals, CSV safety, intents)
    healthcareRules.test.ts   # Automated unit tests
  lib/
    api.ts                    # Fetch helper (in-memory Bearer token + CSRF header)
    types.ts                  # Shared TypeScript interfaces
  components/
    PublicLayout.tsx          # 3-zone top bar & quiet footer
    HospitalChart.tsx         # Reusable Chart.js wrapper (bar, line, doughnut)
    AiAssistantPanel.tsx      # Role-scoped assistant UI with confirmation proposals
    PrintableBillModal.tsx    # Printable itemized INR invoice modal
  pages/
    HomePage.tsx              # Public single-hospital landing page
    DoctorsPage.tsx           # Searchable/filterable active confirmed doctor directory
    AuthPages.tsx             # Separate /login, /register, and /admin/login (+ one-time setup)
    PatientPortal.tsx         # Complete patient dashboard & self-service workflows
    AdminPortal.tsx           # All 13 hospital administration sections
```

---

## 3. Database Schema (SQLite)

Migrations are tracked in `schema_migrations`. Foreign keys are strictly enabled (`PRAGMA foreign_keys = ON;`).

| Table | Key Constraints & Purpose |
| --- | --- |
| `admins` | `id INTEGER PRIMARY KEY CHECK (id = 1)` enforces strictly one administrator; unique email |
| `hospital_settings` | `id INTEGER PRIMARY KEY CHECK (id = 1)` stores configurable hospital name, contact info, hours |
| `patients` | Unique normalized email, `email_verified` flag, `is_active` toggle (zero preloaded rows) |
| `doctors` | Directory records only (no credentials); `is_confirmed`, `is_active`, fee in INR |
| `appointments` | Partial unique index `idx_unique_active_slot` on `(doctor_id, appointment_date, appointment_time)` where status IN (`Pending`, `Confirmed`, `Rescheduled`) prevents double booking at DB level |
| `rooms` | Unique `room_number`, `status` IN (`Available`, `Occupied`, `Maintenance`), `daily_rate` in INR |
| `admissions` | Links `patient_id` and `room_id`; backend prevents overlapping active/date-range allocations |
| `bills` | Unique `bill_number`, INR totals (`consultation_amount`, `room_amount`, `other_amount`, `total_amount`), payment status |
| `bill_items` | Line items linked to `bills` with category (`consultation`, `room`, `service`) |
| `payments` | Payment ledger flagging `is_demo` for demonstration mode vs verified offline confirmations |
| `subscription_plans` | Exactly 3 plans: `free` (₹0), `plus` (₹99), `premium` (₹199) |
| `subscriptions` | Patient subscription history with `starts_at`, `expires_at`, `payment_mode`, `status` |
| `notifications` | Tracks `delivery_mode` (`smtp_sent`, `simulated`, `failed`) transparently |
| `verification_tokens` | SHA-256 hashed tokens for email verification and password resets with expiry |
| `sessions` | Server-side opaque sessions stored as SHA-256 hashes with expiry |
| `audit_logs` | Immutable log of administrative actions, auth events, and AI queries |

---

## 4. Roles & Authentication Flows

### Single Hospital Administrator (`/admin/login`)
- Provisioning via environment variables (`ADMIN_EMAIL` and `ADMIN_PASSWORD`).
- When neither environment credentials nor an `admins` row exist yet, `/admin/login` displays a **one-time Initial Administrator Setup** form that atomically creates row `id = 1` and locks itself permanently.
- No public admin registration route exists.

### Patients (`/register` and `/login`)
- Open registration with any valid unique email address.
- Password policy: minimum 8 characters, at least one uppercase letter, one lowercase letter, and one digit.
- Email verification tokens and password reset tokens are SHA-256 hashed at rest and expire automatically.
- In local/demo environments without SMTP, the app explicitly flags **Demo Mode** and never claims an external email was sent.

---

## 5. REST API Overview

- **Public**: `GET /api/public/settings`, `GET /api/public/doctors`, `GET /api/public/doctors/:id/slots`, `GET /api/public/plans`
- **Auth**: `GET /api/auth/me`, `GET /api/auth/admin/status`, `POST /api/auth/admin/setup`, `POST /api/auth/admin/login`, `POST /api/auth/patient/register`, `POST /api/auth/patient/login`, `POST /api/auth/patient/verify-email`, `POST /api/auth/patient/request-verify`, `POST /api/auth/patient/request-reset`, `POST /api/auth/patient/reset-password`, `POST /api/auth/logout`, `POST /api/auth/change-password`
- **Uploads**: `POST /api/uploads/avatar` (PNG/JPEG/WebP magic-byte validated, ≤ 2 MB), `GET /api/uploads/:filename` (ownership + path-confinement checked)
- **Patient**: `GET /api/patient/dashboard`, `PUT /api/patient/profile`, `GET/POST /api/patient/appointments`, `POST /api/patient/appointments/:id/cancel`, `POST /api/patient/appointments/:id/reschedule`, `GET /api/patient/admissions`, `GET /api/patient/bills`, `POST /api/patient/bills/:id/demo-pay`, `GET /api/patient/subscriptions`, `POST /api/patient/subscriptions/change`, `GET /api/patient/notifications`
- **Admin**: `GET /api/admin/dashboard`, `GET /api/admin/patients`, `GET /api/admin/patients/:id`, `PATCH /api/admin/patients/:id/status`, `GET/POST/PUT/DELETE /api/admin/doctors`, `GET/PATCH /api/admin/appointments`, `GET/POST/PUT/DELETE /api/admin/rooms`, `GET/POST /api/admin/admissions`, `POST /api/admin/admissions/:id/discharge`, `GET/POST /api/admin/bills`, `POST /api/admin/bills/:id/mark-paid`, `POST /api/admin/bills/:id/refund`, `GET /api/admin/subscriptions`, `PUT /api/admin/plans/:id`, `GET/POST /api/admin/notifications`, `GET /api/admin/reports`, `GET /api/admin/reports/export/:type`, `PUT /api/admin/settings`, `GET/PUT /api/admin/profile`, `GET /api/admin/audit-logs`
- **AI Assistant**: `POST /api/ai/assistant`, `POST /api/ai/confirm` (admin-only confirmation)

---

## 6. Security Safeguards

- Parameterized SQL statements across all database operations.
- Per-user salted `scrypt` password hashing with constant-time `timingSafeEqual` verification.
- Strict backend role-based access control (`requireAdmin` / `requirePatient`) and patient ownership checks on every record and uploaded avatar.
- CSRF protection via `Origin` / `X-Requested-With` verification on cookie-authenticated mutations.
- Path traversal confinement on avatar serving (`resolvedPath.startsWith(UPLOADS_DIR + path.sep)`) and image magic-byte validation.
- Spreadsheet formula injection neutralization on CSV exports (`escapeCsvCell`).
- In-memory rate limiting on auth and AI endpoints.
- No secrets, card numbers, CVVs, or API keys are hardcoded or exposed to the browser.

---

## 7. Verification & Testing Checklist

Run the automated pure-logic unit tests:
```bash
npx --yes tsx --test src/shared/healthcareRules.test.ts
```

Covered tests:
1. Appointment double-booking prevention for active statuses.
2. Doctor schedule day & time slot generation.
3. Room admission date-range overlap detection.
4. Itemized INR bill totals calculation.
5. Email, mobile, and password strength validation.
6. Subscription upgrade, downgrade, cancel, and same-plan guards.
7. CSV formula injection escaping.
8. AI assistant role boundaries and clinical safety refusal.

---

## 8. Deployment Notes & Free-Tier Limitations

- **Hosting**: Deploy the Node/Express full-stack app to Render, Railway, Fly.io, or Cloud Run with `npm run build` and `npm start`.
- **Environment Variables**: Configure `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `APP_URL`, and optionally `GEMINI_API_KEY`, `SMTP_*`, and `DATABASE_PATH`. Never commit `.env`.
- **Persistent Storage**: Local SQLite (`./data/healthcare.db`) and uploaded avatars (`./uploads/`) require a persistent disk volume in cloud hosting; otherwise migrate the SQL schema to PostgreSQL (e.g., Supabase Postgres) and uploads to object storage.
- **Free-Tier Limitations**: Free hosting tiers may spin down after inactivity (causing a brief cold-start wake delay), cap monthly bandwidth/compute hours, and have ephemeral local filesystems unless paired with persistent storage.
- **Email & Payments**: Without SMTP credentials, notifications run strictly in **Demo/Simulation Mode**. Without verified payment gateway credentials, billing and paid plans run strictly in **Demonstration Mode** requiring admin verification.
- **Compliance Notice**: This college project implements practical privacy and security safeguards but does not claim formal healthcare regulatory certification (e.g., HIPAA/DISHA).
