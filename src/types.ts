export type SupportedLanguageCode =
  | 'en'
  | 'ur'
  | 'ar'
  | 'ar-SA'
  | 'hi'
  | 'bn'
  | 'pa'
  | 'ps'
  | 'fa'
  | 'tr'
  | 'zh-CN'
  | 'zh-TW'
  | 'ja'
  | 'ko'
  | 'fr'
  | 'de'
  | 'es'
  | 'pt'
  | 'it'
  | 'ru'
  | 'id'
  | 'ms'
  | 'th'
  | 'vi'
  | 'ta'
  | 'te'
  | 'si'
  | 'ne'
  | 'prs'
  | 'ku'
  | 'nl'
  | 'pl'
  | 'el'
  | 'he'
  | 'sv'
  | 'no'
  | 'da'
  | 'fi'
  | 'uk'
  | 'sw';

export type Language = SupportedLanguageCode | (string & {});

export interface WorldLanguageMeta {
  code: string;
  name: string;
  nativeName: string;
  dir: 'ltr' | 'rtl';
  countryAssociations: string[];
  samplePreview: string;
  isCustom?: boolean;
  enabled?: boolean;
}

export interface PlatformLanguageSettings {
  id: 'languages';
  enabledLanguages: string[];
  defaultLanguage: Language;
  customLanguages: Array<{
    code: string;
    name: string;
    nativeName: string;
    dir: 'ltr' | 'rtl';
    countryAssociations: string[];
    translations?: Record<string, string>;
  }>;
  updatedAtUtc: string;
  updatedByUid?: string;
  updatedByName?: string;
}

export type DatePreset = 'all' | 'today' | 'yesterday' | 'this_week' | 'this_month' | 'this_year' | 'custom';

export interface EmployeePermissions {
  canViewProfit: boolean;
  canViewPurchasePrice: boolean;
  canManageStock: boolean;
  canDeleteProduct: boolean;
  canManageDiscounts: boolean;
  canManagePurchases: boolean;
  canProcessReturns: boolean;
  canManageExpenses: boolean;
  canViewReports: boolean;
  canManageCustomers: boolean;
  canPrintReceipts?: boolean;
  canReprintReceipts?: boolean;
  canEditPurchasePrice?: boolean;
  canEditSellingPrice?: boolean;
  canAdjustStock?: boolean;
  canApproveReturns?: boolean;
  canManageFabricCatalog?: boolean;
}

export type AppRole = 'super_admin' | 'owner' | 'employee' | 'customer';

export type SuperAdminTier = 'primary' | 'secondary';

export interface SecondarySuperAdminPermissions {
  canViewUsers: boolean;
  canManageUsers: boolean;
  canManagePayments: boolean;
  canSuspendShops: boolean;
  canViewAuditLogs: boolean;
  canViewBackups: boolean;
  canViewHealthChecks: boolean;
  canViewConsolidatedReports: boolean;
}

export interface SuperAdminRecord {
  uid: string;
  email: string;
  name: string;
  role: 'super_admin';
  adminTier: SuperAdminTier;
  status: 'active' | 'suspended' | 'removed';
  adminPermissions: SecondarySuperAdminPermissions;
  promotedByUid?: string;
  promotedByName?: string;
  promotedAtUtc?: string;
  suspendedAtUtc?: string;
  suspendedReason?: string;
  createdAtUtc: string;
  updatedAtUtc?: string;
}

export interface User {
  id: string;
  name: string;
  username: string;
  email: string;
  contactEmail?: string;
  authEmail?: string;
  phone?: string;
  whatsappNumber?: string;
  countryCode?: string;
  countryIso?: string;
  countryName?: string;
  countryFlag?: string;
  whatsappVerified?: boolean;
  preferredLanguage?: Language;
  preferredLanguageName?: string;
  alternativePhone?: string;
  saveLoginPreference?: boolean;
  emailVerified?: boolean;
  role: AppRole;
  isPrimarySuperAdmin?: boolean;
  adminTier?: SuperAdminTier;
  adminPermissions?: SecondarySuperAdminPermissions;
  accountType?: 'OWNER' | 'EMPLOYEE' | 'SUPER_ADMIN' | 'CUSTOMER';
  approvalStatus?: 'APPROVED' | 'PENDING_APPROVAL' | 'REJECTED';
  shopId: string;
  shopCode?: string;
  shopName?: string;
  ownerId?: string;
  ownerName?: string;
  employeeCode?: string;
  inviteCode?: string;
  isActive: boolean;
  status?: 'active' | 'inactive' | 'suspended' | 'removed' | 'pending_approval' | 'rejected';
  removedAtUtc?: string;
  removedByName?: string;
  removalReason?: string;
  maxDiscountPct: number;
  maxDiscountFixed: number;
  permissions: EmployeePermissions;
  invitedByCode?: string;
  created_at?: string;
  last_login_at?: string;
  stats?: {
    invoices: number;
    sales: number;
    discounts: number;
    returns: number;
  };
}

export type ShopSubscriptionStatus =
  | 'free_trial'
  | 'active'
  | 'payment_pending'
  | 'expired'
  | 'payment_rejected'
  | 'manually_suspended';

export type PaperSize = '58mm' | '80mm' | 'a5' | 'a4' | 'a3' | 'a2' | 'a1' | 'a0' | 'thermal';

export type InvoiceCopyType = 'ORIGINAL SALE' | 'DUPLICATE' | 'CUSTOMER COPY' | 'OFFICE COPY';

export interface ShopDocument {
  shopId: string;
  shopCode: string;
  businessShopCode?: string;
  name: string;
  normalizedShopName?: string;
  ownerUid: string;
  ownerId?: string;
  ownerName: string;
  ownerEmail: string;
  ownerPhone?: string;
  ownerWhatsApp?: string;
  ownerWhatsAppCountryCode?: string;
  ownerCountryIso?: string;
  ownerCountryName?: string;
  ownerCountryFlag?: string;
  ownerAlternativePhone?: string;
  ownerWhatsAppVerified?: boolean;
  ownerWhatsAppOtpVerified?: boolean;
  ownerWhatsAppVerifiedAtUtc?: string;
  ownerContactUpdatedAtUtc?: string;
  inviteCode: string;
  status: 'active' | 'suspended';
  currency: string;
  timezone: string;
  phone: string;
  address: string;
  province?: string;
  city?: string;
  area?: string;
  logoUrl: string;
  invoiceHeader: string;
  invoiceFooter: string;
  thankYouMessage?: string;
  defaultInvoiceLayout: PaperSize;
  defaultLanguage: Language;
  allowEmployeeBillDiscount: boolean;
  maxGlobalDiscountPct: number;
  invoiceConfig?: InvoiceDesignConfig;
  // Subscription & Enforcement Metadata
  subscriptionStatus?: ShopSubscriptionStatus;
  subscriptionExpiresAt?: unknown; // Firestore Timestamp
  subscriptionExpiresAtMs?: number;
  subscriptionExpiresAtUtc?: string;
  subscriptionCycleId?: string;
  subscriptionPlanAmount?: number;
  trialStartedAtUtc?: string;
  manuallyLocked?: boolean;
  manualLockReason?: string;
  autoSuspendEnabled?: boolean;
  extraTimeOriginalDeadlineMs?: number;
  extraTimeOriginalDeadlineUtc?: string;
  extraTimeExpiresAtMs?: number;
  extraTimeExpiresAtUtc?: string;
  extraTimeDaysGranted?: number;
  extraTimeReason?: string;
  extraTimeApprovedByUid?: string;
  extraTimeApprovedAtUtc?: string;
  lastPaymentId?: string;
  lastPaymentSubmittedAtUtc?: string;
  lastSubscriptionApprovedAtUtc?: string;
  // Multi-Shop Marketplace & Storefront Configuration (additive, backward-compatible)
  marketplaceApproved?: boolean;
  marketplaceApprovalStatus?: 'pending_approval' | 'approved' | 'suspended';
  marketplaceVisible?: boolean;
  description?: string;
  openingHours?: string;
  bannerUrl?: string;
  shopPhotos?: string[];
  deliveryConfig?: ShopDeliveryConfig;
  paymentConfig?: ShopPaymentConfig;
  returnPolicy?: ShopReturnPolicy;
  referralCode?: string;
  referredByCode?: string;
  referredByShopId?: string;
  createdAtUtc: string;
  updatedAtUtc: string;
}

export interface ShopDirectoryEntry {
  shopId: string;
  shopCode: string;
  name: string;
  nameLower: string;
  ownerId: string;
  ownerName: string;
  inviteCode: string;
  inviteCodeStatus: 'active' | 'disabled';
  status: 'active' | 'suspended';
  updatedAtUtc: string;
}

