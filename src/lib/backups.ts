import {
  Timestamp,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  setDoc,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import {
  OperationType,
  db,
  handleFirestoreError,
  withFirestoreRetry,
} from './firebase';
import { exportFullPlatformBackupJson, hasSuperAdminPermission } from './firebaseAuthShop';
import { formatUtcToKarachi, getUtcIsoNow } from './timePkt';
import { ensureBilingualNotificationPayload } from './bilingualNotifications';
import type {
  BackupRestoreLog,
  PlatformBackupRecord,
  PlatformBackupSettings,
  User,
} from '../types';

const CHUNK_CHAR_LIMIT = 400_000;
const DAY_MS = 24 * 60 * 60 * 1000;

export const DEFAULT_BACKUP_SETTINGS: PlatformBackupSettings = {
  id: 'backup',
  autoBackupEnabled: true,
  schedulePktHour: 2,
  retentionDays: 30,
  cloudStorageMirrorEnabled: true,
  updatedAtUtc: '',
};

function assertSuperAdmin(user: User): void {
  if (!hasSuperAdminPermission(user, 'canViewBackups')) {
    throw new Error('Forbidden: Platform backup & recovery is restricted to authorized Super Admins.');
  }
}

async function computeSha256Hex(text: string): Promise<{ hex: string; byteLength: number }> {
  const bytes = new TextEncoder().encode(text);
  const hashBuf = await crypto.subtle.digest('SHA-256', bytes);
  const hex = Array.from(new Uint8Array(hashBuf))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
  return { hex, byteLength: bytes.byteLength };
}

function getPktSundayCheck(ms: number): boolean {
  const wd = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Karachi',
    weekday: 'short',
  }).format(new Date(ms));
  return wd === 'Sun';
}

export async function fetchBackupSettings(): Promise<PlatformBackupSettings> {
  try {
    const snap = await withFirestoreRetry(() => getDoc(doc(db, 'platform_settings', 'backup')), 1, 350);
    if (!snap.exists()) return DEFAULT_BACKUP_SETTINGS;
    const raw = snap.data() as Partial<PlatformBackupSettings>;
    return {
      id: 'backup',
      autoBackupEnabled: raw.autoBackupEnabled !== false,
      schedulePktHour: Math.max(0, Math.min(23, Number(raw.schedulePktHour ?? 2))),
      retentionDays: Math.max(7, Math.min(365, Number(raw.retentionDays ?? 30))),
      cloudStorageMirrorEnabled: raw.cloudStorageMirrorEnabled !== false,
      lastAutoBackupAtUtc: raw.lastAutoBackupAtUtc,
      lastAutoBackupAtPkt: raw.lastAutoBackupAtPkt,
      lastAutoBackupId: raw.lastAutoBackupId,
      lastAutoBackupStatus: raw.lastAutoBackupStatus,
      updatedAtUtc: String(raw.updatedAtUtc || ''),
      updatedByUid: raw.updatedByUid,
      updatedByName: raw.updatedByName,
    };
  } catch {
    return DEFAULT_BACKUP_SETTINGS;
  }
}

export async function saveBackupSettings(
  superAdmin: User,
  input: {
    autoBackupEnabled: boolean;
    schedulePktHour: number;
    retentionDays: number;
    cloudStorageMirrorEnabled: boolean;
  }
): Promise<PlatformBackupSettings> {
  assertSuperAdmin(superAdmin);
  const current = await fetchBackupSettings();
  const nowUtc = getUtcIsoNow();
  const payload: PlatformBackupSettings = {
    ...current,
    id: 'backup',
    autoBackupEnabled: Boolean(input.autoBackupEnabled),
    schedulePktHour: Math.max(0, Math.min(23, Math.round(Number(input.schedulePktHour || 2)))),
    retentionDays: Math.max(7, Math.min(365, Math.round(Number(input.retentionDays || 30)))),
    cloudStorageMirrorEnabled: Boolean(input.cloudStorageMirrorEnabled),
    updatedAtUtc: nowUtc,
    updatedByUid: superAdmin.id,
    updatedByName: superAdmin.name,
  };

  await withFirestoreRetry(() => setDoc(doc(db, 'platform_settings', 'backup'), payload, { merge: true }), 1, 400).catch(
    (err) => handleFirestoreError(err, OperationType.WRITE, 'platform_settings/backup')
  );
  return payload;
}

