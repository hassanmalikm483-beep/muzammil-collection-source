import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Router, type Request, type Response } from 'express';
import { db } from '../db.ts';
import {
  isVerifiedPrimaryAdminToken,
  verifyFirebaseIdToken,
  verifySuperAdminPermission,
  type VerifiedFirebaseToken,
} from './security.ts';

export const ordersRouter = Router();

export const DELIVERY_OTP_MAX_ATTEMPTS = 5;
export const DELIVERY_OTP_LOCKOUT_MS = 15 * 60 * 1000;
export const DELIVERY_OTP_DEFAULT_TTL_MINUTES = 60;

const OTP_SECRET_KEY = crypto
  .createHash('sha256')
  .update(
    process.env.OTP_ENCRYPTION_KEY ||
      process.env.SESSION_SECRET ||
      process.env.CAPTCHA_SIGNING_SECRET ||
      crypto.randomBytes(32).toString('hex')
  )
  .digest();

interface DeliveryOtpRow {
  order_id: string;
  shop_id: string;
  customer_uid: string;
  otp_hash: string;
  salt: string;
  otp_encrypted: string;
  otp_last2: string;
  expires_at_ms: number;
  attempts: number;
  max_attempts: number;
  locked_until_ms: number;
  status: 'active' | 'verified' | 'expired' | 'locked' | 'overridden';
  verified_by_uid: string;
  override_reason: string;
  override_by_uid: string;
  verified_at_utc: string;
  created_at_utc: string;
  updated_at_utc: string;
}

function loadFirebaseAppletConfig(): { projectId: string; firestoreDatabaseId: string } {
  try {
    const cfgPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
    const raw = JSON.parse(fs.readFileSync(cfgPath, 'utf8')) as {
      projectId?: string;
      firestoreDatabaseId?: string;
    };
    return {
      projectId: String(process.env.FIREBASE_PROJECT_ID || raw.projectId || '').trim(),
      firestoreDatabaseId: String(raw.firestoreDatabaseId || '(default)').trim(),
    };
  } catch {
    return {
      projectId: String(process.env.FIREBASE_PROJECT_ID || '').trim(),
      firestoreDatabaseId: '(default)',
    };
  }
}

export function hashDeliveryOtp(otp: string, salt: string): string {
  return crypto.createHash('sha256').update(`${salt}:${String(otp || '').trim()}`).digest('hex');
}

