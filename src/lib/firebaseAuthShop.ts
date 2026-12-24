import { deleteApp, initializeApp } from 'firebase/app';
import {
  EmailAuthProvider,
  createUserWithEmailAndPassword,
  getAuth,
  reauthenticateWithCredential,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updatePassword,
  updateProfile,
  type User as FirebaseUser,
} from 'firebase/auth';
import {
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
import { getDownloadURL, ref, uploadBytes } from 'firebase/storage';
import {
  OperationType,
  auth,
  db,
  firebaseConfig,
  googleProvider,
  handleFirestoreError,
  handleSnapshotError,
  isFirestoreOfflineError,
  isFirestoreTargetConflictError,
  storage,
  withFirestoreRetry,
} from './firebase';
import { ensureBilingualNotificationPayload } from './bilingualNotifications';
import { compressImageAdaptive, revokeCompressionPreview } from './mediaCompression';
import { formatStorageUploadError } from './mediaUpload';
import { verifyServerPrimaryAdminSession } from './loginSecurity';
import { formatUtcToKarachi, getUtcIsoNow, isDateInRange, resolveKarachiDateRange } from './timePkt';
import { mapSaleDocToSale } from './firebaseStoreOps';
import { buildInitialTrialFields, initializeLegacyShopTrialIfMissing } from './subscription';
import {
  WORLD_COUNTRIES,
  detectCountryFromE164,
  formatInternationalWhatsAppWithCountry,
  getCountryByCallingCode,
  getCountryByIso,
  isExcludedCountryOrCode,
} from './worldCountries';
import { getAllWorldLanguages, getLanguageMeta, syncPlatformLanguageCatalog } from './worldLanguages';
import { registerCustomLanguageTranslations } from '../i18n';
import type {
  AttendanceAuditLog,
  AttendanceRecord,
  Customer,
  DatePreset,
  EmployeeJoinRequest,
  EmployeePermissions,
  EmployeeSalaryRecord,
  ExchangeRecord,
  Expense,
  Language,
  Payment,
  PlatformLanguageSettings,
  PlatformUserRow,
  Product,
  Purchase,
  ReturnRecord,
  Sale,
  SecondarySuperAdminPermissions,
  ShopCodeLookup,
  ShopDirectoryEntry,
  ShopDocument,
  ShopSettings,
  SuperAdminAuditLogEntry,
  SuperAdminRecord,
  Supplier,
  User,
  UserNotification,
} from '../types';

export const DEFAULT_OWNER_PERMISSIONS: EmployeePermissions = {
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
};

export const DEFAULT_SECONDARY_SUPER_ADMIN_PERMISSIONS: SecondarySuperAdminPermissions = {
  canViewUsers: true,
  canManageUsers: false,
  canManagePayments: false,
  canSuspendShops: false,
  canViewAuditLogs: true,
  canViewBackups: false,
  canViewHealthChecks: true,
  canViewConsolidatedReports: true,
};

export const FULL_PRIMARY_SUPER_ADMIN_PERMISSIONS: SecondarySuperAdminPermissions = {
  canViewUsers: true,
  canManageUsers: true,
  canManagePayments: true,
  canSuspendShops: true,
  canViewAuditLogs: true,
  canViewBackups: true,
  canViewHealthChecks: true,
  canViewConsolidatedReports: true,
};

export function isPrimarySuperAdminUser(u: User | null | undefined): boolean {
  return Boolean(
    u &&
      u.role === 'super_admin' &&
      u.isPrimarySuperAdmin === true &&
      u.adminTier === 'primary' &&
      u.emailVerified !== false
  );
}

export function hasSuperAdminAccess(u: User | null | undefined): boolean {
  return Boolean(
    u &&
      u.role === 'super_admin' &&
      u.status !== 'suspended' &&
      u.status !== 'removed' &&
      u.emailVerified !== false
  );
}

export function hasSuperAdminPermission(
  u: User | null | undefined,
  perm: keyof SecondarySuperAdminPermissions
): boolean {
  if (!hasSuperAdminAccess(u)) return false;
  if (isPrimarySuperAdminUser(u)) return true;
  return Boolean(u?.adminPermissions?.[perm]);
}

export const DEFAULT_RESTRICTED_EMPLOYEE_PERMISSIONS: EmployeePermissions = {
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
};

function randomAlphaNum(len: number): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const arr = new Uint8Array(len);
  crypto.getRandomValues(arr);
  return Array.from(arr, (b) => chars[b % chars.length]).join('');
}

export function generateShopCode(): string {
  return `MC-${randomAlphaNum(5)}`;
}

export function generateInviteCode(): string {
  return `MC-${randomAlphaNum(4)}-${randomAlphaNum(4)}`;
}

export function normalizeMobileNumber(raw: string): { display: string; key: string } {
  const digits = raw.replace(/\D/g, '');
  let normalized = digits;
  if (normalized.startsWith('0092')) {
    normalized = normalized.slice(2);
  }
  if (normalized.length === 12 && normalized.startsWith('923')) {
    normalized = '0' + normalized.slice(2);
  } else if (normalized.length === 10 && normalized.startsWith('3')) {
    normalized = '0' + normalized;
  }
  if (normalized.length < 10 || normalized.length > 15) {
    throw new Error('Please enter a valid mobile number (e.g., 03001234567). / براہِ کرم درست موبائل نمبر درج کریں۔');
  }
  return {
    display: normalized,
    key: normalized,
  };
}

export const WHATSAPP_COUNTRY_CODES: Array<{
  code: string;
  iso2: string;
  flag: string;
  label: string;
}> = WORLD_COUNTRIES.map((c) => ({
  code: c.callingCode,
  iso2: c.iso2,
  flag: c.flag,
  label: `${c.flag} ${c.name} (${c.callingCode})`,
}));

export function normalizeWhatsAppContact(
  rawNumber: string,
  countryCodeOrIso = '+92'
): {
  valid: boolean;
  e164: string;
  waDigits: string;
  countryCode: string;
  countryIso: string;
  countryName: string;
  countryFlag: string;
  localDisplay: string;
  error?: string;
} {
  if (isExcludedCountryOrCode(countryCodeOrIso, rawNumber)) {
    return {
      valid: false,
      e164: '',
      waDigits: '',
      countryCode: '',
      countryIso: '',
      countryName: '',
      countryFlag: '',
      localDisplay: (rawNumber || '').trim(),
      error: 'Selected country or calling code (+972) is not supported in this application.',
    };
  }
  const country =
    getCountryByIso(countryCodeOrIso) ||
    getCountryByCallingCode(countryCodeOrIso) ||
    WORLD_COUNTRIES[0];
  const res = formatInternationalWhatsAppWithCountry(rawNumber, country);
  const localDisplay =
    res.valid && res.waDigits.startsWith('923') && res.waDigits.length === 12
      ? `0${res.waDigits.slice(2)}`
      : res.e164 || res.localDisplay;
  return {
    ...res,
    localDisplay,
  };
}

export function normalizeShopNameKey(name: string): string {
  const clean = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9\u0600-\u06FF]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return clean.slice(0, 80);
}

export function buildSyntheticAuthEmail(phoneKey: string): string {
  return `mc_u_${phoneKey}@muzammil.local`;
}

export function isSyntheticAuthEmail(email?: string): boolean {
  return Boolean(email && email.toLowerCase().endsWith('@muzammil.local'));
}

export async function resolveLoginEmail(identifier: string): Promise<string> {
  const clean = identifier.trim();
  if (!clean) {
    throw new Error('Please enter your Email or Mobile Number.');
  }
  if (clean.includes('@')) {
    return clean.toLowerCase();
  }
  const phoneNorm = normalizeMobileNumber(clean);
  const snap = await getDoc(doc(db, 'login_lookup', phoneNorm.key)).catch(() => null);
  if (snap?.exists() && snap.data()?.authEmail) {
    return String(snap.data().authEmail).trim().toLowerCase();
  }
  return buildSyntheticAuthEmail(phoneNorm.key);
}

export async function allocateUniqueShopCode(): Promise<string> {
  for (let attempt = 0; attempt < 12; attempt++) {
    const candidate = generateInviteCode();
    try {
      const existing = await getDoc(doc(db, 'invites', candidate));
      if (!existing.exists()) {
        return candidate;
      }
    } catch {
      return candidate;
    }
  }
  return `MC-${randomAlphaNum(4)}-${crypto.randomUUID().replace(/-/g, '').slice(0, 4).toUpperCase()}`;
}

export function mapShopDocToSettings(shop: ShopDocument): ShopSettings {
  const shopDisplayName = (shop.name || '').trim() || 'CLOTHING SHOP';
  const cleanContactEmail =
    shop.ownerEmail && !isSyntheticAuthEmail(shop.ownerEmail) ? shop.ownerEmail : '';
  const thankYouMsg =
    (shop.thankYouMessage || shop.invoiceConfig?.thankYouMessage || shop.invoiceFooter || '').trim() ||
    'THANK YOU FOR SHOPPING!';
  return {
    id: 1,
    shop_name: shopDisplayName,
    business_shop_code: shop.businessShopCode || '',
    shop_code: shop.shopCode || '',
    owner_name: shop.ownerName || '',
    designer_name: shop.ownerName || '',
    shop_address: shop.address || '',
    country_name: shop.ownerCountryName || '',
    country_iso: shop.ownerCountryIso || '',
    country_flag: shop.ownerCountryFlag || '',
    province: shop.province || '',
    city: shop.city || '',
    area: shop.area || '',
    shop_phone: shop.phone || shop.ownerPhone || '',
    owner_whatsapp: shop.ownerWhatsApp || '',
    owner_email: cleanContactEmail,
    currency: shop.currency || 'PKR',
    timezone: shop.timezone || 'Asia/Karachi',
    default_language: shop.defaultLanguage || 'en',
    invoice_header: shop.invoiceHeader || shopDisplayName,
    invoice_footer: thankYouMsg,
    thank_you_message: thankYouMsg,
    default_invoice_layout: shop.defaultInvoiceLayout || 'a4',
    allow_employee_bill_discount: shop.allowEmployeeBillDiscount ? 1 : 0,
    max_global_discount_pct: shop.maxGlobalDiscountPct ?? 50,
    auto_backup_enabled: 1,
    logo_url: shop.logoUrl || '/logo-192.webp',
    invoice_config: shop.invoiceConfig,
    updated_at: shop.updatedAtUtc,
  };
}

export interface PendingApprovalState {
  status: 'pending_approval' | 'rejected';
  uid: string;
  employeeCode?: string;
  name: string;
  email: string;
  contactEmail?: string;
  phone?: string;
  shopId: string;
  shopCode?: string;
  shopName: string;
  ownerId?: string;
  ownerName?: string;
  connectionCode: string;
  rejectionReason?: string;
}

export interface SessionResolution {
  needsOnboarding: boolean;
  pendingApproval?: PendingApprovalState | null;
  firebaseUser: FirebaseUser;
  user: User | null;
  shop: ShopDocument | null;
  settings: ShopSettings | null;
}