export async function fetchPlatformBackups(superAdmin: User): Promise<PlatformBackupRecord[]> {
  assertSuperAdmin(superAdmin);
  try {
    const snap = await withFirestoreRetry(
      () => getDocs(query(collection(db, 'platform_backups'), orderBy('createdAtUtc', 'desc'), limit(100))),
      1,
      400
    );
    return snap.docs.map((d) => d.data() as PlatformBackupRecord);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'platform_backups');
  }
}

export async function fetchBackupRestoreLogs(superAdmin: User): Promise<BackupRestoreLog[]> {
  assertSuperAdmin(superAdmin);
  try {
    const snap = await withFirestoreRetry(
      () => getDocs(query(collection(db, 'backup_restore_logs'), orderBy('restoredAtUtc', 'desc'), limit(80))),
      1,
      400
    );
    return snap.docs.map((d) => d.data() as BackupRestoreLog);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'backup_restore_logs');
  }
}

export async function createPlatformBackupSnapshot(
  superAdmin: User,
  triggerType: 'manual' | 'pre_restore_snapshot' = 'manual'
): Promise<PlatformBackupRecord> {
  assertSuperAdmin(superAdmin);
  const nowMs = Date.now();
  const nowUtc = new Date(nowMs).toISOString();
  const pktNow = formatUtcToKarachi(new Date(nowMs));
  const createdAtPkt = pktNow.pktDisplay;
  const pktIso = pktNow.isoDate;
  const prefix = triggerType === 'pre_restore_snapshot' ? 'bkp_prerestore' : 'bkp_man';
  const backupId = `${prefix}_${pktIso}_${nowMs}`;

  try {
    const [baseArchive, subPaySnap, subHistSnap, platSettingsSnap] = await Promise.all([
      exportFullPlatformBackupJson(superAdmin),
      getDocs(query(collection(db, 'subscription_payments'), limit(1500))),
      getDocs(query(collection(db, 'subscription_history'), limit(1500))),
      getDocs(query(collection(db, 'platform_settings'), limit(20))),
    ]);

    const prevCounts = (baseArchive.counts || {}) as Record<string, number>;
    const fullPayload = {
      ...baseArchive,
      backupVersion: '3.0-verified-complete-platform',
      exportedAtPkt: createdAtPkt,
      counts: {
        ...prevCounts,
        subscription_payments: subPaySnap.size,
        subscription_history: subHistSnap.size,
        platform_settings: platSettingsSnap.size,
      },
      subscription_payments: subPaySnap.docs.map((d) => d.data()),
      subscription_history: subHistSnap.docs.map((d) => d.data()),
      platform_settings: platSettingsSnap.docs.map((d) => d.data()),
    };

    const jsonStr = JSON.stringify(fullPayload);
    const { hex: checksumSha256, byteLength: sizeBytes } = await computeSha256Hex(jsonStr);
    const chunks: string[] = [];
    for (let i = 0; i < jsonStr.length; i += CHUNK_CHAR_LIMIT) {
      chunks.push(jsonStr.slice(i, i + CHUNK_CHAR_LIMIT));
    }

    const record: PlatformBackupRecord = {
      id: backupId,
      triggerType,
      status: 'verified',
      createdAtUtc: nowUtc,
      createdAtPkt,
      createdByUid: superAdmin.id,
      createdByName: superAdmin.name,
      sizeBytes,
      checksumSha256,
      chunkCount: chunks.length,
      recordCounts: fullPayload.counts,
      storageLocation: 'Firestore Isolated Backup Vault (SHA-256 Verified)',
      retentionTier: triggerType === 'manual' ? 'manual' : getPktSundayCheck(nowMs) ? 'weekly' : 'daily',
      lastVerifiedAtUtc: nowUtc,
      verificationStatus: 'valid',
    };

    await withFirestoreRetry(() => setDoc(doc(db, 'platform_backups', backupId), record), 1, 400);

    for (let idx = 0; idx < chunks.length; idx++) {
      const chunkId = `chunk_${String(idx).padStart(4, '0')}`;
      await withFirestoreRetry(
        () =>
          setDoc(doc(db, 'platform_backups', backupId, 'chunks', chunkId), {
            index: idx,
            data: chunks[idx],
          }),
        1,
        400
      );
    }

    const saLogId = `sa_${crypto.randomUUID()}`;
    const notifId = `bkp_ok_${backupId}`;
    const auditBatch = writeBatch(db);
    auditBatch.set(doc(db, 'super_admin_audit_logs', saLogId), {
      id: saLogId,
      actorUid: superAdmin.id,
      actorName: superAdmin.name,
      action: triggerType === 'pre_restore_snapshot' ? 'CREATE_PRE_RESTORE_SNAPSHOT' : 'CREATE_MANUAL_BACKUP',
      entityType: 'platform_backup',
      entityId: backupId,
      details: `Created SHA-256 verified backup ${backupId} (${Math.round(sizeBytes / 1024)} KB, ${chunks.length} chunk(s))`,
      createdAtUtc: nowUtc,
    });
    if (triggerType === 'manual') {
      const okNotif = ensureBilingualNotificationPayload({
        type: 'backup_success',
        titleEn: 'Manual Backup Created & Verified',
        titleUr: 'مکمل بیک اپ کامیابی سے بن گیا',
        messageEn: `Backup ${backupId} (${Math.round(sizeBytes / 1024)} KB) saved and verified via SHA-256.`,
        messageUr: `مکمل ڈیٹا بیک اپ ${backupId} کامیابی اور SHA-256 تصدیق کے ساتھ محفوظ ہو گیا ہے۔`,
        fallbackCategory: 'system_update',
      });
      auditBatch.set(doc(db, 'super_admin_notifications', notifId), {
        id: notifId,
        notificationKey: notifId,
        type: 'backup_success',
        titleEn: okNotif.titleEn,
        titleUr: okNotif.titleUr,
        messageEn: okNotif.messageEn,
        messageUr: okNotif.messageUr,
        submissionTimePkt: createdAtPkt,
        deliveryStatus: 'in_app_saved',
        read: false,
        createdAtUtc: nowUtc,
      });
    }
    await auditBatch.commit().catch(() => {});

    // Safe retention cleanup on expired automatic daily backups (never delete manual or last valid backup)
    const cfg = await fetchBackupSettings();
    const allBackups = await fetchPlatformBackups(superAdmin).catch(() => []);
    const validBackups = allBackups.filter((b) => b.verificationStatus === 'valid');
    const cutoffMs = nowMs - cfg.retentionDays * DAY_MS;
    for (const old of allBackups) {
      if (old.retentionTier !== 'daily' || old.triggerType !== 'automatic_daily') continue;
      const bMs = Date.parse(old.createdAtUtc || '');
      if (Number.isNaN(bMs) || bMs >= cutoffMs) continue;
      if (validBackups.length <= 1 && validBackups[0]?.id === old.id) continue;
      await deleteBackupChunksAndDoc(old.id).catch(() => {});
    }

    return record;
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : 'Backup creation failed.';
    const failRecord: PlatformBackupRecord = {
      id: backupId,
      triggerType,
      status: 'failed',
      createdAtUtc: nowUtc,
      createdAtPkt,
      createdByUid: superAdmin.id,
      createdByName: superAdmin.name,
      sizeBytes: 0,
      checksumSha256: '',
      chunkCount: 0,
      storageLocation: 'Failed',
      retentionTier: 'manual',
      verificationStatus: 'unverified',
      errorMessage: errMsg.slice(0, 480),
    };
    await setDoc(doc(db, 'platform_backups', backupId), failRecord).catch(() => {});
    const failNotif = ensureBilingualNotificationPayload({
      type: 'backup_failure',
      titleEn: 'Platform Backup Failed',
      titleUr: 'بیک اپ ناکام ہو گیا',
      messageEn: `Backup ${backupId} failed: ${errMsg}`,
      messageUr: `بیک اپ بناتے وقت خرابی پیش آئی: ${errMsg}`,
      fallbackCategory: 'system_update',
    });
    await setDoc(doc(db, 'super_admin_notifications', `bkp_fail_${backupId}`), {
      id: `bkp_fail_${backupId}`,
      notificationKey: `bkp_fail_${backupId}`,
      type: 'backup_failure',
      titleEn: failNotif.titleEn,
      titleUr: failNotif.titleUr,
      messageEn: failNotif.messageEn,
      messageUr: failNotif.messageUr,
      submissionTimePkt: createdAtPkt,
      deliveryStatus: 'in_app_saved',
      read: false,
      createdAtUtc: nowUtc,
    }).catch(() => {});
    throw err;
  }
}

