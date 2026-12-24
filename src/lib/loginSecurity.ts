export const RATE_LIMIT_ERROR_MESSAGE = 'Too many failed login attempts. Please try again later.';
const MAX_ATTEMPTS = 5;
const WINDOW_MS = 15 * 60 * 1000;
const BASE_LOCK_MS = 15 * 60 * 1000;
const ESCALATED_LOCK_MS = 60 * 60 * 1000;
const CAPTCHA_THRESHOLD = 3;
const STORAGE_PREFIX = 'mc_login_sec_v1_';

export interface LoginPreflightState {
  allowed: boolean;
  blocked: boolean;
  blockedUntilMs: number;
  retryAfterSeconds: number;
  failedCount: number;
  requiresCaptcha: boolean;
  lockoutLevel: number;
  captchaQuestion?: string;
  captchaToken?: string;
  localAnswer?: number;
  message: string;
}

interface LocalAttemptBucket {
  failureCount: number;
  windowStartMs: number;
  blockedUntilMs: number;
  lockoutLevel: number;
  lastAttemptMs: number;
}

function normalizeClientIdentifier(raw: string): string {
  const trimmed = String(raw || '').trim().toLowerCase();
  if (!trimmed) return 'anonymous';
  const digits = trimmed.replace(/\D/g, '');
  if (!trimmed.includes('@') && digits.length >= 10 && digits.length <= 15) {
    if (digits.startsWith('0092')) return digits.slice(2);
    if (digits.length === 12 && digits.startsWith('923')) return `0${digits.slice(2)}`;
    if (digits.length === 10 && digits.startsWith('3')) return `0${digits}`;
    return digits;
  }
  return trimmed;
}

function readLocalBucket(id: string): LocalAttemptBucket {
  if (typeof window === 'undefined') {
    return { failureCount: 0, windowStartMs: 0, blockedUntilMs: 0, lockoutLevel: 0, lastAttemptMs: 0 };
  }
  try {
    const raw = window.localStorage.getItem(`${STORAGE_PREFIX}${id}`);
    if (!raw) {
      return { failureCount: 0, windowStartMs: 0, blockedUntilMs: 0, lockoutLevel: 0, lastAttemptMs: 0 };
    }
    return JSON.parse(raw) as LocalAttemptBucket;
  } catch {
    return { failureCount: 0, windowStartMs: 0, blockedUntilMs: 0, lockoutLevel: 0, lastAttemptMs: 0 };
  }
}

function writeLocalBucket(id: string, bucket: LocalAttemptBucket): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(`${STORAGE_PREFIX}${id}`, JSON.stringify(bucket));
  } catch {
    // ignore storage quota errors
  }
}

function clearLocalBucket(id: string): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(`${STORAGE_PREFIX}${id}`);
  } catch {
    // ignore
  }
}

function buildLocalMathChallenge(): { captchaQuestion: string; localAnswer: number } {
  const a = 4 + Math.floor(Math.random() * 11);
  const b = 3 + Math.floor(Math.random() * 8);
  return {
    captchaQuestion: `Security Verification: What is ${a} + ${b}?`,
    localAnswer: a + b,
  };
}

function getLocalPreflight(identifier: string): LoginPreflightState {
  const key = normalizeClientIdentifier(identifier);
  const nowMs = Date.now();
  const bucket = readLocalBucket(key);

  if (bucket.blockedUntilMs > nowMs) {
    return {
      allowed: false,
      blocked: true,
      blockedUntilMs: bucket.blockedUntilMs,
      retryAfterSeconds: Math.max(1, Math.ceil((bucket.blockedUntilMs - nowMs) / 1000)),
      failedCount: bucket.failureCount,
      requiresCaptcha: true,
      lockoutLevel: bucket.lockoutLevel,
      message: RATE_LIMIT_ERROR_MESSAGE,
    };
  }

  const activeCount =
    bucket.windowStartMs > 0 && nowMs - bucket.windowStartMs <= WINDOW_MS ? bucket.failureCount : 0;
  const recentLockout = bucket.lockoutLevel > 0 && nowMs - bucket.lastAttemptMs <= 24 * 60 * 60 * 1000;
  const requiresCaptcha = activeCount >= CAPTCHA_THRESHOLD || recentLockout;
  const challenge = requiresCaptcha ? buildLocalMathChallenge() : null;

  return {
    allowed: true,
    blocked: false,
    blockedUntilMs: 0,
    retryAfterSeconds: 0,
    failedCount: activeCount,
    requiresCaptcha,
    lockoutLevel: recentLockout ? bucket.lockoutLevel : 0,
    ...(challenge ? challenge : {}),
    message: '',
  };
}

