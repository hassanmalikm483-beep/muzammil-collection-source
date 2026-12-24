import { createUserWithEmailAndPassword, updateProfile } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  setDoc,
  updateDoc,
  where,
  type Unsubscribe,
} from 'firebase/firestore';
import { OperationType, auth, db, handleFirestoreError, handleSnapshotError } from './firebase';
import { formatUtcToKarachi, getUtcIsoNow } from './timePkt';
import { ensureBilingualNotificationPayload } from './bilingualNotifications';
import type {
  CartItem,
  CommissionEntry,
  CommissionPayoutRecord,
  CustomClothingRequest,
  CustomerProfile,
  DeliveryOtpStatusResponse,
  FailedDeliveryAttempt,
  MarketplaceOffer,
  MarketplaceOrder,
  MarketplaceOrderItem,
  MarketplaceOrderStatus,
  MarketplaceProductRecord,
  MarketplaceReturnRequest,
  MarketplaceReview,
  MarketplaceShopProfile,
  OrderAmendmentRequest,
  OrderCancellationRequest,
  OrderConfirmationSnapshot,
  OrderPaymentMethod,
  OrderPaymentStatus,
  PlatformContactSettings,
  PlatformMarketplaceSettings,
  Product,
  ShopDocument,
  ShopReferralRecord,
  ShopReturnPolicy,
  SuperAdminNotification,
  SuperAdminNotificationType,
  User,
  UserNotification,
  UserNotificationPreferences,
} from '../types';

export const APP_COMMISSION_RATE = 0.02 as const;
export const OFFICIAL_EASYPAISA_METHOD = 'Easypaisa' as const;
export const OFFICIAL_EASYPAISA_NUMBER = '03028808901';
export const OFFICIAL_EASYPAISA_ACCOUNT_NAME = 'Hassan Ayoub';

export type CanonicalOrderStatus =
  | 'Pending'
  | 'Confirmed'
  | 'Processing'
  | 'Ready for Dispatch'
  | 'Shipped'
  | 'Out for Delivery'
  | 'Delivered'
  | 'Completed'
  | 'Cancellation Requested'
  | 'Cancelled'
  | 'Return Requested'
  | 'Returned'
  | 'Refund Pending'
  | 'Refunded';

export const CANONICAL_ORDER_STATUSES: CanonicalOrderStatus[] = [
  'Pending',
  'Confirmed',
  'Processing',
  'Ready for Dispatch',
  'Shipped',
  'Out for Delivery',
  'Delivered',
  'Completed',
  'Cancellation Requested',
  'Cancelled',
  'Return Requested',
  'Returned',
  'Refund Pending',
  'Refunded',
];

const LEGACY_TO_CANONICAL_STATUS: Record<string, CanonicalOrderStatus> = {
  NEW: 'Pending',
  Pending: 'Pending',
  CONFIRMED: 'Confirmed',
  Confirmed: 'Confirmed',
  PREPARING: 'Processing',
  Processing: 'Processing',
  READY: 'Ready for Dispatch',
  'Ready for Dispatch': 'Ready for Dispatch',
  DISPATCHED: 'Shipped',
  Shipped: 'Shipped',
  OUT_FOR_DELIVERY: 'Out for Delivery',
  'Out for Delivery': 'Out for Delivery',
  DELIVERED: 'Delivered',
  Delivered: 'Delivered',
  Completed: 'Completed',
  'Cancellation Requested': 'Cancellation Requested',
  CANCELLED: 'Cancelled',
  Cancelled: 'Cancelled',
  RETURN_REQUESTED: 'Return Requested',
  'Return Requested': 'Return Requested',
  RETURNED: 'Returned',
  Returned: 'Returned',
  'Refund Pending': 'Refund Pending',
  REFUNDED: 'Refunded',
  Refunded: 'Refunded',
};

export function normalizeOrderStatus(status: string | undefined | null): CanonicalOrderStatus {
  const clean = String(status || '').trim();
  return LEGACY_TO_CANONICAL_STATUS[clean] || 'Pending';
}

export function isOrderPendingStatus(status: string | undefined | null): boolean {
  return normalizeOrderStatus(status) === 'Pending';
}

export function isOrderDeliveredStatus(status: string | undefined | null): boolean {
  const norm = normalizeOrderStatus(status);
  return norm === 'Delivered' || norm === 'Completed';
}

export function isOrderCancelledStatus(status: string | undefined | null): boolean {
  return normalizeOrderStatus(status) === 'Cancelled';
}

export function isOrderDeliveryOrLaterStatus(status: string | undefined | null): boolean {
  const norm = normalizeOrderStatus(status);
  return (
    norm === 'Delivered' ||
    norm === 'Completed' ||
    norm === 'Return Requested' ||
    norm === 'Returned' ||
    norm === 'Refund Pending' ||
    norm === 'Refunded'
  );
}

export const ALLOWED_ORDER_TRANSITIONS: Record<CanonicalOrderStatus, CanonicalOrderStatus[]> = {
  Pending: ['Confirmed', 'Processing', 'Cancellation Requested', 'Cancelled'],
  Confirmed: ['Processing', 'Ready for Dispatch', 'Shipped', 'Out for Delivery', 'Cancellation Requested', 'Cancelled'],
  Processing: ['Ready for Dispatch', 'Shipped', 'Out for Delivery', 'Cancellation Requested', 'Cancelled'],
  'Ready for Dispatch': ['Shipped', 'Out for Delivery', 'Delivered', 'Cancellation Requested', 'Cancelled'],
  Shipped: ['Out for Delivery', 'Delivered', 'Cancellation Requested', 'Cancelled'],
  'Out for Delivery': ['Delivered', 'Cancellation Requested', 'Cancelled'],
  Delivered: ['Completed', 'Return Requested', 'Returned', 'Refund Pending', 'Refunded'],
  Completed: ['Return Requested', 'Returned', 'Refund Pending', 'Refunded'],
  'Cancellation Requested': ['Cancelled', 'Confirmed', 'Processing', 'Ready for Dispatch', 'Shipped'],
  Cancelled: [],
  'Return Requested': ['Returned', 'Refund Pending', 'Refunded', 'Delivered'],
  Returned: ['Refund Pending', 'Refunded'],
  'Refund Pending': ['Refunded'],
  Refunded: [],
};

export function canTransitionOrderStatus(
  fromStatus: string,
  toStatus: string,
  isSuperAdmin = false
): { allowed: boolean; reason?: string } {
  const fromNorm = normalizeOrderStatus(fromStatus);
  const toNorm = normalizeOrderStatus(toStatus);
  if (fromNorm === toNorm) return { allowed: true };
  if (isSuperAdmin && fromNorm !== 'Cancelled') return { allowed: true };
  const allowedTargets = ALLOWED_ORDER_TRANSITIONS[fromNorm] || [];
  if (!allowedTargets.includes(toNorm)) {
    return {
      allowed: false,
      reason: `Cannot move order from "${fromNorm}" directly to "${toNorm}".`,
    };
  }
  return { allowed: true };
}

export function normalizeOrderPaymentMethod(method?: string | null): OrderPaymentMethod {
  const clean = String(method || '').trim().toLowerCase();
  if (clean === 'cod' || clean === 'cash on delivery') return 'COD';
  return OFFICIAL_EASYPAISA_METHOD;
}

export const DEFAULT_RETURN_POLICY: ShopReturnPolicy = {
  returnsAllowed: true,
  exchangesAllowed: true,
  returnDays: 7,
  exchangeDays: 7,
  conditionRequirements: 'Unworn, unwashed clothing with original tags and invoice intact.',
  refundMethod: 'easypaisa',
  returnDeliveryPaidBy: 'shop_if_defective',
  excludeCustomRequests: true,
  excludeSaleItems: false,
  summaryText: '7-day return & exchange on unused items with tags.',
};

export const DEFAULT_MARKETPLACE_SETTINGS: PlatformMarketplaceSettings = {
  id: 'marketplace',
  commissionRate: 0.02,
  commissionRateLocked: true,
  commissionAccountTitle: OFFICIAL_EASYPAISA_ACCOUNT_NAME,
  commissionEasypaisaNumber: OFFICIAL_EASYPAISA_NUMBER,
  easypaisaNumber: OFFICIAL_EASYPAISA_NUMBER,
  easypaisaAccountName: OFFICIAL_EASYPAISA_ACCOUNT_NAME,
  referralRewardEnabled: true,
  referralRewardPkr: 500,
  sellerOnboardingOpen: true,
  autoApproveVerifiedShops: false,
  updatedAtUtc: '',
};

export const DEFAULT_CONTACT_SETTINGS: PlatformContactSettings = {
  id: 'contact',
  brandName: 'MUZAMMIL COLLECTION',
  adminDisplayName: 'Hassan Ayoub',
  ownerDisplayName: 'Malik Hassan Ayub',
  officialPhone: OFFICIAL_EASYPAISA_NUMBER,
  supportPhone: OFFICIAL_EASYPAISA_NUMBER,
  supportWhatsapp: '923028808901',
  officialSupportEmail: '',
  supportEmail: '',
  officeHours: '10:00 AM – 10:00 PM PKT (Mon – Sun)',
  supportHours: '10:00 AM – 10:00 PM PKT (Mon – Sun)',
  officeAddress: 'Main Garment Market, Pakistan',
  officialNotice: 'All customer & seller escalations, Easypaisa confirmations, and Delivery OTP disputes are handled by Official Admin Support.',
  supportNoteEn: 'For marketplace orders, seller verification, Easypaisa payments, or dispute support, contact our official Platform Admin Desk.',
  supportNoteUr: 'مارکیٹ پلیس آرڈرز، شاپ تصدیق، ایزی پیسہ ادائیگی یا کسی بھی مدد کے لیے ہمارے آفیشل ایڈمن ڈیسک سے رابطہ کریں۔',
  easypaisaNumber: OFFICIAL_EASYPAISA_NUMBER,
  easypaisaAccountName: OFFICIAL_EASYPAISA_ACCOUNT_NAME,
  updatedAtUtc: '',
};

export const DEFAULT_USER_NOTIFICATION_PREFERENCES: Omit<UserNotificationPreferences, 'uid' | 'updatedAtUtc'> = {
  id: 'notifications',
  orderUpdates: true,
  paymentAlerts: true,
  cancellationsAndReturns: true,
  deliveryOtpAlerts: true,
  lowStockAlerts: true,
  securityAlerts: true,
  browserPushEnabled: true,
};

/**
 * Fixed 2% App Owner Commission strictly on discounted clothing total (EXCLUDING delivery charges).
 * Example: Rs 500 -> Rs 10, Rs 1,000 -> Rs 20, Rs 5,000 -> Rs 100, Rs 8,000 -> Rs 160, Rs 10,000 -> Rs 200, Rs 50,000 -> Rs 1,000.
 */
export function calculateCommission2Percent(discountedClothingSubtotal: number): number {
  const clean = Math.max(0, Number(discountedClothingSubtotal) || 0);
  return Number((clean * APP_COMMISSION_RATE).toFixed(2));
}

export function calculateProportionalCommissionReversal(
  entry: Pick<CommissionEntry, 'grossCommissionPkr' | 'discountedClothingSubtotal' | 'refundedClothingSubtotal'>,
  additionalRefundClothingPkr: number
): {
  newRefundedClothingSubtotal: number;
  refundCommissionAdjustmentPkr: number;
  netCommissionPayablePkr: number;
  nextStatus: CommissionEntry['status'];
} {
  const baseClothing = Math.max(0, entry.discountedClothingSubtotal);
  const newRefunded = Math.min(
    baseClothing,
    Math.max(0, (entry.refundedClothingSubtotal || 0) + Math.max(0, additionalRefundClothingPkr))
  );
  const adj = calculateCommission2Percent(newRefunded);
  const net = Math.max(0, Number((entry.grossCommissionPkr - adj).toFixed(2)));
  return {
    newRefundedClothingSubtotal: Number(newRefunded.toFixed(2)),
    refundCommissionAdjustmentPkr: Math.min(entry.grossCommissionPkr, adj),
    netCommissionPayablePkr: net,
    nextStatus: net <= 0 ? 'refunded_reversed' : 'unpaid',
  };
}

export interface OfferEvaluationResult {
  discountAmount: number;
  freeDelivery: boolean;
  appliedOfferTitle?: string;
  appliedOfferId?: string;
  couponCodeApplied?: string;
  reason?: string;
}

/**
 * Evaluates active, non-expired, usage-valid offers for a single shop's cart items.
 * Never applies expired, inactive, or usage-exhausted offers.
 */
export function evaluateShopOffersForItems(
  items: CartItem[],
  offers: MarketplaceOffer[],
  nowMs = Date.now(),
  enteredCouponCode?: string
): OfferEvaluationResult {
  const subtotal = items.reduce((s, it) => s + it.discountedUnitPrice * it.quantity, 0);
  const totalQty = items.reduce((s, it) => s + it.quantity, 0);
  const cleanCoupon = (enteredCouponCode || '').trim().toUpperCase();

  if (subtotal <= 0 || items.length === 0) {
    return { discountAmount: 0, freeDelivery: false };
  }

  const validOffers = offers.filter((o) => {
    if (!o.active) return false;
    const startMs = o.startsAtUtc ? Date.parse(o.startsAtUtc) : 0;
    const endMs = o.endsAtUtc ? Date.parse(o.endsAtUtc) : Infinity;
    if (Number.isFinite(startMs) && startMs > nowMs) return false;
    if (Number.isFinite(endMs) && endMs < nowMs) return false;
    if (o.usageLimit && o.usageLimit > 0 && o.usageCount >= o.usageLimit) return false;
    if (o.minPurchaseAmount && subtotal < o.minPurchaseAmount) return false;
    if (o.offerType === 'coupon') {
      return Boolean(cleanCoupon && o.couponCode && o.couponCode.trim().toUpperCase() === cleanCoupon);
    }
    return true;
  });

  if (validOffers.length === 0) {
    return {
      discountAmount: 0,
      freeDelivery: false,
      ...(cleanCoupon ? { reason: 'Coupon code is invalid, expired, or minimum order not met.' } : {}),
    };
  }

  let bestDiscount = 0;
  let bestOffer: MarketplaceOffer | null = null;
  let freeDelivery = false;

  // Expand unit prices ascending for accurate BOGO calculations (cheapest item free)
  const unitPricesAsc = items
    .flatMap((it) => Array.from({ length: it.quantity }, () => it.discountedUnitPrice))
    .sort((a, b) => a - b);

  for (const offer of validOffers) {
    if (offer.offerType === 'free_delivery') {
      freeDelivery = true;
      if (!bestOffer) bestOffer = offer;
      continue;
    }

    let candidateDiscount = 0;
    if (offer.offerType === 'b1g1' || offer.offerType === 'b2g1' || offer.offerType === 'b3g1') {
      const buy = offer.offerType === 'b1g1' ? 1 : offer.offerType === 'b2g1' ? 2 : 3;
      const get = Math.max(1, offer.getQty || 1);
      const groupSize = buy + get;
      const freeCount = Math.floor(totalQty / groupSize) * get;
      for (let i = 0; i < Math.min(freeCount, unitPricesAsc.length); i++) {
        candidateDiscount += unitPricesAsc[i];
      }
    } else if (
      (offer.offerType === 'percentage' ||
        offer.offerType === 'seasonal' ||
        offer.offerType === 'limited_time' ||
        offer.offerType === 'coupon') &&
      offer.discountPct &&
      offer.discountPct > 0
    ) {
      candidateDiscount = (subtotal * Math.min(90, offer.discountPct)) / 100;
    } else if (
      (offer.offerType === 'fixed' ||
        offer.offerType === 'bundle' ||
        offer.offerType === 'min_purchase' ||
        offer.offerType === 'coupon') &&
      offer.discountFixed &&
      offer.discountFixed > 0
    ) {
      candidateDiscount = Math.min(subtotal, offer.discountFixed);
    }

    if (candidateDiscount > bestDiscount) {
      bestDiscount = candidateDiscount;
      bestOffer = offer;
    }
  }

  return {
    discountAmount: Number(Math.min(subtotal, bestDiscount).toFixed(2)),
    freeDelivery,
    appliedOfferTitle: bestOffer?.title,
    appliedOfferId: bestOffer?.id,
    couponCodeApplied: bestOffer?.offerType === 'coupon' ? bestOffer.couponCode : undefined,
  };
}

