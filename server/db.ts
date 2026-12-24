import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const rawDbPath = process.env.DATABASE_PATH?.trim() || './data/healthcare.db';
export const RESOLVED_DB_PATH = path.resolve(process.cwd(), rawDbPath);
const dbDir = path.dirname(RESOLVED_DB_PATH);
if (!fs.existsSync(dbDir)) {
  fs.mkdirSync(dbDir, { recursive: true });
}

export const UPLOADS_DIR = path.resolve(process.cwd(), 'uploads');
if (!fs.existsSync(UPLOADS_DIR)) {
  fs.mkdirSync(UPLOADS_DIR, { recursive: true });
}

export const db = new DatabaseSync(RESOLVED_DB_PATH);

// Enable WAL and strict foreign keys
db.exec('PRAGMA journal_mode = WAL;');
db.exec('PRAGMA foreign_keys = ON;');

export function initDatabase(): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      applied_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);

  const appliedRows = db
    .prepare('SELECT version FROM schema_migrations')
    .all() as Array<{ version: number }>;
  const applied = new Set(appliedRows.map((r) => r.version));

  if (!applied.has(1)) {
    db.exec('BEGIN;');
    try {
      db.exec(`
        -- Singleton hospital administrator table (strictly ONE admin enforced by CHECK id = 1)
        -- Once claimed, email is permanent and immutable.
        CREATE TABLE IF NOT EXISTS admins (
          id INTEGER PRIMARY KEY CHECK (id = 1),
          full_name TEXT NOT NULL,
          email TEXT NOT NULL UNIQUE,
          mobile TEXT NOT NULL DEFAULT '',
          password_hash TEXT NOT NULL,
          avatar_path TEXT,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        -- Singleton hospital configuration settings
        CREATE TABLE IF NOT EXISTS hospital_settings (
          id INTEGER PRIMARY KEY CHECK (id = 1),
          hospital_name TEXT NOT NULL,
          tagline TEXT NOT NULL,
          address TEXT NOT NULL,
          city TEXT NOT NULL,
          phone TEXT NOT NULL,
          reception_phone TEXT NOT NULL DEFAULT '',
          emergency_phone TEXT NOT NULL,
          official_email TEXT NOT NULL,
          consultation_hours TEXT NOT NULL,
          logo_path TEXT,
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        -- Patients (NO preloaded fake accounts)
        CREATE TABLE IF NOT EXISTS patients (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          full_name TEXT NOT NULL,
          email TEXT NOT NULL UNIQUE,
          mobile TEXT NOT NULL DEFAULT '',
          date_of_birth TEXT,
          gender TEXT,
          address TEXT NOT NULL DEFAULT '',
          password_hash TEXT NOT NULL,
          avatar_path TEXT,
          email_verified INTEGER NOT NULL DEFAULT 0,
          is_active INTEGER NOT NULL DEFAULT 1,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        -- Doctors (NO login accounts; purely admin-uploaded directory)
        CREATE TABLE IF NOT EXISTS doctors (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          full_name TEXT NOT NULL,
          qualifications TEXT NOT NULL,
          specialization TEXT NOT NULL,
          department TEXT NOT NULL,
          experience_years INTEGER NOT NULL DEFAULT 0,
          consultation_fee REAL NOT NULL CHECK (consultation_fee >= 0),
          available_days TEXT NOT NULL,
          start_time TEXT NOT NULL,
          end_time TEXT NOT NULL,
          contact_phone TEXT NOT NULL DEFAULT '',
          contact_email TEXT NOT NULL DEFAULT '',
          bio TEXT NOT NULL DEFAULT '',
          avatar_path TEXT,
          availability_status TEXT NOT NULL DEFAULT 'Active' CHECK (availability_status IN ('Active', 'Busy', 'Not Attended')),
          is_confirmed INTEGER NOT NULL DEFAULT 1,
          is_active INTEGER NOT NULL DEFAULT 1,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        -- Appointments & patient visit records with DB-level double-booking prevention
        CREATE TABLE IF NOT EXISTS appointments (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          patient_id INTEGER NOT NULL,
          doctor_id INTEGER NOT NULL,
          appointment_date TEXT NOT NULL,
          appointment_time TEXT NOT NULL,
          reason TEXT NOT NULL DEFAULT '',
          notes TEXT NOT NULL DEFAULT '',
          status TEXT NOT NULL CHECK (status IN ('Pending', 'Confirmed', 'Completed', 'Cancelled', 'Rescheduled')) DEFAULT 'Pending',
          requested_reschedule_date TEXT,
          requested_reschedule_time TEXT,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now')),
          FOREIGN KEY (patient_id) REFERENCES patients(id) ON DELETE CASCADE,
          FOREIGN KEY (doctor_id) REFERENCES doctors(id) ON DELETE RESTRICT
        );

        CREATE UNIQUE INDEX IF NOT EXISTS idx_unique_active_slot
          ON appointments(doctor_id, appointment_date, appointment_time)
          WHERE status IN ('Pending', 'Confirmed', 'Rescheduled');

        CREATE INDEX IF NOT EXISTS idx_appointments_patient ON appointments(patient_id);
        CREATE INDEX IF NOT EXISTS idx_appointments_date ON appointments(appointment_date);

        -- Rooms
        CREATE TABLE IF NOT EXISTS rooms (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          room_number TEXT NOT NULL UNIQUE,
          room_type TEXT NOT NULL,
          floor TEXT NOT NULL DEFAULT '1',
          daily_rate REAL NOT NULL CHECK (daily_rate >= 0),
          status TEXT NOT NULL CHECK (status IN ('Available', 'Occupied', 'Maintenance')) DEFAULT 'Available',
          notes TEXT NOT NULL DEFAULT '',
          is_active INTEGER NOT NULL DEFAULT 1,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        -- Admissions
        CREATE TABLE IF NOT EXISTS admissions (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          patient_id INTEGER NOT NULL,
          room_id INTEGER NOT NULL,
          admitted_at TEXT NOT NULL,
          discharged_at TEXT,
          reason TEXT NOT NULL DEFAULT '',
          status TEXT NOT NULL CHECK (status IN ('Active', 'Discharged')) DEFAULT 'Active',
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now')),
          FOREIGN KEY (patient_id) REFERENCES patients(id) ON DELETE CASCADE,
          FOREIGN KEY (room_id) REFERENCES rooms(id) ON DELETE RESTRICT
        );

        CREATE INDEX IF NOT EXISTS idx_admissions_room ON admissions(room_id);
        CREATE INDEX IF NOT EXISTS idx_admissions_patient ON admissions(patient_id);

        -- Bills
        CREATE TABLE IF NOT EXISTS bills (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          bill_number TEXT NOT NULL UNIQUE,
          patient_id INTEGER NOT NULL,
          bill_date TEXT NOT NULL,
          consultation_amount REAL NOT NULL DEFAULT 0,
          room_amount REAL NOT NULL DEFAULT 0,
          other_amount REAL NOT NULL DEFAULT 0,
          total_amount REAL NOT NULL DEFAULT 0,
          payment_status TEXT NOT NULL CHECK (payment_status IN ('Pending', 'Paid', 'Failed', 'Refunded')) DEFAULT 'Pending',
          is_finalized INTEGER NOT NULL DEFAULT 0,
          notes TEXT NOT NULL DEFAULT '',
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now')),
          FOREIGN KEY (patient_id) REFERENCES patients(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS bill_items (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          bill_id INTEGER NOT NULL,
          description TEXT NOT NULL,
          category TEXT NOT NULL CHECK (category IN ('consultation', 'room', 'service')),
          quantity REAL NOT NULL CHECK (quantity > 0),
          unit_price REAL NOT NULL CHECK (unit_price >= 0),
          line_total REAL NOT NULL CHECK (line_total >= 0),
          FOREIGN KEY (bill_id) REFERENCES bills(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS payments (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          bill_id INTEGER NOT NULL,
          patient_id INTEGER NOT NULL,
          amount REAL NOT NULL CHECK (amount >= 0),
          method TEXT NOT NULL,
          reference_id TEXT NOT NULL,
          status TEXT NOT NULL CHECK (status IN ('Pending', 'Paid', 'Failed', 'Refunded')),
          is_demo INTEGER NOT NULL DEFAULT 0,
          paid_at TEXT NOT NULL DEFAULT (datetime('now')),
          FOREIGN KEY (bill_id) REFERENCES bills(id) ON DELETE CASCADE,
          FOREIGN KEY (patient_id) REFERENCES patients(id) ON DELETE CASCADE
        );

        -- Subscription Plans (exactly 3 plans: Free, Plus, Premium)
        CREATE TABLE IF NOT EXISTS subscription_plans (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          code TEXT NOT NULL UNIQUE CHECK (code IN ('free', 'plus', 'premium')),
          name TEXT NOT NULL,
          monthly_price REAL NOT NULL CHECK (monthly_price >= 0),
          description TEXT NOT NULL,
          features_json TEXT NOT NULL,
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE TABLE IF NOT EXISTS subscriptions (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          patient_id INTEGER NOT NULL,
          plan_code TEXT NOT NULL,
          price_paid REAL NOT NULL DEFAULT 0,
          status TEXT NOT NULL CHECK (status IN ('Active', 'Cancelled', 'Expired')) DEFAULT 'Active',
          starts_at TEXT NOT NULL,
          expires_at TEXT,
          payment_mode TEXT NOT NULL DEFAULT 'free',
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          FOREIGN KEY (patient_id) REFERENCES patients(id) ON DELETE CASCADE,
          FOREIGN KEY (plan_code) REFERENCES subscription_plans(code) ON DELETE RESTRICT
        );

        CREATE INDEX IF NOT EXISTS idx_subscriptions_patient ON subscriptions(patient_id);

        -- Email / Notification Events
        CREATE TABLE IF NOT EXISTS notifications (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          recipient_role TEXT NOT NULL CHECK (recipient_role IN ('admin', 'patient')),
          recipient_id INTEGER,
          recipient_email TEXT NOT NULL,
          event_type TEXT NOT NULL,
          subject TEXT NOT NULL,
          body_preview TEXT NOT NULL,
          delivery_mode TEXT NOT NULL CHECK (delivery_mode IN ('smtp_sent', 'simulated', 'failed')),
          delivery_note TEXT NOT NULL DEFAULT '',
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        -- Verification & Password Reset Tokens (SHA-256 hashed at rest)
        CREATE TABLE IF NOT EXISTS verification_tokens (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          patient_id INTEGER NOT NULL,
          purpose TEXT NOT NULL CHECK (purpose IN ('email_verify', 'password_reset')),
          token_hash TEXT NOT NULL UNIQUE,
          expires_at TEXT NOT NULL,
          used_at TEXT,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          FOREIGN KEY (patient_id) REFERENCES patients(id) ON DELETE CASCADE
        );

        -- Server-side opaque sessions (SHA-256 hashed at rest)
        CREATE TABLE IF NOT EXISTS sessions (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          token_hash TEXT NOT NULL UNIQUE,
          role TEXT NOT NULL CHECK (role IN ('admin', 'patient')),
          user_id INTEGER NOT NULL,
          expires_at TEXT NOT NULL,
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        -- Administrative & AI Audit Logs
        CREATE TABLE IF NOT EXISTS audit_logs (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          actor_role TEXT NOT NULL,
          actor_id INTEGER,
          action TEXT NOT NULL,
          entity_type TEXT NOT NULL,
          entity_id TEXT,
          details TEXT NOT NULL DEFAULT '',
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
      `);

      db.prepare('INSERT INTO schema_migrations (version, name) VALUES (?, ?)').run(
        1,
        'initial_healthcare_schema'
      );
      db.exec('COMMIT;');
    } catch (err) {
      db.exec('ROLLBACK;');
      throw err;
    }
  }

  // Migration 2: ROYALS Hospital identity, reception phone, clear pre-seeded doctors
  if (!applied.has(2)) {
    db.exec('BEGIN;');
    try {
      const cols = db.prepare('PRAGMA table_info(hospital_settings)').all() as Array<{ name: string }>;
      if (!cols.some((c) => c.name === 'reception_phone')) {
        db.exec("ALTER TABLE hospital_settings ADD COLUMN reception_phone TEXT NOT NULL DEFAULT '';");
      }

      // Remove auto-seeded doctors only if no appointments reference them
      const apptCount = (db.prepare('SELECT COUNT(*) as c FROM appointments').get() as { c: number }).c;
      if (apptCount === 0) {
        db.exec(`
          DELETE FROM doctors
          WHERE contact_email LIKE '%@clearviewhospital.example';
        `);
      }

      // Update hospital settings to ROYALS Hospital details
      const existingSettings = db.prepare('SELECT id FROM hospital_settings WHERE id = 1').get();
      if (existingSettings) {
        db.prepare(`
          UPDATE hospital_settings
          SET hospital_name = 'ROYALS Hospital',
              tagline = 'Trusted outpatient consultations, inpatient rooms, and coordinated patient care.',
              address = 'AITS road, Venkatapuram, Tirupati 517501',
              city = '',
              phone = '9876543210',
              reception_phone = '9848956849',
              emergency_phone = '8688593855',
              official_email = 'tejaswinmodium@gmail.com',
              consultation_hours = 'Mon–Sat, 09:00 AM – 06:00 PM',
              updated_at = datetime('now')
          WHERE id = 1
        `).run();
      }

      db.prepare('INSERT INTO schema_migrations (version, name) VALUES (?, ?)').run(
        2,
        'royals_hospital_branding_and_empty_doctors'
      );
      db.exec('COMMIT;');
    } catch (err) {
      db.exec('ROLLBACK;');
      throw err;
    }
  }

  // Migration 3: Doctor availability_status (Active, Busy, Not Attended)
  if (!applied.has(3)) {
    db.exec('BEGIN;');
    try {
      const docCols = db.prepare('PRAGMA table_info(doctors)').all() as Array<{ name: string }>;
      if (!docCols.some((c) => c.name === 'availability_status')) {
        db.exec(
          "ALTER TABLE doctors ADD COLUMN availability_status TEXT NOT NULL DEFAULT 'Active' CHECK (availability_status IN ('Active', 'Busy', 'Not Attended'));"
        );
      }
      db.prepare('INSERT INTO schema_migrations (version, name) VALUES (?, ?)').run(
        3,
        'doctor_availability_status'
      );
      db.exec('COMMIT;');
    } catch (err) {
      db.exec('ROLLBACK;');
      throw err;
    }
  }

  // Migration 4: Hospital Operations / Surgical Procedures monitoring table
  if (!applied.has(4)) {
    db.exec('BEGIN;');
    try {
      db.exec(`
        CREATE TABLE IF NOT EXISTS operations (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          patient_id INTEGER NOT NULL,
          doctor_id INTEGER NOT NULL,
          procedure_name TEXT NOT NULL,
          operating_room TEXT NOT NULL DEFAULT 'OT-1',
          scheduled_date TEXT NOT NULL,
          scheduled_time TEXT NOT NULL,
          status TEXT NOT NULL DEFAULT 'Scheduled' CHECK (status IN ('Scheduled', 'In Progress', 'Completed', 'Cancelled')),
          notes TEXT NOT NULL DEFAULT '',
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now')),
          FOREIGN KEY (patient_id) REFERENCES patients(id) ON DELETE CASCADE,
          FOREIGN KEY (doctor_id) REFERENCES doctors(id) ON DELETE CASCADE
        );
        CREATE INDEX IF NOT EXISTS idx_operations_date ON operations(scheduled_date);
        CREATE INDEX IF NOT EXISTS idx_operations_status ON operations(status);
      `);
      db.prepare('INSERT INTO schema_migrations (version, name) VALUES (?, ?)').run(
        4,
        'hospital_operations_monitoring'
      );
      db.exec('COMMIT;');
    } catch (err) {
      db.exec('ROLLBACK;');
      throw err;
    }
  }

  // Migration 5: Staff Management, Queue Management, Feedback & Reviews, Helpdesk/Support, Discharge Details
  if (!applied.has(5)) {
    db.exec('BEGIN;');
    try {
      db.exec(`
        CREATE TABLE IF NOT EXISTS staff (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          full_name TEXT NOT NULL,
          role TEXT NOT NULL,
          department TEXT NOT NULL DEFAULT 'General',
          shift TEXT NOT NULL DEFAULT 'Morning' CHECK (shift IN ('Morning', 'Evening', 'Night', 'Rotating')),
          phone TEXT NOT NULL DEFAULT '',
          email TEXT NOT NULL DEFAULT '',
          status TEXT NOT NULL DEFAULT 'Active' CHECK (status IN ('Active', 'On Leave', 'Inactive')),
          joined_date TEXT NOT NULL DEFAULT '',
          notes TEXT NOT NULL DEFAULT '',
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE TABLE IF NOT EXISTS queue_tokens (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          token_number TEXT NOT NULL,
          queue_date TEXT NOT NULL,
          patient_id INTEGER,
          visitor_name TEXT NOT NULL,
          doctor_id INTEGER,
          department TEXT NOT NULL DEFAULT 'General Medicine',
          priority TEXT NOT NULL DEFAULT 'Normal' CHECK (priority IN ('Normal', 'Senior Citizen', 'Urgent')),
          status TEXT NOT NULL DEFAULT 'Waiting' CHECK (status IN ('Waiting', 'Called', 'In Consultation', 'Completed', 'Skipped')),
          notes TEXT NOT NULL DEFAULT '',
          called_at TEXT,
          completed_at TEXT,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          FOREIGN KEY (patient_id) REFERENCES patients(id) ON DELETE SET NULL,
          FOREIGN KEY (doctor_id) REFERENCES doctors(id) ON DELETE SET NULL
        );
        CREATE INDEX IF NOT EXISTS idx_queue_date_status ON queue_tokens(queue_date, status);

        CREATE TABLE IF NOT EXISTS feedback (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          patient_id INTEGER,
          reviewer_name TEXT NOT NULL,
          doctor_id INTEGER,
          category TEXT NOT NULL DEFAULT 'Overall',
          rating INTEGER NOT NULL CHECK (rating BETWEEN 1 AND 5),
          comment TEXT NOT NULL DEFAULT '',
          admin_reply TEXT NOT NULL DEFAULT '',
          status TEXT NOT NULL DEFAULT 'Published' CHECK (status IN ('Published', 'Hidden')),
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now')),
          FOREIGN KEY (patient_id) REFERENCES patients(id) ON DELETE SET NULL,
          FOREIGN KEY (doctor_id) REFERENCES doctors(id) ON DELETE SET NULL
        );
        CREATE INDEX IF NOT EXISTS idx_feedback_status ON feedback(status, created_at);

        CREATE TABLE IF NOT EXISTS support_tickets (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          patient_id INTEGER,
          contact_name TEXT NOT NULL,
          contact_email TEXT NOT NULL DEFAULT '',
          subject TEXT NOT NULL,
          category TEXT NOT NULL DEFAULT 'General',
          priority TEXT NOT NULL DEFAULT 'Medium' CHECK (priority IN ('Low', 'Medium', 'High', 'Urgent')),
          description TEXT NOT NULL,
          status TEXT NOT NULL DEFAULT 'Open' CHECK (status IN ('Open', 'In Progress', 'Resolved', 'Closed')),
          admin_response TEXT NOT NULL DEFAULT '',
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now')),
          FOREIGN KEY (patient_id) REFERENCES patients(id) ON DELETE SET NULL
        );
        CREATE INDEX IF NOT EXISTS idx_tickets_status_priority ON support_tickets(status, priority);
      `);

      const admCols = db.prepare('PRAGMA table_info(admissions)').all() as Array<{ name: string }>;
      if (!admCols.some((c) => c.name === 'discharge_condition')) {
        db.exec("ALTER TABLE admissions ADD COLUMN discharge_condition TEXT NOT NULL DEFAULT '';");
      }
      if (!admCols.some((c) => c.name === 'discharge_notes')) {
        db.exec("ALTER TABLE admissions ADD COLUMN discharge_notes TEXT NOT NULL DEFAULT '';");
      }
      if (!admCols.some((c) => c.name === 'follow_up_date')) {
        db.exec('ALTER TABLE admissions ADD COLUMN follow_up_date TEXT;');
      }
      if (!admCols.some((c) => c.name === 'attending_doctor_id')) {
        db.exec('ALTER TABLE admissions ADD COLUMN attending_doctor_id INTEGER;');
      }

      db.prepare('INSERT INTO schema_migrations (version, name) VALUES (?, ?)').run(
        5,
        'hospital_modules_expansion'
      );
      db.exec('COMMIT;');
    } catch (err) {
      db.exec('ROLLBACK;');
      throw err;
    }
  }

  // Migration 6: Patient approval workflow & returning verification, doctor operation details,
  // billing due dates/grace/UPI/cash tracking, subscription payment details, hospital UPI config,
  // CSV report imports, and removing untouched hardcoded room numbers.
  if (!applied.has(6)) {
    db.exec('BEGIN;');
    try {
      const addColIfMissing = (table: string, col: string, def: string) => {
        const cols = db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>;
        if (!cols.some((c) => c.name === col)) {
          db.exec(`ALTER TABLE ${table} ADD COLUMN ${col} ${def};`);
        }
      };

      // Patients: approval status (Pending vs Confirmed), assigned doctor, returning verification, personal email prefs
      addColIfMissing('patients', 'approval_status', "TEXT NOT NULL DEFAULT 'Pending'");
      addColIfMissing('patients', 'assigned_doctor_id', 'INTEGER');
      addColIfMissing('patients', 'details_verified', 'INTEGER NOT NULL DEFAULT 0');
      addColIfMissing('patients', 'last_verified_at', 'TEXT');
      addColIfMissing('patients', 'email_notifications_enabled', 'INTEGER NOT NULL DEFAULT 1');
      addColIfMissing('patients', 'last_notification_at', 'TEXT');

      // Doctors: in-operation tracking & details visible to patients
      addColIfMissing('doctors', 'is_in_operation', 'INTEGER NOT NULL DEFAULT 0');
      addColIfMissing('doctors', 'operation_details', "TEXT NOT NULL DEFAULT ''");
      addColIfMissing('doctors', 'operation_room', "TEXT NOT NULL DEFAULT ''");
      addColIfMissing('doctors', 'operation_start_time', "TEXT NOT NULL DEFAULT ''");
      addColIfMissing('doctors', 'operation_expected_end', "TEXT NOT NULL DEFAULT ''");

      // Bills: due dates, grace period extensions, cash/UPI payment recording
      addColIfMissing('bills', 'due_date', 'TEXT');
      addColIfMissing('bills', 'grace_until', 'TEXT');
      addColIfMissing('bills', 'grace_reason', "TEXT NOT NULL DEFAULT ''");
      addColIfMissing('bills', 'payment_method', "TEXT NOT NULL DEFAULT ''");
      addColIfMissing('bills', 'payment_reference', "TEXT NOT NULL DEFAULT ''");
      addColIfMissing('bills', 'upi_id', "TEXT NOT NULL DEFAULT ''");
      addColIfMissing('bills', 'paid_at', 'TEXT');

      // Subscriptions: payment method & UPI/ref tracking
      addColIfMissing('subscriptions', 'payment_method', "TEXT NOT NULL DEFAULT 'free'");
      addColIfMissing('subscriptions', 'payment_reference', "TEXT NOT NULL DEFAULT ''");
      addColIfMissing('subscriptions', 'upi_id', "TEXT NOT NULL DEFAULT ''");
      addColIfMissing('subscriptions', 'payment_status', "TEXT NOT NULL DEFAULT 'Paid'");

      // Hospital settings: UPI ID for QR/UPI payments
      addColIfMissing('hospital_settings', 'upi_id', "TEXT NOT NULL DEFAULT 'royalshospital@upi'");

      // Uploaded CSV Reports table so admin can add/import CSV reports directly
      db.exec(`
        CREATE TABLE IF NOT EXISTS uploaded_reports (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          report_name TEXT NOT NULL,
          file_name TEXT NOT NULL,
          category TEXT NOT NULL DEFAULT 'General',
          headers_json TEXT NOT NULL,
          rows_json TEXT NOT NULL,
          row_count INTEGER NOT NULL DEFAULT 0,
          notes TEXT NOT NULL DEFAULT '',
          uploaded_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
      `);

      // Remove pre-seeded particular room numbers ONLY if no admissions reference them
      const admCount = (db.prepare('SELECT COUNT(*) as c FROM admissions').get() as { c: number }).c;
      if (admCount === 0) {
        db.exec(`
          DELETE FROM rooms
          WHERE room_number IN ('101', '102', '201', '202', '301', '302', '401', '402')
            AND (
              notes LIKE '%4-bed shared ward%'
              OR notes LIKE '%east-wing general ward%'
              OR notes LIKE '%Twin-sharing room%'
              OR notes LIKE '%Single occupancy%'
              OR notes LIKE '%Monitored intensive care%'
              OR notes LIKE '%Scheduled equipment calibration%'
            );
        `);
      }

      db.prepare('INSERT INTO schema_migrations (version, name) VALUES (?, ?)').run(
        6,
        'approval_operations_billing_upi_csv_reports'
      );
      db.exec('COMMIT;');
    } catch (err) {
      db.exec('ROLLBACK;');
      throw err;
    }
  }

  seedReferenceData();
}

