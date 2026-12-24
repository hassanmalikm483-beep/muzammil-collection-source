import { useState, type FormEvent } from 'react';
import {
  Clock,
  Lock,
  LogOut,
  MessageCircle,
  Phone,
  RefreshCw,
  ShieldAlert,
  Store,
} from 'lucide-react';
import { t } from '../i18n';
import { updateOwnerWhatsAppContactInShop } from '../lib/firebaseAuthShop';
import {
  CREATOR_FOOTER_TEXT,
  DEFAULT_PLATFORM_SUBSCRIPTION_SETTINGS,
  EASYPAISA_ACCOUNT_NUMBER,
  PAYMENT_SUBMITTED_CONFIRM_EN,
  PAYMENT_SUBMITTED_CONFIRM_UR,
  buildOwnerWhatsAppReminderLink,
  submitExtraTimeRequest,
  type ShopSubscriptionEvaluation,
} from '../lib/subscription';
import { DEFAULT_COUNTRY, getCountryByIso } from '../lib/worldCountries';
import { getLanguageDirection } from '../lib/worldLanguages';
import { CountrySelector } from './CountrySelector';
import { LanguageSelector } from './LanguageSelector';
import { OwnerPaymentSubmissionForm, SubscriptionStatusBadge } from './SubscriptionBannerAndModal';
import type { Language, PlatformSubscriptionSettings, ShopDocument, User } from '../types';

interface SubscriptionLockScreenProps {
  shop: ShopDocument;
  user: User;
  evaluation: ShopSubscriptionEvaluation;
  lang: Language;
  config?: PlatformSubscriptionSettings;
  onToggleLang?: (next: Language) => void;
  onShopUpdated?: (shop: ShopDocument) => void;
  onRefresh: () => void;
  onSignOut: () => void;
  onNotify: (msg: string, type?: 'success' | 'error') => void;
}