function encryptCustomerOtp(otp: string): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', OTP_SECRET_KEY, iv);
  const enc = Buffer.concat([cipher.update(otp, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('base64url')}.${tag.toString('base64url')}.${enc.toString('base64url')}`;
}

function decryptCustomerOtp(payload: string): string | null {
  try {
    const [ivB64, tagB64, encB64] = String(payload || '').split('.');
    if (!ivB64 || !tagB64 || !encB64) return null;
    const decipher = crypto.createDecipheriv(
      'aes-256-gcm',
      OTP_SECRET_KEY,
      Buffer.from(ivB64, 'base64url')
    );
    decipher.setAuthTag(Buffer.from(tagB64, 'base64url'));
    const plain = Buffer.concat([
      decipher.update(Buffer.from(encB64, 'base64url')),
      decipher.final(),
    ]).toString('utf8');
    return /^\d{6}$/.test(plain) ? plain : null;
  } catch {
    return null;
  }
}

export function createOtpChallengeRecord(params: {
  orderId: string;
  shopId: string;
  customerUid: string;
  ttlMinutes?: number;
  nowMs?: number;
}) {
  const nowMs = params.nowMs ?? Date.now();
  const ttlMin = Math.max(15, Math.min(240, Math.round(params.ttlMinutes ?? DELIVERY_OTP_DEFAULT_TTL_MINUTES)));
  const expiresAtMs = nowMs + ttlMin * 60 * 1000;
  const otp = String(crypto.randomInt(100000, 1000000));
  const salt = crypto.randomBytes(16).toString('hex');
  const otpHash = hashDeliveryOtp(otp, salt);
  const otpEncrypted = encryptCustomerOtp(otp);
  const nowUtc = new Date(nowMs).toISOString();

  return {
    otp,
    record: {
      order_id: params.orderId,
      shop_id: params.shopId,
      customer_uid: params.customerUid,
      otp_hash: otpHash,
      salt,
      otp_encrypted: otpEncrypted,
      otp_last2: otp.slice(-2),
      expires_at_ms: expiresAtMs,
      attempts: 0,
      max_attempts: DELIVERY_OTP_MAX_ATTEMPTS,
      locked_until_ms: 0,
      status: 'active' as const,
      verified_by_uid: '',
      override_reason: '',
      override_by_uid: '',
      verified_at_utc: '',
      created_at_utc: nowUtc,
      updated_at_utc: nowUtc,
    },
    expiresAtUtc: new Date(expiresAtMs).toISOString(),
    ttlMinutes: ttlMin,
  };
}

export function verifyOtpSubmission(
  row: Pick<
    DeliveryOtpRow,
    'otp_hash' | 'salt' | 'expires_at_ms' | 'attempts' | 'max_attempts' | 'locked_until_ms' | 'status'
  >,
  candidateOtp: string,
  nowMs = Date.now()
): {
  ok: boolean;
  code: 'verified' | 'already_verified' | 'overridden' | 'expired' | 'locked' | 'invalid_otp';
  nextStatus: DeliveryOtpRow['status'];
  nextAttempts: number;
  nextLockedUntilMs: number;
  remainingAttempts: number;
  message: string;
} {
  if (row.status === 'verified') {
    return {
      ok: true,
      code: 'already_verified',
      nextStatus: 'verified',
      nextAttempts: row.attempts,
      nextLockedUntilMs: 0,
      remainingAttempts: Math.max(0, row.max_attempts - row.attempts),
      message: 'Delivery OTP was already verified.',
    };
  }
  if (row.status === 'overridden') {
    return {
      ok: true,
      code: 'overridden',
      nextStatus: 'overridden',
      nextAttempts: row.attempts,
      nextLockedUntilMs: 0,
      remainingAttempts: 0,
      message: 'Delivery OTP verification was overridden by Primary Super Admin.',
    };
  }
  if (row.locked_until_ms > nowMs || row.status === 'locked') {
    const until = row.locked_until_ms > nowMs ? row.locked_until_ms : nowMs + DELIVERY_OTP_LOCKOUT_MS;
    const waitMin = Math.max(1, Math.ceil((until - nowMs) / 60_000));
    return {
      ok: false,
      code: 'locked',
      nextStatus: 'locked',
      nextAttempts: row.attempts,
      nextLockedUntilMs: until,
      remainingAttempts: 0,
      message: `Too many failed OTP attempts. Locked for ${waitMin} minute(s). Ask the customer to resend or contact Primary Admin.`,
    };
  }
  if (nowMs > row.expires_at_ms || row.status === 'expired') {
    return {
      ok: false,
      code: 'expired',
      nextStatus: 'expired',
      nextAttempts: row.attempts,
      nextLockedUntilMs: 0,
      remainingAttempts: Math.max(0, row.max_attempts - row.attempts),
      message: 'Delivery OTP has expired. Please generate a fresh OTP.',
    };
  }

  const cleanOtp = String(candidateOtp || '').trim();
  const submittedHash = hashDeliveryOtp(cleanOtp, row.salt);
  const expectedBuf = Buffer.from(row.otp_hash, 'hex');
  const submittedBuf = Buffer.from(submittedHash, 'hex');
  const matches =
    /^\d{6}$/.test(cleanOtp) &&
    expectedBuf.length === submittedBuf.length &&
    crypto.timingSafeEqual(expectedBuf, submittedBuf);

  if (matches) {
    return {
      ok: true,
      code: 'verified',
      nextStatus: 'verified',
      nextAttempts: row.attempts,
      nextLockedUntilMs: 0,
      remainingAttempts: Math.max(0, row.max_attempts - row.attempts),
      message: 'Delivery OTP verified successfully.',
    };
  }

  const nextAttempts = row.attempts + 1;
  if (nextAttempts >= row.max_attempts) {
    const lockedUntil = nowMs + DELIVERY_OTP_LOCKOUT_MS;
    return {
      ok: false,
      code: 'locked',
      nextStatus: 'locked',
      nextAttempts,
      nextLockedUntilMs: lockedUntil,
      remainingAttempts: 0,
      message: 'Incorrect Delivery OTP. Maximum attempts reached; OTP locked for 15 minutes.',
    };
  }

  const remaining = Math.max(0, row.max_attempts - nextAttempts);
  return {
    ok: false,
    code: 'invalid_otp',
    nextStatus: 'active',
    nextAttempts,
    nextLockedUntilMs: 0,
    remainingAttempts: remaining,
    message: `Incorrect Delivery OTP. ${remaining} attempt(s) remaining.`,
  };
}

function logOtpSecurityEvent(input: {
  eventType: string;
  actorUid: string;
  actorRole?: string;
  identifier?: string;
  severity?: 'info' | 'warning' | 'critical';
  details: string;
}) {
  try {
    db.prepare(
      `INSERT INTO security_audit_logs
       (id, event_type, actor_uid, actor_role, identifier, ip_address, severity, details, created_at_utc)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      `otp_${crypto.randomUUID()}`,
      input.eventType.slice(0, 80),
      input.actorUid.slice(0, 128),
      (input.actorRole || '').slice(0, 40),
      (input.identifier || '').slice(0, 160),
      'server',
      input.severity || 'info',
      input.details.slice(0, 800),
      new Date().toISOString()
    );
  } catch {
    // Non-blocking audit logging
  }
}