export interface UserNotification {
  id: string;
  uid: string;
  notificationKey?: string;
  type:
    | 'employee_approved'
    | 'employee_rejected'
    | 'account_notice'
    | 'account_created'
    | 'account_approved'
    | 'account_rejected'
    | 'login_alert'
    | 'order_placed'
    | 'order_confirmed'
    | 'order_shipped'
    | 'order_delivered'
    | 'order_status_updated'
    | 'order_cancelled'
    | 'order_amendment'
    | 'payment_status'
    | 'payment_received'
    | 'payment_pending'
    | 'payment_successful'
    | 'commission_reminder'
    | 'delivery_otp'
    | 'return_refund'
    | 'custom_quote'
    | 'low_stock'
    | 'security_alert'
    | 'new_message'
    | 'employee_activity'
    | 'shop_activity'
    | 'referral_registered'
    | 'referral_reward'
    | 'complaint_received'
    | 'complaint_resolved'
    | 'feedback_reply'
    | 'feedback_status'
    | 'complaint_update'
    | 'promotional'
    | 'admin_announcement'
    | 'system_update';
  shopId: string;
  shopCode?: string;
  shopName: string;
  ownerId?: string;
  ownerName?: string;
  employeeCode?: string;
  orderId?: string;
  orderNumber?: string;
  actorUid?: string;
  titleEn: string;
  titleUr: string;
  messageEn: string;
  messageUr: string;
  rejectionReason?: string;
  deliveryStatus?: NotificationDeliveryStatus;
  read: boolean;
  createdAtUtc: string;
  readAtUtc?: string;
}

export interface UserNotificationPreferences {
  id: 'notifications';
  uid: string;
  orderUpdates: boolean;
  paymentAlerts: boolean;
  cancellationsAndReturns: boolean;
  deliveryOtpAlerts: boolean;
  lowStockAlerts: boolean;
  securityAlerts: boolean;
  browserPushEnabled: boolean;
  updatedAtUtc: string;
}

export interface PlatformContactSettings {
  id: 'contact';
  brandName: string;
  adminDisplayName: string;
  ownerDisplayName?: string;
  officialPhone: string;
  supportPhone: string;
  supportWhatsapp: string;
  officialSupportEmail?: string;
  supportEmail?: string;
  officeHours: string;
  supportHours?: string;
  officeAddress?: string;
  officialNotice?: string;
  supportNoteEn: string;
  supportNoteUr: string;
  easypaisaNumber: string;
  easypaisaAccountName: string;
  updatedAtUtc: string;
  updatedByUid?: string;
}

export interface PlatformSubscriptionSettings {
  id: 'subscription';
  accountHolderName: string;
  easypaisaNumber: string;
  subscriptionPricePkr: number;
  subscriptionDurationDays: number;
  freeTrialDays: number;
  autoSuspendEnabled?: boolean;
  advancePlanMonths?: number[];
  instructionsEn: string;
  instructionsUr: string;
  updatedAtUtc: string;
  updatedByUid?: string;
  updatedByName?: string;
}

export interface SubscriptionPayment {
  id: string;
  shopId: string;
  shopName: string;
  shopCode: string;
  ownerUid: string;
  ownerId?: string;
  ownerName: string;
  ownerEmail: string;
  registeredPhone?: string;
  submittedByUid: string;
  submittedByName: string;
  months?: number;
  planMonths?: number;
  amount: number;
  durationDays: number;
  paymentMethod: string;
  receiverPhone?: string;
  receiverAccountHolder?: string;
  transactionRef: string;
  trackingId?: string;
  senderPhone?: string;
  paymentDate: string;
  paymentTime?: string;
  isAdvanceRenewal?: boolean;
  receiptImageUrl?: string;
  receiptFileName?: string;
  notes?: string;
  adminRemarks?: string;
  normalizedRef?: string;
  status: 'pending' | 'approved' | 'rejected';
  rejectionReason?: string;
  submittedAtUtc: string;
  submittedAtPkt?: string;
  reviewedAtUtc?: string;
  reviewedByUid?: string;
  reviewedByName?: string;
  appliedBaseExpiryUtc?: string;
  newExpiryUtc?: string;
  newExpiryMs?: number;
}

export type SubscriptionMilestone =
  | '10_days'
  | '5_days'
  | '3_days'
  | '1_day'
  | 'expiry_day'
  | 'payment_submitted'
  | 'renewal_approved'
  | 'free_activation'
  | 'payment_rejected'
  | 'shop_locked'
  | 'shop_unlocked'
  | 'subscription_extended';

export interface SubscriptionNotification {
  id: string;
  shopId: string;
  cycleId: string;
  milestone: SubscriptionMilestone;
  titleEn: string;
  titleUr: string;
  messageEn?: string;
  messageUr: string;
  remainingDays: number;
  expiryDateUtc: string;
  expiryDatePkt: string;
  read: boolean;
  createdAtUtc: string;
  readAtUtc?: string;
}

export type SuperAdminNotificationType =
  | 'payment_submitted'
  | 'twenty_payment_summary'
  | 'daily_summary'
  | 'backup_success'
  | 'backup_failure'
  | 'backup_restored'
  | 'system_alert'
  | 'order_placed'
  | 'order_cancelled'
  | 'order_amendment'
  | 'return_requested'
  | 'review_reported'
  | 'delivery_exception'
  | 'referral_registered'
  | 'referral_suspicious';

export type NotificationDeliveryStatus =
  | 'in_app_saved'
  | 'pending_push'
  | 'push_sent'
  | 'push_not_configured'
  | 'push_failed';

export interface SuperAdminNotification {
  id: string;
  notificationKey?: string;
  type: SuperAdminNotificationType;
  titleEn: string;
  titleUr: string;
  messageEn: string;
  messageUr: string;
  shopId?: string;
  shopName?: string;
  shopCode?: string;
  ownerName?: string;
  ownerEmail?: string;
  senderPhone?: string;
  orderId?: string;
  orderNumber?: string;
  actorUid?: string;
  amount?: number;
  paymentMethod?: string;
  transactionRef?: string;
  trackingId?: string;
  paymentDate?: string;
  receiptImageUrl?: string;
  paymentId?: string;
  submissionTimePkt?: string;
  deliveryStatus?: NotificationDeliveryStatus;
  deliveryDetails?: string;
  read: boolean;
  createdAtUtc: string;
  readAtUtc?: string;
}

export interface PlatformNotificationSettings {
  id: 'notifications';
  webPushVapidKey: string;
  enableBrowserPush: boolean;
  enableSoundAlert: boolean;
  updatedAtUtc: string;
  updatedByUid?: string;
  updatedByName?: string;
}

export interface PlatformBackupSettings {
  id: 'backup';
  autoBackupEnabled: boolean;
  schedulePktHour: number;
  retentionDays: number;
  cloudStorageMirrorEnabled: boolean;
  lastAutoBackupAtUtc?: string;
  lastAutoBackupAtPkt?: string;
  lastAutoBackupId?: string;
  lastAutoBackupStatus?: 'success' | 'failed';
  updatedAtUtc: string;
  updatedByUid?: string;
  updatedByName?: string;
}

export interface PlatformPaymentStats {
  id: 'payment_stats';
  totalUniquePayments: number;
  todayPktDate?: string;
  todayCount?: number;
  lastMilestoneBatchCount: number;
  updatedAtUtc: string;
}

export interface PlatformBackupRecord {
  id: string;
  triggerType: 'manual' | 'automatic_daily' | 'pre_restore_snapshot';
  status: 'completed' | 'failed' | 'verified';
  createdAtUtc: string;
  createdAtPkt: string;
  createdByUid?: string;
  createdByName?: string;
  sizeBytes: number;
  checksumSha256: string;
  chunkCount: number;
  recordCounts?: Record<string, number>;
  storageLocation: string;
  cloudStoragePath?: string;
  retentionTier: 'daily' | 'weekly' | 'manual';
  lastVerifiedAtUtc?: string;
  verificationStatus: 'valid' | 'corrupted' | 'unverified';
  errorMessage?: string;
}

export interface BackupRestoreLog {
  id: string;
  backupId: string;
  backupCreatedAtPkt?: string;
  actorUid: string;
  actorName: string;
  actorEmail?: string;
  status: 'completed' | 'failed';
  restoredCounts?: Record<string, number>;
  notes?: string;
  restoredAtUtc: string;
  restoredAtPkt: string;
}

export interface SubscriptionHistoryEvent {
  id: string;
  shopId: string;
  ownerUid?: string;
  shopName: string;
  eventType:
    | 'trial_started'
    | 'payment_submitted'
    | 'payment_approved'
    | 'payment_rejected'
    | 'free_activation'
    | 'manual_lock'
    | 'manual_unlock'
    | 'extend_30_days'
    | 'add_extra_days'
    | 'extra_days_added'
    | 'grant_10_extra_days'
    | 'extra_time_requested'
    | 'extra_time_granted'
    | 'extra_time_approved'
    | 'extra_time_rejected'
    | 'suspend_shop'
    | 'restore_shop'
    | 'auto_expired';
  actorUid: string;
  actorName: string;
  actorRole: AppRole | 'system';
  previousStatus?: string;
  newStatus?: string;
  previousExpiryUtc?: string;
  newExpiryUtc?: string;
  daysAdded?: number;
  amountPkr?: number;
  paymentId?: string;
  notes?: string;
  createdAtUtc: string;
}