export function evaluateReturnEligibility(
  order: Pick<MarketplaceOrder, 'status' | 'deliveredAtUtc' | 'customRequestId'>,
  policy: ShopReturnPolicy,
  requestType: 'return' | 'exchange',
  nowMs = Date.now()
): { eligible: boolean; reason?: string; deadlineUtc?: string; daysRemaining?: number } {
  if (!isOrderDeliveredStatus(order.status)) {
    return { eligible: false, reason: 'Returns or exchanges can only be requested after the order is delivered.' };
  }
  if (requestType === 'return' && !policy.returnsAllowed) {
    return { eligible: false, reason: 'This shop does not accept returns under its published return policy.' };
  }
  if (requestType === 'exchange' && !policy.exchangesAllowed) {
    return { eligible: false, reason: 'This shop does not accept exchanges under its published policy.' };
  }
  if (order.customRequestId && policy.excludeCustomRequests) {
    return { eligible: false, reason: 'Custom stitched / made-to-order items are excluded from standard returns.' };
  }

  const deliveredMs = order.deliveredAtUtc ? Date.parse(order.deliveredAtUtc) : nowMs;
  const windowDays = requestType === 'return' ? policy.returnDays : policy.exchangeDays;
  const deadlineMs = deliveredMs + windowDays * 24 * 60 * 60 * 1000;
  const deadlineUtc = new Date(deadlineMs).toISOString();

  if (nowMs > deadlineMs) {
    return {
      eligible: false,
      deadlineUtc,
      daysRemaining: 0,
      reason: `The ${windowDays}-day ${requestType} window expired on ${deadlineUtc.slice(0, 10)}.`,
    };
  }

  const daysRemaining = Math.max(1, Math.ceil((deadlineMs - nowMs) / (24 * 60 * 60 * 1000)));
  return { eligible: true, deadlineUtc, daysRemaining };
}

export function generateRandomOrderNumber(): string {
  const year = new Date().getUTCFullYear();
  const rnd = Math.floor(100000 + Math.random() * 899999);
  return `MC-${year}-${rnd}`;
}

export function buildCustomerPublicShopUrl(shopCodeOrId: string, refCode?: string): string {
  if (typeof window === 'undefined') return '';
  const url = new URL(window.location.origin);
  url.searchParams.set('shop', shopCodeOrId);
  if (refCode) url.searchParams.set('ref', refCode);
  return url.toString();
}

export function buildSellerSignupUrl(referralCode?: string): string {
  if (typeof window === 'undefined') return '';
  const url = new URL(window.location.origin);
  url.searchParams.set('seller', 'apply');
  if (referralCode) url.searchParams.set('ref', referralCode);
  return url.toString();
}

// ── Customer Registration & Saved Profile ──

export async function signUpCustomerAccount(input: {
  name: string;
  email: string;
  phone: string;
  password: string;
  city?: string;
}): Promise<{ uid: string; email: string }> {
  const cleanName = input.name.trim();
  const cleanEmail = input.email.trim().toLowerCase();
  const cleanPhone = input.phone.trim();
  if (cleanName.length < 2) throw new Error('Please enter your full name.');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
    throw new Error('Please enter a valid email address.');
  }
  if (cleanPhone.replace(/\D/g, '').length < 10) {
    throw new Error('Please enter a valid mobile number.');
  }
  if (input.password.length < 6) {
    throw new Error('Password must be at least 6 characters.');
  }

  const cred = await createUserWithEmailAndPassword(auth, cleanEmail, input.password);
  const fbUser = cred.user;
  await updateProfile(fbUser, { displayName: cleanName }).catch(() => {});

  const nowUtc = getUtcIsoNow();
  await setDoc(doc(db, 'users', fbUser.uid), {
    uid: fbUser.uid,
    name: cleanName,
    email: cleanEmail,
    contactEmail: cleanEmail,
    authEmail: cleanEmail,
    phone: cleanPhone,
    role: 'customer',
    accountType: 'CUSTOMER',
    approvalStatus: 'APPROVED',
    shopId: 'CUSTOMER_PORTAL',
    shopCode: 'CUSTOMER',
    shopName: 'MUZAMMIL COLLECTION MARKETPLACE',
    status: 'active',
    createdAtUtc: nowUtc,
    lastLoginAtUtc: nowUtc,
    lastActiveAtUtc: nowUtc,
  });

  const profile: CustomerProfile = {
    uid: fbUser.uid,
    name: cleanName,
    email: cleanEmail,
    phone: cleanPhone,
    city: (input.city || '').trim(),
    addresses: [],
    savedProductIds: [],
    createdAtUtc: nowUtc,
    updatedAtUtc: nowUtc,
  };
  await setDoc(doc(db, 'customer_profiles', fbUser.uid), profile, { merge: true });

  return { uid: fbUser.uid, email: cleanEmail };
}

export async function fetchCustomerProfile(uid: string): Promise<CustomerProfile | null> {
  if (!uid) return null;
  const snap = await getDoc(doc(db, 'customer_profiles', uid)).catch(() => null);
  return snap?.exists() ? (snap.data() as CustomerProfile) : null;
}

export async function upsertCustomerProfile(profile: CustomerProfile): Promise<void> {
  try {
    await setDoc(
      doc(db, 'customer_profiles', profile.uid),
      { ...profile, updatedAtUtc: getUtcIsoNow() },
      { merge: true }
    );
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `customer_profiles/${profile.uid}`);
  }
}

// ── Public Marketplace Shops & Seller Marketplace Configuration ──

export async function fetchPlatformMarketplaceSettings(): Promise<PlatformMarketplaceSettings> {
  try {
    const snap = await getDoc(doc(db, 'platform_settings', 'marketplace'));
    if (!snap.exists()) return DEFAULT_MARKETPLACE_SETTINGS;
    const raw = snap.data() as Partial<PlatformMarketplaceSettings>;
    return {
      ...DEFAULT_MARKETPLACE_SETTINGS,
      ...raw,
      commissionAccountTitle: OFFICIAL_EASYPAISA_ACCOUNT_NAME,
      commissionEasypaisaNumber: OFFICIAL_EASYPAISA_NUMBER,
      easypaisaNumber: OFFICIAL_EASYPAISA_NUMBER,
      easypaisaAccountName: OFFICIAL_EASYPAISA_ACCOUNT_NAME,
      commissionRate: 0.02,
      commissionRateLocked: true,
    };
  } catch {
    return DEFAULT_MARKETPLACE_SETTINGS;
  }
}

export async function savePlatformMarketplaceSettings(
  superAdmin: User,
  settings: Partial<PlatformMarketplaceSettings>
): Promise<PlatformMarketplaceSettings> {
  const nowUtc = getUtcIsoNow();
  const payload: PlatformMarketplaceSettings = {
    ...DEFAULT_MARKETPLACE_SETTINGS,
    ...settings,
    id: 'marketplace',
    commissionRate: 0.02,
    commissionRateLocked: true,
    commissionAccountTitle: OFFICIAL_EASYPAISA_ACCOUNT_NAME,
    commissionEasypaisaNumber: OFFICIAL_EASYPAISA_NUMBER,
    easypaisaNumber: OFFICIAL_EASYPAISA_NUMBER,
    easypaisaAccountName: OFFICIAL_EASYPAISA_ACCOUNT_NAME,
    updatedAtUtc: nowUtc,
    updatedByUid: superAdmin.id,
  };
  await setDoc(doc(db, 'platform_settings', 'marketplace'), payload, { merge: true });
  return payload;
}

export async function fetchPlatformContactSettings(): Promise<PlatformContactSettings> {
  try {
    const snap = await getDoc(doc(db, 'platform_settings', 'contact'));
    if (!snap.exists()) return DEFAULT_CONTACT_SETTINGS;
    const raw = snap.data() as Partial<PlatformContactSettings>;
    const resolvedPhone = String(raw.supportPhone || raw.officialPhone || OFFICIAL_EASYPAISA_NUMBER).trim();
    const resolvedHours = String(raw.supportHours || raw.officeHours || DEFAULT_CONTACT_SETTINGS.officeHours).trim();
    const resolvedEmail = String(raw.supportEmail || raw.officialSupportEmail || '').trim();
    return {
      ...DEFAULT_CONTACT_SETTINGS,
      ...raw,
      id: 'contact',
      officialPhone: resolvedPhone,
      supportPhone: resolvedPhone,
      supportWhatsapp: String(raw.supportWhatsapp || DEFAULT_CONTACT_SETTINGS.supportWhatsapp).trim(),
      officialSupportEmail: resolvedEmail,
      supportEmail: resolvedEmail,
      officeHours: resolvedHours,
      supportHours: resolvedHours,
      officialNotice: String(raw.officialNotice || raw.supportNoteEn || DEFAULT_CONTACT_SETTINGS.officialNotice || '').trim(),
      supportNoteEn: String(raw.supportNoteEn || raw.officialNotice || DEFAULT_CONTACT_SETTINGS.supportNoteEn).trim(),
      easypaisaNumber: OFFICIAL_EASYPAISA_NUMBER,
      easypaisaAccountName: OFFICIAL_EASYPAISA_ACCOUNT_NAME,
    };
  } catch {
    return DEFAULT_CONTACT_SETTINGS;
  }
}

export async function savePlatformContactSettings(
  primarySuperAdmin: User,
  updates: Partial<PlatformContactSettings>
): Promise<PlatformContactSettings> {
  const nowUtc = getUtcIsoNow();
  const resolvedPhone = String(updates.supportPhone || updates.officialPhone || OFFICIAL_EASYPAISA_NUMBER).trim();
  const resolvedHours = String(updates.supportHours || updates.officeHours || DEFAULT_CONTACT_SETTINGS.officeHours).trim();
  const resolvedEmail = String(updates.supportEmail || updates.officialSupportEmail || '').trim();
  const resolvedNotice = String(updates.officialNotice || updates.supportNoteEn || DEFAULT_CONTACT_SETTINGS.officialNotice || '').trim();
  const payload: PlatformContactSettings = {
    ...DEFAULT_CONTACT_SETTINGS,
    ...updates,
    id: 'contact',
    officialPhone: resolvedPhone,
    supportPhone: resolvedPhone,
    officialSupportEmail: resolvedEmail,
    supportEmail: resolvedEmail,
    officeHours: resolvedHours,
    supportHours: resolvedHours,
    officialNotice: resolvedNotice,
    supportNoteEn: resolvedNotice,
    easypaisaNumber: OFFICIAL_EASYPAISA_NUMBER,
    easypaisaAccountName: OFFICIAL_EASYPAISA_ACCOUNT_NAME,
    updatedAtUtc: nowUtc,
    updatedByUid: primarySuperAdmin.id,
  };
  await setDoc(doc(db, 'platform_settings', 'contact'), payload, { merge: true });
  return payload;
}

export async function fetchApprovedMarketplaceShops(): Promise<MarketplaceShopProfile[]> {
  try {
    const q = query(
      collection(db, 'marketplace_shops'),
      where('marketplaceVisible', '==', true),
      where('approvalStatus', '==', 'approved'),
      where('status', '==', 'active'),
      limit(120)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as MarketplaceShopProfile);
  } catch {
    return [];
  }
}

export async function fetchAllMarketplaceShopsForAdmin(): Promise<MarketplaceShopProfile[]> {
  try {
    const snap = await getDocs(query(collection(db, 'marketplace_shops'), limit(200)));
    return snap.docs.map((d) => d.data() as MarketplaceShopProfile);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'marketplace_shops');
  }
}

export async function fetchShopMarketplaceProfile(shopId: string): Promise<MarketplaceShopProfile | null> {
  if (!shopId) return null;
  const snap = await getDoc(doc(db, 'marketplace_shops', shopId)).catch(() => null);
  return snap?.exists() ? (snap.data() as MarketplaceShopProfile) : null;
}

export async function saveShopMarketplaceProfile(
  shop: ShopDocument,
  user: User,
  updates: Partial<MarketplaceShopProfile>
): Promise<MarketplaceShopProfile> {
  const existing = await fetchShopMarketplaceProfile(shop.shopId);
  const nowUtc = getUtcIsoNow();
  const isAlreadyApproved = existing?.approvalStatus === 'approved' || Boolean(shop.marketplaceApproved);

  const profile: MarketplaceShopProfile = {
    shopId: shop.shopId,
    shopCode: shop.shopCode || shop.inviteCode,
    name: (updates.name || shop.name).trim(),
    ownerUid: shop.ownerUid,
    ownerName: updates.ownerName || shop.ownerName || user.name,
    phone: updates.phone || shop.phone || '',
    whatsappNumber: updates.whatsappNumber || shop.ownerWhatsApp || shop.phone || '',
    city: updates.city ?? shop.city ?? '',
    province: updates.province ?? shop.province ?? '',
    address: updates.address ?? shop.address ?? '',
    description: updates.description ?? shop.description ?? '',
    openingHours: updates.openingHours ?? shop.openingHours ?? '10:00 AM – 10:00 PM (Mon–Sun)',
    ...(updates.shopCategory || existing?.shopCategory
      ? { shopCategory: (updates.shopCategory || existing?.shopCategory || 'clothing').trim() }
      : {}),
    logoUrl: updates.logoUrl || shop.logoUrl || '/logo-192.webp',
    bannerUrl: updates.bannerUrl ?? shop.bannerUrl ?? '',
    shopPhotos: updates.shopPhotos ?? existing?.shopPhotos ?? shop.shopPhotos ?? [],
    approvalStatus: existing?.approvalStatus || (shop.marketplaceApproved ? 'approved' : 'pending_approval'),
    marketplaceVisible: isAlreadyApproved ? updates.marketplaceVisible !== false : false,
    status: shop.status || 'active',
    ...(existing?.approvedAtUtc ? { approvedAtUtc: existing.approvedAtUtc } : {}),
    ...(existing?.approvedByUid ? { approvedByUid: existing.approvedByUid } : {}),
    deliveryConfig: updates.deliveryConfig || existing?.deliveryConfig || shop.deliveryConfig || {
      deliveryEnabled: true,
      pickupEnabled: true,
      deliveryChargePkr: 250,
      freeDeliveryAbovePkr: 5000,
      estimatedDeliveryDays: '2–4 Working Days',
      deliveryCities: [],
      pickupAddress: shop.address || '',
    },
    paymentConfig: {
      codEnabled: Boolean(updates.paymentConfig?.codEnabled ?? existing?.paymentConfig?.codEnabled ?? true),
      easypaisaEnabled: true,
      accountTitle: OFFICIAL_EASYPAISA_ACCOUNT_NAME,
      easypaisaNumber: OFFICIAL_EASYPAISA_NUMBER,
    },
    returnPolicy: updates.returnPolicy || existing?.returnPolicy || shop.returnPolicy || DEFAULT_RETURN_POLICY,
    ratingAvg: existing?.ratingAvg ?? 0,
    reviewCount: existing?.reviewCount ?? 0,
    referralCode: existing?.referralCode || shop.referralCode || `REF-${shop.shopCode || shop.shopId.slice(-6).toUpperCase()}`,
    ...(shop.referredByCode ? { referredByCode: shop.referredByCode } : {}),
    ...(shop.referredByShopId ? { referredByShopId: shop.referredByShopId } : {}),
    createdAtUtc: existing?.createdAtUtc || shop.createdAtUtc || nowUtc,
    updatedAtUtc: nowUtc,
  };

  try {
    await setDoc(doc(db, 'marketplace_shops', shop.shopId), profile, { merge: true });
    // Mirror non-approval settings onto shops/{shopId} cleanly
    await updateDoc(doc(db, 'shops', shop.shopId), {
      city: profile.city,
      province: profile.province,
      address: profile.address,
      description: profile.description,
      openingHours: profile.openingHours,
      logoUrl: profile.logoUrl,
      bannerUrl: profile.bannerUrl || '',
      shopPhotos: profile.shopPhotos,
      deliveryConfig: profile.deliveryConfig,
      paymentConfig: profile.paymentConfig,
      returnPolicy: profile.returnPolicy,
      referralCode: profile.referralCode,
      updatedAtUtc: nowUtc,
    }).catch(() => {});
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `marketplace_shops/${shop.shopId}`);
  }
  return profile;
}