async function authenticateBearer(req: Request): Promise<VerifiedFirebaseToken | null> {
  const authHeader = req.headers.authorization || '';
  const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  if (!bearer) return null;
  try {
    return await verifyFirebaseIdToken(bearer);
  } catch {
    return null;
  }
}

async function verifyFirestoreOrderOrMemberAccess(params: {
  bearer: string;
  uid: string;
  orderId: string;
  shopId: string;
  isPrimary: boolean;
}): Promise<{ allowed: boolean; isShopMember: boolean; isCustomer: boolean; customerUid?: string; shopId?: string }> {
  if (params.isPrimary) {
    return { allowed: true, isShopMember: true, isCustomer: false };
  }
  const fbCfg = loadFirebaseAppletConfig();
  if (!fbCfg.projectId) {
    return { allowed: false, isShopMember: false, isCustomer: false };
  }
  try {
    const orderUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
      fbCfg.projectId
    )}/databases/${encodeURIComponent(fbCfg.firestoreDatabaseId)}/documents/marketplace_orders/${encodeURIComponent(
      params.orderId
    )}`;
    const orderResp = await fetch(orderUrl, {
      headers: { Authorization: `Bearer ${params.bearer}` },
    });
    if (orderResp.ok) {
      const json = (await orderResp.json()) as {
        fields?: {
          shopId?: { stringValue?: string };
          customerUid?: { stringValue?: string };
        };
      };
      const orderShopId = String(json.fields?.shopId?.stringValue || '').trim();
      const orderCustUid = String(json.fields?.customerUid?.stringValue || '').trim();
      const isCustomer = orderCustUid === params.uid;
      if (isCustomer) {
        return { allowed: true, isShopMember: false, isCustomer: true, customerUid: orderCustUid, shopId: orderShopId };
      }
      if (orderShopId) {
        const memberUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
          fbCfg.projectId
        )}/databases/${encodeURIComponent(fbCfg.firestoreDatabaseId)}/documents/shops/${encodeURIComponent(
          orderShopId
        )}/members/${encodeURIComponent(params.uid)}`;
        const mResp = await fetch(memberUrl, {
          headers: { Authorization: `Bearer ${params.bearer}` },
        });
        if (mResp.ok) {
          const mJson = (await mResp.json()) as { fields?: { status?: { stringValue?: string } } };
          if (mJson.fields?.status?.stringValue === 'active') {
            return { allowed: true, isShopMember: true, isCustomer: false, customerUid: orderCustUid, shopId: orderShopId };
          }
        }
      }
      return { allowed: false, isShopMember: false, isCustomer: false };
    }

    // Fail closed whenever the referenced order document cannot be verified.
    // Never fall back to checking membership in a caller-supplied shopId (prevents cross-shop bypass).
    return { allowed: false, isShopMember: false, isCustomer: false };
  } catch {
    return { allowed: false, isShopMember: false, isCustomer: false };
  }
}

