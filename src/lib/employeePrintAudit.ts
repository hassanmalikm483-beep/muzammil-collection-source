import {
  collection,
  doc,
  limit,
  onSnapshot,
  orderBy,
  query,
  setDoc,
  type Unsubscribe,
} from 'firebase/firestore';
import { auth, db } from './firebase';
import { ensureBilingualNotificationPayload } from './bilingualNotifications';
import { getUtcIsoNow } from './timePkt';
import type { EmployeePrintRecord, InvoiceCopyType, Sale, User } from '../types';

function randId(prefix: string): string {
  const arr = new Uint8Array(5);
  crypto.getRandomValues(arr);
  const hex = Array.from(arr, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${prefix}_${Date.now().toString(36)}_${hex}`;
}

export function canEmployeePrint(user: User | null | undefined): boolean {
  if (!user) return false;
  if (user.role === 'owner' || user.role === 'super_admin') return true;
  if (user.status && user.status !== 'active') return false;
  return user.permissions?.canPrintReceipts !== false;
}

export function canEmployeeReprint(user: User | null | undefined): boolean {
  if (!user) return false;
  if (user.role === 'owner' || user.role === 'super_admin') return true;
  if (user.status && user.status !== 'active') return false;
  return user.permissions?.canPrintReceipts !== false && user.permissions?.canReprintReceipts === true;
}

export async function sendBilingualOwnerAlert(params: {
  ownerUid: string;
  shopId: string;
  actor: User;
  type:
    | 'employee_activity'
    | 'shop_activity'
    | 'security_alert'
    | 'order_cancelled'
    | 'account_security';
  titleEn: string;
  titleUr: string;
  messageEn: string;
  messageUr: string;
  invoiceNumber?: string;
}): Promise<void> {
  if (!params.ownerUid || !params.shopId) return;
  try {
    const notifId = randId('ntf');
    const bilingual = ensureBilingualNotificationPayload({
      titleEn: params.titleEn,
      titleUr: params.titleUr,
      messageEn: params.messageEn,
      messageUr: params.messageUr,
      type: params.type,
    });
    await setDoc(doc(db, 'users', params.ownerUid, 'notifications', notifId), {
      id: notifId,
      uid: params.ownerUid,
      shopId: params.shopId,
      actorUid: params.actor.id,
      actorName: params.actor.name,
      type: params.type,
      ...bilingual,
      invoiceNumber: params.invoiceNumber || '',
      read: false,
      createdAtUtc: getUtcIsoNow(),
    });
  } catch {
    // Non-fatal notification write
  }
}

export function buildProductsSummary(sale: Sale): { summary: string; totalQty: number } {
  const items = Array.isArray(sale.items) ? sale.items : [];
  let totalQty = 0;
  const parts: string[] = [];
  for (const it of items) {
    const q = Math.max(0, Number(it.quantity || 0));
    totalQty += q;
    parts.push(`${it.product_name || 'Item'} ×${q}`);
  }
  return {
    summary: parts.join(', ').slice(0, 480),
    totalQty,
  };
}

/**
 * Append-only employee print & reprint recorder.
 * Always pulls employee identity strictly from the authenticated user account — never manual input.
 */
export async function recordEmployeePrintEvent(params: {
  shopId: string;
  ownerUid?: string;
  sale: Sale;
  actor: User;
  printerName: string;
  connectionType: string;
  paperSize: string;
  colorMode: 'monochrome' | 'color';
  printStatus: EmployeePrintRecord['printStatus'];
  isDuplicate: boolean;
  copyType: InvoiceCopyType;
  copies?: number;
  failureReason?: string;
}): Promise<{ ok: boolean; id: string }> {
  const recordId = randId('pr');
  const nowUtc = getUtcIsoNow();
  const { summary, totalQty } = buildProductsSummary(params.sale);

  const authUid = auth.currentUser?.uid || params.actor.id;
  const authEmail = auth.currentUser?.email || params.actor.contactEmail || params.actor.email || '';
  const saleCreatorUid = params.sale.employee_uid || params.sale.employee_id || authUid;
  const saleCreatorName = params.sale.employee_name || params.actor.name || 'Staff';
  const record: EmployeePrintRecord = {
    id: recordId,
    shopId: params.shopId,
    saleId: params.sale.id,
    invoiceNumber: params.sale.invoice_number,
    employeeUid: authUid,
    employeeCode: params.actor.employeeCode || '',
    employeeName: params.actor.name || 'Staff',
    employeeEmail: authEmail,
    createdByUid: saleCreatorUid,
    createdByName: saleCreatorName,
    soldByUid: saleCreatorUid,
    soldByName: saleCreatorName,
    printedByUid: authUid,
    printedByName: params.actor.name || 'Staff',
    paymentMethod: params.sale.payment_method || '',
    customerRef: params.sale.customer_shop_name || params.sale.customer_name || 'Walk-in Customer',
    productsSummary: summary,
    totalQty,
    saleAmount: Number(params.sale.final_payable || 0),
    discountAmount: Number(params.sale.total_discount || 0),
    amountReceived: Number(params.sale.amount_received || 0),
    remainingBalance: Number(params.sale.remaining_balance || 0),
    printerName: String(params.printerName || 'System Print').slice(0, 100),
    connectionType: String(params.connectionType || 'system_print').slice(0, 40),
    paperSize: String(params.paperSize || '80mm').slice(0, 16),
    colorMode: params.colorMode === 'color' ? 'color' : 'monochrome',
    printStatus: params.printStatus,
    isDuplicate: Boolean(params.isDuplicate),
    copyType: params.copyType,
    copies: Math.max(1, Number(params.copies) || 1),
    failureReason: params.failureReason ? String(params.failureReason).slice(0, 300) : '',
    createdAtUtc: nowUtc,
  };

  // 1. Append-only Firestore record inside shop
  try {
    await setDoc(doc(db, 'shops', params.shopId, 'print_records', recordId), record);
  } catch {
    // Non-fatal if offline or permission blocked (we still log to Express below)
  }

  // 2. Append-only server-timestamped SQLite audit log
  try {
    const token = await auth.currentUser?.getIdToken();
    if (token) {
      await fetch('/api/invoices/print-audit', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(record),
      });
    }
  } catch {
    // Non-fatal backend mirror error
  }

  // 3. Automatic bilingual Shop Owner notification when an employee prints, reprints, or fails authorization
  const ownerUid = params.ownerUid || params.actor.ownerId || '';
  if (ownerUid && ownerUid !== params.actor.id) {
    if (params.printStatus === 'unauthorized') {
      await sendBilingualOwnerAlert({
        ownerUid,
        shopId: params.shopId,
        actor: params.actor,
        type: 'security_alert',
        invoiceNumber: params.sale.invoice_number,
        titleEn: 'Unauthorized Print Attempt',
        titleUr: 'غیر مجاز پرنٹ کی کوشش',
        messageEn: `${params.actor.name} (${params.actor.employeeCode || 'Staff'}) attempted to ${
          params.isDuplicate ? 'reprint' : 'print'
        } invoice ${params.sale.invoice_number} without permission.`,
        messageUr: `${params.actor.name} (${params.actor.employeeCode || 'اسٹاف'}) نے اجازت کے بغیر انوائس ${
          params.sale.invoice_number
        } ${params.isDuplicate ? 'دوبارہ پرنٹ' : 'پرنٹ'} کرنے کی کوشش کی۔`,
      });
    } else if (params.isDuplicate) {
      await sendBilingualOwnerAlert({
        ownerUid,
        shopId: params.shopId,
        actor: params.actor,
        type: 'employee_activity',
        invoiceNumber: params.sale.invoice_number,
        titleEn: 'Invoice Reprinted (Duplicate)',
        titleUr: 'انوائس دوبارہ پرنٹ ہوئی (ڈپلیکیٹ)',
        messageEn: `${params.actor.name} reprinted invoice ${params.sale.invoice_number} (${params.copyType}) on ${params.printerName} [${params.printStatus}].`,
        messageUr: `${params.actor.name} نے انوائس ${params.sale.invoice_number} (${params.copyType}) پرنٹر ${params.printerName} پر دوبارہ پرنٹ کی [${params.printStatus}]۔`,
      });
    } else if (params.printStatus === 'completed' || params.printStatus === 'sent') {
      await sendBilingualOwnerAlert({
        ownerUid,
        shopId: params.shopId,
        actor: params.actor,
        type: 'employee_activity',
        invoiceNumber: params.sale.invoice_number,
        titleEn: 'Bill Printed by Employee',
        titleUr: 'ملازم نے بل پرنٹ کیا',
        messageEn: `${params.actor.name} printed invoice ${params.sale.invoice_number} (${params.paperSize.toUpperCase()}) on ${params.printerName}.`,
        messageUr: `${params.actor.name} نے انوائس ${params.sale.invoice_number} (${params.paperSize.toUpperCase()}) پرنٹر ${params.printerName} پر پرنٹ کی۔`,
      });
    }
  }

  return { ok: true, id: recordId };
}

export function subscribeShopPrintRecords(
  shopId: string,
  onUpdate: (records: EmployeePrintRecord[]) => void,
  maxRows = 250
): Unsubscribe {
  if (!shopId) {
    onUpdate([]);
    return () => {};
  }
  const q = query(
    collection(db, 'shops', shopId, 'print_records'),
    orderBy('createdAtUtc', 'desc'),
    limit(maxRows)
  );
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs.map((d) => d.data() as EmployeePrintRecord);
      onUpdate(list);
    },
    () => onUpdate([])
  );
}