function seedReferenceData(): void {
  // Hospital Settings singleton — ROYALS Hospital (admin can update address & contact details)
  const settingsRow = db.prepare('SELECT id FROM hospital_settings WHERE id = 1').get();
  if (!settingsRow) {
    db.prepare(`
      INSERT INTO hospital_settings (
        id, hospital_name, tagline, address, city, phone, reception_phone, emergency_phone,
        official_email, consultation_hours, upi_id, logo_path
      ) VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)
    `).run(
      'ROYALS Hospital',
      'Trusted outpatient consultations, inpatient rooms, and coordinated patient care.',
      'AITS road, Venkatapuram, Tirupati 517501',
      '',
      '9876543210',
      '9848956849',
      '8688593855',
      'tejaswinmodium@gmail.com',
      'Mon–Sat, 09:00 AM – 06:00 PM',
      'royalshospital@upi'
    );
  }

  // Subscription Plans (strictly 3 plans: Free, Plus ₹99, Premium ₹199)
  const planCount = (
    db.prepare('SELECT COUNT(*) as c FROM subscription_plans').get() as { c: number }
  ).c;
  if (planCount === 0) {
    const insertPlan = db.prepare(`
      INSERT INTO subscription_plans (code, name, monthly_price, description, features_json)
      VALUES (?, ?, ?, ?, ?)
    `);
    insertPlan.run(
      'free',
      'Free Plan',
      0,
      'Essential hospital portal access and standard appointment booking for every patient.',
      JSON.stringify([
        'Patient registration and profile management',
        'Browse confirmed doctor directory',
        'Standard appointment booking and rescheduling',
        'View personal appointment history',
        'Essential email notifications',
        'View personal room and billing records',
      ])
    );
    insertPlan.run(
      'plus',
      'Plus',
      99,
      'Enhanced scheduling convenience, downloadable appointment summaries, and reminders.',
      JSON.stringify([
        'All Free Plan features included',
        'Enhanced appointment reminder logs',
        'Expanded appointment history filtering',
        'Downloadable printable appointment summaries',
        'Quick follow-up scheduling preferences',
      ])
    );
    insertPlan.run(
      'premium',
      'Premium',
      199,
      'Complete administrative convenience with downloadable account summaries and priority notifications.',
      JSON.stringify([
        'All Plus Plan features included',
        'Advanced appointment management overview',
        'Enhanced personal dashboard insights',
        'Downloadable full account & billing summaries',
        'Extended notification preference controls',
      ])
    );
  }

  // NO preloaded doctors — admin uploads doctor profiles from the Admin Console.
  // NO preloaded patients — patients register themselves with their personal email.
  // NO preloaded room numbers — admin defines and updates all rooms from the Admin Console.
}

export function logAudit(
  actorRole: 'admin' | 'patient' | 'system',
  actorId: number | null,
  action: string,
  entityType: string,
  entityId: string | number | null,
  details: string
): void {
  db.prepare(`
    INSERT INTO audit_logs (actor_role, actor_id, action, entity_type, entity_id, details)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(actorRole, actorId, action, entityType, entityId !== null ? String(entityId) : null, details);
}
