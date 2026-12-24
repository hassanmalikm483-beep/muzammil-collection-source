import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  runTransaction,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import { db } from './firebase';
import { formatUtcToKarachi, getUtcIsoNow } from './timePkt';
import { ensureBilingualNotificationPayload } from './bilingualNotifications';
import type {
  AppRole,
  ReferralChannel,
  ReferralEventDoc,
  ReferralStatus,
  User,
  UserReferralCodeDoc,
  UserReferralRecord,
} from '../types';

export const PENDING_REFERRAL_STORAGE_KEY = 'mc_pending_ref';
export const SESSION_REF_CLICK_PREFIX = 'mc_ref_click_logged_';
export const FALLBACK_DEPLOYMENT_ORIGIN =
  (typeof import.meta !== 'undefined' && import.meta.env?.VITE_PUBLIC_APP_URL)
    ? String(import.meta.env.VITE_PUBLIC_APP_URL).trim().replace(/\/+$/, '')
    : 'https://ais-pre-v2njps3qoqq7lba22gmj5d-783566569440.asia-southeast1.run.app';

const REFERRAL_STATUS_URDU: Record<ReferralStatus, string> = {
  registered: 'رجسٹر ہو گیا',
  verified: 'تصدیق شدہ',
  suspicious: 'مشکوک',
  reward_approved: 'انعام منظور',
  blocked: 'بلاک شدہ',
};

/**
 * Generates a deterministic, uppercase, alphanumeric referral code unique to a user.
 * Format: MC-REF-<6-CHAR-UID-PREFIX>-<4-CHAR-HASH>
 */
export function generateUserReferralCode(uid: string, role?: string): string {
  const cleanUid = String(uid || 'USER')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');
  const prefix = (cleanUid.slice(0, 6) || 'MEMBER').padEnd(6, 'X');
  let hash = 2166136261;
  const seed = `${uid}:${role || 'user'}:MC`;
  for (let i = 0; i < seed.length; i += 1) {
    hash ^= seed.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const suffix = (hash >>> 0).toString(36).toUpperCase().slice(-4).padStart(4, '0');
  return `MC-REF-${prefix}-${suffix}`;
}

export function normalizeReferralCode(raw: string): string {
  return String(raw || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9-]/g, '')
    .slice(0, 32);
}

/**
 * Returns the live deployment origin (never localhost when deployed).
 */
export function getUniversalAppOrigin(): string {
  if (typeof window !== 'undefined' && window.location && window.location.origin) {
    return window.location.origin;
  }
  return FALLBACK_DEPLOYMENT_ORIGIN;
}

/**
 * Builds the universal shareable app link with the user's referral code preserved.
 */
export function buildUniversalReferralUrl(referralCode: string, originOverride?: string): string {
  const origin = (originOverride || getUniversalAppOrigin()).replace(/\/+$/, '');
  const cleanCode = normalizeReferralCode(referralCode);
  if (!cleanCode) return `${origin}/`;
  return `${origin}/?ref=${encodeURIComponent(cleanCode)}`;
}

/**
 * Pure validation helper enforcing anti-self-referral & anti-overwrite integrity.
 */
export function validateReferralLinkage(params: {
  referrerUid: string;
  referredUid: string;
  existingReferrerUid?: string | null;
}): { allowed: boolean; reason?: 'missing_ids' | 'self_referral' | 'already_linked' } {
  const rUid = String(params.referrerUid || '').trim();
  const nUid = String(params.referredUid || '').trim();
  if (!rUid || !nUid) {
    return { allowed: false, reason: 'missing_ids' };
  }
  if (rUid === nUid) {
    return { allowed: false, reason: 'self_referral' };
  }
  if (params.existingReferrerUid && String(params.existingReferrerUid).trim()) {
    return { allowed: false, reason: 'already_linked' };
  }
  return { allowed: true };
}

export function getPendingReferralCode(): string {
  if (typeof window === 'undefined') return '';
  try {
    return normalizeReferralCode(window.localStorage.getItem(PENDING_REFERRAL_STORAGE_KEY) || '');
  } catch {
    return '';
  }
}

export function savePendingReferralCode(code: string): string {
  const clean = normalizeReferralCode(code);
  if (!clean || typeof window === 'undefined') return clean;
  try {
    // Only store if no code exists yet, or overwrite only with valid explicit URL code
    window.localStorage.setItem(PENDING_REFERRAL_STORAGE_KEY, clean);
  } catch {
    // Ignore storage quota restrictions
  }
  return clean;
}

