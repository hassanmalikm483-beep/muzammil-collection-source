import crypto from 'node:crypto';
import { Router } from 'express';
import { db, logAudit, runInTransaction } from '../db.ts';
import {
  ADMIN_PERMISSIONS,
  clearSessionCookie,
  DEFAULT_EMPLOYEE_PERMISSIONS,
  hashPassword,
  parseCookie,
  parseUserRow,
  requireAuth,
  SESSION_COOKIE_NAME,
  setSessionCookie,
  signAuthToken,
  validatePasswordStrength,
  verifyAuthToken,
  verifyPassword,
  type AuthenticatedRequest,
} from '../auth.ts';
import { getPublicBaseUrl, isEmailDeliveryConfigured, sendPasswordResetEmail, sendVerificationEmail } from '../mailer.ts';
import { generateId, getKarachiNow } from '../time.ts';

export const authRouter = Router();

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function hashOpaqueToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken).digest('hex');
}

function deriveUniqueUsername(email: string, preferredUsername?: string): string {
  const rawBase = (preferredUsername || email.split('@')[0] || 'user')
    .toLowerCase()
    .replace(/[^a-z0-9._-]/g, '.')
    .replace(/\.+/g, '.')
    .replace(/^\.|\.$/g, '');
  const base = rawBase.length >= 3 ? rawBase.slice(0, 24) : `user${rawBase || 'mc'}`;
  let candidate = base;
  let counter = 1;
  while (db.prepare('SELECT id FROM users WHERE lower(username) = ?').get(candidate)) {
    candidate = `${base.slice(0, 20)}${counter}`;
    counter++;
  }
  return candidate;
}

authRouter.get('/status', (_req, res) => {
  const adminCountRow = db
    .prepare("SELECT COUNT(*) as cnt FROM users WHERE role = 'admin'")
    .get() as { cnt: number };
  const settings = db
    .prepare('SELECT shop_name, designer_name, default_language, logo_url FROM settings WHERE id = 1')
    .get() as Record<string, unknown> | undefined;

  res.json({
    needsSetup: Number(adminCountRow.cnt) === 0,
    emailConfigured: isEmailDeliveryConfigured(),
    envPasscodeConfigured: Boolean(process.env.ADMIN_PASSCODE && process.env.ADMIN_PASSCODE.trim().length > 0),
    shopName: settings?.shop_name ?? 'MUZAMMIL COLLECTION',
    designerName: settings?.designer_name ?? 'Malik Hassan Ayub',
    defaultLanguage: settings?.default_language ?? 'en',
    logoUrl: settings?.logo_url ?? '/src/assets/images/muzammil_brand_emblem_1796542935875.jpg',
  });
});

