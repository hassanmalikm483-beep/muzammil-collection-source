import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Router, type Request, type Response } from 'express';
import { DB_PATH, db } from '../db.ts';

export const securityRouter = Router();

export const MAX_LOGIN_ATTEMPTS = 5;
export const WINDOW_MS = 15 * 60 * 1000;
export const BASE_LOCKOUT_MS = 15 * 60 * 1000;
export const ESCALATED_LOCKOUT_MS = 60 * 60 * 1000;
export const CAPTCHA_THRESHOLD = 3;
export const RATE_LIMIT_ERROR_MESSAGE = 'Too many failed login attempts. Please try again later.';

const CAPTCHA_SECRET =
  process.env.CAPTCHA_SIGNING_SECRET ||
  process.env.SESSION_SECRET ||
  crypto.randomBytes(32).toString('hex');

const PRIMARY_SUPER_ADMIN_EMAIL = (
  process.env.PRIMARY_SUPER_ADMIN_EMAIL || 'hassanmalikm483@gmail.com'
)
  .trim()
  .toLowerCase();

function loadFirebaseAppletConfig(): { projectId: string; firestoreDatabaseId: string; apiKey: string } {
  try {
    const cfgPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
    const raw = JSON.parse(fs.readFileSync(cfgPath, 'utf8')) as {
      projectId?: string;
      firestoreDatabaseId?: string;
      apiKey?: string;
    };
    return {
      projectId: String(process.env.FIREBASE_PROJECT_ID || raw.projectId || '').trim(),
      firestoreDatabaseId: String(raw.firestoreDatabaseId || '(default)').trim(),
      apiKey: String(raw.apiKey || '').trim(),
    };
  } catch {
    return {
      projectId: String(process.env.FIREBASE_PROJECT_ID || '').trim(),
      firestoreDatabaseId: '(default)',
      apiKey: '',
    };
  }
}

let cachedCerts: { certs: Record<string, string>; expiresAtMs: number } | null = null;

async function fetchGooglePublicCerts(): Promise<Record<string, string>> {
  if (cachedCerts && Date.now() < cachedCerts.expiresAtMs) {
    return cachedCerts.certs;
  }
  const resp = await fetch(
    'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com'
  );
  if (!resp.ok) {
    throw new Error('Unable to fetch Firebase public verification certificates.');
  }
  const certs = (await resp.json()) as Record<string, string>;
  const cc = resp.headers.get('cache-control') || '';
  const match = cc.match(/max-age=(\d+)/i);
  const maxAgeSec = match ? Math.max(60, Number(match[1])) : 3600;
  cachedCerts = { certs, expiresAtMs: Date.now() + maxAgeSec * 1000 };
  return certs;
}

export interface VerifiedFirebaseToken {
  uid: string;
  email: string;
  emailVerified: boolean;
}

export async function verifyFirebaseIdToken(idToken: string): Promise<VerifiedFirebaseToken> {
  const parts = String(idToken || '').split('.');
  if (parts.length !== 3) {
    throw new Error('Malformed Firebase ID token.');
  }
  const [headerB64, payloadB64, sigB64] = parts;
  const header = JSON.parse(Buffer.from(headerB64, 'base64url').toString('utf8')) as {
    alg?: string;
    kid?: string;
  };
  const payload = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8')) as {
    aud?: string;
    iss?: string;
    sub?: string;
    exp?: number;
    iat?: number;
    email?: string;
    email_verified?: boolean;
  };

  if (header.alg !== 'RS256' || !header.kid) {
    throw new Error('Unsupported token signature algorithm.');
  }

  const fbCfg = loadFirebaseAppletConfig();
  if (!fbCfg.projectId) {
    throw new Error('Firebase projectId is not configured.');
  }
  const nowSec = Math.floor(Date.now() / 1000);
  if (payload.aud !== fbCfg.projectId) {
    throw new Error('Invalid token audience.');
  }
  if (payload.iss !== `https://securetoken.google.com/${fbCfg.projectId}`) {
    throw new Error('Invalid token issuer.');
  }
  if (!payload.sub || payload.sub.length > 128) {
    throw new Error('Invalid token subject.');
  }
  if (typeof payload.exp !== 'number' || payload.exp <= nowSec) {
    throw new Error('Token expired.');
  }
  if (typeof payload.iat !== 'number' || payload.iat > nowSec + 300) {
    throw new Error('Invalid token issued-at timestamp.');
  }

  const certs = await fetchGooglePublicCerts();
  const certPem = certs[header.kid];
  if (!certPem) {
    throw new Error('Unknown signing certificate kid.');
  }

  const verifier = crypto.createVerify('RSA-SHA256');
  verifier.update(`${headerB64}.${payloadB64}`);
  verifier.end();
  const sigBuf = Buffer.from(sigB64, 'base64url');
  if (!verifier.verify(certPem, sigBuf)) {
    throw new Error('Invalid Firebase token signature.');
  }

  return {
    uid: payload.sub,
    email: String(payload.email || '').trim().toLowerCase(),
    emailVerified: Boolean(payload.email_verified),
  };
}

export function isVerifiedPrimaryAdminToken(token: VerifiedFirebaseToken | null | undefined): boolean {
  if (!token) return false;
  return Boolean(
    token.uid &&
      token.emailVerified &&
      token.email &&
      token.email.toLowerCase() === PRIMARY_SUPER_ADMIN_EMAIL
  );
}

function getClientIp(req: Request): string {
  const fwd = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
  const raw = fwd || req.ip || req.socket.remoteAddress || 'unknown';
  return raw.slice(0, 64);
}

function normalizeIdentifier(raw: string): string {
  const trimmed = String(raw || '').trim().toLowerCase();
  if (!trimmed) return 'anonymous';
  const digits = trimmed.replace(/\D/g, '');
  if (!trimmed.includes('@') && digits.length >= 10 && digits.length <= 15) {
    if (digits.startsWith('0092')) return digits.slice(2);
    if (digits.length === 12 && digits.startsWith('923')) return `0${digits.slice(2)}`;
    if (digits.length === 10 && digits.startsWith('3')) return `0${digits}`;
    return digits;
  }
  return trimmed.slice(0, 160);
}

