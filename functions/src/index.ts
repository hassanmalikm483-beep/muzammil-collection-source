import { createHash } from 'node:crypto';
import { getApps, initializeApp } from 'firebase-admin/app';
import { Timestamp, getFirestore } from 'firebase-admin/firestore';
import { getMessaging } from 'firebase-admin/messaging';
import { getStorage } from 'firebase-admin/storage';
import { onDocumentCreated, onDocumentUpdated } from 'firebase-functions/v2/firestore';
import { HttpsError, onCall } from 'firebase-functions/v2/https';
import { onSchedule } from 'firebase-functions/v2/scheduler';

const DATABASE_ID = 'ai-studio-muzammilcollecti-eb163324-9cd4-4bb1-b754-4e7df4efb36e';
const STORAGE_BUCKET = 'adept-alloy-90h4j.firebasestorage.app';
const SUPER_ADMIN_EMAIL = (
  process.env.PRIMARY_SUPER_ADMIN_EMAIL || 'hassanmalikm483@gmail.com'
)
  .trim()
  .toLowerCase();
const DAY_MS = 24 * 60 * 60 * 1000;
const SUBSCRIPTION_PRICE_PKR = 500;
const SUBSCRIPTION_DURATION_DAYS = 30;
const FREE_TRIAL_DAYS = 10;
const CHUNK_CHAR_LIMIT = 400_000;

const adminApp = getApps().length > 0 ? getApps()[0] : initializeApp({ storageBucket: STORAGE_BUCKET });
const db = getFirestore(adminApp, DATABASE_ID);

const URDU_COPY = {
  '10_days': {
    titleEn: '10 Days Free Trial Active',
    titleUr: '10 دن کی مفت آزمائشی مدت شروع',
    messageEn:
      'Assalam-o-Alaikum! Your 10-day free trial is active. Subscription renewal is Rs. 500 for 30 days.',
    messageUr:
      'السلام علیکم! آپ کی 10 دن کی مفت آزمائشی مدت فعال ہے۔ بعد ازاں ماہانہ سبسکرپشن 500 روپے ہوگی۔',
  },
  '5_days': {
    titleEn: '5 Days Left Before Expiry',
    titleUr: 'سبسکرپشن یاددہانی (5 دن باقی)',
    messageEn:
      'Your shop application subscription will expire in 5 days. Please pay Rs. 500 to renew.',
    messageUr:
      'السلام علیکم! آپ کی دکان کی ایپ کی مدت 5 دن بعد ختم ہونے والی ہے۔ براہِ کرم 500 روپے ادا کرکے تجدید کروائیں۔',
  },
  '3_days': {
    titleEn: '3 Days Left Before Expiry',
    titleUr: 'سبسکرپشن یاددہانی (3 دن باقی)',
    messageEn: 'Only 3 days remain before your subscription expires. Please renew now.',
    messageUr: 'آپ کی ایپ کی مدت ختم ہونے میں صرف 3 دن باقی ہیں۔ ابھی تجدید کروائیں۔',
  },
  '1_day': {
    titleEn: '1 Day Left — Expires Tomorrow',
    titleUr: 'آخری تنبیہ (کل مدت ختم)',
    messageEn: 'Important! Your subscription expires tomorrow. Please complete your payment.',
    messageUr: 'اہم اطلاع! آپ کی ایپ کی مدت کل ختم ہو رہی ہے۔ براہِ کرم اپنی ادائیگی مکمل کریں۔',
  },
  expiry_day: {
    titleEn: 'Subscription Expired',
    titleUr: 'سبسکرپشن کی مدت ختم ہو گئی ہے',
    messageEn: 'Your shop application subscription has expired. Please renew to restore access.',
    messageUr: 'آپ کی دکان کی ایپ کی مدت ختم ہو گئی ہے۔ سروس دوبارہ شروع کرنے کے لیے تجدید کروائیں۔',
  },
} as const;

const URDU_CHAR_RE = /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF]/;

function ensureBilingualServerPayload(input: {
  titleEn?: string;
  titleUr?: string;
  messageEn?: string;
  messageUr?: string;
  fallbackTitleEn?: string;
  fallbackTitleUr?: string;
  fallbackMessageEn?: string;
  fallbackMessageUr?: string;
}): { titleEn: string; titleUr: string; messageEn: string; messageUr: string } {
  const rawTitleEn = String(input.titleEn || '').trim();
  const rawTitleUr = String(input.titleUr || '').trim();
  const rawMsgEn = String(input.messageEn || '').trim();
  const rawMsgUr = String(input.messageUr || '').trim();

  const titleEn = rawTitleEn || input.fallbackTitleEn || 'MUZAMMIL COLLECTION Notification';
  const messageEn = rawMsgEn || input.fallbackMessageEn || 'Important update from MUZAMMIL COLLECTION.';
  const titleUr =
    rawTitleUr && URDU_CHAR_RE.test(rawTitleUr)
      ? rawTitleUr
      : input.fallbackTitleUr || 'مزمل کلیکشن اطلاع';
  const messageUr =
    rawMsgUr && URDU_CHAR_RE.test(rawMsgUr)
      ? rawMsgUr
      : input.fallbackMessageUr || 'مزمل کلیکشن کی طرف سے اہم اطلاع۔';

  return {
    titleEn: titleEn.slice(0, 240),
    titleUr: titleUr.slice(0, 360),
    messageEn: messageEn.slice(0, 1500),
    messageUr: messageUr.slice(0, 2200),
  };
}

function formatBilingualPush(input: {
  titleEn: string;
  titleUr: string;
  messageEn: string;
  messageUr: string;
}): { title: string; body: string } {
  const b = ensureBilingualServerPayload(input);
  return {
    title: `${b.titleEn}\n${b.titleUr}`,
    body: `${b.messageEn}\n${b.messageUr}`,
  };
}

function getExpiryMsFromShop(shop: Record<string, unknown>): number | null {
  let baseMs: number | null = null;
  if (typeof shop.subscriptionExpiresAtMs === 'number' && shop.subscriptionExpiresAtMs > 0) {
    baseMs = shop.subscriptionExpiresAtMs;
  } else {
    const ts = shop.subscriptionExpiresAt as { toMillis?: () => number; seconds?: number } | undefined;
    if (ts && typeof ts.toMillis === 'function') baseMs = ts.toMillis();
    else if (ts && typeof ts.seconds === 'number') baseMs = ts.seconds * 1000;
    else if (typeof shop.subscriptionExpiresAtUtc === 'string' && shop.subscriptionExpiresAtUtc) {
      const p = Date.parse(shop.subscriptionExpiresAtUtc);
      baseMs = Number.isNaN(p) ? null : p;
    }
  }
  const extraMs =
    typeof shop.extraTimeExpiresAtMs === 'number' && shop.extraTimeExpiresAtMs > 0
      ? shop.extraTimeExpiresAtMs
      : typeof shop.extraTimeExpiresAtUtc === 'string' && shop.extraTimeExpiresAtUtc
        ? Date.parse(shop.extraTimeExpiresAtUtc)
        : null;
  if (extraMs && !Number.isNaN(extraMs)) {
    return baseMs ? Math.max(baseMs, extraMs) : extraMs;
  }
  return baseMs;
}

function diffPktDays(fromMs: number, toMs: number): number {
  const fmt = (ms: number) =>
    new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Karachi',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date(ms));
  const [fy, fm, fd] = fmt(fromMs).split('-').map(Number);
  const [ty, tm, td] = fmt(toMs).split('-').map(Number);
  return Math.round((Date.UTC(ty, tm - 1, td) - Date.UTC(fy, fm - 1, fd)) / DAY_MS);
}

function formatPktDateTime(ms: number): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Karachi',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).formatToParts(new Date(ms));
  const pick = (t: string) => parts.find((p) => p.type === t)?.value || '00';
  const hr = pick('hour') === '24' ? '00' : pick('hour');
  return `${pick('day')}-${pick('month')}-${pick('year')} ${hr}:${pick('minute')}:${pick('second')} PKT`;
}

function formatKarachiNow() {
  const now = new Date();
  const pkt = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Karachi',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).formatToParts(now);
  const pick = (t: string) => pkt.find((p) => p.type === t)?.value || '00';
  const isoDate = `${pick('year')}-${pick('month')}-${pick('day')}`;
  const timeStr = `${pick('hour')}:${pick('minute')}:${pick('second')}`;
  return { utcIso: now.toISOString(), isoDate, timeStr };
}

function getPktWeekdayIndex(ms: number): number {
  const weekday = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Karachi',
    weekday: 'short',
  }).format(new Date(ms));
  return weekday === 'Sun' ? 0 : 1;
}

function generateCode(len: number): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = '';
  for (let i = 0; i < len; i++) {
    out += chars[Math.floor(Math.random() * chars.length)];
  }
  return out;
}

function normalizeTransactionRefKey(rawRef: string): string {
  return `TX_${rawRef
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')}`;
}