authRouter.post('/setup-admin', (req, res) => {
  const { name, username, email, password, confirmPassword } = req.body ?? {};
  const cleanName = typeof name === 'string' ? name.trim() : '';
  const cleanEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
  const cleanPassword = typeof password === 'string' ? password : '';
  const cleanConfirm = typeof confirmPassword === 'string' ? confirmPassword : cleanPassword;

  if (!cleanName || cleanName.length < 2) {
    res.status(400).json({ error: 'Full name is required (at least 2 characters).' });
    return;
  }
  if (!cleanEmail || !EMAIL_REGEX.test(cleanEmail)) {
    res.status(400).json({ error: 'A valid email address is required for administrator recovery and security.' });
    return;
  }
  if (confirmPassword !== undefined && cleanPassword !== cleanConfirm) {
    res.status(400).json({ error: 'Password and Confirm Password do not match.' });
    return;
  }
  const strengthError = validatePasswordStrength(cleanPassword);
  if (strengthError) {
    res.status(400).json({ error: strengthError });
    return;
  }

  const preferredUser = typeof username === 'string' && username.trim() ? username.trim().toLowerCase() : undefined;
  if (preferredUser && (preferredUser.length < 3 || !/^[a-z0-9._-]+$/.test(preferredUser))) {
    res.status(400).json({ error: 'Username must be at least 3 characters (letters, numbers, ., _, -).' });
    return;
  }

  try {
    const result = runInTransaction(() => {
      const existingAdmin = db
        .prepare("SELECT COUNT(*) as cnt FROM users WHERE role = 'admin'")
        .get() as { cnt: number };

      if (Number(existingAdmin.cnt) > 0) {
        return { conflict: true as const };
      }

      const finalUsername = deriveUniqueUsername(cleanEmail, preferredUser);
      const id = generateId();
      const now = getKarachiNow().isoKarachi;
      const pwHash = hashPassword(cleanPassword);

      db.prepare(`
        INSERT INTO users (
          id, name, username, email, password_hash, role, is_active,
          email_verified, email_verification_sent_at,
          max_discount_pct, max_discount_fixed, permissions_json, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, 'admin', 1, 1, '', 100, 99999999, ?, ?, ?)
      `).run(id, cleanName, finalUsername, cleanEmail, pwHash, JSON.stringify(ADMIN_PERMISSIONS), now, now);

      logAudit('ADMIN_INITIALIZED', 'user', id, `Initial admin account created for ${cleanEmail}`, id, cleanName);

      const userRow = db.prepare('SELECT * FROM users WHERE id = ?').get(id) as Record<string, unknown>;
      const user = parseUserRow(userRow);
      const token = signAuthToken(user.id, 'admin');
      return { conflict: false as const, user, token };
    });

    if (result.conflict) {
      res.status(409).json({ error: 'Admin account already initialized. Please sign in.' });
      return;
    }

    setSessionCookie(req, res, result.token);
    const settings = db.prepare('SELECT * FROM settings WHERE id = 1').get();
    res.status(201).json({ token: result.token, user: result.user, settings });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to initialize admin.' });
  }
});

authRouter.post('/register', async (req, res) => {
  const { name, email, password, confirmPassword } = req.body ?? {};
  const cleanName = typeof name === 'string' ? name.trim() : '';
  const cleanEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
  const cleanPassword = typeof password === 'string' ? password : '';
  const cleanConfirm = typeof confirmPassword === 'string' ? confirmPassword : '';

  const adminCountRow = db
    .prepare("SELECT COUNT(*) as cnt FROM users WHERE role = 'admin'")
    .get() as { cnt: number };
  if (Number(adminCountRow.cnt) === 0) {
    res.status(400).json({ error: 'Please initialize the primary shop administrator account first.' });
    return;
  }

  if (!cleanName || cleanName.length < 2) {
    res.status(400).json({ error: 'Full name is required (at least 2 characters).' });
    return;
  }
  if (!cleanEmail || !EMAIL_REGEX.test(cleanEmail)) {
    res.status(400).json({ error: 'Please enter a valid email address.' });
    return;
  }
  if (cleanPassword !== cleanConfirm) {
    res.status(400).json({ error: 'Password and Confirm Password do not match.' });
    return;
  }
  const strengthError = validatePasswordStrength(cleanPassword);
  if (strengthError) {
    res.status(400).json({ error: strengthError });
    return;
  }

  const existingEmail = db
    .prepare('SELECT id FROM users WHERE lower(email) = ? LIMIT 1')
    .get(cleanEmail);
  if (existingEmail) {
    res.status(409).json({ error: 'An account with this email address already exists.' });
    return;
  }

  const emailConfigured = isEmailDeliveryConfigured();
  const rawToken = crypto.randomBytes(32).toString('hex');
  const tokenHash = hashOpaqueToken(rawToken);

  try {
    const created = runInTransaction(() => {
      const id = generateId();
      const username = deriveUniqueUsername(cleanEmail);
      const now = getKarachiNow().isoKarachi;
      const pwHash = hashPassword(cleanPassword);

      db.prepare(`
        INSERT INTO users (
          id, name, username, email, password_hash, role, is_active,
          email_verified, email_verification_sent_at,
          max_discount_pct, max_discount_fixed, permissions_json, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, 'employee', 1, ?, ?, 10, 1000, ?, ?, ?)
      `).run(
        id,
        cleanName,
        username,
        cleanEmail,
        pwHash,
        0,
        emailConfigured ? now : '',
        JSON.stringify(DEFAULT_EMPLOYEE_PERMISSIONS),
        now,
        now
      );

      if (emailConfigured) {
        db.prepare(`
          INSERT INTO auth_tokens (id, user_id, purpose, token_hash, expires_at, used_at, created_at)
          VALUES (?, ?, 'email_verify', ?, ?, '', ?)
        `).run(generateId(), id, tokenHash, Date.now() + 1000 * 60 * 60 * 24, now);
      }

      logAudit('USER_REGISTERED', 'user', id, `New account registered for ${cleanEmail}`, id, cleanName);
      const row = db.prepare('SELECT * FROM users WHERE id = ?').get(id) as Record<string, unknown>;
      return parseUserRow(row);
    });

    if (emailConfigured) {
      const settingsRow = db.prepare('SELECT shop_name FROM settings WHERE id = 1').get() as { shop_name?: string } | undefined;
      const verifyUrl = `${getPublicBaseUrl(req)}/?verify_token=${encodeURIComponent(rawToken)}`;
      await sendVerificationEmail({
        to: cleanEmail,
        name: cleanName,
        verifyUrl,
        shopName: settingsRow?.shop_name,
      });

      res.status(201).json({
        requiresEmailVerification: true,
        emailSent: true,
        message: 'Account created! A verification email has been sent to your inbox. Please verify your email before signing in.',
      });
      return;
    }

    // SMTP not configured yet: be transparent and do NOT fake sending an email.
    const token = signAuthToken(created.id, created.role);
    setSessionCookie(req, res, token);
    const settings = db.prepare('SELECT * FROM settings WHERE id = 1').get();
    res.status(201).json({
      requiresEmailVerification: false,
      emailSent: false,
      token,
      user: created,
      settings,
      message: 'Account created. Note: Email verification delivery (SMTP) is not configured on the server yet.',
    });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to register account.' });
  }
});

