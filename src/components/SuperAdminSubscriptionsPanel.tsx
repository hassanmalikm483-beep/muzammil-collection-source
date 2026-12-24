import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  Ban,
  Bell,
  CalendarPlus,
  CheckCheck,
  CheckCircle2,
  Clock,
  CreditCard,
  Eye,
  FileText,
  Gift,
  History,
  Lock,
  MessageCircle,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Settings,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Unlock,
  Users,
  X,
  XCircle,
} from 'lucide-react';
import { formatPKR, t } from '../i18n';
import { fetchShopMembers, hasSuperAdminPermission, isPrimarySuperAdminUser } from '../lib/firebaseAuthShop';
import { formatUtcToKarachi } from '../lib/timePkt';
import { getLanguageDirection } from '../lib/worldLanguages';
import { formatBilingualPair, inferBilingualCategory } from '../lib/bilingualNotifications';
import {
  CREATOR_FOOTER_TEXT,
  DEFAULT_ADVANCE_PLAN_MONTHS,
  DEFAULT_NOTIFICATION_SETTINGS,
  DEFAULT_PLATFORM_SUBSCRIPTION_SETTINGS,
  EASYPAISA_ACCOUNT_HOLDER,
  EASYPAISA_NUMBER,
  SUBSCRIPTION_PRICE_PKR,
  buildAdvancePlanOptions,
  buildOwnerWhatsAppReminderLink,
  ensureCurrentMonthlyCycleForShop,
  evaluateShopSubscription,
  fetchExtraTimeRequests,
  fetchMonthlyPaymentCycles,
  fetchNotificationSettings,
  fetchSuperAdminSubscriptionOverview,
  markSuperAdminNotificationRead,
  reconcileSuperAdminPaymentAlertsAndStats,
  registerWebPushTokenIfConfigured,
  rejectExtraTimeRequest,
  saveNotificationSettings,
  savePlatformSubscriptionSettings,
  subscribeSuperAdminNotifications,
  superAdminApprovePayment,
  superAdminFreeActivateShop,
  superAdminGrant10ExtraDays,
  superAdminGrantExtraPaymentTime,
  superAdminManageShopSubscription,
  superAdminRejectPayment,
  type ReconciledPaymentStats,
  type SuperAdminShopEmergencyAction,
  type SuperAdminSubscriptionOverview,
} from '../lib/subscription';
import { SubscriptionStatusBadge } from './SubscriptionBannerAndModal';
import type {
  ExtraTimeRequest,
  Language,
  MonthlyPaymentCycle,
  PlatformNotificationSettings,
  PlatformSubscriptionSettings,
  PlatformUserRow,
  ShopDocument,
  SubscriptionPayment,
  SuperAdminNotification,
  User,
} from '../types';

export type SuperAdminSubSection =
  | 'payment_requests'
  | 'advance_payments'
  | 'approved_payments'
  | 'rejected_payments'
  | 'payment_history'
  | 'active_subscriptions'
  | 'expired_subscriptions'
  | 'monthly_cycles'
  | 'extra_time_requests'
  | 'free_activations'
  | 'payment_settings';

type BillingStatusFilter =
  | 'all'
  | 'paid'
  | 'unpaid'
  | 'pending'
  | 'overdue'
  | 'suspended'
  | 'extra_time'
  | 'upcoming';

interface SuperAdminSubscriptionsPanelProps {
  lang?: Language;
  user: User;
  shops: ShopDocument[];
  users: PlatformUserRow[];
  onRefreshPlatform: () => Promise<void>;
  onOpenNotifications?: () => void;
  onNotify: (msg: string, type?: 'success' | 'error') => void;
}