export async function superAdminSetMarketplaceApproval(
  superAdmin: User,
  shop: ShopDocument | MarketplaceShopProfile,
  approvalStatus: 'approved' | 'pending_approval' | 'suspended',
  reason?: string
): Promise<void> {
  const nowUtc = getUtcIsoNow();
  const visible = approvalStatus === 'approved' && shop.status === 'active';
  const existing = await fetchShopMarketplaceProfile(shop.shopId);

  if (!existing) {
    const fallbackShopDoc: ShopDocument = {
      shopId: shop.shopId,
      shopCode: shop.shopCode,
      name: shop.name,
      ownerUid: shop.ownerUid,
      ownerName: shop.ownerName,
      ownerEmail: 'ownerEmail' in shop ? shop.ownerEmail : '',
      inviteCode: 'inviteCode' in shop ? shop.inviteCode : shop.shopCode,
      status: shop.status,
      currency: 'PKR',
      timezone: 'Asia/Karachi',
      phone: shop.phone,
      address: shop.address,
      city: shop.city,
      logoUrl: shop.logoUrl || '/logo-192.webp',
      invoiceHeader: shop.name,
      invoiceFooter: 'Thank you for shopping with us!',
      defaultInvoiceLayout: '80mm',
      defaultLanguage: 'en',
      allowEmployeeBillDiscount: true,
      maxGlobalDiscountPct: 25,
      createdAtUtc: shop.createdAtUtc,
      updatedAtUtc: nowUtc,
      ...('deliveryConfig' in shop ? { deliveryConfig: shop.deliveryConfig } : {}),
      ...('paymentConfig' in shop ? { paymentConfig: shop.paymentConfig } : {}),
      ...('returnPolicy' in shop ? { returnPolicy: shop.returnPolicy } : {}),
    };
    await saveShopMarketplaceProfile(fallbackShopDoc, superAdmin, {});
  }

  await updateDoc(doc(db, 'marketplace_shops', shop.shopId), {
    approvalStatus,
    marketplaceVisible: visible,
    status: approvalStatus === 'suspended' ? 'suspended' : shop.status,
    ...(approvalStatus === 'approved'
      ? { approvedAtUtc: nowUtc, approvedByUid: superAdmin.id, suspensionReason: '' }
      : {}),
    ...(reason ? { suspensionReason: reason } : {}),
    updatedAtUtc: nowUtc,
  });

  await updateDoc(doc(db, 'shops', shop.shopId), {
    marketplaceApproved: approvalStatus === 'approved',
    marketplaceApprovalStatus: approvalStatus,
    marketplaceVisible: visible,
    updatedAtUtc: nowUtc,
  });

  // Update all existing marketplace_products shopVisible flag
  const prodSnap = await getDocs(
    query(collection(db, 'marketplace_products'), where('shopId', '==', shop.shopId), limit(300))
  ).catch(() => null);
  if (prodSnap) {
    await Promise.all(
      prodSnap.docs.map((d) =>
        updateDoc(d.ref, { shopVisible: visible, updatedAtUtc: nowUtc }).catch(() => {})
      )
    );
  }
}

// ── Public Marketplace Product Sync (Never Exposes Purchase Cost!) ──

export async function syncProductToMarketplace(
  shop: ShopDocument | null,
  product: Product,
  shopProfile?: MarketplaceShopProfile | null
): Promise<void> {
  const shopId = product.shopId || shop?.shopId || '';
  if (!shopId) return;
  const profile = shopProfile || (await fetchShopMarketplaceProfile(shopId));
  const shopVisible = Boolean(
    profile
      ? profile.approvalStatus === 'approved' && profile.marketplaceVisible && profile.status === 'active'
      : shop?.marketplaceApproved && shop?.marketplaceVisible && shop?.status === 'active'
  );
  const marketplaceListed = product.marketplace_listed !== false;
  const nowUtc = getUtcIsoNow();

  const coverUrl =
    product.photos?.find((p) => p.isCover && p.isPublic)?.url ||
    product.photos?.find((p) => p.isPublic)?.url ||
    product.image_url ||
    '';

  const pubRecord: MarketplaceProductRecord = {
    id: product.id,
    shopId,
    shopCode: profile?.shopCode || shop?.shopCode || '',
    shopName: profile?.name || shop?.name || product.shop_name || 'Clothing Store',
    shopCity: profile?.city || shop?.city || '',
    name: product.name,
    urduName: product.urdu_name || '',
    category: product.category,
    subcategory: product.subcategory || '',
    subSubcategory: product.sub_subcategory || '',
    brandName: product.brand_name || '',
    material: product.material || '',
    fabric: product.material || '',
    quality: product.quality || '',
    productCode: product.product_code || '',
    sku: product.product_code || '',
    barcode: product.barcode || '',
    color: product.color || '',
    colorShade: product.color_shade || '',
    secondaryColors: product.secondary_colors || [],
    colorPattern: product.color_pattern || '',
    size: product.size || '',
    design: product.design || '',
    season: (product.season || 'All Season') as MarketplaceProductRecord['season'],
    ...(product.gender_audience ? { genderAudience: product.gender_audience } : {}),
    unit: product.unit || 'Piece',
    description: product.description || '',
    quantity: Math.max(0, Math.round(Number(product.quantity || 0))),
    reservedQuantity: Math.max(0, Math.round(Number(product.reserved_quantity || 0))),
    minStockLevel: Math.max(0, Math.round(Number(product.min_stock_level || 5))),
    regularSellingPrice: Number(product.regular_selling_price || 0),
    wholesalePrice: Number(product.wholesale_price || 0),
    discountType: product.discount_type || 'none',
    discountAmount: Number(product.discount_amount || 0),
    discountedSellingPrice: Number(product.discounted_selling_price || product.final_selling_price || 0),
    finalSellingPrice: Number(product.final_selling_price || 0),
    imageUrl: coverUrl,
    photos: (product.photos || []).filter((p) => p.isPublic !== false),
    videos: (product.videos || []).filter((v) => v.isPublic !== false),
    variants: product.variants || [],
    marketplaceListed,
    marketplaceVisible: marketplaceListed,
    shopVisible,
    createdAtUtc: product.created_at || nowUtc,
    updatedAtUtc: nowUtc,
  };

  await setDoc(doc(db, 'marketplace_products', product.id), pubRecord, { merge: true }).catch(() => {});
}

export async function removeProductFromMarketplace(productId: string): Promise<void> {
  if (!productId) return;
  await deleteDoc(doc(db, 'marketplace_products', productId)).catch(() => {});
}

export async function fetchPublicMarketplaceProducts(shopIdFilter?: string): Promise<MarketplaceProductRecord[]> {
  try {
    const constraints = shopIdFilter
      ? [
          where('shopId', '==', shopIdFilter),
          where('marketplaceVisible', '==', true),
          where('shopVisible', '==', true),
          limit(200),
        ]
      : [
          where('marketplaceVisible', '==', true),
          where('shopVisible', '==', true),
          limit(250),
        ];
    const snap = await getDocs(query(collection(db, 'marketplace_products'), ...constraints));
    return snap.docs.map((d) => d.data() as MarketplaceProductRecord);
  } catch {
    return [];
  }
}

// ── Offers & Promotions ──

export async function fetchMarketplaceOffers(shopId?: string): Promise<MarketplaceOffer[]> {
  try {
    const q = shopId
      ? query(collection(db, 'marketplace_offers'), where('shopId', '==', shopId), limit(100))
      : query(collection(db, 'marketplace_offers'), where('active', '==', true), limit(150));
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as MarketplaceOffer);
  } catch {
    return [];
  }
}