authRouter.post('/verify-email', (req, res) => {
  const rawToken = typeof req.body?.token === 'string' ? req.body.token.trim() : '';
  if (!rawToken) {
    res.status(400).json({ error: 'Verification token is required.' });
    return;
  }

  const tokenHash = hashOpaqueToken(rawToken);
  const nowMs = Date.now();
  const nowIso = getKarachiNow().isoKarachi;

  const result = runInTransaction(() => {
    const tokenRow = db
      .prepare("SELECT * FROM auth_tokens WHERE token_hash = ? AND purpose = 'email_verify' LIMIT 1")
      .get(tokenHash) as Record<string, unknown> | undefined;

    if (!tokenRow || String(tokenRow.used_at || '') !== '' || Number(tokenRow.expires_at) < nowMs) {
      return { ok: false as const };
    }

    const userId = String(tokenRow.user_id);
    db.prepare('UPDATE auth_tokens SET used_at = ? WHERE id = ?').run(nowIso, String(tokenRow.id));
    db.prepare('UPDATE users SET email_verified = 1, updated_at = ? WHERE id = ?').run(nowIso, userId);

    const userRow = db.prepare('SELECT name FROM users WHERE id = ?').get(userId) as { name?: string } | undefined;
    logAudit('EMAIL_VERIFIED', 'user', userId, 'Email address verified via link', userId, userRow?.name || 'User');
    return { ok: true as const };
  });

  if (!result.ok) {
    res.status(400).json({ error: 'Verification link is invalid or has expired.' });
    return;
  }

  res.json({ ok: true, message: 'Email address verified successfully! You can now sign in.' });
});