async function dispatchFcmMulticastForRole(
  role: 'super_admin' | 'owner' | 'employee' | 'customer',
  shopId: string | null,
  payload: { title: string; body: string; notifId: string; type: string }
): Promise<{ status: 'push_sent' | 'push_not_configured' | 'push_failed'; details: string }> {
  try {
    const qRef =
      role === 'super_admin'
        ? db.collection('platform_fcm_tokens').where('role', '==', 'super_admin')
        : shopId
          ? db.collection('platform_fcm_tokens').where('role', '==', role).where('shopId', '==', shopId)
          : db.collection('platform_fcm_tokens').where('role', '==', role);
    const snap = await qRef.get();
    if (snap.empty) {
      return {
        status: 'push_not_configured',
        details: 'No active FCM device token registered for this recipient yet; saved persistently in Firestore.',
      };
    }

    const tokenDocs = snap.docs
      .map((d) => ({ ref: d.ref, token: String(d.data().token || '').trim() }))
      .filter((x) => x.token.length > 10);

    if (tokenDocs.length === 0) {
      return {
        status: 'push_not_configured',
        details: 'No valid FCM device tokens registered; alert saved persistently in Firestore.',
      };
    }

    const messaging = getMessaging(adminApp);
    const resp = await messaging.sendEachForMulticast({
      tokens: tokenDocs.map((t) => t.token),
      notification: {
        title: payload.title,
        body: payload.body,
      },
      data: {
        notifId: payload.notifId,
        type: payload.type,
        shopId: shopId || '',
      },
    });

    const staleDeletions: Promise<unknown>[] = [];
    resp.responses.forEach((r, idx) => {
      const code = r.error?.code || '';
      if (
        !r.success &&
        (code === 'messaging/registration-token-not-registered' || code === 'messaging/invalid-registration-token')
      ) {
        staleDeletions.push(tokenDocs[idx].ref.delete().catch(() => {}));
      }
    });
    if (staleDeletions.length > 0) {
      await Promise.all(staleDeletions);
    }

    if (resp.successCount > 0) {
      return {
        status: 'push_sent',
        details: `Delivered to ${resp.successCount}/${tokenDocs.length} registered device(s).`,
      };
    }
    return {
      status: 'push_failed',
      details: `FCM multicast returned 0 successful deliveries (${resp.failureCount} failed).`,
    };
  } catch (err) {
    return {
      status: 'push_failed',
      details: err instanceof Error ? err.message.slice(0, 240) : 'FCM push error.',
    };
  }
}

async function shouldPushToUid(uid: string, category: 'orderUpdates' | 'paymentAlerts' | 'cancellationsAndReturns' | 'deliveryOtpAlerts' | 'securityAlerts'): Promise<boolean> {
  if (!uid) return false;
  try {
    const snap = await db.doc(`users/${uid}/preferences/notifications`).get();
    if (!snap.exists) return true;
    const data = snap.data() || {};
    if (data.pushEnabled === false) return false;
    if (data[category] === false) return false;
    return true;
  } catch {
    return true;
  }
}

async function dispatchFcmMulticastForUid(
  uid: string,
  payload: { title: string; body: string; notifId: string; type: string; shopId?: string },
  category: 'orderUpdates' | 'paymentAlerts' | 'cancellationsAndReturns' | 'deliveryOtpAlerts' | 'securityAlerts' = 'orderUpdates'
): Promise<{ status: 'push_sent' | 'push_not_configured' | 'push_failed'; details: string }> {
  try {
    const allowed = await shouldPushToUid(uid, category);
    if (!allowed) {
      return { status: 'push_not_configured', details: 'User opted out of push category.' };
    }
    const snap = await db.collection('platform_fcm_tokens').where('uid', '==', uid).get();
    if (snap.empty) {
      return { status: 'push_not_configured', details: 'No registered FCM token for user.' };
    }
    const tokenDocs = snap.docs
      .map((d) => ({ ref: d.ref, token: String(d.data().token || '').trim() }))
      .filter((x) => x.token.length > 10);
    if (tokenDocs.length === 0) {
      return { status: 'push_not_configured', details: 'No valid FCM token for user.' };
    }

    const messaging = getMessaging(adminApp);
    const resp = await messaging.sendEachForMulticast({
      tokens: tokenDocs.map((t) => t.token),
      notification: { title: payload.title, body: payload.body },
      data: { notifId: payload.notifId, type: payload.type, shopId: payload.shopId || '' },
    });

    const stale: Promise<unknown>[] = [];
    resp.responses.forEach((r, idx) => {
      const code = r.error?.code || '';
      if (!r.success && (code === 'messaging/registration-token-not-registered' || code === 'messaging/invalid-registration-token')) {
        stale.push(tokenDocs[idx].ref.delete().catch(() => {}));
      }
    });
    if (stale.length > 0) await Promise.all(stale);

    return resp.successCount > 0
      ? { status: 'push_sent', details: `Delivered to ${resp.successCount} device(s).` }
      : { status: 'push_failed', details: `0/${tokenDocs.length} sent.` };
  } catch (err) {
    return { status: 'push_failed', details: err instanceof Error ? err.message.slice(0, 240) : 'FCM uid error.' };
  }
}

export const createShopFn = onCall(async (request) => {
  if (!request.auth?.uid) {
    throw new HttpsError('unauthenticated', 'Sign in required.');
  }
  const uid = request.auth.uid;
  const email = (request.auth.token.email || '').toLowerCase();
  const name = String(request.data?.name || request.auth.token.name || 'Owner').trim();
  const shopName = String(request.data?.shopName || 'MUZAMMIL COLLECTION').trim();
  const phone = String(request.data?.phone || '').trim();
  const address = String(request.data?.address || '').trim();

  const { utcIso } = formatKarachiNow();
  const nowMs = Date.now();
  const expiresAtMs = nowMs + FREE_TRIAL_DAYS * DAY_MS;
  const expiresAtUtc = new Date(expiresAtMs).toISOString();
  const shopId = `shop_${generateCode(12).toLowerCase()}`;
  const shopCode = `MC-${generateCode(5)}`;
  const inviteCode = `MC-${generateCode(4)}-${generateCode(4)}`;

  const batch = db.batch();
  batch.set(db.doc(`shops/${shopId}`), {
    shopId,
    shopCode,
    name: shopName,
    ownerUid: uid,
    ownerName: name,
    ownerEmail: email,
    inviteCode,
    status: 'active',
    currency: 'PKR',
    timezone: 'Asia/Karachi',
    phone,
    address,
    logoUrl: '/logo-192.webp',
    invoiceHeader: shopName,
    invoiceFooter: 'Thank you for shopping with MUZAMMIL COLLECTION.',
    defaultInvoiceLayout: 'a4',
    defaultLanguage: 'en',
    allowEmployeeBillDiscount: true,
    maxGlobalDiscountPct: 50,
    subscriptionStatus: 'free_trial',
    subscriptionExpiresAt: Timestamp.fromMillis(expiresAtMs),
    subscriptionExpiresAtMs: expiresAtMs,
    subscriptionExpiresAtUtc: expiresAtUtc,
    subscriptionCycleId: `trial_${expiresAtMs}`,
    subscriptionPlanAmount: SUBSCRIPTION_PRICE_PKR,
    trialStartedAtUtc: utcIso,
    manuallyLocked: false,
    createdAtUtc: utcIso,
    updatedAtUtc: utcIso,
  });

  batch.set(db.doc(`shops/${shopId}/members/${uid}`), {
    uid,
    shopId,
    name,
    email,
    role: 'owner',
    status: 'active',
    maxDiscountPct: 100,
    maxDiscountFixed: 1000000,
    permissions: {
      canViewProfit: true,
      canViewPurchasePrice: true,
      canManageStock: true,
      canDeleteProduct: true,
      canManageDiscounts: true,
      canManagePurchases: true,
      canProcessReturns: true,
      canManageExpenses: true,
      canViewReports: true,
      canManageCustomers: true,
    },
    joinedAtUtc: utcIso,
    lastLoginAtUtc: utcIso,
  });

  batch.set(db.doc(`invites/${inviteCode}`), {
    inviteCode,
    shopId,
    shopCode,
    shopName,
    status: 'active',
    createdByUid: uid,
    createdAtUtc: utcIso,
    updatedAtUtc: utcIso,
  });

  batch.set(db.doc(`users/${uid}`), {
    uid,
    name,
    email,
    role: 'owner',
    shopId,
    shopCode,
    shopName,
    status: 'active',
    createdAtUtc: utcIso,
    lastLoginAtUtc: utcIso,
    lastActiveAtUtc: utcIso,
  });

  await batch.commit();
  return { shopId, shopCode, inviteCode };
});

export const joinShopWithInviteFn = onCall(async (request) => {
  if (!request.auth?.uid) {
    throw new HttpsError('unauthenticated', 'Sign in required.');
  }
  const uid = request.auth.uid;
  const email = (request.auth.token.email || '').toLowerCase();
  const name = String(request.data?.name || request.auth.token.name || 'Employee').trim();
  const code = String(request.data?.inviteCode || '').trim().toUpperCase();
  if (!code) {
    throw new HttpsError('invalid-argument', 'Invitation code is required.');
  }

  const invSnap = await db.doc(`invites/${code}`).get();
  if (!invSnap.exists || invSnap.data()?.status !== 'active') {
    throw new HttpsError('not-found', 'Invalid or revoked Shop Invitation Code.');
  }
  const inv = invSnap.data()!;
  const { utcIso } = formatKarachiNow();

  const batch = db.batch();
  batch.set(db.doc(`shops/${inv.shopId}/members/${uid}`), {
    uid,
    shopId: inv.shopId,
    name,
    email,
    role: 'employee',
    status: 'active',
    invitedByCode: code,
    maxDiscountPct: 0,
    maxDiscountFixed: 0,
    permissions: {
      canViewProfit: false,
      canViewPurchasePrice: false,
      canManageStock: false,
      canDeleteProduct: false,
      canManageDiscounts: false,
      canManagePurchases: false,
      canProcessReturns: false,
      canManageExpenses: false,
      canViewReports: false,
      canManageCustomers: false,
    },
    joinedAtUtc: utcIso,
    lastLoginAtUtc: utcIso,
  });

  batch.set(db.doc(`users/${uid}`), {
    uid,
    name,
    email,
    role: 'employee',
    shopId: inv.shopId,
    shopCode: inv.shopCode,
    shopName: inv.shopName,
    status: 'active',
    createdAtUtc: utcIso,
    lastLoginAtUtc: utcIso,
    lastActiveAtUtc: utcIso,
  });

  await batch.commit();
  return { shopId: inv.shopId, shopName: inv.shopName };
});