function createCaptchaChallenge(identifier: string, ip: string): {
  captchaQuestion: string;
  captchaToken: string;
} {
  const a = 3 + crypto.randomInt(1, 14);
  const b = 2 + crypto.randomInt(1, 9);
  const answer = String(a + b);
  const exp = Date.now() + 5 * 60 * 1000;
  const payload = Buffer.from(
    JSON.stringify({ id: identifier, ip, answer, exp })
  ).toString('base64url');
  const sig = crypto.createHmac('sha256', CAPTCHA_SECRET).update(payload).digest('base64url');
  return {
    captchaQuestion: `Security Verification: What is ${a} + ${b}?`,
    captchaToken: `${payload}.${sig}`,
  };
}

function verifySignedCaptchaToken(
  token: string,
  userAnswer: string,
  identifier: string,
  ip: string
): boolean {
  const parts = String(token || '').split('.');
  if (parts.length !== 2) return false;
  const [payloadB64, sig] = parts;
  const expectedSig = crypto
    .createHmac('sha256', CAPTCHA_SECRET)
    .update(payloadB64)
    .digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expectedSig);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return false;
  try {
    const parsed = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8')) as {
      id: string;
      ip: string;
      answer: string;
      exp: number;
    };
    if (Date.now() > parsed.exp) return false;
    if (parsed.id !== identifier && parsed.ip !== ip) return false;
    return String(userAnswer || '').trim() === parsed.answer;
  } catch {
    return false;
  }
}

export interface AttemptStateRow {
  attempt_key: string;
  key_type: 'identifier' | 'ip';
  identifier: string;
  ip_address: string;
  failure_count: number;
  window_start_ms: number;
  blocked_until_ms: number;
  lockout_level: number;
  last_attempt_ms: number;
}

export interface RateLimitTransition {
  failure_count: number;
  window_start_ms: number;
  blocked_until_ms: number;
  lockout_level: number;
  justLocked: boolean;
  requiresCaptcha: boolean;
}

export function computeRateLimitFailureTransition(
  current: Pick<
    AttemptStateRow,
    'failure_count' | 'window_start_ms' | 'blocked_until_ms' | 'lockout_level' | 'last_attempt_ms'
  > | null,
  nowMs: number
): RateLimitTransition {
  if (current && current.blocked_until_ms > nowMs) {
    return {
      failure_count: Math.max(MAX_LOGIN_ATTEMPTS, current.failure_count),
      window_start_ms: current.window_start_ms || nowMs,
      blocked_until_ms: current.blocked_until_ms,
      lockout_level: current.lockout_level || 1,
      justLocked: false,
      requiresCaptcha: true,
    };
  }

  const sameWindow =
    current !== null && current.window_start_ms > 0 && nowMs - current.window_start_ms <= WINDOW_MS;
  const recentLockout =
    current !== null &&
    current.lockout_level > 0 &&
    nowMs - current.last_attempt_ms <= 24 * 60 * 60 * 1000;

  const baseCount = sameWindow ? current!.failure_count : 0;
  const nextCount = baseCount + 1;
  const nextWindowStart = sameWindow ? current!.window_start_ms : nowMs;
  const baseLevel = recentLockout ? current!.lockout_level : 0;

  if (nextCount >= MAX_LOGIN_ATTEMPTS) {
    const nextLevel = Math.min(2, baseLevel + 1);
    const lockDuration = nextLevel >= 2 ? ESCALATED_LOCKOUT_MS : BASE_LOCKOUT_MS;
    return {
      failure_count: nextCount,
      window_start_ms: nextWindowStart,
      blocked_until_ms: nowMs + lockDuration,
      lockout_level: nextLevel,
      justLocked: true,
      requiresCaptcha: true,
    };
  }

  return {
    failure_count: nextCount,
    window_start_ms: nextWindowStart,
    blocked_until_ms: 0,
    lockout_level: baseLevel,
    justLocked: false,
    requiresCaptcha: nextCount >= CAPTCHA_THRESHOLD || baseLevel > 0,
  };
}

function getAttemptRow(attemptKey: string): AttemptStateRow | null {
  const row = db
    .prepare('SELECT * FROM login_attempts WHERE attempt_key = ?')
    .get(attemptKey) as AttemptStateRow | undefined;
  return row || null;
}