export async function signUpOwnerWithShop(input: {
  name: string;
  email?: string;
  password: string;
  shopName: string;
  phone: string;
  whatsappNumber?: string;
  countryCode?: string;
  countryIso?: string;
  alternativePhone?: string;
  whatsappVerified?: boolean;
  whatsappOtpVerified?: boolean;
  preferredLanguage?: Language;
  address?: string;
}): Promise<{ needsVerification: boolean; shopId: string; shopCode: string; ownerId: string; inviteCode: string }> {
  const cleanOwnerName = input.name.trim();
  const cleanShopName = input.shopName.trim();
  if (cleanOwnerName.length < 2) {
    throw new Error('Original Shop Owner Full Name is required.');
  }
  if (cleanShopName.length < 2) {
    throw new Error('Shop Name is required.');
  }
  if (!input.password || input.password.length < 6) {
    throw new Error('Password must be at least 6 characters.');
  }

  const phoneNorm = normalizeMobileNumber(input.phone);
  const waInput = (input.whatsappNumber || '').trim();
  if (!waInput) {
    throw new Error(
      'Owner WhatsApp Number is mandatory. / دکان کے اصل مالک کا واٹس ایپ نمبر درج کرنا لازمی ہے۔'
    );
  }
  if (input.whatsappVerified === false) {
    throw new Error(
      'Please verify and confirm the Original Shop Owner WhatsApp number. / براہِ کرم مالک کے واٹس ایپ نمبر کی تصدیق کریں۔'
    );
  }
  const waNorm = normalizeWhatsAppContact(
    waInput,
    input.countryIso || input.countryCode || '+92'
  );
  if (!waNorm.valid) {
    throw new Error(
      waNorm.error ||
        'Please enter a valid international WhatsApp number with country code (e.g. +923001234567).'
    );
  }
  let altE164 = '';
  if (input.alternativePhone && input.alternativePhone.trim()) {
    const altNorm = normalizeWhatsAppContact(
      input.alternativePhone,
      input.countryIso || waNorm.countryCode
    );
    if (!altNorm.valid) {
      throw new Error(
        altNorm.error ||
          'Alternative Contact Number is invalid. Please enter a valid phone number or leave blank.'
      );
    }
    altE164 = altNorm.e164;
  }
  const resolvedLangMeta = getLanguageMeta(input.preferredLanguage || 'en');
  const contactEmail = (input.email || '').trim().toLowerCase();
  if (contactEmail) {
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contactEmail)) {
      throw new Error('Please enter a valid Email Address or leave it blank.');
    }
  }
  const authEmail = contactEmail || buildSyntheticAuthEmail(phoneNorm.key);
  const nameKey = normalizeShopNameKey(cleanShopName);
  if (nameKey.length < 2) {
    throw new Error('Please enter a valid Shop Name.');
  }

  // Pre-check uniqueness before creating Firebase Auth user
  const [preNameSnap, prePhoneSnap, preLoginSnap] = await Promise.all([
    getDoc(doc(db, 'shop_name_index', nameKey)).catch(() => null),
    getDoc(doc(db, 'owner_phone_index', phoneNorm.key)).catch(() => null),
    getDoc(doc(db, 'login_lookup', phoneNorm.key)).catch(() => null),
  ]);
  if (preNameSnap?.exists()) {
    throw new Error(
      `A shop named "${cleanShopName}" is already registered. Duplicate shops are not allowed. / یہ دکان پہلے سے رجسٹرڈ ہے۔`
    );
  }
  if (prePhoneSnap?.exists() || preLoginSnap?.exists()) {
    throw new Error(
      `Mobile number ${phoneNorm.display} is already registered. Please sign in instead. / یہ موبائل نمبر پہلے سے رجسٹرڈ ہے۔`
    );
  }

  const cred = await createUserWithEmailAndPassword(auth, authEmail, input.password);
  const fbUser = cred.user;
  await updateProfile(fbUser, { displayName: cleanOwnerName }).catch(() => {});

  const nowUtc = getUtcIsoNow();
  const shopId = `shop_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
  const inviteCode = await allocateUniqueShopCode();
  const trialFields = buildInitialTrialFields(Date.now());

  try {
    const result = await withFirestoreRetry(
      () =>
        runTransaction(db, async (tx) => {
          const counterRef = doc(db, 'platform_counters', 'ids');
          const nameIdxRef = doc(db, 'shop_name_index', nameKey);
          const phoneIdxRef = doc(db, 'owner_phone_index', phoneNorm.key);
          const loginRef = doc(db, 'login_lookup', phoneNorm.key);

          const [counterSnap, nameIdxSnap, phoneIdxSnap, loginSnap] = await Promise.all([
            tx.get(counterRef),
            tx.get(nameIdxRef),
            tx.get(phoneIdxRef),
            tx.get(loginRef),
          ]);

          if (nameIdxSnap.exists()) {
            throw new Error(
              `A shop named "${cleanShopName}" is already registered. Duplicate shops are not allowed.`
            );
          }
          if (phoneIdxSnap.exists() || loginSnap.exists()) {
            throw new Error(
              `Mobile number ${phoneNorm.display} is already registered with an existing account.`
            );
          }

          const cData = counterSnap.exists() ? counterSnap.data() : {};
          const shopNum = Math.max(1001, Number(cData.nextShopNum || 1001));
          const ownerNum = Math.max(1001, Number(cData.nextOwnerNum || 1001));
          const empNum = Math.max(10001, Number(cData.nextEmpNum || 10001));

          const shopCode = `MC-SHOP-${shopNum}`;
          const ownerId = `MC-OWNER-${ownerNum}`;

          const shopDoc: ShopDocument = {
            shopId,
            shopCode,
            name: cleanShopName,
            normalizedShopName: nameKey,
            ownerUid: fbUser.uid,
            ownerId,
            ownerName: cleanOwnerName,
            ownerEmail: authEmail,
            ownerPhone: phoneNorm.display,
            ownerWhatsApp: waNorm.e164,
            ownerWhatsAppCountryCode: waNorm.countryCode,
            ownerCountryIso: waNorm.countryIso,
            ownerCountryName: waNorm.countryName,
            ownerCountryFlag: waNorm.countryFlag,
            ...(altE164 ? { ownerAlternativePhone: altE164 } : {}),
            ownerWhatsAppVerified: true,
            ownerWhatsAppOtpVerified: Boolean(input.whatsappOtpVerified),
            ownerWhatsAppVerifiedAtUtc: nowUtc,
            ownerContactUpdatedAtUtc: nowUtc,
            inviteCode,
            status: 'active',
            currency: 'PKR',
            timezone: 'Asia/Karachi',
            phone: phoneNorm.display,
            address: (input.address || '').trim(),
            logoUrl: '/logo-192.webp',
            invoiceHeader: cleanShopName,
            invoiceFooter: 'THANK YOU FOR SHOPPING!',
            thankYouMessage: 'THANK YOU FOR SHOPPING!',
            defaultInvoiceLayout: 'a4',
            defaultLanguage: resolvedLangMeta.code,
            allowEmployeeBillDiscount: true,
            maxGlobalDiscountPct: 50,
            ...trialFields,
            createdAtUtc: nowUtc,
            updatedAtUtc: nowUtc,
          };

          tx.set(counterRef, {
            nextShopNum: shopNum + 1,
            nextOwnerNum: ownerNum + 1,
            nextEmpNum: empNum,
            updatedAtUtc: nowUtc,
          });
          tx.set(nameIdxRef, {
            nameKey,
            shopId,
            shopCode,
            ownerUid: fbUser.uid,
            createdAtUtc: nowUtc,
          });
          tx.set(phoneIdxRef, {
            phoneKey: phoneNorm.key,
            ownerUid: fbUser.uid,
            ownerId,
            shopId,
            createdAtUtc: nowUtc,
          });
          tx.set(doc(db, 'shop_code_index', shopCode), {
            shopCode,
            shopId,
            shopName: cleanShopName,
            ownerId,
            ownerName: cleanOwnerName,
            inviteCode,
            status: 'active',
            createdAtUtc: nowUtc,
          });
          tx.set(loginRef, {
            phoneKey: phoneNorm.key,
            authEmail,
            uid: fbUser.uid,
            role: 'owner',
            createdAtUtc: nowUtc,
          });
          tx.set(doc(db, 'shops', shopId), shopDoc);
          tx.set(doc(db, 'shops', shopId, 'members', fbUser.uid), {
            uid: fbUser.uid,
            shopId,
            shopCode,
            ownerId,
            name: cleanOwnerName,
            email: authEmail,
            contactEmail,
            phone: phoneNorm.display,
            whatsappNumber: waNorm.e164,
            countryCode: waNorm.countryCode,
            countryIso: waNorm.countryIso,
            countryName: waNorm.countryName,
            countryFlag: waNorm.countryFlag,
            preferredLanguage: resolvedLangMeta.code,
            preferredLanguageName: resolvedLangMeta.name,
            ...(altE164 ? { alternativePhone: altE164 } : {}),
            role: 'owner',
            status: 'active',
            maxDiscountPct: 100,
            maxDiscountFixed: 1000000,
            permissions: DEFAULT_OWNER_PERMISSIONS,
            joinedAtUtc: nowUtc,
            lastLoginAtUtc: nowUtc,
          });
          tx.set(doc(db, 'invites', inviteCode), {
            inviteCode,
            shopId,
            shopCode,
            shopName: cleanShopName,
            ownerId,
            ownerName: cleanOwnerName,
            status: 'active',
            createdByUid: fbUser.uid,
            createdAtUtc: nowUtc,
            updatedAtUtc: nowUtc,
          });
          tx.set(doc(db, 'shop_directory', shopId), {
            shopId,
            shopCode,
            name: cleanShopName,
            nameLower: cleanShopName.toLowerCase(),
            ownerId,
            ownerName: cleanOwnerName,
            inviteCode,
            inviteCodeStatus: 'active',
            status: 'active',
            updatedAtUtc: nowUtc,
          });
          tx.set(doc(db, 'users', fbUser.uid), {
            uid: fbUser.uid,
            name: cleanOwnerName,
            email: authEmail,
            contactEmail,
            authEmail,
            phone: phoneNorm.display,
            whatsappNumber: waNorm.e164,
            countryCode: waNorm.countryCode,
            countryIso: waNorm.countryIso,
            countryName: waNorm.countryName,
            countryFlag: waNorm.countryFlag,
            whatsappVerified: true,
            preferredLanguage: resolvedLangMeta.code,
            preferredLanguageName: resolvedLangMeta.name,
            ...(altE164 ? { alternativePhone: altE164 } : {}),
            role: 'owner',
            accountType: 'OWNER',
            approvalStatus: 'APPROVED',
            ownerId,
            shopId,
            shopCode,
            shopName: cleanShopName,
            status: 'active',
            createdAtUtc: nowUtc,
            lastLoginAtUtc: nowUtc,
            lastActiveAtUtc: nowUtc,
          });

          return { shopCode, ownerId };
        }),
      1,
      400
    );

    if (contactEmail) {
      await sendEmailVerification(fbUser).catch(() => {});
    }
    return {
      needsVerification: Boolean(contactEmail) && !fbUser.emailVerified,
      shopId,
      shopCode: result.shopCode,
      ownerId: result.ownerId,
      inviteCode,
    };
  } catch (err) {
    await fbUser.delete().catch(() => {});
    if (
      err instanceof Error &&
      (err.message.includes('already registered') || err.message.includes('Duplicate'))
    ) {
      throw err;
    }
    handleFirestoreError(err, OperationType.WRITE, `shops/${shopId}`);
  }
}

export async function searchRegisteredShops(searchTerm = ''): Promise<ShopDirectoryEntry[]> {
  try {
    const snap = await getDocs(
      query(collection(db, 'shop_directory'), where('status', '==', 'active'), limit(80))
    );
    const term = searchTerm.trim().toLowerCase();
    const list = snap.docs
      .map((d) => d.data() as ShopDirectoryEntry)
      .filter((s) => s.status === 'active');
    if (!term) return list.slice(0, 25);
    return list
      .filter(
        (s) =>
          s.nameLower.includes(term) ||
          s.name.toLowerCase().includes(term) ||
          s.shopCode.toLowerCase().includes(term) ||
          s.ownerName.toLowerCase().includes(term) ||
          s.ownerId.toLowerCase().includes(term) ||
          s.inviteCode.toLowerCase().includes(term)
      )
      .slice(0, 25);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'shop_directory');
  }
}

export async function verifyRegisteredShop(queryOrCode: string): Promise<ShopDirectoryEntry> {
  const raw = queryOrCode.trim();
  if (!raw) {
    throw new Error('Please enter a Shop Name, Shop ID (e.g., MC-SHOP-1001), or Connection Code.');
  }
  const upper = raw.toUpperCase();

  // 1) Try direct Shop ID / MC-SHOP-XXXX index
  if (/^[A-Z0-9-]{4,32}$/.test(upper)) {
    const codeIdx = await getDoc(doc(db, 'shop_code_index', upper)).catch(() => null);
    if (codeIdx?.exists()) {
      const idxData = codeIdx.data() as { shopId?: string };
      if (idxData.shopId) {
        const dirSnap = await getDoc(doc(db, 'shop_directory', idxData.shopId)).catch(() => null);
        if (dirSnap?.exists() && dirSnap.data()?.status === 'active') {
          return dirSnap.data() as ShopDirectoryEntry;
        }
      }
    }

    // 2) Try invite/connection code
    const invSnap = await getDoc(doc(db, 'invites', upper)).catch(() => null);
    if (invSnap?.exists() && invSnap.data()?.status === 'active') {
      const inv = invSnap.data() as ShopCodeLookup;
      const dirSnap = await getDoc(doc(db, 'shop_directory', inv.shopId)).catch(() => null);
      if (dirSnap?.exists()) {
        return dirSnap.data() as ShopDirectoryEntry;
      }
      return {
        shopId: inv.shopId,
        shopCode: inv.shopCode || upper,
        name: inv.shopName,
        nameLower: inv.shopName.toLowerCase(),
        ownerId: inv.ownerId || 'MC-OWNER-LEGACY',
        ownerName: inv.ownerName || 'Shop Owner',
        inviteCode: inv.inviteCode || upper,
        inviteCodeStatus: 'active',
        status: 'active',
        updatedAtUtc: getUtcIsoNow(),
      };
    }
  }

  // 3) Fallback: search directory by exact/matching name or shopId
  const dirDocSnap = await getDoc(doc(db, 'shop_directory', raw)).catch(() => null);
  if (dirDocSnap?.exists() && dirDocSnap.data()?.status === 'active') {
    return dirDocSnap.data() as ShopDirectoryEntry;
  }

  const allMatches = await searchRegisteredShops(raw);
  const exact = allMatches.find(
    (s) =>
      s.shopCode.toUpperCase() === upper ||
      s.inviteCode.toUpperCase() === upper ||
      s.name.toLowerCase() === raw.toLowerCase()
  );
  if (exact) return exact;
  if (allMatches.length === 1) return allMatches[0];
  if (allMatches.length > 1) {
    throw new Error('Multiple shops matched this name. Please select your exact shop from the verified list.');
  }
  throw new Error(
    'No registered active shop matched that Shop Name, Shop ID, or Code. Please verify with the Shop Owner. / کوئی دکان نہیں ملی۔'
  );
}

export async function verifyShopConnectionCode(rawCode: string): Promise<ShopCodeLookup> {
  const cleanCode = rawCode.trim().toUpperCase();
  if (!/^[A-Z0-9-]{4,32}$/.test(cleanCode)) {
    throw new Error('Please enter a valid Shop Connection Code or Shop ID (e.g., MC-SHOP-1001 or MC-XXXX-XXXX).');
  }

  try {
    const dirEntry = await verifyRegisteredShop(cleanCode);
    return {
      inviteCode: dirEntry.inviteCode || cleanCode,
      shopId: dirEntry.shopId,
      shopCode: dirEntry.shopCode || cleanCode,
      shopName: dirEntry.name,
      ownerId: dirEntry.ownerId,
      ownerName: dirEntry.ownerName,
      status: 'active',
    };
  } catch (err) {
    if (err instanceof Error && err.message.includes('No registered active shop')) {
      throw new Error('No registered shop found for this Code or Shop ID. Please verify with the Shop Owner.');
    }
    throw err;
  }
}

export async function submitEmployeeJoinRequest(input: {
  existingFbUser?: FirebaseUser | null;
  name: string;
  email?: string;
  password?: string;
  phone: string;
  connectionCode?: string;
  shopId?: string;
}): Promise<{
  shopId: string;
  shopCode: string;
  shopName: string;
  ownerId: string;
  ownerName: string;
  employeeCode: string;
  connectionCode: string;
  uid: string;
}> {
  const cleanName = input.name.trim();
  if (cleanName.length < 2) {
    throw new Error('Please enter your full name.');
  }

  const phoneNorm = normalizeMobileNumber(input.phone || '');
  const verifiedShop = await verifyRegisteredShop(input.shopId || input.connectionCode || '');
  const contactEmail = (input.email || '').trim().toLowerCase();
  if (contactEmail) {
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contactEmail)) {
      throw new Error('Please enter a valid Email Address or leave it blank.');
    }
  }

  let fbUser = input.existingFbUser || null;
  let createdNewAuth = false;

  if (!fbUser) {
    if (!input.password || input.password.length < 6) {
      throw new Error('Password must be at least 6 characters.');
    }
    const existingLogin = await getDoc(doc(db, 'login_lookup', phoneNorm.key)).catch(() => null);
    if (existingLogin?.exists()) {
      throw new Error(
        `Mobile number ${phoneNorm.display} is already registered. Please sign in directly. / یہ موبائل نمبر پہلے سے رجسٹرڈ ہے۔`
      );
    }
    const authEmailToUse = contactEmail || buildSyntheticAuthEmail(phoneNorm.key);
    const cred = await createUserWithEmailAndPassword(auth, authEmailToUse, input.password);
    fbUser = cred.user;
    createdNewAuth = true;
    await updateProfile(fbUser, { displayName: cleanName }).catch(() => {});
  }

  const authEmail = (fbUser.email || contactEmail || buildSyntheticAuthEmail(phoneNorm.key)).trim().toLowerCase();
  const displayContactEmail = contactEmail || (!isSyntheticAuthEmail(authEmail) ? authEmail : '');
  const nowUtc = getUtcIsoNow();

  try {
    const employeeCode = await withFirestoreRetry(
      () =>
        runTransaction(db, async (tx) => {
          const userRef = doc(db, 'users', fbUser!.uid);
          const reqRef = doc(db, 'shops', verifiedShop.shopId, 'join_requests', fbUser!.uid);
          const counterRef = doc(db, 'platform_counters', 'ids');
          const loginRef = doc(db, 'login_lookup', phoneNorm.key);

          const [existingUserSnap, existingReqSnap, counterSnap, loginSnap] = await Promise.all([
            tx.get(userRef),
            tx.get(reqRef),
            tx.get(counterRef),
            tx.get(loginRef),
          ]);

          if (existingUserSnap.exists()) {
            const existingData = existingUserSnap.data() as PlatformUserRow;
            if (existingData.status === 'active' && existingData.shopId) {
              throw new Error('Your account is already active in a shop. Please sign in directly.');
            }
          }
          if (loginSnap.exists() && loginSnap.data()?.uid !== fbUser!.uid) {
            throw new Error(
              `Mobile number ${phoneNorm.display} is already linked to another account.`
            );
          }

          let allocatedEmpCode =
            (existingReqSnap.exists() && existingReqSnap.data()?.employeeCode) ||
            (existingUserSnap.exists() && existingUserSnap.data()?.employeeCode) ||
            '';

          if (!allocatedEmpCode) {
            const cData = counterSnap.exists() ? counterSnap.data() : {};
            const shopNum = Math.max(1001, Number(cData.nextShopNum || 1001));
            const ownerNum = Math.max(1001, Number(cData.nextOwnerNum || 1001));
            const empNum = Math.max(10001, Number(cData.nextEmpNum || 10001));
            allocatedEmpCode = `MC-EMP-${empNum}`;
            tx.set(counterRef, {
              nextShopNum: shopNum,
              nextOwnerNum: ownerNum,
              nextEmpNum: empNum + 1,
              updatedAtUtc: nowUtc,
            });
            tx.set(doc(db, 'employee_code_index', allocatedEmpCode), {
              employeeCode: allocatedEmpCode,
              uid: fbUser!.uid,
              shopId: verifiedShop.shopId,
              createdAtUtc: nowUtc,
            });
          }

          tx.set(loginRef, {
            phoneKey: phoneNorm.key,
            authEmail,
            uid: fbUser!.uid,
            role: 'employee',
            createdAtUtc: nowUtc,
          });

          if (!existingUserSnap.exists()) {
            tx.set(userRef, {
              uid: fbUser!.uid,
              name: cleanName,
              email: authEmail,
              contactEmail: displayContactEmail,
              authEmail,
              phone: phoneNorm.display,
              role: 'employee',
              accountType: 'EMPLOYEE',
              approvalStatus: 'PENDING_APPROVAL',
              employeeCode: allocatedEmpCode,
              status: 'pending_approval',
              pendingShopId: verifiedShop.shopId,
              pendingShopName: verifiedShop.name,
              pendingOwnerId: verifiedShop.ownerId,
              pendingOwnerName: verifiedShop.ownerName,
              pendingCode: verifiedShop.inviteCode || verifiedShop.shopCode,
              createdAtUtc: nowUtc,
              lastLoginAtUtc: nowUtc,
              lastActiveAtUtc: nowUtc,
            });
          } else {
            tx.update(userRef, {
              name: cleanName,
              phone: phoneNorm.display,
              contactEmail: displayContactEmail,
              employeeCode: allocatedEmpCode,
              accountType: 'EMPLOYEE',
              approvalStatus: 'PENDING_APPROVAL',
              status: 'pending_approval',
              pendingShopId: verifiedShop.shopId,
              pendingShopName: verifiedShop.name,
              pendingOwnerId: verifiedShop.ownerId,
              pendingOwnerName: verifiedShop.ownerName,
              pendingCode: verifiedShop.inviteCode || verifiedShop.shopCode,
              lastActiveAtUtc: nowUtc,
            });
          }

          if (existingReqSnap.exists() && existingReqSnap.data()?.status === 'rejected') {
            tx.update(reqRef, {
              employeeCode: allocatedEmpCode,
              name: cleanName,
              phone: phoneNorm.display,
              contactEmail: displayContactEmail,
              shopCode: verifiedShop.shopCode,
              ownerId: verifiedShop.ownerId,
              ownerName: verifiedShop.ownerName,
              connectionCode: verifiedShop.inviteCode || verifiedShop.shopCode,
              shopName: verifiedShop.name,
              status: 'pending',
              rejectionReason: '',
              requestedAtUtc: nowUtc,
            });
          } else if (!existingReqSnap.exists()) {
            tx.set(reqRef, {
              uid: fbUser!.uid,
              employeeCode: allocatedEmpCode,
              shopId: verifiedShop.shopId,
              shopCode: verifiedShop.shopCode,
              shopName: verifiedShop.name,
              ownerId: verifiedShop.ownerId,
              ownerName: verifiedShop.ownerName,
              connectionCode: verifiedShop.inviteCode || verifiedShop.shopCode,
              name: cleanName,
              email: authEmail,
              contactEmail: displayContactEmail,
              phone: phoneNorm.display,
              status: 'pending',
              requestedAtUtc: nowUtc,
            });
          }

          return allocatedEmpCode;
        }),
      1,
      400
    );

    if (createdNewAuth && displayContactEmail) {
      await sendEmailVerification(fbUser).catch(() => {});
    }

    return {
      shopId: verifiedShop.shopId,
      shopCode: verifiedShop.shopCode,
      shopName: verifiedShop.name,
      ownerId: verifiedShop.ownerId,
      ownerName: verifiedShop.ownerName,
      employeeCode,
      connectionCode: verifiedShop.inviteCode || verifiedShop.shopCode,
      uid: fbUser.uid,
    };
  } catch (err) {
    if (createdNewAuth) {
      await fbUser.delete().catch(() => {});
    }
    if (
      err instanceof Error &&
      (err.message.includes('already active') || err.message.includes('already linked'))
    ) {
      throw err;
    }
    handleFirestoreError(err, OperationType.WRITE, `shops/${verifiedShop.shopId}/join_requests/${fbUser.uid}`);
  }
}

export async function signUpEmployeeWithInvite(input: {
  name: string;
  email?: string;
  password: string;
  inviteCode: string;
  phone: string;
}): Promise<{ shopName: string; shopCode: string; employeeCode: string }> {
  const res = await submitEmployeeJoinRequest({
    name: input.name,
    email: input.email,
    password: input.password,
    phone: input.phone,
    connectionCode: input.inviteCode,
  });
  return { shopName: res.shopName, shopCode: res.shopCode, employeeCode: res.employeeCode };
}

export async function signInWithEmail(identifier: string, password: string): Promise<FirebaseUser> {
  const resolvedEmail = await resolveLoginEmail(identifier);
  const cred = await signInWithEmailAndPassword(auth, resolvedEmail, password);
  return cred.user;
}

export async function signInWithGooglePopup(): Promise<FirebaseUser> {
  const cred = await signInWithPopup(auth, googleProvider);
  return cred.user;
}

export async function completeGoogleShopOnboarding(
  fbUser: FirebaseUser,
  mode: 'owner' | 'employee',
  data: {
    name?: string;
    shopName?: string;
    phone?: string;
    whatsappNumber?: string;
    countryCode?: string;
    countryIso?: string;
    alternativePhone?: string;
    whatsappVerified?: boolean;
    whatsappOtpVerified?: boolean;
    preferredLanguage?: Language;
    address?: string;
    inviteCode?: string;
    shopId?: string;
  }
): Promise<void> {
  const nowUtc = getUtcIsoNow();
  const displayName = (data.name || fbUser.displayName || fbUser.email?.split('@')[0] || 'User').trim();
  const email = (fbUser.email || '').toLowerCase();
  const phoneNorm = normalizeMobileNumber(data.phone || '');

  if (mode === 'owner') {
    const cleanShopName = (data.shopName || '').trim();
    if (cleanShopName.length < 2) {
      throw new Error('Shop Name is required.');
    }
    const rawWa = (data.whatsappNumber || '').trim();
    if (!rawWa) {
      throw new Error(
        'Owner WhatsApp Number is mandatory. / دکان کے اصل مالک کا واٹس ایپ نمبر درج کرنا لازمی ہے۔'
      );
    }
    if (data.whatsappVerified === false) {
      throw new Error(
        'Please verify and confirm the Original Shop Owner WhatsApp number.'
      );
    }
    const waNorm = normalizeWhatsAppContact(
      rawWa,
      data.countryIso || data.countryCode || '+92'
    );
    if (!waNorm.valid) {
      throw new Error(
        waNorm.error ||
          'Please enter a valid international WhatsApp number with country code (e.g. +923001234567).'
      );
    }
    let altE164 = '';
    if (data.alternativePhone && data.alternativePhone.trim()) {
      const altNorm = normalizeWhatsAppContact(
        data.alternativePhone,
        data.countryIso || waNorm.countryCode
      );
      if (!altNorm.valid) {
        throw new Error(
          altNorm.error ||
            'Alternative Contact Number is invalid. Please enter a valid phone number or leave blank.'
        );
      }
      altE164 = altNorm.e164;
    }
    const resolvedLangMeta = getLanguageMeta(data.preferredLanguage || 'en');
    const nameKey = normalizeShopNameKey(cleanShopName);
    const shopId = `shop_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
    const inviteCode = await allocateUniqueShopCode();
    const trialFields = buildInitialTrialFields(Date.now());

    await runTransaction(db, async (tx) => {
      const counterRef = doc(db, 'platform_counters', 'ids');
      const nameIdxRef = doc(db, 'shop_name_index', nameKey);
      const phoneIdxRef = doc(db, 'owner_phone_index', phoneNorm.key);
      const [counterSnap, nameIdxSnap, phoneIdxSnap] = await Promise.all([
        tx.get(counterRef),
        tx.get(nameIdxRef),
        tx.get(phoneIdxRef),
      ]);
      if (nameIdxSnap.exists()) {
        throw new Error(`A shop named "${cleanShopName}" is already registered.`);
      }
      if (phoneIdxSnap.exists()) {
        throw new Error(`Mobile number ${phoneNorm.display} is already registered.`);
      }

      const cData = counterSnap.exists() ? counterSnap.data() : {};
      const shopNum = Math.max(1001, Number(cData.nextShopNum || 1001));
      const ownerNum = Math.max(1001, Number(cData.nextOwnerNum || 1001));
      const empNum = Math.max(10001, Number(cData.nextEmpNum || 10001));
      const shopCode = `MC-SHOP-${shopNum}`;
      const ownerId = `MC-OWNER-${ownerNum}`;

      tx.set(counterRef, {
        nextShopNum: shopNum + 1,
        nextOwnerNum: ownerNum + 1,
        nextEmpNum: empNum,
        updatedAtUtc: nowUtc,
      });
      tx.set(nameIdxRef, { nameKey, shopId, shopCode, ownerUid: fbUser.uid, createdAtUtc: nowUtc });
      tx.set(phoneIdxRef, { phoneKey: phoneNorm.key, ownerUid: fbUser.uid, ownerId, shopId, createdAtUtc: nowUtc });
      tx.set(doc(db, 'shop_code_index', shopCode), {
        shopCode,
        shopId,
        shopName: cleanShopName,
        ownerId,
        ownerName: displayName,
        inviteCode,
        status: 'active',
        createdAtUtc: nowUtc,
      });
      tx.set(doc(db, 'login_lookup', phoneNorm.key), {
        phoneKey: phoneNorm.key,
        authEmail: email,
        uid: fbUser.uid,
        role: 'owner',
        createdAtUtc: nowUtc,
      });
      tx.set(doc(db, 'shops', shopId), {
        shopId,
        shopCode,
        name: cleanShopName,
        normalizedShopName: nameKey,
        ownerUid: fbUser.uid,
        ownerId,
        ownerName: displayName,
        ownerEmail: email,
        ownerPhone: phoneNorm.display,
        ownerWhatsApp: waNorm.e164,
        ownerWhatsAppCountryCode: waNorm.countryCode,
        ownerCountryIso: waNorm.countryIso,
        ownerCountryName: waNorm.countryName,
        ownerCountryFlag: waNorm.countryFlag,
        ...(altE164 ? { ownerAlternativePhone: altE164 } : {}),
        ownerWhatsAppVerified: true,
        ownerWhatsAppOtpVerified: Boolean(data.whatsappOtpVerified),
        ownerWhatsAppVerifiedAtUtc: nowUtc,
        ownerContactUpdatedAtUtc: nowUtc,
        inviteCode,
        status: 'active',
        currency: 'PKR',
        timezone: 'Asia/Karachi',
        phone: phoneNorm.display,
        address: (data.address || '').trim(),
        logoUrl: '/logo-192.webp',
        invoiceHeader: cleanShopName,
        invoiceFooter: 'THANK YOU FOR SHOPPING!',
        thankYouMessage: 'THANK YOU FOR SHOPPING!',
        defaultInvoiceLayout: 'a4',
        defaultLanguage: resolvedLangMeta.code,
        allowEmployeeBillDiscount: true,
        maxGlobalDiscountPct: 50,
        ...trialFields,
        createdAtUtc: nowUtc,
        updatedAtUtc: nowUtc,
      });
      tx.set(doc(db, 'shops', shopId, 'members', fbUser.uid), {
        uid: fbUser.uid,
        shopId,
        shopCode,
        ownerId,
        name: displayName,
        email,
        contactEmail: email,
        phone: phoneNorm.display,
        whatsappNumber: waNorm.e164,
        countryCode: waNorm.countryCode,
        countryIso: waNorm.countryIso,
        countryName: waNorm.countryName,
        countryFlag: waNorm.countryFlag,
        preferredLanguage: resolvedLangMeta.code,
        preferredLanguageName: resolvedLangMeta.name,
        ...(altE164 ? { alternativePhone: altE164 } : {}),
        role: 'owner',
        status: 'active',
        maxDiscountPct: 100,
        maxDiscountFixed: 1000000,
        permissions: DEFAULT_OWNER_PERMISSIONS,
        joinedAtUtc: nowUtc,
        lastLoginAtUtc: nowUtc,
      });
      tx.set(doc(db, 'invites', inviteCode), {
        inviteCode,
        shopId,
        shopCode,
        shopName: cleanShopName,
        ownerId,
        ownerName: displayName,
        status: 'active',
        createdByUid: fbUser.uid,
        createdAtUtc: nowUtc,
        updatedAtUtc: nowUtc,
      });
      tx.set(doc(db, 'shop_directory', shopId), {
        shopId,
        shopCode,
        name: cleanShopName,
        nameLower: cleanShopName.toLowerCase(),
        ownerId,
        ownerName: displayName,
        inviteCode,
        inviteCodeStatus: 'active',
        status: 'active',
        updatedAtUtc: nowUtc,
      });
      tx.set(doc(db, 'users', fbUser.uid), {
        uid: fbUser.uid,
        name: displayName,
        email,
        contactEmail: email,
        authEmail: email,
        phone: phoneNorm.display,
        whatsappNumber: waNorm.e164,
        countryCode: waNorm.countryCode,
        countryIso: waNorm.countryIso,
        countryName: waNorm.countryName,
        countryFlag: waNorm.countryFlag,
        whatsappVerified: true,
        preferredLanguage: resolvedLangMeta.code,
        preferredLanguageName: resolvedLangMeta.name,
        ...(altE164 ? { alternativePhone: altE164 } : {}),
        role: 'owner',
        accountType: 'OWNER',
        approvalStatus: 'APPROVED',
        ownerId,
        shopId,
        shopCode,
        shopName: cleanShopName,
        status: 'active',
        createdAtUtc: nowUtc,
        lastLoginAtUtc: nowUtc,
        lastActiveAtUtc: nowUtc,
      });
    });
  } else {
    await submitEmployeeJoinRequest({
      existingFbUser: fbUser,
      name: displayName,
      phone: phoneNorm.display,
      connectionCode: data.inviteCode || '',
      shopId: data.shopId,
    });
  }
}

export function subscribeUserNotifications(
  uid: string,
  onData: (items: UserNotification[]) => void
): Unsubscribe {
  const path = `users/${uid}/notifications`;
  const q = query(collection(db, path), orderBy('createdAtUtc', 'desc'), limit(30));
  return onSnapshot(
    q,
    (snap) => {
      onData(snap.docs.map((d) => d.data() as UserNotification));
    },
    () => {}
  );
}

export async function markUserNotificationRead(uid: string, notifId: string): Promise<void> {
  await updateDoc(doc(db, 'users', uid, 'notifications', notifId), {
    read: true,
    readAtUtc: getUtcIsoNow(),
  }).catch(() => {});
}

export function validatePasswordStrength(pw: string): { valid: boolean; message?: string } {
  if (!pw || pw.length < 8) {
    return { valid: false, message: 'Password must be at least 8 characters long.' };
  }
  if (!/[a-z]/.test(pw) || !/[A-Z]/.test(pw) || !/[0-9]/.test(pw)) {
    return {
      valid: false,
      message: 'Password must include uppercase (A-Z), lowercase (a-z), and at least one number (0-9).',
    };
  }
  return { valid: true };
}

export interface AuthProviderSummary {
  hasPasswordProvider: boolean;
  hasGoogleProvider: boolean;
  authEmail: string;
  isSyntheticEmail: boolean;
  providers: string[];
}

