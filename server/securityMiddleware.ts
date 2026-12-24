import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { db } from './db.ts';

const DANGEROUS_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const MAX_SANITIZE_DEPTH = 24;

export function logSecurityMiddlewareEvent(input: {
  eventType: string;
  identifier?: string;
  ipAddress?: string;
  severity?: 'info' | 'warning' | 'critical';
  details: string;
}): void {
  try {
    db.prepare(
      `INSERT INTO security_audit_logs
       (id, event_type, actor_uid, actor_role, identifier, ip_address, severity, details, created_at_utc)
       VALUES (?, ?, '', '', ?, ?, ?, ?, ?)`
    ).run(
      `sec_${crypto.randomUUID()}`,
      input.eventType.slice(0, 80),
      String(input.identifier || '').slice(0, 160),
      String(input.ipAddress || '').slice(0, 64),
      input.severity || 'warning',
      input.details.slice(0, 800),
      new Date().toISOString()
    );
  } catch {
    // Non-blocking audit persistence
  }
}

export function extractRequestIp(req: Request): string {
  const fwd = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
  return (fwd || req.ip || req.socket?.remoteAddress || 'unknown').slice(0, 64);
}

/**
 * Recursively strips prototype-pollution keys (__proto__, constructor, prototype)
 * without mutating Object.prototype. Returns sanitized copy + flag if dangerous key was found.
 */
export function sanitizeStructuredInput<T>(
  input: T,
  depth = 0
): { value: T; strippedKeysCount: number } {
  if (depth > MAX_SANITIZE_DEPTH || input === null || typeof input !== 'object') {
    return { value: input, strippedKeysCount: 0 };
  }

  if (Array.isArray(input)) {
    let totalStripped = 0;
    const out = input.map((item) => {
      const res = sanitizeStructuredInput(item, depth + 1);
      totalStripped += res.strippedKeysCount;
      return res.value;
    });
    return { value: out as unknown as T, strippedKeysCount: totalStripped };
  }

  const out: Record<string, unknown> = {};
  let totalStripped = 0;
  for (const key of Object.keys(input as Record<string, unknown>)) {
    if (DANGEROUS_KEYS.has(key)) {
      totalStripped += 1;
      continue;
    }
    const rawVal = (input as Record<string, unknown>)[key];
    const nested = sanitizeStructuredInput(rawVal, depth + 1);
    totalStripped += nested.strippedKeysCount;
    out[key] = nested.value;
  }
  return { value: out as T, strippedKeysCount: totalStripped };
}

/**
 * Sets strong transport, MIME, referrer, and permission headers while keeping
 * iframe embedding and OAuth popups working properly.
 */
export function securityHeadersMiddleware(req: Request, res: Response, next: NextFunction): void {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('X-Permitted-Cross-Domain-Policies', 'none');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
  res.setHeader(
    'Permissions-Policy',
    'camera=(self), microphone=(self), geolocation=(), payment=(), usb=()'
  );

  const proto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim().toLowerCase();
  if (req.secure || proto === 'https') {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }
  next();
}

export function prototypePollutionGuardMiddleware(req: Request, _res: Response, next: NextFunction): void {
  let stripped = 0;
  if (req.body && typeof req.body === 'object') {
    const cleaned = sanitizeStructuredInput(req.body);
    req.body = cleaned.value;
    stripped += cleaned.strippedKeysCount;
  }
  if (req.query && typeof req.query === 'object') {
    const cleaned = sanitizeStructuredInput(req.query);
    for (const key of Object.keys(req.query)) {
      if (DANGEROUS_KEYS.has(key)) {
        delete (req.query as Record<string, unknown>)[key];
      }
    }
    Object.assign(req.query, cleaned.value);
    stripped += cleaned.strippedKeysCount;
  }
  if (stripped > 0) {
    logSecurityMiddlewareEvent({
      eventType: 'PROTOTYPE_POLLUTION_STRIPPED',
      ipAddress: extractRequestIp(req),
      severity: 'warning',
      details: `Stripped ${stripped} dangerous object key(s) from ${req.method} ${req.path}`,
    });
  }
  next();
}

export function isOriginAllowedForHost(originHeader: string, expectedHost: string): boolean {
  if (!originHeader || !expectedHost) return false;
  try {
    const parsed = new URL(originHeader);
    return parsed.host.toLowerCase() === expectedHost.toLowerCase();
  } catch {
    return false;
  }
}

export function apiOriginCsrfMiddleware(req: Request, res: Response, next: NextFunction): void {
  const method = req.method.toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') {
    next();
    return;
  }

  const host = String(req.headers['x-forwarded-host'] || req.headers.host || '')
    .split(',')[0]
    .trim();
  const origin = typeof req.headers.origin === 'string' ? req.headers.origin.trim() : '';
  const referer = typeof req.headers.referer === 'string' ? req.headers.referer.trim() : '';

  if (origin && host && !isOriginAllowedForHost(origin, host)) {
    logSecurityMiddlewareEvent({
      eventType: 'CSRF_ORIGIN_MISMATCH',
      ipAddress: extractRequestIp(req),
      severity: 'critical',
      details: `Blocked ${method} ${req.originalUrl}: Origin "${origin}" does not match host "${host}".`,
    });
    res.status(403).json({ error: 'Blocked cross-origin request.' });
    return;
  }

  if (!origin && referer && host && !isOriginAllowedForHost(referer, host)) {
    logSecurityMiddlewareEvent({
      eventType: 'CSRF_REFERER_MISMATCH',
      ipAddress: extractRequestIp(req),
      severity: 'critical',
      details: `Blocked ${method} ${req.originalUrl}: Referer "${referer}" does not match host "${host}".`,
    });
    res.status(403).json({ error: 'Blocked cross-origin request.' });
    return;
  }

  next();
}

interface RateBucket {
  count: number;
  resetAtMs: number;
}

export function createApiRateLimiter(options: {
  windowMs: number;
  maxRequests: number;
  keyPrefix: string;
  message?: string;
}) {
  const buckets = new Map<string, RateBucket>();

  return (req: Request, res: Response, next: NextFunction): void => {
    const now = Date.now();
    const ip = extractRequestIp(req);
    const key = `${options.keyPrefix}:${ip}`;

    if (buckets.size > 4000) {
      for (const [k, v] of buckets.entries()) {
        if (v.resetAtMs <= now) buckets.delete(k);
      }
    }

    const existing = buckets.get(key);
    if (!existing || existing.resetAtMs <= now) {
      buckets.set(key, { count: 1, resetAtMs: now + options.windowMs });
      next();
      return;
    }

    existing.count += 1;
    if (existing.count > options.maxRequests) {
      const retrySec = Math.max(1, Math.ceil((existing.resetAtMs - now) / 1000));
      res.setHeader('Retry-After', String(retrySec));
      if (existing.count === options.maxRequests + 1) {
        logSecurityMiddlewareEvent({
          eventType: 'API_RATE_LIMIT_EXCEEDED',
          ipAddress: ip,
          severity: 'warning',
          details: `Rate limit exceeded on ${options.keyPrefix} (${req.method} ${req.originalUrl}) from ${ip}`,
        });
      }
      res.status(429).json({
        error: options.message || 'Too many requests. Please wait a moment and try again.',
        retryAfterSeconds: retrySec,
      });
      return;
    }

    next();
  };
}

export function sanitizePublicErrorMessage(err: unknown, isProd: boolean): string {
  if (!isProd && err instanceof Error && err.message) {
    return err.message;
  }
  return 'Internal server error.';
}
