import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express, { type Request, type Response } from 'express';
import { z } from 'zod';
import { db, logAudit, RESOLVED_DB_PATH, UPLOADS_DIR } from './db.ts';
import {
  clearSessionCookie,
  createOpaqueToken,
  createRateLimiter,
  createSession,
  getAdminProvisioningState,
  hashPassword,
  hashToken,
  requireAdmin,
  requireAuth,
  requirePatient,
  resolveUserFromRequest,
  revokeSession,
  setSessionCookie,
  verifyPassword,
} from './auth.ts';
import { dispatchNotification, isSmtpConfigured } from './email.ts';
import { runAdministrativeAssistant, synthesizeVoiceSpeech, transcribeVoiceAudio } from './ai.ts';
import {
  calculateBillTotals,
  escapeCsvCell,
  getDoctorAvailableSlots,
  hasAdmissionOverlap,
  hasAppointmentConflict,
  isValidEmail,
  isValidIsoDate,
  isValidPhone,
  isValidTimeHHMM,
  validatePasswordStrength,
  validateSubscriptionTransition,
  type AdmissionRef,
  type AppointmentSlotRef,
  type PlanCode,
} from '../src/shared/healthcareRules.ts';

export const apiRouter = express.Router();

const authLimiter = createRateLimiter(15 * 60 * 1000, 40);
const aiLimiter = createRateLimiter(60 * 1000, 30);

function getActiveAppointmentsForDoctor(doctorId: number, date?: string): AppointmentSlotRef[] {
  const rows = (
    date
      ? db
          .prepare(
            "SELECT id, doctor_id, appointment_date, appointment_time, status FROM appointments WHERE doctor_id = ? AND appointment_date = ? AND status IN ('Pending', 'Confirmed', 'Rescheduled')"
          )
          .all(doctorId, date)
      : db
          .prepare(
            "SELECT id, doctor_id, appointment_date, appointment_time, status FROM appointments WHERE doctor_id = ? AND status IN ('Pending', 'Confirmed', 'Rescheduled')"
          )
          .all(doctorId)
  ) as Array<{
    id: number;
    doctor_id: number;
    appointment_date: string;
    appointment_time: string;
    status: AppointmentSlotRef['status'];
  }>;

  return rows.map((r) => ({
    id: r.id,
    doctorId: r.doctor_id,
    date: r.appointment_date,
    time: r.appointment_time,
    status: r.status,
  }));
}

function generateBillNumber(): string {
  const year = new Date().getFullYear();
  const row = db.prepare('SELECT MAX(id) as max_id FROM bills').get() as { max_id: number | null };
  const next = (row.max_id || 0) + 1;
  return `CVH-${year}-${String(next).padStart(4, '0')}`;
}

function safeParseJsonArray(raw: string): string[] {
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.map(String) : [];
  } catch {
    return [];
  }
}

// =========================================================================
// PUBLIC ENDPOINTS (hospital config, confirmed active doctors, 3 plans)
// =========================================================================

apiRouter.get('/public/settings', (req: Request, res: Response) => {
  const row = db.prepare('SELECT * FROM hospital_settings WHERE id = 1').get() as Record<string, unknown> | undefined;
  const caller = resolveUserFromRequest(req);
  const isAdmin = caller?.role === 'admin';
  res.json({
    hospitalName: row?.hospital_name || 'ROYALS Hospital',
    tagline: row?.tagline || '',
    address: row?.address || '',
    city: row?.city || '',
    phone: row?.phone || '',
    receptionPhone: row?.reception_phone || '',
    emergencyPhone: row?.emergency_phone || '',
    // Hospital's personal/official email is strictly visible to authenticated admin only
    officialEmail: isAdmin ? row?.official_email || '' : '',
    consultationHours: row?.consultation_hours || '',
    upiId: row?.upi_id || 'royalshospital@upi',
    logoPath: row?.logo_path || null,
    smtpConfigured: isSmtpConfigured(),
    razorpayConfigured: Boolean(process.env.RAZORPAY_KEY_ID && process.env.RAZORPAY_KEY_SECRET),
  });
});

apiRouter.get('/public/doctors', (req: Request, res: Response) => {
  const search = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase() : '';
  const specialization =
    typeof req.query.specialization === 'string' ? req.query.specialization.trim().toLowerCase() : '';

  const rows = db
    .prepare(`
      SELECT id, full_name, qualifications, specialization, department,
             experience_years, consultation_fee, available_days, start_time,
             end_time, bio, avatar_path, availability_status,
             is_in_operation, operation_details, operation_room,
             operation_start_time, operation_expected_end
      FROM doctors
      WHERE is_confirmed = 1 AND is_active = 1
      ORDER BY full_name ASC
    `)
    .all() as Array<Record<string, unknown>>;

  const filtered = rows.filter((d) => {
    const matchSearch =
      !search ||
      String(d.full_name).toLowerCase().includes(search) ||
      String(d.specialization).toLowerCase().includes(search) ||
      String(d.department).toLowerCase().includes(search);
    const matchSpec =
      !specialization || specialization === 'all' || String(d.specialization).toLowerCase() === specialization;
    return matchSearch && matchSpec;
  });

  res.json({ doctors: filtered });
});

apiRouter.get('/public/doctors/:id/slots', (req: Request, res: Response) => {
  const doctorId = Number(req.params.id);
  const date = typeof req.query.date === 'string' ? req.query.date.trim() : '';
  if (!Number.isInteger(doctorId) || doctorId <= 0 || !isValidIsoDate(date)) {
    res.status(400).json({ error: 'Valid doctor ID and YYYY-MM-DD date are required.' });
    return;
  }

  const doctor = db
    .prepare(
      'SELECT id, available_days, start_time, end_time FROM doctors WHERE id = ? AND is_confirmed = 1 AND is_active = 1'
    )
    .get(doctorId) as { id: number; available_days: string; start_time: string; end_time: string } | undefined;

  if (!doctor) {
    res.status(404).json({ error: 'Doctor not found or inactive.' });
    return;
  }

  const existing = getActiveAppointmentsForDoctor(doctorId, date);
  const result = getDoctorAvailableSlots(
    {
      availableDays: doctor.available_days,
      startTime: doctor.start_time,
      endTime: doctor.end_time,
      slotMinutes: 30,
    },
    doctorId,
    date,
    existing
  );

  res.json(result);
});

apiRouter.get('/public/plans', (_req: Request, res: Response) => {
  const rows = db
    .prepare('SELECT id, code, name, monthly_price, description, features_json FROM subscription_plans ORDER BY monthly_price ASC')
    .all() as Array<{
    id: number;
    code: PlanCode;
    name: string;
    monthly_price: number;
    description: string;
    features_json: string;
  }>;

  res.json({
    plans: rows.map((p) => ({
      id: p.id,
      code: p.code,
      name: p.name,
      monthlyPrice: p.monthly_price,
      description: p.description,
      features: safeParseJsonArray(p.features_json),
    })),
  });
});

// Public aggregate-only operational analytics (strictly NO PII, NO revenue, NO patient lists)
apiRouter.get('/public/analytics', (_req: Request, res: Response) => {
  const today = new Date().toISOString().slice(0, 10);
  const count = (sql: string, ...params: Array<string | number>) =>
    Number((db.prepare(sql).get(...params) as { n: number }).n || 0);

  const totalBookedAppointments = count('SELECT COUNT(*) as n FROM appointments');
  const pendingAppointments = count("SELECT COUNT(*) as n FROM appointments WHERE status = 'Pending'");
  const confirmedAppointments = count("SELECT COUNT(*) as n FROM appointments WHERE status = 'Confirmed'");
  const rescheduledAppointments = count("SELECT COUNT(*) as n FROM appointments WHERE status = 'Rescheduled'");
  const completedAppointments = count("SELECT COUNT(*) as n FROM appointments WHERE status = 'Completed'");
  const cancelledAppointments = count("SELECT COUNT(*) as n FROM appointments WHERE status = 'Cancelled'");
  const completionRate =
    totalBookedAppointments > 0 ? Math.round((completedAppointments / totalBookedAppointments) * 100) : 0;
  const cancellationRate =
    totalBookedAppointments > 0 ? Math.round((cancelledAppointments / totalBookedAppointments) * 100) : 0;

  const todayBooked = count('SELECT COUNT(*) as n FROM appointments WHERE appointment_date = ?', today);
  const todayCompleted = count(
    "SELECT COUNT(*) as n FROM appointments WHERE appointment_date = ? AND status = 'Completed'",
    today
  );

  const totalOperations = count('SELECT COUNT(*) as n FROM operations');
  const operationsScheduled = count("SELECT COUNT(*) as n FROM operations WHERE status = 'Scheduled'");
  const operationsInProgress = count("SELECT COUNT(*) as n FROM operations WHERE status = 'In Progress'");
  const operationsCompleted = count("SELECT COUNT(*) as n FROM operations WHERE status = 'Completed'");
  const operationsCancelled = count("SELECT COUNT(*) as n FROM operations WHERE status = 'Cancelled'");

  const totalDoctors = count('SELECT COUNT(*) as n FROM doctors WHERE is_active = 1');
  const doctorsActive = count(
    "SELECT COUNT(*) as n FROM doctors WHERE is_active = 1 AND availability_status = 'Active'"
  );
  const doctorsBusy = count(
    "SELECT COUNT(*) as n FROM doctors WHERE is_active = 1 AND availability_status = 'Busy'"
  );
  const doctorsNotAttended = count(
    "SELECT COUNT(*) as n FROM doctors WHERE is_active = 1 AND availability_status = 'Not Attended'"
  );

  const availableRooms = count("SELECT COUNT(*) as n FROM rooms WHERE is_active = 1 AND status = 'Available'");
  const occupiedRooms = count("SELECT COUNT(*) as n FROM rooms WHERE is_active = 1 AND status = 'Occupied'");
  const maintenanceRooms = count(
    "SELECT COUNT(*) as n FROM rooms WHERE is_active = 1 AND status = 'Maintenance'"
  );
  const totalRooms = availableRooms + occupiedRooms + maintenanceRooms;
  const roomUtilizationPct = totalRooms > 0 ? Math.round((occupiedRooms / totalRooms) * 100) : 0;

  // 14-day booked vs completed appointment series (zero-filled)
  const rawDaily = db
    .prepare(`
      SELECT appointment_date as date,
             COUNT(*) as booked,
             SUM(CASE WHEN status = 'Completed' THEN 1 ELSE 0 END) as completed
      FROM appointments
      WHERE appointment_date >= date('now', '-13 days')
      GROUP BY appointment_date
      ORDER BY appointment_date ASC
    `)
    .all() as Array<{ date: string; booked: number; completed: number }>;
  const dailyMap = new Map(rawDaily.map((d) => [d.date, { booked: Number(d.booked), completed: Number(d.completed) }]));
  const dailyAppointments14d: Array<{ date: string; booked: number; completed: number }> = [];
  for (let i = 13; i >= 0; i--) {
    const dt = new Date();
    dt.setDate(dt.getDate() - i);
    const key = dt.toISOString().slice(0, 10);
    const hit = dailyMap.get(key) || { booked: 0, completed: 0 };
    dailyAppointments14d.push({ date: key, booked: hit.booked, completed: hit.completed });
  }

  const appointmentsByStatus = [
    { status: 'Pending', count: pendingAppointments },
    { status: 'Confirmed', count: confirmedAppointments },
    { status: 'Completed', count: completedAppointments },
    { status: 'Rescheduled', count: rescheduledAppointments },
    { status: 'Cancelled', count: cancelledAppointments },
  ];

  const operationsByStatus = [
    { status: 'Scheduled', count: operationsScheduled },
    { status: 'In Progress', count: operationsInProgress },
    { status: 'Completed', count: operationsCompleted },
    { status: 'Cancelled', count: operationsCancelled },
  ];

  res.json({
    summary: {
      totalBookedAppointments,
      completedAppointments,
      pendingAppointments,
      confirmedAppointments,
      rescheduledAppointments,
      cancelledAppointments,
      completionRate,
      cancellationRate,
      todayBooked,
      todayCompleted,
      totalOperations,
      operationsScheduled,
      operationsInProgress,
      operationsCompleted,
      operationsCancelled,
      totalDoctors,
      doctorsActive,
      doctorsBusy,
      doctorsNotAttended,
      totalRooms,
      availableRooms,
      occupiedRooms,
      maintenanceRooms,
      roomUtilizationPct,
    },
    dailyAppointments14d,
    appointmentsByStatus,
    operationsByStatus,
    updatedAt: new Date().toISOString(),
  });
});

// =========================================================================
// AUTHENTICATION (Single Admin + Patient Registration/Login/Verify/Reset)
// =========================================================================

apiRouter.get('/auth/me', (req: Request, res: Response) => {
  const user = resolveUserFromRequest(req);
  if (!user) {
    res.json({ user: null });
    return;
  }
  let avatarPath: string | null = null;
  if (user.role === 'admin') {
    const row = db.prepare('SELECT avatar_path FROM admins WHERE id = ?').get(user.id) as { avatar_path: string | null } | undefined;
    avatarPath = row?.avatar_path || null;
  } else {
    const row = db.prepare('SELECT avatar_path FROM patients WHERE id = ?').get(user.id) as { avatar_path: string | null } | undefined;
    avatarPath = row?.avatar_path || null;
  }
  res.json({ user: { ...user, avatarPath } });
});

apiRouter.get('/auth/admin/status', (_req: Request, res: Response) => {
  const state = getAdminProvisioningState();
  res.json({
    setupRequired: state.setupRequired,
    hasEnvAdmin: state.hasEnvAdmin,
    isClaimed: state.isClaimed,
  });
});

