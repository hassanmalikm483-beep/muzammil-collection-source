import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Router, type Request, type Response } from 'express';
import { db } from '../db.ts';
import { verifyFirebaseIdToken, verifySuperAdminPermission } from './security.ts';

export const invoicesRouter = Router();

const VERIFICATION_ID_RE = /^MCV-[A-Z0-9-]{8,44}$/;

function loadFirebaseCfg(): { projectId: string; firestoreDatabaseId: string } {
  try {
    const raw = JSON.parse(
      fs.readFileSync(path.resolve(process.cwd(), 'firebase-applet-config.json'), 'utf8')
    ) as { projectId?: string; firestoreDatabaseId?: string };
    return {
      projectId: String(raw.projectId || ''),
      firestoreDatabaseId: String(raw.firestoreDatabaseId || '(default)'),
    };
  } catch {
    return { projectId: '', firestoreDatabaseId: '(default)' };
  }
}

function getBearer(req: Request): string {
  const h = req.headers.authorization || '';
  return h.startsWith('Bearer ') ? h.slice(7).trim() : '';
}

const EPHEMERAL_DEV_HMAC_KEY = crypto.randomBytes(32).toString('hex');
let warnedMissingSecret = false;

const PRODUCTION_HMAC_WARNING =
  'Set OTP_ENCRYPTION_KEY or SESSION_SECRET in production for persistent HMAC seals.';

function computeIntegrityCode(payload: {
  verificationId: string;
  invoiceNumber: string;
  shopId: string;
  finalPayable: number;
  amountReceived: number;
  remainingBalance: number;
  status: string;
}): { code: string; warning?: string } {
  const isProduction = process.env.NODE_ENV === 'production';
  const configuredSecret = process.env.OTP_ENCRYPTION_KEY || process.env.SESSION_SECRET || '';
  if (!configuredSecret && isProduction) {
    if (!warnedMissingSecret) {
      warnedMissingSecret = true;
      console.warn(`[invoices] ${PRODUCTION_HMAC_WARNING} Returning unsealed invoice record.`);
    }
    return { code: '', warning: PRODUCTION_HMAC_WARNING };
  }
  let secret = configuredSecret;
  if (!secret) {
    if (!warnedMissingSecret) {
      warnedMissingSecret = true;
      console.warn(
        '[invoices] OTP_ENCRYPTION_KEY/SESSION_SECRET not set (dev mode); using ephemeral runtime HMAC key.'
      );
    }
    secret = EPHEMERAL_DEV_HMAC_KEY;
  }
  const code = crypto
    .createHmac('sha256', secret)
    .update(
      `${payload.verificationId}|${payload.invoiceNumber}|${payload.shopId}|${payload.finalPayable}|${payload.amountReceived}|${payload.remainingBalance}|${payload.status}`
    )
    .digest('hex')
    .slice(0, 16)
    .toUpperCase();
  return { code };
}

