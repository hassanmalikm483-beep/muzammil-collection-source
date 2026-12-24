import {
  Timestamp,
  collection,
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
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import {
  OperationType,
  db,
  handleFirestoreError,
  withFirestoreRetry,
} from './firebase';
import {
  hasSuperAdminAccess,
  hasSuperAdminPermission,
  isPrimarySuperAdminUser,
} from './firebaseAuthShop';
import { formatUtcToKarachi, getUtcIsoNow } from './timePkt';
import {
  ensureBilingualNotificationPayload,
  formatBilingualPushPayload,
} from './bilingualNotifications';
import {
  detectCountryFromE164,
  formatInternationalWhatsAppWithCountry,
  getCountryByIso,
} from './worldCountries';
import type {
  ExtraTimeRequest,
  Language,
  MonthlyPaymentCycle,
  PlatformSubscriptionSettings,
  ShopDocument,
  ShopSubscriptionStatus,
  SubscriptionHistoryEvent,
  SubscriptionMilestone,
  SubscriptionNotification,
  SubscriptionPayment,
  User,
} from '../types';

export const SUBSCRIPTION_PRICE_PKR = 500;
export const SUBSCRIPTION_DURATION_DAYS = 30;
export const FREE_TRIAL_DAYS = 10;
export const DAY_MS = 24 * 60 * 60 * 1000;
export const CREATOR_FOOTER_TEXT = 'Created by Malik Hassan Ayub.';

export const EASYPAISA_ACCOUNT_HOLDER = 'Hassan Ayoub';
export const EASYPAISA_ACCOUNT_NUMBER = '03028808901';
export const EASYPAISA_NUMBER = EASYPAISA_ACCOUNT_NUMBER;
export const EASYPAISA_COPIED_MSG_EN = 'Easypaisa Number Copied Successfully!';
export const EASYPAISA_COPIED_MSG_UR = 'ایزی پیسہ نمبر کامیابی سے کاپی ہو گیا!';
export const DEFAULT_ADVANCE_PLAN_MONTHS: number[] = [1, 2, 3, 4, 5, 6, 12];

export const DEFAULT_PLATFORM_SUBSCRIPTION_SETTINGS: PlatformSubscriptionSettings = {
  id: 'subscription',
  accountHolderName: EASYPAISA_ACCOUNT_HOLDER,
  easypaisaNumber: EASYPAISA_ACCOUNT_NUMBER,
  subscriptionPricePkr: SUBSCRIPTION_PRICE_PKR,
  subscriptionDurationDays: SUBSCRIPTION_DURATION_DAYS,
  freeTrialDays: FREE_TRIAL_DAYS,
  advancePlanMonths: [...DEFAULT_ADVANCE_PLAN_MONTHS],
  autoSuspendEnabled: false,
  instructionsEn:
    'Send Rs. 500/month via Easypaisa ONLY to Hassan Ayoub (03028808901), then enter your Transaction ID, Tracking ID (if available), Payment Amount, Date/Time, and upload your Payment Receipt Screenshot below.',
  instructionsUr:
    'صرف ایزی پیسہ (Easypaisa ONLY) کے ذریعے Hassan Ayoub کے نمبر 03028808901 پر ماہانہ 500 روپے سبسکرپشن رقم بھیجیں، پھر ٹرانزیکشن آئی ڈی، ٹریکنگ آئی ڈی (اگر دستیاب ہو)، رقم، تاریخ و وقت درج کریں اور ادائیگی کی رسید کا اسکرین شاٹ اپلوڈ کریں۔',
  updatedAtUtc: '',
};

export interface AdvancePlanOption {
  months: number;
  amount: number;
  amountPkr: number;
  days: number;
  durationDays: number;
  labelEn: string;
  labelUr: string;
}

export function buildAdvancePlanOptions(cfg: PlatformSubscriptionSettings = DEFAULT_PLATFORM_SUBSCRIPTION_SETTINGS): AdvancePlanOption[] {
  const unitPrice = Math.max(100, Number(cfg.subscriptionPricePkr || SUBSCRIPTION_PRICE_PKR));
  const unitDays = Math.max(1, Number(cfg.subscriptionDurationDays || SUBSCRIPTION_DURATION_DAYS));
  const monthsList =
    Array.isArray(cfg.advancePlanMonths) && cfg.advancePlanMonths.length > 0
      ? Array.from(new Set(cfg.advancePlanMonths.map((m) => Math.max(1, Math.min(24, Math.round(Number(m))))))).sort(
          (a, b) => a - b
        )
      : [...DEFAULT_ADVANCE_PLAN_MONTHS];

  return monthsList.map((months) => {
    const amount = months * unitPrice;
    const days = months * unitDays;
    return {
      months,
      amount,
      amountPkr: amount,
      days,
      durationDays: days,
      labelEn: `${months} Month${months > 1 ? 's' : ''} (${days} Days)`,
      labelUr: `${months} ماہ (${days} دن)`,
    };
  });
}

export const PAYMENT_SUBMITTED_CONFIRM_UR =
  'آپ کی ادائیگی کامیابی سے جمع ہو گئی ہے۔ براہِ کرم سپر ایڈمن کی منظوری کا انتظار کریں۔';
export const PAYMENT_SUBMITTED_CONFIRM_EN =
  'Your payment has been submitted successfully. Please wait for Super Admin approval.';

export const APPROVAL_SUCCESS_UR =
  'مبارک ہو! آپ کی سبسکرپشن منظور ہو گئی ہے۔ آپ کی دکان کی ایپ دوبارہ فعال کر دی گئی ہے۔';
export const APPROVAL_SUCCESS_EN =
  'Congratulations! Your subscription has been approved. Your shop application is now active.';

export const TWENTY_PAYMENTS_SUMMARY_UR =
  'اطلاع: ایپ پر 20 نئی ادائیگیاں جمع ہو چکی ہیں۔ براہِ کرم سپر ایڈمن پینل میں جا کر چیک کریں۔';
export const TWENTY_PAYMENTS_SUMMARY_EN =
  'Alert: 20 new subscription payments have been submitted. Please review them in the Super Admin panel.';

export const EXPIRED_LOCK_UR =
  'آپ کی دکان کی ایپ کی مدت ختم ہو گئی ہے۔ سروس دوبارہ شروع کرنے کے لیے تجدید کروائیں۔';
export const EXPIRED_LOCK_EN =
  'Your shop application subscription has expired. Please renew to restore access.';

export const PAYMENT_PENDING_LOCK_UR = PAYMENT_SUBMITTED_CONFIRM_UR;
export const PAYMENT_PENDING_LOCK_EN = PAYMENT_SUBMITTED_CONFIRM_EN;

export const MANUALLY_SUSPENDED_LOCK_UR =
  'ایڈمن کی جانب سے آپ کی دکان عارضی طور پر معطل یا بند کر دی گئی ہے۔ براہِ کرم مالک حسن ایوب سے رابطہ کریں۔';
export const MANUALLY_SUSPENDED_LOCK_EN =
  'Your shop access has been temporarily suspended by Super Admin. Please contact Malik Hassan Ayub.';

export const URDU_REMINDER_MESSAGES: Record<
  '10_days' | '5_days' | '3_days' | '1_day' | 'expiry_day',
  { titleEn: string; titleUr: string; messageEn: string; messageUr: string }
> = {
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
    messageEn: EXPIRED_LOCK_EN,
    messageUr: EXPIRED_LOCK_UR,
  },
};

export function getReminderMessageCopy(
  milestone: '10_days' | '5_days' | '3_days' | '1_day' | 'expiry_day',
  lang: Language,
  pricePkr = SUBSCRIPTION_PRICE_PKR
): string {
  const base = URDU_REMINDER_MESSAGES[milestone];
  const raw = lang === 'ur' ? base.messageUr : base.messageEn;
  if (pricePkr !== 500) {
    return raw.replace(/\b500\b/g, String(pricePkr));
  }
  return raw;
}

export const STATUS_META: Record<
  ShopSubscriptionStatus,
  {
    labelEn: string;
    labelUr: string;
    descriptionEn: string;
    descriptionUr: string;
    badgeTone: 'gold' | 'emerald' | 'amber' | 'rose' | 'slate';
  }
> = {
  free_trial: {
    labelEn: 'Free Trial',
    labelUr: 'مفت آزمائشی مدت',
    descriptionEn: 'Your 10-day free trial for this new shop is active. All features are fully unlocked.',
    descriptionUr: 'نئی دکان کے لیے 10 دن کی مفت آزمائشی مدت فعال ہے۔ تمام فیچرز مکمل طور پر کھلے ہیں۔',
    badgeTone: 'gold',
  },
  active: {
    labelEn: 'Active Subscription',
    labelUr: 'سبسکرپشن فعال ہے',
    descriptionEn: 'Your shop subscription is active. Owner and all shop employees have full access.',
    descriptionUr: 'آپ کی دکان کی سبسکرپشن فعال ہے۔ مالک اور تمام ملازمین ایپ استعمال کر سکتے ہیں۔',
    badgeTone: 'emerald',
  },
  payment_pending: {
    labelEn: 'Payment Pending',
    labelUr: 'ادائیگی کی تصدیق باقی ہے',
    descriptionEn: PAYMENT_PENDING_LOCK_EN,
    descriptionUr: PAYMENT_PENDING_LOCK_UR,
    badgeTone: 'amber',
  },
  expired: {
    labelEn: 'Subscription Expired',
    labelUr: 'سبسکرپشن کی مدت ختم ہو گئی ہے',
    descriptionEn: EXPIRED_LOCK_EN,
    descriptionUr: EXPIRED_LOCK_UR,
    badgeTone: 'rose',
  },
  payment_rejected: {
    labelEn: 'Payment Rejected',
    labelUr: 'ادائیگی مسترد ہو گئی ہے',
    descriptionEn: 'Your submitted payment was rejected. Please resubmit valid payment details and screenshot.',
    descriptionUr: 'آپ کی جمع کردہ ادائیگی مسترد ہو گئی ہے۔ براہِ کرم درست تفصیلات اور رسید کے ساتھ دوبارہ جمع کروائیں۔',
    badgeTone: 'rose',
  },
  manually_suspended: {
    labelEn: 'Manually Suspended',
    labelUr: 'عارضی طور پر معطل',
    descriptionEn: MANUALLY_SUSPENDED_LOCK_EN,
    descriptionUr: MANUALLY_SUSPENDED_LOCK_UR,
    badgeTone: 'slate',
  },
};

export function getMillisFromField(val: unknown): number | null {
  if (typeof val === 'number' && Number.isFinite(val) && val > 0) return val;
  if (typeof val === 'string' && val.trim()) {
    const parsed = Date.parse(val);
    return Number.isNaN(parsed) ? null : parsed;
  }
  if (val && typeof val === 'object') {
    const obj = val as { toMillis?: () => number; seconds?: number; nanoseconds?: number };
    if (typeof obj.toMillis === 'function') {
      return obj.toMillis();
    }
    if (typeof obj.seconds === 'number') {
      return obj.seconds * 1000 + Math.floor((obj.nanoseconds || 0) / 1e6);
    }
  }
  return null;
}

export function resolveShopExpiryMs(shop: Partial<ShopDocument> | null | undefined): number | null {
  if (!shop) return null;
  return (
    getMillisFromField(shop.subscriptionExpiresAtMs) ??
    getMillisFromField(shop.subscriptionExpiresAt) ??
    getMillisFromField(shop.subscriptionExpiresAtUtc)
  );
}

export function buildInitialTrialFields(nowMs = Date.now(), trialDays = FREE_TRIAL_DAYS, pricePkr = SUBSCRIPTION_PRICE_PKR) {
  const safeTrialDays = Math.max(1, Math.floor(trialDays || FREE_TRIAL_DAYS));
  const expiresAtMs = nowMs + safeTrialDays * DAY_MS;
  const nowUtc = new Date(nowMs).toISOString();
  const expiresAtUtc = new Date(expiresAtMs).toISOString();
  return {
    subscriptionStatus: 'free_trial' as ShopSubscriptionStatus,
    subscriptionExpiresAt: Timestamp.fromMillis(expiresAtMs),
    subscriptionExpiresAtMs: expiresAtMs,
    subscriptionExpiresAtUtc: expiresAtUtc,
    subscriptionCycleId: `trial_${expiresAtMs}`,
    subscriptionPlanAmount: pricePkr,
    trialStartedAtUtc: nowUtc,
    manuallyLocked: false,
  };
}

export function extendExpiryFromMs(
  existingExpiryMs: number | null | undefined,
  nowMs: number,
  days: number
): number {
  const safeDays = Math.max(1, Math.floor(days));
  const baseMs =
    typeof existingExpiryMs === 'number' && Number.isFinite(existingExpiryMs) && existingExpiryMs > nowMs
      ? existingExpiryMs
      : nowMs;
  return baseMs + safeDays * DAY_MS;
}

export function diffPktCalendarDays(fromMs: number, toMs: number): number {
  const fromIso = formatUtcToKarachi(new Date(fromMs)).isoDate;
  const toIso = formatUtcToKarachi(new Date(toMs)).isoDate;
  const [fy, fm, fd] = fromIso.split('-').map(Number);
  const [ty, tm, td] = toIso.split('-').map(Number);
  const fromUtcDay = Date.UTC(fy, fm - 1, fd);
  const toUtcDay = Date.UTC(ty, tm - 1, td);
  return Math.round((toUtcDay - fromUtcDay) / DAY_MS);
}

export function formatPktExpiryDisplay(ms: number | null | undefined): string {
  if (!ms || !Number.isFinite(ms)) return 'Pending Trial Initialization';
  return formatUtcToKarachi(new Date(ms)).pktDisplay;
}

export function resolveShopStartDisplay(shop: Partial<ShopDocument> | null | undefined): string {
  if (!shop) return '—';
  const raw = shop.lastSubscriptionApprovedAtUtc || shop.trialStartedAtUtc || shop.createdAtUtc;
  if (!raw) return '—';
  const ms = Date.parse(raw);
  if (Number.isNaN(ms)) return '—';
  return formatUtcToKarachi(new Date(ms)).pktDisplay;
}

export function normalizeTransactionRefKey(rawRef: string): string {
  return `TX_${rawRef
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')}`;
}