ordersRouter.post('/delivery-otp/generate', async (req: Request, res: Response) => {
  const authHeader = req.headers.authorization || '';
  const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  const decoded = await authenticateBearer(req);
  if (!decoded) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }

  const orderId = String(req.body?.orderId || '').trim();
  const shopId = String(req.body?.shopId || '').trim();
  const customerUid = String(req.body?.customerUid || '').trim();
  const ttlMinutes = Number(req.body?.ttlMinutes || DELIVERY_OTP_DEFAULT_TTL_MINUTES);

  if (!orderId || !shopId || !customerUid) {
    res.status(400).json({ error: 'orderId, shopId, and customerUid are required.' });
    return;
  }

  const isPrimary = isVerifiedPrimaryAdminToken(decoded);
  const access = await verifyFirestoreOrderOrMemberAccess({
    bearer,
    uid: decoded.uid,
    orderId,
    shopId,
    isPrimary,
  });

  if (!access.allowed || (!access.isShopMember && !access.isCustomer && !isPrimary)) {
    res.status(403).json({ error: 'You are not authorized to issue Delivery OTP for this order.' });
    return;
  }

  const targetCustomerUid = access.customerUid || customerUid;
  const targetShopId = access.shopId || shopId;
  const challenge = createOtpChallengeRecord({
    orderId,
    shopId: targetShopId,
    customerUid: targetCustomerUid,
    ttlMinutes,
  });

  db.prepare(`
    INSERT INTO delivery_otp_challenges (
      order_id, shop_id, customer_uid, otp_hash, salt, otp_encrypted, otp_last2,
      expires_at_ms, attempts, max_attempts, locked_until_ms, status,
      verified_by_uid, override_reason, override_by_uid, verified_at_utc, created_at_utc, updated_at_utc
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(order_id) DO UPDATE SET
      shop_id = excluded.shop_id,
      customer_uid = excluded.customer_uid,
      otp_hash = excluded.otp_hash,
      salt = excluded.salt,
      otp_encrypted = excluded.otp_encrypted,
      otp_last2 = excluded.otp_last2,
      expires_at_ms = excluded.expires_at_ms,
      attempts = 0,
      max_attempts = excluded.max_attempts,
      locked_until_ms = 0,
      status = 'active',
      verified_by_uid = '',
      override_reason = '',
      override_by_uid = '',
      verified_at_utc = '',
      updated_at_utc = excluded.updated_at_utc
  `).run(
    challenge.record.order_id,
    challenge.record.shop_id,
    challenge.record.customer_uid,
    challenge.record.otp_hash,
    challenge.record.salt,
    challenge.record.otp_encrypted,
    challenge.record.otp_last2,
    challenge.record.expires_at_ms,
    challenge.record.attempts,
    challenge.record.max_attempts,
    challenge.record.locked_until_ms,
    challenge.record.status,
    challenge.record.verified_by_uid,
    challenge.record.override_reason,
    challenge.record.override_by_uid,
    challenge.record.verified_at_utc,
    challenge.record.created_at_utc,
    challenge.record.updated_at_utc
  );

  logOtpSecurityEvent({
    eventType: 'DELIVERY_OTP_GENERATED',
    actorUid: decoded.uid,
    actorRole: isPrimary ? 'super_admin' : access.isShopMember ? 'shop_member' : 'customer',
    identifier: orderId,
    details: `Issued 6-digit Delivery OTP (****${challenge.record.otp_last2}) for order ${orderId}, expires at ${challenge.expiresAtUtc}`,
  });

  // Never expose plaintext OTP to shopkeepers/riders in generate response — ONLY to the authenticated customer if they initiated a resend.
  const includeCustomerOtp = decoded.uid === targetCustomerUid;

  res.json({
    ok: true,
    orderId,
    status: 'active',
    expiresAtUtc: challenge.expiresAtUtc,
    expiresAtMs: challenge.record.expires_at_ms,
    ttlMinutes: challenge.ttlMinutes,
    maskedHint: `****${challenge.record.otp_last2}`,
    ...(includeCustomerOtp ? { customerOtp: challenge.otp } : {}),
  });
});