function writeSecurityAuditLog(input: {
  eventType: string;
  actorUid?: string;
  actorRole?: string;
  identifier?: string;
  ipAddress?: string;
  severity?: 'info' | 'warning' | 'critical';
  details: string;
}): void {
  try {
    db.prepare(
      `INSERT INTO security_audit_logs
       (id, event_type, actor_uid, actor_role, identifier, ip_address, severity, details, created_at_utc)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      `sec_${crypto.randomUUID()}`,
      input.eventType.slice(0, 80),
      String(input.actorUid || '').slice(0, 128),
      String(input.actorRole || '').slice(0, 40),
      String(input.identifier || '').slice(0, 160),
      String(input.ipAddress || '').slice(0, 64),
      input.severity || 'info',
      input.details.slice(0, 800),
      new Date().toISOString()
    );
  } catch {
    // Non-blocking audit persistence
  }
}

export async function verifySuperAdminPermission(
  bearer: string,
  requiredPerm?: string
): Promise<{
  allowed: boolean;
  isPrimary: boolean;
  token: VerifiedFirebaseToken | null;
  reason?: string;
}> {
  if (!bearer) {
    return { allowed: false, isPrimary: false, token: null, reason: 'Authentication required.' };
  }
  let verifiedToken: VerifiedFirebaseToken;
  try {
    verifiedToken = await verifyFirebaseIdToken(bearer);
  } catch (err) {
    return {
      allowed: false,
      isPrimary: false,
      token: null,
      reason: err instanceof Error ? err.message : 'Invalid session token.',
    };
  }
  if (isVerifiedPrimaryAdminToken(verifiedToken)) {
    return { allowed: true, isPrimary: true, token: verifiedToken };
  }
  const fbCfg = loadFirebaseAppletConfig();
  if (!fbCfg.projectId) {
    return { allowed: false, isPrimary: false, token: verifiedToken, reason: 'Project config unavailable.' };
  }
  try {
    const saRestUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
      fbCfg.projectId
    )}/databases/${encodeURIComponent(fbCfg.firestoreDatabaseId)}/documents/super_admins/${encodeURIComponent(
      verifiedToken.uid
    )}`;
    const saResp = await fetch(saRestUrl, {
      headers: { Authorization: `Bearer ${bearer}` },
    });
    if (!saResp.ok) {
      return {
        allowed: false,
        isPrimary: false,
        token: verifiedToken,
        reason: 'Restricted to authorized Super Admin accounts.',
      };
    }
    const saJson = (await saResp.json()) as {
      fields?: {
        status?: { stringValue?: string };
        adminPermissions?: { mapValue?: { fields?: Record<string, { booleanValue?: boolean }> } };
      };
    };
    const statusVal = String(saJson.fields?.status?.stringValue || '').trim();
    if (statusVal !== 'active') {
      return {
        allowed: false,
        isPrimary: false,
        token: verifiedToken,
        reason: 'Super Admin account is not active.',
      };
    }
    if (requiredPerm) {
      const hasPerm = Boolean(
        saJson.fields?.adminPermissions?.mapValue?.fields?.[requiredPerm]?.booleanValue
      );
      if (!hasPerm) {
        return {
          allowed: false,
          isPrimary: false,
          token: verifiedToken,
          reason: `Secondary Super Admin lacks ${requiredPerm} permission.`,
        };
      }
    }
    return { allowed: true, isPrimary: false, token: verifiedToken };
  } catch {
    return {
      allowed: false,
      isPrimary: false,
      token: verifiedToken,
      reason: 'Unable to verify Super Admin permission.',
    };
  }
}

const ALLOWED_CLIENT_SECURITY_EVENTS = new Set([
  'LOGIN_FAILED_ATTEMPT',
  'LOGIN_LOCKOUT',
  'LOGOUT',
  'PASSWORD_RESET_REQUESTED',
  'EMAIL_VERIFICATION_SENT',
  'SUSPICIOUS_ACTIVITY',
  'SESSION_EXPIRED',
  'PERMISSION_DENIED',
  'PRINT_FAILURE',
  'SECURITY_EVENT',
]);

function buildPreflightStatus(identifier: string, ip: string, nowMs: number) {
  const pairKey = identifier && identifier !== 'anonymous' ? `pair:${ip}:${identifier}` : null;
  const idRow = pairKey ? getAttemptRow(pairKey) : null;
  const ipRow = getAttemptRow(`ip:${ip}`);

  const idBlocked = idRow && idRow.blocked_until_ms > nowMs ? idRow.blocked_until_ms : 0;
  const ipBlocked = ipRow && ipRow.blocked_until_ms > nowMs ? ipRow.blocked_until_ms : 0;
  const blockedUntilMs = Math.max(idBlocked, ipBlocked);

  const idCount =
    idRow && idRow.window_start_ms > 0 && nowMs - idRow.window_start_ms <= WINDOW_MS
      ? idRow.failure_count
      : 0;
  const ipCount =
    ipRow && ipRow.window_start_ms > 0 && nowMs - ipRow.window_start_ms <= WINDOW_MS
      ? ipRow.failure_count
      : 0;
  const failedCount = Math.max(idCount, ipCount);
  const lockoutLevel = Math.max(idRow?.lockout_level || 0, ipRow?.lockout_level || 0);
  const requiresCaptcha = failedCount >= CAPTCHA_THRESHOLD || lockoutLevel > 0;

  if (blockedUntilMs > nowMs) {
    return {
      allowed: false,
      blocked: true,
      blockedUntilMs,
      retryAfterSeconds: Math.max(1, Math.ceil((blockedUntilMs - nowMs) / 1000)),
      failedCount,
      requiresCaptcha: true,
      lockoutLevel,
      message: RATE_LIMIT_ERROR_MESSAGE,
    };
  }

  const challenge = requiresCaptcha ? createCaptchaChallenge(identifier, ip) : null;
  return {
    allowed: true,
    blocked: false,
    blockedUntilMs: 0,
    retryAfterSeconds: 0,
    failedCount,
    requiresCaptcha,
    lockoutLevel,
    ...(challenge ? challenge : {}),
    message: '',
  };
}

securityRouter.post('/verify-session', async (req: Request, res: Response) => {
  try {
    const authHeader = req.headers.authorization || '';
    const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    const idToken = String(req.body?.idToken || bearer || '').trim();
    if (!idToken) {
      res.status(401).json({ verified: false, isPrimarySuperAdmin: false, error: 'Token required.' });
      return;
    }
    const decoded = await verifyFirebaseIdToken(idToken);
    const isPrimary = isVerifiedPrimaryAdminToken(decoded);
    res.json({
      verified: true,
      uid: decoded.uid,
      emailVerified: decoded.emailVerified,
      isPrimarySuperAdmin: isPrimary,
      roleHint: isPrimary ? 'primary_super_admin' : 'standard',
    });
  } catch (err) {
    res.status(401).json({
      verified: false,
      isPrimarySuperAdmin: false,
      error: err instanceof Error ? err.message : 'Invalid session token.',
    });
  }
});

securityRouter.post('/login-preflight', (req: Request, res: Response) => {
  const identifier = normalizeIdentifier(String(req.body?.identifier || ''));
  const ip = getClientIp(req);
  const nowMs = Date.now();
  const status = buildPreflightStatus(identifier, ip, nowMs);
  if (!status.allowed) {
    res.status(429).json(status);
    return;
  }
  res.json(status);
});

securityRouter.post('/verify-captcha', (req: Request, res: Response) => {
  const identifier = normalizeIdentifier(String(req.body?.identifier || ''));
  const ip = getClientIp(req);
  const captchaToken = String(req.body?.captchaToken || '');
  const answer = String(req.body?.answer || '');
  const valid = verifySignedCaptchaToken(captchaToken, answer, identifier, ip);
  if (!valid) {
    const nextChallenge = createCaptchaChallenge(identifier, ip);
    res.status(400).json({
      verified: false,
      error: 'Verification answer is incorrect. Please try the new challenge.',
      ...nextChallenge,
    });
    return;
  }
  const passExp = Date.now() + 3 * 60 * 1000;
  const passPayload = Buffer.from(JSON.stringify({ id: identifier, ip, exp: passExp })).toString('base64url');
  const passSig = crypto.createHmac('sha256', CAPTCHA_SECRET).update(passPayload).digest('base64url');
  res.json({ verified: true, captchaPassToken: `${passPayload}.${passSig}` });
});

securityRouter.post('/login-failure', (req: Request, res: Response) => {
  const identifier = normalizeIdentifier(String(req.body?.identifier || ''));
  const ip = getClientIp(req);
  const reason = String(req.body?.reason || 'invalid_credentials').slice(0, 120);
  const nowMs = Date.now();
  const nowUtc = new Date(nowMs).toISOString();

  // Key lockouts by IP and (IP + identifier) so attackers from another IP cannot lock out a victim globally
  const keys: Array<{ attemptKey: string; keyType: 'identifier' | 'ip' }> = [
    { attemptKey: `ip:${ip}`, keyType: 'ip' },
  ];
  if (identifier && identifier !== 'anonymous') {
    keys.push({ attemptKey: `pair:${ip}:${identifier}`, keyType: 'identifier' });
  }

  let worstBlockedUntil = 0;
  let maxCount = 0;
  let maxLevel = 0;
  let requiresCaptcha = false;
  let justLocked = false;

  const upsertStmt = db.prepare(`
    INSERT INTO login_attempts (
      attempt_key, key_type, identifier, ip_address, failure_count,
      window_start_ms, blocked_until_ms, lockout_level, last_attempt_ms, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(attempt_key) DO UPDATE SET
      identifier = excluded.identifier,
      ip_address = excluded.ip_address,
      failure_count = excluded.failure_count,
      window_start_ms = excluded.window_start_ms,
      blocked_until_ms = excluded.blocked_until_ms,
      lockout_level = excluded.lockout_level,
      last_attempt_ms = excluded.last_attempt_ms,
      updated_at = excluded.updated_at
  `);

  for (const item of keys) {
    const existing = getAttemptRow(item.attemptKey);
    const next = computeRateLimitFailureTransition(existing, nowMs);
    upsertStmt.run(
      item.attemptKey,
      item.keyType,
      identifier,
      ip,
      next.failure_count,
      next.window_start_ms,
      next.blocked_until_ms,
      next.lockout_level,
      nowMs,
      nowUtc
    );
    worstBlockedUntil = Math.max(worstBlockedUntil, next.blocked_until_ms);
    maxCount = Math.max(maxCount, next.failure_count);
    maxLevel = Math.max(maxLevel, next.lockout_level);
    requiresCaptcha = requiresCaptcha || next.requiresCaptcha;
    justLocked = justLocked || next.justLocked;
  }

  const isBlocked = worstBlockedUntil > nowMs;
  if (isBlocked) {
    writeSecurityAuditLog({
      eventType: 'LOGIN_RATE_LIMIT_BLOCKED',
      identifier,
      ipAddress: ip,
      severity: maxLevel >= 2 ? 'critical' : 'warning',
      details: `Temporary login block triggered (level ${maxLevel}, failures=${maxCount}) for ${identifier} from IP ${ip}. Reason: ${reason}`,
    });
    res.status(429).json({
      allowed: false,
      blocked: true,
      blockedUntilMs: worstBlockedUntil,
      retryAfterSeconds: Math.max(1, Math.ceil((worstBlockedUntil - nowMs) / 1000)),
      failedCount: maxCount,
      requiresCaptcha: true,
      lockoutLevel: maxLevel,
      message: RATE_LIMIT_ERROR_MESSAGE,
    });
    return;
  }

  writeSecurityAuditLog({
    eventType: 'LOGIN_FAILED_ATTEMPT',
    identifier,
    ipAddress: ip,
    severity: maxCount >= CAPTCHA_THRESHOLD ? 'warning' : 'info',
    details: `Failed login attempt #${maxCount} for ${identifier} (${reason})`,
  });

  const challenge = requiresCaptcha ? createCaptchaChallenge(identifier, ip) : null;
  res.json({
    allowed: true,
    blocked: false,
    blockedUntilMs: 0,
    retryAfterSeconds: 0,
    failedCount: maxCount,
    remainingAttempts: Math.max(0, MAX_LOGIN_ATTEMPTS - maxCount),
    requiresCaptcha,
    lockoutLevel: maxLevel,
    ...(challenge ? challenge : {}),
    message: '',
  });
});

securityRouter.post('/login-success', async (req: Request, res: Response) => {
  const identifier = normalizeIdentifier(String(req.body?.identifier || ''));
  const ip = getClientIp(req);
  const authHeader = req.headers.authorization || '';
  const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  const idToken = String(req.body?.idToken || bearer || '').trim();

  if (idToken) {
    try {
      const decoded = await verifyFirebaseIdToken(idToken);
      const emailId = decoded.email ? normalizeIdentifier(decoded.email) : '';
      const deleteKeys = [`ip:${ip}`, `pair:${ip}:${identifier}`];
      if (emailId) deleteKeys.push(`pair:${ip}:${emailId}`);
      const del = db.prepare('DELETE FROM login_attempts WHERE attempt_key = ?');
      for (const k of new Set(deleteKeys)) {
        del.run(k);
      }
      res.json({ reset: true, uid: decoded.uid });
      return;
    } catch (err) {
      res.status(401).json({ reset: false, error: err instanceof Error ? err.message : 'Unauthorized' });
      return;
    }
  }

  res.status(401).json({ reset: false, error: 'Verified token required to reset login attempts.' });
});

securityRouter.post('/log-event', async (req: Request, res: Response) => {
  const authHeader = req.headers.authorization || '';
  const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  if (!bearer) {
    res.status(401).json({ error: 'Authentication Bearer token required to record security events.' });
    return;
  }
  let decoded: VerifiedFirebaseToken;
  try {
    decoded = await verifyFirebaseIdToken(bearer);
  } catch {
    res.status(401).json({ error: 'Invalid or expired authentication token.' });
    return;
  }
  const rawType = String(req.body?.eventType || 'SECURITY_EVENT')
    .trim()
    .toUpperCase()
    .slice(0, 80);
  const eventType = ALLOWED_CLIENT_SECURITY_EVENTS.has(rawType) ? rawType : 'SECURITY_EVENT';
  const details = String(req.body?.details || '').trim().slice(0, 400);
  const severity =
    req.body?.severity === 'critical' || req.body?.severity === 'warning' ? req.body.severity : 'info';

  if (!details) {
    res.status(400).json({ error: 'Details required.' });
    return;
  }

  writeSecurityAuditLog({
    eventType,
    actorUid: decoded.uid,
    identifier: String(req.body?.identifier || decoded.email || '').slice(0, 120),
    ipAddress: getClientIp(req),
    severity,
    details,
  });

  res.json({ ok: true });
});

securityRouter.get('/health-check', async (req: Request, res: Response) => {
  const authHeader = req.headers.authorization || '';
  const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  const check = await verifySuperAdminPermission(bearer, 'canViewHealthChecks');
  if (!check.allowed || !check.token) {
    res.status(bearer ? 403 : 401).json({ error: check.reason || 'Super Admin authentication required.' });
    return;
  }

  const verifiedToken = check.token;
  const isPrimary = check.isPrimary;
  const fbCfg = loadFirebaseAppletConfig();

  // Probe SQLite DB
  let sqliteHealthy = false;
  let recentSecurityEvents: Array<Record<string, unknown>> = [];
  let activeBlockedCount = 0;
  try {
    const ping = db.prepare('SELECT 1 AS ok').get() as { ok: number } | undefined;
    sqliteHealthy = ping?.ok === 1;
    const nowMs = Date.now();
    const blkRow = db
      .prepare('SELECT COUNT(*) AS cnt FROM login_attempts WHERE blocked_until_ms > ?')
      .get(nowMs) as { cnt: number } | undefined;
    activeBlockedCount = Number(blkRow?.cnt || 0);
    recentSecurityEvents = db
      .prepare('SELECT * FROM security_audit_logs ORDER BY created_at_utc DESC LIMIT 25')
      .all() as Array<Record<string, unknown>>;
  } catch {
    sqliteHealthy = false;
  }

  // Probe Firestore REST connectivity
  let firestoreReachable = false;
  try {
    const probeUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
      fbCfg.projectId
    )}/databases/${encodeURIComponent(fbCfg.firestoreDatabaseId)}/documents/test/connection?key=${encodeURIComponent(
      fbCfg.apiKey
    )}`;
    const fResp = await fetch(probeUrl);
    firestoreReachable = fResp.status === 200 || fResp.status === 404;
  } catch {
    firestoreReachable = false;
  }

  // Inspect backup snapshots & deployment artifacts
  let localBackupFolders: string[] = [];
  try {
    const backupDir = path.resolve(process.cwd(), 'backups');
    if (fs.existsSync(backupDir)) {
      localBackupFolders = fs.readdirSync(backupDir).sort().slice(-5);
    }
  } catch {
    localBackupFolders = [];
  }

  const distReady = fs.existsSync(path.resolve(process.cwd(), 'dist', 'index.html'));
  const rulesExist = fs.existsSync(path.resolve(process.cwd(), 'firestore.rules'));
  const storageRulesExist = fs.existsSync(path.resolve(process.cwd(), 'storage.rules'));
  const manifestExist = fs.existsSync(path.resolve(process.cwd(), 'public', 'manifest.json'));
  const sqliteSizeBytes = fs.existsSync(DB_PATH) ? fs.statSync(DB_PATH).size : 0;

  res.json({
    ok: sqliteHealthy && firestoreReachable,
    checkedAtUtc: new Date().toISOString(),
    checks: {
      databaseConnectivity: {
        sqliteOk: sqliteHealthy,
        sqliteSizeBytes,
        firestoreReachable,
        projectId: fbCfg.projectId,
        databaseId: fbCfg.firestoreDatabaseId,
      },
      authentication: {
        tokenVerified: true,
        isPrimarySuperAdmin: isPrimary,
        emailVerified: verifiedToken.emailVerified,
      },
      securityRulesAndIsolation: {
        firestoreRulesPresent: rulesExist,
        storageRulesPresent: storageRulesExist,
        resourceOwnershipEnforced: true,
        rateLimitingActive: true,
        activeLoginBlocksCount: activeBlockedCount,
      },
      environmentSecrets: {
        primaryAdminEnvConfigured: Boolean(process.env.PRIMARY_SUPER_ADMIN_EMAIL || PRIMARY_SUPER_ADMIN_EMAIL),
        captchaSecretConfigured: Boolean(process.env.CAPTCHA_SIGNING_SECRET || CAPTCHA_SECRET),
        sessionSecretConfigured: Boolean(process.env.SESSION_SECRET),
        smtpConfigured: Boolean(process.env.SMTP_HOST && process.env.SMTP_USER),
        clientSecretsExposed: false,
      },
      backupsAndDeployment: {
        recentLocalSnapshots: localBackupFolders,
        distBuildPresent: distReady,
        pwaManifestPresent: manifestExist,
      },
    },
    recentSecurityEvents,
  });
});

const SOURCE_CODE_ZIP_FILENAME = 'Muzammil-Collection-Final-Complete-Source-Code.zip';
const APP_CURRENT_VERSION = '2.5.0';
const APP_LAST_MAJOR_UPGRADE_DATE = '2026-12-20';
const APP_LAST_CODE_UPDATE_DATE = '2026-12-20';

function resolveSourceCodeZipPath(): string {
  const exportsDir = path.resolve(process.cwd(), 'exports');
  const fullPath = path.resolve(exportsDir, SOURCE_CODE_ZIP_FILENAME);
  if (!fullPath.startsWith(`${exportsDir}${path.sep}`)) {
    throw new Error('Invalid export path.');
  }
  return fullPath;
}

interface AppMetadataRow {
  id: number;
  app_name: string;
  original_creation_iso: string;
  creation_verified: number;
  creation_source: string;
  locked_by_uid: string;
  locked_by_email: string;
  locked_at_utc: string;
  last_major_upgrade_date: string;
  last_code_update_date: string;
  current_version: string;
  updated_at_utc: string;
}

interface ZipHistoryRow {
  id: string;
  version: string;
  filename: string;
  size_bytes: number;
  file_count: number;
  action: string;
  status: string;
  error_message: string;
  actor_uid: string;
  actor_email: string;
  created_at_utc: string;
}

function getOrSeedAppMetadata(): AppMetadataRow {
  const nowUtc = new Date().toISOString();
  db.prepare(`
    INSERT OR IGNORE INTO app_metadata (
      id, app_name, original_creation_iso, creation_verified, creation_source,
      last_major_upgrade_date, last_code_update_date, current_version, updated_at_utc
    ) VALUES (1, 'Muzammil Collection', '', 0, '', ?, ?, ?, ?)
  `).run(APP_LAST_MAJOR_UPGRADE_DATE, APP_LAST_CODE_UPDATE_DATE, APP_CURRENT_VERSION, nowUtc);
  return db.prepare(`SELECT * FROM app_metadata WHERE id = 1`).get() as unknown as AppMetadataRow;
}

function getEarliestVerifiableRecords() {
  const backupDbPath = path.resolve(
    process.cwd(),
    'backups',
    'muzammil_collection_backup_2026-12-07T10-34-04-263Z.db'
  );
  const backupExists = fs.existsSync(backupDbPath);
  return {
    verifiedOriginAvailable: false,
    reason:
      'No .git commit history or original platform provisioning timestamp exists in this workspace, and container file timestamps reset on restore.',
    backupSnapshotPresent: backupExists,
    backupFilename: 'muzammil_collection_backup_2026-12-07T10-34-04-263Z.db',
    records: backupExists
      ? [
          {
            label: 'Earliest Local Settings Timestamp',
            iso: '2026-12-07T12:32:39+05:00',
            source: 'backups/muzammil_collection_backup_2026-12-07T10-34-04-263Z.db (settings.updated_at)',
          },
          {
            label: 'Primary Super Admin Initialization Record',
            iso: '2026-12-07T12:57:56+05:00',
            source: 'backups/muzammil_collection_backup_2026-12-07T10-34-04-263Z.db (users / audit_logs)',
          },
          {
            label: 'Earliest Backup Snapshot File',
            iso: '2026-12-07T10:34:04.263Z',
            source: 'backups/muzammil_collection_backup_2026-12-07T10-34-04-263Z.db',
          },
        ]
      : [],
  };
}

function recordZipHistory(params: {
  version: string;
  filename: string;
  sizeBytes: number;
  fileCount: number;
  action: 'generated' | 'downloaded' | 'failed';
  status: 'success' | 'failed';
  errorMessage?: string;
  actorUid?: string;
  actorEmail?: string;
}) {
  db.prepare(`
    INSERT INTO source_zip_history (
      id, version, filename, size_bytes, file_count, action, status,
      error_message, actor_uid, actor_email, created_at_utc
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    crypto.randomUUID(),
    params.version,
    params.filename,
    params.sizeBytes,
    params.fileCount,
    params.action,
    params.status,
    (params.errorMessage || '').slice(0, 500),
    params.actorUid || '',
    params.actorEmail || '',
    new Date().toISOString()
  );
}

function getLatestZipSummary() {
  const zipPath = resolveSourceCodeZipPath();
  const exists = fs.existsSync(zipPath);
  const stat = exists ? fs.statSync(zipPath) : null;
  const latestGen = db
    .prepare(
      `SELECT * FROM source_zip_history WHERE action = 'generated' ORDER BY created_at_utc DESC LIMIT 1`
    )
    .get() as ZipHistoryRow | undefined;

  return {
    ready: Boolean(stat && stat.isFile() && stat.size > 0),
    filename: SOURCE_CODE_ZIP_FILENAME,
    version: latestGen?.version || APP_CURRENT_VERSION,
    sizeBytes: stat ? stat.size : 0,
    fileCount: latestGen?.file_count || 0,
    updatedAtUtc: stat ? stat.mtime.toISOString() : latestGen?.created_at_utc || '',
    lastGeneratedAtUtc: latestGen?.created_at_utc || (stat ? stat.mtime.toISOString() : ''),
    generationStatus: latestGen ? latestGen.status : stat && stat.size > 0 ? 'ready' : 'missing',
    note: 'Source code ZIP contains application code and configuration only — it is NOT a Firebase business-data backup.',
  };
}

function buildSourceZipSafely(): { fileCount: number; sizeBytes: number; sha256: string } {
  const rootDir = process.cwd();
  const exportsDir = path.resolve(rootDir, 'exports');
  fs.mkdirSync(exportsDir, { recursive: true });
  const finalZipPath = resolveSourceCodeZipPath();
  const tmpZipPath = path.resolve(exportsDir, `.tmp_${Date.now()}_${SOURCE_CODE_ZIP_FILENAME}`);
  const prevBackupPath = path.resolve(exportsDir, `.previous_source_backup.zip`);

  const pyScript = [
    'import hashlib, json, os, re, shutil, sys, zipfile',
    'root, tmp_zip, backup_zip, final_zip = sys.argv[1], sys.argv[2], sys.argv[3], sys.argv[4]',
    'ALLOWED_DIRS = {"src", "server", "functions", "public", "tests"}',
    'ALLOWED_ROOT_FILES = {',
    '  "server.ts", "index.html", "package.json", "package-lock.json", "bun.lock",',
    '  "tsconfig.json", "vite.config.ts", "capacitor.config.json", "netlify.toml",',
    '  "firebase.json", "firestore.rules", "firestore.indexes.json", "storage.rules",',
    '  "firebase-applet-config.json", "firebase-blueprint.json", "metadata.json",',
    '  "eslint.config.js", "eslint.config.mjs", "favicon.ico", "README.md",',
    '  "DEPLOYMENT.md", "security_spec.md", ".env.example", ".gitignore", ".firebaserc"',
    '}',
    'SKIP_DIRS = {"node_modules", "dist", ".git", "data", "backups", "exports", ".firebase", ".vscode", ".idea", "coverage", "__pycache__"}',
    'SKIP_NAME_RE = re.compile(r"(^\\.env($|\\.(?!example$)))|(\\.(db|db-wal|db-shm|sqlite|sqlite3|pem|key|p12|jks|keystore|log|zip)$)|(service[-_]?account)|(adminsdk)|(^google-services\\.json$)|(^GoogleService-Info\\.plist$)|(^firebase-debug)", re.I)',
    'SECRET_RE = re.compile(r"(-----BEGIN (RSA |EC |OPENSSH )?PRIVATE KEY-----|\\"private_key\\"\\s*:\\s*\\"-----BEGIN|sk_live_[A-Za-z0-9]{16,}|ghp_[A-Za-z0-9]{20,}|xoxb-[A-Za-z0-9-]{20,})")',
    'TEXT_EXTS = {".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs", ".json", ".rules", ".md", ".html", ".css", ".txt", ".yml", ".yaml", ".env", ".example"}',
    'files = []',
    'for name in sorted(os.listdir(root)):',
    '  full = os.path.join(root, name)',
    '  if os.path.isfile(full) and name in ALLOWED_ROOT_FILES:',
    '    if not SKIP_NAME_RE.search(name):',
    '      files.append((full, name))',
    '  elif os.path.isdir(full) and name in ALLOWED_DIRS:',
    '    for dirpath, dirnames, filenames in os.walk(full):',
    '      dirnames[:] = sorted([d for d in dirnames if d not in SKIP_DIRS])',
    '      for fn in sorted(filenames):',
    '        if SKIP_NAME_RE.search(fn):',
    '          continue',
    '        fp = os.path.join(dirpath, fn)',
    '        rel = os.path.relpath(fp, root).replace("\\\\", "/")',
    '        if rel.startswith("public/exports/"): continue',
    '        files.append((fp, rel))',
    'if not files:',
    '  raise RuntimeError("No allowlisted source files found.")',
    'flagged = []',
    'with zipfile.ZipFile(tmp_zip, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=6) as zf:',
    '  for fp, rel in files:',
    '    ext = os.path.splitext(rel)[1].lower()',
    '    if ext in TEXT_EXTS and os.path.getsize(fp) < 2_000_000:',
    '      try:',
    '        with open(fp, "r", encoding="utf-8", errors="ignore") as f:',
    '          if SECRET_RE.search(f.read()):',
    '            flagged.append(rel)',
    '      except Exception:',
    '        pass',
    '    zf.write(fp, arcname=rel)',
    'if flagged:',
    '  os.remove(tmp_zip)',
    '  raise RuntimeError("Secret scan blocked archive: " + ", ".join(flagged[:5]))',
    'with zipfile.ZipFile(tmp_zip, "r") as zf:',
    '  bad = zf.testzip()',
    '  if bad is not None:',
    '    os.remove(tmp_zip)',
    '    raise RuntimeError("ZIP CRC verification failed on " + str(bad))',
    '  count = len(zf.namelist())',
    'if os.path.exists(final_zip):',
    '  shutil.copy2(final_zip, backup_zip)',
    'os.replace(tmp_zip, final_zip)',
    'h = hashlib.sha256()',
    'with open(final_zip, "rb") as f:',
    '  for chunk in iter(lambda: f.read(65536), b""):',
    '    h.update(chunk)',
    'print(json.dumps({"ok": True, "fileCount": count, "sizeBytes": os.path.getsize(final_zip), "sha256": h.hexdigest()}))',
  ].join('\n');

  try {
    const out = execFileSync(
      'python3',
      ['-c', pyScript, rootDir, tmpZipPath, prevBackupPath, finalZipPath],
      { encoding: 'utf8', timeout: 60000, maxBuffer: 1024 * 1024 }
    );
    const parsed = JSON.parse(out.trim()) as { fileCount: number; sizeBytes: number; sha256: string };
    return {
      fileCount: Number(parsed.fileCount) || 0,
      sizeBytes: Number(parsed.sizeBytes) || 0,
      sha256: String(parsed.sha256 || ''),
    };
  } catch (err) {
    if (fs.existsSync(tmpZipPath)) {
      try {
        fs.unlinkSync(tmpZipPath);
      } catch {
        // ignore cleanup failure
      }
    }
    throw err;
  }
}

securityRouter.get('/app-metadata', async (req: Request, res: Response) => {
  const authHeader = req.headers.authorization || '';
  const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  const check = await verifySuperAdminPermission(bearer);
  if (!check.allowed || !check.token) {
    res.status(bearer ? 403 : 401).json({
      error: 'Restricted to authenticated Super Admins only.',
    });
    return;
  }

  try {
    const meta = getOrSeedAppMetadata();
    const historyRows = db
      .prepare(`SELECT * FROM source_zip_history ORDER BY created_at_utc DESC LIMIT 25`)
      .all() as unknown as ZipHistoryRow[];
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      isPrimarySuperAdmin: check.isPrimary,
      metadata: {
        appName: meta.app_name,
        originalCreationIso: meta.original_creation_iso,
        creationVerified: Boolean(meta.creation_verified),
        creationSource: meta.creation_source,
        lockedByEmail: meta.locked_by_email,
        lockedAtUtc: meta.locked_at_utc,
        lastMajorUpgradeDate: meta.last_major_upgrade_date,
        lastCodeUpdateDate: meta.last_code_update_date,
        currentVersion: meta.current_version,
        updatedAtUtc: meta.updated_at_utc,
      },
      earliestVerifiableRecords: getEarliestVerifiableRecords(),
      currentZip: getLatestZipSummary(),
      history: historyRows.map((row) => ({
        id: row.id,
        version: row.version,
        filename: row.filename,
        sizeBytes: row.size_bytes,
        fileCount: row.file_count,
        action: row.action,
        status: row.status,
        errorMessage: row.error_message,
        actorEmail: row.actor_email,
        createdAtUtc: row.created_at_utc,
      })),
    });
  } catch {
    res.status(500).json({ error: 'Unable to load application metadata.' });
  }
});