export interface ShopSubscriptionEvaluation {
  effectiveStatus: ShopSubscriptionStatus;
  isLocked: boolean;
  isExpired: boolean;
  isOverdue: boolean;
  isExtraTimeActive: boolean;
  extraTimeRemainingDays: number;
  extraTimeExpiresAtMs: number | null;
  autoSuspendEnabled: boolean;
  isLegacyUnset: boolean;
  isReminderWindow: boolean;
  activeReminderMilestone: '10_days' | '5_days' | '3_days' | '1_day' | 'expiry_day' | null;
  expiresAtMs: number | null;
  expiresAtUtc: string | null;
  expiresAtPkt: string;
  remainingDays: number;
  remainingHours: number;
  lockMessageEn: string;
  lockMessageUr: string;
  statusMeta: (typeof STATUS_META)[ShopSubscriptionStatus];
}

export function evaluateShopSubscription(
  shop: Partial<ShopDocument> | null | undefined,
  nowMs = Date.now(),
  cfg?: Partial<PlatformSubscriptionSettings>
): ShopSubscriptionEvaluation {
  const resolvedAutoSuspend =
    typeof shop?.autoSuspendEnabled === 'boolean'
      ? shop.autoSuspendEnabled
      : typeof cfg?.autoSuspendEnabled === 'boolean'
        ? cfg.autoSuspendEnabled
        : true;

  if (!shop) {
    return {
      effectiveStatus: 'active',
      isLocked: false,
      isExpired: false,
      isOverdue: false,
      isExtraTimeActive: false,
      extraTimeRemainingDays: 0,
      extraTimeExpiresAtMs: null,
      autoSuspendEnabled: resolvedAutoSuspend,
      isLegacyUnset: false,
      isReminderWindow: false,
      activeReminderMilestone: null,
      expiresAtMs: null,
      expiresAtUtc: null,
      expiresAtPkt: 'Root Platform Owner',
      remainingDays: 999,
      remainingHours: 9999,
      lockMessageEn: '',
      lockMessageUr: '',
      statusMeta: STATUS_META.active,
    };
  }

  const expiresAtMs = resolveShopExpiryMs(shop);
  const extraTimeExpiresAtMs =
    getMillisFromField(shop.extraTimeExpiresAtMs) ?? getMillisFromField(shop.extraTimeExpiresAtUtc);
  const isExtraTimeActive = Boolean(extraTimeExpiresAtMs && extraTimeExpiresAtMs > nowMs);
  const extraTimeRemainingDays = isExtraTimeActive && extraTimeExpiresAtMs
    ? Math.max(1, diffPktCalendarDays(nowMs, extraTimeExpiresAtMs))
    : 0;
  const isLegacyUnset = expiresAtMs === null;

  // Manual suspension or admin lock takes immediate effect
  if (
    shop.status === 'suspended' ||
    shop.manuallyLocked === true ||
    shop.subscriptionStatus === 'manually_suspended'
  ) {
    const pktDisplay = formatPktExpiryDisplay(expiresAtMs);
    const reason = shop.manualLockReason?.trim();
    return {
      effectiveStatus: 'manually_suspended',
      isLocked: true,
      isExpired: expiresAtMs !== null ? nowMs > expiresAtMs : false,
      isOverdue: expiresAtMs !== null ? nowMs > expiresAtMs : false,
      isExtraTimeActive: false,
      extraTimeRemainingDays: 0,
      extraTimeExpiresAtMs,
      autoSuspendEnabled: resolvedAutoSuspend,
      isLegacyUnset,
      isReminderWindow: false,
      activeReminderMilestone: null,
      expiresAtMs,
      expiresAtUtc: expiresAtMs ? new Date(expiresAtMs).toISOString() : null,
      expiresAtPkt: pktDisplay,
      remainingDays: 0,
      remainingHours: 0,
      lockMessageEn: reason ? `${MANUALLY_SUSPENDED_LOCK_EN}\n(${reason})` : MANUALLY_SUSPENDED_LOCK_EN,
      lockMessageUr: reason ? `${MANUALLY_SUSPENDED_LOCK_UR}\n(${reason})` : MANUALLY_SUSPENDED_LOCK_UR,
      statusMeta: STATUS_META.manually_suspended,
    };
  }

  // Legacy shop safety: never lock an existing shop before trial initialization
  if (isLegacyUnset) {
    const fallbackExpiryMs = nowMs + FREE_TRIAL_DAYS * DAY_MS;
    return {
      effectiveStatus: 'free_trial',
      isLocked: false,
      isExpired: false,
      isOverdue: false,
      isExtraTimeActive,
      extraTimeRemainingDays,
      extraTimeExpiresAtMs,
      autoSuspendEnabled: resolvedAutoSuspend,
      isLegacyUnset: true,
      isReminderWindow: false,
      activeReminderMilestone: null,
      expiresAtMs: fallbackExpiryMs,
      expiresAtUtc: new Date(fallbackExpiryMs).toISOString(),
      expiresAtPkt: formatPktExpiryDisplay(fallbackExpiryMs),
      remainingDays: FREE_TRIAL_DAYS,
      remainingHours: FREE_TRIAL_DAYS * 24,
      lockMessageEn: '',
      lockMessageUr: '',
      statusMeta: STATUS_META.free_trial,
    };
  }

  const effectiveDeadlineMs =
    extraTimeExpiresAtMs && extraTimeExpiresAtMs > expiresAtMs ? extraTimeExpiresAtMs : expiresAtMs;
  const isBaseExpired = nowMs > expiresAtMs;
  const isEffectiveExpired = nowMs > effectiveDeadlineMs;
  const expiresAtUtc = new Date(effectiveDeadlineMs).toISOString();
  const expiresAtPkt = formatPktExpiryDisplay(effectiveDeadlineMs);
  const remainingMs = Math.max(0, effectiveDeadlineMs - nowMs);
  const remainingHours = Math.ceil(remainingMs / (60 * 60 * 1000));
  const calendarDaysLeft = isEffectiveExpired ? 0 : Math.max(0, diffPktCalendarDays(nowMs, effectiveDeadlineMs));

  // STRICT PROTECTION: Never block owner or employee while within deadline OR active approved Extra Payment Time
  if (!isEffectiveExpired) {
    let effectiveStatus: ShopSubscriptionStatus = 'free_trial';
    if (shop.subscriptionStatus === 'payment_pending') {
      effectiveStatus = 'payment_pending';
    } else if (shop.subscriptionStatus === 'payment_rejected') {
      effectiveStatus = 'payment_rejected';
    } else if (shop.subscriptionStatus === 'active' || isExtraTimeActive) {
      effectiveStatus = 'active';
    } else {
      effectiveStatus = 'free_trial';
    }

    let activeReminderMilestone: '10_days' | '5_days' | '3_days' | '1_day' | 'expiry_day' | null = null;
    if (calendarDaysLeft === 0) {
      activeReminderMilestone = 'expiry_day';
    } else if (calendarDaysLeft === 1) {
      activeReminderMilestone = '1_day';
    } else if (calendarDaysLeft <= 3) {
      activeReminderMilestone = '3_days';
    } else if (calendarDaysLeft <= 5) {
      activeReminderMilestone = '5_days';
    } else if (calendarDaysLeft === 10 && effectiveStatus === 'free_trial') {
      activeReminderMilestone = '10_days';
    }

    return {
      effectiveStatus,
      isLocked: false,
      isExpired: false,
      isOverdue: isBaseExpired,
      isExtraTimeActive,
      extraTimeRemainingDays,
      extraTimeExpiresAtMs,
      autoSuspendEnabled: resolvedAutoSuspend,
      isLegacyUnset: false,
      isReminderWindow: activeReminderMilestone !== null,
      activeReminderMilestone,
      expiresAtMs: effectiveDeadlineMs,
      expiresAtUtc,
      expiresAtPkt,
      remainingDays: calendarDaysLeft,
      remainingHours,
      lockMessageEn: '',
      lockMessageUr: '',
      statusMeta: STATUS_META[effectiveStatus],
    };
  }

  // Exact expiry date & extra-time deadline have both passed -> mark overdue; only lock if autoSuspendEnabled is true
  const shouldLock = resolvedAutoSuspend;

  if (shop.subscriptionStatus === 'payment_pending') {
    return {
      effectiveStatus: 'payment_pending',
      isLocked: shouldLock,
      isExpired: true,
      isOverdue: true,
      isExtraTimeActive: false,
      extraTimeRemainingDays: 0,
      extraTimeExpiresAtMs,
      autoSuspendEnabled: resolvedAutoSuspend,
      isLegacyUnset: false,
      isReminderWindow: true,
      activeReminderMilestone: 'expiry_day',
      expiresAtMs: effectiveDeadlineMs,
      expiresAtUtc,
      expiresAtPkt,
      remainingDays: 0,
      remainingHours: 0,
      lockMessageEn: PAYMENT_PENDING_LOCK_EN,
      lockMessageUr: PAYMENT_PENDING_LOCK_UR,
      statusMeta: STATUS_META.payment_pending,
    };
  }

  if (shop.subscriptionStatus === 'payment_rejected') {
    return {
      effectiveStatus: 'payment_rejected',
      isLocked: shouldLock,
      isExpired: true,
      isOverdue: true,
      isExtraTimeActive: false,
      extraTimeRemainingDays: 0,
      extraTimeExpiresAtMs,
      autoSuspendEnabled: resolvedAutoSuspend,
      isLegacyUnset: false,
      isReminderWindow: true,
      activeReminderMilestone: 'expiry_day',
      expiresAtMs: effectiveDeadlineMs,
      expiresAtUtc,
      expiresAtPkt,
      remainingDays: 0,
      remainingHours: 0,
      lockMessageEn: EXPIRED_LOCK_EN,
      lockMessageUr: EXPIRED_LOCK_UR,
      statusMeta: STATUS_META.payment_rejected,
    };
  }

  return {
    effectiveStatus: 'expired',
    isLocked: shouldLock,
    isExpired: true,
    isOverdue: true,
    isExtraTimeActive: false,
    extraTimeRemainingDays: 0,
    extraTimeExpiresAtMs,
    autoSuspendEnabled: resolvedAutoSuspend,
    isLegacyUnset: false,
    isReminderWindow: true,
    activeReminderMilestone: 'expiry_day',
    expiresAtMs: effectiveDeadlineMs,
    expiresAtUtc,
    expiresAtPkt,
    remainingDays: 0,
    remainingHours: 0,
    lockMessageEn: EXPIRED_LOCK_EN,
    lockMessageUr: EXPIRED_LOCK_UR,
    statusMeta: STATUS_META.expired,
  };
}

export function buildOwnerWhatsAppReminderLink(
  shop: Partial<ShopDocument> | null | undefined,
  pendingAmountPkr?: number,
  statusLabel?: string
): {
  hasWhatsApp: boolean;
  displayNumber: string;
  waDigits: string;
  countryFlag: string;
  countryName: string;
  countryIso: string;
  url: string;
  message: string;
  pendingAmount: number;
  resolvedStatus: string;
} {
  const evalRes = evaluateShopSubscription(shop);
  const resolvedStatus = statusLabel || evalRes.statusMeta.labelEn || 'Subscription Reminder';
  const pendingAmount = Math.max(
    0,
    Math.round(Number(pendingAmountPkr ?? shop?.subscriptionPlanAmount ?? SUBSCRIPTION_PRICE_PKR))
  );
  const rawPhone = (shop?.ownerWhatsApp || shop?.ownerPhone || shop?.phone || '').trim();
  const explicitHint =
    shop?.ownerCountryIso ||
    shop?.ownerWhatsAppCountryCode ||
    (rawPhone.startsWith('+') || rawPhone.startsWith('00')
      ? detectCountryFromE164(rawPhone)?.iso2
      : undefined) ||
    'PK';

  const formatted = rawPhone
    ? formatInternationalWhatsAppWithCountry(rawPhone, explicitHint)
    : null;
  const fallbackCountry = getCountryByIso(shop?.ownerCountryIso || 'PK');

  let waDigits = '';
  let hasWhatsApp = false;
  if (formatted?.valid && formatted.waDigits) {
    waDigits = formatted.waDigits;
    hasWhatsApp = true;
  } else if (rawPhone) {
    const rawCc = (shop?.ownerWhatsAppCountryCode || '+92').replace(/[^\d]/g, '') || '92';
    const cleaned = rawPhone.replace(/[\s\-().]/g, '');
    if (cleaned.startsWith('+') || cleaned.startsWith('00')) {
      const d = cleaned.replace(/\D/g, '');
      waDigits = cleaned.startsWith('00') ? d.slice(2) : d;
    } else {
      let d = cleaned.replace(/\D/g, '');
      if (d.startsWith(rawCc) && d.length >= rawCc.length + 7) {
        d = d.slice(rawCc.length);
      } else if (d.startsWith('0')) {
        d = d.slice(1);
      }
      waDigits = `${rawCc}${d}`;
    }
    hasWhatsApp = /^\d{8,15}$/.test(waDigits);
  }

  const detectedCountry =
    (waDigits ? detectCountryFromE164(`+${waDigits}`) : undefined) ||
    (formatted ? getCountryByIso(formatted.countryIso) : undefined) ||
    fallbackCountry;

  const countryFlag = shop?.ownerCountryFlag || detectedCountry?.flag || '🌐';
  const countryName = shop?.ownerCountryName || detectedCountry?.name || 'Pakistan';
  const countryIso = shop?.ownerCountryIso || detectedCountry?.iso2 || 'PK';
  const displayNumber = hasWhatsApp ? `+${waDigits}` : rawPhone || 'Not Set';

  const shopTitle = `${shop?.name || 'MUZAMMIL COLLECTION'}${shop?.shopCode ? ` (${shop.shopCode})` : ''}`;
  const ownerTitle = shop?.ownerName || 'Shop Owner';
  const message = [
    'Assalam-o-Alaikum!',
    '*MUZAMMIL COLLECTION — Official Shop Payment Reminder*',
    `Shop Name: ${shopTitle}`,
    `Original Owner Name: ${ownerTitle}`,
    `Owner Country: ${countryFlag} ${countryName}`,
    `Subscription/Renewal Status: ${resolvedStatus}`,
    `Pending Payment Amount: Rs. ${pendingAmount.toLocaleString('en-PK')}`,
    `Expiry (PKT): ${evalRes.expiresAtPkt}`,
    `Payment Reminder: Please pay via Easypaisa ONLY to ${EASYPAISA_ACCOUNT_NUMBER} (${EASYPAISA_ACCOUNT_HOLDER}) and upload your payment screenshot in the MUZAMMIL COLLECTION app.`,
  ].join('\n');

  const url = hasWhatsApp ? `https://wa.me/${waDigits}?text=${encodeURIComponent(message)}` : '';
  return {
    hasWhatsApp,
    displayNumber,
    waDigits,
    countryFlag,
    countryName,
    countryIso,
    url,
    message,
    pendingAmount,
    resolvedStatus,
  };
}