export async function saveMarketplaceOffer(
  shopId: string,
  shopName: string,
  offer: Omit<MarketplaceOffer, 'id' | 'shopId' | 'shopName' | 'usageCount' | 'createdAtUtc' | 'updatedAtUtc'> & { id?: string }
): Promise<MarketplaceOffer> {
  const nowUtc = getUtcIsoNow();
  const id = offer.id || `off_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const payload: MarketplaceOffer = {
    ...offer,
    id,
    shopId,
    shopName,
    usageCount: 0,
    createdAtUtc: nowUtc,
    updatedAtUtc: nowUtc,
  };
  await setDoc(doc(db, 'marketplace_offers', id), payload, { merge: true });
  return payload;
}

export async function toggleMarketplaceOfferActive(offerId: string, active: boolean): Promise<void> {
  await updateDoc(doc(db, 'marketplace_offers', offerId), {
    active,
    updatedAtUtc: getUtcIsoNow(),
  });
}

// ── Multi-Shop Cart Splitting & Checkout ──

export interface ShopCheckoutSelection {
  shopId: string;
  fulfillmentType: 'delivery' | 'pickup';
  paymentMethod: OrderPaymentMethod;
  couponCode?: string;
  paymentTransactionId?: string;
  paymentSenderNumber?: string;
  paymentProofUrl?: string;
  deliveryNotes?: string;
}

export async function placeMultiShopOrders(input: {
  customer: Pick<User, 'id' | 'name' | 'email' | 'phone'>;
  cartItems: CartItem[];
  shopsMap: Map<string, MarketplaceShopProfile>;
  offersByShop: Map<string, MarketplaceOffer[]>;
  perShopSelection: Record<string, ShopCheckoutSelection>;
  deliveryAddress: NonNullable<MarketplaceOrder['deliveryAddress']>;
  clientRequestId: string;
}): Promise<MarketplaceOrder[]> {
  if (!input.cartItems.length) {
    throw new Error('Your shopping cart is empty.');
  }

  const groups = new Map<string, CartItem[]>();
  for (const item of input.cartItems) {
    const arr = groups.get(item.shopId) || [];
    arr.push(item);
    groups.set(item.shopId, arr);
  }

  const createdOrders: MarketplaceOrder[] = [];
  const nowUtc = getUtcIsoNow();
  const parentCheckoutId = `chk_${input.clientRequestId}`.replace(/[^a-zA-Z0-9_-]/g, '');

  for (const [shopId, items] of groups.entries()) {
    const shopProfile = input.shopsMap.get(shopId);
    const sel = input.perShopSelection[shopId] || {
      shopId,
      fulfillmentType: 'delivery',
      paymentMethod: OFFICIAL_EASYPAISA_METHOD as OrderPaymentMethod,
    };

    const requestedMethod = normalizeOrderPaymentMethod(sel.paymentMethod);
    const codAllowed = shopProfile?.paymentConfig?.codEnabled !== false;
    const cleanPaymentMethod: OrderPaymentMethod =
      requestedMethod === 'COD' && codAllowed ? 'COD' : OFFICIAL_EASYPAISA_METHOD;

    const deterministicOrderId = `ord_${input.clientRequestId}_${shopId.slice(-8)}`.replace(/[^a-zA-Z0-9_]/g, '');
    const orderNumber = generateRandomOrderNumber();
    const shopOffers = input.offersByShop.get(shopId) || [];

    const orderItems: MarketplaceOrderItem[] = items.map((it) => {
      const sub = Number((it.discountedUnitPrice * it.quantity).toFixed(2));
      return {
        productId: it.productId,
        variantId: it.variantId,
        productName: it.name,
        imageUrl: it.imageUrl || '',
        color: it.color || '',
        size: it.size || '',
        design: it.design || '',
        unit: it.unit || 'Piece',
        quantity: it.quantity,
        unitPrice: it.unitPrice,
        discountedUnitPrice: it.discountedUnitPrice,
        lineSubtotal: Number((it.unitPrice * it.quantity).toFixed(2)),
        lineDiscount: Number(((it.unitPrice - it.discountedUnitPrice) * it.quantity).toFixed(2)),
        lineFinalTotal: sub,
      };
    });

    const clothingSubtotalBeforeOffer = Number(
      orderItems.reduce((s, it) => s + it.lineFinalTotal, 0).toFixed(2)
    );
    const offerEval = evaluateShopOffersForItems(items, shopOffers, Date.now(), sel.couponCode);
    const offerDiscountAmount = offerEval.discountAmount;
    const discountedClothingTotal = Math.max(0, Number((clothingSubtotalBeforeOffer - offerDiscountAmount).toFixed(2)));

    let deliveryChargePkr = 0;
    if (sel.fulfillmentType === 'delivery' && !offerEval.freeDelivery && shopProfile?.deliveryConfig) {
      const threshold = Number(shopProfile.deliveryConfig.freeDeliveryAbovePkr || 0);
      if (threshold <= 0 || discountedClothingTotal < threshold) {
        deliveryChargePkr = Math.max(0, Number(shopProfile.deliveryConfig.deliveryChargePkr || 0));
      }
    }

    const grandTotalPayable = Number((discountedClothingTotal + deliveryChargePkr).toFixed(2));
    const commissionAmountPkr = calculateCommission2Percent(discountedClothingTotal);

    const hasProofNow =
      cleanPaymentMethod !== 'COD' && Boolean(sel.paymentProofUrl || sel.paymentTransactionId?.trim());
    const paymentVerificationStatus: MarketplaceOrder['paymentVerificationStatus'] =
      cleanPaymentMethod === 'COD'
        ? 'not_required'
        : hasProofNow
          ? 'pending_verification'
          : 'awaiting_proof';
    const paymentStatus: OrderPaymentStatus =
      cleanPaymentMethod === 'COD'
        ? 'Unpaid'
        : hasProofNow
          ? 'Payment Submitted'
          : 'Payment Pending';

    const orderDoc: MarketplaceOrder = {
      id: deterministicOrderId,
      orderNumber,
      parentCheckoutId,
      clientRequestId: input.clientRequestId,
      shopId,
      shopCode: shopProfile?.shopCode || items[0].shopCode || '',
      shopName: shopProfile?.name || items[0].shopName || 'Shop',
      shopPhone: shopProfile?.phone || '',
      customerUid: input.customer.id,
      customerName: input.deliveryAddress.recipientName || input.customer.name,
      customerPhone: input.deliveryAddress.phone || input.customer.phone || '',
      customerEmail: input.customer.email || '',
      fulfillmentType: sel.fulfillmentType,
      ...(sel.fulfillmentType === 'delivery'
        ? {
            deliveryAddress: {
              ...input.deliveryAddress,
              ...(sel.deliveryNotes ? { deliveryNotes: sel.deliveryNotes } : {}),
            },
          }
        : {}),
      items: orderItems,
      clothingSubtotalBeforeOffer,
      offerDiscountAmount,
      ...(offerEval.couponCodeApplied ? { couponCodeApplied: offerEval.couponCodeApplied } : {}),
      ...(offerEval.appliedOfferTitle ? { appliedOfferTitle: offerEval.appliedOfferTitle } : {}),
      discountedClothingTotal,
      deliveryChargePkr,
      grandTotalPayable,
      commissionRate: 0.02,
      commissionAmountPkr,
      commissionRecorded: false,
      paymentMethod: cleanPaymentMethod,
      paymentStatus,
      paymentVerificationStatus,
      ...(sel.paymentTransactionId ? { paymentTransactionId: sel.paymentTransactionId.trim() } : {}),
      ...(sel.paymentSenderNumber ? { paymentSenderNumber: sel.paymentSenderNumber.trim() } : {}),
      ...(sel.paymentProofUrl ? { paymentProofUrl: sel.paymentProofUrl } : {}),
      ...(hasProofNow ? { paymentProofSubmittedAtUtc: nowUtc } : {}),
      status: 'Pending',
      orderLocked: false,
      stockDeducted: true,
      deliveryOtpStatus: 'none',
      amendmentCount: 0,
      timeline: [
        {
          status: 'Pending',
          note: `Order placed (${sel.fulfillmentType === 'pickup' ? 'Store Pickup' : 'Home Delivery'}, ${cleanPaymentMethod}). Stock reserved.`,
          actorUid: input.customer.id,
          actorName: input.customer.name,
          actorRole: 'customer',
          atUtc: nowUtc,
        },
      ],
      createdAtUtc: nowUtc,
      updatedAtUtc: nowUtc,
    };

    try {
      await runTransaction(db, async (tx) => {
        const orderRef = doc(db, 'marketplace_orders', deterministicOrderId);
        const existingOrd = await tx.get(orderRef);
        if (existingOrd.exists()) {
          return;
        }

        // Enforce single-use per-customer coupon redemption when a coupon code is applied
        let redemptionRef: ReturnType<typeof doc> | null = null;
        if (offerEval.appliedOfferId && offerEval.couponCodeApplied) {
          redemptionRef = doc(db, 'coupon_redemptions', `${offerEval.appliedOfferId}_${input.customer.id}`);
          const redSnap = await tx.get(redemptionRef);
          if (redSnap.exists()) {
            throw new Error(`Coupon "${offerEval.couponCodeApplied}" has already been redeemed on your account.`);
          }
        }

        const prodSnaps = await Promise.all(
          items.map((it) => tx.get(doc(db, 'marketplace_products', it.productId)))
        );

        for (let i = 0; i < items.length; i++) {
          const snap = prodSnaps[i];
          const item = items[i];
          if (!snap.exists()) {
            throw new Error(`Product "${item.name}" is no longer listed.`);
          }
          const avail = Number(snap.data().quantity || 0);
          if (avail < item.quantity) {
            throw new Error(`Only ${avail} remaining for "${item.name}" (requested ${item.quantity}).`);
          }
        }

        for (let i = 0; i < items.length; i++) {
          const snap = prodSnaps[i];
          const item = items[i];
          const avail = Number(snap?.data()?.quantity || 0);
          const reserved = Number(snap?.data()?.reservedQuantity || 0);
          tx.update(doc(db, 'marketplace_products', item.productId), {
            quantity: Math.max(0, avail - item.quantity),
            reservedQuantity: reserved + item.quantity,
            updatedAtUtc: nowUtc,
          });
        }

        if (offerEval.appliedOfferId) {
          const offRef = doc(db, 'marketplace_offers', offerEval.appliedOfferId);
          const offSnap = await tx.get(offRef);
          if (offSnap.exists()) {
            const cnt = Number(offSnap.data().usageCount || 0);
            tx.update(offRef, { usageCount: cnt + 1, updatedAtUtc: nowUtc });
          }
          if (redemptionRef && offerEval.couponCodeApplied) {
            tx.set(redemptionRef, {
              id: `${offerEval.appliedOfferId}_${input.customer.id}`,
              offerId: offerEval.appliedOfferId,
              couponCode: offerEval.couponCodeApplied,
              shopId,
              customerUid: input.customer.id,
              orderId: deterministicOrderId,
              redeemedAtUtc: nowUtc,
            });
          }
        }

        tx.set(orderRef, orderDoc);
      });
      createdOrders.push(orderDoc);

      // Dispatch non-blocking notifications to shop owner & super admin
      if (shopProfile?.ownerUid) {
        await dispatchMarketplaceNotification({
          targetUid: shopProfile.ownerUid,
          type: 'order_placed',
          shopId,
          shopName: orderDoc.shopName,
          shopCode: orderDoc.shopCode,
          orderId: orderDoc.id,
          orderNumber: orderDoc.orderNumber,
          actorUid: input.customer.id,
          titleEn: `New Order ${orderDoc.orderNumber}`,
          titleUr: `نیا آرڈر موصول — ${orderDoc.orderNumber}`,
          messageEn: `${orderDoc.customerName} placed a ${orderDoc.paymentMethod} order for Rs. ${orderDoc.grandTotalPayable.toLocaleString()}.`,
          messageUr: `${orderDoc.customerName} نے ${orderDoc.paymentMethod} کے ذریعے ${orderDoc.grandTotalPayable.toLocaleString()} روپے کا نیا آرڈر دیا ہے۔`,
          alsoNotifySuperAdmin: true,
          superAdminType: 'order_placed',
        }).catch(() => {});
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `marketplace_orders/${deterministicOrderId}`);
    }
  }

  return createdOrders;
}

// ── Order Pipeline, Order Lock Snapshot, Stock Sync & Idempotent 2% Commission Recording ──

export async function submitOrderPaymentProof(
  order: MarketplaceOrder,
  customer: User,
  input: { transactionId: string; senderNumber: string; proofUrl: string }
): Promise<void> {
  const nowUtc = getUtcIsoNow();
  const nextTimeline = [
    ...(order.timeline || []),
    {
      status: order.status,
      note: `Payment proof uploaded (Ref: ${input.transactionId}). Pending shop verification.`,
      actorUid: customer.id,
      actorName: customer.name,
      actorRole: 'customer',
      atUtc: nowUtc,
    },
  ];
  await updateDoc(doc(db, 'marketplace_orders', order.id), {
    paymentTransactionId: input.transactionId.trim(),
    paymentSenderNumber: input.senderNumber.trim(),
    paymentProofUrl: input.proofUrl,
    paymentProofSubmittedAtUtc: nowUtc,
    paymentVerificationStatus: 'pending_verification',
    paymentStatus: 'Payment Submitted' satisfies OrderPaymentStatus,
    timeline: nextTimeline,
    updatedAtUtc: nowUtc,
  });
}

export async function verifyOrderPaymentProof(
  order: MarketplaceOrder,
  actor: User,
  decision: 'verified' | 'rejected',
  rejectionReason?: string
): Promise<void> {
  const nowUtc = getUtcIsoNow();
  const nextTimeline = [
    ...(order.timeline || []),
    {
      status: order.status,
      note:
        decision === 'verified'
          ? `Payment verified (${order.paymentMethod}, Ref: ${order.paymentTransactionId || 'N/A'})`
          : `Payment proof rejected: ${rejectionReason || 'Invalid proof'}`,
      actorUid: actor.id,
      actorName: actor.name,
      actorRole: actor.role,
      atUtc: nowUtc,
    },
  ];
  await updateDoc(doc(db, 'marketplace_orders', order.id), {
    paymentVerificationStatus: decision,
    paymentStatus: (decision === 'verified' ? 'Verified' : 'Failed') satisfies OrderPaymentStatus,
    paymentVerifiedAtUtc: nowUtc,
    paymentVerifiedByUid: actor.id,
    ...(decision === 'rejected'
      ? { paymentRejectionReason: rejectionReason || 'Invalid payment proof' }
      : { paymentRejectionReason: '' }),
    timeline: nextTimeline,
    updatedAtUtc: nowUtc,
  });

  await dispatchMarketplaceNotification({
    targetUid: order.customerUid,
    type: 'payment_status',
    shopId: order.shopId,
    shopName: order.shopName,
    orderId: order.id,
    orderNumber: order.orderNumber,
    actorUid: actor.id,
    titleEn: decision === 'verified' ? `Payment Verified — ${order.orderNumber}` : `Payment Proof Rejected — ${order.orderNumber}`,
    titleUr: decision === 'verified' ? `ادائیگی کی تصدیق ہو گئی — ${order.orderNumber}` : `ادائیگی کا ثبوت مسترد — ${order.orderNumber}`,
    messageEn:
      decision === 'verified'
        ? `Your Easypaisa payment for order ${order.orderNumber} was verified by ${order.shopName}.`
        : `Payment verification failed for order ${order.orderNumber}: ${rejectionReason || 'Please re-upload a clear Easypaisa receipt.'}`,
    messageUr:
      decision === 'verified'
        ? `آپ کے آرڈر ${order.orderNumber} کی ایزی پیسہ ادائیگی کی تصدیق کر دی گئی ہے۔`
        : `آرڈر ${order.orderNumber} کی ادائیگی کی تصدیق نہ ہو سکی: ${rejectionReason || 'براہِ کرم واضح رسید دوبارہ اپ لوڈ کریں۔'}`,
  }).catch(() => {});
}

export function buildOrderConfirmationSnapshot(
  liveOrder: MarketplaceOrder,
  actor: User,
  nowUtc: string,
  pktStr: string
): OrderConfirmationSnapshot {
  return {
    snapshotId: `snap_${liveOrder.id}_${Date.now().toString(36)}`,
    orderId: liveOrder.id,
    orderNumber: liveOrder.orderNumber,
    shopId: liveOrder.shopId,
    shopCode: liveOrder.shopCode,
    shopName: liveOrder.shopName,
    customerUid: liveOrder.customerUid,
    customerName: liveOrder.customerName,
    customerPhone: liveOrder.customerPhone,
    ...(liveOrder.deliveryAddress ? { deliveryAddress: liveOrder.deliveryAddress } : {}),
    paymentMethod: liveOrder.paymentMethod,
    clothingSubtotalBeforeOffer: liveOrder.clothingSubtotalBeforeOffer,
    offerDiscountAmount: liveOrder.offerDiscountAmount,
    discountedClothingTotal: liveOrder.discountedClothingTotal,
    deliveryFeePkr: liveOrder.deliveryChargePkr,
    totalPayablePkr: liveOrder.grandTotalPayable,
    commissionRate: 0.02,
    commissionAmountPkr: calculateCommission2Percent(liveOrder.discountedClothingTotal),
    acceptedAtUtc: nowUtc,
    acceptedAtPkt: pktStr,
    acceptedByUid: actor.id,
    acceptedByName: actor.name,
    items: liveOrder.items.map((it) => ({
      productId: it.productId,
      variantId: it.variantId,
      productName: it.productName,
      description: it.description || '',
      imageUrl: it.imageUrl || '',
      color: it.color || '',
      size: it.size || '',
      quantity: it.quantity,
      regularUnitPrice: it.unitPrice,
      confirmedUnitPrice: it.discountedUnitPrice,
      discountApplied: Number(((it.unitPrice - it.discountedUnitPrice) * it.quantity).toFixed(2)),
      lineFinalTotal: it.lineFinalTotal,
    })),
  };
}

/**
 * Accepts & Permanently Locks an order with an immutable confirmationSnapshot.
 * Prevents accepting already-cancelled or already-locked orders, deducts shop POS inventory cleanly once,
 * and moves marketplace reservation to confirmed sale.
 */
export async function acceptAndLockMarketplaceOrder(
  order: MarketplaceOrder,
  actor: User,
  note?: string
): Promise<OrderConfirmationSnapshot> {
  const nowUtc = getUtcIsoNow();
  const pkt = formatUtcToKarachi(nowUtc);

  const snapshot = await runTransaction(db, async (tx) => {
    const orderRef = doc(db, 'marketplace_orders', order.id);
    const liveSnap = await tx.get(orderRef);
    if (!liveSnap.exists()) throw new Error('Order not found.');
    const liveOrder = liveSnap.data() as MarketplaceOrder;

    const norm = normalizeOrderStatus(liveOrder.status);
    if (norm === 'Cancelled') {
      throw new Error('Cannot accept a cancelled order.');
    }
    if (liveOrder.orderLocked && liveOrder.confirmationSnapshot) {
      return liveOrder.confirmationSnapshot;
    }

    const builtSnapshot = buildOrderConfirmationSnapshot(liveOrder, actor, nowUtc, pkt.pktDisplay);

    for (const item of liveOrder.items) {
      if (!item.productId || item.productId.startsWith('custom_')) continue;
      const mRef = doc(db, 'marketplace_products', item.productId);
      const mSnap = await tx.get(mRef);
      if (mSnap.exists()) {
        const curReserved = Number(mSnap.data().reservedQuantity || 0);
        tx.update(mRef, {
          reservedQuantity: Math.max(0, curReserved - item.quantity),
          updatedAtUtc: nowUtc,
        });
      }

      const sRef = doc(db, 'shops', liveOrder.shopId, 'products', item.productId);
      const sSnap = await tx.get(sRef);
      if (sSnap.exists()) {
        const prevQty = Number(sSnap.data().quantity || 0);
        const newQty = Math.max(0, prevQty - item.quantity);
        tx.update(sRef, { quantity: newQty, updatedAtUtc: nowUtc });
        const mvId = `mv_conf_${liveOrder.id}_${item.productId.slice(-8)}`;
        tx.set(doc(db, 'shops', liveOrder.shopId, 'stock_movements', mvId), {
          id: mvId,
          shopId: liveOrder.shopId,
          productId: item.productId,
          productName: item.productName,
          movementType: 'MARKETPLACE_CONFIRM_SALE',
          quantityDelta: -item.quantity,
          previousQty: prevQty,
          newQty,
          referenceId: liveOrder.orderNumber,
          notes: `Confirmed & locked online order ${liveOrder.orderNumber}`,
          actorUid: actor.id,
          actorName: actor.name,
          createdAtUtc: nowUtc,
        });
      }
    }

    const nextTimeline = [
      ...(liveOrder.timeline || []),
      {
        status: 'Confirmed' as const,
        note: note || `Order accepted & permanently locked by ${actor.name} (${pkt.pktDisplay}).`,
        actorUid: actor.id,
        actorName: actor.name,
        actorRole: actor.role,
        atUtc: nowUtc,
      },
    ];

    tx.update(orderRef, {
      status: 'Confirmed',
      orderLocked: true,
      acceptedAtUtc: nowUtc,
      acceptedAtPkt: pkt.pktDisplay,
      acceptedByUid: actor.id,
      acceptedByName: actor.name,
      confirmationSnapshot: builtSnapshot,
      timeline: nextTimeline,
      updatedAtUtc: nowUtc,
    });

    return builtSnapshot;
  });

  await dispatchMarketplaceNotification({
    targetUid: order.customerUid,
    type: 'order_confirmed',
    shopId: order.shopId,
    shopName: order.shopName,
    orderId: order.id,
    orderNumber: order.orderNumber,
    actorUid: actor.id,
    titleEn: `Order Accepted & Locked — ${order.orderNumber}`,
    titleUr: `آرڈر منظور اور لاک ہو گیا — ${order.orderNumber}`,
    messageEn: `${order.shopName} accepted your order (${order.orderNumber}) for Rs. ${order.grandTotalPayable.toLocaleString()}. Price & items are locked.`,
    messageUr: `${order.shopName} نے آپ کا آرڈر ${order.orderNumber} (رقم ${order.grandTotalPayable.toLocaleString()} روپے) منظور کر کے محفوظ کر لیا ہے۔`,
  }).catch(() => {});

  return snapshot;
}

export async function rejectMarketplaceOrder(
  order: MarketplaceOrder,
  actor: User,
  reason: string
): Promise<void> {
  const cleanReason = reason.trim();
  if (cleanReason.length < 3) {
    throw new Error('A clear rejection reason is required.');
  }
  await updateMarketplaceOrderStatus(order, actor, 'Cancelled', {
    rejectionReason: cleanReason,
    note: `Order rejected by ${actor.name}: ${cleanReason}`,
  });
}

export async function updateMarketplaceOrderStatus(
  order: MarketplaceOrder,
  actor: User,
  nextStatus: MarketplaceOrderStatus,
  options?: {
    note?: string;
    courierName?: string;
    deliveryPersonId?: string;
    driverName?: string;
    driverPhone?: string;
    trackingNumber?: string;
    expectedDeliveryDate?: string;
    rejectionReason?: string;
    shopReturnDays?: number;
    bypassOtpCheck?: boolean;
  }
): Promise<void> {
  const normNext = normalizeOrderStatus(nextStatus);
  const check = canTransitionOrderStatus(order.status, normNext, actor.role === 'super_admin');
  if (!check.allowed) {
    throw new Error(check.reason || 'Invalid order status transition.');
  }

  // If moving into Confirmed and not yet locked, delegate to acceptAndLockMarketplaceOrder for snapshot integrity!
  if (normNext === 'Confirmed' && !order.orderLocked && actor.role !== 'customer') {
    await acceptAndLockMarketplaceOrder(order, actor, options?.note);
    return;
  }

  // Enforce Delivery OTP gate if an active/locked/expired Delivery OTP challenge is required
  if (
    (normNext === 'Delivered' || normNext === 'Completed') &&
    !options?.bypassOtpCheck &&
    order.deliveryOtpStatus &&
    order.deliveryOtpStatus !== 'none' &&
    order.deliveryOtpStatus !== 'verified' &&
    order.deliveryOtpStatus !== 'overridden'
  ) {
    throw new Error('Delivery OTP verification (or Primary Admin override) is required before marking this order Delivered.');
  }

  const nowUtc = getUtcIsoNow();
  const pkt = formatUtcToKarachi(nowUtc);
  const commissionId = `comm_${order.id}`;

  await runTransaction(db, async (tx) => {
    const orderRef = doc(db, 'marketplace_orders', order.id);
    const liveSnap = await tx.get(orderRef);
    if (!liveSnap.exists()) throw new Error('Order not found.');
    const liveOrder = liveSnap.data() as MarketplaceOrder;

    const liveNorm = normalizeOrderStatus(liveOrder.status);
    const alreadyRecordedCommission = Boolean(liveOrder.commissionRecorded);
    const shouldRecordCommission =
      (normNext === 'Delivered' || normNext === 'Completed') && !alreadyRecordedCommission;
    const isCancellingFromActive =
      normNext === 'Cancelled' &&
      liveNorm !== 'Cancelled' &&
      !isOrderDeliveryOrLaterStatus(liveNorm) &&
      Boolean(liveOrder.stockDeducted);

    const commRef = doc(db, 'platform_commissions', commissionId);
    let commExists = false;
    if (shouldRecordCommission) {
      const commSnap = await tx.get(commRef);
      commExists = commSnap.exists();
    }

    if (isCancellingFromActive) {
      for (const item of liveOrder.items) {
        if (!item.productId || item.productId.startsWith('custom_')) continue;
        const mRef = doc(db, 'marketplace_products', item.productId);
        const mSnap = await tx.get(mRef);
        if (mSnap.exists()) {
          const curQty = Number(mSnap.data().quantity || 0);
          const curReserved = Number(mSnap.data().reservedQuantity || 0);
          const wasConfirmed = Boolean(liveOrder.orderLocked);
          tx.update(mRef, {
            quantity: curQty + item.quantity,
            reservedQuantity: wasConfirmed ? curReserved : Math.max(0, curReserved - item.quantity),
            updatedAtUtc: nowUtc,
          });
        }

        // Only restore shop POS stock if the order was already accepted & deducted from shop stock
        if (liveOrder.orderLocked && actor.role !== 'customer') {
          const sRef = doc(db, 'shops', liveOrder.shopId, 'products', item.productId);
          const sSnap = await tx.get(sRef);
          if (sSnap.exists()) {
            const curSQty = Number(sSnap.data().quantity || 0);
            const newSQty = curSQty + item.quantity;
            tx.update(sRef, { quantity: newSQty, updatedAtUtc: nowUtc });
            const mvId = `mv_rel_${liveOrder.id}_${item.productId.slice(-8)}`;
            tx.set(doc(db, 'shops', liveOrder.shopId, 'stock_movements', mvId), {
              id: mvId,
              shopId: liveOrder.shopId,
              productId: item.productId,
              productName: item.productName,
              movementType: 'MARKETPLACE_RELEASE',
              quantityDelta: item.quantity,
              previousQty: curSQty,
              newQty: newSQty,
              referenceId: liveOrder.orderNumber,
              notes: `Stock released due to cancellation of ${liveOrder.orderNumber}`,
              actorUid: actor.id,
              actorName: actor.name,
              createdAtUtc: nowUtc,
            });
          }
        }
      }
    }

    const returnDays = options?.shopReturnDays || 7;
    const deliveredFields =
      normNext === 'Delivered' || normNext === 'Completed'
        ? {
            deliveredAtUtc: liveOrder.deliveredAtUtc || nowUtc,
            returnEligibleUntilUtc:
              liveOrder.returnEligibleUntilUtc ||
              new Date(Date.now() + returnDays * 24 * 60 * 60 * 1000).toISOString(),
            ...(liveOrder.paymentMethod === 'COD' ? { paymentStatus: 'Verified' as OrderPaymentStatus } : {}),
          }
        : {};

    const cancelPaymentFields =
      normNext === 'Cancelled' && liveOrder.paymentStatus === 'Verified'
        ? { paymentStatus: 'Refund Pending' as OrderPaymentStatus }
        : {};

    const nextTimeline = [
      ...(liveOrder.timeline || []),
      {
        status: normNext,
        note: options?.note || `Order moved to ${normNext}`,
        actorUid: actor.id,
        actorName: actor.name,
        actorRole: actor.role,
        atUtc: nowUtc,
      },
    ];

    const exactCommissionPkr = calculateCommission2Percent(liveOrder.discountedClothingTotal);

    tx.update(orderRef, {
      status: normNext,
      ...(options?.courierName !== undefined ? { courierName: options.courierName } : {}),
      ...(options?.deliveryPersonId !== undefined ? { deliveryPersonId: options.deliveryPersonId } : {}),
      ...(options?.driverName !== undefined ? { driverName: options.driverName } : {}),
      ...(options?.driverPhone !== undefined ? { driverPhone: options.driverPhone } : {}),
      ...(options?.trackingNumber !== undefined ? { trackingNumber: options.trackingNumber } : {}),
      ...(options?.expectedDeliveryDate !== undefined ? { expectedDeliveryDate: options.expectedDeliveryDate } : {}),
      ...(options?.rejectionReason ? { rejectionOrCancelReason: options.rejectionReason } : {}),
      ...(isCancellingFromActive ? { stockDeducted: false } : {}),
      ...(shouldRecordCommission ? { commissionRecorded: true, commissionId, commissionAmountPkr: exactCommissionPkr } : {}),
      ...deliveredFields,
      ...cancelPaymentFields,
      timeline: nextTimeline,
      updatedAtUtc: nowUtc,
    });

    if (shouldRecordCommission && !commExists) {
      const commissionEntry: CommissionEntry = {
        id: commissionId,
        orderId: liveOrder.id,
        orderNumber: liveOrder.orderNumber,
        shopId: liveOrder.shopId,
        shopCode: liveOrder.shopCode,
        shopName: liveOrder.shopName,
        orderDateUtc: liveOrder.createdAtUtc,
        deliveredAtUtc: nowUtc,
        discountedClothingSubtotal: liveOrder.discountedClothingTotal,
        deliveryChargeExcluded: liveOrder.deliveryChargePkr,
        commissionRate: 0.02,
        grossCommissionPkr: exactCommissionPkr,
        refundedClothingSubtotal: 0,
        refundCommissionAdjustmentPkr: 0,
        netCommissionPayablePkr: exactCommissionPkr,
        status: 'unpaid',
        createdAtUtc: nowUtc,
        updatedAtUtc: nowUtc,
      };
      tx.set(commRef, commissionEntry);

      const posSaleId = `mpsale_${liveOrder.id}`;
      tx.set(doc(db, 'shops', liveOrder.shopId, 'sales', posSaleId), {
        id: posSaleId,
        shopId: liveOrder.shopId,
        invoiceNumber: liveOrder.orderNumber,
        txId: liveOrder.orderNumber,
        customerName: liveOrder.customerName,
        customerPhone: liveOrder.customerPhone,
        customerAddress: liveOrder.deliveryAddress?.streetAddress || '',
        customerCity: liveOrder.deliveryAddress?.city || '',
        originalSubtotal: liveOrder.clothingSubtotalBeforeOffer,
        totalDiscount: liveOrder.offerDiscountAmount,
        deliveryCharges: liveOrder.deliveryChargePkr,
        finalPayable: liveOrder.grandTotalPayable,
        amountReceived: liveOrder.grandTotalPayable,
        remainingBalance: 0,
        paymentMethod: liveOrder.paymentMethod,
        paymentStatus: 'paid',
        totalCogs: 0,
        grossProfit: liveOrder.discountedClothingTotal,
        employeeUid: actor.id,
        employeeName: actor.name,
        txDate: pkt.isoDate,
        txTime: pkt.timeStr,
        txDayName: pkt.dayName,
        createdAtUtc: nowUtc,
        notes: `Online Marketplace Order ${liveOrder.orderNumber}`,
        items: liveOrder.items.map((it) => ({
          productId: it.productId,
          productName: it.productName,
          color: it.color || '',
          size: it.size || '',
          quantity: it.quantity,
          unitPrice: it.unitPrice,
          discountPerUnit: Number(((it.unitPrice - it.discountedUnitPrice) || 0).toFixed(2)),
          finalPrice: it.lineFinalTotal,
          costPrice: 0,
        })),
      });
    }
  });

  if (actor.role !== 'customer') {
    await dispatchMarketplaceNotification({
      targetUid: order.customerUid,
      type: normNext === 'Cancelled' ? 'order_cancelled' : 'order_status_updated',
      shopId: order.shopId,
      shopName: order.shopName,
      orderId: order.id,
      orderNumber: order.orderNumber,
      actorUid: actor.id,
      titleEn: `Order ${order.orderNumber} — ${normNext}`,
      titleUr: `آرڈر ${order.orderNumber} — ${normNext}`,
      messageEn: options?.note || `Your order ${order.orderNumber} status is now ${normNext}.`,
      messageUr: `آپ کے آرڈر ${order.orderNumber} کی موجودہ صورتحال: ${normNext}`,
      alsoNotifySuperAdmin: normNext === 'Cancelled',
      superAdminType: 'order_cancelled',
    }).catch(() => {});
  }
}

// ── Order Amendment Approval Workflow ──

export async function requestOrderAmendment(
  order: MarketplaceOrder,
  actor: User,
  input: {
    amendmentType: OrderAmendmentRequest['amendmentType'];
    reason: string;
    proposedItems: MarketplaceOrderItem[];
    proposedDeliveryChargePkr: number;
  }
): Promise<OrderAmendmentRequest> {
  if (isOrderCancelledStatus(order.status) || isOrderDeliveryOrLaterStatus(order.status)) {
    throw new Error('Cannot propose amendments on delivered or cancelled orders.');
  }
  const cleanReason = input.reason.trim();
  if (cleanReason.length < 4) {
    throw new Error('Please provide a clear reason for this order amendment.');
  }
  const discountedClothingTotal = Number(
    input.proposedItems.reduce((s, it) => s + Number(it.lineFinalTotal || 0), 0).toFixed(2)
  );
  const deliveryChargePkr = Math.max(0, Number(input.proposedDeliveryChargePkr || 0));
  const grandTotalPayable = Number((discountedClothingTotal + deliveryChargePkr).toFixed(2));
  const nowUtc = getUtcIsoNow();
  const id = `amend_${order.id}_${Date.now().toString(36)}`;

  const reqDoc: OrderAmendmentRequest = {
    id,
    orderId: order.id,
    orderNumber: order.orderNumber,
    shopId: order.shopId,
    shopName: order.shopName,
    customerUid: order.customerUid,
    customerName: order.customerName,
    amendmentType: input.amendmentType,
    reason: cleanReason,
    originalSummary: {
      discountedClothingTotal: order.discountedClothingTotal,
      deliveryChargePkr: order.deliveryChargePkr,
      grandTotalPayable: order.grandTotalPayable,
      items: order.items,
    },
    proposedSummary: {
      discountedClothingTotal,
      deliveryChargePkr,
      grandTotalPayable,
      items: input.proposedItems,
    },
    status: 'pending_customer',
    requestedByUid: actor.id,
    requestedByName: actor.name,
    requestedAtUtc: nowUtc,
  };

  await setDoc(doc(db, 'order_amendments', id), reqDoc);

  await dispatchMarketplaceNotification({
    targetUid: order.customerUid,
    type: 'order_amendment',
    shopId: order.shopId,
    shopName: order.shopName,
    orderId: order.id,
    orderNumber: order.orderNumber,
    actorUid: actor.id,
    titleEn: `Order Amendment Request — ${order.orderNumber}`,
    titleUr: `آرڈر میں تبدیلی کی درخواست — ${order.orderNumber}`,
    messageEn: `${order.shopName} proposed an amendment (New Total: Rs. ${grandTotalPayable.toLocaleString()}). Your approval is required.`,
    messageUr: `${order.shopName} نے آرڈر ${order.orderNumber} میں تبدیلی کی تجویز دی ہے (نئی رقم: ${grandTotalPayable.toLocaleString()} روپے)۔ آپ کی منظوری ضروری ہے۔`,
    alsoNotifySuperAdmin: true,
    superAdminType: 'order_amendment',
  }).catch(() => {});

  return reqDoc;
}

export async function respondToOrderAmendment(
  amendment: OrderAmendmentRequest,
  customer: User,
  decision: 'approved' | 'rejected',
  note?: string
): Promise<void> {
  const nowUtc = getUtcIsoNow();
  await runTransaction(db, async (tx) => {
    const amendRef = doc(db, 'order_amendments', amendment.id);
    const orderRef = doc(db, 'marketplace_orders', amendment.orderId);
    const [aSnap, oSnap] = await Promise.all([tx.get(amendRef), tx.get(orderRef)]);
    if (!aSnap.exists() || !oSnap.exists()) throw new Error('Amendment or order record missing.');
    const liveAmend = aSnap.data() as OrderAmendmentRequest;
    if (liveAmend.status !== 'pending_customer') {
      throw new Error('This amendment request has already been answered.');
    }
    const liveOrder = oSnap.data() as MarketplaceOrder;

    tx.update(amendRef, {
      status: decision,
      respondedByUid: customer.id,
      respondedByName: customer.name,
      respondedAtUtc: nowUtc,
      ...(note ? { customerResponseNote: note.trim() } : {}),
    });

    if (decision === 'approved') {
      const nextClothing = liveAmend.proposedSummary.discountedClothingTotal;
      const nextDeliv = liveAmend.proposedSummary.deliveryChargePkr;
      const nextTotal = liveAmend.proposedSummary.grandTotalPayable;
      const nextComm = calculateCommission2Percent(nextClothing);

      tx.update(orderRef, {
        items: liveAmend.proposedSummary.items,
        discountedClothingTotal: nextClothing,
        deliveryChargePkr: nextDeliv,
        grandTotalPayable: nextTotal,
        commissionAmountPkr: nextComm,
        amendmentCount: Number(liveOrder.amendmentCount || 0) + 1,
        timeline: [
          ...(liveOrder.timeline || []),
          {
            status: liveOrder.status,
            note: `Customer approved order amendment (${liveAmend.amendmentType}): new total Rs. ${nextTotal.toLocaleString()}.`,
            actorUid: customer.id,
            actorName: customer.name,
            actorRole: 'customer',
            atUtc: nowUtc,
          },
        ],
        updatedAtUtc: nowUtc,
      });
    } else {
      tx.update(orderRef, {
        timeline: [
          ...(liveOrder.timeline || []),
          {
            status: liveOrder.status,
            note: `Customer declined order amendment request${note ? `: ${note}` : ''}. Original locked terms remain active.`,
            actorUid: customer.id,
            actorName: customer.name,
            actorRole: 'customer',
            atUtc: nowUtc,
          },
        ],
        updatedAtUtc: nowUtc,
      });
    }
  });
}

export function subscribeOrderAmendments(
  filter: { shopId?: string; customerUid?: string; allForAdmin?: boolean },
  onData: (rows: OrderAmendmentRequest[]) => void
): Unsubscribe {
  const q = filter.allForAdmin
    ? query(collection(db, 'order_amendments'), limit(150))
    : filter.shopId
      ? query(collection(db, 'order_amendments'), where('shopId', '==', filter.shopId), limit(100))
      : query(collection(db, 'order_amendments'), where('customerUid', '==', filter.customerUid || ''), limit(100));
  return onSnapshot(
    q,
    (snap) => {
      onData(
        snap.docs
          .map((d) => d.data() as OrderAmendmentRequest)
          .sort((a, b) => (b.requestedAtUtc || '').localeCompare(a.requestedAtUtc || ''))
      );
    },
    (err) => handleSnapshotError(err, OperationType.LIST, 'order_amendments')
  );
}

// ── Order Cancellation Requests ──

export async function requestOrderCancellation(
  order: MarketplaceOrder,
  actor: User,
  reason: string
): Promise<OrderCancellationRequest | 'DIRECT_CANCELLED'> {
  const cleanReason = reason.trim();
  if (cleanReason.length < 4) {
    throw new Error('Please state the reason for cancellation.');
  }
  const norm = normalizeOrderStatus(order.status);
  if (isOrderDeliveryOrLaterStatus(norm) || norm === 'Cancelled') {
    throw new Error('Delivered or already cancelled orders cannot be cancelled here.');
  }

  // If still Pending (not yet accepted & locked), customer can cancel immediately and release stock
  if (norm === 'Pending' && !order.orderLocked) {
    await updateMarketplaceOrderStatus(order, actor, 'Cancelled', {
      rejectionReason: cleanReason,
      note: `Cancelled by ${actor.name} before acceptance: ${cleanReason}`,
    });
    return 'DIRECT_CANCELLED';
  }

  const nowUtc = getUtcIsoNow();
  const id = `cancel_${order.id}_${Date.now().toString(36)}`;
  const reqDoc: OrderCancellationRequest = {
    id,
    orderId: order.id,
    orderNumber: order.orderNumber,
    shopId: order.shopId,
    shopName: order.shopName,
    customerUid: order.customerUid,
    customerName: order.customerName,
    requestedByRole: actor.role === 'super_admin' ? 'super_admin' : actor.role === 'owner' ? 'owner' : 'customer',
    requestedByUid: actor.id,
    requestedByName: actor.name,
    reason: cleanReason,
    previousOrderStatus: order.status,
    status: 'pending',
    refundRequired: order.paymentVerificationStatus === 'verified' || order.paymentStatus === 'Verified',
    createdAtUtc: nowUtc,
    updatedAtUtc: nowUtc,
  };

  await setDoc(doc(db, 'order_cancellations', id), reqDoc);
  await updateDoc(doc(db, 'marketplace_orders', order.id), {
    status: 'Cancellation Requested',
    timeline: [
      ...(order.timeline || []),
      {
        status: 'Cancellation Requested',
        note: `Cancellation requested by ${actor.name}: ${cleanReason}`,
        actorUid: actor.id,
        actorName: actor.name,
        actorRole: actor.role,
        atUtc: nowUtc,
      },
    ],
    updatedAtUtc: nowUtc,
  });

  await dispatchMarketplaceNotification({
    targetUid: order.customerUid === actor.id ? order.shopId : order.customerUid,
    type: 'order_cancelled',
    shopId: order.shopId,
    shopName: order.shopName,
    orderId: order.id,
    orderNumber: order.orderNumber,
    actorUid: actor.id,
    titleEn: `Cancellation Requested — ${order.orderNumber}`,
    titleUr: `آرڈر منسوخی کی درخواست — ${order.orderNumber}`,
    messageEn: `${actor.name} requested cancellation for ${order.orderNumber}: ${cleanReason}`,
    messageUr: `${actor.name} نے آرڈر ${order.orderNumber} منسوخ کرنے کی درخواست دی ہے: ${cleanReason}`,
    alsoNotifySuperAdmin: true,
    superAdminType: 'order_cancelled',
  }).catch(() => {});

  return reqDoc;
}

export async function reviewOrderCancellation(
  cancelReq: OrderCancellationRequest,
  order: MarketplaceOrder,
  actor: User,
  decision: 'approved' | 'rejected',
  reviewNote?: string
): Promise<void> {
  const nowUtc = getUtcIsoNow();
  await updateDoc(doc(db, 'order_cancellations', cancelReq.id), {
    status: decision,
    reviewedByUid: actor.id,
    reviewedByName: actor.name,
    reviewedAtUtc: nowUtc,
    ...(reviewNote ? { reviewNote: reviewNote.trim() } : {}),
    updatedAtUtc: nowUtc,
  });

  if (decision === 'approved') {
    await updateMarketplaceOrderStatus(order, actor, 'Cancelled', {
      rejectionReason: cancelReq.reason,
      note: `Cancellation approved by ${actor.name}. Reason: ${cancelReq.reason}`,
    });
  } else {
    const restoreStatus = normalizeOrderStatus(cancelReq.previousOrderStatus);
    await updateMarketplaceOrderStatus(order, actor, restoreStatus === 'Cancellation Requested' ? 'Confirmed' : restoreStatus, {
      note: `Cancellation request declined by ${actor.name}${reviewNote ? `: ${reviewNote}` : ''}. Order restored to ${restoreStatus}.`,
    });
  }
}

export function subscribeOrderCancellations(
  filter: { shopId?: string; customerUid?: string; allForAdmin?: boolean },
  onData: (rows: OrderCancellationRequest[]) => void
): Unsubscribe {
  const q = filter.allForAdmin
    ? query(collection(db, 'order_cancellations'), limit(150))
    : filter.shopId
      ? query(collection(db, 'order_cancellations'), where('shopId', '==', filter.shopId), limit(100))
      : query(collection(db, 'order_cancellations'), where('customerUid', '==', filter.customerUid || ''), limit(100));
  return onSnapshot(
    q,
    (snap) => {
      onData(
        snap.docs
          .map((d) => d.data() as OrderCancellationRequest)
          .sort((a, b) => (b.createdAtUtc || '').localeCompare(a.createdAtUtc || ''))
      );
    },
    (err) => handleSnapshotError(err, OperationType.LIST, 'order_cancellations')
  );
}

// ── Delivery OTP & Failed Delivery Telemetry ──

async function getIdTokenHeader(): Promise<Record<string, string>> {
  const token = auth.currentUser ? await auth.currentUser.getIdToken().catch(() => '') : '';
  return {
    'Content-Type': 'application/json',
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  };
}

export async function requestDeliveryOtp(
  order: MarketplaceOrder,
  actor: User,
  ttlMinutes = 60
): Promise<{ expiresAtUtc: string; maskedHint: string; customerOtp?: string }> {
  const headers = await getIdTokenHeader();
  const resp = await fetch('/api/orders/delivery-otp/generate', {
    method: 'POST',
    headers,
    body: JSON.stringify({
      orderId: order.id,
      shopId: order.shopId,
      customerUid: order.customerUid,
      ttlMinutes,
    }),
  });
  const json = (await resp.json()) as {
    ok?: boolean;
    error?: string;
    expiresAtUtc?: string;
    maskedHint?: string;
    customerOtp?: string;
  };
  if (!resp.ok || !json.ok) {
    throw new Error(json.error || 'Could not generate Delivery OTP.');
  }

  const nowUtc = getUtcIsoNow();
  await updateDoc(doc(db, 'marketplace_orders', order.id), {
    deliveryOtpStatus: 'active',
    deliveryOtpExpiresAtUtc: json.expiresAtUtc || '',
    timeline: [
      ...(order.timeline || []),
      {
        status: order.status,
        note: `6-digit Delivery OTP issued (${json.maskedHint || '******'}) by ${actor.name}.`,
        actorUid: actor.id,
        actorName: actor.name,
        actorRole: actor.role,
        atUtc: nowUtc,
      },
    ],
    updatedAtUtc: nowUtc,
  }).catch(() => {});

  await dispatchMarketplaceNotification({
    targetUid: order.customerUid,
    type: 'delivery_otp',
    shopId: order.shopId,
    shopName: order.shopName,
    orderId: order.id,
    orderNumber: order.orderNumber,
    actorUid: actor.id,
    titleEn: `Delivery Verification OTP Ready — ${order.orderNumber}`,
    titleUr: `ڈیلیوری تصدیقی OTP تیار ہے — ${order.orderNumber}`,
    messageEn: `Open "My Orders" in MUZAMMIL COLLECTION to view your 6-digit Delivery OTP when the rider arrives.`,
    messageUr: `رائیڈر کے پہنچنے پر اپنا 6 ہندسوں کا ڈیلیوری OTP دیکھنے کے لیے ایپ میں "My Orders" کھولیں۔`,
  }).catch(() => {});

  return {
    expiresAtUtc: json.expiresAtUtc || '',
    maskedHint: json.maskedHint || '******',
    ...(json.customerOtp ? { customerOtp: json.customerOtp } : {}),
  };
}

export async function fetchOrderDeliveryOtpStatus(
  orderId: string,
  shopId?: string
): Promise<DeliveryOtpStatusResponse> {
  const headers = await getIdTokenHeader();
  const qs = new URLSearchParams({ orderId, ...(shopId ? { shopId } : {}) });
  const resp = await fetch(`/api/orders/delivery-otp/status?${qs.toString()}`, { headers });
  if (!resp.ok) {
    return { exists: false, orderId, status: 'none' };
  }
  return (await resp.json()) as DeliveryOtpStatusResponse;
}

export async function verifyOrderDeliveryOtp(
  order: MarketplaceOrder,
  actor: User,
  otp: string,
  shopReturnDays = 7
): Promise<{ verifiedAtUtc: string }> {
  const headers = await getIdTokenHeader();
  const resp = await fetch('/api/orders/delivery-otp/verify', {
    method: 'POST',
    headers,
    body: JSON.stringify({
      orderId: order.id,
      shopId: order.shopId,
      otp: otp.trim(),
    }),
  });
  const json = (await resp.json()) as {
    ok?: boolean;
    error?: string;
    status?: string;
    verifiedAtUtc?: string;
  };
  if (!resp.ok || !json.ok) {
    if (json.status === 'locked') {
      await updateDoc(doc(db, 'marketplace_orders', order.id), {
        deliveryOtpStatus: 'locked',
        updatedAtUtc: getUtcIsoNow(),
      }).catch(() => {});
    }
    throw new Error(json.error || 'Delivery OTP verification failed.');
  }

  const verifiedAtUtc = json.verifiedAtUtc || getUtcIsoNow();
  await updateDoc(doc(db, 'marketplace_orders', order.id), {
    deliveryOtpStatus: 'verified',
    deliveryOtpVerifiedAtUtc: verifiedAtUtc,
    updatedAtUtc: getUtcIsoNow(),
  });

  await updateMarketplaceOrderStatus(order, actor, 'Delivered', {
    note: `Delivered after cryptographic Delivery OTP verification at ${formatUtcToKarachi(verifiedAtUtc).pktDisplay}.`,
    shopReturnDays,
    bypassOtpCheck: true,
  });

  return { verifiedAtUtc };
}

export async function overrideDeliveryOtpAsAdmin(
  order: MarketplaceOrder,
  primaryAdmin: User,
  reason: string,
  markDelivered = true
): Promise<void> {
  const headers = await getIdTokenHeader();
  const resp = await fetch('/api/orders/delivery-otp/admin-override', {
    method: 'POST',
    headers,
    body: JSON.stringify({
      orderId: order.id,
      shopId: order.shopId,
      customerUid: order.customerUid,
      reason: reason.trim(),
    }),
  });
  const json = (await resp.json()) as { ok?: boolean; error?: string; verifiedAtUtc?: string };
  if (!resp.ok || !json.ok) {
    throw new Error(json.error || 'Could not override Delivery OTP.');
  }

  const nowUtc = json.verifiedAtUtc || getUtcIsoNow();
  await updateDoc(doc(db, 'marketplace_orders', order.id), {
    deliveryOtpStatus: 'overridden',
    deliveryOtpVerifiedAtUtc: nowUtc,
    deliveryOtpOverrideReason: reason.trim(),
    updatedAtUtc: nowUtc,
  });

  if (markDelivered && !isOrderDeliveryOrLaterStatus(order.status)) {
    await updateMarketplaceOrderStatus(order, primaryAdmin, 'Delivered', {
      note: `Delivered via audited Primary Super Admin OTP override: ${reason.trim()}`,
      bypassOtpCheck: true,
    });
  }
}

export async function recordFailedDeliveryAttempt(
  order: MarketplaceOrder,
  actor: User,
  reason: string
): Promise<void> {
  const cleanReason = reason.trim();
  if (cleanReason.length < 3) {
    throw new Error('Please enter the reason for failed delivery.');
  }
  const nowUtc = getUtcIsoNow();
  const prev = order.failedDeliveryAttempts || [];
  const nextEntry: FailedDeliveryAttempt = {
    attemptNumber: prev.length + 1,
    reason: cleanReason,
    ...(order.driverName ? { riderName: order.driverName } : {}),
    actorUid: actor.id,
    actorName: actor.name,
    atUtc: nowUtc,
  };
  await updateDoc(doc(db, 'marketplace_orders', order.id), {
    failedDeliveryAttempts: [...prev, nextEntry],
    timeline: [
      ...(order.timeline || []),
      {
        status: order.status,
        note: `Failed Delivery Attempt #${nextEntry.attemptNumber}: ${cleanReason}`,
        actorUid: actor.id,
        actorName: actor.name,
        actorRole: actor.role,
        atUtc: nowUtc,
      },
    ],
    updatedAtUtc: nowUtc,
  });

  await dispatchMarketplaceNotification({
    targetUid: order.customerUid,
    type: 'order_status_updated',
    shopId: order.shopId,
    shopName: order.shopName,
    orderId: order.id,
    orderNumber: order.orderNumber,
    actorUid: actor.id,
    titleEn: `Delivery Attempt Failed — ${order.orderNumber}`,
    titleUr: `ڈیلیوری کی کوشش ناکام — ${order.orderNumber}`,
    messageEn: `Attempt #${nextEntry.attemptNumber} for order ${order.orderNumber} failed: ${cleanReason}`,
    messageUr: `آرڈر ${order.orderNumber} کی ڈیلیوری کوشش #${nextEntry.attemptNumber} ناکام ہوئی: ${cleanReason}`,
    alsoNotifySuperAdmin: true,
    superAdminType: 'delivery_exception',
  }).catch(() => {});
}