// One-time initial admin claim route (locks permanently once id = 1 exists or env password is set)
apiRouter.post('/auth/admin/setup', authLimiter, (req: Request, res: Response) => {
  const state = getAdminProvisioningState();
  if (!state.setupRequired) {
    res.status(403).json({
      error: 'The single hospital administrator account is already provisioned. Public admin registration is disabled.',
    });
    return;
  }

  const schema = z.object({
    fullName: z.string().trim().min(2).max(120),
    email: z.string().trim().min(5).max(254),
    password: z.string().min(8).max(128),
    mobile: z.string().trim().max(25).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Please complete all required fields accurately.' });
    return;
  }

  const email = parsed.data.email.toLowerCase();
  if (!isValidEmail(email)) {
    res.status(400).json({ error: 'Enter a valid official hospital email address.' });
    return;
  }
  const pwdCheck = validatePasswordStrength(parsed.data.password);
  if (!pwdCheck.valid) {
    res.status(400).json({ error: pwdCheck.message });
    return;
  }

  const patientConflict = db.prepare('SELECT id FROM patients WHERE lower(email) = ?').get(email);
  if (patientConflict) {
    res.status(409).json({
      error: 'That email address is already registered to a patient account. Please use a dedicated administrator email.',
    });
    return;
  }

  try {
    const passwordHash = hashPassword(parsed.data.password);
    db.prepare(`
      INSERT INTO admins (id, full_name, email, mobile, password_hash)
      VALUES (1, ?, ?, ?, ?)
    `).run(parsed.data.fullName, email, parsed.data.mobile || '', passwordHash);

    logAudit('admin', 1, 'ADMIN_INITIAL_SETUP', 'admins', 1, 'Permanent single hospital admin account claimed.');

    const { token } = createSession('admin', 1);
    setSessionCookie(res, token);
    res.status(201).json({
      token,
      user: {
        id: 1,
        role: 'admin',
        email,
        fullName: parsed.data.fullName,
        emailVerified: true,
        avatarPath: null,
      },
    });
  } catch {
    res.status(409).json({ error: 'An administrator account already exists.' });
  }
});

apiRouter.post('/auth/admin/login', authLimiter, (req: Request, res: Response) => {
  const schema = z.object({
    email: z.string().trim().min(5).max(254),
    password: z.string().min(1).max(128),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Email and password are required.' });
    return;
  }

  const email = parsed.data.email.toLowerCase();
  const password = parsed.data.password;

  // Check if environment-configured admin credentials override claimed fallback
  const envEmail = process.env.ADMIN_EMAIL?.trim().toLowerCase() || '';
  const envPassword = process.env.ADMIN_PASSWORD || '';

  if (envEmail && envPassword) {
    const emailMatches = email === envEmail;
    const pwdBuf = Buffer.from(password);
    const envBuf = Buffer.from(envPassword);
    const pwdMatches = pwdBuf.length === envBuf.length && crypto.timingSafeEqual(pwdBuf, envBuf);

    if (!emailMatches || !pwdMatches) {
      res.status(401).json({ error: 'Invalid administrator credentials.' });
      return;
    }

    // Ensure singleton row id = 1 exists for foreign/profile operations
    const existing = db.prepare('SELECT id, full_name, avatar_path FROM admins WHERE id = 1').get() as
      | { id: number; full_name: string; avatar_path: string | null }
      | undefined;
    if (!existing) {
      db.prepare(`
        INSERT INTO admins (id, full_name, email, mobile, password_hash)
        VALUES (1, ?, ?, '', ?)
      `).run('Hospital Administrator', envEmail, hashPassword(envPassword));
    }

    const row = db.prepare('SELECT id, full_name, email, avatar_path FROM admins WHERE id = 1').get() as {
      id: number;
      full_name: string;
      email: string;
      avatar_path: string | null;
    };
    const { token } = createSession('admin', 1);
    setSessionCookie(res, token);
    logAudit('admin', 1, 'ADMIN_LOGIN', 'admins', 1, 'Administrator signed in.');
    res.json({
      token,
      user: {
        id: 1,
        role: 'admin',
        email: envEmail,
        fullName: row.full_name,
        emailVerified: true,
        avatarPath: row.avatar_path,
      },
    });
    return;
  }

  const admin = db
    .prepare('SELECT id, full_name, email, password_hash, avatar_path FROM admins WHERE id = 1')
    .get() as
    | { id: number; full_name: string; email: string; password_hash: string; avatar_path: string | null }
    | undefined;

  if (!admin || admin.email.toLowerCase() !== email || !verifyPassword(password, admin.password_hash)) {
    res.status(401).json({ error: 'Invalid administrator credentials.' });
    return;
  }

  const { token } = createSession('admin', 1);
  setSessionCookie(res, token);
  logAudit('admin', 1, 'ADMIN_LOGIN', 'admins', 1, 'Administrator signed in.');
  res.json({
    token,
    user: {
      id: 1,
      role: 'admin',
      email: admin.email,
      fullName: admin.full_name,
      emailVerified: true,
      avatarPath: admin.avatar_path,
    },
  });
});

apiRouter.post('/auth/patient/register', authLimiter, async (req: Request, res: Response) => {
  const schema = z.object({
    fullName: z.string().trim().min(2).max(120),
    email: z.string().trim().min(5).max(254),
    mobile: z.string().trim().min(7).max(25),
    dateOfBirth: z.string().trim().optional(),
    gender: z.string().trim().max(30).optional(),
    address: z.string().trim().max(250).optional(),
    password: z.string().min(8).max(128),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Please complete all required fields accurately.' });
    return;
  }

  const email = parsed.data.email.toLowerCase();
  if (!isValidEmail(email)) {
    res.status(400).json({ error: 'Please enter a valid email address.' });
    return;
  }
  if (!isValidPhone(parsed.data.mobile)) {
    res.status(400).json({ error: 'Please enter a valid mobile number.' });
    return;
  }
  if (parsed.data.dateOfBirth && !isValidIsoDate(parsed.data.dateOfBirth)) {
    res.status(400).json({ error: 'Date of birth must be in YYYY-MM-DD format.' });
    return;
  }
  const pwdCheck = validatePasswordStrength(parsed.data.password);
  if (!pwdCheck.valid) {
    res.status(400).json({ error: pwdCheck.message });
    return;
  }

  const exists = db.prepare('SELECT id FROM patients WHERE lower(email) = ?').get(email);
  if (exists) {
    res.status(409).json({ error: 'An account with this email address already exists.' });
    return;
  }

  const adminRow = db.prepare('SELECT email FROM admins WHERE id = 1').get() as { email: string } | undefined;
  const envAdminEmail = process.env.ADMIN_EMAIL?.trim().toLowerCase() || '';
  if ((adminRow && adminRow.email.toLowerCase() === email) || (envAdminEmail && envAdminEmail === email)) {
    res.status(403).json({
      error: 'This email address is permanently reserved for the hospital administrator and cannot be used for a patient account.',
    });
    return;
  }

  const passwordHash = hashPassword(parsed.data.password);
  const insert = db
    .prepare(`
      INSERT INTO patients (full_name, email, mobile, date_of_birth, gender, address, password_hash, email_verified, is_active, approval_status)
      VALUES (?, ?, ?, ?, ?, ?, ?, 0, 1, 'Pending')
    `)
    .run(
      parsed.data.fullName,
      email,
      parsed.data.mobile,
      parsed.data.dateOfBirth || null,
      parsed.data.gender || null,
      parsed.data.address || '',
      passwordHash
    );
  const patientId = Number(insert.lastInsertRowid);

  // Assign default Free Plan subscription
  const today = new Date().toISOString().slice(0, 10);
  db.prepare(`
    INSERT INTO subscriptions (patient_id, plan_code, price_paid, status, starts_at, expires_at, payment_mode)
    VALUES (?, 'free', 0, 'Active', ?, NULL, 'free')
  `).run(patientId, today);

  // Issue email verification token (24h expiry)
  const rawVerifyToken = createOpaqueToken();
  const verifyExpires = new Date(Date.now() + 24 * 3600 * 1000).toISOString();
  db.prepare(
    "INSERT INTO verification_tokens (patient_id, purpose, token_hash, expires_at) VALUES (?, 'email_verify', ?, ?)"
  ).run(patientId, hashToken(rawVerifyToken), verifyExpires);

  const notif = await dispatchNotification({
    recipientRole: 'patient',
    recipientId: patientId,
    recipientEmail: email,
    eventType: 'email_verification',
    subject: 'Welcome to ROYALS Hospital — Registration Pending Review',
    bodyPreview: `Welcome, ${parsed.data.fullName}. Your account is registered with your personal email (${email}) and added to the hospital approval pending list. You will receive notifications at this email once confirmed.`,
  });

  logAudit('patient', patientId, 'PATIENT_REGISTERED', 'patients', patientId, `Registered ${email} (Pending Approval)`);

  const { token } = createSession('patient', patientId);
  setSessionCookie(res, token);

  res.status(201).json({
    token,
    user: {
      id: patientId,
      role: 'patient',
      email,
      fullName: parsed.data.fullName,
      emailVerified: false,
      approvalStatus: 'Pending',
      assignedDoctorId: null,
      detailsVerified: false,
      avatarPath: null,
    },
    notificationMode: notif.deliveryMode,
    // In simulated mode only (no SMTP configured), return token so local demonstration can verify cleanly
    simulatedVerificationToken: notif.deliveryMode === 'simulated' ? rawVerifyToken : undefined,
  });
});

apiRouter.post('/auth/patient/login', authLimiter, (req: Request, res: Response) => {
  const schema = z.object({
    email: z.string().trim().min(5).max(254),
    password: z.string().min(1).max(128),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Email and password are required.' });
    return;
  }

  const email = parsed.data.email.trim().toLowerCase();
  const patient = db
    .prepare(
      'SELECT id, full_name, email, password_hash, avatar_path, email_verified, is_active, approval_status, assigned_doctor_id, details_verified FROM patients WHERE lower(trim(email)) = ?'
    )
    .get(email) as
    | {
        id: number;
        full_name: string;
        email: string;
        password_hash: string;
        avatar_path: string | null;
        email_verified: number;
        is_active: number;
        approval_status?: string;
        assigned_doctor_id?: number | null;
        details_verified?: number;
      }
    | undefined;

  if (!patient) {
    res.status(401).json({
      error: 'No patient account found with this email address. Please register first under "New User Register".',
    });
    return;
  }
  if (!verifyPassword(parsed.data.password, patient.password_hash)) {
    res.status(401).json({ error: 'Incorrect password. Please try again or use Forgot password.' });
    return;
  }
  if (patient.is_active !== 1) {
    res.status(403).json({ error: 'This patient account has been deactivated. Please contact the hospital administration.' });
    return;
  }

  const { token } = createSession('patient', patient.id);
  setSessionCookie(res, token);
  res.json({
    token,
    user: {
      id: patient.id,
      role: 'patient',
      email: patient.email,
      fullName: patient.full_name,
      emailVerified: patient.email_verified === 1,
      approvalStatus: patient.approval_status === 'Confirmed' ? 'Confirmed' : 'Pending',
      assignedDoctorId: patient.assigned_doctor_id || null,
      detailsVerified: patient.details_verified === 1,
      avatarPath: patient.avatar_path,
    },
  });
});

// Unified single login page endpoint: resolves permanent single admin OR registered patient
apiRouter.post('/auth/login', authLimiter, (req: Request, res: Response) => {
  const schema = z.object({
    email: z.string().trim().min(5).max(254),
    password: z.string().min(1).max(128),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Email and password are required.' });
    return;
  }

  const email = parsed.data.email.toLowerCase();
  const password = parsed.data.password;

  // 1. Check environment-configured permanent admin credentials
  const envEmail = process.env.ADMIN_EMAIL?.trim().toLowerCase() || '';
  const envPassword = process.env.ADMIN_PASSWORD || '';
  if (envEmail && envPassword && email === envEmail) {
    const pwdBuf = Buffer.from(password);
    const envBuf = Buffer.from(envPassword);
    const pwdMatches = pwdBuf.length === envBuf.length && crypto.timingSafeEqual(pwdBuf, envBuf);
    if (!pwdMatches) {
      res.status(401).json({ error: 'Invalid email address or password.' });
      return;
    }
    const existing = db.prepare('SELECT id FROM admins WHERE id = 1').get();
    if (!existing) {
      db.prepare(`
        INSERT INTO admins (id, full_name, email, mobile, password_hash)
        VALUES (1, ?, ?, '', ?)
      `).run('Hospital Administrator', envEmail, hashPassword(envPassword));
    }
    const row = db.prepare('SELECT id, full_name, avatar_path FROM admins WHERE id = 1').get() as {
      id: number;
      full_name: string;
      avatar_path: string | null;
    };
    const { token } = createSession('admin', 1);
    setSessionCookie(res, token);
    logAudit('admin', 1, 'ADMIN_LOGIN', 'admins', 1, 'Administrator signed in.');
    res.json({
      token,
      user: {
        id: 1,
        role: 'admin',
        email: envEmail,
        fullName: row.full_name,
        emailVerified: true,
        avatarPath: row.avatar_path,
      },
    });
    return;
  }

  // 2. Check database permanent singleton admin (id = 1)
  const admin = db
    .prepare('SELECT id, full_name, email, password_hash, avatar_path FROM admins WHERE id = 1')
    .get() as
    | { id: number; full_name: string; email: string; password_hash: string; avatar_path: string | null }
    | undefined;

  if (admin && admin.email.toLowerCase() === email) {
    if (!verifyPassword(password, admin.password_hash)) {
      res.status(401).json({ error: 'Invalid email address or password.' });
      return;
    }
    const { token } = createSession('admin', 1);
    setSessionCookie(res, token);
    logAudit('admin', 1, 'ADMIN_LOGIN', 'admins', 1, 'Administrator signed in.');
    res.json({
      token,
      user: {
        id: 1,
        role: 'admin',
        email: admin.email,
        fullName: admin.full_name,
        emailVerified: true,
        avatarPath: admin.avatar_path,
      },
    });
    return;
  }

  // 3. Check registered patients
  const patient = db
    .prepare(
      'SELECT id, full_name, email, password_hash, avatar_path, email_verified, is_active, approval_status, assigned_doctor_id, details_verified FROM patients WHERE lower(trim(email)) = ?'
    )
    .get(email) as
    | {
        id: number;
        full_name: string;
        email: string;
        password_hash: string;
        avatar_path: string | null;
        email_verified: number;
        is_active: number;
        approval_status?: string;
        assigned_doctor_id?: number | null;
        details_verified?: number;
      }
    | undefined;

  if (!patient || !verifyPassword(password, patient.password_hash)) {
    res.status(401).json({ error: 'Invalid email address or password.' });
    return;
  }
  if (patient.is_active !== 1) {
    res.status(403).json({ error: 'This patient account has been deactivated. Please contact the hospital administration.' });
    return;
  }

  const { token } = createSession('patient', patient.id);
  setSessionCookie(res, token);
  res.json({
    token,
    user: {
      id: patient.id,
      role: 'patient',
      email: patient.email,
      fullName: patient.full_name,
      emailVerified: patient.email_verified === 1,
      approvalStatus: patient.approval_status === 'Confirmed' ? 'Confirmed' : 'Pending',
      assignedDoctorId: patient.assigned_doctor_id || null,
      detailsVerified: patient.details_verified === 1,
      avatarPath: patient.avatar_path,
    },
  });
});

apiRouter.post('/auth/patient/verify-email', authLimiter, (req: Request, res: Response) => {
  const schema = z.object({ token: z.string().min(10).max(200) });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Verification token is required.' });
    return;
  }
  const tokenHash = hashToken(parsed.data.token.trim());
  const row = db
    .prepare(
      "SELECT id, patient_id, expires_at, used_at FROM verification_tokens WHERE token_hash = ? AND purpose = 'email_verify'"
    )
    .get(tokenHash) as { id: number; patient_id: number; expires_at: string; used_at: string | null } | undefined;

  if (!row || row.used_at || new Date(row.expires_at).getTime() <= Date.now()) {
    res.status(400).json({ error: 'This verification token is invalid or has expired.' });
    return;
  }

  db.prepare("UPDATE verification_tokens SET used_at = datetime('now') WHERE id = ?").run(row.id);
  db.prepare("UPDATE patients SET email_verified = 1, updated_at = datetime('now') WHERE id = ?").run(row.patient_id);
  logAudit('patient', row.patient_id, 'EMAIL_VERIFIED', 'patients', row.patient_id, 'Verified email address.');
  res.json({ message: 'Email address verified successfully.' });
});

apiRouter.post('/auth/patient/request-verify', requirePatient, authLimiter, async (req: Request, res: Response) => {
  const patient = db
    .prepare('SELECT id, full_name, email, email_verified FROM patients WHERE id = ?')
    .get(req.user!.id) as { id: number; full_name: string; email: string; email_verified: number };
  if (patient.email_verified === 1) {
    res.json({ message: 'Your email is already verified.' });
    return;
  }
  const rawToken = createOpaqueToken();
  const expiresAt = new Date(Date.now() + 24 * 3600 * 1000).toISOString();
  db.prepare(
    "INSERT INTO verification_tokens (patient_id, purpose, token_hash, expires_at) VALUES (?, 'email_verify', ?, ?)"
  ).run(patient.id, hashToken(rawToken), expiresAt);

  const notif = await dispatchNotification({
    recipientRole: 'patient',
    recipientId: patient.id,
    recipientEmail: patient.email,
    eventType: 'email_verification',
    subject: 'Verify your patient portal email address',
    bodyPreview: `Hello ${patient.full_name}, use your verification token in the portal to confirm your email.`,
  });

  res.json({
    message:
      notif.deliveryMode === 'smtp_sent'
        ? 'Verification email sent.'
        : 'SMTP is not configured (Demo Mode). Verification event logged below.',
    deliveryMode: notif.deliveryMode,
    simulatedVerificationToken: notif.deliveryMode === 'simulated' ? rawToken : undefined,
  });
});

apiRouter.post('/auth/patient/request-reset', authLimiter, async (req: Request, res: Response) => {
  const schema = z.object({ email: z.string().trim().min(5).max(254) });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Valid email address is required.' });
    return;
  }
  const email = parsed.data.email.toLowerCase();
  const patient = db
    .prepare('SELECT id, full_name, email FROM patients WHERE lower(email) = ? AND is_active = 1')
    .get(email) as { id: number; full_name: string; email: string } | undefined;

  let simulatedResetToken: string | undefined;
  let deliveryMode: 'smtp_sent' | 'simulated' | 'failed' = isSmtpConfigured() ? 'smtp_sent' : 'simulated';

  if (patient) {
    const rawToken = createOpaqueToken();
    const expiresAt = new Date(Date.now() + 60 * 60 * 1000).toISOString();
    db.prepare(
      "INSERT INTO verification_tokens (patient_id, purpose, token_hash, expires_at) VALUES (?, 'password_reset', ?, ?)"
    ).run(patient.id, hashToken(rawToken), expiresAt);

    const notif = await dispatchNotification({
      recipientRole: 'patient',
      recipientId: patient.id,
      recipientEmail: patient.email,
      eventType: 'password_reset',
      subject: 'Password reset requested',
      bodyPreview: `A password reset was requested for your account. Token expires in 1 hour.`,
    });
    deliveryMode = notif.deliveryMode;
    if (notif.deliveryMode === 'simulated') {
      simulatedResetToken = rawToken;
    }
  }

  res.json({
    message:
      deliveryMode === 'smtp_sent'
        ? 'If an account exists for that email, a password reset link has been sent.'
        : 'SMTP is not configured (Demo Mode). If the email exists, a simulated reset event has been logged.',
    deliveryMode,
    simulatedResetToken,
  });
});

apiRouter.post('/auth/patient/reset-password', authLimiter, (req: Request, res: Response) => {
  const schema = z.object({
    token: z.string().min(10).max(200),
    newPassword: z.string().min(8).max(128),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Token and new password are required.' });
    return;
  }
  const pwdCheck = validatePasswordStrength(parsed.data.newPassword);
  if (!pwdCheck.valid) {
    res.status(400).json({ error: pwdCheck.message });
    return;
  }

  const tokenHash = hashToken(parsed.data.token.trim());
  const row = db
    .prepare(
      "SELECT id, patient_id, expires_at, used_at FROM verification_tokens WHERE token_hash = ? AND purpose = 'password_reset'"
    )
    .get(tokenHash) as { id: number; patient_id: number; expires_at: string; used_at: string | null } | undefined;

  if (!row || row.used_at || new Date(row.expires_at).getTime() <= Date.now()) {
    res.status(400).json({ error: 'This password reset token is invalid or has expired.' });
    return;
  }

  db.prepare("UPDATE verification_tokens SET used_at = datetime('now') WHERE id = ?").run(row.id);
  db.prepare("UPDATE patients SET password_hash = ?, updated_at = datetime('now') WHERE id = ?").run(
    hashPassword(parsed.data.newPassword),
    row.patient_id
  );
  // Revoke existing sessions on password reset
  db.prepare("DELETE FROM sessions WHERE role = 'patient' AND user_id = ?").run(row.patient_id);
  logAudit('patient', row.patient_id, 'PASSWORD_RESET', 'patients', row.patient_id, 'Password reset completed.');
  res.json({ message: 'Password updated successfully. You can now sign in.' });
});

apiRouter.post('/auth/logout', (req: Request, res: Response) => {
  resolveUserFromRequest(req);
  if (req.sessionTokenHash) {
    revokeSession(req.sessionTokenHash);
  }
  clearSessionCookie(res);
  res.json({ message: 'Signed out.' });
});

apiRouter.post('/auth/change-password', requireAuth, (req: Request, res: Response) => {
  const schema = z.object({
    currentPassword: z.string().min(1).max(128),
    newPassword: z.string().min(8).max(128),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Current and new password are required.' });
    return;
  }
  const pwdCheck = validatePasswordStrength(parsed.data.newPassword);
  if (!pwdCheck.valid) {
    res.status(400).json({ error: pwdCheck.message });
    return;
  }

  if (req.user!.role === 'admin') {
    const admin = db.prepare('SELECT password_hash FROM admins WHERE id = 1').get() as { password_hash: string };
    if (!verifyPassword(parsed.data.currentPassword, admin.password_hash)) {
      res.status(401).json({ error: 'Current password is incorrect.' });
      return;
    }
    db.prepare("UPDATE admins SET password_hash = ?, updated_at = datetime('now') WHERE id = 1").run(
      hashPassword(parsed.data.newPassword)
    );
    logAudit('admin', 1, 'PASSWORD_CHANGED', 'admins', 1, 'Administrator password updated.');
  } else {
    const patient = db.prepare('SELECT password_hash FROM patients WHERE id = ?').get(req.user!.id) as {
      password_hash: string;
    };
    if (!verifyPassword(parsed.data.currentPassword, patient.password_hash)) {
      res.status(401).json({ error: 'Current password is incorrect.' });
      return;
    }
    db.prepare("UPDATE patients SET password_hash = ?, updated_at = datetime('now') WHERE id = ?").run(
      hashPassword(parsed.data.newPassword),
      req.user!.id
    );
    logAudit('patient', req.user!.id, 'PASSWORD_CHANGED', 'patients', req.user!.id, 'Patient password updated.');
  }

  res.json({ message: 'Password changed successfully.' });
});

// =========================================================================
// SECURE FILE UPLOADS (PNG / JPEG / WebP with magic-byte checks & confinement)
// =========================================================================

apiRouter.post('/uploads/avatar', requireAuth, (req: Request, res: Response) => {
  const schema = z.object({
    dataUrl: z.string().min(32).max(3_200_000),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid image payload.' });
    return;
  }

  const match = parsed.data.dataUrl.match(/^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/=]+)$/);
  if (!match) {
    res.status(400).json({ error: 'Only PNG, JPEG, or WebP images are permitted.' });
    return;
  }

  const declaredExt = match[1] === 'jpeg' ? 'jpg' : match[1];
  const buf = Buffer.from(match[2], 'base64');
  if (buf.length === 0 || buf.length > 2 * 1024 * 1024) {
    res.status(400).json({ error: 'Image file size must be under 2 MB.' });
    return;
  }

  // Verify magic bytes match real image formats
  const isPng = buf.length > 8 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47;
  const isJpg = buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
  const isWebp =
    buf.length > 12 &&
    buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buf.subarray(8, 12).toString('ascii') === 'WEBP';

  if (
    (declaredExt === 'png' && !isPng) ||
    (declaredExt === 'jpg' && !isJpg) ||
    (declaredExt === 'webp' && !isWebp)
  ) {
    res.status(400).json({ error: 'Uploaded file contents do not match the declared image format.' });
    return;
  }

  const filename = `${req.user!.role}_${req.user!.id}_${crypto.randomUUID()}.${declaredExt}`;
  const destPath = path.resolve(UPLOADS_DIR, filename);
  if (!destPath.startsWith(UPLOADS_DIR + path.sep)) {
    res.status(400).json({ error: 'Invalid upload path.' });
    return;
  }

  fs.writeFileSync(destPath, buf);
  const avatarUrl = `/api/uploads/${filename}`;

  if (req.user!.role === 'admin') {
    db.prepare("UPDATE admins SET avatar_path = ?, updated_at = datetime('now') WHERE id = 1").run(avatarUrl);
  } else {
    db.prepare("UPDATE patients SET avatar_path = ?, updated_at = datetime('now') WHERE id = ?").run(
      avatarUrl,
      req.user!.id
    );
  }

  res.json({ avatarPath: avatarUrl });
});

apiRouter.get('/uploads/:filename', requireAuth, (req: Request, res: Response) => {
  const filename = String(req.params.filename || '');
  if (!/^(admin|patient)_\d+_[a-f0-9-]+\.(png|jpg|webp)$/.test(filename)) {
    res.status(400).json({ error: 'Invalid filename.' });
    return;
  }
  // Prevent patients from accessing another patient's uploaded avatar
  if (req.user!.role === 'patient') {
    if (!filename.startsWith(`patient_${req.user!.id}_`)) {
      res.status(403).json({ error: 'Access denied.' });
      return;
    }
  }
  const filePath = path.resolve(UPLOADS_DIR, filename);
  if (!filePath.startsWith(UPLOADS_DIR + path.sep) || !fs.existsSync(filePath)) {
    res.status(404).json({ error: 'File not found.' });
    return;
  }
  res.setHeader('Cache-Control', 'private, max-age=3600');
  res.sendFile(filePath);
});

// =========================================================================
// PATIENT PORTAL ENDPOINTS (strictly scoped to req.user.id)
// =========================================================================

apiRouter.get('/patient/dashboard', requirePatient, (req: Request, res: Response) => {
  const pid = req.user!.id;
  const profile = db
    .prepare(`
      SELECT p.id, p.full_name, p.email, p.mobile, p.date_of_birth, p.gender, p.address,
             p.avatar_path, p.email_verified, p.approval_status, p.assigned_doctor_id,
             p.details_verified, p.last_verified_at, p.email_notifications_enabled,
             p.last_notification_at, p.created_at,
             d.full_name as assigned_doctor_name, d.specialization as assigned_doctor_spec,
             d.is_in_operation as assigned_doctor_in_op, d.operation_room as assigned_doctor_ot,
             d.operation_expected_end as assigned_doctor_op_end
      FROM patients p
      LEFT JOIN doctors d ON d.id = p.assigned_doctor_id
      WHERE p.id = ?
    `)
    .get(pid);

  const upcomingAppointments = db
    .prepare(`
      SELECT a.*, d.full_name as doctor_name, d.specialization, d.consultation_fee,
             d.is_in_operation, d.operation_room, d.operation_details, d.operation_expected_end
      FROM appointments a
      JOIN doctors d ON d.id = a.doctor_id
      WHERE a.patient_id = ? AND a.status IN ('Pending', 'Confirmed', 'Rescheduled')
      ORDER BY a.appointment_date ASC, a.appointment_time ASC
      LIMIT 10
    `)
    .all(pid);

  const activeAdmission = db
    .prepare(`
      SELECT adm.*, r.room_number, r.room_type, r.daily_rate
      FROM admissions adm
      JOIN rooms r ON r.id = adm.room_id
      WHERE adm.patient_id = ? AND adm.status = 'Active'
      ORDER BY adm.id DESC
      LIMIT 1
    `)
    .get(pid);

  const todayStr = new Date().toISOString().slice(0, 10);
  const pendingBills = db
    .prepare("SELECT COUNT(*) as c, COALESCE(SUM(total_amount), 0) as total FROM bills WHERE patient_id = ? AND payment_status = 'Pending'")
    .get(pid) as { c: number; total: number };

  const overdueBills = db
    .prepare(`
      SELECT COUNT(*) as c FROM bills
      WHERE patient_id = ? AND payment_status = 'Pending'
        AND COALESCE(grace_until, due_date) IS NOT NULL
        AND COALESCE(grace_until, due_date) < ?
    `)
    .get(pid, todayStr) as { c: number };

  const activeSubscription = db
    .prepare(`
      SELECT s.*, p.name as plan_name, p.monthly_price
      FROM subscriptions s
      JOIN subscription_plans p ON p.code = s.plan_code
      WHERE s.patient_id = ? AND s.status = 'Active'
      ORDER BY s.id DESC
      LIMIT 1
    `)
    .get(pid);

  res.json({
    profile,
    upcomingAppointments,
    activeAdmission: activeAdmission || null,
    pendingBillsCount: pendingBills.c,
    pendingBillsTotal: pendingBills.total,
    overdueBillsCount: overdueBills.c,
    activeSubscription: activeSubscription || null,
  });
});

// Returning patient verification of previous details, visits & bills
apiRouter.post('/patient/verify-history', requirePatient, (req: Request, res: Response) => {
  const pid = req.user!.id;
  db.prepare(`
    UPDATE patients
    SET details_verified = 1, last_verified_at = datetime('now'), updated_at = datetime('now')
    WHERE id = ?
  `).run(pid);
  logAudit('patient', pid, 'PATIENT_HISTORY_VERIFIED', 'patients', pid, 'Returning patient verified previous details and bills.');
  res.json({ message: 'Your previous details, visits, and bills have been verified.' });
});

// Update patient's notification preferences (strictly sent to their own personal email only)
apiRouter.patch('/patient/notification-preferences', requirePatient, (req: Request, res: Response) => {
  const schema = z.object({ enabled: z.boolean() });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid preference value.' });
    return;
  }
  db.prepare(
    "UPDATE patients SET email_notifications_enabled = ?, updated_at = datetime('now') WHERE id = ?"
  ).run(parsed.data.enabled ? 1 : 0, req.user!.id);
  res.json({
    message: parsed.data.enabled
      ? `Email notifications enabled strictly for ${req.user!.email}.`
      : 'Regular email notifications paused.',
  });
});

apiRouter.put('/patient/profile', requirePatient, (req: Request, res: Response) => {
  const schema = z.object({
    fullName: z.string().trim().min(2).max(120),
    mobile: z.string().trim().min(7).max(25),
    dateOfBirth: z.string().trim().optional().nullable(),
    gender: z.string().trim().max(30).optional().nullable(),
    address: z.string().trim().max(250).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Please enter valid profile details.' });
    return;
  }
  if (!isValidPhone(parsed.data.mobile)) {
    res.status(400).json({ error: 'Please enter a valid mobile number.' });
    return;
  }
  if (parsed.data.dateOfBirth && !isValidIsoDate(parsed.data.dateOfBirth)) {
    res.status(400).json({ error: 'Date of birth must be YYYY-MM-DD.' });
    return;
  }

  db.prepare(`
    UPDATE patients
    SET full_name = ?, mobile = ?, date_of_birth = ?, gender = ?, address = ?, updated_at = datetime('now')
    WHERE id = ?
  `).run(
    parsed.data.fullName,
    parsed.data.mobile,
    parsed.data.dateOfBirth || null,
    parsed.data.gender || null,
    parsed.data.address || '',
    req.user!.id
  );

  logAudit('patient', req.user!.id, 'PATIENT_PROFILE_UPDATED', 'patients', req.user!.id, 'Updated personal profile.');
  res.json({ message: 'Profile updated successfully.' });
});

apiRouter.get('/patient/appointments', requirePatient, (req: Request, res: Response) => {
  const rows = db
    .prepare(`
      SELECT a.*, d.full_name as doctor_name, d.specialization, d.department, d.consultation_fee
      FROM appointments a
      JOIN doctors d ON d.id = a.doctor_id
      WHERE a.patient_id = ?
      ORDER BY a.appointment_date DESC, a.appointment_time DESC
    `)
    .all(req.user!.id);
  res.json({ appointments: rows });
});

apiRouter.post('/patient/appointments', requirePatient, async (req: Request, res: Response) => {
  const schema = z.object({
    doctorId: z.number().int().positive(),
    date: z.string().trim(),
    time: z.string().trim(),
    reason: z.string().trim().max(300).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success || !isValidIsoDate(parsed.data.date) || !isValidTimeHHMM(parsed.data.time)) {
    res.status(400).json({ error: 'Please select a valid doctor, date, and time slot.' });
    return;
  }

  const doctor = db
    .prepare(
      'SELECT id, full_name, available_days, start_time, end_time, consultation_fee, availability_status FROM doctors WHERE id = ? AND is_confirmed = 1 AND is_active = 1'
    )
    .get(parsed.data.doctorId) as
    | {
        id: number;
        full_name: string;
        available_days: string;
        start_time: string;
        end_time: string;
        consultation_fee: number;
        availability_status: 'Active' | 'Busy' | 'Not Attended';
      }
    | undefined;

  if (!doctor) {
    res.status(404).json({ error: 'Selected doctor is unavailable.' });
    return;
  }

  if (doctor.availability_status === 'Not Attended') {
    res.status(409).json({
      error: `${doctor.full_name} is currently marked as Not Attended and is unavailable for appointments.`,
    });
    return;
  }

  const activeSlots = getActiveAppointmentsForDoctor(doctor.id, parsed.data.date);
  const slotResult = getDoctorAvailableSlots(
    {
      availableDays: doctor.available_days,
      startTime: doctor.start_time,
      endTime: doctor.end_time,
      slotMinutes: 30,
    },
    doctor.id,
    parsed.data.date,
    activeSlots
  );

  if (!slotResult.daySupported) {
    res.status(400).json({ error: `${doctor.full_name} is not available on that day (${doctor.available_days}).` });
    return;
  }
  const slotInfo = slotResult.slots.find((s) => s.time === parsed.data.time);
  if (!slotInfo) {
    res.status(400).json({ error: 'Selected time is outside the doctor’s consultation hours.' });
    return;
  }
  if (!slotInfo.available || hasAppointmentConflict(activeSlots, doctor.id, parsed.data.date, parsed.data.time)) {
    res.status(409).json({ error: 'That time slot is already booked. Please choose another available time.' });
    return;
  }

  try {
    const insert = db
      .prepare(`
        INSERT INTO appointments (patient_id, doctor_id, appointment_date, appointment_time, reason, status)
        VALUES (?, ?, ?, ?, ?, 'Pending')
      `)
      .run(req.user!.id, doctor.id, parsed.data.date, parsed.data.time, parsed.data.reason || '');
    const apptId = Number(insert.lastInsertRowid);

    const notif = await dispatchNotification({
      recipientRole: 'patient',
      recipientId: req.user!.id,
      recipientEmail: req.user!.email,
      eventType: 'appointment_booked',
      subject: `Appointment request received (#${apptId})`,
      bodyPreview: `Your appointment request with ${doctor.full_name} on ${parsed.data.date} at ${parsed.data.time} is pending hospital confirmation.`,
    });

    logAudit(
      'patient',
      req.user!.id,
      'APPOINTMENT_BOOKED',
      'appointments',
      apptId,
      `Doctor #${doctor.id} on ${parsed.data.date} ${parsed.data.time}`
    );

    res.status(201).json({
      id: apptId,
      message: `Appointment request #${apptId} submitted for ${parsed.data.date} at ${parsed.data.time}.`,
      deliveryMode: notif.deliveryMode,
    });
  } catch {
    res.status(409).json({ error: 'That time slot was just reserved. Please select another time.' });
  }
});

apiRouter.post('/patient/appointments/:id/cancel', requirePatient, async (req: Request, res: Response) => {
  const apptId = Number(req.params.id);
  const appt = db
    .prepare('SELECT id, patient_id, doctor_id, appointment_date, appointment_time, status FROM appointments WHERE id = ? AND patient_id = ?')
    .get(apptId, req.user!.id) as
    | { id: number; patient_id: number; doctor_id: number; appointment_date: string; appointment_time: string; status: string }
    | undefined;

  if (!appt) {
    res.status(404).json({ error: 'Appointment not found.' });
    return;
  }
  if (appt.status === 'Completed' || appt.status === 'Cancelled') {
    res.status(400).json({ error: `Cannot cancel an appointment that is already ${appt.status}.` });
    return;
  }

  db.prepare("UPDATE appointments SET status = 'Cancelled', updated_at = datetime('now') WHERE id = ?").run(apptId);
  await dispatchNotification({
    recipientRole: 'patient',
    recipientId: req.user!.id,
    recipientEmail: req.user!.email,
    eventType: 'appointment_cancelled',
    subject: `Appointment #${apptId} cancelled`,
    bodyPreview: `Your appointment on ${appt.appointment_date} at ${appt.appointment_time} has been cancelled.`,
  });
  logAudit('patient', req.user!.id, 'APPOINTMENT_CANCELLED', 'appointments', apptId, 'Cancelled by patient.');
  res.json({ message: 'Appointment cancelled.' });
});

apiRouter.post('/patient/appointments/:id/reschedule', requirePatient, (req: Request, res: Response) => {
  const apptId = Number(req.params.id);
  const schema = z.object({
    date: z.string().trim(),
    time: z.string().trim(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success || !isValidIsoDate(parsed.data.date) || !isValidTimeHHMM(parsed.data.time)) {
    res.status(400).json({ error: 'Valid requested date and time are required.' });
    return;
  }
  const appt = db
    .prepare('SELECT id, doctor_id, status FROM appointments WHERE id = ? AND patient_id = ?')
    .get(apptId, req.user!.id) as { id: number; doctor_id: number; status: string } | undefined;

  if (!appt) {
    res.status(404).json({ error: 'Appointment not found.' });
    return;
  }
  if (appt.status === 'Completed' || appt.status === 'Cancelled') {
    res.status(400).json({ error: 'Completed or cancelled appointments cannot be rescheduled.' });
    return;
  }

  const activeSlots = getActiveAppointmentsForDoctor(appt.doctor_id, parsed.data.date);
  if (hasAppointmentConflict(activeSlots, appt.doctor_id, parsed.data.date, parsed.data.time, appt.id)) {
    res.status(409).json({ error: 'The requested slot is already booked. Pick a different time.' });
    return;
  }

  db.prepare(`
    UPDATE appointments
    SET requested_reschedule_date = ?, requested_reschedule_time = ?, updated_at = datetime('now')
    WHERE id = ?
  `).run(parsed.data.date, parsed.data.time, apptId);

  logAudit(
    'patient',
    req.user!.id,
    'APPOINTMENT_RESCHEDULE_REQUEST',
    'appointments',
    apptId,
    `Requested ${parsed.data.date} ${parsed.data.time}`
  );
  res.json({ message: 'Reschedule request submitted for administrator approval.' });
});

apiRouter.get('/patient/admissions', requirePatient, (req: Request, res: Response) => {
  const rows = db
    .prepare(`
      SELECT adm.*, r.room_number, r.room_type, r.floor, r.daily_rate
      FROM admissions adm
      JOIN rooms r ON r.id = adm.room_id
      WHERE adm.patient_id = ?
      ORDER BY adm.admitted_at DESC
    `)
    .all(req.user!.id);
  res.json({ admissions: rows });
});

apiRouter.get('/patient/bills', requirePatient, (req: Request, res: Response) => {
  const bills = db
    .prepare('SELECT * FROM bills WHERE patient_id = ? ORDER BY bill_date DESC, id DESC')
    .all(req.user!.id) as Array<Record<string, unknown>>;

  const enriched = bills.map((b) => {
    const items = db
      .prepare('SELECT * FROM bill_items WHERE bill_id = ? ORDER BY id ASC')
      .all(Number(b.id));
    const payments = db
      .prepare('SELECT id, amount, method, reference_id, status, is_demo, paid_at FROM payments WHERE bill_id = ? ORDER BY id DESC')
      .all(Number(b.id));
    return { ...b, items, payments };
  });

  res.json({ bills: enriched });
});

// Patient pays bill via Cash or UPI — stores full payment record in database for future audit
apiRouter.post('/patient/bills/:id/pay', requirePatient, async (req: Request, res: Response) => {
  const billId = Number(req.params.id);
  const schema = z.object({
    method: z.enum(['Cash', 'UPI']),
    upiId: z.string().trim().max(120).optional(),
    referenceId: z.string().trim().max(120).optional(),
  });
  const parsed = schema.safeParse(req.body || {});
  if (!parsed.success) {
    res.status(400).json({ error: 'Please select a valid payment method (Cash or UPI).' });
    return;
  }

  const bill = db
    .prepare('SELECT * FROM bills WHERE id = ? AND patient_id = ?')
    .get(billId, req.user!.id) as
    | { id: number; bill_number: string; total_amount: number; payment_status: string }
    | undefined;

  if (!bill) {
    res.status(404).json({ error: 'Bill not found.' });
    return;
  }
  if (bill.payment_status === 'Paid') {
    res.status(400).json({ error: 'This bill is already paid.' });
    return;
  }

  const method = parsed.data.method;
  const upiId = method === 'UPI' ? (parsed.data.upiId || '').trim() : '';
  const ref =
    parsed.data.referenceId && parsed.data.referenceId.length >= 3
      ? parsed.data.referenceId
      : `${method.toUpperCase()}-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;

  db.exec('BEGIN;');
  try {
    db.prepare(`
      UPDATE bills
      SET payment_status = 'Paid',
          payment_method = ?,
          payment_reference = ?,
          upi_id = ?,
          paid_at = datetime('now'),
          is_finalized = 1,
          updated_at = datetime('now')
      WHERE id = ?
    `).run(method, ref, upiId, bill.id);

    db.prepare(`
      INSERT INTO payments (bill_id, patient_id, amount, method, reference_id, status, is_demo)
      VALUES (?, ?, ?, ?, ?, 'Paid', 0)
    `).run(bill.id, req.user!.id, bill.total_amount, method, ref);
    db.exec('COMMIT;');
  } catch (err) {
    db.exec('ROLLBACK;');
    throw err;
  }

  await dispatchNotification({
    recipientRole: 'patient',
    recipientId: req.user!.id,
    recipientEmail: req.user!.email,
    eventType: 'bill_paid',
    subject: `Payment receipt for ${bill.bill_number} (${method})`,
    bodyPreview: `Thank you. Your payment of INR ${bill.total_amount} for ${bill.bill_number} via ${method} (Ref: ${ref}) has been saved permanently in your hospital billing record.`,
  });

  logAudit('patient', req.user!.id, 'BILL_PAID', 'bills', bill.id, `${bill.bill_number} paid INR ${bill.total_amount} via ${method} (${ref})`);
  res.json({
    message: `Payment of ₹${bill.total_amount} via ${method} saved to database (Ref: ${ref}).`,
    referenceId: ref,
    method,
  });
});

// Clearly marked legacy demonstration payment route when Razorpay is not configured
apiRouter.post('/patient/bills/:id/demo-pay', requirePatient, async (req: Request, res: Response) => {
  const billId = Number(req.params.id);
  const bill = db
    .prepare('SELECT * FROM bills WHERE id = ? AND patient_id = ?')
    .get(billId, req.user!.id) as
    | { id: number; bill_number: string; total_amount: number; payment_status: string }
    | undefined;

  if (!bill) {
    res.status(404).json({ error: 'Bill not found.' });
    return;
  }
  if (bill.payment_status === 'Paid') {
    res.status(400).json({ error: 'This bill is already paid.' });
    return;
  }

  const ref = `DEMO-REQ-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
  db.prepare(`
    INSERT INTO payments (bill_id, patient_id, amount, method, reference_id, status, is_demo)
    VALUES (?, ?, ?, 'Demonstration Mode (Awaiting Admin Verification)', ?, 'Pending', 1)
  `).run(bill.id, req.user!.id, bill.total_amount, ref);

  await dispatchNotification({
    recipientRole: 'patient',
    recipientId: req.user!.id,
    recipientEmail: req.user!.email,
    eventType: 'payment_demo_request',
    subject: `Payment verification requested for ${bill.bill_number}`,
    bodyPreview: `Payment reference ${ref} was logged. An administrator will verify payment shortly.`,
  });

  logAudit('patient', req.user!.id, 'BILL_DEMO_PAYMENT_REQUEST', 'bills', bill.id, `Ref ${ref}`);
  res.json({
    message: `Payment reference ${ref} submitted for verification.`,
    referenceId: ref,
    isDemo: true,
  });
});

apiRouter.get('/patient/subscriptions', requirePatient, (req: Request, res: Response) => {
  const plans = db
    .prepare('SELECT id, code, name, monthly_price, description, features_json FROM subscription_plans ORDER BY monthly_price ASC')
    .all() as Array<{
    id: number;
    code: PlanCode;
    name: string;
    monthly_price: number;
    description: string;
    features_json: string;
  }>;

  const history = db
    .prepare(`
      SELECT s.*, p.name as plan_name, p.monthly_price
      FROM subscriptions s
      JOIN subscription_plans p ON p.code = s.plan_code
      WHERE s.patient_id = ?
      ORDER BY s.id DESC
    `)
    .all(req.user!.id);

  res.json({
    plans: plans.map((p) => ({
      id: p.id,
      code: p.code,
      name: p.name,
      monthlyPrice: p.monthly_price,
      description: p.description,
      features: safeParseJsonArray(p.features_json),
    })),
    history,
    activeSubscription: (history as Array<{ status: string }>).find((h) => h.status === 'Active') || null,
  });
});

apiRouter.post('/patient/subscriptions/change', requirePatient, async (req: Request, res: Response) => {
  const schema = z.object({
    planCode: z.enum(['free', 'plus', 'premium']),
    acknowledgeDemo: z.boolean().optional(),
    paymentMethod: z.enum(['free', 'upi', 'qr', 'cash', 'card']).optional(),
    upiId: z.string().trim().max(120).optional(),
    paymentReference: z.string().trim().max(120).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid subscription plan selection.' });
    return;
  }

  const targetPlan = db
    .prepare('SELECT code, name, monthly_price FROM subscription_plans WHERE code = ?')
    .get(parsed.data.planCode) as { code: PlanCode; name: string; monthly_price: number } | undefined;

  if (!targetPlan) {
    res.status(404).json({ error: 'Subscription plan not found.' });
    return;
  }

  const current = db
    .prepare("SELECT id, plan_code FROM subscriptions WHERE patient_id = ? AND status = 'Active' ORDER BY id DESC LIMIT 1")
    .get(req.user!.id) as { id: number; plan_code: PlanCode } | undefined;

  const currentCode: PlanCode = current?.plan_code || 'free';
  const check = validateSubscriptionTransition(currentCode, targetPlan.code);
  if (!check.allowed) {
    res.status(400).json({ error: `You are already on the ${targetPlan.name}.` });
    return;
  }

  const paymentMethod = targetPlan.monthly_price === 0 ? 'free' : parsed.data.paymentMethod || 'upi';
  const paymentRef =
    targetPlan.monthly_price === 0
      ? ''
      : parsed.data.paymentReference && parsed.data.paymentReference.length >= 3
        ? parsed.data.paymentReference
        : `${paymentMethod.toUpperCase()}-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;

  if (targetPlan.monthly_price > 0 && !parsed.data.acknowledgeDemo && !parsed.data.paymentMethod) {
    res.status(400).json({
      error: 'Please select a payment method (UPI, QR Scanner, or Cash) to activate a Pro plan.',
    });
    return;
  }

  const startsAt = new Date().toISOString().slice(0, 10);
  const expiresAt =
    targetPlan.code === 'free'
      ? null
      : new Date(Date.now() + 30 * 24 * 3600 * 1000).toISOString().slice(0, 10);

  db.exec('BEGIN;');
  try {
    if (current) {
      db.prepare("UPDATE subscriptions SET status = 'Cancelled' WHERE id = ?").run(current.id);
    }
    db.prepare(`
      INSERT INTO subscriptions (
        patient_id, plan_code, price_paid, status, starts_at, expires_at,
        payment_mode, payment_method, payment_reference, upi_id, payment_status
      ) VALUES (?, ?, ?, 'Active', ?, ?, ?, ?, ?, ?, 'Paid')
    `).run(
      req.user!.id,
      targetPlan.code,
      targetPlan.monthly_price,
      startsAt,
      expiresAt,
      targetPlan.monthly_price === 0 ? 'free' : paymentMethod,
      paymentMethod,
      paymentRef,
      parsed.data.upiId || ''
    );
    db.exec('COMMIT;');
  } catch (err) {
    db.exec('ROLLBACK;');
    throw err;
  }

  await dispatchNotification({
    recipientRole: 'patient',
    recipientId: req.user!.id,
    recipientEmail: req.user!.email,
    eventType: 'subscription_changed',
    subject: `Subscription updated to ${targetPlan.name}`,
    bodyPreview: `Your plan is now ${targetPlan.name} (${targetPlan.monthly_price === 0 ? '₹0/month' : `₹${targetPlan.monthly_price}/month via ${paymentMethod.toUpperCase()} · Ref: ${paymentRef}`}).`,
  });

  logAudit('patient', req.user!.id, 'SUBSCRIPTION_CHANGED', 'subscriptions', targetPlan.code, `${check.action} to ${targetPlan.code} (${paymentMethod})`);
  res.json({
    message:
      targetPlan.monthly_price === 0
        ? 'Your subscription has been moved to the Free Plan.'
        : `${targetPlan.name} activated via ${paymentMethod.toUpperCase()} (Ref: ${paymentRef}).`,
    referenceId: paymentRef,
  });
});

apiRouter.get('/patient/notifications', requirePatient, (req: Request, res: Response) => {
  const rows = db
    .prepare(
      "SELECT id, event_type, subject, body_preview, delivery_mode, delivery_note, created_at FROM notifications WHERE recipient_role = 'patient' AND recipient_id = ? ORDER BY id DESC LIMIT 30"
    )
    .all(req.user!.id);
  res.json({ notifications: rows });
});

// =========================================================================
// ADMIN DASHBOARD & MANAGEMENT ENDPOINTS (strictly requireAdmin)
// =========================================================================

apiRouter.get('/admin/dashboard', requireAdmin, (_req: Request, res: Response) => {
  const today = new Date().toISOString().slice(0, 10);
  const count = (sql: string, ...params: unknown[]) =>
    (db.prepare(sql).get(...(params as [])) as { c: number }).c;

  const stats = {
    totalPatients: count('SELECT COUNT(*) as c FROM patients'),
    activeDoctors: count('SELECT COUNT(*) as c FROM doctors WHERE is_active = 1 AND is_confirmed = 1'),
    doctorsActive: count("SELECT COUNT(*) as c FROM doctors WHERE is_active = 1 AND is_confirmed = 1 AND availability_status = 'Active'"),
    doctorsBusy: count("SELECT COUNT(*) as c FROM doctors WHERE is_active = 1 AND is_confirmed = 1 AND availability_status = 'Busy'"),
    doctorsNotAttended: count("SELECT COUNT(*) as c FROM doctors WHERE is_active = 1 AND is_confirmed = 1 AND availability_status = 'Not Attended'"),
    totalAppointments: count('SELECT COUNT(*) as c FROM appointments'),
    todayAppointments: count('SELECT COUNT(*) as c FROM appointments WHERE appointment_date = ?', today),
    pendingAppointments: count("SELECT COUNT(*) as c FROM appointments WHERE status = 'Pending'"),
    confirmedAppointments: count("SELECT COUNT(*) as c FROM appointments WHERE status = 'Confirmed'"),
    completedAppointments: count("SELECT COUNT(*) as c FROM appointments WHERE status = 'Completed'"),
    cancelledAppointments: count("SELECT COUNT(*) as c FROM appointments WHERE status = 'Cancelled'"),
    operationsInProgress: count("SELECT COUNT(*) as c FROM operations WHERE status = 'In Progress'"),
    operationsScheduled: count("SELECT COUNT(*) as c FROM operations WHERE status = 'Scheduled'"),
    operationsCompleted: count("SELECT COUNT(*) as c FROM operations WHERE status = 'Completed'"),
    activeAdmissions: count("SELECT COUNT(*) as c FROM admissions WHERE status = 'Active'"),
    availableRooms: count("SELECT COUNT(*) as c FROM rooms WHERE is_active = 1 AND status = 'Available'"),
    occupiedRooms: count("SELECT COUNT(*) as c FROM rooms WHERE is_active = 1 AND status = 'Occupied'"),
    maintenanceRooms: count("SELECT COUNT(*) as c FROM rooms WHERE is_active = 1 AND status = 'Maintenance'"),
    pendingBills: count("SELECT COUNT(*) as c FROM bills WHERE payment_status = 'Pending'"),
    paidBills: count("SELECT COUNT(*) as c FROM bills WHERE payment_status = 'Paid'"),
    activeSubscriptions: count("SELECT COUNT(*) as c FROM subscriptions WHERE status = 'Active' AND plan_code != 'free'"),
    paidRevenue: (
      db.prepare("SELECT COALESCE(SUM(total_amount), 0) as s FROM bills WHERE payment_status = 'Paid'").get() as { s: number }
    ).s,
  };

  // Last 7 days appointment trend
  const dailyTrend: Array<{ date: string; count: number }> = [];
  for (let i = 6; i >= 0; i--) {
    const d = new Date(Date.now() - i * 86400 * 1000).toISOString().slice(0, 10);
    dailyTrend.push({
      date: d,
      count: count('SELECT COUNT(*) as c FROM appointments WHERE appointment_date = ?', d),
    });
  }

  const recentAppointments = db
    .prepare(`
      SELECT a.id, a.appointment_date, a.appointment_time, a.status,
             p.full_name as patient_name, d.full_name as doctor_name
      FROM appointments a
      JOIN patients p ON p.id = a.patient_id
      JOIN doctors d ON d.id = a.doctor_id
      ORDER BY a.id DESC
      LIMIT 6
    `)
    .all();

  res.json({ stats, dailyTrend, recentAppointments, smtpConfigured: isSmtpConfigured() });
});

// Comprehensive Hospital Analytics & Live Monitoring
apiRouter.get('/admin/analytics', requireAdmin, (req: Request, res: Response) => {
  const today = new Date().toISOString().slice(0, 10);
  const rawRange = String(req.query.range || 'all');
  const range = ['all', 'today', '7d', '30d', 'custom'].includes(rawRange) ? rawRange : 'all';
  const rawFrom = typeof req.query.dateFrom === 'string' && isValidIsoDate(req.query.dateFrom) ? req.query.dateFrom : null;
  const rawTo = typeof req.query.dateTo === 'string' && isValidIsoDate(req.query.dateTo) ? req.query.dateTo : null;
  const rawDoc = Number(req.query.doctorId || 0);
  const doctorId = Number.isInteger(rawDoc) && rawDoc > 0 ? rawDoc : null;
  const rawStatus = String(req.query.status || 'all');
  const allowedApptStatuses = ['Pending', 'Confirmed', 'Completed', 'Cancelled', 'Rescheduled'];
  const status = allowedApptStatuses.includes(rawStatus) ? rawStatus : 'all';

  let dateFrom: string | null = rawFrom;
  let dateTo: string | null = rawTo;
  if (range === 'today') {
    dateFrom = today;
    dateTo = today;
  } else if (range === '7d') {
    dateFrom = new Date(Date.now() - 6 * 86400 * 1000).toISOString().slice(0, 10);
    dateTo = today;
  } else if (range === '30d') {
    dateFrom = new Date(Date.now() - 29 * 86400 * 1000).toISOString().slice(0, 10);
    dateTo = today;
  }

  const apptConds: string[] = [];
  const apptParams: Array<string | number> = [];
  if (dateFrom) {
    apptConds.push('appointment_date >= ?');
    apptParams.push(dateFrom);
  }
  if (dateTo) {
    apptConds.push('appointment_date <= ?');
    apptParams.push(dateTo);
  }
  if (doctorId) {
    apptConds.push('doctor_id = ?');
    apptParams.push(doctorId);
  }
  if (status !== 'all') {
    apptConds.push('status = ?');
    apptParams.push(status);
  }
  const apptWhere = apptConds.length ? `WHERE ${apptConds.join(' AND ')}` : '';
  const apptAnd = (extra: string) => (apptWhere ? `${apptWhere} AND ${extra}` : `WHERE ${extra}`);

  const opConds: string[] = [];
  const opParams: Array<string | number> = [];
  if (dateFrom) {
    opConds.push('scheduled_date >= ?');
    opParams.push(dateFrom);
  }
  if (dateTo) {
    opConds.push('scheduled_date <= ?');
    opParams.push(dateTo);
  }
  if (doctorId) {
    opConds.push('doctor_id = ?');
    opParams.push(doctorId);
  }
  const opWhere = opConds.length ? `WHERE ${opConds.join(' AND ')}` : '';
  const opAnd = (extra: string) => (opWhere ? `${opWhere} AND ${extra}` : `WHERE ${extra}`);

  const billConds: string[] = [];
  const billParams: Array<string | number> = [];
  if (dateFrom) {
    billConds.push('bill_date >= ?');
    billParams.push(dateFrom);
  }
  if (dateTo) {
    billConds.push('bill_date <= ?');
    billParams.push(dateTo);
  }
  const billWhere = billConds.length ? `WHERE ${billConds.join(' AND ')}` : '';
  const billAnd = (extra: string) => (billWhere ? `${billWhere} AND ${extra}` : `WHERE ${extra}`);

  const count = (sql: string, ...params: Array<string | number>) =>
    Number((db.prepare(sql).get(...params) as { c: number }).c || 0);
  const sum = (sql: string, ...params: Array<string | number>) =>
    Number((db.prepare(sql).get(...params) as { s: number }).s || 0);

  const totalBookedAppointments = count(`SELECT COUNT(*) as c FROM appointments ${apptWhere}`, ...apptParams);
  const pendingAppointments = count(`SELECT COUNT(*) as c FROM appointments ${apptAnd("status = 'Pending'")}`, ...apptParams);
  const confirmedAppointments = count(`SELECT COUNT(*) as c FROM appointments ${apptAnd("status = 'Confirmed'")}`, ...apptParams);
  const rescheduledAppointments = count(`SELECT COUNT(*) as c FROM appointments ${apptAnd("status = 'Rescheduled'")}`, ...apptParams);
  const completedAppointments = count(`SELECT COUNT(*) as c FROM appointments ${apptAnd("status = 'Completed'")}`, ...apptParams);
  const cancelledAppointments = count(`SELECT COUNT(*) as c FROM appointments ${apptAnd("status = 'Cancelled'")}`, ...apptParams);

  const totalRooms = count('SELECT COUNT(*) as c FROM rooms WHERE is_active = 1');
  const availableRooms = count("SELECT COUNT(*) as c FROM rooms WHERE is_active = 1 AND status = 'Available'");
  const occupiedRooms = count("SELECT COUNT(*) as c FROM rooms WHERE is_active = 1 AND status = 'Occupied'");
  const maintenanceRooms = count("SELECT COUNT(*) as c FROM rooms WHERE is_active = 1 AND status = 'Maintenance'");

  const summary = {
    totalBookedAppointments,
    uniquePatientsBooked: count(`SELECT COUNT(DISTINCT patient_id) as c FROM appointments ${apptWhere}`, ...apptParams),
    pendingAppointments,
    confirmedAppointments,
    rescheduledAppointments,
    completedAppointments,
    cancelledAppointments,
    completionRate:
      totalBookedAppointments > 0 ? Math.round((completedAppointments / totalBookedAppointments) * 100) : 0,
    cancellationRate:
      totalBookedAppointments > 0 ? Math.round((cancelledAppointments / totalBookedAppointments) * 100) : 0,
    todayBooked: count('SELECT COUNT(*) as c FROM appointments WHERE appointment_date = ?', today),
    todayCompleted: count("SELECT COUNT(*) as c FROM appointments WHERE appointment_date = ? AND status = 'Completed'", today),
    totalOperations: count(`SELECT COUNT(*) as c FROM operations ${opWhere}`, ...opParams),
    operationsScheduled: count(`SELECT COUNT(*) as c FROM operations ${opAnd("status = 'Scheduled'")}`, ...opParams),
    operationsInProgress: count(`SELECT COUNT(*) as c FROM operations ${opAnd("status = 'In Progress'")}`, ...opParams),
    operationsCompleted: count(`SELECT COUNT(*) as c FROM operations ${opAnd("status = 'Completed'")}`, ...opParams),
    operationsCancelled: count(`SELECT COUNT(*) as c FROM operations ${opAnd("status = 'Cancelled'")}`, ...opParams),
    totalPatients: count('SELECT COUNT(*) as c FROM patients'),
    activePatients: count('SELECT COUNT(*) as c FROM patients WHERE is_active = 1'),
    verifiedPatients: count('SELECT COUNT(*) as c FROM patients WHERE email_verified = 1'),
    activeInpatients: count("SELECT COUNT(*) as c FROM admissions WHERE status = 'Active'"),
    dischargedPatients: count("SELECT COUNT(*) as c FROM admissions WHERE status = 'Discharged'"),
    totalDoctors: count('SELECT COUNT(*) as c FROM doctors'),
    doctorsActive: count("SELECT COUNT(*) as c FROM doctors WHERE availability_status = 'Active'"),
    doctorsBusy: count("SELECT COUNT(*) as c FROM doctors WHERE availability_status = 'Busy'"),
    doctorsNotAttended: count("SELECT COUNT(*) as c FROM doctors WHERE availability_status = 'Not Attended'"),
    availableRooms,
    occupiedRooms,
    maintenanceRooms,
    roomUtilizationPct: totalRooms > 0 ? Math.round((occupiedRooms / totalRooms) * 100) : 0,
    paidRevenue: sum(`SELECT COALESCE(SUM(total_amount), 0) as s FROM bills ${billAnd("payment_status = 'Paid'")}`, ...billParams),
    pendingRevenue: sum(`SELECT COALESCE(SUM(total_amount), 0) as s FROM bills ${billAnd("payment_status = 'Pending'")}`, ...billParams),
    refundedRevenue: sum(`SELECT COALESCE(SUM(total_amount), 0) as s FROM bills ${billAnd("payment_status = 'Refunded'")}`, ...billParams),
    activePaidSubscriptions: count("SELECT COUNT(*) as c FROM subscriptions WHERE status = 'Active' AND plan_code != 'free'"),
  };

  // 14-day booked vs completed trend & operations trend & patient registrations trend
  const dailyAppointments14d: Array<{ date: string; booked: number; completed: number }> = [];
  const operationsDaily14d: Array<{ date: string; total: number; completed: number }> = [];
  const registrations14d: Array<{ date: string; count: number }> = [];
  for (let i = 13; i >= 0; i--) {
    const d = new Date(Date.now() - i * 86400 * 1000).toISOString().slice(0, 10);
    dailyAppointments14d.push({
      date: d,
      booked: count(
        `SELECT COUNT(*) as c FROM appointments WHERE appointment_date = ? ${doctorId ? 'AND doctor_id = ?' : ''}`,
        ...(doctorId ? [d, doctorId] : [d])
      ),
      completed: count(
        `SELECT COUNT(*) as c FROM appointments WHERE appointment_date = ? AND status = 'Completed' ${doctorId ? 'AND doctor_id = ?' : ''}`,
        ...(doctorId ? [d, doctorId] : [d])
      ),
    });
    operationsDaily14d.push({
      date: d,
      total: count(
        `SELECT COUNT(*) as c FROM operations WHERE scheduled_date = ? ${doctorId ? 'AND doctor_id = ?' : ''}`,
        ...(doctorId ? [d, doctorId] : [d])
      ),
      completed: count(
        `SELECT COUNT(*) as c FROM operations WHERE scheduled_date = ? AND status = 'Completed' ${doctorId ? 'AND doctor_id = ?' : ''}`,
        ...(doctorId ? [d, doctorId] : [d])
      ),
    });
    registrations14d.push({
      date: d,
      count: count('SELECT COUNT(*) as c FROM patients WHERE substr(created_at, 1, 10) = ?', d),
    });
  }

  const appointmentsByStatus = [
    { status: 'Pending', count: pendingAppointments },
    { status: 'Confirmed', count: confirmedAppointments },
    { status: 'Rescheduled', count: rescheduledAppointments },
    { status: 'Completed', count: completedAppointments },
    { status: 'Cancelled', count: cancelledAppointments },
  ];

  const operationsByStatus = [
    { status: 'Scheduled', count: summary.operationsScheduled },
    { status: 'In Progress', count: summary.operationsInProgress },
    { status: 'Completed', count: summary.operationsCompleted },
    { status: 'Cancelled', count: summary.operationsCancelled },
  ];

  const doctorWorkload = db
    .prepare(`
      SELECT d.id, d.full_name, d.specialization, d.availability_status,
             COUNT(DISTINCT a.id) as total_booked,
             SUM(CASE WHEN a.status = 'Completed' THEN 1 ELSE 0 END) as completed,
             SUM(CASE WHEN a.status IN ('Pending', 'Confirmed', 'Rescheduled') THEN 1 ELSE 0 END) as pending,
             (SELECT COUNT(*) FROM operations o WHERE o.doctor_id = d.id) as operations_count
      FROM doctors d
      LEFT JOIN appointments a ON a.doctor_id = d.id
      GROUP BY d.id
      ORDER BY total_booked DESC, d.full_name ASC
    `)
    .all();

  const subscriptionStats = db
    .prepare(`
      SELECT sp.name as plan_name, COUNT(s.id) as count
      FROM subscription_plans sp
      LEFT JOIN subscriptions s ON s.plan_code = sp.code AND s.status = 'Active'
      GROUP BY sp.id
      ORDER BY sp.monthly_price ASC
    `)
    .all();

  const activeOperations = db
    .prepare(`
      SELECT o.*, p.full_name as patient_name, d.full_name as doctor_name, d.specialization
      FROM operations o
      JOIN patients p ON p.id = o.patient_id
      JOIN doctors d ON d.id = o.doctor_id
      WHERE o.status IN ('In Progress', 'Scheduled')
      ORDER BY CASE o.status WHEN 'In Progress' THEN 0 ELSE 1 END,
               o.scheduled_date ASC, o.scheduled_time ASC
      LIMIT 10
    `)
    .all();

  const recentActivity = db
    .prepare(`
      SELECT id, actor_role, action, entity_type, details, created_at
      FROM audit_logs
      ORDER BY id DESC
      LIMIT 12
    `)
    .all();

  // Patient Analytics: Gender breakdown
  const genderBreakdown = db
    .prepare(`
      SELECT CASE WHEN trim(gender) = '' THEN 'Unspecified' ELSE gender END as label,
             COUNT(*) as count
      FROM patients
      GROUP BY label
      ORDER BY count DESC
    `)
    .all();

  // Revenue Analytics: Category totals, bills by status, monthly paid trend
  const byCategory = [
    {
      category: 'Consultation',
      total: sum(`SELECT COALESCE(SUM(consultation_amount), 0) as s FROM bills ${billWhere}`, ...billParams),
    },
    {
      category: 'Room Charges',
      total: sum(`SELECT COALESCE(SUM(room_amount), 0) as s FROM bills ${billWhere}`, ...billParams),
    },
    {
      category: 'Other Services',
      total: sum(`SELECT COALESCE(SUM(other_amount), 0) as s FROM bills ${billWhere}`, ...billParams),
    },
  ];
  const billsByStatus = db
    .prepare(`
      SELECT payment_status as status, COUNT(*) as count, COALESCE(SUM(total_amount), 0) as total
      FROM bills
      ${billWhere}
      GROUP BY payment_status
    `)
    .all(...billParams);

  const monthlyPaid = db
    .prepare(`
      SELECT substr(bill_date, 1, 7) as month, COALESCE(SUM(total_amount), 0) as total
      FROM bills
      WHERE payment_status = 'Paid'
      GROUP BY month
      ORDER BY month ASC
      LIMIT 12
    `)
    .all();

  // Hospital module live counts
  const avgRatingRow = db
    .prepare("SELECT COALESCE(ROUND(AVG(rating), 1), 0) as avg_rating, COUNT(*) as total FROM feedback WHERE status = 'Published'")
    .get() as { avg_rating: number; total: number };
  const moduleCounts = {
    totalStaff: count('SELECT COUNT(*) as c FROM staff'),
    activeStaff: count("SELECT COUNT(*) as c FROM staff WHERE status = 'Active'"),
    queueWaiting: count("SELECT COUNT(*) as c FROM queue_tokens WHERE queue_date = ? AND status IN ('Waiting', 'Called')", today),
    queueInConsultation: count("SELECT COUNT(*) as c FROM queue_tokens WHERE queue_date = ? AND status = 'In Consultation'", today),
    openTickets: count("SELECT COUNT(*) as c FROM support_tickets WHERE status IN ('Open', 'In Progress')"),
    avgRating: Number(avgRatingRow?.avg_rating || 0),
    totalReviews: Number(avgRatingRow?.total || 0),
  };

  // Detailed Patient Reports table
  const patientReports = db
    .prepare(`
      SELECT p.id, p.full_name, p.email, p.mobile, p.gender, p.email_verified, p.created_at,
             (SELECT COUNT(*) FROM appointments a WHERE a.patient_id = p.id) as total_appointments,
             (SELECT COUNT(*) FROM appointments a WHERE a.patient_id = p.id AND a.status = 'Completed') as completed_appointments,
             (SELECT COUNT(*) FROM operations o WHERE o.patient_id = p.id) as operations_count,
             (SELECT COUNT(*) FROM admissions adm WHERE adm.patient_id = p.id) as admissions_count,
             (SELECT COALESCE(SUM(b.total_amount), 0) FROM bills b WHERE b.patient_id = p.id) as total_billed,
             (SELECT COALESCE(SUM(b.total_amount), 0) FROM bills b WHERE b.patient_id = p.id AND b.payment_status = 'Paid') as total_paid
      FROM patients p
      ORDER BY p.id DESC
      LIMIT 200
    `)
    .all();

  res.json({
    filters: { range, dateFrom, dateTo, doctorId, status },
    summary,
    dailyAppointments14d,
    operationsDaily14d,
    appointmentsByStatus,
    operationsByStatus,
    doctorWorkload,
    subscriptionStats,
    activeOperations,
    recentActivity,
    patientAnalytics: {
      genderBreakdown,
      registrations14d,
    },
    revenueAnalytics: {
      byCategory,
      billsByStatus,
      monthlyPaid,
    },
    moduleCounts,
    patientReports,
  });
});

apiRouter.get('/admin/reports/patients.csv', requireAdmin, (_req: Request, res: Response) => {
  const rows = db
    .prepare(`
      SELECT p.id, p.full_name, p.email, p.mobile, p.gender, p.email_verified, substr(p.created_at, 1, 10) as registered,
             (SELECT COUNT(*) FROM appointments a WHERE a.patient_id = p.id) as total_appointments,
             (SELECT COUNT(*) FROM appointments a WHERE a.patient_id = p.id AND a.status = 'Completed') as completed_appointments,
             (SELECT COUNT(*) FROM operations o WHERE o.patient_id = p.id) as operations_count,
             (SELECT COUNT(*) FROM admissions adm WHERE adm.patient_id = p.id) as admissions_count,
             (SELECT COALESCE(SUM(b.total_amount), 0) FROM bills b WHERE b.patient_id = p.id) as total_billed,
             (SELECT COALESCE(SUM(b.total_amount), 0) FROM bills b WHERE b.patient_id = p.id AND b.payment_status = 'Paid') as total_paid
      FROM patients p
      ORDER BY p.id ASC
    `)
    .all() as Array<Record<string, unknown>>;

  const headers = [
    'Patient ID', 'Full Name', 'Email', 'Mobile', 'Gender', 'Verified', 'Registered Date',
    'Total Appointments', 'Completed Appointments', 'Operations', 'Admissions', 'Total Billed (INR)', 'Total Paid (INR)',
  ];
  const lines = [
    headers.map(escapeCsvCell).join(','),
    ...rows.map((r) =>
      [
        r.id, r.full_name, r.email, r.mobile, r.gender || 'Unspecified', r.email_verified ? 'Yes' : 'No',
        r.registered, r.total_appointments, r.completed_appointments, r.operations_count, r.admissions_count,
        r.total_billed, r.total_paid,
      ]
        .map(escapeCsvCell)
        .join(',')
    ),
  ];
  logAudit('admin', 1, 'PATIENT_REPORT_EXPORTED', 'patients', null, `Exported ${rows.length} patient report rows.`);
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="royals-patient-reports-${new Date().toISOString().slice(0, 10)}.csv"`);
  res.send(lines.join('\n'));
});

// Surgical Operations / Procedures CRUD
apiRouter.get('/admin/operations', requireAdmin, (_req: Request, res: Response) => {
  const rows = db
    .prepare(`
      SELECT o.*, p.full_name as patient_name, d.full_name as doctor_name, d.specialization
      FROM operations o
      JOIN patients p ON p.id = o.patient_id
      JOIN doctors d ON d.id = o.doctor_id
      ORDER BY CASE o.status WHEN 'In Progress' THEN 0 WHEN 'Scheduled' THEN 1 ELSE 2 END,
               o.scheduled_date DESC, o.scheduled_time DESC
    `)
    .all();
  res.json({ operations: rows });
});

apiRouter.post('/admin/operations', requireAdmin, (req: Request, res: Response) => {
  const schema = z.object({
    patientId: z.number().int().positive(),
    doctorId: z.number().int().positive(),
    procedureName: z.string().trim().min(2).max(160),
    operatingRoom: z.string().trim().min(1).max(40),
    scheduledDate: z.string().trim(),
    scheduledTime: z.string().trim(),
    status: z.enum(['Scheduled', 'In Progress', 'Completed', 'Cancelled']).optional(),
    notes: z.string().trim().max(400).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (
    !parsed.success ||
    !isValidIsoDate(parsed.data.scheduledDate) ||
    !isValidTimeHHMM(parsed.data.scheduledTime)
  ) {
    res.status(400).json({ error: 'Please enter valid patient, doctor, procedure, date, and HH:MM time.' });
    return;
  }

  const p = db.prepare('SELECT id, full_name FROM patients WHERE id = ?').get(parsed.data.patientId) as
    | { id: number; full_name: string }
    | undefined;
  const d = db.prepare('SELECT id, full_name FROM doctors WHERE id = ?').get(parsed.data.doctorId) as
    | { id: number; full_name: string }
    | undefined;
  if (!p || !d) {
    res.status(404).json({ error: 'Selected patient or doctor not found.' });
    return;
  }

  const status = parsed.data.status || 'Scheduled';
  const result = db
    .prepare(`
      INSERT INTO operations (patient_id, doctor_id, procedure_name, operating_room, scheduled_date, scheduled_time, status, notes)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `)
    .run(
      p.id,
      d.id,
      parsed.data.procedureName,
      parsed.data.operatingRoom,
      parsed.data.scheduledDate,
      parsed.data.scheduledTime,
      status,
      parsed.data.notes || ''
    );
  const id = Number(result.lastInsertRowid);
  logAudit('admin', 1, 'OPERATION_SCHEDULED', 'operations', id, `${parsed.data.procedureName} (${status}) · ${d.full_name}`);
  res.status(201).json({ id, message: `Operation #${id} recorded (${status}).` });
});

apiRouter.patch('/admin/operations/:id', requireAdmin, (req: Request, res: Response) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM operations WHERE id = ?').get(id) as
    | {
        id: number;
        procedure_name: string;
        operating_room: string;
        scheduled_date: string;
        scheduled_time: string;
        status: string;
        notes: string;
      }
    | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Operation record not found.' });
    return;
  }

  const schema = z.object({
    status: z.enum(['Scheduled', 'In Progress', 'Completed', 'Cancelled']).optional(),
    operatingRoom: z.string().trim().min(1).max(40).optional(),
    scheduledDate: z.string().trim().optional(),
    scheduledTime: z.string().trim().optional(),
    notes: z.string().trim().max(400).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid operation update payload.' });
    return;
  }

  const nextDate = parsed.data.scheduledDate || existing.scheduled_date;
  const nextTime = parsed.data.scheduledTime || existing.scheduled_time;
  if (!isValidIsoDate(nextDate) || !isValidTimeHHMM(nextTime)) {
    res.status(400).json({ error: 'Invalid date or time format.' });
    return;
  }
  const nextStatus = parsed.data.status || existing.status;

  db.prepare(`
    UPDATE operations
    SET status = ?, operating_room = ?, scheduled_date = ?, scheduled_time = ?, notes = ?, updated_at = datetime('now')
    WHERE id = ?
  `).run(
    nextStatus,
    parsed.data.operatingRoom || existing.operating_room,
    nextDate,
    nextTime,
    parsed.data.notes !== undefined ? parsed.data.notes : existing.notes,
    id
  );
  logAudit('admin', 1, 'OPERATION_UPDATED', 'operations', id, `${existing.procedure_name} → ${nextStatus}`);
  res.json({ message: `Operation #${id} updated to ${nextStatus}.` });
});

apiRouter.delete('/admin/operations/:id', requireAdmin, (req: Request, res: Response) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT procedure_name FROM operations WHERE id = ?').get(id) as
    | { procedure_name: string }
    | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Operation record not found.' });
    return;
  }
  db.prepare('DELETE FROM operations WHERE id = ?').run(id);
  logAudit('admin', 1, 'OPERATION_REMOVED', 'operations', id, existing.procedure_name);
  res.json({ message: `Operation #${id} removed.` });
});

// Patients management
apiRouter.get('/admin/patients', requireAdmin, (req: Request, res: Response) => {
  const q = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase() : '';
  const status = typeof req.query.status === 'string' ? req.query.status : 'all';
  const approval = typeof req.query.approval === 'string' ? req.query.approval : 'all';

  const rows = db
    .prepare(`
      SELECT p.id, p.full_name, p.email, p.mobile, p.date_of_birth, p.gender,
             p.address, p.email_verified, p.is_active, p.approval_status,
             p.assigned_doctor_id, p.details_verified, p.last_verified_at,
             p.email_notifications_enabled, p.last_notification_at, p.created_at,
             d.full_name as assigned_doctor_name,
             (SELECT COUNT(*) FROM appointments a WHERE a.patient_id = p.id) as appointment_count,
             (SELECT COUNT(*) FROM bills b WHERE b.patient_id = p.id AND b.payment_status = 'Pending') as pending_bills,
             (SELECT r.room_number FROM admissions adm JOIN rooms r ON r.id = adm.room_id WHERE adm.patient_id = p.id AND adm.status = 'Active' ORDER BY adm.id DESC LIMIT 1) as active_room_number,
             (SELECT adm.id FROM admissions adm WHERE adm.patient_id = p.id AND adm.status = 'Active' ORDER BY adm.id DESC LIMIT 1) as active_admission_id
      FROM patients p
      LEFT JOIN doctors d ON d.id = p.assigned_doctor_id
      ORDER BY CASE WHEN p.approval_status = 'Pending' THEN 0 ELSE 1 END, p.id DESC
    `)
    .all() as Array<Record<string, unknown>>;

  const filtered = rows.filter((r) => {
    const matchesQuery =
      !q ||
      String(r.full_name).toLowerCase().includes(q) ||
      String(r.email).toLowerCase().includes(q) ||
      String(r.mobile).toLowerCase().includes(q);
    const matchesStatus =
      status === 'all' || (status === 'active' && r.is_active === 1) || (status === 'inactive' && r.is_active === 0);
    const matchesApproval =
      approval === 'all' ||
      (approval === 'pending' && r.approval_status !== 'Confirmed') ||
      (approval === 'confirmed' && r.approval_status === 'Confirmed');
    return matchesQuery && matchesStatus && matchesApproval;
  });

  res.json({ patients: filtered });
});

// Admin moves patient between Pending List and Confirmed List & sends email notification strictly to patient's personal mail
apiRouter.patch('/admin/patients/:id/approval', requireAdmin, async (req: Request, res: Response) => {
  const pid = Number(req.params.id);
  const schema = z.object({ approvalStatus: z.enum(['Pending', 'Confirmed']) });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Approval status must be Pending or Confirmed.' });
    return;
  }
  const patient = db
    .prepare('SELECT id, full_name, email FROM patients WHERE id = ?')
    .get(pid) as { id: number; full_name: string; email: string } | undefined;
  if (!patient) {
    res.status(404).json({ error: 'Patient not found.' });
    return;
  }
  db.prepare("UPDATE patients SET approval_status = ?, updated_at = datetime('now') WHERE id = ?").run(
    parsed.data.approvalStatus,
    pid
  );
  await dispatchNotification({
    recipientRole: 'patient',
    recipientId: patient.id,
    recipientEmail: patient.email,
    eventType: 'patient_approval_status',
    subject:
      parsed.data.approvalStatus === 'Confirmed'
        ? 'Your ROYALS Hospital account is Confirmed'
        : 'Your ROYALS Hospital account is under Pending Review',
    bodyPreview:
      parsed.data.approvalStatus === 'Confirmed'
        ? `Hello ${patient.full_name}, your registration has been confirmed by hospital administration. You are now in the confirmed patient list.`
        : `Hello ${patient.full_name}, your account has been placed in the pending approval list by hospital administration. We will notify you at ${patient.email} once updated.`,
  });
  logAudit('admin', 1, 'PATIENT_APPROVAL_UPDATED', 'patients', pid, `${patient.full_name} → ${parsed.data.approvalStatus}`);
  res.json({ message: `${patient.full_name} moved to ${parsed.data.approvalStatus} list and notified via email.` });
});

// Admin assigns or clears a primary doctor for a patient
apiRouter.patch('/admin/patients/:id/assign-doctor', requireAdmin, async (req: Request, res: Response) => {
  const pid = Number(req.params.id);
  const schema = z.object({ doctorId: z.number().int().positive().nullable() });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Valid doctor ID or null required.' });
    return;
  }
  const patient = db
    .prepare('SELECT id, full_name, email FROM patients WHERE id = ?')
    .get(pid) as { id: number; full_name: string; email: string } | undefined;
  if (!patient) {
    res.status(404).json({ error: 'Patient not found.' });
    return;
  }
  let docName = 'Unassigned';
  if (parsed.data.doctorId) {
    const doc = db
      .prepare('SELECT id, full_name FROM doctors WHERE id = ?')
      .get(parsed.data.doctorId) as { id: number; full_name: string } | undefined;
    if (!doc) {
      res.status(404).json({ error: 'Doctor not found.' });
      return;
    }
    docName = doc.full_name;
  }
  db.prepare("UPDATE patients SET assigned_doctor_id = ?, updated_at = datetime('now') WHERE id = ?").run(
    parsed.data.doctorId,
    pid
  );
  if (parsed.data.doctorId) {
    await dispatchNotification({
      recipientRole: 'patient',
      recipientId: patient.id,
      recipientEmail: patient.email,
      eventType: 'doctor_assigned',
      subject: `Doctor assigned: ${docName}`,
      bodyPreview: `Hospital administration has assigned ${docName} as your attending doctor.`,
    });
  }
  logAudit('admin', 1, 'PATIENT_DOCTOR_ASSIGNED', 'patients', pid, `${patient.full_name} → ${docName}`);
  res.json({ message: `Assigned doctor for ${patient.full_name}: ${docName}.` });
});

// Send regular update email strictly to patient's personal mail
apiRouter.post('/admin/patients/:id/notify', requireAdmin, async (req: Request, res: Response) => {
  const pid = Number(req.params.id);
  const schema = z.object({
    subject: z.string().trim().min(3).max(160).optional(),
    message: z.string().trim().min(5).max(800).optional(),
  });
  const parsed = schema.safeParse(req.body || {});
  const patient = db
    .prepare('SELECT id, full_name, email, approval_status FROM patients WHERE id = ?')
    .get(pid) as { id: number; full_name: string; email: string; approval_status: string } | undefined;
  if (!patient) {
    res.status(404).json({ error: 'Patient not found.' });
    return;
  }
  const subject =
    parsed.success && parsed.data.subject
      ? parsed.data.subject
      : `ROYALS Hospital update (${patient.approval_status})`;
  const message =
    parsed.success && parsed.data.message
      ? parsed.data.message
      : `Hello ${patient.full_name}, this is a regular hospital update. Your account status is currently ${patient.approval_status}. Please sign in to check appointments, doctor availability, and billing status.`;

  const notif = await dispatchNotification({
    recipientRole: 'patient',
    recipientId: patient.id,
    recipientEmail: patient.email,
    eventType: 'regular_patient_update',
    subject,
    bodyPreview: message,
  });
  logAudit('admin', 1, 'REGULAR_PATIENT_EMAIL', 'patients', pid, `Sent to ${patient.email} (${notif.deliveryMode})`);
  res.json({ message: `Notification logged/sent strictly to ${patient.email} (${notif.deliveryMode}).` });
});

apiRouter.get('/admin/patients/:id', requireAdmin, (req: Request, res: Response) => {
  const pid = Number(req.params.id);
  const patient = db
    .prepare(
      'SELECT id, full_name, email, mobile, date_of_birth, gender, address, email_verified, is_active, created_at FROM patients WHERE id = ?'
    )
    .get(pid);
  if (!patient) {
    res.status(404).json({ error: 'Patient not found.' });
    return;
  }
  const appointments = db
    .prepare(`
      SELECT a.*, d.full_name as doctor_name, d.specialization
      FROM appointments a
      JOIN doctors d ON d.id = a.doctor_id
      WHERE a.patient_id = ?
      ORDER BY a.appointment_date DESC
    `)
    .all(pid);
  const admissions = db
    .prepare(`
      SELECT adm.*, r.room_number, r.room_type
      FROM admissions adm
      JOIN rooms r ON r.id = adm.room_id
      WHERE adm.patient_id = ?
      ORDER BY adm.id DESC
    `)
    .all(pid);
  const bills = db.prepare('SELECT * FROM bills WHERE patient_id = ? ORDER BY id DESC').all(pid);
  res.json({ patient, appointments, admissions, bills });
});

apiRouter.put('/admin/patients/:id', requireAdmin, (req: Request, res: Response) => {
  const pid = Number(req.params.id);
  const existing = db
    .prepare('SELECT id, email FROM patients WHERE id = ?')
    .get(pid) as { id: number; email: string } | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Patient record not found.' });
    return;
  }

  const schema = z.object({
    fullName: z.string().trim().min(2).max(120),
    email: z.string().trim().min(5).max(254).optional(),
    mobile: z.string().trim().min(7).max(25),
    dateOfBirth: z.string().trim().optional(),
    gender: z.string().trim().max(30).optional(),
    address: z.string().trim().max(250).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Please complete all required patient details accurately.' });
    return;
  }

  const nextEmail = (parsed.data.email || existing.email).toLowerCase();
  if (!isValidEmail(nextEmail)) {
    res.status(400).json({ error: 'Please enter a valid email address.' });
    return;
  }
  if (!isValidPhone(parsed.data.mobile)) {
    res.status(400).json({ error: 'Please enter a valid mobile number.' });
    return;
  }
  if (parsed.data.dateOfBirth && !isValidIsoDate(parsed.data.dateOfBirth)) {
    res.status(400).json({ error: 'Date of birth must be in YYYY-MM-DD format.' });
    return;
  }

  const adminRow = db.prepare('SELECT email FROM admins WHERE id = 1').get() as { email: string } | undefined;
  const envAdminEmail = process.env.ADMIN_EMAIL?.trim().toLowerCase() || '';
  if (
    (adminRow && adminRow.email.toLowerCase() === nextEmail) ||
    (envAdminEmail && envAdminEmail === nextEmail)
  ) {
    res.status(403).json({
      error: 'That email address is permanently reserved for the hospital administrator and cannot be assigned to a patient.',
    });
    return;
  }

  const duplicate = db
    .prepare('SELECT id FROM patients WHERE lower(email) = ? AND id != ?')
    .get(nextEmail, pid);
  if (duplicate) {
    res.status(409).json({ error: 'Another patient account already uses that email address.' });
    return;
  }

  db.prepare(`
    UPDATE patients
    SET full_name = ?, email = ?, mobile = ?, date_of_birth = ?, gender = ?, address = ?, updated_at = datetime('now')
    WHERE id = ?
  `).run(
    parsed.data.fullName,
    nextEmail,
    parsed.data.mobile,
    parsed.data.dateOfBirth || null,
    parsed.data.gender || null,
    parsed.data.address || '',
    pid
  );
  logAudit('admin', 1, 'PATIENT_UPDATED', 'patients', pid, `Updated details for ${parsed.data.fullName}`);
  res.json({ message: 'Patient details updated.' });
});

apiRouter.patch('/admin/patients/:id/status', requireAdmin, (req: Request, res: Response) => {
  const pid = Number(req.params.id);
  const schema = z.object({ isActive: z.boolean() });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid status payload.' });
    return;
  }
  db.prepare("UPDATE patients SET is_active = ?, updated_at = datetime('now') WHERE id = ?").run(
    parsed.data.isActive ? 1 : 0,
    pid
  );
  if (!parsed.data.isActive) {
    db.prepare("DELETE FROM sessions WHERE role = 'patient' AND user_id = ?").run(pid);
  }
  logAudit('admin', 1, parsed.data.isActive ? 'PATIENT_REACTIVATED' : 'PATIENT_DEACTIVATED', 'patients', pid, 'Account status changed.');
  res.json({ message: 'Patient account status updated.' });
});

// Doctors management (NO doctor logins!)
apiRouter.get('/admin/doctors', requireAdmin, (_req: Request, res: Response) => {
  const rows = db.prepare('SELECT * FROM doctors ORDER BY id DESC').all();
  res.json({ doctors: rows });
});

const doctorSchema = z.object({
  fullName: z.string().trim().min(2).max(120),
  qualifications: z.string().trim().min(2).max(160),
  specialization: z.string().trim().min(2).max(100),
  department: z.string().trim().min(2).max(100),
  experienceYears: z.number().int().min(0).max(70),
  consultationFee: z.number().min(0).max(100000),
  availableDays: z.string().trim().min(3).max(80),
  startTime: z.string().trim(),
  endTime: z.string().trim(),
  contactPhone: z.string().trim().max(30).optional(),
  contactEmail: z.string().trim().max(150).optional(),
  bio: z.string().trim().max(400).optional(),
  availabilityStatus: z.enum(['Active', 'Busy', 'Not Attended']).optional(),
  isInOperation: z.boolean().optional(),
  operationDetails: z.string().trim().max(300).optional(),
  operationRoom: z.string().trim().max(60).optional(),
  operationStartTime: z.string().trim().max(30).optional(),
  operationExpectedEnd: z.string().trim().max(30).optional(),
  isConfirmed: z.boolean().optional(),
  isActive: z.boolean().optional(),
});

apiRouter.post('/admin/doctors', requireAdmin, (req: Request, res: Response) => {
  const parsed = doctorSchema.safeParse(req.body);
  if (!parsed.success || !isValidTimeHHMM(parsed.data.startTime) || !isValidTimeHHMM(parsed.data.endTime)) {
    res.status(400).json({ error: 'Please complete all doctor details with valid HH:MM timings.' });
    return;
  }
  const d = parsed.data;
  const status = d.availabilityStatus || 'Active';
  const result = db
    .prepare(`
      INSERT INTO doctors (
        full_name, qualifications, specialization, department, experience_years,
        consultation_fee, available_days, start_time, end_time,
        contact_phone, contact_email, bio, availability_status,
        is_in_operation, operation_details, operation_room,
        operation_start_time, operation_expected_end,
        is_confirmed, is_active
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `)
    .run(
      d.fullName,
      d.qualifications,
      d.specialization,
      d.department,
      d.experienceYears,
      d.consultationFee,
      d.availableDays,
      d.startTime,
      d.endTime,
      d.contactPhone || '',
      d.contactEmail || '',
      d.bio || '',
      status,
      d.isInOperation ? 1 : 0,
      d.operationDetails || '',
      d.operationRoom || '',
      d.operationStartTime || '',
      d.operationExpectedEnd || '',
      d.isConfirmed === false ? 0 : 1,
      d.isActive === false ? 0 : 1
    );
  const id = Number(result.lastInsertRowid);
  logAudit('admin', 1, 'DOCTOR_ADDED', 'doctors', id, `${d.fullName} (${d.isInOperation ? 'In Operation' : status})`);
  res.status(201).json({ id, message: 'Doctor added to directory.' });
});

apiRouter.put('/admin/doctors/:id', requireAdmin, (req: Request, res: Response) => {
  const id = Number(req.params.id);
  const parsed = doctorSchema.safeParse(req.body);
  if (!parsed.success || !isValidTimeHHMM(parsed.data.startTime) || !isValidTimeHHMM(parsed.data.endTime)) {
    res.status(400).json({ error: 'Invalid doctor fields.' });
    return;
  }
  const d = parsed.data;
  const status = d.availabilityStatus || 'Active';
  db.prepare(`
    UPDATE doctors
    SET full_name = ?, qualifications = ?, specialization = ?, department = ?,
        experience_years = ?, consultation_fee = ?, available_days = ?, start_time = ?,
        end_time = ?, contact_phone = ?, contact_email = ?, bio = ?,
        availability_status = ?,
        is_in_operation = ?, operation_details = ?, operation_room = ?,
        operation_start_time = ?, operation_expected_end = ?,
        is_confirmed = ?, is_active = ?, updated_at = datetime('now')
    WHERE id = ?
  `).run(
    d.fullName,
    d.qualifications,
    d.specialization,
    d.department,
    d.experienceYears,
    d.consultationFee,
    d.availableDays,
    d.startTime,
    d.endTime,
    d.contactPhone || '',
    d.contactEmail || '',
    d.bio || '',
    status,
    d.isInOperation ? 1 : 0,
    d.operationDetails || '',
    d.operationRoom || '',
    d.operationStartTime || '',
    d.operationExpectedEnd || '',
    d.isConfirmed ? 1 : 0,
    d.isActive ? 1 : 0,
    id
  );
  logAudit('admin', 1, 'DOCTOR_UPDATED', 'doctors', id, `${d.fullName} (${d.isInOperation ? 'In Operation' : status})`);
  res.json({ message: 'Doctor updated.' });
});

apiRouter.patch('/admin/doctors/:id/status', requireAdmin, (req: Request, res: Response) => {
  const id = Number(req.params.id);
  const schema = z.object({
    availabilityStatus: z.enum(['Active', 'Busy', 'Not Attended']),
    isInOperation: z.boolean().optional(),
    operationDetails: z.string().trim().max(300).optional(),
    operationRoom: z.string().trim().max(60).optional(),
    operationStartTime: z.string().trim().max(30).optional(),
    operationExpectedEnd: z.string().trim().max(30).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Status must be Active, Busy, or Not Attended.' });
    return;
  }
  const doc = db.prepare('SELECT id, full_name FROM doctors WHERE id = ?').get(id) as
    | { id: number; full_name: string }
    | undefined;
  if (!doc) {
    res.status(404).json({ error: 'Doctor not found.' });
    return;
  }
  const inOp = parsed.data.isInOperation ? 1 : 0;
  db.prepare(`
    UPDATE doctors
    SET availability_status = ?,
        is_in_operation = ?,
        operation_details = ?,
        operation_room = ?,
        operation_start_time = ?,
        operation_expected_end = ?,
        updated_at = datetime('now')
    WHERE id = ?
  `).run(
    parsed.data.availabilityStatus,
    inOp,
    inOp ? parsed.data.operationDetails || '' : '',
    inOp ? parsed.data.operationRoom || '' : '',
    inOp ? parsed.data.operationStartTime || '' : '',
    inOp ? parsed.data.operationExpectedEnd || '' : '',
    id
  );
  logAudit(
    'admin',
    1,
    'DOCTOR_STATUS_UPDATED',
    'doctors',
    id,
    `${doc.full_name} → ${inOp ? `In Operation (${parsed.data.operationRoom || 'OT'})` : parsed.data.availabilityStatus}`
  );
  res.json({
    message: inOp
      ? `${doc.full_name} marked In Operation${parsed.data.operationRoom ? ` (${parsed.data.operationRoom})` : ''}.`
      : `${doc.full_name} status set to ${parsed.data.availabilityStatus}.`,
  });
});

apiRouter.delete('/admin/doctors/:id', requireAdmin, (req: Request, res: Response) => {
  const id = Number(req.params.id);
  const hasAppointments = db.prepare('SELECT COUNT(*) as c FROM appointments WHERE doctor_id = ?').get(id) as { c: number };
  if (hasAppointments.c > 0) {
    db.prepare("UPDATE doctors SET is_active = 0, updated_at = datetime('now') WHERE id = ?").run(id);
    logAudit('admin', 1, 'DOCTOR_DEACTIVATED', 'doctors', id, 'Deactivated instead of delete due to existing appointments.');
    res.json({ message: 'Doctor has appointment history and was deactivated instead of permanently removed.' });
    return;
  }
  db.prepare('DELETE FROM doctors WHERE id = ?').run(id);
  logAudit('admin', 1, 'DOCTOR_REMOVED', 'doctors', id, 'Removed doctor.');
  res.json({ message: 'Doctor removed.' });
});

// Appointments management
apiRouter.get('/admin/appointments', requireAdmin, (req: Request, res: Response) => {
  const status = typeof req.query.status === 'string' ? req.query.status : 'all';
  const q = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase() : '';

  const rows = db
    .prepare(`
      SELECT a.*, p.full_name as patient_name, p.email as patient_email,
             d.full_name as doctor_name, d.specialization, d.consultation_fee
      FROM appointments a
      JOIN patients p ON p.id = a.patient_id
      JOIN doctors d ON d.id = a.doctor_id
      ORDER BY a.appointment_date DESC, a.appointment_time DESC
    `)
    .all() as Array<Record<string, unknown>>;

  const filtered = rows.filter((r) => {
    const matchStatus = status === 'all' || r.status === status;
    const matchQ =
      !q ||
      String(r.patient_name).toLowerCase().includes(q) ||
      String(r.doctor_name).toLowerCase().includes(q) ||
      String(r.patient_email).toLowerCase().includes(q);
    return matchStatus && matchQ;
  });

  res.json({ appointments: filtered });
});

// Admin can upload a portrait photo for any doctor record
apiRouter.post('/admin/doctors/:id/avatar', requireAdmin, (req: Request, res: Response) => {
  const doctorId = Number(req.params.id);
  const doctor = db.prepare('SELECT id FROM doctors WHERE id = ?').get(doctorId);
  if (!doctor) {
    res.status(404).json({ error: 'Doctor not found.' });
    return;
  }

  const schema = z.object({ dataUrl: z.string().min(32).max(3_200_000) });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid image payload.' });
    return;
  }

  const match = parsed.data.dataUrl.match(/^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/=]+)$/);
  if (!match) {
    res.status(400).json({ error: 'Only PNG, JPEG, or WebP images are permitted.' });
    return;
  }

  const declaredExt = match[1] === 'jpeg' ? 'jpg' : match[1];
  const buf = Buffer.from(match[2], 'base64');
  if (buf.length === 0 || buf.length > 2 * 1024 * 1024) {
    res.status(400).json({ error: 'Image file size must be under 2 MB.' });
    return;
  }

  const isPng = buf.length > 8 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47;
  const isJpg = buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
  const isWebp =
    buf.length > 12 &&
    buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buf.subarray(8, 12).toString('ascii') === 'WEBP';

  if (
    (declaredExt === 'png' && !isPng) ||
    (declaredExt === 'jpg' && !isJpg) ||
    (declaredExt === 'webp' && !isWebp)
  ) {
    res.status(400).json({ error: 'Uploaded file contents do not match the declared image format.' });
    return;
  }

  const filename = `doctor_${doctorId}_${crypto.randomUUID()}.${declaredExt}`;
  const destPath = path.resolve(UPLOADS_DIR, filename);
  if (!destPath.startsWith(UPLOADS_DIR + path.sep)) {
    res.status(400).json({ error: 'Invalid upload path.' });
    return;
  }
  fs.writeFileSync(destPath, buf);
  const avatarUrl = `/api/uploads/doctor/${filename}`;
  db.prepare("UPDATE doctors SET avatar_path = ?, updated_at = datetime('now') WHERE id = ?").run(
    avatarUrl,
    doctorId
  );
  logAudit('admin', 1, 'DOCTOR_PHOTO_UPDATED', 'doctors', doctorId, 'Updated doctor profile photo.');
  res.json({ avatarPath: avatarUrl });
});

apiRouter.get('/uploads/doctor/:filename', (req: Request, res: Response) => {
  const filename = String(req.params.filename || '');
  if (!/^doctor_\d+_[a-f0-9-]+\.(png|jpg|webp)$/.test(filename)) {
    res.status(400).json({ error: 'Invalid filename.' });
    return;
  }
  const filePath = path.resolve(UPLOADS_DIR, filename);
  if (!filePath.startsWith(UPLOADS_DIR + path.sep) || !fs.existsSync(filePath)) {
    res.status(404).json({ error: 'File not found.' });
    return;
  }
  res.setHeader('Cache-Control', 'public, max-age=3600');
  res.sendFile(filePath);
});

// Admin can create/log a patient visit directly
apiRouter.post('/admin/appointments', requireAdmin, async (req: Request, res: Response) => {
  const schema = z.object({
    patientId: z.number().int().positive(),
    doctorId: z.number().int().positive(),
    appointmentDate: z.string().trim(),
    appointmentTime: z.string().trim(),
    reason: z.string().trim().max(300).optional(),
    notes: z.string().trim().max(500).optional(),
    status: z.enum(['Pending', 'Confirmed', 'Completed', 'Cancelled', 'Rescheduled']).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success || !isValidIsoDate(parsed.data.appointmentDate) || !isValidTimeHHMM(parsed.data.appointmentTime)) {
    res.status(400).json({ error: 'Please select a patient, doctor, valid date, and HH:MM time.' });
    return;
  }

  const patient = db.prepare('SELECT id, email, full_name FROM patients WHERE id = ?').get(parsed.data.patientId) as
    | { id: number; email: string; full_name: string }
    | undefined;
  const doctor = db.prepare('SELECT id, full_name FROM doctors WHERE id = ?').get(parsed.data.doctorId) as
    | { id: number; full_name: string }
    | undefined;

  if (!patient || !doctor) {
    res.status(404).json({ error: 'Selected patient or doctor was not found.' });
    return;
  }

  const nextStatus = parsed.data.status || 'Confirmed';
  if (['Pending', 'Confirmed', 'Rescheduled'].includes(nextStatus)) {
    const activeSlots = getActiveAppointmentsForDoctor(doctor.id, parsed.data.appointmentDate);
    if (hasAppointmentConflict(activeSlots, doctor.id, parsed.data.appointmentDate, parsed.data.appointmentTime)) {
      res.status(409).json({ error: 'Another active appointment already occupies that doctor’s time slot.' });
      return;
    }
  }

  const result = db
    .prepare(`
      INSERT INTO appointments (patient_id, doctor_id, appointment_date, appointment_time, reason, notes, status)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `)
    .run(
      patient.id,
      doctor.id,
      parsed.data.appointmentDate,
      parsed.data.appointmentTime,
      parsed.data.reason || '',
      parsed.data.notes || '',
      nextStatus
    );
  const id = Number(result.lastInsertRowid);
  logAudit('admin', 1, 'VISIT_RECORDED', 'appointments', id, `${patient.full_name} with ${doctor.full_name}`);
  res.status(201).json({ id, message: `Patient visit #${id} recorded.` });
});

apiRouter.patch('/admin/appointments/:id', requireAdmin, async (req: Request, res: Response) => {
  const id = Number(req.params.id);
  const schema = z.object({
    status: z.enum(['Pending', 'Confirmed', 'Completed', 'Cancelled', 'Rescheduled']).optional(),
    appointmentDate: z.string().trim().optional(),
    appointmentTime: z.string().trim().optional(),
    reason: z.string().trim().max(300).optional(),
    notes: z.string().trim().max(500).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid appointment update payload.' });
    return;
  }

  const appt = db
    .prepare(`
      SELECT a.*, p.email as patient_email, p.full_name as patient_name, d.full_name as doctor_name
      FROM appointments a
      JOIN patients p ON p.id = a.patient_id
      JOIN doctors d ON d.id = a.doctor_id
      WHERE a.id = ?
    `)
    .get(id) as
    | {
        id: number;
        patient_id: number;
        doctor_id: number;
        appointment_date: string;
        appointment_time: string;
        status: string;
        reason: string;
        notes: string;
        patient_email: string;
        patient_name: string;
        doctor_name: string;
      }
    | undefined;

  if (!appt) {
    res.status(404).json({ error: 'Appointment not found.' });
    return;
  }

  const nextDate = parsed.data.appointmentDate || appt.appointment_date;
  const nextTime = parsed.data.appointmentTime || appt.appointment_time;
  const nextStatus = parsed.data.status || appt.status;
  const nextReason = parsed.data.reason !== undefined ? parsed.data.reason : appt.reason;
  const nextNotes = parsed.data.notes !== undefined ? parsed.data.notes : appt.notes;

  if (!isValidIsoDate(nextDate) || !isValidTimeHHMM(nextTime)) {
    res.status(400).json({ error: 'Invalid date or time format.' });
    return;
  }

  if (['Pending', 'Confirmed', 'Rescheduled'].includes(nextStatus)) {
    const activeSlots = getActiveAppointmentsForDoctor(appt.doctor_id, nextDate);
    if (hasAppointmentConflict(activeSlots, appt.doctor_id, nextDate, nextTime, appt.id)) {
      res.status(409).json({ error: 'Another active appointment already occupies that doctor’s time slot.' });
      return;
    }
  }

  try {
    db.prepare(`
      UPDATE appointments
      SET status = ?, appointment_date = ?, appointment_time = ?, reason = ?, notes = ?,
          requested_reschedule_date = NULL, requested_reschedule_time = NULL,
          updated_at = datetime('now')
      WHERE id = ?
    `).run(nextStatus, nextDate, nextTime, nextReason, nextNotes, id);

    await dispatchNotification({
      recipientRole: 'patient',
      recipientId: appt.patient_id,
      recipientEmail: appt.patient_email,
      eventType: `appointment_${nextStatus.toLowerCase()}`,
      subject: `Appointment #${id} status: ${nextStatus}`,
      bodyPreview: `Your appointment with ${appt.doctor_name} is scheduled for ${nextDate} at ${nextTime} (${nextStatus}).`,
    });

    logAudit('admin', 1, 'APPOINTMENT_UPDATED', 'appointments', id, `${nextStatus} (${nextDate} ${nextTime})`);
    res.json({ message: 'Patient visit details updated.' });
  } catch {
    res.status(409).json({ error: 'Double-booking conflict detected.' });
  }
});

// Rooms management
apiRouter.get('/admin/rooms', requireAdmin, (_req: Request, res: Response) => {
  const rows = db.prepare('SELECT * FROM rooms WHERE is_active = 1 ORDER BY room_number ASC').all();
  res.json({ rooms: rows });
});

const roomSchema = z.object({
  roomNumber: z.string().trim().min(1).max(20),
  roomType: z.string().trim().min(2).max(60),
  floor: z.string().trim().min(1).max(15),
  dailyRate: z.number().min(0).max(500000),
  status: z.enum(['Available', 'Occupied', 'Maintenance']).optional(),
  notes: z.string().trim().max(250).optional(),
});

apiRouter.post('/admin/rooms', requireAdmin, (req: Request, res: Response) => {
  const parsed = roomSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Valid room details are required.' });
    return;
  }
  const r = parsed.data;
  try {
    const result = db
      .prepare(`
        INSERT INTO rooms (room_number, room_type, floor, daily_rate, status, notes, is_active)
        VALUES (?, ?, ?, ?, ?, ?, 1)
      `)
      .run(r.roomNumber, r.roomType, r.floor, r.dailyRate, r.status || 'Available', r.notes || '');
    const id = Number(result.lastInsertRowid);
    logAudit('admin', 1, 'ROOM_ADDED', 'rooms', id, `Room ${r.roomNumber}`);
    res.status(201).json({ id, message: 'Room added.' });
  } catch {
    res.status(409).json({ error: `Room number ${r.roomNumber} already exists.` });
  }
});

apiRouter.put('/admin/rooms/:id', requireAdmin, (req: Request, res: Response) => {
  const id = Number(req.params.id);
  const parsed = roomSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid room payload.' });
    return;
  }
  const r = parsed.data;
  try {
    db.prepare(`
      UPDATE rooms
      SET room_number = ?, room_type = ?, floor = ?, daily_rate = ?, status = ?, notes = ?, updated_at = datetime('now')
      WHERE id = ?
    `).run(r.roomNumber, r.roomType, r.floor, r.dailyRate, r.status || 'Available', r.notes || '', id);
    logAudit('admin', 1, 'ROOM_UPDATED', 'rooms', id, `Room ${r.roomNumber}`);
    res.json({ message: 'Room updated.' });
  } catch {
    res.status(409).json({ error: 'Room number already exists.' });
  }
});

apiRouter.delete('/admin/rooms/:id', requireAdmin, (req: Request, res: Response) => {
  const id = Number(req.params.id);
  const active = db
    .prepare("SELECT COUNT(*) as c FROM admissions WHERE room_id = ? AND status = 'Active'")
    .get(id) as { c: number };
  if (active.c > 0) {
    res.status(400).json({ error: 'Discharge the active patient before removing this room.' });
    return;
  }
  db.prepare("UPDATE rooms SET is_active = 0, updated_at = datetime('now') WHERE id = ?").run(id);
  logAudit('admin', 1, 'ROOM_DEACTIVATED', 'rooms', id, 'Room deactivated.');
  res.json({ message: 'Room deactivated.' });
});

// Admissions management
apiRouter.get('/admin/admissions', requireAdmin, (_req: Request, res: Response) => {
  const rows = db
    .prepare(`
      SELECT adm.*, p.full_name as patient_name, p.email as patient_email,
             r.room_number, r.room_type, r.floor, r.daily_rate,
             d.full_name as attending_doctor_name
      FROM admissions adm
      JOIN patients p ON p.id = adm.patient_id
      JOIN rooms r ON r.id = adm.room_id
      LEFT JOIN doctors d ON d.id = adm.attending_doctor_id
      ORDER BY CASE adm.status WHEN 'Active' THEN 0 ELSE 1 END, adm.id DESC
    `)
    .all();
  res.json({ admissions: rows });
});

apiRouter.post('/admin/admissions', requireAdmin, async (req: Request, res: Response) => {
  const schema = z.object({
    patientId: z.number().int().positive(),
    roomId: z.number().int().positive(),
    admittedAt: z.string().trim().min(10).max(30),
    reason: z.string().trim().max(300).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Patient, room, and admission date are required.' });
    return;
  }

  const room = db
    .prepare('SELECT id, room_number, status FROM rooms WHERE id = ? AND is_active = 1')
    .get(parsed.data.roomId) as { id: number; room_number: string; status: string } | undefined;
  const patient = db
    .prepare('SELECT id, full_name, email FROM patients WHERE id = ? AND is_active = 1')
    .get(parsed.data.patientId) as { id: number; full_name: string; email: string } | undefined;

  if (!room || !patient) {
    res.status(404).json({ error: 'Valid patient and room are required.' });
    return;
  }
  if (room.status === 'Maintenance') {
    res.status(400).json({ error: `Room ${room.room_number} is currently under maintenance.` });
    return;
  }

  const existingAdmissions = (
    db
      .prepare('SELECT id, room_id, admitted_at, discharged_at, status FROM admissions WHERE room_id = ?')
      .all(room.id) as Array<{
      id: number;
      room_id: number;
      admitted_at: string;
      discharged_at: string | null;
      status: 'Active' | 'Discharged';
    }>
  ).map<AdmissionRef>((a) => ({
    id: a.id,
    roomId: a.room_id,
    admissionDate: a.admitted_at,
    dischargeDate: a.discharged_at,
    status: a.status,
  }));

  if (hasAdmissionOverlap(existingAdmissions, room.id, parsed.data.admittedAt, null)) {
    res.status(409).json({ error: `Room ${room.room_number} is already allocated during this period.` });
    return;
  }

  let admId = 0;
  db.exec('BEGIN;');
  try {
    const insert = db
      .prepare(`
        INSERT INTO admissions (patient_id, room_id, admitted_at, reason, status)
        VALUES (?, ?, ?, ?, 'Active')
      `)
      .run(patient.id, room.id, parsed.data.admittedAt, parsed.data.reason || '');
    admId = Number(insert.lastInsertRowid);
    db.prepare("UPDATE rooms SET status = 'Occupied', updated_at = datetime('now') WHERE id = ?").run(room.id);
    db.exec('COMMIT;');
  } catch (err) {
    db.exec('ROLLBACK;');
    throw err;
  }

  await dispatchNotification({
    recipientRole: 'patient',
    recipientId: patient.id,
    recipientEmail: patient.email,
    eventType: 'room_allocated',
    subject: `Room ${room.room_number} allocated`,
    bodyPreview: `You have been admitted to Room ${room.room_number} effective ${parsed.data.admittedAt}.`,
  });

  logAudit('admin', 1, 'PATIENT_ADMITTED', 'admissions', admId, `${patient.full_name} -> Room ${room.room_number}`);
  res.status(201).json({ id: admId, message: `Patient admitted to Room ${room.room_number}.` });
});

apiRouter.post('/admin/admissions/:id/discharge', requireAdmin, async (req: Request, res: Response) => {
  const admId = Number(req.params.id);
  const schema = z.object({
    dischargedAt: z.string().trim().optional(),
    dischargeCondition: z.enum(['Recovered', 'Improved', 'Referred', 'Against Medical Advice', 'Stable']).optional(),
    dischargeNotes: z.string().trim().max(1000).optional(),
    followUpDate: z.string().trim().optional().nullable(),
    attendingDoctorId: z.number().int().positive().optional().nullable(),
    createFinalBill: z.boolean().optional(),
    finalBillAmount: z.number().min(0).max(1000000).optional(),
    finalBillDescription: z.string().trim().max(160).optional(),
    finalBillDueDate: z.string().trim().optional(),
  });
  const parsed = schema.safeParse(req.body || {});
  const dischargedAt = parsed.success && parsed.data.dischargedAt && isValidIsoDate(parsed.data.dischargedAt)
    ? parsed.data.dischargedAt
    : new Date().toISOString().slice(0, 10);
  const dischargeCondition = parsed.success && parsed.data.dischargeCondition ? parsed.data.dischargeCondition : 'Recovered';
  const dischargeNotes = parsed.success && parsed.data.dischargeNotes ? parsed.data.dischargeNotes : '';
  const followUpDate = parsed.success && parsed.data.followUpDate && isValidIsoDate(parsed.data.followUpDate)
    ? parsed.data.followUpDate
    : null;
  const attendingDoctorId = parsed.success && parsed.data.attendingDoctorId ? parsed.data.attendingDoctorId : null;

  const adm = db
    .prepare(`
      SELECT adm.*, p.email as patient_email, p.full_name as patient_name, r.room_number, r.daily_rate
      FROM admissions adm
      JOIN patients p ON p.id = adm.patient_id
      JOIN rooms r ON r.id = adm.room_id
      WHERE adm.id = ?
    `)
    .get(admId) as
    | { id: number; patient_id: number; room_id: number; status: string; patient_email: string; patient_name: string; room_number: string; daily_rate: number }
    | undefined;

  if (!adm || adm.status !== 'Active') {
    res.status(404).json({ error: 'Active admission record not found.' });
    return;
  }

  let createdBillNumber: string | null = null;
  db.exec('BEGIN;');
  try {
    db.prepare(`
      UPDATE admissions
      SET status = 'Discharged', discharged_at = ?, discharge_condition = ?, discharge_notes = ?,
          follow_up_date = ?, attending_doctor_id = ?, updated_at = datetime('now')
      WHERE id = ?
    `).run(dischargedAt, dischargeCondition, dischargeNotes, followUpDate, attendingDoctorId, admId);
    db.prepare("UPDATE rooms SET status = 'Available', updated_at = datetime('now') WHERE id = ?").run(adm.room_id);

    // Optional: assign final bill before patient leaves hospital
    if (parsed.success && parsed.data.createFinalBill && (parsed.data.finalBillAmount ?? 0) > 0) {
      const amount = Number(parsed.data.finalBillAmount);
      const billNumber = generateBillNumber();
      const dueDate =
        parsed.data.finalBillDueDate && isValidIsoDate(parsed.data.finalBillDueDate)
          ? parsed.data.finalBillDueDate
          : new Date(Date.now() + 7 * 86400 * 1000).toISOString().slice(0, 10);
      const desc = parsed.data.finalBillDescription || `Final discharge & room stay (Room ${adm.room_number})`;
      const insertBill = db
        .prepare(`
          INSERT INTO bills (
            bill_number, patient_id, bill_date, due_date, consultation_amount, room_amount,
            other_amount, total_amount, payment_status, is_finalized, notes
          ) VALUES (?, ?, ?, ?, 0, ?, 0, ?, 'Pending', 0, ?)
        `)
        .run(billNumber, adm.patient_id, dischargedAt, dueDate, amount, amount, `Assigned at discharge (${dischargeCondition})`);
      const bId = Number(insertBill.lastInsertRowid);
      db.prepare(`
        INSERT INTO bill_items (bill_id, description, category, quantity, unit_price, line_total)
        VALUES (?, ?, 'room', 1, ?, ?)
      `).run(bId, desc, amount, amount);
      createdBillNumber = billNumber;
    }
    db.exec('COMMIT;');
  } catch (err) {
    db.exec('ROLLBACK;');
    throw err;
  }

  await dispatchNotification({
    recipientRole: 'patient',
    recipientId: adm.patient_id,
    recipientEmail: adm.patient_email,
    eventType: 'patient_discharged',
    subject: `Discharge completed — Room ${adm.room_number}${createdBillNumber ? ` · Bill ${createdBillNumber}` : ''}`,
    bodyPreview: `Your discharge on ${dischargedAt} (${dischargeCondition}) has been recorded.${createdBillNumber ? ` Final bill ${createdBillNumber} has been assigned to your account — please pay on time via Cash or UPI.` : ''}${followUpDate ? ` Follow-up date: ${followUpDate}.` : ''}`,
  });

  logAudit('admin', 1, 'PATIENT_DISCHARGED', 'admissions', admId, `${adm.patient_name} discharged from Room ${adm.room_number} (${dischargeCondition})${createdBillNumber ? ` + Bill ${createdBillNumber}` : ''}`);
  res.json({
    message: `Patient discharged (${dischargeCondition}), Room ${adm.room_number} released${createdBillNumber ? `, and final bill ${createdBillNumber} assigned` : ''}.`,
    billNumber: createdBillNumber,
  });
});

// Billing management (INR)
apiRouter.get('/admin/bills', requireAdmin, (_req: Request, res: Response) => {
  const bills = db
    .prepare(`
      SELECT b.*, p.full_name as patient_name, p.email as patient_email
      FROM bills b
      JOIN patients p ON p.id = b.patient_id
      ORDER BY b.id DESC
    `)
    .all() as Array<Record<string, unknown>>;

  const enriched = bills.map((b) => {
    const items = db.prepare('SELECT * FROM bill_items WHERE bill_id = ? ORDER BY id ASC').all(Number(b.id));
    const payments = db.prepare('SELECT * FROM payments WHERE bill_id = ? ORDER BY id DESC').all(Number(b.id));
    return { ...b, items, payments };
  });

  res.json({ bills: enriched });
});

const billSchema = z.object({
  patientId: z.number().int().positive(),
  billDate: z.string().trim().optional(),
  dueDate: z.string().trim().optional(),
  notes: z.string().trim().max(300).optional(),
  items: z
    .array(
      z.object({
        description: z.string().trim().min(1).max(160),
        category: z.enum(['consultation', 'room', 'service']),
        quantity: z.number().positive().max(365),
        unitPrice: z.number().min(0).max(500000),
      })
    )
    .min(1),
});

apiRouter.post('/admin/bills', requireAdmin, async (req: Request, res: Response) => {
  const parsed = billSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Please select a patient and add at least one valid line item.' });
    return;
  }
  const patient = db
    .prepare('SELECT id, full_name, email FROM patients WHERE id = ?')
    .get(parsed.data.patientId) as { id: number; full_name: string; email: string } | undefined;
  if (!patient) {
    res.status(404).json({ error: 'Patient not found.' });
    return;
  }

  const billDate = parsed.data.billDate && isValidIsoDate(parsed.data.billDate)
    ? parsed.data.billDate
    : new Date().toISOString().slice(0, 10);
  const dueDate = parsed.data.dueDate && isValidIsoDate(parsed.data.dueDate)
    ? parsed.data.dueDate
    : new Date(Date.now() + 7 * 86400 * 1000).toISOString().slice(0, 10);
  const totals = calculateBillTotals(parsed.data.items);
  const billNumber = generateBillNumber();

  let billId = 0;
  db.exec('BEGIN;');
  try {
    const insert = db
      .prepare(`
        INSERT INTO bills (
          bill_number, patient_id, bill_date, due_date, consultation_amount, room_amount,
          other_amount, total_amount, payment_status, is_finalized, notes
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'Pending', 0, ?)
      `)
      .run(
        billNumber,
        patient.id,
        billDate,
        dueDate,
        totals.consultationTotal,
        totals.roomTotal,
        totals.otherTotal,
        totals.grandTotal,
        parsed.data.notes || ''
      );
    billId = Number(insert.lastInsertRowid);

    const insertItem = db.prepare(`
      INSERT INTO bill_items (bill_id, description, category, quantity, unit_price, line_total)
      VALUES (?, ?, ?, ?, ?, ?)
    `);
    for (const item of parsed.data.items) {
      const lineTotal = Math.round(item.quantity * item.unitPrice * 100) / 100;
      insertItem.run(billId, item.description, item.category, item.quantity, item.unitPrice, lineTotal);
    }
    db.exec('COMMIT;');
  } catch (err) {
    db.exec('ROLLBACK;');
    throw err;
  }

  await dispatchNotification({
    recipientRole: 'patient',
    recipientId: patient.id,
    recipientEmail: patient.email,
    eventType: 'bill_generated',
    subject: `New bill generated: ${billNumber} (Due ${dueDate})`,
    bodyPreview: `A bill (${billNumber}) of INR ${totals.grandTotal} dated ${billDate} has been issued. Please pay on time via Cash or UPI before ${dueDate}.`,
  });

  logAudit('admin', 1, 'BILL_CREATED', 'bills', billId, `${billNumber} INR ${totals.grandTotal} (due ${dueDate})`);
  res.status(201).json({ id: billId, billNumber, message: `Bill ${billNumber} created (Due ${dueDate}).` });
});

// Admin grants extra grace period time if patient cannot pay immediately
apiRouter.patch('/admin/bills/:id/grace', requireAdmin, async (req: Request, res: Response) => {
  const id = Number(req.params.id);
  const schema = z.object({
    graceUntil: z.string().trim(),
    graceReason: z.string().trim().max(300).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success || !isValidIsoDate(parsed.data.graceUntil)) {
    res.status(400).json({ error: 'Please select a valid grace period date (YYYY-MM-DD).' });
    return;
  }
  const bill = db
    .prepare(`
      SELECT b.id, b.bill_number, b.patient_id, b.total_amount, p.email as patient_email
      FROM bills b JOIN patients p ON p.id = b.patient_id
      WHERE b.id = ?
    `)
    .get(id) as
    | { id: number; bill_number: string; patient_id: number; total_amount: number; patient_email: string }
    | undefined;
  if (!bill) {
    res.status(404).json({ error: 'Bill not found.' });
    return;
  }
  db.prepare(`
    UPDATE bills SET grace_until = ?, grace_reason = ?, updated_at = datetime('now') WHERE id = ?
  `).run(parsed.data.graceUntil, parsed.data.graceReason || 'Extended payment window granted by admin', id);

  await dispatchNotification({
    recipientRole: 'patient',
    recipientId: bill.patient_id,
    recipientEmail: bill.patient_email,
    eventType: 'bill_grace_granted',
    subject: `Extended payment time granted for ${bill.bill_number}`,
    bodyPreview: `Hospital administration has granted extra time until ${parsed.data.graceUntil} to pay ${bill.bill_number} (INR ${bill.total_amount}) via Cash or UPI.${parsed.data.graceReason ? ` Note: ${parsed.data.graceReason}` : ''}`,
  });
  logAudit('admin', 1, 'BILL_GRACE_EXTENDED', 'bills', id, `${bill.bill_number} extended until ${parsed.data.graceUntil}`);
  res.json({ message: `Grace period granted for ${bill.bill_number} until ${parsed.data.graceUntil}.` });
});

apiRouter.post('/admin/bills/:id/mark-paid', requireAdmin, async (req: Request, res: Response) => {
  const id = Number(req.params.id);
  const schema = z.object({
    method: z.string().trim().min(2).max(80).optional(),
    upiId: z.string().trim().max(120).optional(),
    referenceId: z.string().trim().min(2).max(100).optional(),
  });
  const parsed = schema.safeParse(req.body || {});
  const method = parsed.success && parsed.data.method ? parsed.data.method : 'Cash';
  const upiId = parsed.success && parsed.data.upiId ? parsed.data.upiId : '';
  const ref =
    parsed.success && parsed.data.referenceId
      ? parsed.data.referenceId
      : `${method.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6)}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;

  const bill = db
    .prepare(`
      SELECT b.*, p.email as patient_email
      FROM bills b
      JOIN patients p ON p.id = b.patient_id
      WHERE b.id = ?
    `)
    .get(id) as
    | { id: number; patient_id: number; bill_number: string; total_amount: number; patient_email: string }
    | undefined;

  if (!bill) {
    res.status(404).json({ error: 'Bill not found.' });
    return;
  }

  db.exec('BEGIN;');
  try {
    db.prepare(`
      UPDATE bills
      SET payment_status = 'Paid',
          payment_method = ?,
          payment_reference = ?,
          upi_id = ?,
          paid_at = datetime('now'),
          is_finalized = 1,
          updated_at = datetime('now')
      WHERE id = ?
    `).run(method, ref, upiId, id);
    db.prepare(`
      INSERT INTO payments (bill_id, patient_id, amount, method, reference_id, status, is_demo)
      VALUES (?, ?, ?, ?, ?, 'Paid', 0)
    `).run(bill.id, bill.patient_id, bill.total_amount, method, ref);
    db.exec('COMMIT;');
  } catch (err) {
    db.exec('ROLLBACK;');
    throw err;
  }

  await dispatchNotification({
    recipientRole: 'patient',
    recipientId: bill.patient_id,
    recipientEmail: bill.patient_email,
    eventType: 'bill_paid',
    subject: `Payment verified for ${bill.bill_number} (${method})`,
    bodyPreview: `Your payment of INR ${bill.total_amount} via ${method} (Ref: ${ref}) has been recorded in our database.`,
  });

  logAudit('admin', 1, 'BILL_MARKED_PAID', 'bills', id, `${bill.bill_number} via ${method} (${ref})`);
  res.json({ message: `Bill ${bill.bill_number} marked as Paid via ${method}.` });
});

apiRouter.post('/admin/bills/:id/refund', requireAdmin, (req: Request, res: Response) => {
  const id = Number(req.params.id);
  const bill = db.prepare('SELECT id, bill_number, patient_id, total_amount FROM bills WHERE id = ?').get(id) as
    | { id: number; bill_number: string; patient_id: number; total_amount: number }
    | undefined;
  if (!bill) {
    res.status(404).json({ error: 'Bill not found.' });
    return;
  }
  db.prepare("UPDATE bills SET payment_status = 'Refunded', is_finalized = 1, updated_at = datetime('now') WHERE id = ?").run(id);
  db.prepare(`
    INSERT INTO payments (bill_id, patient_id, amount, method, reference_id, status, is_demo)
    VALUES (?, ?, ?, 'Admin Refund', ?, 'Refunded', 0)
  `).run(bill.id, bill.patient_id, bill.total_amount, `REFUND-${Date.now()}`);
  logAudit('admin', 1, 'BILL_REFUNDED', 'bills', id, bill.bill_number);
  res.json({ message: `Bill ${bill.bill_number} marked as Refunded.` });
});

// Subscriptions management
apiRouter.get('/admin/subscriptions', requireAdmin, (_req: Request, res: Response) => {
  const plans = db
    .prepare('SELECT id, code, name, monthly_price, description, features_json FROM subscription_plans ORDER BY monthly_price ASC')
    .all() as Array<{
    id: number;
    code: PlanCode;
    name: string;
    monthly_price: number;
    description: string;
    features_json: string;
  }>;

  const subscriptions = db
    .prepare(`
      SELECT s.*, p.full_name as patient_name, p.email as patient_email, pl.name as plan_name
      FROM subscriptions s
      JOIN patients p ON p.id = s.patient_id
      JOIN subscription_plans pl ON pl.code = s.plan_code
      ORDER BY s.id DESC
    `)
    .all();

  res.json({
    plans: plans.map((p) => ({
      id: p.id,
      code: p.code,
      name: p.name,
      monthlyPrice: p.monthly_price,
      description: p.description,
      features: safeParseJsonArray(p.features_json),
    })),
    subscriptions,
  });
});

apiRouter.put('/admin/plans/:id', requireAdmin, (req: Request, res: Response) => {
  const id = Number(req.params.id);
  const schema = z.object({
    monthlyPrice: z.number().min(0).max(100000),
    description: z.string().trim().min(5).max(300).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Valid monthly price is required.' });
    return;
  }
  const plan = db.prepare('SELECT code, name FROM subscription_plans WHERE id = ?').get(id) as
    | { code: string; name: string }
    | undefined;
  if (!plan) {
    res.status(404).json({ error: 'Plan not found.' });
    return;
  }
  if (plan.code === 'free' && parsed.data.monthlyPrice !== 0) {
    res.status(400).json({ error: 'The Free Plan must remain ₹0/month so essential care stays accessible.' });
    return;
  }

  db.prepare(
    "UPDATE subscription_plans SET monthly_price = ?, description = COALESCE(?, description), updated_at = datetime('now') WHERE id = ?"
  ).run(parsed.data.monthlyPrice, parsed.data.description || null, id);

  logAudit('admin', 1, 'PLAN_PRICE_UPDATED', 'subscription_plans', id, `${plan.name}: INR ${parsed.data.monthlyPrice}`);
  res.json({ message: `${plan.name} pricing updated.` });
});

// Email notifications log & custom dispatch
apiRouter.get('/admin/notifications', requireAdmin, (_req: Request, res: Response) => {
  const notifications = db.prepare('SELECT * FROM notifications ORDER BY id DESC LIMIT 100').all();
  res.json({ notifications, smtpConfigured: isSmtpConfigured() });
});

apiRouter.post('/admin/notifications/send', requireAdmin, async (req: Request, res: Response) => {
  const schema = z.object({
    patientId: z.number().int().positive(),
    subject: z.string().trim().min(3).max(140),
    message: z.string().trim().min(3).max(500),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Patient, subject, and message are required.' });
    return;
  }
  const patient = db.prepare('SELECT id, email FROM patients WHERE id = ?').get(parsed.data.patientId) as
    | { id: number; email: string }
    | undefined;
  if (!patient) {
    res.status(404).json({ error: 'Patient not found.' });
    return;
  }
  const notif = await dispatchNotification({
    recipientRole: 'patient',
    recipientId: patient.id,
    recipientEmail: patient.email,
    eventType: 'admin_manual_notice',
    subject: parsed.data.subject,
    bodyPreview: parsed.data.message,
  });
  logAudit('admin', 1, 'NOTIFICATION_SENT', 'notifications', notif.id, `Mode=${notif.deliveryMode}`);
  res.json({ ...notif, message: notif.deliveryNote });
});

// Reports & CSV exports
apiRouter.get('/admin/reports', requireAdmin, (_req: Request, res: Response) => {
  const appointmentsByStatus = db
    .prepare('SELECT status, COUNT(*) as count FROM appointments GROUP BY status')
    .all();

  const doctorStats = db
    .prepare(`
      SELECT d.full_name, d.specialization, COUNT(a.id) as appointments
      FROM doctors d
      LEFT JOIN appointments a ON a.doctor_id = d.id
      WHERE d.is_active = 1
      GROUP BY d.id
      ORDER BY appointments DESC
    `)
    .all();

  const roomOccupancy = db
    .prepare('SELECT status, COUNT(*) as count FROM rooms WHERE is_active = 1 GROUP BY status')
    .all();

  const billingSummary = db
    .prepare('SELECT payment_status, COUNT(*) as count, COALESCE(SUM(total_amount), 0) as total FROM bills GROUP BY payment_status')
    .all();

  const subscriptionStats = db
    .prepare(`
      SELECT p.name as plan_name, COUNT(s.id) as count
      FROM subscription_plans p
      LEFT JOIN subscriptions s ON s.plan_code = p.code AND s.status = 'Active'
      GROUP BY p.code
      ORDER BY p.monthly_price ASC
    `)
    .all();

  const monthlyAppointments = db
    .prepare(`
      SELECT substr(appointment_date, 1, 7) as month, COUNT(*) as count
      FROM appointments
      GROUP BY substr(appointment_date, 1, 7)
      ORDER BY month ASC
      LIMIT 12
    `)
    .all();

  res.json({
    appointmentsByStatus,
    doctorStats,
    roomOccupancy,
    billingSummary,
    subscriptionStats,
    monthlyAppointments,
  });
});

apiRouter.get('/admin/reports/export/:type', requireAdmin, (req: Request, res: Response) => {
  const type = String(req.params.type);
  let header: string[] = [];
  let rows: unknown[][] = [];

  if (type === 'appointments') {
    header = ['ID', 'Date', 'Time', 'Patient', 'Doctor', 'Specialization', 'Status'];
    const data = db
      .prepare(`
        SELECT a.id, a.appointment_date, a.appointment_time, p.full_name as patient, d.full_name as doctor, d.specialization, a.status
        FROM appointments a
        JOIN patients p ON p.id = a.patient_id
        JOIN doctors d ON d.id = a.doctor_id
        ORDER BY a.appointment_date DESC
      `)
      .all() as Array<Record<string, unknown>>;
    rows = data.map((r) => [r.id, r.appointment_date, r.appointment_time, r.patient, r.doctor, r.specialization, r.status]);
  } else if (type === 'bills') {
    header = ['Bill Number', 'Date', 'Patient', 'Consultation (INR)', 'Room (INR)', 'Other (INR)', 'Total (INR)', 'Status'];
    const data = db
      .prepare(`
        SELECT b.bill_number, b.bill_date, p.full_name as patient, b.consultation_amount, b.room_amount, b.other_amount, b.total_amount, b.payment_status
        FROM bills b
        JOIN patients p ON p.id = b.patient_id
        ORDER BY b.bill_date DESC
      `)
      .all() as Array<Record<string, unknown>>;
    rows = data.map((r) => [
      r.bill_number,
      r.bill_date,
      r.patient,
      r.consultation_amount,
      r.room_amount,
      r.other_amount,
      r.total_amount,
      r.payment_status,
    ]);
  } else if (type === 'rooms') {
    header = ['Room Number', 'Type', 'Floor', 'Daily Rate (INR)', 'Status'];
    const data = db
      .prepare('SELECT room_number, room_type, floor, daily_rate, status FROM rooms WHERE is_active = 1 ORDER BY room_number ASC')
      .all() as Array<Record<string, unknown>>;
    rows = data.map((r) => [r.room_number, r.room_type, r.floor, r.daily_rate, r.status]);
  } else {
    res.status(400).json({ error: 'Unknown export type.' });
    return;
  }

  const csvLines = [header.map(escapeCsvCell).join(','), ...rows.map((row) => row.map(escapeCsvCell).join(','))];
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="hospital-${type}-report.csv"`);
  res.send(csvLines.join('\n'));
});

// Broadcast regular notification email strictly to each patient's personal mail
apiRouter.post('/admin/notifications/broadcast', requireAdmin, async (req: Request, res: Response) => {
  const schema = z.object({
    targetGroup: z.enum(['all', 'pending', 'confirmed']).optional(),
    subject: z.string().trim().min(3).max(160),
    message: z.string().trim().min(5).max(1000),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Subject and message are required.' });
    return;
  }
  const group = parsed.data.targetGroup || 'all';
  const rows = (
    group === 'pending'
      ? db.prepare("SELECT id, full_name, email FROM patients WHERE is_active = 1 AND email_notifications_enabled = 1 AND approval_status != 'Confirmed'").all()
      : group === 'confirmed'
        ? db.prepare("SELECT id, full_name, email FROM patients WHERE is_active = 1 AND email_notifications_enabled = 1 AND approval_status = 'Confirmed'").all()
        : db.prepare('SELECT id, full_name, email FROM patients WHERE is_active = 1 AND email_notifications_enabled = 1').all()
  ) as Array<{ id: number; full_name: string; email: string }>;

  let sentCount = 0;
  for (const p of rows) {
    await dispatchNotification({
      recipientRole: 'patient',
      recipientId: p.id,
      recipientEmail: p.email,
      eventType: 'regular_broadcast',
      subject: parsed.data.subject,
      bodyPreview: `Hello ${p.full_name}, ${parsed.data.message}`,
    });
    sentCount++;
  }
  logAudit('admin', 1, 'NOTIFICATIONS_BROADCAST', 'notifications', group, `Dispatched ${sentCount} emails to group=${group}.`);
  res.json({ sentCount, message: `Dispatched regular email notifications to ${sentCount} patient${sentCount === 1 ? '' : 's'}' personal email addresses.` });
});

// CSV Report Upload / Import & Management
apiRouter.get('/admin/reports/csv-uploads', requireAdmin, (_req: Request, res: Response) => {
  const rows = db
    .prepare('SELECT id, report_name, file_name, category, headers_json, row_count, notes, uploaded_at FROM uploaded_reports ORDER BY id DESC')
    .all() as Array<Record<string, unknown>>;
  res.json({
    uploads: rows.map((r) => ({
      ...r,
      headers: safeParseJsonArray(String(r.headers_json || '[]')),
    })),
  });
});

apiRouter.post('/admin/reports/csv-uploads', requireAdmin, (req: Request, res: Response) => {
  const schema = z.object({
    reportName: z.string().trim().min(2).max(160),
    fileName: z.string().trim().min(1).max(160),
    category: z.string().trim().max(80).optional(),
    notes: z.string().trim().max(400).optional(),
    csvContent: z.string().min(1).max(2_000_000),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Please provide a report name and valid CSV file content.' });
    return;
  }

  // RFC-4180 aware simple CSV parser
  const parseCsv = (text: string): string[][] => {
    const clean = text.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
    const result: string[][] = [];
    let row: string[] = [];
    let cell = '';
    let inQuotes = false;
    for (let i = 0; i < clean.length; i++) {
      const ch = clean[i];
      if (inQuotes) {
        if (ch === '"' && clean[i + 1] === '"') {
          cell += '"';
          i++;
        } else if (ch === '"') {
          inQuotes = false;
        } else {
          cell += ch;
        }
      } else {
        if (ch === '"') {
          inQuotes = true;
        } else if (ch === ',') {
          row.push(cell.trim());
          cell = '';
        } else if (ch === '\n') {
          row.push(cell.trim());
          if (row.some((c) => c !== '')) result.push(row);
          row = [];
          cell = '';
        } else {
          cell += ch;
        }
      }
    }
    row.push(cell.trim());
    if (row.some((c) => c !== '')) result.push(row);
    return result;
  };

  const grid = parseCsv(parsed.data.csvContent);
  if (grid.length < 1 || grid[0].length < 1) {
    res.status(400).json({ error: 'CSV file appears empty or improperly formatted.' });
    return;
  }
  const headers = grid[0];
  const dataRows = grid.slice(1, 5001); // cap at 5,000 rows safely

  const result = db
    .prepare(`
      INSERT INTO uploaded_reports (report_name, file_name, category, headers_json, rows_json, row_count, notes)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `)
    .run(
      parsed.data.reportName,
      parsed.data.fileName,
      parsed.data.category || 'General',
      JSON.stringify(headers),
      JSON.stringify(dataRows),
      dataRows.length,
      parsed.data.notes || ''
    );
  const id = Number(result.lastInsertRowid);
  logAudit('admin', 1, 'CSV_REPORT_ADDED', 'uploaded_reports', id, `${parsed.data.reportName} (${dataRows.length} rows)`);
  res.status(201).json({
    id,
    rowCount: dataRows.length,
    headers,
    message: `CSV report "${parsed.data.reportName}" added successfully (${dataRows.length} rows imported).`,
  });
});

apiRouter.get('/admin/reports/csv-uploads/:id/download', requireAdmin, (req: Request, res: Response) => {
  const id = Number(req.params.id);
  const row = db.prepare('SELECT * FROM uploaded_reports WHERE id = ?').get(id) as Record<string, unknown> | undefined;
  if (!row) {
    res.status(404).json({ error: 'Uploaded report not found.' });
    return;
  }
  const headers = safeParseJsonArray(String(row.headers_json || '[]'));
  let dataRows: unknown[][] = [];
  try {
    dataRows = JSON.parse(String(row.rows_json || '[]'));
  } catch {
    dataRows = [];
  }
  const lines = [
    headers.map(escapeCsvCell).join(','),
    ...dataRows.map((r) => (Array.isArray(r) ? r : []).map(escapeCsvCell).join(',')),
  ];
  const safeName = String(row.file_name || `report-${id}.csv`).replace(/[^a-zA-Z0-9._-]/g, '_');
  const finalName = safeName.toLowerCase().endsWith('.csv') ? safeName : `${safeName}.csv`;
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Content-Disposition', `attachment; filename="${finalName}"`);
  res.send('\uFEFF' + lines.join('\n'));
});

apiRouter.delete('/admin/reports/csv-uploads/:id', requireAdmin, (req: Request, res: Response) => {
  const id = Number(req.params.id);
  db.prepare('DELETE FROM uploaded_reports WHERE id = ?').run(id);
  logAudit('admin', 1, 'CSV_REPORT_DELETED', 'uploaded_reports', id, 'Deleted imported CSV report.');
  res.json({ message: 'Imported CSV report removed.' });
});

// Hospital Settings (Admin-only full read/write including official email & UPI ID)
apiRouter.get('/admin/settings', requireAdmin, (_req: Request, res: Response) => {
  const row = db.prepare('SELECT * FROM hospital_settings WHERE id = 1').get() as Record<string, unknown> | undefined;
  res.json({
    hospitalName: row?.hospital_name || 'ROYALS Hospital',
    tagline: row?.tagline || '',
    address: row?.address || '',
    city: row?.city || '',
    phone: row?.phone || '',
    receptionPhone: row?.reception_phone || '',
    emergencyPhone: row?.emergency_phone || '',
    officialEmail: row?.official_email || '',
    consultationHours: row?.consultation_hours || '',
    upiId: row?.upi_id || 'royalshospital@upi',
    logoPath: row?.logo_path || null,
    smtpConfigured: isSmtpConfigured(),
    razorpayConfigured: Boolean(process.env.RAZORPAY_KEY_ID && process.env.RAZORPAY_KEY_SECRET),
  });
});

apiRouter.put('/admin/settings', requireAdmin, (req: Request, res: Response) => {
  const schema = z.object({
    hospitalName: z.string().trim().min(2).max(120),
    tagline: z.string().trim().max(240),
    address: z.string().trim().max(200),
    city: z.string().trim().max(120),
    phone: z.string().trim().min(6).max(30),
    receptionPhone: z.string().trim().max(30).optional(),
    emergencyPhone: z.string().trim().min(6).max(30),
    officialEmail: z.string().trim().min(5).max(200),
    consultationHours: z.string().trim().min(3).max(120),
    upiId: z.string().trim().max(120).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success || !isValidEmail(parsed.data.officialEmail)) {
    res.status(400).json({ error: 'Please enter valid hospital settings details.' });
    return;
  }
  const s = parsed.data;
  db.prepare(`
    UPDATE hospital_settings
    SET hospital_name = ?, tagline = ?, address = ?, city = ?, phone = ?,
        reception_phone = ?, emergency_phone = ?, official_email = ?, consultation_hours = ?,
        upi_id = ?, updated_at = datetime('now')
    WHERE id = 1
  `).run(
    s.hospitalName,
    s.tagline,
    s.address,
    s.city,
    s.phone,
    s.receptionPhone || '',
    s.emergencyPhone,
    s.officialEmail,
    s.consultationHours,
    s.upiId || 'royalshospital@upi'
  );
  logAudit('admin', 1, 'SETTINGS_UPDATED', 'hospital_settings', 1, s.hospitalName);
  res.json({ message: 'Hospital settings saved (admin-only access enforced).' });
});

// Admin profile
apiRouter.get('/admin/profile', requireAdmin, (_req: Request, res: Response) => {
  const profile = db
    .prepare('SELECT id, full_name, email, mobile, avatar_path, created_at FROM admins WHERE id = 1')
    .get();
  res.json({ profile });
});

apiRouter.put('/admin/profile', requireAdmin, (req: Request, res: Response) => {
  const schema = z.object({
    fullName: z.string().trim().min(2).max(120),
    mobile: z.string().trim().max(25),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Valid name is required.' });
    return;
  }
  db.prepare("UPDATE admins SET full_name = ?, mobile = ?, updated_at = datetime('now') WHERE id = 1").run(
    parsed.data.fullName,
    parsed.data.mobile
  );
  logAudit('admin', 1, 'ADMIN_PROFILE_UPDATED', 'admins', 1, 'Updated administrator profile.');
  res.json({ message: 'Administrator profile updated.' });
});

apiRouter.get('/admin/audit-logs', requireAdmin, (_req: Request, res: Response) => {
  const logs = db.prepare('SELECT * FROM audit_logs ORDER BY id DESC LIMIT 60').all();
  res.json({ logs });
});

// =========================================================================
// AI ADMINISTRATIVE ASSISTANT (Role-scoped, confirmation required for writes)
// =========================================================================

apiRouter.post('/ai/assistant', requireAuth, aiLimiter, async (req: Request, res: Response) => {
  const schema = z.object({
    message: z.string().trim().min(1).max(600),
    language: z.enum(['en', 'te', 'hi', 'ta', 'kn', 'ml', 'mr', 'bn']).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Please enter an administrative question or command.' });
    return;
  }
  const result = await runAdministrativeAssistant(req.user!, parsed.data.message, parsed.data.language || 'en');
  res.json(result);
});

const ALLOWED_AUDIO_MIMES = new Set([
  'audio/webm',
  'audio/mp4',
  'audio/mpeg',
  'audio/mp3',
  'audio/wav',
  'audio/ogg',
  'audio/aac',
]);

apiRouter.post('/ai/transcribe', aiLimiter, async (req: Request, res: Response) => {
  const schema = z.object({
    audioBase64: z.string().min(16).max(3_800_000),
    mimeType: z.string().trim().min(3).max(80),
    language: z.enum(['en', 'te', 'hi', 'ta', 'kn', 'ml', 'mr', 'bn']).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid voice recording payload.' });
    return;
  }
  const cleanMime = parsed.data.mimeType.split(';')[0].trim().toLowerCase();
  if (!ALLOWED_AUDIO_MIMES.has(cleanMime)) {
    res.status(400).json({ error: 'Unsupported audio format.' });
    return;
  }
  const result = await transcribeVoiceAudio(
    parsed.data.audioBase64,
    cleanMime,
    parsed.data.language || 'en'
  );
  if ('error' in result) {
    res.status(422).json({ error: result.error });
    return;
  }
  res.json({ transcript: result.transcript });
});

apiRouter.post('/ai/speak', aiLimiter, async (req: Request, res: Response) => {
  const schema = z.object({
    text: z.string().trim().min(1).max(600),
    language: z.enum(['en', 'te', 'hi', 'ta', 'kn', 'ml', 'mr', 'bn']).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid text for voice output.' });
    return;
  }
  const result = await synthesizeVoiceSpeech(parsed.data.text, parsed.data.language || 'en');
  if ('error' in result) {
    res.status(503).json({ error: result.error });
    return;
  }
  res.json(result);
});

apiRouter.post('/ai/confirm', requireAdmin, async (req: Request, res: Response) => {
  const schema = z.object({
    actionType: z.literal('confirm_appointment'),
    entityId: z.number().int().positive(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid confirmation request.' });
    return;
  }
  const appt = db
    .prepare(`
      SELECT a.*, p.email as patient_email, d.full_name as doctor_name
      FROM appointments a
      JOIN patients p ON p.id = a.patient_id
      JOIN doctors d ON d.id = a.doctor_id
      WHERE a.id = ?
    `)
    .get(parsed.data.entityId) as
    | { id: number; patient_id: number; appointment_date: string; appointment_time: string; patient_email: string; doctor_name: string }
    | undefined;

  if (!appt) {
    res.status(404).json({ error: 'Appointment not found.' });
    return;
  }

  db.prepare("UPDATE appointments SET status = 'Confirmed', updated_at = datetime('now') WHERE id = ?").run(appt.id);
  await dispatchNotification({
    recipientRole: 'patient',
    recipientId: appt.patient_id,
    recipientEmail: appt.patient_email,
    eventType: 'appointment_confirmed',
    subject: `Appointment #${appt.id} confirmed`,
    bodyPreview: `Your appointment with ${appt.doctor_name} on ${appt.appointment_date} at ${appt.appointment_time} is now Confirmed.`,
  });
  logAudit('admin', 1, 'AI_CONFIRMED_APPOINTMENT', 'appointments', appt.id, 'Confirmed via AI assistant.');
  res.json({ message: `Appointment #${appt.id} has been confirmed.` });
});

// =========================================================================
// DATABASE MAINTENANCE, HEALTH CHECK & SAFE BACKUP EXPORT (Admin Only)
// =========================================================================

const SAFE_BACKUP_TABLES = [
  'hospital_settings',
  'subscription_plans',
  'rooms',
  'doctors',
  'staff',
  'appointments',
  'queue_tokens',
  'admissions',
  'operations',
  'bills',
  'bill_items',
  'payments',
  'subscriptions',
  'feedback',
  'support_tickets',
  'notifications',
  'audit_logs',
] as const;

// =========================================================================
// STAFF MANAGEMENT CRUD (Admin Only)
// =========================================================================

apiRouter.get('/admin/staff', requireAdmin, (_req: Request, res: Response) => {
  const rows = db.prepare('SELECT * FROM staff ORDER BY id DESC').all();
  res.json({ staff: rows });
});

apiRouter.post('/admin/staff', requireAdmin, (req: Request, res: Response) => {
  const schema = z.object({
    fullName: z.string().trim().min(2).max(120),
    role: z.string().trim().min(2).max(80),
    department: z.string().trim().min(1).max(80).optional(),
    shift: z.enum(['Morning', 'Evening', 'Night', 'Rotating']).optional(),
    phone: z.string().trim().max(30).optional(),
    email: z.string().trim().max(160).optional(),
    status: z.enum(['Active', 'On Leave', 'Inactive']).optional(),
    joinedDate: z.string().trim().max(20).optional(),
    notes: z.string().trim().max(400).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Please provide valid staff name and role.' });
    return;
  }
  const d = parsed.data;
  const result = db
    .prepare(`
      INSERT INTO staff (full_name, role, department, shift, phone, email, status, joined_date, notes)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `)
    .run(
      d.fullName, d.role, d.department || 'General', d.shift || 'Morning', d.phone || '',
      d.email || '', d.status || 'Active', d.joinedDate || new Date().toISOString().slice(0, 10), d.notes || ''
    );
  const id = Number(result.lastInsertRowid);
  logAudit('admin', 1, 'STAFF_ADDED', 'staff', id, `${d.fullName} (${d.role})`);
  res.status(201).json({ id, message: `Staff member ${d.fullName} added.` });
});

apiRouter.patch('/admin/staff/:id', requireAdmin, (req: Request, res: Response) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM staff WHERE id = ?').get(id) as Record<string, string> | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Staff record not found.' });
    return;
  }
  const schema = z.object({
    fullName: z.string().trim().min(2).max(120).optional(),
    role: z.string().trim().min(2).max(80).optional(),
    department: z.string().trim().min(1).max(80).optional(),
    shift: z.enum(['Morning', 'Evening', 'Night', 'Rotating']).optional(),
    phone: z.string().trim().max(30).optional(),
    email: z.string().trim().max(160).optional(),
    status: z.enum(['Active', 'On Leave', 'Inactive']).optional(),
    notes: z.string().trim().max(400).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid staff update payload.' });
    return;
  }
  const d = parsed.data;
  db.prepare(`
    UPDATE staff
    SET full_name = ?, role = ?, department = ?, shift = ?, phone = ?, email = ?, status = ?, notes = ?, updated_at = datetime('now')
    WHERE id = ?
  `).run(
    d.fullName || existing.full_name,
    d.role || existing.role,
    d.department || existing.department,
    d.shift || existing.shift,
    d.phone !== undefined ? d.phone : existing.phone,
    d.email !== undefined ? d.email : existing.email,
    d.status || existing.status,
    d.notes !== undefined ? d.notes : existing.notes,
    id
  );
  logAudit('admin', 1, 'STAFF_UPDATED', 'staff', id, `${d.fullName || existing.full_name} → ${d.status || existing.status}`);
  res.json({ message: 'Staff record updated.' });
});

apiRouter.delete('/admin/staff/:id', requireAdmin, (req: Request, res: Response) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT full_name FROM staff WHERE id = ?').get(id) as { full_name: string } | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Staff record not found.' });
    return;
  }
  db.prepare('DELETE FROM staff WHERE id = ?').run(id);
  logAudit('admin', 1, 'STAFF_REMOVED', 'staff', id, existing.full_name);
  res.json({ message: `Removed staff member ${existing.full_name}.` });
});

// =========================================================================
// QUEUE MANAGEMENT (Admin CRUD + Patient View)
// =========================================================================

apiRouter.get('/admin/queue', requireAdmin, (req: Request, res: Response) => {
  const queueDate = typeof req.query.date === 'string' && isValidIsoDate(req.query.date)
    ? req.query.date
    : new Date().toISOString().slice(0, 10);
  const rows = db
    .prepare(`
      SELECT q.*, p.full_name as patient_name, d.full_name as doctor_name
      FROM queue_tokens q
      LEFT JOIN patients p ON p.id = q.patient_id
      LEFT JOIN doctors d ON d.id = q.doctor_id
      WHERE q.queue_date = ?
      ORDER BY
        CASE q.status WHEN 'In Consultation' THEN 0 WHEN 'Called' THEN 1 WHEN 'Waiting' THEN 2 WHEN 'Completed' THEN 3 ELSE 4 END,
        CASE q.priority WHEN 'Urgent' THEN 0 WHEN 'Senior Citizen' THEN 1 ELSE 2 END,
        q.id ASC
    `)
    .all(queueDate);
  res.json({ queueDate, tokens: rows });
});

apiRouter.post('/admin/queue', requireAdmin, (req: Request, res: Response) => {
  const schema = z.object({
    visitorName: z.string().trim().min(2).max(120),
    patientId: z.number().int().positive().optional().nullable(),
    doctorId: z.number().int().positive().optional().nullable(),
    department: z.string().trim().min(1).max(80).optional(),
    priority: z.enum(['Normal', 'Senior Citizen', 'Urgent']).optional(),
    queueDate: z.string().trim().optional(),
    notes: z.string().trim().max(300).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Visitor/patient name is required to issue a queue token.' });
    return;
  }
  const d = parsed.data;
  const qDate = d.queueDate && isValidIsoDate(d.queueDate) ? d.queueDate : new Date().toISOString().slice(0, 10);
  const seqRow = db.prepare('SELECT COUNT(*) as c FROM queue_tokens WHERE queue_date = ?').get(qDate) as { c: number };
  const tokenNumber = `Q-${String(Number(seqRow.c) + 1).padStart(3, '0')}`;
  const result = db
    .prepare(`
      INSERT INTO queue_tokens (token_number, queue_date, patient_id, visitor_name, doctor_id, department, priority, status, notes)
      VALUES (?, ?, ?, ?, ?, ?, ?, 'Waiting', ?)
    `)
    .run(
      tokenNumber, qDate, d.patientId || null, d.visitorName, d.doctorId || null,
      d.department || 'General Medicine', d.priority || 'Normal', d.notes || ''
    );
  const id = Number(result.lastInsertRowid);
  logAudit('admin', 1, 'QUEUE_TOKEN_ISSUED', 'queue_tokens', id, `${tokenNumber} · ${d.visitorName} (${d.priority || 'Normal'})`);
  res.status(201).json({ id, tokenNumber, message: `Issued queue token ${tokenNumber} for ${d.visitorName}.` });
});

apiRouter.post('/admin/queue/call-next', requireAdmin, (req: Request, res: Response) => {
  const qDate = typeof req.body?.queueDate === 'string' && isValidIsoDate(req.body.queueDate)
    ? req.body.queueDate
    : new Date().toISOString().slice(0, 10);
  const next = db
    .prepare(`
      SELECT id, token_number, visitor_name
      FROM queue_tokens
      WHERE queue_date = ? AND status = 'Waiting'
      ORDER BY CASE priority WHEN 'Urgent' THEN 0 WHEN 'Senior Citizen' THEN 1 ELSE 2 END, id ASC
      LIMIT 1
    `)
    .get(qDate) as { id: number; token_number: string; visitor_name: string } | undefined;
  if (!next) {
    res.status(404).json({ error: 'No patients currently waiting in queue.' });
    return;
  }
  db.prepare("UPDATE queue_tokens SET status = 'Called', called_at = datetime('now') WHERE id = ?").run(next.id);
  logAudit('admin', 1, 'QUEUE_CALLED_NEXT', 'queue_tokens', next.id, `Called ${next.token_number} · ${next.visitor_name}`);
  res.json({ id: next.id, tokenNumber: next.token_number, message: `Now calling ${next.token_number} (${next.visitor_name}).` });
});

apiRouter.patch('/admin/queue/:id', requireAdmin, (req: Request, res: Response) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT token_number FROM queue_tokens WHERE id = ?').get(id) as { token_number: string } | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Queue token not found.' });
    return;
  }
  const schema = z.object({
    status: z.enum(['Waiting', 'Called', 'In Consultation', 'Completed', 'Skipped']),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid queue status.' });
    return;
  }
  const nextStatus = parsed.data.status;
  db.prepare(`
    UPDATE queue_tokens
    SET status = ?,
        called_at = CASE WHEN ? IN ('Called', 'In Consultation') AND called_at IS NULL THEN datetime('now') ELSE called_at END,
        completed_at = CASE WHEN ? IN ('Completed', 'Skipped') THEN datetime('now') ELSE completed_at END
    WHERE id = ?
  `).run(nextStatus, nextStatus, nextStatus, id);
  logAudit('admin', 1, 'QUEUE_UPDATED', 'queue_tokens', id, `${existing.token_number} → ${nextStatus}`);
  res.json({ message: `Token ${existing.token_number} updated to ${nextStatus}.` });
});

apiRouter.delete('/admin/queue/:id', requireAdmin, (req: Request, res: Response) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT token_number FROM queue_tokens WHERE id = ?').get(id) as { token_number: string } | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Queue token not found.' });
    return;
  }
  db.prepare('DELETE FROM queue_tokens WHERE id = ?').run(id);
  res.json({ message: `Removed token ${existing.token_number}.` });
});