export function getCurrentAuthProviderInfo(): AuthProviderSummary {
  const fbUser = auth.currentUser;
  const providers = (fbUser?.providerData || []).map((p) => p?.providerId || '').filter(Boolean);
  const authEmail = (fbUser?.email || '').toLowerCase();
  return {
    hasPasswordProvider: providers.includes('password'),
    hasGoogleProvider: providers.includes('google.com'),
    authEmail,
    isSyntheticEmail: isSyntheticAuthEmail(authEmail),
    providers,
  };
}

export async function sendPasswordResetEmailForUser(identifierOrEmail: string): Promise<string> {
  const clean = identifierOrEmail.trim();
  if (!clean) {
    throw new Error('Please enter your registered email address.');
  }
  let targetEmail = clean.toLowerCase();
  if (!clean.includes('@')) {
    const resolved = await resolveLoginEmail(clean);
    if (isSyntheticAuthEmail(resolved)) {
      throw new Error(
        'This mobile-only account does not have a real email address linked. Please enter your registered email address or contact your Shop Owner / Support (03028808901).'
      );
    }
    targetEmail = resolved;
  }
  if (isSyntheticAuthEmail(targetEmail)) {
    throw new Error(
      'Password reset emails require a verified real email address. Please enter a valid email address.'
    );
  }
  await sendPasswordResetEmail(auth, targetEmail);
  return targetEmail;
}

export async function resendVerificationForCurrentUser(): Promise<void> {
  if (!auth.currentUser) throw new Error('Not signed in.');
  await sendEmailVerification(auth.currentUser);
}

export async function changeCurrentUserPassword(currentPassword: string, newPassword: string): Promise<void> {
  const fbUser = auth.currentUser;
  if (!fbUser || !fbUser.email) throw new Error('Authenticated email session required.');

  const providerInfo = getCurrentAuthProviderInfo();
  if (!providerInfo.hasPasswordProvider) {
    throw new Error(
      'Your account currently uses Google Sign-In without an email password. Use "Forgot Password" in your Profile to set a password via email verification, or manage your password in your Google Account.'
    );
  }

  if (!currentPassword) {
    throw new Error('Please enter your current password.');
  }
  const policy = validatePasswordStrength(newPassword);
  if (!policy.valid) {
    throw new Error(policy.message || 'New password does not meet security requirements.');
  }
  if (currentPassword === newPassword) {
    throw new Error('New password must be different from your current password.');
  }

  try {
    const cred = EmailAuthProvider.credential(fbUser.email, currentPassword);
    await reauthenticateWithCredential(fbUser, cred);
    await updatePassword(fbUser, newPassword);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.includes('auth/wrong-password') || msg.includes('auth/invalid-credential')) {
      throw new Error('Current password is incorrect. Please verify and try again.');
    }
    if (msg.includes('auth/weak-password')) {
      throw new Error('New password is too weak. Please use at least 8 characters with letters and numbers.');
    }
    if (msg.includes('auth/requires-recent-login')) {
      throw new Error('Please sign out and sign back in to confirm your identity before changing your password.');
    }
    if (msg.includes('auth/too-many-requests')) {
      throw new Error('Too many failed verification attempts. Please wait a few minutes and try again.');
    }
    throw err instanceof Error ? err : new Error(msg);
  }
}

export async function updateUserSaveLoginPreference(uid: string, enabled: boolean): Promise<void> {
  if (!uid) return;
  await updateDoc(doc(db, 'users', uid), {
    saveLoginPreference: Boolean(enabled),
    lastActiveAtUtc: getUtcIsoNow(),
  }).catch(() => {});
}

export async function signOutFirebase(): Promise<void> {
  await signOut(auth);
}

const inFlightSessionResolutions = new Map<string, Promise<SessionResolution>>();

export async function resolveCurrentUserSession(fbUser: FirebaseUser): Promise<SessionResolution> {
  const existing = inFlightSessionResolutions.get(fbUser.uid);
  if (existing) return existing;
  const promise = resolveCurrentUserSessionInternal(fbUser).finally(() => {
    inFlightSessionResolutions.delete(fbUser.uid);
  });
  inFlightSessionResolutions.set(fbUser.uid, promise);
  return promise;
}

async function resolveCurrentUserSessionInternal(fbUser: FirebaseUser): Promise<SessionResolution> {
  const email = (fbUser.email || '').toLowerCase();
  const nowUtc = getUtcIsoNow();

  // Zero-secret server & Firestore-rules Super Admin verification (never exposes Primary Super Admin email in frontend bundle)
  let isVerifiedSuperAdmin = false;
  let adminTier: 'primary' | 'secondary' = 'secondary';
  let adminPermissions: SecondarySuperAdminPermissions = DEFAULT_SECONDARY_SUPER_ADMIN_PERMISSIONS;
  let saRecordData: Partial<SuperAdminRecord> | null = null;

  if (fbUser.emailVerified) {
    const idToken = await fbUser.getIdToken().catch(() => '');
    const [serverCheck, existingSaSnap, existingUserSnap] = await Promise.all([
      idToken ? verifyServerPrimaryAdminSession(idToken) : Promise.resolve(null),
      getDoc(doc(db, 'super_admins', fbUser.uid)).catch(() => null),
      getDoc(doc(db, 'users', fbUser.uid)).catch(() => null),
    ]);

    if (serverCheck?.verified && serverCheck.isPrimarySuperAdmin) {
      isVerifiedSuperAdmin = true;
      adminTier = 'primary';
      adminPermissions = FULL_PRIMARY_SUPER_ADMIN_PERMISSIONS;
      saRecordData = existingSaSnap?.exists() ? (existingSaSnap.data() as Partial<SuperAdminRecord>) : null;
    } else if (existingSaSnap?.exists()) {
      const data = existingSaSnap.data() as Partial<SuperAdminRecord>;
      saRecordData = data;
      if (data.uid === fbUser.uid && data.role === 'super_admin') {
        if (data.status === 'suspended' || data.status === 'removed') {
          throw new Error('Your Super Admin privileges have been suspended or revoked.');
        }
        isVerifiedSuperAdmin = true;
        if (data.adminTier === 'primary' || !data.adminTier) {
          adminTier = 'primary';
          adminPermissions = FULL_PRIMARY_SUPER_ADMIN_PERMISSIONS;
        } else {
          adminTier = 'secondary';
          adminPermissions = {
            ...DEFAULT_SECONDARY_SUPER_ADMIN_PERMISSIONS,
            ...(data.adminPermissions || {}),
          };
        }
      }
    } else if (serverCheck === null && (!existingUserSnap?.exists() || existingUserSnap?.data()?.role === 'super_admin')) {
      // Static APK / offline-server fallback: attempt Firestore rules-gated Primary Super Admin bootstrap
      try {
        await setDoc(
          doc(db, 'super_admins', fbUser.uid),
          {
            uid: fbUser.uid,
            email,
            name: 'HASAN AYUB',
            role: 'super_admin',
            adminTier: 'primary',
            status: 'active',
            adminPermissions: FULL_PRIMARY_SUPER_ADMIN_PERMISSIONS,
            createdAtUtc: nowUtc,
            updatedAtUtc: nowUtc,
          },
          { merge: true }
        );
        isVerifiedSuperAdmin = true;
        adminTier = 'primary';
        adminPermissions = FULL_PRIMARY_SUPER_ADMIN_PERMISSIONS;
      } catch {
        isVerifiedSuperAdmin = false;
      }
    }
  }

  if (isVerifiedSuperAdmin) {
    const syncSuperAdminDocs = async () => {
      const saRef = doc(db, 'super_admins', fbUser.uid);
      const saDoc = await getDoc(saRef);
      if (!saDoc.exists()) {
        await setDoc(
          saRef,
          {
            uid: fbUser.uid,
            email,
            name: adminTier === 'primary' ? 'HASAN AYUB' : fbUser.displayName || 'Super Admin',
            role: 'super_admin',
            adminTier,
            status: 'active',
            adminPermissions,
            createdAtUtc: nowUtc,
            updatedAtUtc: nowUtc,
          },
          { merge: true }
        );
      } else if (
        adminTier === 'primary' &&
        (!saDoc.data()?.adminTier || saDoc.data()?.adminTier !== 'primary' || saDoc.data()?.status !== 'active')
      ) {
        await setDoc(
          saRef,
          {
            uid: fbUser.uid,
            email,
            name: String(saDoc.data()?.name || 'HASAN AYUB'),
            role: 'super_admin',
            adminTier: 'primary',
            status: 'active',
            adminPermissions: FULL_PRIMARY_SUPER_ADMIN_PERMISSIONS,
            updatedAtUtc: nowUtc,
          },
          { merge: true }
        );
      }

      const uRef = doc(db, 'users', fbUser.uid);
      const uDoc = await getDoc(uRef);
      if (!uDoc.exists()) {
        await setDoc(
          uRef,
          {
            uid: fbUser.uid,
            name: adminTier === 'primary' ? 'HASAN AYUB' : fbUser.displayName || 'Super Admin',
            email,
            role: 'super_admin',
            adminTier,
            adminPermissions,
            shopId: 'PLATFORM_ADMIN',
            shopCode: 'PLATFORM',
            shopName: 'MUZAMMIL COLLECTION HQ',
            status: 'active',
            createdAtUtc: nowUtc,
            lastLoginAtUtc: nowUtc,
            lastActiveAtUtc: nowUtc,
          },
          { merge: true }
        );
      } else {
        await updateDoc(uRef, { lastLoginAtUtc: nowUtc, lastActiveAtUtc: nowUtc }).catch(() => {});
      }
    };

    try {
      await withFirestoreRetry(syncSuperAdminDocs, 2, 500);
    } catch (err) {
      if (isFirestoreOfflineError(err) || isFirestoreTargetConflictError(err)) {
        console.warn('Cloud Firestore temporarily busy/offline during Super Admin sync; continuing with verified session.');
        if (typeof window !== 'undefined') {
          if (isFirestoreTargetConflictError(err)) {
            window.setTimeout(() => {
              void withFirestoreRetry(syncSuperAdminDocs, 2, 600).catch(() => {});
            }, 800);
          } else {
            window.addEventListener(
              'online',
              () => {
                void withFirestoreRetry(syncSuperAdminDocs, 2, 500).catch(() => {});
              },
              { once: true }
            );
          }
        }
      } else {
        handleFirestoreError(err, OperationType.WRITE, `super_admins/${fbUser.uid}`);
      }
    }

    const saUserSnap = await getDoc(doc(db, 'users', fbUser.uid)).catch(() => null);
    const saUserDoc = saUserSnap?.exists() ? (saUserSnap.data() as PlatformUserRow) : undefined;
    const saCountry = detectCountryFromE164(
      saUserDoc?.countryCode || '+92',
      saUserDoc?.countryIso || 'PK'
    );
    const resolvedName =
      adminTier === 'primary'
        ? 'HASAN AYUB'
        : saRecordData?.name || saUserDoc?.name || fbUser.displayName || 'Super Admin';

    const saUser: User = {
      id: fbUser.uid,
      name: resolvedName,
      username: adminTier === 'primary' ? 'hasan_ayub' : (email.split('@')[0] || fbUser.uid.slice(0, 8)),
      email,
      emailVerified: fbUser.emailVerified,
      role: 'super_admin',
      isPrimarySuperAdmin: adminTier === 'primary',
      adminTier,
      adminPermissions,
      accountType: 'SUPER_ADMIN',
      approvalStatus: 'APPROVED',
      shopId: 'PLATFORM_ADMIN',
      shopCode: 'PLATFORM',
      shopName: 'MUZAMMIL COLLECTION',
      countryCode: saCountry.callingCode,
      countryIso: saCountry.iso2,
      countryName: saCountry.name,
      countryFlag: saCountry.flag,
      preferredLanguage: saUserDoc?.preferredLanguage,
      preferredLanguageName: saUserDoc?.preferredLanguageName,
      isActive: true,
      status: 'active',
      maxDiscountPct: 100,
      maxDiscountFixed: 1000000,
      permissions: DEFAULT_OWNER_PERMISSIONS,
      created_at: saUserDoc?.createdAtUtc || nowUtc,
      last_login_at: nowUtc,
    };

    return {
      needsOnboarding: false,
      firebaseUser: fbUser,
      user: saUser,
      shop: null,
      settings: {
        id: 1,
        shop_name: 'MUZAMMIL COLLECTION',
        designer_name: 'HASAN AYUB',
        shop_address: 'Super Admin Platform Control',
        shop_phone: '03028808901',
        currency: 'PKR',
        timezone: 'Asia/Karachi',
        default_language: 'en',
        invoice_header: 'MUZAMMIL COLLECTION',
        invoice_footer: 'CREATED BY: HASAN AYUB',
        default_invoice_layout: 'a4',
        allow_employee_bill_discount: 1,
        max_global_discount_pct: 50,
        auto_backup_enabled: 1,
        logo_url: '/logo-192.webp',
        updated_at: nowUtc,
      },
    };
  }

  // Regular Shop Owner or Shop Employee
  let userSnap;
  try {
    userSnap = await withFirestoreRetry(() => getDoc(doc(db, 'users', fbUser.uid)), 2, 500);
  } catch (err) {
    if (isFirestoreOfflineError(err)) {
      throw new Error('NETWORK_OFFLINE: Unable to reach Cloud Firestore. Please check your internet connection and retry.');
    }
    handleFirestoreError(err, OperationType.GET, `users/${fbUser.uid}`);
  }

  if (!userSnap || !userSnap.exists()) {
    return { needsOnboarding: true, firebaseUser: fbUser, user: null, shop: null, settings: null };
  }

  const uData = userSnap.data() as PlatformUserRow;
  if (uData.role === 'super_admin' && !fbUser.emailVerified) {
    throw new Error(
      'Super Admin access requires a verified email address. Please verify your email or sign in using Google Sign-In, then try again. / سپر ایڈمن رسائی کے لیے تصدیق شدہ ای میل ضروری ہے۔ براہِ کرم اپنی ای میل کی تصدیق کریں یا گوگل سائن ان استعمال کریں۔'
    );
  }
  if (uData.role === 'employee' && (uData.status === 'pending_approval' || uData.status === 'rejected')) {
    const pendingShopId = uData.pendingShopId || uData.shopId || '';
    let rejectionReason = '';
    let reqEmpCode = uData.employeeCode || '';
    let reqShopCode = '';
    let reqOwnerId = uData.pendingOwnerId || '';
    let reqOwnerName = uData.pendingOwnerName || '';
    if (pendingShopId) {
      const reqSnap = await getDoc(doc(db, 'shops', pendingShopId, 'join_requests', fbUser.uid)).catch(() => null);
      if (reqSnap?.exists()) {
        const rd = reqSnap.data();
        rejectionReason = String(rd?.rejectionReason || '');
        if (rd?.employeeCode) reqEmpCode = String(rd.employeeCode);
        if (rd?.shopCode) reqShopCode = String(rd.shopCode);
        if (rd?.ownerId) reqOwnerId = String(rd.ownerId);
        if (rd?.ownerName) reqOwnerName = String(rd.ownerName);
      }
    }
    return {
      needsOnboarding: false,
      pendingApproval: {
        status: uData.status,
        uid: fbUser.uid,
        employeeCode: reqEmpCode || undefined,
        name: uData.name || fbUser.displayName || email,
        email,
        contactEmail: uData.contactEmail || (!isSyntheticAuthEmail(email) ? email : ''),
        phone: uData.phone || undefined,
        shopId: pendingShopId,
        shopCode: reqShopCode || undefined,
        shopName: uData.pendingShopName || uData.shopName || 'Requested Shop',
        ownerId: reqOwnerId || undefined,
        ownerName: reqOwnerName || undefined,
        connectionCode: uData.pendingCode || '',
        rejectionReason: rejectionReason || undefined,
      },
      firebaseUser: fbUser,
      user: null,
      shop: null,
      settings: null,
    };
  }

  if (uData.status === 'removed') {
    throw new Error('Your employee access to this shop has been removed by the Shop Owner.');
  }

  if (uData.status !== 'active') {
    throw new Error('Your user account is currently deactivated or suspended.');
  }

  if (uData.role === 'customer') {
    if (uData.status && uData.status !== 'active') {
      throw new Error('Your customer account is currently deactivated or suspended.');
    }
    const cleanContactEmail = uData.contactEmail || (!isSyntheticAuthEmail(email) ? email : '');
    const resolvedCountry = detectCountryFromE164(uData.countryCode || '+92', uData.countryIso);
    const customerUser: User = {
      id: fbUser.uid,
      name: uData.name || fbUser.displayName || cleanContactEmail || 'Customer',
      username: cleanContactEmail ? cleanContactEmail.split('@')[0] : uData.phone || fbUser.uid.slice(0, 8),
      email,
      contactEmail: cleanContactEmail,
      authEmail: email,
      phone: uData.phone,
      whatsappNumber: (uData as PlatformUserRow & { whatsappNumber?: string }).whatsappNumber || uData.phone,
      countryCode: resolvedCountry.callingCode,
      countryIso: resolvedCountry.iso2,
      countryName: resolvedCountry.name,
      countryFlag: resolvedCountry.flag,
      preferredLanguage: uData.preferredLanguage,
      preferredLanguageName: uData.preferredLanguageName,
      saveLoginPreference: Boolean((uData as PlatformUserRow & { saveLoginPreference?: boolean }).saveLoginPreference),
      emailVerified: fbUser.emailVerified,
      role: 'customer',
      accountType: 'CUSTOMER',
      approvalStatus: 'APPROVED',
      shopId: 'CUSTOMER_PORTAL',
      shopName: 'MUZAMMIL COLLECTION MARKETPLACE',
      isActive: true,
      status: 'active',
      maxDiscountPct: 0,
      maxDiscountFixed: 0,
      permissions: DEFAULT_RESTRICTED_EMPLOYEE_PERMISSIONS,
      created_at: uData.createdAtUtc,
      last_login_at: nowUtc,
    };
    await updateDoc(doc(db, 'users', fbUser.uid), {
      lastLoginAtUtc: nowUtc,
      lastActiveAtUtc: nowUtc,
    }).catch(() => {});

    return {
      needsOnboarding: false,
      pendingApproval: null,
      firebaseUser: fbUser,
      user: customerUser,
      shop: null,
      settings: {
        id: 1,
        shop_name: 'MUZAMMIL COLLECTION',
        designer_name: 'HASAN AYUB',
        shop_address: 'Multi-Shop Clothing Marketplace',
        shop_phone: '03028808901',
        currency: 'PKR',
        timezone: 'Asia/Karachi',
        default_language: 'en',
        invoice_header: 'MUZAMMIL COLLECTION',
        invoice_footer: 'CREATED BY: HASAN AYUB',
        default_invoice_layout: 'a4',
        allow_employee_bill_discount: 0,
        max_global_discount_pct: 0,
        auto_backup_enabled: 0,
        logo_url: '/logo-192.webp',
        updated_at: nowUtc,
      },
    };
  }

  const shopId = uData.shopId;
  if (!shopId) {
    return { needsOnboarding: true, pendingApproval: null, firebaseUser: fbUser, user: null, shop: null, settings: null };
  }

  let shopSnap;
  let memberSnap;
  try {
    [shopSnap, memberSnap] = await withFirestoreRetry(
      () =>
        Promise.all([
          getDoc(doc(db, 'shops', shopId)),
          getDoc(doc(db, 'shops', shopId, 'members', fbUser.uid)),
        ]),
      2,
      500
    );
  } catch (err) {
    if (isFirestoreOfflineError(err)) {
      throw new Error('NETWORK_OFFLINE: Unable to reach Cloud Firestore. Please check your internet connection and retry.');
    }
    handleFirestoreError(err, OperationType.GET, `shops/${shopId}`);
  }

  if (!shopSnap?.exists() || !memberSnap?.exists()) {
    return { needsOnboarding: true, pendingApproval: null, firebaseUser: fbUser, user: null, shop: null, settings: null };
  }

  let shop = shopSnap.data() as ShopDocument;
  const member = memberSnap.data() as {
    role: 'owner' | 'employee';
    status: 'active' | 'inactive' | 'removed';
    ownerId?: string;
    employeeCode?: string;
    phone?: string;
    contactEmail?: string;
    maxDiscountPct?: number;
    maxDiscountFixed?: number;
    permissions?: Partial<EmployeePermissions>;
    invitedByCode?: string;
    joinedAtUtc?: string;
  };

  if (member.status === 'removed') {
    throw new Error('Your employee access to this shop has been removed by the Shop Owner.');
  }
  if (member.status !== 'active') {
    throw new Error('Your shop access has been deactivated by the Shop Owner.');
  }

  const role = member.role === 'owner' ? 'owner' : 'employee';
  let ownerId = shop.ownerId || uData.ownerId || member.ownerId || '';
  let employeeCode = member.employeeCode || uData.employeeCode || '';

  // Non-destructive legacy backfill & active code guarantee
  if (role === 'owner') {
    shop = await ensureLegacyShopAndOwnerIds(shop, fbUser.uid, uData);
    ownerId = shop.ownerId || ownerId;
    shop = await ensureOwnerHasActiveShopCode(shop, fbUser.uid);
    if (!shop.subscriptionExpiresAtUtc && !shop.subscriptionExpiresAtMs && !shop.subscriptionExpiresAt) {
      shop = await initializeLegacyShopTrialIfMissing(
        shop,
        fbUser.uid,
        uData.name || fbUser.displayName || email
      );
    }
  } else if (role === 'employee' && !employeeCode) {
    employeeCode = await ensureLegacyEmployeeCode(shop.shopId, fbUser.uid).catch(() => '');
  }

  // Update last login timestamp cleanly (only if shop isn't suspended so rules allow it)
  if (shop.status === 'active') {
    await Promise.all([
      updateDoc(doc(db, 'users', fbUser.uid), {
        lastLoginAtUtc: nowUtc,
        lastActiveAtUtc: nowUtc,
      }).catch(() => {}),
      updateDoc(doc(db, 'shops', shopId, 'members', fbUser.uid), {
        lastLoginAtUtc: nowUtc,
      }).catch(() => {}),
    ]);
  }

  const mergedPerms: EmployeePermissions =
    role === 'owner'
      ? DEFAULT_OWNER_PERMISSIONS
      : { ...DEFAULT_RESTRICTED_EMPLOYEE_PERMISSIONS, ...(member.permissions || {}) };

  const cleanContactEmail = uData.contactEmail || member.contactEmail || (!isSyntheticAuthEmail(email) ? email : '');
  const resolvedMember = member as typeof member & {
    countryCode?: string;
    countryIso?: string;
    countryName?: string;
    countryFlag?: string;
    preferredLanguage?: Language;
    preferredLanguageName?: string;
    whatsappNumber?: string;
  };
  const resolvedCountry = detectCountryFromE164(
    uData.countryCode ||
      resolvedMember.countryCode ||
      (role === 'owner' ? shop.ownerWhatsApp || shop.ownerWhatsAppCountryCode : '+92'),
    uData.countryIso || resolvedMember.countryIso || (role === 'owner' ? shop.ownerCountryIso : undefined)
  );

  const sessionUser: User = {
    id: fbUser.uid,
    name: uData.name || fbUser.displayName || email,
    username: cleanContactEmail ? cleanContactEmail.split('@')[0] : uData.phone || fbUser.uid.slice(0, 8),
    email,
    contactEmail: cleanContactEmail,
    authEmail: email,
    phone: uData.phone || member.phone || (role === 'owner' ? shop.phone : undefined),
    whatsappNumber:
      (uData as PlatformUserRow & { whatsappNumber?: string }).whatsappNumber ||
      resolvedMember.whatsappNumber ||
      (role === 'owner' ? shop.ownerWhatsApp : undefined),
    countryCode: resolvedCountry.callingCode,
    countryIso: resolvedCountry.iso2,
    countryName: resolvedCountry.name,
    countryFlag: resolvedCountry.flag,
    whatsappVerified:
      role === 'owner'
        ? Boolean(shop.ownerWhatsAppVerified ?? (uData as PlatformUserRow & { whatsappVerified?: boolean }).whatsappVerified)
        : undefined,
    preferredLanguage: uData.preferredLanguage || resolvedMember.preferredLanguage,
    preferredLanguageName: uData.preferredLanguageName || resolvedMember.preferredLanguageName,
    alternativePhone:
      (uData as PlatformUserRow & { alternativePhone?: string }).alternativePhone ||
      (role === 'owner' ? shop.ownerAlternativePhone : undefined),
    saveLoginPreference: Boolean((uData as PlatformUserRow & { saveLoginPreference?: boolean }).saveLoginPreference),
    emailVerified: fbUser.emailVerified,
    role,
    accountType: role === 'owner' ? 'OWNER' : 'EMPLOYEE',
    approvalStatus: 'APPROVED',
    shopId: shop.shopId,
    shopCode: shop.shopCode || shop.inviteCode,
    shopName: shop.name,
    ownerId: ownerId || undefined,
    ownerName: shop.ownerName,
    employeeCode: role === 'employee' ? employeeCode || undefined : undefined,
    inviteCode: role === 'owner' ? shop.inviteCode : undefined,
    isActive: true,
    status: 'active',
    maxDiscountPct: role === 'owner' ? 100 : Number(member.maxDiscountPct ?? 0),
    maxDiscountFixed: role === 'owner' ? 1000000 : Number(member.maxDiscountFixed ?? 0),
    permissions: mergedPerms,
    invitedByCode: member.invitedByCode,
    created_at: uData.createdAtUtc,
    last_login_at: nowUtc,
  };

  return {
    needsOnboarding: false,
    pendingApproval: null,
    firebaseUser: fbUser,
    user: sessionUser,
    shop,
    settings: mapShopDocToSettings(shop),
  };
}