async function verifyFirestoreShopMembership(
  bearer: string,
  shopId: string,
  uid: string
): Promise<{ ok: boolean; isOwner: boolean; memberStatus: string; canPrintReceipts: boolean; canReprintReceipts: boolean }> {
  const cfg = loadFirebaseCfg();
  if (!cfg.projectId || !shopId || !uid) {
    return { ok: false, isOwner: false, memberStatus: 'unknown', canPrintReceipts: false, canReprintReceipts: false };
  }
  try {
    const memberUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
      cfg.projectId
    )}/databases/${encodeURIComponent(cfg.firestoreDatabaseId)}/documents/shops/${encodeURIComponent(
      shopId
    )}/members/${encodeURIComponent(uid)}`;
    const res = await fetch(memberUrl, {
      headers: { Authorization: `Bearer ${bearer}` },
    });
    if (!res.ok) {
      // Check super admin fallback
      const sa = await verifySuperAdminPermission(bearer);
      if (sa.allowed) {
        return { ok: true, isOwner: true, memberStatus: 'active', canPrintReceipts: true, canReprintReceipts: true };
      }
      return { ok: false, isOwner: false, memberStatus: 'denied', canPrintReceipts: false, canReprintReceipts: false };
    }
    const docData = (await res.json()) as {
      fields?: Record<string, { stringValue?: string; booleanValue?: boolean; mapValue?: { fields?: Record<string, { booleanValue?: boolean }> } }>;
    };
    const fields = docData.fields || {};
    const status = String(fields.status?.stringValue || 'inactive');
    const role = String(fields.role?.stringValue || 'employee');
    const isActive = status === 'active' && fields.isActive?.booleanValue !== false;
    const isOwner = isActive && (role === 'owner' || role === 'super_admin');
    const permFields = fields.permissions?.mapValue?.fields || {};
    const canPrintReceipts = isOwner || permFields.canPrintReceipts?.booleanValue !== false;
    const canReprintReceipts = isOwner || permFields.canReprintReceipts?.booleanValue === true;
    return {
      ok: isActive,
      isOwner,
      memberStatus: status,
      canPrintReceipts: isActive && canPrintReceipts,
      canReprintReceipts: isActive && canReprintReceipts,
    };
  } catch {
    return { ok: false, isOwner: false, memberStatus: 'error', canPrintReceipts: false, canReprintReceipts: false };
  }
}

// ── 1. Register / Update Privacy-Safe Invoice Verification Snapshot (Auth + Shop Member Required) ──
invoicesRouter.post('/register-verification', async (req: Request, res: Response) => {
  const bearer = getBearer(req);
  const authUser = await verifyFirebaseIdToken(bearer);
  if (!authUser) {
    res.status(401).json({ error: 'Authentication required to register invoice verification.' });
    return;
  }

  const body = (req.body || {}) as Record<string, unknown>;
  const verificationId = String(body.verificationId || '').trim().toUpperCase();
  const shopId = String(body.shopId || '').trim();
  const invoiceNumber = String(body.invoiceNumber || '').trim().slice(0, 64);

  if (!VERIFICATION_ID_RE.test(verificationId) || !shopId || !invoiceNumber) {
    res.status(400).json({ error: 'Invalid verificationId, shopId, or invoiceNumber.' });
    return;
  }

  const membership = await verifyFirestoreShopMembership(bearer, shopId, authUser.uid);
  if (!membership.ok) {
    res.status(403).json({ error: 'Unauthorized shop membership for invoice verification.' });
    return;
  }

  const rawItems = Array.isArray(body.items) ? body.items.slice(0, 100) : [];
  const safeItems = rawItems.map((it) => {
    const row = (it && typeof it === 'object' ? it : {}) as Record<string, unknown>;
    return {
      productName: String(row.productName || 'Item').slice(0, 120),
      quantity: Math.max(0, Math.min(1_000_000, Number(row.quantity) || 0)),
      unitPrice: Math.max(0, Number(row.unitPrice) || 0),
      lineTotal: Math.max(0, Number(row.lineTotal) || 0),
    };
  });

  const statusRaw = String(body.status || 'valid');
  const status: 'valid' | 'cancelled' | 'corrected' =
    statusRaw === 'cancelled' || statusRaw === 'corrected' ? statusRaw : 'valid';
  const finalPayable = Math.max(0, Number(body.finalPayable) || 0);
  const amountReceived = Math.max(0, Number(body.amountReceived) || 0);
  const remainingBalance = Math.max(0, Number(body.remainingBalance) || 0);
  const shopName = String(body.shopName || 'MUZAMMIL COLLECTION').slice(0, 120);
  const shopCode = String(body.shopCode || '').slice(0, 40);
  const customerLabel = String(body.customerLabel || 'Customer').slice(0, 120);
  const currency = String(body.currency || 'PKR').slice(0, 12);
  const txDate = String(body.txDate || '').slice(0, 20);
  const txTime = String(body.txTime || '').slice(0, 20);
  const nowUtc = new Date().toISOString();

  const { code: integrityCode, warning: integrityWarning } = computeIntegrityCode({
    verificationId,
    invoiceNumber,
    shopId,
    finalPayable,
    amountReceived,
    remainingBalance,
    status,
  });

  // Prevent non-owners from mutating an existing verification status to hide fraud
  const existing = db
    .prepare(`SELECT status, final_payable, shop_id FROM invoice_verifications WHERE verification_id = ?`)
    .get(verificationId) as { status?: string; final_payable?: number; shop_id?: string } | undefined;

  if (existing && existing.shop_id && existing.shop_id !== shopId) {
    res.status(403).json({ error: 'Cross-shop invoice verification overwrite blocked.' });
    return;
  }
  if (existing && !membership.isOwner) {
    res.status(403).json({ error: 'Only Shop Owner or Super Admin can modify an existing invoice verification record.' });
    return;
  }
  if (existing && existing.status === 'cancelled' && status !== 'cancelled') {
    res.status(409).json({
      error: 'A cancelled invoice cannot be changed back to valid or corrected.',
    });
    return;
  }

  db.prepare(`
    INSERT INTO invoice_verifications (
      verification_id, invoice_number, shop_id, shop_name, shop_code,
      customer_label, items_json, final_payable, amount_received, remaining_balance,
      currency, tx_date, tx_time, status, integrity_code, registered_by_uid, updated_at_utc
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(verification_id) DO UPDATE SET
      shop_name = excluded.shop_name,
      shop_code = excluded.shop_code,
      customer_label = excluded.customer_label,
      items_json = excluded.items_json,
      final_payable = excluded.final_payable,
      amount_received = excluded.amount_received,
      remaining_balance = excluded.remaining_balance,
      currency = excluded.currency,
      tx_date = excluded.tx_date,
      tx_time = excluded.tx_time,
      status = excluded.status,
      integrity_code = excluded.integrity_code,
      updated_at_utc = excluded.updated_at_utc
  `).run(
    verificationId,
    invoiceNumber,
    shopId,
    shopName,
    shopCode,
    customerLabel,
    JSON.stringify(safeItems),
    finalPayable,
    amountReceived,
    remainingBalance,
    currency,
    txDate,
    txTime,
    status,
    integrityCode,
    authUser.uid,
    nowUtc
  );

  // Append-only invoice status transition history (preserves original audit trail)
  const prevStatus = existing?.status || '';
  const prevTotal = Number(existing?.final_payable || 0);
  if (!existing || prevStatus !== status || prevTotal !== finalPayable) {
    const histId = `ih_${Date.now().toString(36)}_${crypto.randomBytes(4).toString('hex')}`;
    db.prepare(`
      INSERT INTO invoice_status_history (
        id, verification_id, shop_id, invoice_number, prev_status, new_status,
        prev_total, new_total, actor_uid, reason, server_timestamp_utc
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      histId,
      verificationId,
      shopId,
      invoiceNumber,
      prevStatus,
      status,
      prevTotal,
      finalPayable,
      authUser.uid,
      String(body.reason || (prevStatus ? `Status changed from ${prevStatus} to ${status}` : 'Initial registration')).slice(0, 240),
      nowUtc
    );
  }

  res.json({
    ok: true,
    verificationId,
    integrityCode,
    ...(integrityWarning ? { integrityWarning } : {}),
    updatedAtUtc: nowUtc,
  });
});

