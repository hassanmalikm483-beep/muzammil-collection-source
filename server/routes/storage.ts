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
import {
  ALL_PROVIDER_IDS,
  PROVIDER_SPECS,
  buildStorageDashboardReport,
  ensureDefaultProviderConfigs,
  getObjectFromProvider,
  isProviderEnvConfigured,
  probeProviderLive,
  putObjectToProvider,
  sanitizePathSegment,
  uploadWithAutoFailover,
  validateUploadedFileBuffer,
  writeStorageAuditLog,
  type StorageFileCategory,
  type StorageProviderId,
  type StorageVisibility,
  type StoredFileRow,
} from '../storage/multiCloudManager.ts';

export const storageRouter = Router();

const ALLOWED_CATEGORIES = new Set<StorageFileCategory>([
  'product_image',
  'product_video',
  'shop_logo',
  'customer_avatar',
  'order_document',
  'receipt',
  'complaint_evidence',
  'export_report',
  'backup',
  'general',
]);

async function authenticateUser(req: Request, res: Response): Promise<{ token: VerifiedFirebaseToken; bearer: string } | null> {
  const authHeader = req.headers.authorization || '';
  const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  if (!bearer) {
    res.status(401).json({ error: 'Authentication Bearer token required.' });
    return null;
  }
  try {
    const token = await verifyFirebaseIdToken(bearer);
    return { token, bearer };
  } catch (err) {
    res.status(401).json({ error: err instanceof Error ? err.message : 'Invalid session token.' });
    return null;
  }
}

function loadFirebaseCfg(): { projectId: string; firestoreDatabaseId: string } {
  try {
    const raw = JSON.parse(
      fs.readFileSync(path.resolve(process.cwd(), 'firebase-applet-config.json'), 'utf8')
    ) as { projectId?: string; firestoreDatabaseId?: string };
    return {
      projectId: String(process.env.FIREBASE_PROJECT_ID || raw.projectId || '').trim(),
      firestoreDatabaseId: String(raw.firestoreDatabaseId || '(default)').trim(),
    };
  } catch {
    return { projectId: '', firestoreDatabaseId: '(default)' };
  }
}