async function ensureLegacyShopAndOwnerIds(
  shop: ShopDocument,
  ownerUid: string,
  uData: PlatformUserRow
): Promise<ShopDocument> {
  const needsShopCode = !/^MC-SHOP-\d+$/.test(shop.shopCode || '');
  const needsOwnerId = !/^MC-OWNER-\d+$/.test(shop.ownerId || '') || !/^MC-OWNER-\d+$/.test(uData.ownerId || '');
  if (!needsShopCode && !needsOwnerId) {
    // Ensure directory document exists cleanly
    const dirSnap = await getDoc(doc(db, 'shop_directory', shop.shopId)).catch(() => null);
    if (!dirSnap?.exists()) {
      await setDoc(doc(db, 'shop_directory', shop.shopId), {
        shopId: shop.shopId,
        shopCode: shop.shopCode,
        name: shop.name,
        nameLower: (shop.name || '').toLowerCase(),
        ownerId: shop.ownerId || 'MC-OWNER-1001',
        ownerName: shop.ownerName || 'Owner',
        inviteCode: shop.inviteCode || shop.shopCode,
        inviteCodeStatus: shop.status === 'active' ? 'active' : 'disabled',
        status: shop.status || 'active',
        updatedAtUtc: getUtcIsoNow(),
      }).catch(() => {});
    }
    return shop;
  }

  try {
    const nowUtc = getUtcIsoNow();
    const updated = await runTransaction(db, async (tx) => {
      const counterRef = doc(db, 'platform_counters', 'ids');
      const shopRef = doc(db, 'shops', shop.shopId);
      const userRef = doc(db, 'users', ownerUid);
      const memberRef = doc(db, 'shops', shop.shopId, 'members', ownerUid);
      const [counterSnap, liveShopSnap] = await Promise.all([tx.get(counterRef), tx.get(shopRef)]);
      const liveShop = liveShopSnap.exists() ? (liveShopSnap.data() as ShopDocument) : shop;
      const cData = counterSnap.exists() ? counterSnap.data() : {};

      let shopNum = Math.max(1001, Number(cData.nextShopNum || 1001));
      let ownerNum = Math.max(1001, Number(cData.nextOwnerNum || 1001));
      const empNum = Math.max(10001, Number(cData.nextEmpNum || 10001));

      let assignedShopCode = liveShop.shopCode;
      if (!/^MC-SHOP-\d+$/.test(assignedShopCode || '')) {
        assignedShopCode = `MC-SHOP-${shopNum}`;
        shopNum += 1;
      }

      let assignedOwnerId = liveShop.ownerId || uData.ownerId || '';
      if (!/^MC-OWNER-\d+$/.test(assignedOwnerId || '')) {
        assignedOwnerId = `MC-OWNER-${ownerNum}`;
        ownerNum += 1;
      }

      tx.set(counterRef, {
        nextShopNum: shopNum,
        nextOwnerNum: ownerNum,
        nextEmpNum: empNum,
        updatedAtUtc: nowUtc,
      });

      tx.update(shopRef, {
        shopCode: assignedShopCode,
        ownerId: assignedOwnerId,
        updatedAtUtc: nowUtc,
      });
      tx.update(userRef, {
        ownerId: assignedOwnerId,
        shopCode: assignedShopCode,
        accountType: 'OWNER',
        approvalStatus: 'APPROVED',
      });
      tx.update(memberRef, {
        ownerId: assignedOwnerId,
        shopCode: assignedShopCode,
      });
      tx.set(doc(db, 'shop_code_index', assignedShopCode), {
        shopCode: assignedShopCode,
        shopId: liveShop.shopId,
        shopName: liveShop.name,
        ownerId: assignedOwnerId,
        ownerName: liveShop.ownerName,
        inviteCode: liveShop.inviteCode || assignedShopCode,
        status: liveShop.status || 'active',
        createdAtUtc: liveShop.createdAtUtc || nowUtc,
      });
      tx.set(doc(db, 'shop_directory', liveShop.shopId), {
        shopId: liveShop.shopId,
        shopCode: assignedShopCode,
        name: liveShop.name,
        nameLower: (liveShop.name || '').toLowerCase(),
        ownerId: assignedOwnerId,
        ownerName: liveShop.ownerName,
        inviteCode: liveShop.inviteCode || assignedShopCode,
        inviteCodeStatus: liveShop.status === 'active' ? 'active' : 'disabled',
        status: liveShop.status || 'active',
        updatedAtUtc: nowUtc,
      });

      return { ...liveShop, shopCode: assignedShopCode, ownerId: assignedOwnerId, updatedAtUtc: nowUtc };
    });
    return updated;
  } catch {
    return shop;
  }
}

async function ensureLegacyEmployeeCode(shopId: string, uid: string): Promise<string> {
  const nowUtc = getUtcIsoNow();
  return runTransaction(db, async (tx) => {
    const memberRef = doc(db, 'shops', shopId, 'members', uid);
    const userRef = doc(db, 'users', uid);
    const counterRef = doc(db, 'platform_counters', 'ids');
    const [mSnap, uSnap, cSnap] = await Promise.all([tx.get(memberRef), tx.get(userRef), tx.get(counterRef)]);
    const existingCode =
      (mSnap.exists() && mSnap.data()?.employeeCode) ||
      (uSnap.exists() && uSnap.data()?.employeeCode) ||
      '';
    if (existingCode && /^MC-EMP-\d+$/.test(String(existingCode))) {
      return String(existingCode);
    }

    const cData = cSnap.exists() ? cSnap.data() : {};
    const shopNum = Math.max(1001, Number(cData.nextShopNum || 1001));
    const ownerNum = Math.max(1001, Number(cData.nextOwnerNum || 1001));
    const empNum = Math.max(10001, Number(cData.nextEmpNum || 10001));
    const employeeCode = `MC-EMP-${empNum}`;

    tx.set(counterRef, {
      nextShopNum: shopNum,
      nextOwnerNum: ownerNum,
      nextEmpNum: empNum + 1,
      updatedAtUtc: nowUtc,
    });
    tx.set(doc(db, 'employee_code_index', employeeCode), {
      employeeCode,
      uid,
      shopId,
      createdAtUtc: nowUtc,
    });
    if (mSnap.exists()) {
      tx.update(memberRef, { employeeCode });
    }
    if (uSnap.exists()) {
      tx.update(userRef, { employeeCode, accountType: 'EMPLOYEE', approvalStatus: 'APPROVED' });
    }
    return employeeCode;
  });
}

async function ensureOwnerHasActiveShopCode(shop: ShopDocument, ownerUid: string): Promise<ShopDocument> {
  const candidate = (shop.inviteCode || '').trim().toUpperCase();
  if (candidate) {
    const existing = await getDoc(doc(db, 'invites', candidate)).catch(() => null);
    if (existing?.exists() && existing.data()?.shopId === shop.shopId && existing.data()?.status === 'active') {
      return shop;
    }
  }

  const newCode = await allocateUniqueShopCode();
  const nowUtc = getUtcIsoNow();
  const batch = writeBatch(db);
  batch.set(doc(db, 'invites', newCode), {
    inviteCode: newCode,
    shopId: shop.shopId,
    shopCode: shop.shopCode || newCode,
    shopName: shop.name,
    ownerId: shop.ownerId || '',
    ownerName: shop.ownerName || '',
    status: 'active',
    createdByUid: ownerUid,
    createdAtUtc: nowUtc,
    updatedAtUtc: nowUtc,
  });
  batch.update(doc(db, 'shops', shop.shopId), {
    inviteCode: newCode,
    updatedAtUtc: nowUtc,
  });
  batch.set(
    doc(db, 'shop_directory', shop.shopId),
    {
      inviteCode: newCode,
      inviteCodeStatus: 'active',
      updatedAtUtc: nowUtc,
    },
    { merge: true }
  );
  await batch.commit().catch(() => {});
  return { ...shop, inviteCode: newCode, updatedAtUtc: nowUtc };
}

export async function regenerateShopInviteCode(shop: ShopDocument, owner: User): Promise<string> {
  if (owner.role !== 'owner' && owner.role !== 'super_admin') {
    throw new Error('Only the Shop Owner or Super Admin can regenerate connection codes.');
  }
  const newCode = await allocateUniqueShopCode();
  const nowUtc = getUtcIsoNow();
  const batch = writeBatch(db);
  if (shop.inviteCode) {
    batch.update(doc(db, 'invites', shop.inviteCode), {
      status: 'revoked',
      updatedAtUtc: nowUtc,
    });
  }
  batch.set(doc(db, 'invites', newCode), {
    inviteCode: newCode,
    shopId: shop.shopId,
    shopCode: shop.shopCode || newCode,
    shopName: shop.name,
    ownerId: shop.ownerId || '',
    ownerName: shop.ownerName || '',
    status: 'active',
    createdByUid: owner.id,
    createdAtUtc: nowUtc,
    updatedAtUtc: nowUtc,
  });
  batch.update(doc(db, 'shops', shop.shopId), {
    inviteCode: newCode,
    updatedAtUtc: nowUtc,
  });
  batch.set(
    doc(db, 'shop_directory', shop.shopId),
    {
      inviteCode: newCode,
      inviteCodeStatus: 'active',
      updatedAtUtc: nowUtc,
    },
    { merge: true }
  );
  await batch.commit().catch((err) => handleFirestoreError(err, OperationType.WRITE, `invites/${newCode}`));
  return newCode;
}

export function subscribeShopJoinRequests(
  shopId: string,
  onData: (reqs: EmployeeJoinRequest[]) => void
): Unsubscribe {
  const path = `shops/${shopId}/join_requests`;
  const q = query(collection(db, path), orderBy('requestedAtUtc', 'desc'), limit(100));
  return onSnapshot(
    q,
    (snap) => {
      onData(snap.docs.map((d) => d.data() as EmployeeJoinRequest));
    },
    (err) => handleSnapshotError(err, OperationType.LIST, path)
  );
}

export async function approveEmployeeJoinRequest(
  shop: ShopDocument,
  owner: User,
  req: EmployeeJoinRequest
): Promise<string> {
  if (owner.role !== 'owner' && owner.role !== 'super_admin') {
    throw new Error('Only the Shop Owner or Super Admin can approve employee requests.');
  }
  const nowUtc = getUtcIsoNow();
  const notifId = `emp_appr_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
  const audId = `aud_${crypto.randomUUID()}`;

  const assignedEmpCode = await withFirestoreRetry(
    () =>
      runTransaction(db, async (tx) => {
        const counterRef = doc(db, 'platform_counters', 'ids');
        const reqRef = doc(db, 'shops', shop.shopId, 'join_requests', req.uid);
        const userRef = doc(db, 'users', req.uid);
        const memberRef = doc(db, 'shops', shop.shopId, 'members', req.uid);

        const [counterSnap, reqSnap, userSnap] = await Promise.all([
          tx.get(counterRef),
          tx.get(reqRef),
          tx.get(userRef),
        ]);

        let employeeCode =
          req.employeeCode ||
          (reqSnap.exists() && reqSnap.data()?.employeeCode) ||
          (userSnap.exists() && userSnap.data()?.employeeCode) ||
          '';

        if (!employeeCode) {
          const cData = counterSnap.exists() ? counterSnap.data() : {};
          const shopNum = Math.max(1001, Number(cData.nextShopNum || 1001));
          const ownerNum = Math.max(1001, Number(cData.nextOwnerNum || 1001));
          const empNum = Math.max(10001, Number(cData.nextEmpNum || 10001));
          employeeCode = `MC-EMP-${empNum}`;
          tx.set(counterRef, {
            nextShopNum: shopNum,
            nextOwnerNum: ownerNum,
            nextEmpNum: empNum + 1,
            updatedAtUtc: nowUtc,
          });
          tx.set(doc(db, 'employee_code_index', employeeCode), {
            employeeCode,
            uid: req.uid,
            shopId: shop.shopId,
            createdAtUtc: nowUtc,
          });
        }

        tx.set(memberRef, {
          uid: req.uid,
          shopId: shop.shopId,
          shopCode: shop.shopCode,
          ownerId: shop.ownerId || owner.ownerId || '',
          employeeCode,
          name: req.name,
          email: req.email,
          contactEmail: req.contactEmail || (!isSyntheticAuthEmail(req.email) ? req.email : ''),
          phone: req.phone || '',
          role: 'employee',
          status: 'active',
          invitedByCode: req.connectionCode,
          maxDiscountPct: 0,
          maxDiscountFixed: 0,
          permissions: DEFAULT_RESTRICTED_EMPLOYEE_PERMISSIONS,
          joinedAtUtc: nowUtc,
          lastLoginAtUtc: nowUtc,
        });
        tx.update(userRef, {
          role: 'employee',
          accountType: 'EMPLOYEE',
          approvalStatus: 'APPROVED',
          employeeCode,
          ownerId: shop.ownerId || owner.ownerId || '',
          shopId: shop.shopId,
          shopCode: shop.shopCode || shop.inviteCode,
          shopName: shop.name,
          status: 'active',
          lastActiveAtUtc: nowUtc,
        });
        tx.update(reqRef, {
          employeeCode,
          status: 'approved',
          reviewedAtUtc: nowUtc,
          reviewedByUid: owner.id,
          reviewedByName: owner.name,
        });
        const approvedNotif = ensureBilingualNotificationPayload({
          type: 'employee_approved',
          titleEn: `Join Request Approved — ${shop.name}`,
          titleUr: `آپ کی درخواست منظور ہو گئی ہے — ${shop.name}`,
          messageEn: `Congratulations ${req.name}! Your request to join ${shop.name} (${shop.shopCode}) has been approved by ${shop.ownerName || owner.name}. Your Employee Code is ${employeeCode}. Your employee access is 100% free under the shop plan.`,
          messageUr: `مبارک ہو ${req.name}! دکان ${shop.name} (${shop.shopCode}) میں شامل ہونے کی آپ کی درخواست مالک ${shop.ownerName || owner.name} نے منظور کر لی ہے۔ آپ کا ایمپلائی کوڈ ${employeeCode} ہے۔ ملازمین کے لیے رسائی بالکل مفت ہے۔`,
          fallbackCategory: 'account_approved',
        });
        tx.set(doc(db, 'users', req.uid, 'notifications', notifId), {
          id: notifId,
          uid: req.uid,
          type: 'employee_approved',
          shopId: shop.shopId,
          shopCode: shop.shopCode,
          shopName: shop.name,
          ownerId: shop.ownerId || owner.ownerId || '',
          ownerName: shop.ownerName || owner.name,
          employeeCode,
          titleEn: approvedNotif.titleEn,
          titleUr: approvedNotif.titleUr,
          messageEn: approvedNotif.messageEn,
          messageUr: approvedNotif.messageUr,
          read: false,
          createdAtUtc: nowUtc,
        });
        tx.set(doc(db, 'shops', shop.shopId, 'audit_logs', audId), {
          id: audId,
          shopId: shop.shopId,
          actorUid: owner.id,
          actorName: owner.name,
          action: 'APPROVE_EMPLOYEE_JOIN_REQUEST',
          entityType: 'join_request',
          entityId: req.uid,
          details: `Approved ${req.name} (${employeeCode} | ${req.phone || req.email}) for ${shop.name}`,
          txDate: formatUtcToKarachi().isoDate,
          txTime: formatUtcToKarachi().timeStr,
          createdAtUtc: nowUtc,
        });

        return employeeCode;
      }),
    1,
    400
  ).catch((err) =>
    handleFirestoreError(err, OperationType.WRITE, `shops/${shop.shopId}/join_requests/${req.uid}`)
  );

  return assignedEmpCode;
}

export async function rejectEmployeeJoinRequest(
  shopId: string,
  owner: User,
  req: EmployeeJoinRequest,
  reason?: string
): Promise<void> {
  if (owner.role !== 'owner' && owner.role !== 'super_admin') {
    throw new Error('Only the Shop Owner or Super Admin can reject employee requests.');
  }
  const nowUtc = getUtcIsoNow();
  const cleanReason = (reason || 'Rejected by Shop Owner').trim();
  const notifId = `emp_rej_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
  const batch = writeBatch(db);
  batch.update(doc(db, 'shops', shopId, 'join_requests', req.uid), {
    status: 'rejected',
    rejectionReason: cleanReason,
    reviewedAtUtc: nowUtc,
    reviewedByUid: owner.id,
    reviewedByName: owner.name,
  });
  batch.update(doc(db, 'users', req.uid), {
    status: 'rejected',
    approvalStatus: 'REJECTED',
    shopId,
    lastActiveAtUtc: nowUtc,
  });
  const rejectedNotif = ensureBilingualNotificationPayload({
    type: 'employee_rejected',
    titleEn: `Join Request Declined — ${req.shopName}`,
    titleUr: `آپ کی درخواست مسترد کر دی گئی — ${req.shopName}`,
    messageEn: `Your request to join ${req.shopName} was declined by ${owner.name}. Reason: ${cleanReason}`,
    messageUr: `دکان ${req.shopName} میں شامل ہونے کی آپ کی درخواست مالک ${owner.name} نے مسترد کر دی ہے۔ وجہ: ${cleanReason}`,
    fallbackCategory: 'account_rejected',
  });
  batch.set(doc(db, 'users', req.uid, 'notifications', notifId), {
    id: notifId,
    uid: req.uid,
    type: 'employee_rejected',
    shopId,
    shopCode: req.shopCode || '',
    shopName: req.shopName,
    ownerId: req.ownerId || owner.ownerId || '',
    ownerName: req.ownerName || owner.name,
    employeeCode: req.employeeCode || '',
    titleEn: rejectedNotif.titleEn,
    titleUr: rejectedNotif.titleUr,
    messageEn: rejectedNotif.messageEn,
    messageUr: rejectedNotif.messageUr,
    rejectionReason: cleanReason,
    read: false,
    createdAtUtc: nowUtc,
  });
  const audId = `aud_${crypto.randomUUID()}`;
  batch.set(doc(db, 'shops', shopId, 'audit_logs', audId), {
    id: audId,
    shopId,
    actorUid: owner.id,
    actorName: owner.name,
    action: 'REJECT_EMPLOYEE_JOIN_REQUEST',
    entityType: 'join_request',
    entityId: req.uid,
    details: `Rejected ${req.name} (${req.employeeCode || req.email}): ${cleanReason}`,
    txDate: formatUtcToKarachi().isoDate,
    txTime: formatUtcToKarachi().timeStr,
    createdAtUtc: nowUtc,
  });
  await batch.commit().catch((err) =>
    handleFirestoreError(err, OperationType.WRITE, `shops/${shopId}/join_requests/${req.uid}`)
  );
}

export async function fetchShopMembers(shopId: string): Promise<User[]> {
  try {
    const snap = await getDocs(query(collection(db, 'shops', shopId, 'members'), limit(200)));
    const members = await Promise.all(
      snap.docs.map(async (d) => {
        const m = d.data() as Record<string, unknown>;
        const uid = String(m.uid || d.id);
        const role: User['role'] = m.role === 'owner' ? 'owner' : 'employee';
        const status: User['status'] =
          m.status === 'active' ? 'active' : m.status === 'removed' ? 'removed' : 'inactive';
        let empCode = m.employeeCode ? String(m.employeeCode) : '';
        if (role === 'employee' && !empCode) {
          empCode = await ensureLegacyEmployeeCode(shopId, uid).catch(() => '');
        }
        const emailVal = String(m.email || '');
        const contactEmail = m.contactEmail
          ? String(m.contactEmail)
          : !isSyntheticAuthEmail(emailVal)
          ? emailVal
          : '';
        return {
          id: uid,
          name: String(m.name || ''),
          username: contactEmail ? contactEmail.split('@')[0] : String(m.phone || uid.slice(0, 8)),
          email: emailVal,
          contactEmail,
          phone: m.phone ? String(m.phone) : undefined,
          role,
          accountType: role === 'owner' ? ('OWNER' as const) : ('EMPLOYEE' as const),
          shopId,
          shopCode: m.shopCode ? String(m.shopCode) : undefined,
          ownerId: m.ownerId ? String(m.ownerId) : undefined,
          employeeCode: empCode || undefined,
          isActive: status === 'active',
          status,
          maxDiscountPct: Number(m.maxDiscountPct ?? 0),
          maxDiscountFixed: Number(m.maxDiscountFixed ?? 0),
          permissions:
            role === 'owner'
              ? DEFAULT_OWNER_PERMISSIONS
              : { ...DEFAULT_RESTRICTED_EMPLOYEE_PERMISSIONS, ...((m.permissions as Partial<EmployeePermissions>) || {}) },
          invitedByCode: m.invitedByCode ? String(m.invitedByCode) : undefined,
          removedAtUtc: m.removedAtUtc ? String(m.removedAtUtc) : undefined,
          removedByName: m.removedByName ? String(m.removedByName) : undefined,
          removalReason: m.removalReason ? String(m.removalReason) : undefined,
          created_at: m.joinedAtUtc ? String(m.joinedAtUtc) : undefined,
          last_login_at: m.lastLoginAtUtc ? String(m.lastLoginAtUtc) : undefined,
        };
      })
    );
    return members;
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, `shops/${shopId}/members`);
  }
}

