import { useEffect, useMemo, useState } from 'react';
import {
  Bell,
  BellRing,
  Check,
  CheckCheck,
  CheckCircle2,
  CreditCard,
  DatabaseBackup,
  Eye,
  ShieldAlert,
  SlidersHorizontal,
  Sparkles,
  X,
} from 'lucide-react';
import { formatPKR, t } from '../i18n';
import {
  hasSuperAdminAccess,
  hasSuperAdminPermission,
  isPrimarySuperAdminUser,
  markUserNotificationRead,
  subscribeUserNotifications,
} from '../lib/firebaseAuthShop';
import {
  DEFAULT_USER_NOTIFICATION_PREFERENCES,
  fetchUserNotificationPreferences,
  saveUserNotificationPreferences,
} from '../lib/marketplaceOps';
import {
  CREATOR_FOOTER_TEXT,
  registerWebPushTokenIfConfigured,
} from '../lib/subscription';
import { formatBilingualPair, inferBilingualCategory } from '../lib/bilingualNotifications';
import { formatUtcToKarachi } from '../lib/timePkt';
import { getLanguageDirection } from '../lib/worldLanguages';
import type {
  Language,
  PageId,
  SubscriptionNotification,
  SuperAdminNotification,
  User,
  UserNotification,
  UserNotificationPreferences,
} from '../types';

interface NotificationsViewProps {
  lang: Language;
  user: User;
  shopName: string;
  superAdminNotifications: SuperAdminNotification[];
  shopNotifications: SubscriptionNotification[];
  onMarkSuperAdminRead: (notifId: string) => void;
  onMarkAllSuperAdminRead: () => void;
  onMarkShopRead: (notifId: string) => void;
  onNavigate: (page: PageId) => void;
  onNotify: (msg: string, type?: 'success' | 'error') => void;
}

