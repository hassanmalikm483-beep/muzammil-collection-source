import { useCallback, useEffect, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  AlertTriangle,
  Bell,
  CalendarClock,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  CreditCard,
  Eye,
  History,
  ImagePlus,
  MessageCircle,
  Phone,
  RefreshCw,
  ShieldCheck,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';
import { formatPKR, t } from '../i18n';
import { formatUtcToKarachi, getUtcIsoNow } from '../lib/timePkt';
import { updateOwnerWhatsAppContactInShop } from '../lib/firebaseAuthShop';
import { DEFAULT_COUNTRY, getCountryByIso } from '../lib/worldCountries';
import { getLanguageDirection, isRtlLanguage } from '../lib/worldLanguages';
import { formatBilingualPair } from '../lib/bilingualNotifications';
import { CountrySelector } from './CountrySelector';
import {
  CREATOR_FOOTER_TEXT,
  DEFAULT_PLATFORM_SUBSCRIPTION_SETTINGS,
  EASYPAISA_ACCOUNT_HOLDER,
  EASYPAISA_ACCOUNT_NUMBER,
  EASYPAISA_COPIED_MSG_EN,
  EASYPAISA_COPIED_MSG_UR,
  PAYMENT_SUBMITTED_CONFIRM_EN,
  PAYMENT_SUBMITTED_CONFIRM_UR,
  buildAdvancePlanOptions,
  buildOwnerWhatsAppReminderLink,
  compressPaymentReceiptImage,
  extendExpiryFromMs,
  fetchExtraTimeRequests,
  fetchShopSubscriptionHistory,
  fetchShopSubscriptionPayments,
  formatPktExpiryDisplay,
  getReminderMessageCopy,
  registerWebPushTokenIfConfigured,
  resolveShopStartDisplay,
  submitExtraTimeRequest,
  submitOwnerSubscriptionPayment,
  type ShopSubscriptionEvaluation,
} from '../lib/subscription';
import type {
  ExtraTimeRequest,
  Language,
  PlatformSubscriptionSettings,
  ShopDocument,
  ShopSubscriptionStatus,
  SubscriptionHistoryEvent,
  SubscriptionNotification,
  SubscriptionPayment,
  User,
} from '../types';

export function SubscriptionStatusBadge({
  status,
  lang = 'en',
  showBoth = false,
}: {
  status: ShopSubscriptionStatus;
  lang?: Language;
  showUr?: boolean;
  showBoth?: boolean;
}) {
  const styles: Record<ShopSubscriptionStatus, { cls: string; en: string; ur: string }> = {
    free_trial: {
      cls: 'bg-[#D4AF37]/15 text-[#9A740D] border-[#D4AF37]/40',
      en: 'Free Trial',
      ur: 'مفت آزمائشی مدت',
    },
    active: {
      cls: 'bg-emerald-500/15 text-emerald-700 border-emerald-500/35',
      en: 'Active Subscription',
      ur: 'سبسکرپشن فعال ہے',
    },
    payment_pending: {
      cls: 'bg-amber-500/15 text-amber-800 border-amber-500/35',
      en: 'Payment Pending',
      ur: 'ادائیگی کی تصدیق باقی ہے',
    },
    expired: {
      cls: 'bg-rose-500/15 text-rose-700 border-rose-500/35',
      en: 'Subscription Expired',
      ur: 'سبسکرپشن کی مدت ختم ہو گئی ہے',
    },
    payment_rejected: {
      cls: 'bg-rose-500/15 text-rose-700 border-rose-500/35',
      en: 'Payment Rejected',
      ur: 'ادائیگی مسترد ہو گئی ہے',
    },
    manually_suspended: {
      cls: 'bg-slate-700/15 text-slate-800 border-slate-500/40',
      en: 'Manually Suspended',
      ur: 'عارضی طور پر معطل',
    },
  };

  const info = styles[status] || styles.free_trial;
  const primary = lang === 'ur' ? info.ur : info.en;
  const secondary = lang === 'ur' ? info.en : info.ur;

  return (
    <span
      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-bold border ${info.cls}`}
    >
      <span>{primary}</span>
      {showBoth && (
        <span className="font-medium opacity-85" dir={isRtlLanguage(lang) ? 'ltr' : 'rtl'}>
          · {secondary}
        </span>
      )}
    </span>
  );
}

async function copyTextToClipboardReliably(text: string): Promise<boolean> {
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fallback below for mobile WebViews / restricted contexts
  }
  try {
    if (typeof document !== 'undefined') {
      const textarea = document.createElement('textarea');
      textarea.value = text;
      textarea.setAttribute('readonly', '');
      textarea.style.position = 'fixed';
      textarea.style.opacity = '0';
      textarea.style.left = '-9999px';
      document.body.appendChild(textarea);
      textarea.focus();
      textarea.select();
      textarea.setSelectionRange(0, text.length);
      const ok = document.execCommand('copy');
      document.body.removeChild(textarea);
      return ok;
    }
  } catch {
    return false;
  }
  return false;
}

export function EasyPaisaPaymentDetailsBox({
  config,
  lang,
  dark = true,
  onNotify,
}: {
  config: PlatformSubscriptionSettings;
  lang: Language;
  dark?: boolean;
  onNotify?: (msg: string, type?: 'success' | 'error') => void;
}) {
  const [copied, setCopied] = useState(false);
  const isUr = lang === 'ur';
  const accountHolder = (config.accountHolderName || EASYPAISA_ACCOUNT_HOLDER).trim() || EASYPAISA_ACCOUNT_HOLDER;
  const easypaisaNum = (config.easypaisaNumber || EASYPAISA_ACCOUNT_NUMBER).trim() || EASYPAISA_ACCOUNT_NUMBER;
  const feePkr = config.subscriptionPricePkr || 500;

  const handleCopy = async () => {
    await copyTextToClipboardReliably(easypaisaNum);
    setCopied(true);
    onNotify?.(isUr ? EASYPAISA_COPIED_MSG_UR : EASYPAISA_COPIED_MSG_EN, 'success');
    setTimeout(() => setCopied(false), 3200);
  };

  const handleShareDetails = async () => {
    const shareMsg = `MUZAMMIL COLLECTION — EasyPaisa Payment Details\nPayment Method: Easypaisa ONLY\nAccount Holder: ${accountHolder}\nEasypaisa Number: ${easypaisaNum}\nStandard Fee: Rs. ${feePkr} / ${config.subscriptionDurationDays || 30} Days`;
    try {
      if (typeof navigator !== 'undefined' && navigator.share) {
        await navigator.share({ title: 'MUZAMMIL COLLECTION EasyPaisa Details', text: shareMsg });
        return;
      }
    } catch {
      // Fallback to clipboard
    }
    await copyTextToClipboardReliably(shareMsg);
    onNotify?.(
      isUr ? 'ایزی پیسہ کی تفصیلات شیئر کرنے کے لیے کاپی ہو گئیں!' : 'EasyPaisa payment instructions copied to share!',
      'success'
    );
  };

  return (
    <div
      dir={getLanguageDirection(lang)}
      className={`rounded-2xl border p-4 sm:p-5 space-y-3.5 ${
        dark
          ? 'bg-[#10182D]/95 border-[#D4AF37]/45 text-white'
          : 'bg-[#080A0F] border-[#D4AF37]/50 text-white'
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-3">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-xl bg-emerald-500/20 border border-emerald-400/45 text-emerald-300 flex items-center justify-center font-extrabold text-xs">
            EP
          </div>
          <div>
            <div className="text-sm font-extrabold text-[#D4AF37]">
              {isUr ? 'ایزی پیسہ ادائیگی (صرف Easypaisa)' : 'Easypaisa Payment Account (Easypaisa ONLY)'}
            </div>
            <div className="text-[11px] text-slate-300">
              {isUr ? 'آفیشل سبسکرپشن اکاؤنٹ — صرف ایزی پیسہ' : 'Official Subscription Payment Method: Easypaisa ONLY'}
            </div>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <span className="px-3 py-1 rounded-lg bg-[#D4AF37]/20 border border-[#D4AF37]/45 text-[#F6E27A] text-xs font-extrabold tabular-nums">
            {isUr ? `فیس: Rs. ${feePkr}` : `Subscription Fee: Rs. ${feePkr}`}
          </span>
          <button
            type="button"
            onClick={() => void handleShareDetails()}
            className="px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/15 border border-white/15 text-xs font-semibold text-slate-200 cursor-pointer"
          >
            {isUr ? 'شیئر کریں' : 'Share'}
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
        <div className="rounded-xl bg-white/5 border border-white/10 p-3">
          <div className="text-[11px] text-slate-400">{isUr ? 'ادائیگی کا طریقہ' : 'Payment Method'}</div>
          <div className="mt-1 text-sm font-extrabold text-emerald-400">Easypaisa ONLY</div>
        </div>

        <div className="rounded-xl bg-white/5 border border-white/10 p-3">
          <div className="text-[11px] text-slate-400">{isUr ? 'اکاؤنٹ ہولڈر کا نام' : 'Receiver Account Holder Name'}</div>
          <div className="mt-1 text-sm font-extrabold tracking-wide text-white">{accountHolder}</div>
        </div>

        <div className="rounded-xl bg-white/5 border border-white/10 p-3 flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="text-[11px] text-slate-400">{t(lang, 'subEasypaisaNumber')}</div>
            <div className="mt-1 text-base font-extrabold font-mono text-[#D4AF37] tabular-nums select-all">
              {easypaisaNum}
            </div>
          </div>
          <button
            type="button"
            onClick={() => void handleCopy()}
            className="min-h-[38px] px-3.5 py-1.5 rounded-lg bg-[#D4AF37] hover:bg-[#E5C158] text-[#080A0F] text-xs font-extrabold inline-flex items-center gap-1.5 shrink-0 cursor-pointer shadow-sm"
          >
            {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
            <span>{copied ? 'COPIED' : 'COPY'}</span>
          </button>
        </div>
      </div>

      {copied && (
        <div className="rounded-xl bg-emerald-500/20 border border-emerald-400/50 px-3.5 py-2 text-xs font-bold text-emerald-200 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-300 shrink-0" />
          <span>{isUr ? EASYPAISA_COPIED_MSG_UR : EASYPAISA_COPIED_MSG_EN}</span>
        </div>
      )}

      <p className="text-xs text-slate-200 leading-relaxed bg-white/[0.04] rounded-xl px-3.5 py-2.5 border border-white/10">
        {isUr ? config.instructionsUr : config.instructionsEn}
      </p>
    </div>
  );
}

export function OwnerPaymentSubmissionForm({
  shop,
  user,
  evaluation,
  config,
  lang,
  onSubmitted,
  onCancel,
  onNotify,
  showDetailsBox = true,
}: {
  shop: ShopDocument;
  user: User;
  evaluation: ShopSubscriptionEvaluation;
  config: PlatformSubscriptionSettings;
  lang: Language;
  onSubmitted?: () => void;
  onCancel?: () => void;
  onNotify: (msg: string, type?: 'success' | 'error') => void;
  showDetailsBox?: boolean;
}) {
  const isUr = lang === 'ur';
  const advancePlans = buildAdvancePlanOptions(config);
  const [selectedMonths, setSelectedMonths] = useState<number>(1);
  const safeMonths = Math.max(1, Math.min(24, Math.round(selectedMonths || 1)));
  const unitPrice = config.subscriptionPricePkr || 500;
  const unitDays = config.subscriptionDurationDays || 30;
  const requiredAmount = safeMonths * unitPrice;
  const totalDurationDays = safeMonths * unitDays;
  const projectedExpiryPkt = formatPktExpiryDisplay(
    extendExpiryFromMs(evaluation?.expiresAtMs, Date.now(), totalDurationDays)
  );

  const [registeredPhone, setRegisteredPhone] = useState(
    () => shop.ownerPhone || shop.phone || user.phone || ''
  );
  const [transactionRef, setTransactionRef] = useState('');
  const [trackingId, setTrackingId] = useState('');
  const [amountPaid, setAmountPaid] = useState(String(requiredAmount));
  const [paymentDate, setPaymentDate] = useState(() => formatUtcToKarachi(getUtcIsoNow()).isoDate);
  const [paymentTime, setPaymentTime] = useState(() => formatUtcToKarachi(getUtcIsoNow()).timeStr.slice(0, 5));
  const [senderPhone, setSenderPhone] = useState('');
  const [receiptImageUrl, setReceiptImageUrl] = useState('');
  const [receiptFileName, setReceiptFileName] = useState('');
  const [notes, setNotes] = useState('');
  const [processingReceipt, setProcessingReceipt] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submittedConfirmation, setSubmittedConfirmation] = useState(false);

  useEffect(() => {
    setAmountPaid(String(requiredAmount));
  }, [requiredAmount]);

  const handleReceiptUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setProcessingReceipt(true);
    try {
      const res = await compressPaymentReceiptImage(file);
      setReceiptImageUrl(res.dataUrl);
      setReceiptFileName(res.fileName);
      onNotify(
        isUr ? 'ادائیگی کا اسکرین شاٹ کامیابی سے اپلوڈ ہو گیا ہے۔' : 'Payment screenshot attached successfully.',
        'success'
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to attach receipt image.', 'error');
    } finally {
      setProcessingReceipt(false);
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (user.role !== 'owner') {
      onNotify(
        isUr
          ? 'صرف دکان کا مالک سبسکرپشن کی ادائیگی جمع کروا سکتا ہے۔'
          : 'Only the Shop Owner can submit subscription payments.',
        'error'
      );
      return;
    }

    const parsedAmount = Math.round(Number(amountPaid));
    if (!Number.isFinite(parsedAmount) || parsedAmount !== requiredAmount) {
      onNotify(
        isUr
          ? `ادائیگی کی رقم (${safeMonths} ماہ کے لیے) بالکل Rs. ${requiredAmount} ہونی چاہیے۔`
          : `Payment amount for ${safeMonths} month(s) must be exactly Rs. ${requiredAmount}.`,
        'error'
      );
      return;
    }

    if (!receiptImageUrl.trim()) {
      onNotify(
        isUr
          ? 'جمع کرانے سے پہلے براہِ کرم ادائیگی کا اسکرین شاٹ اپلوڈ کریں۔'
          : 'Please upload your Payment Screenshot before submitting.',
        'error'
      );
      return;
    }

    setSubmitting(true);
    try {
      await submitOwnerSubscriptionPayment(shop, user, {
        paymentMethod: 'Easypaisa',
        transactionRef,
        trackingId,
        senderPhone,
        registeredPhone,
        paymentDate,
        paymentTime,
        months: safeMonths,
        amount: parsedAmount,
        durationDays: totalDurationDays,
        isAdvanceRenewal:
          safeMonths > 1 ||
          Boolean(evaluation && !evaluation.isExpired && evaluation.effectiveStatus === 'active'),
        receiptImageUrl,
        receiptFileName,
        notes,
      });
      setSubmittedConfirmation(true);
      onNotify(isUr ? PAYMENT_SUBMITTED_CONFIRM_UR : PAYMENT_SUBMITTED_CONFIRM_EN, 'success');
      setTransactionRef('');
      setTrackingId('');
      setSenderPhone('');
      setReceiptImageUrl('');
      setReceiptFileName('');
      setNotes('');
      onSubmitted?.();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to submit payment details.', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} dir={getLanguageDirection(lang)} className="space-y-4">
      {showDetailsBox && <EasyPaisaPaymentDetailsBox config={config} lang={lang} onNotify={onNotify} />}

      {submittedConfirmation && (
        <div className="rounded-xl bg-emerald-500/15 border border-emerald-400/45 p-4 text-emerald-100 space-y-1">
          <div className="flex items-center gap-2 text-sm font-extrabold text-emerald-300">
            <CheckCircle2 className="w-5 h-5 shrink-0" />
            <span>{PAYMENT_SUBMITTED_CONFIRM_EN}</span>
          </div>
          <p className="text-xs text-emerald-200" dir="rtl">
            {PAYMENT_SUBMITTED_CONFIRM_UR}
          </p>
        </div>
      )}

      {/* Owner, Shop & Receiver Identity Summary */}
      <div className="rounded-xl bg-white/5 border border-white/10 p-3.5 text-xs grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div>
          <span className="text-[11px] text-slate-400 block">
            {isUr ? 'مالک کا نام' : 'Owner Name'}
          </span>
          <strong className="text-white">{shop.ownerName || user.name}</strong>
        </div>
        <div>
          <span className="text-[11px] text-slate-400 block">
            {isUr ? 'دکان کا نام' : 'Shop Name & ID'}
          </span>
          <strong className="text-white">{shop.name}</strong>{' '}
          <span className="font-mono text-[#D4AF37]">({shop.shopCode || shop.inviteCode})</span>
        </div>
        <div>
          <label className="text-[11px] text-slate-400 block mb-0.5">
            {isUr ? 'رجسٹرڈ موبائل نمبر' : 'Registered Mobile Number'}
          </label>
          <input
            type="text"
            maxLength={30}
            value={registeredPhone}
            onChange={(e) => setRegisteredPhone(e.target.value)}
            placeholder="03XX-XXXXXXX"
            className="w-full h-8 px-2.5 rounded-lg bg-[#080A0F] border border-white/15 text-xs font-mono text-white focus:border-[#D4AF37] outline-none"
          />
        </div>
      </div>

      {/* Subscription & Advance Renewal Plan Selector (1m..6m, 12m + custom) */}
      <div className="rounded-xl bg-white/5 border border-white/10 p-3.5 text-xs space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-slate-200 font-bold">
            {isUr
              ? 'سبسکرپشن یا ایڈوانس پلان منتخب کریں:'
              : 'Select Renewal / Advance Subscription Plan:'}
          </span>
          <div className="flex items-center gap-1.5">
            <span className="text-[11px] text-slate-400">{isUr ? 'اپنی مرضی کے ماہ:' : 'Custom Months:'}</span>
            <input
              type="number"
              min={1}
              max={24}
              value={selectedMonths}
              onChange={(e) => setSelectedMonths(Math.max(1, Math.min(24, Number(e.target.value || 1))))}
              aria-label="Custom months"
              className="w-16 h-8 px-2 rounded-lg bg-[#080A0F] border border-white/20 text-center text-xs font-bold text-[#D4AF37] tabular-nums"
            />
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          {advancePlans.map((plan) => (
            <button
              key={plan.months}
              type="button"
              onClick={() => setSelectedMonths(plan.months)}
              className={`px-2.5 py-2 rounded-xl border text-start transition cursor-pointer ${
                safeMonths === plan.months
                  ? 'bg-[#D4AF37] border-[#D4AF37] text-[#080A0F] font-extrabold'
                  : 'bg-[#080A0F] border-white/15 text-slate-200 hover:border-[#D4AF37]/50'
              }`}
            >
              <div className="text-[11px] font-bold">
                {isUr ? plan.labelUr : plan.labelEn}
              </div>
              <div
                className={`text-xs font-extrabold tabular-nums mt-0.5 ${
                  safeMonths === plan.months ? 'text-[#080A0F]' : 'text-[#D4AF37]'
                }`}
              >
                Rs. {plan.amount.toLocaleString('en-PK')}
              </div>
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-white/10">
          <span className="text-slate-400">
            {t(lang, 'subExpiryDate')} (PKT): <strong className="text-white tabular-nums">{evaluation?.expiresAtPkt || '—'}</strong>
          </span>
          <span className="text-emerald-300 font-semibold tabular-nums">
            {isUr ? `منظوری کے بعد نئی تاریخ: ${projectedExpiryPkt}` : `After Approval: ${projectedExpiryPkt}`}
          </span>
        </div>
        <p className="text-[11px] text-emerald-300/95">
          {isUr
            ? `سپر ایڈمن ملک حسن ایوب کی منظوری کے بعد آپ کی مدت میں +${totalDurationDays} دن (${safeMonths} ماہ · Rs. ${requiredAmount}) شامل ہو جائیں گے۔`
            : `Upon Super Admin Malik Hassan Ayub approval, +${totalDurationDays} days (${safeMonths} month(s) · Rs. ${requiredAmount.toLocaleString('en-PK')}) will be added cleanly to your shop subscription.`}
        </p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div>
          <label className="block text-xs font-semibold text-slate-200 mb-1">
            {t(lang, 'subTransactionId')} *
          </label>
          <input
            type="text"
            required
            minLength={3}
            maxLength={100}
            value={transactionRef}
            onChange={(e) => setTransactionRef(e.target.value)}
            placeholder="e.g. TID-98431209"
            className="w-full min-h-[44px] px-3 py-2.5 rounded-xl bg-[#080A0F] border border-white/15 text-sm text-white focus:border-[#D4AF37] outline-none"
          />
        </div>

        <div>
          <label className="block text-xs font-semibold text-slate-200 mb-1">
            {t(lang, 'subTrackingId')} ({isUr ? 'اگر دستیاب ہو' : 'If Available'})
          </label>
          <input
            type="text"
            maxLength={100}
            value={trackingId}
            onChange={(e) => setTrackingId(e.target.value)}
            placeholder="e.g. TRK-452019 (Optional if not shown)"
            className="w-full min-h-[44px] px-3 py-2.5 rounded-xl bg-[#080A0F] border border-white/15 text-sm text-white focus:border-[#D4AF37] outline-none"
          />
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
        <div>
          <label className="block text-xs font-semibold text-slate-200 mb-1">
            {t(lang, 'subPaymentAmount')} (Rs. {requiredAmount}) *
          </label>
          <input
            type="number"
            required
            min={requiredAmount}
            max={requiredAmount}
            value={amountPaid}
            onChange={(e) => setAmountPaid(e.target.value)}
            className="w-full min-h-[44px] px-3 py-2.5 rounded-xl bg-[#080A0F] border border-white/15 text-sm font-bold text-[#D4AF37] tabular-nums focus:border-[#D4AF37] outline-none"
          />
        </div>

        <div>
          <label className="block text-xs font-semibold text-slate-200 mb-1">
            {t(lang, 'subSenderNumber')}
          </label>
          <input
            type="text"
            maxLength={32}
            value={senderPhone}
            onChange={(e) => setSenderPhone(e.target.value)}
            placeholder="03XX-XXXXXXX"
            className="w-full min-h-[44px] px-3 py-2.5 rounded-xl bg-[#080A0F] border border-white/15 text-sm text-white focus:border-[#D4AF37] outline-none"
          />
        </div>

        <div>
          <label className="block text-xs font-semibold text-slate-200 mb-1">
            {t(lang, 'subPaymentDate')} *
          </label>
          <input
            type="date"
            required
            value={paymentDate}
            onChange={(e) => setPaymentDate(e.target.value)}
            className="w-full min-h-[44px] px-3 py-2.5 rounded-xl bg-[#080A0F] border border-white/15 text-sm text-white focus:border-[#D4AF37] outline-none"
          />
        </div>

        <div>
          <label className="block text-xs font-semibold text-slate-200 mb-1">
            {isUr ? 'ادائیگی کا وقت' : 'Payment Time'} *
          </label>
          <input
            type="time"
            required
            value={paymentTime}
            onChange={(e) => setPaymentTime(e.target.value)}
            className="w-full min-h-[44px] px-3 py-2.5 rounded-xl bg-[#080A0F] border border-white/15 text-sm text-white focus:border-[#D4AF37] outline-none"
          />
        </div>
      </div>

      {/* Upload Payment Screenshot (Required with Preview) */}
      <div>
        <label className="block text-xs font-semibold text-slate-200 mb-1.5">
          {t(lang, 'subUploadReceipt')} *
        </label>
        <div className="rounded-xl border border-dashed border-[#D4AF37]/50 bg-[#080A0F]/85 p-3.5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <label className="min-h-[44px] px-4 py-2 rounded-xl bg-[#D4AF37] hover:bg-[#E5C158] text-[#080A0F] text-xs font-extrabold inline-flex items-center gap-2 cursor-pointer">
              <ImagePlus className="w-4 h-4" />
              <span>
                {processingReceipt
                  ? isUr
                    ? 'تصویر تیار ہو رہی ہے...'
                    : 'Preparing Screenshot...'
                  : receiptImageUrl
                  ? isUr
                    ? 'دوسرا اسکرین شاٹ منتخب کریں'
                    : 'Change Payment Screenshot'
                  : 'Upload Payment Screenshot'}
              </span>
              <input
                type="file"
                accept="image/*"
                onChange={(e) => void handleReceiptUpload(e)}
                className="hidden"
              />
            </label>

            {!receiptImageUrl && (
              <span className="text-[11px] text-amber-300 font-medium">
                {isUr
                  ? 'موبائل گیلری یا کیمرے سے ایزی پیسہ رسید کا اسکرین شاٹ اپلوڈ کریں (لازمی)'
                  : 'Required: Upload Easypaisa receipt screenshot from gallery or camera'}
              </span>
            )}
          </div>

          {receiptImageUrl && (
            <div className="flex items-center justify-between gap-3 rounded-xl bg-white/5 border border-white/10 p-2.5">
              <div className="flex items-center gap-3 min-w-0">
                <img
                  src={receiptImageUrl}
                  alt="Payment Screenshot Preview"
                  className="w-16 h-16 rounded-lg object-cover border border-[#D4AF37]/55 shrink-0"
                />
                <div className="text-xs min-w-0">
                  <div className="font-bold text-emerald-400">{t(lang, 'subReceiptUploaded')}</div>
                  <div className="text-slate-400 truncate max-w-[200px]">{receiptFileName || 'screenshot.webp'}</div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setReceiptImageUrl('');
                  setReceiptFileName('');
                }}
                className="p-2 rounded-lg bg-rose-500/20 text-rose-300 hover:bg-rose-500/35 cursor-pointer shrink-0"
                aria-label="Remove screenshot"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            </div>
          )}
        </div>
      </div>

      <div>
        <label className="block text-xs font-semibold text-slate-200 mb-1">
          {isUr ? 'مزید ریمارکس / نوٹ (اختیاری)' : 'Optional Remarks / Notes'}
        </label>
        <input
          type="text"
          maxLength={250}
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          placeholder={isUr ? 'اکاؤنٹ ہولڈر کا نام یا کوئی اضافی تفصیل...' : 'Sender account name or extra details...'}
          className="w-full min-h-[42px] px-3 py-2 rounded-xl bg-[#080A0F] border border-white/15 text-sm text-white focus:border-[#D4AF37] outline-none"
        />
      </div>

      <div className="flex items-center justify-end gap-3 pt-2">
        {onCancel && (
          <button
            type="button"
            onClick={onCancel}
            className="min-h-[44px] px-4 py-2 rounded-xl text-xs font-semibold text-slate-300 bg-white/5 hover:bg-white/10 transition cursor-pointer"
          >
            {t(lang, 'cancel')}
          </button>
        )}
        <button
          type="submit"
          disabled={submitting || processingReceipt}
          className="min-h-[46px] px-6 py-2.5 rounded-xl text-xs font-extrabold bg-[#D4AF37] text-[#080A0F] hover:bg-[#E5C158] transition disabled:opacity-60 cursor-pointer shadow-md"
        >
          {submitting
            ? isUr
              ? 'جمع ہو رہا ہے...'
              : 'Submitting Payment...'
            : `Submit Payment (Rs. ${requiredAmount.toLocaleString('en-PK')})`}
        </button>
      </div>
    </form>
  );
}

interface SubscriptionRenewModalProps {
  isOpen: boolean;
  onClose: () => void;
  shop: ShopDocument;
  user: User;
  evaluation: ShopSubscriptionEvaluation;
  lang?: Language;
  config?: PlatformSubscriptionSettings;
  onSubmitted?: () => void;
  onNotify: (msg: string, type?: 'success' | 'error') => void;
}

export function SubscriptionRenewModal({
  isOpen,
  onClose,
  shop,
  user,
  evaluation,
  lang = 'en',
  config = DEFAULT_PLATFORM_SUBSCRIPTION_SETTINGS,
  onSubmitted,
  onNotify,
}: SubscriptionRenewModalProps) {
  if (!isOpen) return null;
  const isUr = lang === 'ur';

  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
      <div
        dir={getLanguageDirection(lang)}
        className="w-full max-w-xl my-auto rounded-2xl bg-[#0B0F17] border border-[#D4AF37]/45 text-white shadow-2xl overflow-hidden"
      >
        <div className="px-5 py-4 border-b border-white/10 flex items-center justify-between bg-[#080A0F]">
          <div className="flex items-center gap-2.5">
            <CreditCard className="w-5 h-5 text-[#D4AF37]" />
            <div>
              <h3 className="text-base font-bold text-white">
                {isUr ? 'دکان کی سبسکرپشن تجدید کریں' : 'Renew Shop Subscription'}
              </h3>
              <p className="text-xs text-[#D4AF37]">
                {shop.name} · Rs. {config.subscriptionPricePkr} / {config.subscriptionDurationDays}{' '}
                {isUr ? 'دن' : 'Days'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 transition cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 max-h-[82vh] overflow-y-auto">
          {user.role !== 'owner' ? (
            <div className="rounded-xl p-4 bg-amber-500/10 border border-amber-500/30 text-amber-200 text-sm">
              {isUr
                ? 'ملازمین الگ ادائیگی نہیں کرتے۔ صرف دکان کا مالک سبسکرپشن کی ادائیگی جمع کروا سکتا ہے۔'
                : 'Employees do not pay separately. Only the Shop Owner can submit a shop subscription payment.'}
            </div>
          ) : (
            <OwnerPaymentSubmissionForm
              shop={shop}
              user={user}
              evaluation={evaluation}
              config={config}
              lang={lang}
              onSubmitted={() => {
                onSubmitted?.();
                onClose();
              }}
              onCancel={onClose}
              onNotify={onNotify}
            />
          )}
        </div>
      </div>
    </div>
  );
}

interface SubscriptionReminderBannerProps {
  shop: ShopDocument;
  user: User;
  evaluation: ShopSubscriptionEvaluation;
  notifications: SubscriptionNotification[];
  lang?: Language;
  config?: PlatformSubscriptionSettings;
  onOpenRenewModal: () => void;
  onOpenSubscriptionPage: () => void;
  onMarkRead?: (notifId: string) => void;
}

export function SubscriptionReminderBanner({
  shop,
  user,
  evaluation,
  notifications,
  lang = 'en',
  config = DEFAULT_PLATFORM_SUBSCRIPTION_SETTINGS,
  onOpenRenewModal,
  onOpenSubscriptionPage,
}: SubscriptionReminderBannerProps) {
  if (user.role !== 'owner' || evaluation.isLocked) {
    return null;
  }

  const waInfo = buildOwnerWhatsAppReminderLink(
    shop,
    config.subscriptionPricePkr,
    evaluation.statusMeta.labelEn
  );
  const needsWhatsAppSetup = !shop.ownerWhatsApp || !shop.ownerWhatsAppVerified;

  const isUr = lang === 'ur';
  const latestUnread = notifications.find((n) => !n.read);

  // Payment Pending pre-expiry status bar
  if (evaluation.effectiveStatus === 'payment_pending') {
    return (
      <div
        dir={getLanguageDirection(lang)}
        className="mx-4 mt-3 rounded-xl border border-amber-400/50 bg-amber-50 px-4 py-3 flex flex-wrap items-center justify-between gap-3"
      >
        <div className="flex items-center gap-3">
          <Clock className="w-5 h-5 text-amber-700 shrink-0" />
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <SubscriptionStatusBadge status="payment_pending" lang={lang} />
              <span className="text-xs font-semibold text-amber-900 tabular-nums">
                {t(lang, 'subExpiryDate')}: {evaluation.expiresAtPkt}
              </span>
            </div>
            <p className="text-sm font-bold text-amber-950 mt-1">
              {isUr ? PAYMENT_SUBMITTED_CONFIRM_UR : PAYMENT_SUBMITTED_CONFIRM_EN}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onOpenSubscriptionPage}
          className="min-h-[40px] px-3.5 py-1.5 rounded-lg text-xs font-bold bg-amber-900 text-white hover:bg-amber-800 transition cursor-pointer"
        >
          {isUr ? 'تفصیلات دیکھیں' : 'View Status'}
        </button>
      </div>
    );
  }

  // Payment Rejected pre-expiry alert
  if (evaluation.effectiveStatus === 'payment_rejected') {
    return (
      <div
        dir={getLanguageDirection(lang)}
        className="mx-4 mt-3 rounded-xl border border-rose-300 bg-rose-50 px-4 py-3 flex flex-wrap items-center justify-between gap-3"
      >
        <div className="flex items-center gap-3">
          <XCircle className="w-5 h-5 text-rose-700 shrink-0" />
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <SubscriptionStatusBadge status="payment_rejected" lang={lang} />
              <span className="text-xs font-semibold text-rose-900 tabular-nums">
                {t(lang, 'subExpiryDate')}: {evaluation.expiresAtPkt}
              </span>
            </div>
            <p className="text-sm font-semibold text-rose-950 mt-0.5">
              {isUr ? evaluation.statusMeta.descriptionUr : evaluation.statusMeta.descriptionEn}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onOpenRenewModal}
          className="min-h-[40px] px-4 py-1.5 rounded-lg text-xs font-bold bg-rose-700 text-white hover:bg-rose-800 transition cursor-pointer"
        >
          {t(lang, 'subRenewNow')}
        </button>
      </div>
    );
  }

  // Overdue Warning (when autoSuspendEnabled is OFF or grace window active without locking data)
  if (evaluation.isOverdue && !evaluation.isExpired) {
    return (
      <div
        dir={getLanguageDirection(lang)}
        className="mx-4 mt-3 rounded-xl border border-indigo-300 bg-indigo-50 px-4 py-3 flex flex-wrap items-center justify-between gap-3"
      >
        <div className="flex items-center gap-3">
          <Clock className="w-5 h-5 text-indigo-700 shrink-0" />
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <span className="px-2.5 py-0.5 rounded-lg bg-indigo-700 text-white text-xs font-extrabold">
                {isUr ? 'اضافی مہلت فعال ہے' : `Extra Payment Time Active (+${evaluation.extraTimeRemainingDays}d left)`}
              </span>
              <span className="text-xs font-semibold text-indigo-950 tabular-nums">
                Extended Deadline (PKT): {evaluation.expiresAtPkt}
              </span>
            </div>
            <p className="text-xs text-indigo-900 mt-0.5">
              {isUr
                ? 'آپ کی دکان کو ادائیگی کے لیے اضافی دن دیے گئے ہیں۔ تمام ریکارڈ محفوظ ہیں اور ایپ فعال ہے۔'
                : 'Extra payment grace days are active. Please submit your EasyPaisa renewal before the extended deadline.'}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onOpenRenewModal}
          className="min-h-[40px] px-4 py-1.5 rounded-lg text-xs font-bold bg-indigo-700 text-white hover:bg-indigo-800 transition cursor-pointer"
        >
          {t(lang, 'subRenewNow')}
        </button>
      </div>
    );
  }

  if (evaluation.isOverdue && evaluation.isExpired && !evaluation.isLocked) {
    return (
      <div
        dir={getLanguageDirection(lang)}
        className="mx-4 mt-3 rounded-xl border border-rose-300 bg-rose-50 px-4 py-3 flex flex-wrap items-center justify-between gap-3"
      >
        <div className="flex items-center gap-3">
          <AlertTriangle className="w-5 h-5 text-rose-700 shrink-0" />
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <SubscriptionStatusBadge status={evaluation.effectiveStatus} lang={lang} />
              <span className="text-xs font-bold text-rose-900 tabular-nums">
                OVERDUE · Deadline (PKT): {evaluation.expiresAtPkt}
              </span>
            </div>
            <p className="text-xs font-semibold text-rose-950 mt-0.5">
              {isUr
                ? `آپ کی ماہانہ ادائیگی واجب الادا ہے۔ براہِ کرم تجدید کریں یا اضافی وقت کی درخواست کریں۔ سپورٹ: ${EASYPAISA_ACCOUNT_NUMBER}`
                : `Your monthly subscription is overdue. All shop data remains safe—please renew now or request extra payment time (Support: ${EASYPAISA_ACCOUNT_NUMBER}).`}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onOpenSubscriptionPage}
            className="min-h-[40px] px-3 py-1.5 rounded-lg text-xs font-bold border border-rose-300 bg-white text-rose-900 hover:bg-rose-100 transition cursor-pointer"
          >
            {isUr ? 'اضافی وقت کی درخواست' : 'Request Extra Time'}
          </button>
          <button
            type="button"
            onClick={onOpenRenewModal}
            className="min-h-[40px] px-4 py-1.5 rounded-lg text-xs font-bold bg-rose-700 text-white hover:bg-rose-800 transition cursor-pointer"
          >
            {t(lang, 'subRenewNow')}
          </button>
        </div>
      </div>
    );
  }

  if (!evaluation.isReminderWindow && !latestUnread) {
    return null;
  }

  const milestone = evaluation.activeReminderMilestone || '5_days';
  const reminderPair = formatBilingualPair(
    latestUnread?.messageEn || getReminderMessageCopy(milestone, 'en', config.subscriptionPricePkr),
    latestUnread?.messageUr || getReminderMessageCopy(milestone, 'ur', config.subscriptionPricePkr),
    'payment_pending'
  );

  const isUrgent = evaluation.remainingDays <= 1;

  return (
    <div
      dir={getLanguageDirection(lang)}
      className={`mx-4 mt-3 rounded-xl border px-4 py-3 flex flex-wrap items-center justify-between gap-3 ${
        isUrgent
          ? 'border-rose-300 bg-rose-50 text-rose-950'
          : 'border-[#D4AF37]/55 bg-[#FFFBEB] text-slate-900'
      }`}
    >
      <div className="flex items-start sm:items-center gap-3">
        <AlertTriangle className={`w-5 h-5 shrink-0 mt-0.5 sm:mt-0 ${isUrgent ? 'text-rose-600' : 'text-[#B5891B]'}`} />
        <div>
          <div className="flex items-center gap-2 flex-wrap">
            <SubscriptionStatusBadge status={evaluation.effectiveStatus} lang={lang} />
            <span className="text-xs font-bold tabular-nums">
              {evaluation.remainingDays === 0
                ? isUr
                  ? `آج مدت ختم (${evaluation.remainingHours} گھنٹے باقی)`
                  : `Expires Today (${evaluation.remainingHours}h left)`
                : isUr
                ? `${evaluation.remainingDays} دن باقی`
                : `${evaluation.remainingDays} Day(s) Remaining`}{' '}
              · {t(lang, 'subExpiryDate')}: {evaluation.expiresAtPkt}
            </span>
          </div>
          <p className="text-sm font-bold mt-1" dir="ltr">{reminderPair.en}</p>
          <p className="text-xs font-semibold text-slate-700 mt-0.5" dir="rtl">
            {reminderPair.ur}
          </p>
          <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[11px] text-slate-700">
            <span className="inline-flex items-center gap-1 font-medium">
              <MessageCircle className="w-3.5 h-3.5 text-emerald-700" />
              <span>
                Owner WhatsApp:{' '}
                <strong className="font-mono">
                  {waInfo.countryFlag} {waInfo.displayNumber}
                </strong>
              </span>
            </span>
            {needsWhatsAppSetup && (
              <button
                type="button"
                onClick={onOpenSubscriptionPage}
                className="px-2 py-0.5 rounded bg-amber-200 text-amber-950 font-bold hover:bg-amber-300 cursor-pointer"
              >
                Verify WhatsApp Number
              </button>
            )}
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {waInfo.hasWhatsApp && (
          <a
            href={waInfo.url}
            target="_blank"
            rel="noopener noreferrer"
            className="min-h-[40px] px-3 py-1.5 rounded-lg text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white inline-flex items-center gap-1.5 transition"
          >
            <MessageCircle className="w-3.5 h-3.5" />
            <span>{isUr ? 'واٹس ایپ یاددہانی' : 'WhatsApp Reminder'}</span>
          </a>
        )}
        <button
          type="button"
          onClick={onOpenSubscriptionPage}
          className="min-h-[40px] px-3 py-1.5 rounded-lg text-xs font-semibold border border-slate-300 bg-white text-slate-800 hover:bg-slate-50 transition cursor-pointer"
        >
          {isUr ? 'اطلاعات' : 'Alerts'}
        </button>
        <button
          type="button"
          onClick={onOpenRenewModal}
          className="min-h-[40px] px-4 py-1.5 rounded-lg text-xs font-bold bg-[#080A0F] text-[#D4AF37] border border-[#D4AF37]/50 hover:bg-[#131926] transition cursor-pointer"
        >
          {t(lang, 'subRenewNow')} (Rs. {config.subscriptionPricePkr})
        </button>
      </div>
    </div>
  );
}

interface SubscriptionManagementViewProps {
  shop: ShopDocument;
  user: User;
  evaluation: ShopSubscriptionEvaluation;
  notifications: SubscriptionNotification[];
  lang?: Language;
  config?: PlatformSubscriptionSettings;
  onShopUpdated?: (shop: ShopDocument) => void;
  onMarkRead: (notifId: string) => void;
  onNotify: (msg: string, type?: 'success' | 'error') => void;
}

export function SubscriptionManagementView({
  shop,
  user,
  evaluation,
  notifications,
  lang = 'en',
  config = DEFAULT_PLATFORM_SUBSCRIPTION_SETTINGS,
  onShopUpdated,
  onMarkRead,
  onNotify,
}: SubscriptionManagementViewProps) {
  const isUr = lang === 'ur';
  const [payments, setPayments] = useState<SubscriptionPayment[]>([]);
  const [history, setHistory] = useState<SubscriptionHistoryEvent[]>([]);
  const [extraRequests, setExtraRequests] = useState<ExtraTimeRequest[]>([]);
  const [extraReqDays, setExtraReqDays] = useState('10');
  const [extraReqReason, setExtraReqReason] = useState('');
  const [submittingExtraReq, setSubmittingExtraReq] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [showRenewModal, setShowRenewModal] = useState(false);
  const [receiptPreview, setReceiptPreview] = useState<SubscriptionPayment | null>(null);
  const [pushPermission, setPushPermission] = useState<NotificationPermission | 'unsupported'>(() =>
    typeof window !== 'undefined' && 'Notification' in window ? Notification.permission : 'unsupported'
  );
  const initialQuickCountry =
    getCountryByIso(shop.ownerCountryIso || shop.ownerWhatsAppCountryCode || DEFAULT_COUNTRY.iso2) ||
    DEFAULT_COUNTRY;
  const [quickCountryIso, setQuickCountryIso] = useState(initialQuickCountry.iso2);
  const [quickCountryCode, setQuickCountryCode] = useState(
    shop.ownerWhatsAppCountryCode || initialQuickCountry.callingCode
  );
  const [quickWhatsApp, setQuickWhatsApp] = useState(shop.ownerWhatsApp || shop.ownerPhone || shop.phone || '');
  const [quickAltPhone, setQuickAltPhone] = useState(shop.ownerAlternativePhone || '');
  const [savingQuickWa, setSavingQuickWa] = useState(false);

  const isOwner = user.role === 'owner';
  const safeNotifications = Array.isArray(notifications) ? notifications : [];
  const ownerWaInfo = buildOwnerWhatsAppReminderLink(
    shop,
    config.subscriptionPricePkr,
    evaluation.statusMeta.labelEn
  );
  const needsWhatsAppVerify = isOwner && (!shop.ownerWhatsApp || !shop.ownerWhatsAppVerified);

  const handleQuickVerifyWhatsApp = async (e: FormEvent) => {
    e.preventDefault();
    if (!isOwner) return;
    setSavingQuickWa(true);
    try {
      const updated = await updateOwnerWhatsAppContactInShop(shop.shopId, user, {
        ownerPhone: shop.ownerPhone || shop.phone || quickWhatsApp,
        whatsappNumber: quickWhatsApp,
        countryCode: quickCountryCode,
        countryIso: quickCountryIso,
        alternativePhone: quickAltPhone,
        verifyWhatsApp: true,
      });
      onShopUpdated?.(updated);
      onNotify(
        isUr
          ? 'مالک کا واٹس ایپ نمبر کامیابی سے تصدیق و محفوظ ہو گیا۔'
          : 'Original Shop Owner WhatsApp number verified and saved.'
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to verify WhatsApp number', 'error');
    } finally {
      setSavingQuickWa(false);
    }
  };

  const loadRecords = useCallback(async () => {
    if (!isOwner || !shop?.shopId) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setLoadError(null);
    try {
      const [payList, histList, reqList] = await Promise.all([
        fetchShopSubscriptionPayments(shop.shopId, user.id),
        fetchShopSubscriptionHistory(shop.shopId, user.id),
        fetchExtraTimeRequests(user, shop.shopId).catch(() => [] as ExtraTimeRequest[]),
      ]);
      setPayments(Array.isArray(payList) ? payList : []);
      setHistory(Array.isArray(histList) ? histList : []);
      setExtraRequests(Array.isArray(reqList) ? reqList : []);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to load subscription history.';
      setLoadError(msg);
      onNotify(msg, 'error');
    } finally {
      setLoading(false);
    }
  }, [isOwner, onNotify, shop?.shopId, user]);

  useEffect(() => {
    void loadRecords();
  }, [loadRecords]);

  const handleSubmitExtraTimeReq = async (e: FormEvent) => {
    e.preventDefault();
    if (!isOwner) return;
    setSubmittingExtraReq(true);
    try {
      await submitExtraTimeRequest(shop, user, {
        requestedDays: Math.max(1, Math.min(30, Math.round(Number(extraReqDays || 10)))),
        reason: extraReqReason,
      });
      onNotify(
        isUr
          ? 'اضافی ادائیگی کے وقت کی درخواست جمع ہو گئی ہے۔'
          : 'Extra Payment Time request submitted for Primary Super Admin review.',
        'success'
      );
      setExtraReqReason('');
      await loadRecords();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to submit extra time request.', 'error');
    } finally {
      setSubmittingExtraReq(false);
    }
  };

  const handleEnablePush = async () => {
    const res = await registerWebPushTokenIfConfigured(user);
    if (typeof window !== 'undefined' && 'Notification' in window) {
      setPushPermission(Notification.permission);
    }
    onNotify(res.message, res.status === 'registered' ? 'success' : 'error');
  };

  if (!isOwner) {
    return (
      <div dir={getLanguageDirection(lang)} className="space-y-6">
        <div className="rounded-2xl bg-[#080A0F] border border-[#D4AF37]/45 p-6 text-white shadow-lg space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center gap-2.5">
                <ShieldCheck className="w-6 h-6 text-[#D4AF37]" />
                <h2 className="text-xl font-bold tracking-tight">
                  {isUr ? 'ملازم کے لیے 100% مفت رسائی' : 'Employee Shop Access — 100% FREE'}
                </h2>
                <span className="px-2.5 py-0.5 rounded-lg bg-emerald-500/20 border border-emerald-400/40 text-emerald-200 text-xs font-extrabold">
                  {isUr ? 'ملازمین کے لیے کوئی فیس نہیں' : 'NO SUBSCRIPTION FEE FOR EMPLOYEES'}
                </span>
              </div>
              <p className="text-sm text-slate-300">
                {isUr
                  ? 'ملازمین کبھی کوئی ادائیگی نہیں کرتے۔ آپ کا اکاؤنٹ آپ کے دکان کے مالک کی فعال سبسکرپشن سے جڑا ہوا ہے۔'
                  : 'Employees never pay any subscription fee or submit payment receipts. Your access automatically stays active under your Shop Owner.'}
              </p>
            </div>
            <SubscriptionStatusBadge status={evaluation.effectiveStatus} lang={lang} showBoth />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-4 border-t border-white/10 text-xs">
            <div className="rounded-xl bg-white/5 border border-white/10 p-3.5">
              <div className="text-[11px] uppercase tracking-wider text-slate-400">
                {isUr ? 'ملازم کوڈ' : 'Employee Code'}
              </div>
              <div className="text-sm font-mono font-extrabold text-[#F6E27A] mt-1">
                {user.employeeCode || 'Assigned'}
              </div>
            </div>
            <div className="rounded-xl bg-white/5 border border-white/10 p-3.5">
              <div className="text-[11px] uppercase tracking-wider text-slate-400">
                {isUr ? 'دکان اور آئی ڈی' : 'Connected Shop & ID'}
              </div>
              <div className="text-sm font-bold text-white mt-1 truncate">{shop.name}</div>
              <div className="text-[11px] font-mono text-slate-300">{shop.shopCode || user.shopCode}</div>
            </div>
            <div className="rounded-xl bg-white/5 border border-white/10 p-3.5">
              <div className="text-[11px] uppercase tracking-wider text-slate-400">
                {isUr ? 'دکان کے مالک' : 'Shop Owner & Owner ID'}
              </div>
              <div className="text-sm font-bold text-white mt-1 truncate">{shop.ownerName}</div>
              <div className="text-[11px] font-mono text-slate-300">{shop.ownerId || user.ownerId || '—'}</div>
            </div>
            <div className="rounded-xl bg-white/5 border border-white/10 p-3.5">
              <div className="text-[11px] uppercase tracking-wider text-slate-400">
                {t(lang, 'subExpiryDate')} (PKT)
              </div>
              <div className="text-sm font-bold text-emerald-300 mt-1 tabular-nums">{evaluation.expiresAtPkt}</div>
              <div className="text-[11px] text-slate-300 mt-0.5 tabular-nums">
                {evaluation.isExpired
                  ? t(lang, 'expired')
                  : isUr
                    ? `${evaluation.remainingDays} دن باقی`
                    : `${evaluation.remainingDays} Day(s) remaining`}
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div dir={getLanguageDirection(lang)} className="space-y-6">
      {/* Header Overview Card */}
      <div className="rounded-2xl bg-[#080A0F] border border-[#D4AF37]/35 p-5 sm:p-6 text-white shadow-lg">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-2">
            <div className="flex items-center gap-2.5 flex-wrap">
              <ShieldCheck className="w-6 h-6 text-[#D4AF37]" />
              <h2 className="text-xl font-bold tracking-tight">
                {isUr ? 'دکان کی سبسکرپشن اور ادائیگی' : 'Shop Subscription & EasyPaisa Billing'}
              </h2>
              <SubscriptionStatusBadge status={evaluation.effectiveStatus} lang={lang} showBoth />
            </div>
            <p className="text-sm text-slate-300">
              {isUr ? 'دکان' : 'Shop'}: <strong className="text-white">{shop.name}</strong> ({shop.inviteCode || shop.shopCode}) ·{' '}
              <strong className="text-[#D4AF37]">
                Rs. {config.subscriptionPricePkr} / {config.subscriptionDurationDays} {isUr ? 'دن' : 'Days'}
              </strong>{' '}
              ({config.freeTrialDays} {isUr ? 'دن مفت آزمائشی مدت' : 'Days Free Trial for new shops'})
            </p>
            <p className="text-sm text-[#E5C158] font-medium">
              {isUr ? evaluation.statusMeta.descriptionUr : evaluation.statusMeta.descriptionEn}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {isOwner && pushPermission === 'default' && (
              <button
                type="button"
                onClick={handleEnablePush}
                className="min-h-[44px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold bg-white/10 text-white hover:bg-white/15 border border-white/15 transition cursor-pointer"
              >
                <Bell className="w-4 h-4 text-[#D4AF37]" />
                <span>{isUr ? 'الارم آن کریں' : 'Enable Alerts'}</span>
              </button>
            )}
            {isOwner && (
              <button
                type="button"
                onClick={() => setShowRenewModal(true)}
                className="min-h-[44px] inline-flex items-center gap-2 px-5 py-2.5 rounded-xl text-xs font-bold bg-[#D4AF37] text-[#080A0F] hover:bg-[#E5C158] transition cursor-pointer"
              >
                <CreditCard className="w-4 h-4" />
                <span>
                  {t(lang, 'subSendPayment')} / {t(lang, 'subRenewNow')} (Rs. {config.subscriptionPricePkr}+)
                </span>
              </button>
            )}
          </div>
        </div>

        {/* Metrics Row */}
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-3 mt-5 pt-5 border-t border-white/10">
          <div className="rounded-xl bg-white/5 border border-white/10 p-3.5">
            <div className="text-[11px] uppercase tracking-wider text-slate-400">
              {t(lang, 'subStartDate')} (PKT)
            </div>
            <div className="text-sm font-bold text-slate-100 mt-1 tabular-nums">
              {resolveShopStartDisplay(shop)}
            </div>
          </div>
          <div className="rounded-xl bg-white/5 border border-white/10 p-3.5">
            <div className="text-[11px] uppercase tracking-wider text-slate-400">
              {t(lang, 'subExpiryDate')} (PKT)
            </div>
            <div className="text-sm font-bold text-white mt-1 tabular-nums">{evaluation.expiresAtPkt}</div>
          </div>
          <div className="rounded-xl bg-white/5 border border-white/10 p-3.5">
            <div className="text-[11px] uppercase tracking-wider text-slate-400">{t(lang, 'subRemainingDays')}</div>
            <div className="text-sm font-bold text-[#D4AF37] mt-1 tabular-nums">
              {evaluation.isExpired
                ? t(lang, 'expired')
                : isUr
                ? `${evaluation.remainingDays} دن (${evaluation.remainingHours} گھنٹے)`
                : `${evaluation.remainingDays} Day(s) (${evaluation.remainingHours}h)`}
            </div>
          </div>
          <div className="rounded-xl bg-white/5 border border-white/10 p-3.5">
            <div className="text-[11px] uppercase tracking-wider text-slate-400">{t(lang, 'subChargePerMonth')}</div>
            <div className="text-sm font-bold text-emerald-400 mt-1 tabular-nums">
              Rs. {config.subscriptionPricePkr} / {config.subscriptionDurationDays} {isUr ? 'دن' : 'Days'}
            </div>
          </div>
          <div className="rounded-xl bg-white/5 border border-white/10 p-3.5 col-span-2 lg:col-span-1">
            <div className="text-[11px] uppercase tracking-wider text-slate-400">
              {isUr ? 'ملازمین کی رسائی' : 'Employee Access'}
            </div>
            <div className="text-sm font-bold text-slate-100 mt-1">
              {isUr ? 'دکان پلان میں مفت شامل' : 'Free Under Shop Plan'}
            </div>
          </div>
        </div>
      </div>

      {/* Original Shop Owner WhatsApp Contact & Payment Reminder Card */}
      <div className="rounded-2xl bg-white border border-emerald-200 p-5 shadow-xs space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <MessageCircle className="w-5 h-5 text-emerald-700" />
              <h3 className="text-base font-bold text-slate-900">
                {isUr
                  ? 'اصل دکان مالک کا واٹس ایپ رابطہ اور ادائیگی یاددہانی'
                  : 'Original Shop Owner WhatsApp Contact & Payment Reminder'}
              </h3>
              {shop.ownerWhatsAppVerified && shop.ownerWhatsApp ? (
                <span className="px-2 py-0.5 rounded bg-emerald-100 text-emerald-800 text-[11px] font-bold">
                  Verified WhatsApp
                </span>
              ) : (
                <span className="px-2 py-0.5 rounded bg-amber-100 text-amber-800 text-[11px] font-bold">
                  Verification Needed
                </span>
              )}
            </div>
            <div className="text-xs text-slate-600 flex flex-wrap gap-x-4 gap-y-1">
              <span>Original Owner: <strong className="text-slate-900">{shop.ownerName}</strong></span>
              <span>
                <Phone className="w-3 h-3 inline me-1 text-slate-500" />
                Mobile: <strong className="font-mono text-slate-900">{shop.ownerPhone || shop.phone || '—'}</strong>
              </span>
              <span>
                WhatsApp:{' '}
                <strong className="font-mono text-emerald-800">
                  {ownerWaInfo.countryFlag} {ownerWaInfo.displayNumber}
                </strong>{' '}
                <span className="text-[11px] text-slate-500">({ownerWaInfo.countryName})</span>
              </span>
              {shop.ownerAlternativePhone && (
                <span>
                  Alt: <strong className="font-mono text-slate-800">{shop.ownerAlternativePhone}</strong>
                </span>
              )}
            </div>
          </div>

          {ownerWaInfo.hasWhatsApp && (
            <a
              href={ownerWaInfo.url}
              target="_blank"
              rel="noopener noreferrer"
              className="min-h-[42px] px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center gap-2 shadow-xs"
            >
              <MessageCircle className="w-4 h-4" />
              <span>{isUr ? 'واٹس ایپ ادائیگی یاددہانی کھولیں' : 'Open WhatsApp Payment Reminder'}</span>
            </a>
          )}
        </div>

        {needsWhatsAppVerify && (
          <form onSubmit={handleQuickVerifyWhatsApp} className="rounded-xl bg-amber-50 border border-amber-200 p-4 space-y-3 text-xs">
            <div className="font-bold text-amber-950">
              {isUr
                ? 'دکان کے اصل مالک کا واٹس ایپ نمبر تصدیق و محفوظ کریں (لازمی)'
                : 'Verify & Save Original Shop Owner WhatsApp Number (Mandatory)'}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 items-start">
              <CountrySelector
                compact
                selectedIso={quickCountryIso}
                onSelectCountry={(c) => {
                  setQuickCountryIso(c.iso2);
                  setQuickCountryCode(c.callingCode);
                }}
                lang={lang}
                showSuggestedLanguages={false}
              />
              <input
                type="tel"
                required
                value={quickWhatsApp}
                onChange={(e) => setQuickWhatsApp(e.target.value)}
                placeholder="WhatsApp digits (e.g. 3001234567)"
                className="h-9 px-3 rounded-lg border border-amber-300 bg-white font-mono"
              />
              <input
                type="tel"
                value={quickAltPhone}
                onChange={(e) => setQuickAltPhone(e.target.value)}
                placeholder="Alternative Contact (Optional)"
                className="h-9 px-3 rounded-lg border border-amber-300 bg-white font-mono"
              />
            </div>
            <button
              type="submit"
              disabled={savingQuickWa}
              className="h-9 px-4 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white font-bold cursor-pointer disabled:opacity-60"
            >
              {savingQuickWa ? 'Verifying...' : 'Verify & Save Owner WhatsApp'}
            </button>
          </form>
        )}
      </div>

      {/* Direct Renew Payment Form Card — Visible Immediately to Every Shopkeeper on RENEW Page */}
      <div className="rounded-2xl bg-[#0B0F17] border border-[#D4AF37]/45 p-5 sm:p-6 text-white shadow-lg space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-3">
          <div className="flex items-center gap-2.5">
            <CreditCard className="w-5 h-5 text-[#D4AF37]" />
            <div>
              <h3 className="text-base font-bold text-white">
                {isUr ? 'سبسکرپشن ادائیگی فارم (صرف ایزی پیسہ)' : 'Subscription Renew Payment Form (Easypaisa ONLY)'}
              </h3>
              <p className="text-xs text-slate-300">
                {isUr
                  ? 'نیچے دیے گئے اکاؤنٹ پر رقم بھیج کر ٹرانزیکشن آئی ڈی، ٹریکنگ آئی ڈی اور اسکرین شاٹ جمع کروائیں۔ آپ 1 ماہ یا ایڈوانس مہینوں کی ادائیگی بھی کر سکتے ہیں۔'
                  : 'Send payment to the Easypaisa account below and submit your Transaction ID, Tracking ID, and Screenshot. You can pay for 1 month or multiple months in advance.'}
              </p>
            </div>
          </div>
          <SubscriptionStatusBadge status={evaluation.effectiveStatus} lang={lang} />
        </div>

        <OwnerPaymentSubmissionForm
          shop={shop}
          user={user}
          evaluation={evaluation}
          config={config}
          lang={lang}
          onSubmitted={() => void loadRecords()}
          onNotify={onNotify}
        />
      </div>

      {/* Owner Extra Payment Time Request Card (Primary Super Admin Approval Only) */}
      {isOwner && (
        <div className="rounded-2xl bg-white border border-indigo-200 p-5 shadow-xs space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
            <div>
              <h3 className="text-base font-bold text-slate-900">
                {isUr ? 'ادائیگی کے لیے اضافی وقت کی درخواست' : 'Request Extra Payment Time'}
              </h3>
              <p className="text-xs text-slate-600">
                {isUr
                  ? `اگر ادائیگی میں تاخیر ہو تو اضافی دن کی درخواست جمع کروائیں۔ سپورٹ: ${EASYPAISA_ACCOUNT_NUMBER}`
                  : `Need more time to settle your monthly fee? Request up to 30 extra grace days (Support WhatsApp/Mobile: ${EASYPAISA_ACCOUNT_NUMBER}).`}
              </p>
            </div>
            {evaluation.isExtraTimeActive && (
              <span className="px-3 py-1 rounded-lg bg-indigo-100 border border-indigo-300 text-indigo-900 text-xs font-extrabold">
                Extra Time Active: +{evaluation.extraTimeRemainingDays}d left
              </span>
            )}
          </div>

          <form onSubmit={handleSubmitExtraTimeReq} className="grid grid-cols-1 sm:grid-cols-4 gap-3 items-end text-xs">
            <div>
              <label className="block font-semibold text-slate-700 mb-1">
                {isUr ? 'مطلوبہ اضافی دن (1–30)' : 'Requested Extra Days (1–30)'} *
              </label>
              <input
                type="number"
                required
                min={1}
                max={30}
                value={extraReqDays}
                onChange={(e) => setExtraReqDays(e.target.value)}
                className="w-full h-10 px-3 rounded-lg border border-slate-300 font-bold tabular-nums"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block font-semibold text-slate-700 mb-1">
                {isUr ? 'وجہ / تفصیل *' : 'Reason for Extra Time *'}
              </label>
              <input
                type="text"
                required
                minLength={4}
                maxLength={200}
                value={extraReqReason}
                onChange={(e) => setExtraReqReason(e.target.value)}
                placeholder={isUr ? 'مثال: ایزی پیسہ ٹرانسفر کل مکمل ہوگا...' : 'e.g. Will transfer Easypaisa within 5–10 days...'}
                className="w-full h-10 px-3 rounded-lg border border-slate-300"
              />
            </div>
            <button
              type="submit"
              disabled={submittingExtraReq}
              className="h-10 px-4 rounded-lg bg-indigo-700 hover:bg-indigo-800 text-white font-bold cursor-pointer disabled:opacity-60"
            >
              {submittingExtraReq ? 'Submitting...' : isUr ? 'درخواست بھیجیں' : 'Request Extra Time'}
            </button>
          </form>

          {extraRequests.length > 0 && (
            <div className="space-y-2 pt-2 border-t border-slate-100 text-xs">
              <div className="font-bold text-slate-700">Your Extra Time Requests</div>
              {extraRequests.map((er) => (
                <div key={er.id} className="rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <span className="font-bold text-slate-900">+{er.requestedDays} Days</span>
                    <span className="mx-2 text-slate-400">·</span>
                    <span className="text-slate-700">{er.reason}</span>
                    {er.adminNotes && (
                      <div className="text-[11px] text-slate-500 mt-0.5">Note: {er.adminNotes}</div>
                    )}
                  </div>
                  <div className="flex items-center gap-2">
                    <span
                      className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                        er.status === 'approved'
                          ? 'bg-emerald-100 text-emerald-800'
                          : er.status === 'rejected'
                            ? 'bg-rose-100 text-rose-800'
                            : 'bg-amber-100 text-amber-800'
                      }`}
                    >
                      {er.status}
                    </span>
                    <span className="text-[11px] text-slate-500 tabular-nums">
                      {formatUtcToKarachi(er.createdAtUtc).pktDisplay}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {isOwner && (
        <>
          {/* Notifications & Urdu/English Reminders */}
          <div className="rounded-2xl bg-white border border-slate-200 p-5 shadow-sm">
            <div className="flex items-center justify-between mb-4">
              <div className="flex items-center gap-2">
                <Bell className="w-5 h-5 text-[#B5891B]" />
                <h3 className="text-base font-bold text-slate-900">
                  {isUr ? 'سبسکرپشن اطلاعات اور یاددہانیاں' : 'Subscription Notifications & Reminders'}
                </h3>
              </div>
              <button
                type="button"
                onClick={loadRecords}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 hover:text-slate-900 cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>{isUr ? 'تازہ کریں' : 'Refresh'}</span>
              </button>
            </div>

            {loadError && (
              <div className="mb-3 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-rose-800">
                <span>{loadError}</span>
                <button
                  type="button"
                  onClick={() => void loadRecords()}
                  className="px-3 py-1 rounded-lg bg-rose-700 text-white font-semibold cursor-pointer"
                >
                  Retry
                </button>
              </div>
            )}

            {safeNotifications.length === 0 ? (
              <p className="text-sm text-slate-500 py-4 text-center">
                {isUr
                  ? 'ابھی کوئی اطلاع موجود نہیں۔ مدت ختم ہونے سے 5 دن، 3 دن، 1 دن پہلے اور آخری دن خودکار اردو اور انگریزی پیغامات بھیجے جاتے ہیں۔'
                  : 'No subscription reminders yet. Automatic bilingual alerts are sent 5 days, 3 days, 1 day before, and on the expiry date.'}
              </p>
            ) : (
              <div className="space-y-2.5">
                {safeNotifications.map((n) => {
                  const titlePair = formatBilingualPair(n.titleEn, n.titleUr, 'shop_activity');
                  const msgPair = formatBilingualPair(n.messageEn, n.messageUr, 'shop_activity');
                  return (
                  <div
                    key={n.id}
                    className={`rounded-xl border p-3.5 flex flex-wrap items-center justify-between gap-3 ${
                      n.read ? 'bg-slate-50 border-slate-200' : 'bg-[#FFFBEB] border-[#D4AF37]/50'
                    }`}
                  >
                    <div className="space-y-1">
                      <div className="flex items-start gap-2 flex-wrap">
                        <div className="flex flex-col">
                          <span dir="ltr" className="text-xs font-bold text-slate-900 leading-snug">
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
                      <p className="text-xs text-slate-500 tabular-nums">
                        {t(lang, 'subExpiryDate')}: {n.expiryDatePkt} · {t(lang, 'subRemainingDays')}:{' '}
                        {n.remainingDays}
                      </p>
                    </div>
                    {!n.read ? (
                      <button
                        type="button"
                        onClick={() => onMarkRead(n.id)}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-semibold bg-white border border-slate-300 text-slate-700 hover:bg-slate-100 cursor-pointer"
                      >
                        <Check className="w-3.5 h-3.5" />
                        <span>{isUr ? 'پڑھ لیا' : 'Mark Read'}</span>
                      </button>
                    ) : (
                      <span className="text-[11px] text-slate-400 font-medium inline-flex items-center gap-1">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>{isUr ? 'پڑھ لیا گیا' : 'Read'}</span>
                      </span>
                    )}
                  </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Payment Submissions History */}
          <div className="rounded-2xl bg-white border border-slate-200 p-5 shadow-sm">
            <div className="flex items-center justify-between gap-2 mb-4">
              <div className="flex items-center gap-2">
                <CreditCard className="w-5 h-5 text-[#B5891B]" />
                <h3 className="text-base font-bold text-slate-900">
                  {isUr ? 'ادائیگیوں کا ریکارڈ' : 'Payment Submissions History'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShowRenewModal(true)}
                className="min-h-[38px] px-3.5 py-1.5 rounded-lg bg-[#080A0F] text-[#D4AF37] text-xs font-bold cursor-pointer"
              >
                + {t(lang, 'subSubmitPayment')}
              </button>
            </div>
            {loading ? (
              <p className="text-sm text-slate-500 py-4">{t(lang, 'loading')}</p>
            ) : payments.length === 0 ? (
              <p className="text-sm text-slate-500 py-4 text-center">
                {isUr ? 'ابھی تک کوئی ادائیگی جمع نہیں کروائی گئی۔' : 'No subscription payments submitted yet.'}
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-start text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 text-slate-500 uppercase">
                      <th className="py-2.5 px-3 text-start">{isUr ? 'جمع کرانے کا وقت' : 'Submitted (PKT)'}</th>
                      <th className="py-2.5 px-3 text-start">{isUr ? 'آئی ڈیز (TID / Tracking)' : 'Method, TID & Tracking ID'}</th>
                      <th className="py-2.5 px-3 text-start">{t(lang, 'amount')}</th>
                      <th className="py-2.5 px-3 text-start">{t(lang, 'status')}</th>
                      <th className="py-2.5 px-3 text-start">{isUr ? 'اسکرین شاٹ' : 'Screenshot'}</th>
                      <th className="py-2.5 px-3 text-start">{t(lang, 'subExpiryDate')} (PKT)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {payments.map((p) => (
                      <tr key={p.id}>
                        <td className="py-2.5 px-3 tabular-nums text-slate-700">
                          <div>{p.submittedAtPkt || formatUtcToKarachi(p.submittedAtUtc).pktDisplay}</div>
                          <div className="text-[11px] text-slate-400">Date: {p.paymentDate}</div>
                        </td>
                        <td className="py-2.5 px-3">
                          <div className="font-semibold text-emerald-700">{p.paymentMethod}</div>
                          <div className="text-slate-700 font-mono text-[11px]">TID: {p.transactionRef}</div>
                          {p.trackingId && (
                            <div className="text-slate-600 font-mono text-[11px]">Tracking: {p.trackingId}</div>
                          )}
                          {p.senderPhone && <div className="text-[11px] text-slate-500">{p.senderPhone}</div>}
                        </td>
                        <td className="py-2.5 px-3 font-bold tabular-nums text-slate-900">{formatPKR(p.amount)}</td>
                        <td className="py-2.5 px-3">
                          <span
                            className={`inline-flex px-2 py-0.5 rounded-md text-[11px] font-bold uppercase ${
                              p.status === 'approved'
                                ? 'bg-emerald-100 text-emerald-800'
                                : p.status === 'rejected'
                                ? 'bg-rose-100 text-rose-800'
                                : 'bg-amber-100 text-amber-800'
                            }`}
                          >
                            {p.status}
                          </span>
                          {p.rejectionReason && (
                            <div className="text-[11px] text-rose-600 mt-0.5">{p.rejectionReason}</div>
                          )}
                        </td>
                        <td className="py-2.5 px-3">
                          {p.receiptImageUrl ? (
                            <button
                              type="button"
                              onClick={() => setReceiptPreview(p)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 font-semibold cursor-pointer"
                            >
                              <Eye className="w-3.5 h-3.5" />
                              <span>{isUr ? 'دیکھیں' : 'View'}</span>
                            </button>
                          ) : (
                            <span className="text-slate-400">—</span>
                          )}
                        </td>
                        <td className="py-2.5 px-3 tabular-nums text-slate-700">
                          {p.newExpiryMs ? formatUtcToKarachi(new Date(p.newExpiryMs)).pktDisplay : '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Subscription Lifecycle History */}
          <div className="rounded-2xl bg-white border border-slate-200 p-5 shadow-sm">
            <div className="flex items-center gap-2 mb-4">
              <History className="w-5 h-5 text-[#B5891B]" />
              <h3 className="text-base font-bold text-slate-900">
                {isUr ? 'سبسکرپشن ہسٹری' : 'Shop Subscription History'}
              </h3>
            </div>
            {history.length === 0 ? (
              <p className="text-sm text-slate-500 py-4 text-center">
                {isUr ? 'کوئی ریکارڈ موجود نہیں۔' : 'No subscription events recorded yet.'}
              </p>
            ) : (
              <div className="space-y-2">
                {history.map((h) => (
                  <div
                    key={h.id}
                    className="rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs"
                  >
                    <div>
                      <span className="font-bold uppercase text-slate-900">
                        {String(h.eventType || 'event').replace(/_/g, ' ')}
                      </span>
                      <span className="text-slate-500 ms-2">by {h.actorName || 'System'}</span>
                      {h.notes && <p className="text-slate-600 mt-0.5">{h.notes}</p>}
                    </div>
                    <div className="text-end tabular-nums text-slate-500">
                      <CalendarClock className="w-3.5 h-3.5 inline me-1" />
                      {formatUtcToKarachi(h.createdAtUtc).pktDisplay}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </>
      )}

      <div className="text-center text-xs font-medium text-slate-500 pt-2">{CREATOR_FOOTER_TEXT}</div>

      <SubscriptionRenewModal
        isOpen={showRenewModal}
        onClose={() => setShowRenewModal(false)}
        shop={shop}
        user={user}
        evaluation={evaluation}
        lang={lang}
        config={config}
        onSubmitted={() => void loadRecords()}
        onNotify={onNotify}
      />

      {receiptPreview?.receiptImageUrl && (
        <div
          className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4"
          onClick={() => setReceiptPreview(null)}
        >
          <div
            className="bg-white rounded-2xl max-w-lg w-full p-4 space-y-3"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-200 pb-2">
              <div className="text-xs font-bold text-slate-900">
                TID: <span className="font-mono">{receiptPreview.transactionRef}</span>
                {receiptPreview.trackingId && (
                  <>
                    {' '}
                    · Tracking: <span className="font-mono">{receiptPreview.trackingId}</span>
                  </>
                )}{' '}
                · {formatPKR(receiptPreview.amount)}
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
              alt="Submitted Payment Receipt"
              className="w-full max-h-[70vh] object-contain rounded-xl border border-slate-200 bg-slate-50"
            />
          </div>
        </div>
      )}
    </div>
  );
}