export async function updateShopMemberAccess(
  shopId: string,
  targetUid: string,
  patch: {
    status?: 'active' | 'inactive';
    maxDiscountPct?: number;
    maxDiscountFixed?: number;
    permissions?: Partial<EmployeePermissions>;
  },
  owner: User
): Promise<void> {
  if (owner.role !== 'owner' && owner.role !== 'super_admin') {
    throw new Error('Shop Owner or Super Admin permission required.');
  }
  const updateBody: Record<string, unknown> = {};
  if (patch.status) updateBody.status = patch.status;
  if (patch.maxDiscountPct !== undefined) updateBody.maxDiscountPct = Math.max(0, Math.min(100, patch.maxDiscountPct));
  if (patch.maxDiscountFixed !== undefined) updateBody.maxDiscountFixed = Math.max(0, patch.maxDiscountFixed);
  if (patch.permissions) {
    updateBody.permissions = { ...DEFAULT_RESTRICTED_EMPLOYEE_PERMISSIONS, ...patch.permissions };
  }
  await updateDoc(doc(db, 'shops', shopId, 'members', targetUid), updateBody).catch((err) =>
    handleFirestoreError(err, OperationType.UPDATE, `shops/${shopId}/members/${targetUid}`)
  );
  await setDoc(doc(db, 'shops', shopId, 'audit_logs', `aud_${crypto.randomUUID()}`), {
    id: `aud_${crypto.randomUUID()}`,
    shopId,
    actorUid: owner.id,
    actorName: owner.name,
    action: 'UPDATE_EMPLOYEE_ACCESS',
    entityType: 'member',
    entityId: targetUid,
    details: JSON.stringify(patch),
    txDate: formatUtcToKarachi().isoDate,
    txTime: formatUtcToKarachi().timeStr,
    createdAtUtc: getUtcIsoNow(),
  }).catch(() => {});
}

/**
 * Safely removes an employee from active shop access without deleting ANY
 * historical bills, sales, invoices, customer payments, salaries, or attendance.
 */
export async function removeShopEmployee(
  shopId: string,
  targetEmp: User,
  actor: User,
  reason?: string
): Promise<void> {
  if (actor.role !== 'super_admin' && !(actor.role === 'owner' && actor.shopId === shopId)) {
    throw new Error('Only the Shop Owner or Super Admin can remove employees from this shop.');
  }
  if (targetEmp.id === actor.id || targetEmp.role === 'owner' || targetEmp.role === 'super_admin') {
    throw new Error('Cannot remove a Shop Owner or Super Admin account.');
  }

  const nowUtc = getUtcIsoNow();
  const cleanReason = (reason || 'Removed from active staff by Shop Owner').trim();

  const batch = writeBatch(db);
  batch.update(doc(db, 'shops', shopId, 'members', targetEmp.id), {
    status: 'removed',
    removedAtUtc: nowUtc,
    removedByUid: actor.id,
    removedByName: actor.name,
    removalReason: cleanReason,
  });
  batch.update(doc(db, 'users', targetEmp.id), {
    status: 'removed',
    removedAtUtc: nowUtc,
    removedByName: actor.name,
    removalReason: cleanReason,
    lastActiveAtUtc: nowUtc,
  });
  const audId = `aud_${crypto.randomUUID()}`;
  batch.set(doc(db, 'shops', shopId, 'audit_logs', audId), {
    id: audId,
    shopId,
    actorUid: actor.id,
    actorName: actor.name,
    action: 'REMOVE_EMPLOYEE',
    entityType: 'member',
    entityId: targetEmp.id,
    details: `Removed ${targetEmp.name} (${targetEmp.email || targetEmp.id}) from active access. Reason: ${cleanReason}. All historical bills, sales, salaries & attendance preserved.`,
    txDate: formatUtcToKarachi().isoDate,
    txTime: formatUtcToKarachi().timeStr,
    createdAtUtc: nowUtc,
  });

  await batch.commit().catch((err) =>
    handleFirestoreError(err, OperationType.UPDATE, `shops/${shopId}/members/${targetEmp.id}`)
  );
}

export async function reactivateShopEmployee(
  shopId: string,
  targetEmp: User,
  actor: User
): Promise<void> {
  if (actor.role !== 'super_admin' && !(actor.role === 'owner' && actor.shopId === shopId)) {
    throw new Error('Only the Shop Owner or Super Admin can reactivate employees in this shop.');
  }
  const nowUtc = getUtcIsoNow();
  const batch = writeBatch(db);
  batch.update(doc(db, 'shops', shopId, 'members', targetEmp.id), {
    status: 'active',
    reactivatedAtUtc: nowUtc,
    reactivatedByName: actor.name,
  });
  batch.update(doc(db, 'users', targetEmp.id), {
    status: 'active',
    lastActiveAtUtc: nowUtc,
  });
  const audId = `aud_${crypto.randomUUID()}`;
  batch.set(doc(db, 'shops', shopId, 'audit_logs', audId), {
    id: audId,
    shopId,
    actorUid: actor.id,
    actorName: actor.name,
    action: 'REACTIVATE_EMPLOYEE',
    entityType: 'member',
    entityId: targetEmp.id,
    details: `Reactivated ${targetEmp.name} (${targetEmp.email || targetEmp.id})`,
    txDate: formatUtcToKarachi().isoDate,
    txTime: formatUtcToKarachi().timeStr,
    createdAtUtc: nowUtc,
  });
  await batch.commit().catch((err) =>
    handleFirestoreError(err, OperationType.UPDATE, `shops/${shopId}/members/${targetEmp.id}`)
  );
}

export async function updateShopSettingsDoc(
  shopId: string,
  patch: Partial<ShopDocument>,
  owner: User
): Promise<ShopDocument> {
  if (owner.role !== 'owner' && owner.role !== 'super_admin') {
    throw new Error('Only Shop Owner or Super Admin can modify shop settings.');
  }
  const nowUtc = getUtcIsoNow();
  const safePatch: Record<string, unknown> = { ...patch, updatedAtUtc: nowUtc };
  delete safePatch.shopId;
  delete safePatch.shopCode;
  delete safePatch.ownerUid;
  delete safePatch.ownerId;
  delete safePatch.createdAtUtc;
  if (typeof patch.name === 'string' && patch.name.trim()) {
    safePatch.name = patch.name.trim();
    safePatch.normalizedShopName = normalizeShopNameKey(patch.name.trim());
  }
  if (typeof patch.businessShopCode === 'string') {
    safePatch.businessShopCode = patch.businessShopCode.trim().toUpperCase();
  }
  if (typeof patch.province === 'string') safePatch.province = patch.province.trim();
  if (typeof patch.city === 'string') safePatch.city = patch.city.trim();
  if (typeof patch.area === 'string') safePatch.area = patch.area.trim();
  if (typeof patch.thankYouMessage === 'string') {
    safePatch.thankYouMessage = patch.thankYouMessage.trim();
  }
  if (owner.role !== 'super_admin') {
    delete safePatch.status;
    delete safePatch.subscriptionStatus;
    delete safePatch.subscriptionExpiresAt;
    delete safePatch.subscriptionExpiresAtMs;
    delete safePatch.subscriptionExpiresAtUtc;
    delete safePatch.subscriptionCycleId;
    delete safePatch.subscriptionPlanAmount;
    delete safePatch.trialStartedAtUtc;
    delete safePatch.manuallyLocked;
    delete safePatch.manualLockReason;
    delete safePatch.lastPaymentId;
    delete safePatch.lastPaymentSubmittedAtUtc;
    delete safePatch.lastSubscriptionApprovedAtUtc;
  }
  await updateDoc(doc(db, 'shops', shopId), safePatch).catch((err) =>
    handleFirestoreError(err, OperationType.UPDATE, `shops/${shopId}`)
  );
  if (safePatch.name || safePatch.ownerName) {
    await setDoc(
      doc(db, 'shop_directory', shopId),
      {
        ...(safePatch.name ? { name: safePatch.name, nameLower: String(safePatch.name).toLowerCase() } : {}),
        ...(safePatch.ownerName ? { ownerName: safePatch.ownerName } : {}),
        updatedAtUtc: nowUtc,
      },
      { merge: true }
    ).catch(() => {});
  }
  const fresh = await getDoc(doc(db, 'shops', shopId));
  return fresh.data() as ShopDocument;
}

export async function updateOwnerWhatsAppContactInShop(
  shopId: string,
  actor: User,
  input: {
    ownerName?: string;
    shopName?: string;
    ownerPhone: string;
    whatsappNumber: string;
    countryCode?: string;
    countryIso?: string;
    alternativePhone?: string;
    verifyWhatsApp?: boolean;
    whatsappOtpVerified?: boolean;
  }
): Promise<ShopDocument> {
  if ((actor.role !== 'owner' || actor.shopId !== shopId) && actor.role !== 'super_admin') {
    throw new Error('Permission denied: Employees cannot modify Original Shop Owner contact details.');
  }
  const shopRef = doc(db, 'shops', shopId);
  const liveSnap = await getDoc(shopRef);
  if (!liveSnap.exists()) {
    throw new Error('Shop record not found.');
  }
  const liveShop = liveSnap.data() as ShopDocument;
  const phoneNorm = normalizeMobileNumber(input.ownerPhone || liveShop.ownerPhone || liveShop.phone || '');
  const waNorm = normalizeWhatsAppContact(
    input.whatsappNumber,
    input.countryIso || input.countryCode || liveShop.ownerCountryIso || liveShop.ownerWhatsAppCountryCode || '+92'
  );
  if (!waNorm.valid) {
    throw new Error(
      waNorm.error ||
        'Please enter a valid international WhatsApp number with country code (e.g. +923001234567).'
    );
  }
  let altE164 = '';
  if (input.alternativePhone && input.alternativePhone.trim()) {
    const altNorm = normalizeWhatsAppContact(
      input.alternativePhone,
      input.countryIso || waNorm.countryCode
    );
    if (!altNorm.valid) {
      throw new Error(
        altNorm.error ||
          'Alternative Contact Number is invalid. Please enter a valid phone number or leave blank.'
      );
    }
    altE164 = altNorm.e164;
  }

  const nowUtc = getUtcIsoNow();
  const nextOwnerName = (input.ownerName || liveShop.ownerName || '').trim() || liveShop.ownerName;
  const nextShopName = (input.shopName || liveShop.name || '').trim() || liveShop.name;
  const verified = input.verifyWhatsApp !== false;

  const batch = writeBatch(db);
  batch.update(shopRef, {
    ownerName: nextOwnerName,
    name: nextShopName,
    ...(nextShopName !== liveShop.name ? { normalizedShopName: normalizeShopNameKey(nextShopName) } : {}),
    ownerPhone: phoneNorm.display,
    phone: phoneNorm.display,
    ownerWhatsApp: waNorm.e164,
    ownerWhatsAppCountryCode: waNorm.countryCode,
    ownerCountryIso: waNorm.countryIso,
    ownerCountryName: waNorm.countryName,
    ownerCountryFlag: waNorm.countryFlag,
    ownerAlternativePhone: altE164,
    ownerWhatsAppVerified: verified,
    ...(input.whatsappOtpVerified !== undefined
      ? { ownerWhatsAppOtpVerified: input.whatsappOtpVerified }
      : {}),
    ...(verified ? { ownerWhatsAppVerifiedAtUtc: nowUtc } : {}),
    ownerContactUpdatedAtUtc: nowUtc,
    updatedAtUtc: nowUtc,
  });

  if (liveShop.ownerUid) {
    batch.set(
      doc(db, 'shops', shopId, 'members', liveShop.ownerUid),
      {
        name: nextOwnerName,
        phone: phoneNorm.display,
        whatsappNumber: waNorm.e164,
        countryCode: waNorm.countryCode,
        countryIso: waNorm.countryIso,
        countryName: waNorm.countryName,
        countryFlag: waNorm.countryFlag,
        alternativePhone: altE164,
      },
      { merge: true }
    );
    batch.set(
      doc(db, 'users', liveShop.ownerUid),
      {
        name: nextOwnerName,
        shopName: nextShopName,
        phone: phoneNorm.display,
        whatsappNumber: waNorm.e164,
        countryCode: waNorm.countryCode,
        countryIso: waNorm.countryIso,
        countryName: waNorm.countryName,
        countryFlag: waNorm.countryFlag,
        whatsappVerified: verified,
        alternativePhone: altE164,
      },
      { merge: true }
    );
  }

  if (nextShopName !== liveShop.name || nextOwnerName !== liveShop.ownerName) {
    batch.set(
      doc(db, 'shop_directory', shopId),
      {
        name: nextShopName,
        nameLower: nextShopName.toLowerCase(),
        ownerName: nextOwnerName,
        updatedAtUtc: nowUtc,
      },
      { merge: true }
    );
  }

  await batch.commit().catch((err) => handleFirestoreError(err, OperationType.UPDATE, `shops/${shopId}`));
  const fresh = await getDoc(shopRef);
  return fresh.data() as ShopDocument;
}

export async function uploadShopImageFile(
  shopId: string,
  folder: 'products' | 'branding',
  file: File
): Promise<string> {
  const compressed = await compressImageAdaptive(file);
  try {
    const baseName = file.name.replace(/\.[^.]+$/, '').replace(/[^a-zA-Z0-9._-]/g, '_') || 'image';
    const cleanName = `${Date.now()}_${baseName}.${compressed.extension}`;
    const storageRef = ref(storage, `shops/${shopId}/${folder}/${cleanName}`);
    await uploadBytes(storageRef, compressed.compressedBlob, { contentType: compressed.mimeType });
    return await getDownloadURL(storageRef);
  } catch (err) {
    throw formatStorageUploadError(err);
  } finally {
    revokeCompressionPreview(compressed);
  }
}

// ── Attendance Module (Check-in/Check-out + Audited Owner Corrections) ──
export function subscribeShopAttendance(
  shopId: string,
  uid: string,
  isOwner: boolean,
  onData: (rows: AttendanceRecord[]) => void
): Unsubscribe {
  const path = `shops/${shopId}/attendance`;
  const q = isOwner
    ? query(collection(db, path), orderBy('date', 'desc'), limit(200))
    : query(collection(db, path), where('uid', '==', uid), limit(60));
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs
        .map((d) => d.data() as AttendanceRecord)
        .sort((a, b) => (b.date + (b.checkInUtc || '')).localeCompare(a.date + (a.checkInUtc || '')));
      onData(list);
    },
    (err) => handleSnapshotError(err, OperationType.LIST, path)
  );
}

export async function checkInAttendance(shopId: string, user: User): Promise<AttendanceRecord> {
  const nowUtc = getUtcIsoNow();
  const pkt = formatUtcToKarachi(nowUtc);
  const attId = `${user.id}_${pkt.isoDate}`;
  const refDoc = doc(db, 'shops', shopId, 'attendance', attId);
  const existing = await getDoc(refDoc).catch((err) =>
    handleFirestoreError(err, OperationType.GET, `shops/${shopId}/attendance/${attId}`)
  );
  if (existing?.exists() && existing.data()?.checkInUtc) {
    return existing.data() as AttendanceRecord;
  }
  const rec: AttendanceRecord = {
    id: attId,
    shopId,
    uid: user.id,
    employeeName: user.name,
    date: pkt.isoDate,
    status: 'present',
    checkInUtc: nowUtc,
    checkInPkt: pkt.pktDisplay,
    updatedAtUtc: nowUtc,
  };
  await setDoc(refDoc, rec).catch((err) =>
    handleFirestoreError(err, OperationType.CREATE, `shops/${shopId}/attendance/${attId}`)
  );
  return rec;
}

export async function checkOutAttendance(shopId: string, user: User): Promise<AttendanceRecord> {
  const nowUtc = getUtcIsoNow();
  const pkt = formatUtcToKarachi(nowUtc);
  const attId = `${user.id}_${pkt.isoDate}`;
  const refDoc = doc(db, 'shops', shopId, 'attendance', attId);
  const existing = await getDoc(refDoc).catch((err) =>
    handleFirestoreError(err, OperationType.GET, `shops/${shopId}/attendance/${attId}`)
  );
  if (!existing?.exists()) {
    throw new Error('Please check in first before checking out.');
  }
  await updateDoc(refDoc, {
    checkOutUtc: nowUtc,
    checkOutPkt: pkt.pktDisplay,
    updatedAtUtc: nowUtc,
  }).catch((err) => handleFirestoreError(err, OperationType.UPDATE, `shops/${shopId}/attendance/${attId}`));
  const updated = await getDoc(refDoc);
  return updated.data() as AttendanceRecord;
}

export async function ownerCorrectAttendance(
  shopId: string,
  owner: User,
  input: {
    targetUid: string;
    targetName: string;
    date: string;
    status: 'present' | 'late' | 'half_day' | 'leave' | 'absent';
    reason: string;
    notes?: string;
  }
): Promise<void> {
  if (owner.role !== 'owner' && owner.role !== 'super_admin') {
    throw new Error('Only Shop Owner or Super Admin can correct attendance.');
  }
  if (!input.reason.trim()) throw new Error('Audit reason is mandatory for attendance corrections.');
  const nowUtc = getUtcIsoNow();
  const attId = `${input.targetUid}_${input.date}`;
  const attRef = doc(db, 'shops', shopId, 'attendance', attId);
  const prevSnap = await getDoc(attRef);
  const previousStatus = prevSnap.exists() ? String(prevSnap.data()?.status || 'none') : 'unmarked';

  const batch = writeBatch(db);
  if (prevSnap.exists()) {
    batch.update(attRef, {
      status: input.status,
      notes: input.notes ?? prevSnap.data()?.notes ?? '',
      correctedByUid: owner.id,
      correctedByName: owner.name,
      updatedAtUtc: nowUtc,
    });
  } else {
    batch.set(attRef, {
      id: attId,
      shopId,
      uid: input.targetUid,
      employeeName: input.targetName,
      date: input.date,
      status: input.status,
      notes: input.notes || '',
      correctedByUid: owner.id,
      correctedByName: owner.name,
      updatedAtUtc: nowUtc,
    });
  }

  const logId = `att_aud_${crypto.randomUUID()}`;
  batch.set(doc(db, 'shops', shopId, 'attendance_audit_logs', logId), {
    id: logId,
    shopId,
    actorUid: owner.id,
    actorName: owner.name,
    targetUid: input.targetUid,
    targetName: input.targetName,
    date: input.date,
    previousStatus,
    newStatus: input.status,
    reason: input.reason.trim(),
    createdAtUtc: nowUtc,
  });
  await batch.commit().catch((err) =>
    handleFirestoreError(err, OperationType.WRITE, `shops/${shopId}/attendance/${attId}`)
  );
}

export async function fetchAttendanceAuditLogs(shopId: string): Promise<AttendanceAuditLog[]> {
  try {
    const snap = await getDocs(
      query(collection(db, 'shops', shopId, 'attendance_audit_logs'), orderBy('createdAtUtc', 'desc'), limit(100))
    );
    return snap.docs.map((d) => d.data() as AttendanceAuditLog);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, `shops/${shopId}/attendance_audit_logs`);
  }
}

// ── Super Admin Private Dashboard Analytics & Controls ──
export interface SuperAdminPlatformReport {
  platformTotals: {
    totalShops: number;
    activeShops: number;
    suspendedShops: number;
    totalOwners: number;
    totalEmployees: number;
    totalUsers: number;
    activeUsers: number;
    inactiveUsers: number;
    registrationsToday: number;
    registrationsThisWeek: number;
    registrationsThisMonth: number;
  };
  salesTotals: {
    todaySales: number;
    yesterdaySales: number;
    weeklySales: number;
    monthlySales: number;
    yearlySales: number;
    filteredSales: number;
    totalBills: number;
    totalProductsSold: number;
    totalDiscounts: number;
  };
  shops: Array<
    ShopDocument & {
      employeeCount: number;
      todaySales: number;
      monthlySales: number;
      yearlySales: number;
      filteredSales: number;
      billCount: number;
      productsSold: number;
    }
  >;
  users: PlatformUserRow[];
  productWiseSales: Array<{
    productName: string;
    shopId: string;
    shopName: string;
    qtySold: number;
    revenue: number;
  }>;
  salesList: Array<Sale & { shopId: string; shopName: string }>;
}