authRouter.post('/resend-verification', async (req, res) => {
  const cleanEmail = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
  if (!cleanEmail || !EMAIL_REGEX.test(cleanEmail)) {
    res.status(400).json({ error: 'Please enter a valid email address.' });
    return;
  }

  if (!isEmailDeliveryConfigured()) {
    res.status(503).json({
      error: 'Email delivery (SMTP) is not configured on this server yet. Contact the administrator to configure SMTP credentials.',
    });
    return;
  }

  const userRow = db
    .prepare('SELECT * FROM users WHERE lower(email) = ? LIMIT 1')
    .get(cleanEmail) as Record<string, unknown> | undefined;

  if (userRow && Number(userRow.email_verified ?? 1) === 0 && Number(userRow.is_active) === 1) {
    const rawToken = crypto.randomBytes(32).toString('hex');
    const tokenHash = hashOpaqueToken(rawToken);
    const now = getKarachiNow().isoKarachi;
    const userId = String(userRow.id);

    runInTransaction(() => {
      db.prepare("UPDATE auth_tokens SET used_at = ? WHERE user_id = ? AND purpose = 'email_verify' AND used_at = ''").run(
        now,
        userId
      );
      db.prepare(`
        INSERT INTO auth_tokens (id, user_id, purpose, token_hash, expires_at, used_at, created_at)
        VALUES (?, ?, 'email_verify', ?, ?, '', ?)
      `).run(generateId(), userId, tokenHash, Date.now() + 1000 * 60 * 60 * 24, now);
      db.prepare('UPDATE users SET email_verification_sent_at = ? WHERE id = ?').run(now, userId);
    });

    const settingsRow = db.prepare('SELECT shop_name FROM settings WHERE id = 1').get() as { shop_name?: string } | undefined;
    const verifyUrl = `${getPublicBaseUrl(req)}/?verify_token=${encodeURIComponent(rawToken)}`;
    await sendVerificationEmail({
      to: cleanEmail,
      name: String(userRow.name),
      verifyUrl,
      shopName: settingsRow?.shop_name,
    });
  }

  res.json({
    ok: true,
    message: 'If an unverified account exists for that email address, a new verification link has been sent.',
  });
});

authRouter.post('/login', (req, res) => {
  const { email, username, password, rememberMe } = req.body ?? {};
  const rawIdentifier = typeof email === 'string' && email.trim() ? email : username;
  const identifier = typeof rawIdentifier === 'string' ? rawIdentifier.trim().toLowerCase() : '';
  const pw = typeof password === 'string' ? password : '';
  const remember = Boolean(rememberMe);

  if (!identifier || !pw) {
    res.status(400).json({ error: 'Email address and password are required.' });
    return;
  }

  const userRow = db
    .prepare('SELECT * FROM users WHERE lower(email) = ? OR lower(username) = ? LIMIT 1')
    .get(identifier, identifier) as Record<string, unknown> | undefined;

  if (!userRow) {
    res.status(401).json({ error: 'Invalid email address or password.' });
    return;
  }

  if (Number(userRow.is_active) !== 1) {
    res.status(403).json({ error: 'This account has been deactivated. Contact the shop administrator.' });
    return;
  }

  const envPasscode = process.env.ADMIN_PASSCODE?.trim();
  const isEnvAdminOverride =
    userRow.role === 'admin' && envPasscode && envPasscode.length > 0 && pw === envPasscode;

  if (!isEnvAdminOverride && !verifyPassword(pw, String(userRow.password_hash))) {
    res.status(401).json({ error: 'Invalid email address or password.' });
    return;
  }

  if (isEmailDeliveryConfigured() && Number(userRow.email_verified ?? 1) !== 1) {
    res.status(403).json({
      error: 'Please verify your email address before signing in. Check your inbox or request a new verification link.',
      code: 'EMAIL_NOT_VERIFIED',
    });
    return;
  }

  const user = parseUserRow(userRow);
  const token = signAuthToken(user.id, user.role, remember);
  setSessionCookie(req, res, token, remember);
  logAudit('LOGIN', 'auth', user.id, `${user.role} signed in (${user.email || user.username})`, user.id, user.name);
  const settings = db.prepare('SELECT * FROM settings WHERE id = 1').get();

  res.json({ token, user, settings });
});