export async function fetchDeliveryOtpAdminLogs(): Promise<{
  challenges: Array<Record<string, unknown>>;
  auditLogs: Array<Record<string, unknown>>;
}> {
  const headers = await getIdTokenHeader();
  const resp = await fetch('/api/orders/delivery-otp/logs', { headers });
  if (!resp.ok) return { challenges: [], auditLogs: [] };
  const json = (await resp.json()) as {
    challenges?: Array<Record<string, unknown>>;
    auditLogs?: Array<Record<string, unknown>>;
  };
  return {
    challenges: json.challenges || [],
    auditLogs: json.auditLogs || [],
  };
}

// ── Subscriptions for Customer & Seller Orders, Commissions, Returns, Custom Requests ──

export function subscribeCustomerOrders(
  customerUid: string,
  onData: (orders: MarketplaceOrder[]) => void
): Unsubscribe {
  const q = query(collection(db, 'marketplace_orders'), where('customerUid', '==', customerUid), limit(150));
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs
        .map((d) => d.data() as MarketplaceOrder)
        .sort((a, b) => (b.createdAtUtc || '').localeCompare(a.createdAtUtc || ''));
      onData(list);
    },
    (err) => handleSnapshotError(err, OperationType.LIST, 'marketplace_orders')
  );
}