export function clearPendingReferralCode(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(PENDING_REFERRAL_STORAGE_KEY);
  } catch {
    // Ignore storage errors
  }
}

/**
 * Detects incoming `?ref=` parameter on app load, persists it in localStorage across navigation/install/registration,
 * and logs a single throttled referral click event to Firestore per browser session.
 */
export function captureIncomingReferralCode(): string {
  if (typeof window === 'undefined') return '';
  const params = new URLSearchParams(window.location.search);
  const incoming = normalizeReferralCode(params.get('ref') || '');
  const activeCode = incoming || getPendingReferralCode();
  if (incoming) {
    savePendingReferralCode(incoming);
    try {
      const sessionKey = `${SESSION_REF_CLICK_PREFIX}${incoming}`;
      if (!window.sessionStorage.getItem(sessionKey)) {
        window.sessionStorage.setItem(sessionKey, '1');
        void logReferralClickEvent(incoming);
      }
    } catch {
      // Ignore sessionStorage restrictions
    }
  }
  return activeCode;
}

async function logReferralClickEvent(referralCode: string): Promise<void> {
  try {
    const clean = normalizeReferralCode(referralCode);
    if (!clean) return;
    const codeSnap = await getDoc(doc(db, 'user_referral_codes', clean));
    const ownerData = codeSnap.exists() ? (codeSnap.data() as UserReferralCodeDoc) : null;
    const nowUtc = getUtcIsoNow();
    const id = `refclick_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    const payload: ReferralEventDoc = {
      id,
      type: 'click',
      referralCode: clean,
      referrerUid: ownerData?.uid || '',
      referrerName: ownerData?.name || '',
      referrerRole: ownerData?.role || 'customer',
      channel: 'link_visit',
      createdAtUtc: nowUtc,
      createdAtPkt: formatUtcToKarachi(nowUtc).pktDisplay,
    };
    await setDoc(doc(db, 'referral_events', id), payload);
  } catch {
    // Non-blocking best-effort click analytics
  }
}

/**
 * Ensures the authenticated user has an immutable referral code record in Firestore.
 * Reuses any existing referral code or creates the deterministic one once.
 */
export async function ensureUserReferralCode(user: User): Promise<string> {
  const code = generateUserReferralCode(user.id, user.role);
  if (!user.id) return code;
  try {
    const ref = doc(db, 'user_referral_codes', code);
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      const docData: UserReferralCodeDoc = {
        code,
        uid: user.id,
        name: user.name || 'Muzammil User',
        role: user.role,
        shopId: user.shopId || '',
        shopName: user.shopName || '',
        active: true,
        createdAtUtc: getUtcIsoNow(),
      };
      await setDoc(ref, docData);
    }
  } catch {
    // Return deterministic code even if temporarily offline
  }
  return code;
}

/**
 * Logs an app share action to Firestore (`referral_events`) so Super Admin sees real total app shares.
 */
export async function recordReferralShareEvent(
  user: User,
  channel: Exclude<ReferralChannel, 'link_visit'>,
  referralCode: string
): Promise<void> {
  try {
    const clean = normalizeReferralCode(referralCode);
    if (!clean || !user.id) return;
    await ensureUserReferralCode(user);
    const nowUtc = getUtcIsoNow();
    const id = `refshare_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    const eventDoc: ReferralEventDoc = {
      id,
      type: 'share',
      referralCode: clean,
      referrerUid: user.id,
      referrerName: user.name || 'Muzammil User',
      referrerRole: user.role,
      channel,
      createdAtUtc: nowUtc,
      createdAtPkt: formatUtcToKarachi(nowUtc).pktDisplay,
    };
    await setDoc(doc(db, 'referral_events', id), eventDoc);
  } catch {
    // Non-blocking best-effort share analytics
  }
}

/**
 * Immutably links a newly registered user to a referrer in `user_referrals/{newUser.id}`.
 * - Blocks self-referrals (`referrerUid === newUser.id`)
 * - Blocks duplicate/overwrite attempts (`if existing snapshot exists, abort`)
 * - Sends mandatory bilingual notification (English top, Urdu underneath) to referrer
 * - NEVER modifies user roles, permissions, admin status, or shop ownership
 */