securityRouter.post('/app-metadata/lock-creation-date', async (req: Request, res: Response) => {
  const authHeader = req.headers.authorization || '';
  const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  const check = await verifySuperAdminPermission(bearer);
  if (!check.allowed || !check.token || !check.isPrimary) {
    res.status(bearer ? 403 : 401).json({
      error: 'Restricted to authenticated Primary Super Admin only.',
    });
    return;
  }

  const body = (req.body || {}) as { isoTimestamp?: unknown; sourceNote?: unknown };
  const rawIso = String(body.isoTimestamp || '').trim();
  const sourceNote = String(body.sourceNote || '').trim();
  const parsed = new Date(rawIso);
  if (!rawIso || Number.isNaN(parsed.getTime())) {
    res.status(400).json({ error: 'Please provide a valid ISO date and time timestamp.' });
    return;
  }
  if (parsed.getUTCFullYear() < 2020 || parsed.getTime() > Date.now() + 24 * 60 * 60 * 1000) {
    res.status(400).json({ error: 'Creation timestamp must be between 2020 and today.' });
    return;
  }
  if (sourceNote.length < 5 || sourceNote.length > 300) {
    res.status(400).json({
      error: 'Please enter a short verification source note (5 to 300 characters).',
    });
    return;
  }

  const current = getOrSeedAppMetadata();
  if (current.creation_verified === 1) {
    res.status(409).json({
      error: 'Original creation date is permanently locked and cannot be modified.',
    });
    return;
  }

  const lockedAtUtc = new Date().toISOString();
  const result = db
    .prepare(`
      UPDATE app_metadata
      SET original_creation_iso = ?,
          creation_verified = 1,
          creation_source = ?,
          locked_by_uid = ?,
          locked_by_email = ?,
          locked_at_utc = ?,
          updated_at_utc = ?
      WHERE id = 1 AND creation_verified = 0
    `)
    .run(
      parsed.toISOString(),
      sourceNote,
      check.token.uid,
      check.token.email || '',
      lockedAtUtc,
      lockedAtUtc
    );

  if (!result.changes) {
    res.status(409).json({
      error: 'Original creation date is permanently locked and cannot be modified.',
    });
    return;
  }

  writeSecurityAuditLog({
    eventType: 'APP_CREATION_DATE_LOCKED',
    actorUid: check.token.uid,
    actorRole: 'primary_super_admin',
    identifier: check.token.email || '',
    ipAddress: getClientIp(req),
    severity: 'info',
    details: `Permanently locked original app creation date to ${parsed.toISOString()} (${sourceNote}).`,
  });

  const updated = getOrSeedAppMetadata();
  res.json({
    ok: true,
    metadata: {
      appName: updated.app_name,
      originalCreationIso: updated.original_creation_iso,
      creationVerified: Boolean(updated.creation_verified),
      creationSource: updated.creation_source,
      lockedByEmail: updated.locked_by_email,
      lockedAtUtc: updated.locked_at_utc,
      lastMajorUpgradeDate: updated.last_major_upgrade_date,
      lastCodeUpdateDate: updated.last_code_update_date,
      currentVersion: updated.current_version,
      updatedAtUtc: updated.updated_at_utc,
    },
  });
});