ordersRouter.get('/delivery-otp/status', async (req: Request, res: Response) => {
  const authHeader = req.headers.authorization || '';
  const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  const decoded = await authenticateBearer(req);
  if (!decoded) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }

  const orderId = String(req.query.orderId || '').trim();
  const shopId = String(req.query.shopId || '').trim();
  if (!orderId) {
    res.status(400).json({ error: 'orderId is required.' });
    return;
  }

  const row = db
    .prepare('SELECT * FROM delivery_otp_challenges WHERE order_id = ?')
    .get(orderId) as DeliveryOtpRow | undefined;

  const isPrimary = isVerifiedPrimaryAdminToken(decoded);
  const access = await verifyFirestoreOrderOrMemberAccess({
    bearer,
    uid: decoded.uid,
    orderId,
    shopId: row?.shop_id || shopId,
    isPrimary,
  });

  if (!access.allowed && (!row || decoded.uid !== row.customer_uid) && !isPrimary) {
    res.status(403).json({ error: 'Access denied for this Delivery OTP record.' });
    return;
  }

  if (!row) {
    res.json({
      exists: false,
      orderId,
      status: 'none',
    });
    return;
  }

  const nowMs = Date.now();
  let effectiveStatus = row.status;
  if (effectiveStatus === 'active' && nowMs > row.expires_at_ms) {
    effectiveStatus = 'expired';
  }
  if (row.locked_until_ms > nowMs) {
    effectiveStatus = 'locked';
  }

  const isRightfulCustomer = decoded.uid === row.customer_uid;
  const plainOtp =
    isRightfulCustomer && effectiveStatus === 'active'
      ? decryptCustomerOtp(row.otp_encrypted)
      : null;

  res.json({
    exists: true,
    orderId: row.order_id,
    shopId: row.shop_id,
    status: effectiveStatus,
    attempts: row.attempts,
    maxAttempts: row.max_attempts,
    remainingAttempts: Math.max(0, row.max_attempts - row.attempts),
    lockedUntilMs: row.locked_until_ms,
    expiresAtMs: row.expires_at_ms,
    expiresAtUtc: new Date(row.expires_at_ms).toISOString(),
    verifiedAtUtc: row.verified_at_utc,
    overrideReason: row.override_reason,
    maskedHint: row.otp_last2 ? `****${row.otp_last2}` : '******',
    ...(plainOtp ? { customerOtp: plainOtp } : {}),
  });
});

ordersRouter.post('/delivery-otp/verify', async (req: Request, res: Response) => {
  const authHeader = req.headers.authorization || '';
  const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  const decoded = await authenticateBearer(req);
  if (!decoded) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }

  const orderId = String(req.body?.orderId || '').trim();
  const shopId = String(req.body?.shopId || '').trim();
  const otp = String(req.body?.otp || '').trim();

  if (!orderId || !otp) {
    res.status(400).json({ error: 'orderId and 6-digit otp are required.' });
    return;
  }

  const row = db
    .prepare('SELECT * FROM delivery_otp_challenges WHERE order_id = ?')
    .get(orderId) as DeliveryOtpRow | undefined;

  if (!row) {
    res.status(404).json({ ok: false, error: 'No Delivery OTP challenge found for this order. Generate an OTP first.' });
    return;
  }

  const isPrimary = isVerifiedPrimaryAdminToken(decoded);
  const access = await verifyFirestoreOrderOrMemberAccess({
    bearer,
    uid: decoded.uid,
    orderId,
    shopId: row.shop_id || shopId,
    isPrimary,
  });

  if (!access.allowed || (!access.isShopMember && !isPrimary)) {
    res.status(403).json({ ok: false, error: 'Only an active member of this shop or Primary Admin can verify Delivery OTP.' });
    return;
  }

  const nowMs = Date.now();
  const nowUtc = new Date(nowMs).toISOString();
  const outcome = verifyOtpSubmission(row, otp, nowMs);

  db.prepare(`
    UPDATE delivery_otp_challenges
    SET status = ?,
        attempts = ?,
        locked_until_ms = ?,
        verified_by_uid = CASE WHEN ? IN ('verified', 'overridden') AND verified_by_uid = '' THEN ? ELSE verified_by_uid END,
        verified_at_utc = CASE WHEN ? IN ('verified', 'overridden') AND verified_at_utc = '' THEN ? ELSE verified_at_utc END,
        updated_at_utc = ?
    WHERE order_id = ?
  `).run(
    outcome.nextStatus,
    outcome.nextAttempts,
    outcome.nextLockedUntilMs,
    outcome.nextStatus,
    decoded.uid,
    outcome.nextStatus,
    nowUtc,
    nowUtc,
    orderId
  );

  if (!outcome.ok) {
    logOtpSecurityEvent({
      eventType: outcome.code === 'locked' ? 'DELIVERY_OTP_LOCKED' : 'DELIVERY_OTP_FAILED',
      actorUid: decoded.uid,
      actorRole: isPrimary ? 'super_admin' : 'shop_member',
      identifier: orderId,
      severity: outcome.code === 'locked' ? 'critical' : 'warning',
      details: `${outcome.message} (attempt=${outcome.nextAttempts})`,
    });
    const statusCode = outcome.code === 'locked' ? 429 : 400;
    res.status(statusCode).json({
      ok: false,
      code: outcome.code,
      status: outcome.nextStatus,
      attempts: outcome.nextAttempts,
      remainingAttempts: outcome.remainingAttempts,
      lockedUntilMs: outcome.nextLockedUntilMs,
      error: outcome.message,
    });
    return;
  }

  logOtpSecurityEvent({
    eventType: 'DELIVERY_OTP_VERIFIED',
    actorUid: decoded.uid,
    actorRole: isPrimary ? 'super_admin' : 'shop_member',
    identifier: orderId,
    details: `Delivery OTP verified for order ${orderId} at ${nowUtc}`,
  });

  res.json({
    ok: true,
    code: outcome.code,
    status: outcome.nextStatus,
    verifiedAtUtc: row.verified_at_utc || nowUtc,
    verifiedByUid: decoded.uid,
    message: outcome.message,
  });
});