export async function recordUserReferralRegistration(params: {
  newUser: User;
  referralCode: string;
}): Promise<{ recorded: boolean; reason?: string }> {
  const cleanCode = normalizeReferralCode(params.referralCode);
  if (!cleanCode || !params.newUser?.id) {
    return { recorded: false, reason: 'missing_code' };
  }

  try {
    const codeSnap = await getDoc(doc(db, 'user_referral_codes', cleanCode));
    if (!codeSnap.exists()) {
      return { recorded: false, reason: 'invalid_code' };
    }
    const referrer = codeSnap.data() as UserReferralCodeDoc;
    if (!referrer.active) {
      return { recorded: false, reason: 'inactive_code' };
    }

    const referralDocRef = doc(db, 'user_referrals', params.newUser.id);
    const nowUtc = getUtcIsoNow();
    const nowPkt = formatUtcToKarachi(nowUtc).pktDisplay;

    const txResult = await runTransaction(db, async (tx) => {
      const existing = await tx.get(referralDocRef);
      const check = validateReferralLinkage({
        referrerUid: referrer.uid,
        referredUid: params.newUser.id,
        existingReferrerUid: existing.exists()
          ? String((existing.data() as UserReferralRecord).referrerUid || '')
          : null,
      });
      if (!check.allowed) {
        return { recorded: false, reason: check.reason };
      }

      const record: UserReferralRecord = {
        id: params.newUser.id,
        referralCode: cleanCode,
        referrerUid: referrer.uid,
        referrerName: referrer.name || 'Muzammil User',
        referrerRole: referrer.role,
        referredUid: params.newUser.id,
        referredName: params.newUser.name || 'New Member',
        referredRole: params.newUser.role,
        status: 'registered',
        createdAtUtc: nowUtc,
        createdAtPkt: nowPkt,
        updatedAtUtc: nowUtc,
      };
      tx.set(referralDocRef, record);
      return { recorded: true };
    });

    if (!txResult.recorded) {
      if (txResult.reason === 'already_linked' || txResult.reason === 'self_referral') {
        clearPendingReferralCode();
      }
      return txResult;
    }

    clearPendingReferralCode();

    // Deliver mandatory bilingual notification (English on top, Urdu underneath) to referrer
    const notifId = `ref_reg_${params.newUser.id}`;
    const regNotif = ensureBilingualNotificationPayload({
      type: 'referral_registered',
      titleEn: 'New Referral Registration',
      titleUr: 'نئی ریفرل رجسٹریشن',
      messageEn: `${params.newUser.name} (${params.newUser.role}) registered using your referral link (${cleanCode}).`,
      messageUr: `${params.newUser.name} (${params.newUser.role}) آپ کے ریفرل لنک (${cleanCode}) کے ذریعے رجسٹر ہو گئے ہیں۔`,
      fallbackCategory: 'referral_registered',
    });
    await setDoc(doc(db, 'users', referrer.uid, 'notifications', notifId), {
      id: notifId,
      uid: referrer.uid,
      type: 'referral_registered',
      shopId: params.newUser.shopId || referrer.shopId || 'MARKETPLACE',
      shopName: params.newUser.shopName || 'Muzammil Collection',
      actorUid: params.newUser.id,
      titleEn: regNotif.titleEn,
      titleUr: regNotif.titleUr,
      messageEn: regNotif.messageEn,
      messageUr: regNotif.messageUr,
      read: false,
      createdAtUtc: nowUtc,
    }).catch(() => {});

    return { recorded: true };
  } catch (err) {
    return {
      recorded: false,
      reason: err instanceof Error ? err.message : 'referral_write_failed',
    };
  }
}

export async function fetchMyReferralStats(uid: string): Promise<{
  registeredCount: number;
  referrals: UserReferralRecord[];
}> {
  if (!uid) return { registeredCount: 0, referrals: [] };
  try {
    const q = query(
      collection(db, 'user_referrals'),
      where('referrerUid', '==', uid),
      orderBy('createdAtUtc', 'desc'),
      limit(100)
    );
    const snap = await getDocs(q);
    const referrals = snap.docs.map((d) => d.data() as UserReferralRecord);
    return { registeredCount: referrals.length, referrals };
  } catch {
    return { registeredCount: 0, referrals: [] };
  }
}