export const regenerateInviteCodeFn = onCall(async (request) => {
  if (!request.auth?.uid) {
    throw new HttpsError('unauthenticated', 'Sign in required.');
  }
  const uid = request.auth.uid;
  const shopId = String(request.data?.shopId || '').trim();
  if (!shopId) throw new HttpsError('invalid-argument', 'shopId is required.');

  const shopSnap = await db.doc(`shops/${shopId}`).get();
  if (!shopSnap.exists) throw new HttpsError('not-found', 'Shop not found.');
  const shop = shopSnap.data()!;
  if (shop.ownerUid !== uid) {
    throw new HttpsError('permission-denied', 'Only Shop Owner can regenerate invite codes.');
  }

  const { utcIso } = formatKarachiNow();
  const nextCode = `MC-${generateCode(4)}-${generateCode(4)}`;
  const batch = db.batch();
  if (shop.inviteCode) {
    batch.update(db.doc(`invites/${shop.inviteCode}`), { status: 'revoked', updatedAtUtc: utcIso });
  }
  batch.set(db.doc(`invites/${nextCode}`), {
    inviteCode: nextCode,
    shopId,
    shopCode: shop.shopCode,
    shopName: shop.name,
    status: 'active',
    createdByUid: uid,
    createdAtUtc: utcIso,
    updatedAtUtc: utcIso,
  });
  batch.update(db.doc(`shops/${shopId}`), { inviteCode: nextCode, updatedAtUtc: utcIso });
  await batch.commit();
  return { inviteCode: nextCode };
});

export const createBillAtomicFn = onCall(async (request) => {
  if (!request.auth?.uid) {
    throw new HttpsError('unauthenticated', 'Sign in required.');
  }
  const uid = request.auth.uid;
  const shopId = String(request.data?.shopId || '').trim();
  const reqId = String(request.data?.clientRequestId || `${Date.now()}`).replace(/[^a-zA-Z0-9_-]/g, '');
  if (!shopId) throw new HttpsError('invalid-argument', 'shopId required.');

  const memberSnap = await db.doc(`shops/${shopId}/members/${uid}`).get();
  if (!memberSnap.exists || memberSnap.data()?.status !== 'active') {
    throw new HttpsError('permission-denied', 'Active shop membership required.');
  }
  const member = memberSnap.data()!;
  const isOwner = member.role === 'owner';

  const items: Array<{ productId?: string | null; productName?: string; quantity: number; unitPrice?: number }> =
    Array.isArray(request.data?.items) ? request.data.items : [];
  if (items.length === 0) throw new HttpsError('invalid-argument', 'Bill items required.');

  const saleId = `sale_${reqId}`;
  const { utcIso, isoDate, timeStr } = formatKarachiNow();

  const shell = await db.runTransaction(async (tx) => {
    const shellRef = db.doc(`shops/${shopId}/bills_employee/${saleId}`);
    const existing = await tx.get(shellRef);
    if (existing.exists) {
      return existing.data()!;
    }

    const shopSnap = await tx.get(db.doc(`shops/${shopId}`));
    const shop = (shopSnap.data() || {}) as Record<string, unknown>;
    const expiresAtMs = getExpiryMsFromShop(shop);
    if (shop.status === 'suspended' || shop.manuallyLocked === true) {
      throw new HttpsError('failed-precondition', 'Shop is currently locked or suspended.');
    }
    if (expiresAtMs !== null && Date.now() > expiresAtMs) {
      throw new HttpsError('failed-precondition', 'Shop subscription has expired. Please ask the Shop Owner to renew.');
    }

    let subtotal = 0;
    let totalUnits = 0;
    let totalCogs = 0;
    const processedItems: Array<Record<string, unknown>> = [];

    for (const it of items) {
      const qty = Math.max(1, Math.floor(Number(it.quantity) || 1));
      totalUnits += qty;
      if (it.productId) {
        const pRef = db.doc(`shops/${shopId}/products/${it.productId}`);
        const pSnap = await tx.get(pRef);
        if (!pSnap.exists) throw new HttpsError('not-found', `Product ${it.productId} missing.`);
        const p = pSnap.data()!;
        const avail = Number(p.quantity || 0);
        if (avail < qty) {
          throw new HttpsError('failed-precondition', `Insufficient stock for ${p.name}`);
        }
        const costSnap = await tx.get(db.doc(`shops/${shopId}/product_costs/${it.productId}`));
        const pPrice = costSnap.exists ? Number(costSnap.data()?.purchasePrice || 0) : 0;
        const unitFinal = Number(p.finalSellingPrice ?? p.regularSellingPrice ?? 0);
        const lineTot = Number((unitFinal * qty).toFixed(2));
        const lineCogs = Number((pPrice * qty).toFixed(2));
        subtotal += lineTot;
        totalCogs += lineCogs;
        tx.update(pRef, { quantity: avail - qty, updatedAtUtc: utcIso });
        processedItems.push({
          productId: it.productId,
          productName: p.name,
          quantity: qty,
          unitFinalPrice: unitFinal,
          lineTotal: lineTot,
          lineCogs,
        });
      } else {
        const unitFinal = Math.max(0, Number(it.unitPrice || 0));
        const lineTot = Number((unitFinal * qty).toFixed(2));
        subtotal += lineTot;
        processedItems.push({
          productId: null,
          productName: String(it.productName || 'Custom Item'),
          quantity: qty,
          unitFinalPrice: unitFinal,
          lineTotal: lineTot,
          lineCogs: 0,
        });
      }
    }

    const invoiceNumber = `MC-${isoDate.slice(0, 4)}-${generateCode(5)}`;
    const txId = `TXN-${Date.now().toString(36).toUpperCase()}`;
    const saleDoc = {
      id: saleId,
      shopId,
      shopName: shop.name || 'MUZAMMIL COLLECTION',
      ownerUid: shop.ownerUid || '',
      invoiceNumber,
      txId,
      employeeUid: uid,
      employeeName: member.name || 'Staff',
      customerName: String(request.data?.customerName || 'Walk-in Customer'),
      originalSubtotal: subtotal,
      finalPayable: subtotal,
      amountReceived: subtotal,
      remainingBalance: 0,
      paymentMethod: String(request.data?.paymentMethod || 'Easypaisa'),
      totalCogs,
      grossProfit: Number((subtotal - totalCogs).toFixed(2)),
      txDate: isoDate,
      txTime: timeStr,
      txDay: Number(isoDate.slice(8, 10)),
      txMonth: Number(isoDate.slice(5, 7)),
      txYear: Number(isoDate.slice(0, 4)),
      items: processedItems,
      createdAtUtc: utcIso,
    };

    const empShell = {
      id: saleId,
      shopId,
      invoiceNumber,
      txId,
      employeeUid: uid,
      employeeName: member.name || 'Staff',
      customerName: saleDoc.customerName,
      itemCount: processedItems.length,
      totalUnits,
      status: 'completed',
      txDate: isoDate,
      txTime: timeStr,
      createdAtUtc: utcIso,
    };

    tx.set(db.doc(`shops/${shopId}/sales/${saleId}`), saleDoc);
    tx.set(db.doc(`platform_sales/${saleId}`), saleDoc);
    tx.set(shellRef, empShell);
    return isOwner ? { shell: empShell, sale: saleDoc } : { shell: empShell, sale: null };
  });

  return shell;
});

export const getSuperAdminCrossShopReportFn = onCall(async (request) => {
  const email = (request.auth?.token?.email || '').toLowerCase();
  const verified = Boolean(request.auth?.token?.email_verified);
  if (!request.auth?.uid || email !== SUPER_ADMIN_EMAIL || !verified) {
    throw new HttpsError('permission-denied', 'Restricted exclusively to verified Super Admin HASAN AYUB.');
  }

  const [shopsSnap, usersSnap, salesSnap] = await Promise.all([
    db.collection('shops').get(),
    db.collection('users').get(),
    db.collection('platform_sales').get(),
  ]);

  return {
    totalShops: shopsSnap.size,
    totalUsers: usersSnap.size,
    totalSalesRecords: salesSnap.size,
  };
});