export interface MonthlyPaymentCycle {
  id: string;
  shopId: string;
  shopName: string;
  shopCode?: string;
  ownerUid: string;
  ownerName?: string;
  ownerEmail?: string;
  cycleMonth: string; // e.g. '2026-12'
  cycleLabelEn: string;
  monthKey?: string;
  cycleLabel?: string;
  dueAmountPkr: number;
  paidAmountPkr?: number;
  status: 'unpaid' | 'pending_verification' | 'paid' | 'overdue' | 'extra_time' | 'suspended' | 'waived';
  dueDateMs: number;
  dueDateUtc: string;
  dueDatePkt?: string;
  originalDeadlineUtc?: string;
  extendedDeadlineMs?: number;
  extendedDeadlineUtc?: string;
  extraDaysGranted?: number;
  extraTimeApprovedByUid?: string;
  paymentId?: string;
  paidAtUtc?: string;
  notes?: string;
  createdAtUtc?: string;
  updatedAtUtc: string;
}

export interface ExtraTimeRequest {
  id: string;
  shopId: string;
  shopName: string;
  shopCode?: string;
  ownerUid: string;
  ownerName: string;
  ownerEmail?: string;
  ownerPhone?: string;
  requestedDays: number;
  reason: string;
  status: 'pending' | 'approved' | 'rejected';
  originalDeadlineMs?: number;
  originalDeadlineUtc?: string;
  previousExtendedDeadlineUtc?: string;
  newExtendedDeadlineMs?: number;
  newExtendedDeadlineUtc?: string;
  approvedDays?: number;
  remainingDays?: number;
  adminNotes?: string;
  approvedByUid?: string;
  approvedAtUtc?: string;
  rejectedByUid?: string;
  rejectedAtUtc?: string;
  createdAtUtc: string;
  updatedAtUtc: string;
}

export interface SuperAdminAuditLogEntry {
  id: string;
  actorUid: string;
  actorName: string;
  actorRole?: string;
  action: string;
  entityType: string;
  entityId: string;
  details: string;
  createdAtUtc: string;
}

export interface EmployeeBillShell {
  id: string;
  shopId: string;
  invoiceNumber: string;
  txId: string;
  clientRequestId?: string;
  employeeUid: string;
  employeeName: string;
  customerName: string;
  itemCount: number;
  totalUnits: number;
  status: 'completed' | 'voided';
  txDate: string;
  txTime: string;
  createdAtUtc: string;
}

export interface AttendanceRecord {
  id: string;
  shopId: string;
  uid: string;
  employeeName: string;
  date: string;
  status: 'present' | 'late' | 'half_day' | 'leave' | 'absent';
  checkInUtc?: string;
  checkInPkt?: string;
  checkOutUtc?: string;
  checkOutPkt?: string;
  notes?: string;
  correctedByUid?: string;
  correctedByName?: string;
  updatedAtUtc: string;
}

export interface AttendanceAuditLog {
  id: string;
  shopId: string;
  actorUid: string;
  actorName: string;
  targetUid: string;
  targetName: string;
  date: string;
  previousStatus: string;
  newStatus: string;
  reason: string;
  createdAtUtc: string;
}

export interface PlatformUserRow {
  uid: string;
  name: string;
  email: string;
  contactEmail?: string;
  authEmail?: string;
  phone?: string;
  countryCode?: string;
  countryIso?: string;
  countryName?: string;
  countryFlag?: string;
  preferredLanguage?: Language;
  preferredLanguageName?: string;
  role: AppRole;
  accountType?: 'OWNER' | 'EMPLOYEE' | 'SUPER_ADMIN';
  approvalStatus?: 'APPROVED' | 'PENDING_APPROVAL' | 'REJECTED';
  ownerId?: string;
  employeeCode?: string;
  shopId?: string;
  shopCode?: string;
  shopName?: string;
  pendingShopId?: string;
  pendingShopName?: string;
  pendingOwnerId?: string;
  pendingOwnerName?: string;
  pendingCode?: string;
  status: 'active' | 'inactive' | 'suspended' | 'pending_approval' | 'rejected' | 'removed';
  createdAtUtc: string;
  lastLoginAtUtc?: string;
  lastActiveAtUtc?: string;
}

export interface EmployeeSalaryRecord {
  id: string;
  shopId: string;
  employeeUid: string;
  employeeName: string;
  salaryMonth: string;
  baseSalary: number;
  bonus: number;
  deductions: number;
  netPaid: number;
  paymentMethod: string;
  status: 'paid' | 'pending';
  notes?: string;
  paidDate: string;
  recordedByUid: string;
  recordedByName: string;
  createdAtUtc: string;
  updatedAtUtc: string;
}

export interface ShopCodeLookup {
  inviteCode: string;
  shopId: string;
  shopCode: string;
  shopName: string;
  ownerId?: string;
  ownerName?: string;
  status: 'active' | 'revoked';
}

export interface EmployeeJoinRequest {
  uid: string;
  employeeCode?: string;
  shopId: string;
  shopCode?: string;
  shopName: string;
  ownerId?: string;
  ownerName?: string;
  connectionCode: string;
  name: string;
  email: string;
  contactEmail?: string;
  phone?: string;
  status: 'pending' | 'approved' | 'rejected';
  rejectionReason?: string;
  requestedAtUtc: string;
  reviewedAtUtc?: string;
  reviewedByUid?: string;
  reviewedByName?: string;
}

export interface InvoiceDesignConfig {
  template: 'classic' | 'modern' | 'royal' | 'compact';
  primaryColor: string;
  accentColor: string;
  fontStyle: 'helvetica' | 'times' | 'courier';
  invoiceTitle: string;
  paperSize: PaperSize;
  termsText: string;
  footerMessage: string;
  thankYouMessage?: string;
  showLogo: boolean;
  showBrand: boolean;
  showQuality: boolean;
  showColorSize: boolean;
  showTax: boolean;
  showDiscountBreakdown: boolean;
  showCustomerPhone: boolean;
  showEmployeeName: boolean;
  showTerms: boolean;
  showBalanceSummary?: boolean;
  showSignatures?: boolean;
  showDeliveryCharges?: boolean;
  showCityAndCodes?: boolean;
  defaultTaxPct: number;
}

export interface ShopSettings {
  id: number;
  shop_name: string;
  business_shop_code?: string;
  shop_code?: string;
  owner_name?: string;
  designer_name: string;
  shop_address: string;
  country_name?: string;
  country_iso?: string;
  country_flag?: string;
  province?: string;
  city?: string;
  area?: string;
  shop_phone: string;
  owner_whatsapp?: string;
  owner_email?: string;
  currency: string;
  timezone: string;
  default_language: Language;
  invoice_header: string;
  invoice_footer: string;
  thank_you_message?: string;
  default_invoice_layout: PaperSize;
  allow_employee_bill_discount: number;
  max_global_discount_pct: number;
  auto_backup_enabled: number;
  logo_url: string;
  invoice_config?: InvoiceDesignConfig;
  invoice_config_json?: string;
  updated_at: string;
}

export interface Brand {
  id: string;
  name: string;
  description: string;
  product_count?: number;
  created_at: string;
  updated_at: string;
}

export type ProductSeason = 'Summer' | 'Winter' | 'All Season';

export type CatalogCategoryLevel = 'main' | 'subcategory' | 'sub_subcategory' | 'product_type';

export interface CatalogCategoryNode {
  id: string;
  shopId: string;
  name: string;
  urduName: string;
  level: CatalogCategoryLevel;
  parentId: string | null;
  parentName?: string;
  mainCategory?: string;
  subcategory?: string;
  subSubcategory?: string;
  defaultUnit?: string;
  defaultSeason?: ProductSeason;
  material?: string;
  disabled?: boolean;
  isCustom?: boolean;
  isBuiltInOverride?: boolean;
  sortOrder?: number;
  createdAtUtc: string;
  updatedAtUtc: string;
}

export interface CatalogProductTemplate {
  id: string;
  name: string;
  urdu_name: string;
  category: string;
  mainCategory?: string;
  subcategory?: string;
  sub_subcategory?: string;
  material?: string;
  default_unit: string;
  default_season: ProductSeason;
  default_size?: string;
  default_quality?: string;
  default_color?: string;
  default_color_shade?: string;
  default_color_pattern?: string;
  default_design?: string;
  default_brand?: string;
  default_purchase_price?: number;
  default_selling_price?: number;
  default_wholesale_price?: number;
  barcode?: string;
  keywords: string;
  isCustom?: boolean;
  shopId?: string;
  createdAtUtc?: string;
}

export type ColorShadeTone =
  | 'Basic'
  | 'Light'
  | 'Dark'
  | 'Pastel'
  | 'Metallic'
  | 'Traditional'
  | 'Special'
  | 'Multi-Color'
  | 'Custom';

export interface CatalogColorItem {
  id: string;
  shopId: string;
  name: string;
  urduName?: string;
  group: string;
  shadeTone?: ColorShadeTone;
  hexCode?: string;
  colorCode?: string;
  disabled?: boolean;
  isCustom?: boolean;
  isBuiltInOverride?: boolean;
  createdAtUtc: string;
  updatedAtUtc: string;
}

export interface ShopCatalogPreferences {
  id: 'preferences';
  shopId: string;
  customCategories: string[];
  customQualities: string[];
  customSizes: string[];
  customDesigns: string[];
  customColors: string[];
  updatedAtUtc: string;
}