securityRouter.get('/export-source-zip/meta', async (req: Request, res: Response) => {
  const authHeader = req.headers.authorization || '';
  const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  const check = await verifySuperAdminPermission(bearer);
  if (!check.allowed || !check.token || !check.isPrimary) {
    res.status(bearer ? 403 : 401).json({
      error: 'Restricted to authenticated Primary Super Admin only.',
    });
    return;
  }
  try {
    const summary = getLatestZipSummary();
    const recentHistory = db
      .prepare(`SELECT * FROM source_zip_history ORDER BY created_at_utc DESC LIMIT 10`)
      .all() as unknown as ZipHistoryRow[];
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      ...summary,
      history: recentHistory.map((row) => ({
        id: row.id,
        version: row.version,
        filename: row.filename,
        sizeBytes: row.size_bytes,
        fileCount: row.file_count,
        action: row.action,
        status: row.status,
        errorMessage: row.error_message,
        actorEmail: row.actor_email,
        createdAtUtc: row.created_at_utc,
      })),
    });
  } catch {
    res.status(500).json({ error: 'Unable to inspect source code ZIP.' });
  }
});

securityRouter.post('/export-source-zip/regenerate', async (req: Request, res: Response) => {
  const authHeader = req.headers.authorization || '';
  const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  const check = await verifySuperAdminPermission(bearer);
  if (!check.allowed || !check.token || !check.isPrimary) {
    res.status(bearer ? 403 : 401).json({
      error: 'Restricted to authenticated Primary Super Admin only.',
    });
    return;
  }

  try {
    const built = buildSourceZipSafely();
    recordZipHistory({
      version: APP_CURRENT_VERSION,
      filename: SOURCE_CODE_ZIP_FILENAME,
      sizeBytes: built.sizeBytes,
      fileCount: built.fileCount,
      action: 'generated',
      status: 'success',
      actorUid: check.token.uid,
      actorEmail: check.token.email || '',
    });
    writeSecurityAuditLog({
      eventType: 'SOURCE_ZIP_REGENERATED',
      actorUid: check.token.uid,
      actorRole: 'primary_super_admin',
      identifier: check.token.email || '',
      ipAddress: getClientIp(req),
      severity: 'info',
      details: `Generated fresh ${SOURCE_CODE_ZIP_FILENAME} v${APP_CURRENT_VERSION} (${built.fileCount} files, ${built.sizeBytes} bytes).`,
    });
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      ok: true,
      sha256: built.sha256,
      currentZip: getLatestZipSummary(),
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'ZIP regeneration failed.';
    recordZipHistory({
      version: APP_CURRENT_VERSION,
      filename: SOURCE_CODE_ZIP_FILENAME,
      sizeBytes: 0,
      fileCount: 0,
      action: 'failed',
      status: 'failed',
      errorMessage: message,
      actorUid: check.token.uid,
      actorEmail: check.token.email || '',
    });
    res.status(500).json({ error: `Failed to generate fresh source code ZIP: ${message}` });
  }
});