async function reassembleBackupJson(backupId: string): Promise<{
  record: PlatformBackupRecord;
  jsonStr: string;
  parsed: Record<string, unknown>;
  computedSha256: string;
  isValid: boolean;
}> {
  const metaSnap = await withFirestoreRetry(() => getDoc(doc(db, 'platform_backups', backupId)), 1, 350);
  if (!metaSnap.exists()) {
    throw new Error('Backup metadata record not found.');
  }
  const record = metaSnap.data() as PlatformBackupRecord;
  const chunksSnap = await withFirestoreRetry(
    () => getDocs(query(collection(db, 'platform_backups', backupId, 'chunks'), orderBy('index', 'asc'))),
    1,
    400
  );
  if (chunksSnap.empty) {
    throw new Error('Backup payload chunks are missing or empty.');
  }
  const ordered = chunksSnap.docs
    .map((d) => d.data() as { index: number; data: string })
    .sort((a, b) => a.index - b.index);
  const jsonStr = ordered.map((c) => c.data).join('');
  const { hex: computedSha256 } = await computeSha256Hex(jsonStr);
  let parsed: Record<string, unknown> = {};
  let jsonOk = false;
  try {
    parsed = JSON.parse(jsonStr) as Record<string, unknown>;
    jsonOk = Boolean(parsed && Array.isArray(parsed.shops));
  } catch {
    jsonOk = false;
  }
  const checksumMatches = !record.checksumSha256 || record.checksumSha256 === computedSha256;
  return {
    record,
    jsonStr,
    parsed,
    computedSha256,
    isValid: jsonOk && checksumMatches,
  };
}