export interface Product {
  id: string;
  shopId?: string;
  serial_number: string;
  name: string;
  urdu_name?: string;
  catalog_id?: string;
  category: string;
  subcategory?: string;
  sub_subcategory?: string;
  material?: string;
  brand_id?: string;
  brand_name?: string;
  quality: string;
  product_code: string;
  barcode: string;
  color: string;
  color_shade?: string;
  secondary_colors?: string[];
  color_pattern?: string;
  color_code?: string;
  size: string;
  design?: string;
  season?: ProductSeason | string;
  gender_audience?: 'Men' | 'Women' | 'Children' | 'Unisex';
  unit?: string;
  per_meter_price?: number;
  total_meters?: number;
  remaining_meters?: number;
  purchase_date?: string;
  description?: string;
  quantity: number;
  reserved_quantity?: number;
  min_stock_level: number;
  purchase_price: number;
  regular_selling_price: number;
  wholesale_price?: number;
  discount_type: 'none' | 'percentage' | 'fixed';
  discount_amount: number;
  discounted_selling_price: number;
  final_selling_price: number;
  total_purchase_value: number;
  supplier_name?: string;
  shop_name?: string;
  image_url: string;
  photos?: MarketplaceMediaPhoto[];
  videos?: MarketplaceMediaVideo[];
  files?: MarketplaceMediaFile[];
  variants?: ProductVariant[];
  marketplace_listed?: boolean;
  // Universal Multi-Business Optional Fields (100% backward-compatible with clothing records)
  business_type?: string;
  sku?: string;
  model?: string;
  weight?: string;
  volume?: string;
  packing_type?: string;
  packet_size?: string;
  bottle_size?: string;
  box_quantity?: number;
  carton_quantity?: number;
  pieces_per_pack?: number;
  purchase_unit?: string;
  selling_unit?: string;
  batch_number?: string;
  mfg_date?: string;
  expiry_date?: string;
  storage_notes?: string;
  sole_type?: string;
  manufacturer?: string;
  origin_country?: string;
  warranty?: string;
  imei?: string;
  specifications?: string;
  compatibility?: string;
  capacity?: string;
  fragrance?: string;
  author?: string;
  publisher?: string;
  edition?: string;
  subject?: string;
  isbn?: string;
  paper_type?: string;
  age_suitability?: string;
  dimensions?: string;
  assembly_info?: string;
  sport_type?: string;
  custom_fields?: Record<string, string>;
  // Optional Fabric Thaan, Cutting, Measurement & Unstitched Suit Fields
  product_type?: 'standard' | 'fabric_thaan' | 'unstitched_suit';
  fabric_category_group?: 'A' | 'B' | 'C' | 'custom';
  fabric_type?: string;
  color_hex?: string;
  default_selling_unit?: FabricMeasurementUnit;
  price_full_thaan?: number;
  price_per_meter?: number;
  price_per_yard?: number;
  price_per_gaz?: number;
  price_per_foot?: number;
  price_per_inch?: number;
  price_per_custom_unit?: number;
  suit_type?: '2-piece' | '3-piece' | '1-piece';
  suit_pieces?: string;
  allow_split_sale?: boolean;
  shirt_qty?: number;
  trouser_qty?: number;
  dupatta_qty?: number;
  shirt_price?: number;
  trouser_price?: number;
  dupatta_price?: number;
  shirt_length?: number;
  trouser_length?: number;
  dupatta_length?: number;
  created_by: string;
  created_at: string;
  updated_at: string;
}

export interface StockMovement {
  id: string;
  product_id: string;
  product_name: string;
  movement_type: string;
  quantity_delta: number;
  previous_qty: number;
  new_qty: number;
  reference_id: string;
  notes: string;
  employee_id: string;
  employee_name: string;
  tx_date: string;
  tx_time: string;
  created_at: string;
}

export interface Supplier {
  id: string;
  name: string;
  phone: string;
  address: string;
  notes: string;
  total_supplied: number;
  created_at: string;
  updated_at: string;
}

export interface PurchaseItem {
  id: string;
  purchase_id: string;
  product_id: string;
  product_code?: string;
  product_name: string;
  category: string;
  subcategory?: string;
  sub_subcategory?: string;
  material?: string;
  brand_id?: string;
  brand_name?: string;
  quality: string;
  color: string;
  color_shade?: string;
  secondary_colors?: string[];
  color_pattern?: string;
  color_code?: string;
  size: string;
  design?: string;
  season?: ProductSeason | string;
  unit?: string;
  per_meter_price?: number;
  total_meters?: number;
  remaining_meters?: number;
  wholesale_price?: number;
  barcode?: string;
  quantity: number;
  purchase_price: number;
  regular_selling_price: number;
  discount_type: string;
  discount_amount: number;
  discounted_selling_price: number;
  line_total: number;
  offer_status: 'active' | 'inactive' | 'scheduled';
  offer_start_date: string;
  offer_end_date: string;
}

export interface Purchase {
  id: string;
  shopId?: string;
  shop_name?: string;
  purchase_number: string;
  tx_id: string;
  supplier_id: string;
  supplier_name: string;
  supplier_phone?: string;
  total_quantity: number;
  total_amount: number;
  discount_amount?: number;
  additional_expenses?: number;
  final_amount?: number;
  payment_method?: string;
  payment_status?: 'paid' | 'partial' | 'unpaid';
  paid_amount?: number;
  remaining_balance?: number;
  received_by?: string;
  authorized_by?: string;
  notes: string;
  purchase_date: string;
  tx_time: string;
  tx_day: number;
  tx_month: number;
  tx_year: number;
  tx_day_name?: string;
  employee_id: string;
  employee_name: string;
  created_at: string;
  items: PurchaseItem[];
}

export interface DiscountRule {
  id: string;
  title: string;
  scope: 'product' | 'category' | 'variant' | 'customer' | 'bill';
  target_product_id: string;
  target_category: string;
  target_color: string;
  target_size: string;
  target_customer_id: string;
  discount_type: 'percentage' | 'fixed';
  discount_value: number;
  start_date: string;
  end_date: string;
  status: string;
  effective_status?: string;
  reason: string;
  requires_admin_approval: number;
  created_by_name: string;
  created_at: string;
}

export interface Customer {
  id: string;
  customer_code: string;
  name: string;
  shop_name?: string;
  city?: string;
  phone: string;
  whatsapp?: string;
  address: string;
  total_purchases: number;
  total_payments: number;
  outstanding_dues: number;
  last_recovery_amount?: number;
  last_recovery_date?: string;
  default_discount_type: 'none' | 'percentage' | 'fixed';
  default_discount_value: number;
  notes: string;
  created_at: string;
}

export interface SaleItem {
  id: string;
  sale_id: string;
  product_id: string | null;
  product_code: string;
  product_name: string;
  category?: string;
  subcategory?: string;
  brand_name?: string;
  quality: string;
  color: string;
  color_shade?: string;
  secondary_colors?: string[];
  color_pattern?: string;
  size: string;
  unit?: string;
  quantity: number;
  returned_quantity: number;
  exchanged_quantity: number;
  purchase_price: number;
  regular_price: number;
  product_discount: number;
  customer_discount: number;
  item_discount_type?: 'none' | 'percentage' | 'fixed';
  item_discount_value?: number;
  unit_final_price: number;
  line_subtotal: number;
  line_total: number;
  line_cogs: number;
  is_custom?: number;
  // Optional Fabric / Thaan / Unstitched Suit Receipt Metadata (NEVER includes cost/profit!)
  sale_mode?: FabricSaleMode;
  thaan_id?: string;
  thaan_code?: string;
  measurement_unit?: FabricMeasurementUnit;
  unit_label?: string;
  remaining_after_sale?: number;
  design?: string;
  suit_pieces_label?: string;
}

export interface Sale {
  id: string;
  invoice_number: string;
  tx_id: string;
  customer_id: string | null;
  customer_name: string;
  customer_phone: string;
  customer_shop_name?: string;
  customer_shop_code?: string;
  customer_city?: string;
  customer_address?: string;
  customer_whatsapp?: string;
  employee_id: string;
  employee_name: string;
  original_subtotal: number;
  product_discount_total: number;
  customer_discount_total: number;
  extra_bill_discount_type: string;
  extra_bill_discount_value: number;
  extra_bill_discount_amount: number;
  discount_reason: string;
  admin_approved_by: string;
  total_discount: number;
  tax_pct?: number;
  tax_amount?: number;
  delivery_charges?: number;
  final_payable: number;
  amount_received: number;
  remaining_balance: number;
  previous_balance?: number;
  last_recovery_amount?: number;
  last_recovery_date?: string;
  total_outstanding?: number;
  payment_method: string;
  currency?: string;
  total_cogs: number;
  gross_profit: number;
  tx_date: string;
  tx_time: string;
  tx_day: number;
  tx_month: number;
  tx_year: number;
  tx_day_name?: string;
  invoice_title?: string;
  terms?: string;
  custom_company_name?: string;
  custom_company_phone?: string;
  custom_company_address?: string;
  custom_logo_url?: string;
  seller_shop_name?: string;
  seller_owner_name?: string;
  seller_shop_code?: string;
  seller_city?: string;
  seller_area?: string;
  seller_province?: string;
  seller_country?: string;
  seller_address?: string;
  seller_phone?: string;
  seller_whatsapp?: string;
  seller_email?: string;
  seller_logo_url?: string;
  reprint_count?: number;
  last_printed_at?: string;
  last_print_copy_type?: InvoiceCopyType;
  default_copy_type?: InvoiceCopyType;
  verification_id?: string;
  invoice_status?: 'valid' | 'cancelled' | 'corrected';
  employee_uid?: string;
  employee_code?: string;
  employee_email?: string;
  notes: string;
  created_at: string;
  items: SaleItem[];
}