export async function initializeLegacyShopTrialIfMissing(
  shop: ShopDocument,
  ownerUid: string,
  ownerName: string
): Promise<ShopDocument> {
  if (resolveShopExpiryMs(shop) !== null) return shop;
  const trialFields = buildInitialTrialFields(Date.now());
  const nowUtc = getUtcIsoNow();
  const batch = writeBatch(db);
  batch.update(doc(db, 'shops', shop.shopId), {
    ...trialFields,
    updatedAtUtc: nowUtc,
  });
  const evtId = `sub_hist_${crypto.randomUUID().replace(/-/g, '').slice(0, 14)}`;
  batch.set(doc(db, 'subscription_history', evtId), {
    id: evtId,
    shopId: shop.shopId,
    ownerUid: shop.ownerUid || ownerUid,
    shopName: shop.name,
    eventType: 'trial_started',
    actorUid: ownerUid,
    actorName: ownerName,
    actorRole: 'owner',
    previousStatus: 'legacy_unset',
    newStatus: 'free_trial',
    newExpiryUtc: trialFields.subscriptionExpiresAtUtc,
    daysAdded: FREE_TRIAL_DAYS,
    notes: 'Initialized 10-day free trial automatically for existing shop.',
    createdAtUtc: nowUtc,
  });
  await batch.commit().catch(() => {});
  return {
    ...shop,
    ...trialFields,
    updatedAtUtc: nowUtc,
  };
}

// ── Platform Subscription & EasyPaisa Configuration (Managed Exclusively by Malik Hassan Ayub) ──
function normalizePlatformConfig(raw: Record<string, unknown> | undefined): PlatformSubscriptionSettings {
  if (!raw) return DEFAULT_PLATFORM_SUBSCRIPTION_SETTINGS;
  const rawName = String(raw.accountHolderName || '').trim();
  const rawNumber = String(raw.easypaisaNumber || '').trim();
  const rawMonths = Array.isArray(raw.advancePlanMonths)
    ? raw.advancePlanMonths
        .map((m) => Math.max(1, Math.min(24, Math.round(Number(m)))))
        .filter((n) => Number.isFinite(n))
    : [...DEFAULT_ADVANCE_PLAN_MONTHS];
  return {
    id: 'subscription',
    accountHolderName:
      !rawName || rawName === 'Hassan Ayuob' || rawName === 'HASSAN AYUB'
        ? EASYPAISA_ACCOUNT_HOLDER
        : rawName,
    easypaisaNumber: EASYPAISA_ACCOUNT_NUMBER,
    subscriptionPricePkr: Math.max(100, Number(raw.subscriptionPricePkr || SUBSCRIPTION_PRICE_PKR)),
    subscriptionDurationDays: Math.max(1, Number(raw.subscriptionDurationDays || SUBSCRIPTION_DURATION_DAYS)),
    freeTrialDays: Math.max(1, Number(raw.freeTrialDays || FREE_TRIAL_DAYS)),
    advancePlanMonths: rawMonths.length > 0 ? Array.from(new Set(rawMonths)).sort((a, b) => a - b) : [...DEFAULT_ADVANCE_PLAN_MONTHS],
    autoSuspendEnabled: Boolean(raw.autoSuspendEnabled),
    instructionsEn: String(raw.instructionsEn || DEFAULT_PLATFORM_SUBSCRIPTION_SETTINGS.instructionsEn),
    instructionsUr: String(raw.instructionsUr || DEFAULT_PLATFORM_SUBSCRIPTION_SETTINGS.instructionsUr),
    updatedAtUtc: String(raw.updatedAtUtc || ''),
    updatedByUid: raw.updatedByUid ? String(raw.updatedByUid) : undefined,
    updatedByName: raw.updatedByName ? String(raw.updatedByName) : undefined,
  };
}

export async function fetchPlatformSubscriptionSettings(): Promise<PlatformSubscriptionSettings> {
  try {
    const snap = await withFirestoreRetry(() => getDoc(doc(db, 'platform_settings', 'subscription')), 1, 350);
    if (!snap.exists()) return DEFAULT_PLATFORM_SUBSCRIPTION_SETTINGS;
    return normalizePlatformConfig(snap.data() as Record<string, unknown>);
  } catch {
    return DEFAULT_PLATFORM_SUBSCRIPTION_SETTINGS;
  }
}

export function subscribePlatformSubscriptionSettings(
  onData: (cfg: PlatformSubscriptionSettings) => void
): Unsubscribe {
  return onSnapshot(
    doc(db, 'platform_settings', 'subscription'),
    (snap) => {
      onData(snap.exists() ? normalizePlatformConfig(snap.data() as Record<string, unknown>) : DEFAULT_PLATFORM_SUBSCRIPTION_SETTINGS);
    },
    () => {
      onData(DEFAULT_PLATFORM_SUBSCRIPTION_SETTINGS);
    }
  );
}

export async function savePlatformSubscriptionSettings(
  superAdmin: User,
  input: {
    accountHolderName: string;
    easypaisaNumber: string;
    subscriptionPricePkr: number;
    subscriptionDurationDays: number;
    freeTrialDays: number;
    advancePlanMonths?: number[];
    autoSuspendEnabled?: boolean;
    instructionsEn: string;
    instructionsUr: string;
  }
): Promise<PlatformSubscriptionSettings> {
  assertPaymentManagerSuperAdmin(superAdmin);
  const existingCfg = await fetchPlatformSubscriptionSettings();
  const nextAutoSuspend =
    input.autoSuspendEnabled !== undefined && isPrimarySuperAdminUser(superAdmin)
      ? Boolean(input.autoSuspendEnabled)
      : Boolean(existingCfg.autoSuspendEnabled);
  const nowUtc = getUtcIsoNow();
  const monthsClean =
    Array.isArray(input.advancePlanMonths) && input.advancePlanMonths.length > 0
      ? Array.from(
          new Set(
            input.advancePlanMonths
              .map((m) => Math.max(1, Math.min(24, Math.round(Number(m)))))
              .filter((n) => Number.isFinite(n))
          )
        ).sort((a, b) => a - b)
      : [...DEFAULT_ADVANCE_PLAN_MONTHS];

  const payload: PlatformSubscriptionSettings = {
    id: 'subscription',
    accountHolderName:
      !input.accountHolderName.trim() ||
      input.accountHolderName.trim() === 'HASSAN AYUB' ||
      input.accountHolderName.trim() === 'Hassan Ayuob'
        ? EASYPAISA_ACCOUNT_HOLDER
        : input.accountHolderName.trim(),
    easypaisaNumber: EASYPAISA_ACCOUNT_NUMBER,
    subscriptionPricePkr: Math.max(100, Math.min(100000, Math.round(Number(input.subscriptionPricePkr || 500)))),
    subscriptionDurationDays: Math.max(1, Math.min(365, Math.round(Number(input.subscriptionDurationDays || 30)))),
    freeTrialDays: Math.max(1, Math.min(90, Math.round(Number(input.freeTrialDays || 10)))),
    advancePlanMonths: monthsClean,
    autoSuspendEnabled: nextAutoSuspend,
    instructionsEn: input.instructionsEn.trim() || DEFAULT_PLATFORM_SUBSCRIPTION_SETTINGS.instructionsEn,
    instructionsUr: input.instructionsUr.trim() || DEFAULT_PLATFORM_SUBSCRIPTION_SETTINGS.instructionsUr,
    updatedAtUtc: nowUtc,
    updatedByUid: superAdmin.id,
    updatedByName: superAdmin.name,
  };

  const batch = writeBatch(db);
  batch.set(doc(db, 'platform_settings', 'subscription'), payload);
  const saLogId = `sa_${crypto.randomUUID()}`;
  batch.set(doc(db, 'super_admin_audit_logs', saLogId), {
    id: saLogId,
    actorUid: superAdmin.id,
    actorName: superAdmin.name,
    action: 'UPDATE_SUBSCRIPTION_SETTINGS',
    entityType: 'platform_settings',
    entityId: 'subscription',
    details: `Updated EasyPaisa (${payload.accountHolderName} / ${payload.easypaisaNumber || 'not set'}), Fee Rs. ${payload.subscriptionPricePkr}/${payload.subscriptionDurationDays}d, Trial ${payload.freeTrialDays}d, AutoSuspend=${nextAutoSuspend ? 'ON' : 'OFF'}`,
    createdAtUtc: nowUtc,
  });

  await withFirestoreRetry(() => batch.commit(), 1, 400).catch((err) =>
    handleFirestoreError(err, OperationType.WRITE, 'platform_settings/subscription')
  );
  return payload;
}

export async function compressPaymentReceiptImage(
  file: File
): Promise<{ dataUrl: string; fileName: string }> {
  if (!file.type.startsWith('image/')) {
    throw new Error('Please upload an image file (JPG, PNG, or WebP) of your payment receipt.');
  }
  if (file.size > 15 * 1024 * 1024) {
    throw new Error('Screenshot file is too large (max 15 MB before optimization).');
  }

  const rawDataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Failed to read screenshot file.'));
    reader.readAsDataURL(file);
  });

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('Invalid or corrupted image file.'));
    el.src = rawDataUrl;
  });

  const maxDim = 960;
  const scale = Math.min(1, maxDim / Math.max(img.width || 1, img.height || 1));
  const width = Math.max(1, Math.round(img.width * scale));
  const height = Math.max(1, Math.round(img.height * scale));

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Image processor unavailable.');
  ctx.drawImage(img, 0, 0, width, height);

  let out = canvas.toDataURL('image/webp', 0.72);
  if (!out.startsWith('data:image/webp')) {
    out = canvas.toDataURL('image/jpeg', 0.75);
  }
  if (out.length > 340_000) {
    out = canvas.toDataURL('image/jpeg', 0.55);
  }
  if (out.length > 340_000) {
    throw new Error('Receipt screenshot is too detailed to store. Please crop or use a smaller image.');
  }

  return { dataUrl: out, fileName: file.name };
}

export function subscribeShopNotifications(
  shopId: string,
  onData: (items: SubscriptionNotification[]) => void
): Unsubscribe {
  const path = `shops/${shopId}/subscription_notifications`;
  const q = query(collection(db, path), orderBy('createdAtUtc', 'desc'), limit(40));
  return onSnapshot(
    q,
    (snap) => {
      onData(snap.docs.map((d) => d.data() as SubscriptionNotification));
    },
    (err) => {
      console.warn('Subscription notifications listener error:', err);
    }
  );
}

export async function markSubscriptionNotificationRead(shopId: string, notifId: string): Promise<void> {
  await updateDoc(doc(db, 'shops', shopId, 'subscription_notifications', notifId), {
    read: true,
    readAtUtc: getUtcIsoNow(),
  }).catch(() => {});
}

export function triggerBrowserSubscriptionNotification(
  title: string,
  body: string,
  titleUr?: string,
  bodyUr?: string
): void {
  if (typeof window === 'undefined' || !('Notification' in window)) return;
  if (Notification.permission !== 'granted') return;
  try {
    const pushPayload = formatBilingualPushPayload({
      titleEn: title,
      titleUr,
      bodyEn: body,
      bodyUr,
      fallbackCategory: 'payment_pending',
    });

    new Notification(pushPayload.title, {
      body: pushPayload.body,
      icon: '/logo-192.webp',
      tag: `mc-sub-${pushPayload.titlePair.en}`,
      dir: 'auto',
    });
  } catch {
    // Ignore browser notification errors in restricted contexts
  }
}

export async function ensureShopSubscriptionReminders(
  shop: ShopDocument,
  existingNotifications: SubscriptionNotification[],
  isOwner: boolean
): Promise<void> {
  if (!isOwner) return;
  const evalRes = evaluateShopSubscription(shop);
  if (evalRes.isLegacyUnset || evalRes.isExpired || !evalRes.activeReminderMilestone) return;

  const cycleId = shop.subscriptionCycleId || `cycle_${evalRes.expiresAtMs}`;
  const milestone = evalRes.activeReminderMilestone;
  const notifId = `${cycleId}_${milestone}`;
  if (existingNotifications.some((n) => n.id === notifId)) {
    return;
  }

  const copy = URDU_REMINDER_MESSAGES[milestone];
  const nowUtc = getUtcIsoNow();
  const ensuredCopy = ensureBilingualNotificationPayload({
    type: milestone,
    titleEn: copy.titleEn,
    titleUr: copy.titleUr,
    messageEn: copy.messageEn,
    messageUr: copy.messageUr,
    fallbackCategory: 'payment_pending',
  });
  const payload: SubscriptionNotification = {
    id: notifId,
    shopId: shop.shopId,
    cycleId,
    milestone,
    titleEn: ensuredCopy.titleEn,
    titleUr: ensuredCopy.titleUr,
    messageEn: ensuredCopy.messageEn,
    messageUr: ensuredCopy.messageUr,
    remainingDays: evalRes.remainingDays,
    expiryDateUtc: evalRes.expiresAtUtc || nowUtc,
    expiryDatePkt: evalRes.expiresAtPkt,
    read: false,
    createdAtUtc: nowUtc,
  };

  await setDoc(doc(db, 'shops', shop.shopId, 'subscription_notifications', notifId), payload).catch(() => {});
  triggerBrowserSubscriptionNotification(
    `MUZAMMIL COLLECTION — ${ensuredCopy.titleEn}`,
    `${ensuredCopy.messageEn} (${evalRes.expiresAtPkt})`,
    `مزمل کلیکشن — ${ensuredCopy.titleUr}`,
    `${ensuredCopy.messageUr} (${evalRes.expiresAtPkt})`
  );
}

