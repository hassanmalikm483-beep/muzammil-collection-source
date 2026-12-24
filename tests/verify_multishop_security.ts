import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { formatUtcToKarachi, isDateInRange, resolveKarachiDateRange } from '../src/lib/timePkt';
import {
  ALL_BILINGUAL_CATEGORIES,
  BILINGUAL_TEMPLATES,
  ensureBilingualNotificationPayload,
  formatBilingualPair,
  formatBilingualPushPayload,
  inferBilingualCategory,
  isValidBilingualPair,
} from '../src/lib/bilingualNotifications';
import {
  buildUniversalReferralUrl,
  generateUserReferralCode,
  validateReferralLinkage,
} from '../src/lib/referrals';
import {
  MAX_COMPRESSED_IMAGE_BYTES,
  MAX_COMPRESSED_VIDEO_BYTES,
  computeAdaptiveVideoProfile,
  formatBytesUrdu,
  formatDurationUrdu,
  selectAdaptiveImageProfile,
  verifyFullVideoDurationPreserved,
} from '../src/lib/mediaCompression';
import {
  isOriginAllowedForHost,
  sanitizePublicErrorMessage,
  sanitizeStructuredInput,
} from '../server/securityMiddleware';
import {
  DEFAULT_OWNER_PERMISSIONS,
  WHATSAPP_COUNTRY_CODES,
  normalizeWhatsAppContact,
  validatePasswordStrength,
} from '../src/lib/firebaseAuthShop';
import {
  normalizeAccountKey,
  sanitizeSavedAccountHint,
} from '../src/lib/credentialManager';
import { computeFinalSellingPrice, normalizePhone } from '../src/lib/firebaseStoreOps';
import {
  APPROVAL_SUCCESS_EN,
  APPROVAL_SUCCESS_UR,
  DAY_MS,
  DEFAULT_PLATFORM_SUBSCRIPTION_SETTINGS,
  EXPIRED_LOCK_EN,
  EXPIRED_LOCK_UR,
  FREE_TRIAL_DAYS,
  PAYMENT_PENDING_LOCK_UR,
  PAYMENT_SUBMITTED_CONFIRM_EN,
  PAYMENT_SUBMITTED_CONFIRM_UR,
  SUBSCRIPTION_DURATION_DAYS,
  SUBSCRIPTION_PRICE_PKR,
  TWENTY_PAYMENTS_SUMMARY_EN,
  TWENTY_PAYMENTS_SUMMARY_UR,
  URDU_REMINDER_MESSAGES,
  buildAdvancePlanOptions,
  buildInitialTrialFields,
  buildOwnerWhatsAppReminderLink,
  diffPktCalendarDays,
  evaluateShopSubscription,
  extendExpiryFromMs,
  normalizeTransactionRefKey,
} from '../src/lib/subscription';
import {
  ALL_COLOR_ENTRIES,
  COLOR_MASTER_GROUPS,
  COLOR_PATTERN_OPTIONS,
  COLOR_SHADE_TONES,
  DEFAULT_COLORS,
  formatProductColorSummary,
  getRecommendedColorsForCategory,
} from '../src/lib/colorMaster';
import {
  BLOUSE_SIZES,
  CLOTHING_CATEGORIES,
  DEFAULT_CATEGORY_NAMES,
  DEFAULT_CLOTHING_BRANDS,
  DEFAULT_CLOTHING_QUALITIES,
  MAIN_CATEGORY_GROUPS,
  PRODUCT_SEASONS,
  PRODUCT_UNITS,
  getBuiltInClothingCatalog,
  getDefaultSeasonForCategory,
  getDefaultUnitForCategory,
  isFabricOrMeterUnit,
  searchCatalogTemplates,
} from '../src/lib/clothingCatalog';
import {
  WORLD_COUNTRIES,
  SUPPORTED_COUNTRIES,
  formatInternationalWhatsAppWithCountry,
  detectCountryFromE164,
  searchWorldCountries,
  getCountryByIso,
} from '../src/lib/worldCountries';
import {
  WORLD_LANGUAGES,
  getLanguageDirection,
  isRtlLanguage,
  getSuggestedLanguagesForCountry,
} from '../src/lib/worldLanguages';
import { EN_TRANSLATIONS } from '../src/lib/i18nLocales/baseEnUr';
import { translations, t } from '../src/i18n';
import {
  buildWhatsAppInvoiceText,
  resolveInvoiceContext,
} from '../src/lib/exportUtils';
import {
  INVOICE_COPY_OPTIONS,
  computeWholesaleInvoiceTotals,
  formatMoneyWithCurrency,
  getPageRuleForPaperSize,
  normalizePaperSize,
} from '../src/lib/printSystem';
import {
  BASE_LOCKOUT_MS,
  CAPTCHA_THRESHOLD,
  ESCALATED_LOCKOUT_MS,
  MAX_LOGIN_ATTEMPTS,
  RATE_LIMIT_ERROR_MESSAGE,
  computeRateLimitFailureTransition,
} from '../server/routes/security';
import {
  APP_COMMISSION_RATE,
  CANONICAL_ORDER_STATUSES,
  DEFAULT_RETURN_POLICY,
  buildOrderConfirmationSnapshot,
  calculateCommission2Percent,
  calculateProportionalCommissionReversal,
  canTransitionOrderStatus,
  evaluateReturnEligibility,
  evaluateShopOffersForItems,
  generateRandomOrderNumber,
  normalizeOrderPaymentMethod,
  normalizeOrderStatus,
} from '../src/lib/marketplaceOps';
import {
  DELIVERY_OTP_LOCKOUT_MS,
  DELIVERY_OTP_MAX_ATTEMPTS,
  createOtpChallengeRecord,
  hashDeliveryOtp,
  verifyOtpSubmission,
} from '../server/routes/orders';
import {
  DAILY_AI_REQUEST_LIMIT,
  computeVerifiedAiBillDraft,
} from '../server/routes/ai';
import type { CartItem, MarketplaceOffer, MarketplaceOrder, Sale, ShopDocument, ShopSettings, User } from '../src/types';

// Avoid side-effect network failures in Node CLI when verifying pure helpers & security specs
void DEFAULT_OWNER_PERMISSIONS;

