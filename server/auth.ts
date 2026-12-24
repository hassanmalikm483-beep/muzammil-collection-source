import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { db } from './db.ts';

const SESSION_SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');

export interface EmployeePermissions {
  canViewProfit: boolean;
  canManageStock: boolean;
  canDeleteProduct: boolean;
  canManageDiscounts: boolean;
  canManagePurchases: boolean;
  canProcessReturns: boolean;
  canManageExpenses: boolean;
  canViewReports: boolean;
  canManageCustomers: boolean;
}

export const DEFAULT_EMPLOYEE_PERMISSIONS: EmployeePermissions = {
  canViewProfit: false,
  canManageStock: false,
  canDeleteProduct: false,
  canManageDiscounts: false,
  canManagePurchases: false,
  canProcessReturns: false,
  canManageExpenses: false,
  canViewReports: false,
  canManageCustomers: false,
};

export const ADMIN_PERMISSIONS: EmployeePermissions = {
  canViewProfit: true,
  canManageStock: true,
  canDeleteProduct: true,
  canManageDiscounts: true,
  canManagePurchases: true,
  canProcessReturns: true,
  canManageExpenses: true,
  canViewReports: true,
  canManageCustomers: true,
};

export interface AuthUser {
  id: string;
  name: string;
  username: string;
  email: string;
  emailVerified: boolean;
  role: 'admin' | 'employee';
  isActive: boolean;
  maxDiscountPct: number;
  maxDiscountFixed: number;
  permissions: EmployeePermissions;
}

export interface AuthenticatedRequest extends Request {
  user?: AuthUser;
}

export function validatePasswordStrength(password: string): string | null {
  if (typeof password !== 'string' || password.length < 8) {
    return 'Password must be at least 8 characters long.';
  }
  if (!/[a-z]/.test(password)) {
    return 'Password must include at least one lowercase letter.';
  }
  if (!/[A-Z]/.test(password)) {
    return 'Password must include at least one uppercase letter.';
  }
  if (!/[0-9]/.test(password)) {
    return 'Password must include at least one number.';
  }
  return null;
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, hashHex] = parts;
  const expected = Buffer.from(hashHex, 'hex');
  const actual = crypto.scryptSync(password, salt, 64);
  if (expected.length !== actual.length) return false;
  return crypto.timingSafeEqual(expected, actual);
}

interface TokenPayload {
  uid: string;
  role: 'admin' | 'employee';
  exp: number;
}

export function signAuthToken(userId: string, role: 'admin' | 'employee', rememberMe = false): string {
  const ttlMs = rememberMe ? 1000 * 60 * 60 * 24 * 30 : 1000 * 60 * 60 * 12;
  const payload: TokenPayload = {
    uid: userId,
    role,
    exp: Date.now() + ttlMs,
  };
  const encoded = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

export function verifyAuthToken(token: string): TokenPayload | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  const expectedSig = crypto.createHmac('sha256', SESSION_SECRET).update(encoded).digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expectedBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
    return null;
  }
  try {
    const payload = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as TokenPayload;
    if (!payload.uid || !payload.exp || Date.now() > payload.exp) return null;
    return payload;
  } catch {
    return null;
  }
}

export const SESSION_COOKIE_NAME = 'mc_session';

export function parseCookie(cookieHeader: string | undefined, name: string): string | null {
  if (!cookieHeader) return null;
  const pairs = cookieHeader.split(';');
  for (const pair of pairs) {
    const idx = pair.indexOf('=');
    if (idx === -1) continue;
    const key = pair.slice(0, idx).trim();
    if (key === name) {
      try {
        return decodeURIComponent(pair.slice(idx + 1).trim());
      } catch {
        return null;
      }
    }
  }
  return null;
}

function isRequestHttps(req: Request): boolean {
  const proto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim().toLowerCase();
  return req.secure || proto === 'https';
}