export async function submitOwnerSubscriptionPayment(
  shop: ShopDocument,
  owner: User,
  input: {
    paymentMethod?: string;
    transactionRef: string;
    trackingId?: string;
    senderPhone?: string;
    registeredPhone?: string;
    paymentDate: string;
    paymentTime?: string;
    months?: number;
    amount?: number;
    durationDays?: number;
    isAdvanceRenewal?: boolean;
    receiptImageUrl: string;
    receiptFileName?: string;
    notes?: string;
  }
): Promise<SubscriptionPayment> {
  if (owner.role !== 'owner') {
    throw new Error('Only the Shop Owner can submit a shop subscription payment. Employees cannot subscribe independently.');
  }
  const cleanRef = input.transactionRef.trim();
  if (cleanRef.length < 3) {
    throw new Error('Please enter a valid Easypaisa Transaction ID.');
  }
  const cleanTrackingId = (input.trackingId || '').trim();
  const cleanSender = (input.senderPhone || '').trim();
  const cleanRegisteredPhone = (input.registeredPhone || shop.ownerPhone || shop.phone || owner.phone || '').trim();
  const cfg = await fetchPlatformSubscriptionSettings().catch(() => DEFAULT_PLATFORM_SUBSCRIPTION_SETTINGS);
  const unitPrice = cfg.subscriptionPricePkr || SUBSCRIPTION_PRICE_PKR;
  const unitDays = cfg.subscriptionDurationDays || SUBSCRIPTION_DURATION_DAYS;

  const inferredMonths =
    input.months !== undefined
      ? Math.round(Number(input.months))
      : Math.max(1, Math.round(Number(input.amount ?? unitPrice) / unitPrice));
  if (!Number.isInteger(inferredMonths) || inferredMonths < 1 || inferredMonths > 24) {
    throw new Error('Subscription months must be a whole number between 1 and 24.');
  }

  const expectedAmount = inferredMonths * unitPrice;
  const amount = Math.round(Number(input.amount ?? expectedAmount));
  if (!Number.isFinite(amount) || amount !== expectedAmount) {
    throw new Error(`Payment amount for ${inferredMonths} month(s) must be Rs. ${expectedAmount.toLocaleString('en-PK')}.`);
  }
  const durationDays = Math.max(unitDays, inferredMonths * unitDays);

  const cleanReceiptUrl = (input.receiptImageUrl || '').trim();
  if (!cleanReceiptUrl || cleanReceiptUrl.length < 10) {
    throw new Error('Please upload your Payment Screenshot before submitting.');
  }
  if (cleanReceiptUrl.length > 350_000) {
    throw new Error('Receipt screenshot is too large. Please choose a smaller screenshot.');
  }

  // Deterministic Duplicate Transaction ID Protection (client pre-check + atomic database lock)
  const txKey = normalizeTransactionRefKey(cleanRef);
  const existingLock = await getDoc(doc(db, 'subscription_tx_locks', txKey)).catch(() => null);
  if (existingLock && existingLock.exists()) {
    throw new Error(
      `Duplicate Transaction ID (${cleanRef}): This Transaction ID has already been used. / ڈپلیکیٹ ٹرانزیکشن آئی ڈی: یہ ٹرانزیکشن آئی ڈی پہلے ہی جمع ہو چکی ہے۔`
    );
  }
  const shopPayments = await fetchShopSubscriptionPayments(shop.shopId, owner.id).catch(() => []);
  if (shopPayments.some((p) => normalizeTransactionRefKey(p.transactionRef || '') === txKey)) {
    throw new Error(
      `Duplicate Transaction ID (${cleanRef}): You have already submitted this Transaction ID. / ڈپلیکیٹ ٹرانزیکشن آئی ڈی: آپ یہ آئی ڈی پہلے ہی جمع کروا چکے ہیں۔`
    );
  }

  // Strictly Easypaisa ONLY
  const cleanMethod = 'Easypaisa';
  const nowMs = Date.now();
  const nowUtc = new Date(nowMs).toISOString();
  const pktNow = formatUtcToKarachi(nowUtc);
  const submissionTimePkt = pktNow.pktDisplay;
  const cleanPaymentDate = (input.paymentDate || pktNow.isoDate).trim();
  const cleanPaymentTime = (input.paymentTime || pktNow.timeStr.slice(0, 5)).trim();
  const existingExpiryMs = resolveShopExpiryMs(shop);
  const isAdvanceRenewal =
    Boolean(input.isAdvanceRenewal) ||
    inferredMonths > 1 ||
    (existingExpiryMs !== null && existingExpiryMs > nowMs && shop.subscriptionStatus === 'active');

  const paymentId = `subpay_${crypto.randomUUID().replace(/-/g, '').slice(0, 14)}`;
  const evtId = `subhist_${crypto.randomUUID().replace(/-/g, '').slice(0, 14)}`;
  const saNotifId = `pay_${paymentId}`;
  const ownerNotifId = `sub_${paymentId}_submitted`;

  const paymentDoc: SubscriptionPayment = {
    id: paymentId,
    shopId: shop.shopId,
    shopName: shop.name,
    shopCode: shop.shopCode || shop.inviteCode,
    ownerUid: shop.ownerUid,
    ...(shop.ownerId || owner.ownerId ? { ownerId: shop.ownerId || owner.ownerId } : {}),
    ownerName: shop.ownerName || owner.name,
    ownerEmail: shop.ownerEmail || owner.email,
    ...(cleanRegisteredPhone ? { registeredPhone: cleanRegisteredPhone } : {}),
    submittedByUid: owner.id,
    submittedByName: owner.name,
    months: inferredMonths,
    amount,
    durationDays,
    paymentMethod: cleanMethod,
    receiverPhone: cfg.easypaisaNumber || EASYPAISA_ACCOUNT_NUMBER,
    receiverAccountHolder: cfg.accountHolderName || EASYPAISA_ACCOUNT_HOLDER,
    transactionRef: cleanRef,
    trackingId: cleanTrackingId,
    normalizedRef: txKey,
    ...(cleanSender ? { senderPhone: cleanSender } : {}),
    paymentDate: cleanPaymentDate,
    paymentTime: cleanPaymentTime,
    isAdvanceRenewal,
    receiptImageUrl: cleanReceiptUrl,
    ...(input.receiptFileName ? { receiptFileName: input.receiptFileName.slice(0, 120) } : {}),
    notes: (input.notes || '').trim(),
    status: 'pending',
    submittedAtUtc: nowUtc,
    submittedAtPkt: submissionTimePkt,
  };

  const historyDoc: SubscriptionHistoryEvent = {
    id: evtId,
    shopId: shop.shopId,
    ownerUid: shop.ownerUid || owner.id,
    shopName: shop.name,
    eventType: 'payment_submitted',
    actorUid: owner.id,
    actorName: owner.name,
    actorRole: 'owner',
    previousStatus: shop.subscriptionStatus || 'free_trial',
    newStatus: 'payment_pending',
    amountPkr: amount,
    paymentId,
    notes: `${cleanMethod} (${isAdvanceRenewal ? 'Advance' : 'Monthly'} ${inferredMonths}m/${durationDays}d) | TID: ${cleanRef}${
      cleanTrackingId ? ` | Tracking: ${cleanTrackingId}` : ''
    }${cleanSender ? ` | Sender: ${cleanSender}` : ''} | Date: ${cleanPaymentDate} ${cleanPaymentTime}`,
    createdAtUtc: nowUtc,
  };

  const batch = writeBatch(db);
  batch.set(doc(db, 'subscription_tx_locks', txKey), {
    txKey,
    normalizedRef: txKey,
    paymentId,
    shopId: shop.shopId,
    ownerUid: shop.ownerUid || owner.id,
    amount,
    createdAtUtc: nowUtc,
  });
  batch.set(doc(db, 'subscription_payments', paymentId), paymentDoc);
  batch.update(doc(db, 'shops', shop.shopId), {
    subscriptionStatus: 'payment_pending',
    lastPaymentId: paymentId,
    lastPaymentSubmittedAtUtc: nowUtc,
    updatedAtUtc: nowUtc,
  });
  const submitYm = getPktYearMonthKey(nowMs);
  batch.set(
    doc(db, 'monthly_payment_cycles', `${shop.shopId}_${submitYm.cycleMonth}`),
    {
      id: `${shop.shopId}_${submitYm.cycleMonth}`,
      shopId: shop.shopId,
      shopName: shop.name,
      shopCode: shop.shopCode || shop.inviteCode || '',
      ownerUid: shop.ownerUid || owner.id,
      ownerName: shop.ownerName || owner.name,
      cycleMonth: submitYm.cycleMonth,
      cycleLabelEn: submitYm.labelEn,
      dueAmountPkr: amount,
      dueDateMs: existingExpiryMs || nowMs,
      dueDateUtc: existingExpiryMs ? new Date(existingExpiryMs).toISOString() : nowUtc,
      dueDatePkt: formatPktExpiryDisplay(existingExpiryMs),
      status: 'pending_verification',
      paymentId,
      updatedAtUtc: nowUtc,
    },
    { merge: true }
  );
  batch.set(doc(db, 'subscription_history', evtId), historyDoc);
  const ownerSubmitNotif = ensureBilingualNotificationPayload({
    type: 'payment_submitted',
    titleEn: `Payment Submitted — Rs. ${amount} (${inferredMonths} Month${inferredMonths > 1 ? 's' : ''})`,
    titleUr: `ادائیگی جمع ہو گئی — ${amount} روپے (${inferredMonths} ماہ)`,
    messageEn: `${PAYMENT_SUBMITTED_CONFIRM_EN} (TID: ${cleanRef})`,
    messageUr: `${PAYMENT_SUBMITTED_CONFIRM_UR} (ٹرانزیکشن آئی ڈی: ${cleanRef})`,
    fallbackCategory: 'payment_pending',
  });
  batch.set(doc(db, 'shops', shop.shopId, 'subscription_notifications', ownerNotifId), {
    id: ownerNotifId,
    shopId: shop.shopId,
    cycleId: shop.subscriptionCycleId || `pending_${paymentId}`,
    milestone: 'payment_submitted' as SubscriptionMilestone,
    titleEn: ownerSubmitNotif.titleEn,
    titleUr: ownerSubmitNotif.titleUr,
    messageEn: ownerSubmitNotif.messageEn,
    messageUr: ownerSubmitNotif.messageUr,
    remainingDays: existingExpiryMs && existingExpiryMs > nowMs ? diffPktCalendarDays(nowMs, existingExpiryMs) : 0,
    expiryDateUtc: existingExpiryMs ? new Date(existingExpiryMs).toISOString() : nowUtc,
    expiryDatePkt: formatPktExpiryDisplay(existingExpiryMs),
    read: false,
    createdAtUtc: nowUtc,
  });
  const saSubmitNotif = ensureBilingualNotificationPayload({
    type: 'payment_submitted',
    titleEn: `${isAdvanceRenewal ? 'Advance ' : ''}Subscription Payment — ${shop.name}`,
    titleUr: `${isAdvanceRenewal ? 'ایڈوانس ' : ''}نئی سبسکرپشن ادائیگی موصول — ${shop.name}`,
    messageEn: `${shop.ownerName || owner.name} submitted Rs. ${amount} (${inferredMonths}m / ${durationDays}d) via ${cleanMethod} (TID: ${cleanRef}${
      cleanTrackingId ? `, Tracking: ${cleanTrackingId}` : ''
    }).`,
    messageUr: `${shop.name} (${shop.ownerName || owner.name}) نے ${cleanMethod} کے ذریعے ${amount} روپے (${inferredMonths} ماہ) جمع کروائے ہیں۔ ٹرانزیکشن آئی ڈی: ${cleanRef}${
      cleanTrackingId ? ` | ٹریکنگ آئی ڈی: ${cleanTrackingId}` : ''
    }`,
    fallbackCategory: 'payment_pending',
  });
  batch.set(doc(db, 'super_admin_notifications', saNotifId), {
    id: saNotifId,
    notificationKey: saNotifId,
    type: 'payment_submitted',
    titleEn: saSubmitNotif.titleEn,
    titleUr: saSubmitNotif.titleUr,
    messageEn: saSubmitNotif.messageEn,
    messageUr: saSubmitNotif.messageUr,
    shopId: shop.shopId,
    shopName: shop.name,
    shopCode: shop.inviteCode || shop.shopCode,
    ownerName: shop.ownerName || owner.name,
    ownerEmail: shop.ownerEmail || owner.email,
    senderPhone: cleanSender,
    amount,
    paymentMethod: cleanMethod,
    transactionRef: cleanRef,
    trackingId: cleanTrackingId,
    paymentDate: `${cleanPaymentDate}${cleanPaymentTime ? ` ${cleanPaymentTime}` : ''}`,
    receiptImageUrl: cleanReceiptUrl,
    paymentId,
    submissionTimePkt,
    deliveryStatus: 'in_app_saved',
    deliveryDetails: 'Saved persistently in Super Admin Notification Center.',
    read: false,
    createdAtUtc: nowUtc,
  });

  try {
    await withFirestoreRetry(() => batch.commit(), 1, 400);
  } catch (err) {
    const msg = (err instanceof Error ? err.message : String(err)).toLowerCase();
    if (msg.includes('permission') || msg.includes('already-exists')) {
      throw new Error(
        `Duplicate Transaction ID (${cleanRef}): This Transaction ID has already been submitted. / ڈپلیکیٹ ٹرانزیکشن آئی ڈی: یہ ٹرانزیکشن آئی ڈی پہلے ہی استعمال ہو چکی ہے۔`
      );
    }
    handleFirestoreError(err, OperationType.WRITE, `subscription_payments/${paymentId}`);
  }

  return paymentDoc;
}

export async function fetchShopSubscriptionPayments(
  shopId: string,
  ownerUid?: string
): Promise<SubscriptionPayment[]> {
  try {
    const q = ownerUid
      ? query(
          collection(db, 'subscription_payments'),
          where('shopId', '==', shopId),
          where('ownerUid', '==', ownerUid),
          limit(100)
        )
      : query(collection(db, 'subscription_payments'), where('shopId', '==', shopId), limit(100));
    const snap = await withFirestoreRetry(() => getDocs(q), 2, 400);
    return snap.docs
      .map((d) => d.data() as SubscriptionPayment)
      .sort((a, b) => (b.submittedAtUtc || '').localeCompare(a.submittedAtUtc || ''));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'subscription_payments');
  }
}

export async function fetchShopSubscriptionHistory(
  shopId: string,
  ownerUid?: string
): Promise<SubscriptionHistoryEvent[]> {
  try {
    const q = ownerUid
      ? query(
          collection(db, 'subscription_history'),
          where('shopId', '==', shopId),
          where('ownerUid', '==', ownerUid),
          limit(120)
        )
      : query(collection(db, 'subscription_history'), where('shopId', '==', shopId), limit(120));
    const snap = await withFirestoreRetry(() => getDocs(q), 2, 400);
    return snap.docs
      .map((d) => d.data() as SubscriptionHistoryEvent)
      .sort((a, b) => (b.createdAtUtc || '').localeCompare(a.createdAtUtc || ''));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'subscription_history');
  }
}