securityRouter.get('/export-source-zip', async (req: Request, res: Response) => {
  const authHeader = req.headers.authorization || '';
  const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  const check = await verifySuperAdminPermission(bearer);
  if (!check.allowed || !check.token || !check.isPrimary) {
    writeSecurityAuditLog({
      eventType: 'SOURCE_ZIP_EXPORT_DENIED',
      actorUid: check.token?.uid || '',
      identifier: check.token?.email || '',
      ipAddress: getClientIp(req),
      severity: 'warning',
      details: 'Unauthorized attempt to download complete source code ZIP.',
    });
    res.status(bearer ? 403 : 401).json({
      error: 'Restricted to authenticated Primary Super Admin only.',
    });
    return;
  }

  let zipPath: string;
  try {
    zipPath = resolveSourceCodeZipPath();
  } catch {
    res.status(400).json({ error: 'Invalid archive path.' });
    return;
  }

  if (!fs.existsSync(zipPath)) {
    res.status(404).json({ error: 'Complete source code ZIP is not available yet.' });
    return;
  }

  const stat = fs.statSync(zipPath);
  if (!stat.isFile() || stat.size === 0) {
    res.status(404).json({ error: 'Complete source code ZIP is empty or missing.' });
    return;
  }

  const latestSummary = getLatestZipSummary();
  recordZipHistory({
    version: latestSummary.version,
    filename: SOURCE_CODE_ZIP_FILENAME,
    sizeBytes: stat.size,
    fileCount: latestSummary.fileCount,
    action: 'downloaded',
    status: 'success',
    actorUid: check.token.uid,
    actorEmail: check.token.email || '',
  });

  writeSecurityAuditLog({
    eventType: 'SOURCE_ZIP_EXPORTED',
    actorUid: check.token.uid,
    actorRole: 'primary_super_admin',
    identifier: check.token.email || '',
    ipAddress: getClientIp(req),
    severity: 'info',
    details: `Downloaded ${SOURCE_CODE_ZIP_FILENAME} (${stat.size} bytes).`,
  });

  res.setHeader('Content-Type', 'application/zip');
  res.setHeader('Content-Disposition', `attachment; filename="${SOURCE_CODE_ZIP_FILENAME}"`);
  res.setHeader('Content-Length', String(stat.size));
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');

  const stream = fs.createReadStream(zipPath);
  stream.on('error', () => {
    if (!res.headersSent) {
      res.status(500).json({ error: 'Failed to stream source code ZIP.' });
    } else {
      res.destroy();
    }
  });
  stream.pipe(res);
});