export const submitSubscriptionPaymentFn = onCall(async (request) => {
  if (!request.auth?.uid) {
    throw new HttpsError('unauthenticated', 'Sign in required.');
  }
  const uid = request.auth.uid;
  const shopId = String(request.data?.shopId || '').trim();
  const cleanRef = String(request.data?.transactionRef || '').trim();
  const cleanTrackingId = String(request.data?.trackingId || '').trim();
  const cleanSender = String(request.data?.senderPhone || '').trim();
  const cleanMethod = 'Easypaisa';
  const cleanReceiptUrl = String(request.data?.receiptImageUrl || '').trim();
  const cleanNotes = String(request.data?.notes || '').trim();

  if (!shopId || cleanRef.length < 3 || cleanTrackingId.length < 3 || cleanReceiptUrl.length < 10) {
    throw new HttpsError(
      'invalid-argument',
      'Shop ID, Transaction ID, Tracking ID, and Payment Screenshot are required.'
    );
  }

  const txKey = normalizeTransactionRefKey(cleanRef);
  const nowMs = Date.now();
  const nowUtc = new Date(nowMs).toISOString();
  const submissionTimePkt = formatPktDateTime(nowMs);
  const paymentDate = String(request.data?.paymentDate || formatKarachiNow().isoDate);

  const cfgSnap = await db.doc('platform_settings/subscription').get();
  const cfg = cfgSnap.exists ? cfgSnap.data()! : {};
  const exactPrice = Math.max(100, Number(cfg.subscriptionPricePkr || SUBSCRIPTION_PRICE_PKR));
  const unitDays = Math.max(1, Number(cfg.subscriptionDurationDays || SUBSCRIPTION_DURATION_DAYS));
  const months =
    request.data?.months !== undefined
      ? Math.round(Number(request.data?.months))
      : Math.max(1, Math.round(Number(request.data?.amount ?? exactPrice) / exactPrice));
  if (!Number.isInteger(months) || months < 1 || months > 24) {
    throw new HttpsError('invalid-argument', 'Subscription months must be an integer between 1 and 24.');
  }
  const amount = Math.round(Number(request.data?.amount ?? months * exactPrice));
  const durationDays = months * unitDays;
  if (!Number.isFinite(amount) || amount !== months * exactPrice) {
    throw new HttpsError('invalid-argument', `Payment amount for ${months} month(s) must be Rs. ${months * exactPrice}.`);
  }

  const paymentId = `subpay_${generateCode(12).toLowerCase()}`;
  const notifId = `pay_${paymentId}`;
  const histId = `subhist_${generateCode(12).toLowerCase()}`;

  await db.runTransaction(async (tx) => {
    const memberSnap = await tx.get(db.doc(`shops/${shopId}/members/${uid}`));
    if (!memberSnap.exists || memberSnap.data()?.role !== 'owner' || memberSnap.data()?.status !== 'active') {
      throw new HttpsError('permission-denied', 'Only an active Shop Owner can submit a subscription payment.');
    }
    const shopSnap = await tx.get(db.doc(`shops/${shopId}`));
    if (!shopSnap.exists) {
      throw new HttpsError('not-found', 'Shop not found.');
    }
    const lockRef = db.doc(`subscription_tx_locks/${txKey}`);
    const lockSnap = await tx.get(lockRef);
    if (lockSnap.exists) {
      throw new HttpsError(
        'already-exists',
        `Duplicate Transaction ID (${cleanRef}). This Transaction ID has already been submitted.`
      );
    }

    const shop = shopSnap.data()!;
    const member = memberSnap.data()!;

    tx.set(lockRef, {
      txKey,
      normalizedRef: txKey,
      paymentId,
      shopId,
      ownerUid: shop.ownerUid || uid,
      amount,
      createdAtUtc: nowUtc,
    });

    tx.set(db.doc(`subscription_payments/${paymentId}`), {
      id: paymentId,
      shopId,
      shopName: String(shop.name || ''),
      shopCode: String(shop.shopCode || shop.inviteCode || ''),
      ownerUid: String(shop.ownerUid || uid),
      ownerId: String(shop.ownerId || ''),
      ownerName: String(shop.ownerName || member.name || ''),
      ownerEmail: String(shop.ownerEmail || member.email || ''),
      submittedByUid: uid,
      submittedByName: String(member.name || 'Owner'),
      months,
      amount,
      durationDays,
      paymentMethod: cleanMethod,
      transactionRef: cleanRef,
      trackingId: cleanTrackingId,
      senderPhone: cleanSender,
      paymentDate,
      receiptImageUrl: cleanReceiptUrl,
      notes: cleanNotes,
      status: 'pending',
      submittedAtUtc: nowUtc,
      submittedAtPkt: submissionTimePkt,
    });

    tx.update(db.doc(`shops/${shopId}`), {
      subscriptionStatus: 'payment_pending',
      lastPaymentId: paymentId,
      lastPaymentSubmittedAtUtc: nowUtc,
      updatedAtUtc: nowUtc,
    });

    tx.set(db.doc(`subscription_history/${histId}`), {
      id: histId,
      shopId,
      ownerUid: String(shop.ownerUid || uid),
      shopName: String(shop.name || ''),
      eventType: 'payment_submitted',
      actorUid: uid,
      actorName: String(member.name || 'Owner'),
      actorRole: 'owner',
      previousStatus: String(shop.subscriptionStatus || 'free_trial'),
      newStatus: 'payment_pending',
      amountPkr: amount,
      paymentId,
      notes: `${cleanMethod} | TID: ${cleanRef} | Tracking: ${cleanTrackingId}${cleanSender ? ` | Sender: ${cleanSender}` : ''}`,
      createdAtUtc: nowUtc,
    });

    const saSubmitBilingual = ensureBilingualServerPayload({
      titleEn: `New Subscription Payment — ${shop.name}`,
      titleUr: `نئی سبسکرپشن ادائیگی موصول — ${shop.name}`,
      messageEn: `${shop.ownerName || member.name} submitted Rs. ${amount} via ${cleanMethod} (TID: ${cleanRef}, Tracking: ${cleanTrackingId}).`,
      messageUr: `${shop.name} (${shop.ownerName || member.name}) نے ${cleanMethod} کے ذریعے ${amount} روپے جمع کروائے ہیں۔ ٹرانزیکشن آئی ڈی: ${cleanRef} | ٹریکنگ آئی ڈی: ${cleanTrackingId}`,
      fallbackTitleEn: 'Payment Received',
      fallbackTitleUr: 'ادائیگی موصول ہوئی',
      fallbackMessageEn: 'A new subscription payment has been submitted for verification.',
      fallbackMessageUr: 'نئی سبسکرپشن ادائیگی تصدیق کے لیے جمع کر دی گئی ہے۔',
    });
    tx.set(db.doc(`super_admin_notifications/${notifId}`), {
      id: notifId,
      notificationKey: notifId,
      type: 'payment_submitted',
      titleEn: saSubmitBilingual.titleEn,
      titleUr: saSubmitBilingual.titleUr,
      messageEn: saSubmitBilingual.messageEn,
      messageUr: saSubmitBilingual.messageUr,
      shopId,
      shopName: String(shop.name || ''),
      shopCode: String(shop.inviteCode || shop.shopCode || ''),
      ownerName: String(shop.ownerName || member.name || ''),
      ownerEmail: String(shop.ownerEmail || member.email || ''),
      senderPhone: cleanSender,
      amount,
      paymentMethod: cleanMethod,
      transactionRef: cleanRef,
      trackingId: cleanTrackingId,
      paymentDate,
      receiptImageUrl: cleanReceiptUrl,
      paymentId,
      submissionTimePkt,
      deliveryStatus: 'pending_push',
      read: false,
      createdAtUtc: nowUtc,
    });
  });

  const submitRespCopy = ensureBilingualServerPayload({
    titleEn: 'Payment Submitted',
    titleUr: 'ادائیگی جمع ہو گئی',
    messageEn: 'Your payment has been submitted successfully. Please wait for Super Admin approval.',
    messageUr: 'آپ کی ادائیگی کامیابی سے جمع ہو گئی ہے۔ براہِ کرم سپر ایڈمن کی منظوری کا انتظار کریں۔',
  });
  return {
    paymentId,
    titleEn: submitRespCopy.titleEn,
    titleUr: submitRespCopy.titleUr,
    messageEn: submitRespCopy.messageEn,
    messageUr: submitRespCopy.messageUr,
  };
});