authRouter.post('/forgot-password', async (req, res) => {
  const cleanEmail = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
  if (!cleanEmail || !EMAIL_REGEX.test(cleanEmail)) {
    res.status(400).json({ error: 'Please enter a valid email address.' });
    return;
  }

  if (!isEmailDeliveryConfigured()) {
    res.status(503).json({
      error:
        'Password reset emails cannot be sent yet because SMTP email delivery is not configured on the server. Configure SMTP_HOST, SMTP_USER, and SMTP_PASS in server Secrets to enable Forgot Password emails.',
    });
    return;
  }

  try {
    const userRow = db
      .prepare('SELECT * FROM users WHERE lower(email) = ? AND is_active = 1 LIMIT 1')
      .get(cleanEmail) as Record<string, unknown> | undefined;

    if (userRow) {
      const userId = String(userRow.id);
      const rawToken = crypto.randomBytes(32).toString('hex');
      const tokenHash = hashOpaqueToken(rawToken);
      const now = getKarachiNow().isoKarachi;

      runInTransaction(() => {
        db.prepare(
          "UPDATE auth_tokens SET used_at = ? WHERE user_id = ? AND purpose = 'password_reset' AND used_at = ''"
        ).run(now, userId);

        db.prepare(`
          INSERT INTO auth_tokens (id, user_id, purpose, token_hash, expires_at, used_at, created_at)
          VALUES (?, ?, 'password_reset', ?, ?, '', ?)
        `).run(generateId(), userId, tokenHash, Date.now() + 1000 * 60 * 30, now);
      });

      const settingsRow = db.prepare('SELECT shop_name FROM settings WHERE id = 1').get() as { shop_name?: string } | undefined;
      const resetUrl = `${getPublicBaseUrl(req)}/?reset_token=${encodeURIComponent(rawToken)}`;

      await sendPasswordResetEmail({
        to: cleanEmail,
        name: String(userRow.name),
        resetUrl,
        shopName: settingsRow?.shop_name,
      });

      logAudit('PASSWORD_RESET_REQUESTED', 'auth', userId, 'Password reset email dispatched', userId, String(userRow.name));
    }

    // Never reveal whether an email address is registered
    res.json({
      ok: true,
      message: 'If an account is registered with that email address, a password reset link has been sent.',
    });
  } catch (err) {
    res.status(500).json({
      error: err instanceof Error ? `Failed to send password reset email: ${err.message}` : 'Failed to send reset email.',
    });
  }
});

authRouter.get('/verify-reset-token', (req, res) => {
  const rawToken = typeof req.query.token === 'string' ? req.query.token.trim() : '';
  if (!rawToken) {
    res.status(400).json({ valid: false, error: 'Reset token is missing.' });
    return;
  }
  const tokenHash = hashOpaqueToken(rawToken);
  const row = db
    .prepare("SELECT id, expires_at, used_at FROM auth_tokens WHERE token_hash = ? AND purpose = 'password_reset' LIMIT 1")
    .get(tokenHash) as { id: string; expires_at: number; used_at: string } | undefined;

  if (!row || row.used_at !== '' || Number(row.expires_at) < Date.now()) {
    res.status(400).json({ valid: false, error: 'This password reset link is invalid or has expired.' });
    return;
  }

  res.json({ valid: true });
});