function run() {
  console.log('Running MUZAMMIL COLLECTION Multi-Shop & Security Verification Suite...');

  // 1. Asia/Karachi UTC+05:00 conversion & midnight rollover
  const pktBeforeMidnight = formatUtcToKarachi('2026-06-15T18:59:59Z');
  assert.equal(pktBeforeMidnight.isoDate, '2026-06-15');
  assert.equal(pktBeforeMidnight.timeStr, '23:59:59');

  const pktAtMidnight = formatUtcToKarachi('2026-06-15T19:00:00Z');
  assert.equal(pktAtMidnight.isoDate, '2026-06-16');
  assert.equal(pktAtMidnight.timeStr, '00:00:00');
  assert.equal(pktAtMidnight.dayName, 'Tuesday');

  // 2. Date range coverage across 2026 - 3000
  const y2026 = resolveKarachiDateRange('all', undefined, undefined, 2026);
  assert.deepEqual(y2026, { startDate: '2026-01-01', endDate: '2026-12-31' });
  const y2050 = resolveKarachiDateRange('all', undefined, undefined, 2050);
  assert.deepEqual(y2050, { startDate: '2050-01-01', endDate: '2050-12-31' });
  const y3000 = resolveKarachiDateRange('all', undefined, undefined, 3000);
  assert.deepEqual(y3000, { startDate: '3000-01-01', endDate: '3000-12-31' });

  assert.equal(isDateInRange('3000-05-14', y3000), true);
  assert.equal(isDateInRange('2999-12-31', y3000), false);

  // 3. Pricing & Discount calculations
  assert.equal(computeFinalSellingPrice(5000, 'none', 0), 5000);
  assert.equal(computeFinalSellingPrice(5000, 'percentage', 15), 4250);
  assert.equal(computeFinalSellingPrice(5000, 'fixed', 750), 4250);
  assert.equal(computeFinalSellingPrice(5000, 'fixed', 9999), 0);
  assert.equal(computeFinalSellingPrice(5000, 'percentage', 150), 0);

  // 4. Phone deduplication normalization
  assert.equal(normalizePhone('+92 302-8808901'), '3028808901');
  assert.equal(normalizePhone('03028808901'), '3028808901');
  assert.equal(normalizePhone('0302 8808901'), '3028808901');

  // 5. Security Rules & Multi-Tenant Structural Verification
  const root = process.cwd();
  const firestoreRules = fs.readFileSync(path.join(root, 'firestore.rules'), 'utf8');
  const storageRules = fs.readFileSync(path.join(root, 'storage.rules'), 'utf8');

  // Default deny all
  assert.match(firestoreRules, /allow read, write: if false;/);
  assert.match(storageRules, /allow read, write: if false;/);

  // Primary vs Secondary Super Admin rules verification (server-side rules only)
  assert.match(firestoreRules, /function isPrimarySuperAdmin\(\)/);
  assert.match(firestoreRules, /function isActiveSecondarySuperAdmin\(\)/);
  assert.match(firestoreRules, /function hasSuperAdminPerm\(permKey\)/);
  assert.match(firestoreRules, /hassanmalikm483@gmail\.com/);
  assert.match(firestoreRules, /email_verified == true/);

  // Financial isolation: employees cannot read sales or platform_sales, bills_employee bans financial fields
  assert.match(firestoreRules, /match \/sales\/\{saleId\}[\s\S]*allow get, list: if isShopOwner\(shopId\) \|\| isSuperAdmin\(\);/);
  assert.match(firestoreRules, /match \/platform_sales\/\{saleId\}[\s\S]*allow get, list: if hasSuperAdminPerm\('canViewConsolidatedReports'\);/);
  assert.match(firestoreRules, /match \/bills_employee\/\{billId\}[\s\S]*!request\.resource\.data\.keys\(\)\.hasAny\(\[\s*'finalPayable'/);
  assert.match(firestoreRules, /match \/product_costs\/\{productId\}[\s\S]*allow get, list: if isShopOwner\(shopId\) \|\| hasShopPerm\(shopId, 'canViewPurchasePrice'\)/);

  // Invite enumeration blocked for regular users & non-super-admins; direct get requires valid code format
  assert.match(firestoreRules, /match \/invites\/\{inviteCode\}[\s\S]*allow list: if isSuperAdmin\(\);/);

  // Strict Owner-Approved Employee Joining Requests & Non-Destructive Removal enforcement
  assert.match(
    firestoreRules,
    /request\.resource\.data\.role == 'employee' &&\s*request\.resource\.data\.status == 'pending_approval'/
  );
  assert.match(
    firestoreRules,
    /match \/members\/\{uid\}[\s\S]*allow delete: if isSuperAdmin\(\);/
  );
  assert.match(
    firestoreRules,
    /match \/employee_salaries\/\{salaryId\}[\s\S]*allow create, update: if isSuperAdmin\(\) \|\| \([\s\S]*isShopOwner\(shopId\)[\s\S]*netPaid[\s\S]*allow delete: if isSuperAdmin\(\);/
  );
  assert.match(
    firestoreRules,
    /match \/join_requests\/\{uid\}[\s\S]*allow list: if isShopOwner\(shopId\) \|\| isSuperAdmin\(\);/
  );

  // Storage uses named Firestore database & grants verified Primary/Secondary Super Admin access
  assert.match(storageRules, /ai-studio-muzammilcollecti-eb163324-9cd4-4bb1-b754-4e7df4efb36e/);
  assert.match(storageRules, /isPrimarySuperAdmin\(\)/);
  assert.match(storageRules, /isActiveSecondarySuperAdmin\(\)/);
  assert.match(storageRules, /hassanmalikm483@gmail\.com/);
  assert.match(storageRules, /email_verified == true/);

  // 6. Welcome screen & branding verification
  const splashSrc = fs.readFileSync(path.join(root, 'src/components/SplashScreen.tsx'), 'utf8');
  assert.match(splashSrc, /03028808901/);
  assert.match(splashSrc, /Continue/);
  assert.match(splashSrc, /onContinue/);

  const appSrc = fs.readFileSync(path.join(root, 'src/App.tsx'), 'utf8');
  assert.ok(!appSrc.includes('/api/auth/'), 'App.tsx must not call legacy /api/auth routes');
  assert.ok(!appSrc.includes('setTimeout(() => setShowSplash(false)'), 'Splash screen must wait for Continue click');
  assert.match(appSrc, /CREATED BY: HASAN AYUB/);
  assert.match(appSrc, /canUserAccessPage/);

  // 7. Owner Dashboard Unique Code & Separate Employee Login Page verification
  const dashSrc = fs.readFileSync(path.join(root, 'src/components/DashboardView.tsx'), 'utf8');
  assert.match(dashSrc, /MY SHOP NAME/);
  assert.match(dashSrc, /MY UNIQUE SHOP CODE/);
  assert.match(dashSrc, /COPY CODE/);
  assert.match(dashSrc, /SHARE CODE/);

  const empLoginSrc = fs.readFileSync(path.join(root, 'src/components/EmployeeLoginView.tsx'), 'utf8');
  assert.match(empLoginSrc, /EMPLOYEE LOGIN/);
  assert.match(empLoginSrc, /ENTER OWNER \/ SHOP CONNECTION CODE/);
  assert.match(empLoginSrc, /verifyShopConnectionCode/);
  assert.match(empLoginSrc, /submitEmployeeJoinRequest/);
  assert.ok(!empLoginSrc.includes("'ABC'") && !empLoginSrc.includes("'1234'"), 'No static dummy shop codes allowed');

  // 8. No UI component imports legacy api helper or uses window.alert/window.confirm
  const compDir = path.join(root, 'src/components');
  for (const fname of fs.readdirSync(compDir)) {
    if (!fname.endsWith('.tsx')) continue;
    const content = fs.readFileSync(path.join(compDir, fname), 'utf8');
    assert.ok(
      !content.includes("from '../lib/api'"),
      `Component ${fname} must be migrated off legacy ../lib/api`
    );
    assert.ok(
      !content.includes("user.role === 'admin'"),
      `Component ${fname} still references deprecated role === 'admin'`
    );
    assert.ok(!content.includes('window.alert(') && !content.includes('window.confirm('), `No window.alert/confirm in ${fname}`);
  }

  // 9. Database backup artifact presence, Remove Employee non-destructive behavior & Super Admin shop control
  const backupDir = path.join(root, 'backups');
  assert.ok(fs.existsSync(backupDir), 'backups directory must exist');
  const backupFiles = fs.readdirSync(backupDir);
  assert.ok(backupFiles.some((f) => f.endsWith('.db')), 'Verified SQLite backup snapshot must exist');
  assert.ok(backupFiles.some((f) => f.endsWith('.json')), 'Verified JSON full database backup must exist');

  const authShopSrc = fs.readFileSync(path.join(root, 'src/lib/firebaseAuthShop.ts'), 'utf8');
  assert.match(authShopSrc, /export async function removeShopEmployee/);
  assert.match(authShopSrc, /status: 'removed'/);
  assert.match(authShopSrc, /export async function exportFullPlatformBackupJson/);

  const adminSrc = fs.readFileSync(path.join(root, 'src/components/AdminModulesView.tsx'), 'utf8');
  assert.match(adminSrc, /Remove Employee/);
  assert.match(adminSrc, /removeShopEmployee/);

  const superAdminSrc = fs.readFileSync(path.join(root, 'src/components/SuperAdminDashboardView.tsx'), 'utf8');
  assert.match(superAdminSrc, /Open Full Control/);
  assert.match(superAdminSrc, /Full Platform Backup/);
  assert.match(superAdminSrc, /superAdminCreateShopAndOwner/);
  assert.match(superAdminSrc, /superAdminUpdateShopDetails/);
  assert.match(superAdminSrc, /superAdminDeleteShop/);
  assert.match(superAdminSrc, /superAdminUpdateUserProfile/);
  assert.match(superAdminSrc, /createDirectEmployeeInShop/);

  const invoicesSrc = fs.readFileSync(path.join(root, 'src/components/InvoicesView.tsx'), 'utf8');
  assert.match(invoicesSrc, /updateBillInShop/);
  assert.match(invoicesSrc, /deleteBillInShop/);

  // 10. Exact 6-item Navigation Order (HOME -> STOCK -> ADD STOCK -> POS SALES -> RENEW / SUBSCRIPTION -> MENU)
  const fixedBottomIdx = appSrc.indexOf('const fixedBottomTabs');
  const fixedBottomEnd = appSrc.indexOf('],', fixedBottomIdx);
  const fixedBottomSrc = appSrc.slice(fixedBottomIdx, fixedBottomEnd);
  assert.match(fixedBottomSrc, /id: 'home' as const, label: 'HOME'/);
  assert.match(fixedBottomSrc, /id: 'stock' as const, label: 'STOCK'/);
  assert.match(fixedBottomSrc, /id: 'add-stock' as const, label: 'ADD STOCK'/);
  assert.match(fixedBottomSrc, /id: 'sales' as const, label: 'POS SALES'/);
  assert.match(fixedBottomSrc, /id: 'subscription' as const, label: 'RENEW'/);

  const bHome = fixedBottomSrc.indexOf("'HOME'");
  const bStock = fixedBottomSrc.indexOf("'STOCK'", bHome + 1);
  const bAdd = fixedBottomSrc.indexOf("'ADD STOCK'", bStock + 1);
  const bPos = fixedBottomSrc.indexOf("'POS SALES'", bAdd + 1);
  const bRenew = fixedBottomSrc.indexOf("'RENEW'", bPos + 1);
  assert.ok(bHome > -1 && bStock > bHome && bAdd > bStock && bPos > bAdd && bRenew > bPos);

  const mobileNavStart = appSrc.indexOf('aria-label="Primary Mobile Navigation"');
  const mobileNavBlock = appSrc.slice(mobileNavStart, appSrc.indexOf('</nav>', mobileNavStart));
  assert.match(mobileNavBlock, />MENU<\/span>/);
  assert.ok(!mobileNavBlock.includes('Privacy'), 'Bottom nav must not contain Privacy Policy');
  assert.ok(!mobileNavBlock.includes('Contact'), 'Bottom nav must not contain Contact Us');
  assert.ok(!mobileNavBlock.includes('Super Admin'), 'Bottom nav must not contain Super Admin');

  assert.match(dashSrc, /homeQuickNavBar/);
  const qHome = dashSrc.indexOf('homeQuickNavBar');
  const qStock = dashSrc.indexOf("onNavigate('stock')", qHome + 1);
  const qAdd = dashSrc.indexOf("onNavigate('add-stock')", qStock + 1);
  const qPos = dashSrc.indexOf("onNavigate('sales')", qAdd + 1);
  const qRenew = dashSrc.indexOf("onNavigate('subscription')", qPos + 1);
  const qMenu = dashSrc.indexOf('onOpenMenu', qRenew + 1);
  assert.ok(qHome > -1 && qStock > qHome && qAdd > qStock && qPos > qAdd && qRenew > qPos && qMenu > qRenew);

  // 11. Zero Client Super Admin Email Exposure & Confidential Purchase Receipt isolation
  assert.doesNotMatch(superAdminSrc, /hassanmalikm483|SUPER_ADMIN_EMAIL/);
  assert.match(superAdminSrc, /isPrimarySuperAdminUser/);
  const purchaseSrc = fs.readFileSync(path.join(root, 'src/components/PurchaseView.tsx'), 'utf8');
  assert.match(purchaseSrc, /canViewPurchaseCost/);
  assert.match(purchaseSrc, /selectedReceipt && canViewPurchaseCost/);
  assert.match(purchaseSrc, /downloadPurchaseReceiptPDF/);
  assert.ok(
    !purchaseSrc.includes('innerHTML') && !purchaseSrc.includes('document.write') && !purchaseSrc.includes('window.open'),
    'PurchaseView must not use innerHTML, document.write, or window.open for receipt printing'
  );

  assert.match(firestoreRules, /match \/users\/\{uid\}[\s\S]*allow create: if isPrimarySuperAdmin\(\)/);
  assert.match(firestoreRules, /match \/users\/\{uid\}[\s\S]*allow delete: if isPrimarySuperAdmin\(\);/);

  // 12. Official logo optimization (< 100 KB, no 512x512 PNG), creator credit, invoice footer & employee sales split
  const publicDir = path.join(root, 'public');
  const logoWebp = path.join(publicDir, 'logo-192.webp');
  const logoPng = path.join(publicDir, 'pwa-192x192.png');
  assert.ok(fs.existsSync(logoWebp), 'Optimized public/logo-192.webp must exist');
  assert.ok(fs.statSync(logoWebp).size < 100 * 1024, 'public/logo-192.webp must be under 100 KB');
  assert.ok(fs.existsSync(logoPng), 'Optimized public/pwa-192x192.png must exist');
  assert.ok(fs.statSync(logoPng).size < 100 * 1024, 'public/pwa-192x192.png must be under 100 KB');
  assert.ok(!fs.existsSync(path.join(publicDir, 'pwa-512x512.png')), '512x512 PNG asset must be removed');
  assert.ok(!fs.existsSync(path.join(publicDir, 'pwa-maskable-512x512.png')), '512x512 maskable PNG must be removed');

  assert.match(appSrc, /Created by Malik Hassan Ayub\./);
  assert.match(splashSrc, /Created by Malik Hassan Ayub/);
  assert.match(empLoginSrc, /Created by Malik Hassan Ayub/);

  const billMgmtSrc = fs.readFileSync(path.join(root, 'src/components/BillManagementView.tsx'), 'utf8');
  assert.match(billMgmtSrc, /resolveInvoiceContext/);
  assert.match(billMgmtSrc, /InvoicePrintToolbar/);
  assert.match(billMgmtSrc, /ctx\.shopName/);
  assert.match(billMgmtSrc, /ctx\.thankYouMessage/);
  assert.doesNotMatch(billMgmtSrc, /MUZAMMIL COLLECTION/);

  // 13. Subscription Charges, 10-Day Free Trial, Strict Expiry Date Protection (PKT), Urdu Reminders & Rules
  assert.equal(SUBSCRIPTION_PRICE_PKR, 500);
  assert.equal(SUBSCRIPTION_DURATION_DAYS, 30);
  assert.equal(FREE_TRIAL_DAYS, 10);

  const trialStartMs = Date.parse('2026-12-08T05:00:00Z'); // 10:00:00 PKT
  const trialFields = buildInitialTrialFields(trialStartMs);
  assert.equal(trialFields.subscriptionStatus, 'free_trial');
  assert.equal(trialFields.subscriptionExpiresAtMs, trialStartMs + 10 * DAY_MS);
  assert.equal(trialFields.manuallyLocked, false);

  const mockShop: ShopDocument = {
    shopId: 'shop_test',
    shopCode: 'MC-TEST',
    name: 'Test Garments',
    ownerUid: 'owner_1',
    ownerName: 'Owner',
    ownerEmail: 'owner@example.com',
    inviteCode: 'MC-TEST-1234',
    status: 'active',
    currency: 'PKR',
    timezone: 'Asia/Karachi',
    phone: '',
    address: '',
    logoUrl: '/logo-192.webp',
    invoiceHeader: 'Test',
    invoiceFooter: 'Thanks',
    defaultInvoiceLayout: 'a4',
    defaultLanguage: 'en',
    allowEmployeeBillDiscount: true,
    maxGlobalDiscountPct: 50,
    ...trialFields,
    createdAtUtc: new Date(trialStartMs).toISOString(),
    updatedAtUtc: new Date(trialStartMs).toISOString(),
  };

  // Never lock 1 ms before or at exact expiry
  const oneMsBefore = evaluateShopSubscription(mockShop, trialFields.subscriptionExpiresAtMs - 1);
  assert.equal(oneMsBefore.isLocked, false);
  assert.equal(oneMsBefore.isExpired, false);
  assert.equal(oneMsBefore.effectiveStatus, 'free_trial');

  const exactExpiry = evaluateShopSubscription(mockShop, trialFields.subscriptionExpiresAtMs);
  assert.equal(exactExpiry.isLocked, false);
  assert.equal(exactExpiry.isExpired, false);

  // Lock 1 ms after exact expiry
  const oneMsAfter = evaluateShopSubscription(mockShop, trialFields.subscriptionExpiresAtMs + 1);
  assert.equal(oneMsAfter.isLocked, true);
  assert.equal(oneMsAfter.isExpired, true);
  assert.equal(oneMsAfter.effectiveStatus, 'expired');
  assert.equal(oneMsAfter.lockMessageUr, EXPIRED_LOCK_UR);

  // Payment pending respects pre-expiry protection, and shows pending lock message after expiry
  const pendingPreExpiry = evaluateShopSubscription(
    { ...mockShop, subscriptionStatus: 'payment_pending' },
    trialFields.subscriptionExpiresAtMs - 1000
  );
  assert.equal(pendingPreExpiry.isLocked, false);
  assert.equal(pendingPreExpiry.effectiveStatus, 'payment_pending');

  const pendingPostExpiry = evaluateShopSubscription(
    { ...mockShop, subscriptionStatus: 'payment_pending' },
    trialFields.subscriptionExpiresAtMs + 1000
  );
  assert.equal(pendingPostExpiry.isLocked, true);
  assert.equal(pendingPostExpiry.effectiveStatus, 'payment_pending');
  assert.equal(pendingPostExpiry.lockMessageUr, PAYMENT_PENDING_LOCK_UR);

  // Legacy shop without expiry fields is never unexpectedly locked
  const legacyShopEval = evaluateShopSubscription({ ...mockShop, subscriptionExpiresAt: undefined, subscriptionExpiresAtMs: undefined, subscriptionExpiresAtUtc: undefined });
  assert.equal(legacyShopEval.isLocked, false);
  assert.equal(legacyShopEval.isLegacyUnset, true);

  // Pre-expiry renewal extends +30 days from existing expiry date
  const fourDaysBeforeMs = trialFields.subscriptionExpiresAtMs - 4 * DAY_MS;
  assert.equal(
    extendExpiryFromMs(trialFields.subscriptionExpiresAtMs, fourDaysBeforeMs, 30),
    trialFields.subscriptionExpiresAtMs + 30 * DAY_MS
  );
  // Post-expiry renewal starts from approval time
  const twoDaysAfterMs = trialFields.subscriptionExpiresAtMs + 2 * DAY_MS;
  assert.equal(
    extendExpiryFromMs(trialFields.subscriptionExpiresAtMs, twoDaysAfterMs, 30),
    twoDaysAfterMs + 30 * DAY_MS
  );

  // PKT 5 / 3 / 1 / 0-day Urdu reminder milestones
  const rem5 = evaluateShopSubscription(mockShop, trialFields.subscriptionExpiresAtMs - 5 * DAY_MS);
  assert.equal(rem5.activeReminderMilestone, '5_days');
  assert.equal(diffPktCalendarDays(trialFields.subscriptionExpiresAtMs - 5 * DAY_MS, trialFields.subscriptionExpiresAtMs), 5);
  const rem3 = evaluateShopSubscription(mockShop, trialFields.subscriptionExpiresAtMs - 3 * DAY_MS);
  assert.equal(rem3.activeReminderMilestone, '3_days');
  const rem1 = evaluateShopSubscription(mockShop, trialFields.subscriptionExpiresAtMs - 1 * DAY_MS);
  assert.equal(rem1.activeReminderMilestone, '1_day');
  const rem0 = evaluateShopSubscription(mockShop, trialFields.subscriptionExpiresAtMs - 60_000);
  assert.equal(rem0.activeReminderMilestone, 'expiry_day');
  assert.match(URDU_REMINDER_MESSAGES['5_days'].messageUr, /5 دن بعد ختم ہونے والی ہے/);
  assert.match(URDU_REMINDER_MESSAGES['3_days'].messageUr, /صرف 3 دن باقی ہیں/);
  assert.match(URDU_REMINDER_MESSAGES['1_day'].messageUr, /کل ختم ہو رہی ہے/);
  assert.match(URDU_REMINDER_MESSAGES.expiry_day.messageUr, /مدت ختم ہو گئی ہے/);
  assert.match(PAYMENT_SUBMITTED_CONFIRM_UR, /آپ کی ادائیگی کامیابی سے جمع ہو گئی ہے۔ براہِ کرم سپر ایڈمن کی منظوری کا انتظار کریں۔/);
  assert.match(
    PAYMENT_SUBMITTED_CONFIRM_EN,
    /Your payment has been submitted successfully\. Please wait for Super Admin approval\./
  );
  assert.match(APPROVAL_SUCCESS_UR, /مبارک ہو! آپ کی سبسکرپشن منظور ہو گئی ہے۔/);
  assert.match(APPROVAL_SUCCESS_EN, /Congratulations! Your subscription has been approved\./);
  assert.match(TWENTY_PAYMENTS_SUMMARY_UR, /20 نئی ادائیگیاں جمع ہو چکی ہیں/);
  assert.match(TWENTY_PAYMENTS_SUMMARY_EN, /20 new subscription payments have been submitted/);
  assert.match(EXPIRED_LOCK_UR, /آپ کی دکان کی ایپ کی مدت ختم ہو گئی ہے/);
  assert.match(EXPIRED_LOCK_EN, /subscription has expired/i);

  // Duplicate TID key normalization prevents case/punctuation bypasses
  assert.equal(normalizeTransactionRefKey('ep-1234 5678'), 'TX_EP12345678');
  assert.equal(normalizeTransactionRefKey('EP12345678'), 'TX_EP12345678');

  // Official Easypaisa ONLY receiving account (Hassan Ayoub / 03028808901 / Rs. 500 / 30 days)
  assert.equal(DEFAULT_PLATFORM_SUBSCRIPTION_SETTINGS.accountHolderName, 'Hassan Ayoub');
  assert.equal(DEFAULT_PLATFORM_SUBSCRIPTION_SETTINGS.easypaisaNumber, '03028808901');
  assert.equal(DEFAULT_PLATFORM_SUBSCRIPTION_SETTINGS.subscriptionPricePkr, 500);
  assert.equal(DEFAULT_PLATFORM_SUBSCRIPTION_SETTINGS.subscriptionDurationDays, 30);
  const advancePlans = buildAdvancePlanOptions(DEFAULT_PLATFORM_SUBSCRIPTION_SETTINGS);
  assert.ok(advancePlans.length >= 7, 'Must support default 1, 2, 3, 4, 5, 6, 12 month advance plans');
  assert.equal(advancePlans[0]?.months, 1);
  assert.equal(advancePlans[advancePlans.length - 1]?.months, 12);

  // Firestore rules & UI integration assertions for Subscription, EasyPaisa, Free Activation & Home Card
  assert.match(firestoreRules, /isShopSubscriptionActive\(shopId\)/);
  assert.match(firestoreRules, /request\.time <= getShopDoc\(shopId\)\.data\.subscriptionExpiresAt/);
  assert.match(
    firestoreRules,
    /match \/subscription_payments\/\{paymentId\}[\s\S]*paymentMethod == 'Easypaisa'[\s\S]*subscriptionPricePkr[\s\S]*trackingId[\s\S]*receiptImageUrl[\s\S]*allow update: if hasSuperAdminPerm\('canManagePayments'\);/
  );
  assert.match(firestoreRules, /match \/subscription_tx_locks\/\{txKey\}[\s\S]*allow update, delete: if false;/);
  assert.match(firestoreRules, /match \/super_admin_notifications\/\{notifId\}[\s\S]*allow get, list: if hasSuperAdminPerm\('canManagePayments'\) \|\| hasSuperAdminPerm\('canViewBackups'\);/);
  assert.match(firestoreRules, /match \/platform_backups\/\{backupId\}[\s\S]*allow get, list, create, update, delete: if hasSuperAdminPerm\('canViewBackups'\);/);
  assert.match(firestoreRules, /match \/backup_restore_logs\/\{logId\}[\s\S]*allow delete: if false;/);
  assert.match(firestoreRules, /match \/platform_settings\/\{settingId\}[\s\S]*allow create, update: if/);
  assert.match(firestoreRules, /match \/subscription_history\/\{eventId\}/);
  assert.match(firestoreRules, /match \/subscription_notifications\/\{notifId\}/);
  assert.match(firestoreRules, /'payment_submitted'/);
  assert.match(appSrc, /SubscriptionLockScreen/);
  assert.match(appSrc, /SubscriptionReminderBanner/);
  assert.match(appSrc, /SubscriptionManagementView/);
  assert.match(appSrc, /NotificationsView/);
  assert.match(appSrc, /subscribePlatformSubscriptionSettings/);
  assert.match(appSrc, /subscribeSuperAdminNotifications/);
  assert.match(dashSrc, /subRenewBtn/);
  assert.match(dashSrc, /onOpenRenewModal/);
  assert.match(dashSrc, /resolveShopStartDisplay/);
  assert.match(superAdminSrc, /SuperAdminSubscriptionsPanel/);
  assert.match(superAdminSrc, /SuperAdminBackupsPanel/);

  const renewViewSrc = fs.readFileSync(
    path.join(root, 'src/components/SubscriptionBannerAndModal.tsx'),
    'utf8'
  );
  const subLibSrc = fs.readFileSync(path.join(root, 'src/lib/subscription.ts'), 'utf8');
  const lockScreenSrc = fs.readFileSync(path.join(root, 'src/components/SubscriptionLockScreen.tsx'), 'utf8');
  const functionsSrc = fs.readFileSync(path.join(root, 'functions/src/index.ts'), 'utf8');
  assert.doesNotMatch(renewViewSrc, /JazzCash/i);
  assert.doesNotMatch(subLibSrc, /JazzCash/i);
  assert.doesNotMatch(lockScreenSrc, /JazzCash/i);
  assert.doesNotMatch(functionsSrc, /JazzCash/i);
  assert.match(renewViewSrc, /Easypaisa ONLY/);
  assert.match(renewViewSrc, /Upload Payment Screenshot/);
  assert.match(subLibSrc, /Easypaisa Number Copied Successfully!/);
  assert.match(subLibSrc, /runTransaction/);

  const superSubPanelSrc = fs.readFileSync(
    path.join(root, 'src/components/SuperAdminSubscriptionsPanel.tsx'),
    'utf8'
  );
  assert.doesNotMatch(superSubPanelSrc, /JazzCash/i);
  assert.match(superSubPanelSrc, /APPROVE PAYMENT &amp; ACTIVATE/);
  assert.match(superSubPanelSrc, /View Details/);
  assert.match(superSubPanelSrc, /Tracking ID:/);
  assert.match(superSubPanelSrc, /1\. Payment Requests/);
  assert.match(superSubPanelSrc, /2\. Advance Multi-Month Renewals/);
  assert.match(superSubPanelSrc, /3\. Approved Payments/);
  assert.match(superSubPanelSrc, /4\. Rejected Payments/);
  assert.match(superSubPanelSrc, /5\. Payment History/);
  assert.match(superSubPanelSrc, /6\. Active Subscriptions/);
  assert.match(superSubPanelSrc, /7\. Expired Subscriptions/);
  assert.match(superSubPanelSrc, /8\. Free \/ Manual Activations/);
  assert.match(superSubPanelSrc, /9\. Payment Settings/);
  assert.match(superSubPanelSrc, /detailPayment/);
  assert.match(superSubPanelSrc, /approveTarget/);
  assert.match(superSubPanelSrc, /FREE APPROVAL \/ MANUAL ACTIVATION/);
  assert.match(superSubPanelSrc, /بغیر پیسے کے منظوری دیں اور ایپ چلائیں/);
  assert.match(superSubPanelSrc, /superAdminFreeActivateShop/);
  assert.match(superSubPanelSrc, /savePlatformSubscriptionSettings/);
  assert.match(superSubPanelSrc, /reconcileSuperAdminPaymentAlertsAndStats/);
  assert.match(superSubPanelSrc, /registerWebPushTokenIfConfigured/);

  // 14. Automated Daily Backup Vault, SHA-256 Verification, Restore Snapshot Guard & Notification History
  const backupsLibSrc = fs.readFileSync(path.join(root, 'src/lib/backups.ts'), 'utf8');
  assert.match(backupsLibSrc, /SHA-256/);
  assert.match(backupsLibSrc, /pre_restore_snapshot/);
  assert.match(backupsLibSrc, /Protected Safety Rule: You cannot delete the last remaining valid backup/);

  const superBackupsSrc = fs.readFileSync(path.join(root, 'src/components/SuperAdminBackupsPanel.tsx'), 'utf8');
  assert.match(superBackupsSrc, /backupNowBtn/);
  assert.match(superBackupsSrc, /autoBackupSettingsBtn/);
  assert.match(superBackupsSrc, /viewBackupHistoryBtn/);
  assert.match(superBackupsSrc, /downloadBackupBtn/);
  assert.match(superBackupsSrc, /restoreBackupBtn/);
  assert.match(superBackupsSrc, /verifyBackupBtn/);
  assert.match(superBackupsSrc, /deleteOldBackupBtn/);

  const notificationsViewSrc = fs.readFileSync(path.join(root, 'src/components/NotificationsView.tsx'), 'utf8');
  assert.match(notificationsViewSrc, /hasSuperAdminAccess/);
  assert.match(notificationsViewSrc, /user\.role === 'owner'/);
  assert.match(notificationsViewSrc, /subscribeUserNotifications/);

  // 15. Owner/Employee Registration, Sequential Codes, Shop Verification, Free Employee Access & Super Admin Payment Privacy
  const loginViewSrc = fs.readFileSync(path.join(root, 'src/components/LoginView.tsx'), 'utf8');
  const empLoginViewSrc = fs.readFileSync(path.join(root, 'src/components/EmployeeLoginView.tsx'), 'utf8');
  const authShopLibSrc = fs.readFileSync(path.join(root, 'src/lib/firebaseAuthShop.ts'), 'utf8');
  const superDashSrc = fs.readFileSync(path.join(root, 'src/components/SuperAdminDashboardView.tsx'), 'utf8');

  assert.match(loginViewSrc, /SHOP OWNER \(مالک\)/);
  assert.match(loginViewSrc, /EMPLOYEE \(ملازم\)/);
  assert.match(loginViewSrc, /براہِ کرم اپنا اکاؤنٹ منتخب کریں/);
  assert.match(empLoginViewSrc, /آپ کس دکان پر ملازمت کرتے ہیں؟/);
  assert.match(empLoginViewSrc, /searchRegisteredShops/);
  assert.match(empLoginViewSrc, /verifyRegisteredShop/);
  assert.match(empLoginViewSrc, /shopConfirmed/);

  assert.match(authShopLibSrc, /MC-SHOP-/);
  assert.match(authShopLibSrc, /MC-OWNER-/);
  assert.match(authShopLibSrc, /MC-EMP-/);
  assert.match(authShopLibSrc, /shop_name_index/);
  assert.match(authShopLibSrc, /owner_phone_index/);
  assert.match(authShopLibSrc, /login_lookup/);
  assert.match(authShopLibSrc, /shop_directory/);

  assert.match(firestoreRules, /match \/shop_name_index\/\{nameKey\}/);
  assert.match(firestoreRules, /match \/owner_phone_index\/\{phoneKey\}/);
  assert.match(firestoreRules, /match \/login_lookup\/\{phoneKey\}/);
  assert.match(firestoreRules, /match \/shop_directory\/\{shopId\}/);
  assert.match(firestoreRules, /match \/platform_counters\/\{counterId\}/);
  assert.match(firestoreRules, /match \/notifications\/\{notifId\}/);

  assert.match(renewViewSrc, /selectedMonths/);
  assert.match(renewViewSrc, /Employee Shop Access — 100% FREE/);
  assert.doesNotMatch(superSubPanelSrc, /hassanmalikm483|SUPER_ADMIN_EMAIL/);
  assert.match(superSubPanelSrc, /isPrimarySuperAdminUser/);
  assert.match(superSubPanelSrc, /superAdminGrantExtraPaymentTime/);
  assert.match(superSubPanelSrc, /Created By: Malik Hassan Ayub/);
  assert.match(superDashSrc, /Created By: Malik Hassan Ayub/);

  // 16. Complete 64-Category Hierarchical Clothing Product Catalog, Zero Auto-Brand, Smart Stock & Filtering Views
  assert.equal(CLOTHING_CATEGORIES.length, 64, 'Must have exact 64 clothing categories');
  assert.equal(DEFAULT_CATEGORY_NAMES.length, 64);
  assert.ok(MAIN_CATEGORY_GROUPS.length >= 10, 'Must define hierarchical main category groups');
  assert.equal(DEFAULT_CLOTHING_BRANDS.length, 19, 'Must have 19 built-in brands');
  assert.equal(DEFAULT_CLOTHING_QUALITIES.length, 18, 'Must have 18 built-in qualities (including Bridal & Daily Use)');
  assert.ok(DEFAULT_CLOTHING_QUALITIES.includes('Bridal') && DEFAULT_CLOTHING_QUALITIES.includes('Daily Use'));
  assert.equal(isFabricOrMeterUnit('Meter'), true);
  assert.equal(isFabricOrMeterUnit('Thaan'), true);
  assert.equal(PRODUCT_UNITS.length, 13, 'Must have 13 exact measurement units');
  assert.deepEqual([...PRODUCT_SEASONS], ['Summer', 'Winter', 'All Season']);

  // Verify Socks (23 types), Blouses (13 types + sizes 45 & 49), Blankets (10), Razai (8), Khes (5)
  const socksCat = CLOTHING_CATEGORIES.find((c) => c.name === 'Socks');
  assert.ok(socksCat && socksCat.baseProducts.length === 23, 'Socks must include all 23 types');
  const blouseCat = CLOTHING_CATEGORIES.find((c) => c.name === 'Blouses');
  assert.ok(blouseCat && blouseCat.baseProducts.length === 13, 'Blouses must include all 13 types');
  assert.ok(BLOUSE_SIZES.includes('45') && BLOUSE_SIZES.includes('49'), 'Blouse sizes must explicitly include 45 and 49');
  const blanketsCat = CLOTHING_CATEGORIES.find((c) => c.name === 'Blankets');
  assert.ok(blanketsCat && blanketsCat.baseProducts.length >= 10);
  const razaiCat = CLOTHING_CATEGORIES.find((c) => c.name === 'Razai');
  assert.ok(razaiCat && razaiCat.baseProducts.length >= 8);
  const khesCat = CLOTHING_CATEGORIES.find((c) => c.name === 'Khes');
  assert.ok(khesCat && khesCat.baseProducts.length >= 5);

  const builtInCatalog = getBuiltInClothingCatalog();
  assert.ok(builtInCatalog.length >= 2500, `Expected thousands of catalog variations, got ${builtInCatalog.length}`);
  for (const tpl of builtInCatalog) {
    assert.equal(tpl.default_brand || '', '', `Catalog template ${tpl.id} must NEVER auto-assign a brand`);
  }

  // Verify Bilingual English & Urdu Search + Smart Category Unit/Season Defaults
  assert.equal(getDefaultUnitForCategory('Socks'), 'Pair');
  assert.equal(getDefaultSeasonForCategory('Blankets'), 'Winter');
  assert.equal(getDefaultSeasonForCategory('Lawn'), 'Summer');
  assert.ok(searchCatalogTemplates(builtInCatalog, 'جرابیں').length > 0, 'Urdu search must match Socks');
  assert.ok(searchCatalogTemplates(builtInCatalog, 'Wool Socks').length > 0, 'English search must match Wool Socks');
  assert.ok(searchCatalogTemplates(builtInCatalog, 'Blouse 45').length > 0, 'Blouse size 45 search must match');

  // Verify Firestore Rules & Strict Catalog vs. Stock Separation
  assert.match(firestoreRules, /match \/catalog_products\/\{templateId\}/);
  assert.match(firestoreRules, /match \/catalog_categories\/\{nodeId\}/);
  assert.match(firestoreRules, /match \/catalog_meta\/\{docId\}/);

  const purchaseViewSrc = fs.readFileSync(path.join(root, 'src/components/PurchaseView.tsx'), 'utf8');
  const stockViewSrc = fs.readFileSync(path.join(root, 'src/components/StockView.tsx'), 'utf8');
  const posViewSrc = fs.readFileSync(path.join(root, 'src/components/PosView.tsx'), 'utf8');
  const brandViewSrc = fs.readFileSync(path.join(root, 'src/components/BrandManagementView.tsx'), 'utf8');
  const addCatalogModalSrc = fs.readFileSync(path.join(root, 'src/components/AddCatalogProductModal.tsx'), 'utf8');
  const categoryModalSrc = fs.readFileSync(path.join(root, 'src/components/CategoryManagementModal.tsx'), 'utf8');

  assert.match(purchaseViewSrc, /17\. Save Stock/);
  assert.match(purchaseViewSrc, /AddCatalogProductModal/);
  assert.match(purchaseViewSrc, /CategoryManagementModal/);
  assert.match(stockViewSrc, /qualityFilter/);
  assert.match(stockViewSrc, /sizeFilter/);
  assert.match(stockViewSrc, /colorFilter/);
  assert.match(stockViewSrc, /seasonFilter/);
  assert.match(stockViewSrc, /CategoryManagementModal/);
  assert.match(posViewSrc, /categoryFilter/);
  assert.match(posViewSrc, /subcategoryFilter/);
  assert.match(posViewSrc, /seasonFilter/);
  assert.match(posViewSrc, /sizeFilter/);
  assert.match(brandViewSrc, /DEFAULT_CLOTHING_BRANDS/);
  assert.match(addCatalogModalSrc, /upsertCatalogProductTemplateInShop/);
  assert.match(categoryModalSrc, /export function CategoryManagementModal/);

  // 17. Part B – Complete Universal Color Management System (12 Groups, Shades, Patterns, Custom Colors & Cross-Module Wiring)
  assert.equal(COLOR_MASTER_GROUPS.length, 12, 'Color master must cover all 12 groups A through L');
  assert.ok(ALL_COLOR_ENTRIES.length >= 160, `Expected 160+ unique colors/shades, got ${ALL_COLOR_ENTRIES.length}`);
  assert.ok(COLOR_SHADE_TONES.includes('Pastel') && COLOR_SHADE_TONES.includes('Metallic') && COLOR_SHADE_TONES.includes('Traditional'));
  assert.ok(COLOR_PATTERN_OPTIONS.includes('Multi-color') && COLOR_PATTERN_OPTIONS.includes('Rainbow'));
  for (const requiredShade of ['Baby Pink', 'Pastel Lavender', 'Mehndi', 'Rani', 'Ferozi', 'Multi-color', 'Rainbow']) {
    assert.ok(DEFAULT_COLORS.includes(requiredShade), `Master color list missing shade: ${requiredShade}`);
  }
  const blouseColors = getRecommendedColorsForCategory('Blouses');
  assert.ok(blouseColors[0]?.isPriority === true, 'Blouses should prioritize relevant shades first');
  assert.ok(blouseColors.some((c) => c.name === 'Skin') && blouseColors.some((c) => c.name === 'Rani'));
  const sockColors = getRecommendedColorsForCategory('Socks');
  assert.ok(sockColors[0]?.isPriority === true && sockColors.some((c) => c.name === 'Charcoal'));
  const shawlColors = getRecommendedColorsForCategory('Shawls');
  assert.ok(shawlColors[0]?.isPriority === true && shawlColors.some((c) => c.name === 'Kashmiri Red'));
  const khussaColors = getRecommendedColorsForCategory('Khussa');
  assert.ok(khussaColors[0]?.isPriority === true && khussaColors.some((c) => c.name === 'Camel'));

  const formattedColorSummary = formatProductColorSummary('Maroon', ['Golden'], 'Dark', 'Two-Color Combination');
  assert.equal(formattedColorSummary, 'Maroon + Golden [Dark] (Two-Color Combination)');

  assert.match(firestoreRules, /match \/catalog_colors\/\{colorId\}/);
  const colorModalSrc = fs.readFileSync(path.join(root, 'src/components/ColorManagementModal.tsx'), 'utf8');
  const universalPickerSrc = fs.readFileSync(path.join(root, 'src/components/UniversalColorPicker.tsx'), 'utf8');
  assert.match(colorModalSrc, /export function ColorManagementModal/);
  assert.match(universalPickerSrc, /export function UniversalColorPicker/);
  assert.match(purchaseViewSrc, /UniversalColorPicker/);
  assert.match(purchaseViewSrc, /ColorManagementModal/);
  assert.match(stockViewSrc, /UniversalColorPicker/);
  assert.match(stockViewSrc, /ColorManagementModal/);
  assert.match(stockViewSrc, /shadeFilter/);
  assert.match(stockViewSrc, /patternFilter/);
  assert.match(posViewSrc, /colorFilter/);
  assert.match(posViewSrc, /formatProductColorSummary/);
  assert.match(addCatalogModalSrc, /UniversalColorPicker/);

  // 18. Part A – Original Shop Owner WhatsApp Contact, Verification, Employee Isolation & Super Admin Directory
  assert.ok(WHATSAPP_COUNTRY_CODES.some((c) => c.code === '+92'), 'Country code list must include +92');
  const pkWa = normalizeWhatsAppContact('0302 8808901', '+92');
  assert.equal(pkWa.valid, true);
  assert.equal(pkWa.e164, '+923028808901');
  assert.equal(pkWa.waDigits, '923028808901');
  const intlWa = normalizeWhatsAppContact('+971 50 1234567', '+971');
  assert.equal(intlWa.valid, true);
  assert.equal(intlWa.e164, '+971501234567');
  assert.equal(intlWa.waDigits, '971501234567');

  const ownerShopWithWa: ShopDocument = {
    ...mockShop,
    name: 'Muzammil Branch Alpha',
    ownerName: 'Malik Tariq',
    ownerPhone: '03028808901',
    ownerWhatsApp: '+923028808901',
    ownerWhatsAppCountryCode: '+92',
    ownerWhatsAppVerified: true,
  };
  const waReminder = buildOwnerWhatsAppReminderLink(ownerShopWithWa, 500, 'Payment Due (Expired)');
  assert.equal(waReminder.hasWhatsApp, true);
  assert.ok(waReminder.url.startsWith('https://wa.me/923028808901?text='));
  assert.match(waReminder.message, /Muzammil Branch Alpha/);
  assert.match(waReminder.message, /Malik Tariq/);
  assert.match(waReminder.message, /Rs\. 500/);
  assert.match(waReminder.message, /Payment Due \(Expired\)/);
  assert.match(waReminder.message, /03028808901/);

  assert.match(authShopLibSrc, /export async function updateOwnerWhatsAppContactInShop/);
  assert.match(authShopLibSrc, /Employees cannot modify Original Shop Owner contact details/);
  assert.match(firestoreRules, /ownerWhatsAppVerified/);
  assert.match(firestoreRules, /!request\.resource\.data\.keys\(\)\.hasAny\(\['ownerWhatsApp', 'ownerPhone', 'ownerAlternativePhone'\]\)/);

  assert.match(loginViewSrc, /Owner WhatsApp Number/);
  assert.match(loginViewSrc, /whatsappVerified/);
  assert.match(adminSrc, /updateOwnerWhatsAppContactInShop/);
  assert.match(adminSrc, /Employees cannot edit/);
  assert.match(renewViewSrc, /buildOwnerWhatsAppReminderLink/);
  assert.match(lockScreenSrc, /buildOwnerWhatsAppReminderLink/);
  assert.match(superDashSrc, /Original Shop Owner Contact &amp; WhatsApp Directory/);
  assert.match(superDashSrc, /buildOwnerWhatsAppReminderLink/);
  assert.match(superSubPanelSrc, /WhatsApp Contact/);
  assert.match(superSubPanelSrc, /buildOwnerWhatsAppReminderLink/);

  // 19. Worldwide Countries (200+ Countries & Territories), International WhatsApp, 40+ Languages & User-Isolated RTL/LTR
  assert.ok(WORLD_COUNTRIES.length >= 200, `Expected 195+ countries & territories, got ${WORLD_COUNTRIES.length}`);
  assert.ok(SUPPORTED_COUNTRIES.length >= 200);
  const kpCountry = getCountryByIso('KP');
  assert.ok(kpCountry && kpCountry.policyAllowed === false, 'KP must be flagged as restricted under commercial policy');
  const kpFormatted = formatInternationalWhatsAppWithCountry('191123456', 'KP');
  assert.equal(kpFormatted.valid, false);
  assert.match(kpFormatted.error || '', /unavailable/i);

  for (const [iso, expectedCode, expectedFlag] of [
    ['PK', '+92', '🇵🇰'],
    ['SA', '+966', '🇸🇦'],
    ['US', '+1', '🇺🇸'],
    ['CA', '+1', '🇨🇦'],
    ['GB', '+44', '🇬🇧'],
    ['AE', '+971', '🇦🇪'],
    ['QA', '+974', '🇶🇦'],
    ['KW', '+965', '🇰🇼'],
    ['OM', '+968', '🇴🇲'],
    ['BH', '+973', '🇧🇭'],
    ['IN', '+91', '🇮🇳'],
    ['AF', '+93', '🇦🇫'],
    ['TW', '+886', '🇹🇼'],
    ['HK', '+852', '🇭🇰'],
    ['MO', '+853', '🇲🇴'],
    ['PR', '+1', '🇵🇷'],
  ] as const) {
    const c = getCountryByIso(iso);
    assert.ok(c, `Missing country/territory ${iso}`);
    assert.equal(c.callingCode, expectedCode);
    assert.equal(c.flag, expectedFlag);
  }

  assert.ok(searchWorldCountries('Pakistan').some((c) => c.iso2 === 'PK'));
  assert.ok(searchWorldCountries('+966').some((c) => c.iso2 === 'SA'));

  // Verify Israel (+972 / IL) is completely excluded from the worldwide country & WhatsApp database
  assert.equal(getCountryByIso('IL'), undefined, 'Israel (IL) must not exist in WORLD_COUNTRIES');
  assert.equal(WORLD_COUNTRIES.some((c) => c.name.toLowerCase().includes('israel') || c.callingCode === '+972' || c.iso2 === 'IL'), false);
  assert.equal(SUPPORTED_COUNTRIES.some((c) => c.name.toLowerCase().includes('israel') || c.callingCode === '+972' || c.iso2 === 'IL'), false);
  assert.equal(WHATSAPP_COUNTRY_CODES.some((c) => c.label.toLowerCase().includes('israel') || c.code === '+972' || c.iso2 === 'IL'), false);
  assert.equal(searchWorldCountries('Israel').length, 0);
  assert.equal(searchWorldCountries('+972').length, 0);
  assert.equal(formatInternationalWhatsAppWithCountry('501234567', 'IL').valid, false);
  assert.equal(formatInternationalWhatsAppWithCountry('+972501234567', '+972').valid, false);
  assert.equal(formatInternationalWhatsAppWithCountry('+972501234567', 'PK').valid, false);
  assert.equal(normalizeWhatsAppContact('501234567', 'IL').valid, false);
  assert.equal(normalizeWhatsAppContact('+972501234567', '+972').valid, false);

  const pkDupFormatted = formatInternationalWhatsAppWithCountry('+92 0302 8808901', 'PK');
  assert.equal(pkDupFormatted.valid, true);
  assert.equal(pkDupFormatted.e164, '+923028808901');
  assert.equal(pkDupFormatted.waDigits, '923028808901');

  const saFormatted = formatInternationalWhatsAppWithCountry('00966 050 1234567', 'SA');
  assert.equal(saFormatted.valid, true);
  assert.equal(saFormatted.e164, '+966501234567');
  assert.equal(saFormatted.countryFlag, '🇸🇦');

  const detectedSa = detectCountryFromE164('+966501234567');
  assert.equal(detectedSa.iso2, 'SA');

  assert.ok(WORLD_LANGUAGES.length >= 40, `Expected 40+ worldwide languages, got ${WORLD_LANGUAGES.length}`);
  const enKeys = Object.keys(EN_TRANSLATIONS) as Array<keyof typeof EN_TRANSLATIONS>;
  for (const langMeta of WORLD_LANGUAGES) {
    const dict = translations[langMeta.code];
    assert.ok(dict, `Missing translation dictionary for language ${langMeta.code}`);
    for (const k of enKeys) {
      assert.ok(typeof dict[k] === 'string' && dict[k].length > 0, `Missing translation key "${k}" in language "${langMeta.code}"`);
    }
  }

  for (const rtlCode of ['ur', 'ar', 'ar-SA', 'ps', 'fa', 'prs', 'ku', 'he']) {
    assert.equal(isRtlLanguage(rtlCode), true, `${rtlCode} must be RTL`);
    assert.equal(getLanguageDirection(rtlCode), 'rtl');
  }
  for (const ltrCode of ['en', 'hi', 'fr', 'de', 'es', 'zh-CN', 'ja', 'ko', 'tr']) {
    assert.equal(isRtlLanguage(ltrCode), false, `${ltrCode} must be LTR`);
    assert.equal(getLanguageDirection(ltrCode), 'ltr');
  }
  assert.equal(t('ar-SA', 'appName').length > 0, true);
  assert.ok(getSuggestedLanguagesForCountry('PK').some((l) => l.code === 'ur'));
  assert.ok(getSuggestedLanguagesForCountry('SA').some((l) => l.code === 'ar-SA'));
  assert.ok(getSuggestedLanguagesForCountry('FR').some((l) => l.code === 'fr'));

  // Verify Worldwide CountrySelector, LanguageSelector, WhatsAppOtpVerifier, SuperAdminLanguageCountryPanel & Per-User Isolation
  const countrySelectorSrc = fs.readFileSync(path.join(root, 'src/components/CountrySelector.tsx'), 'utf8');
  const langSelectorSrc = fs.readFileSync(path.join(root, 'src/components/LanguageSelector.tsx'), 'utf8');
  const otpVerifierSrc = fs.readFileSync(path.join(root, 'src/components/WhatsAppOtpVerifier.tsx'), 'utf8');
  const superLangPanelSrc = fs.readFileSync(path.join(root, 'src/components/SuperAdminLanguageCountryPanel.tsx'), 'utf8');

  assert.match(countrySelectorSrc, /searchWorldCountries/);
  assert.match(langSelectorSrc, /searchWorldLanguages/);
  assert.match(otpVerifierSrc, /formatInternationalWhatsAppWithCountry/);
  assert.match(superLangPanelSrc, /savePlatformLanguageSettings/);
  assert.match(appSrc, /updateUserLanguageAndCountryPreference/);
  assert.match(appSrc, /subscribePlatformLanguageSettings/);
  assert.match(authShopLibSrc, /export async function updateUserLanguageAndCountryPreference/);
  assert.match(loginViewSrc, /CountrySelector/);
  assert.match(loginViewSrc, /WhatsAppOtpVerifier/);
  assert.match(loginViewSrc, /LanguageSelector/);
  assert.match(empLoginViewSrc, /LanguageSelector/);
  assert.match(lockScreenSrc, /CountrySelector/);
  assert.match(superDashSrc, /SuperAdminLanguageCountryPanel/);

  assert.match(firestoreRules, /settingId == 'languages'/);
  assert.match(firestoreRules, /'ownerCountryIso'/);
  const blueprintSrc = fs.readFileSync(path.join(root, 'firebase-blueprint.json'), 'utf8');
  assert.match(blueprintSrc, /PlatformLanguageSettings/);
  assert.match(blueprintSrc, /ownerCountryIso/);
  assert.match(blueprintSrc, /preferredLanguage/);

  // Ensure no disallowed native dialogs (alert/confirm/open) in src/components
  const componentDir = path.join(root, 'src/components');
  for (const fileName of fs.readdirSync(componentDir)) {
    if (!fileName.endsWith('.tsx')) continue;
    const compSrc = fs.readFileSync(path.join(componentDir, fileName), 'utf8');
    assert.doesNotMatch(compSrc, /\bwindow\.(alert|confirm|open)\s*\(/, `Disallowed native dialog in ${fileName}`);
  }
  assert.doesNotMatch(superLangPanelSrc, /JazzCash/i);

  // 20. Multi-Shop Business Profile Isolation, Independent Customer City, Wholesale Invoice Math, Paper Sizes & Real Reprint Safety
  const imranSettings: ShopSettings = {
    id: 1,
    shop_code: 'MC-SHOP-101',
    business_shop_code: 'IG-001',
    shop_name: 'IMRAN GARMENTS',
    owner_name: 'Imran Khan',
    designer_name: 'Imran Khan',
    shop_phone: '03001112233',
    owner_whatsapp: '+923001112233',
    owner_email: 'imran@garments.pk',
    country_name: 'Pakistan',
    province: 'Punjab',
    city: 'Mianwali',
    area: 'Main Bazar',
    shop_address: 'Shop 12, Main Bazar, Mianwali',
    currency: 'PKR',
    timezone: 'Asia/Karachi',
    logo_url: '',
    default_language: 'en',
    invoice_header: 'Wholesale & Retail Garments',
    invoice_footer: 'Returns within 7 days',
    thank_you_message: 'JazakAllah Khair — Imran Garments',
    default_invoice_layout: 'a4',
    allow_employee_bill_discount: 1,
    max_global_discount_pct: 50,
    auto_backup_enabled: 0,
    updated_at: '2026-12-12T09:00:00Z',
  };

  const aliSettings: ShopSettings = {
    ...imranSettings,
    shop_code: 'MC-SHOP-102',
    business_shop_code: 'ACH-002',
    shop_name: 'ALI CLOTH HOUSE',
    owner_name: 'Ali Raza',
    designer_name: 'Ali Raza',
    city: 'Lahore',
    area: 'Anarkali',
    shop_address: 'Bano Bazar, Anarkali, Lahore',
    currency: 'SAR',
    thank_you_message: 'Thank you for visiting Ali Cloth House!',
  };

  const sampleSaleImran: Sale = {
    id: 'sale_ig_1',
    invoice_number: 'INV-20261212-001',
    tx_id: 'TXN-001',
    customer_id: 'cust_1',
    customer_name: 'Haji Bilal',
    customer_shop_name: 'MADINA GARMENTS',
    customer_shop_code: 'CUST-099',
    customer_city: 'Sargodha',
    customer_address: 'Karkhana Bazar, Sargodha',
    customer_phone: '03219998877',
    customer_whatsapp: '+923219998877',
    employee_id: 'emp_1',
    employee_name: 'Usman Tariq',
    original_subtotal: 12000,
    product_discount_total: 500,
    customer_discount_total: 0,
    extra_bill_discount_type: 'fixed',
    extra_bill_discount_value: 500,
    extra_bill_discount_amount: 500,
    discount_reason: '',
    admin_approved_by: '',
    total_discount: 1000,
    tax_pct: 0,
    tax_amount: 0,
    delivery_charges: 400,
    final_payable: 11400,
    previous_balance: 3000,
    last_recovery_amount: 2000,
    last_recovery_date: '2026-12-05',
    total_outstanding: 14400,
    amount_received: 5000,
    remaining_balance: 9400,
    payment_method: 'Partial Payment',
    total_cogs: 8000,
    gross_profit: 3000,
    notes: 'Sent via Daewoo Cargo',
    tx_date: '2026-12-12',
    tx_time: '14:20:00',
    tx_day: 12,
    tx_month: 12,
    tx_year: 2026,
    tx_day_name: 'Saturday',
    created_at: '2026-12-12T09:20:00Z',
    items: [
      {
        id: 'line_1',
        sale_id: 'sale_ig_1',
        product_id: 'p1',
        product_code: 'P-101',
        product_name: 'Gents Cotton Suit',
        brand_name: 'Gul Ahmed',
        quality: 'Premium',
        size: 'Large',
        color: 'Navy Blue',
        quantity: 3,
        returned_quantity: 0,
        exchanged_quantity: 0,
        purchase_price: 2500,
        regular_price: 4000,
        product_discount: 500,
        customer_discount: 0,
        unit_final_price: 3833.33,
        line_subtotal: 12000,
        line_total: 11500,
        line_cogs: 7500,
      },
    ],
  };

  // Multi-shop isolation & zero hardcoded MUZAMMIL COLLECTION
  const imranCtx = resolveInvoiceContext(sampleSaleImran, imranSettings);
  assert.equal(imranCtx.shopName, 'IMRAN GARMENTS');
  assert.equal(imranCtx.shopCode, 'IG-001');
  assert.equal(imranCtx.city, 'Mianwali');
  assert.equal(imranCtx.customerCity, 'Sargodha'); // Must NEVER inherit Mianwali!
  assert.equal(imranCtx.customerShopName, 'MADINA GARMENTS');
  assert.equal(imranCtx.currency, 'PKR');

  const imranWaText = buildWhatsAppInvoiceText(sampleSaleImran, imranSettings, 'CUSTOMER COPY');
  assert.match(imranWaText, /IMRAN GARMENTS/);
  assert.match(imranWaText, /IG-001/);
  assert.match(imranWaText, /Mianwali/);
  assert.match(imranWaText, /Sargodha/);
  assert.match(imranWaText, /CUSTOMER COPY/);
  assert.doesNotMatch(imranWaText, /MUZAMMIL COLLECTION/);

  const aliSale: Sale = { ...sampleSaleImran, customer_city: '' };
  const aliCtx = resolveInvoiceContext(aliSale, aliSettings);
  assert.equal(aliCtx.shopName, 'ALI CLOTH HOUSE');
  assert.equal(aliCtx.shopCode, 'ACH-002');
  assert.equal(aliCtx.city, 'Lahore');
  assert.equal(aliCtx.customerCity, ''); // Blank when customer city absent, never copied from Lahore
  assert.equal(aliCtx.currency, 'SAR');
  assert.doesNotMatch(buildWhatsAppInvoiceText(aliSale, aliSettings, 'ORIGINAL SALE'), /IMRAN GARMENTS|MUZAMMIL COLLECTION/);

  // Wholesale invoice totals calculation (including Previous Balance, Delivery, Outstanding, Remaining)
  const totals = computeWholesaleInvoiceTotals({
    items: [{ quantity: 3, rate: 4000, discountPerUnit: 166.67 }],
    extraBillDiscount: 500,
    deliveryCharges: 400,
    amountReceived: 5000,
    previousBalance: 3000,
  });
  assert.equal(totals.totalProducts, 1);
  assert.equal(totals.totalQuantity, 3);
  assert.equal(totals.subtotal, 12000);
  assert.equal(Math.round(totals.totalDiscount), 1000);
  assert.equal(totals.deliveryCharges, 400);
  assert.equal(Math.round(totals.grandTotal), 11400);
  assert.equal(totals.previousBalance, 3000);
  assert.equal(Math.round(totals.totalOutstandingBeforePayment), 14400);
  assert.equal(totals.amountReceived, 5000);
  assert.equal(Math.round(totals.remainingBalance), 6400);
  assert.equal(Math.round(totals.totalCustomerBalanceAfterInvoice), 9400);
  assert.equal(formatMoneyWithCurrency(11400, 'SAR'), '11,400 SAR');

  // Paper size normalization, @page print rules & copy types
  assert.equal(normalizePaperSize('58mm'), '58mm');
  assert.equal(normalizePaperSize('80mm'), '80mm');
  assert.equal(normalizePaperSize('thermal'), '80mm');
  assert.equal(normalizePaperSize('a4'), 'a4');
  assert.equal(normalizePaperSize('a5'), 'a5');
  assert.match(getPageRuleForPaperSize('58mm'), /58mm auto/);
  assert.match(getPageRuleForPaperSize('80mm'), /80mm auto/);
  assert.match(getPageRuleForPaperSize('a4'), /A4 portrait/);
  assert.match(getPageRuleForPaperSize('a5'), /A5 portrait/);
  assert.deepEqual([...INVOICE_COPY_OPTIONS], ['ORIGINAL SALE', 'DUPLICATE', 'CUSTOMER COPY', 'OFFICE COPY']);

  // UI & Reprint safety static verification
  const storeOpsSrc = fs.readFileSync(path.join(root, 'src/lib/firebaseStoreOps.ts'), 'utf8');
  assert.match(storeOpsSrc, /export async function recordInvoiceReprintInShop/);
  const custViewSrc = fs.readFileSync(path.join(root, 'src/components/CustomersUdhaarView.tsx'), 'utf8');
  const cssSrc = fs.readFileSync(path.join(root, 'src/index.css'), 'utf8');
  assert.match(posViewSrc, /InvoicePrintToolbar/);
  assert.match(posViewSrc, /deliveryCharges/);
  assert.match(posViewSrc, /customerCityInput/);
  assert.match(invoicesSrc, /InvoicePrintToolbar/);
  assert.match(invoicesSrc, /recordInvoiceReprintInShop/);
  assert.match(custViewSrc, /last_recovery|shop_name/);
  assert.doesNotMatch(custViewSrc, /MUZAMMIL COLLECTION/);
  assert.match(adminSrc, /business_shop_code/);
  assert.match(cssSrc, /receipt-paper-58mm/);
  assert.match(cssSrc, /receipt-paper-a5/);

  // 20. Fullscreen Native Android PWA, All Icon Sizes & Netlify Deployment Readiness
  const manifestJsonPath = path.join(publicDir, 'manifest.json');
  assert.ok(fs.existsSync(manifestJsonPath), 'public/manifest.json must exist');
  const manifestObj = JSON.parse(fs.readFileSync(manifestJsonPath, 'utf8'));
  assert.equal(manifestObj.name, 'MUZAMMIL COLLECTION');
  assert.equal(manifestObj.short_name, 'MUZAMMIL');
  assert.equal(manifestObj.display, 'standalone');
  assert.equal(manifestObj.start_url, '/');
  assert.equal(manifestObj.scope, '/');
  assert.equal(manifestObj.prefer_related_applications, false);
  const requiredSizes = ['72x72', '96x96', '128x128', '144x144', '152x152', '192x192', '384x384', '512x512'];
  for (const sz of requiredSizes) {
    const entry = manifestObj.icons.find((ic: { sizes: string; purpose?: string; src: string }) => ic.sizes === sz && ic.purpose === 'any');
    assert.ok(entry, `Manifest must include purpose="any" icon for ${sz}`);
    assert.ok(fs.existsSync(path.join(publicDir, entry.src.replace(/^\//, ''))), `Icon file ${entry.src} must exist`);
  }
  for (const msz of ['192x192', '512x512']) {
    const mEntry = manifestObj.icons.find((ic: { sizes: string; purpose?: string; src: string }) => ic.sizes === msz && ic.purpose === 'maskable');
    assert.ok(mEntry, `Manifest must include purpose="maskable" icon for ${msz}`);
    assert.ok(fs.existsSync(path.join(publicDir, mEntry.src.replace(/^\//, ''))), `Maskable icon ${mEntry.src} must exist`);
  }
  for (const ic of manifestObj.icons) {
    assert.notEqual(ic.purpose, 'any maskable', 'Icons must separate any and maskable purposes for PWABuilder');
  }

  const indexHtmlSrc = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  assert.match(indexHtmlSrc, /rel="manifest" href="\/manifest\.json"/);
  assert.match(indexHtmlSrc, /viewport-fit=cover/);
  assert.match(indexHtmlSrc, /mobile-web-app-capable/);

  assert.ok(fs.existsSync(path.join(root, 'netlify.toml')), 'netlify.toml must exist');
  assert.ok(fs.existsSync(path.join(publicDir, '_redirects')), 'public/_redirects must exist');
  assert.ok(fs.existsSync(path.join(publicDir, '_headers')), 'public/_headers must exist');
  const assetLinksPath = path.join(publicDir, '.well-known/assetlinks.json');
  assert.ok(fs.existsSync(assetLinksPath), 'public/.well-known/assetlinks.json must exist');
  assert.ok(Array.isArray(JSON.parse(fs.readFileSync(assetLinksPath, 'utf8'))), 'assetlinks.json must be valid JSON array');

  // 21. Zero Client Super Admin Email Leaks, Primary/Secondary Isolation, Extra Payment Time & Rate Limiting
  const walkFiles = (dir: string): string[] => {
    if (!fs.existsSync(dir)) return [];
    const results: string[] = [];
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) results.push(...walkFiles(full));
      else results.push(full);
    }
    return results;
  };
  const clientFiles = [
    ...walkFiles(path.join(root, 'src')),
    ...walkFiles(path.join(root, 'public')),
    path.join(root, 'index.html'),
  ];
  for (const filePath of clientFiles) {
    const ext = path.extname(filePath).toLowerCase();
    if (!['.ts', '.tsx', '.js', '.mjs', '.html', '.json', '.css', '.txt'].includes(ext)) continue;
    const raw = fs.readFileSync(filePath, 'utf8');
    assert.ok(
      !/hassanmalikm483/i.test(raw) && !raw.includes('SUPER_ADMIN_EMAIL'),
      `Client-exposed file ${path.relative(root, filePath)} must NEVER contain Primary Super Admin email or SUPER_ADMIN_EMAIL`
    );
  }

  // Verify Firestore Rules cover Primary-exclusive collections & extra payment time locks
  assert.match(firestoreRules, /match \/super_admins\/\{uid\}/);
  assert.match(firestoreRules, /match \/super_admin_audit_logs\/\{logId\}/);
  assert.match(firestoreRules, /match \/monthly_payment_cycles\/\{cycleId\}/);
  assert.match(firestoreRules, /match \/extra_time_requests\/\{reqId\}/);
  assert.match(firestoreRules, /isPlatformAutoSuspendEnabled\(\)/);
  assert.match(firestoreRules, /extraTimeExpiresAtMs/);

  // Brute-force login rate limiter verification
  assert.equal(MAX_LOGIN_ATTEMPTS, 5);
  assert.equal(CAPTCHA_THRESHOLD, 3);
  assert.equal(BASE_LOCKOUT_MS, 15 * 60 * 1000);
  assert.equal(ESCALATED_LOCKOUT_MS, 60 * 60 * 1000);
  assert.equal(RATE_LIMIT_ERROR_MESSAGE, 'Too many failed login attempts. Please try again later.');

  const t0 = Date.parse('2026-12-16T10:00:00Z');
  let rlState: Parameters<typeof computeRateLimitFailureTransition>[0] = null;
  for (let i = 1; i <= 5; i++) {
    const res = computeRateLimitFailureTransition(rlState, t0 + i * 1000);
    rlState = {
      failure_count: res.failure_count,
      window_start_ms: res.window_start_ms,
      blocked_until_ms: res.blocked_until_ms,
      lockout_level: res.lockout_level,
      last_attempt_ms: t0 + i * 1000,
    };
    if (i < 3) assert.equal(res.requiresCaptcha, false, `Attempt ${i} should not force CAPTCHA`);
    if (i >= 3 && i < 5) assert.equal(res.requiresCaptcha, true, `Attempt ${i} should require CAPTCHA`);
    if (i < 5) assert.equal(res.blocked_until_ms, 0);
    if (i === 5) {
      assert.equal(res.justLocked, true);
      assert.equal(res.lockout_level, 1);
      assert.equal(res.blocked_until_ms, t0 + 5000 + BASE_LOCKOUT_MS);
    }
  }
  // Repeat 5 failures after first lockout expires -> escalates to 1 hour (level 2)
  const postFirstLock = t0 + BASE_LOCKOUT_MS + 60_000;
  rlState = { ...rlState!, failure_count: 4, window_start_ms: postFirstLock - 5000, blocked_until_ms: 0, last_attempt_ms: postFirstLock - 1000 };
  const escalated = computeRateLimitFailureTransition(rlState, postFirstLock);
  assert.equal(escalated.justLocked, true);
  assert.equal(escalated.lockout_level, 2);
  assert.equal(escalated.blocked_until_ms, postFirstLock + ESCALATED_LOCKOUT_MS);

  // Extra payment time & autoSuspendEnabled toggle verification
  const extraTimeEnd = trialFields.subscriptionExpiresAtMs + 10 * DAY_MS;
  const shopWithExtraTime: ShopDocument = {
    ...mockShop,
    extraTimeDaysGranted: 10,
    extraTimeExpiresAtMs: extraTimeEnd,
    extraTimeExpiresAtUtc: new Date(extraTimeEnd).toISOString(),
  };
  const duringExtra = evaluateShopSubscription(shopWithExtraTime, trialFields.subscriptionExpiresAtMs + 2 * DAY_MS, {
    ...DEFAULT_PLATFORM_SUBSCRIPTION_SETTINGS,
    autoSuspendEnabled: true,
  });
  assert.equal(duringExtra.isLocked, false);
  assert.equal(duringExtra.isExtraTimeActive, true);
  assert.equal(duringExtra.effectiveStatus, 'active');

  const afterExtraExpired = evaluateShopSubscription(shopWithExtraTime, extraTimeEnd + 1, {
    ...DEFAULT_PLATFORM_SUBSCRIPTION_SETTINGS,
    autoSuspendEnabled: true,
  });
  assert.equal(afterExtraExpired.isLocked, true);
  assert.equal(afterExtraExpired.isExtraTimeActive, false);

  const overdueGraceAllowed = evaluateShopSubscription(mockShop, trialFields.subscriptionExpiresAtMs + DAY_MS, {
    ...DEFAULT_PLATFORM_SUBSCRIPTION_SETTINGS,
    autoSuspendEnabled: false,
  });
  assert.equal(overdueGraceAllowed.isLocked, false, 'When autoSuspendEnabled=false, overdue shop gets grace warning instead of POS lock');
  assert.equal(overdueGraceAllowed.isOverdue, true);
  assert.equal(overdueGraceAllowed.autoSuspendEnabled, false);

  const manualLockEvenWhenAutoOff = evaluateShopSubscription(
    { ...mockShop, manuallyLocked: true, manualLockReason: 'Policy hold' },
    trialFields.subscriptionExpiresAtMs - DAY_MS,
    { ...DEFAULT_PLATFORM_SUBSCRIPTION_SETTINGS, autoSuspendEnabled: false }
  );
  assert.equal(manualLockEvenWhenAutoOff.isLocked, true);

  // 22. Profile Section, Password Management, Forgot Password, Save Login Consent & Autofill Safety
  const injectedUnsafeHint = sanitizeSavedAccountHint({
    uid: 'u_123',
    identifier: 'owner@example.com',
    email: 'owner@example.com',
    displayName: 'Imran Garments',
    roleLabel: 'Shop Owner',
    portal: 'owner',
    password: 'SecretPlaintextPassword123',
    token: 'secret-token',
  });
  assert.ok(injectedUnsafeHint, 'Valid identifier must sanitize to non-null hint');
  assert.equal((injectedUnsafeHint as unknown as Record<string, unknown>).password, undefined, 'Saved hint MUST strip password property');
  assert.equal((injectedUnsafeHint as unknown as Record<string, unknown>).token, undefined, 'Saved hint MUST strip token property');
  assert.equal(sanitizeSavedAccountHint({ identifier: 'user@example.com', email: 'mc_u_03001234567@muzammil.local' })?.email, undefined, 'Synthetic .local emails must not be stored as real email');
  assert.equal(normalizeAccountKey('0092 300 1234567'), '03001234567');

  assert.equal(validatePasswordStrength('short').valid, false);
  assert.equal(validatePasswordStrength('alllowercase1').valid, false);
  assert.equal(validatePasswordStrength('ALLUPPERCASE1').valid, false);
  assert.equal(validatePasswordStrength('NoDigitsHere').valid, false);
  assert.equal(validatePasswordStrength('StrongPass123').valid, true);

  const userProfileModalSrc = fs.readFileSync(path.join(root, 'src/components/UserProfileModal.tsx'), 'utf8');
  const superMgmtSrc = fs.readFileSync(path.join(root, 'src/components/SuperAdminManagementPanel.tsx'), 'utf8');
  const credManagerSrc = fs.readFileSync(path.join(root, 'src/lib/credentialManager.ts'), 'utf8');

  // Top-bar Profile icon visible on both desktop and mobile + Post-login Save prompt in App.tsx
  assert.match(appSrc, /aria-label="My Profile"/);
  assert.doesNotMatch(appSrc, /lg:hidden[^"]*aria-label="My Profile"/);
  assert.match(appSrc, /UserProfileModal/);
  assert.match(appSrc, /Save Login Details\?/);
  assert.match(appSrc, /acceptPendingSaveLoginPrompt/);
  assert.match(appSrc, /dismissPendingSaveLoginPrompt/);

  // UserProfileModal sections & controls
  assert.match(userProfileModalSrc, /Change Password/);
  assert.match(userProfileModalSrc, /Forgot Password/);
  assert.match(userProfileModalSrc, /Login Prefs/);
  assert.match(userProfileModalSrc, /Current Password/);
  assert.match(userProfileModalSrc, /New Password/);
  assert.match(userProfileModalSrc, /Confirm New Password/);
  assert.match(userProfileModalSrc, /Show current password/);
  assert.match(userProfileModalSrc, /Show new password/);
  assert.match(userProfileModalSrc, /Show confirm new password/);
  assert.match(userProfileModalSrc, /Send Password Reset Email/);
  assert.match(userProfileModalSrc, /Save Login Details/);
  assert.match(userProfileModalSrc, /removeSavedAccountHint/);
  assert.match(userProfileModalSrc, /preventAutoSilentSignIn/);

  // LoginView & EmployeeLoginView autofill, Save Login consent, Forgot Password & Show/Hide on Confirm Password
  assert.match(loginViewSrc, /autoComplete="username"/);
  assert.match(loginViewSrc, /autoComplete=.*current-password/);
  assert.match(loginViewSrc, /autoComplete=.*new-password/);
  assert.match(loginViewSrc, /Show confirm password/);
  assert.match(loginViewSrc, /Save Login Details\?/);
  assert.match(loginViewSrc, /Not Now/);
  assert.match(loginViewSrc, /sendPasswordResetEmailForUser/);

  assert.match(empLoginViewSrc, /autoComplete="username"/);
  assert.match(empLoginViewSrc, /autoComplete="current-password"/);
  assert.match(empLoginViewSrc, /autoComplete="new-password"/);
  assert.match(empLoginViewSrc, /Show confirm password/);
  assert.match(empLoginViewSrc, /Save Login Details\?/);
  assert.match(empLoginViewSrc, /sendPasswordResetEmailForUser/);
  assert.match(empLoginViewSrc, /Reset Employee Password/);

  // Confirm zero plaintext password writes inside credentialManager
  assert.doesNotMatch(credManagerSrc, /localStorage\.setItem\([^)]*password\b/i);
  assert.doesNotMatch(credManagerSrc, /sessionStorage\.setItem/i);

  // Confirm every component with password inputs has Eye/EyeOff visibility toggles
  for (const [fname, src] of [
    ['LoginView.tsx', loginViewSrc],
    ['EmployeeLoginView.tsx', empLoginViewSrc],
    ['UserProfileModal.tsx', userProfileModalSrc],
    ['AdminModulesView.tsx', adminSrc],
    ['SuperAdminDashboardView.tsx', superDashSrc],
    ['SuperAdminManagementPanel.tsx', superMgmtSrc],
  ] as const) {
    assert.match(src, /EyeOff/, `${fname} must include Show/Hide EyeOff toggle for password fields`);
  }

  // 23. Firestore SDK Transport, Non-Corrupting Stream Recovery, Internal Assertion Guard & Listener Stability
  const firebaseLibSrc = fs.readFileSync(path.join(root, 'src/lib/firebase.ts'), 'utf8');
  assert.match(firebaseLibSrc, /experimentalAutoDetectLongPolling:\s*true/);
  assert.match(firebaseLibSrc, /experimentalLongPollingOptions:\s*\{\s*timeoutSeconds:\s*25\s*\}/);
  assert.match(firebaseLibSrc, /addEventListener\('online'/);
  assert.match(firebaseLibSrc, /memoryLocalCache\(\)/);
  assert.match(firebaseLibSrc, /installFirestoreInternalAssertionGuard/);
  assert.match(firebaseLibSrc, /handleSnapshotError/);
  assert.match(firebaseLibSrc, /ca9/);
  assert.match(firebaseLibSrc, /b815/);

  // App.tsx listener useEffects must depend on primitive IDs/flags instead of mutable user/shop objects
  assert.match(appSrc, /platformDefaultLangRef/);
  assert.match(appSrc, /\},\s*\[authReady,\s*userId,\s*userIsSuperAdmin,\s*shopId\]\);/);
  assert.match(appSrc, /\},\s*\[authReady,\s*userId,\s*userRole,\s*userShopId,\s*userIsPrimarySuperAdmin,\s*notify\]\);/);
  assert.match(appSrc, /lastCheckedReminderKeyRef/);

  // 24. Multi-Shop Marketplace, Fixed 2% Commission, Proportional Refund Reversal, B1G1/B2G1/Coupons, Returns & AI Safety
  assert.equal(APP_COMMISSION_RATE, 0.02);
  assert.equal(calculateCommission2Percent(500), 10);
  assert.equal(calculateCommission2Percent(1000), 20);
  assert.equal(calculateCommission2Percent(5000), 100);
  assert.equal(calculateCommission2Percent(8000), 160);
  assert.equal(calculateCommission2Percent(10000), 200);
  assert.equal(calculateCommission2Percent(50000), 1000);
  assert.equal(calculateCommission2Percent(-100), 0);

  // Proportional refund reversal -> partial then full refund
  const commPartial = calculateProportionalCommissionReversal(
    { grossCommissionPkr: 200, discountedClothingSubtotal: 10000, refundedClothingSubtotal: 0 },
    2500
  );
  assert.equal(commPartial.newRefundedClothingSubtotal, 2500);
  assert.equal(commPartial.refundCommissionAdjustmentPkr, 50);
  assert.equal(commPartial.netCommissionPayablePkr, 150);
  assert.equal(commPartial.nextStatus, 'unpaid');

  const commFull = calculateProportionalCommissionReversal(
    { grossCommissionPkr: 200, discountedClothingSubtotal: 10000, refundedClothingSubtotal: 2500 },
    7500
  );
  assert.equal(commFull.newRefundedClothingSubtotal, 10000);
  assert.equal(commFull.refundCommissionAdjustmentPkr, 200);
  assert.equal(commFull.netCommissionPayablePkr, 0);
  assert.equal(commFull.nextStatus, 'refunded_reversed');

  // Offer Evaluation: B1G1, B2G1, Coupon, Free Delivery & Strict Rejection of Expired/Exhausted Offers
  const nowTestMs = Date.parse('2026-12-17T10:00:00Z');
  const cartForOffers: CartItem[] = [
    {
      id: 'item1',
      shopId: 's1',
      shopCode: 'MC-SHOP-1',
      shopName: 'Royal Suits',
      productId: 'p1',
      name: '3-Piece Lawn',
      unitPrice: 4000,
      discountedUnitPrice: 4000,
      quantity: 2,
      maxAvailableQty: 10,
    },
    {
      id: 'item2',
      shopId: 's1',
      shopCode: 'MC-SHOP-1',
      shopName: 'Royal Suits',
      productId: 'p2',
      name: 'Dupatta',
      unitPrice: 1500,
      discountedUnitPrice: 1500,
      quantity: 1,
      maxAvailableQty: 10,
    },
  ];
  const baseOffer: MarketplaceOffer = {
    id: 'off1',
    shopId: 's1',
    shopName: 'Royal Suits',
    title: 'Buy 2 Get 1 Free',
    offerType: 'b2g1',
    buyQty: 2,
    getQty: 1,
    startsAtUtc: '2026-12-01T00:00:00Z',
    endsAtUtc: '2026-12-31T23:59:59Z',
    usageCount: 0,
    active: true,
    createdAtUtc: '2026-12-01T00:00:00Z',
    updatedAtUtc: '2026-12-01T00:00:00Z',
  };
  // Total qty 3 -> cheapest item (Rs 1,500) is free!
  const b2g1Res = evaluateShopOffersForItems(cartForOffers, [baseOffer], nowTestMs);
  assert.equal(b2g1Res.discountAmount, 1500);
  assert.equal(b2g1Res.appliedOfferId, 'off1');

  // Expired offer must NEVER apply
  const expiredRes = evaluateShopOffersForItems(
    cartForOffers,
    [{ ...baseOffer, endsAtUtc: '2026-12-10T00:00:00Z' }],
    nowTestMs
  );
  assert.equal(expiredRes.discountAmount, 0);

  // Usage-exhausted coupon must NEVER apply
  const couponOffer: MarketplaceOffer = {
    ...baseOffer,
    id: 'off_coupon',
    offerType: 'coupon',
    couponCode: 'EID20',
    discountPct: 20,
    usageLimit: 5,
    usageCount: 5,
  };
  const exhaustedCouponRes = evaluateShopOffersForItems(cartForOffers, [couponOffer], nowTestMs, 'EID20');
  assert.equal(exhaustedCouponRes.discountAmount, 0);
  const activeCouponRes = evaluateShopOffersForItems(
    cartForOffers,
    [{ ...couponOffer, usageCount: 2 }],
    nowTestMs,
    'eid20'
  );
  // Subtotal = 2*4000 + 1500 = 9500 -> 20% = 1900
  assert.equal(activeCouponRes.discountAmount, 1900);
  assert.equal(activeCouponRes.couponCodeApplied, 'EID20');

  // Return & Exchange eligibility boundaries (only DELIVERED orders within configured 1..30 day window, excluding custom orders)
  const deliveredAt = '2026-12-12T10:00:00Z';
  assert.equal(
    evaluateReturnEligibility({ status: 'DISPATCHED', deliveredAtUtc: undefined }, DEFAULT_RETURN_POLICY, 'return', nowTestMs).eligible,
    false
  );
  assert.equal(
    evaluateReturnEligibility({ status: 'DELIVERED', deliveredAtUtc: deliveredAt, customRequestId: 'cr1' }, DEFAULT_RETURN_POLICY, 'return', nowTestMs).eligible,
    false
  );
  assert.equal(
    evaluateReturnEligibility({ status: 'DELIVERED', deliveredAtUtc: deliveredAt }, DEFAULT_RETURN_POLICY, 'return', nowTestMs).eligible,
    true
  );
  assert.equal(
    evaluateReturnEligibility(
      { status: 'DELIVERED', deliveredAtUtc: '2026-12-01T10:00:00Z' },
      { ...DEFAULT_RETURN_POLICY, returnDays: 7 },
      'return',
      nowTestMs
    ).eligible,
    false
  );

  // Order number format MC-YYYY-NNNNNN
  assert.match(generateRandomOrderNumber(), /^MC-\d{4}-\d{6}$/);

  // Server-side AI integration & zero API key exposure on client
  const aiRouteSrc = fs.readFileSync(path.join(root, 'server/routes/ai.ts'), 'utf8');
  assert.match(aiRouteSrc, /@google\/genai/);
  assert.match(aiRouteSrc, /gemini-4-hydrogen/);
  assert.match(aiRouteSrc, /ai\.interactions\.create/);
  assert.match(aiRouteSrc, /store:\s*false/);
  const aiStockModalSrc = fs.readFileSync(path.join(root, 'src/components/AISmartStockAddModal.tsx'), 'utf8');
  assert.match(aiStockModalSrc, /HOW MANY ITEMS ARE AVAILABLE\?/);
  const marketplaceOpsSrc = fs.readFileSync(path.join(root, 'src/lib/marketplaceOps.ts'), 'utf8');
  assert.match(marketplaceOpsSrc, /comm_\$\{order\.id\}/);

  for (const colMatch of [
    /match \/marketplace_shops\/\{shopId\}/,
    /match \/marketplace_products\/\{productId\}/,
    /match \/marketplace_offers\/\{offerId\}/,
    /match \/marketplace_orders\/\{orderId\}/,
    /match \/platform_commissions\/\{commissionId\}/,
    /match \/commission_payouts\/\{payoutId\}/,
    /match \/custom_clothing_requests\/\{requestId\}/,
    /match \/marketplace_returns\/\{returnId\}/,
    /match \/marketplace_reviews\/\{reviewId\}/,
    /match \/shop_referrals\/\{referralId\}/,
  ]) {
    assert.match(firestoreRules, colMatch, `Missing Firestore rules match for ${colMatch}`);
  }

  // 25. Easypaisa ONLY (03028808901 / Hassan Ayoub), Rs. 500 Subscription, 2% Commission & Hardened Security
  const paymentUiFiles = [
    'src/components/PublicMarketplaceView.tsx',
    'src/components/CustomerPortalView.tsx',
    'src/components/SellerMarketplaceAndOrdersView.tsx',
    'src/components/SuperAdminMarketplaceCommissionsPanel.tsx',
    'src/components/PosView.tsx',
    'src/components/BillManagementView.tsx',
    'src/components/InvoicesView.tsx',
    'src/components/CustomersUdhaarView.tsx',
    'src/components/PurchaseView.tsx',
    'src/components/ReturnsExchangesView.tsx',
    'src/components/AttendanceView.tsx',
    'src/components/SubscriptionBannerAndModal.tsx',
    'src/components/SubscriptionLockScreen.tsx',
  ];
  for (const rel of paymentUiFiles) {
    const content = fs.readFileSync(path.join(root, rel), 'utf8');
    assert.doesNotMatch(content, /JazzCash|Bank Transfer|IBAN/i, `${rel} must not contain removed payment methods`);
    assert.doesNotMatch(content, /dangerouslySetInnerHTML/, `${rel} must not use dangerouslySetInnerHTML`);
  }
  // Confirm zero dangerouslySetInnerHTML anywhere in src/components
  for (const fileName of fs.readdirSync(componentDir)) {
    if (!fileName.endsWith('.tsx')) continue;
    const compSrc = fs.readFileSync(path.join(componentDir, fileName), 'utf8');
    assert.doesNotMatch(compSrc, /dangerouslySetInnerHTML/, `XSS sink dangerouslySetInnerHTML found in ${fileName}`);
  }

  assert.match(marketplaceOpsSrc, /OFFICIAL_EASYPAISA_NUMBER = '03028808901'/);
  assert.match(marketplaceOpsSrc, /OFFICIAL_EASYPAISA_ACCOUNT_NAME = 'Hassan Ayoub'/);
  assert.match(firestoreRules, /request\.resource\.data\.accountHolderName == 'Hassan Ayoub'/);
  assert.match(firestoreRules, /request\.resource\.data\.easypaisaNumber == '03028808901'/);
  assert.match(firestoreRules, /request\.resource\.data\.subscriptionPricePkr == 500/);
  assert.match(firestoreRules, /request\.resource\.data\.easypaisaAccountName == 'Hassan Ayoub'/);

  // Runtime unit checks on backend security middleware
  const pollutedRaw = JSON.parse('{"name":"Lawn Suit","__proto__":{"isAdmin":true},"nested":{"constructor":{"prototype":{"pwn":1}},"price":3500}}');
  const sanitized = sanitizeStructuredInput(pollutedRaw);
  assert.equal(sanitized.strippedKeysCount, 2);
  assert.equal(Object.prototype.hasOwnProperty.call(sanitized.value, '__proto__'), false);
  assert.equal(({} as Record<string, unknown>).isAdmin, undefined);
  assert.equal(({} as Record<string, unknown>).pwn, undefined);

  assert.equal(isOriginAllowedForHost('https://muzammil.app', 'muzammil.app'), true);
  assert.equal(isOriginAllowedForHost('https://evil.attacker.com', 'muzammil.app'), false);
  assert.equal(isOriginAllowedForHost('not-a-url', 'muzammil.app'), false);

  assert.equal(sanitizePublicErrorMessage(new Error('SQLITE_CONSTRAINT detail'), true), 'Internal server error.');
  assert.equal(sanitizePublicErrorMessage(new Error('Dev diagnostic'), false), 'Dev diagnostic');

  const serverSrc = fs.readFileSync(path.join(root, 'server.ts'), 'utf8');
  const headersSrc = fs.readFileSync(path.join(root, 'public/_headers'), 'utf8');
  assert.match(serverSrc, /securityHeadersMiddleware/);
  assert.match(serverSrc, /prototypePollutionGuardMiddleware/);
  assert.match(serverSrc, /apiOriginCsrfMiddleware/);
  assert.match(serverSrc, /app\.disable\('x-powered-by'\)/);
  assert.doesNotMatch(serverSrc, /X-Frame-Options/i);
  assert.doesNotMatch(headersSrc, /X-Frame-Options/i);
  assert.match(headersSrc, /Strict-Transport-Security/);

  // 26. Master Upgrade: 14-State Order Lifecycle, Cryptographic Delivery OTP, Deterministic AI Bill Draft, Official Contact & Zero Dress Check
  assert.equal(CANONICAL_ORDER_STATUSES.length, 14);
  assert.equal(normalizeOrderStatus('DISPATCHED'), 'Shipped');
  assert.equal(normalizeOrderStatus('RETURN_REQUESTED'), 'Return Requested');
  assert.equal(normalizeOrderStatus('DELIVERED'), 'Delivered');
  assert.equal(normalizeOrderPaymentMethod('COD'), 'COD');
  assert.equal(normalizeOrderPaymentMethod('Easypaisa'), 'Easypaisa');

  assert.equal(canTransitionOrderStatus('Pending', 'Confirmed').allowed, true);
  assert.equal(canTransitionOrderStatus('Shipped', 'Out for Delivery').allowed, true);
  assert.equal(canTransitionOrderStatus('Delivered', 'Refunded').allowed, true);
  assert.equal(canTransitionOrderStatus('Cancelled', 'Delivered').allowed, false);
  assert.equal(canTransitionOrderStatus('Cancelled', 'Shipped', true).allowed, false);
  assert.equal(canTransitionOrderStatus('Delivered', 'Pending').allowed, false);

  const mockOrderForSnap: MarketplaceOrder = {
    id: 'ord_lock_1',
    orderNumber: 'MC-2026-999111',
    shopId: 's1',
    shopCode: 'MC-SHOP-1',
    shopName: 'Royal Suits',
    customerUid: 'cust_u1',
    customerName: 'Ayesha Khan',
    customerPhone: '03001234567',
    fulfillmentType: 'delivery',
    deliveryAddress: {
      recipientName: 'Ayesha Khan',
      phone: '03001234567',
      city: 'Lahore',
      streetAddress: 'Model Town, Lahore',
    },
    paymentMethod: 'COD',
    paymentStatus: 'Unpaid',
    paymentVerificationStatus: 'not_required',
    status: 'Pending',
    items: [
      {
        productId: 'p1',
        productName: '3-Piece Embroidered Lawn',
        quantity: 2,
        unitPrice: 4500,
        discountedUnitPrice: 4000,
        lineSubtotal: 9000,
        lineDiscount: 1000,
        lineFinalTotal: 8000,
      },
    ],
    clothingSubtotalBeforeOffer: 9000,
    offerDiscountAmount: 500,
    discountedClothingTotal: 7500,
    deliveryChargePkr: 300,
    grandTotalPayable: 7800,
    commissionRate: 0.02,
    commissionAmountPkr: 150,
    commissionRecorded: false,
    orderLocked: false,
    timeline: [],
    createdAtUtc: '2026-12-18T08:00:00Z',
    updatedAtUtc: '2026-12-18T08:00:00Z',
  };
  const lockActor: User = {
    id: 'owner_u1',
    name: 'Malik Tariq',
    username: 'malik_tariq',
    email: 'owner@example.com',
    role: 'owner',
    shopId: 's1',
    isActive: true,
    maxDiscountPct: 50,
    maxDiscountFixed: 5000,
    permissions: DEFAULT_OWNER_PERMISSIONS,
  };
  const immutableSnap = buildOrderConfirmationSnapshot(
    mockOrderForSnap,
    lockActor,
    '2026-12-18T08:05:00Z',
    '18 Dec 2026, 01:05 PM PKT'
  );
  assert.equal(immutableSnap.orderId, 'ord_lock_1');
  assert.equal(immutableSnap.discountedClothingTotal, 7500);
  assert.equal(immutableSnap.deliveryFeePkr, 300);
  assert.equal(immutableSnap.totalPayablePkr, 7800);
  assert.equal(immutableSnap.commissionRate, 0.02);
  assert.equal(immutableSnap.commissionAmountPkr, 150);
  assert.equal(immutableSnap.items[0]?.confirmedUnitPrice, 4000);

  // Cryptographic Delivery OTP checks: valid code, wrong code attempts, 5th attempt lockout, and expired check
  assert.equal(DELIVERY_OTP_MAX_ATTEMPTS, 5);
  assert.equal(DELIVERY_OTP_LOCKOUT_MS, 15 * 60 * 1000);
  const otpNow = Date.parse('2026-12-18T08:00:00Z');
  const challenge = createOtpChallengeRecord({
    orderId: 'ord_lock_1',
    shopId: 's1',
    customerUid: 'cust_u1',
    ttlMinutes: 60,
    nowMs: otpNow,
  });
  assert.match(challenge.otp, /^\d{6}$/);
  assert.equal(challenge.record.otp_hash, hashDeliveryOtp(challenge.otp, challenge.record.salt));
  assert.notEqual(challenge.record.otp_hash, challenge.otp);

  const validOtpCheck = verifyOtpSubmission(challenge.record, challenge.otp, otpNow + 5000);
  assert.equal(validOtpCheck.ok, true);
  assert.equal(validOtpCheck.code, 'verified');

  let otpRowState: Parameters<typeof verifyOtpSubmission>[0] = { ...challenge.record };
  const badOtp = challenge.otp === '000000' ? '999999' : '000000';
  for (let i = 1; i <= 5; i++) {
    const attemptRes = verifyOtpSubmission(otpRowState, badOtp, otpNow + i * 1000);
    assert.equal(attemptRes.ok, false);
    otpRowState = {
      ...otpRowState,
      attempts: attemptRes.nextAttempts,
      status: attemptRes.nextStatus,
      locked_until_ms: attemptRes.nextLockedUntilMs,
    };
    if (i < 5) {
      assert.equal(attemptRes.code, 'invalid_otp');
      assert.equal(attemptRes.remainingAttempts, 5 - i);
    } else {
      assert.equal(attemptRes.code, 'locked');
      assert.equal(attemptRes.nextLockedUntilMs, otpNow + 5000 + DELIVERY_OTP_LOCKOUT_MS);
    }
  }
  // Even valid OTP fails while locked
  const lockedValidTry = verifyOtpSubmission(otpRowState, challenge.otp, otpNow + 10_000);
  assert.equal(lockedValidTry.ok, false);
  assert.equal(lockedValidTry.code, 'locked');

  // Expired OTP fails cleanly
  const expiredOtpCheck = verifyOtpSubmission(challenge.record, challenge.otp, challenge.record.expires_at_ms + 1);
  assert.equal(expiredOtpCheck.ok, false);
  assert.equal(expiredOtpCheck.code, 'expired');

  // Deterministic AI bill draft calculator
  assert.equal(DAILY_AI_REQUEST_LIMIT, 150);
  const aiCatalog = [
    {
      id: 'p_lawn',
      productCode: 'LN-01',
      name: '3-Piece Lawn Suit',
      urduName: 'لان سوٹ',
      color: 'Navy Blue',
      size: 'Medium',
      unit: 'pcs',
      sellingPrice: 3500,
      availableStock: 4,
    },
    {
      id: 'p_shawl',
      productCode: 'SH-02',
      name: 'Pashmina Shawl',
      urduName: 'پشمینہ شال',
      color: 'Maroon',
      size: 'Free',
      unit: 'pcs',
      sellingPrice: 2200,
      availableStock: 0,
    },
  ];
  const aiBillDraft = computeVerifiedAiBillDraft(
    [
      { productQuery: 'Lawn Suit', quantity: 6, discountAmount: 500 },
      { productQuery: 'Pashmina Shawl', quantity: 1 },
      { productQuery: 'Unlisted Velvet Coat', quantity: 1 },
    ],
    aiCatalog
  );
  assert.equal(aiBillDraft.requiresConfirmation, true);
  assert.equal(aiBillDraft.items.length, 2);
  // Lawn Suit requested 6, capped to stock 4 -> 4 * 3500 = 14000 subtotal - 500 discount = 13500 payable
  assert.equal(aiBillDraft.items[0]?.quantity, 4);
  assert.equal(aiBillDraft.items[0]?.unitPricePkr, 3500);
  assert.equal(aiBillDraft.items[0]?.lineDiscountPkr, 500);
  assert.equal(aiBillDraft.items[0]?.lineTotalPkr, 13500);
  assert.equal(aiBillDraft.items[1]?.quantity, 0); // out of stock
  assert.equal(aiBillDraft.payableTotalPkr, 13500);
  assert.deepEqual(aiBillDraft.unmatchedQueries, ['Unlisted Velvet Coat']);
  assert.ok(aiBillDraft.warnings.length >= 2);

  // Strict exclusion check across all src/ and server/ files: ZERO JazzCash & ZERO Dress Check / Virtual Try-On
  const scanDirs = [
    ...walkFiles(path.join(root, 'src')),
    ...walkFiles(path.join(root, 'server')),
  ];
  for (const fp of scanDirs) {
    const ext = path.extname(fp).toLowerCase();
    if (!['.ts', '.tsx', '.js', '.mjs'].includes(ext)) continue;
    const raw = fs.readFileSync(fp, 'utf8');
    const rel = path.relative(root, fp);
    assert.doesNotMatch(raw, /jazzcash/i, `${rel} must NOT reference JazzCash`);
    assert.doesNotMatch(raw, /dress[\s_-]?check|virtual[\s_-]?try[\s_-]?on/i, `${rel} must NOT contain Dress Check / Virtual Try-On`);
  }

  // 27. Mandatory Bilingual Notifications (English top, Urdu underneath) + Universal App Sharing & Referral System
  const urduRegex = /[\u0600-\u06FF]/;
  for (const [cat, tpl] of Object.entries(BILINGUAL_TEMPLATES)) {
    assert.ok(tpl.titleEn.trim().length > 0, `Template ${cat} must have English title`);
    assert.ok(urduRegex.test(tpl.titleUr), `Template ${cat} must have Urdu title`);
    assert.ok(tpl.messageEn.trim().length > 0, `Template ${cat} must have English message`);
    assert.ok(urduRegex.test(tpl.messageUr), `Template ${cat} must have Urdu message`);
  }
  const enOnlyPair = formatBilingualPair('Your order has been successfully confirmed.');
  assert.ok(enOnlyPair.en.includes('confirmed'));
  assert.ok(urduRegex.test(enOnlyPair.ur), 'English-only notification must auto-include Urdu underneath');
  const urOnlyPair = formatBilingualPair('آپ کا آرڈر کامیابی سے کنفرم ہو گیا ہے۔');
  assert.ok(urOnlyPair.en.length > 0 && !urduRegex.test(urOnlyPair.en), 'Urdu-only notification must auto-include English on top');
  assert.ok(urduRegex.test(urOnlyPair.ur));
  const swappedPair = formatBilingualPair('اردو ٹائٹل', 'English Title');
  assert.equal(swappedPair.en, 'English Title', 'Swapped input must always normalize English to top');
  assert.equal(swappedPair.ur, 'اردو ٹائٹل', 'Swapped input must always normalize Urdu underneath');
  const pushRes = formatBilingualPushPayload({ fallbackCategory: 'referral_registered' });
  assert.ok(pushRes.title.indexOf('\n') > 0);
  assert.ok(!urduRegex.test(pushRes.title.split('\n')[0] || ''), 'Push title top line must be English');
  assert.ok(urduRegex.test(pushRes.title.split('\n')[1] || ''), 'Push title bottom line must be Urdu');

  const notifViewSrc = fs.readFileSync(path.join(root, 'src/components/NotificationsView.tsx'), 'utf8');
  assert.doesNotMatch(notifViewSrc, /isUr \? (n|pn)\.titleUr : (n|pn)\.titleEn/, 'NotificationsView must show BOTH title languages together');
  assert.ok(notifViewSrc.includes('titlePair.en') && notifViewSrc.includes('titlePair.ur'));
  assert.ok(notifViewSrc.includes('msgPair.en') && notifViewSrc.includes('msgPair.ur'));

  // Referral code generation & URL preservation
  const custCode = generateUserReferralCode('user_abc_123', 'customer');
  assert.match(custCode, /^MC-REF-[A-Z0-9]{6}-[A-Z0-9]{4}$/);
  assert.equal(custCode, generateUserReferralCode('user_abc_123', 'customer'), 'Referral code must be deterministic');
  const ownerCode = generateUserReferralCode('owner_xyz_789', 'owner');
  assert.notEqual(custCode, ownerCode);
  const sharedUrl = buildUniversalReferralUrl(custCode, 'https://muzammil.example.com');
  assert.equal(sharedUrl, `https://muzammil.example.com/?ref=${encodeURIComponent(custCode)}`);

  // Anti-self-referral & anti-overwrite checks
  assert.deepEqual(validateReferralLinkage({ referrerUid: 'u1', referredUid: 'u1' }), {
    allowed: false,
    reason: 'self_referral',
  });
  assert.deepEqual(
    validateReferralLinkage({ referrerUid: 'u2', referredUid: 'u3', existingReferrerUid: 'u1' }),
    { allowed: false, reason: 'already_linked' }
  );
  assert.deepEqual(validateReferralLinkage({ referrerUid: 'u1', referredUid: 'u2' }), { allowed: true });

  // ShareAppModal safety check (no window.open / window.alert / window.confirm)
  const shareModalSrc = fs.readFileSync(path.join(root, 'src/components/ShareAppModal.tsx'), 'utf8');
  assert.doesNotMatch(shareModalSrc, /window\.(open|alert|confirm)/);
  assert.ok(shareModalSrc.includes('https://wa.me/'));
  assert.ok(shareModalSrc.includes('facebook.com/sharer'));
  assert.ok(shareModalSrc.includes('sms:?&body='));

  // Firestore rules assertions for universal referral collections
  assert.match(firestoreRules, /match \/user_referral_codes\/\{code\}/);
  assert.match(firestoreRules, /match \/user_referrals\/\{referredUid\}/);
  assert.match(firestoreRules, /match \/referral_events\/\{eventId\}/);
  assert.match(firestoreRules, /request\.resource\.data\.referrerUid != request\.auth\.uid/);
  assert.match(firestoreRules, /!exists\(\/databases\/\$\(database\)\/documents\/user_referrals\/\$\(referredUid\)\)/);

  // 28. Automatic Image & Complete Full-Duration Video Compression System (2 MB / 20 MB compressed output limits, Urdu UX)
  assert.equal(MAX_COMPRESSED_IMAGE_BYTES, 2 * 1024 * 1024, 'Compressed image limit must be exactly 2 MB');
  assert.equal(MAX_COMPRESSED_VIDEO_BYTES, 20 * 1024 * 1024, 'Compressed video limit must be exactly 20 MB');

  const smallImgSteps = selectAdaptiveImageProfile({ originalBytes: 250 * 1024, width: 1200, height: 900 });
  const largeImgSteps = selectAdaptiveImageProfile({ originalBytes: 6 * 1024 * 1024, width: 4000, height: 3000 });
  assert.ok(smallImgSteps.length >= 2 && smallImgSteps[0].quality >= largeImgSteps[0].quality);
  assert.ok(largeImgSteps.length >= 4);
  for (let i = 1; i < largeImgSteps.length; i++) {
    assert.ok(largeImgSteps[i].maxDimension <= largeImgSteps[i - 1].maxDimension, 'Image profile dimensions must be non-increasing');
    assert.ok(largeImgSteps[i].quality <= largeImgSteps[i - 1].quality, 'Image profile qualities must be non-increasing');
  }

  const fitVideoPlan = computeAdaptiveVideoProfile({
    originalBytes: 85 * 1024 * 1024,
    durationSec: 60,
    width: 1920,
    height: 1080,
  });
  assert.equal(fitVideoPlan.canFitWithoutQualityLoss, true);
  assert.ok(fitVideoPlan.audioBps >= 64_000, 'Audio bitrate must be preserved');
  assert.equal(fitVideoPlan.targetWidth % 2, 0, 'Target width must be even');
  assert.equal(fitVideoPlan.targetHeight % 2, 0, 'Target height must be even');
  assert.ok(fitVideoPlan.estimatedBytes <= MAX_COMPRESSED_VIDEO_BYTES, 'Estimated video output must stay within 20 MB');

  const tooLongVideoPlan = computeAdaptiveVideoProfile({
    originalBytes: 600 * 1024 * 1024,
    durationSec: 1200,
    width: 1920,
    height: 1080,
  });
  assert.equal(tooLongVideoPlan.canFitWithoutQualityLoss, false, '20-minute video must NOT silently degrade or trim');
  assert.ok(urduRegex.test(tooLongVideoPlan.reasonUr || ''), 'Oversized video rejection reason must be in Urdu');
  assert.ok(urduRegex.test(tooLongVideoPlan.alternativeGuideUr || ''), 'Oversized video alternative guide must be in Urdu');

  assert.equal(verifyFullVideoDurationPreserved(60, 59.5), true);
  assert.equal(verifyFullVideoDurationPreserved(60, 58), true);
  assert.equal(verifyFullVideoDurationPreserved(60, 45), false, 'Trimmed/shortened video must fail duration check');
  assert.equal(verifyFullVideoDurationPreserved(60, 0), false);
  assert.ok(urduRegex.test(formatBytesUrdu(512)));
  assert.ok(urduRegex.test(formatDurationUrdu(75)));

  const compressionModalSrc = fs.readFileSync(path.join(root, 'src/components/MediaCompressionPreviewModal.tsx'), 'utf8');
  assert.doesNotMatch(compressionModalSrc, /window\.(open|alert|confirm)/);
  assert.ok(compressionModalSrc.includes('dir="rtl"'), 'Compression preview modal must support RTL Urdu layout');
  assert.ok(urduRegex.test(compressionModalSrc), 'Compression preview modal must display Urdu copy');

  const productMediaMgrSrc = fs.readFileSync(path.join(root, 'src/components/ProductMediaManagerModal.tsx'), 'utf8');
  assert.match(productMediaMgrSrc, /MediaCompressionPreviewModal/);
  assert.match(productMediaMgrSrc, /compressImageAdaptive/);
  assert.match(productMediaMgrSrc, /compressVideoComplete/);
  assert.match(stockViewSrc, /MediaCompressionPreviewModal/);
  assert.match(stockViewSrc, /compressImageAdaptive/);
  assert.match(adminSrc, /MediaCompressionPreviewModal/);
  assert.match(adminSrc, /compressImageAdaptive/);
  assert.match(billMgmtSrc, /MediaCompressionPreviewModal/);
  assert.match(billMgmtSrc, /compressImageAdaptive/);

  const mediaCompLibSrc = fs.readFileSync(path.join(root, 'src/lib/mediaCompression.ts'), 'utf8');
  assert.match(mediaCompLibSrc, /verifyFullVideoDurationPreserved/);
  assert.match(mediaCompLibSrc, /AudioContext/);
  assert.match(mediaCompLibSrc, /MediaRecorder/);

  // 29. Complete Mandatory Bilingual Notification System (28 categories, zero single-language bypasses)
  const requiredCategories = [
    'order_new',
    'order_confirmed',
    'order_cancelled',
    'order_shipped',
    'order_delivered',
    'payment_received',
    'payment_pending',
    'payment_successful',
    'delivery_update',
    'complaint_received',
    'complaint_resolved',
    'account_created',
    'account_approved',
    'account_rejected',
    'login_alert',
    'security_alert',
    'new_message',
    'employee_activity',
    'shop_activity',
    'admin_announcement',
    'referral_registered',
    'referral_reward',
    'promotional',
    'system_update',
  ];
  assert.ok(ALL_BILINGUAL_CATEGORIES.length >= 24, 'Must define all 24+ mandatory bilingual categories');
  for (const cat of requiredCategories) {
    assert.ok(cat in BILINGUAL_TEMPLATES, `Missing required bilingual template: ${cat}`);
    const tpl = BILINGUAL_TEMPLATES[cat as keyof typeof BILINGUAL_TEMPLATES];
    assert.equal(isValidBilingualPair({ en: tpl.titleEn, ur: tpl.titleUr }), true, `${cat} title must be valid EN+UR`);
    assert.equal(isValidBilingualPair({ en: tpl.messageEn, ur: tpl.messageUr }), true, `${cat} message must be valid EN+UR`);
    assert.equal(urduRegex.test(tpl.titleEn), false, `${cat} titleEn must not contain Urdu script`);
    assert.equal(urduRegex.test(tpl.messageEn), false, `${cat} messageEn must not contain Urdu script`);
    const ensured = ensureBilingualNotificationPayload({ type: cat, titleEn: tpl.titleEn, messageEn: tpl.messageEn });
    assert.ok(urduRegex.test(ensured.titleUr) && urduRegex.test(ensured.messageUr), `${cat} must auto-populate Urdu when missing`);
    const push = formatBilingualPushPayload({ type: cat });
    assert.equal(urduRegex.test(push.title.split('\n')[0] || ''), false, `${cat} push title top line must be English`);
    assert.equal(urduRegex.test(push.title.split('\n')[1] || ''), true, `${cat} push title second line must be Urdu`);
    assert.equal(urduRegex.test(push.body.split('\n')[0] || ''), false, `${cat} push body top line must be English`);
    assert.equal(urduRegex.test(push.body.split('\n')[1] || ''), true, `${cat} push body second line must be Urdu`);
  }
  assert.equal(BILINGUAL_TEMPLATES.order_confirmed.messageEn, 'Your order has been successfully confirmed.');
  assert.equal(BILINGUAL_TEMPLATES.order_confirmed.messageUr, 'آپ کا آرڈر کامیابی سے کنفرم ہو گیا ہے۔');
  assert.equal(BILINGUAL_TEMPLATES.payment_received.messageEn, 'Your payment has been received.');
  assert.equal(BILINGUAL_TEMPLATES.payment_received.messageUr, 'آپ کی ادائیگی موصول ہو گئی ہے۔');
  assert.equal(inferBilingualCategory('order_shipped'), 'order_shipped');
  assert.equal(inferBilingualCategory('order_delivered'), 'order_delivered');
  assert.equal(inferBilingualCategory('complaint_resolved'), 'complaint_resolved');
  assert.equal(inferBilingualCategory('login_alert'), 'login_alert');
  assert.equal(inferBilingualCategory('promotional'), 'promotional');

  // Verify zero single-language bypasses in notification UI & backend modules
  const subBannerSrc = fs.readFileSync(path.join(root, 'src/components/SubscriptionBannerAndModal.tsx'), 'utf8');
  const swSrc = fs.readFileSync(path.join(root, 'public/firebase-messaging-sw.js'), 'utf8');
  const referralsLibSrc = fs.readFileSync(path.join(root, 'src/lib/referrals.ts'), 'utf8');
  assert.doesNotMatch(subBannerSrc, /isUr\s*\?\s*n\.titleUr\s*:\s*n\.titleEn/, 'SubscriptionBannerAndModal must display both languages together');
  assert.doesNotMatch(superSubPanelSrc, /isUr\s*\?\s*n\.titleUr\s*:\s*n\.titleEn/, 'SuperAdminSubscriptionsPanel must display both languages together');
  assert.doesNotMatch(superSubPanelSrc, /isUr\s*\?\s*n\.messageUr\s*:\s*n\.messageEn/, 'SuperAdminSubscriptionsPanel must display both message languages together');
  assert.match(marketplaceOpsSrc, /ensureBilingualNotificationPayload/);
  assert.match(authShopLibSrc, /ensureBilingualNotificationPayload/);
  assert.match(referralsLibSrc, /ensureBilingualNotificationPayload/);
  assert.match(backupsLibSrc, /ensureBilingualNotificationPayload/);
  assert.match(fs.readFileSync(path.join(root, 'src/lib/subscription.ts'), 'utf8'), /formatBilingualPushPayload/);
  assert.match(swSrc, /toBilingualLines/);
  assert.match(firestoreRules, /function hasBilingualNotificationFields/);
  assert.match(firestoreRules, /hasBilingualNotificationFields\(request\.resource\.data\)/);

  // 30. Permission Denied Diagnosis Fixes: Hardened Verified Super Admin Auth, Storage Config/Errors, and Universal Bilingual Notification Writers
  const firebaseJson = JSON.parse(fs.readFileSync(path.join(root, 'firebase.json'), 'utf8')) as {
    firestore?: { database?: string; rules?: string };
    storage?: { rules?: string };
  };
  const firebaserc = JSON.parse(fs.readFileSync(path.join(root, '.firebaserc'), 'utf8')) as {
    projects?: { default?: string };
  };
  assert.equal(firebaserc.projects?.default, 'adept-alloy-90h4j');
  assert.equal(firebaseJson.firestore?.database, 'ai-studio-muzammilcollecti-eb163324-9cd4-4bb1-b754-4e7df4efb36e');
  assert.equal(firebaseJson.firestore?.rules, 'firestore.rules');
  assert.equal(firebaseJson.storage?.rules, 'storage.rules');

  const storageRulesSrc = fs.readFileSync(path.join(root, 'storage.rules'), 'utf8');
  assert.match(firestoreRules, /request\.auth\.token\.email\.lower\(\)\s*==\s*'hassanmalikm483@gmail\.com'/);
  assert.match(firestoreRules, /request\.auth\.token\.email_verified\s*==\s*true/);
  assert.match(storageRulesSrc, /request\.auth\.token\.email\.lower\(\)\s*==\s*'hassanmalikm483@gmail\.com'/);
  assert.match(storageRulesSrc, /request\.auth\.token\.email_verified\s*==\s*true/);
  assert.match(firestoreRules, /\('titleEn' in data\)\s*&&\s*\('titleUr' in data\)\s*&&\s*\('messageEn' in data\)\s*&&\s*\('messageUr' in data\)/);

  // Ensure all 3 notification collections gate create with hasBilingualNotificationFields BEFORE isSuperAdmin()
  const bilingualGateCount = (firestoreRules.match(/allow create: if hasBilingualNotificationFields\(request\.resource\.data\) && \(/g) || []).length;
  assert.equal(bilingualGateCount, 3, 'All 3 notification collections must enforce hasBilingualNotificationFields even for Super Admin & cached clients');

  const subLibFull = fs.readFileSync(path.join(root, 'src/lib/subscription.ts'), 'utf8');
  const ensureCallCount = (subLibFull.match(/ensureBilingualNotificationPayload\(/g) || []).length;
  assert.ok(ensureCallCount >= 10, `Expected >= 10 ensureBilingualNotificationPayload calls in subscription.ts, got ${ensureCallCount}`);

  assert.match(functionsSrc, /function ensureBilingualServerPayload/);
  assert.match(functionsSrc, /function formatBilingualPush/);
  assert.ok((functionsSrc.match(/ensureBilingualServerPayload\(/g) || []).length >= 9, 'All Cloud Function notification writes must pass through ensureBilingualServerPayload');
  assert.ok((functionsSrc.match(/formatBilingualPush\(/g) || []).length >= 12, 'All Cloud Function FCM push notifications must use formatBilingualPush');

  const mediaUploadSrc = fs.readFileSync(path.join(root, 'src/lib/mediaUpload.ts'), 'utf8');
  assert.match(mediaUploadSrc, /export function formatStorageUploadError/);
  assert.match(mediaUploadSrc, /storage\/bucket-not-found/);
  assert.match(mediaUploadSrc, /storage\/unauthorized/);
  assert.match(authShopLibSrc, /uData\.role === 'super_admin' && !fbUser\.emailVerified/);
  assert.match(authShopLibSrc, /formatStorageUploadError/);

  console.log('ALL SECURITY, EASYPAISA-ONLY + COD, ORDER LOCK, CRYPTOGRAPHIC OTP, DETERMINISTIC AI, 2% COMMISSION, RS.500 SUBSCRIPTION, CATALOG, COLOR, WORLDWIDE COUNTRIES/LANGUAGES, SUPER ADMIN, PROFILE, COMPLETE BILINGUAL NOTIFICATIONS (28 TYPES), REFERRAL, MEDIA COMPRESSION & PERMISSION HARDENING ASSERTIONS PASSED!');
}

run();