export function SuperAdminSubscriptionsPanel({
  lang = 'en',
  user,
  shops,
  users,
  onRefreshPlatform,
  onOpenNotifications,
  onNotify,
}: SuperAdminSubscriptionsPanelProps) {
  const isUr = lang === 'ur';
  const isAuthorizedSuperAdmin = hasSuperAdminPermission(user, 'canManagePayments');
  const isPrimarySuperAdmin = isPrimarySuperAdminUser(user);
  const sectionBodyRef = useRef<HTMLDivElement | null>(null);

  const [overview, setOverview] = useState<SuperAdminSubscriptionOverview | null>(null);
  const [monthlyCycles, setMonthlyCycles] = useState<MonthlyPaymentCycle[]>([]);
  const [extraTimeRequests, setExtraTimeRequests] = useState<ExtraTimeRequest[]>([]);
  const [billingFilter, setBillingFilter] = useState<BillingStatusFilter>('all');
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);

  // Primary-only custom extra days & extra-time request modal states
  const [customExtraModal, setCustomExtraModal] = useState<{
    shop: ShopDocument;
    request?: ExtraTimeRequest;
  } | null>(null);
  const [customExtraDays, setCustomExtraDays] = useState('10');
  const [customExtraReason, setCustomExtraReason] = useState('');
  const [rejectExtraTarget, setRejectExtraTarget] = useState<ExtraTimeRequest | null>(null);
  const [rejectExtraNotes, setRejectExtraNotes] = useState('');

  // 9 Dedicated Super Admin Subscription & Payment Sections + Monthly Cycles & Extra Time Requests
  const [activeSection, setActiveSection] = useState<SuperAdminSubSection>('payment_requests');
  const [historySubTab, setHistorySubTab] = useState<'payments' | 'events' | 'audit'>('payments');
  const [paymentStatusFilter, setPaymentStatusFilter] = useState<'all' | 'pending' | 'approved' | 'rejected'>('all');

  // Persistent Super Admin Alerts, 20-Payment Stats & Push Config
  const [saNotifications, setSaNotifications] = useState<SuperAdminNotification[]>([]);
  const [paymentStats, setPaymentStats] = useState<ReconciledPaymentStats | null>(null);
  const [pushSettingsOpen, setPushSettingsOpen] = useState(false);
  const [pushSettings, setPushSettings] = useState<PlatformNotificationSettings>(DEFAULT_NOTIFICATION_SETTINGS);
  const [savingPushSettings, setSavingPushSettings] = useState(false);
  const [pushStatusMsg, setPushStatusMsg] = useState('');

  // Super Admin EasyPaisa & Plan Settings Form
  const [savingSettings, setSavingSettings] = useState(false);
  const [settingsForm, setSettingsForm] = useState<PlatformSubscriptionSettings>(
    DEFAULT_PLATFORM_SUBSCRIPTION_SETTINGS
  );
  const [advanceMonthsText, setAdvanceMonthsText] = useState(DEFAULT_ADVANCE_PLAN_MONTHS.join(', '));

  // Free Activation Modal (Button 2 — No payment required)
  const [freeModalOpen, setFreeModalOpen] = useState(false);
  const [freeShopId, setFreeShopId] = useState('');
  const [freeDaysMode, setFreeDaysMode] = useState<'30' | 'custom'>('30');
  const [freeCustomDays, setFreeCustomDays] = useState('30');
  const [freeReason, setFreeReason] = useState('');
  const [freeSubmitting, setFreeSubmitting] = useState(false);

  // Approve / View Details / Reject / Receipt / Emergency / Employees / History Modals
  const [approveTarget, setApproveTarget] = useState<SubscriptionPayment | null>(null);
  const [approveRemarks, setApproveRemarks] = useState('');
  const [approveDurationDays, setApproveDurationDays] = useState('30');
  const [detailPayment, setDetailPayment] = useState<SubscriptionPayment | null>(null);

  const [rejectTarget, setRejectTarget] = useState<SubscriptionPayment | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const [receiptPreview, setReceiptPreview] = useState<SubscriptionPayment | null>(null);

  const [extraDaysModal, setExtraDaysModal] = useState<{
    shop: ShopDocument;
    action: SuperAdminShopEmergencyAction;
    title: string;
    showDaysInput: boolean;
  } | null>(null);
  const [extraDaysValue, setExtraDaysValue] = useState('15');
  const [actionReason, setActionReason] = useState('');

  const [employeesModalShop, setEmployeesModalShop] = useState<ShopDocument | null>(null);
  const [employeesList, setEmployeesList] = useState<User[]>([]);
  const [loadingEmployees, setLoadingEmployees] = useState(false);

  const [shopHistoryModal, setShopHistoryModal] = useState<ShopDocument | null>(null);

  const loadOverview = useCallback(async () => {
    if (!isAuthorizedSuperAdmin) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const [data, notifCfg, cycles, extraReqs] = await Promise.all([
        fetchSuperAdminSubscriptionOverview(user),
        fetchNotificationSettings(),
        fetchMonthlyPaymentCycles(user).catch(() => [] as MonthlyPaymentCycle[]),
        isPrimarySuperAdmin
          ? fetchExtraTimeRequests(user).catch(() => [] as ExtraTimeRequest[])
          : Promise.resolve([] as ExtraTimeRequest[]),
      ]);
      setOverview(data);
      setSettingsForm(data.settings);
      setAdvanceMonthsText((data.settings.advancePlanMonths || DEFAULT_ADVANCE_PLAN_MONTHS).join(', '));
      setPushSettings(notifCfg);
      setMonthlyCycles(cycles);
      setExtraTimeRequests(extraReqs);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to load subscription records.', 'error');
    } finally {
      setLoading(false);
    }
  }, [isAuthorizedSuperAdmin, isPrimarySuperAdmin, onNotify, user]);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  useEffect(() => {
    if (!isAuthorizedSuperAdmin) return;
    const unsub = subscribeSuperAdminNotifications((items) => {
      setSaNotifications(items);
    });
    return () => unsub();
  }, [isAuthorizedSuperAdmin]);

  useEffect(() => {
    if (!overview || !isAuthorizedSuperAdmin) return;
    let active = true;
    void reconcileSuperAdminPaymentAlertsAndStats(user, overview.payments, saNotifications)
      .then((stats) => {
        if (active) setPaymentStats(stats);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [isAuthorizedSuperAdmin, overview, saNotifications, user]);

  const shopMap = useMemo(() => {
    const m = new Map<string, ShopDocument>();
    for (const s of shops) m.set(s.shopId, s);
    return m;
  }, [shops]);

  const allPayments = useMemo(() => overview?.payments || [], [overview]);
  const pendingPayments = useMemo(() => allPayments.filter((p) => p.status === 'pending'), [allPayments]);
  const advancePayments = useMemo(
    () =>
      allPayments.filter(
        (p) => Boolean(p.isAdvanceRenewal) || Number(p.planMonths || 1) > 1 || Number(p.durationDays || 30) > 35
      ),
    [allPayments]
  );
  const approvedPayments = useMemo(() => allPayments.filter((p) => p.status === 'approved'), [allPayments]);
  const rejectedPayments = useMemo(() => allPayments.filter((p) => p.status === 'rejected'), [allPayments]);

  const filteredHistoryPayments = useMemo(() => {
    if (paymentStatusFilter === 'all') return allPayments;
    return allPayments.filter((p) => p.status === paymentStatusFilter);
  }, [allPayments, paymentStatusFilter]);

  const approvedRevenue = useMemo(
    () => approvedPayments.reduce((acc, p) => acc + Number(p.amount || 0), 0),
    [approvedPayments]
  );

  const shopEvaluations = useMemo(
    () => shops.map((s) => ({ shop: s, evalRes: evaluateShopSubscription(s, Date.now(), settingsForm) })),
    [shops, settingsForm]
  );

  const filteredShopEvaluations = useMemo(() => {
    if (billingFilter === 'all') return shopEvaluations;
    return shopEvaluations.filter(({ shop, evalRes }) => {
      const hasPending = allPayments.some((p) => p.shopId === shop.shopId && p.status === 'pending');
      switch (billingFilter) {
        case 'paid':
          return !evalRes.isOverdue && !evalRes.isExpired && !evalRes.isLocked && evalRes.effectiveStatus === 'active';
        case 'unpaid':
          return evalRes.isOverdue || evalRes.isExpired || evalRes.effectiveStatus === 'free_trial';
        case 'pending':
          return hasPending || evalRes.effectiveStatus === 'payment_pending';
        case 'overdue':
          return evalRes.isOverdue || evalRes.isExpired;
        case 'suspended':
          return shop.status === 'suspended' || Boolean(shop.manuallyLocked) || evalRes.isLocked;
        case 'extra_time':
          return evalRes.isExtraTimeActive;
        case 'upcoming':
          return !evalRes.isExpired && evalRes.isReminderWindow;
        default:
          return true;
      }
    });
  }, [shopEvaluations, billingFilter, allPayments]);

  const activeSubscriptionShops = useMemo(
    () => shopEvaluations.filter((x) => !x.evalRes.isExpired && !x.evalRes.isLocked),
    [shopEvaluations]
  );

  const expiredSubscriptionShops = useMemo(
    () => shopEvaluations.filter((x) => x.evalRes.isOverdue || x.evalRes.isExpired || x.evalRes.isLocked),
    [shopEvaluations]
  );

  const pendingExtraTimeRequests = useMemo(
    () => extraTimeRequests.filter((r) => r.status === 'pending'),
    [extraTimeRequests]
  );

  const freeActivationHistory = useMemo(
    () =>
      (overview?.history || []).filter(
        (h) =>
          h.eventType === 'free_activation' ||
          h.eventType === 'manual_unlock' ||
          h.eventType === 'extra_days_added' ||
          h.eventType === 'grant_10_extra_days' ||
          h.eventType === 'extra_time_approved'
      ),
    [overview]
  );

  const expiringSoonCount = useMemo(
    () => shopEvaluations.filter((x) => !x.evalRes.isLocked && x.evalRes.isReminderWindow).length,
    [shopEvaluations]
  );

  const lockedShopsCount = useMemo(
    () => shopEvaluations.filter((x) => x.evalRes.isLocked).length,
    [shopEvaluations]
  );

  const previewAdvancePlans = useMemo(() => {
    const parsed = Array.from(
      new Set(
        advanceMonthsText
          .split(/[,\s]+/)
          .map((x) => Number(x.trim()))
          .filter((n) => Number.isFinite(n) && n >= 1 && n <= 24)
          .map((n) => Math.round(n))
      )
    ).sort((a, b) => a - b);
    return buildAdvancePlanOptions({
      ...settingsForm,
      advancePlanMonths: parsed.length > 0 ? parsed : DEFAULT_ADVANCE_PLAN_MONTHS,
    });
  }, [advanceMonthsText, settingsForm]);

  const handleSaveSettings = async (e: FormEvent) => {
    e.preventDefault();
    setSavingSettings(true);
    try {
      const parsedMonths = Array.from(
        new Set(
          advanceMonthsText
            .split(/[,\s]+/)
            .map((x) => Number(x.trim()))
            .filter((n) => Number.isFinite(n) && n >= 1 && n <= 24)
            .map((n) => Math.round(n))
        )
      ).sort((a, b) => a - b);

      const saved = await savePlatformSubscriptionSettings(user, {
        accountHolderName: settingsForm.accountHolderName,
        easypaisaNumber: settingsForm.easypaisaNumber,
        subscriptionPricePkr: settingsForm.subscriptionPricePkr,
        subscriptionDurationDays: settingsForm.subscriptionDurationDays,
        freeTrialDays: settingsForm.freeTrialDays,
        advancePlanMonths: parsedMonths.length > 0 ? parsedMonths : DEFAULT_ADVANCE_PLAN_MONTHS,
        autoSuspendEnabled: isPrimarySuperAdmin ? Boolean(settingsForm.autoSuspendEnabled) : undefined,
        instructionsEn: settingsForm.instructionsEn,
        instructionsUr: settingsForm.instructionsUr,
      });
      setSettingsForm(saved);
      setAdvanceMonthsText((saved.advancePlanMonths || DEFAULT_ADVANCE_PLAN_MONTHS).join(', '));
      onNotify(
        isUr
          ? 'ایزی پیسہ اور سبسکرپشن سیٹنگز محفوظ ہو گئیں۔'
          : 'EasyPaisa & advance subscription plan settings saved.',
        'success'
      );
      await loadOverview();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to save subscription settings.', 'error');
    } finally {
      setSavingSettings(false);
    }
  };

  const handleSavePushSettings = async (e: FormEvent) => {
    e.preventDefault();
    setSavingPushSettings(true);
    try {
      const saved = await saveNotificationSettings(user, {
        webPushVapidKey: pushSettings.webPushVapidKey,
        enableBrowserPush: pushSettings.enableBrowserPush,
        enableSoundAlert: pushSettings.enableSoundAlert,
      });
      setPushSettings(saved);
      onNotify(
        isUr ? 'نوٹیفکیشن اور پش سیٹنگز محفوظ ہو گئیں۔' : 'Push & real-time notification settings saved.',
        'success'
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to save notification settings.', 'error');
    } finally {
      setSavingPushSettings(false);
    }
  };

  const handleEnableDevicePush = async () => {
    const res = await registerWebPushTokenIfConfigured(user);
    setPushStatusMsg(res.message);
    onNotify(res.message, res.status === 'registered' ? 'success' : 'error');
  };

  const openApproveModal = (p: SubscriptionPayment) => {
    setApproveTarget(p);
    setApproveRemarks(p.adminRemarks || '');
    setApproveDurationDays(String(p.durationDays || settingsForm.subscriptionDurationDays || 30));
  };

  const handleConfirmApprove = async (e: FormEvent) => {
    e.preventDefault();
    if (!approveTarget) return;
    const shop = shopMap.get(approveTarget.shopId);
    if (!shop) {
      onNotify('Target shop document was not found.', 'error');
      return;
    }
    setBusyId(approveTarget.id);
    try {
      const days = Math.max(1, Math.min(3650, Math.round(Number(approveDurationDays || approveTarget.durationDays || 30))));
      const res = await superAdminApprovePayment(user, approveTarget, shop, {
        durationDaysOverride: days,
        adminRemarks: approveRemarks.trim() || undefined,
      });
      onNotify(
        isUr
          ? `"${shop.name}" کی ادائیگی منظور ہو گئی اور ایپ ${formatUtcToKarachi(res.newExpiryUtc).pktDisplay} تک فعال کر دی گئی۔`
          : `Approved Rs. ${approveTarget.amount} (+${days}d) for "${shop.name}". Active until ${formatUtcToKarachi(res.newExpiryUtc).pktDisplay}.`,
        'success'
      );
      setApproveTarget(null);
      setApproveRemarks('');
      setDetailPayment(null);
      await Promise.all([loadOverview(), onRefreshPlatform()]);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Approval failed.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleOpenFreeModal = (targetShop?: ShopDocument) => {
    setFreeShopId(targetShop?.shopId || shops[0]?.shopId || '');
    setFreeDaysMode('30');
    setFreeCustomDays(String(settingsForm.subscriptionDurationDays || 30));
    setFreeReason('');
    setFreeModalOpen(true);
  };

  const handleConfirmFreeActivation = async (e: FormEvent) => {
    e.preventDefault();
    const targetShop = shopMap.get(freeShopId);
    if (!targetShop) {
      onNotify('Please select a valid shop for free activation.', 'error');
      return;
    }
    const days =
      freeDaysMode === '30'
        ? settingsForm.subscriptionDurationDays || 30
        : Math.max(1, Math.min(3650, Math.round(Number(freeCustomDays || 30))));

    setFreeSubmitting(true);
    try {
      const res = await superAdminFreeActivateShop(user, targetShop, days, freeReason);
      onNotify(
        isUr
          ? `"${targetShop.name}" کو بغیر پیسے کے ${days} دن کی مفت منظوری دے دی گئی۔`
          : `Free Activation (+${days} days) granted for "${targetShop.name}". Active until ${formatUtcToKarachi(res.newExpiryUtc).pktDisplay}.`,
        'success'
      );
      setFreeModalOpen(false);
      setFreeReason('');
      await Promise.all([loadOverview(), onRefreshPlatform()]);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Free activation failed.', 'error');
    } finally {
      setFreeSubmitting(false);
    }
  };

  const handleConfirmReject = async (e: FormEvent) => {
    e.preventDefault();
    if (!rejectTarget) return;
    const shop = shopMap.get(rejectTarget.shopId);
    if (!shop) {
      onNotify('Target shop document was not found.', 'error');
      return;
    }
    setBusyId(rejectTarget.id);
    try {
      await superAdminRejectPayment(user, rejectTarget, shop, rejectReason);
      onNotify(`Rejected payment ${rejectTarget.id} for "${shop.name}".`, 'success');
      setRejectTarget(null);
      setRejectReason('');
      setDetailPayment(null);
      await Promise.all([loadOverview(), onRefreshPlatform()]);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Rejection failed.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const runEmergencyAction = async (
    shop: ShopDocument,
    action: SuperAdminShopEmergencyAction,
    opts?: { extraDays?: number; reason?: string }
  ) => {
    setBusyId(shop.shopId);
    try {
      await superAdminManageShopSubscription(user, shop, action, opts);
      onNotify(`Updated subscription control (${action.replace(/_/g, ' ')}) for "${shop.name}".`, 'success');
      await Promise.all([loadOverview(), onRefreshPlatform()]);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Action failed.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleConfirmModalAction = async (e: FormEvent) => {
    e.preventDefault();
    if (!extraDaysModal) return;
    const days = Math.max(1, Math.min(3650, Number(extraDaysValue || 1)));
    await runEmergencyAction(extraDaysModal.shop, extraDaysModal.action, {
      extraDays: extraDaysModal.showDaysInput ? days : undefined,
      reason: actionReason,
    });
    setExtraDaysModal(null);
    setActionReason('');
  };

  // Primary Super Admin ONLY — Grant Quick 10 Extra Days
  const handleQuick10ExtraDays = async (shop: ShopDocument) => {
    if (!isPrimarySuperAdmin) {
      onNotify('Restricted: Only Primary Super Admin can grant Extra Payment Time.', 'error');
      return;
    }
    setBusyId(shop.shopId);
    try {
      const res = await superAdminGrant10ExtraDays(user, shop);
      onNotify(
        isUr
          ? `"${shop.name}" کو ادائیگی کے لیے +10 اضافی دن دیے گئے (${res.newDeadlinePkt})۔`
          : `Granted +10 Extra Payment Days to "${shop.name}". New deadline: ${res.newDeadlinePkt}.`,
        'success'
      );
      await Promise.all([loadOverview(), onRefreshPlatform()]);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to grant 10 extra days.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  // Primary Super Admin ONLY — Grant Custom Extra Days (or approve an owner request)
  const handleConfirmCustomExtraDays = async (e: FormEvent) => {
    e.preventDefault();
    if (!isPrimarySuperAdmin || !customExtraModal) return;
    const days = Math.max(1, Math.min(365, Math.round(Number(customExtraDays || 10))));
    setBusyId(customExtraModal.request?.id || customExtraModal.shop.shopId);
    try {
      const res = await superAdminGrantExtraPaymentTime(
        user,
        customExtraModal.shop,
        days,
        customExtraReason,
        customExtraModal.request?.id
      );
      onNotify(
        `Granted +${res.daysGranted} Extra Payment Day(s) to "${customExtraModal.shop.name}". New deadline: ${res.newDeadlinePkt}.`,
        'success'
      );
      setCustomExtraModal(null);
      setCustomExtraReason('');
      await Promise.all([loadOverview(), onRefreshPlatform()]);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to grant extra payment time.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  // Primary Super Admin ONLY — Reject Owner Extra-Time Request
  const handleConfirmRejectExtraRequest = async (e: FormEvent) => {
    e.preventDefault();
    if (!isPrimarySuperAdmin || !rejectExtraTarget) return;
    setBusyId(rejectExtraTarget.id);
    try {
      await rejectExtraTimeRequest(user, rejectExtraTarget, rejectExtraNotes);
      onNotify(`Declined extra-time request for "${rejectExtraTarget.shopName}".`, 'success');
      setRejectExtraTarget(null);
      setRejectExtraNotes('');
      await loadOverview();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to reject extra-time request.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  // Generate current month billing cycle rows across all shops
  const handleSyncMonthlyCycles = async () => {
    if (!isAuthorizedSuperAdmin) return;
    setBusyId('sync_cycles');
    try {
      await Promise.all(shops.map((s) => ensureCurrentMonthlyCycleForShop(s, settingsForm)));
      onNotify(`Synced monthly billing cycles for ${shops.length} shop(s).`, 'success');
      await loadOverview();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to sync monthly billing cycles.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const openEmployeesModal = async (shop: ShopDocument) => {
    setEmployeesModalShop(shop);
    setLoadingEmployees(true);
    try {
      const members = await fetchShopMembers(shop.shopId);
      setEmployeesList(members.filter((m) => m.role === 'employee'));
    } catch {
      const fallback = users
        .filter((u) => u.shopId === shop.shopId && u.role === 'employee')
        .map<User>((u) => ({
          id: u.uid,
          name: u.name,
          username: u.email.split('@')[0],
          email: u.email,
          role: 'employee',
          shopId: shop.shopId,
          isActive: u.status === 'active',
          status: u.status === 'active' || u.status === 'removed' || u.status === 'suspended' ? u.status : 'inactive',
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
          created_at: u.createdAtUtc,
          last_login_at: u.lastLoginAtUtc,
        }));
      setEmployeesList(fallback);
    } finally {
      setLoadingEmployees(false);
    }
  };

  const switchSection = (sec: SuperAdminSubSection) => {
    setActiveSection(sec);
    if (sec === 'payment_history') {
      setHistorySubTab('payments');
      setPaymentStatusFilter('all');
    }
    sectionBodyRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  if (!isAuthorizedSuperAdmin) {
    return (
      <div className="rounded-2xl bg-red-50 border border-red-200 p-6 text-center text-sm font-semibold text-red-700">
        Access Restricted — Payment screenshots and approvals require authorized Super Admin permission.
      </div>
    );
  }

  const sectionTabs: Array<{
    id: SuperAdminSubSection;
    labelEn: string;
    labelUr: string;
    count?: number;
    badgeCls?: string;
  }> = [
    {
      id: 'payment_requests',
      labelEn: '1. Payment Requests',
      labelUr: '1. زیر التواء درخواستیں',
      count: pendingPayments.length,
      badgeCls: pendingPayments.length > 0 ? 'bg-amber-500 text-black' : 'bg-white/15 text-white',
    },
    {
      id: 'advance_payments',
      labelEn: '2. Advance Payments',
      labelUr: '2. ایڈوانس ادائیگیاں',
      count: advancePayments.length,
    },
    {
      id: 'approved_payments',
      labelEn: '3. Approved Payments',
      labelUr: '3. منظور شدہ ادائیگیاں',
      count: approvedPayments.length,
    },
    {
      id: 'rejected_payments',
      labelEn: '4. Rejected Payments',
      labelUr: '4. مسترد ادائیگیاں',
      count: rejectedPayments.length,
    },
    {
      id: 'payment_history',
      labelEn: '5. Payment History',
      labelUr: '5. مکمل ہسٹری و لاگز',
      count: allPayments.length,
    },
    {
      id: 'active_subscriptions',
      labelEn: '6. Active Subscriptions',
      labelUr: '6. فعال دکانیں',
      count: activeSubscriptionShops.length,
    },
    {
      id: 'expired_subscriptions',
      labelEn: '7. Expired Subscriptions',
      labelUr: '7. ختم / لاک دکانیں',
      count: expiredSubscriptionShops.length,
    },
    {
      id: 'monthly_cycles',
      labelEn: 'Monthly Billing Cycles',
      labelUr: 'ماہانہ بلنگ سائیکل',
      count: monthlyCycles.length,
    },
    ...(isPrimarySuperAdmin
      ? [
          {
            id: 'extra_time_requests' as const,
            labelEn: 'Extra Time Requests',
            labelUr: 'اضافی مہلت کی درخواستیں',
            count: pendingExtraTimeRequests.length,
            badgeCls: pendingExtraTimeRequests.length > 0 ? 'bg-amber-400 text-black' : 'bg-white/15 text-white',
          },
        ]
      : []),
    {
      id: 'free_activations',
      labelEn: '8. Free / Manual Activations',
      labelUr: '8. مفت / دستی منظوری',
      count: freeActivationHistory.length,
    },
    {
      id: 'payment_settings',
      labelEn: '9. Payment Settings',
      labelUr: '9. ایزی پیسہ سیٹنگز',
    },
  ];

  const renderPaymentCards = (list: SubscriptionPayment[], emptyEn: string, emptyUr: string) => {
    if (list.length === 0) {
      return (
        <div className="p-8 text-center text-xs text-slate-500">
          {isUr ? emptyUr : emptyEn}
        </div>
      );
    }
    return (
      <div className="divide-y divide-slate-100">
        {list.map((p) => {
          const targetShop = shopMap.get(p.shopId);
          const evalRes = targetShop ? evaluateShopSubscription(targetShop) : null;
          const isAdv = Boolean(p.isAdvanceRenewal) || Number(p.planMonths || 1) > 1 || Number(p.durationDays || 30) > 35;
          const waSourceShop: Partial<ShopDocument> = targetShop || {
            shopId: p.shopId,
            shopCode: p.shopCode,
            name: p.shopName,
            ownerName: p.ownerName,
            ownerPhone: p.registeredPhone || p.senderPhone,
            ownerWhatsApp: p.registeredPhone || p.senderPhone,
          };
          const paymentStatusLabel =
            p.status === 'pending'
              ? `Pending Approval (TID: ${p.transactionRef})`
              : p.status === 'rejected'
                ? 'Payment Rejected — Renewal Required'
                : 'Paid / Approved';
          const waInfo = buildOwnerWhatsAppReminderLink(
            waSourceShop,
            Number(p.amount || SUBSCRIPTION_PRICE_PKR),
            paymentStatusLabel
          );
          return (
            <div key={p.id} className="p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4 hover:bg-slate-50/70 transition">
              <div className="flex items-start gap-3.5 min-w-0">
                {p.receiptImageUrl ? (
                  <button
                    type="button"
                    onClick={() => setReceiptPreview(p)}
                    className="shrink-0 group relative rounded-xl overflow-hidden border border-slate-200 bg-slate-100 w-16 h-16 cursor-pointer"
                    title="Click to inspect full receipt screenshot"
                  >
                    <img
                      src={p.receiptImageUrl}
                      alt={`Receipt ${p.transactionRef}`}
                      className="w-full h-full object-cover"
                    />
                    <span className="absolute inset-0 bg-black/45 opacity-0 group-hover:opacity-100 transition flex items-center justify-center text-white">
                      <Eye className="w-4 h-4" />
                    </span>
                  </button>
                ) : (
                  <div className="shrink-0 w-16 h-16 rounded-xl border border-dashed border-slate-300 bg-slate-50 flex items-center justify-center text-slate-400">
                    <CreditCard className="w-5 h-5" />
                  </div>
                )}

                <div className="space-y-1.5 text-xs min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-bold text-sm text-slate-900">{p.shopName}</span>
                    <span className="font-mono text-[11px] px-2 py-0.5 rounded bg-slate-100 text-slate-700">
                      Shop: {p.shopCode || p.shopId} · Owner ID: {targetShop?.ownerId || '—'}
                    </span>
                    <span className="font-bold text-emerald-700 tabular-nums">{formatPKR(p.amount)}</span>
                    <span
                      className={`px-2 py-0.5 rounded text-[10px] font-extrabold uppercase border ${
                        p.status === 'approved'
                          ? 'bg-emerald-100 text-emerald-900 border-emerald-300'
                          : p.status === 'rejected'
                          ? 'bg-rose-100 text-rose-900 border-rose-300'
                          : 'bg-amber-100 text-amber-900 border-amber-300'
                      }`}
                    >
                      {p.status}
                    </span>
                    <span className="text-[11px] px-2 py-0.5 rounded bg-slate-100 text-slate-800 font-semibold tabular-nums">
                      {p.planMonths ? `${p.planMonths} mo · ` : ''}+{p.durationDays || settingsForm.subscriptionDurationDays}d
                    </span>
                    {isAdv && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#080A0F] text-[#D4AF37] text-[10px] font-extrabold">
                        <Sparkles className="w-3 h-3" />
                        ADVANCE
                      </span>
                    )}
                  </div>

                  <div className="text-slate-700 flex flex-wrap gap-x-3 gap-y-1">
                    <span>
                      Owner: <strong>{p.ownerName}</strong> ({p.ownerEmail})
                    </span>
                    {(targetShop?.ownerWhatsApp || p.registeredPhone) && (
                      <span>
                        Owner WhatsApp:{' '}
                        <strong className="font-mono text-emerald-800">
                          {waInfo.countryFlag} {targetShop?.ownerWhatsApp || p.registeredPhone}
                        </strong>
                        {targetShop?.ownerWhatsAppVerified && (
                          <span className="ms-1 px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 text-[10px] font-bold">
                            Verified
                          </span>
                        )}
                      </span>
                    )}
                    {targetShop?.ownerAlternativePhone && (
                      <span>
                        Alt: <strong className="font-mono text-slate-900">{targetShop.ownerAlternativePhone}</strong>
                      </span>
                    )}
                    {p.registeredPhone && (
                      <span>
                        Registered Mobile: <strong className="font-mono text-slate-900">{p.registeredPhone}</strong>
                      </span>
                    )}
                    <span>
                      Sender Mobile: <strong className="font-mono text-slate-900">{p.senderPhone || '—'}</strong>
                    </span>
                    <span>
                      Receiver: <strong className="text-emerald-700">{p.receiverAccountHolder || EASYPAISA_ACCOUNT_HOLDER} ({p.receiverPhone || EASYPAISA_NUMBER})</strong>
                    </span>
                  </div>

                  <div className="text-slate-700 flex flex-wrap gap-x-3 gap-y-1">
                    <span>
                      TID: <strong className="font-mono text-slate-900">{p.transactionRef}</strong>
                    </span>
                    <span>
                      Tracking ID: <strong className="font-mono text-slate-900">{p.trackingId || 'Optional / —'}</strong>
                    </span>
                    <span>
                      Date &amp; Time: <strong className="tabular-nums">{p.paymentDate} {p.paymentTime || ''}</strong>
                    </span>
                  </div>

                  <div className="text-[11px] text-slate-500 tabular-nums">
                    Submitted (PKT): <strong>{p.submittedAtPkt || formatUtcToKarachi(p.submittedAtUtc).pktDisplay}</strong>
                    {p.newExpiryMs ? (
                      <>
                        {' · '}Approved Expiry (PKT):{' '}
                        <strong className="text-emerald-700">{formatUtcToKarachi(new Date(p.newExpiryMs)).pktDisplay}</strong>
                      </>
                    ) : (
                      <>
                        {' · '}Current Shop Expiry: <strong>{evalRes?.expiresAtPkt || 'Expired'}</strong>
                        {evalRes && !evalRes.isExpired && (
                          <span className="text-emerald-700 font-semibold ms-1">
                            (extends from active expiry)
                          </span>
                        )}
                      </>
                    )}
                  </div>

                  {p.notes && <div className="text-[11px] text-slate-600 italic">Owner Note: {p.notes}</div>}
                  {p.adminRemarks && (
                    <div className="text-[11px] text-emerald-800 font-medium">Admin Remarks: {p.adminRemarks}</div>
                  )}
                  {p.rejectionReason && (
                    <div className="text-[11px] text-rose-700 font-medium">Rejection Reason: {p.rejectionReason}</div>
                  )}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {waInfo.hasWhatsApp && (
                  <a
                    href={waInfo.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white"
                  >
                    <MessageCircle className="w-3.5 h-3.5" />
                    <span>{isUr ? 'واٹس ایپ رابطہ' : 'WhatsApp Contact'}</span>
                  </a>
                )}

                <button
                  type="button"
                  onClick={() => setDetailPayment(p)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold border border-slate-300 bg-white hover:bg-slate-100 text-slate-900 cursor-pointer"
                >
                  <FileText className="w-3.5 h-3.5 text-[#B5891B]" />
                  <span>{isUr ? 'مکمل تفصیل' : 'View Details'}</span>
                </button>

                {p.receiptImageUrl && (
                  <button
                    type="button"
                    onClick={() => setReceiptPreview(p)}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 cursor-pointer"
                  >
                    <Eye className="w-3.5 h-3.5" />
                    <span>{isUr ? 'رسید' : 'Receipt'}</span>
                  </button>
                )}

                {p.status === 'pending' && (
                  <>
                    <button
                      type="button"
                      disabled={busyId === p.id}
                      onClick={() => openApproveModal(p)}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-extrabold bg-emerald-600 hover:bg-emerald-700 text-white cursor-pointer disabled:opacity-60"
                    >
                      <CheckCircle2 className="w-4 h-4" />
                      <span>{busyId === p.id ? 'Processing...' : t(lang, 'subApprovePaymentBtn')}</span>
                    </button>
                    <button
                      type="button"
                      disabled={busyId === p.id}
                      onClick={() => {
                        setRejectTarget(p);
                        setRejectReason('');
                      }}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-extrabold bg-rose-600 hover:bg-rose-700 text-white cursor-pointer disabled:opacity-60"
                    >
                      <XCircle className="w-4 h-4" />
                      <span>{t(lang, 'subRejectPaymentBtn')}</span>
                    </button>
                  </>
                )}
              </div>
            </div>
          );
        })}
      </div>
    );
  };

  const renderShopsTable = (rows: Array<{ shop: ShopDocument; evalRes: ReturnType<typeof evaluateShopSubscription> }>) => (
    <div className="overflow-x-auto">
      <table className="w-full text-xs text-start">
        <thead className="bg-slate-900 text-amber-400 text-[11px] uppercase">
          <tr>
            <th className="py-2.5 px-3">Shop &amp; Original Owner</th>
            <th className="py-2.5 px-3">Owner Mobile &amp; WhatsApp</th>
            <th className="py-2.5 px-3">Subscription &amp; Pending Amount</th>
            <th className="py-2.5 px-3">Expiry Date (PKT)</th>
            <th className="py-2.5 px-3">Employees &amp; History</th>
            <th className="py-2.5 px-3 text-end">Super Admin Controls</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {rows.length === 0 ? (
            <tr>
              <td colSpan={6} className="py-8 text-center text-slate-500">
                {isUr ? 'اس سیکشن میں کوئی دکان موجود نہیں ہے۔' : 'No shops match this subscription category.'}
              </td>
            </tr>
          ) : (
            rows.map(({ shop, evalRes }) => {
              const staffCount = users.filter((u) => u.shopId === shop.shopId && u.role === 'employee').length;
              const isBusy = busyId === shop.shopId;
              const shopPayments = allPayments.filter((p) => p.shopId === shop.shopId);
              const pendingPmt = shopPayments.find((p) => p.status === 'pending');
              const latestPmt = shopPayments[0];
              const planAmt = Number(shop.subscriptionPlanAmount || settingsForm.subscriptionPricePkr || SUBSCRIPTION_PRICE_PKR);
              const pendingAmount = pendingPmt
                ? Number(pendingPmt.amount || planAmt)
                : evalRes.isExpired ||
                    evalRes.isLocked ||
                    evalRes.isReminderWindow ||
                    evalRes.effectiveStatus === 'payment_rejected' ||
                    latestPmt?.status === 'rejected'
                  ? planAmt
                  : 0;
              const paymentStatusLabel = pendingPmt
                ? `Pending Approval (${pendingPmt.transactionRef})`
                : evalRes.effectiveStatus === 'payment_rejected' || latestPmt?.status === 'rejected'
                  ? 'Rejected — Payment Due'
                  : evalRes.isExpired || evalRes.isLocked
                    ? 'Payment Due (Expired)'
                    : evalRes.isReminderWindow
                      ? 'Renewal Due Soon'
                      : 'Active / Paid';
              const waInfo = buildOwnerWhatsAppReminderLink(shop, pendingAmount > 0 ? pendingAmount : planAmt, paymentStatusLabel);
              return (
                <tr key={shop.shopId} className="hover:bg-slate-50">
                  <td className="py-3 px-3">
                    <div className="font-bold text-slate-900">{shop.name}</div>
                    <div className="text-[11px] text-slate-600">
                      Owner: <strong>{shop.ownerName}</strong> ({shop.ownerEmail})
                    </div>
                    <div className="font-mono text-[10px] text-slate-400">{shop.inviteCode || shop.shopCode}</div>
                  </td>
                  <td className="py-3 px-3">
                    <div className="font-mono text-[11px] text-slate-800">
                      Mob: {shop.ownerPhone || shop.phone || '—'}
                    </div>
                    <div className="font-mono text-[11px] text-emerald-800 flex items-center gap-1 flex-wrap">
                      <span>
                        WA: {waInfo.countryFlag} {shop.ownerWhatsApp || (waInfo.hasWhatsApp ? waInfo.displayNumber : 'Not Set')}
                      </span>
                      <span className="font-sans text-[10px] text-slate-500">({waInfo.countryName})</span>
                      {shop.ownerWhatsAppVerified && (
                        <span className="px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 font-sans text-[10px] font-bold">
                          Verified
                        </span>
                      )}
                    </div>
                    {shop.ownerAlternativePhone && (
                      <div className="font-mono text-[10px] text-slate-500">Alt: {shop.ownerAlternativePhone}</div>
                    )}
                  </td>
                  <td className="py-3 px-3">
                    <SubscriptionStatusBadge status={evalRes.effectiveStatus} lang={lang} showBoth />
                    <div className="text-[11px] font-semibold mt-1 text-slate-700 tabular-nums">
                      {paymentStatusLabel} ·{' '}
                      <span className={pendingAmount > 0 ? 'text-rose-700 font-bold' : 'text-emerald-700 font-bold'}>
                        Pending: {formatPKR(pendingAmount)}
                      </span>
                    </div>
                    {evalRes.isExtraTimeActive && (
                      <div className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-indigo-100 text-indigo-900 border border-indigo-200 text-[10px] font-bold mt-1">
                        <Clock className="w-3 h-3" />
                        <span>Extra Time Active (+{evalRes.extraTimeRemainingDays}d left)</span>
                      </div>
                    )}
                    {evalRes.isOverdue && !evalRes.isLocked && (
                      <div className="text-[10px] text-amber-700 font-bold mt-0.5">OVERDUE (Access Kept Open)</div>
                    )}
                    {evalRes.isLocked && (
                      <div className="text-[10px] text-rose-600 font-semibold mt-0.5">LOCKED / SUSPENDED</div>
                    )}
                  </td>
                  <td className="py-3 px-3 tabular-nums">
                    <div className="font-semibold text-slate-900">{evalRes.expiresAtPkt}</div>
                    <div className="text-[11px] text-slate-500">
                      {evalRes.isExpired
                        ? 'Expired'
                        : `${evalRes.remainingDays} day(s) / ${evalRes.remainingHours}h left`}
                    </div>
                  </td>
                  <td className="py-3 px-3">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => void openEmployeesModal(shop)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-slate-700 font-semibold cursor-pointer"
                      >
                        <Users className="w-3.5 h-3.5 text-[#B5891B]" />
                        <span>Employees ({staffCount})</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setShopHistoryModal(shop)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-slate-700 font-semibold cursor-pointer"
                      >
                        <History className="w-3.5 h-3.5 text-slate-600" />
                        <span>History</span>
                      </button>
                    </div>
                  </td>
                  <td className="py-3 px-3 text-end">
                    <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                      {waInfo.hasWhatsApp && (
                        <a
                          href={waInfo.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-[11px] font-bold"
                        >
                          <MessageCircle className="w-3 h-3" />
                          <span>WhatsApp Contact</span>
                        </a>
                      )}
                      {isPrimarySuperAdmin && (
                        <>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleQuick10ExtraDays(shop)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-indigo-700 hover:bg-indigo-800 text-white text-[11px] font-extrabold cursor-pointer disabled:opacity-60"
                            title="Primary Super Admin Only: Grant +10 Extra Payment Days"
                          >
                            <CalendarPlus className="w-3 h-3" />
                            <span>GRANT 10 EXTRA DAYS</span>
                          </button>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => {
                              setCustomExtraDays('10');
                              setCustomExtraReason('');
                              setCustomExtraModal({ shop });
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#090B10] hover:bg-slate-800 text-[#D4AF37] text-[11px] font-bold cursor-pointer disabled:opacity-60"
                            title="Primary Super Admin Only: Grant Custom Extra Payment Days"
                          >
                            <Plus className="w-3 h-3" />
                            <span>Custom Extra Days</span>
                          </button>
                        </>
                      )}
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleOpenFreeModal(shop)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#D4AF37] hover:bg-[#E5C158] text-[#080A0F] text-[11px] font-extrabold cursor-pointer disabled:opacity-60"
                        title="Free Activation without payment"
                      >
                        <Gift className="w-3 h-3" />
                        <span>{isUr ? 'مفت منظوری' : 'Free Activate'}</span>
                      </button>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() =>
                          void runEmergencyAction(shop, 'extend_30_days', {
                            reason: 'Super Admin +30 days extension',
                          })
                        }
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold cursor-pointer disabled:opacity-60"
                      >
                        <Plus className="w-3 h-3" />
                        <span>Extend +30d</span>
                      </button>

                      {shop.manuallyLocked ? (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() =>
                            void runEmergencyAction(shop, 'manual_unlock', {
                              reason: 'Manually unlocked by Malik Hassan Ayub',
                            })
                          }
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-[11px] font-bold cursor-pointer disabled:opacity-60"
                        >
                          <Unlock className="w-3 h-3" />
                          <span>Unlock</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => {
                            setActionReason('');
                            setExtraDaysModal({
                              shop,
                              action: 'manual_lock',
                              title: `Manually Lock Shop — ${shop.name}`,
                              showDaysInput: false,
                            });
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-[11px] font-bold cursor-pointer disabled:opacity-60"
                        >
                          <Lock className="w-3 h-3" />
                          <span>Lock</span>
                        </button>
                      )}

                      {shop.status === 'suspended' ? (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() =>
                            void runEmergencyAction(shop, 'restore_shop', {
                              reason: 'Shop restored by Malik Hassan Ayub',
                            })
                          }
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 text-[11px] font-bold cursor-pointer disabled:opacity-60"
                        >
                          <RotateCcw className="w-3 h-3" />
                          <span>Restore</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => {
                            setActionReason('');
                            setExtraDaysModal({
                              shop,
                              action: 'suspend_shop',
                              title: `Suspend Shop — ${shop.name}`,
                              showDaysInput: false,
                            });
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-rose-300 bg-rose-50 hover:bg-rose-100 text-rose-800 text-[11px] font-bold cursor-pointer disabled:opacity-60"
                        >
                          <Ban className="w-3 h-3" />
                          <span>Suspend</span>
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              );
            })
          )}
        </tbody>
      </table>
    </div>
  );

  return (
    <div dir={getLanguageDirection(lang)} className="space-y-6">
      {/* Two Special Super Admin Command Buttons Bar */}
      <div className="rounded-2xl bg-[#080A0F] border border-[#D4AF37]/45 p-5 text-white shadow-lg space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="text-[11px] font-bold uppercase tracking-[0.18em] text-[#D4AF37]">
              {isUr
                ? 'سپر ایڈمن خصوصی اختیارات · Created By: Malik Hassan Ayub'
                : 'SUPER ADMIN ACTIVATION CONTROLS · Created By: Malik Hassan Ayub'}
            </div>
            <h2 className="text-base sm:text-lg font-bold text-white mt-0.5">
              {isUr
                ? 'ادائیگی کی منظوری دیں یا بغیر ادائیگی کے دکان کی ایپ چلائیں'
                : 'Approve EasyPaisa Payments or Grant Free Activation Without Payment'}
            </h2>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setPushSettingsOpen((v) => !v)}
              className="min-h-[38px] px-3.5 py-1.5 rounded-lg bg-white/10 hover:bg-white/15 border border-white/15 text-xs font-semibold text-white inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Bell className="w-4 h-4 text-[#D4AF37]" />
              <span>{isUr ? 'پش نوٹیفکیشن سیٹنگز' : 'Push & Alert Settings'}</span>
            </button>
            <button
              type="button"
              onClick={() => switchSection('payment_settings')}
              className="min-h-[38px] px-3.5 py-1.5 rounded-lg bg-white/10 hover:bg-white/15 border border-white/15 text-xs font-semibold text-[#F6E27A] inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Settings className="w-4 h-4" />
              <span>{t(lang, 'subSettingsTitle')}</span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {/* BUTTON 1: APPROVE PAYMENT & ACTIVATE */}
          <button
            type="button"
            onClick={() => {
              if (pendingPayments.length === 1) {
                openApproveModal(pendingPayments[0]);
              } else {
                switchSection('payment_requests');
              }
            }}
            disabled={loading || Boolean(busyId)}
            className="min-h-[58px] px-4 py-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white border border-emerald-400/50 flex items-center justify-between gap-3 text-start cursor-pointer shadow-md transition disabled:opacity-60"
          >
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-10 h-10 rounded-lg bg-white/15 flex items-center justify-center shrink-0">
                <CheckCircle2 className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <div className="text-xs sm:text-sm font-extrabold uppercase tracking-wide">
                  APPROVE PAYMENT &amp; ACTIVATE
                </div>
                <div className="text-xs text-emerald-50 font-semibold" dir="rtl">
                  ادائیگی منظور کریں اور ایپ چلائیں
                </div>
              </div>
            </div>
            <span className="px-2.5 py-1 rounded bg-white text-emerald-800 text-xs font-extrabold tabular-nums shrink-0">
              {pendingPayments.length} {isUr ? 'زیر التواء' : 'Pending'}
            </span>
          </button>

          {/* BUTTON 2: FREE APPROVAL / MANUAL ACTIVATION */}
          <button
            type="button"
            onClick={() => handleOpenFreeModal()}
            disabled={shops.length === 0}
            className="min-h-[58px] px-4 py-3 rounded-xl bg-[#D4AF37] hover:bg-[#E5C158] text-[#080A0F] border border-[#F6E27A] flex items-center justify-between gap-3 text-start cursor-pointer shadow-md transition disabled:opacity-60"
          >
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-10 h-10 rounded-lg bg-[#080A0F]/15 flex items-center justify-center shrink-0">
                <Gift className="w-5 h-5 text-[#080A0F]" />
              </div>
              <div className="min-w-0">
                <div className="text-xs sm:text-sm font-extrabold uppercase tracking-wide">
                  FREE APPROVAL / MANUAL ACTIVATION
                </div>
                <div className="text-xs text-[#080A0F]/90 font-bold" dir="rtl">
                  بغیر پیسے کے منظوری دیں اور ایپ چلائیں
                </div>
              </div>
            </div>
            <span className="px-2.5 py-1 rounded bg-[#080A0F] text-[#D4AF37] text-xs font-bold shrink-0">
              {isUr ? 'دکان منتخب کریں' : 'Select Shop'}
            </span>
          </button>
        </div>
      </div>

      {/* Web Push & Sound Notification Configuration Drawer */}
      {pushSettingsOpen && (
        <form
          onSubmit={handleSavePushSettings}
          className="bg-white border border-slate-200 rounded-xl p-5 space-y-4 shadow-xs text-xs"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
            <div className="flex items-center gap-2">
              <Bell className="w-4 h-4 text-[#B5891B]" />
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  {isUr
                    ? 'ریئل ٹائم، پش اور 20 ادائیگیوں کی اطلاعات کی سیٹنگز'
                    : '24/7 Web Push & Real-Time Super Admin Notification Settings'}
                </h3>
                <p className="text-[11px] text-slate-500">
                  {isUr
                    ? 'ایپ کھلی ہو تو ریئل ٹائم اور پاپ اپ اطلاع فوراً ملے گی۔ بیک گراؤنڈ پش کے لیے اپنا Firebase VAPID Key درج کریں۔'
                    : 'Persistent Firestore alerts run 24/7. Enter your Firebase Web Push VAPID public key for background lockscreen push notifications.'}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => void handleEnableDevicePush()}
              className="h-8 px-3 rounded-lg bg-[#080A0F] text-[#D4AF37] font-bold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Smartphone className="w-3.5 h-3.5" />
              <span>{isUr ? 'اس ڈیوائس پر پش فعال کریں' : 'Enable Push On This Device'}</span>
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="md:col-span-2">
              <label className="block font-semibold text-slate-700 mb-1">
                Firebase Cloud Messaging Web Push VAPID Public Key
              </label>
              <input
                type="text"
                value={pushSettings.webPushVapidKey}
                onChange={(e) => setPushSettings({ ...pushSettings, webPushVapidKey: e.target.value })}
                placeholder="Paste Firebase Console -> Cloud Messaging -> Web Push certificates Public Key..."
                className="w-full h-9 px-3 rounded-lg border border-slate-300 font-mono text-[11px]"
              />
            </div>

            <div className="flex flex-col justify-end gap-2">
              <label className="flex items-center gap-2 font-semibold text-slate-800 cursor-pointer">
                <input
                  type="checkbox"
                  checked={pushSettings.enableBrowserPush}
                  onChange={(e) => setPushSettings({ ...pushSettings, enableBrowserPush: e.target.checked })}
                  className="w-4 h-4 accent-[#080A0F]"
                />
                <span>{isUr ? 'براؤزر پش نوٹیفکیشن' : 'Enable Browser Push'}</span>
              </label>
              <label className="flex items-center gap-2 font-semibold text-slate-800 cursor-pointer">
                <input
                  type="checkbox"
                  checked={pushSettings.enableSoundAlert}
                  onChange={(e) => setPushSettings({ ...pushSettings, enableSoundAlert: e.target.checked })}
                  className="w-4 h-4 accent-[#080A0F]"
                />
                <span>{isUr ? 'نئی ادائیگی پر الرٹ' : 'Enable Live Alert Toast'}</span>
              </label>
            </div>
          </div>

          {pushStatusMsg && (
            <div className="rounded-lg bg-slate-50 border border-slate-200 px-3 py-2 text-[11px] text-slate-700">
              {pushStatusMsg}
            </div>
          )}

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={savingPushSettings}
              className="h-9 px-4 rounded-lg bg-[#080A0F] text-[#D4AF37] font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
            >
              <Save className="w-3.5 h-3.5" />
              <span>{savingPushSettings ? 'Saving...' : t(lang, 'save')}</span>
            </button>
          </div>
        </form>
      )}

      {/* KPI Summary */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        <div className="bg-white border border-amber-200 rounded-xl p-4">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>{isUr ? 'زیر التواء ادائیگیاں' : 'Pending Approvals'}</span>
            <Clock className="w-4 h-4 text-amber-600" />
          </div>
          <div className="mt-2 text-2xl font-bold text-slate-900 tabular-nums">{pendingPayments.length}</div>
          <div className="text-[11px] text-amber-700 mt-0.5 tabular-nums">
            {formatPKR(pendingPayments.reduce((s, p) => s + Number(p.amount || 0), 0))} {isUr ? 'منظوری باقی' : 'awaiting review'}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>{isUr ? '5 دن میں ختم ہونے والی دکانیں' : 'Expiring Within 5 Days'}</span>
            <ShieldCheck className="w-4 h-4 text-[#B5891B]" />
          </div>
          <div className="mt-2 text-2xl font-bold text-slate-900 tabular-nums">{expiringSoonCount}</div>
          <div className="text-[11px] text-slate-500 mt-0.5">Active reminder window (PKT)</div>
        </div>

        <div className="bg-white border border-rose-200 rounded-xl p-4">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>{isUr ? 'بند / معطل دکانیں' : 'Locked / Expired Shops'}</span>
            <Lock className="w-4 h-4 text-rose-600" />
          </div>
          <div className="mt-2 text-2xl font-bold text-slate-900 tabular-nums">{expiredSubscriptionShops.length}</div>
          <div className="text-[11px] text-rose-700 mt-0.5">{lockedShopsCount} locked / suspended</div>
        </div>

        <div className="bg-white border border-emerald-200 rounded-xl p-4">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>{isUr ? 'منظور شدہ آمدنی' : 'Approved Revenue'}</span>
            <CreditCard className="w-4 h-4 text-emerald-600" />
          </div>
          <div className="mt-2 text-2xl font-bold text-slate-900 tabular-nums">{formatPKR(approvedRevenue)}</div>
          <div className="text-[11px] text-emerald-700 mt-0.5">
            Rs. {settingsForm.subscriptionPricePkr} / {settingsForm.subscriptionDurationDays}-day cycles
          </div>
        </div>
      </div>

      {/* Payment Request Statistics & 20-Payment Milestone Counter + Persistent Alerts Strip */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="bg-white border border-[#D4AF37]/40 rounded-xl p-4 space-y-3 shadow-xs">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-900">
                {isUr ? 'ادائیگیوں کے اعدادوشمار اور 20-پیمنٹ سمری کاؤنٹر' : 'Payment Statistics & 20-Payment Summary Counter'}
              </h3>
              <p className="text-[11px] text-slate-500">
                {isUr
                  ? 'ہر 20 منفرد ادائیگیوں پر سپر ایڈمن سمری اطلاع خودکار محفوظ ہوتی ہے۔'
                  : 'Automatic milestone summary alert triggers after every 20 unique submitted payments.'}
              </p>
            </div>
            <span className="px-2.5 py-1 rounded-lg bg-[#080A0F] text-[#D4AF37] text-xs font-extrabold tabular-nums">
              {paymentStats?.currentBatchProgress ?? allPayments.length % 20} / 20
            </span>
          </div>

          <div className="w-full h-2.5 rounded bg-slate-100 overflow-hidden">
            <div
              className="h-full bg-gradient-to-r from-[#B5891B] to-[#D4AF37] transition-all"
              style={{
                width: `${Math.min(
                  100,
                  Math.round((((paymentStats?.currentBatchProgress ?? allPayments.length % 20) || 0) / 20) * 100)
                )}%`,
              }}
            />
          </div>

          <div className="grid grid-cols-5 gap-2 text-center text-[11px]">
            {[
              {
                label: isUr ? 'کل منفرد' : 'Unique',
                val: paymentStats?.totalUniquePayments ?? allPayments.length,
                cls: 'bg-slate-50 text-slate-900',
              },
              {
                label: isUr ? 'آج (PKT)' : 'Today',
                val: paymentStats?.todayCount ?? 0,
                cls: 'bg-amber-50 text-amber-900',
              },
              {
                label: isUr ? 'زیر التواء' : 'Pending',
                val: paymentStats?.pendingCount ?? pendingPayments.length,
                cls: 'bg-amber-100/70 text-amber-950',
              },
              {
                label: isUr ? 'منظور' : 'Approved',
                val: paymentStats?.approvedCount ?? approvedPayments.length,
                cls: 'bg-emerald-50 text-emerald-900',
              },
              {
                label: isUr ? '20x بیچ' : '20x Alerts',
                val: paymentStats?.milestonesReached ?? 0,
                cls: 'bg-[#080A0F] text-[#F6E27A]',
              },
            ].map((item) => (
              <div key={item.label} className={`rounded-lg py-2 px-1.5 font-bold ${item.cls}`}>
                <div className="text-sm tabular-nums">{item.val}</div>
                <div className="text-[10px] opacity-80 truncate">{item.label}</div>
              </div>
            ))}
          </div>
        </div>

        {/* Persistent Alert Preview & Notification History Jump */}
        <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-2.5 shadow-xs">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Bell className="w-4 h-4 text-[#B5891B]" />
              <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-900">
                {isUr
                  ? `تازہ مستقل سپر ایڈمن اطلاعات (${saNotifications.filter((n) => !n.read).length} نئی)`
                  : `Persistent Super Admin Alerts (${saNotifications.filter((n) => !n.read).length} Unread)`}
              </h3>
            </div>
            {onOpenNotifications && (
              <button
                type="button"
                onClick={onOpenNotifications}
                className="text-xs font-bold text-[#9A740D] hover:underline cursor-pointer"
              >
                {t(lang, 'notifHistoryTitle')} &rarr;
              </button>
            )}
          </div>

          {saNotifications.length === 0 ? (
            <div className="py-5 text-center text-xs text-slate-500">
              {isUr ? 'ابھی تک کوئی اطلاع محفوظ نہیں۔' : 'No persistent Super Admin alerts recorded yet.'}
            </div>
          ) : (
            <div className="space-y-1.5 max-h-36 overflow-y-auto">
              {saNotifications.slice(0, 4).map((n) => {
                const cat = inferBilingualCategory(n.type);
                const titlePair = formatBilingualPair(n.titleEn, n.titleUr, cat);
                const msgPair = formatBilingualPair(n.messageEn, n.messageUr, cat);
                return (
                <div
                  key={n.id}
                  className={`rounded-lg border px-3 py-2 flex items-start justify-between gap-2 text-xs ${
                    n.read ? 'bg-slate-50 border-slate-200' : 'bg-amber-50/70 border-[#D4AF37]/60'
                  }`}
                >
                  <div className="min-w-0 space-y-0.5">
                    <div dir="ltr" className="font-bold text-slate-900 truncate">
                      {titlePair.en}
                    </div>
                    <div dir="rtl" className="font-semibold text-[11px] text-slate-700 truncate">
                      {titlePair.ur}
                    </div>
                    <div dir="ltr" className="text-[11px] text-slate-600 line-clamp-1">
                      {msgPair.en}
                    </div>
                    <div dir="rtl" className="text-[11px] text-slate-800 line-clamp-1">
                      {msgPair.ur}
                    </div>
                  </div>
                  {!n.read && (
                    <button
                      type="button"
                      onClick={() => void markSuperAdminNotificationRead(user, n.id)}
                      className="shrink-0 p-1 rounded border border-slate-300 bg-white text-slate-700 hover:bg-slate-100 cursor-pointer"
                      title="Mark Read"
                    >
                      <CheckCheck className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* 9-SECTION NAVIGATION BAR */}
      <div ref={sectionBodyRef} className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-xs">
        <div className="px-4 py-3 bg-[#080A0F] border-b border-[#D4AF37]/30 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap gap-1.5">
            {sectionTabs.map((tab) => {
              const isSelected = activeSection === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveSection(tab.id)}
                  className={`px-3 py-2 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer transition ${
                    isSelected
                      ? 'bg-[#D4AF37] text-[#080A0F] shadow-xs'
                      : 'bg-white/10 text-slate-200 hover:bg-white/15'
                  }`}
                >
                  <span>{isUr ? tab.labelUr : tab.labelEn}</span>
                  {typeof tab.count === 'number' && (
                    <span
                      className={`px-1.5 py-0.5 rounded text-[10px] font-extrabold tabular-nums ${
                        isSelected
                          ? 'bg-[#080A0F] text-[#D4AF37]'
                          : tab.badgeCls || 'bg-white/15 text-white'
                      }`}
                    >
                      {tab.count}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
          <button
            type="button"
            onClick={() => void loadOverview()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/15 text-xs font-semibold text-[#F6E27A] cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>{isUr ? 'تازہ کریں' : 'Refresh'}</span>
          </button>
        </div>

        {/* SECTION 1: PAYMENT REQUESTS */}
        {activeSection === 'payment_requests' && (
          <div>
            <div className="px-4 py-3 bg-amber-50 border-b border-amber-200 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Clock className="w-4 h-4 text-amber-700" />
                <h2 className="text-sm font-bold text-amber-950">
                  {isUr
                    ? `1. زیر التواء ادائیگی کی درخواستیں (${pendingPayments.length})`
                    : `1. Payment Requests — Awaiting Review (${pendingPayments.length})`}
                </h2>
              </div>
            </div>
            {renderPaymentCards(
              pendingPayments,
              'No pending payment requests. All submitted renewals have been reviewed.',
              'اس وقت کوئی زیر التواء ادائیگی موجود نہیں ہے۔'
            )}
          </div>
        )}

        {/* SECTION 2: ADVANCE PAYMENTS */}
        {activeSection === 'advance_payments' && (
          <div>
            <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-[#B5891B]" />
                <h2 className="text-sm font-bold text-slate-900">
                  {isUr
                    ? `2. ایڈوانس کثیر ماہی ادائیگیاں (${advancePayments.length})`
                    : `2. Advance Multi-Month Renewals (${advancePayments.length})`}
                </h2>
              </div>
            </div>
            {renderPaymentCards(
              advancePayments,
              'No advance multi-month renewal submissions recorded yet.',
              'ابھی تک کوئی ایڈوانس ادائیگی جمع نہیں ہوئی۔'
            )}
          </div>
        )}

        {/* SECTION 3: APPROVED PAYMENTS */}
        {activeSection === 'approved_payments' && (
          <div>
            <div className="px-4 py-3 bg-emerald-50 border-b border-emerald-200 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-700" />
                <h2 className="text-sm font-bold text-emerald-950">
                  {isUr
                    ? `3. منظور شدہ ادائیگیاں (${approvedPayments.length})`
                    : `3. Approved Payments (${approvedPayments.length}) · Total ${formatPKR(approvedRevenue)}`}
                </h2>
              </div>
            </div>
            {renderPaymentCards(
              approvedPayments,
              'No approved payments recorded yet.',
              'ابھی تک کوئی ادائیگی منظور نہیں ہوئی۔'
            )}
          </div>
        )}

        {/* SECTION 4: REJECTED PAYMENTS */}
        {activeSection === 'rejected_payments' && (
          <div>
            <div className="px-4 py-3 bg-rose-50 border-b border-rose-200 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <XCircle className="w-4 h-4 text-rose-700" />
                <h2 className="text-sm font-bold text-rose-950">
                  {isUr
                    ? `4. مسترد شدہ ادائیگیاں (${rejectedPayments.length})`
                    : `4. Rejected Payments (${rejectedPayments.length})`}
                </h2>
              </div>
            </div>
            {renderPaymentCards(
              rejectedPayments,
              'No rejected payments recorded.',
              'کوئی مسترد ادائیگی موجود نہیں ہے۔'
            )}
          </div>
        )}

        {/* SECTION 5: PAYMENT HISTORY, EVENTS & AUDIT LOGS */}
        {activeSection === 'payment_history' && (
          <div>
            <div className="px-4 py-3 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setHistorySubTab('payments')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer ${
                    historySubTab === 'payments' ? 'bg-slate-900 text-[#D4AF37]' : 'bg-slate-100 text-slate-700'
                  }`}
                >
                  All Payment History ({allPayments.length})
                </button>
                <button
                  type="button"
                  onClick={() => setHistorySubTab('events')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer ${
                    historySubTab === 'events' ? 'bg-slate-900 text-[#D4AF37]' : 'bg-slate-100 text-slate-700'
                  }`}
                >
                  Shop Subscription History ({overview?.history.length || 0})
                </button>
                <button
                  type="button"
                  onClick={() => setHistorySubTab('audit')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer ${
                    historySubTab === 'audit' ? 'bg-slate-900 text-[#D4AF37]' : 'bg-slate-100 text-slate-700'
                  }`}
                >
                  Super Admin Audit Logs ({overview?.auditLogs.length || 0})
                </button>
              </div>

              {historySubTab === 'payments' && (
                <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                  {(
                    [
                      { id: 'all', label: 'All Payments' },
                      { id: 'pending', label: 'Pending' },
                      { id: 'approved', label: 'Approved' },
                      { id: 'rejected', label: 'Rejected' },
                    ] as const
                  ).map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setPaymentStatusFilter(tab.id)}
                      className={`px-2.5 py-1 rounded-md font-bold cursor-pointer ${
                        paymentStatusFilter === tab.id
                          ? 'bg-[#D4AF37] text-[#080A0F]'
                          : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                      }`}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className="p-4 overflow-x-auto">
              {historySubTab === 'payments' && (
                <table className="w-full text-xs text-start">
                  <thead>
                    <tr className="border-b border-slate-200 text-slate-500 uppercase">
                      <th className="py-2 px-3">Shopkeeper &amp; Shop</th>
                      <th className="py-2 px-3">Method, TID &amp; Tracking</th>
                      <th className="py-2 px-3">Amount &amp; Plan</th>
                      <th className="py-2 px-3">Details / Receipt</th>
                      <th className="py-2 px-3">Status</th>
                      <th className="py-2 px-3">Submitted (PKT)</th>
                      <th className="py-2 px-3">Approved Expiry (PKT)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredHistoryPayments.map((p) => (
                      <tr key={p.id}>
                        <td className="py-2 px-3">
                          <div className="font-bold text-slate-900">{p.ownerName}</div>
                          <div className="font-semibold text-slate-700">{p.shopName}</div>
                          <div className="font-mono text-[11px] text-slate-500">
                            {p.shopCode} {p.registeredPhone ? `· ${p.registeredPhone}` : ''}
                          </div>
                        </td>
                        <td className="py-2 px-3">
                          <div className="font-semibold text-emerald-700">{p.paymentMethod}</div>
                          <div className="font-mono text-[11px] text-slate-700">TID: {p.transactionRef}</div>
                          <div className="font-mono text-[11px] text-slate-600">Tracking: {p.trackingId || '—'}</div>
                          {p.senderPhone && <div className="font-mono text-[11px] text-slate-500">Sender: {p.senderPhone}</div>}
                        </td>
                        <td className="py-2 px-3 tabular-nums">
                          <div className="font-bold">{formatPKR(p.amount)}</div>
                          <div className="text-[11px] text-slate-600">
                            {p.planMonths ? `${p.planMonths} mo · ` : ''}+{p.durationDays || 30}d
                          </div>
                        </td>
                        <td className="py-2 px-3">
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => setDetailPayment(p)}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded bg-slate-900 text-[#D4AF37] font-semibold cursor-pointer"
                            >
                              <FileText className="w-3 h-3" />
                              <span>Details</span>
                            </button>
                            {p.receiptImageUrl && (
                              <button
                                type="button"
                                onClick={() => setReceiptPreview(p)}
                                className="inline-flex items-center gap-1 px-2 py-1 rounded bg-slate-100 hover:bg-slate-200 text-slate-800 font-semibold cursor-pointer"
                              >
                                <Eye className="w-3 h-3" />
                                <span>Img</span>
                              </button>
                            )}
                          </div>
                        </td>
                        <td className="py-2 px-3">
                          <span
                            className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                              p.status === 'approved'
                                ? 'bg-emerald-100 text-emerald-800'
                                : p.status === 'rejected'
                                ? 'bg-rose-100 text-rose-800'
                                : 'bg-amber-100 text-amber-800'
                            }`}
                          >
                            {p.status}
                          </span>
                          {p.adminRemarks && (
                            <div className="text-[11px] text-emerald-700 mt-0.5 max-w-[180px]">{p.adminRemarks}</div>
                          )}
                          {p.rejectionReason && (
                            <div className="text-[11px] text-rose-600 mt-0.5 max-w-[180px]">{p.rejectionReason}</div>
                          )}
                        </td>
                        <td className="py-2 px-3 tabular-nums text-slate-600">
                          {p.submittedAtPkt || formatUtcToKarachi(p.submittedAtUtc).pktDisplay}
                        </td>
                        <td className="py-2 px-3 tabular-nums text-slate-700">
                          {p.newExpiryMs ? formatUtcToKarachi(new Date(p.newExpiryMs)).pktDisplay : '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}

              {historySubTab === 'events' && (
                <div className="space-y-2">
                  {(overview?.history || []).map((h) => (
                    <div
                      key={h.id}
                      className="rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs"
                    >
                      <div>
                        <span className="font-bold text-slate-900">{h.shopName}</span>
                        <span className="mx-1.5 text-slate-400">•</span>
                        <span className="font-semibold uppercase text-[#9A740D]">
                          {String(h.eventType || 'event').replace(/_/g, ' ')}
                        </span>
                        <span className="text-slate-500 ms-2">by {h.actorName}</span>
                        {h.notes && <div className="text-slate-600 mt-0.5">{h.notes}</div>}
                      </div>
                      <div className="text-[11px] text-slate-500 tabular-nums">
                        {formatUtcToKarachi(h.createdAtUtc).pktDisplay}
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {historySubTab === 'audit' && (
                <div className="space-y-2">
                  {(overview?.auditLogs || []).map((log) => (
                    <div
                      key={log.id}
                      className="rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs"
                    >
                      <div>
                        <span className="font-bold text-slate-900">{log.action}</span>
                        <span className="text-slate-500 ms-2">({log.actorName})</span>
                        <div className="text-slate-700 mt-0.5">{log.details}</div>
                      </div>
                      <div className="text-[11px] text-slate-500 tabular-nums">
                        {formatUtcToKarachi(log.createdAtUtc).pktDisplay}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {/* SECTION 6: ACTIVE SUBSCRIPTIONS */}
        {activeSection === 'active_subscriptions' && (
          <div>
            <div className="px-4 py-3 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-bold text-slate-900">
                {isUr
                  ? `6. فعال و ٹرائل دکانیں (${activeSubscriptionShops.length})`
                  : `6. Active & Free-Trial Subscriptions (${activeSubscriptionShops.length})`}
              </h2>
              <div className="flex flex-wrap gap-1.5 text-[11px]">
                {(
                  [
                    { id: 'all', label: 'All' },
                    { id: 'paid', label: 'Paid' },
                    { id: 'extra_time', label: 'Extra Time Granted' },
                    { id: 'upcoming', label: 'Upcoming Deadlines' },
                  ] as const
                ).map((pill) => (
                  <button
                    key={pill.id}
                    type="button"
                    onClick={() => setBillingFilter(pill.id)}
                    className={`px-2.5 py-1 rounded-md font-bold cursor-pointer ${
                      billingFilter === pill.id ? 'bg-[#080A0F] text-[#D4AF37]' : 'bg-slate-100 text-slate-700'
                    }`}
                  >
                    {pill.label}
                  </button>
                ))}
              </div>
            </div>
            {renderShopsTable(
              billingFilter === 'all'
                ? activeSubscriptionShops
                : filteredShopEvaluations.filter((x) => !x.evalRes.isExpired && !x.evalRes.isLocked)
            )}
          </div>
        )}

        {/* SECTION 7: EXPIRED / OVERDUE / LOCKED SUBSCRIPTIONS */}
        {activeSection === 'expired_subscriptions' && (
          <div>
            <div className="px-4 py-3 border-b border-rose-100 bg-rose-50/60 flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-bold text-rose-950">
                {isUr
                  ? `7. ختم شدہ / واجب الادا / معطل دکانیں (${expiredSubscriptionShops.length})`
                  : `7. Expired, Overdue & Suspended Subscriptions (${expiredSubscriptionShops.length})`}
              </h2>
              <div className="flex flex-wrap gap-1.5 text-[11px]">
                {(
                  [
                    { id: 'all', label: 'All' },
                    { id: 'unpaid', label: 'Unpaid' },
                    { id: 'overdue', label: 'Overdue' },
                    { id: 'pending', label: 'Pending Payments' },
                    { id: 'suspended', label: 'Suspended' },
                  ] as const
                ).map((pill) => (
                  <button
                    key={pill.id}
                    type="button"
                    onClick={() => setBillingFilter(pill.id)}
                    className={`px-2.5 py-1 rounded-md font-bold cursor-pointer ${
                      billingFilter === pill.id ? 'bg-rose-900 text-white' : 'bg-white border border-rose-200 text-rose-900'
                    }`}
                  >
                    {pill.label}
                  </button>
                ))}
              </div>
            </div>
            {renderShopsTable(
              billingFilter === 'all'
                ? expiredSubscriptionShops
                : filteredShopEvaluations.filter((x) => x.evalRes.isOverdue || x.evalRes.isExpired || x.evalRes.isLocked)
            )}
          </div>
        )}

        {/* MONTHLY BILLING CYCLES LEDGER & COMPLETE 7-STATUS FILTER */}
        {activeSection === 'monthly_cycles' && (
          <div className="p-4 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
              <div>
                <h2 className="text-sm font-bold text-slate-900">
                  Separate Monthly Payment Cycles &amp; Shop Billing Filter
                </h2>
                <p className="text-[11px] text-slate-500">
                  Each monthly cycle tracks due amounts, paid confirmations, overdue alerts, and extra payment extensions independently. Prior unpaid months remain preserved.
                </p>
              </div>
              <button
                type="button"
                disabled={busyId === 'sync_cycles'}
                onClick={() => void handleSyncMonthlyCycles()}
                className="h-9 px-3.5 rounded-lg bg-[#080A0F] text-[#D4AF37] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${busyId === 'sync_cycles' ? 'animate-spin' : ''}`} />
                <span>Sync Current Month Cycles</span>
              </button>
            </div>

            <div className="flex flex-wrap gap-1.5 text-[11px]">
              {(
                [
                  { id: 'all', label: `All (${shops.length})` },
                  { id: 'paid', label: 'Paid' },
                  { id: 'unpaid', label: 'Unpaid' },
                  { id: 'pending', label: 'Pending Payments' },
                  { id: 'overdue', label: 'Overdue' },
                  { id: 'suspended', label: 'Suspended' },
                  { id: 'extra_time', label: 'Extra Time Granted' },
                  { id: 'upcoming', label: 'Upcoming Deadlines' },
                ] as const
              ).map((pill) => (
                <button
                  key={pill.id}
                  type="button"
                  onClick={() => setBillingFilter(pill.id)}
                  className={`px-3 py-1.5 rounded-lg font-bold cursor-pointer ${
                    billingFilter === pill.id
                      ? 'bg-[#D4AF37] text-[#080A0F]'
                      : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                  }`}
                >
                  {pill.label}
                </button>
              ))}
            </div>

            {renderShopsTable(filteredShopEvaluations)}

            <div className="pt-3 border-t border-slate-200">
              <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-800 mb-2">
                Monthly Payment Cycles Ledger ({monthlyCycles.length})
              </h3>
              {monthlyCycles.length === 0 ? (
                <div className="p-6 text-center text-xs text-slate-500 border border-dashed border-slate-200 rounded-xl">
                  No monthly cycle records generated yet. Click &quot;Sync Current Month Cycles&quot; above to snapshot every shop&apos;s current billing cycle.
                </div>
              ) : (
                <div className="overflow-x-auto border border-slate-200 rounded-xl">
                  <table className="w-full text-xs text-start">
                    <thead className="bg-slate-900 text-[#F6E27A] text-[11px] uppercase">
                      <tr>
                        <th className="py-2 px-3">Month</th>
                        <th className="py-2 px-3">Shop &amp; Owner</th>
                        <th className="py-2 px-3">Due / Paid</th>
                        <th className="py-2 px-3">Original Deadline</th>
                        <th className="py-2 px-3">Extended Deadline</th>
                        <th className="py-2 px-3">Cycle Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {monthlyCycles.map((mc) => (
                        <tr key={mc.id} className="hover:bg-slate-50">
                          <td className="py-2 px-3 font-mono font-bold text-slate-900">
                            {mc.cycleLabelEn || mc.cycleMonth}
                          </td>
                          <td className="py-2 px-3">
                            <div className="font-bold text-slate-900">{mc.shopName}</div>
                            <div className="text-[11px] text-slate-500">{mc.ownerName || mc.shopCode}</div>
                          </td>
                          <td className="py-2 px-3 tabular-nums">
                            <div>Due: {formatPKR(mc.dueAmountPkr)}</div>
                            {Number(mc.paidAmountPkr || 0) > 0 && (
                              <div className="text-emerald-700 font-bold">Paid: {formatPKR(mc.paidAmountPkr || 0)}</div>
                            )}
                          </td>
                          <td className="py-2 px-3 tabular-nums text-slate-700">
                            {mc.dueDatePkt || formatUtcToKarachi(mc.dueDateUtc).pktDisplay}
                          </td>
                          <td className="py-2 px-3 tabular-nums">
                            {mc.extendedDeadlineMs ? (
                              <span className="text-indigo-700 font-bold">
                                {formatUtcToKarachi(new Date(mc.extendedDeadlineMs)).pktDisplay} (+{mc.extraDaysGranted || 0}d)
                              </span>
                            ) : (
                              <span className="text-slate-400">—</span>
                            )}
                          </td>
                          <td className="py-2 px-3">
                            <span
                              className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                                mc.status === 'paid'
                                  ? 'bg-emerald-100 text-emerald-800'
                                  : mc.status === 'extra_time'
                                    ? 'bg-indigo-100 text-indigo-800'
                                    : mc.status === 'pending_verification'
                                      ? 'bg-amber-100 text-amber-800'
                                      : mc.status === 'overdue' || mc.status === 'suspended'
                                        ? 'bg-rose-100 text-rose-800'
                                        : 'bg-slate-100 text-slate-700'
                              }`}
                            >
                              {mc.status.replace(/_/g, ' ')}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        )}

        {/* PRIMARY SUPER ADMIN ONLY: OWNER EXTRA PAYMENT TIME REQUESTS */}
        {isPrimarySuperAdmin && activeSection === 'extra_time_requests' && (
          <div className="p-4 space-y-4">
            <div className="border-b border-slate-100 pb-3">
              <h2 className="text-sm font-bold text-slate-900">
                Extra Payment Time Requests (Primary Super Admin Exclusive)
              </h2>
              <p className="text-[11px] text-slate-500">
                Shop Owners can request extra days when facing payment delays. Secondary Super Admins and staff cannot view, approve, or modify extra-time approvals.
              </p>
            </div>

            {extraTimeRequests.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500">
                No extra-time extension requests submitted by shop owners yet.
              </div>
            ) : (
              <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl">
                {extraTimeRequests.map((req) => {
                  const targetShop = shopMap.get(req.shopId);
                  return (
                    <div key={req.id} className="p-4 flex flex-col md:flex-row md:items-center justify-between gap-3 text-xs">
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-bold text-sm text-slate-900">{req.shopName}</span>
                          <span className="font-mono text-[11px] px-2 py-0.5 rounded bg-slate-100 text-slate-700">
                            {req.shopCode || req.shopId}
                          </span>
                          <span className="px-2 py-0.5 rounded bg-indigo-100 text-indigo-900 font-bold">
                            Requested: +{req.requestedDays} Days
                          </span>
                          <span
                            className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                              req.status === 'approved'
                                ? 'bg-emerald-100 text-emerald-800'
                                : req.status === 'rejected'
                                  ? 'bg-rose-100 text-rose-800'
                                  : 'bg-amber-100 text-amber-900'
                            }`}
                          >
                            {req.status}
                          </span>
                        </div>
                        <div className="text-slate-700">
                          Owner: <strong>{req.ownerName}</strong> ({req.ownerEmail || '—'})
                        </div>
                        <div className="text-slate-800 bg-slate-50 border border-slate-200 rounded-lg px-3 py-1.5">
                          Reason: {req.reason}
                        </div>
                        <div className="text-[11px] text-slate-500 tabular-nums">
                          Requested (PKT): {formatUtcToKarachi(req.createdAtUtc).pktDisplay}
                          {req.newExtendedDeadlineMs && (
                            <> · Extended Until: <strong className="text-indigo-700">{formatUtcToKarachi(new Date(req.newExtendedDeadlineMs)).pktDisplay}</strong></>
                          )}
                        </div>
                        {req.adminNotes && (
                          <div className="text-[11px] text-slate-600 italic">Admin Note: {req.adminNotes}</div>
                        )}
                      </div>

                      {req.status === 'pending' && targetShop && (
                        <div className="flex flex-wrap items-center gap-2 shrink-0">
                          <button
                            type="button"
                            disabled={busyId === req.id}
                            onClick={() => {
                              setCustomExtraDays(String(req.requestedDays || 10));
                              setCustomExtraReason(`Approved ${req.requestedDays}d owner request`);
                              setCustomExtraModal({ shop: targetShop, request: req });
                            }}
                            className="h-9 px-3.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                          >
                            <CheckCircle2 className="w-4 h-4" />
                            <span>Approve &amp; Grant Extra Time</span>
                          </button>
                          <button
                            type="button"
                            disabled={busyId === req.id}
                            onClick={() => {
                              setRejectExtraTarget(req);
                              setRejectExtraNotes('');
                            }}
                            className="h-9 px-3.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                          >
                            <XCircle className="w-4 h-4" />
                            <span>Decline</span>
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* SECTION 8: FREE OR MANUAL ACTIVATIONS */}
        {activeSection === 'free_activations' && (
          <div className="p-4 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
              <div>
                <h2 className="text-sm font-bold text-slate-900">
                  {isUr
                    ? `8. مفت یا دستی منظوری اور اضافی دن (${freeActivationHistory.length})`
                    : `8. Free & Manual Activations (${freeActivationHistory.length})`}
                </h2>
                <p className="text-[11px] text-slate-500">
                  {isUr
                    ? 'کسی بھی دکان کو بغیر ادائیگی کے مفت فعال کریں یا تاریخ ریکارڈ دیکھیں۔'
                    : 'Grant complimentary subscription access to any shop without payment and audit every manual activation.'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => handleOpenFreeModal()}
                disabled={shops.length === 0}
                className="h-9 px-4 rounded-lg bg-[#D4AF37] hover:bg-[#E5C158] text-[#080A0F] text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Gift className="w-4 h-4" />
                <span>{isUr ? 'نئی مفت منظوری دیں' : 'Grant New Free Activation'}</span>
              </button>
            </div>

            {freeActivationHistory.length === 0 ? (
              <div className="py-8 text-center text-xs text-slate-500">
                {isUr ? 'ابھی تک کوئی مفت منظوری ریکارڈ نہیں۔' : 'No free or manual activations logged yet.'}
              </div>
            ) : (
              <div className="space-y-2">
                {freeActivationHistory.map((h) => (
                  <div
                    key={h.id}
                    className="rounded-xl border border-amber-200 bg-amber-50/50 px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs"
                  >
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-bold text-slate-900">{h.shopName}</span>
                        <span className="px-2 py-0.5 rounded bg-[#080A0F] text-[#D4AF37] text-[10px] font-extrabold uppercase">
                          {String(h.eventType || 'free_activation').replace(/_/g, ' ')}
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-600 mt-0.5">
                        By {h.actorName} {h.notes ? `· ${h.notes}` : ''}
                      </div>
                    </div>
                    <div className="text-end text-[11px] text-slate-500 tabular-nums">
                      <div>{formatUtcToKarachi(h.createdAtUtc).pktDisplay}</div>
                      {h.newExpiryUtc && (
                        <div className="text-emerald-700 font-semibold">
                          New Expiry: {formatUtcToKarachi(h.newExpiryUtc).pktDisplay}
                        </div>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* SECTION 9: PAYMENT SETTINGS */}
        {activeSection === 'payment_settings' && (
          <form onSubmit={handleSaveSettings} className="p-5 space-y-4 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2">
                <Settings className="w-4 h-4 text-[#B5891B]" />
                <div>
                  <h3 className="text-sm font-bold text-slate-900">9. {t(lang, 'subSettingsTitle')}</h3>
                  <p className="text-[11px] text-slate-500">
                    {isUr
                      ? 'تمام دکان مالکان کو دکھایا جانے والا ایزی پیسہ نمبر، نام، فیس اور ایڈوانس پلان یہاں سے ترتیب دیں۔'
                      : 'Configure official EasyPaisa account, fee, cycle days, free trial days, and advance multi-month plans.'}
                  </p>
                </div>
              </div>
              {settingsForm.updatedAtUtc && (
                <span className="text-[11px] text-slate-500 tabular-nums">
                  Updated: {formatUtcToKarachi(settingsForm.updatedAtUtc).pktDisplay}
                </span>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">{t(lang, 'subAccountName')} (Official) *</label>
                <input
                  type="text"
                  readOnly
                  value={EASYPAISA_ACCOUNT_HOLDER}
                  className="w-full h-9 px-3 rounded-lg border border-emerald-300 bg-emerald-50 font-bold text-slate-900 cursor-not-allowed"
                />
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">{t(lang, 'subEasypaisaNumber')} (Official)</label>
                <input
                  type="text"
                  readOnly
                  value={EASYPAISA_NUMBER}
                  className="w-full h-9 px-3 rounded-lg border border-emerald-300 bg-emerald-50 font-mono font-bold text-slate-900 cursor-not-allowed"
                />
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  {isUr ? 'ماہانہ سبسکرپشن فیس (روپے)' : 'Monthly Fee (Rs.) — Fixed'} *
                </label>
                <input
                  type="number"
                  readOnly
                  value={500}
                  className="w-full h-9 px-3 rounded-lg border border-emerald-300 bg-emerald-50 font-bold text-slate-900 tabular-nums cursor-not-allowed"
                />
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  {isUr ? 'سبسکرپشن دن' : 'Cycle Days'} *
                </label>
                <input
                  type="number"
                  required
                  min={1}
                  max={365}
                  value={settingsForm.subscriptionDurationDays}
                  onChange={(e) =>
                    setSettingsForm({ ...settingsForm, subscriptionDurationDays: Number(e.target.value || 30) })
                  }
                  className="w-full h-9 px-3 rounded-lg border border-slate-300 tabular-nums"
                />
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  {isUr ? 'فری ٹرائل دن' : 'Free Trial Days'} *
                </label>
                <input
                  type="number"
                  required
                  min={1}
                  max={90}
                  value={settingsForm.freeTrialDays}
                  onChange={(e) => setSettingsForm({ ...settingsForm, freeTrialDays: Number(e.target.value || 10) })}
                  className="w-full h-9 px-3 rounded-lg border border-slate-300 tabular-nums"
                />
              </div>
            </div>

            <div className="rounded-xl bg-slate-50 border border-slate-200 p-3.5 space-y-2.5">
              <div>
                <label className="block font-semibold text-slate-800 mb-1">
                  {isUr ? 'ایڈوانس پلان مہینے (کوما سے الگ)' : 'Advance Renewal Plan Months (comma-separated, 1–24)'}
                </label>
                <input
                  type="text"
                  value={advanceMonthsText}
                  onChange={(e) => setAdvanceMonthsText(e.target.value)}
                  placeholder="1, 2, 3, 4, 5, 6, 12"
                  className="w-full h-9 px-3 rounded-lg border border-slate-300 font-mono text-slate-900 bg-white"
                />
              </div>
              <div className="flex flex-wrap gap-1.5">
                {previewAdvancePlans.map((plan) => (
                  <span
                    key={plan.months}
                    className="px-2.5 py-1 rounded bg-white border border-slate-300 text-[11px] font-bold text-slate-800 tabular-nums"
                  >
                    {plan.labelEn} — Rs. {plan.amountPkr} ({plan.durationDays}d)
                  </span>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">English Payment Instructions</label>
                <textarea
                  rows={2}
                  value={settingsForm.instructionsEn}
                  onChange={(e) => setSettingsForm({ ...settingsForm, instructionsEn: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Urdu Payment Instructions (اردو ہدایات)
                </label>
                <textarea
                  rows={2}
                  dir="rtl"
                  value={settingsForm.instructionsUr}
                  onChange={(e) => setSettingsForm({ ...settingsForm, instructionsUr: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300"
                />
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="font-bold text-slate-900">
                  Automatic Overdue Suspension Policy (Primary Super Admin Only)
                </div>
                <p className="text-[11px] text-slate-600 mt-0.5">
                  When OFF (recommended default), overdue shops see clear payment warnings while preserving all data and access unless manually suspended or both base deadline + extra time expire with auto-suspend ON.
                </p>
              </div>
              {isPrimarySuperAdmin ? (
                <label className="inline-flex items-center gap-2 font-bold text-slate-900 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean(settingsForm.autoSuspendEnabled)}
                    onChange={(e) =>
                      setSettingsForm({ ...settingsForm, autoSuspendEnabled: e.target.checked })
                    }
                    className="w-4 h-4 accent-[#080A0F]"
                  />
                  <span>{settingsForm.autoSuspendEnabled ? 'Auto-Suspend ON' : 'Auto-Suspend OFF'}</span>
                </label>
              ) : (
                <span className="px-2.5 py-1 rounded bg-slate-200 text-slate-700 font-bold">
                  {settingsForm.autoSuspendEnabled ? 'ON (Primary Controlled)' : 'OFF (Primary Controlled)'}
                </span>
              )}
            </div>

            <div className="flex items-center justify-between gap-3 pt-1">
              <span className="text-emerald-700 font-semibold">
                {isUr
                  ? `فعال نمبر: ${settingsForm.accountHolderName} (${settingsForm.easypaisaNumber})`
                  : `Live Account: ${settingsForm.accountHolderName} (${settingsForm.easypaisaNumber})`}
              </span>
              <button
                type="submit"
                disabled={savingSettings}
                className="h-9 px-4 rounded-lg bg-[#080A0F] text-[#D4AF37] font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
              >
                <Save className="w-3.5 h-3.5" />
                <span>{savingSettings ? 'Saving...' : isUr ? 'سیٹنگز محفوظ کریں' : 'Save Settings'}</span>
              </button>
            </div>
          </form>
        )}
      </div>

      {/* Modal: Approve Payment With Admin Remarks */}
      {approveTarget && (
        <div className="fixed inset-0 z-50 bg-black/65 flex items-center justify-center p-4">
          <form
            onSubmit={handleConfirmApprove}
            className="bg-white rounded-2xl border border-emerald-400 max-w-md w-full p-5 space-y-4 text-xs shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <div>
                <h3 className="font-bold text-base text-emerald-950">
                  {isUr ? 'ادائیگی کی منظوری اور ایکٹیویشن' : 'Approve Payment & Activate Shop'}
                </h3>
                <p className="text-[11px] text-slate-600">{approveTarget.shopName} ({approveTarget.shopCode})</p>
              </div>
              <button
                type="button"
                onClick={() => setApproveTarget(null)}
                className="p-1 text-slate-400 hover:text-slate-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-3 space-y-1 text-slate-800">
              <div className="flex justify-between">
                <span>Owner / Sender:</span>
                <strong>{approveTarget.ownerName} ({approveTarget.senderPhone || approveTarget.registeredPhone || '—'})</strong>
              </div>
              <div className="flex justify-between">
                <span>Amount Paid:</span>
                <strong className="text-emerald-800">{formatPKR(approveTarget.amount)}</strong>
              </div>
              <div className="flex justify-between">
                <span>Transaction ID:</span>
                <strong className="font-mono">{approveTarget.transactionRef}</strong>
              </div>
              {approveTarget.trackingId && (
                <div className="flex justify-between">
                  <span>Tracking ID:</span>
                  <strong className="font-mono">{approveTarget.trackingId}</strong>
                </div>
              )}
            </div>

            <div>
              <label className="block font-semibold text-slate-700 mb-1">
                {isUr ? 'سبسکرپشن دن (مدت) *' : 'Subscription Days to Credit *'}
              </label>
              <input
                type="number"
                required
                min={1}
                max={3650}
                value={approveDurationDays}
                onChange={(e) => setApproveDurationDays(e.target.value)}
                className="w-full h-9 px-3 rounded-lg border border-slate-300 tabular-nums font-bold"
              />
            </div>

            <div>
              <label className="block font-semibold text-slate-700 mb-1">
                {isUr ? 'سپر ایڈمن ریمارکس / نوٹ (اختیاری)' : 'Super Admin Remarks (Optional)'}
              </label>
              <input
                type="text"
                maxLength={250}
                value={approveRemarks}
                onChange={(e) => setApproveRemarks(e.target.value)}
                placeholder={isUr ? 'مثال: ایزی پیسہ تصدیق مکمل، شکریہ۔' : 'e.g. Verified in EasyPaisa statement'}
                className="w-full h-9 px-3 rounded-lg border border-slate-300"
              />
            </div>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setApproveTarget(null)}
                className="h-9 px-4 rounded-lg border border-slate-300 text-slate-700 font-medium cursor-pointer"
              >
                {t(lang, 'cancel')}
              </button>
              <button
                type="submit"
                disabled={busyId === approveTarget.id}
                className="h-9 px-4 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
              >
                <CheckCircle2 className="w-4 h-4" />
                <span>{busyId === approveTarget.id ? 'Activating...' : isUr ? 'منظوری کنفرم کریں' : 'Confirm Approval'}</span>
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal: View Full Payment Details */}
      {detailPayment && (
        <div
          className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4"
          onClick={() => setDetailPayment(null)}
        >
          <div
            className="bg-white rounded-2xl border border-[#D4AF37] max-w-2xl w-full p-5 space-y-4 text-xs shadow-2xl max-h-[90vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <div>
                <h3 className="font-bold text-base text-slate-900">
                  {isUr ? 'ادائیگی کی مکمل تفصیل' : 'Complete Payment Submission Details'}
                </h3>
                <p className="text-[11px] text-slate-500">
                  {detailPayment.shopName} ({detailPayment.shopCode || detailPayment.shopId})
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDetailPayment(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 bg-slate-50 border border-slate-200 rounded-xl p-3.5">
              <div>
                <span className="text-slate-500 block text-[10px]">Shopkeeper / Owner</span>
                <strong className="text-slate-900">{detailPayment.ownerName} ({detailPayment.ownerEmail})</strong>
              </div>
              <div>
                <span className="text-slate-500 block text-[10px]">Shop Name &amp; ID</span>
                <strong className="text-slate-900">{detailPayment.shopName} · {detailPayment.shopCode || detailPayment.shopId}</strong>
              </div>
              <div>
                <span className="text-slate-500 block text-[10px]">Registered Shop Mobile</span>
                <strong className="font-mono text-slate-900">{detailPayment.registeredPhone || '—'}</strong>
              </div>
              <div>
                <span className="text-slate-500 block text-[10px]">Sender EasyPaisa Mobile</span>
                <strong className="font-mono text-slate-900">{detailPayment.senderPhone || '—'}</strong>
              </div>
              <div>
                <span className="text-slate-500 block text-[10px]">Receiver EasyPaisa Number</span>
                <strong className="font-mono text-emerald-700">{detailPayment.receiverPhone || EASYPAISA_NUMBER}</strong>
              </div>
              <div>
                <span className="text-slate-500 block text-[10px]">Receiver Account Holder</span>
                <strong className="text-emerald-700">{detailPayment.receiverAccountHolder || EASYPAISA_ACCOUNT_HOLDER}</strong>
              </div>
              <div>
                <span className="text-slate-500 block text-[10px]">Amount Paid &amp; Plan</span>
                <strong className="text-slate-900">
                  {formatPKR(detailPayment.amount)} ({detailPayment.planMonths || 1} month(s) / +{detailPayment.durationDays || 30} days)
                  {detailPayment.isAdvanceRenewal ? ' · ADVANCE RENEWAL' : ''}
                </strong>
              </div>
              <div>
                <span className="text-slate-500 block text-[10px]">Status</span>
                <strong className="uppercase text-slate-900">{detailPayment.status}</strong>
              </div>
              <div>
                <span className="text-slate-500 block text-[10px]">Transaction ID (TID)</span>
                <strong className="font-mono text-slate-900">{detailPayment.transactionRef}</strong>
              </div>
              <div>
                <span className="text-slate-500 block text-[10px]">Tracking ID</span>
                <strong className="font-mono text-slate-900">{detailPayment.trackingId || 'Optional / Not provided'}</strong>
              </div>
              <div>
                <span className="text-slate-500 block text-[10px]">Payment Date &amp; Time</span>
                <strong className="tabular-nums text-slate-900">
                  {detailPayment.paymentDate} {detailPayment.paymentTime ? `at ${detailPayment.paymentTime}` : ''}
                </strong>
              </div>
              <div>
                <span className="text-slate-500 block text-[10px]">Submitted At (PKT)</span>
                <strong className="tabular-nums text-slate-900">
                  {detailPayment.submittedAtPkt || formatUtcToKarachi(detailPayment.submittedAtUtc).pktDisplay}
                </strong>
              </div>
              {detailPayment.newExpiryMs && (
                <div className="sm:col-span-2">
                  <span className="text-slate-500 block text-[10px]">Approved Subscription Expiry (PKT)</span>
                  <strong className="tabular-nums text-emerald-700">
                    {formatUtcToKarachi(new Date(detailPayment.newExpiryMs)).pktDisplay}
                  </strong>
                </div>
              )}
              {detailPayment.notes && (
                <div className="sm:col-span-2">
                  <span className="text-slate-500 block text-[10px]">Owner Remarks</span>
                  <p className="text-slate-800">{detailPayment.notes}</p>
                </div>
              )}
              {detailPayment.adminRemarks && (
                <div className="sm:col-span-2">
                  <span className="text-slate-500 block text-[10px]">Super Admin Remarks</span>
                  <p className="text-emerald-800 font-semibold">{detailPayment.adminRemarks}</p>
                </div>
              )}
              {detailPayment.rejectionReason && (
                <div className="sm:col-span-2">
                  <span className="text-slate-500 block text-[10px]">Rejection Reason</span>
                  <p className="text-rose-700 font-semibold">{detailPayment.rejectionReason}</p>
                </div>
              )}
            </div>

            {detailPayment.receiptImageUrl && (
              <div className="space-y-1.5">
                <div className="font-semibold text-slate-700">Payment Screenshot</div>
                <img
                  src={detailPayment.receiptImageUrl}
                  alt="EasyPaisa Screenshot"
                  onClick={() => setReceiptPreview(detailPayment)}
                  className="w-full max-h-72 object-contain rounded-xl border border-slate-200 bg-slate-50 cursor-pointer"
                />
              </div>
            )}

            <div className="flex flex-wrap justify-end gap-2 pt-2 border-t border-slate-100">
              {detailPayment.status === 'pending' && (
                <>
                  <button
                    type="button"
                    onClick={() => openApproveModal(detailPayment)}
                    className="h-9 px-4 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    <span>{t(lang, 'subApprovePaymentBtn')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setRejectTarget(detailPayment);
                      setRejectReason('');
                    }}
                    className="h-9 px-4 rounded-lg bg-rose-600 hover:bg-rose-700 text-white font-bold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <XCircle className="w-4 h-4" />
                    <span>{t(lang, 'subRejectPaymentBtn')}</span>
                  </button>
                </>
              )}
              <button
                type="button"
                onClick={() => setDetailPayment(null)}
                className="h-9 px-4 rounded-lg border border-slate-300 text-slate-700 font-semibold cursor-pointer"
              >
                {t(lang, 'close')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Free Approval / Manual Activation Without Payment */}
      {freeModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/65 flex items-center justify-center p-4">
          <form
            onSubmit={handleConfirmFreeActivation}
            className="bg-white rounded-2xl border border-[#D4AF37] max-w-md w-full p-5 space-y-4 text-xs shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-lg bg-[#080A0F] text-[#D4AF37] flex items-center justify-center">
                  <Gift className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="font-bold text-sm text-slate-900">FREE APPROVAL / MANUAL ACTIVATION</h3>
                  <p className="text-[11px] text-[#9A740D] font-semibold" dir="rtl">
                    بغیر پیسے کے منظوری دیں اور ایپ چلائیں
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setFreeModalOpen(false)}
                className="p-1 text-slate-400 hover:text-slate-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="rounded-lg bg-amber-50 border border-amber-200 px-3 py-2 text-[11px] text-amber-900">
              {isUr
                ? 'کوئی ٹرانزیکشن آئی ڈی یا ادائیگی درکار نہیں۔ منتخب دکان اور اس کے تمام ملازمین فوراً فعال ہو جائیں گے۔'
                : 'No payment, TID, or screenshot required. Selected shop Owner & all employees are activated immediately.'}
            </div>

            <div>
              <label className="block font-semibold text-slate-700 mb-1">
                {isUr ? 'دکان منتخب کریں *' : 'Select Shop *'}
              </label>
              <select
                required
                value={freeShopId}
                onChange={(e) => setFreeShopId(e.target.value)}
                className="w-full h-9 px-3 rounded-lg border border-slate-300 bg-white text-slate-900 font-semibold"
              >
                {shops.map((s) => (
                  <option key={s.shopId} value={s.shopId}>
                    {s.name} ({s.inviteCode || s.shopCode}) — {s.ownerName}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block font-semibold text-slate-700 mb-1.5">
                {isUr ? 'مفت مدت منتخب کریں *' : 'Activation Duration *'}
              </label>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setFreeDaysMode('30')}
                  className={`h-9 px-3 rounded-lg border font-bold cursor-pointer ${
                    freeDaysMode === '30'
                      ? 'bg-[#080A0F] border-[#D4AF37] text-[#D4AF37]'
                      : 'bg-slate-50 border-slate-300 text-slate-700'
                  }`}
                >
                  {settingsForm.subscriptionDurationDays || 30} {isUr ? 'دن (معیاری)' : 'Days (Standard)'}
                </button>
                <button
                  type="button"
                  onClick={() => setFreeDaysMode('custom')}
                  className={`h-9 px-3 rounded-lg border font-bold cursor-pointer ${
                    freeDaysMode === 'custom'
                      ? 'bg-[#080A0F] border-[#D4AF37] text-[#D4AF37]'
                      : 'bg-slate-50 border-slate-300 text-slate-700'
                  }`}
                >
                  {isUr ? 'اپنی مرضی کے دن' : 'Custom Days'}
                </button>
              </div>
            </div>

            {freeDaysMode === 'custom' && (
              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  {isUr ? 'کتنے دن کے لیے فعال کریں؟ *' : 'Custom Number of Days *'}
                </label>
                <input
                  type="number"
                  required
                  min={1}
                  max={3650}
                  value={freeCustomDays}
                  onChange={(e) => setFreeCustomDays(e.target.value)}
                  className="w-full h-9 px-3 rounded-lg border border-slate-300 tabular-nums"
                />
              </div>
            )}

            <div>
              <label className="block font-semibold text-slate-700 mb-1">
                {isUr ? 'نوٹ / وجہ (اختیاری)' : 'Free Activation Reason / Note (Optional)'}
              </label>
              <input
                type="text"
                maxLength={200}
                value={freeReason}
                onChange={(e) => setFreeReason(e.target.value)}
                placeholder={isUr ? 'مثال: خاص رعایت / پرومو ایکٹیویشن' : 'e.g. Special concession / complimentary month'}
                className="w-full h-9 px-3 rounded-lg border border-slate-300"
              />
            </div>

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setFreeModalOpen(false)}
                className="h-9 px-4 rounded-lg border border-slate-300 text-slate-700 font-medium cursor-pointer"
              >
                {t(lang, 'cancel')}
              </button>
              <button
                type="submit"
                disabled={freeSubmitting}
                className="h-9 px-4 rounded-lg bg-[#D4AF37] hover:bg-[#E5C158] text-[#080A0F] font-extrabold cursor-pointer disabled:opacity-60"
              >
                {freeSubmitting
                  ? 'Activating...'
                  : isUr
                  ? 'بغیر پیسے فعال کریں'
                  : 'Confirm Free Activation'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal: Receipt Screenshot Preview Lightbox */}
      {receiptPreview?.receiptImageUrl && (
        <div
          className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4"
          onClick={() => setReceiptPreview(null)}
        >
          <div
            className="bg-white rounded-2xl max-w-2xl w-full p-4 space-y-3"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-200 pb-2 text-xs">
              <div>
                <div className="font-bold text-slate-900">
                  {receiptPreview.shopName} · {receiptPreview.ownerName} ({receiptPreview.shopCode || receiptPreview.shopId}) ·{' '}
                  {formatPKR(receiptPreview.amount)}
                </div>
                <div className="text-slate-600 font-mono mt-0.5">
                  TID: {receiptPreview.transactionRef}
                  {receiptPreview.trackingId ? ` · Tracking: ${receiptPreview.trackingId}` : ''}
                  {receiptPreview.senderPhone ? ` · Sender: ${receiptPreview.senderPhone}` : ''}
                </div>
                <div className="text-[11px] text-slate-500 mt-0.5">
                  Submitted (PKT): {receiptPreview.submittedAtPkt || formatUtcToKarachi(receiptPreview.submittedAtUtc).pktDisplay}{' '}
                  · Status: <strong className="uppercase">{receiptPreview.status}</strong>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setReceiptPreview(null)}
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <img
              src={receiptPreview.receiptImageUrl}
              alt="Payment Screenshot"
              className="w-full max-h-[75vh] object-contain rounded-xl border border-slate-200 bg-slate-50"
            />
          </div>
        </div>
      )}

      {/* Modal: Reject Payment */}
      {rejectTarget && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <form onSubmit={handleConfirmReject} className="bg-white rounded-2xl border border-rose-200 max-w-md w-full p-5 space-y-4 text-xs">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h3 className="font-bold text-base text-rose-900">Reject Payment — {rejectTarget.shopName}</h3>
              <button type="button" onClick={() => setRejectTarget(null)} className="p-1 text-slate-400 hover:text-slate-800 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-slate-600">
              TID: <strong className="font-mono">{rejectTarget.transactionRef}</strong> ({formatPKR(rejectTarget.amount)})
            </p>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Rejection Reason *</label>
              <textarea
                required
                rows={3}
                value={rejectReason}
                onChange={(e) => setRejectReason(e.target.value)}
                placeholder="e.g. Transaction reference not received / invalid screenshot TID..."
                className="w-full px-3 py-2 rounded-lg border border-slate-300"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setRejectTarget(null)}
                className="h-9 px-4 rounded-lg border border-slate-300 text-slate-700 font-medium cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busyId === rejectTarget.id}
                className="h-9 px-4 rounded-lg bg-rose-600 hover:bg-rose-700 text-white font-bold cursor-pointer disabled:opacity-60"
              >
                {busyId === rejectTarget.id ? 'Rejecting...' : 'Confirm Reject'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal: Primary Super Admin Grant Custom Extra Payment Time */}
      {isPrimarySuperAdmin && customExtraModal && (
        <div className="fixed inset-0 z-50 bg-black/65 flex items-center justify-center p-4">
          <form
            onSubmit={handleConfirmCustomExtraDays}
            className="bg-white rounded-2xl border border-indigo-400 max-w-md w-full p-5 space-y-4 text-xs shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <div>
                <h3 className="font-bold text-sm text-indigo-950">
                  Grant Extra Payment Time — {customExtraModal.shop.name}
                </h3>
                <p className="text-[11px] text-slate-500">
                  Original deadline is preserved in monthly ledger. Access stays open during extended grace window.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCustomExtraModal(null)}
                className="p-1 text-slate-400 hover:text-slate-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Extra Payment Days (1–365) *</label>
              <input
                type="number"
                required
                min={1}
                max={365}
                value={customExtraDays}
                onChange={(e) => setCustomExtraDays(e.target.value)}
                className="w-full h-9 px-3 rounded-lg border border-slate-300 tabular-nums font-bold"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Reason / Notes</label>
              <input
                type="text"
                maxLength={200}
                value={customExtraReason}
                onChange={(e) => setCustomExtraReason(e.target.value)}
                placeholder="e.g. Owner requested 10 extra days for bank clearing"
                className="w-full h-9 px-3 rounded-lg border border-slate-300"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setCustomExtraModal(null)}
                className="h-9 px-4 rounded-lg border border-slate-300 text-slate-700 font-medium cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={Boolean(busyId)}
                className="h-9 px-4 rounded-lg bg-indigo-700 hover:bg-indigo-800 text-white font-extrabold cursor-pointer disabled:opacity-60"
              >
                Grant +{customExtraDays || 10} Days
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal: Primary Super Admin Reject Extra-Time Request */}
      {isPrimarySuperAdmin && rejectExtraTarget && (
        <div className="fixed inset-0 z-50 bg-black/65 flex items-center justify-center p-4">
          <form
            onSubmit={handleConfirmRejectExtraRequest}
            className="bg-white rounded-2xl border border-rose-300 max-w-md w-full p-5 space-y-4 text-xs shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h3 className="font-bold text-sm text-rose-900">
                Decline Extra Time Request — {rejectExtraTarget.shopName}
              </h3>
              <button
                type="button"
                onClick={() => setRejectExtraTarget(null)}
                className="p-1 text-slate-400 hover:text-slate-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Admin Notes / Reason</label>
              <textarea
                rows={2}
                maxLength={200}
                value={rejectExtraNotes}
                onChange={(e) => setRejectExtraNotes(e.target.value)}
                placeholder="Reason for declining extra payment time..."
                className="w-full px-3 py-2 rounded-lg border border-slate-300"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setRejectExtraTarget(null)}
                className="h-9 px-4 rounded-lg border border-slate-300 text-slate-700 font-medium cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busyId === rejectExtraTarget.id}
                className="h-9 px-4 rounded-lg bg-rose-600 hover:bg-rose-700 text-white font-bold cursor-pointer disabled:opacity-60"
              >
                Confirm Decline
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal: Add Extra Days / Manual Lock / Suspend Reason */}
      {extraDaysModal && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <form onSubmit={handleConfirmModalAction} className="bg-white rounded-2xl border border-slate-200 max-w-md w-full p-5 space-y-4 text-xs">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h3 className="font-bold text-base text-slate-900">{extraDaysModal.title}</h3>
              <button type="button" onClick={() => setExtraDaysModal(null)} className="p-1 text-slate-400 hover:text-slate-800 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            {extraDaysModal.showDaysInput && (
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Number of Extra Days *</label>
                <input
                  type="number"
                  required
                  min={1}
                  max={3650}
                  value={extraDaysValue}
                  onChange={(e) => setExtraDaysValue(e.target.value)}
                  className="w-full h-9 px-3 rounded-lg border border-slate-300 tabular-nums"
                />
              </div>
            )}
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Admin Reason / Note</label>
              <input
                type="text"
                maxLength={200}
                value={actionReason}
                onChange={(e) => setActionReason(e.target.value)}
                placeholder="Optional audit log reason..."
                className="w-full h-9 px-3 rounded-lg border border-slate-300"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setExtraDaysModal(null)}
                className="h-9 px-4 rounded-lg border border-slate-300 text-slate-700 font-medium cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busyId === extraDaysModal.shop.shopId}
                className="h-9 px-4 rounded-lg bg-[#090B10] text-[#D4AF37] font-bold cursor-pointer disabled:opacity-60"
              >
                Confirm
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal: View All Shop Employees */}
      {employeesModalShop && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 max-w-lg w-full p-5 space-y-4 text-xs">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <div>
                <h3 className="font-bold text-base text-slate-900">Employees — {employeesModalShop.name}</h3>
                <p className="text-[11px] text-slate-500">Employees automatically share the shop&apos;s subscription (100% Free).</p>
              </div>
              <button type="button" onClick={() => setEmployeesModalShop(null)} className="p-1 text-slate-400 hover:text-slate-800 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            {loadingEmployees ? (
              <p className="py-4 text-center text-slate-500">Loading employees...</p>
            ) : employeesList.length === 0 ? (
              <p className="py-4 text-center text-slate-500">No employees registered in this shop yet.</p>
            ) : (
              <div className="max-h-72 overflow-y-auto divide-y divide-slate-100">
                {employeesList.map((emp) => (
                  <div key={emp.id} className="py-2.5 flex items-center justify-between gap-2">
                    <div>
                      <div className="font-bold text-slate-900">{emp.name}</div>
                      <div className="text-[11px] text-slate-500">{emp.email}</div>
                    </div>
                    <span
                      className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                        emp.status === 'active'
                          ? 'bg-emerald-100 text-emerald-800'
                          : 'bg-slate-200 text-slate-700'
                      }`}
                    >
                      {emp.status || 'active'}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Modal: Shop Payment & Subscription History */}
      {shopHistoryModal && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 max-w-2xl w-full p-5 space-y-4 text-xs">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <div>
                <h3 className="font-bold text-base text-slate-900">
                  Subscription &amp; Payment History — {shopHistoryModal.name}
                </h3>
                <p className="text-[11px] text-slate-500">
                  Expiry: {evaluateShopSubscription(shopHistoryModal).expiresAtPkt}
                </p>
              </div>
              <button type="button" onClick={() => setShopHistoryModal(null)} className="p-1 text-slate-400 hover:text-slate-800 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="max-h-80 overflow-y-auto space-y-2">
              {allPayments
                .filter((p) => p.shopId === shopHistoryModal.shopId)
                .map((p) => (
                  <div key={p.id} className="rounded-lg border border-slate-200 p-2.5 flex items-center justify-between">
                    <div>
                      <div className="font-bold text-slate-900">
                        Payment {formatPKR(p.amount)} · {p.paymentMethod} ({p.transactionRef})
                      </div>
                      <div className="text-[11px] text-slate-500 tabular-nums">
                        {formatUtcToKarachi(p.submittedAtUtc).pktDisplay}
                      </div>
                    </div>
                    <span className="font-bold uppercase text-[11px] text-slate-700">{p.status}</span>
                  </div>
                ))}
              {(overview?.history || [])
                .filter((h) => h.shopId === shopHistoryModal.shopId)
                .map((h) => (
                  <div key={h.id} className="rounded-lg bg-slate-50 border border-slate-200 p-2.5 flex items-center justify-between">
                    <div>
                      <div className="font-bold uppercase text-slate-800">
                        {String(h.eventType || 'event').replace(/_/g, ' ')}
                      </div>
                      {h.notes && <div className="text-[11px] text-slate-600">{h.notes}</div>}
                    </div>
                    <div className="text-[11px] text-slate-500 tabular-nums">
                      {formatUtcToKarachi(h.createdAtUtc).pktDisplay}
                    </div>
                  </div>
                ))}
            </div>
          </div>
        </div>
      )}

      <div className="text-center text-xs font-medium text-slate-500 pt-2">
        Created By: Malik Hassan Ayub · {CREATOR_FOOTER_TEXT}
      </div>
    </div>
  );
}
