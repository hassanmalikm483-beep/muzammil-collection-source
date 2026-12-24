import nodemailer from 'nodemailer';
import type { Request } from 'express';

export function isEmailDeliveryConfigured(): boolean {
  const host = process.env.SMTP_HOST?.trim();
  const user = process.env.SMTP_USER?.trim();
  const pass = process.env.SMTP_PASS?.trim();
  return Boolean(host && user && pass);
}

export function getPublicBaseUrl(req: Request): string {
  const configured = process.env.APP_URL?.trim();
  if (configured && configured !== 'MY_APP_URL' && /^https?:\/\/[a-zA-Z0-9.-]+(:\d+)?(\/.*)?$/.test(configured)) {
    return configured.replace(/\/+$/, '');
  }
  const forwardedProto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim();
  const proto = forwardedProto === 'https' || req.secure ? 'https' : 'http';
  const rawHost = String(req.headers['x-forwarded-host'] || req.headers.host || 'localhost:3000').split(',')[0].trim();
  const safeHost = /^[a-zA-Z0-9.-]+(:\d+)?$/.test(rawHost) ? rawHost : 'localhost:3000';
  return `${proto}://${safeHost}`;
}

function createTransporter() {
  const host = process.env.SMTP_HOST!.trim();
  const port = Number(process.env.SMTP_PORT || 587);
  const secure = process.env.SMTP_SECURE === 'true' || port === 465;
  const user = process.env.SMTP_USER!.trim();
  const pass = process.env.SMTP_PASS!.trim();

  return nodemailer.createTransport({
    host,
    port,
    secure,
    auth: { user, pass },
  });
}

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export async function sendVerificationEmail(params: {
  to: string;
  name: string;
  verifyUrl: string;
  shopName?: string;
}): Promise<void> {
  if (!isEmailDeliveryConfigured()) {
    throw new Error('SMTP email delivery is not configured.');
  }
  const from = process.env.SMTP_FROM?.trim() || process.env.SMTP_USER!.trim();
  const shop = params.shopName || 'MUZAMMIL COLLECTION';
  const transporter = createTransporter();

  await transporter.sendMail({
    from: `"${shop}" <${from}>`,
    to: params.to,
    subject: `Verify your email — ${shop}`,
    text: `Hello ${params.name},\n\nThank you for creating an account with ${shop}.\nPlease verify your email address by opening the link below (valid for 24 hours):\n\n${params.verifyUrl}\n\nIf you did not create this account, you can ignore this email.\n`,
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 540px; margin: 0 auto; background: #ffffff; border: 1px solid #e2e8f0; border-radius: 12px; overflow: hidden;">
        <div style="background: #0F172A; padding: 20px 24px; color: #D4AF37;">
          <h2 style="margin: 0; font-size: 18px;">${escapeHtml(shop)}</h2>
          <p style="margin: 4px 0 0; font-size: 12px; color: #cbd5e1;">Shop Management System</p>
        </div>
        <div style="padding: 24px; color: #0f172a; font-size: 14px; line-height: 1.6;">
          <p>Hello <strong>${escapeHtml(params.name)}</strong>,</p>
          <p>Thank you for registering an account with ${escapeHtml(shop)}. Please verify your email address to activate your login:</p>
          <p style="margin: 24px 0;">
            <a href="${escapeHtml(params.verifyUrl)}" style="background: #0F172A; color: #D4AF37; padding: 12px 22px; text-decoration: none; border-radius: 8px; font-weight: bold; display: inline-block;">
              Verify Email Address
            </a>
          </p>
          <p style="font-size: 12px; color: #64748b;">This link expires in 24 hours. If you did not request this account, you can safely ignore this message.</p>
        </div>
      </div>
    `,
  });
}

export async function sendPasswordResetEmail(params: {
  to: string;
  name: string;
  resetUrl: string;
  shopName?: string;
}): Promise<void> {
  if (!isEmailDeliveryConfigured()) {
    throw new Error('SMTP email delivery is not configured.');
  }
  const from = process.env.SMTP_FROM?.trim() || process.env.SMTP_USER!.trim();
  const shop = params.shopName || 'MUZAMMIL COLLECTION';
  const transporter = createTransporter();

  await transporter.sendMail({
    from: `"${shop}" <${from}>`,
    to: params.to,
    subject: `Reset your password — ${shop}`,
    text: `Hello ${params.name},\n\nWe received a request to reset your password for ${shop}.\nOpen the link below to set a new password (expires in 30 minutes):\n\n${params.resetUrl}\n\nIf you did not request a password reset, you can safely ignore this email.\n`,
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 540px; margin: 0 auto; background: #ffffff; border: 1px solid #e2e8f0; border-radius: 12px; overflow: hidden;">
        <div style="background: #0F172A; padding: 20px 24px; color: #D4AF37;">
          <h2 style="margin: 0; font-size: 18px;">${escapeHtml(shop)}</h2>
          <p style="margin: 4px 0 0; font-size: 12px; color: #cbd5e1;">Password Reset Request</p>
        </div>
        <div style="padding: 24px; color: #0f172a; font-size: 14px; line-height: 1.6;">
          <p>Hello <strong>${escapeHtml(params.name)}</strong>,</p>
          <p>We received a request to reset the password for your ${escapeHtml(shop)} account. Click the button below to choose a new password:</p>
          <p style="margin: 24px 0;">
            <a href="${escapeHtml(params.resetUrl)}" style="background: #0F172A; color: #D4AF37; padding: 12px 22px; text-decoration: none; border-radius: 8px; font-weight: bold; display: inline-block;">
              Reset Password
            </a>
          </p>
          <p style="font-size: 12px; color: #64748b;">This link expires in 30 minutes and can only be used once. If you did not request this, your password remains unchanged.</p>
        </div>
      </div>
    `,
  });
}