// ── 2. Public Secure QR Verification Endpoint (ZERO PII / ZERO Emails / ZERO Enumeration) ──
invoicesRouter.get('/verify/:ref', (req: Request, res: Response) => {
  const ref = String(req.params.ref || '').trim().toUpperCase();
  if (!VERIFICATION_ID_RE.test(ref)) {
    res.status(400).json({ ok: false, error: 'Invalid invoice verification code.' });
    return;
  }

  const row = db
    .prepare(`SELECT * FROM invoice_verifications WHERE verification_id = ?`)
    .get(ref) as Record<string, unknown> | undefined;

  if (!row) {
    res.status(404).json({ ok: false, error: 'Invoice verification record not found.' });
    return;
  }

  let items: Array<{ productName: string; quantity: number; unitPrice: number; lineTotal: number }> = [];
  try {
    const parsed = JSON.parse(String(row.items_json || '[]'));
    if (Array.isArray(parsed)) items = parsed;
  } catch {
    items = [];
  }

  const historyRows = db
    .prepare(
      `SELECT new_status AS status, server_timestamp_utc AS timestampUtc FROM invoice_status_history WHERE verification_id = ? ORDER BY server_timestamp_utc ASC LIMIT 20`
    )
    .all(ref) as Array<{ status: string; timestampUtc: string }>;

  const storedIntegrityCode = String(row.integrity_code || '');
  const isProdMissingSecret =
    process.env.NODE_ENV === 'production' && !process.env.OTP_ENCRYPTION_KEY && !process.env.SESSION_SECRET;
  const integrityWarning =
    !storedIntegrityCode || isProdMissingSecret ? PRODUCTION_HMAC_WARNING : undefined;

  res.setHeader('Cache-Control', 'no-store');
  res.json({
    ok: true,
    integrityCode: storedIntegrityCode,
    ...(integrityWarning ? { integrityWarning } : {}),
    verifiedAtUtc: new Date().toISOString(),
    statusHistory: historyRows,
    snapshot: {
      verificationId: String(row.verification_id || ref),
      invoiceNumber: String(row.invoice_number || ''),
      shopId: String(row.shop_id || ''),
      shopName: String(row.shop_name || 'MUZAMMIL COLLECTION'),
      shopCode: String(row.shop_code || ''),
      customerLabel: String(row.customer_label || 'Customer'),
      items,
      finalPayable: Number(row.final_payable || 0),
      amountReceived: Number(row.amount_received || 0),
      remainingBalance: Number(row.remaining_balance || 0),
      currency: String(row.currency || 'PKR'),
      txDate: String(row.tx_date || ''),
      txTime: String(row.tx_time || ''),
      status:
        row.status === 'cancelled' || row.status === 'corrected' ? row.status : 'valid',
      updatedAtUtc: String(row.updated_at_utc || ''),
    },
  });
});