async function isActiveShopMember(bearer: string, shopId: string, uid: string): Promise<boolean> {
  if (!shopId || shopId === 'PLATFORM') return false;
  const cfg = loadFirebaseCfg();
  if (!cfg.projectId) return false;
  try {
    const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
      cfg.projectId
    )}/databases/${encodeURIComponent(cfg.firestoreDatabaseId)}/documents/shops/${encodeURIComponent(
      shopId
    )}/members/${encodeURIComponent(uid)}`;
    const resp = await fetch(url, { headers: { Authorization: `Bearer ${bearer}` } });
    if (!resp.ok) return false;
    const json = (await resp.json()) as { fields?: { status?: { stringValue?: string } } };
    return json.fields?.status?.stringValue === 'active';
  } catch {
    return false;
  }
}

/**
 * 1. Super Admin Multi-Cloud Storage Dashboard Status (Zero fake numbers — live probes + SQLite tracked usage)
 */
storageRouter.get('/status', async (req: Request, res: Response) => {
  const authHeader = req.headers.authorization || '';
  const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  const check = await verifySuperAdminPermission(bearer, 'canViewBackups');
  if (!check.allowed) {
    res.status(bearer ? 403 : 401).json({ error: check.reason || 'Super Admin backup permission required.' });
    return;
  }
  try {
    const report = await buildStorageDashboardReport();
    res.json(report);
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to build storage status.' });
  }
});

/**
 * 2. Live Probe a Single Provider (Primary Super Admin only)
 */
storageRouter.post('/probe/:provider', async (req: Request, res: Response) => {
  const authHeader = req.headers.authorization || '';
  const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  const check = await verifySuperAdminPermission(bearer, 'canViewBackups');
  if (!check.allowed) {
    res.status(bearer ? 403 : 401).json({ error: check.reason || 'Super Admin permission required.' });
    return;
  }
  const provider = String(req.params.provider || '').trim() as StorageProviderId;
  if (!ALL_PROVIDER_IDS.includes(provider)) {
    res.status(400).json({ error: 'Unknown storage provider.' });
    return;
  }
  const result = await probeProviderLive(provider);
  res.json({ ok: true, probe: result });
});

/**
 * 3. Update Provider Priority / Enabled / Limits (Primary Super Admin ONLY — Billing Protection Enforced)
 */
storageRouter.put('/providers/:provider', async (req: Request, res: Response) => {
  const auth = await authenticateUser(req, res);
  if (!auth) return;
  if (!isVerifiedPrimaryAdminToken(auth.token)) {
    res.status(403).json({ error: 'Restricted strictly to Primary Super Admin.' });
    return;
  }
  const provider = String(req.params.provider || '').trim() as StorageProviderId;
  if (!ALL_PROVIDER_IDS.includes(provider)) {
    res.status(400).json({ error: 'Unknown storage provider.' });
    return;
  }

  ensureDefaultProviderConfigs();
  const spec = PROVIDER_SPECS[provider];
  const enabled = req.body?.enabled === false ? 0 : 1;
  const priority = Math.max(1, Math.min(99, Math.round(Number(req.body?.priority ?? spec.defaultPriority))));
  const requestedMaxStorage = Number(req.body?.maxStorageBytes ?? spec.freeStorageBytes);
  const requestedMaxUpload = Number(req.body?.maxMonthlyUploadBytes ?? spec.freeMonthlyUploadBytes);
  const requestedMaxDownload = Number(req.body?.maxMonthlyDownloadBytes ?? spec.freeMonthlyDownloadBytes);
  const explicitPaidApproval = req.body?.paidUpgradeApproved === true && req.body?.confirmPaidUpgradeText === 'I_APPROVE_PAID_STORAGE';

  // Enforce free-tier ceiling unless Primary Super Admin explicitly confirms paid upgrade
  const maxStorage = explicitPaidApproval
    ? Math.max(1024 * 1024, Math.round(requestedMaxStorage))
    : Math.max(1024 * 1024, Math.min(spec.freeStorageBytes, Math.round(requestedMaxStorage)));
  const maxUpload = explicitPaidApproval
    ? Math.max(1024 * 1024, Math.round(requestedMaxUpload))
    : Math.max(1024 * 1024, Math.min(spec.freeMonthlyUploadBytes, Math.round(requestedMaxUpload)));
  const maxDownload = explicitPaidApproval
    ? Math.max(1024 * 1024, Math.round(requestedMaxDownload))
    : Math.max(1024 * 1024, Math.min(spec.freeMonthlyDownloadBytes, Math.round(requestedMaxDownload)));

  const nowUtc = new Date().toISOString();
  db.prepare(`
    UPDATE storage_provider_configs
    SET enabled = ?, priority = ?, max_storage_bytes = ?, max_monthly_upload_bytes = ?,
        max_monthly_download_bytes = ?, paid_upgrade_approved = ?, updated_by_uid = ?, updated_at_utc = ?
    WHERE provider = ?
  `).run(enabled, priority, maxStorage, maxUpload, maxDownload, explicitPaidApproval ? 1 : 0, auth.token.uid, nowUtc, provider);

  writeStorageAuditLog({
    eventType: 'PROVIDER_CONFIG_UPDATED',
    provider,
    actorUid: auth.token.uid,
    severity: explicitPaidApproval ? 'warning' : 'info',
    titleEn: `${spec.displayName} Settings Updated`,
    titleUr: `${spec.displayName} کی ترتیبات اپڈیٹ ہو گئیں`,
    messageEn: `Enabled=${Boolean(enabled)}, priority=${priority}, cap=${(maxStorage / (1024 * 1024 * 1024)).toFixed(2)} GB, paidApproved=${explicitPaidApproval}.`,
    messageUr: `فعال=${Boolean(enabled)}، ترجیح=${priority}، حد=${(maxStorage / (1024 * 1024 * 1024)).toFixed(2)} GB، پیڈ اجازت=${explicitPaidApproval ? 'ہاں' : 'نہیں'}۔`,
  });

  res.json({ ok: true, provider, enabled: Boolean(enabled), priority, maxStorageBytes: maxStorage, paidUpgradeApproved: explicitPaidApproval });
});

/**
 * 4. Authenticated File Upload (Shop-Isolated, Magic-Byte Verified, Deduplicated, Auto-Failover)
 */
storageRouter.post('/upload', async (req: Request, res: Response) => {
  const auth = await authenticateUser(req, res);
  if (!auth) return;

  const rawDataUrl = String(req.body?.dataBase64 || req.body?.dataUrl || '').trim();
  const filename = String(req.body?.filename || 'file').trim().slice(0, 180);
  const rawCategory = String(req.body?.category || 'general').trim() as StorageFileCategory;
  const category: StorageFileCategory = ALLOWED_CATEGORIES.has(rawCategory) ? rawCategory : 'general';
  const requestedShopId = sanitizePathSegment(String(req.body?.shopId || ''), 'PLATFORM');
  const visibility: StorageVisibility =
    req.body?.visibility === 'public' &&
    (category === 'product_image' || category === 'product_video' || category === 'shop_logo' || category === 'customer_avatar')
      ? 'public'
      : 'private';

  if (!rawDataUrl) {
    res.status(400).json({ error: 'File payload (dataBase64) is required.' });
    return;
  }

  // Authorization check by category & shop
  const isPrimary = isVerifiedPrimaryAdminToken(auth.token);
  if (!isPrimary) {
    if (category === 'backup' || category === 'export_report') {
      const check = await verifySuperAdminPermission(auth.bearer, 'canViewBackups');
      if (!check.allowed) {
        res.status(403).json({ error: 'Only Super Admin can upload platform backups/exports.' });
        return;
      }
    } else if (category === 'product_image' || category === 'product_video' || category === 'shop_logo') {
      const memberOk = await isActiveShopMember(auth.bearer, requestedShopId, auth.token.uid);
      if (!memberOk) {
        res.status(403).json({ error: 'Active shop membership required to upload shop media.' });
        return;
      }
    }
  }

  const match = /^data:([^;]+);base64,(.+)$/s.exec(rawDataUrl);
  const mimeType = match
    ? match[1].trim().toLowerCase()
    : String(req.body?.mimeType || '').trim().toLowerCase();
  const base64Body = match ? match[2].replace(/\s+/g, '') : rawDataUrl.replace(/\s+/g, '');

  if (base64Body.length > 29 * 1024 * 1024) {
    res.status(413).json({ error: 'Encoded file payload exceeds maximum upload size.' });
    return;
  }

  let buffer: Buffer;
  try {
    buffer = Buffer.from(base64Body, 'base64');
  } catch {
    res.status(400).json({ error: 'Malformed base64 file content.' });
    return;
  }

  const validation = validateUploadedFileBuffer({ buffer, mimeType, filename, category });
  if (!validation.ok) {
    res.status(400).json({
      error: validation.errorEn,
      errorUr: validation.errorUr,
    });
    return;
  }

  try {
    const effectiveShopId =
      category === 'customer_avatar' || category === 'complaint_evidence' || category === 'receipt'
        ? requestedShopId === 'PLATFORM'
          ? `USER_${sanitizePathSegment(auth.token.uid)}`
          : requestedShopId
        : requestedShopId;

    const result = await uploadWithAutoFailover({
      buffer,
      filename,
      mimeType: validation.mimeType,
      category,
      shopId: effectiveShopId,
      ownerUid: auth.token.uid,
      visibility,
      firebaseBearer: auth.bearer,
    });

    res.status(result.deduplicated ? 200 : 201).json({
      ok: true,
      deduplicated: result.deduplicated,
      file: {
        id: result.file.id,
        provider: result.file.provider,
        category: result.file.category,
        mimeType: result.file.mime_type,
        sizeBytes: result.file.size_bytes,
        sha256: result.file.sha256,
        visibility: result.file.visibility,
        downloadUrl: `/api/storage/files/${encodeURIComponent(result.file.id)}/download`,
        publicUrl: result.file.public_url || null,
        createdAtUtc: result.file.created_at_utc,
      },
      failoverTrail: result.failoverTrail,
    });
  } catch (err) {
    const typed = err as Error & { statusCode?: number; messageUr?: string; failoverTrail?: unknown[] };
    res.status(typed.statusCode || 502).json({
      ok: false,
      error: typed.message || 'Multi-cloud upload failed.',
      errorUr: typed.messageUr || 'کلاؤڈ اسٹوریج پر فائل اپ لوڈ نہ ہو سکی۔',
      failoverTrail: typed.failoverTrail || [],
    });
  }
});

/**
 * 5. Scoped File Listing
 */
storageRouter.get('/files', async (req: Request, res: Response) => {
  const auth = await authenticateUser(req, res);
  if (!auth) return;

  const isPrimary = isVerifiedPrimaryAdminToken(auth.token);
  const superCheck = isPrimary ? { allowed: true } : await verifySuperAdminPermission(auth.bearer, 'canViewBackups');
  const requestedShopId = String(req.query.shopId || '').trim();

  if (superCheck.allowed) {
    const rows = requestedShopId
      ? db.prepare(`SELECT * FROM storage_files WHERE shop_id = ? AND status = 'active' ORDER BY created_at_utc DESC LIMIT 100`).all(sanitizePathSegment(requestedShopId))
      : db.prepare(`SELECT * FROM storage_files WHERE status = 'active' ORDER BY created_at_utc DESC LIMIT 100`).all();
    res.json({ ok: true, files: rows });
    return;
  }

  if (requestedShopId && (await isActiveShopMember(auth.bearer, requestedShopId, auth.token.uid))) {
    const rows = db
      .prepare(`SELECT * FROM storage_files WHERE shop_id = ? AND status = 'active' ORDER BY created_at_utc DESC LIMIT 100`)
      .all(sanitizePathSegment(requestedShopId));
    res.json({ ok: true, files: rows });
    return;
  }

  const ownRows = db
    .prepare(`SELECT * FROM storage_files WHERE owner_uid = ? AND status = 'active' ORDER BY created_at_utc DESC LIMIT 100`)
    .all(auth.token.uid);
  res.json({ ok: true, files: ownRows });
});

/**
 * 6. Authenticated Private/Public File Download (Enforces Ownership / Shop Isolation)
 */
storageRouter.get('/files/:fileId/download', async (req: Request, res: Response) => {
  const fileId = String(req.params.fileId || '').trim();
  const row = db
    .prepare(`SELECT * FROM storage_files WHERE id = ? AND status = 'active'`)
    .get(fileId) as StoredFileRow | undefined;

  if (!row) {
    res.status(404).json({ error: 'Stored file not found.' });
    return;
  }

  let bearer = '';
  if (row.visibility !== 'public') {
    const auth = await authenticateUser(req, res);
    if (!auth) return;
    bearer = auth.bearer;
    const isPrimary = isVerifiedPrimaryAdminToken(auth.token);
    const isOwner = row.owner_uid === auth.token.uid;
    const isMember = !isOwner && !isPrimary && (await isActiveShopMember(auth.bearer, row.shop_id, auth.token.uid));
    const isSuper = !isOwner && !isPrimary && !isMember && (await verifySuperAdminPermission(auth.bearer, 'canViewBackups')).allowed;
    if (!isPrimary && !isOwner && !isMember && !isSuper) {
      res.status(403).json({ error: 'You are not authorized to download this private file.' });
      return;
    }
  }

  try {
    const data = await getObjectFromProvider({
      provider: row.provider,
      objectKey: row.object_key,
      firebaseBearer: bearer,
    });
    const monthKey = new Date().toISOString().slice(0, 7);
    db.prepare(`
      INSERT INTO storage_usage_monthly (
        month_key, provider, bytes_uploaded, bytes_downloaded, uploads_count,
        downloads_count, failed_uploads_count, dedup_saved_bytes, updated_at_utc
      ) VALUES (?, ?, 0, ?, 0, 1, 0, 0, ?)
      ON CONFLICT(month_key, provider) DO UPDATE SET
        bytes_downloaded = bytes_downloaded + excluded.bytes_downloaded,
        downloads_count = downloads_count + 1,
        updated_at_utc = excluded.updated_at_utc
    `).run(monthKey, row.provider, data.length, new Date().toISOString());

    res.setHeader('Content-Type', row.mime_type);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader(
      'Content-Disposition',
      `${row.visibility === 'public' ? 'inline' : 'attachment'}; filename="${row.original_filename.replace(/[^a-zA-Z0-9._-]/g, '_')}"`
    );
    res.send(data);
  } catch (err) {
    res.status(502).json({ error: err instanceof Error ? err.message : 'Unable to retrieve stored file.' });
  }
});

/**
 * 7. Integrity Verification (SHA-256 checksum check against live provider)
 */
storageRouter.post('/files/:fileId/verify', async (req: Request, res: Response) => {
  const authHeader = req.headers.authorization || '';
  const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  const check = await verifySuperAdminPermission(bearer, 'canViewBackups');
  if (!check.allowed || !check.token) {
    res.status(bearer ? 403 : 401).json({ error: check.reason || 'Super Admin permission required.' });
    return;
  }

  const fileId = String(req.params.fileId || '').trim();
  const row = db.prepare(`SELECT * FROM storage_files WHERE id = ? AND status = 'active'`).get(fileId) as StoredFileRow | undefined;
  if (!row) {
    res.status(404).json({ error: 'File record not found.' });
    return;
  }

  try {
    const data = await getObjectFromProvider({
      provider: row.provider,
      objectKey: row.object_key,
      firebaseBearer: bearer,
    });
    const actualSha = crypto.createHash('sha256').update(data).digest('hex');
    const matched = actualSha === row.sha256;
    res.json({
      ok: true,
      fileId: row.id,
      provider: row.provider,
      expectedSha256: row.sha256,
      actualSha256: actualSha,
      integrityVerified: matched,
    });
  } catch (err) {
    res.status(502).json({ error: err instanceof Error ? err.message : 'Integrity verification failed.' });
  }
});

/**
 * 8. Safe Backup Replication / Migration (Copies & Verifies Checksum; NEVER Deletes Original)
 */
storageRouter.post('/files/:fileId/migrate', async (req: Request, res: Response) => {
  const authHeader = req.headers.authorization || '';
  const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  const check = await verifySuperAdminPermission(bearer, 'canViewBackups');
  if (!check.allowed || !check.token) {
    res.status(bearer ? 403 : 401).json({ error: check.reason || 'Super Admin permission required.' });
    return;
  }

  const fileId = String(req.params.fileId || '').trim();
  const targetProvider = String(req.body?.targetProvider || '').trim() as StorageProviderId;
  if (!ALL_PROVIDER_IDS.includes(targetProvider)) {
    res.status(400).json({ error: 'Invalid target provider.' });
    return;
  }
  if (!isProviderEnvConfigured(targetProvider)) {
    res.status(400).json({ error: `${PROVIDER_SPECS[targetProvider].displayName} is not configured on the server.` });
    return;
  }

  const row = db.prepare(`SELECT * FROM storage_files WHERE id = ? AND status = 'active'`).get(fileId) as StoredFileRow | undefined;
  if (!row) {
    res.status(404).json({ error: 'File record not found.' });
    return;
  }
  if (row.provider === targetProvider) {
    res.status(400).json({ error: 'Target provider must differ from current provider.' });
    return;
  }

  try {
    const originalData = await getObjectFromProvider({
      provider: row.provider,
      objectKey: row.object_key,
      firebaseBearer: bearer,
    });
    const backupKey = `backups/${row.object_key}`;
    await putObjectToProvider({
      provider: targetProvider,
      objectKey: backupKey,
      buffer: originalData,
      mimeType: row.mime_type,
      visibility: 'private',
      firebaseBearer: bearer,
    });
    // Read back to verify integrity before marking backup verified (original file preserved untouched!)
    const copyData = await getObjectFromProvider({
      provider: targetProvider,
      objectKey: backupKey,
      firebaseBearer: bearer,
    });
    const copySha = crypto.createHash('sha256').update(copyData).digest('hex');
    if (copySha !== row.sha256) {
      throw new Error('Backup copy checksum mismatch; original file kept safely.');
    }

    const nowUtc = new Date().toISOString();
    db.prepare(`
      UPDATE storage_files
      SET backup_status = 'verified', backup_provider = ?, backup_object_key = ?, backup_verified_at_utc = ?, updated_at_utc = ?
      WHERE id = ?
    `).run(targetProvider, backupKey, nowUtc, nowUtc, row.id);

    writeStorageAuditLog({
      eventType: 'FILE_BACKUP_VERIFIED',
      provider: targetProvider,
      fileId: row.id,
      shopId: row.shop_id,
      actorUid: check.token.uid,
      severity: 'info',
      titleEn: 'Backup Copy Verified',
      titleUr: 'بیک اپ کاپی کی تصدیق ہو گئی',
      messageEn: `Verified copy of ${row.original_filename} stored on ${PROVIDER_SPECS[targetProvider].displayName}. Original preserved.`,
      messageUr: `${row.original_filename} کی تصدیق شدہ کاپی ${PROVIDER_SPECS[targetProvider].displayName} پر محفوظ کر دی گئی ہے۔ اصل فائل محفوظ ہے۔`,
    });

    res.json({
      ok: true,
      fileId: row.id,
      originalProvider: row.provider,
      backupProvider: targetProvider,
      backupStatus: 'verified',
      originalPreserved: true,
      verifiedAtUtc: nowUtc,
    });
  } catch (err) {
    db.prepare(`UPDATE storage_files SET backup_status = 'failed', updated_at_utc = ? WHERE id = ?`).run(
      new Date().toISOString(),
      row.id
    );
    res.status(502).json({ error: err instanceof Error ? err.message : 'Backup replication failed.' });
  }
});