export interface InvoiceVerificationSnapshot {
  verificationId: string;
  invoiceNumber: string;
  shopId: string;
  shopName: string;
  shopCode?: string;
  customerLabel: string;
  items: Array<{
    productName: string;
    quantity: number;
    unitPrice: number;
    lineTotal: number;
  }>;
  finalPayable: number;
  amountReceived: number;
  remainingBalance: number;
  currency: string;
  txDate: string;
  txTime: string;
  status: 'valid' | 'cancelled' | 'corrected';
  updatedAtUtc: string;
}

export interface EmployeePrintRecord {
  id: string;
  shopId: string;
  saleId: string;
  invoiceNumber: string;
  employeeUid: string;
  employeeCode: string;
  employeeName: string;
  /** Strictly Shop Owner / Super Admin private — NEVER displayed on customer invoices */
  employeeEmail: string;
  /** Separate authenticated identities: creator, seller, and printer operator */
  createdByUid?: string;
  createdByName?: string;
  soldByUid?: string;
  soldByName?: string;
  printedByUid?: string;
  printedByName?: string;
  paymentMethod?: string;
  customerRef: string;
  productsSummary: string;
  totalQty: number;
  saleAmount: number;
  discountAmount: number;
  amountReceived: number;
  remainingBalance: number;
  printerName: string;
  connectionType: string;
  paperSize: string;
  colorMode: 'monochrome' | 'color';
  printStatus: 'sent' | 'completed' | 'failed' | 'cancelled' | 'unauthorized';
  isDuplicate: boolean;
  copyType: string;
  copies: number;
  failureReason?: string;
  createdAtUtc: string;
}

export interface Payment {
  id: string;
  receipt_number: string;
  tx_id: string;
  customer_id: string;
  customer_name: string;
  invoice_number: string;
  amount: number;
  payment_method: string;
  previous_balance: number;
  new_balance: number;
  notes: string;
  employee_name: string;
  tx_date: string;
  tx_time: string;
  tx_day_name?: string;
}

export interface ReturnRecord {
  id: string;
  return_number: string;
  tx_id: string;
  sale_id: string;
  invoice_number: string;
  product_id?: string;
  product_name: string;
  color: string;
  size: string;
  customer_id?: string | null;
  customer_name: string;
  quantity: number;
  condition: 'resalable' | 'damaged';
  refund_amount: number;
  reason: string;
  restocked: number;
  employee_name: string;
  tx_date: string;
  tx_time: string;
  tx_day_name?: string;
}

export interface ExchangeRecord {
  id: string;
  exchange_number: string;
  tx_id: string;
  sale_id?: string;
  invoice_number: string;
  original_product_name: string;
  original_quantity: number;
  replacement_product_name: string;
  replacement_quantity: number;
  price_difference: number;
  payment_collected: number;
  refund_issued: number;
  payment_method: string;
  customer_id?: string | null;
  customer_name: string;
  reason: string;
  employee_name: string;
  tx_date: string;
  tx_time: string;
  tx_day_name?: string;
}

export interface Expense {
  id: string;
  tx_id: string;
  category: string;
  amount: number;
  description: string;
  notes: string;
  employee_name: string;
  tx_date: string;
  tx_time: string;
  tx_day_name?: string;
}

export interface AuditLog {
  id: string;
  action: string;
  entity_type: string;
  entity_id: string;
  details: string;
  employee_name: string;
  tx_date: string;
  tx_time: string;
}

export interface DashboardData {
  kpis: {
    totalSales: number;
    todaySales: number;
    yesterdaySales: number;
    monthlySales: number;
    yearlySales: number;
    totalProfit: number;
    grossProfit: number;
    netProfit: number;
    totalExpenses: number;
    totalProducts: number;
    totalStockQuantity: number;
    totalStockPurchaseValue: number;
    totalCustomers: number;
    totalCustomerPayments: number;
    outstandingUdhaar: number;
    totalReturns: number;
    totalExchanges: number;
    totalDiscounts: number;
    totalSuppliers: number;
    totalPurchases: number;
    lowStockCount: number;
    shopCount: number;
  };
  filteredPeriod?: {
    sales: number;
    profit: number;
    expenses: number;
    invoices: number;
  };
  canViewProfit: boolean;
  lowStockProducts: Array<{
    id: string;
    name: string;
    product_code: string;
    brand_name?: string;
    color: string;
    size: string;
    quantity: number;
    min_stock_level: number;
    required_restock: number;
  }>;
  charts: {
    dailySalesChart: Array<{ label: string; sales: number; profit: number }>;
    monthlySalesChart: Array<{ month: number; sales: number; profit: number }>;
    yearlySalesChart: Array<{ year: number; sales: number; profit: number }>;
    expensesByCategory: Array<{ category: string; total: number }>;
    stockByCategory: Array<{ category: string; quantity: number; value: number }>;
  };
  karachiToday: string;
  karachiDayName?: string;
  currentYear: number;
  selectedYear?: number;
}

export type PageId =
  | 'home'
  | 'stock'
  | 'add-stock'
  | 'brands'
  | 'sales'
  | 'bill-management'
  | 'customers'
  | 'discounts'
  | 'purchases'
  | 'sales-history'
  | 'invoices'
  | 'payments'
  | 'udhaar'
  | 'returns'
  | 'exchanges'
  | 'expenses'
  | 'reports'
  | 'employees'
  | 'attendance'
  | 'suppliers'
  | 'contact'
  | 'settings'
  | 'backup'
  | 'privacy'
  | 'subscription'
  | 'notifications'
  | 'super-admin'
  | 'marketplace'
  | 'seller-marketplace'
  | 'seller-orders'
  | 'seller-commissions'
  | 'my-orders'
  | 'custom-requests'
  | 'become-seller'
  | 'complaints'
  | 'store-guide';

// ── Multi-Shop Clothing Marketplace, Media Gallery, Variants, Orders & 2% Commission ──

export interface MarketplaceMediaPhoto {
  id: string;
  url: string;
  thumbnailUrl?: string;
  caption?: string;
  order: number;
  isCover: boolean;
  isPublic: boolean;
  variantId?: string;
  sizeBytes?: number;
  createdAtUtc: string;
  uploadedByUid?: string;
  uploadedByName?: string;
}

export interface MarketplaceMediaVideo {
  id: string;
  url: string;
  thumbnailUrl?: string;
  caption?: string;
  durationSec?: number;
  isPromoMain: boolean;
  isPublic: boolean;
  variantId?: string;
  sizeBytes?: number;
  createdAtUtc: string;
  uploadedByUid?: string;
  uploadedByName?: string;
}

export interface MarketplaceMediaFile {
  id: string;
  name: string;
  url: string;
  mimeType: string;
  category: 'invoice' | 'catalog_sheet' | 'design_reference' | 'supplier_note' | 'other';
  isPrivate: boolean;
  sizeBytes?: number;
  createdAtUtc: string;
  uploadedByUid?: string;
  uploadedByName?: string;
}

export interface ProductVariant {
  id: string;
  sku: string;
  color: string;
  colorShade?: string;
  design?: string;
  size: string;
  fabric?: string;
  quantity: number;
  minStockLevel?: number;
  sellingPrice: number;
  discountedPrice?: number;
  photos?: MarketplaceMediaPhoto[];
  videos?: MarketplaceMediaVideo[];
}

export type StockLevelBadge = 'in_stock' | 'low_stock' | 'out_of_stock';

export interface MarketplaceProductRecord {
  id: string;
  shopId: string;
  shopCode: string;
  shopName: string;
  shopCity?: string;
  name: string;
  urduName?: string;
  category: string;
  subcategory?: string;
  subSubcategory?: string;
  brandName?: string;
  material?: string;
  fabric?: string;
  quality?: string;
  productCode?: string;
  sku?: string;
  barcode?: string;
  color: string;
  colorShade?: string;
  secondaryColors?: string[];
  colorPattern?: string;
  size: string;
  design?: string;
  season?: ProductSeason;
  genderAudience?: 'Men' | 'Women' | 'Children' | 'Unisex';
  unit?: string;
  description?: string;
  quantity: number;
  reservedQuantity?: number;
  minStockLevel: number;
  regularSellingPrice: number;
  wholesalePrice?: number;
  discountType?: 'none' | 'percentage' | 'fixed';
  discountAmount?: number;
  discountedSellingPrice?: number;
  finalSellingPrice: number;
  imageUrl?: string;
  photos?: MarketplaceMediaPhoto[];
  videos?: MarketplaceMediaVideo[];
  variants?: ProductVariant[];
  marketplaceListed: boolean;
  marketplaceVisible: boolean;
  shopVisible: boolean;
  createdAtUtc?: string;
  updatedAtUtc: string;
}