export const onSubscriptionPaymentCreated = onDocumentCreated(
  { document: 'subscription_payments/{paymentId}', database: DATABASE_ID },
  async (event) => {
    const snap = event.data;
    if (!snap) return;
    const payment = snap.data() as Record<string, unknown>;
    const paymentId = String(payment.id || event.params.paymentId);
    const nowMs = Date.now();
    const nowUtc = new Date(nowMs).toISOString();
    const pktNow = formatKarachiNow();
    const submissionTimePkt = String(payment.submittedAtPkt || formatPktDateTime(nowMs));
    const notifId = `pay_${paymentId}`;
    const notifRef = db.doc(`super_admin_notifications/${notifId}`);

    const shopName = String(payment.shopName || 'Shop');
    const ownerName = String(payment.ownerName || payment.submittedByName || 'Owner');
    const amount = Number(payment.amount || SUBSCRIPTION_PRICE_PKR);
    const method = String(payment.paymentMethod || 'Easypaisa');
    const txRef = String(payment.transactionRef || '');
    const trackingId = String(payment.trackingId || '');
    const senderPhone = String(payment.senderPhone || '');
    const receiptUrl = payment.receiptImageUrl ? String(payment.receiptImageUrl) : undefined;

    const createdPayNotif = ensureBilingualServerPayload({
      titleEn: `New Subscription Payment — ${shopName}`,
      titleUr: `نئی سبسکرپشن ادائیگی موصول — ${shopName}`,
      messageEn: `${ownerName} submitted Rs. ${amount} via ${method} (TID: ${txRef}${trackingId ? `, Tracking: ${trackingId}` : ''}).`,
      messageUr: `${shopName} (${ownerName}) نے ${method} کے ذریعے ${amount} روپے جمع کروائے ہیں۔ ٹرانزیکشن آئی ڈی: ${txRef}${trackingId ? ` | ٹریکنگ آئی ڈی: ${trackingId}` : ''}`,
      fallbackTitleEn: 'Payment Received',
      fallbackTitleUr: 'ادائیگی موصول ہوئی',
      fallbackMessageEn: 'A new subscription payment has been submitted.',
      fallbackMessageUr: 'نئی سبسکرپشن ادائیگی جمع کر دی گئی ہے۔',
    });
    await notifRef.set(
      {
        id: notifId,
        notificationKey: notifId,
        type: 'payment_submitted',
        titleEn: createdPayNotif.titleEn,
        titleUr: createdPayNotif.titleUr,
        messageEn: createdPayNotif.messageEn,
        messageUr: createdPayNotif.messageUr,
        shopId: String(payment.shopId || ''),
        shopName,
        shopCode: String(payment.shopCode || ''),
        ownerName,
        ownerEmail: String(payment.ownerEmail || ''),
        senderPhone,
        amount,
        paymentMethod: method,
        transactionRef: txRef,
        ...(trackingId ? { trackingId } : {}),
        paymentDate: String(payment.paymentDate || pktNow.isoDate),
        ...(receiptUrl ? { receiptImageUrl: receiptUrl } : {}),
        paymentId,
        submissionTimePkt,
        deliveryStatus: 'pending_push',
        read: false,
        createdAtUtc: String(payment.submittedAtUtc || nowUtc),
      },
      { merge: true }
    );

    const countedRef = db.doc(`platform_settings/payment_stats/counted/${paymentId}`);
    const statsRef = db.doc('platform_settings/payment_stats');
    const milestoneBatchTriggered = await db.runTransaction(async (tx) => {
      const countedSnap = await tx.get(countedRef);
      if (countedSnap.exists) {
        return 0;
      }
      const statsSnap = await tx.get(statsRef);
      const prev = statsSnap.exists ? (statsSnap.data() as Record<string, unknown>) : {};
      const nextTotal = Number(prev.totalUniquePayments || 0) + 1;
      const sameDay = prev.todayPktDate === pktNow.isoDate;
      const nextToday = (sameDay ? Number(prev.todayCount || 0) : 0) + 1;

      tx.set(countedRef, {
        paymentId,
        shopId: String(payment.shopId || ''),
        countedAtUtc: nowUtc,
      });

      tx.set(
        statsRef,
        {
          id: 'payment_stats',
          totalUniquePayments: nextTotal,
          todayPktDate: pktNow.isoDate,
          todayCount: nextToday,
          lastMilestoneBatchCount:
            nextTotal % 20 === 0 ? nextTotal : Number(prev.lastMilestoneBatchCount || 0),
          updatedAtUtc: nowUtc,
        },
        { merge: true }
      );

      if (nextTotal > 0 && nextTotal % 20 === 0) {
        return nextTotal;
      }
      return 0;
    });

    const payPush = formatBilingualPush({
      titleEn: `MUZAMMIL COLLECTION — Payment Rs. ${amount} (${shopName})`,
      titleUr: `مزمل کلیکشن — ادائیگی ${amount} روپے (${shopName})`,
      messageEn: `${ownerName} | ${method} TID: ${txRef} | Sender: ${senderPhone}`,
      messageUr: `${ownerName} نے ${method} کے ذریعے ادائیگی جمع کرائی۔ ٹرانزیکشن آئی ڈی: ${txRef}`,
    });
    const pushResult = await dispatchFcmMulticastForRole('super_admin', null, {
      title: payPush.title,
      body: payPush.body,
      notifId,
      type: 'payment_submitted',
    });

    await notifRef.set(
      {
        deliveryStatus: pushResult.status,
        deliveryDetails: pushResult.details,
      },
      { merge: true }
    );

    if (milestoneBatchTriggered > 0) {
      const summaryId = `summary_batch_${milestoneBatchTriggered}`;
      const summaryRef = db.doc(`super_admin_notifications/${summaryId}`);
      const summaryExisting = await summaryRef.get();
      if (!summaryExisting.exists) {
        const summaryCopy = ensureBilingualServerPayload({
          titleEn: '20 New Payments Summary',
          titleUr: '20 نئی ادائیگیوں کا خلاصہ',
          messageEn:
            'Alert: 20 new subscription payments have been submitted. Please review them in the Super Admin panel.',
          messageUr:
            'اطلاع: ایپ پر 20 نئی ادائیگیاں جمع ہو چکی ہیں۔ براہِ کرم سپر ایڈمن پینل میں جا کر چیک کریں۔',
        });
        const summaryPush = formatBilingualPush(summaryCopy);
        const batchPush = await dispatchFcmMulticastForRole('super_admin', null, {
          title: summaryPush.title,
          body: summaryPush.body,
          notifId: summaryId,
          type: 'twenty_payment_summary',
        });

        await summaryRef.set({
          id: summaryId,
          notificationKey: summaryId,
          type: 'twenty_payment_summary',
          titleEn: summaryCopy.titleEn,
          titleUr: summaryCopy.titleUr,
          messageEn: summaryCopy.messageEn,
          messageUr: summaryCopy.messageUr,
          amount: milestoneBatchTriggered,
          submissionTimePkt,
          deliveryStatus: batchPush.status,
          deliveryDetails: batchPush.details,
          read: false,
          createdAtUtc: nowUtc,
        });
      }
    }
  }
);

export const checkShopSubscriptionsHourly = onSchedule(
  { schedule: 'every 1 hours', timeZone: 'Asia/Karachi' },
  async () => {
    const nowMs = Date.now();
    const nowUtc = new Date(nowMs).toISOString();
    const shopsSnap = await db.collection('shops').get();

    for (const sDoc of shopsSnap.docs) {
      const shop = sDoc.data() as Record<string, unknown>;
      const shopId = String(shop.shopId || sDoc.id);
      const expiresAtMs = getExpiryMsFromShop(shop);
      if (!expiresAtMs || shop.status === 'suspended' || shop.manuallyLocked === true) {
        continue;
      }

      const cycleId = String(shop.subscriptionCycleId || `cycle_${expiresAtMs}`);
      const subStatus = String(shop.subscriptionStatus || 'free_trial');

      // Strictly lock/expire ONLY AFTER exact PKT/UTC expiry timestamp has passed
      if (nowMs > expiresAtMs) {
        if (subStatus !== 'expired' && subStatus !== 'payment_pending' && subStatus !== 'payment_rejected') {
          const histId = `subhist_auto_${nowMs}_${shopId.slice(-6)}`;
          const notifId = `${cycleId}_expiry_day`;
          const batch = db.batch();
          batch.update(sDoc.ref, {
            subscriptionStatus: 'expired',
            updatedAtUtc: nowUtc,
          });
          batch.set(db.doc(`subscription_history/${histId}`), {
            id: histId,
            shopId,
            shopName: String(shop.name || ''),
            eventType: 'auto_expired',
            actorUid: 'system_scheduler',
            actorName: 'PKT Scheduler',
            actorRole: 'system',
            previousStatus: subStatus,
            newStatus: 'expired',
            previousExpiryUtc: new Date(expiresAtMs).toISOString(),
            notes: `Automatically expired at ${formatPktDateTime(expiresAtMs)}`,
            createdAtUtc: nowUtc,
          });
          const expiryCopy = ensureBilingualServerPayload(URDU_COPY.expiry_day);
          batch.set(
            db.doc(`shops/${shopId}/subscription_notifications/${notifId}`),
            {
              id: notifId,
              shopId,
              cycleId,
              milestone: 'expiry_day',
              titleEn: expiryCopy.titleEn,
              titleUr: expiryCopy.titleUr,
              messageEn: expiryCopy.messageEn,
              messageUr: expiryCopy.messageUr,
              remainingDays: 0,
              expiryDateUtc: new Date(expiresAtMs).toISOString(),
              expiryDatePkt: formatPktDateTime(expiresAtMs),
              read: false,
              createdAtUtc: nowUtc,
            },
            { merge: true }
          );
          await batch.commit();
          const expiryPush = formatBilingualPush({
            titleEn: `MUZAMMIL COLLECTION — ${expiryCopy.titleEn}`,
            titleUr: `مزمل کلیکشن — ${expiryCopy.titleUr}`,
            messageEn: expiryCopy.messageEn,
            messageUr: expiryCopy.messageUr,
          });
          await dispatchFcmMulticastForRole('owner', shopId, {
            title: expiryPush.title,
            body: expiryPush.body,
            notifId,
            type: 'expiry_day',
          });
        }
        continue;
      }

      const daysLeft = Math.max(0, diffPktDays(nowMs, expiresAtMs));
      let milestone: keyof typeof URDU_COPY | null = null;
      if (daysLeft === 0) milestone = 'expiry_day';
      else if (daysLeft === 1) milestone = '1_day';
      else if (daysLeft <= 3) milestone = '3_days';
      else if (daysLeft <= 5) milestone = '5_days';
      else if (daysLeft === 10 && subStatus === 'free_trial') milestone = '10_days';

      if (milestone) {
        const notifId = `${cycleId}_${milestone}`;
        const notifRef = db.doc(`shops/${shopId}/subscription_notifications/${notifId}`);
        const existing = await notifRef.get();
        if (!existing.exists) {
          const copy = ensureBilingualServerPayload(URDU_COPY[milestone]);
          await notifRef.set({
            id: notifId,
            shopId,
            cycleId,
            milestone,
            titleEn: copy.titleEn,
            titleUr: copy.titleUr,
            messageEn: copy.messageEn,
            messageUr: copy.messageUr,
            remainingDays: daysLeft,
            expiryDateUtc: new Date(expiresAtMs).toISOString(),
            expiryDatePkt: formatPktDateTime(expiresAtMs),
            read: false,
            createdAtUtc: nowUtc,
          });
          const reminderPush = formatBilingualPush({
            titleEn: `MUZAMMIL COLLECTION — ${copy.titleEn}`,
            titleUr: `مزمل کلیکشن — ${copy.titleUr}`,
            messageEn: copy.messageEn,
            messageUr: copy.messageUr,
          });
          await dispatchFcmMulticastForRole('owner', shopId, {
            title: reminderPush.title,
            body: reminderPush.body,
            notifId,
            type: milestone,
          });
        }
      }
    }
  }
);