apiRouter.get('/patient/queue', requirePatient, (req: Request, res: Response) => {
  const today = new Date().toISOString().slice(0, 10);
  const myTokens = db
    .prepare(`
      SELECT q.*, d.full_name as doctor_name
      FROM queue_tokens q
      LEFT JOIN doctors d ON d.id = q.doctor_id
      WHERE q.patient_id = ? AND q.queue_date = ?
      ORDER BY q.id DESC
    `)
    .all(req.user!.id, today);
  const waitingCount = Number(
    (db.prepare("SELECT COUNT(*) as c FROM queue_tokens WHERE queue_date = ? AND status = 'Waiting'").get(today) as { c: number }).c || 0
  );
  const nowServing = db
    .prepare("SELECT token_number, department FROM queue_tokens WHERE queue_date = ? AND status IN ('In Consultation', 'Called') ORDER BY id DESC LIMIT 3")
    .all(today);
  res.json({ queueDate: today, waitingCount, nowServing, myTokens });
});

// =========================================================================
// FEEDBACK & REVIEWS (Public published list + Patient submit + Admin reply)
// =========================================================================

apiRouter.get('/public/feedback', (_req: Request, res: Response) => {
  const reviews = db
    .prepare(`
      SELECT f.id, f.reviewer_name, f.category, f.rating, f.comment, f.admin_reply, f.created_at,
             d.full_name as doctor_name
      FROM feedback f
      LEFT JOIN doctors d ON d.id = f.doctor_id
      WHERE f.status = 'Published'
      ORDER BY f.id DESC
      LIMIT 30
    `)
    .all();
  const stats = db
    .prepare("SELECT COUNT(*) as total, COALESCE(ROUND(AVG(rating), 1), 0) as avgRating FROM feedback WHERE status = 'Published'")
    .get();
  res.json({ reviews, stats });
});