export interface ShopDeliveryConfig {
  deliveryEnabled: boolean;
  pickupEnabled: boolean;
  deliveryChargePkr: number;
  freeDeliveryAbovePkr: number;
  estimatedDeliveryDays: string;
  deliveryCities: string[];
  pickupAddress?: string;
}

export interface ShopPaymentConfig {
  codEnabled: boolean;
  easypaisaEnabled: boolean;
  accountTitle?: string;
  easypaisaNumber?: string;
}

export type ReturnWindowDays = 1 | 2 | 3 | 5 | 7 | 14 | 30;

export interface ShopReturnPolicy {
  returnsAllowed: boolean;
  exchangesAllowed: boolean;
  returnDays: ReturnWindowDays;
  exchangeDays: ReturnWindowDays;
  conditionRequirements: string;
  refundMethod: 'easypaisa' | 'store_credit' | 'original_method';
  returnDeliveryPaidBy: 'customer' | 'shop_if_defective' | 'shop';
  excludeCustomRequests: boolean;
  excludeSaleItems: boolean;
  summaryText?: string;
}

export interface MarketplaceShopProfile {
  shopId: string;
  shopCode: string;
  name: string;
  ownerUid: string;
  ownerName: string;
  phone: string;
  whatsappNumber?: string;
  city: string;
  province?: string;
  address: string;
  description: string;
  openingHours: string;
  logoUrl: string;
  bannerUrl?: string;
  shopPhotos: string[];
  approvalStatus: 'pending_approval' | 'approved' | 'suspended';
  marketplaceVisible: boolean;
  status: 'active' | 'suspended';
  approvedAtUtc?: string;
  approvedByUid?: string;
  suspensionReason?: string;
  deliveryConfig: ShopDeliveryConfig;
  paymentConfig: ShopPaymentConfig;
  returnPolicy: ShopReturnPolicy;
  ratingAvg: number;
  reviewCount: number;
  referralCode: string;
  referredByCode?: string;
  referredByShopId?: string;
  shopCategory?: string;
  isPinned?: boolean;
  pinOrder?: number;
  featuredLabel?: string;
  pinnedByUid?: string;
  pinnedByEmail?: string;
  pinnedAtUtc?: string;
  updatedAtUtc: string;
  createdAtUtc: string;
}

export interface ShopPinHistoryEvent {
  id: string;
  shopId: string;
  shopName: string;
  action: 'pinned' | 'unpinned' | 'reordered' | 'label_updated';
  pinOrder?: number;
  featuredLabel?: string;
  actorUid: string;
  actorEmail: string;
  createdAtUtc: string;
  notes?: string;
}

export type PrivateFeedbackCategory =
  | 'feedback'
  | 'feature_request'
  | 'bug_report'
  | 'improvement';

export type PrivateFeedbackStatus =
  | 'New'
  | 'Under Review'
  | 'Accepted'
  | 'Rejected'
  | 'In Progress'
  | 'Implemented'
  | 'Completed'
  | 'Archived';

export interface PrivateFeedbackReply {
  id: string;
  authorUid: string;
  authorName: string;
  message: string;
  createdAtUtc: string;
}

export interface PrivateFeedbackRecord {
  id: string;
  senderUid: string;
  senderName: string;
  senderRole: string;
  senderShopId?: string;
  senderShopName?: string;
  category: PrivateFeedbackCategory;
  message: string;
  photoDataUrl?: string;
  status: PrivateFeedbackStatus;
  internalNotes?: string;
  replies: PrivateFeedbackReply[];
  auditHistory: Array<{
    action: string;
    actorUid: string;
    note?: string;
    createdAtUtc: string;
  }>;
  createdAtUtc: string;
  updatedAtUtc: string;
}

export interface CustomerAddress {
  id: string;
  label: string;
  recipientName: string;
  phone: string;
  whatsapp?: string;
  city: string;
  province?: string;
  streetAddress: string;
  landmark?: string;
  isDefault: boolean;
}

export interface CustomerProfile {
  uid: string;
  name: string;
  email: string;
  phone: string;
  city?: string;
  preferredSize?: string;
  preferredFit?: 'Slim' | 'Regular' | 'Loose';
  addresses: CustomerAddress[];
  savedProductIds?: string[];
  createdAtUtc: string;
  updatedAtUtc: string;
}

export interface CartItem {
  id: string;
  shopId: string;
  shopCode: string;
  shopName: string;
  productId: string;
  variantId?: string;
  name: string;
  imageUrl?: string;
  color?: string;
  size?: string;
  design?: string;
  unit?: string;
  unitPrice: number;
  discountedUnitPrice: number;
  quantity: number;
  maxAvailableQty: number;
}

export type MarketplaceOfferType =
  | 'b1g1'
  | 'b2g1'
  | 'b3g1'
  | 'percentage'
  | 'fixed'
  | 'seasonal'
  | 'bundle'
  | 'free_delivery'
  | 'limited_time'
  | 'coupon'
  | 'min_purchase';

export interface MarketplaceOffer {
  id: string;
  shopId: string;
  shopName: string;
  title: string;
  description?: string;
  offerType: MarketplaceOfferType;
  couponCode?: string;
  buyQty?: number;
  getQty?: number;
  discountPct?: number;
  discountFixed?: number;
  minPurchaseAmount?: number;
  targetProductIds?: string[];
  targetCategory?: string;
  startsAtUtc: string;
  endsAtUtc: string;
  usageLimit?: number;
  usageCount: number;
  active: boolean;
  isPublicBanner?: boolean;
  createdAtUtc: string;
  updatedAtUtc: string;
}

export type MarketplaceOrderStatus =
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
  | 'Refunded'
  // Backward-compatible status aliases for existing records
  | 'NEW'
  | 'CONFIRMED'
  | 'PREPARING'
  | 'READY'
  | 'DISPATCHED'
  | 'OUT_FOR_DELIVERY'
  | 'DELIVERED'
  | 'CANCELLED'
  | 'RETURN_REQUESTED'
  | 'RETURNED'
  | 'REFUNDED';

export type OrderPaymentMethod = 'Easypaisa' | 'EasyPaisa' | 'COD';

export type OrderPaymentStatus =
  | 'Unpaid'
  | 'Payment Pending'
  | 'Payment Submitted'
  | 'Verified'
  | 'Failed'
  | 'Refund Pending'
  | 'Refunded';

export type OrderPaymentVerificationStatus =
  | 'not_required'
  | 'awaiting_proof'
  | 'pending_verification'
  | 'verified'
  | 'rejected';

export interface MarketplaceOrderItem {
  productId: string;
  variantId?: string;
  productName: string;
  description?: string;
  imageUrl?: string;
  color?: string;
  size?: string;
  design?: string;
  unit?: string;
  quantity: number;
  unitPrice: number;
  discountedUnitPrice: number;
  lineSubtotal: number;
  lineDiscount: number;
  lineFinalTotal: number;
}

export interface OrderConfirmationSnapshotItem {
  productId: string;
  variantId?: string;
  productName: string;
  description?: string;
  imageUrl?: string;
  color?: string;
  size?: string;
  quantity: number;
  regularUnitPrice: number;
  confirmedUnitPrice: number;
  discountApplied: number;
  lineFinalTotal: number;
}

export interface OrderConfirmationSnapshot {
  snapshotId: string;
  orderId: string;
  orderNumber: string;
  shopId: string;
  shopCode: string;
  shopName: string;
  customerUid: string;
  customerName: string;
  customerPhone: string;
  deliveryAddress?: MarketplaceOrder['deliveryAddress'];
  paymentMethod: OrderPaymentMethod;
  clothingSubtotalBeforeOffer: number;
  offerDiscountAmount: number;
  discountedClothingTotal: number;
  deliveryFeePkr: number;
  totalPayablePkr: number;
  commissionRate: 0.02;
  commissionAmountPkr: number;
  acceptedAtUtc: string;
  acceptedAtPkt: string;
  acceptedByUid: string;
  acceptedByName: string;
  items: OrderConfirmationSnapshotItem[];
}

export interface FailedDeliveryAttempt {
  attemptNumber: number;
  reason: string;
  riderName?: string;
  actorUid: string;
  actorName: string;
  atUtc: string;
}

export interface OrderTimelineEvent {
  status: MarketplaceOrderStatus;
  note?: string;
  actorUid?: string;
  actorName?: string;
  actorRole?: string;
  atUtc: string;
}