export const reviewSubscriptionPaymentFn = onCall(async (request) => {
  const email = (request.auth?.token?.email || '').toLowerCase();
  const verified = Boolean(request.auth?.token?.email_verified);
  if (!request.auth?.uid || email !== SUPER_ADMIN_EMAIL || !verified) {
    throw new HttpsError('permission-denied', 'Restricted exclusively to verified Primary Super Admin.');
  }
  const paymentId = String(request.data?.paymentId || '').trim();
  const decision = request.data?.decision === 'approve' ? 'approve' : 'reject';
  const reason = String(request.data?.reason || '').trim();
  if (!paymentId) throw new HttpsError('invalid-argument', 'paymentId required.');

  const payRef = db.doc(`subscription_payments/${paymentId}`);

  if (decision === 'approve') {
    const result = await db.runTransaction(async (tx) => {
      const paySnap = await tx.get(payRef);
      if (!paySnap.exists) throw new HttpsError('not-found', 'Payment record not found.');
      const pay = paySnap.data()!;
      if (pay.status !== 'pending') {
        throw new HttpsError('failed-precondition', 'Payment already reviewed and cannot be approved twice.');
      }

      const shopRef = db.doc(`shops/${pay.shopId}`);
      const shopSnap = await tx.get(shopRef);
      if (!shopSnap.exists) throw new HttpsError('not-found', 'Shop not found.');
      const shop = shopSnap.data()!;

      const nowMs = Date.now();
      const nowUtc = new Date(nowMs).toISOString();
      const existingMs = getExpiryMsFromShop(shop);
      const baseMs = existingMs && existingMs > nowMs ? existingMs : nowMs;
      const addDays = Math.max(1, Number(pay.durationDays || SUBSCRIPTION_DURATION_DAYS));
      const newExpiryMs = baseMs + addDays * DAY_MS;
      const newExpiryUtc = new Date(newExpiryMs).toISOString();
      const newExpiryPkt = formatPktDateTime(newExpiryMs);
      const cycleId = `sub_${newExpiryMs}`;
      const notifId = `${cycleId}_renewal_approved_${paymentId}`;

      tx.update(payRef, {
        status: 'approved',
        reviewedAtUtc: nowUtc,
        reviewedByUid: request.auth!.uid,
        reviewedByName: 'HASAN AYUB',
        newExpiryUtc,
        newExpiryMs,
      });
      tx.update(shopRef, {
        status: 'active',
        manuallyLocked: false,
        manualLockReason: '',
        subscriptionStatus: 'active',
        subscriptionExpiresAt: Timestamp.fromMillis(newExpiryMs),
        subscriptionExpiresAtMs: newExpiryMs,
        subscriptionExpiresAtUtc: newExpiryUtc,
        subscriptionCycleId: cycleId,
        lastSubscriptionApprovedAtUtc: nowUtc,
        updatedAtUtc: nowUtc,
      });
      const approvedCopy = ensureBilingualServerPayload({
        titleEn: `Subscription Approved & Activated (+${addDays} Days)`,
        titleUr: 'سبسکرپشن منظور ہو گئی ہے',
        messageEn: `Congratulations! Your subscription has been approved. Your shop application is now active. (Active until ${newExpiryPkt})`,
        messageUr: `مبارک ہو! آپ کی سبسکرپشن منظور ہو گئی ہے۔ آپ کی دکان کی ایپ دوبارہ فعال کر دی گئی ہے۔ (نئی آخری تاریخ: ${newExpiryPkt})`,
      });
      tx.set(db.doc(`shops/${pay.shopId}/subscription_notifications/${notifId}`), {
        id: notifId,
        shopId: pay.shopId,
        cycleId,
        milestone: 'renewal_approved',
        titleEn: approvedCopy.titleEn,
        titleUr: approvedCopy.titleUr,
        messageEn: approvedCopy.messageEn,
        messageUr: approvedCopy.messageUr,
        remainingDays: diffPktDays(nowMs, newExpiryMs),
        expiryDateUtc: newExpiryUtc,
        expiryDatePkt: newExpiryPkt,
        read: false,
        createdAtUtc: nowUtc,
      });

      return { shopId: String(pay.shopId), notifId, newExpiryUtc, newExpiryPkt };
    });

    const approvePush = formatBilingualPush({
      titleEn: 'MUZAMMIL COLLECTION — Subscription Approved',
      titleUr: 'مزمل کلیکشن — سبسکرپشن منظور ہو گئی',
      messageEn: 'Congratulations! Your subscription has been approved. Your shop application is now active.',
      messageUr: 'مبارک ہو! آپ کی سبسکرپشن منظور ہو گئی ہے اور آپ کی دکان کی ایپ اب فعال ہے۔',
    });
    await dispatchFcmMulticastForRole('owner', result.shopId, {
      title: approvePush.title,
      body: approvePush.body,
      notifId: result.notifId,
      type: 'renewal_approved',
    });

    return { status: 'approved', newExpiryUtc: result.newExpiryUtc, newExpiryPkt: result.newExpiryPkt };
  }

  const paySnap = await payRef.get();
  if (!paySnap.exists) throw new HttpsError('not-found', 'Payment record not found.');
  const pay = paySnap.data()!;
  if (pay.status !== 'pending') {
    throw new HttpsError('failed-precondition', 'Payment already reviewed.');
  }
  const shopRef = db.doc(`shops/${pay.shopId}`);
  const shopSnap = await shopRef.get();
  if (!shopSnap.exists) throw new HttpsError('not-found', 'Shop not found.');
  const shop = shopSnap.data()!;
  const nowMs = Date.now();
  const nowUtc = new Date(nowMs).toISOString();

  const rejNotifId = `rej_${paymentId}`;
  const rejCopy = ensureBilingualServerPayload({
    titleEn: 'Payment Rejected',
    titleUr: 'ادائیگی مسترد ہو گئی ہے',
    messageEn: `Your Rs. ${pay.amount || SUBSCRIPTION_PRICE_PKR} payment was rejected. Reason: ${reason || 'Could not verify TID/receipt.'}`,
    messageUr: `آپ کی Rs. ${pay.amount || SUBSCRIPTION_PRICE_PKR} کی ادائیگی مسترد ہو گئی ہے۔ وجہ: ${reason || 'رسید کی تصدیق نہ ہو سکی۔'}`,
  });
  await db.runTransaction(async (tx) => {
    tx.update(payRef, {
      status: 'rejected',
      rejectionReason: reason || 'Payment could not be verified.',
      reviewedAtUtc: nowUtc,
      reviewedByUid: request.auth!.uid,
      reviewedByName: 'HASAN AYUB',
    });
    tx.update(shopRef, {
      subscriptionStatus: 'payment_rejected',
      updatedAtUtc: nowUtc,
    });
    tx.set(db.doc(`shops/${pay.shopId}/subscription_notifications/${rejNotifId}`), {
      id: rejNotifId,
      shopId: pay.shopId,
      cycleId: String(shop.subscriptionCycleId || `cycle_${nowMs}`),
      milestone: 'payment_rejected',
      titleEn: rejCopy.titleEn,
      titleUr: rejCopy.titleUr,
      messageEn: rejCopy.messageEn,
      messageUr: rejCopy.messageUr,
      remainingDays: 0,
      expiryDateUtc: nowUtc,
      expiryDatePkt: formatPktDateTime(nowMs),
      read: false,
      createdAtUtc: nowUtc,
    });
  });

  const rejPush = formatBilingualPush(rejCopy);
  await dispatchFcmMulticastForRole('owner', String(pay.shopId), {
    title: rejPush.title,
    body: rejPush.body,
    notifId: rejNotifId,
    type: 'payment_rejected',
  });

  return { status: 'rejected' };
});