export function subscribeShopMarketplaceOrders(
  shopId: string,
  onData: (orders: MarketplaceOrder[]) => void
): Unsubscribe {
  const q = query(collection(db, 'marketplace_orders'), where('shopId', '==', shopId), limit(250));
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs
        .map((d) => d.data() as MarketplaceOrder)
        .sort((a, b) => (b.createdAtUtc || '').localeCompare(a.createdAtUtc || ''));
      onData(list);
    },
    (err) => handleSnapshotError(err, OperationType.LIST, 'marketplace_orders')
  );
}

export function subscribeShopCommissions(
  shopId: string,
  onData: (entries: CommissionEntry[]) => void
): Unsubscribe {
  const q = query(collection(db, 'platform_commissions'), where('shopId', '==', shopId), limit(300));
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs
        .map((d) => d.data() as CommissionEntry)
        .sort((a, b) => (b.deliveredAtUtc || '').localeCompare(a.deliveredAtUtc || ''));
      onData(list);
    },
    (err) => handleSnapshotError(err, OperationType.LIST, 'platform_commissions')
  );
}

export async function fetchAllCommissionsForSuperAdmin(): Promise<{
  commissions: CommissionEntry[];
  payouts: CommissionPayoutRecord[];
}> {
  const [cSnap, pSnap] = await Promise.all([
    getDocs(query(collection(db, 'platform_commissions'), orderBy('deliveredAtUtc', 'desc'), limit(500))),
    getDocs(query(collection(db, 'commission_payouts'), orderBy('submittedAtUtc', 'desc'), limit(250))),
  ]);
  return {
    commissions: cSnap.docs.map((d) => d.data() as CommissionEntry),
    payouts: pSnap.docs.map((d) => d.data() as CommissionPayoutRecord),
  };
}

