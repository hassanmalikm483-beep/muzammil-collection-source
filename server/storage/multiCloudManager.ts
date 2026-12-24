import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { db } from '../db.ts';

export type StorageProviderId = 'firebase' | 'cloudflare_r2' | 'backblaze_b2' | 'supabase';

export type StorageFileCategory =
  | 'product_image'
  | 'product_video'
  | 'shop_logo'
  | 'customer_avatar'
  | 'order_document'
  | 'receipt'
  | 'complaint_evidence'
  | 'export_report'
  | 'backup'
  | 'general';

export type StorageVisibility = 'private' | 'public';

export interface ProviderFreeTierSpec {
  provider: StorageProviderId;
  displayName: string;
  freeStorageBytes: number;
  freeMonthlyUploadBytes: number;
  freeMonthlyDownloadBytes: number;
  egressNoteEn: string;
  egressNoteUr: string;
  overageUsdPerGbStorage: number;
  overageUsdPerGbEgress: number;
  defaultPriority: number;
  setupEnvVars: string[];
}

const GB = 1024 * 1024 * 1024;
// Conservative reference exchange rate for approximate PKR overage estimates only
const APPROX_USD_TO_PKR = 278;

export const PROVIDER_SPECS: Record<StorageProviderId, ProviderFreeTierSpec> = {
  cloudflare_r2: {
    provider: 'cloudflare_r2',
    displayName: 'Cloudflare R2',
    freeStorageBytes: 10 * GB,
    freeMonthlyUploadBytes: 10 * GB,
    freeMonthlyDownloadBytes: 50 * GB,
    egressNoteEn: 'Free tier: 10 GB storage, 1M writes/mo, 10M reads/mo, zero egress fees.',
    egressNoteUr: 'مفت پلان: 10 GB اسٹوریج، ماہانہ 10 لاکھ اپ لوڈ، 1 کروڑ ریڈز، ایگریس چارج صفر۔',
    overageUsdPerGbStorage: 0.015,
    overageUsdPerGbEgress: 0,
    defaultPriority: 1,
    setupEnvVars: ['R2_ACCOUNT_ID', 'R2_ACCESS_KEY_ID', 'R2_SECRET_ACCESS_KEY', 'R2_BUCKET_NAME'],
  },
  backblaze_b2: {
    provider: 'backblaze_b2',
    displayName: 'Backblaze B2',
    freeStorageBytes: 10 * GB,
    freeMonthlyUploadBytes: 10 * GB,
    freeMonthlyDownloadBytes: 30 * GB,
    egressNoteEn: 'Free tier: 10 GB storage, 1 GB/day free downloads (up to 3x storage/mo via partners).',
    egressNoteUr: 'مفت پلان: 10 GB اسٹوریج، روزانہ 1 GB مفت ڈاؤن لوڈ۔',
    overageUsdPerGbStorage: 0.006,
    overageUsdPerGbEgress: 0.01,
    defaultPriority: 2,
    setupEnvVars: ['B2_ENDPOINT', 'B2_REGION', 'B2_KEY_ID', 'B2_APPLICATION_KEY', 'B2_BUCKET_NAME'],
  },
  supabase: {
    provider: 'supabase',
    displayName: 'Supabase Storage',
    freeStorageBytes: 1 * GB,
    freeMonthlyUploadBytes: 2 * GB,
    freeMonthlyDownloadBytes: 2 * GB,
    egressNoteEn: 'Free tier: 1 GB storage, 2 GB monthly egress.',
    egressNoteUr: 'مفت پلان: 1 GB اسٹوریج، ماہانہ 2 GB ڈاؤن لوڈ لمٹ۔',
    overageUsdPerGbStorage: 0.021,
    overageUsdPerGbEgress: 0.09,
    defaultPriority: 3,
    setupEnvVars: ['SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY', 'SUPABASE_STORAGE_BUCKET'],
  },
  firebase: {
    provider: 'firebase',
    displayName: 'Firebase Storage (Existing)',
    freeStorageBytes: 5 * GB,
    freeMonthlyUploadBytes: 5 * GB,
    freeMonthlyDownloadBytes: 30 * GB,
    egressNoteEn: 'Spark free tier: 5 GB storage, 1 GB/day downloads (must be initialized in Console).',
    egressNoteUr: 'موجودہ فائر بیس اسٹوریج: 5 GB مفت اسٹوریج (پہلے کنسول میں فعال کرنا ضروری ہے)۔',
    overageUsdPerGbStorage: 0.026,
    overageUsdPerGbEgress: 0.12,
    defaultPriority: 4,
    setupEnvVars: ['firebase-applet-config.json (storageBucket initialized in Console)'],
  },
};

export const ALL_PROVIDER_IDS: StorageProviderId[] = [
  'cloudflare_r2',
  'backblaze_b2',
  'supabase',
  'firebase',
];

const ALLOWED_EXTENSIONS_BY_MIME: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'application/pdf': 'pdf',
  'text/csv': 'csv',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'xlsx',
  'video/mp4': 'mp4',
  'video/webm': 'webm',
  'video/quicktime': 'mov',
};

const MAX_UPLOAD_BYTES_BY_CATEGORY: Record<StorageFileCategory, number> = {
  product_image: 2 * 1024 * 1024,
  shop_logo: 2 * 1024 * 1024,
  customer_avatar: 2 * 1024 * 1024,
  order_document: 5 * 1024 * 1024,
  receipt: 5 * 1024 * 1024,
  complaint_evidence: 5 * 1024 * 1024,
  export_report: 10 * 1024 * 1024,
  backup: 20 * 1024 * 1024,
  product_video: 20 * 1024 * 1024,
  general: 5 * 1024 * 1024,
};

function currentMonthKey(): string {
  return new Date().toISOString().slice(0, 7); // YYYY-MM
}