export function NotificationsView({
  lang,
  user,
  shopName,
  superAdminNotifications,
  shopNotifications,
  onMarkSuperAdminRead,
  onMarkAllSuperAdminRead,
  onMarkShopRead,
  onNavigate,
  onNotify,
}: NotificationsViewProps) {
  const isUr = lang === 'ur';
  const canViewPayAlerts = hasSuperAdminPermission(user, 'canManagePayments');
  const canViewBackupAlerts = hasSuperAdminPermission(user, 'canViewBackups');
  const isStrictSuperAdmin =
    hasSuperAdminAccess(user) && (isPrimarySuperAdminUser(user) || canViewPayAlerts || canViewBackupAlerts);
  const isOwner = user.role === 'owner';
  const isCustomer = user.role === 'customer';

  const [filterType, setFilterType] = useState<
    'all' | 'unread' | 'orders' | 'otp' | 'payments' | 'returns' | 'referrals' | 'backups'
  >('all');
  const [receiptPreviewUrl, setReceiptPreviewUrl] = useState<string | null>(null);
  const [pushBusy, setPushBusy] = useState(false);
  const [personalNotifications, setPersonalNotifications] = useState<UserNotification[]>([]);
  const [showPrefs, setShowPrefs] = useState(false);
  const [savingPrefs, setSavingPrefs] = useState(false);
  const [prefs, setPrefs] = useState<UserNotificationPreferences>({
    uid: user.id,
    ...DEFAULT_USER_NOTIFICATION_PREFERENCES,
    updatedAtUtc: '',
  });

  useEffect(() => {
    if (!user.id) return;
    void fetchUserNotificationPreferences(user.id).then(setPrefs);
  }, [user.id]);

  useEffect(() => {
    if (isStrictSuperAdmin || !user.id) return;
    return subscribeUserNotifications(user.id, setPersonalNotifications);
  }, [isStrictSuperAdmin, user.id]);

  const permittedSuperAdmin = useMemo(() => {
    return superAdminNotifications.filter((n) => {
      const isBackup = n.type === 'backup_success' || n.type === 'backup_failure' || n.type === 'backup_restored';
      if (isBackup) return canViewBackupAlerts;
      return canViewPayAlerts;
    });
  }, [superAdminNotifications, canViewBackupAlerts, canViewPayAlerts]);

  const filteredSuperAdmin = useMemo(() => {
    return permittedSuperAdmin.filter((n) => {
      if (filterType === 'unread') return !n.read;
      if (filterType === 'payments') {
        return n.type === 'payment_submitted' || n.type === 'twenty_payment_summary' || n.type === 'daily_summary';
      }
      if (filterType === 'backups') {
        return n.type === 'backup_success' || n.type === 'backup_failure' || n.type === 'backup_restored';
      }
      if (filterType === 'orders') {
        return String(n.type || '').includes('order');
      }
      return true;
    });
  }, [permittedSuperAdmin, filterType]);

  const filteredShop = useMemo(() => {
    if (isCustomer) return [];
    // Employees NEVER receive Rs. 500 payment reminder alerts — only non-payment shop status events
    const base = isOwner
      ? shopNotifications
      : shopNotifications.filter((n) =>
          ['free_activation', 'shop_locked', 'shop_unlocked', 'subscription_extended'].includes(n.milestone)
        );
    if (filterType === 'unread') return base.filter((n) => !n.read);
    if (filterType === 'orders' || filterType === 'otp' || filterType === 'returns') return [];
    return base;
  }, [shopNotifications, filterType, isOwner, isCustomer]);

  const filteredPersonal = useMemo(() => {
    return personalNotifications.filter((n) => {
      if (filterType === 'unread') return !n.read;
      if (filterType === 'orders') return String(n.type || '').startsWith('order_');
      if (filterType === 'otp') return n.type === 'delivery_otp';
      if (filterType === 'payments') return n.type === 'payment_status' || n.type === 'commission_reminder';
      if (filterType === 'returns') return n.type === 'return_refund' || n.type === 'custom_quote' || n.type === 'complaint_update';
      if (filterType === 'referrals') return n.type === 'referral_registered' || n.type === 'referral_reward';
      return true;
    });
  }, [personalNotifications, filterType]);

  const unreadCount = isStrictSuperAdmin
    ? permittedSuperAdmin.filter((n) => !n.read).length
    : filteredShop.filter((n) => !n.read).length + personalNotifications.filter((n) => !n.read).length;

  const handleEnableWebPush = async () => {
    setPushBusy(true);
    try {
      const res = await registerWebPushTokenIfConfigured(user);
      onNotify(res.message, res.status === 'registered' ? 'success' : 'error');
    } finally {
      setPushBusy(false);
    }
  };

  const handleSavePrefs = async () => {
    if (!user.id) return;
    setSavingPrefs(true);
    try {
      const saved = await saveUserNotificationPreferences(user.id, prefs);
      setPrefs(saved);
      onNotify(isUr ? 'نوٹیفکیشن ترجیحات محفوظ ہو گئیں' : 'Notification preferences saved.', 'success');
      setShowPrefs(false);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to save preferences.', 'error');
    } finally {
      setSavingPrefs(false);
    }
  };

  const handleMarkAllPersonalRead = async () => {
    const unreadPersonal = personalNotifications.filter((n) => !n.read);
    await Promise.all(unreadPersonal.map((n) => markUserNotificationRead(user.id, n.id)));
    if (isOwner) {
      for (const sn of shopNotifications.filter((s) => !s.read)) {
        onMarkShopRead(sn.id);
      }
    }
    onNotify(isUr ? 'تمام اطلاعات پڑھی ہوئی مارک ہو گئیں' : 'All notifications marked read.', 'success');
  };

  const renderDeliveryPill = (status?: string) => {
    const labelMap: Record<string, { text: string; cls: string }> = {
      push_sent: { text: 'FCM Push Delivered', cls: 'bg-emerald-100 text-emerald-800 border-emerald-200' },
      in_app_saved: { text: 'Saved Offline + Real-Time', cls: 'bg-sky-100 text-sky-800 border-sky-200' },
      pending_push: { text: 'Saved (Push Queued)', cls: 'bg-amber-100 text-amber-800 border-amber-200' },
      push_not_configured: {
        text: 'In-App Saved (VAPID/Push Optional)',
        cls: 'bg-slate-100 text-slate-700 border-slate-200',
      },
      push_failed: { text: 'In-App Saved (Push Unavailable)', cls: 'bg-rose-100 text-rose-800 border-rose-200' },
    };
    const info = labelMap[status || 'in_app_saved'] || labelMap.in_app_saved;
    return (
      <span className={`inline-flex px-2 py-0.5 rounded-md text-[10px] font-bold border ${info.cls}`}>
        {info.text}
      </span>
    );
  };

  return (
    <div dir={getLanguageDirection(lang)} className="space-y-6">
      <div className="rounded-2xl bg-[#080A0F] border border-[#D4AF37]/40 p-5 sm:p-6 text-white shadow-lg">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2.5 flex-wrap">
              <BellRing className="w-6 h-6 text-[#D4AF37]" />
              <h1 className="font-display text-xl sm:text-2xl font-bold text-white">
                {t(lang, 'notifHistoryTitle')}
              </h1>
              {unreadCount > 0 && (
                <span className="px-2.5 py-0.5 rounded-md bg-[#D4AF37] text-[#080A0F] text-xs font-extrabold tabular-nums">
                  {unreadCount} {isUr ? 'نئی' : 'Unread'}
                </span>
              )}
            </div>
            <p className="text-xs text-slate-300">
              {isStrictSuperAdmin
                ? isUr
                  ? 'مالک حسن ایوب کے لیے تمام ادائیگیوں، 20 ادائیگیوں کے خلاصے اور بیک اپ کی 24/7 مستقل اطلاعات'
                  : 'Persistent 24/7 alerts for Malik Hassan Ayub — EasyPaisa submissions, 20-payment summaries, and verified daily backups.'
                : isCustomer
                ? isUr
                  ? 'آپ کے آرڈرز، ڈیلیوری او ٹی پی، واپسی اور کسٹم آرڈرز کی تمام تازہ ترین اطلاعات'
                  : 'Live order lifecycle, 6-digit Delivery OTP, cancellation, and return alerts.'
                : isOwner
                ? isUr
                  ? `${shopName} کی سبسکرپشن یاددہانیاں، آن لائن آرڈرز، 2% کمیشن اور منظوری کی مکمل ہسٹری`
                  : `Order alerts, 2% commission notices, subscription reminders, and approvals for ${shopName}.`
                : isUr
                ? `${shopName} کی صرف ضروری سروس اطلاعات (محدود رسائی)`
                : `Shop status and assigned order dispatch alerts for ${shopName}.`}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setShowPrefs((v) => !v)}
              className="min-h-[40px] px-3.5 py-2 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 text-xs font-semibold text-white inline-flex items-center gap-1.5 cursor-pointer"
            >
              <SlidersHorizontal className="w-3.5 h-3.5 text-[#D4AF37]" />
              <span>{isUr ? 'ترجیحات' : 'Preferences'}</span>
            </button>

            <button
              type="button"
              disabled={pushBusy}
              onClick={() => void handleEnableWebPush()}
              className="min-h-[40px] px-3.5 py-2 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 text-xs font-semibold text-[#F6E27A] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
            >
              <Bell className="w-3.5 h-3.5" />
              <span>{pushBusy ? 'Enabling...' : isUr ? 'پش نوٹیفکیشن آن کریں' : 'Enable Push Alerts'}</span>
            </button>

            {unreadCount > 0 && (
              <button
                type="button"
                onClick={isStrictSuperAdmin ? onMarkAllSuperAdminRead : () => void handleMarkAllPersonalRead()}
                className="min-h-[40px] px-3.5 py-2 rounded-xl bg-[#D4AF37] hover:bg-[#E5C158] text-[#080A0F] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <CheckCheck className="w-4 h-4" />
                <span>{isUr ? 'سب کو پڑھا ہوا مارک کریں' : 'Mark All Read'}</span>
              </button>
            )}
          </div>
        </div>

        <div className="mt-4 pt-4 border-t border-white/10 flex flex-wrap gap-2 text-xs">
          {(
            [
              { id: 'all', labelEn: 'All Alerts', labelUr: 'تمام اطلاعات' },
              { id: 'unread', labelEn: `Unread (${unreadCount})`, labelUr: `غیر پڑھی (${unreadCount})` },
              ...(!isStrictSuperAdmin
                ? [
                    { id: 'orders', labelEn: 'Orders', labelUr: 'آرڈرز' },
                    { id: 'otp', labelEn: 'Delivery OTP', labelUr: 'ڈیلیوری او ٹی پی' },
                    { id: 'returns', labelEn: 'Returns & Complaints', labelUr: 'واپسی و شکایات' },
                    { id: 'referrals', labelEn: 'Referrals', labelUr: 'ریفرلز' },
                    ...(isOwner || isCustomer
                      ? [{ id: 'payments', labelEn: 'Payments & Commissions', labelUr: 'ادائیگیاں' }]
                      : []),
                  ]
                : [
                    { id: 'payments', labelEn: 'Payments & 20-Summaries', labelUr: 'ادائیگیاں اور خلاصہ' },
                    { id: 'backups', labelEn: 'Backup Alerts', labelUr: 'بیک اپ اطلاعات' },
                  ]),
            ] as Array<{
              id: 'all' | 'unread' | 'orders' | 'otp' | 'payments' | 'returns' | 'referrals' | 'backups';
              labelEn: string;
              labelUr: string;
            }>
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilterType(tab.id)}
              className={`px-3 py-1.5 rounded-lg font-semibold cursor-pointer transition-colors ${
                filterType === tab.id
                  ? 'bg-[#D4AF37] text-[#080A0F]'
                  : 'bg-white/5 text-slate-300 hover:bg-white/10'
              }`}
            >
              {isUr ? tab.labelUr : tab.labelEn}
            </button>
          ))}
        </div>
      </div>

      {/* Per-User Notification Preferences */}
      {showPrefs && (
        <div className="bg-white border border-[#D4AF37]/50 rounded-2xl p-5 space-y-4 text-xs shadow-sm">
          <div className="flex items-center justify-between border-b border-slate-100 pb-3">
            <div>
              <h2 className="text-sm font-bold text-[#10182D]">
                {isUr ? 'میری نوٹیفکیشن ترجیحات' : 'My Notification Preferences'}
              </h2>
              <p className="text-[11px] text-slate-500">
                Choose which real-time alerts are saved to your inbox and pushed to your device.
              </p>
            </div>
            <button type="button" onClick={() => setShowPrefs(false)} className="p-1.5 rounded-lg hover:bg-slate-100 cursor-pointer">
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
            {(
              [
                { key: 'orderUpdates', label: 'Order Confirmation & Status Updates' },
                { key: 'deliveryOtpAlerts', label: '6-Digit Delivery OTP Alerts' },
                { key: 'cancellationsAndReturns', label: 'Cancellations, Amendments & Returns' },
                { key: 'paymentAlerts', label: 'Easypaisa Payments & 2% Commissions' },
                { key: 'lowStockAlerts', label: 'Low Stock & Inventory Alerts' },
                { key: 'securityAlerts', label: 'Security & Login Alerts' },
                { key: 'browserPushEnabled', label: 'Browser / Mobile Push Alerts' },
              ] as Array<{ key: keyof UserNotificationPreferences; label: string }>
            ).map((opt) => (
              <label
                key={opt.key}
                className="flex items-center justify-between gap-2 p-3 rounded-xl border border-slate-200 bg-slate-50/60 cursor-pointer"
              >
                <span className="font-semibold text-[#10182D]">{opt.label}</span>
                <input
                  type="checkbox"
                  checked={Boolean(prefs[opt.key])}
                  onChange={(e) => setPrefs((p) => ({ ...p, [opt.key]: e.target.checked }))}
                  className="w-4 h-4 accent-[#10182D]"
                />
              </label>
            ))}
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowPrefs(false)}
              className="h-9 px-4 rounded-lg border border-slate-300 font-semibold cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={savingPrefs}
              onClick={() => void handleSavePrefs()}
              className="h-9 px-4 rounded-lg bg-[#10182D] text-[#D6AF37] font-bold disabled:opacity-50 cursor-pointer"
            >
              {savingPrefs ? 'Saving...' : 'Save Preferences'}
            </button>
          </div>
        </div>
      )}

      {/* Super Admin Persistent Notification Feed */}
      {isStrictSuperAdmin ? (
        <div className="space-y-3">
          {filteredSuperAdmin.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-2xl p-8 text-center text-sm text-slate-500">
              {isUr ? 'کوئی نوٹیفکیشن موجود نہیں۔' : 'No notifications found in this filter.'}
            </div>
          ) : (
            filteredSuperAdmin.map((n) => {
              const isTwenty = n.type === 'twenty_payment_summary';
              const isBackup =
                n.type === 'backup_success' || n.type === 'backup_failure' || n.type === 'backup_restored';
              const isFail = n.type === 'backup_failure';

              const cat = inferBilingualCategory(n.type);
              const titlePair = formatBilingualPair(n.titleEn, n.titleUr, cat);
              const msgPair = formatBilingualPair(n.messageEn, n.messageUr, cat);

              return (
                <div
                  key={n.id}
                  className={`rounded-2xl border p-4 sm:p-5 shadow-xs transition-colors ${
                    isFail
                      ? 'bg-rose-50 border-rose-300'
                      : isTwenty
                      ? 'bg-[#10182D] border-[#D4AF37] text-white'
                      : !n.read
                      ? 'bg-[#FFFBEB] border-[#D4AF37]/60'
                      : 'bg-white border-slate-200'
                  }`}
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="space-y-1.5 flex-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        {isTwenty ? (
                          <Sparkles className="w-4 h-4 text-[#D4AF37]" />
                        ) : isBackup ? (
                          <DatabaseBackup
                            className={`w-4 h-4 ${isFail ? 'text-rose-600' : 'text-emerald-600'}`}
                          />
                        ) : (
                          <CreditCard className="w-4 h-4 text-[#A8821A]" />
                        )}
                        <div className="flex flex-col">
                          <span
                            dir="ltr"
                            className={`text-sm font-bold leading-snug ${
                              isTwenty ? 'text-[#D4AF37]' : isFail ? 'text-rose-900' : 'text-[#10182D]'
                            }`}
                          >
                            {titlePair.en}
                          </span>
                          <span
                            dir="rtl"
                            className={`text-xs font-semibold leading-snug ${
                              isTwenty ? 'text-[#F6E27A]' : isFail ? 'text-rose-800' : 'text-slate-700'
                            }`}
                          >
                            {titlePair.ur}
                          </span>
                        </div>
                        {!n.read && (
                          <span className="px-2 py-0.5 rounded-md bg-rose-600 text-white text-[10px] font-extrabold uppercase">
                            New
                          </span>
                        )}
                        {renderDeliveryPill(n.deliveryStatus)}
                      </div>

                      <div className="space-y-1 pt-0.5">
                        <p
                          className={`text-xs font-medium ${isTwenty ? 'text-white' : 'text-slate-800'}`}
                          dir="ltr"
                        >
                          {msgPair.en}
                        </p>
                        <p
                          className={`text-sm font-semibold ${
                            isTwenty ? 'text-slate-200' : 'text-slate-900'
                          }`}
                          dir="rtl"
                        >
                          {msgPair.ur}
                        </p>
                      </div>

                      {n.type === 'payment_submitted' && (
                        <div className="mt-2 grid grid-cols-1 sm:grid-cols-3 gap-2 rounded-xl bg-white/80 border border-slate-200 p-3 text-xs text-slate-800">
                          <div>
                            <span className="text-slate-500">Shop &amp; Owner:</span>{' '}
                            <strong>
                              {n.shopName} ({n.ownerName})
                            </strong>
                          </div>
                          <div>
                            <span className="text-slate-500">Amount &amp; Method:</span>{' '}
                            <strong className="text-emerald-700">{formatPKR(n.amount || 500)}</strong> (
                            {n.paymentMethod || 'EasyPaisa'})
                          </div>
                          <div>
                            <span className="text-slate-500">TID &amp; Tracking ID:</span>{' '}
                            <strong className="font-mono">{n.transactionRef}</strong>
                            {n.trackingId && (
                              <>
                                {' '}
                                · Tracking: <strong className="font-mono">{n.trackingId}</strong>
                              </>
                            )}
                            {n.senderPhone ? ` · ${n.senderPhone}` : ''}
                          </div>
                          <div>
                            <span className="text-slate-500">Request ID:</span>{' '}
                            <span className="font-mono">{n.paymentId}</span>
                          </div>
                          <div>
                            <span className="text-slate-500">Payment Date:</span>{' '}
                            <span>{n.paymentDate || '—'}</span>
                          </div>
                          <div>
                            <span className="text-slate-500">PKT Time:</span>{' '}
                            <span>{n.submissionTimePkt || formatUtcToKarachi(n.createdAtUtc).pktDisplay}</span>
                          </div>
                        </div>
                      )}

                      <div
                        className={`text-[11px] tabular-nums ${
                          isTwenty ? 'text-slate-300' : 'text-slate-500'
                        }`}
                      >
                        {n.submissionTimePkt || formatUtcToKarachi(n.createdAtUtc).pktDisplay}
                        {n.deliveryDetails ? ` · ${n.deliveryDetails}` : ''}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      {n.receiptImageUrl && (
                        <button
                          type="button"
                          onClick={() => setReceiptPreviewUrl(n.receiptImageUrl!)}
                          className="h-9 px-3 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-900 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Eye className="w-3.5 h-3.5" />
                          <span>{isUr ? 'رسید' : 'Receipt'}</span>
                        </button>
                      )}

                      {(n.type === 'payment_submitted' || n.type === 'twenty_payment_summary') && (
                        <button
                          type="button"
                          onClick={() => onNavigate('super-admin')}
                          className="h-9 px-3 rounded-lg bg-[#D4AF37] hover:bg-[#E5C158] text-[#080A0F] text-xs font-bold cursor-pointer"
                        >
                          {isUr ? 'منظوری پینل کھولیں' : 'Review in Super Admin'}
                        </button>
                      )}

                      {!n.read ? (
                        <button
                          type="button"
                          onClick={() => onMarkSuperAdminRead(n.id)}
                          className="h-9 px-3 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-slate-800 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Check className="w-3.5 h-3.5" />
                          <span>{isUr ? 'پڑھ لیا' : 'Mark Read'}</span>
                        </button>
                      ) : (
                        <span className="text-[11px] font-medium text-emerald-600 inline-flex items-center gap-1">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>{isUr ? 'پڑھ لیا گیا' : 'Read'}</span>
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>
      ) : (
        /* Shop Owner & Employee Notification History */
        <div className="space-y-4">
          {filteredPersonal.length > 0 && (
            <div className="space-y-2.5">
              {filteredPersonal.map((pn) => {
                const cat = inferBilingualCategory(pn.type);
                const titlePair = formatBilingualPair(pn.titleEn, pn.titleUr, cat);
                const msgPair = formatBilingualPair(pn.messageEn, pn.messageUr, cat);
                return (
                <div
                  key={pn.id}
                  className={`rounded-2xl border p-4 flex flex-wrap items-center justify-between gap-3 ${
                    pn.read ? 'bg-white border-slate-200' : 'bg-[#FFFBEB] border-[#D4AF37]/70'
                  }`}
                >
                  <div className="space-y-1 flex-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <div className="flex flex-col">
                        <span dir="ltr" className="text-xs font-bold text-[#10182D] leading-snug">
                          {titlePair.en}
                        </span>
                        <span dir="rtl" className="text-xs font-semibold text-slate-700 leading-snug">
                          {titlePair.ur}
                        </span>
                      </div>
                      {pn.employeeCode && (
                        <span className="px-2 py-0.5 rounded bg-[#10182D] text-[#D6AF37] font-mono text-[10px] font-bold">
                          Employee Code: {pn.employeeCode}
                        </span>
                      )}
                      {pn.shopCode && (
                        <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 font-mono text-[10px] font-bold">
                          Shop ID: {pn.shopCode}
                        </span>
                      )}
                      <span className="text-[11px] text-slate-500 tabular-nums">
                        {formatUtcToKarachi(pn.createdAtUtc).pktDisplay}
                      </span>
                    </div>
                    <p className="text-xs font-medium text-slate-800 pt-0.5" dir="ltr">
                      {msgPair.en}
                    </p>
                    <p className="text-sm font-semibold text-slate-900" dir="rtl">
                      {msgPair.ur}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {!pn.read ? (
                      <button
                        type="button"
                        onClick={() => void markUserNotificationRead(user.id, pn.id)}
                        className="h-9 px-3 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-xs font-semibold text-slate-800 inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Check className="w-3.5 h-3.5" />
                        <span>{isUr ? 'پڑھ لیا' : 'Mark Read'}</span>
                      </button>
                    ) : (
                      <span className="text-[11px] text-emerald-600 font-medium inline-flex items-center gap-1">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>{isUr ? 'پڑھ لیا گیا' : 'Read'}</span>
                      </span>
                    )}
                  </div>
                </div>
                );
              })}
            </div>
          )}

          {filteredShop.length === 0 && filteredPersonal.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-2xl p-8 text-center space-y-3">
              <ShieldAlert className="w-8 h-8 text-[#B5891B] mx-auto" />
              <p className="text-sm text-slate-600">
                {!isOwner
                  ? isUr
                    ? 'آپ کے ملازم اکاؤنٹ کی تمام اطلاعات اور دکان کی رسائی کی صورتحال یہاں ظاہر ہوگی۔ ملازمین کے لیے رسائی 100% مفت ہے۔'
                    : 'Your employee approval status and shop access updates appear here. Employee access is 100% free under your shop owner subscription.'
                  : isUr
                    ? 'ابھی کوئی اطلاع موجود نہیں۔ میعاد ختم ہونے سے 5 دن، 3 دن، 1 دن پہلے اور آخری دن خودکار پیغامات یہاں محفوظ ہوتے ہیں۔'
                    : 'No alerts yet. Automatic bilingual expiry reminders and subscription approvals will appear here permanently.'}
              </p>
              {isOwner && (
                <button
                  type="button"
                  onClick={() => onNavigate('subscription')}
                  className="h-10 px-4 rounded-xl bg-[#10182D] text-[#D6AF37] text-xs font-bold cursor-pointer"
                >
                  {t(lang, 'navSubscription')}
                </button>
              )}
            </div>
          ) : (
            filteredShop.map((n) => {
              const cat = inferBilingualCategory(n.milestone);
              const titlePair = formatBilingualPair(n.titleEn, n.titleUr, cat);
              const msgPair = formatBilingualPair(n.messageEn, n.messageUr, cat);
              return (
              <div
                key={n.id}
                className={`rounded-2xl border p-4 flex flex-wrap items-center justify-between gap-3 ${
                  n.read ? 'bg-white border-slate-200' : 'bg-[#FFFBEB] border-[#D4AF37]/60'
                }`}
              >
                <div className="space-y-1 flex-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="flex flex-col">
                      <span dir="ltr" className="text-xs font-bold text-[#10182D] leading-snug">
                        {titlePair.en}
                      </span>
                      <span dir="rtl" className="text-xs font-semibold text-slate-700 leading-snug">
                        {titlePair.ur}
                      </span>
                    </div>
                    <span className="text-[11px] text-slate-500 tabular-nums">
                      {formatUtcToKarachi(n.createdAtUtc).pktDisplay}
                    </span>
                  </div>
                  <p className="text-xs font-medium text-slate-800 pt-0.5" dir="ltr">
                    {msgPair.en}
                  </p>
                  <p className="text-sm font-semibold text-slate-900" dir="rtl">
                    {msgPair.ur}
                  </p>
                  <p className="text-[11px] text-slate-500 tabular-nums">
                    {t(lang, 'subExpiryDate')}: {n.expiryDatePkt} · {t(lang, 'subRemainingDays')}:{' '}
                    {n.remainingDays}
                  </p>
                </div>

                {isOwner && (
                  <div className="flex items-center gap-2 shrink-0">
                    {!n.read ? (
                      <button
                        type="button"
                        onClick={() => onMarkShopRead(n.id)}
                        className="h-9 px-3 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-xs font-semibold text-slate-800 inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Check className="w-3.5 h-3.5" />
                        <span>{isUr ? 'پڑھ لیا' : 'Mark Read'}</span>
                      </button>
                    ) : (
                      <span className="text-[11px] text-emerald-600 font-medium inline-flex items-center gap-1">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>{isUr ? 'پڑھ لیا گیا' : 'Read'}</span>
                      </span>
                    )}
                  </div>
                )}
              </div>
              );
            })
          )}
        </div>
      )}

      <div className="text-center text-xs font-medium text-slate-500 pt-2">{CREATOR_FOOTER_TEXT}</div>

      {receiptPreviewUrl && (
        <div
          className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4"
          onClick={() => setReceiptPreviewUrl(null)}
        >
          <div
            className="bg-white rounded-2xl max-w-lg w-full p-4 space-y-3"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-200 pb-2">
              <div className="text-sm font-bold text-slate-900">
                {isUr ? 'ادائیگی کی رسید' : 'Payment Receipt Screenshot'}
              </div>
              <button
                type="button"
                onClick={() => setReceiptPreviewUrl(null)}
                className="p-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <img
              src={receiptPreviewUrl}
              alt="Subscription Receipt"
              className="w-full max-h-[65vh] object-contain rounded-xl bg-slate-100"
            />
          </div>
        </div>
      )}
    </div>
  );
}