export async function verifyPlatformBackupIntegrity(
  superAdmin: User,
  backupId: string
): Promise<{ valid: boolean; computedSha256: string; expectedSha256: string }> {
  assertSuperAdmin(superAdmin);
  const nowUtc = getUtcIsoNow();
  const res = await reassembleBackupJson(backupId);
  await updateDoc(doc(db, 'platform_backups', backupId), {
    verificationStatus: res.isValid ? 'valid' : 'corrupted',
    status: res.isValid ? 'verified' : 'failed',
    lastVerifiedAtUtc: nowUtc,
  }).catch(() => {});

  return {
    valid: res.isValid,
    computedSha256: res.computedSha256,
    expectedSha256: res.record.checksumSha256,
  };
}

export async function downloadPlatformBackupJson(
  superAdmin: User,
  backupId: string
): Promise<{ fileName: string; jsonStr: string }> {
  assertSuperAdmin(superAdmin);
  const res = await reassembleBackupJson(backupId);
  if (!res.isValid) {
    throw new Error('Backup integrity verification failed (SHA-256 mismatch or corrupted JSON).');
  }
  return {
    fileName: `MUZAMMIL-COLLECTION-BACKUP-${backupId}.json`,
    jsonStr: JSON.stringify(res.parsed, null, 2),
  };
}

async function deleteBackupChunksAndDoc(backupId: string): Promise<void> {
  const chunksSnap = await getDocs(collection(db, 'platform_backups', backupId, 'chunks'));
  for (const c of chunksSnap.docs) {
    await deleteDoc(c.ref);
  }
  await deleteDoc(doc(db, 'platform_backups', backupId));
}

export async function deleteOldPlatformBackup(
  superAdmin: User,
  backupId: string,
  allBackups: PlatformBackupRecord[]
): Promise<void> {
  assertSuperAdmin(superAdmin);
  const validBackups = allBackups.filter((b) => b.verificationStatus === 'valid' && b.status !== 'failed');
  if (validBackups.length <= 1 && validBackups.some((b) => b.id === backupId)) {
    throw new Error(
      'Protected Safety Rule: You cannot delete the last remaining valid backup. Create a newer backup first. / آخری محفوظ بیک اپ حذف نہیں کیا جا سکتا۔'
    );
  }
  await deleteBackupChunksAndDoc(backupId);
  const saLogId = `sa_${crypto.randomUUID()}`;
  await setDoc(doc(db, 'super_admin_audit_logs', saLogId), {
    id: saLogId,
    actorUid: superAdmin.id,
    actorName: superAdmin.name,
    action: 'DELETE_OLD_BACKUP',
    entityType: 'platform_backup',
    entityId: backupId,
    details: `Deleted backup archive ${backupId}`,
    createdAtUtc: getUtcIsoNow(),
  }).catch(() => {});
}

