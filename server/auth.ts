import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { db } from './db.ts';

export const SESSION_COOKIE_NAME = 'hc_session';
const SESSION_TTL_HOURS = 24;

export interface AuthenticatedUser {
  id: number;
  role: 'admin' | 'patient';
  email: string;
  fullName: string;
  emailVerified: boolean;
  approvalStatus?: 'Pending' | 'Confirmed';
  assignedDoctorId?: number | null;
  detailsVerified?: boolean;
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthenticatedUser;
      sessionTokenHash?: string;
      authViaCookie?: boolean;
    }
  }
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  if (!salt || !keyHex) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const stored = Buffer.from(keyHex, 'hex');
  if (derived.length !== stored.length) return false;
  return crypto.timingSafeEqual(derived, stored);
}

export function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export function createOpaqueToken(): string {
  return crypto.randomBytes(32).toString('base64url');
}

export function createSession(role: 'admin' | 'patient', userId: number): {
  token: string;
  expiresAt: string;
} {
  const token = createOpaqueToken();
  const tokenHash = hashToken(token);
  const expiresAt = new Date(Date.now() + SESSION_TTL_HOURS * 3600 * 1000).toISOString();

  db.prepare(
    'INSERT INTO sessions (token_hash, role, user_id, expires_at) VALUES (?, ?, ?, ?)'
  ).run(tokenHash, role, userId, expiresAt);

  return { token, expiresAt };
}

export function revokeSession(tokenHash: string): void {
  db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(tokenHash);
}

export function setSessionCookie(res: Response, token: string): void {
  res.cookie(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    secure: true,
    sameSite: 'none',
    partitioned: true,
    maxAge: SESSION_TTL_HOURS * 3600 * 1000,
    path: '/',
  });
}

export function clearSessionCookie(res: Response): void {
  res.clearCookie(SESSION_COOKIE_NAME, {
    httpOnly: true,
    secure: true,
    sameSite: 'none',
    partitioned: true,
    path: '/',
  });
}

function getBearerOrCookieToken(req: Request): { token: string | null; viaCookie: boolean } {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const token = authHeader.slice(7).trim();
    if (token) return { token, viaCookie: false };
  }
  const cookieToken = (req.cookies as Record<string, string | undefined> | undefined)?.[
    SESSION_COOKIE_NAME
  ];
  if (cookieToken) {
    return { token: cookieToken, viaCookie: true };
  }
  return { token: null, viaCookie: false };
}

function passesCsrfCheck(req: Request): boolean {
  const method = req.method.toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') return true;
  if (req.headers['x-requested-with'] === 'XMLHttpRequest') return true;
  const origin = req.headers.origin;
  const forwardedHost = req.headers['x-forwarded-host'] || req.headers.host;
  if (origin && forwardedHost) {
    try {
      const originHost = new URL(origin).host;
      const expectedHost = String(forwardedHost).split(',')[0].trim();
      if (originHost === expectedHost) return true;
    } catch {
      return false;
    }
  }
  return false;
}

export function resolveUserFromRequest(req: Request): AuthenticatedUser | null {
  const { token, viaCookie } = getBearerOrCookieToken(req);
  if (!token) return null;

  const tokenHash = hashToken(token);
  const session = db
    .prepare(
      'SELECT role, user_id, expires_at FROM sessions WHERE token_hash = ?'
    )
    .get(tokenHash) as { role: 'admin' | 'patient'; user_id: number; expires_at: string } | undefined;

  if (!session) return null;
  if (new Date(session.expires_at).getTime() <= Date.now()) {
    db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(tokenHash);
    return null;
  }

  req.sessionTokenHash = tokenHash;
  req.authViaCookie = viaCookie;

  if (session.role === 'admin') {
    const admin = db
      .prepare('SELECT id, email, full_name FROM admins WHERE id = ?')
      .get(session.user_id) as { id: number; email: string; full_name: string } | undefined;
    if (!admin) return null;
    return {
      id: admin.id,
      role: 'admin',
      email: admin.email,
      fullName: admin.full_name,
      emailVerified: true,
    };
  }

  const patient = db
    .prepare(
      'SELECT id, email, full_name, email_verified, is_active, approval_status, assigned_doctor_id, details_verified FROM patients WHERE id = ?'
    )
    .get(session.user_id) as
    | {
        id: number;
        email: string;
        full_name: string;
        email_verified: number;
        is_active: number;
        approval_status?: string;
        assigned_doctor_id?: number | null;
        details_verified?: number;
      }
    | undefined;

  if (!patient || patient.is_active !== 1) return null;
  return {
    id: patient.id,
    role: 'patient',
    email: patient.email,
    fullName: patient.full_name,
    emailVerified: patient.email_verified === 1,
    approvalStatus: patient.approval_status === 'Confirmed' ? 'Confirmed' : 'Pending',
    assignedDoctorId: patient.assigned_doctor_id || null,
    detailsVerified: patient.details_verified === 1,
  };
}

export function requireAuth(req: Request, res: Response, next: NextFunction): void {
  const user = resolveUserFromRequest(req);
  if (!user) {
    res.status(401).json({ error: 'Authentication required. Please sign in.' });
    return;
  }
  if (req.authViaCookie && !passesCsrfCheck(req)) {
    res.status(403).json({ error: 'Cross-site request rejected.' });
    return;
  }
  req.user = user;
  next();
}

export function requireAdmin(req: Request, res: Response, next: NextFunction): void {
  requireAuth(req, res, () => {
    if (req.user?.role !== 'admin') {
      res.status(403).json({ error: 'Administrator access required.' });
      return;
    }
    next();
  });
}

export function requirePatient(req: Request, res: Response, next: NextFunction): void {
  requireAuth(req, res, () => {
    if (req.user?.role !== 'patient') {
      res.status(403).json({ error: 'Patient account required.' });
      return;
    }
    next();
  });
}

// Lightweight in-memory rate limiter for auth and sensitive endpoints
const rateBuckets = new Map<string, { count: number; resetAt: number }>();

export function createRateLimiter(windowMs: number, maxRequests: number) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const key = `${req.ip || 'unknown'}:${req.path}`;
    const now = Date.now();
    const bucket = rateBuckets.get(key);
    if (!bucket || bucket.resetAt <= now) {
      rateBuckets.set(key, { count: 1, resetAt: now + windowMs });
      next();
      return;
    }
    bucket.count += 1;
    if (bucket.count > maxRequests) {
      res.status(429).json({ error: 'Too many requests. Please wait a moment and try again.' });
      return;
    }
    next();
  };
}

/**
 * Checks whether the environment specifies an ADMIN_PASSWORD override or whether
 * the singleton admin row (id = 1) has already been claimed.
 */
export function getAdminProvisioningState(): {
  hasEnvAdmin: boolean;
  isClaimed: boolean;
  setupRequired: boolean;
} {
  const envEmail = process.env.ADMIN_EMAIL?.trim().toLowerCase() || '';
  const envPassword = process.env.ADMIN_PASSWORD || '';
  const hasEnvAdmin = Boolean(envEmail && envPassword);
  const existing = db.prepare('SELECT id FROM admins WHERE id = 1').get();
  const isClaimed = Boolean(existing);
  return {
    hasEnvAdmin,
    isClaimed,
    setupRequired: !hasEnvAdmin && !isClaimed,
  };
}