export async function fetchSuperAdminDashboardData(
  currentUser: User,
  filters: {
    preset: DatePreset;
    startDate?: string;
    endDate?: string;
    year?: number | null;
    month?: string;
    shopId?: string;
    ownerEmail?: string;
  }
): Promise<SuperAdminPlatformReport> {
  if (!hasSuperAdminAccess(currentUser)) {
    throw new Error('Forbidden: Super Admin access restricted.');
  }

  const canListUsers =
    hasSuperAdminPermission(currentUser, 'canViewUsers') ||
    hasSuperAdminPermission(currentUser, 'canManageUsers');
  const canListSales = hasSuperAdminPermission(currentUser, 'canViewConsolidatedReports');

  let shopsSnap;
  let usersSnap: { docs: Array<{ data: () => unknown }> } = { docs: [] };
  let salesSnap: { docs: Array<{ data: () => unknown }> } = { docs: [] };
  try {
    [shopsSnap, usersSnap, salesSnap] = await withFirestoreRetry(
      () =>
        Promise.all([
          getDocs(query(collection(db, 'shops'), limit(500))),
          canListUsers
            ? getDocs(query(collection(db, 'users'), limit(1000))).catch(() => ({ docs: [] }))
            : Promise.resolve({ docs: [] }),
          canListSales
            ? getDocs(query(collection(db, 'platform_sales'), limit(2000))).catch(() => ({ docs: [] }))
            : Promise.resolve({ docs: [] }),
        ]),
      2,
      500
    );
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'shops');
  }

  const rawShops = shopsSnap!.docs.map((d) => d.data() as ShopDocument);
  const callerIsPrimary = isPrimarySuperAdminUser(currentUser);
  const rawUsers = usersSnap!.docs
    .map((d) => d.data() as PlatformUserRow)
    .map((u) => {
      // Privacy guard: Secondary Super Admins must never view Primary Super Admin's email
      const isPrimaryTarget =
        u.role === 'super_admin' &&
        ((u as PlatformUserRow & { adminTier?: string }).adminTier === 'primary' ||
          u.name === 'HASAN AYUB');
      if (isPrimaryTarget && !callerIsPrimary) {
        return {
          ...u,
          email: '[Protected]',
          contactEmail: '[Protected]',
          authEmail: undefined,
        };
      }
      return u;
    });
  const rawSales = salesSnap!.docs.map((d) => {
    const raw = d.data() as Record<string, unknown>;
    const mapped = mapSaleDocToSale(raw);
    return {
      ...mapped,
      shopId: String(raw.shopId || ''),
      shopName: String(raw.shopName || ''),
    };
  });

  const todayRange = resolveKarachiDateRange('today');
  const yesterdayRange = resolveKarachiDateRange('yesterday');
  const weekRange = resolveKarachiDateRange('this_week');
  const monthRange = resolveKarachiDateRange('this_month');
  const yearRange = resolveKarachiDateRange('this_year');

  const activeFilterRange = resolveKarachiDateRange(
    filters.preset,
    filters.startDate,
    filters.endDate,
    filters.year
  );

  const monthFilterNum = filters.month ? Number(filters.month) : null;
  const targetShopIds = new Set<string>();
  if (filters.shopId) {
    targetShopIds.add(filters.shopId);
  }
  if (filters.ownerEmail) {
    const qOwner = filters.ownerEmail.trim().toLowerCase();
    for (const s of rawShops) {
      if (s.ownerEmail?.toLowerCase().includes(qOwner) || s.ownerName?.toLowerCase().includes(qOwner)) {
        targetShopIds.add(s.shopId);
      }
    }
  }

  const useShopFilter = Boolean(filters.shopId || filters.ownerEmail);
  const matchingSales = rawSales.filter((s) => {
    if (useShopFilter && !targetShopIds.has(s.shopId)) return false;
    if (!isDateInRange(s.tx_date, activeFilterRange)) return false;
    if (monthFilterNum && Number(s.tx_month) !== monthFilterNum) return false;
    return true;
  });

  // Registration metrics (PKT dates)
  let regToday = 0;
  let regWeek = 0;
  let regMonth = 0;
  for (const u of rawUsers) {
    const pktDate = formatUtcToKarachi(u.createdAtUtc).isoDate;
    if (isDateInRange(pktDate, todayRange)) regToday++;
    if (isDateInRange(pktDate, weekRange)) regWeek++;
    if (isDateInRange(pktDate, monthRange)) regMonth++;
  }

  let todaySales = 0;
  let yesterdaySales = 0;
  let weeklySales = 0;
  let monthlySales = 0;
  let yearlySales = 0;

  for (const s of rawSales) {
    if (useShopFilter && !targetShopIds.has(s.shopId)) continue;
    const d = s.tx_date;
    const amt = Number(s.final_payable ?? 0);
    if (isDateInRange(d, todayRange)) todaySales += amt;
    if (isDateInRange(d, yesterdayRange)) yesterdaySales += amt;
    if (isDateInRange(d, weekRange)) weeklySales += amt;
    if (isDateInRange(d, monthRange)) monthlySales += amt;
    if (isDateInRange(d, yearRange)) yearlySales += amt;
  }

  let filteredSales = 0;
  let totalProductsSold = 0;
  let totalDiscounts = 0;
  const prodAgg = new Map<string, { productName: string; shopId: string; shopName: string; qtySold: number; revenue: number }>();

  const perShopStats = new Map<
    string,
    { todaySales: number; monthlySales: number; yearlySales: number; filteredSales: number; billCount: number; productsSold: number }
  >();

  for (const s of rawSales) {
    const d = s.tx_date;
    const amt = Number(s.final_payable ?? 0);
    const st = perShopStats.get(s.shopId) || {
      todaySales: 0,
      monthlySales: 0,
      yearlySales: 0,
      filteredSales: 0,
      billCount: 0,
      productsSold: 0,
    };
    if (isDateInRange(d, todayRange)) st.todaySales += amt;
    if (isDateInRange(d, monthRange)) st.monthlySales += amt;
    if (isDateInRange(d, yearRange)) st.yearlySales += amt;
    perShopStats.set(s.shopId, st);
  }

  for (const s of matchingSales) {
    const amt = Number(s.final_payable ?? 0);
    const disc = Number(s.total_discount ?? 0);
    filteredSales += amt;
    totalDiscounts += disc;
    const st = perShopStats.get(s.shopId) || {
      todaySales: 0,
      monthlySales: 0,
      yearlySales: 0,
      filteredSales: 0,
      billCount: 0,
      productsSold: 0,
    };
    st.filteredSales += amt;
    st.billCount += 1;

    const items = Array.isArray(s.items) ? s.items : [];
    for (const it of items) {
      const q = Number(it.quantity || 0);
      const rev = Number(it.line_total ?? 0);
      totalProductsSold += q;
      st.productsSold += q;
      const pName = String(it.product_name || 'Item');
      const key = `${s.shopId}__${pName}`;
      const prev = prodAgg.get(key) || {
        productName: pName,
        shopId: s.shopId,
        shopName: s.shopName || s.shopId,
        qtySold: 0,
        revenue: 0,
      };
      prev.qtySold += q;
      prev.revenue += rev;
      prodAgg.set(key, prev);
    }
    perShopStats.set(s.shopId, st);
  }

  const shops = rawShops.map((sh) => {
    const st = perShopStats.get(sh.shopId) || {
      todaySales: 0,
      monthlySales: 0,
      yearlySales: 0,
      filteredSales: 0,
      billCount: 0,
      productsSold: 0,
    };
    const employeeCount = rawUsers.filter((u) => u.shopId === sh.shopId && u.role === 'employee').length;
    return { ...sh, employeeCount, ...st };
  });

  return {
    platformTotals: {
      totalShops: rawShops.length,
      activeShops: rawShops.filter((s) => s.status === 'active').length,
      suspendedShops: rawShops.filter((s) => s.status !== 'active').length,
      totalOwners: rawUsers.filter((u) => u.role === 'owner').length,
      totalEmployees: rawUsers.filter((u) => u.role === 'employee').length,
      totalUsers: rawUsers.length,
      activeUsers: rawUsers.filter((u) => u.status === 'active').length,
      inactiveUsers: rawUsers.filter((u) => u.status !== 'active').length,
      registrationsToday: regToday,
      registrationsThisWeek: regWeek,
      registrationsThisMonth: regMonth,
    },
    salesTotals: {
      todaySales,
      yesterdaySales,
      weeklySales,
      monthlySales,
      yearlySales,
      filteredSales,
      totalBills: matchingSales.length,
      totalProductsSold,
      totalDiscounts,
    },
    shops,
    users: rawUsers.sort((a, b) => (b.createdAtUtc || '').localeCompare(a.createdAtUtc || '')),
    productWiseSales: Array.from(prodAgg.values()).sort((a, b) => b.revenue - a.revenue),
    salesList: matchingSales.sort((a, b) => (b.created_at || '').localeCompare(a.created_at || '')),
  };
}

export interface SuperAdminConsolidatedData {
  shops: ShopDocument[];
  products: Array<Product & { shopId: string; shop_name: string }>;
  purchases: Array<Purchase & { shopId: string; shop_name: string }>;
  expenses: Array<Expense & { shopId: string; shop_name: string }>;
  sales: Array<Sale & { shopId: string; shop_name: string }>;
  customers: Customer[];
  suppliers: Supplier[];
  payments: Payment[];
  returns: ReturnRecord[];
  exchanges: ExchangeRecord[];
}

export async function fetchPlatformShopsList(currentUser: User): Promise<ShopDocument[]> {
  if (!hasSuperAdminAccess(currentUser)) {
    return [];
  }
  try {
    const snap = await withFirestoreRetry(() => getDocs(query(collection(db, 'shops'), limit(500))), 2, 400);
    return snap.docs
      .map((d) => d.data() as ShopDocument)
      .sort((a, b) => (b.createdAtUtc || '').localeCompare(a.createdAtUtc || ''));
  } catch (err) {
    if (isFirestoreOfflineError(err)) return [];
    handleFirestoreError(err, OperationType.LIST, 'shops');
  }
}

export async function fetchSuperAdminConsolidatedData(
  currentUser: User
): Promise<SuperAdminConsolidatedData> {
  if (!hasSuperAdminPermission(currentUser, 'canViewConsolidatedReports')) {
    throw new Error('Forbidden: Super Admin permission required.');
  }

  const shopsSnap = await withFirestoreRetry(() => getDocs(query(collection(db, 'shops'), limit(500))), 2, 500);
  const shops = shopsSnap.docs
    .map((d) => d.data() as ShopDocument)
    .sort((a, b) => (b.createdAtUtc || '').localeCompare(a.createdAtUtc || ''));

  const allProducts: Array<Product & { shopId: string; shop_name: string }> = [];
  const allPurchases: Array<Purchase & { shopId: string; shop_name: string }> = [];
  const allExpenses: Array<Expense & { shopId: string; shop_name: string }> = [];
  const allSales: Array<Sale & { shopId: string; shop_name: string }> = [];
  const allCustomers: Customer[] = [];
  const allSuppliers: Supplier[] = [];
  const allPayments: Payment[] = [];
  const allReturns: ReturnRecord[] = [];
  const allExchanges: ExchangeRecord[] = [];

  await Promise.all(
    shops.map(async (sh) => {
      const shopId = sh.shopId;
      const shopName = sh.name || sh.shopCode || shopId;
      const [pSnap, cSnap, purSnap, expSnap, salSnap, cusSnap, supSnap, paySnap, retSnap, excSnap] =
        await Promise.all([
          getDocs(query(collection(db, 'shops', shopId, 'products'), limit(1000))),
          getDocs(query(collection(db, 'shops', shopId, 'product_costs'), limit(1000))),
          getDocs(query(collection(db, 'shops', shopId, 'purchases'), limit(500))),
          getDocs(query(collection(db, 'shops', shopId, 'expenses'), limit(500))),
          getDocs(query(collection(db, 'shops', shopId, 'sales'), limit(500))),
          getDocs(query(collection(db, 'shops', shopId, 'customers'), limit(500))),
          getDocs(query(collection(db, 'shops', shopId, 'suppliers'), limit(250))),
          getDocs(query(collection(db, 'shops', shopId, 'payments'), limit(500))),
          getDocs(query(collection(db, 'shops', shopId, 'returns'), limit(250))),
          getDocs(query(collection(db, 'shops', shopId, 'exchanges'), limit(250))),
        ]);

      const costMap = new Map<string, { purchasePrice: number; totalPurchaseValue: number }>();
      for (const d of cSnap.docs) {
        const c = d.data() as { productId?: string; purchasePrice?: number; totalPurchaseValue?: number };
        costMap.set(c.productId || d.id, {
          purchasePrice: Number(c.purchasePrice || 0),
          totalPurchaseValue: Number(c.totalPurchaseValue || 0),
        });
      }

      for (const d of pSnap.docs) {
        const p = d.data() as Record<string, unknown>;
        const id = String(p.id || d.id);
        const qty = Number(p.quantity || 0);
        const cost = costMap.get(id);
        const purchasePrice = Number(cost?.purchasePrice ?? 0);
        const totalPurchaseValue = Number(cost?.totalPurchaseValue ?? Number((purchasePrice * qty).toFixed(2)));
        allProducts.push({
          id,
          shopId,
          shop_name: String(p.shopName || p.shop_name || shopName),
          serial_number: String(p.serialNumber || ''),
          name: String(p.name || ''),
          category: String(p.category || ''),
          brand_name: String(p.brandName || ''),
          quality: String(p.quality || ''),
          product_code: String(p.productCode || ''),
          barcode: String(p.barcode || ''),
          color: String(p.color || ''),
          size: String(p.size || ''),
          description: String(p.description || ''),
          quantity: qty,
          min_stock_level: Number(p.minStockLevel ?? 5),
          purchase_price: purchasePrice,
          regular_selling_price: Number(p.regularSellingPrice || 0),
          discount_type: (p.discountType as 'none' | 'percentage' | 'fixed') || 'none',
          discount_amount: Number(p.discountAmount || 0),
          discounted_selling_price: Number(p.discountedSellingPrice || p.finalSellingPrice || 0),
          final_selling_price: Number(p.finalSellingPrice || 0),
          total_purchase_value: totalPurchaseValue,
          supplier_name: String(p.supplierName || p.supplier_name || ''),
          image_url: String(p.imageUrl || ''),
          created_by: String(p.createdByName || ''),
          created_at: String(p.createdAtUtc || ''),
          updated_at: String(p.updatedAtUtc || ''),
        });
      }

      for (const d of purSnap.docs) {
        const p = d.data() as Purchase;
        const subtotal = Number(p.total_amount ?? 0);
        const disc = Number(p.discount_amount ?? 0);
        const extraExp = Number(p.additional_expenses ?? 0);
        const finalAmt = Number(p.final_amount ?? Math.max(0, subtotal - disc + extraExp));
        const paidAmt = Number(p.paid_amount ?? finalAmt);
        const remBal = Number(p.remaining_balance ?? Math.max(0, finalAmt - paidAmt));
        allPurchases.push({
          ...p,
          shopId,
          shop_name: p.shop_name || shopName,
          discount_amount: disc,
          additional_expenses: extraExp,
          final_amount: finalAmt,
          payment_method: p.payment_method || 'Easypaisa',
          payment_status: p.payment_status || (remBal <= 0 ? 'paid' : paidAmt > 0 ? 'partial' : 'unpaid'),
          paid_amount: paidAmt,
          remaining_balance: remBal,
        });
      }

      for (const d of expSnap.docs) {
        const e = d.data() as Record<string, unknown>;
        allExpenses.push({
          id: String(e.id || d.id),
          tx_id: String(e.txId || e.tx_id || ''),
          category: String(e.category || ''),
          amount: Number(e.amount || 0),
          description: String(e.description || ''),
          notes: String(e.notes || ''),
          employee_name: String(e.employeeName || e.employee_name || ''),
          tx_date: String(e.txDate || e.tx_date || ''),
          tx_time: String(e.txTime || e.tx_time || ''),
          tx_day_name: String(e.txDayName || e.tx_day_name || ''),
          shopId,
          shop_name: shopName,
        });
      }

      for (const d of salSnap.docs) {
        const mapped = mapSaleDocToSale(d.data() as Record<string, unknown>);
        allSales.push({ ...mapped, shopId, shop_name: shopName });
      }

      for (const d of cusSnap.docs) {
        const c = d.data() as Record<string, unknown>;
        allCustomers.push({
          id: String(c.id || d.id),
          customer_code: String(c.customerCode || ''),
          name: String(c.name || ''),
          phone: String(c.phone || ''),
          address: String(c.address || ''),
          total_purchases: 0,
          total_payments: 0,
          outstanding_dues: 0,
          default_discount_type: (c.defaultDiscountType as 'none' | 'percentage' | 'fixed') || 'none',
          default_discount_value: Number(c.defaultDiscountValue || 0),
          notes: String(c.notes || ''),
          created_at: String(c.createdAtUtc || ''),
        });
      }

      for (const d of supSnap.docs) allSuppliers.push(d.data() as Supplier);
      for (const d of paySnap.docs) allPayments.push(d.data() as Payment);
      for (const d of retSnap.docs) allReturns.push(d.data() as ReturnRecord);
      for (const d of excSnap.docs) allExchanges.push(d.data() as ExchangeRecord);
    })
  );

  allProducts.sort((a, b) => (b.updated_at || '').localeCompare(a.updated_at || ''));
  allPurchases.sort((a, b) => (b.created_at || '').localeCompare(a.created_at || ''));
  allExpenses.sort((a, b) => (b.tx_date || '').localeCompare(a.tx_date || ''));
  allSales.sort((a, b) => (b.created_at || '').localeCompare(a.created_at || ''));

  return {
    shops,
    products: allProducts,
    purchases: allPurchases,
    expenses: allExpenses,
    sales: allSales,
    customers: allCustomers,
    suppliers: allSuppliers,
    payments: allPayments,
    returns: allReturns,
    exchanges: allExchanges,
  };
}

export async function superAdminUpdateShopStatus(
  superAdmin: User,
  shopId: string,
  nextStatus: 'active' | 'suspended'
): Promise<void> {
  if (superAdmin.role !== 'super_admin') throw new Error('Forbidden');
  const nowUtc = getUtcIsoNow();
  await updateDoc(doc(db, 'shops', shopId), {
    status: nextStatus,
    updatedAtUtc: nowUtc,
  }).catch((err) => handleFirestoreError(err, OperationType.UPDATE, `shops/${shopId}`));

  const logId = `sa_${crypto.randomUUID()}`;
  await setDoc(doc(db, 'super_admin_audit_logs', logId), {
    id: logId,
    actorUid: superAdmin.id,
    actorName: superAdmin.name,
    action: nextStatus === 'suspended' ? 'SUSPEND_SHOP' : 'ACTIVATE_SHOP',
    entityType: 'shop',
    entityId: shopId,
    details: `Shop ${shopId} status changed to ${nextStatus}`,
    createdAtUtc: nowUtc,
  }).catch(() => {});
}

export async function superAdminUpdateUserStatus(
  superAdmin: User,
  targetUid: string,
  nextStatus: 'active' | 'inactive' | 'suspended',
  shopId?: string
): Promise<void> {
  if (superAdmin.role !== 'super_admin') throw new Error('Forbidden');
  if (targetUid === superAdmin.id) throw new Error('Cannot deactivate Super Admin account.');
  const nowUtc = getUtcIsoNow();
  const batch = writeBatch(db);
  batch.update(doc(db, 'users', targetUid), {
    status: nextStatus,
  });
  if (shopId && shopId !== 'PLATFORM_ADMIN') {
    batch.update(doc(db, 'shops', shopId, 'members', targetUid), {
      status: nextStatus === 'active' ? 'active' : 'inactive',
    });
  }
  await batch.commit().catch((err) => handleFirestoreError(err, OperationType.UPDATE, `users/${targetUid}`));

  const logId = `sa_${crypto.randomUUID()}`;
  await setDoc(doc(db, 'super_admin_audit_logs', logId), {
    id: logId,
    actorUid: superAdmin.id,
    actorName: superAdmin.name,
    action: 'UPDATE_USER_STATUS',
    entityType: 'user',
    entityId: targetUid,
    details: `User ${targetUid} set to ${nextStatus}`,
    createdAtUtc: nowUtc,
  }).catch(() => {});
}

export async function updateShopLanguagePreference(shopId: string, lang: Language): Promise<void> {
  await updateDoc(doc(db, 'shops', shopId), {
    defaultLanguage: lang,
    updatedAtUtc: getUtcIsoNow(),
  }).catch(() => {});
}

// ── Employee Salaries & Payroll Module (History Preserved Across Removal) ──
export function subscribeShopSalaries(
  shopId: string,
  uid: string,
  isOwnerOrSuperAdmin: boolean,
  onData: (rows: EmployeeSalaryRecord[]) => void
): Unsubscribe {
  const path = `shops/${shopId}/employee_salaries`;
  const q = isOwnerOrSuperAdmin
    ? query(collection(db, path), orderBy('createdAtUtc', 'desc'), limit(250))
    : query(collection(db, path), where('employeeUid', '==', uid), limit(100));
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs
        .map((d) => d.data() as EmployeeSalaryRecord)
        .sort((a, b) => (b.createdAtUtc || '').localeCompare(a.createdAtUtc || ''));
      onData(list);
    },
    (err) => handleSnapshotError(err, OperationType.LIST, path)
  );
}

export async function recordEmployeeSalaryInShop(
  shopId: string,
  actor: User,
  input: {
    employeeUid: string;
    employeeName: string;
    month: string;
    baseSalary: number;
    bonus?: number;
    deductions?: number;
    paymentMethod: string;
    status: 'paid' | 'pending';
    paidDate?: string;
    notes?: string;
  }
): Promise<EmployeeSalaryRecord> {
  if (actor.role !== 'owner' && actor.role !== 'super_admin') {
    throw new Error('Only Shop Owner or Super Admin can record employee salaries.');
  }
  const nowUtc = getUtcIsoNow();
  const pkt = formatUtcToKarachi(nowUtc);
  const id = `sal_${crypto.randomUUID().replace(/-/g, '').slice(0, 14)}`;
  const baseSalary = Math.max(0, Number(input.baseSalary || 0));
  const bonus = Math.max(0, Number(input.bonus || 0));
  const deductions = Math.max(0, Number(input.deductions || 0));
  const netSalary = Math.max(0, Number((baseSalary + bonus - deductions).toFixed(2)));

  const rec: EmployeeSalaryRecord = {
    id,
    shopId,
    employeeUid: input.employeeUid,
    employeeName: input.employeeName,
    salaryMonth: input.month || pkt.isoDate.slice(0, 7),
    baseSalary,
    bonus,
    deductions,
    netPaid: netSalary,
    paymentMethod: input.paymentMethod || 'Easypaisa',
    status: input.status,
    paidDate: input.status === 'paid' ? input.paidDate || pkt.isoDate : '',
    notes: (input.notes || '').trim(),
    recordedByUid: actor.id,
    recordedByName: actor.name,
    createdAtUtc: nowUtc,
    updatedAtUtc: nowUtc,
  };

  const batch = writeBatch(db);
  batch.set(doc(db, 'shops', shopId, 'employee_salaries', id), rec);
  const audId = `aud_${crypto.randomUUID()}`;
  batch.set(doc(db, 'shops', shopId, 'audit_logs', audId), {
    id: audId,
    shopId,
    actorUid: actor.id,
    actorName: actor.name,
    action: 'RECORD_EMPLOYEE_SALARY',
    entityType: 'employee_salary',
    entityId: id,
    details: `${input.employeeName} — ${rec.salaryMonth}: Net ${netSalary} (${rec.status})`,
    txDate: pkt.isoDate,
    txTime: pkt.timeStr,
    createdAtUtc: nowUtc,
  });
  await batch.commit().catch((err) =>
    handleFirestoreError(err, OperationType.WRITE, `shops/${shopId}/employee_salaries/${id}`)
  );
  return rec;
}

// ── Super Admin Complete Platform Cloud Backup (All Shops & Collections) ──
export async function exportFullPlatformBackupJson(superAdmin: User): Promise<Record<string, unknown>> {
  if (superAdmin.role !== 'super_admin') {
    throw new Error('Forbidden: Super Admin permission required for platform-wide backup.');
  }

  const [shopsSnap, usersSnap, invitesSnap, platSalesSnap, saAuditSnap] = await Promise.all([
    getDocs(query(collection(db, 'shops'), limit(500))),
    getDocs(query(collection(db, 'users'), limit(1500))),
    getDocs(query(collection(db, 'invites'), limit(500))),
    getDocs(query(collection(db, 'platform_sales'), limit(2500))),
    getDocs(query(collection(db, 'super_admin_audit_logs'), limit(500))),
  ]);

  const subcollections = [
    'members',
    'join_requests',
    'brands',
    'catalog_products',
    'catalog_categories',
    'catalog_colors',
    'catalog_meta',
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
    const shopData = sDoc.data() as ShopDocument;
    const shopId = shopData.shopId || sDoc.id;
    const subEntries = await Promise.all(
      subcollections.map(async (sub) => {
        const snap = await getDocs(query(collection(db, 'shops', shopId, sub), limit(1500)));
        return [sub, snap.docs.map((d) => d.data())] as const;
      })
    );
    const dataBySub: Record<string, unknown[]> = {};
    for (const [sub, rows] of subEntries) {
      dataBySub[sub] = rows;
    }
    shopArchives.push({
      shop: shopData,
      collections: dataBySub,
    });
  }

  const [
    mkShopsSnap,
    mkProductsSnap,
    mkOffersSnap,
    mkOrdersSnap,
    commissionsSnap,
    payoutsSnap,
    customReqSnap,
    returnsSnap,
    reviewsSnap,
    referralsSnap,
  ] = await Promise.all([
    getDocs(query(collection(db, 'marketplace_shops'), limit(500))).catch(() => null),
    getDocs(query(collection(db, 'marketplace_products'), limit(1500))).catch(() => null),
    getDocs(query(collection(db, 'marketplace_offers'), limit(500))).catch(() => null),
    getDocs(query(collection(db, 'marketplace_orders'), limit(2000))).catch(() => null),
    getDocs(query(collection(db, 'platform_commissions'), limit(2000))).catch(() => null),
    getDocs(query(collection(db, 'commission_payouts'), limit(500))).catch(() => null),
    getDocs(query(collection(db, 'custom_clothing_requests'), limit(1000))).catch(() => null),
    getDocs(query(collection(db, 'marketplace_returns'), limit(1000))).catch(() => null),
    getDocs(query(collection(db, 'marketplace_reviews'), limit(1000))).catch(() => null),
    getDocs(query(collection(db, 'shop_referrals'), limit(500))).catch(() => null),
  ]);

  return {
    backupVersion: '3.0-complete-marketplace-platform',
    appName: 'MUZAMMIL COLLECTION',
    createdBy: 'HASAN AYUB',
    exportedAtUtc: getUtcIsoNow(),
    exportedBy: superAdmin.email || superAdmin.name,
    counts: {
      shops: shopArchives.length,
      users: usersSnap.size,
      invites: invitesSnap.size,
      platform_sales: platSalesSnap.size,
      super_admin_audit_logs: saAuditSnap.size,
      marketplace_shops: mkShopsSnap?.size || 0,
      marketplace_products: mkProductsSnap?.size || 0,
      marketplace_offers: mkOffersSnap?.size || 0,
      marketplace_orders: mkOrdersSnap?.size || 0,
      platform_commissions: commissionsSnap?.size || 0,
      commission_payouts: payoutsSnap?.size || 0,
      custom_clothing_requests: customReqSnap?.size || 0,
      marketplace_returns: returnsSnap?.size || 0,
      marketplace_reviews: reviewsSnap?.size || 0,
      shop_referrals: referralsSnap?.size || 0,
    },
    shops: shopArchives,
    users: usersSnap.docs.map((d) => d.data()),
    invites: invitesSnap.docs.map((d) => d.data()),
    platform_sales: platSalesSnap.docs.map((d) => d.data()),
    super_admin_audit_logs: saAuditSnap.docs.map((d) => d.data()),
    marketplace_shops: mkShopsSnap ? mkShopsSnap.docs.map((d) => d.data()) : [],
    marketplace_products: mkProductsSnap ? mkProductsSnap.docs.map((d) => d.data()) : [],
    marketplace_offers: mkOffersSnap ? mkOffersSnap.docs.map((d) => d.data()) : [],
    marketplace_orders: mkOrdersSnap ? mkOrdersSnap.docs.map((d) => d.data()) : [],
    platform_commissions: commissionsSnap ? commissionsSnap.docs.map((d) => d.data()) : [],
    commission_payouts: payoutsSnap ? payoutsSnap.docs.map((d) => d.data()) : [],
    custom_clothing_requests: customReqSnap ? customReqSnap.docs.map((d) => d.data()) : [],
    marketplace_returns: returnsSnap ? returnsSnap.docs.map((d) => d.data()) : [],
    marketplace_reviews: reviewsSnap ? reviewsSnap.docs.map((d) => d.data()) : [],
    shop_referrals: referralsSnap ? referralsSnap.docs.map((d) => d.data()) : [],
  };
}