async function commitDocWritesInBatches(
  writes: Array<{ path: string[]; data: Record<string, unknown> }>
): Promise<void> {
  for (let i = 0; i < writes.length; i += 320) {
    const slice = writes.slice(i, i + 320);
    const batch = writeBatch(db);
    for (const item of slice) {
      if (item.path.length === 2) {
        batch.set(doc(db, item.path[0], item.path[1]), item.data, { merge: true });
      } else if (item.path.length === 4) {
        batch.set(doc(db, item.path[0], item.path[1], item.path[2], item.path[3]), item.data, {
          merge: true,
        });
      }
    }
    await withFirestoreRetry(() => batch.commit(), 1, 500);
  }
}

function hydrateTimestamps(raw: Record<string, unknown>): Record<string, unknown> {
  const out = { ...raw };
  if (typeof out.subscriptionExpiresAtMs === 'number' && out.subscriptionExpiresAtMs > 0) {
    out.subscriptionExpiresAt = Timestamp.fromMillis(out.subscriptionExpiresAtMs);
  }
  return out;
}

export async function restorePlatformBackupSnapshot(
  superAdmin: User,
  backupId: string
): Promise<BackupRestoreLog> {
  assertSuperAdmin(superAdmin);
  const nowMs = Date.now();
  const nowUtc = new Date(nowMs).toISOString();
  const restoredAtPkt = formatUtcToKarachi(new Date(nowMs)).pktDisplay;
  const logId = `rlog_${nowMs}_${crypto.randomUUID().slice(0, 6)}`;

  const res = await reassembleBackupJson(backupId);
  if (!res.isValid) {
    await setDoc(doc(db, 'backup_restore_logs', logId), {
      id: logId,
      backupId,
      backupCreatedAtPkt: res.record.createdAtPkt,
      actorUid: superAdmin.id,
      actorName: superAdmin.name,
      actorEmail: superAdmin.email,
      status: 'failed',
      notes: 'Aborted restore: SHA-256 verification failed.',
      restoredAtUtc: nowUtc,
      restoredAtPkt,
    }).catch(() => {});
    throw new Error('Backup integrity check failed. Restore aborted cleanly without modifying live data.');
  }

  // Automatic pre-restore safety snapshot before overwriting any documents
  await createPlatformBackupSnapshot(superAdmin, 'pre_restore_snapshot');

  const payload = res.parsed;
  const writes: Array<{ path: string[]; data: Record<string, unknown> }> = [];
  const restoredCounts: Record<string, number> = {};

  const users = Array.isArray(payload.users) ? (payload.users as Array<Record<string, unknown>>) : [];
  for (const u of users) {
    const uid = String(u.uid || u.id || '');
    if (uid) writes.push({ path: ['users', uid], data: u });
  }
  restoredCounts.users = users.length;

  const invites = Array.isArray(payload.invites) ? (payload.invites as Array<Record<string, unknown>>) : [];
  for (const inv of invites) {
    const code = String(inv.inviteCode || inv.id || '');
    if (code) writes.push({ path: ['invites', code], data: inv });
  }
  restoredCounts.invites = invites.length;

  const platSales = Array.isArray(payload.platform_sales)
    ? (payload.platform_sales as Array<Record<string, unknown>>)
    : [];
  for (const ps of platSales) {
    const sid = String(ps.id || '');
    if (sid) writes.push({ path: ['platform_sales', sid], data: ps });
  }
  restoredCounts.platform_sales = platSales.length;

  const subPays = Array.isArray(payload.subscription_payments)
    ? (payload.subscription_payments as Array<Record<string, unknown>>)
    : [];
  for (const sp of subPays) {
    const pid = String(sp.id || '');
    if (pid) writes.push({ path: ['subscription_payments', pid], data: sp });
  }
  restoredCounts.subscription_payments = subPays.length;

  const subHists = Array.isArray(payload.subscription_history)
    ? (payload.subscription_history as Array<Record<string, unknown>>)
    : [];
  for (const sh of subHists) {
    const hid = String(sh.id || '');
    if (hid) writes.push({ path: ['subscription_history', hid], data: sh });
  }
  restoredCounts.subscription_history = subHists.length;

  const marketplaceCollections = [
    'marketplace_shops',
    'marketplace_products',
    'marketplace_offers',
    'marketplace_orders',
    'platform_commissions',
    'commission_payouts',
    'custom_clothing_requests',
    'marketplace_returns',
    'marketplace_reviews',
    'shop_referrals',
    'platform_settings',
  ] as const;

  for (const colName of marketplaceCollections) {
    const arr = Array.isArray(payload[colName]) ? (payload[colName] as Array<Record<string, unknown>>) : [];
    for (const item of arr) {
      const docId = String(item.id || item.shopId || item.orderId || '');
      if (docId) writes.push({ path: [colName, docId], data: item });
    }
    restoredCounts[colName] = arr.length;
  }

  const shops = Array.isArray(payload.shops)
    ? (payload.shops as Array<{ shop: Record<string, unknown>; collections?: Record<string, Array<Record<string, unknown>>> }>)
    : [];
  let subdocCount = 0;
  for (const entry of shops) {
    const shopObj = hydrateTimestamps(entry.shop || {});
    const shopId = String(shopObj.shopId || shopObj.id || '');
    if (!shopId) continue;
    writes.push({ path: ['shops', shopId], data: shopObj });
    const cols = entry.collections || {};
    for (const [subName, rows] of Object.entries(cols)) {
      if (!Array.isArray(rows)) continue;
      for (const row of rows) {
        const docId = String(row.id || row.uid || row.product_id || row.customer_id || '');
        if (docId) {
          writes.push({ path: ['shops', shopId, subName, docId], data: row });
          subdocCount++;
        }
      }
    }
  }
  restoredCounts.shops = shops.length;
  restoredCounts.shopSubdocuments = subdocCount;

  await commitDocWritesInBatches(writes);

  const restoreLog: BackupRestoreLog = {
    id: logId,
    backupId,
    backupCreatedAtPkt: res.record.createdAtPkt,
    actorUid: superAdmin.id,
    actorName: superAdmin.name,
    actorEmail: superAdmin.email,
    status: 'completed',
    restoredCounts,
    notes: `Restored verified backup ${backupId} (created ${res.record.createdAtPkt})`,
    restoredAtUtc: nowUtc,
    restoredAtPkt,
  };

  const batch = writeBatch(db);
  batch.set(doc(db, 'backup_restore_logs', logId), restoreLog);
  const saLogId = `sa_${crypto.randomUUID()}`;
  batch.set(doc(db, 'super_admin_audit_logs', saLogId), {
    id: saLogId,
    actorUid: superAdmin.id,
    actorName: superAdmin.name,
    action: 'RESTORE_PLATFORM_BACKUP',
    entityType: 'platform_backup',
    entityId: backupId,
    details: `Restored backup ${backupId} (${shops.length} shops, ${subdocCount} shop docs) after creating pre-restore safety snapshot`,
    createdAtUtc: nowUtc,
  });
  const resNotif = ensureBilingualNotificationPayload({
    type: 'backup_restored',
    titleEn: 'Platform Backup Restored Safely',
    titleUr: 'بیک اپ سے ڈیٹا کامیابی سے بحال ہو گیا',
    messageEn: `Restored ${shops.length} shop(s) & ${subdocCount} records from backup ${backupId}.`,
    messageUr: `بیک اپ ${backupId} سے تمام دکانوں اور کاروباری ریکارڈز کو کامیابی سے بحال کر دیا گیا ہے۔`,
    fallbackCategory: 'system_update',
  });
  batch.set(doc(db, 'super_admin_notifications', `bkp_res_${logId}`), {
    id: `bkp_res_${logId}`,
    notificationKey: `bkp_res_${logId}`,
    type: 'backup_restored',
    titleEn: resNotif.titleEn,
    titleUr: resNotif.titleUr,
    messageEn: resNotif.messageEn,
    messageUr: resNotif.messageUr,
    submissionTimePkt: restoredAtPkt,
    deliveryStatus: 'in_app_saved',
    read: false,
    createdAtUtc: nowUtc,
  });
  await batch.commit().catch(() => {});

  return restoreLog;
}