// ── SUPER ADMIN CONTROLS (Primary Exclusive vs Authorized Secondary) ──
function assertPaymentManagerSuperAdmin(user: User): void {
  if (!hasSuperAdminPermission(user, 'canManagePayments')) {
    throw new Error('Forbidden: Subscription & payment management requires Super Admin permission.');
  }
}

function assertPrimarySuperAdminOnly(user: User): void {
  if (!isPrimarySuperAdminUser(user)) {
    throw new Error('Restricted: Only the Primary Super Admin can approve or grant Extra Payment Time.');
  }
}

function assertSuperAdmin(user: User): void {
  assertPaymentManagerSuperAdmin(user);
}

export interface SuperAdminSubscriptionOverview {
  payments: SubscriptionPayment[];
  history: SubscriptionHistoryEvent[];
  auditLogs: Array<{
    id: string;
    actorUid: string;
    actorName: string;
    action: string;
    entityType: string;
    entityId: string;
    details: string;
    createdAtUtc: string;
  }>;
  settings: PlatformSubscriptionSettings;
}

export async function fetchSuperAdminSubscriptionOverview(
  superAdmin: User
): Promise<SuperAdminSubscriptionOverview> {
  assertSuperAdmin(superAdmin);
  try {
    const [paySnap, histSnap, logSnap, cfg] = await withFirestoreRetry(
      () =>
        Promise.all([
          getDocs(query(collection(db, 'subscription_payments'), limit(300))),
          getDocs(query(collection(db, 'subscription_history'), limit(300))),
          getDocs(query(collection(db, 'super_admin_audit_logs'), limit(200))),
          fetchPlatformSubscriptionSettings(),
        ]),
      2,
      400
    );

    return {
      payments: paySnap.docs
        .map((d) => d.data() as SubscriptionPayment)
        .sort((a, b) => (b.submittedAtUtc || '').localeCompare(a.submittedAtUtc || '')),
      history: histSnap.docs
        .map((d) => d.data() as SubscriptionHistoryEvent)
        .sort((a, b) => (b.createdAtUtc || '').localeCompare(a.createdAtUtc || '')),
      auditLogs: logSnap.docs
        .map((d) => d.data() as SuperAdminSubscriptionOverview['auditLogs'][number])
        .sort((a, b) => (b.createdAtUtc || '').localeCompare(a.createdAtUtc || '')),
      settings: cfg,
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'subscription_payments');
  }
}

export async function superAdminApprovePayment(
  superAdmin: User,
  payment: SubscriptionPayment,
  shop: ShopDocument,
  durationOrOpts?: number | { durationDaysOverride?: number; adminRemarks?: string }
): Promise<{ newExpiryMs: number; newExpiryUtc: string }> {
  assertSuperAdmin(superAdmin);
  if (payment.status !== 'pending') {
    throw new Error('This payment request has already been reviewed and cannot be approved twice.');
  }

  const durationDaysOverride =
    typeof durationOrOpts === 'number' ? durationOrOpts : durationOrOpts?.durationDaysOverride;
  const adminRemarks =
    typeof durationOrOpts === 'object' ? (durationOrOpts?.adminRemarks || '').trim() : '';

  const payRef = doc(db, 'subscription_payments', payment.id);
  const shopRef = doc(db, 'shops', shop.shopId);

  try {
    return await withFirestoreRetry(
      () =>
        runTransaction(db, async (tx) => {
          const [livePaySnap, liveShopSnap] = await Promise.all([tx.get(payRef), tx.get(shopRef)]);
          if (!livePaySnap.exists()) {
            throw new Error('Payment request record does not exist.');
          }
          const livePay = livePaySnap.data() as SubscriptionPayment;
          if (livePay.status !== 'pending') {
            throw new Error('This payment request has already been reviewed and cannot be approved twice.');
          }
          const liveShop = liveShopSnap.exists() ? (liveShopSnap.data() as ShopDocument) : shop;

          const nowMs = Date.now();
          const nowUtc = new Date(nowMs).toISOString();
          const existingMs = resolveShopExpiryMs(liveShop);
          const addDays = Math.max(
            1,
            Math.round(durationDaysOverride || livePay.durationDays || SUBSCRIPTION_DURATION_DAYS)
          );
          const newExpiryMs = extendExpiryFromMs(existingMs, nowMs, addDays);
          const newExpiryUtc = new Date(newExpiryMs).toISOString();
          const newExpiryPkt = formatPktExpiryDisplay(newExpiryMs);
          const cycleId = `sub_${newExpiryMs}`;

          const histId = `subhist_${crypto.randomUUID().replace(/-/g, '').slice(0, 14)}`;
          const saLogId = `sa_${crypto.randomUUID()}`;
          const notifId = `${cycleId}_renewal_approved_${payment.id}`;

          tx.update(payRef, {
            status: 'approved',
            ...(adminRemarks ? { adminRemarks } : {}),
            reviewedAtUtc: nowUtc,
            reviewedByUid: superAdmin.id,
            reviewedByName: superAdmin.name,
            appliedBaseExpiryUtc: existingMs ? new Date(existingMs).toISOString() : nowUtc,
            newExpiryUtc,
            newExpiryMs,
          });

          tx.update(shopRef, {
            status: 'active',
            manuallyLocked: false,
            manualLockReason: '',
            extraTimeActive: false,
            subscriptionStatus: 'active',
            subscriptionExpiresAt: Timestamp.fromMillis(newExpiryMs),
            subscriptionExpiresAtMs: newExpiryMs,
            subscriptionExpiresAtUtc: newExpiryUtc,
            subscriptionCycleId: cycleId,
            subscriptionPlanAmount: livePay.amount || SUBSCRIPTION_PRICE_PKR,
            lastSubscriptionApprovedAtUtc: nowUtc,
            updatedAtUtc: nowUtc,
          });
          const payYm = getPktYearMonthKey(nowMs);
          tx.set(
            doc(db, 'monthly_payment_cycles', `${liveShop.shopId}_${payYm.cycleMonth}`),
            {
              id: `${liveShop.shopId}_${payYm.cycleMonth}`,
              shopId: liveShop.shopId,
              shopName: liveShop.name,
              shopCode: liveShop.shopCode || liveShop.inviteCode || '',
              ownerUid: liveShop.ownerUid,
              ownerName: liveShop.ownerName || liveShop.name,
              cycleMonth: payYm.cycleMonth,
              cycleLabelEn: payYm.labelEn,
              dueAmountPkr: livePay.amount || SUBSCRIPTION_PRICE_PKR,
              paidAmountPkr: livePay.amount || SUBSCRIPTION_PRICE_PKR,
              dueDateMs: existingMs || nowMs,
              dueDateUtc: existingMs ? new Date(existingMs).toISOString() : nowUtc,
              dueDatePkt: formatPktExpiryDisplay(existingMs),
              status: 'paid',
              paymentId: payment.id,
              paidAtUtc: nowUtc,
              updatedAtUtc: nowUtc,
            },
            { merge: true }
          );

          const approveNotif = ensureBilingualNotificationPayload({
            type: 'renewal_approved',
            titleEn: `Subscription Approved & Activated (+${addDays} Days)`,
            titleUr: 'سبسکرپشن منظور ہو گئی ہے',
            messageEn: `${APPROVAL_SUCCESS_EN} (Rs. ${livePay.amount} approved by Malik Hassan Ayub — Active until ${newExpiryPkt})${
              adminRemarks ? ` | Remarks: ${adminRemarks}` : ''
            }`,
            messageUr: `${APPROVAL_SUCCESS_UR} (Rs. ${livePay.amount} منظور — نئی آخری تاریخ: ${newExpiryPkt})${
              adminRemarks ? ` | ریمارکس: ${adminRemarks}` : ''
            }`,
            fallbackCategory: 'payment_successful',
          });
          tx.set(doc(db, 'shops', liveShop.shopId, 'subscription_notifications', notifId), {
            id: notifId,
            shopId: liveShop.shopId,
            cycleId,
            milestone: 'renewal_approved' as SubscriptionMilestone,
            titleEn: approveNotif.titleEn,
            titleUr: approveNotif.titleUr,
            messageEn: approveNotif.messageEn,
            messageUr: approveNotif.messageUr,
            remainingDays: diffPktCalendarDays(nowMs, newExpiryMs),
            expiryDateUtc: newExpiryUtc,
            expiryDatePkt: newExpiryPkt,
            read: false,
            createdAtUtc: nowUtc,
          });

          tx.set(doc(db, 'subscription_history', histId), {
            id: histId,
            shopId: liveShop.shopId,
            ownerUid: liveShop.ownerUid,
            shopName: liveShop.name,
            eventType: 'payment_approved',
            actorUid: superAdmin.id,
            actorName: superAdmin.name,
            actorRole: 'super_admin',
            previousStatus: liveShop.subscriptionStatus || 'payment_pending',
            newStatus: 'active',
            previousExpiryUtc: existingMs ? new Date(existingMs).toISOString() : undefined,
            newExpiryUtc,
            daysAdded: addDays,
            amountPkr: livePay.amount,
            paymentId: payment.id,
            notes: `Approved Rs. ${livePay.amount} (${livePay.paymentMethod} TID: ${livePay.transactionRef}${
              livePay.trackingId ? ` | Tracking: ${livePay.trackingId}` : ''
            }) until ${newExpiryPkt}${adminRemarks ? ` | Remarks: ${adminRemarks}` : ''}`,
            createdAtUtc: nowUtc,
          });

          tx.set(doc(db, 'super_admin_audit_logs', saLogId), {
            id: saLogId,
            actorUid: superAdmin.id,
            actorName: superAdmin.name,
            action: 'APPROVE_SUBSCRIPTION_PAYMENT',
            entityType: 'subscription_payment',
            entityId: payment.id,
            details: `Approved payment ${payment.id} (Rs. ${livePay.amount}) for shop "${liveShop.name}" (${liveShop.shopId}); extended +${addDays} days to ${newExpiryPkt}`,
            createdAtUtc: nowUtc,
          });

          return { newExpiryMs, newExpiryUtc };
        }),
      1,
      400
    );
  } catch (err) {
    if (err instanceof Error && err.message.includes('cannot be approved twice')) {
      throw err;
    }
    handleFirestoreError(err, OperationType.WRITE, `subscription_payments/${payment.id}`);
  }
}