authRouter.post('/reset-password', (req, res) => {
  const { token, newPassword, confirmPassword } = req.body ?? {};
  const rawToken = typeof token === 'string' ? token.trim() : '';
  const pw = typeof newPassword === 'string' ? newPassword : '';
  const confirm = typeof confirmPassword === 'string' ? confirmPassword : '';

  if (!rawToken) {
    res.status(400).json({ error: 'Password reset token is required.' });
    return;
  }
  if (pw !== confirm) {
    res.status(400).json({ error: 'New password and Confirm Password do not match.' });
    return;
  }
  const strengthError = validatePasswordStrength(pw);
  if (strengthError) {
    res.status(400).json({ error: strengthError });
    return;
  }

  const tokenHash = hashOpaqueToken(rawToken);
  const nowMs = Date.now();
  const nowIso = getKarachiNow().isoKarachi;

  try {
    const result = runInTransaction(() => {
      const tokenRow = db
        .prepare("SELECT * FROM auth_tokens WHERE token_hash = ? AND purpose = 'password_reset' LIMIT 1")
        .get(tokenHash) as Record<string, unknown> | undefined;

      if (!tokenRow || String(tokenRow.used_at || '') !== '' || Number(tokenRow.expires_at) < nowMs) {
        return { ok: false as const };
      }

      const userId = String(tokenRow.user_id);
      const userRow = db.prepare('SELECT id, name, is_active FROM users WHERE id = ?').get(userId) as
        | { id: string; name: string; is_active: number }
        | undefined;
      if (!userRow || Number(userRow.is_active) !== 1) {
        return { ok: false as const };
      }

      db.prepare('UPDATE users SET password_hash = ?, email_verified = 1, updated_at = ? WHERE id = ?').run(
        hashPassword(pw),
        nowIso,
        userId
      );
      db.prepare("UPDATE auth_tokens SET used_at = ? WHERE user_id = ? AND purpose = 'password_reset' AND used_at = ''").run(
        nowIso,
        userId
      );

      logAudit('PASSWORD_RESET', 'user', userId, 'Password securely reset via email verification token', userId, userRow.name);
      return { ok: true as const };
    });

    if (!result.ok) {
      res.status(400).json({ error: 'This password reset link is invalid or has expired.' });
      return;
    }

    clearSessionCookie(req, res);
    res.json({
      ok: true,
      message: 'Your password has been reset successfully. You can now sign in with your new password.',
    });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to reset password.' });
  }
});

authRouter.get('/me', requireAuth, (req: AuthenticatedRequest, res) => {
  const settings = db.prepare('SELECT * FROM settings WHERE id = 1').get();
  res.json({ user: req.user, settings });
});

authRouter.post('/change-password', requireAuth, (req: AuthenticatedRequest, res) => {
  const { currentPassword, newPassword } = req.body ?? {};
  if (typeof currentPassword !== 'string' || typeof newPassword !== 'string') {
    res.status(400).json({ error: 'Current password and new password are required.' });
    return;
  }
  const strengthError = validatePasswordStrength(newPassword);
  if (strengthError) {
    res.status(400).json({ error: strengthError });
    return;
  }
  const userRow = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user!.id) as Record<string, unknown>;
  if (!verifyPassword(currentPassword, String(userRow.password_hash))) {
    res.status(400).json({ error: 'Current password is incorrect.' });
    return;
  }
  const now = getKarachiNow().isoKarachi;
  db.prepare('UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?').run(
    hashPassword(newPassword),
    now,
    req.user!.id
  );
  logAudit('PASSWORD_CHANGED', 'user', req.user!.id, 'User changed their password', req.user!.id, req.user!.name);
  res.json({ ok: true });
});

authRouter.post('/logout', (req, res) => {
  try {
    const authHeader = req.headers.authorization;
    const rawToken =
      authHeader && authHeader.startsWith('Bearer ')
        ? authHeader.slice(7).trim()
        : parseCookie(req.headers.cookie, SESSION_COOKIE_NAME) || '';
    if (rawToken) {
      const payload = verifyAuthToken(rawToken);
      if (payload) {
        const userRow = db.prepare('SELECT name, username FROM users WHERE id = ?').get(payload.uid) as
          | { name: string; username: string }
          | undefined;
        if (userRow) {
          logAudit('LOGOUT', 'auth', payload.uid, `${userRow.username} signed out`, payload.uid, userRow.name);
        }
      }
    }
  } catch {
    // ignore audit error on logout
  }
  clearSessionCookie(req, res);
  res.json({ ok: true });
});