// ── 3. Append-Only Server-Timestamped Employee Print Audit Log ──
invoicesRouter.post('/print-audit', async (req: Request, res: Response) => {
  const bearer = getBearer(req);
  const authUser = await verifyFirebaseIdToken(bearer);
  if (!authUser) {
    res.status(401).json({ error: 'Authentication required to record print audit.' });
    return;
  }

  const body = (req.body || {}) as Record<string, unknown>;
  const shopId = String(body.shopId || '').trim();
  const saleId = String(body.saleId || '').trim().slice(0, 80);
  const invoiceNumber = String(body.invoiceNumber || '').trim().slice(0, 64);

  if (!shopId || !invoiceNumber) {
    res.status(400).json({ error: 'shopId and invoiceNumber are required.' });
    return;
  }

  const membership = await verifyFirestoreShopMembership(bearer, shopId, authUser.uid);
  const isDuplicate = Boolean(body.isDuplicate);
  if (!membership.ok) {
    res.status(403).json({ error: 'Unauthorized shop membership for printing.' });
    return;
  }
  if (!membership.isOwner && !membership.canPrintReceipts) {
    // Log the denied print attempt append-only for owner review
    const deniedId = `pr_${Date.now().toString(36)}_${crypto.randomBytes(4).toString('hex')}`;
    db.prepare(`
      INSERT INTO employee_print_audit (
        id, shop_id, sale_id, invoice_number, employee_uid, employee_code, employee_name, employee_email,
        customer_ref, products_summary, total_qty, sale_amount, discount_amount, amount_received,
        remaining_balance, printer_name, connection_type, paper_size, color_mode,
        print_status, is_duplicate, copy_type, copies, failure_reason, server_timestamp_utc
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      deniedId,
      shopId,
      saleId,
      invoiceNumber,
      authUser.uid,
      String(body.employeeCode || '').slice(0, 40),
      String(body.employeeName || (authUser.email ? authUser.email.split('@')[0] : '') || 'Staff').slice(0, 120),
      String(authUser.email || '').slice(0, 160),
      String(body.customerRef || '').slice(0, 120),
      String(body.productsSummary || '').slice(0, 500),
      Math.max(0, Number(body.totalQty) || 0),
      Math.max(0, Number(body.saleAmount) || 0),
      Math.max(0, Number(body.discountAmount) || 0),
      Math.max(0, Number(body.amountReceived) || 0),
      Math.max(0, Number(body.remainingBalance) || 0),
      String(body.printerName || 'Blocked').slice(0, 100),
      String(body.connectionType || 'system_print').slice(0, 40),
      String(body.paperSize || '58mm').slice(0, 16),
      'monochrome',
      'unauthorized',
      isDuplicate ? 1 : 0,
      String(body.copyType || 'ORIGINAL SALE').slice(0, 32),
      0,
      'Printing permission revoked by Shop Owner.',
      new Date().toISOString()
    );
    res.status(403).json({ error: 'Printing permission is suspended or revoked for this employee account.' });
    return;
  }
  if (!membership.isOwner && isDuplicate && !membership.canReprintReceipts) {
    const deniedReprintId = `pr_${Date.now().toString(36)}_${crypto.randomBytes(4).toString('hex')}`;
    db.prepare(`
      INSERT INTO employee_print_audit (
        id, shop_id, sale_id, invoice_number, employee_uid, employee_code, employee_name, employee_email,
        customer_ref, products_summary, total_qty, sale_amount, discount_amount, amount_received,
        remaining_balance, printer_name, connection_type, paper_size, color_mode,
        print_status, is_duplicate, copy_type, copies, failure_reason, server_timestamp_utc
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      deniedReprintId,
      shopId,
      saleId,
      invoiceNumber,
      authUser.uid,
      String(body.employeeCode || '').slice(0, 40),
      String(body.employeeName || (authUser.email ? authUser.email.split('@')[0] : '') || 'Staff').slice(0, 120),
      String(authUser.email || '').slice(0, 160),
      String(body.customerRef || '').slice(0, 120),
      String(body.productsSummary || '').slice(0, 500),
      Math.max(0, Number(body.totalQty) || 0),
      Math.max(0, Number(body.saleAmount) || 0),
      Math.max(0, Number(body.discountAmount) || 0),
      Math.max(0, Number(body.amountReceived) || 0),
      Math.max(0, Number(body.remainingBalance) || 0),
      String(body.printerName || 'Blocked').slice(0, 100),
      String(body.connectionType || 'system_print').slice(0, 40),
      String(body.paperSize || '58mm').slice(0, 16),
      'monochrome',
      'unauthorized',
      1,
      String(body.copyType || 'DUPLICATE').slice(0, 32),
      0,
      'Duplicate reprint permission not granted to this employee.',
      new Date().toISOString()
    );
    res.status(403).json({ error: 'Duplicate reprint permission is restricted to authorized staff or the Shop Owner.' });
    return;
  }

  const recordId = `pr_${Date.now().toString(36)}_${crypto.randomBytes(4).toString('hex')}`;
  const serverTimestampUtc = new Date().toISOString();
  const statusRaw = String(body.printStatus || 'sent');
  const printStatus = ['sent', 'completed', 'failed', 'cancelled', 'unauthorized'].includes(statusRaw)
    ? statusRaw
    : 'sent';

  db.prepare(`
    INSERT INTO employee_print_audit (
      id, shop_id, sale_id, invoice_number, employee_uid, employee_code, employee_name, employee_email,
      customer_ref, products_summary, total_qty, sale_amount, discount_amount, amount_received,
      remaining_balance, printer_name, connection_type, paper_size, color_mode,
      print_status, is_duplicate, copy_type, copies, failure_reason, server_timestamp_utc
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    recordId,
    shopId,
    saleId,
    invoiceNumber,
    authUser.uid,
    String(body.employeeCode || '').slice(0, 40),
    String(body.employeeName || (authUser.email ? authUser.email.split('@')[0] : '') || 'Staff').slice(0, 120),
    String(authUser.email || '').slice(0, 160),
    String(body.customerRef || 'Walk-in Customer').slice(0, 120),
    String(body.productsSummary || '').slice(0, 500),
    Math.max(0, Number(body.totalQty) || 0),
    Math.max(0, Number(body.saleAmount) || 0),
    Math.max(0, Number(body.discountAmount) || 0),
    Math.max(0, Number(body.amountReceived) || 0),
    Math.max(0, Number(body.remainingBalance) || 0),
    String(body.printerName || 'System Print').slice(0, 100),
    String(body.connectionType || 'system_print').slice(0, 40),
    String(body.paperSize || '80mm').slice(0, 16),
    body.colorMode === 'color' ? 'color' : 'monochrome',
    printStatus,
    isDuplicate ? 1 : 0,
    String(body.copyType || 'ORIGINAL SALE').slice(0, 32),
    Math.max(1, Math.min(20, Number(body.copies) || 1)),
    String(body.failureReason || '').slice(0, 300),
    serverTimestampUtc
  );

  res.json({ ok: true, id: recordId, serverTimestampUtc });
});

// ── 4. Owner / Super Admin Read-Only Access to Server Print Audit ──
invoicesRouter.get('/print-audit/:shopId', async (req: Request, res: Response) => {
  const bearer = getBearer(req);
  const authUser = await verifyFirebaseIdToken(bearer);
  if (!authUser) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  const shopId = String(req.params.shopId || '').trim();
  const membership = await verifyFirestoreShopMembership(bearer, shopId, authUser.uid);
  if (!membership.ok || !membership.isOwner) {
    res.status(403).json({ error: 'Only the Shop Owner or Super Admin can view full employee print audit records.' });
    return;
  }

  const rows = db
    .prepare(`SELECT * FROM employee_print_audit WHERE shop_id = ? ORDER BY server_timestamp_utc DESC LIMIT 500`)
    .all(shopId);

  res.json({ ok: true, records: rows });
});