export async function submitCommissionPayout(
  user: User,
  shop: ShopDocument,
  entries: CommissionEntry[],
  input: {
    method: CommissionPayoutRecord['method'];
    transactionRef?: string;
    proofUrl?: string;
    notes?: string;
  }
): Promise<CommissionPayoutRecord> {
  const unpaid = entries.filter((e) => e.status === 'unpaid' && e.netCommissionPayablePkr > 0);
  if (unpaid.length === 0) {
    throw new Error('No unpaid commission entries selected.');
  }
  const amountPkr = Number(unpaid.reduce((s, e) => s + e.netCommissionPayablePkr, 0).toFixed(2));
  const nowUtc = getUtcIsoNow();
  const payoutId = `cpay_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

  const cleanMethod: CommissionPayoutRecord['method'] = OFFICIAL_EASYPAISA_METHOD;

  const payout: CommissionPayoutRecord = {
    id: payoutId,
    shopId: shop.shopId,
    shopCode: shop.shopCode,
    shopName: shop.name,
    ownerUid: user.id,
    ownerName: user.name,
    commissionIds: unpaid.map((e) => e.id),
    amountPkr,
    method: cleanMethod,
    ...(input.transactionRef ? { transactionRef: input.transactionRef.trim() } : {}),
    ...(input.proofUrl ? { proofUrl: input.proofUrl } : {}),
    ...(input.notes ? { notes: input.notes.trim() } : {}),
    status: 'pending_verification',
    submittedAtUtc: nowUtc,
  };

  await setDoc(doc(db, 'commission_payouts', payoutId), payout);
  await Promise.all(
    unpaid.map((e) =>
      updateDoc(doc(db, 'platform_commissions', e.id), {
        status: 'paid_pending_verify',
        payoutId,
        payoutMethod: cleanMethod,
        ...(input.transactionRef ? { payoutRef: input.transactionRef.trim() } : {}),
        ...(input.proofUrl ? { payoutProofUrl: input.proofUrl } : {}),
        updatedAtUtc: nowUtc,
      })
    )
  );
  return payout;
}

export async function superAdminVerifyCommissionPayout(
  superAdmin: User,
  payout: CommissionPayoutRecord,
  decision: 'verified' | 'rejected',
  rejectionReason?: string
): Promise<void> {
  const nowUtc = getUtcIsoNow();
  await updateDoc(doc(db, 'commission_payouts', payout.id), {
    status: decision,
    ...(rejectionReason ? { rejectionReason } : {}),
    verifiedAtUtc: nowUtc,
    verifiedByUid: superAdmin.id,
    verifiedByName: superAdmin.name,
  });

  await Promise.all(
    payout.commissionIds.map((cid) =>
      updateDoc(doc(db, 'platform_commissions', cid), {
        status: decision === 'verified' ? 'paid' : 'unpaid',
        ...(decision === 'verified'
          ? { settledAtUtc: nowUtc, settledByUid: superAdmin.id, settledByName: superAdmin.name }
          : {}),
        updatedAtUtc: nowUtc,
      })
    )
  );
}

export async function superAdminMarkCommissionPaidDirect(
  superAdmin: User,
  commissionId: string,
  _method: CommissionPayoutRecord['method'] = OFFICIAL_EASYPAISA_METHOD,
  refText?: string
): Promise<void> {
  const nowUtc = getUtcIsoNow();
  await updateDoc(doc(db, 'platform_commissions', commissionId), {
    status: 'paid',
    payoutMethod: OFFICIAL_EASYPAISA_METHOD,
    ...(refText ? { payoutRef: refText } : {}),
    settledAtUtc: nowUtc,
    settledByUid: superAdmin.id,
    settledByName: superAdmin.name,
    updatedAtUtc: nowUtc,
  });
}

// ── Custom Clothing Requests & Shop Quotes ──

export async function createCustomClothingRequest(
  customer: User,
  shop: MarketplaceShopProfile,
  input: Omit<
    CustomClothingRequest,
    'id' | 'requestNumber' | 'customerUid' | 'customerName' | 'customerPhone' | 'shopId' | 'shopCode' | 'shopName' | 'status' | 'createdAtUtc' | 'updatedAtUtc'
  >
): Promise<CustomClothingRequest> {
  const nowUtc = getUtcIsoNow();
  const id = `creq_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const reqNumber = `CR-${new Date().getUTCFullYear()}-${Math.floor(10000 + Math.random() * 89999)}`;
  const payload: CustomClothingRequest = {
    ...input,
    id,
    requestNumber: reqNumber,
    customerUid: customer.id,
    customerName: customer.name,
    customerPhone: customer.phone || '',
    shopId: shop.shopId,
    shopCode: shop.shopCode,
    shopName: shop.name,
    status: 'PENDING_SHOP',
    createdAtUtc: nowUtc,
    updatedAtUtc: nowUtc,
  };
  await setDoc(doc(db, 'custom_clothing_requests', id), payload);
  return payload;
}

export async function respondCustomClothingRequest(
  requestId: string,
  actor: User,
  decision: 'QUOTED' | 'SHOP_REJECTED',
  quote?: {
    quotedUnitPricePkr: number;
    quotedTotalPkr: number;
    deliveryChargePkr: number;
    estimatedReadyDays: string;
    notes?: string;
    alternativeSuggestions?: string;
  },
  rejectionReason?: string
): Promise<void> {
  const nowUtc = getUtcIsoNow();
  await updateDoc(doc(db, 'custom_clothing_requests', requestId), {
    status: decision,
    ...(decision === 'QUOTED' && quote
      ? {
          shopResponse: {
            ...quote,
            quotedAtUtc: nowUtc,
            respondedByUid: actor.id,
            respondedByName: actor.name,
          },
        }
      : {}),
    ...(rejectionReason ? { rejectionReason } : {}),
    updatedAtUtc: nowUtc,
  });
}

export async function respondCustomerToCustomQuote(
  reqItem: CustomClothingRequest,
  customer: User,
  accept: boolean,
  deliveryAddress?: NonNullable<MarketplaceOrder['deliveryAddress']>,
  fulfillmentType: 'delivery' | 'pickup' = 'delivery',
  _paymentMethod: OrderPaymentMethod = OFFICIAL_EASYPAISA_METHOD
): Promise<MarketplaceOrder | null> {
  const nowUtc = getUtcIsoNow();
  if (!accept || !reqItem.shopResponse) {
    await updateDoc(doc(db, 'custom_clothing_requests', reqItem.id), {
      status: 'CUSTOMER_REJECTED',
      updatedAtUtc: nowUtc,
    });
    return null;
  }

  const orderId = `ord_cust_${reqItem.id}`;
  const orderNumber = generateRandomOrderNumber();
  const clothingTotal = Number(reqItem.shopResponse.quotedTotalPkr);
  const deliveryFee = fulfillmentType === 'pickup' ? 0 : Number(reqItem.shopResponse.deliveryChargePkr || 0);
  const grandTotal = Number((clothingTotal + deliveryFee).toFixed(2));
  const commissionAmountPkr = calculateCommission2Percent(clothingTotal);

  const orderDoc: MarketplaceOrder = {
    id: orderId,
    orderNumber,
    clientRequestId: reqItem.id,
    shopId: reqItem.shopId,
    shopCode: reqItem.shopCode,
    shopName: reqItem.shopName,
    customerUid: customer.id,
    customerName: customer.name,
    customerPhone: customer.phone || reqItem.customerPhone,
    customerEmail: customer.email || '',
    fulfillmentType,
    ...(fulfillmentType === 'delivery' && deliveryAddress ? { deliveryAddress } : {}),
    items: [
      {
        productId: `custom_${reqItem.id}`,
        productName: `Custom Request: ${reqItem.title}`,
        imageUrl: reqItem.referencePhotos[0] || '',
        color: reqItem.colorPreference || '',
        size: reqItem.size,
        quantity: reqItem.quantity,
        unitPrice: reqItem.shopResponse.quotedUnitPricePkr,
        discountedUnitPrice: reqItem.shopResponse.quotedUnitPricePkr,
        lineSubtotal: clothingTotal,
        lineDiscount: 0,
        lineFinalTotal: clothingTotal,
      },
    ],
    clothingSubtotalBeforeOffer: clothingTotal,
    offerDiscountAmount: 0,
    discountedClothingTotal: clothingTotal,
    deliveryChargePkr: deliveryFee,
    grandTotalPayable: grandTotal,
    commissionRate: 0.02,
    commissionAmountPkr,
    commissionRecorded: false,
    paymentMethod: OFFICIAL_EASYPAISA_METHOD,
    paymentVerificationStatus: 'awaiting_proof',
    status: 'NEW',
    expectedDeliveryDate: reqItem.shopResponse.estimatedReadyDays,
    customRequestId: reqItem.id,
    stockDeducted: false,
    timeline: [
      {
        status: 'NEW',
        note: `Custom Clothing Request ${reqItem.requestNumber} quote accepted & converted to Order.`,
        actorUid: customer.id,
        actorName: customer.name,
        actorRole: 'customer',
        atUtc: nowUtc,
      },
    ],
    createdAtUtc: nowUtc,
    updatedAtUtc: nowUtc,
  };

  await setDoc(doc(db, 'marketplace_orders', orderId), orderDoc);
  await updateDoc(doc(db, 'custom_clothing_requests', reqItem.id), {
    status: 'CONVERTED_TO_ORDER',
    orderId,
    orderNumber,
    updatedAtUtc: nowUtc,
  });
  return orderDoc;
}

// ── Return & Exchange Requests ──