ordersRouter.post('/delivery-otp/admin-override', async (req: Request, res: Response) => {
  const decoded = await authenticateBearer(req);
  if (!isVerifiedPrimaryAdminToken(decoded)) {
    res.status(403).json({ error: 'Restricted strictly to Primary Super Admin.' });
    return;
  }

  const orderId = String(req.body?.orderId || '').trim();
  const shopId = String(req.body?.shopId || '').trim();
  const customerUid = String(req.body?.customerUid || '').trim();
  const reason = String(req.body?.reason || '').trim();

  if (!orderId || reason.length < 5) {
    res.status(400).json({ error: 'orderId and a detailed audit reason (min 5 characters) are required.' });
    return;
  }

  const nowMs = Date.now();
  const nowUtc = new Date(nowMs).toISOString();

  db.prepare(`
    INSERT INTO delivery_otp_challenges (
      order_id, shop_id, customer_uid, otp_hash, salt, otp_encrypted, otp_last2,
      expires_at_ms, attempts, max_attempts, locked_until_ms, status,
      verified_by_uid, override_reason, override_by_uid, verified_at_utc, created_at_utc, updated_at_utc
    ) VALUES (?, ?, ?, '', '', '', '', ?, 0, ?, 0, 'overridden', ?, ?, ?, ?, ?, ?)
    ON CONFLICT(order_id) DO UPDATE SET
      status = 'overridden',
      override_reason = excluded.override_reason,
      override_by_uid = excluded.override_by_uid,
      verified_by_uid = excluded.verified_by_uid,
      verified_at_utc = excluded.verified_at_utc,
      updated_at_utc = excluded.updated_at_utc
  `).run(
    orderId,
    shopId,
    customerUid,
    nowMs,
    DELIVERY_OTP_MAX_ATTEMPTS,
    decoded!.uid,
    reason.slice(0, 300),
    decoded!.uid,
    nowUtc,
    nowUtc,
    nowUtc
  );

  logOtpSecurityEvent({
    eventType: 'DELIVERY_OTP_ADMIN_OVERRIDE',
    actorUid: decoded!.uid,
    actorRole: 'primary_super_admin',
    identifier: orderId,
    severity: 'warning',
    details: `Primary Super Admin overrode Delivery OTP for order ${orderId}. Reason: ${reason}`,
  });

  res.json({
    ok: true,
    orderId,
    status: 'overridden',
    verifiedAtUtc: nowUtc,
    overrideByUid: decoded!.uid,
    overrideReason: reason,
  });
});

ordersRouter.get('/delivery-otp/logs', async (req: Request, res: Response) => {
  const authHeader = req.headers.authorization || '';
  const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  const check = await verifySuperAdminPermission(bearer, 'canViewAuditLogs');
  if (!check.allowed) {
    res.status(bearer ? 403 : 401).json({ error: check.reason || 'Super Admin access required.' });
    return;
  }

  const challenges = db
    .prepare(
      `SELECT order_id, shop_id, customer_uid, otp_last2, expires_at_ms, attempts, max_attempts,
              locked_until_ms, status, verified_by_uid, override_reason, override_by_uid, verified_at_utc, updated_at_utc
       FROM delivery_otp_challenges
       ORDER BY updated_at_utc DESC
       LIMIT 60`
    )
    .all();

  const auditLogs = db
    .prepare(
      `SELECT * FROM security_audit_logs
       WHERE event_type LIKE 'DELIVERY_OTP_%'
       ORDER BY created_at_utc DESC
       LIMIT 80`
    )
    .all();

  res.json({ ok: true, challenges, auditLogs });
});