export function setSessionCookie(req: Request, res: Response, token: string, rememberMe = false): void {
  const secure = isRequestHttps(req);
  const maxAge = rememberMe ? 60 * 60 * 24 * 30 : 60 * 60 * 12;
  const attrs = secure
    ? `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}; Path=/; Max-Age=${maxAge}; HttpOnly; Secure; SameSite=None; Partitioned`
    : `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}; Path=/; Max-Age=${maxAge}; HttpOnly; SameSite=Lax`;
  res.setHeader('Set-Cookie', attrs);
}

export function clearSessionCookie(req: Request, res: Response): void {
  const secure = isRequestHttps(req);
  const attrs = secure
    ? `${SESSION_COOKIE_NAME}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=None; Partitioned`
    : `${SESSION_COOKIE_NAME}=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax`;
  res.setHeader('Set-Cookie', attrs);
}

export function parseUserRow(row: Record<string, unknown>): AuthUser {
  let perms: EmployeePermissions =
    row.role === 'admin' ? { ...ADMIN_PERMISSIONS } : { ...DEFAULT_EMPLOYEE_PERMISSIONS };
  if (row.role !== 'admin' && typeof row.permissions_json === 'string') {
    try {
      const parsed = JSON.parse(row.permissions_json) as Partial<EmployeePermissions>;
      perms = { ...DEFAULT_EMPLOYEE_PERMISSIONS, ...parsed };
    } catch {
      perms = { ...DEFAULT_EMPLOYEE_PERMISSIONS };
    }
  }
  return {
    id: String(row.id),
    name: String(row.name),
    username: String(row.username),
    email: String(row.email || ''),
    emailVerified: row.email_verified === undefined ? true : Number(row.email_verified) === 1,
    role: row.role === 'admin' ? 'admin' : 'employee',
    isActive: Number(row.is_active) === 1,
    maxDiscountPct: row.role === 'admin' ? 100 : Number(row.max_discount_pct ?? 10),
    maxDiscountFixed: row.role === 'admin' ? 99999999 : Number(row.max_discount_fixed ?? 1000),
    permissions: perms,
  };
}

function passesCookieCsrfCheck(req: Request): boolean {
  if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') {
    return true;
  }
  if (req.headers['x-requested-with'] === 'XMLHttpRequest') {
    return true;
  }
  const origin = req.headers.origin;
  const host = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim();
  if (origin && host) {
    try {
      return new URL(origin).host === host;
    } catch {
      return false;
    }
  }
  return false;
}

export function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  const authHeader = req.headers.authorization;
  let token = '';
  let usedCookie = false;

  if (authHeader && authHeader.startsWith('Bearer ')) {
    token = authHeader.slice(7).trim();
  } else {
    const cookieTok = parseCookie(req.headers.cookie, SESSION_COOKIE_NAME);
    if (cookieTok) {
      token = cookieTok;
      usedCookie = true;
    }
  }

  if (!token) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }

  if (usedCookie && !passesCookieCsrfCheck(req)) {
    res.status(403).json({ error: 'Invalid request origin.' });
    return;
  }

  const payload = verifyAuthToken(token);
  if (!payload) {
    res.status(401).json({ error: 'Invalid or expired session. Please log in again.' });
    return;
  }

  const row = db.prepare('SELECT * FROM users WHERE id = ?').get(payload.uid) as Record<string, unknown> | undefined;
  if (!row || Number(row.is_active) !== 1) {
    res.status(401).json({ error: 'Account inactive or not found.' });
    return;
  }

  req.user = parseUserRow(row);
  next();
}

export function requireAdmin(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  if (!req.user || req.user.role !== 'admin') {
    res.status(403).json({ error: 'Admin permission required for this operation.' });
    return;
  }
  next();
}

export function requirePermission(perm: keyof EmployeePermissions) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction): void => {
    if (!req.user) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    if (req.user.role === 'admin' || req.user.permissions[perm]) {
      next();
      return;
    }
    res.status(403).json({ error: 'Insufficient permission for this action.' });
  };
}