// ── Secondary-App Auth Provisioner (Preserves Active Admin/Owner Login Session) ──
async function provisionFirebaseAuthAccountWithoutSwitchingSession(
  email: string,
  password: string,
  displayName: string
): Promise<string> {
  const cleanEmail = email.trim().toLowerCase();
  if (!cleanEmail || !password || password.length < 6) {
    throw new Error('Valid email and password (minimum 6 characters) are required.');
  }
  const appName = `mc_provisioner_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
  const secondaryApp = initializeApp(firebaseConfig, appName);
  const secondaryAuth = getAuth(secondaryApp);
  try {
    const cred = await createUserWithEmailAndPassword(secondaryAuth, cleanEmail, password);
    if (displayName.trim()) {
      await updateProfile(cred.user, { displayName: displayName.trim() }).catch(() => {});
    }
    const createdUid = cred.user.uid;
    await signOut(secondaryAuth).catch(() => {});
    return createdUid;
  } finally {
    await deleteApp(secondaryApp).catch(() => {});
  }
}

export async function superAdminCreateShopAndOwner(
  superAdmin: User,
  input: {
    shopName: string;
    phone?: string;
    whatsappNumber?: string;
    countryCode?: string;
    countryIso?: string;
    alternativePhone?: string;
    address?: string;
    currency?: string;
    ownerMode: 'new' | 'self' | 'existing';
    ownerName?: string;
    ownerEmail?: string;
    ownerPassword?: string;
    existingOwnerUid?: string;
  }
): Promise<{ shop: ShopDocument; ownerUid: string; inviteCode: string }> {
  if (superAdmin.role !== 'super_admin') {
    throw new Error('Forbidden: Super Admin permission required.');
  }
  const nowUtc = getUtcIsoNow();
  const cleanShopName = input.shopName.trim();
  if (!cleanShopName) throw new Error('Shop name is required.');

  let ownerUid = superAdmin.id;
  let ownerName = superAdmin.name || 'HASAN AYUB';
  let ownerEmail = (superAdmin.email || '').toLowerCase();
  let isNewOwnerUser = false;

  if (input.ownerMode === 'new') {
    const oEmail = (input.ownerEmail || '').trim().toLowerCase();
    const oName = (input.ownerName || '').trim();
    const oPass = input.ownerPassword || '';
    if (!oName) throw new Error('Owner full name is required.');
    ownerUid = await provisionFirebaseAuthAccountWithoutSwitchingSession(oEmail, oPass, oName);
    ownerName = oName;
    ownerEmail = oEmail;
    isNewOwnerUser = true;
  } else if (input.ownerMode === 'existing') {
    if (!input.existingOwnerUid) throw new Error('Select an existing user to assign as owner.');
    const existingSnap = await getDoc(doc(db, 'users', input.existingOwnerUid));
    if (!existingSnap.exists()) throw new Error('Selected owner account was not found.');
    const u = existingSnap.data() as PlatformUserRow;
    ownerUid = u.uid;
    ownerName = u.name;
    ownerEmail = u.email;
  }

  const shopId = `shop_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
  const inviteCode = await allocateUniqueShopCode();
  const trialFields = buildInitialTrialFields(Date.now());
  const cleanPhone = (input.phone || '').trim();
  const waRaw = (input.whatsappNumber || cleanPhone || '').trim();
  const waCountryHint = input.countryIso || input.countryCode || '+92';
  const waNorm = waRaw ? normalizeWhatsAppContact(waRaw, waCountryHint) : null;
  if (input.whatsappNumber?.trim() && waNorm && !waNorm.valid) {
    throw new Error(waNorm.error || 'Owner WhatsApp Number is invalid.');
  }
  const altNorm =
    input.alternativePhone && input.alternativePhone.trim()
      ? normalizeWhatsAppContact(input.alternativePhone, waNorm?.countryIso || waCountryHint)
      : null;

  const shopDoc = await runTransaction(db, async (tx) => {
    const counterRef = doc(db, 'platform_counters', 'ids');
    const counterSnap = await tx.get(counterRef);
    const cData = counterSnap.exists() ? counterSnap.data() : {};
    const shopNum = Math.max(1001, Number(cData.nextShopNum || 1001));
    const ownerNum = Math.max(1001, Number(cData.nextOwnerNum || 1001));
    const empNum = Math.max(10001, Number(cData.nextEmpNum || 10001));
    const shopCode = `MC-SHOP-${shopNum}`;
    const ownerId = `MC-OWNER-${ownerNum}`;

    const createdShop: ShopDocument = {
      shopId,
      shopCode,
      name: cleanShopName,
      normalizedShopName: normalizeShopNameKey(cleanShopName),
      ownerUid,
      ownerId,
      ownerName,
      ownerEmail,
      ownerPhone: cleanPhone,
      ...(waNorm?.valid
        ? {
            ownerWhatsApp: waNorm.e164,
            ownerWhatsAppCountryCode: waNorm.countryCode,
            ownerCountryIso: waNorm.countryIso,
            ownerCountryName: waNorm.countryName,
            ownerCountryFlag: waNorm.countryFlag,
            ownerWhatsAppVerified: Boolean(input.whatsappNumber?.trim()),
            ...(input.whatsappNumber?.trim() ? { ownerWhatsAppVerifiedAtUtc: nowUtc } : {}),
            ownerContactUpdatedAtUtc: nowUtc,
          }
        : {}),
      ...(altNorm?.valid ? { ownerAlternativePhone: altNorm.e164 } : {}),
      inviteCode,
      status: 'active',
      currency: (input.currency || 'PKR').trim() || 'PKR',
      timezone: 'Asia/Karachi',
      phone: cleanPhone,
      address: (input.address || '').trim(),
      logoUrl: '/logo-192.webp',
      invoiceHeader: cleanShopName,
      invoiceFooter: 'Thank you for shopping with MUZAMMIL COLLECTION.',
      defaultInvoiceLayout: 'a4',
      defaultLanguage: 'en',
      allowEmployeeBillDiscount: true,
      maxGlobalDiscountPct: 50,
      ...trialFields,
      createdAtUtc: nowUtc,
      updatedAtUtc: nowUtc,
    };

    tx.set(counterRef, {
      nextShopNum: shopNum + 1,
      nextOwnerNum: ownerNum + 1,
      nextEmpNum: empNum,
      updatedAtUtc: nowUtc,
    });
    tx.set(doc(db, 'shops', shopId), createdShop);
    tx.set(doc(db, 'shops', shopId, 'members', ownerUid), {
      uid: ownerUid,
      shopId,
      shopCode,
      ownerId,
      name: ownerName,
      email: ownerEmail,
      contactEmail: ownerEmail,
      phone: cleanPhone,
      role: 'owner',
      status: 'active',
      maxDiscountPct: 100,
      maxDiscountFixed: 1000000,
      permissions: DEFAULT_OWNER_PERMISSIONS,
      joinedAtUtc: nowUtc,
      lastLoginAtUtc: nowUtc,
    });
    tx.set(doc(db, 'invites', inviteCode), {
      inviteCode,
      shopId,
      shopCode,
      shopName: cleanShopName,
      ownerId,
      ownerName,
      status: 'active',
      createdByUid: superAdmin.id,
      createdAtUtc: nowUtc,
      updatedAtUtc: nowUtc,
    });
    tx.set(doc(db, 'shop_code_index', shopCode), {
      shopCode,
      shopId,
      shopName: cleanShopName,
      ownerId,
      ownerName,
      inviteCode,
      status: 'active',
      createdAtUtc: nowUtc,
    });
    tx.set(doc(db, 'shop_directory', shopId), {
      shopId,
      shopCode,
      name: cleanShopName,
      nameLower: cleanShopName.toLowerCase(),
      ownerId,
      ownerName,
      inviteCode,
      inviteCodeStatus: 'active',
      status: 'active',
      updatedAtUtc: nowUtc,
    });

    if (isNewOwnerUser) {
      tx.set(doc(db, 'users', ownerUid), {
        uid: ownerUid,
        name: ownerName,
        email: ownerEmail,
        contactEmail: ownerEmail,
        phone: cleanPhone,
        role: 'owner',
        accountType: 'OWNER',
        approvalStatus: 'APPROVED',
        ownerId,
        shopId,
        shopCode,
        shopName: cleanShopName,
        status: 'active',
        createdAtUtc: nowUtc,
        lastLoginAtUtc: nowUtc,
        lastActiveAtUtc: nowUtc,
      });
    } else if (ownerUid !== superAdmin.id) {
      tx.update(doc(db, 'users', ownerUid), {
        role: 'owner',
        accountType: 'OWNER',
        approvalStatus: 'APPROVED',
        ownerId,
        shopId,
        shopCode,
        shopName: cleanShopName,
        status: 'active',
      });
    }

    const saLogId = `sa_${crypto.randomUUID()}`;
    tx.set(doc(db, 'super_admin_audit_logs', saLogId), {
      id: saLogId,
      actorUid: superAdmin.id,
      actorName: superAdmin.name,
      action: 'CREATE_SHOP_AND_OWNER',
      entityType: 'shop',
      entityId: shopId,
      details: `Created shop "${cleanShopName}" (${shopCode} / ${ownerId}) for owner ${ownerName} (${ownerEmail})`,
      createdAtUtc: nowUtc,
    });

    return createdShop;
  }).catch((err) => handleFirestoreError(err, OperationType.WRITE, `shops/${shopId}`));

  return { shop: shopDoc, ownerUid, inviteCode };
}

export async function superAdminUpdateShopDetails(
  superAdmin: User,
  shopId: string,
  updates: {
    name: string;
    ownerName?: string;
    phone?: string;
    whatsappNumber?: string;
    countryCode?: string;
    countryIso?: string;
    alternativePhone?: string;
    whatsappVerified?: boolean;
    address?: string;
    city?: string;
    area?: string;
    province?: string;
    businessShopCode?: string;
    currency?: string;
    status: 'active' | 'suspended';
    inviteCode?: string;
  }
): Promise<void> {
  if (superAdmin.role !== 'super_admin') throw new Error('Forbidden');
  const nowUtc = getUtcIsoNow();
  const cleanName = updates.name.trim();
  if (!cleanName) throw new Error('Shop name cannot be empty.');
  const cleanPhone = (updates.phone || '').trim();
  const ccHint = updates.countryIso || updates.countryCode || '+92';
  const resolvedCountry =
    getCountryByIso(ccHint) || getCountryByCallingCode(ccHint) || WORLD_COUNTRIES[0];
  let waPatch: Record<string, unknown> = {};
  if (updates.whatsappNumber !== undefined) {
    const rawWa = updates.whatsappNumber.trim();
    if (rawWa) {
      const waNorm = normalizeWhatsAppContact(rawWa, resolvedCountry.iso2);
      if (!waNorm.valid) {
        throw new Error(waNorm.error || 'Owner WhatsApp Number is invalid.');
      }
      waPatch = {
        ownerWhatsApp: waNorm.e164,
        ownerWhatsAppCountryCode: waNorm.countryCode,
        ownerCountryIso: waNorm.countryIso,
        ownerCountryName: waNorm.countryName,
        ownerCountryFlag: waNorm.countryFlag,
        ownerWhatsAppVerified: updates.whatsappVerified !== false,
        ...(updates.whatsappVerified !== false ? { ownerWhatsAppVerifiedAtUtc: nowUtc } : {}),
        ownerContactUpdatedAtUtc: nowUtc,
      };
    } else {
      waPatch = {
        ownerWhatsApp: '',
        ownerWhatsAppCountryCode: resolvedCountry.callingCode,
        ownerCountryIso: resolvedCountry.iso2,
        ownerCountryName: resolvedCountry.name,
        ownerCountryFlag: resolvedCountry.flag,
        ownerWhatsAppVerified: false,
        ownerContactUpdatedAtUtc: nowUtc,
      };
    }
  }
  if (updates.alternativePhone !== undefined) {
    const rawAlt = updates.alternativePhone.trim();
    if (rawAlt) {
      const altNorm = normalizeWhatsAppContact(rawAlt, resolvedCountry.iso2);
      if (!altNorm.valid) {
        throw new Error(altNorm.error || 'Alternative Contact Number is invalid.');
      }
      waPatch.ownerAlternativePhone = altNorm.e164;
    } else {
      waPatch.ownerAlternativePhone = '';
    }
  }

  const batch = writeBatch(db);
  batch.update(doc(db, 'shops', shopId), {
    name: cleanName,
    ...(updates.ownerName?.trim() ? { ownerName: updates.ownerName.trim() } : {}),
    ...(updates.businessShopCode !== undefined
      ? { businessShopCode: updates.businessShopCode.trim().toUpperCase() }
      : {}),
    ...(updates.city !== undefined ? { city: updates.city.trim() } : {}),
    ...(updates.area !== undefined ? { area: updates.area.trim() } : {}),
    ...(updates.province !== undefined ? { province: updates.province.trim() } : {}),
    phone: cleanPhone,
    ...(cleanPhone ? { ownerPhone: cleanPhone } : {}),
    ...waPatch,
    address: (updates.address || '').trim(),
    currency: (updates.currency || 'PKR').trim() || 'PKR',
    status: updates.status,
    updatedAtUtc: nowUtc,
  });
  batch.set(
    doc(db, 'shop_directory', shopId),
    {
      name: cleanName,
      nameLower: cleanName.toLowerCase(),
      ...(updates.ownerName?.trim() ? { ownerName: updates.ownerName.trim() } : {}),
      status: updates.status,
      updatedAtUtc: nowUtc,
    },
    { merge: true }
  );
  if (updates.inviteCode) {
    batch.update(doc(db, 'invites', updates.inviteCode), {
      shopName: cleanName,
      updatedAtUtc: nowUtc,
    });
  }
  const saLogId = `sa_${crypto.randomUUID()}`;
  batch.set(doc(db, 'super_admin_audit_logs', saLogId), {
    id: saLogId,
    actorUid: superAdmin.id,
    actorName: superAdmin.name,
    action: 'EDIT_SHOP',
    entityType: 'shop',
    entityId: shopId,
    details: `Updated shop "${cleanName}" (${updates.status})`,
    createdAtUtc: nowUtc,
  });
  await batch.commit().catch((err) => handleFirestoreError(err, OperationType.UPDATE, `shops/${shopId}`));
}

export async function superAdminDeleteShop(superAdmin: User, shopId: string): Promise<void> {
  if (superAdmin.role !== 'super_admin') throw new Error('Forbidden');
  const nowUtc = getUtcIsoNow();
  const subcollections = [
    'members',
    'join_requests',
    'brands',
    'catalog_products',
    'catalog_categories',
    'catalog_colors',
    'catalog_meta',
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

  const refsToDelete: Array<ReturnType<typeof doc>> = [];
  for (const sub of subcollections) {
    const snap = await getDocs(query(collection(db, 'shops', shopId, sub), limit(1500)));
    for (const d of snap.docs) {
      refsToDelete.push(d.ref);
    }
  }

  const [invSnap, platSalesSnap, usersSnap] = await Promise.all([
    getDocs(query(collection(db, 'invites'), where('shopId', '==', shopId), limit(100))),
    getDocs(query(collection(db, 'platform_sales'), where('shopId', '==', shopId), limit(2000))),
    getDocs(query(collection(db, 'users'), where('shopId', '==', shopId), limit(500))),
  ]);

  for (const d of invSnap.docs) refsToDelete.push(d.ref);
  for (const d of platSalesSnap.docs) refsToDelete.push(d.ref);
  refsToDelete.push(doc(db, 'shop_directory', shopId));
  refsToDelete.push(doc(db, 'shops', shopId));

  for (let i = 0; i < refsToDelete.length; i += 400) {
    const chunk = refsToDelete.slice(i, i + 400);
    const b = writeBatch(db);
    for (const refDoc of chunk) {
      b.delete(refDoc);
    }
    await b.commit().catch((err) => handleFirestoreError(err, OperationType.DELETE, `shops/${shopId}`));
  }

  // Deactivate non-super-admin users tied strictly to deleted shop
  if (usersSnap.size > 0) {
    const b = writeBatch(db);
    for (const uDoc of usersSnap.docs) {
      const u = uDoc.data() as PlatformUserRow;
      if (u.role !== 'super_admin' && u.uid !== superAdmin.id) {
        b.update(uDoc.ref, { status: 'inactive', shopName: `${u.shopName || ''} (Deleted)` });
      }
    }
    await b.commit().catch(() => {});
  }

  const saLogId = `sa_${crypto.randomUUID()}`;
  await setDoc(doc(db, 'super_admin_audit_logs', saLogId), {
    id: saLogId,
    actorUid: superAdmin.id,
    actorName: superAdmin.name,
    action: 'DELETE_SHOP',
    entityType: 'shop',
    entityId: shopId,
    details: `Deleted shop ${shopId} and cleaned ${refsToDelete.length} documents`,
    createdAtUtc: nowUtc,
  }).catch(() => {});
}

export async function createDirectEmployeeInShop(
  shop: ShopDocument,
  actor: User,
  input: {
    name: string;
    email?: string;
    password: string;
    phone: string;
    maxDiscountPct?: number;
    maxDiscountFixed?: number;
    permissions?: Partial<EmployeePermissions>;
  }
): Promise<User> {
  if (actor.role !== 'owner' && actor.role !== 'super_admin') {
    throw new Error('Only Shop Owner or Super Admin can add employees directly.');
  }
  const cleanName = input.name.trim();
  const phoneNorm = normalizeMobileNumber(input.phone || '');
  const contactEmail = (input.email || '').trim().toLowerCase();
  if (!cleanName) {
    throw new Error('Employee name and mobile number are required.');
  }
  if (contactEmail) {
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contactEmail)) {
      throw new Error('Please enter a valid email address or leave blank.');
    }
  }
  const authEmail = contactEmail || buildSyntheticAuthEmail(phoneNorm.key);

  const empUid = await provisionFirebaseAuthAccountWithoutSwitchingSession(
    authEmail,
    input.password,
    cleanName
  );

  const nowUtc = getUtcIsoNow();
  const pkt = formatUtcToKarachi(nowUtc);
  const code = shop.shopCode || shop.inviteCode || '';

  let employeeCode = '';
  try {
    employeeCode = await runTransaction(db, async (tx) => {
      const counterRef = doc(db, 'platform_counters', 'ids');
      const counterSnap = await tx.get(counterRef);
      const cData = counterSnap.exists() ? counterSnap.data() : {};
      const shopNum = Math.max(1001, Number(cData.nextShopNum || 1001));
      const ownerNum = Math.max(1001, Number(cData.nextOwnerNum || 1001));
      const empNum = Math.max(10001, Number(cData.nextEmpNum || 10001));
      const nextCode = `MC-EMP-${empNum}`;

      tx.set(counterRef, {
        nextShopNum: shopNum,
        nextOwnerNum: ownerNum,
        nextEmpNum: empNum + 1,
        updatedAtUtc: nowUtc,
      });
      tx.set(doc(db, 'employee_code_index', nextCode), {
        employeeCode: nextCode,
        uid: empUid,
        shopId: shop.shopId,
        createdAtUtc: nowUtc,
      });
      tx.set(doc(db, 'login_lookup', phoneNorm.key), {
        phoneKey: phoneNorm.key,
        authEmail,
        uid: empUid,
        role: 'employee',
        createdAtUtc: nowUtc,
      });
      tx.set(doc(db, 'shops', shop.shopId, 'members', empUid), {
        uid: empUid,
        shopId: shop.shopId,
        shopCode: shop.shopCode,
        ownerId: shop.ownerId || '',
        employeeCode: nextCode,
        name: cleanName,
        email: authEmail,
        contactEmail,
        phone: phoneNorm.display,
        role: 'employee',
        status: 'active',
        invitedByCode: shop.inviteCode || code,
        maxDiscountPct: 0,
        maxDiscountFixed: 0,
        permissions: DEFAULT_RESTRICTED_EMPLOYEE_PERMISSIONS,
        joinedAtUtc: nowUtc,
        lastLoginAtUtc: nowUtc,
      });
      tx.set(doc(db, 'users', empUid), {
        uid: empUid,
        name: cleanName,
        email: authEmail,
        contactEmail,
        authEmail,
        phone: phoneNorm.display,
        role: 'employee',
        accountType: 'EMPLOYEE',
        approvalStatus: 'APPROVED',
        employeeCode: nextCode,
        ownerId: shop.ownerId || '',
        shopId: shop.shopId,
        shopCode: code,
        shopName: shop.name,
        status: 'active',
        createdAtUtc: nowUtc,
        lastLoginAtUtc: nowUtc,
        lastActiveAtUtc: nowUtc,
      });
      const audId = `aud_${crypto.randomUUID()}`;
      tx.set(doc(db, 'shops', shop.shopId, 'audit_logs', audId), {
        id: audId,
        shopId: shop.shopId,
        actorUid: actor.id,
        actorName: actor.name,
        action: 'CREATE_EMPLOYEE_DIRECT',
        entityType: 'member',
        entityId: empUid,
        details: `Added employee ${cleanName} (${nextCode} | ${phoneNorm.display}) directly to ${shop.name}`,
        txDate: pkt.isoDate,
        txTime: pkt.timeStr,
        createdAtUtc: nowUtc,
      });
      return nextCode;
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `shops/${shop.shopId}/members/${empUid}`);
  }

  const desiredPerms: EmployeePermissions = {
    ...DEFAULT_RESTRICTED_EMPLOYEE_PERMISSIONS,
    ...(input.permissions || {}),
  };
  const pct = Math.max(0, Math.min(100, Number(input.maxDiscountPct || 0)));
  const fixed = Math.max(0, Number(input.maxDiscountFixed || 0));

  if (
    pct > 0 ||
    fixed > 0 ||
    Object.values(desiredPerms).some(Boolean)
  ) {
    await updateShopMemberAccess(
      shop.shopId,
      empUid,
      {
        permissions: desiredPerms,
        maxDiscountPct: pct,
        maxDiscountFixed: fixed,
      },
      actor
    );
  }

  return {
    id: empUid,
    name: cleanName,
    username: contactEmail ? contactEmail.split('@')[0] : phoneNorm.display,
    email: authEmail,
    contactEmail,
    phone: phoneNorm.display,
    role: 'employee',
    accountType: 'EMPLOYEE',
    approvalStatus: 'APPROVED',
    employeeCode,
    ownerId: shop.ownerId,
    shopId: shop.shopId,
    shopCode: code,
    shopName: shop.name,
    isActive: true,
    status: 'active',
    maxDiscountPct: pct,
    maxDiscountFixed: fixed,
    permissions: desiredPerms,
    invitedByCode: shop.inviteCode || code,
    created_at: nowUtc,
    last_login_at: nowUtc,
  };
}