export function SubscriptionLockScreen({
  shop,
  user,
  evaluation,
  lang,
  config = DEFAULT_PLATFORM_SUBSCRIPTION_SETTINGS,
  onToggleLang,
  onShopUpdated,
  onRefresh,
  onSignOut,
  onNotify,
}: SubscriptionLockScreenProps) {
  const isUr = lang === 'ur';
  const pageDir = getLanguageDirection(lang);
  const isOwner = user.role === 'owner';
  const isPending = evaluation.effectiveStatus === 'payment_pending';
  const isManuallySuspended = evaluation.effectiveStatus === 'manually_suspended';
  const waInfo = buildOwnerWhatsAppReminderLink(
    shop,
    config.subscriptionPricePkr,
    evaluation.statusMeta.labelEn
  );
  const initialCountry =
    getCountryByIso(shop.ownerCountryIso || shop.ownerWhatsAppCountryCode || DEFAULT_COUNTRY.iso2) ||
    DEFAULT_COUNTRY;
  const [waCountryIso, setWaCountryIso] = useState(initialCountry.iso2);
  const [waCountryCode, setWaCountryCode] = useState(
    shop.ownerWhatsAppCountryCode || initialCountry.callingCode
  );
  const [waInput, setWaInput] = useState(shop.ownerWhatsApp || shop.ownerPhone || shop.phone || '');
  const [savingWa, setSavingWa] = useState(false);
  const needsWhatsAppVerify = isOwner && (!shop.ownerWhatsApp || !shop.ownerWhatsAppVerified);
  const [showExtraReq, setShowExtraReq] = useState(false);
  const [extraDaysReq, setExtraDaysReq] = useState('10');
  const [extraReasonReq, setExtraReasonReq] = useState('');
  const [submittingExtraReq, setSubmittingExtraReq] = useState(false);
  const [extraSubmitted, setExtraSubmitted] = useState(false);

  const handleRequestExtraTime = async (e: FormEvent) => {
    e.preventDefault();
    if (!isOwner) return;
    setSubmittingExtraReq(true);
    try {
      await submitExtraTimeRequest(shop, user, {
        requestedDays: Math.max(1, Math.min(30, Math.round(Number(extraDaysReq || 10)))),
        reason: extraReasonReq,
      });
      setExtraSubmitted(true);
      setShowExtraReq(false);
      setExtraReasonReq('');
      onNotify(
        isUr
          ? 'اضافی ادائیگی کے وقت کی درخواست جمع ہو گئی۔'
          : 'Extra Payment Time request sent. You will be notified once reviewed.',
        'success'
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to send extra time request.', 'error');
    } finally {
      setSubmittingExtraReq(false);
    }
  };

  const handleVerifyOwnerWa = async (e: FormEvent) => {
    e.preventDefault();
    if (!isOwner) return;
    setSavingWa(true);
    try {
      const updated = await updateOwnerWhatsAppContactInShop(shop.shopId, user, {
        ownerPhone: shop.ownerPhone || shop.phone || waInput,
        whatsappNumber: waInput,
        countryCode: waCountryCode,
        countryIso: waCountryIso,
        verifyWhatsApp: true,
      });
      onShopUpdated?.(updated);
      onRefresh();
      onNotify('Original Shop Owner WhatsApp number verified and saved.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to verify WhatsApp number.', 'error');
    } finally {
      setSavingWa(false);
    }
  };

  return (
    <div
      dir={pageDir}
      className="min-h-[100dvh] bg-[#080A0F] text-white flex flex-col items-center justify-center px-4 py-6 pt-[calc(1.5rem+env(safe-area-inset-top))] pb-[calc(1.5rem+env(safe-area-inset-bottom))] sm:p-6"
    >
      <div className="w-full max-w-2xl rounded-3xl bg-[#0D121B] border border-[#D4AF37]/45 shadow-2xl overflow-hidden">
        {/* Top Luxury Header + Language Switcher */}
        <div className="px-6 py-5 bg-[#080A0F] border-b border-white/10 relative flex flex-col items-center text-center gap-3">
          {onToggleLang && (
            <div className="absolute top-4 end-4">
              <LanguageSelector
                compact
                darkButton
                selectedLanguage={lang}
                onSelectLanguage={onToggleLang}
                countryIso={waCountryIso}
              />
            </div>
          )}

          <img
            src="/logo-192.webp"
            alt="MUZAMMIL COLLECTION"
            className="w-16 h-16 rounded-2xl object-contain border border-[#D4AF37]/50 bg-black p-1"
          />
          <div>
            <h1 className="text-lg font-extrabold tracking-wide text-[#D4AF37]">MUZAMMIL COLLECTION</h1>
            <div className="flex items-center justify-center gap-2 text-xs text-slate-300 mt-1">
              <Store className="w-3.5 h-3.5 text-[#D4AF37]" />
              <span className="font-semibold text-white">{shop.name}</span>
              <span className="text-slate-500">·</span>
              <span className="font-mono text-[#D4AF37]">{shop.inviteCode || shop.shopCode}</span>
            </div>
          </div>
          <SubscriptionStatusBadge status={evaluation.effectiveStatus} lang={lang} showBoth />
        </div>

        {/* Main Lock Message & Role Controls */}
        <div className="p-5 sm:p-7 space-y-5">
          <div
            className={`rounded-2xl border p-5 text-center space-y-2.5 ${
              isPending
                ? 'bg-amber-500/10 border-amber-400/40'
                : 'bg-rose-500/10 border-rose-400/40'
            }`}
          >
            <div className="flex justify-center">
              {isPending ? (
                <Clock className="w-9 h-9 text-amber-400" />
              ) : isManuallySuspended ? (
                <ShieldAlert className="w-9 h-9 text-rose-400" />
              ) : (
                <Lock className="w-9 h-9 text-rose-400" />
              )}
            </div>

            <p className="text-base sm:text-lg font-bold leading-relaxed text-white whitespace-pre-line" dir="rtl">
              {evaluation.lockMessageUr}
            </p>
            <p className="text-xs sm:text-sm font-medium text-slate-200 whitespace-pre-line" dir="ltr">
              {evaluation.lockMessageEn}
            </p>

            <div className="text-xs text-slate-300 tabular-nums pt-1">
              {t(lang, 'subExpiryDate')} (PKT): <strong className="text-white">{evaluation.expiresAtPkt}</strong>
            </div>
            <p className="text-[11px] text-emerald-300/95">
              {isUr
                ? 'آپ کی دکان کا تمام ڈیٹا، اسٹاک، انوائسز، گاہک اور حساب کتاب مکمل طور پر محفوظ ہیں۔'
                : 'All shop records, stock, invoices, customers, and ledgers are safely preserved.'}
            </p>
            <div className="pt-2 flex flex-wrap items-center justify-center gap-2 text-xs">
              <span className="px-2.5 py-1 rounded-lg bg-white/10 text-slate-200 font-mono">
                Owner WhatsApp: {waInfo.countryFlag} {waInfo.displayNumber}
              </span>
              {isOwner && waInfo.hasWhatsApp && (
                <a
                  href={waInfo.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-3 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold inline-flex items-center gap-1.5"
                >
                  <MessageCircle className="w-3.5 h-3.5" />
                  <span>{isUr ? 'واٹس ایپ ادائیگی یاددہانی' : 'WhatsApp Payment Reminder'}</span>
                </a>
              )}
            </div>
          </div>

          {needsWhatsAppVerify && (
            <form onSubmit={handleVerifyOwnerWa} className="rounded-2xl bg-amber-500/15 border border-amber-400/40 p-4 space-y-2.5 text-xs">
              <div className="font-bold text-amber-200">
                Verify Original Shop Owner WhatsApp Number (Mandatory)
              </div>
              <div className="text-slate-900">
                <CountrySelector
                  compact
                  selectedIso={waCountryIso}
                  onSelectCountry={(c) => {
                    setWaCountryIso(c.iso2);
                    setWaCountryCode(c.callingCode);
                  }}
                  lang={lang}
                  showSuggestedLanguages={false}
                />
              </div>
              <div className="flex flex-wrap gap-2">
                <span className="h-9 px-2.5 rounded-lg bg-[#080A0F] border border-amber-400/40 text-amber-200 font-mono font-bold inline-flex items-center">
                  {waCountryCode}
                </span>
                <input
                  type="tel"
                  required
                  value={waInput}
                  onChange={(e) => setWaInput(e.target.value)}
                  placeholder="3001234567"
                  className="flex-1 min-w-[160px] h-9 px-3 rounded-lg bg-[#080A0F] border border-amber-400/40 text-white font-mono"
                />
                <button
                  type="submit"
                  disabled={savingWa}
                  className="h-9 px-4 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold cursor-pointer disabled:opacity-60"
                >
                  {savingWa ? 'Saving...' : 'Verify WhatsApp'}
                </button>
              </div>
            </form>
          )}

          {!isOwner ? (
            /* Employee Locked Notice — Strictly NO payment button or self-activation */
            <div className="rounded-2xl bg-white/5 border border-white/10 p-5 space-y-3 text-center">
              <p className="text-sm font-bold text-white">
                {isUr
                  ? 'ملازم کی رسائی عارضی طور پر بند ہے — دکان کی سبسکرپشن درکار ہے'
                  : 'Employee Access Paused — Shop Subscription Required'}
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs text-start bg-black/30 rounded-xl p-3 border border-white/10">
                <div>
                  <span className="text-slate-400 block text-[10px]">Employee Code</span>
                  <strong className="font-mono text-[#D4AF37]">{user.employeeCode || 'Assigned'}</strong>
                </div>
                <div>
                  <span className="text-slate-400 block text-[10px]">Shop ID</span>
                  <strong className="font-mono text-white">{shop.shopCode}</strong>
                </div>
                <div>
                  <span className="text-slate-400 block text-[10px]">Shop Owner</span>
                  <strong className="text-white">
                    {shop.ownerName || 'Owner'} {shop.ownerId ? `(${shop.ownerId})` : ''}
                  </strong>
                </div>
              </div>
              <p className="text-xs text-slate-300 leading-relaxed">
                {isUr
                  ? `ملازمین کبھی کوئی فیس یا ادائیگی نہیں کرتے۔ جیسے ہی دکان کے مالک (${shop.ownerName || 'Owner'}) سبسکرپشن کی تجدید کریں گے آپ کا اکاؤنٹ خودکار طور پر کھل جائے گا۔`
                  : `Employees NEVER pay subscription fees. Your access belongs to ${shop.name} (${shop.shopCode}) and unlocks automatically as soon as the Shop Owner (${shop.ownerName || 'Shop Owner'}) renews the shop subscription.`}
              </p>
              <div className="inline-flex items-center gap-2 text-xs font-semibold text-[#D4AF37] pt-1">
                <Phone className="w-3.5 h-3.5" />
                <span>
                  {isUr
                    ? `سروس بحال کروانے کے لیے اپنے دکان کے مالک (${shop.ownerPhone || shop.phone || '—'}) سے رابطہ کریں۔`
                    : `Please contact your Shop Owner (${shop.ownerPhone || shop.phone || '—'}) to restore shop access.`}
                </span>
              </div>
            </div>
          ) : isPending ? (
            /* Owner Waiting on Malik Hassan Ayub Verification */
            <div className="rounded-2xl bg-amber-500/10 border border-amber-400/35 p-5 text-center space-y-2.5">
              <p className="text-sm font-bold text-amber-200">{t(lang, 'subPaymentPending')}</p>
              <p className="text-sm font-semibold text-white" dir="rtl">
                {PAYMENT_SUBMITTED_CONFIRM_UR}
              </p>
              <p className="text-xs text-slate-300 leading-relaxed" dir="ltr">
                {PAYMENT_SUBMITTED_CONFIRM_EN}
              </p>
            </div>
          ) : isManuallySuspended ? (
            <div className="rounded-2xl bg-white/5 border border-white/10 p-5 text-center space-y-2">
              <p className="text-sm font-bold text-white">
                {isUr ? 'اکاؤنٹ عارضی طور پر معطل ہے' : 'Account Temporarily Suspended'}
              </p>
              <p className="text-xs text-slate-300 leading-relaxed">
                {isUr
                  ? 'سروس بحال کروانے کے لیے مالکِ ایپ و سپر ایڈمن ملک حسن ایوب (03028808901) سے رابطہ کریں۔'
                  : 'Please contact Main Owner & Super Admin Malik Hassan Ayub (03028808901) to restore access.'}
              </p>
            </div>
          ) : (
            /* Owner EasyPaisa Payment Submission Form + Request Extra Payment Time */
            <div className="space-y-4">
              <div className="rounded-2xl bg-indigo-500/10 border border-indigo-400/35 p-4 space-y-3 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="font-bold text-indigo-200">
                      {isUr ? 'ادائیگی میں تاخیر؟ اضافی مہلت کی درخواست کریں' : 'Need Extra Payment Time?'}
                    </div>
                    <div className="text-[11px] text-slate-300">
                      Support WhatsApp / Contact: <strong className="font-mono text-[#D4AF37]">{EASYPAISA_ACCOUNT_NUMBER}</strong>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowExtraReq((v) => !v)}
                    className="h-9 px-3.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white font-bold cursor-pointer"
                  >
                    {showExtraReq ? 'Hide Form' : isUr ? 'اضافی وقت مانگیں' : 'Request Extra Payment Time'}
                  </button>
                </div>

                {extraSubmitted && (
                  <div className="rounded-lg bg-emerald-500/20 border border-emerald-400/40 px-3 py-2 text-emerald-200 font-semibold">
                    Extra Payment Time request submitted! All shop data stays safe.
                  </div>
                )}

                {showExtraReq && (
                  <form onSubmit={handleRequestExtraTime} className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-1">
                    <input
                      type="number"
                      required
                      min={1}
                      max={30}
                      value={extraDaysReq}
                      onChange={(e) => setExtraDaysReq(e.target.value)}
                      aria-label="Extra days requested"
                      placeholder="Days (e.g. 10)"
                      className="h-9 px-3 rounded-lg bg-[#080A0F] border border-indigo-400/40 text-white font-bold tabular-nums"
                    />
                    <input
                      type="text"
                      required
                      minLength={4}
                      maxLength={200}
                      value={extraReasonReq}
                      onChange={(e) => setExtraReasonReq(e.target.value)}
                      placeholder="Brief reason for payment delay..."
                      className="h-9 px-3 rounded-lg bg-[#080A0F] border border-indigo-400/40 text-white"
                    />
                    <button
                      type="submit"
                      disabled={submittingExtraReq}
                      className="h-9 px-3 rounded-lg bg-[#D4AF37] text-[#080A0F] font-extrabold cursor-pointer disabled:opacity-60"
                    >
                      {submittingExtraReq ? 'Sending...' : 'Send Request'}
                    </button>
                  </form>
                )}
              </div>

              <div className="rounded-2xl bg-white/5 border border-white/10 p-5">
                <OwnerPaymentSubmissionForm
                  shop={shop}
                  user={user}
                  evaluation={evaluation}
                  config={config}
                  lang={lang}
                  onSubmitted={onRefresh}
                  onNotify={onNotify}
                />
              </div>
            </div>
          )}

          {/* Action Footer */}
          <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-white/10">
            <button
              type="button"
              onClick={onRefresh}
              className="min-h-[44px] inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold bg-white/10 text-white hover:bg-white/15 transition cursor-pointer"
            >
              <RefreshCw className="w-4 h-4 text-[#D4AF37]" />
              <span>{isUr ? 'سبسکرپشن اسٹیٹس چیک کریں' : 'Refresh Subscription Status'}</span>
            </button>

            <button
              type="button"
              onClick={onSignOut}
              className="min-h-[44px] inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold bg-rose-500/15 text-rose-300 border border-rose-500/30 hover:bg-rose-500/25 transition cursor-pointer"
            >
              <LogOut className="w-4 h-4" />
              <span>{t(lang, 'logout')}</span>
            </button>
          </div>
        </div>
      </div>

      <p className="mt-5 text-xs text-slate-400 font-medium">{CREATOR_FOOTER_TEXT}</p>
    </div>
  );
}