apiRouter.get('/patient/feedback', requirePatient, (req: Request, res: Response) => {
  const rows = db
    .prepare(`
      SELECT f.*, d.full_name as doctor_name
      FROM feedback f
      LEFT JOIN doctors d ON d.id = f.doctor_id
      WHERE f.patient_id = ?
      ORDER BY f.id DESC
    `)
    .all(req.user!.id);
  res.json({ feedback: rows });
});

apiRouter.post('/patient/feedback', requirePatient, (req: Request, res: Response) => {
  const schema = z.object({
    category: z.enum(['Doctor Consultation', 'Staff & Nursing', 'Rooms & Cleanliness', 'Billing & Desk', 'Overall']).optional(),
    rating: z.number().int().min(1).max(5),
    comment: z.string().trim().min(3).max(800),
    doctorId: z.number().int().positive().optional().nullable(),
    anonymous: z.boolean().optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Please select a star rating (1–5) and write a brief comment.' });
    return;
  }
  const d = parsed.data;
  const reviewerName = d.anonymous ? 'Anonymous Patient' : req.user!.fullName;
  const result = db
    .prepare(`
      INSERT INTO feedback (patient_id, reviewer_name, doctor_id, category, rating, comment, status)
      VALUES (?, ?, ?, ?, ?, ?, 'Published')
    `)
    .run(req.user!.id, reviewerName, d.doctorId || null, d.category || 'Overall', d.rating, d.comment);
  const id = Number(result.lastInsertRowid);
  logAudit('patient', req.user!.id, 'FEEDBACK_SUBMITTED', 'feedback', id, `${d.rating}★ · ${d.category || 'Overall'}`);
  res.status(201).json({ id, message: 'Thank you! Your feedback has been submitted.' });
});

apiRouter.get('/admin/feedback', requireAdmin, (_req: Request, res: Response) => {
  const rows = db
    .prepare(`
      SELECT f.*, d.full_name as doctor_name
      FROM feedback f
      LEFT JOIN doctors d ON d.id = f.doctor_id
      ORDER BY f.id DESC
    `)
    .all();
  res.json({ feedback: rows });
});

apiRouter.patch('/admin/feedback/:id', requireAdmin, (req: Request, res: Response) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT id FROM feedback WHERE id = ?').get(id);
  if (!existing) {
    res.status(404).json({ error: 'Feedback entry not found.' });
    return;
  }
  const schema = z.object({
    status: z.enum(['Published', 'Hidden']).optional(),
    adminReply: z.string().trim().max(600).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid feedback update.' });
    return;
  }
  const cur = db.prepare('SELECT status, admin_reply FROM feedback WHERE id = ?').get(id) as { status: string; admin_reply: string };
  db.prepare("UPDATE feedback SET status = ?, admin_reply = ?, updated_at = datetime('now') WHERE id = ?").run(
    parsed.data.status || cur.status,
    parsed.data.adminReply !== undefined ? parsed.data.adminReply : cur.admin_reply,
    id
  );
  res.json({ message: 'Feedback updated.' });
});

apiRouter.delete('/admin/feedback/:id', requireAdmin, (req: Request, res: Response) => {
  const id = Number(req.params.id);
  db.prepare('DELETE FROM feedback WHERE id = ?').run(id);
  res.json({ message: 'Feedback removed.' });
});

// =========================================================================
// HELPDESK & SUPPORT TICKETS (Public/Patient create + Admin manage)
// =========================================================================

apiRouter.post('/public/tickets', authLimiter, (req: Request, res: Response) => {
  const schema = z.object({
    contactName: z.string().trim().min(2).max(120),
    contactEmail: z.string().trim().email().max(160),
    subject: z.string().trim().min(3).max(160),
    category: z.enum(['Appointment', 'Billing', 'Room & Admission', 'Technical', 'Emergency Desk', 'General']).optional(),
    priority: z.enum(['Low', 'Medium', 'High', 'Urgent']).optional(),
    description: z.string().trim().min(5).max(1200),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Please complete your name, email, subject, and message.' });
    return;
  }
  const d = parsed.data;
  const result = db
    .prepare(`
      INSERT INTO support_tickets (patient_id, contact_name, contact_email, subject, category, priority, description, status)
      VALUES (NULL, ?, ?, ?, ?, ?, ?, 'Open')
    `)
    .run(d.contactName, d.contactEmail, d.subject, d.category || 'General', d.priority || 'Medium', d.description);
  const id = Number(result.lastInsertRowid);
  res.status(201).json({ id, message: `Support ticket #${id} submitted. Our helpdesk will respond shortly.` });
});

apiRouter.get('/patient/tickets', requirePatient, (req: Request, res: Response) => {
  const rows = db
    .prepare('SELECT * FROM support_tickets WHERE patient_id = ? ORDER BY id DESC')
    .all(req.user!.id);
  res.json({ tickets: rows });
});

apiRouter.post('/patient/tickets', requirePatient, (req: Request, res: Response) => {
  const schema = z.object({
    subject: z.string().trim().min(3).max(160),
    category: z.enum(['Appointment', 'Billing', 'Room & Admission', 'Technical', 'Emergency Desk', 'General']).optional(),
    priority: z.enum(['Low', 'Medium', 'High', 'Urgent']).optional(),
    description: z.string().trim().min(5).max(1200),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Please enter a subject and description for your support ticket.' });
    return;
  }
  const d = parsed.data;
  const result = db
    .prepare(`
      INSERT INTO support_tickets (patient_id, contact_name, contact_email, subject, category, priority, description, status)
      VALUES (?, ?, ?, ?, ?, ?, ?, 'Open')
    `)
    .run(
      req.user!.id, req.user!.fullName, req.user!.email, d.subject,
      d.category || 'General', d.priority || 'Medium', d.description
    );
  const id = Number(result.lastInsertRowid);
  logAudit('patient', req.user!.id, 'TICKET_CREATED', 'support_tickets', id, d.subject);
  res.status(201).json({ id, message: `Support ticket #${id} created.` });
});

apiRouter.get('/admin/tickets', requireAdmin, (_req: Request, res: Response) => {
  const rows = db
    .prepare(`
      SELECT * FROM support_tickets
      ORDER BY CASE status WHEN 'Open' THEN 0 WHEN 'In Progress' THEN 1 WHEN 'Resolved' THEN 2 ELSE 3 END,
               CASE priority WHEN 'Urgent' THEN 0 WHEN 'High' THEN 1 WHEN 'Medium' THEN 2 ELSE 3 END,
               id DESC
    `)
    .all();
  res.json({ tickets: rows });
});

apiRouter.patch('/admin/tickets/:id', requireAdmin, (req: Request, res: Response) => {
  const id = Number(req.params.id);
  const cur = db.prepare('SELECT status, admin_response, subject FROM support_tickets WHERE id = ?').get(id) as
    | { status: string; admin_response: string; subject: string }
    | undefined;
  if (!cur) {
    res.status(404).json({ error: 'Support ticket not found.' });
    return;
  }
  const schema = z.object({
    status: z.enum(['Open', 'In Progress', 'Resolved', 'Closed']).optional(),
    adminResponse: z.string().trim().max(1200).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid ticket update payload.' });
    return;
  }
  const nextStatus = parsed.data.status || cur.status;
  const nextReply = parsed.data.adminResponse !== undefined ? parsed.data.adminResponse : cur.admin_response;
  db.prepare("UPDATE support_tickets SET status = ?, admin_response = ?, updated_at = datetime('now') WHERE id = ?").run(
    nextStatus, nextReply, id
  );
  logAudit('admin', 1, 'TICKET_UPDATED', 'support_tickets', id, `${cur.subject} → ${nextStatus}`);
  res.json({ message: `Ticket #${id} updated (${nextStatus}).` });
});

apiRouter.delete('/admin/tickets/:id', requireAdmin, (req: Request, res: Response) => {
  const id = Number(req.params.id);
  db.prepare('DELETE FROM support_tickets WHERE id = ?').run(id);
  res.json({ message: `Ticket #${id} deleted.` });
});

apiRouter.get('/admin/database/health', requireAdmin, (_req: Request, res: Response) => {
  const integrityRow = db.prepare('PRAGMA integrity_check').get() as { integrity_check?: string } | undefined;
  const fkRows = db.prepare('PRAGMA foreign_key_check').all();
  const journalRow = db.prepare('PRAGMA journal_mode').get() as { journal_mode?: string } | undefined;
  const schemaRow = db.prepare('SELECT COALESCE(MAX(version), 0) as v FROM schema_migrations').get() as { v: number };

  let dbSizeBytes = 0;
  try {
    dbSizeBytes = fs.statSync(RESOLVED_DB_PATH).size;
  } catch {
    dbSizeBytes = 0;
  }

  const expiredSessions = Number(
    (db.prepare("SELECT COUNT(*) as n FROM sessions WHERE expires_at <= datetime('now')").get() as { n: number }).n || 0
  );
  const expiredTokens = Number(
    (
      db
        .prepare("SELECT COUNT(*) as n FROM verification_tokens WHERE used_at IS NOT NULL OR expires_at <= datetime('now')")
        .get() as { n: number }
    ).n || 0
  );

  const countTable = (name: string) =>
    Number((db.prepare(`SELECT COUNT(*) as n FROM ${name}`).get() as { n: number }).n || 0);

  const tableCounts: Record<string, number> = {
    patients: countTable('patients'),
    doctors: countTable('doctors'),
    staff: countTable('staff'),
    appointments: countTable('appointments'),
    queue_tokens: countTable('queue_tokens'),
    operations: countTable('operations'),
    rooms: countTable('rooms'),
    admissions: countTable('admissions'),
    bills: countTable('bills'),
    payments: countTable('payments'),
    subscriptions: countTable('subscriptions'),
    feedback: countTable('feedback'),
    support_tickets: countTable('support_tickets'),
    notifications: countTable('notifications'),
    audit_logs: countTable('audit_logs'),
  };

  res.json({
    integrityCheck: integrityRow?.integrity_check || 'unknown',
    foreignKeyViolations: fkRows.length,
    schemaVersion: Number(schemaRow.v || 0),
    journalMode: String(journalRow?.journal_mode || 'unknown'),
    dbSizeBytes,
    expiredSessions,
    expiredTokens,
    tableCounts,
  });
});

apiRouter.post('/admin/database/cleanup', requireAdmin, (_req: Request, res: Response) => {
  const sDel = db.prepare("DELETE FROM sessions WHERE expires_at <= datetime('now')").run();
  const tDel = db
    .prepare("DELETE FROM verification_tokens WHERE used_at IS NOT NULL OR expires_at <= datetime('now')")
    .run();
  db.exec('PRAGMA optimize;');

  const removedSessions = Number(sDel.changes || 0);
  const removedTokens = Number(tDel.changes || 0);
  logAudit(
    'admin',
    1,
    'DATABASE_CLEANUP',
    'database',
    null,
    `Removed ${removedSessions} expired sessions and ${removedTokens} expired/used tokens.`
  );
  res.json({
    removedSessions,
    removedTokens,
    message: `Database cleanup complete (${removedSessions} expired sessions and ${removedTokens} expired tokens removed).`,
  });
});

apiRouter.get('/admin/database/export', requireAdmin, (_req: Request, res: Response) => {
  try {
    // Checkpoint WAL safely before exporting snapshot
    try {
      db.exec('PRAGMA wal_checkpoint(PASSIVE);');
    } catch {
      // non-fatal
    }

    // Strictly exclude password hashes, active sessions, and verification tokens
    const safePatients = db
      .prepare(
        'SELECT id, full_name, email, mobile, date_of_birth, gender, address, email_verified, is_active, approval_status, assigned_doctor_id, details_verified, last_verified_at, created_at, updated_at FROM patients ORDER BY id ASC'
      )
      .all();

    const tables: Record<string, unknown[]> = { patients: safePatients };
    for (const name of [...SAFE_BACKUP_TABLES, 'uploaded_reports']) {
      try {
        tables[name] = db.prepare(`SELECT * FROM ${name}`).all();
      } catch {
        tables[name] = [];
      }
    }

    const schemaRow = db.prepare('SELECT COALESCE(MAX(version), 0) as v FROM schema_migrations').get() as { v: number };
    const payload = JSON.stringify(
      {
        exportedAt: new Date().toISOString(),
        schemaVersion: Number(schemaRow.v || 0),
        hospital: 'ROYALS Hospital',
        tables,
      },
      null,
      2
    );

    logAudit('admin', 1, 'DATABASE_BACKUP_EXPORTED', 'database', null, `Exported structured JSON backup (${payload.length} bytes).`);
    const stamp = new Date().toISOString().slice(0, 10);
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Content-Disposition', `attachment; filename="royals-hospital-backup-${stamp}.json"`);
    res.status(200).send(payload);
  } catch (err) {
    console.error('[backup-export]', err);
    res.status(500).json({
      error: err instanceof Error ? `Backup export failed: ${err.message}` : 'Backup export failed on server.',
    });
  }
});