export interface MarketplaceOrder {
  id: string;
  orderNumber: string;
  parentCheckoutId?: string;
  clientRequestId?: string;
  shopId: string;
  shopCode: string;
  shopName: string;
  shopPhone?: string;
  customerUid: string;
  customerName: string;
  customerPhone: string;
  customerEmail?: string;
  fulfillmentType: 'delivery' | 'pickup';
  deliveryAddress?: {
    recipientName: string;
    phone: string;
    city: string;
    streetAddress: string;
    landmark?: string;
    deliveryNotes?: string;
  };
  items: MarketplaceOrderItem[];
  clothingSubtotalBeforeOffer: number;
  offerDiscountAmount: number;
  couponCodeApplied?: string;
  appliedOfferTitle?: string;
  discountedClothingTotal: number;
  deliveryChargePkr: number;
  grandTotalPayable: number;
  commissionRate: 0.02;
  commissionAmountPkr: number;
  commissionRecorded: boolean;
  commissionId?: string;
  paymentMethod: OrderPaymentMethod;
  paymentStatus?: OrderPaymentStatus;
  paymentVerificationStatus: OrderPaymentVerificationStatus;
  paymentTransactionId?: string;
  paymentSenderNumber?: string;
  paymentProofUrl?: string;
  paymentProofSubmittedAtUtc?: string;
  paymentVerifiedAtUtc?: string;
  paymentVerifiedByUid?: string;
  paymentRejectionReason?: string;
  status: MarketplaceOrderStatus;
  orderLocked?: boolean;
  acceptedAtUtc?: string;
  acceptedAtPkt?: string;
  acceptedByUid?: string;
  acceptedByName?: string;
  confirmationSnapshot?: OrderConfirmationSnapshot;
  amendmentCount?: number;
  rejectionOrCancelReason?: string;
  courierName?: string;
  deliveryPersonId?: string;
  driverName?: string;
  driverPhone?: string;
  trackingNumber?: string;
  expectedDeliveryDate?: string;
  deliveryOtpStatus?: 'none' | 'active' | 'verified' | 'expired' | 'locked' | 'overridden';
  deliveryOtpExpiresAtUtc?: string;
  deliveryOtpVerifiedAtUtc?: string;
  deliveryOtpOverrideReason?: string;
  failedDeliveryAttempts?: FailedDeliveryAttempt[];
  customRequestId?: string;
  deliveredAtUtc?: string;
  returnEligibleUntilUtc?: string;
  stockDeducted?: boolean;
  timeline: OrderTimelineEvent[];
  createdAtUtc: string;
  updatedAtUtc: string;
}

export interface OrderAmendmentRequest {
  id: string;
  orderId: string;
  orderNumber: string;
  shopId: string;
  shopName: string;
  customerUid: string;
  customerName: string;
  amendmentType: 'price_discount' | 'delivery_fee' | 'quantity_or_item' | 'delivery_address' | 'other';
  reason: string;
  originalSummary: {
    discountedClothingTotal: number;
    deliveryChargePkr: number;
    grandTotalPayable: number;
    items: MarketplaceOrderItem[];
  };
  proposedSummary: {
    discountedClothingTotal: number;
    deliveryChargePkr: number;
    grandTotalPayable: number;
    items: MarketplaceOrderItem[];
  };
  status: 'pending_customer' | 'approved' | 'rejected';
  requestedByUid: string;
  requestedByName: string;
  requestedAtUtc: string;
  respondedByUid?: string;
  respondedByName?: string;
  respondedAtUtc?: string;
  customerResponseNote?: string;
}

export interface OrderCancellationRequest {
  id: string;
  orderId: string;
  orderNumber: string;
  shopId: string;
  shopName: string;
  customerUid: string;
  customerName: string;
  requestedByRole: 'customer' | 'owner' | 'super_admin';
  requestedByUid: string;
  requestedByName: string;
  reason: string;
  previousOrderStatus: MarketplaceOrderStatus;
  status: 'pending' | 'approved' | 'rejected';
  refundRequired: boolean;
  reviewedByUid?: string;
  reviewedByName?: string;
  reviewedAtUtc?: string;
  reviewNote?: string;
  createdAtUtc: string;
  updatedAtUtc: string;
}

export interface CouponRedemptionRecord {
  id: string;
  offerId: string;
  couponCode: string;
  shopId: string;
  customerUid: string;
  orderId: string;
  redeemedAtUtc: string;
}

export interface DeliveryOtpStatusResponse {
  exists: boolean;
  orderId: string;
  shopId?: string;
  status: 'none' | 'active' | 'verified' | 'expired' | 'locked' | 'overridden';
  attempts?: number;
  maxAttempts?: number;
  remainingAttempts?: number;
  lockedUntilMs?: number;
  expiresAtMs?: number;
  expiresAtUtc?: string;
  verifiedAtUtc?: string;
  overrideReason?: string;
  maskedHint?: string;
  customerOtp?: string;
}

export interface CommissionEntry {
  id: string;
  orderId: string;
  orderNumber: string;
  shopId: string;
  shopCode: string;
  shopName: string;
  ownerUid?: string;
  orderDateUtc: string;
  deliveredAtUtc: string;
  discountedClothingSubtotal: number;
  deliveryChargeExcluded: number;
  commissionRate: 0.02;
  grossCommissionPkr: number;
  refundedClothingSubtotal: number;
  refundCommissionAdjustmentPkr: number;
  netCommissionPayablePkr: number;
  status: 'unpaid' | 'paid_pending_verify' | 'paid' | 'refunded_reversed';
  payoutId?: string;
  payoutMethod?: 'Easypaisa' | 'EasyPaisa';
  payoutRef?: string;
  payoutProofUrl?: string;
  settledAtUtc?: string;
  settledByUid?: string;
  settledByName?: string;
  createdAtUtc: string;
  updatedAtUtc: string;
}

export interface CommissionPayoutRecord {
  id: string;
  shopId: string;
  shopCode: string;
  shopName: string;
  ownerUid: string;
  ownerName: string;
  commissionIds: string[];
  amountPkr: number;
  method: 'Easypaisa' | 'EasyPaisa';
  transactionRef?: string;
  proofUrl?: string;
  notes?: string;
  status: 'pending_verification' | 'verified' | 'rejected';
  rejectionReason?: string;
  submittedAtUtc: string;
  verifiedAtUtc?: string;
  verifiedByUid?: string;
  verifiedByName?: string;
}

export interface CustomClothingRequest {
  id: string;
  requestNumber: string;
  customerUid: string;
  customerName: string;
  customerPhone: string;
  shopId: string;
  shopCode: string;
  shopName: string;
  title: string;
  category?: string;
  fabricPreference?: string;
  colorPreference?: string;
  designNotes: string;
  size: string;
  quantity: number;
  budgetPkr?: number;
  expectedDeliveryDate?: string;
  referencePhotos: string[];
  referenceVideos: string[];
  referenceFiles?: Array<{ name: string; url: string }>;
  status:
    | 'PENDING_SHOP'
    | 'QUOTED'
    | 'CUSTOMER_ACCEPTED'
    | 'CUSTOMER_REJECTED'
    | 'SHOP_REJECTED'
    | 'CONVERTED_TO_ORDER';
  shopResponse?: {
    quotedUnitPricePkr: number;
    quotedTotalPkr: number;
    deliveryChargePkr: number;
    estimatedReadyDays: string;
    notes?: string;
    alternativeSuggestions?: string;
    quotedAtUtc: string;
    respondedByUid: string;
    respondedByName: string;
  };
  rejectionReason?: string;
  orderId?: string;
  orderNumber?: string;
  createdAtUtc: string;
  updatedAtUtc: string;
}

export interface MarketplaceReturnRequest {
  id: string;
  returnNumber: string;
  orderId: string;
  orderNumber: string;
  shopId: string;
  shopName: string;
  customerUid: string;
  customerName: string;
  customerPhone: string;
  type: 'return' | 'exchange';
  items: Array<{
    productId: string;
    variantId?: string;
    productName: string;
    quantity: number;
    unitFinalPrice: number;
    exchangeDesiredVariant?: string;
  }>;
  reason: string;
  customerNotes?: string;
  evidencePhotos: string[];
  evidenceVideos?: string[];
  requestedRefundAmountPkr: number;
  approvedRefundAmountPkr?: number;
  refundMethod?: string;
  refundReference?: string;
  returnDeliveryPaidBy?: 'customer' | 'shop_if_defective' | 'shop';
  status:
    | 'REQUESTED'
    | 'MORE_INFO_NEEDED'
    | 'APPROVED'
    | 'REJECTED'
    | 'PICKUP_ARRANGED'
    | 'RECEIVED'
    | 'REFUNDED'
    | 'EXCHANGED';
  shopResponseNote?: string;
  rejectionReason?: string;
  pickupCourier?: string;
  pickupDate?: string;
  conditionVerified?: boolean;
  conditionNotes?: string;
  verifiedByUid?: string;
  verifiedAtUtc?: string;
  restocked?: boolean;
  commissionAdjusted?: boolean;
  createdAtUtc: string;
  updatedAtUtc: string;
}

export interface MarketplaceReview {
  id: string;
  orderId: string;
  orderNumber: string;
  productId?: string;
  productName?: string;
  shopId: string;
  shopName: string;
  customerUid: string;
  customerName: string;
  rating: number;
  comment: string;
  photos?: string[];
  verifiedPurchase: true;
  shopReply?: string;
  shopRepliedAtUtc?: string;
  reported?: boolean;
  reportReason?: string;
  reportedByUid?: string;
  moderationStatus?: 'visible' | 'hidden';
  moderatedByUid?: string;
  moderatedAtUtc?: string;
  createdAtUtc: string;
  updatedAtUtc: string;
}