export async function superAdminFreeActivateShop(
  superAdmin: User,
  shop: ShopDocument,
  days = SUBSCRIPTION_DURATION_DAYS,
  reason = ''
): Promise<{ newExpiryMs: number; newExpiryUtc: string }> {
  assertSuperAdmin(superAdmin);
  const safeDays = Math.max(1, Math.min(3650, Math.round(Number(days || SUBSCRIPTION_DURATION_DAYS))));
  const nowMs = Date.now();
  const nowUtc = new Date(nowMs).toISOString();
  const existingMs = resolveShopExpiryMs(shop);
  const newExpiryMs = extendExpiryFromMs(existingMs, nowMs, safeDays);
  const newExpiryUtc = new Date(newExpiryMs).toISOString();
  const newExpiryPkt = formatPktExpiryDisplay(newExpiryMs);
  const cycleId = `free_${newExpiryMs}`;
  const cleanReason = reason.trim() || `Free Activation (+${safeDays} days) granted by Super Admin Malik Hassan Ayub`;

  const histId = `subhist_${crypto.randomUUID().replace(/-/g, '').slice(0, 14)}`;
  const saLogId = `sa_${crypto.randomUUID()}`;
  const notifId = `${cycleId}_free_activation`;

  const batch = writeBatch(db);
  batch.update(doc(db, 'shops', shop.shopId), {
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

  const freeNotif = ensureBilingualNotificationPayload({
    type: 'free_activation',
    titleEn: `Free Activation Approved (+${safeDays} Days)`,
    titleUr: `بغیر فیس مفت منظوری (+${safeDays} دن)`,
    messageEn: `${APPROVAL_SUCCESS_EN} (Free Activation +${safeDays} days until ${newExpiryPkt})`,
    messageUr: `${APPROVAL_SUCCESS_UR} (مفت منظوری +${safeDays} دن — آخری تاریخ: ${newExpiryPkt})`,
    fallbackCategory: 'account_approved',
  });
  batch.set(doc(db, 'shops', shop.shopId, 'subscription_notifications', notifId), {
    id: notifId,
    shopId: shop.shopId,
    cycleId,
    milestone: 'free_activation' as SubscriptionMilestone,
    titleEn: freeNotif.titleEn,
    titleUr: freeNotif.titleUr,
    messageEn: freeNotif.messageEn,
    messageUr: freeNotif.messageUr,
    remainingDays: diffPktCalendarDays(nowMs, newExpiryMs),
    expiryDateUtc: newExpiryUtc,
    expiryDatePkt: newExpiryPkt,
    read: false,
    createdAtUtc: nowUtc,
  });

  batch.set(doc(db, 'subscription_history', histId), {
    id: histId,
    shopId: shop.shopId,
    ownerUid: shop.ownerUid,
    shopName: shop.name,
    eventType: 'free_activation',
    actorUid: superAdmin.id,
    actorName: superAdmin.name,
    actorRole: 'super_admin',
    previousStatus: shop.subscriptionStatus || 'free_trial',
    newStatus: 'active',
    previousExpiryUtc: existingMs ? new Date(existingMs).toISOString() : undefined,
    newExpiryUtc,
    daysAdded: safeDays,
    amountPkr: 0,
    notes: cleanReason,
    createdAtUtc: nowUtc,
  });

  batch.set(doc(db, 'super_admin_audit_logs', saLogId), {
    id: saLogId,
    actorUid: superAdmin.id,
    actorName: superAdmin.name,
    action: 'SUBSCRIPTION_FREE_ACTIVATION',
    entityType: 'shop',
    entityId: shop.shopId,
    details: `Free Activation (+${safeDays}d) for shop "${shop.name}" (${shop.shopId}) until ${newExpiryPkt} | ${cleanReason}`,
    createdAtUtc: nowUtc,
  });

  await withFirestoreRetry(() => batch.commit(), 1, 400).catch((err) =>
    handleFirestoreError(err, OperationType.UPDATE, `shops/${shop.shopId}`)
  );

  return { newExpiryMs, newExpiryUtc };
}

export async function superAdminRejectPayment(
  superAdmin: User,
  payment: SubscriptionPayment,
  shop: ShopDocument,
  reason: string
): Promise<void> {
  assertSuperAdmin(superAdmin);
  if (payment.status !== 'pending') {
    throw new Error('Only pending payments can be rejected.');
  }
  const cleanReason = reason.trim() || 'Transaction ID, Tracking ID, or screenshot could not be verified.';
  const payRef = doc(db, 'subscription_payments', payment.id);
  const shopRef = doc(db, 'shops', shop.shopId);

  try {
    await withFirestoreRetry(
      () =>
        runTransaction(db, async (tx) => {
          const [livePaySnap, liveShopSnap] = await Promise.all([tx.get(payRef), tx.get(shopRef)]);
          if (!livePaySnap.exists()) {
            throw new Error('Payment request record does not exist.');
          }
          const livePay = livePaySnap.data() as SubscriptionPayment;
          if (livePay.status !== 'pending') {
            throw new Error('Only pending payments can be rejected.');
          }
          const liveShop = liveShopSnap.exists() ? (liveShopSnap.data() as ShopDocument) : shop;

          const nowMs = Date.now();
          const nowUtc = new Date(nowMs).toISOString();
          const existingMs = resolveShopExpiryMs(liveShop);
          const existingPkt = formatPktExpiryDisplay(existingMs);
          const cycleId = liveShop.subscriptionCycleId || `cycle_${existingMs || nowMs}`;

          const histId = `subhist_${crypto.randomUUID().replace(/-/g, '').slice(0, 14)}`;
          const saLogId = `sa_${crypto.randomUUID()}`;
          const notifId = `${cycleId}_payment_rejected_${payment.id}`;

          // Record and screenshot are permanently preserved; only status & rejectionReason updated
          tx.update(payRef, {
            status: 'rejected',
            rejectionReason: cleanReason,
            reviewedAtUtc: nowUtc,
            reviewedByUid: superAdmin.id,
            reviewedByName: superAdmin.name,
          });

          tx.update(shopRef, {
            subscriptionStatus: 'payment_rejected',
            updatedAtUtc: nowUtc,
          });

          const rejectNotif = ensureBilingualNotificationPayload({
            type: 'payment_rejected',
            titleEn: 'Payment Rejected',
            titleUr: 'ادائیگی مسترد ہو گئی ہے',
            messageEn: `Your Rs. ${livePay.amount} payment was rejected. Reason: ${cleanReason}. Please submit a new payment request with valid details and screenshot.`,
            messageUr: `آپ کی Rs. ${livePay.amount} کی ادائیگی مسترد ہو گئی ہے۔ وجہ: ${cleanReason}۔ براہِ کرم درست تفصیلات اور اسکرین شاٹ کے ساتھ نئی درخواست جمع کروائیں۔`,
            fallbackCategory: 'account_rejected',
          });
          tx.set(doc(db, 'shops', liveShop.shopId, 'subscription_notifications', notifId), {
            id: notifId,
            shopId: liveShop.shopId,
            cycleId,
            milestone: 'payment_rejected' as SubscriptionMilestone,
            titleEn: rejectNotif.titleEn,
            titleUr: rejectNotif.titleUr,
            messageEn: rejectNotif.messageEn,
            messageUr: rejectNotif.messageUr,
            remainingDays: existingMs && existingMs > nowMs ? diffPktCalendarDays(nowMs, existingMs) : 0,
            expiryDateUtc: existingMs ? new Date(existingMs).toISOString() : nowUtc,
            expiryDatePkt: existingPkt,
            read: false,
            createdAtUtc: nowUtc,
          });

          tx.set(doc(db, 'subscription_history', histId), {
            id: histId,
            shopId: liveShop.shopId,
            ownerUid: liveShop.ownerUid,
            shopName: liveShop.name,
            eventType: 'payment_rejected',
            actorUid: superAdmin.id,
            actorName: superAdmin.name,
            actorRole: 'super_admin',
            previousStatus: liveShop.subscriptionStatus || 'payment_pending',
            newStatus: 'payment_rejected',
            amountPkr: livePay.amount,
            paymentId: payment.id,
            notes: cleanReason,
            createdAtUtc: nowUtc,
          });

          tx.set(doc(db, 'super_admin_audit_logs', saLogId), {
            id: saLogId,
            actorUid: superAdmin.id,
            actorName: superAdmin.name,
            action: 'REJECT_SUBSCRIPTION_PAYMENT',
            entityType: 'subscription_payment',
            entityId: payment.id,
            details: `Rejected payment ${payment.id} for shop "${liveShop.name}" (${liveShop.shopId}): ${cleanReason}`,
            createdAtUtc: nowUtc,
          });
        }),
      1,
      400
    );
  } catch (err) {
    if (err instanceof Error && err.message.includes('Only pending payments can be rejected')) {
      throw err;
    }
    handleFirestoreError(err, OperationType.WRITE, `subscription_payments/${payment.id}`);
  }
}

export type SuperAdminShopEmergencyAction =
  | 'manual_lock'
  | 'manual_unlock'
  | 'extend_30_days'
  | 'add_extra_days'
  | 'suspend_shop'
  | 'restore_shop';

export async function superAdminManageShopSubscription(
  superAdmin: User,
  shop: ShopDocument,
  action: SuperAdminShopEmergencyAction,
  opts?: { extraDays?: number; reason?: string }
): Promise<void> {
  if (action === 'add_extra_days') {
    assertPrimarySuperAdminOnly(superAdmin);
  } else if (action === 'manual_lock' || action === 'suspend_shop' || action === 'manual_unlock' || action === 'restore_shop') {
    if (!hasSuperAdminPermission(superAdmin, 'canSuspendShops') && !hasSuperAdminPermission(superAdmin, 'canManagePayments')) {
      throw new Error('Forbidden: Insufficient Super Admin permission to suspend or restore shops.');
    }
  } else {
    assertSuperAdmin(superAdmin);
  }

  const nowMs = Date.now();
  const nowUtc = new Date(nowMs).toISOString();
  const existingMs = resolveShopExpiryMs(shop);
  const cleanReason = (opts?.reason || '').trim();
  const shopPatch: Record<string, unknown> = { updatedAtUtc: nowUtc };

  let newStatus: ShopSubscriptionStatus = shop.subscriptionStatus || 'free_trial';
  let newExpiryMs = existingMs;
  let daysAdded: number | undefined;
  let milestone: SubscriptionMilestone = 'subscription_extended';
  let titleEn = 'Subscription Updated';
  let titleUr = 'سبسکرپشن اپ ڈیٹ';
  let messageEn = '';
  let messageUr = '';

  if (action === 'manual_lock' || action === 'suspend_shop') {
    newStatus = 'manually_suspended';
    shopPatch.manuallyLocked = true;
    shopPatch.subscriptionStatus = 'manually_suspended';
    shopPatch.manualLockReason = cleanReason || 'Suspended by Super Admin Malik Hassan Ayub';
    if (action === 'suspend_shop') {
      shopPatch.status = 'suspended';
    }
    milestone = 'shop_locked';
    titleEn = action === 'suspend_shop' ? 'Shop Suspended' : 'Shop Manually Locked';
    titleUr = 'دکان عارضی طور پر بند';
    messageEn = `${MANUALLY_SUSPENDED_LOCK_EN}${cleanReason ? ` (${cleanReason})` : ''}`;
    messageUr = `${MANUALLY_SUSPENDED_LOCK_UR}${cleanReason ? ` (${cleanReason})` : ''}`;
  } else if (action === 'manual_unlock' || action === 'restore_shop') {
    const ensuredExpiryMs = existingMs && existingMs > nowMs ? existingMs : nowMs + (opts?.extraDays || 7) * DAY_MS;
    newExpiryMs = ensuredExpiryMs;
    newStatus = 'active';
    shopPatch.status = 'active';
    shopPatch.manuallyLocked = false;
    shopPatch.manualLockReason = '';
    shopPatch.subscriptionStatus = 'active';
    shopPatch.subscriptionExpiresAt = Timestamp.fromMillis(ensuredExpiryMs);
    shopPatch.subscriptionExpiresAtMs = ensuredExpiryMs;
    shopPatch.subscriptionExpiresAtUtc = new Date(ensuredExpiryMs).toISOString();
    shopPatch.subscriptionCycleId = `unlock_${ensuredExpiryMs}`;
    milestone = 'shop_unlocked';
    titleEn = action === 'restore_shop' ? 'Shop Restored' : 'Shop Manually Unlocked';
    titleUr = 'دکان دوبارہ فعال';
    messageEn = `Your shop has been unlocked and restored by Super Admin Malik Hassan Ayub until ${formatPktExpiryDisplay(ensuredExpiryMs)}.`;
    messageUr = `آپ کی دکان ایڈمن مالک حسن ایوب کی طرف سے دوبارہ فعال کر دی گئی ہے۔ مدت: ${formatPktExpiryDisplay(ensuredExpiryMs)}`;
  } else if (action === 'extend_30_days' || action === 'add_extra_days') {
    const addDays =
      action === 'extend_30_days'
        ? SUBSCRIPTION_DURATION_DAYS
        : Math.max(1, Math.min(3650, Math.floor(Number(opts?.extraDays || 1))));
    daysAdded = addDays;
    newExpiryMs = extendExpiryFromMs(existingMs, nowMs, addDays);
    newStatus = 'active';
    shopPatch.status = 'active';
    shopPatch.manuallyLocked = false;
    shopPatch.manualLockReason = '';
    shopPatch.subscriptionStatus = 'active';
    shopPatch.subscriptionExpiresAt = Timestamp.fromMillis(newExpiryMs);
    shopPatch.subscriptionExpiresAtMs = newExpiryMs;
    shopPatch.subscriptionExpiresAtUtc = new Date(newExpiryMs).toISOString();
    shopPatch.subscriptionCycleId = `ext_${newExpiryMs}`;
    milestone = 'subscription_extended';
    titleEn = `Extended +${addDays} Days`;
    titleUr = `سبسکرپشن میں ${addDays} دن کا اضافہ`;
    messageEn = `Super Admin Malik Hassan Ayub added +${addDays} days to your shop subscription. New expiry: ${formatPktExpiryDisplay(newExpiryMs)}.`;
    messageUr = `ایڈمن مالک حسن ایوب نے آپ کی دکان کی سبسکرپشن میں ${addDays} دن کا اضافہ کر دیا ہے۔ نئی آخری تاریخ: ${formatPktExpiryDisplay(newExpiryMs)}`;
  }

  const histId = `subhist_${crypto.randomUUID().replace(/-/g, '').slice(0, 14)}`;
  const saLogId = `sa_${crypto.randomUUID()}`;
  const notifId = `admin_${action}_${nowMs}`;
  const resolvedExpiryUtc = newExpiryMs ? new Date(newExpiryMs).toISOString() : nowUtc;
  const resolvedExpiryPkt = formatPktExpiryDisplay(newExpiryMs);

  const batch = writeBatch(db);
  batch.update(doc(db, 'shops', shop.shopId), shopPatch);
  const mgmtNotif = ensureBilingualNotificationPayload({
    type: milestone,
    titleEn,
    titleUr,
    messageEn,
    messageUr,
    fallbackCategory: 'shop_activity',
  });
  batch.set(doc(db, 'shops', shop.shopId, 'subscription_notifications', notifId), {
    id: notifId,
    shopId: shop.shopId,
    cycleId: String(shopPatch.subscriptionCycleId || shop.subscriptionCycleId || `cycle_${nowMs}`),
    milestone,
    titleEn: mgmtNotif.titleEn,
    titleUr: mgmtNotif.titleUr,
    messageEn: mgmtNotif.messageEn,
    messageUr: mgmtNotif.messageUr,
    remainingDays: newExpiryMs && newExpiryMs > nowMs ? diffPktCalendarDays(nowMs, newExpiryMs) : 0,
    expiryDateUtc: resolvedExpiryUtc,
    expiryDatePkt: resolvedExpiryPkt,
    read: false,
    createdAtUtc: nowUtc,
  });
  batch.set(doc(db, 'subscription_history', histId), {
    id: histId,
    shopId: shop.shopId,
    ownerUid: shop.ownerUid,
    shopName: shop.name,
    eventType: action,
    actorUid: superAdmin.id,
    actorName: superAdmin.name,
    actorRole: 'super_admin',
    previousStatus: shop.subscriptionStatus || 'free_trial',
    newStatus,
    previousExpiryUtc: existingMs ? new Date(existingMs).toISOString() : undefined,
    newExpiryUtc: newExpiryMs ? new Date(newExpiryMs).toISOString() : undefined,
    daysAdded,
    notes: cleanReason || titleEn,
    createdAtUtc: nowUtc,
  });
  batch.set(doc(db, 'super_admin_audit_logs', saLogId), {
    id: saLogId,
    actorUid: superAdmin.id,
    actorName: superAdmin.name,
    action: `SUBSCRIPTION_${action.toUpperCase()}`,
    entityType: 'shop',
    entityId: shop.shopId,
    details: `${titleEn} for shop "${shop.name}" (${shop.shopId}) -> ${resolvedExpiryPkt}${cleanReason ? ` | ${cleanReason}` : ''}`,
    createdAtUtc: nowUtc,
  });

  await withFirestoreRetry(() => batch.commit(), 1, 400).catch((err) =>
    handleFirestoreError(err, OperationType.UPDATE, `shops/${shop.shopId}`)
  );
}

// ── Persistent Super Admin Notifications, 20-Payment Milestone & Web Push Configuration ──
import { getMessaging, getToken, isSupported as isMessagingSupported } from 'firebase/messaging';
import { firebaseApp } from './firebase';
import type {
  PlatformNotificationSettings,
  PlatformPaymentStats,
  SuperAdminNotification,
} from '../types';

export const DEFAULT_NOTIFICATION_SETTINGS: PlatformNotificationSettings = {
  id: 'notifications',
  webPushVapidKey: '',
  enableBrowserPush: true,
  enableSoundAlert: true,
  updatedAtUtc: '',
};

export function subscribeSuperAdminNotifications(
  onData: (items: SuperAdminNotification[]) => void
): Unsubscribe {
  const q = query(
    collection(db, 'super_admin_notifications'),
    orderBy('createdAtUtc', 'desc'),
    limit(150)
  );
  return onSnapshot(
    q,
    (snap) => {
      onData(snap.docs.map((d) => d.data() as SuperAdminNotification));
    },
    (err) => {
      console.warn('Super Admin notifications listener error:', err);
    }
  );
}

export async function fetchSuperAdminNotifications(superAdmin: User): Promise<SuperAdminNotification[]> {
  assertSuperAdmin(superAdmin);
  try {
    const snap = await withFirestoreRetry(
      () =>
        getDocs(
          query(collection(db, 'super_admin_notifications'), orderBy('createdAtUtc', 'desc'), limit(150))
        ),
      1,
      350
    );
    return snap.docs.map((d) => d.data() as SuperAdminNotification);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'super_admin_notifications');
  }
}

export async function markSuperAdminNotificationRead(superAdmin: User, notifId: string): Promise<void> {
  assertSuperAdmin(superAdmin);
  await updateDoc(doc(db, 'super_admin_notifications', notifId), {
    read: true,
    readAtUtc: getUtcIsoNow(),
  }).catch(() => {});
}

export async function markAllSuperAdminNotificationsRead(
  superAdmin: User,
  items: SuperAdminNotification[]
): Promise<void> {
  assertSuperAdmin(superAdmin);
  const unread = items.filter((n) => !n.read);
  if (unread.length === 0) return;
  const nowUtc = getUtcIsoNow();
  const batch = writeBatch(db);
  for (const item of unread.slice(0, 400)) {
    batch.update(doc(db, 'super_admin_notifications', item.id), {
      read: true,
      readAtUtc: nowUtc,
    });
  }
  await batch.commit().catch(() => {});
}

export interface ReconciledPaymentStats {
  totalUniquePayments: number;
  pendingCount: number;
  approvedCount: number;
  rejectedCount: number;
  todayPktDate: string;
  todayCount: number;
  currentBatchProgress: number;
  milestonesReached: number;
}

export async function reconcileSuperAdminPaymentAlertsAndStats(
  superAdmin: User,
  payments: SubscriptionPayment[],
  existingNotifications: SuperAdminNotification[]
): Promise<ReconciledPaymentStats> {
  assertSuperAdmin(superAdmin);
  const todayPktDate = formatUtcToKarachi(new Date()).isoDate;
  const uniqueMap = new Map<string, SubscriptionPayment>();
  for (const p of payments) {
    const key = p.normalizedRef || normalizeTransactionRefKey(p.transactionRef || p.id);
    if (!uniqueMap.has(key)) {
      uniqueMap.set(key, p);
    }
  }
  const uniqueList = Array.from(uniqueMap.values());
  const totalUniquePayments = uniqueList.length;
  const pendingCount = payments.filter((p) => p.status === 'pending').length;
  const approvedCount = payments.filter((p) => p.status === 'approved').length;
  const rejectedCount = payments.filter((p) => p.status === 'rejected').length;
  const todayCount = uniqueList.filter(
    (p) => formatUtcToKarachi(p.submittedAtUtc || new Date()).isoDate === todayPktDate
  ).length;
  const milestonesReached = Math.floor(totalUniquePayments / 20);
  const currentBatchProgress = totalUniquePayments % 20;

  const existingIds = new Set(existingNotifications.map((n) => n.id));
  const nowUtc = getUtcIsoNow();
  const nowPkt = formatUtcToKarachi(nowUtc).pktDisplay;
  const batch = writeBatch(db);
  let writes = 0;

  // Backfill any missing persistent payment alert cleanly (idempotent)
  for (const pay of payments.slice(0, 60)) {
    const notifId = `pay_${pay.id}`;
    if (!existingIds.has(notifId)) {
      existingIds.add(notifId);
      const backfillNotif = ensureBilingualNotificationPayload({
        type: 'payment_submitted',
        titleEn: `New Subscription Payment — ${pay.shopName}`,
        titleUr: `نئی سبسکرپشن ادائیگی موصول — ${pay.shopName}`,
        messageEn: `${pay.ownerName} submitted Rs. ${pay.amount} via ${pay.paymentMethod} (TID: ${pay.transactionRef}).`,
        messageUr: `${pay.shopName} (${pay.ownerName}) نے ${pay.paymentMethod} کے ذریعے ${pay.amount} روپے جمع کروائے ہیں۔ ٹرانزیکشن آئی ڈی: ${pay.transactionRef}`,
        fallbackCategory: 'payment_pending',
      });
      batch.set(doc(db, 'super_admin_notifications', notifId), {
        id: notifId,
        notificationKey: notifId,
        type: 'payment_submitted',
        titleEn: backfillNotif.titleEn,
        titleUr: backfillNotif.titleUr,
        messageEn: backfillNotif.messageEn,
        messageUr: backfillNotif.messageUr,
        shopId: pay.shopId,
        shopName: pay.shopName,
        shopCode: pay.shopCode,
        ownerName: pay.ownerName,
        ownerEmail: pay.ownerEmail,
        senderPhone: pay.senderPhone,
        amount: pay.amount,
        paymentMethod: pay.paymentMethod,
        transactionRef: pay.transactionRef,
        paymentDate: pay.paymentDate,
        ...(pay.receiptImageUrl ? { receiptImageUrl: pay.receiptImageUrl } : {}),
        paymentId: pay.id,
        submissionTimePkt: formatUtcToKarachi(pay.submittedAtUtc || nowUtc).pktDisplay,
        deliveryStatus: 'in_app_saved',
        deliveryDetails: 'Synced to persistent Super Admin Alert History.',
        read: pay.status !== 'pending',
        createdAtUtc: pay.submittedAtUtc || nowUtc,
      });
      writes++;
    }
  }

  // Trigger persistent 20-payment milestone summary notifications (20, 40, 60...)
  for (let m = 1; m <= milestonesReached; m++) {
    const batchCount = m * 20;
    const summaryId = `summary_batch_${batchCount}`;
    if (!existingIds.has(summaryId)) {
      existingIds.add(summaryId);
      const summaryNotif = ensureBilingualNotificationPayload({
        type: 'twenty_payment_summary',
        titleEn: `20 New Payments Summary (Milestone #${batchCount})`,
        titleUr: `20 نئی ادائیگیوں کا خلاصہ (کل ${batchCount})`,
        messageEn: TWENTY_PAYMENTS_SUMMARY_EN,
        messageUr: TWENTY_PAYMENTS_SUMMARY_UR,
        fallbackCategory: 'admin_announcement',
      });
      batch.set(doc(db, 'super_admin_notifications', summaryId), {
        id: summaryId,
        notificationKey: summaryId,
        type: 'twenty_payment_summary',
        titleEn: summaryNotif.titleEn,
        titleUr: summaryNotif.titleUr,
        messageEn: summaryNotif.messageEn,
        messageUr: summaryNotif.messageUr,
        amount: batchCount,
        submissionTimePkt: nowPkt,
        deliveryStatus: 'in_app_saved',
        deliveryDetails: 'Milestone 20-payment batch summary recorded.',
        read: false,
        createdAtUtc: nowUtc,
      });
      writes++;
    }
  }

  const statsPayload: PlatformPaymentStats = {
    id: 'payment_stats',
    totalUniquePayments,
    todayPktDate,
    todayCount,
    lastMilestoneBatchCount: milestonesReached * 20,
    updatedAtUtc: nowUtc,
  };
  batch.set(doc(db, 'platform_settings', 'payment_stats'), statsPayload, { merge: true });
  writes++;

  if (writes > 0) {
    await batch.commit().catch(() => {});
  }

  return {
    totalUniquePayments,
    pendingCount,
    approvedCount,
    rejectedCount,
    todayPktDate,
    todayCount,
    currentBatchProgress,
    milestonesReached,
  };
}

export async function fetchNotificationSettings(): Promise<PlatformNotificationSettings> {
  try {
    const snap = await withFirestoreRetry(() => getDoc(doc(db, 'platform_settings', 'notifications')), 1, 350);
    if (!snap.exists()) return DEFAULT_NOTIFICATION_SETTINGS;
    const raw = snap.data() as Partial<PlatformNotificationSettings>;
    return {
      id: 'notifications',
      webPushVapidKey: String(raw.webPushVapidKey || '').trim(),
      enableBrowserPush: raw.enableBrowserPush !== false,
      enableSoundAlert: raw.enableSoundAlert !== false,
      updatedAtUtc: String(raw.updatedAtUtc || ''),
      updatedByUid: raw.updatedByUid,
      updatedByName: raw.updatedByName,
    };
  } catch {
    return DEFAULT_NOTIFICATION_SETTINGS;
  }
}

export async function saveNotificationSettings(
  superAdmin: User,
  input: { webPushVapidKey: string; enableBrowserPush: boolean; enableSoundAlert: boolean }
): Promise<PlatformNotificationSettings> {
  assertSuperAdmin(superAdmin);
  const nowUtc = getUtcIsoNow();
  const payload: PlatformNotificationSettings = {
    id: 'notifications',
    webPushVapidKey: input.webPushVapidKey.trim(),
    enableBrowserPush: Boolean(input.enableBrowserPush),
    enableSoundAlert: Boolean(input.enableSoundAlert),
    updatedAtUtc: nowUtc,
    updatedByUid: superAdmin.id,
    updatedByName: superAdmin.name,
  };
  await withFirestoreRetry(() => setDoc(doc(db, 'platform_settings', 'notifications'), payload), 1, 400).catch((err) =>
    handleFirestoreError(err, OperationType.WRITE, 'platform_settings/notifications')
  );
  return payload;
}

export async function registerWebPushTokenIfConfigured(
  user: User,
  options?: { silentOnlyIfGranted?: boolean }
): Promise<{ status: 'registered' | 'vapid_missing' | 'permission_denied' | 'unsupported' | 'failed'; message: string }> {
  try {
    const allowedRoles = new Set(['super_admin', 'owner', 'employee', 'customer']);
    if (!allowedRoles.has(user.role)) {
      return { status: 'unsupported', message: 'Push token registration requires an active user account.' };
    }
    if (typeof window === 'undefined' || !('Notification' in window) || !('serviceWorker' in navigator)) {
      return { status: 'unsupported', message: 'Browser notifications or service worker are not supported in this context.' };
    }
    if (options?.silentOnlyIfGranted && Notification.permission !== 'granted') {
      return { status: 'permission_denied', message: 'Notification permission not yet granted.' };
    }
    const supported = await isMessagingSupported().catch(() => false);
    if (!supported) {
      return { status: 'unsupported', message: 'Firebase Web Push Messaging is not supported on this browser.' };
    }
    const cfg = await fetchNotificationSettings();
    if (!cfg.enableBrowserPush || !cfg.webPushVapidKey) {
      return {
        status: 'vapid_missing',
        message: 'Web Push VAPID key is not configured yet in Super Admin Settings -> Notification Push Settings.',
      };
    }

    const perm = Notification.permission === 'granted' ? 'granted' : await Notification.requestPermission();
    if (perm !== 'granted') {
      return { status: 'permission_denied', message: 'Browser notification permission was not granted.' };
    }

    const swReg = await navigator.serviceWorker.register('/firebase-messaging-sw.js').catch(() => undefined);
    const messaging = getMessaging(firebaseApp);
    const token = await getToken(messaging, {
      vapidKey: cfg.webPushVapidKey,
      ...(swReg ? { serviceWorkerRegistration: swReg } : {}),
    });
    if (!token) {
      return { status: 'failed', message: 'Could not obtain FCM registration token from browser.' };
    }

    const tokenId = `${user.id}_${user.role}`;
    await setDoc(
      doc(db, 'platform_fcm_tokens', tokenId),
      {
        id: tokenId,
        uid: user.id,
        email: user.email || '',
        role: user.role,
        shopId: user.shopId || '',
        token,
        updatedAtUtc: getUtcIsoNow(),
      },
      { merge: true }
    );
    return { status: 'registered', message: 'FCM Push device registered for instant alerts.' };
  } catch (err) {
    return {
      status: 'failed',
      message: err instanceof Error ? err.message : 'Failed to register Web Push token.',
    };
  }
}

// ── Monthly Payment Cycles Ledger, 10-Day & Custom Extra Payment Time (PRIMARY SUPER ADMIN ONLY) ──

function getPktYearMonthKey(ms = Date.now()): { cycleMonth: string; labelEn: string } {
  const iso = formatUtcToKarachi(new Date(ms)).isoDate; // YYYY-MM-DD
  const cycleMonth = iso.slice(0, 7);
  const [y, m] = cycleMonth.split('-').map(Number);
  const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return {
    cycleMonth,
    labelEn: `${monthNames[(m || 1) - 1]} ${y}`,
  };
}

export async function ensureCurrentMonthlyCycleForShop(
  shop: ShopDocument,
  cfg?: Partial<PlatformSubscriptionSettings>
): Promise<MonthlyPaymentCycle> {
  const nowMs = Date.now();
  const nowUtc = new Date(nowMs).toISOString();
  const { cycleMonth, labelEn } = getPktYearMonthKey(nowMs);
  const cycleDocId = `${shop.shopId}_${cycleMonth}`;
  const ref = doc(db, 'monthly_payment_cycles', cycleDocId);
  const existing = await getDoc(ref).catch(() => null);
  const evalRes = evaluateShopSubscription(shop, nowMs, cfg);
  const baseDeadlineMs = resolveShopExpiryMs(shop) || nowMs + FREE_TRIAL_DAYS * DAY_MS;

  if (existing && existing.exists()) {
    const cur = existing.data() as MonthlyPaymentCycle;
    const isOverdue = cur.status !== 'paid' && cur.status !== 'waived' && nowMs > (cur.extendedDeadlineMs || cur.dueDateMs);
    if (isOverdue && cur.status === 'unpaid') {
      await updateDoc(ref, { status: 'overdue', updatedAtUtc: nowUtc }).catch(() => {});
      return { ...cur, status: 'overdue', updatedAtUtc: nowUtc };
    }
    return cur;
  }

  const cycleStatus: MonthlyPaymentCycle['status'] =
    shop.status === 'suspended' || shop.manuallyLocked
      ? 'suspended'
      : evalRes.isExtraTimeActive
        ? 'extra_time'
        : shop.subscriptionStatus === 'payment_pending'
          ? 'pending_verification'
          : shop.subscriptionStatus === 'active'
            ? 'paid'
            : evalRes.isExpired
              ? 'overdue'
              : 'unpaid';

  const rec: MonthlyPaymentCycle = {
    id: cycleDocId,
    shopId: shop.shopId,
    shopName: shop.name,
    shopCode: shop.shopCode || shop.inviteCode || '',
    ownerUid: shop.ownerUid,
    ownerName: shop.ownerName || shop.name,
    cycleMonth,
    cycleLabelEn: labelEn,
    dueAmountPkr: Number(cfg?.subscriptionPricePkr || shop.subscriptionPlanAmount || SUBSCRIPTION_PRICE_PKR),
    paidAmountPkr: cycleStatus === 'paid' ? Number(cfg?.subscriptionPricePkr || shop.subscriptionPlanAmount || SUBSCRIPTION_PRICE_PKR) : 0,
    dueDateMs: baseDeadlineMs,
    dueDateUtc: new Date(baseDeadlineMs).toISOString(),
    dueDatePkt: formatPktExpiryDisplay(baseDeadlineMs),
    status: cycleStatus,
    ...(shop.extraTimeExpiresAtUtc ? { extendedDeadlineUtc: shop.extraTimeExpiresAtUtc } : {}),
    ...(shop.extraTimeExpiresAtMs ? { extendedDeadlineMs: shop.extraTimeExpiresAtMs } : {}),
    ...(shop.extraTimeDaysGranted ? { extraDaysGranted: shop.extraTimeDaysGranted } : {}),
    createdAtUtc: nowUtc,
    updatedAtUtc: nowUtc,
  };

  await setDoc(ref, rec, { merge: true }).catch(() => {});
  return rec;
}

export async function fetchMonthlyPaymentCycles(
  actor: User,
  shopId?: string
): Promise<MonthlyPaymentCycle[]> {
  if (shopId) {
    if (actor.role === 'employee') return [];
    const q = hasSuperAdminAccess(actor)
      ? query(collection(db, 'monthly_payment_cycles'), where('shopId', '==', shopId), limit(60))
      : query(collection(db, 'monthly_payment_cycles'), where('ownerUid', '==', actor.id), limit(60));
    const snap = await withFirestoreRetry(() => getDocs(q), 2, 350);
    return snap.docs
      .map((d) => d.data() as MonthlyPaymentCycle)
      .filter((c) => c.shopId === shopId)
      .sort((a, b) => b.cycleMonth.localeCompare(a.cycleMonth));
  }
  assertPaymentManagerSuperAdmin(actor);
  const snap = await withFirestoreRetry(
    () => getDocs(query(collection(db, 'monthly_payment_cycles'), orderBy('cycleMonth', 'desc'), limit(400))),
    2,
    400
  );
  return snap.docs.map((d) => d.data() as MonthlyPaymentCycle);
}

export async function superAdminGrantExtraPaymentTime(
  actor: User,
  shop: ShopDocument,
  daysToGrant: number,
  reason = '',
  requestId?: string
): Promise<{
  newDeadlineMs: number;
  newDeadlineUtc: string;
  newDeadlinePkt: string;
  daysGranted: number;
}> {
  // STRICTLY PRIMARY SUPER ADMIN ONLY — Secondary Super Admins & ordinary accounts are permanently blocked
  assertPrimarySuperAdminOnly(actor);
  const safeDays = Math.max(1, Math.min(365, Math.round(Number(daysToGrant || 10))));
  const nowMs = Date.now();
  const nowUtc = new Date(nowMs).toISOString();
  const baseExpiryMs = resolveShopExpiryMs(shop) || nowMs;
  const previousExtendedMs =
    getMillisFromField(shop.extraTimeExpiresAtMs) ?? getMillisFromField(shop.extraTimeExpiresAtUtc);
  const effectiveBaseMs = Math.max(nowMs, baseExpiryMs, previousExtendedMs || 0);
  const newDeadlineMs = effectiveBaseMs + safeDays * DAY_MS;
  const newDeadlineUtc = new Date(newDeadlineMs).toISOString();
  const newDeadlinePkt = formatPktExpiryDisplay(newDeadlineMs);
  const remainingDays = Math.max(1, diffPktCalendarDays(nowMs, newDeadlineMs));
  const cleanReason =
    reason.trim() || `Extra ${safeDays} day(s) payment grace time granted by Primary Super Admin.`;

  const histId = `subhist_${crypto.randomUUID().replace(/-/g, '').slice(0, 14)}`;
  const saLogId = `sa_${crypto.randomUUID()}`;
  const notifId = `extratime_${nowMs}`;
  const { cycleMonth, labelEn } = getPktYearMonthKey(nowMs);
  const cycleDocId = `${shop.shopId}_${cycleMonth}`;

  const batch = writeBatch(db);
  batch.update(doc(db, 'shops', shop.shopId), {
    status: 'active',
    manuallyLocked: false,
    manualLockReason: '',
    subscriptionStatus: 'active',
    subscriptionExpiresAt: Timestamp.fromMillis(newDeadlineMs),
    subscriptionExpiresAtMs: newDeadlineMs,
    subscriptionExpiresAtUtc: newDeadlineUtc,
    extraTimeActive: true,
    extraTimeDaysGranted: Number(shop.extraTimeDaysGranted || 0) + safeDays,
    extraTimeExpiresAtMs: newDeadlineMs,
    extraTimeExpiresAtUtc: newDeadlineUtc,
    extraTimeGrantedAtUtc: nowUtc,
    extraTimeGrantedByUid: actor.id,
    extraTimeReason: cleanReason,
    updatedAtUtc: nowUtc,
  });

  batch.set(
    doc(db, 'monthly_payment_cycles', cycleDocId),
    {
      id: cycleDocId,
      shopId: shop.shopId,
      shopName: shop.name,
      shopCode: shop.shopCode || shop.inviteCode || '',
      ownerUid: shop.ownerUid,
      ownerName: shop.ownerName || shop.name,
      cycleMonth,
      cycleLabelEn: labelEn,
      dueAmountPkr: Number(shop.subscriptionPlanAmount || SUBSCRIPTION_PRICE_PKR),
      dueDateMs: baseExpiryMs,
      dueDateUtc: new Date(baseExpiryMs).toISOString(),
      dueDatePkt: formatPktExpiryDisplay(baseExpiryMs),
      status: 'extra_time',
      extendedDeadlineMs: newDeadlineMs,
      extendedDeadlineUtc: newDeadlineUtc,
      extraDaysGranted: Number(shop.extraTimeDaysGranted || 0) + safeDays,
      extraTimeApprovedByUid: actor.id,
      updatedAtUtc: nowUtc,
    },
    { merge: true }
  );

  if (requestId) {
    batch.update(doc(db, 'extra_time_requests', requestId), {
      status: 'approved',
      approvedDays: safeDays,
      remainingDays,
      previousExtendedDeadlineUtc: previousExtendedMs ? new Date(previousExtendedMs).toISOString() : null,
      newExtendedDeadlineUtc: newDeadlineUtc,
      newExtendedDeadlineMs: newDeadlineMs,
      adminNotes: cleanReason,
      approvedByUid: actor.id,
      approvedAtUtc: nowUtc,
      updatedAtUtc: nowUtc,
    });
  }

  const extraTimeNotif = ensureBilingualNotificationPayload({
    type: 'subscription_extended',
    titleEn: `Extra Payment Time Granted (+${safeDays} Days)`,
    titleUr: `ادائیگی کے لیے +${safeDays} دن کی اضافی مہلت منظور`,
    messageEn: `Your shop has been granted +${safeDays} extra days for payment (${remainingDays} days remaining). New deadline: ${newDeadlinePkt}.`,
    messageUr: `آپ کی دکان کو ادائیگی کے لیے +${safeDays} دن کی اضافی مہلت دی گئی ہے۔ نئی آخری تاریخ: ${newDeadlinePkt}`,
    fallbackCategory: 'shop_activity',
  });
  batch.set(doc(db, 'shops', shop.shopId, 'subscription_notifications', notifId), {
    id: notifId,
    shopId: shop.shopId,
    cycleId: `extra_${newDeadlineMs}`,
    milestone: 'subscription_extended' as SubscriptionMilestone,
    titleEn: extraTimeNotif.titleEn,
    titleUr: extraTimeNotif.titleUr,
    messageEn: extraTimeNotif.messageEn,
    messageUr: extraTimeNotif.messageUr,
    remainingDays,
    expiryDateUtc: newDeadlineUtc,
    expiryDatePkt: newDeadlinePkt,
    read: false,
    createdAtUtc: nowUtc,
  });

  batch.set(doc(db, 'subscription_history', histId), {
    id: histId,
    shopId: shop.shopId,
    ownerUid: shop.ownerUid,
    shopName: shop.name,
    eventType: 'extra_time_granted',
    actorUid: actor.id,
    actorName: actor.name,
    actorRole: 'super_admin',
    previousStatus: shop.subscriptionStatus || 'expired',
    newStatus: 'active',
    previousExpiryUtc: new Date(baseExpiryMs).toISOString(),
    newExpiryUtc: newDeadlineUtc,
    daysAdded: safeDays,
    notes: `${cleanReason} | Remaining=${remainingDays}d | Deadline=${newDeadlinePkt}`,
    createdAtUtc: nowUtc,
  });

  batch.set(doc(db, 'super_admin_audit_logs', saLogId), {
    id: saLogId,
    actorUid: actor.id,
    actorName: actor.name,
    actorRole: 'primary_super_admin',
    action: safeDays === 10 ? 'GRANT_10_EXTRA_DAYS' : 'GRANT_CUSTOM_EXTRA_DAYS',
    entityType: 'shop',
    entityId: shop.shopId,
    details: `Granted +${safeDays} extra day(s) to "${shop.name}" (${shop.shopId}); Original=${formatPktExpiryDisplay(baseExpiryMs)}, New=${newDeadlinePkt}. ${cleanReason}`,
    createdAtUtc: nowUtc,
  });

  await withFirestoreRetry(() => batch.commit(), 1, 400).catch((err) =>
    handleFirestoreError(err, OperationType.UPDATE, `shops/${shop.shopId}`)
  );

  return { newDeadlineMs, newDeadlineUtc, newDeadlinePkt, daysGranted: safeDays };
}

export async function superAdminGrant10ExtraDays(
  actor: User,
  shop: ShopDocument,
  reason = ''
) {
  return superAdminGrantExtraPaymentTime(
    actor,
    shop,
    10,
    reason || 'Quick 10-Day Extra Payment Extension granted by Primary Super Admin'
  );
}

export async function submitExtraTimeRequest(
  shop: ShopDocument,
  owner: User,
  input: { requestedDays: number; reason: string }
): Promise<ExtraTimeRequest> {
  if (owner.role !== 'owner') {
    throw new Error('Only the Shop Owner can submit an Extra Payment Time request.');
  }
  const safeDays = Math.max(1, Math.min(30, Math.round(Number(input.requestedDays || 10))));
  const cleanReason = input.reason.trim();
  if (cleanReason.length < 4) {
    throw new Error('Please explain briefly why you need extra payment time.');
  }

  const nowMs = Date.now();
  const nowUtc = new Date(nowMs).toISOString();
  const baseDeadlineMs = resolveShopExpiryMs(shop) || nowMs;
  const reqId = `etr_${nowMs}_${crypto.randomUUID().slice(0, 8)}`;
  const reqDoc: ExtraTimeRequest = {
    id: reqId,
    shopId: shop.shopId,
    shopName: shop.name,
    shopCode: shop.shopCode || shop.inviteCode || '',
    ownerUid: owner.id,
    ownerName: shop.ownerName || owner.name,
    ownerEmail: shop.ownerEmail || owner.email,
    requestedDays: safeDays,
    reason: cleanReason,
    originalDeadlineUtc: new Date(baseDeadlineMs).toISOString(),
    originalDeadlineMs: baseDeadlineMs,
    ...(shop.extraTimeExpiresAtUtc ? { previousExtendedDeadlineUtc: shop.extraTimeExpiresAtUtc } : {}),
    status: 'pending',
    createdAtUtc: nowUtc,
    updatedAtUtc: nowUtc,
  };

  await withFirestoreRetry(() => setDoc(doc(db, 'extra_time_requests', reqId), reqDoc), 1, 400).catch((err) =>
    handleFirestoreError(err, OperationType.WRITE, `extra_time_requests/${reqId}`)
  );
  return reqDoc;
}

export async function fetchExtraTimeRequests(
  actor: User,
  shopId?: string
): Promise<ExtraTimeRequest[]> {
  if (shopId) {
    if (actor.role === 'employee') return [];
    const q = isPrimarySuperAdminUser(actor)
      ? query(collection(db, 'extra_time_requests'), where('shopId', '==', shopId), limit(50))
      : query(collection(db, 'extra_time_requests'), where('ownerUid', '==', actor.id), limit(50));
    if (hasSuperAdminAccess(actor) && !isPrimarySuperAdminUser(actor)) {
      return [];
    }
    const snap = await withFirestoreRetry(() => getDocs(q), 1, 350);
    return snap.docs
      .map((d) => d.data() as ExtraTimeRequest)
      .filter((r) => r.shopId === shopId)
      .sort((a, b) => (b.createdAtUtc || '').localeCompare(a.createdAtUtc || ''));
  }
  // Strictly Primary Super Admin ONLY — Secondary Super Admins cannot view or approve Extra Time Requests
  assertPrimarySuperAdminOnly(actor);
  const snap = await withFirestoreRetry(
    () => getDocs(query(collection(db, 'extra_time_requests'), orderBy('createdAtUtc', 'desc'), limit(200))),
    2,
    400
  );
  return snap.docs.map((d) => d.data() as ExtraTimeRequest);
}

export async function rejectExtraTimeRequest(
  actor: User,
  request: ExtraTimeRequest,
  adminNotes: string
): Promise<void> {
  assertPrimarySuperAdminOnly(actor);
  if (request.status !== 'pending') {
    throw new Error('Only pending extra-time requests can be rejected.');
  }
  const nowUtc = getUtcIsoNow();
  const cleanNotes = adminNotes.trim() || 'Extra time request declined by Primary Super Admin.';
  const batch = writeBatch(db);
  batch.update(doc(db, 'extra_time_requests', request.id), {
    status: 'rejected',
    adminNotes: cleanNotes,
    rejectedByUid: actor.id,
    rejectedAtUtc: nowUtc,
    updatedAtUtc: nowUtc,
  });
  const saLogId = `sa_${crypto.randomUUID()}`;
  batch.set(doc(db, 'super_admin_audit_logs', saLogId), {
    id: saLogId,
    actorUid: actor.id,
    actorName: actor.name,
    actorRole: 'primary_super_admin',
    action: 'REJECT_EXTRA_TIME_REQUEST',
    entityType: 'extra_time_request',
    entityId: request.id,
    details: `Declined ${request.requestedDays}d extra-time request for "${request.shopName}" (${request.shopId}): ${cleanNotes}`,
    createdAtUtc: nowUtc,
  });
  await withFirestoreRetry(() => batch.commit(), 1, 400).catch((err) =>
    handleFirestoreError(err, OperationType.UPDATE, `extra_time_requests/${request.id}`)
  );
}