function recordLocalFailure(identifier: string): LoginPreflightState {
  const key = normalizeClientIdentifier(identifier);
  const nowMs = Date.now();
  const prev = readLocalBucket(key);

  if (prev.blockedUntilMs > nowMs) {
    return getLocalPreflight(identifier);
  }

  const sameWindow = prev.windowStartMs > 0 && nowMs - prev.windowStartMs <= WINDOW_MS;
  const recentLock = prev.lockoutLevel > 0 && nowMs - prev.lastAttemptMs <= 24 * 60 * 60 * 1000;
  const nextCount = (sameWindow ? prev.failureCount : 0) + 1;
  const nextWindowStart = sameWindow ? prev.windowStartMs : nowMs;
  const baseLevel = recentLock ? prev.lockoutLevel : 0;

  let nextBlocked = 0;
  let nextLevel = baseLevel;
  if (nextCount >= MAX_ATTEMPTS) {
    nextLevel = Math.min(2, baseLevel + 1);
    nextBlocked = nowMs + (nextLevel >= 2 ? ESCALATED_LOCK_MS : BASE_LOCK_MS);
  }

  writeLocalBucket(key, {
    failureCount: nextCount,
    windowStartMs: nextWindowStart,
    blockedUntilMs: nextBlocked,
    lockoutLevel: nextLevel,
    lastAttemptMs: nowMs,
  });

  return getLocalPreflight(identifier);
}

export async function checkLoginPreflight(identifier: string): Promise<LoginPreflightState> {
  const local = getLocalPreflight(identifier);
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3500);
    const resp = await fetch('/api/security/login-preflight', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier }),
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (resp.status === 429 || resp.ok) {
      const serverData = (await resp.json()) as LoginPreflightState;
      if (local.blocked && (!serverData.blocked || local.blockedUntilMs > serverData.blockedUntilMs)) {
        return local;
      }
      return serverData;
    }
  } catch {
    // Fallback cleanly for standalone Android APK / offline PWA
  }

  return local;
}

export async function verifyLoginCaptcha(input: {
  identifier: string;
  answer: string;
  captchaToken?: string;
  localAnswer?: number;
}): Promise<{ verified: boolean; error?: string; captchaQuestion?: string; captchaToken?: string; localAnswer?: number }> {
  if (input.captchaToken) {
    try {
      const resp = await fetch('/api/security/verify-captcha', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          identifier: input.identifier,
          answer: input.answer,
          captchaToken: input.captchaToken,
        }),
      });
      const data = (await resp.json()) as {
        verified?: boolean;
        error?: string;
        captchaQuestion?: string;
        captchaToken?: string;
      };
      if (resp.ok && data.verified) {
        return { verified: true };
      }
      return {
        verified: false,
        error: data.error || 'Verification answer is incorrect.',
        captchaQuestion: data.captchaQuestion,
        captchaToken: data.captchaToken,
      };
    } catch {
      // Fallback to local answer check
    }
  }

  if (typeof input.localAnswer === 'number') {
    if (Number(input.answer.trim()) === input.localAnswer) {
      return { verified: true };
    }
    const next = buildLocalMathChallenge();
    return {
      verified: false,
      error: 'Verification answer is incorrect. Please solve the new challenge.',
      captchaQuestion: next.captchaQuestion,
      localAnswer: next.localAnswer,
    };
  }

  return { verified: false, error: 'Verification challenge expired. Please try again.' };
}

export async function reportLoginFailure(
  identifier: string,
  reason = 'invalid_credentials'
): Promise<LoginPreflightState> {
  const local = recordLocalFailure(identifier);
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3500);
    const resp = await fetch('/api/security/login-failure', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier, reason }),
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (resp.status === 429 || resp.ok) {
      const serverData = (await resp.json()) as LoginPreflightState;
      if (local.blocked && (!serverData.blocked || local.blockedUntilMs > serverData.blockedUntilMs)) {
        return local;
      }
      return serverData;
    }
  } catch {
    // Fallback cleanly for Android APK / offline mode
  }
  return local;
}

export async function reportLoginSuccess(identifier: string, idToken: string): Promise<void> {
  const key = normalizeClientIdentifier(identifier);
  clearLocalBucket(key);

  try {
    await fetch('/api/security/login-success', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify({ identifier, idToken }),
    });
  } catch {
    // Non-blocking in APK/offline environments
  }
}

export async function verifyServerPrimaryAdminSession(
  idToken: string
): Promise<{ verified: boolean; isPrimarySuperAdmin: boolean } | null> {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4000);
    const resp = await fetch('/api/security/verify-session', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify({ idToken }),
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (!resp.ok) return null;
    const data = (await resp.json()) as { verified?: boolean; isPrimarySuperAdmin?: boolean };
    return {
      verified: Boolean(data.verified),
      isPrimarySuperAdmin: Boolean(data.isPrimarySuperAdmin),
    };
  } catch {
    return null;
  }
}