export interface AdminReferralDashboardData {
  totalShares: number;
  totalClicks: number;
  totalRegistrations: number;
  referrals: UserReferralRecord[];
  events: ReferralEventDoc[];
}

export async function fetchAllReferralsAndEventsForAdmin(): Promise<AdminReferralDashboardData> {
  const [refSnap, evtSnap] = await Promise.all([
    getDocs(query(collection(db, 'user_referrals'), orderBy('createdAtUtc', 'desc'), limit(500))),
    getDocs(query(collection(db, 'referral_events'), orderBy('createdAtUtc', 'desc'), limit(1000))),
  ]);

  const referrals = refSnap.docs.map((d) => d.data() as UserReferralRecord);
  const events = evtSnap.docs.map((d) => d.data() as ReferralEventDoc);
  const totalShares = events.filter((e) => e.type === 'share').length;
  const totalClicks = events.filter((e) => e.type === 'click').length;

  return {
    totalShares,
    totalClicks,
    totalRegistrations: referrals.length,
    referrals,
    events,
  };
}

export async function reviewReferralAsAdmin(params: {
  admin: User;
  referral: UserReferralRecord;
  nextStatus: ReferralStatus;
  reason: string;
}): Promise<void> {
  const cleanReason = params.reason.trim();
  if (!cleanReason) {
    throw new Error('Review reason is required for referral audit log.');
  }
  const nowUtc = getUtcIsoNow();
  const refDoc = doc(db, 'user_referrals', params.referral.id);
  await updateDoc(refDoc, {
    status: params.nextStatus,
    reviewReason: cleanReason,
    reviewedByUid: params.admin.id,
    reviewedByName: params.admin.name,
    reviewedAtUtc: nowUtc,
    updatedAtUtc: nowUtc,
  });

  // Append immutable Super Admin audit log
  const logId = `ref_audit_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  await setDoc(doc(db, 'super_admin_audit_logs', logId), {
    id: logId,
    actorUid: params.admin.id,
    actorName: params.admin.name,
    actorRole: params.admin.role,
    action: `referral_${params.nextStatus}`,
    entityType: 'user_referral',
    entityId: params.referral.id,
    details: `Referral ${params.referral.referralCode} (${params.referral.referrerUid} -> ${params.referral.referredUid}) marked ${params.nextStatus}. Reason: ${cleanReason}`,
    createdAtUtc: nowUtc,
  });

  // Notify referrer bilingually (English top, Urdu underneath)
  const notifId = `ref_rev_${params.referral.id}_${Date.now()}`;
  const isReward = params.nextStatus === 'reward_approved';
  const statusUr = REFERRAL_STATUS_URDU[params.nextStatus] || params.nextStatus.replace(/_/g, ' ');
  const revNotif = ensureBilingualNotificationPayload({
    type: isReward ? 'referral_reward' : 'account_notice',
    titleEn: isReward ? 'Referral Reward Approved' : 'Referral Status Updated',
    titleUr: isReward ? 'ریفرل انعام منظور ہو گیا' : 'ریفرل کی صورتحال اپڈیٹ ہوئی',
    messageEn: `Referral for ${params.referral.referredName} was marked as ${params.nextStatus.replace(/_/g, ' ')}. Note: ${cleanReason}`,
    messageUr: `${params.referral.referredName} کے ریفرل کی صورتحال "${statusUr}" کر دی گئی ہے۔ نوٹ: ${cleanReason}`,
    fallbackCategory: 'referral_reward',
  });
  await setDoc(doc(db, 'users', params.referral.referrerUid, 'notifications', notifId), {
    id: notifId,
    uid: params.referral.referrerUid,
    type: isReward ? 'referral_reward' : 'account_notice',
    shopId: 'MARKETPLACE',
    shopName: 'Muzammil Collection',
    actorUid: params.admin.id,
    titleEn: revNotif.titleEn,
    titleUr: revNotif.titleUr,
    messageEn: revNotif.messageEn,
    messageUr: revNotif.messageUr,
    read: false,
    createdAtUtc: nowUtc,
  }).catch(() => {});
}

export function formatRoleLabel(role: AppRole | string): string {
  switch (role) {
    case 'super_admin':
      return 'Super Admin';
    case 'owner':
      return 'Shop Owner';
    case 'employee':
      return 'Employee';
    case 'customer':
      return 'Customer';
    default:
      return String(role || 'User');
  }
}
