import { doc, getDoc, setDoc } from 'firebase/firestore';
import { auth, db } from './firebase';
import type { InvoiceVerificationSnapshot, Sale, ShopSettings } from '../types';
import { getUtcIsoNow } from './timePkt';

const PUBLIC_APP_ORIGIN_FALLBACK = 'https://ais-pre-v2njps3qoqq7lba22gmj5d-783566569440.asia-southeast1.run.app';

export function getVerificationOrigin(): string {
  const envUrl = String(
    (import.meta as { env?: Record<string, unknown> }).env?.VITE_PUBLIC_APP_URL || ''
  )
    .trim()
    .replace(/\/+$/, '');
  if (envUrl) return envUrl;
  if (typeof window !== 'undefined' && window.location.origin) {
    return window.location.origin.replace(/\/+$/, '');
  }
  return PUBLIC_APP_ORIGIN_FALLBACK;
}

/**
 * Generates a deterministic, URL-safe, privacy-free verification code for any invoice.
 * Contains ZERO passwords, employee emails, phone numbers, or secret tokens.
 */
export function deriveInvoiceVerificationId(shopId: string, saleId: string, invoiceNumber: string): string {
  const seed = `MCV1:${shopId}:${saleId}:${invoiceNumber}`;
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b1;
  for (let i = 0; i < seed.length; i++) {
    const ch = seed.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= ch + i;
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  const partA = (h1 >>> 0).toString(36).toUpperCase().padStart(7, '0').slice(0, 7);
  const partB = (h2 >>> 0).toString(36).toUpperCase().padStart(7, '0').slice(0, 7);
  const cleanInv = String(invoiceNumber || 'INV')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(-8);
  return `MCV-${partA}${partB}-${cleanInv || '0000'}`.slice(0, 44);
}

export function buildInvoiceVerificationUrl(verificationId: string, invoiceNumber?: string): string {
  const origin = getVerificationOrigin();
  const params = new URLSearchParams();
  params.set('verify', verificationId);
  if (invoiceNumber) params.set('inv', invoiceNumber);
  return `${origin}/?${params.toString()}`;
}

/**
 * Builds a strictly customer-safe verification payload (NO employee email, NO customer phone/address, NO secrets).
 */
export function buildPublicVerificationSnapshot(params: {
  shopId: string;
  sale: Sale;
  settings: ShopSettings | null;
  status?: 'valid' | 'cancelled' | 'corrected';
}): InvoiceVerificationSnapshot {
  const { shopId, sale, settings, status = 'valid' } = params;
  const verificationId =
    sale.verification_id || deriveInvoiceVerificationId(shopId, sale.id, sale.invoice_number);

  return {
    verificationId,
    invoiceNumber: sale.invoice_number,
    shopId,
    shopName: sale.seller_shop_name || sale.custom_company_name || settings?.shop_name || 'MUZAMMIL COLLECTION',
    shopCode: sale.seller_shop_code || settings?.shop_code || '',
    customerLabel: sale.customer_shop_name || sale.customer_name || 'Walk-in Customer',
    items: (sale.items || []).slice(0, 100).map((it) => ({
      productName: String(it.product_name || 'Item').slice(0, 120),
      quantity: Math.max(0, Number(it.quantity || 0)),
      unitPrice: Math.max(0, Number(it.unit_final_price ?? it.regular_price ?? 0)),
      lineTotal: Math.max(0, Number(it.line_total || 0)),
    })),
    finalPayable: Math.max(0, Number(sale.final_payable || 0)),
    amountReceived: Math.max(0, Number(sale.amount_received || 0)),
    remainingBalance: Math.max(0, Number(sale.remaining_balance || 0)),
    currency: sale.currency || settings?.currency || 'PKR',
    txDate: sale.tx_date || '',
    txTime: sale.tx_time || '',
    status,
    updatedAtUtc: getUtcIsoNow(),
  };
}

/**
 * Registers/updates the customer-safe verification snapshot in BOTH Firestore exact-ID doc
 * and the backend Express verification ledger (never throws into sales finalization).
 */
export async function syncInvoiceVerificationRecord(params: {
  shopId: string;
  sale: Sale;
  settings: ShopSettings | null;
  status?: 'valid' | 'cancelled' | 'corrected';
}): Promise<InvoiceVerificationSnapshot> {
  const snapshot = buildPublicVerificationSnapshot(params);
  try {
    await setDoc(doc(db, 'invoice_verifications', snapshot.verificationId), snapshot, { merge: true });
  } catch {
    // Non-fatal: backend SQLite ledger also records verification
  }

  try {
    const token = await auth.currentUser?.getIdToken();
    if (token) {
      await fetch('/api/invoices/register-verification', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(snapshot),
      });
    }
  } catch {
    // Non-fatal network error; never blocks printing or deletes the original invoice
  }

  return snapshot;
}

