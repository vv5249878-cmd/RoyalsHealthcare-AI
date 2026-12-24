# Intelligent Healthcare Administrative Automation Agent

A full-stack, single-hospital healthcare administration portal built with React, TypeScript, Tailwind CSS, Chart.js, Express, and SQLite.

See [`PROJECT_SPECIFICATION.md`](./PROJECT_SPECIFICATION.md) for the complete architecture, database schema, REST API map, security design, testing checklist, and deployment notes.

## Quick Start

1. Copy `.env.example` to `.env` and fill in your values (all optional for local demo):
   ```bash
   cp .env.example .env
   ```
2. Install dependencies:
   ```bash
   npm install
   ```
3. Run the automated business logic tests:
   ```bash
   npx --yes tsx --test src/shared/healthcareRules.test.ts
   ```
4. Start the full-stack server on port `3000`:
   ```bash
   npm run dev
   ```

## Main Routes

- `/` — Public hospital homepage (configurable via Admin Settings)
- `/doctors` — Confirmed & active doctor directory
- `/register` — Patient self-registration (no preloaded fake patients)
- `/login` — Patient login and password reset
- `/admin/login` — Single hospital administrator login (includes one-time setup when unprovisioned)
- `/patient` — Protected patient dashboard (appointments, rooms, INR billing, subscriptions, AI assistant, notifications, profile)
- `/admin` — Protected single-admin console (Dashboard, Patients, Doctors, Appointments, Rooms, Admissions, Billing, Subscriptions, Email Notifications, AI Assistant, Reports, Settings, Admin Profile)

## Key Guarantees

- Strictly **one hospital** and **one administrator account** (`CHECK (id = 1)` at DB level).
- **No doctor login accounts**.
- **No preloaded patient accounts**.
- **Double-booking prevention** via database partial unique index and backend validation.
- **Transparent Demo Modes** when SMTP or payment gateways are unconfigured — the app never claims a simulated email or payment was actually sent/charged.