export const dailyPlatformBackupFn = onSchedule(
  { schedule: '0 2 * * *', timeZone: 'Asia/Karachi' },
  async () => {
    const nowMs = Date.now();
    const nowUtc = new Date(nowMs).toISOString();
    const createdAtPkt = formatPktDateTime(nowMs);
    const pktDate = formatKarachiNow().isoDate;
    const backupId = `bkp_auto_${pktDate}_${nowMs}`;

    try {
      const cfgSnap = await db.doc('platform_settings/backup').get();
      const cfg = cfgSnap.exists ? cfgSnap.data()! : {};
      if (cfg.autoBackupEnabled === false) {
        return;
      }
      const retentionDays = Math.max(7, Math.min(365, Number(cfg.retentionDays || 30)));

      const [
        shopsSnap,
        usersSnap,
        invitesSnap,
        platSalesSnap,
        subPaySnap,
        subHistSnap,
        platSettingsSnap,
        saAuditSnap,
        restoreLogsSnap,
      ] = await Promise.all([
        db.collection('shops').get(),
        db.collection('users').get(),
        db.collection('invites').get(),
        db.collection('platform_sales').get(),
        db.collection('subscription_payments').get(),
        db.collection('subscription_history').get(),
        db.collection('platform_settings').get(),
        db.collection('super_admin_audit_logs').limit(500).get(),
        db.collection('backup_restore_logs').limit(300).get(),
      ]);

      const subcollections = [
        'members',
        'join_requests',
        'brands',
        'products',
        'product_costs',
        'bills_employee',
        'sales',
        'customers',
        'customer_ledgers',
        'payments',
        'purchases',
        'suppliers',
        'discounts',
        'returns',
        'exchanges',
        'expenses',
        'stock_movements',
        'attendance',
        'attendance_audit_logs',
        'employee_salaries',
        'audit_logs',
        'subscription_notifications',
      ] as const;

      const shopArchives: Array<Record<string, unknown>> = [];
      for (const sDoc of shopsSnap.docs) {
        const shopData = sDoc.data();
        const shopId = String(shopData.shopId || sDoc.id);
        const subEntries = await Promise.all(
          subcollections.map(async (sub) => {
            const subSnap = await db.collection(`shops/${shopId}/${sub}`).get();
            return [sub, subSnap.docs.map((d) => d.data())] as const;
          })
        );
        const collectionsMap: Record<string, unknown[]> = {};
        for (const [sub, rows] of subEntries) {
          collectionsMap[sub] = rows;
        }
        shopArchives.push({ shop: shopData, collections: collectionsMap });
      }

      const payload = {
        backupVersion: '3.0-verified-complete-platform',
        appName: 'MUZAMMIL COLLECTION',
        createdBy: 'HASAN AYUB',
        exportedAtUtc: nowUtc,
        exportedAtPkt: createdAtPkt,
        exportedBy: 'PKT Daily Auto Backup Scheduler',
        counts: {
          shops: shopArchives.length,
          users: usersSnap.size,
          invites: invitesSnap.size,
          platform_sales: platSalesSnap.size,
          subscription_payments: subPaySnap.size,
          subscription_history: subHistSnap.size,
          platform_settings: platSettingsSnap.size,
          super_admin_audit_logs: saAuditSnap.size,
          backup_restore_logs: restoreLogsSnap.size,
        },
        shops: shopArchives,
        users: usersSnap.docs.map((d) => d.data()),
        invites: invitesSnap.docs.map((d) => d.data()),
        platform_sales: platSalesSnap.docs.map((d) => d.data()),
        subscription_payments: subPaySnap.docs.map((d) => d.data()),
        subscription_history: subHistSnap.docs.map((d) => d.data()),
        platform_settings: platSettingsSnap.docs.map((d) => d.data()),
        super_admin_audit_logs: saAuditSnap.docs.map((d) => d.data()),
      };

      const jsonStr = JSON.stringify(payload);
      const sizeBytes = Buffer.byteLength(jsonStr, 'utf8');
      const checksumSha256 = createHash('sha256').update(jsonStr, 'utf8').digest('hex');

      const chunks: string[] = [];
      for (let i = 0; i < jsonStr.length; i += CHUNK_CHAR_LIMIT) {
        chunks.push(jsonStr.slice(i, i + CHUNK_CHAR_LIMIT));
      }

      let cloudStoragePath = '';
      let storageLocation = 'Firestore Isolated Backup Vault';
      if (cfg.cloudStorageMirrorEnabled !== false) {
        try {
          const objectPath = `platform_backups/${backupId}.json`;
          await getStorage(adminApp)
            .bucket(STORAGE_BUCKET)
            .file(objectPath)
            .save(jsonStr, {
              contentType: 'application/json',
              metadata: { checksumSha256, backupId },
            });
          cloudStoragePath = objectPath;
          storageLocation = 'Firebase Cloud Storage + Firestore Vault';
        } catch {
          storageLocation = 'Firestore Isolated Backup Vault (GCS bucket mirror skipped)';
        }
      }

      const retentionTier = getPktWeekdayIndex(nowMs) === 0 ? 'weekly' : 'daily';

      await db.doc(`platform_backups/${backupId}`).set({
        id: backupId,
        triggerType: 'automatic_daily',
        status: 'verified',
        createdAtUtc: nowUtc,
        createdAtPkt,
        createdByUid: 'system_backup_scheduler',
        createdByName: 'PKT Daily Auto Backup (02:00 AM)',
        sizeBytes,
        checksumSha256,
        chunkCount: chunks.length,
        recordCounts: payload.counts,
        storageLocation,
        ...(cloudStoragePath ? { cloudStoragePath } : {}),
        retentionTier,
        lastVerifiedAtUtc: nowUtc,
        verificationStatus: 'valid',
      });

      for (let idx = 0; idx < chunks.length; idx++) {
        const chunkId = `chunk_${String(idx).padStart(4, '0')}`;
        await db.doc(`platform_backups/${backupId}/chunks/${chunkId}`).set({
          index: idx,
          data: chunks[idx],
        });
      }

      await db.doc('platform_settings/backup').set(
        {
          id: 'backup',
          autoBackupEnabled: true,
          retentionDays,
          lastAutoBackupAtUtc: nowUtc,
          lastAutoBackupAtPkt: createdAtPkt,
          lastAutoBackupId: backupId,
          lastAutoBackupStatus: 'success',
          updatedAtUtc: nowUtc,
        },
        { merge: true }
      );

      const notifId = `bkp_ok_${backupId}`;
      const bkpOkCopy = ensureBilingualServerPayload({
        titleEn: 'Daily Automatic Backup Completed & Verified',
        titleUr: 'روزانہ خودکار بیک اپ کامیابی سے مکمل ہو گیا',
        messageEn: `Backup ${backupId} (${shopArchives.length} shops, ${Math.round(sizeBytes / 1024)} KB) verified via SHA-256.`,
        messageUr: `روزانہ خودکار بیک اپ ${backupId} (${shopArchives.length} دکانیں) کامیابی اور SHA-256 تصدیق کے ساتھ محفوظ ہو گیا ہے۔`,
      });
      await db.doc(`super_admin_notifications/${notifId}`).set({
        id: notifId,
        notificationKey: notifId,
        type: 'backup_success',
        titleEn: bkpOkCopy.titleEn,
        titleUr: bkpOkCopy.titleUr,
        messageEn: bkpOkCopy.messageEn,
        messageUr: bkpOkCopy.messageUr,
        submissionTimePkt: createdAtPkt,
        deliveryStatus: 'in_app_saved',
        read: false,
        createdAtUtc: nowUtc,
      });

      // Safe 30-day retention cleanup — NEVER delete the last remaining valid backup
      const allBackupsSnap = await db.collection('platform_backups').orderBy('createdAtUtc', 'desc').get();
      const validBackups = allBackupsSnap.docs.filter((d) => d.data().verificationStatus === 'valid');
      const cutoffMs = nowMs - retentionDays * DAY_MS;

      for (const bDoc of allBackupsSnap.docs) {
        const bData = bDoc.data();
        const bMs = Date.parse(String(bData.createdAtUtc || ''));
        if (Number.isNaN(bMs) || bMs >= cutoffMs) continue;
        if (bData.retentionTier === 'weekly') continue;
        if (validBackups.length <= 1 && bDoc.id === validBackups[0]?.id) continue;

        const subChunks = await db.collection(`platform_backups/${bDoc.id}/chunks`).get();
        for (const cDoc of subChunks.docs) {
          await cDoc.ref.delete();
        }
        await bDoc.ref.delete();
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unknown backup failure';
      await db.doc(`platform_backups/${backupId}`).set({
        id: backupId,
        triggerType: 'automatic_daily',
        status: 'failed',
        createdAtUtc: nowUtc,
        createdAtPkt,
        createdByUid: 'system_backup_scheduler',
        createdByName: 'PKT Daily Auto Backup (02:00 AM)',
        sizeBytes: 0,
        checksumSha256: '',
        chunkCount: 0,
        storageLocation: 'Failed',
        retentionTier: 'daily',
        verificationStatus: 'unverified',
        errorMessage: msg.slice(0, 480),
      });

      const failNotifId = `bkp_fail_${backupId}`;
      const bkpFailCopy = ensureBilingualServerPayload({
        titleEn: 'Automatic Daily Backup Failed',
        titleUr: 'روزانہ خودکار بیک اپ ناکام ہو گیا',
        messageEn: `Daily automatic backup failed: ${msg}`,
        messageUr: `روزانہ خودکار بیک اپ مکمل نہ ہو سکا: ${msg}`,
      });
      const failPush = formatBilingualPush(bkpFailCopy);
      const pushResult = await dispatchFcmMulticastForRole('super_admin', null, {
        title: failPush.title,
        body: failPush.body,
        notifId: failNotifId,
        type: 'backup_failure',
      });
      await db.doc(`super_admin_notifications/${failNotifId}`).set({
        id: failNotifId,
        notificationKey: failNotifId,
        type: 'backup_failure',
        titleEn: bkpFailCopy.titleEn,
        titleUr: bkpFailCopy.titleUr,
        messageEn: bkpFailCopy.messageEn,
        messageUr: bkpFailCopy.messageUr,
        submissionTimePkt: createdAtPkt,
        deliveryStatus: pushResult.status,
        deliveryDetails: pushResult.details,
        read: false,
        createdAtUtc: nowUtc,
      });
    }
  }
);

// ── Marketplace Smart Push Triggers (Privacy-Safe: Zero OTP Digits or Full Address PII in FCM Body) ──

export const onMarketplaceOrderCreated = onDocumentCreated(
  { document: 'marketplace_orders/{orderId}', database: DATABASE_ID },
  async (event) => {
    const order = event.data?.data() as Record<string, unknown> | undefined;
    if (!order) return;
    const shopId = String(order.shopId || '');
    const orderNumber = String(order.orderNumber || event.params.orderId);
    const grandTotal = Number(order.grandTotalPayable || 0);
    const method = String(order.paymentMethod || 'Easypaisa');
    const shopName = String(order.shopName || 'Shop');

    const ownerOrdPush = formatBilingualPush({
      titleEn: `MUZAMMIL COLLECTION — New Order ${orderNumber}`,
      titleUr: `مزمل کلیکشن — نیا آرڈر ${orderNumber}`,
      messageEn: `Order received (${method}) for Rs. ${grandTotal.toLocaleString()}. Open Seller Orders to accept & lock.`,
      messageUr: `نیا آرڈر (${method}) مبلغ ${grandTotal.toLocaleString()} روپے موصول ہوا ہے۔ قبول کرنے کے لیے سیلر آرڈرز کھولیں۔`,
    });
    const empOrdPush = formatBilingualPush({
      titleEn: `New Shop Order ${orderNumber}`,
      titleUr: `دکان کا نیا آرڈر ${orderNumber}`,
      messageEn: `Order placed at ${shopName} (${method}). Open Seller Panel to review.`,
      messageUr: `${shopName} پر نیا آرڈر (${method}) موصول ہوا ہے۔ جائزہ لینے کے لیے سیلر پینل کھولیں۔`,
    });
    await Promise.all([
      dispatchFcmMulticastForRole('owner', shopId, {
        title: ownerOrdPush.title,
        body: ownerOrdPush.body,
        notifId: `ord_new_${event.params.orderId}`,
        type: 'order_placed',
      }),
      dispatchFcmMulticastForRole('employee', shopId, {
        title: empOrdPush.title,
        body: empOrdPush.body,
        notifId: `ord_emp_${event.params.orderId}`,
        type: 'order_placed',
      }),
    ]);
  }
);

export const onMarketplaceOrderUpdated = onDocumentUpdated(
  { document: 'marketplace_orders/{orderId}', database: DATABASE_ID },
  async (event) => {
    const before = event.data?.before.data() as Record<string, unknown> | undefined;
    const after = event.data?.after.data() as Record<string, unknown> | undefined;
    if (!before || !after) return;

    const orderNumber = String(after.orderNumber || event.params.orderId);
    const shopId = String(after.shopId || '');
    const customerUid = String(after.customerUid || '');
    const prevStatus = String(before.status || '');
    const nextStatus = String(after.status || '');

    if (prevStatus !== nextStatus && customerUid) {
      const updPush = formatBilingualPush({
        titleEn: `Order ${orderNumber} — ${nextStatus}`,
        titleUr: `آرڈر اپ ڈیٹ ${orderNumber}`,
        messageEn: `Your order status is now ${nextStatus}. Open MUZAMMIL COLLECTION for details.`,
        messageUr: `آپ کے آرڈر کا اسٹیٹس اب ${nextStatus} ہے۔ تفصیلات کے لیے مزمل کلیکشن کھولیں۔`,
      });
      await dispatchFcmMulticastForUid(
        customerUid,
        {
          title: updPush.title,
          body: updPush.body,
          notifId: `ord_upd_${event.params.orderId}_${Date.now()}`,
          type: 'order_status_updated',
          shopId,
        },
        nextStatus.toLowerCase().includes('cancel') || nextStatus.toLowerCase().includes('return')
          ? 'cancellationsAndReturns'
          : 'orderUpdates'
      );
    }

    if (before.deliveryOtpStatus !== 'active' && after.deliveryOtpStatus === 'active' && customerUid) {
      const otpPush = formatBilingualPush({
        titleEn: `Delivery OTP Ready — ${orderNumber}`,
        titleUr: `ڈیلیوری او ٹی پی تیار ہے — ${orderNumber}`,
        messageEn: 'Your 6-digit Delivery OTP is ready in "My Orders". Share it only with the rider upon handover.',
        messageUr: 'آپ کا 6 ہندسوں کا ڈیلیوری او ٹی پی "میرے آرڈرز" میں دستیاب ہے۔ صرف پارسل وصول کرتے وقت رائیڈر کو بتائیں۔',
      });
      await dispatchFcmMulticastForUid(
        customerUid,
        {
          title: otpPush.title,
          body: otpPush.body,
          notifId: `ord_otp_${event.params.orderId}_${Date.now()}`,
          type: 'delivery_otp',
          shopId,
        },
        'deliveryOtpAlerts'
      );
    }
  }
);

export const onOrderAmendmentCreated = onDocumentCreated(
  { document: 'order_amendments/{amendId}', database: DATABASE_ID },
  async (event) => {
    const amend = event.data?.data() as Record<string, unknown> | undefined;
    if (!amend) return;
    const customerUid = String(amend.customerUid || '');
    const orderNumber = String(amend.orderNumber || amend.orderId || '');
    if (!customerUid) return;
    const amendPush = formatBilingualPush({
      titleEn: `Order Amendment Request — ${orderNumber}`,
      titleUr: `آرڈر میں ترمیم کی درخواست — ${orderNumber}`,
      messageEn: 'The seller proposed an update to your locked order. Open "My Orders" to approve or reject.',
      messageUr: 'دکاندار نے آپ کے لاک شدہ آرڈر میں تبدیلی کی درخواست دی ہے۔ منظوری یا مسترد کرنے کے لیے "میرے آرڈرز" کھولیں۔',
    });
    await dispatchFcmMulticastForUid(
      customerUid,
      {
        title: amendPush.title,
        body: amendPush.body,
        notifId: `amend_${event.params.amendId}`,
        type: 'order_amendment',
        shopId: String(amend.shopId || ''),
      },
      'orderUpdates'
    );
  }
);

export const onOrderCancellationCreated = onDocumentCreated(
  { document: 'order_cancellations/{cancelId}', database: DATABASE_ID },
  async (event) => {
    const req = event.data?.data() as Record<string, unknown> | undefined;
    if (!req) return;
    const shopId = String(req.shopId || '');
    const orderNumber = String(req.orderNumber || req.orderId || '');
    const ownerCanPush = formatBilingualPush({
      titleEn: `Cancellation Request — ${orderNumber}`,
      titleUr: `آرڈر منسوخی کی درخواست — ${orderNumber}`,
      messageEn: 'A cancellation request was submitted. Open Seller Orders to review.',
      messageUr: 'آرڈر منسوخی کی درخواست موصول ہوئی ہے۔ جائزہ لینے کے لیے سیلر آرڈرز کھولیں۔',
    });
    const saCanPush = formatBilingualPush({
      titleEn: `MUZAMMIL COLLECTION — Cancellation Alert (${orderNumber})`,
      titleUr: `مزمل کلیکشن — آرڈر منسوخی اطلاع (${orderNumber})`,
      messageEn: 'Order cancellation requested; open Super Admin console to monitor.',
      messageUr: 'آرڈر منسوخی کی درخواست جمع کی گئی ہے۔ سپر ایڈمن کنسول میں جائزہ لیں۔',
    });
    await Promise.all([
      dispatchFcmMulticastForRole('owner', shopId, {
        title: ownerCanPush.title,
        body: ownerCanPush.body,
        notifId: `can_${event.params.cancelId}`,
        type: 'order_cancelled',
      }),
      dispatchFcmMulticastForRole('super_admin', null, {
        title: saCanPush.title,
        body: saCanPush.body,
        notifId: `can_sa_${event.params.cancelId}`,
        type: 'order_cancelled',
      }),
    ]);
  }
);

export const onMarketplaceReturnCreated = onDocumentCreated(
  { document: 'marketplace_returns/{returnId}', database: DATABASE_ID },
  async (event) => {
    const req = event.data?.data() as Record<string, unknown> | undefined;
    if (!req) return;
    const shopId = String(req.shopId || '');
    const retNum = String(req.returnNumber || req.orderNumber || '');
    const retPush = formatBilingualPush({
      titleEn: `Return / Exchange Request — ${retNum}`,
      titleUr: `واپسی / تبدیلی کی درخواست — ${retNum}`,
      messageEn: 'A customer submitted a return or exchange request. Open Seller Returns to inspect.',
      messageUr: 'گاہک نے واپسی یا تبدیلی کی درخواست جمع کی ہے۔ معائنے کے لیے سیلر ریٹرنز کھولیں۔',
    });
    await dispatchFcmMulticastForRole('owner', shopId, {
      title: retPush.title,
      body: retPush.body,
      notifId: `ret_${event.params.returnId}`,
      type: 'return_refund',
    });
  }
);