export async function superAdminUpdateUserProfile(
  superAdmin: User,
  targetUser: PlatformUserRow,
  updates: {
    name: string;
    role: 'owner' | 'employee';
    status: 'active' | 'inactive' | 'suspended' | 'removed';
    shopId?: string;
    shopName?: string;
    shopCode?: string;
    removalReason?: string;
  }
): Promise<void> {
  if (superAdmin.role !== 'super_admin') throw new Error('Forbidden');
  if (targetUser.role === 'super_admin' || targetUser.uid === superAdmin.id) {
    throw new Error('Cannot alter Super Admin root privileges.');
  }

  const nowUtc = getUtcIsoNow();
  const nextShopId = updates.shopId || targetUser.shopId;
  const nextShopName = updates.shopName || targetUser.shopName || '';
  const nextShopCode = updates.shopCode || targetUser.shopCode || '';

  const batch = writeBatch(db);
  batch.update(doc(db, 'users', targetUser.uid), {
    name: updates.name.trim() || targetUser.name,
    role: updates.role,
    status: updates.status,
    shopId: nextShopId,
    shopName: nextShopName,
    shopCode: nextShopCode,
    ...(updates.status === 'removed'
      ? {
          removedAtUtc: nowUtc,
          removedByUid: superAdmin.id,
          removedByName: superAdmin.name,
          removalReason: (updates.removalReason || 'Removed by Super Admin HASAN AYUB').trim(),
        }
      : {}),
  });

  if (nextShopId && nextShopId !== 'PLATFORM_ADMIN') {
    const memberRef = doc(db, 'shops', nextShopId, 'members', targetUser.uid);
    const existingMember = await getDoc(memberRef).catch(() => null);
    const memberStatus =
      updates.status === 'removed' ? 'removed' : updates.status === 'active' ? 'active' : 'inactive';

    if (existingMember?.exists()) {
      batch.update(memberRef, {
        name: updates.name.trim() || targetUser.name,
        role: updates.role,
        status: memberStatus,
        ...(updates.role === 'owner'
          ? { permissions: DEFAULT_OWNER_PERMISSIONS, maxDiscountPct: 100, maxDiscountFixed: 1000000 }
          : {}),
      });
    } else {
      batch.set(memberRef, {
        uid: targetUser.uid,
        shopId: nextShopId,
        name: updates.name.trim() || targetUser.name,
        email: targetUser.email,
        role: updates.role,
        status: memberStatus,
        maxDiscountPct: updates.role === 'owner' ? 100 : 0,
        maxDiscountFixed: updates.role === 'owner' ? 1000000 : 0,
        permissions: updates.role === 'owner' ? DEFAULT_OWNER_PERMISSIONS : DEFAULT_RESTRICTED_EMPLOYEE_PERMISSIONS,
        joinedAtUtc: nowUtc,
        lastLoginAtUtc: nowUtc,
      });
    }
  }

  const saLogId = `sa_${crypto.randomUUID()}`;
  batch.set(doc(db, 'super_admin_audit_logs', saLogId), {
    id: saLogId,
    actorUid: superAdmin.id,
    actorName: superAdmin.name,
    action: updates.status === 'removed' ? 'REMOVE_USER_NON_DESTRUCTIVE' : 'EDIT_USER',
    entityType: 'user',
    entityId: targetUser.uid,
    details: `${updates.name} (${targetUser.email}) -> role=${updates.role}, status=${updates.status}, shop=${nextShopName || nextShopId}`,
    createdAtUtc: nowUtc,
  });

  await batch.commit().catch((err) => handleFirestoreError(err, OperationType.UPDATE, `users/${targetUser.uid}`));
}

export async function superAdminDeleteSaleRecord(
  superAdmin: User,
  shopId: string,
  saleId: string,
  invoiceNumber: string
): Promise<void> {
  if (superAdmin.role !== 'super_admin') throw new Error('Forbidden');
  const nowUtc = getUtcIsoNow();
  const batch = writeBatch(db);
  batch.delete(doc(db, 'shops', shopId, 'sales', saleId));
  batch.delete(doc(db, 'shops', shopId, 'bills_employee', saleId));
  batch.delete(doc(db, 'platform_sales', saleId));
  const saLogId = `sa_${crypto.randomUUID()}`;
  batch.set(doc(db, 'super_admin_audit_logs', saLogId), {
    id: saLogId,
    actorUid: superAdmin.id,
    actorName: superAdmin.name,
    action: 'DELETE_SALE_BILL',
    entityType: 'sale',
    entityId: saleId,
    details: `Deleted invoice ${invoiceNumber} in shop ${shopId}`,
    createdAtUtc: nowUtc,
  });
  await batch.commit().catch((err) => handleFirestoreError(err, OperationType.DELETE, `shops/${shopId}/sales/${saleId}`));
}

/**
 * Updates ONLY the currently logged-in user's own language & country preference
 * in `users/{uid}` and `shops/{shopId}/members/{uid}`, keeping every user's language
 * isolated from other employees, owners, and shop defaults.
 */
export async function updateUserLanguageAndCountryPreference(
  uid: string,
  shopId: string | undefined,
  patch: {
    preferredLanguage?: Language;
    countryIso?: string;
  }
): Promise<void> {
  if (!uid) return;
  const nowUtc = getUtcIsoNow();
  const payload: Record<string, unknown> = {
    lastActiveAtUtc: nowUtc,
  };
  if (patch.preferredLanguage) {
    const meta = getLanguageMeta(patch.preferredLanguage);
    payload.preferredLanguage = meta.code;
    payload.preferredLanguageName = meta.name;
  }
  if (patch.countryIso && !isExcludedCountryOrCode(patch.countryIso)) {
    const country = getCountryByIso(patch.countryIso);
    if (country) {
      payload.countryIso = country.iso2;
      payload.countryName = country.name;
      payload.countryCode = country.callingCode;
      payload.countryFlag = country.flag;
    }
  }

  await setDoc(doc(db, 'users', uid), payload, { merge: true }).catch(() => {});
  if (shopId && shopId !== 'PLATFORM_ADMIN') {
    await setDoc(doc(db, 'shops', shopId, 'members', uid), payload, { merge: true }).catch(() => {});
  }
}

export function defaultPlatformLanguageSettings(): PlatformLanguageSettings {
  return {
    id: 'languages',
    enabledLanguages: getAllWorldLanguages(true).map((l) => l.code),
    defaultLanguage: 'en',
    customLanguages: [],
    updatedAtUtc: getUtcIsoNow(),
  };
}

function applyPlatformLanguageCatalog(cfg: PlatformLanguageSettings): void {
  syncPlatformLanguageCatalog(
    cfg.enabledLanguages,
    (cfg.customLanguages || []).map((c) => ({
      code: c.code,
      name: c.name,
      nativeName: c.nativeName,
      dir: c.dir,
      countryAssociations: c.countryAssociations || [],
      samplePreview: c.translations?.welcomeBack || c.nativeName,
      isCustom: true,
      enabled: true,
    }))
  );
  for (const c of cfg.customLanguages || []) {
    if (c.translations) {
      registerCustomLanguageTranslations(c.code, c.translations);
    }
  }
}

export async function fetchPlatformLanguageSettings(): Promise<PlatformLanguageSettings> {
  const snap = await getDoc(doc(db, 'platform_settings', 'languages')).catch(() => null);
  const cfg = snap?.exists()
    ? (snap.data() as PlatformLanguageSettings)
    : defaultPlatformLanguageSettings();
  applyPlatformLanguageCatalog(cfg);
  return cfg;
}

export function subscribePlatformLanguageSettings(
  onData: (settings: PlatformLanguageSettings) => void
): Unsubscribe {
  return onSnapshot(
    doc(db, 'platform_settings', 'languages'),
    (snap) => {
      const cfg = snap.exists()
        ? (snap.data() as PlatformLanguageSettings)
        : defaultPlatformLanguageSettings();
      applyPlatformLanguageCatalog(cfg);
      onData(cfg);
    },
    () => {
      onData(defaultPlatformLanguageSettings());
    }
  );
}

export async function savePlatformLanguageSettings(
  superAdmin: User,
  input: {
    enabledLanguages: string[];
    defaultLanguage: Language;
    customLanguages: PlatformLanguageSettings['customLanguages'];
  }
): Promise<PlatformLanguageSettings> {
  if (superAdmin.role !== 'super_admin') {
    throw new Error('Forbidden: Super Admin access required.');
  }
  const nowUtc = getUtcIsoNow();
  const payload: PlatformLanguageSettings = {
    id: 'languages',
    enabledLanguages: Array.from(new Set(['en', ...(input.enabledLanguages || [])])),
    defaultLanguage: input.defaultLanguage || 'en',
    customLanguages: input.customLanguages || [],
    updatedAtUtc: nowUtc,
    updatedByUid: superAdmin.id,
    updatedByName: superAdmin.name,
  };
  await setDoc(doc(db, 'platform_settings', 'languages'), payload, { merge: true }).catch((err) =>
    handleFirestoreError(err, OperationType.WRITE, 'platform_settings/languages')
  );
  applyPlatformLanguageCatalog(payload);
  return payload;
}

// ── Primary Super Admin: Super Admin Management, Audit Logs & Secure Account Switching ──

export async function fetchSuperAdminsDirectory(actor: User): Promise<SuperAdminRecord[]> {
  if (!isPrimarySuperAdminUser(actor)) {
    throw new Error('Restricted: Only the Primary Super Admin can view and manage Super Admins.');
  }
  const snap = await withFirestoreRetry(
    () => getDocs(query(collection(db, 'super_admins'), limit(100))),
    2,
    400
  );
  return snap.docs
    .map((d) => {
      const data = d.data() as Partial<SuperAdminRecord>;
      return {
        uid: String(data.uid || d.id),
        email: String(data.email || ''),
        name: String(data.name || 'Super Admin'),
        role: 'super_admin' as const,
        adminTier: (data.adminTier === 'primary' || d.id === actor.id ? 'primary' : 'secondary') as
          | 'primary'
          | 'secondary',
        status: (data.status || 'active') as 'active' | 'suspended' | 'removed',
        adminPermissions: {
          ...DEFAULT_SECONDARY_SUPER_ADMIN_PERMISSIONS,
          ...(data.adminPermissions || {}),
        },
        promotedByUid: data.promotedByUid,
        promotedByName: data.promotedByName,
        promotedAtUtc: data.promotedAtUtc,
        suspendedAtUtc: data.suspendedAtUtc,
        suspendedReason: data.suspendedReason,
        createdAtUtc: String(data.createdAtUtc || ''),
        updatedAtUtc: data.updatedAtUtc,
      };
    })
    .sort((a, b) => (a.adminTier === 'primary' ? -1 : b.adminTier === 'primary' ? 1 : 0));
}

export async function promoteUserToSecondarySuperAdmin(
  actor: User,
  input: {
    targetUid: string;
    permissions: SecondarySuperAdminPermissions;
    note?: string;
  }
): Promise<SuperAdminRecord> {
  if (!isPrimarySuperAdminUser(actor)) {
    throw new Error('Restricted: Only the Primary Super Admin can promote Secondary Super Admins.');
  }
  if (!input.targetUid || input.targetUid === actor.id) {
    throw new Error('Invalid target user account.');
  }
  const userSnap = await getDoc(doc(db, 'users', input.targetUid));
  if (!userSnap.exists()) {
    throw new Error('Target user record was not found.');
  }
  const targetUser = userSnap.data() as PlatformUserRow;
  const targetEmail = (targetUser.contactEmail || targetUser.email || '').trim().toLowerCase();
  if (!targetEmail || targetEmail.endsWith('.local') || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(targetEmail)) {
    throw new Error('Only accounts with a real verified email address can be promoted to Secondary Super Admin.');
  }
  if (targetUser.status === 'suspended' || targetUser.status === 'removed') {
    throw new Error('Cannot promote a suspended or removed user account.');
  }

  const nowUtc = getUtcIsoNow();
  const perms: SecondarySuperAdminPermissions = {
    ...DEFAULT_SECONDARY_SUPER_ADMIN_PERMISSIONS,
    ...input.permissions,
  };
  const record: SuperAdminRecord = {
    uid: targetUser.uid,
    email: targetEmail,
    name: targetUser.name || targetEmail,
    role: 'super_admin',
    adminTier: 'secondary',
    status: 'active',
    adminPermissions: perms,
    promotedByUid: actor.id,
    promotedByName: actor.name,
    promotedAtUtc: nowUtc,
    createdAtUtc: targetUser.createdAtUtc || nowUtc,
    updatedAtUtc: nowUtc,
  };

  const batch = writeBatch(db);
  batch.set(doc(db, 'super_admins', targetUser.uid), record, { merge: true });
  batch.update(doc(db, 'users', targetUser.uid), {
    role: 'super_admin',
    accountType: 'SUPER_ADMIN',
    adminTier: 'secondary',
    adminPermissions: perms,
    status: 'active',
    lastActiveAtUtc: nowUtc,
  });
  const logId = `sa_${crypto.randomUUID()}`;
  batch.set(doc(db, 'super_admin_audit_logs', logId), {
    id: logId,
    actorUid: actor.id,
    actorName: actor.name,
    actorRole: 'primary_super_admin',
    action: 'PROMOTE_SECONDARY_SUPER_ADMIN',
    entityType: 'super_admin',
    entityId: targetUser.uid,
    details: `Promoted ${record.name} (${targetEmail}) to Secondary Super Admin. Note: ${input.note || 'Delegated admin permissions'}`,
    createdAtUtc: nowUtc,
  });
  await batch.commit().catch((err) =>
    handleFirestoreError(err, OperationType.WRITE, `super_admins/${targetUser.uid}`)
  );
  return record;
}

export async function updateSecondarySuperAdmin(
  actor: User,
  targetUid: string,
  updates: {
    status?: 'active' | 'suspended' | 'removed';
    adminPermissions?: SecondarySuperAdminPermissions;
    reason?: string;
  }
): Promise<void> {
  if (!isPrimarySuperAdminUser(actor)) {
    throw new Error('Restricted: Only the Primary Super Admin can modify or remove Secondary Super Admins.');
  }
  if (!targetUid || targetUid === actor.id) {
    throw new Error('Primary Super Admin account cannot be modified, suspended, or deleted.');
  }

  const saRef = doc(db, 'super_admins', targetUid);
  const saSnap = await getDoc(saRef);
  if (!saSnap.exists()) {
    throw new Error('Target Super Admin record not found.');
  }
  const existing = saSnap.data() as Partial<SuperAdminRecord>;
  if (existing.adminTier === 'primary') {
    throw new Error('Primary Super Admin account is permanently protected.');
  }

  const nowUtc = getUtcIsoNow();
  const nextStatus = updates.status || existing.status || 'active';
  const nextPerms = updates.adminPermissions
    ? { ...DEFAULT_SECONDARY_SUPER_ADMIN_PERMISSIONS, ...updates.adminPermissions }
    : existing.adminPermissions || DEFAULT_SECONDARY_SUPER_ADMIN_PERMISSIONS;

  const batch = writeBatch(db);
  batch.set(
    saRef,
    {
      status: nextStatus,
      adminPermissions: nextPerms,
      ...(nextStatus === 'suspended'
        ? { suspendedAtUtc: nowUtc, suspendedReason: updates.reason || 'Suspended by Primary Super Admin' }
        : {}),
      updatedAtUtc: nowUtc,
    },
    { merge: true }
  );

  if (nextStatus === 'removed') {
    batch.update(doc(db, 'users', targetUid), {
      role: 'owner',
      accountType: 'OWNER',
      adminTier: 'demoted',
      adminPermissions: null,
      status: 'inactive',
      removedAtUtc: nowUtc,
      removedByName: actor.name,
      removalReason: updates.reason || 'Demoted from Secondary Super Admin',
    });
  } else {
    batch.update(doc(db, 'users', targetUid), {
      status: nextStatus === 'suspended' ? 'suspended' : 'active',
      adminPermissions: nextPerms,
      lastActiveAtUtc: nowUtc,
    });
  }

  const logId = `sa_${crypto.randomUUID()}`;
  batch.set(doc(db, 'super_admin_audit_logs', logId), {
    id: logId,
    actorUid: actor.id,
    actorName: actor.name,
    actorRole: 'primary_super_admin',
    action:
      nextStatus === 'removed'
        ? 'DEMOTE_SECONDARY_SUPER_ADMIN'
        : nextStatus === 'suspended'
          ? 'SUSPEND_SECONDARY_SUPER_ADMIN'
          : 'UPDATE_SECONDARY_SUPER_ADMIN',
    entityType: 'super_admin',
    entityId: targetUid,
    details: `Secondary Super Admin ${existing.name || targetUid} (${existing.email || ''}) -> status=${nextStatus}. ${updates.reason || ''}`.trim(),
    createdAtUtc: nowUtc,
  });

  await batch.commit().catch((err) =>
    handleFirestoreError(err, OperationType.UPDATE, `super_admins/${targetUid}`)
  );
}

export async function createOrdinaryAccountByPrimaryAdmin(
  actor: User,
  input: {
    name: string;
    email: string;
    password: string;
    phone: string;
    role: 'owner' | 'employee';
    shopName?: string;
    shopId?: string;
  }
): Promise<{ uid: string; email: string; role: 'owner' | 'employee' }> {
  if (!isPrimarySuperAdminUser(actor)) {
    throw new Error('Restricted: Only Primary Super Admin can create managed accounts from this panel.');
  }
  const cleanEmail = input.email.trim().toLowerCase();
  const cleanName = input.name.trim();
  const phoneNorm = normalizeMobileNumber(input.phone || '');
  if (!cleanName || !cleanEmail || input.password.length < 6) {
    throw new Error('Name, valid email, and password (min 6 chars) are required.');
  }

  if (input.role === 'owner') {
    const created = await superAdminCreateShopAndOwner(actor, {
      shopName: input.shopName?.trim() || `${cleanName} Store`,
      phone: phoneNorm.display,
      ownerMode: 'new',
      ownerName: cleanName,
      ownerEmail: cleanEmail,
      ownerPassword: input.password,
    });
    return { uid: created.ownerUid, email: cleanEmail, role: 'owner' };
  }

  if (!input.shopId) {
    throw new Error('Target Shop is required for an employee account.');
  }
  const shopSnap = await getDoc(doc(db, 'shops', input.shopId));
  if (!shopSnap.exists()) throw new Error('Selected Shop not found.');
  const shopDoc = shopSnap.data() as ShopDocument;
  const emp = await createDirectEmployeeInShop(shopDoc, actor, {
    name: cleanName,
    email: cleanEmail,
    password: input.password,
    phone: phoneNorm.display,
  });
  return { uid: emp.id, email: cleanEmail, role: 'employee' };
}

export async function switchPrimaryAdminToOrdinaryAccount(
  actor: User,
  targetEmail: string,
  targetPassword: string
): Promise<FirebaseUser> {
  if (!isPrimarySuperAdminUser(actor)) {
    throw new Error('Restricted to Primary Super Admin.');
  }
  const cleanEmail = targetEmail.trim().toLowerCase();
  if (!cleanEmail || !targetPassword) {
    throw new Error('Target ordinary account email and password are required.');
  }

  const nowUtc = getUtcIsoNow();
  const logId = `sa_${crypto.randomUUID()}`;
  await setDoc(doc(db, 'super_admin_audit_logs', logId), {
    id: logId,
    actorUid: actor.id,
    actorName: actor.name,
    actorRole: 'primary_super_admin',
    action: 'SWITCH_TO_ORDINARY_ACCOUNT',
    entityType: 'session',
    entityId: cleanEmail,
    details: `Primary Super Admin initiated clean session switch to ordinary account ${cleanEmail}`,
    createdAtUtc: nowUtc,
  }).catch(() => {});

  // Complete clean sign-out so no Super Admin tokens/permissions carry over
  await signOut(auth);
  const cred = await signInWithEmailAndPassword(auth, cleanEmail, targetPassword);
  return cred.user;
}

export async function fetchSuperAdminAuditLogsList(
  actor: User,
  limitCount = 200
): Promise<SuperAdminAuditLogEntry[]> {
  if (!hasSuperAdminPermission(actor, 'canViewAuditLogs')) {
    throw new Error('Forbidden: Super Admin Audit Log permission required.');
  }
  const snap = await withFirestoreRetry(
    () =>
      getDocs(
        query(collection(db, 'super_admin_audit_logs'), orderBy('createdAtUtc', 'desc'), limit(limitCount))
      ),
    2,
    400
  );
  return snap.docs.map((d) => d.data() as SuperAdminAuditLogEntry);
}

export async function superAdminDeleteUserPermanently(
  actor: User,
  targetUser: PlatformUserRow,
  reason?: string
): Promise<void> {
  if (!isPrimarySuperAdminUser(actor)) {
    throw new Error('Restricted: Only Primary Super Admin can permanently close user profiles.');
  }
  if (targetUser.uid === actor.id || targetUser.role === 'super_admin') {
    throw new Error('Primary or active Super Admin profiles cannot be removed here.');
  }
  // Safe non-destructive removal preserving all invoices, bills, sales, salaries & attendance
  await superAdminUpdateUserProfile(actor, targetUser, {
    name: targetUser.name,
    role: targetUser.role === 'owner' ? 'owner' : 'employee',
    status: 'removed',
    shopId: targetUser.shopId,
    shopName: targetUser.shopName,
    shopCode: targetUser.shopCode,
    removalReason: reason || 'Account closed by Primary Super Admin (historical records preserved)',
  });
}