export interface ShopReferralRecord {
  id: string;
  referralCode: string;
  referrerShopId: string;
  referrerShopName: string;
  referrerOwnerUid: string;
  referredShopId: string;
  referredShopName: string;
  referredOwnerUid: string;
  status: 'registered' | 'shop_approved' | 'first_order_completed' | 'reward_credited' | 'blocked_invalid';
  rewardAmountPkr: number;
  createdAtUtc: string;
  updatedAtUtc: string;
}

export interface PlatformMarketplaceSettings {
  id: 'marketplace';
  commissionRate: 0.02;
  commissionRateLocked: true;
  commissionAccountTitle: string;
  commissionEasypaisaNumber: string;
  easypaisaNumber?: string;
  easypaisaAccountName?: string;
  referralRewardEnabled: boolean;
  referralRewardPkr: number;
  sellerOnboardingOpen: boolean;
  autoApproveVerifiedShops: boolean;
  updatedAtUtc: string;
  updatedByUid?: string;
}

export interface MediaAuditLog {
  id: string;
  shopId: string;
  productId?: string;
  productName?: string;
  action: 'photo_added' | 'photo_deleted' | 'video_added' | 'video_deleted' | 'file_added' | 'file_deleted' | 'cover_changed' | 'reordered' | 'ai_extracted';
  mediaType: 'photo' | 'video' | 'file' | 'variant' | 'ai';
  summary: string;
  actorUid: string;
  actorName: string;
  createdAtUtc: string;
}

// ── Complaint & Dispute Management System ──

export type ComplaintCategory =
  | 'Order complaint'
  | 'Payment complaint'
  | 'Delivery complaint'
  | 'Wrong product'
  | 'Damaged product'
  | 'Refund complaint'
  | 'Shopkeeper behaviour'
  | 'Customer behaviour'
  | 'Platform complaint'
  | 'Account complaint'
  | 'Other';

export type ComplaintStatus =
  | 'Pending'
  | 'Under Review'
  | 'Information Required'
  | 'Approved'
  | 'Rejected'
  | 'Resolved'
  | 'Closed';

export interface ComplaintEvidenceAttachment {
  id: string;
  name: string;
  url: string;
  mimeType: string;
  sizeBytes: number;
  uploadedByUid: string;
  uploadedByRole: string;
  uploadedAtUtc: string;
}

export interface ComplaintResponseEntry {
  id: string;
  authorUid: string;
  authorName: string;
  authorRole: 'customer' | 'owner' | 'employee' | 'super_admin';
  message: string;
  kind: 'user_info' | 'admin_response' | 'reopen_reason';
  createdAtUtc: string;
}

export interface ComplaintDecisionLog {
  id: string;
  adminUid: string;
  adminName: string;
  action: string;
  previousStatus: ComplaintStatus;
  newStatus: ComplaintStatus;
  reason: string;
  refundAuthorizedPkr?: number;
  timestampUtc: string;
}

export interface ComplaintTicket {
  id: string;
  ticketNumber: string;
  userId: string;
  userName: string;
  userRole: 'customer' | 'owner' | 'employee' | 'super_admin';
  userEmail?: string;
  shopId?: string;
  shopName?: string;
  orderId?: string;
  orderNumber?: string;
  category: ComplaintCategory;
  description: string;
  evidence: ComplaintEvidenceAttachment[];
  status: ComplaintStatus;
  responses: ComplaintResponseEntry[];
  decisionHistory: ComplaintDecisionLog[];
  refundAuthorizedPkr?: number;
  reopenCount: number;
  submittedAtUtc: string;
  updatedAtUtc: string;
}

// ── Universal App Sharing & User-to-User Referral System ──

export type ReferralStatus =
  | 'registered'
  | 'verified'
  | 'suspicious'
  | 'reward_approved'
  | 'blocked';

export type ReferralChannel = 'whatsapp' | 'facebook' | 'sms' | 'copy' | 'native_share' | 'link_visit';

export interface UserReferralCodeDoc {
  code: string;
  uid: string;
  name: string;
  role: AppRole;
  shopId?: string;
  shopName?: string;
  active: boolean;
  createdAtUtc: string;
}

export interface UserReferralRecord {
  id: string;
  referralCode: string;
  referrerUid: string;
  referrerName: string;
  referrerRole: AppRole;
  referredUid: string;
  referredName: string;
  referredRole: AppRole;
  status: ReferralStatus;
  reviewReason?: string;
  reviewedByUid?: string;
  reviewedByName?: string;
  reviewedAtUtc?: string;
  createdAtUtc: string;
  createdAtPkt: string;
  updatedAtUtc: string;
}

export interface ReferralEventDoc {
  id: string;
  type: 'share' | 'click';
  referralCode: string;
  referrerUid: string;
  referrerName: string;
  referrerRole: AppRole;
  channel: ReferralChannel;
  createdAtUtc: string;
  createdAtPkt: string;
}

// ---------------------------------------------------------------------------
// Fabric Thaan, Cutting, Measurement, Colour-Wise & Unstitched Suit Types
// ---------------------------------------------------------------------------
export type FabricMeasurementUnit = 'meter' | 'yard' | 'gaz' | 'foot' | 'inch' | 'custom';

export type FabricSaleMode = 'full_thaan' | 'fabric_cut' | 'complete_suit' | 'suit_piece' | 'standard';

export interface FabricUnitConfig {
  id: 'units';
  shopId: string;
  defaultUnit: FabricMeasurementUnit;
  customUnitNameEn: string;
  customUnitNameUr: string;
  /** Conversion factors to 1 meter — configurable per shop (do NOT assume yard == gaz == meter!) */
  toMeters: Record<FabricMeasurementUnit, number>;
  updatedAtUtc: string;
  updatedByUid?: string;
}

export interface FabricCategoryEntry {
  id: string;
  group: 'A' | 'B' | 'C' | 'custom';
  nameEn: string;
  nameUr: string;
  active: boolean;
  isCustom?: boolean;
}

export interface FabricCategoriesConfig {
  id: 'categories';
  shopId: string;
  items: FabricCategoryEntry[];
  customBrands: string[];
  customQualities: string[];
  updatedAtUtc: string;
  updatedByUid?: string;
}

export interface FabricColorOption {
  id: string;
  nameEn: string;
  nameUr: string;
  hexCode: string;
  active: boolean;
  isCustom?: boolean;
}

export interface FabricColorsConfig {
  id: 'colors';
  shopId: string;
  items: FabricColorOption[];
  updatedAtUtc: string;
  updatedByUid?: string;
}

export interface FabricThaanRecord {
  id: string;
  shopId: string;
  productId?: string;
  thaanCode: string;
  barcode?: string;
  fabricName: string;
  fabricNameUr?: string;
  categoryGroup: 'A' | 'B' | 'C' | 'custom';
  categoryName: string;
  fabricType?: string;
  brandName?: string;
  design?: string;
  quality?: string;
  colorName: string;
  colorNameUr?: string;
  colorHex: string;
  imageUrls: string[];
  supplierName?: string;
  purchaseDate: string;
  baseUnit: FabricMeasurementUnit;
  originalLength: number;
  remainingLength: number;
  sellingPriceFullThaan: number;
  sellingPricePerUnit: Partial<Record<FabricMeasurementUnit, number>>;
  status: 'in_stock' | 'low_stock' | 'sold_out' | 'damaged' | 'archived';
  notes?: string;
  createdByUid: string;
  createdByName: string;
  createdAtUtc: string;
  updatedAtUtc: string;
}

/** Private cost document stored separately in shops/{shopId}/fabric_thaan_costs/{thaanId} */
export interface FabricThaanCostRecord {
  thaanId: string;
  shopId: string;
  purchasePriceFullThaan: number;
  purchaseCostPerUnit: Partial<Record<FabricMeasurementUnit, number>>;
  supplierName?: string;
  updatedAtUtc: string;
  updatedByUid?: string;
}

export type FabricCutLogAction =
  | 'THAAN_ADDED'
  | 'FULL_THAAN_SOLD'
  | 'FABRIC_CUT_SOLD'
  | 'SUIT_SPLIT'
  | 'SUIT_PIECE_SOLD'
  | 'FABRIC_RETURN'
  | 'COLOR_EXCHANGE'
  | 'MEASUREMENT_CORRECTION'
  | 'DAMAGED_FABRIC'
  | 'STOCK_ADJUSTMENT';

export interface FabricCutLogRecord {
  id: string;
  shopId: string;
  action: FabricCutLogAction;
  thaanId?: string;
  thaanCode?: string;
  productId?: string;
  productName: string;
  categoryName?: string;
  colorName?: string;
  colorHex?: string;
  design?: string;
  unit: FabricMeasurementUnit | 'suit' | 'piece';
  quantityDelta: number;
  quantitySold?: number;
  deductedInBaseUnit?: number;
  previousRemaining: number;
  newRemaining: number;
  ratePerUnit?: number;
  totalSellingAmount?: number;
  invoiceNumber?: string;
  reason?: string;
  actorUid: string;
  actorName: string;
  createdAtUtc: string;
}