/**
 * Verifies an invoice QR code against the existing Express backend first,
 * falling back to exact-ID Firestore lookup if the backend record is not present yet.
 */
export async function verifyInvoiceByRef(ref: string): Promise<{
  ok: boolean;
  source: 'backend_verified' | 'firestore_verified' | 'not_found';
  snapshot: InvoiceVerificationSnapshot | null;
  integrityCode?: string;
  verifiedAtUtc?: string;
  error?: string;
}> {
  const cleanRef = String(ref || '').trim().toUpperCase();
  if (!/^MCV-[A-Z0-9-]{8,44}$/.test(cleanRef)) {
    return {
      ok: false,
      source: 'not_found',
      snapshot: null,
      error: 'Invalid invoice verification code format.',
    };
  }

  try {
    const res = await fetch(`/api/invoices/verify/${encodeURIComponent(cleanRef)}`);
    if (res.ok) {
      const data = (await res.json()) as {
        ok?: boolean;
        snapshot?: InvoiceVerificationSnapshot;
        integrityCode?: string;
        verifiedAtUtc?: string;
      };
      if (data.ok && data.snapshot) {
        return {
          ok: true,
          source: 'backend_verified',
          snapshot: data.snapshot,
          integrityCode: data.integrityCode,
          verifiedAtUtc: data.verifiedAtUtc,
        };
      }
    }
  } catch {
    // Fall back to exact-ID Firestore lookup below
  }

  try {
    const snap = await getDoc(doc(db, 'invoice_verifications', cleanRef));
    if (snap.exists()) {
      const raw = snap.data() as InvoiceVerificationSnapshot;
      return {
        ok: true,
        source: 'firestore_verified',
        snapshot: {
          verificationId: String(raw.verificationId || cleanRef),
          invoiceNumber: String(raw.invoiceNumber || ''),
          shopId: String(raw.shopId || ''),
          shopName: String(raw.shopName || 'MUZAMMIL COLLECTION'),
          shopCode: String(raw.shopCode || ''),
          customerLabel: String(raw.customerLabel || 'Customer'),
          items: Array.isArray(raw.items) ? raw.items : [],
          finalPayable: Number(raw.finalPayable || 0),
          amountReceived: Number(raw.amountReceived || 0),
          remainingBalance: Number(raw.remainingBalance || 0),
          currency: String(raw.currency || 'PKR'),
          txDate: String(raw.txDate || ''),
          txTime: String(raw.txTime || ''),
          status:
            raw.status === 'cancelled' || raw.status === 'corrected' ? raw.status : 'valid',
          updatedAtUtc: String(raw.updatedAtUtc || ''),
        },
        verifiedAtUtc: getUtcIsoNow(),
      };
    }
  } catch {
    return {
      ok: false,
      source: 'not_found',
      snapshot: null,
      error: 'Unable to verify invoice right now. Please check your connection and try again.',
    };
  }

  return {
    ok: false,
    source: 'not_found',
    snapshot: null,
    error: 'Invoice verification record was not found or has not been synced yet.',
  };
}