export function sanitizePathSegment(raw: string, fallback = 'PLATFORM'): string {
  const cleaned = String(raw || '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .replace(/_+/g, '_')
    .slice(0, 64);
  return cleaned || fallback;
}

export function loadFirebaseBucketConfig(): { projectId: string; storageBucket: string; apiKey: string } {
  try {
    const cfgPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
    const raw = JSON.parse(fs.readFileSync(cfgPath, 'utf8')) as {
      projectId?: string;
      storageBucket?: string;
      apiKey?: string;
    };
    return {
      projectId: String(process.env.FIREBASE_PROJECT_ID || raw.projectId || '').trim(),
      storageBucket: String(raw.storageBucket || '').trim(),
      apiKey: String(raw.apiKey || '').trim(),
    };
  } catch {
    return { projectId: '', storageBucket: '', apiKey: '' };
  }
}

export function isProviderEnvConfigured(provider: StorageProviderId): boolean {
  switch (provider) {
    case 'cloudflare_r2':
      return Boolean(
        process.env.R2_ACCOUNT_ID?.trim() &&
          process.env.R2_ACCESS_KEY_ID?.trim() &&
          process.env.R2_SECRET_ACCESS_KEY?.trim() &&
          process.env.R2_BUCKET_NAME?.trim()
      );
    case 'backblaze_b2':
      return Boolean(
        process.env.B2_ENDPOINT?.trim() &&
          process.env.B2_REGION?.trim() &&
          process.env.B2_KEY_ID?.trim() &&
          process.env.B2_APPLICATION_KEY?.trim() &&
          process.env.B2_BUCKET_NAME?.trim()
      );
    case 'supabase':
      return Boolean(
        process.env.SUPABASE_URL?.trim() &&
          process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() &&
          process.env.SUPABASE_STORAGE_BUCKET?.trim()
      );
    case 'firebase': {
      const cfg = loadFirebaseBucketConfig();
      return Boolean(cfg.projectId && cfg.storageBucket);
    }
  }
}

export function ensureDefaultProviderConfigs(): void {
  const nowUtc = new Date().toISOString();
  const stmt = db.prepare(`
    INSERT OR IGNORE INTO storage_provider_configs (
      provider, enabled, priority, max_storage_bytes, max_monthly_upload_bytes,
      max_monthly_download_bytes, paid_upgrade_approved, billing_warning_sent_at, updated_by_uid, updated_at_utc
    ) VALUES (?, 1, ?, ?, ?, ?, 0, '', 'system', ?)
  `);
  for (const id of ALL_PROVIDER_IDS) {
    const spec = PROVIDER_SPECS[id];
    stmt.run(
      id,
      spec.defaultPriority,
      spec.freeStorageBytes,
      spec.freeMonthlyUploadBytes,
      spec.freeMonthlyDownloadBytes,
      nowUtc
    );
  }
}

export function writeStorageAuditLog(input: {
  eventType: string;
  provider?: string;
  fileId?: string;
  shopId?: string;
  actorUid?: string;
  severity?: 'info' | 'warning' | 'critical';
  titleEn: string;
  titleUr: string;
  messageEn: string;
  messageUr: string;
}): void {
  try {
    db.prepare(`
      INSERT INTO storage_audit_logs (
        id, event_type, provider, file_id, shop_id, actor_uid, severity,
        title_en, title_ur, message_en, message_ur, created_at_utc
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      `st_${crypto.randomUUID()}`,
      input.eventType.slice(0, 80),
      String(input.provider || '').slice(0, 40),
      String(input.fileId || '').slice(0, 80),
      String(input.shopId || '').slice(0, 64),
      String(input.actorUid || '').slice(0, 128),
      input.severity || 'info',
      input.titleEn.slice(0, 160),
      input.titleUr.slice(0, 200),
      input.messageEn.slice(0, 500),
      input.messageUr.slice(0, 600),
      new Date().toISOString()
    );
  } catch {
    // Non-blocking audit persistence
  }
}

export interface StoredFileRow {
  id: string;
  provider: StorageProviderId;
  object_key: string;
  shop_id: string;
  owner_uid: string;
  category: StorageFileCategory;
  original_filename: string;
  mime_type: string;
  size_bytes: number;
  sha256: string;
  visibility: StorageVisibility;
  public_url: string;
  backup_status: 'none' | 'pending' | 'verified' | 'failed';
  backup_provider: string;
  backup_object_key: string;
  backup_verified_at_utc: string;
  status: 'active' | 'migrating' | 'deleted';
  created_at_utc: string;
  updated_at_utc: string;
}

export interface ProviderConfigRow {
  provider: StorageProviderId;
  enabled: number;
  priority: number;
  max_storage_bytes: number;
  max_monthly_upload_bytes: number;
  max_monthly_download_bytes: number;
  paid_upgrade_approved: number;
  billing_warning_sent_at: string;
  updated_by_uid: string;
  updated_at_utc: string;
}

interface UsageMonthlyRow {
  bytes_uploaded: number;
  bytes_downloaded: number;
  uploads_count: number;
  downloads_count: number;
  failed_uploads_count: number;
  dedup_saved_bytes: number;
}

function getOrCreateMonthlyUsage(provider: StorageProviderId, monthKey = currentMonthKey()): UsageMonthlyRow {
  const row = db
    .prepare(
      `SELECT bytes_uploaded, bytes_downloaded, uploads_count, downloads_count, failed_uploads_count, dedup_saved_bytes
       FROM storage_usage_monthly WHERE month_key = ? AND provider = ?`
    )
    .get(monthKey, provider) as UsageMonthlyRow | undefined;
  if (row) return row;
  return {
    bytes_uploaded: 0,
    bytes_downloaded: 0,
    uploads_count: 0,
    downloads_count: 0,
    failed_uploads_count: 0,
    dedup_saved_bytes: 0,
  };
}

function bumpMonthlyUsage(
  provider: StorageProviderId,
  delta: Partial<UsageMonthlyRow>
): void {
  const monthKey = currentMonthKey();
  const nowUtc = new Date().toISOString();
  db.prepare(`
    INSERT INTO storage_usage_monthly (
      month_key, provider, bytes_uploaded, bytes_downloaded, uploads_count,
      downloads_count, failed_uploads_count, dedup_saved_bytes, updated_at_utc
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(month_key, provider) DO UPDATE SET
      bytes_uploaded = bytes_uploaded + excluded.bytes_uploaded,
      bytes_downloaded = bytes_downloaded + excluded.bytes_downloaded,
      uploads_count = uploads_count + excluded.uploads_count,
      downloads_count = downloads_count + excluded.downloads_count,
      failed_uploads_count = failed_uploads_count + excluded.failed_uploads_count,
      dedup_saved_bytes = dedup_saved_bytes + excluded.dedup_saved_bytes,
      updated_at_utc = excluded.updated_at_utc
  `).run(
    monthKey,
    provider,
    Math.max(0, delta.bytes_uploaded || 0),
    Math.max(0, delta.bytes_downloaded || 0),
    Math.max(0, delta.uploads_count || 0),
    Math.max(0, delta.downloads_count || 0),
    Math.max(0, delta.failed_uploads_count || 0),
    Math.max(0, delta.dedup_saved_bytes || 0),
    nowUtc
  );
}

function getProviderStoredBytes(provider: StorageProviderId): { bytes: number; fileCount: number } {
  const row = db
    .prepare(
      `SELECT COALESCE(SUM(size_bytes), 0) AS totalBytes, COUNT(*) AS cnt
       FROM storage_files WHERE provider = ? AND status = 'active'`
    )
    .get(provider) as { totalBytes?: number; cnt?: number } | undefined;
  return {
    bytes: Number(row?.totalBytes || 0),
    fileCount: Number(row?.cnt || 0),
  };
}

function getProviderBackupStats(provider: StorageProviderId): { verifiedCount: number; pendingCount: number; failedCount: number } {
  const row = db
    .prepare(
      `SELECT
         SUM(CASE WHEN backup_status = 'verified' THEN 1 ELSE 0 END) AS verifiedCount,
         SUM(CASE WHEN backup_status = 'pending' THEN 1 ELSE 0 END) AS pendingCount,
         SUM(CASE WHEN backup_status = 'failed' THEN 1 ELSE 0 END) AS failedCount
       FROM storage_files WHERE provider = ? AND status = 'active'`
    )
    .get(provider) as { verifiedCount?: number; pendingCount?: number; failedCount?: number } | undefined;
  return {
    verifiedCount: Number(row?.verifiedCount || 0),
    pendingCount: Number(row?.pendingCount || 0),
    failedCount: Number(row?.failedCount || 0),
  };
}

export function estimateMonthlyOveragePkr(params: {
  provider: StorageProviderId;
  storedBytes: number;
  monthlyDownloadBytes: number;
}): { usd: number; pkr: number; withinFreeTier: boolean } {
  const spec = PROVIDER_SPECS[params.provider];
  const overStorageGb = Math.max(0, (params.storedBytes - spec.freeStorageBytes) / GB);
  const overEgressGb = Math.max(0, (params.monthlyDownloadBytes - spec.freeMonthlyDownloadBytes) / GB);
  const usd =
    overStorageGb * spec.overageUsdPerGbStorage +
    overEgressGb * spec.overageUsdPerGbEgress;
  const roundedUsd = Number(usd.toFixed(4));
  const pkr = Math.round(roundedUsd * APPROX_USD_TO_PKR);
  return {
    usd: roundedUsd,
    pkr,
    withinFreeTier: overStorageGb === 0 && overEgressGb === 0,
  };
}

/**
 * Validates file buffer MIME type and magic bytes (never trusts client extension alone).
 * Blocks SVG, HTML, JS, PHP, and executable payloads.
 */
export function validateUploadedFileBuffer(params: {
  buffer: Buffer;
  mimeType: string;
  filename: string;
  category: StorageFileCategory;
}): { ok: boolean; mimeType: string; extension: string; errorEn?: string; errorUr?: string } {
  const normMime = String(params.mimeType || '').trim().toLowerCase();
  const ext = ALLOWED_EXTENSIONS_BY_MIME[normMime];
  if (!ext) {
    return {
      ok: false,
      mimeType: normMime,
      extension: '',
      errorEn: 'Unsupported file type. Allowed: JPG, PNG, WebP, PDF, CSV, XLSX, MP4, WebM, MOV.',
      errorUr: 'یہ فائل قسم معاون نہیں ہے۔ صرف JPG، PNG، WebP، PDF، CSV، XLSX، MP4، WebM یا MOV فائل اپ لوڈ کریں۔',
    };
  }
  const maxBytes = MAX_UPLOAD_BYTES_BY_CATEGORY[params.category] || 5 * 1024 * 1024;
  if (!params.buffer || params.buffer.length === 0) {
    return {
      ok: false,
      mimeType: normMime,
      extension: ext,
      errorEn: 'Empty file cannot be uploaded.',
      errorUr: 'خالی فائل اپ لوڈ نہیں کی جا سکتی۔',
    };
  }
  if (params.buffer.length > maxBytes) {
    const mb = (maxBytes / (1024 * 1024)).toFixed(0);
    return {
      ok: false,
      mimeType: normMime,
      extension: ext,
      errorEn: `File exceeds the ${mb} MB limit for ${params.category}.`,
      errorUr: `فائل کا سائز ${mb} MB کی مقررہ حد سے زیادہ ہے۔`,
    };
  }

  // Magic-byte signature checks
  const b = params.buffer;
  const startsWith = (bytes: number[]) =>
    b.length >= bytes.length && bytes.every((v, i) => b[i] === v);

  if (normMime === 'image/jpeg' && !startsWith([0xff, 0xd8, 0xff])) {
    return {
      ok: false,
      mimeType: normMime,
      extension: ext,
      errorEn: 'Invalid JPEG image header.',
      errorUr: 'تصویر کی فائل درست JPEG فارمیٹ میں نہیں ہے۔',
    };
  }
  if (normMime === 'image/png' && !startsWith([0x89, 0x50, 0x4e, 0x47])) {
    return {
      ok: false,
      mimeType: normMime,
      extension: ext,
      errorEn: 'Invalid PNG image header.',
      errorUr: 'تصویر کی فائل درست PNG فارمیٹ میں نہیں ہے۔',
    };
  }
  if (
    normMime === 'image/webp' &&
    !(b.length >= 12 && b.subarray(0, 4).toString('ascii') === 'RIFF' && b.subarray(8, 12).toString('ascii') === 'WEBP')
  ) {
    return {
      ok: false,
      mimeType: normMime,
      extension: ext,
      errorEn: 'Invalid WebP image header.',
      errorUr: 'تصویر کی فائل درست WebP فارمیٹ میں نہیں ہے۔',
    };
  }
  if (normMime === 'application/pdf' && b.subarray(0, 5).toString('ascii') !== '%PDF-') {
    return {
      ok: false,
      mimeType: normMime,
      extension: ext,
      errorEn: 'Invalid PDF document header.',
      errorUr: 'یہ درست PDF دستاویز نہیں ہے۔',
    };
  }
  if (
    normMime === 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' &&
    !startsWith([0x50, 0x4b, 0x03, 0x04])
  ) {
    return {
      ok: false,
      mimeType: normMime,
      extension: ext,
      errorEn: 'Invalid Excel (.xlsx) archive signature.',
      errorUr: 'یہ درست Excel (.xlsx) فائل نہیں ہے۔',
    };
  }
  if (normMime === 'video/webm' && !startsWith([0x1a, 0x45, 0xdf, 0xa3])) {
    return {
      ok: false,
      mimeType: normMime,
      extension: ext,
      errorEn: 'Invalid WebM video header.',
      errorUr: 'یہ درست WebM ویڈیو فائل نہیں ہے۔',
    };
  }
  if ((normMime === 'video/mp4' || normMime === 'video/quicktime') && !(b.length >= 12 && b.subarray(4, 8).toString('ascii') === 'ftyp')) {
    return {
      ok: false,
      mimeType: normMime,
      extension: ext,
      errorEn: 'Invalid MP4/MOV video container header.',
      errorUr: 'یہ درست MP4 یا MOV ویڈیو فائل نہیں ہے۔',
    };
  }
  // Reject script/SVG content smuggled in CSV files
  if (normMime === 'text/csv') {
    const sample = b.subarray(0, Math.min(b.length, 4096)).toString('utf8').toLowerCase();
    if (sample.includes('<script') || sample.includes('<svg') || sample.includes('<!doctype html')) {
      return {
        ok: false,
        mimeType: normMime,
        extension: ext,
        errorEn: 'Active markup is not permitted inside CSV files.',
        errorUr: 'CSV فائل میں HTML یا اسکرپٹ مواد کی اجازت نہیں ہے۔',
      };
    }
  }

  return { ok: true, mimeType: normMime, extension: ext };
}

// ── AWS Signature Version 4 Signing (Cloudflare R2 & Backblaze B2 S3-compatible API) ──

function sha256Hex(data: Buffer | string): string {
  return crypto.createHash('sha256').update(data).digest('hex');
}

function hmacSha256(key: Buffer | string, data: string): Buffer {
  return crypto.createHmac('sha256', key).update(data).digest();
}

function encodeS3Path(objectKey: string): string {
  return objectKey
    .split('/')
    .map((seg) => encodeURIComponent(seg))
    .join('/');
}

function signS3Request(params: {
  method: 'PUT' | 'GET' | 'HEAD' | 'DELETE';
  host: string;
  region: string;
  accessKeyId: string;
  secretAccessKey: string;
  bucket: string;
  objectKey: string;
  body?: Buffer;
  contentType?: string;
}): { url: string; headers: Record<string, string> } {
  const now = new Date();
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
  const dateStamp = amzDate.slice(0, 8);
  const service = 's3';

  const canonicalUri = objectKeyUri(params.bucket, params.objectKey);
  const payloadHash = sha256Hex(params.body || Buffer.alloc(0));

  const headersToSign: Record<string, string> = {
    host: params.host,
    'x-amz-content-sha256': payloadHash,
    'x-amz-date': amzDate,
  };
  if (params.contentType) {
    headersToSign['content-type'] = params.contentType;
  }

  const sortedKeys = Object.keys(headersToSign).sort();
  const canonicalHeaders = sortedKeys.map((k) => `${k}:${headersToSign[k].trim()}\n`).join('');
  const signedHeaders = sortedKeys.join(';');

  const canonicalRequest = [
    params.method,
    canonicalUri,
    '',
    canonicalHeaders,
    signedHeaders,
    payloadHash,
  ].join('\n');

  const credentialScope = `${dateStamp}/${params.region}/${service}/aws4_request`;
  const stringToSign = [
    'AWS4-HMAC-SHA256',
    amzDate,
    credentialScope,
    sha256Hex(canonicalRequest),
  ].join('\n');

  const kDate = hmacSha256(`AWS4${params.secretAccessKey}`, dateStamp);
  const kRegion = hmacSha256(kDate, params.region);
  const kService = hmacSha256(kRegion, service);
  const kSigning = hmacSha256(kService, 'aws4_request');
  const signature = crypto.createHmac('sha256', kSigning).update(stringToSign).digest('hex');

  const authorization = `AWS4-HMAC-SHA256 Credential=${params.accessKeyId}/${credentialScope}, SignedHeaders=${signedHeaders}, Signature=${signature}`;

  return {
    url: `https://${params.host}${canonicalUri}`,
    headers: {
      ...headersToSign,
      Authorization: authorization,
    },
  };
}

function objectKeyUri(bucket: string, objectKey: string): string {
  const b = encodeURIComponent(bucket.trim());
  if (!objectKey) return `/${b}`;
  return `/${b}/${encodeS3Path(objectKey)}`;
}

function getS3Credentials(provider: 'cloudflare_r2' | 'backblaze_b2') {
  if (provider === 'cloudflare_r2') {
    const accountId = (process.env.R2_ACCOUNT_ID || '').trim();
    return {
      host: `${accountId}.r2.cloudflarestorage.com`,
      region: 'auto',
      accessKeyId: (process.env.R2_ACCESS_KEY_ID || '').trim(),
      secretAccessKey: (process.env.R2_SECRET_ACCESS_KEY || '').trim(),
      bucket: (process.env.R2_BUCKET_NAME || '').trim(),
      publicBaseUrl: (process.env.R2_PUBLIC_URL || '').trim().replace(/\/+$/, ''),
    };
  }
  const rawHost = (process.env.B2_ENDPOINT || '')
    .trim()
    .replace(/^https?:\/\//i, '')
    .replace(/\/+$/, '');
  return {
    host: rawHost,
    region: (process.env.B2_REGION || 'us-west-004').trim(),
    accessKeyId: (process.env.B2_KEY_ID || '').trim(),
    secretAccessKey: (process.env.B2_APPLICATION_KEY || '').trim(),
    bucket: (process.env.B2_BUCKET_NAME || '').trim(),
    publicBaseUrl: '',
  };
}

function assertSafeProviderHost(urlStr: string): void {
  const parsed = new URL(urlStr);
  if (parsed.protocol !== 'https:') {
    throw new Error('Only HTTPS storage endpoints are permitted.');
  }
  const h = parsed.hostname.toLowerCase();
  if (
    h === 'localhost' ||
    h === '127.0.0.1' ||
    h === '0.0.0.0' ||
    h === '169.254.169.254' ||
    h.endsWith('.internal')
  ) {
    throw new Error('Disallowed storage endpoint host.');
  }
}

export async function probeProviderLive(provider: StorageProviderId): Promise<{
  provider: StorageProviderId;
  configured: boolean;
  reachable: boolean;
  status: 'live' | 'not_configured' | 'bucket_missing' | 'auth_error' | 'unreachable';
  httpStatus?: number;
  messageEn: string;
  messageUr: string;
}> {
  if (!isProviderEnvConfigured(provider)) {
    return {
      provider,
      configured: false,
      reachable: false,
      status: 'not_configured',
      messageEn: `Server credentials not configured (${PROVIDER_SPECS[provider].setupEnvVars.join(', ')}).`,
      messageUr: `سرور پر اس پرووائیڈر کی کنفیگریشن ابھی شامل نہیں کی گئی۔`,
    };
  }

  try {
    if (provider === 'firebase') {
      const cfg = loadFirebaseBucketConfig();
      const probeUrl = `https://firebasestorage.googleapis.com/v0/b/${encodeURIComponent(cfg.storageBucket)}/o?maxResults=1`;
      assertSafeProviderHost(probeUrl);
      const resp = await fetch(probeUrl, { method: 'GET', signal: AbortSignal.timeout(6000) });
      if (resp.status === 404) {
        return {
          provider,
          configured: true,
          reachable: false,
          status: 'bucket_missing',
          httpStatus: 404,
          messageEn: `Firebase Storage bucket (${cfg.storageBucket}) returns 404. Initialize Storage in Firebase Console.`,
          messageUr: `فائر بیس اسٹوریج بکٹ (${cfg.storageBucket}) ابھی فعال نہیں ہے۔ فائر بیس کنسول میں Storage شروع کریں۔`,
        };
      }
      if (resp.status === 200 || resp.status === 401 || resp.status === 403) {
        return {
          provider,
          configured: true,
          reachable: true,
          status: 'live',
          httpStatus: resp.status,
          messageEn: `Firebase Storage bucket (${cfg.storageBucket}) is initialized and reachable (HTTP ${resp.status}).`,
          messageUr: `فائر بیس اسٹوریج بکٹ (${cfg.storageBucket}) فعال اور دستیاب ہے۔`,
        };
      }
      return {
        provider,
        configured: true,
        reachable: false,
        status: 'unreachable',
        httpStatus: resp.status,
        messageEn: `Unexpected HTTP ${resp.status} probing Firebase Storage.`,
        messageUr: `فائر بیس اسٹوریج چیک کرتے وقت غیر متوقع جواب (HTTP ${resp.status}) ملا۔`,
      };
    }

    if (provider === 'cloudflare_r2' || provider === 'backblaze_b2') {
      const creds = getS3Credentials(provider);
      const signed = signS3Request({
        method: 'HEAD',
        host: creds.host,
        region: creds.region,
        accessKeyId: creds.accessKeyId,
        secretAccessKey: creds.secretAccessKey,
        bucket: creds.bucket,
        objectKey: '',
      });
      assertSafeProviderHost(signed.url);
      const resp = await fetch(signed.url, {
        method: 'HEAD',
        headers: signed.headers,
        signal: AbortSignal.timeout(6000),
      });
      if (resp.ok) {
        return {
          provider,
          configured: true,
          reachable: true,
          status: 'live',
          httpStatus: resp.status,
          messageEn: `${PROVIDER_SPECS[provider].displayName} bucket "${creds.bucket}" connected.`,
          messageUr: `${PROVIDER_SPECS[provider].displayName} بکٹ "${creds.bucket}" کامیابی سے منسلک ہے۔`,
        };
      }
      if (resp.status === 403 || resp.status === 401) {
        return {
          provider,
          configured: true,
          reachable: false,
          status: 'auth_error',
          httpStatus: resp.status,
          messageEn: `${PROVIDER_SPECS[provider].displayName} rejected credentials (HTTP ${resp.status}).`,
          messageUr: `${PROVIDER_SPECS[provider].displayName} کی چابیاں مسترد کر دی گئیں (HTTP ${resp.status})۔`,
        };
      }
      if (resp.status === 404) {
        return {
          provider,
          configured: true,
          reachable: false,
          status: 'bucket_missing',
          httpStatus: 404,
          messageEn: `Bucket "${creds.bucket}" was not found on ${PROVIDER_SPECS[provider].displayName}.`,
          messageUr: `بکٹ "${creds.bucket}" ${PROVIDER_SPECS[provider].displayName} پر موجود نہیں ہے۔`,
        };
      }
      return {
        provider,
        configured: true,
        reachable: false,
        status: 'unreachable',
        httpStatus: resp.status,
        messageEn: `${PROVIDER_SPECS[provider].displayName} responded HTTP ${resp.status}.`,
        messageUr: `${PROVIDER_SPECS[provider].displayName} سے HTTP ${resp.status} موصول ہوا۔`,
      };
    }

    // Supabase Storage live probe
    const baseUrl = (process.env.SUPABASE_URL || '').trim().replace(/\/+$/, '');
    const serviceKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
    const bucket = (process.env.SUPABASE_STORAGE_BUCKET || '').trim();
    const url = `${baseUrl}/storage/v1/bucket/${encodeURIComponent(bucket)}`;
    assertSafeProviderHost(url);
    const resp = await fetch(url, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${serviceKey}`,
        apikey: serviceKey,
      },
      signal: AbortSignal.timeout(6000),
    });
    if (resp.ok) {
      return {
        provider,
        configured: true,
        reachable: true,
        status: 'live',
        httpStatus: resp.status,
        messageEn: `Supabase Storage bucket "${bucket}" connected.`,
        messageUr: `Supabase اسٹوریج بکٹ "${bucket}" کامیابی سے منسلک ہے۔`,
      };
    }
    return {
      provider,
      configured: true,
      reachable: false,
      status: resp.status === 404 ? 'bucket_missing' : resp.status === 401 || resp.status === 403 ? 'auth_error' : 'unreachable',
      httpStatus: resp.status,
      messageEn: `Supabase Storage probe returned HTTP ${resp.status}.`,
      messageUr: `Supabase اسٹوریج جانچ میں HTTP ${resp.status} ملا۔`,
    };
  } catch (err) {
    return {
      provider,
      configured: true,
      reachable: false,
      status: 'unreachable',
      messageEn: err instanceof Error ? err.message : 'Network error probing provider.',
      messageUr: 'اسٹوریج پرووائیڈر سے رابطہ نہیں ہو سکا۔',
    };
  }
}

export async function putObjectToProvider(params: {
  provider: StorageProviderId;
  objectKey: string;
  buffer: Buffer;
  mimeType: string;
  visibility: StorageVisibility;
  firebaseBearer?: string;
}): Promise<{ publicUrl: string }> {
  const { provider, objectKey, buffer, mimeType, visibility, firebaseBearer } = params;

  if (provider === 'cloudflare_r2' || provider === 'backblaze_b2') {
    const creds = getS3Credentials(provider);
    const signed = signS3Request({
      method: 'PUT',
      host: creds.host,
      region: creds.region,
      accessKeyId: creds.accessKeyId,
      secretAccessKey: creds.secretAccessKey,
      bucket: creds.bucket,
      objectKey,
      body: buffer,
      contentType: mimeType,
    });
    assertSafeProviderHost(signed.url);
    const resp = await fetch(signed.url, {
      method: 'PUT',
      headers: {
        ...signed.headers,
        'Content-Length': String(buffer.length),
      },
      body: new Uint8Array(buffer),
      signal: AbortSignal.timeout(30_000),
    });
    if (!resp.ok) {
      throw new Error(`${PROVIDER_SPECS[provider].displayName} upload failed (HTTP ${resp.status}).`);
    }
    const publicUrl =
      visibility === 'public' && provider === 'cloudflare_r2' && creds.publicBaseUrl
        ? `${creds.publicBaseUrl}/${encodeS3Path(objectKey)}`
        : '';
    return { publicUrl };
  }

  if (provider === 'supabase') {
    const baseUrl = (process.env.SUPABASE_URL || '').trim().replace(/\/+$/, '');
    const serviceKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
    const bucket = (process.env.SUPABASE_STORAGE_BUCKET || '').trim();
    const url = `${baseUrl}/storage/v1/object/${encodeURIComponent(bucket)}/${encodeS3Path(objectKey)}`;
    assertSafeProviderHost(url);
    const resp = await fetch(url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${serviceKey}`,
        apikey: serviceKey,
        'Content-Type': mimeType,
        'x-upsert': 'false',
      },
      body: new Uint8Array(buffer),
      signal: AbortSignal.timeout(30_000),
    });
    if (!resp.ok) {
      throw new Error(`Supabase Storage upload failed (HTTP ${resp.status}).`);
    }
    const publicUrl =
      visibility === 'public'
        ? `${baseUrl}/storage/v1/object/public/${encodeURIComponent(bucket)}/${encodeS3Path(objectKey)}`
        : '';
    return { publicUrl };
  }

  // Existing Firebase Storage REST upload using caller's Firebase ID token
  const cfg = loadFirebaseBucketConfig();
  if (!cfg.storageBucket) {
    throw new Error('Firebase Storage bucket is not configured.');
  }
  const url = `https://firebasestorage.googleapis.com/v0/b/${encodeURIComponent(
    cfg.storageBucket
  )}/o?uploadType=media&name=${encodeURIComponent(objectKey)}`;
  assertSafeProviderHost(url);
  const headers: Record<string, string> = {
    'Content-Type': mimeType,
  };
  if (firebaseBearer) {
    headers.Authorization = `Firebase ${firebaseBearer}`;
  }
  const resp = await fetch(url, {
    method: 'POST',
    headers,
    body: new Uint8Array(buffer),
    signal: AbortSignal.timeout(30_000),
  });
  if (!resp.ok) {
    throw new Error(`Firebase Storage upload failed (HTTP ${resp.status}).`);
  }
  const json = (await resp.json().catch(() => ({}))) as { downloadTokens?: string };
  const token = String(json.downloadTokens || '').split(',')[0].trim();
  const publicUrl =
    visibility === 'public' && token
      ? `https://firebasestorage.googleapis.com/v0/b/${encodeURIComponent(
          cfg.storageBucket
        )}/o/${encodeURIComponent(objectKey)}?alt=media&token=${encodeURIComponent(token)}`
      : '';
  return { publicUrl };
}

export async function getObjectFromProvider(params: {
  provider: StorageProviderId;
  objectKey: string;
  firebaseBearer?: string;
}): Promise<Buffer> {
  const { provider, objectKey, firebaseBearer } = params;

  if (provider === 'cloudflare_r2' || provider === 'backblaze_b2') {
    const creds = getS3Credentials(provider);
    const signed = signS3Request({
      method: 'GET',
      host: creds.host,
      region: creds.region,
      accessKeyId: creds.accessKeyId,
      secretAccessKey: creds.secretAccessKey,
      bucket: creds.bucket,
      objectKey,
    });
    assertSafeProviderHost(signed.url);
    const resp = await fetch(signed.url, {
      method: 'GET',
      headers: signed.headers,
      signal: AbortSignal.timeout(30_000),
    });
    if (!resp.ok) {
      throw new Error(`${PROVIDER_SPECS[provider].displayName} read failed (HTTP ${resp.status}).`);
    }
    return Buffer.from(await resp.arrayBuffer());
  }

  if (provider === 'supabase') {
    const baseUrl = (process.env.SUPABASE_URL || '').trim().replace(/\/+$/, '');
    const serviceKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
    const bucket = (process.env.SUPABASE_STORAGE_BUCKET || '').trim();
    const url = `${baseUrl}/storage/v1/object/authenticated/${encodeURIComponent(bucket)}/${encodeS3Path(objectKey)}`;
    assertSafeProviderHost(url);
    const resp = await fetch(url, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${serviceKey}`,
        apikey: serviceKey,
      },
      signal: AbortSignal.timeout(30_000),
    });
    if (!resp.ok) {
      throw new Error(`Supabase Storage read failed (HTTP ${resp.status}).`);
    }
    return Buffer.from(await resp.arrayBuffer());
  }

  const cfg = loadFirebaseBucketConfig();
  const url = `https://firebasestorage.googleapis.com/v0/b/${encodeURIComponent(
    cfg.storageBucket
  )}/o/${encodeURIComponent(objectKey)}?alt=media`;
  assertSafeProviderHost(url);
  const headers: Record<string, string> = {};
  if (firebaseBearer) {
    headers.Authorization = `Firebase ${firebaseBearer}`;
  }
  const resp = await fetch(url, { method: 'GET', headers, signal: AbortSignal.timeout(30_000) });
  if (!resp.ok) {
    throw new Error(`Firebase Storage read failed (HTTP ${resp.status}).`);
  }
  return Buffer.from(await resp.arrayBuffer());
}

export async function uploadWithAutoFailover(params: {
  buffer: Buffer;
  filename: string;
  mimeType: string;
  category: StorageFileCategory;
  shopId: string;
  ownerUid: string;
  visibility: StorageVisibility;
  firebaseBearer?: string;
}): Promise<{
  ok: true;
  deduplicated: boolean;
  file: StoredFileRow;
  failoverTrail: Array<{ provider: StorageProviderId; reason: string }>;
}> {
  ensureDefaultProviderConfigs();
  const cleanShopId = sanitizePathSegment(params.shopId, 'PLATFORM');
  const hash = sha256Hex(params.buffer);

  // 1. Deduplication check: reuse identical verified file in same shop + visibility + category
  const existing = db
    .prepare(
      `SELECT * FROM storage_files
       WHERE shop_id = ? AND sha256 = ? AND visibility = ? AND category = ? AND status = 'active'
       LIMIT 1`
    )
    .get(cleanShopId, hash, params.visibility, params.category) as StoredFileRow | undefined;

  if (existing) {
    bumpMonthlyUsage(existing.provider, { dedup_saved_bytes: params.buffer.length });
    writeStorageAuditLog({
      eventType: 'UPLOAD_DEDUPLICATED',
      provider: existing.provider,
      fileId: existing.id,
      shopId: cleanShopId,
      actorUid: params.ownerUid,
      severity: 'info',
      titleEn: 'Duplicate File Avoided',
      titleUr: 'ڈپلیکیٹ فائل سے بچاؤ',
      messageEn: `Reused existing verified file ${existing.id} (${params.buffer.length} bytes saved).`,
      messageUr: `موجودہ تصدیق شدہ فائل ${existing.id} دوبارہ استعمال کی گئی (${params.buffer.length} بائٹس کی بچت)۔`,
    });
    return { ok: true, deduplicated: true, file: existing, failoverTrail: [] };
  }

  // 2. Select eligible providers ordered by priority (free-tier capacity enforced unless approved)
  const configs = db
    .prepare(`SELECT * FROM storage_provider_configs ORDER BY priority ASC`)
    .all() as unknown as ProviderConfigRow[];

  const failoverTrail: Array<{ provider: StorageProviderId; reason: string }> = [];
  const fileId = `mc_${Date.now().toString(36)}_${crypto.randomBytes(5).toString('hex')}`;
  const ext = ALLOWED_EXTENSIONS_BY_MIME[params.mimeType] || 'bin';
  const objectKey =
    params.category === 'customer_avatar'
      ? `users/${sanitizePathSegment(params.ownerUid, 'user')}/${params.category}/${fileId}.${ext}`
      : `shops/${cleanShopId}/${params.category}/${fileId}.${ext}`;

  for (const cfg of configs) {
    if (!cfg.enabled) {
      failoverTrail.push({ provider: cfg.provider, reason: 'disabled_by_admin' });
      continue;
    }
    if (!isProviderEnvConfigured(cfg.provider)) {
      failoverTrail.push({ provider: cfg.provider, reason: 'not_configured' });
      continue;
    }

    const stored = getProviderStoredBytes(cfg.provider);
    const usage = getOrCreateMonthlyUsage(cfg.provider);
    const spec = PROVIDER_SPECS[cfg.provider];
    const effectiveStorageCap = cfg.paid_upgrade_approved
      ? cfg.max_storage_bytes
      : Math.min(cfg.max_storage_bytes, spec.freeStorageBytes);
    const effectiveUploadCap = cfg.paid_upgrade_approved
      ? cfg.max_monthly_upload_bytes
      : Math.min(cfg.max_monthly_upload_bytes, spec.freeMonthlyUploadBytes);

    if (stored.bytes + params.buffer.length > effectiveStorageCap) {
      failoverTrail.push({ provider: cfg.provider, reason: 'storage_limit_reached' });
      writeStorageAuditLog({
        eventType: 'STORAGE_LIMIT_REACHED',
        provider: cfg.provider,
        shopId: cleanShopId,
        actorUid: params.ownerUid,
        severity: 'warning',
        titleEn: `${spec.displayName} Free Capacity Reached`,
        titleUr: `${spec.displayName} کی مفت حد مکمل ہو گئی`,
        messageEn: `${spec.displayName} reached its permitted storage limit; checking next authorized provider.`,
        messageUr: `${spec.displayName} کی مقررہ مفت اسٹوریج حد مکمل ہو چکی ہے؛ اگلا دستیاب پرووائیڈر آزمایا جا رہا ہے۔`,
      });
      continue;
    }

    if (usage.bytes_uploaded + params.buffer.length > effectiveUploadCap) {
      failoverTrail.push({ provider: cfg.provider, reason: 'monthly_upload_limit_reached' });
      continue;
    }

    try {
      const { publicUrl } = await putObjectToProvider({
        provider: cfg.provider,
        objectKey,
        buffer: params.buffer,
        mimeType: params.mimeType,
        visibility: params.visibility,
        firebaseBearer: params.firebaseBearer,
      });

      const nowUtc = new Date().toISOString();
      const row: StoredFileRow = {
        id: fileId,
        provider: cfg.provider,
        object_key: objectKey,
        shop_id: cleanShopId,
        owner_uid: params.ownerUid,
        category: params.category,
        original_filename: params.filename.slice(0, 180),
        mime_type: params.mimeType,
        size_bytes: params.buffer.length,
        sha256: hash,
        visibility: params.visibility,
        public_url: publicUrl,
        backup_status: 'none',
        backup_provider: '',
        backup_object_key: '',
        backup_verified_at_utc: '',
        status: 'active',
        created_at_utc: nowUtc,
        updated_at_utc: nowUtc,
      };

      db.prepare(`
        INSERT INTO storage_files (
          id, provider, object_key, shop_id, owner_uid, category, original_filename,
          mime_type, size_bytes, sha256, visibility, public_url, backup_status,
          backup_provider, backup_object_key, backup_verified_at_utc, status,
          created_at_utc, updated_at_utc
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'none', '', '', '', 'active', ?, ?)
      `).run(
        row.id,
        row.provider,
        row.object_key,
        row.shop_id,
        row.owner_uid,
        row.category,
        row.original_filename,
        row.mime_type,
        row.size_bytes,
        row.sha256,
        row.visibility,
        row.public_url,
        row.created_at_utc,
        row.updated_at_utc
      );

      bumpMonthlyUsage(cfg.provider, {
        bytes_uploaded: params.buffer.length,
        uploads_count: 1,
      });

      writeStorageAuditLog({
        eventType: failoverTrail.length > 0 ? 'UPLOAD_FAILOVER_SUCCESS' : 'UPLOAD_SUCCESS',
        provider: cfg.provider,
        fileId: row.id,
        shopId: cleanShopId,
        actorUid: params.ownerUid,
        severity: 'info',
        titleEn: `File Uploaded (${spec.displayName})`,
        titleUr: `فائل کامیابی سے اپ لوڈ ہو گئی (${spec.displayName})`,
        messageEn: `Uploaded ${row.original_filename} (${row.size_bytes} bytes) safely to ${spec.displayName}.`,
        messageUr: `فائل ${row.original_filename} (${row.size_bytes} بائٹس) محفوظ طریقے سے ${spec.displayName} پر اپ لوڈ ہو گئی۔`,
      });

      return { ok: true, deduplicated: false, file: row, failoverTrail };
    } catch (err) {
      bumpMonthlyUsage(cfg.provider, { failed_uploads_count: 1 });
      failoverTrail.push({
        provider: cfg.provider,
        reason: err instanceof Error ? err.message : 'upload_failed',
      });
    }
  }

  // All providers exhausted or unconfigured -> safely pause upload without touching existing files
  writeStorageAuditLog({
    eventType: 'ALL_STORAGE_EXHAUSTED',
    shopId: cleanShopId,
    actorUid: params.ownerUid,
    severity: 'critical',
    titleEn: 'Uploads Paused — No Available Free Storage Capacity',
    titleUr: 'اپ لوڈ روک دیے گئے — کوئی دستیاب مفت اسٹوریج موجود نہیں',
    messageEn:
      'All permitted free-tier cloud storage providers are either unconfigured, unavailable, or at capacity. Existing files are safe. Super Admin approval is required before adding paid capacity.',
    messageUr:
      'تمام مجاز مفت کلاؤڈ اسٹوریج پرووائیڈرز ابھی کنفیگر نہیں ہیں، بند ہیں، یا ان کی حد پوری ہو چکی ہے۔ تمام پرانی فائلیں محفوظ ہیں۔ کسی بھی پیڈ پلان کے لیے سپر ایڈمن کی اجازت ضروری ہے۔',
  });

  const err = new Error(
    'No authorized free storage provider is currently available. Configure Cloudflare R2, Backblaze B2, Supabase Storage, or initialize Firebase Storage.'
  ) as Error & { statusCode?: number; failoverTrail?: typeof failoverTrail; messageUr?: string };
  err.statusCode = 507;
  err.failoverTrail = failoverTrail;
  err.messageUr =
    'فی الحال کوئی مجاز مفت اسٹوریج پرووائیڈر دستیاب نہیں ہے۔ براہِ کرم سپر ایڈمن کو اطلاع دیں تاکہ Cloudflare R2، Backblaze B2، Supabase یا موجودہ Firebase Storage فعال کیا جائے۔';
  throw err;
}

export async function buildStorageDashboardReport() {
  ensureDefaultProviderConfigs();
  const monthKey = currentMonthKey();
  const configs = db
    .prepare(`SELECT * FROM storage_provider_configs ORDER BY priority ASC`)
    .all() as unknown as ProviderConfigRow[];

  const probes = await Promise.all(ALL_PROVIDER_IDS.map((id) => probeProviderLive(id)));
  const probeMap = new Map(probes.map((p) => [p.provider, p]));

  const providers = configs.map((cfg) => {
    const spec = PROVIDER_SPECS[cfg.provider];
    const probe = probeMap.get(cfg.provider)!;
    const stored = getProviderStoredBytes(cfg.provider);
    const usage = getOrCreateMonthlyUsage(cfg.provider, monthKey);
    const backup = getProviderBackupStats(cfg.provider);
    const effectiveCap = cfg.paid_upgrade_approved
      ? cfg.max_storage_bytes
      : Math.min(cfg.max_storage_bytes, spec.freeStorageBytes);
    const availableBytes = Math.max(0, effectiveCap - stored.bytes);
    const cost = estimateMonthlyOveragePkr({
      provider: cfg.provider,
      storedBytes: stored.bytes,
      monthlyDownloadBytes: usage.bytes_downloaded,
    });

    return {
      provider: cfg.provider,
      displayName: spec.displayName,
      enabled: Boolean(cfg.enabled),
      priority: cfg.priority,
      configured: probe.configured,
      reachable: probe.reachable,
      status: probe.status,
      statusMessageEn: probe.messageEn,
      statusMessageUr: probe.messageUr,
      httpStatus: probe.httpStatus || null,
      egressNoteEn: spec.egressNoteEn,
      egressNoteUr: spec.egressNoteUr,
      setupEnvVars: spec.setupEnvVars,
      freeStorageLimitBytes: spec.freeStorageBytes,
      configuredMaxStorageBytes: cfg.max_storage_bytes,
      effectiveMaxStorageBytes: effectiveCap,
      storedBytes: stored.bytes,
      availableBytes,
      fileCount: stored.fileCount,
      monthlyUploadsBytes: usage.bytes_uploaded,
      monthlyDownloadsBytes: usage.bytes_downloaded,
      monthlyUploadsCount: usage.uploads_count,
      monthlyDownloadsCount: usage.downloads_count,
      failedUploadsCount: usage.failed_uploads_count,
      dedupSavedBytes: usage.dedup_saved_bytes,
      paidUpgradeApproved: Boolean(cfg.paid_upgrade_approved),
      estimatedMonthlyOverageUsd: cost.usd,
      estimatedMonthlyOveragePkr: cost.pkr,
      withinFreeTier: cost.withinFreeTier,
      backupStats: backup,
    };
  });

  const totals = providers.reduce(
    (acc, p) => {
      acc.storedBytes += p.storedBytes;
      acc.fileCount += p.fileCount;
      acc.monthlyUploadsBytes += p.monthlyUploadsBytes;
      acc.monthlyDownloadsBytes += p.monthlyDownloadsBytes;
      acc.failedUploadsCount += p.failedUploadsCount;
      acc.dedupSavedBytes += p.dedupSavedBytes;
      acc.estimatedMonthlyOveragePkr += p.estimatedMonthlyOveragePkr;
      if (p.configured && p.reachable && p.enabled) {
        acc.liveProvidersCount += 1;
        acc.liveAvailableBytes += p.availableBytes;
      }
      return acc;
    },
    {
      storedBytes: 0,
      fileCount: 0,
      monthlyUploadsBytes: 0,
      monthlyDownloadsBytes: 0,
      failedUploadsCount: 0,
      dedupSavedBytes: 0,
      estimatedMonthlyOveragePkr: 0,
      liveProvidersCount: 0,
      liveAvailableBytes: 0,
    }
  );

  const recentLogs = db
    .prepare(`SELECT * FROM storage_audit_logs ORDER BY created_at_utc DESC LIMIT 40`)
    .all();

  const recentFiles = db
    .prepare(
      `SELECT id, provider, shop_id, category, original_filename, mime_type, size_bytes, sha256,
              visibility, backup_status, backup_provider, status, created_at_utc
       FROM storage_files
       WHERE status = 'active'
       ORDER BY created_at_utc DESC
       LIMIT 50`
    )
    .all();

  return {
    ok: true,
    monthKey,
    checkedAtUtc: new Date().toISOString(),
    billingProtection: {
      freePlansOnlyByDefault: true,
      autoPaidUpgradeDisabled: true,
      approxUsdToPkrRate: APPROX_USD_TO_PKR,
    },
    totals,
    providers,
    recentFiles,
    recentLogs,
  };
}