export async function createMarketplaceReturnRequest(
  customer: User,
  order: MarketplaceOrder,
  policy: ShopReturnPolicy,
  input: {
    type: 'return' | 'exchange';
    items: MarketplaceReturnRequest['items'];
    reason: string;
    customerNotes?: string;
    evidencePhotos: string[];
  }
): Promise<MarketplaceReturnRequest> {
  const elig = evaluateReturnEligibility(order, policy, input.type);
  if (!elig.eligible) {
    throw new Error(elig.reason || 'Order is outside return/exchange eligibility window.');
  }

  const nowUtc = getUtcIsoNow();
  const id = `mret_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const retNum = `RET-${new Date().getUTCFullYear()}-${Math.floor(10000 + Math.random() * 89999)}`;
  const requestedRefund = Number(
    input.items.reduce((s, it) => s + it.unitFinalPrice * it.quantity, 0).toFixed(2)
  );

  const reqDoc: MarketplaceReturnRequest = {
    id,
    returnNumber: retNum,
    orderId: order.id,
    orderNumber: order.orderNumber,
    shopId: order.shopId,
    shopName: order.shopName,
    customerUid: customer.id,
    customerName: customer.name,
    customerPhone: customer.phone || order.customerPhone,
    type: input.type,
    items: input.items,
    reason: input.reason,
    ...(input.customerNotes ? { customerNotes: input.customerNotes } : {}),
    evidencePhotos: input.evidencePhotos,
    requestedRefundAmountPkr: requestedRefund,
    refundMethod: policy.refundMethod,
    returnDeliveryPaidBy: policy.returnDeliveryPaidBy,
    status: 'REQUESTED',
    createdAtUtc: nowUtc,
    updatedAtUtc: nowUtc,
  };

  await setDoc(doc(db, 'marketplace_returns', id), reqDoc);
  await updateDoc(doc(db, 'marketplace_orders', order.id), {
    status: 'Return Requested',
    timeline: [
      ...(order.timeline || []),
      {
        status: 'Return Requested',
        note: `${input.type.toUpperCase()} requested (${retNum}): ${input.reason}`,
        actorUid: customer.id,
        actorName: customer.name,
        actorRole: 'customer',
        atUtc: nowUtc,
      },
    ],
    updatedAtUtc: nowUtc,
  });

  await dispatchMarketplaceNotification({
    targetUid: order.shopId,
    type: 'return_refund',
    shopId: order.shopId,
    shopName: order.shopName,
    orderId: order.id,
    orderNumber: order.orderNumber,
    actorUid: customer.id,
    titleEn: `Return / Exchange Request — ${retNum}`,
    titleUr: `واپسی / تبدیلی کی درخواست — ${retNum}`,
    messageEn: `${customer.name} submitted a ${input.type} request on order ${order.orderNumber}.`,
    messageUr: `${customer.name} نے آرڈر ${order.orderNumber} کے لیے واپسی/تبدیلی کی درخواست جمع کروائی ہے۔`,
    alsoNotifySuperAdmin: true,
    superAdminType: 'return_requested',
  }).catch(() => {});

  return reqDoc;
}

export async function updateMarketplaceReturnStatus(
  ret: MarketplaceReturnRequest,
  actor: User,
  nextStatus: MarketplaceReturnRequest['status'],
  options?: {
    note?: string;
    rejectionReason?: string;
    pickupCourier?: string;
    pickupDate?: string;
    approvedRefundAmountPkr?: number;
    refundReference?: string;
    restockItems?: boolean;
    conditionVerified?: boolean;
    conditionNotes?: string;
  }
): Promise<void> {
  if (options?.restockItems && !options?.conditionVerified) {
    throw new Error('Returned items must pass physical condition verification before restocking into inventory.');
  }

  const nowUtc = getUtcIsoNow();
  await runTransaction(db, async (tx) => {
    const retRef = doc(db, 'marketplace_returns', ret.id);
    const commRef = doc(db, 'platform_commissions', `comm_${ret.orderId}`);
    const orderRef = doc(db, 'marketplace_orders', ret.orderId);

    const [retSnap, commSnap, ordSnap] = await Promise.all([
      tx.get(retRef),
      tx.get(commRef),
      tx.get(orderRef),
    ]);
    if (!retSnap.exists()) throw new Error('Return request not found.');
    const liveRet = retSnap.data() as MarketplaceReturnRequest;

    const shouldRestock = Boolean(
      options?.conditionVerified &&
        options?.restockItems &&
        !liveRet.restocked &&
        (nextStatus === 'RECEIVED' || nextStatus === 'REFUNDED' || nextStatus === 'EXCHANGED')
    );
    const shouldReverseCommission =
      nextStatus === 'REFUNDED' && !liveRet.commissionAdjusted && commSnap.exists();

    if (shouldRestock) {
      for (const it of liveRet.items) {
        if (!it.productId || it.productId.startsWith('custom_')) continue;
        const mRef = doc(db, 'marketplace_products', it.productId);
        const mSnap = await tx.get(mRef);
        if (mSnap.exists()) {
          tx.update(mRef, { quantity: Number(mSnap.data().quantity || 0) + it.quantity, updatedAtUtc: nowUtc });
        }
        const sRef = doc(db, 'shops', liveRet.shopId, 'products', it.productId);
        const sSnap = await tx.get(sRef);
        if (sSnap.exists()) {
          const prevQty = Number(sSnap.data().quantity || 0);
          const newQty = prevQty + it.quantity;
          tx.update(sRef, { quantity: newQty, updatedAtUtc: nowUtc });
          const mvId = `mv_ret_${liveRet.id}_${it.productId.slice(-8)}`;
          tx.set(doc(db, 'shops', liveRet.shopId, 'stock_movements', mvId), {
            id: mvId,
            shopId: liveRet.shopId,
            productId: it.productId,
            productName: it.productName,
            movementType: 'MARKETPLACE_RETURN_RESTOCK',
            quantityDelta: it.quantity,
            previousQty: prevQty,
            newQty,
            referenceId: liveRet.returnNumber,
            notes: `Verified return restock (${options?.conditionNotes || 'Good condition'})`,
            actorUid: actor.id,
            actorName: actor.name,
            createdAtUtc: nowUtc,
          });
        }
      }
    }

    if (shouldReverseCommission) {
      const cData = commSnap.data() as CommissionEntry;
      const refundClothing = Number(options?.approvedRefundAmountPkr ?? liveRet.requestedRefundAmountPkr);
      const rev = calculateProportionalCommissionReversal(cData, refundClothing);
      tx.update(commRef, {
        refundedClothingSubtotal: rev.newRefundedClothingSubtotal,
        refundCommissionAdjustmentPkr: rev.refundCommissionAdjustmentPkr,
        netCommissionPayablePkr: rev.netCommissionPayablePkr,
        status: rev.nextStatus,
        updatedAtUtc: nowUtc,
      });
    }

    if (ordSnap.exists() && (nextStatus === 'REFUNDED' || nextStatus === 'RECEIVED' || nextStatus === 'EXCHANGED')) {
      const mappedOrderStatus: MarketplaceOrderStatus =
        nextStatus === 'REFUNDED' ? 'Refunded' : 'Returned';
      const oData = ordSnap.data() as MarketplaceOrder;
      tx.update(orderRef, {
        status: mappedOrderStatus,
        ...(nextStatus === 'REFUNDED' ? { paymentStatus: 'Refunded' as OrderPaymentStatus } : {}),
        timeline: [
          ...(oData.timeline || []),
          {
            status: mappedOrderStatus,
            note: `${liveRet.returnNumber}: ${nextStatus}${options?.note ? ` (${options.note})` : ''}`,
            actorUid: actor.id,
            actorName: actor.name,
            actorRole: actor.role,
            atUtc: nowUtc,
          },
        ],
        updatedAtUtc: nowUtc,
      });
    }

    tx.update(retRef, {
      status: nextStatus,
      ...(options?.note ? { shopResponseNote: options.note } : {}),
      ...(options?.rejectionReason ? { rejectionReason: options.rejectionReason } : {}),
      ...(options?.pickupCourier ? { pickupCourier: options.pickupCourier } : {}),
      ...(options?.pickupDate ? { pickupDate: options.pickupDate } : {}),
      ...(options?.conditionVerified ? { conditionVerified: true, verifiedByUid: actor.id, verifiedAtUtc: nowUtc } : {}),
      ...(options?.conditionNotes ? { conditionNotes: options.conditionNotes } : {}),
      ...(options?.approvedRefundAmountPkr !== undefined
        ? { approvedRefundAmountPkr: options.approvedRefundAmountPkr }
        : {}),
      ...(options?.refundReference ? { refundReference: options.refundReference } : {}),
      ...(shouldRestock ? { restocked: true } : {}),
      ...(shouldReverseCommission ? { commissionAdjusted: true } : {}),
      updatedAtUtc: nowUtc,
    });
  });

  await dispatchMarketplaceNotification({
    targetUid: ret.customerUid,
    type: 'return_refund',
    shopId: ret.shopId,
    shopName: ret.shopName,
    orderId: ret.orderId,
    orderNumber: ret.orderNumber,
    actorUid: actor.id,
    titleEn: `Return Update — ${ret.returnNumber} (${nextStatus})`,
    titleUr: `واپسی کی تازہ صورتحال — ${ret.returnNumber} (${nextStatus})`,
    messageEn: options?.note || `Your return/exchange ${ret.returnNumber} moved to ${nextStatus}.`,
    messageUr: `آپ کی واپسی/تبدیلی درخواست ${ret.returnNumber} کی صورتحال اب ${nextStatus} ہے۔`,
  }).catch(() => {});
}

// ── Customer Wishlist (Saved Products) ──

export async function toggleCustomerWishlistProduct(
  customer: Pick<User, 'id' | 'name' | 'email' | 'phone'>,
  productId: string
): Promise<string[]> {
  if (!customer.id) throw new Error('Sign in required to save products.');
  const ref = doc(db, 'customer_profiles', customer.id);
  const nowUtc = getUtcIsoNow();
  const nextIds = await runTransaction(db, async (tx) => {
    const snap = await tx.get(ref);
    const existing = snap.exists() ? (snap.data() as CustomerProfile) : null;
    const current = Array.isArray(existing?.savedProductIds) ? existing!.savedProductIds : [];
    const exists = current.includes(productId);
    const updated = exists ? current.filter((id) => id !== productId) : [productId, ...current].slice(0, 200);
    if (existing) {
      tx.update(ref, { savedProductIds: updated, updatedAtUtc: nowUtc });
    } else {
      const fresh: CustomerProfile = {
        uid: customer.id,
        name: customer.name,
        email: customer.email || '',
        phone: customer.phone || '',
        addresses: [],
        savedProductIds: updated,
        createdAtUtc: nowUtc,
        updatedAtUtc: nowUtc,
      };
      tx.set(ref, fresh);
    }
    return updated;
  });
  return nextIds;
}

// ── Verified Reviews & Moderation ──

export async function submitVerifiedReview(
  customer: User,
  order: MarketplaceOrder,
  input: { productId?: string; productName?: string; rating: number; comment: string; photos?: string[] }
): Promise<MarketplaceReview> {
  if (!isOrderDeliveryOrLaterStatus(order.status)) {
    throw new Error('Only verified delivered orders can leave a review.');
  }
  const nowUtc = getUtcIsoNow();
  const revId = `rev_${order.id}_${input.productId || 'shop'}`;
  const review: MarketplaceReview = {
    id: revId,
    orderId: order.id,
    orderNumber: order.orderNumber,
    ...(input.productId ? { productId: input.productId } : {}),
    ...(input.productName ? { productName: input.productName } : {}),
    shopId: order.shopId,
    shopName: order.shopName,
    customerUid: customer.id,
    customerName: customer.name,
    rating: Math.max(1, Math.min(5, Math.round(input.rating))),
    comment: input.comment.trim().slice(0, 600),
    ...(input.photos?.length ? { photos: input.photos.slice(0, 4) } : {}),
    verifiedPurchase: true,
    moderationStatus: 'visible',
    createdAtUtc: nowUtc,
    updatedAtUtc: nowUtc,
  };

  await setDoc(doc(db, 'marketplace_reviews', revId), review);

  const revsSnap = await getDocs(
    query(collection(db, 'marketplace_reviews'), where('shopId', '==', order.shopId), limit(200))
  ).catch(() => null);
  if (revsSnap && revsSnap.size > 0) {
    const visibleRevs = revsSnap.docs
      .map((d) => d.data() as MarketplaceReview)
      .filter((r) => r.moderationStatus !== 'hidden');
    if (visibleRevs.length > 0) {
      const avg = Number((visibleRevs.reduce((a, b) => a + Number(b.rating || 5), 0) / visibleRevs.length).toFixed(2));
      await updateDoc(doc(db, 'marketplace_shops', order.shopId), {
        ratingAvg: avg,
        reviewCount: visibleRevs.length,
        updatedAtUtc: nowUtc,
      }).catch(() => {});
    }
  }

  return review;
}

export async function replyToMarketplaceReview(reviewId: string, replyText: string): Promise<void> {
  const nowUtc = getUtcIsoNow();
  await updateDoc(doc(db, 'marketplace_reviews', reviewId), {
    shopReply: replyText.trim().slice(0, 500),
    shopRepliedAtUtc: nowUtc,
    updatedAtUtc: nowUtc,
  });
}

export async function reportMarketplaceReview(
  review: MarketplaceReview,
  actor: User,
  reason: string
): Promise<void> {
  const cleanReason = reason.trim().slice(0, 300);
  if (cleanReason.length < 3) throw new Error('Please describe why you are reporting this review.');
  const nowUtc = getUtcIsoNow();
  await updateDoc(doc(db, 'marketplace_reviews', review.id), {
    reported: true,
    reportReason: cleanReason,
    reportedByUid: actor.id,
    updatedAtUtc: nowUtc,
  });

  await dispatchMarketplaceNotification({
    targetUid: actor.id,
    skipUserDoc: true,
    type: 'security_alert',
    shopId: review.shopId,
    shopName: review.shopName,
    actorUid: actor.id,
    titleEn: `Review Reported — ${review.shopName}`,
    titleUr: `ریویو رپورٹ موصول — ${review.shopName}`,
    messageEn: `${actor.name} reported review #${review.id}: ${cleanReason}`,
    messageUr: `${actor.name} نے ایک ریویو رپورٹ کیا: ${cleanReason}`,
    alsoNotifySuperAdmin: true,
    superAdminType: 'review_reported',
  }).catch(() => {});
}

export async function moderateMarketplaceReview(
  review: MarketplaceReview,
  superAdmin: User,
  action: 'hide' | 'restore'
): Promise<void> {
  const nowUtc = getUtcIsoNow();
  await updateDoc(doc(db, 'marketplace_reviews', review.id), {
    moderationStatus: action === 'hide' ? 'hidden' : 'visible',
    ...(action === 'restore' ? { reported: false } : {}),
    moderatedByUid: superAdmin.id,
    moderatedAtUtc: nowUtc,
    updatedAtUtc: nowUtc,
  });
}

// ── Shop Referrals ──

export async function registerShopReferralByCode(input: {
  referralCode: string;
  referredShopId: string;
  referredShopName: string;
  referredOwnerUid: string;
}): Promise<ShopReferralRecord | null> {
  const cleanCode = input.referralCode.trim().toUpperCase();
  if (!cleanCode) return null;

  const q = query(collection(db, 'marketplace_shops'), where('referralCode', '==', cleanCode), limit(1));
  const snap = await getDocs(q).catch(() => null);
  if (!snap || snap.empty) return null;
  const referrer = snap.docs[0].data() as MarketplaceShopProfile;

  if (referrer.ownerUid === input.referredOwnerUid || referrer.shopId === input.referredShopId) {
    return null;
  }

  const nowUtc = getUtcIsoNow();
  const id = `ref_${input.referredShopId}`;
  const rec: ShopReferralRecord = {
    id,
    referralCode: cleanCode,
    referrerShopId: referrer.shopId,
    referrerShopName: referrer.name,
    referrerOwnerUid: referrer.ownerUid,
    referredShopId: input.referredShopId,
    referredShopName: input.referredShopName,
    referredOwnerUid: input.referredOwnerUid,
    status: 'registered',
    rewardAmountPkr: 0,
    createdAtUtc: nowUtc,
    updatedAtUtc: nowUtc,
  };
  await setDoc(doc(db, 'shop_referrals', id), rec);
  return rec;
}

// ── Notification Preferences & Idempotent Dispatch ──

export async function fetchUserNotificationPreferences(uid: string): Promise<UserNotificationPreferences> {
  if (!uid) {
    return { uid: '', ...DEFAULT_USER_NOTIFICATION_PREFERENCES, updatedAtUtc: '' };
  }
  try {
    const snap = await getDoc(doc(db, 'users', uid, 'preferences', 'notifications'));
    if (!snap.exists()) {
      return { uid, ...DEFAULT_USER_NOTIFICATION_PREFERENCES, updatedAtUtc: '' };
    }
    return {
      ...DEFAULT_USER_NOTIFICATION_PREFERENCES,
      ...(snap.data() as Partial<UserNotificationPreferences>),
      uid,
      id: 'notifications',
    } as UserNotificationPreferences;
  } catch {
    return { uid, ...DEFAULT_USER_NOTIFICATION_PREFERENCES, updatedAtUtc: '' };
  }
}

export async function saveUserNotificationPreferences(
  uid: string,
  prefs: Partial<UserNotificationPreferences>
): Promise<UserNotificationPreferences> {
  const nowUtc = getUtcIsoNow();
  const next: UserNotificationPreferences = {
    ...DEFAULT_USER_NOTIFICATION_PREFERENCES,
    ...prefs,
    id: 'notifications',
    uid,
    updatedAtUtc: nowUtc,
  };
  await setDoc(doc(db, 'users', uid, 'preferences', 'notifications'), next, { merge: true });
  return next;
}

export async function dispatchMarketplaceNotification(input: {
  targetUid: string;
  skipUserDoc?: boolean;
  type: UserNotification['type'];
  shopId: string;
  shopName: string;
  shopCode?: string;
  orderId?: string;
  orderNumber?: string;
  actorUid?: string;
  titleEn: string;
  titleUr: string;
  messageEn: string;
  messageUr: string;
  alsoNotifySuperAdmin?: boolean;
  superAdminType?: SuperAdminNotificationType;
}): Promise<void> {
  const nowUtc = getUtcIsoNow();
  const bilingual = ensureBilingualNotificationPayload({
    type: input.type,
    titleEn: input.titleEn,
    titleUr: input.titleUr,
    messageEn: input.messageEn,
    messageUr: input.messageUr,
  });
  const keyBase = `${input.type}_${input.orderId || input.shopId}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;

  let resolvedTargetUid = input.targetUid;
  if (!input.skipUserDoc && resolvedTargetUid && resolvedTargetUid === input.shopId) {
    const shopMeta = await getDoc(doc(db, 'marketplace_shops', input.shopId)).catch(() => null);
    resolvedTargetUid = shopMeta?.exists() ? String((shopMeta.data() as MarketplaceShopProfile).ownerUid || '') : '';
  }

  if (!input.skipUserDoc && resolvedTargetUid) {
    const prefs = await fetchUserNotificationPreferences(resolvedTargetUid);
    const muted =
      (input.type.startsWith('order_') && !prefs.orderUpdates) ||
      ((input.type === 'payment_status' ||
        input.type === 'payment_received' ||
        input.type === 'payment_pending' ||
        input.type === 'payment_successful') &&
        !prefs.paymentAlerts) ||
      (input.type === 'return_refund' && !prefs.cancellationsAndReturns) ||
      (input.type === 'delivery_otp' && !prefs.deliveryOtpAlerts) ||
      (input.type === 'low_stock' && !prefs.lowStockAlerts) ||
      ((input.type === 'security_alert' || input.type === 'login_alert') && !prefs.securityAlerts);

    if (!muted) {
      const nDoc: UserNotification = {
        id: keyBase,
        uid: resolvedTargetUid,
        notificationKey: keyBase,
        type: input.type,
        shopId: input.shopId,
        ...(input.shopCode ? { shopCode: input.shopCode } : {}),
        shopName: input.shopName,
        ...(input.orderId ? { orderId: input.orderId } : {}),
        ...(input.orderNumber ? { orderNumber: input.orderNumber } : {}),
        ...(input.actorUid ? { actorUid: input.actorUid } : {}),
        titleEn: bilingual.titleEn,
        titleUr: bilingual.titleUr,
        messageEn: bilingual.messageEn,
        messageUr: bilingual.messageUr,
        deliveryStatus: 'in_app_saved',
        read: false,
        createdAtUtc: nowUtc,
      };
      await setDoc(doc(db, 'users', resolvedTargetUid, 'notifications', keyBase), nDoc).catch(() => {});
    }
  }

  if (input.alsoNotifySuperAdmin && input.superAdminType) {
    const saId = `sa_${keyBase}`;
    const saDoc: SuperAdminNotification = {
      id: saId,
      notificationKey: saId,
      type: input.superAdminType,
      titleEn: bilingual.titleEn,
      titleUr: bilingual.titleUr,
      messageEn: bilingual.messageEn,
      messageUr: bilingual.messageUr,
      shopId: input.shopId,
      shopName: input.shopName,
      ...(input.orderId ? { orderId: input.orderId } : {}),
      ...(input.orderNumber ? { orderNumber: input.orderNumber } : {}),
      ...(input.actorUid ? { actorUid: input.actorUid } : {}),
      submissionTimePkt: formatUtcToKarachi(nowUtc).pktDisplay,
      deliveryStatus: 'in_app_saved',
      read: false,
      createdAtUtc: nowUtc,
    };
    await setDoc(doc(db, 'super_admin_notifications', saId), saDoc).catch(() => {});
  }
}

export async function fetchMarketplaceOverviewForSuperAdmin(): Promise<{
  orders: MarketplaceOrder[];
  amendments: OrderAmendmentRequest[];
  cancellations: OrderCancellationRequest[];
  returns: MarketplaceReturnRequest[];
  reviews: MarketplaceReview[];
}> {
  const [ordSnap, amSnap, canSnap, retSnap, revSnap] = await Promise.all([
    getDocs(query(collection(db, 'marketplace_orders'), orderBy('createdAtUtc', 'desc'), limit(300))).catch(() => null),
    getDocs(query(collection(db, 'order_amendments'), limit(150))).catch(() => null),
    getDocs(query(collection(db, 'order_cancellations'), limit(150))).catch(() => null),
    getDocs(query(collection(db, 'marketplace_returns'), limit(150))).catch(() => null),
    getDocs(query(collection(db, 'marketplace_reviews'), limit(200))).catch(() => null),
  ]);
  return {
    orders: ordSnap ? ordSnap.docs.map((d) => d.data() as MarketplaceOrder) : [],
    amendments: amSnap ? amSnap.docs.map((d) => d.data() as OrderAmendmentRequest) : [],
    cancellations: canSnap ? canSnap.docs.map((d) => d.data() as OrderCancellationRequest) : [],
    returns: retSnap ? retSnap.docs.map((d) => d.data() as MarketplaceReturnRequest) : [],
    reviews: revSnap ? revSnap.docs.map((d) => d.data() as MarketplaceReview) : [],
  };
}
