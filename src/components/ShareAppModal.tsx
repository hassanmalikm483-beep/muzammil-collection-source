import { useEffect, useState } from 'react';
import {
  Check,
  Copy,
  Link2,
  MessageCircle,
  MessageSquare,
  Share2,
  ShieldCheck,
  Users,
  X,
} from 'lucide-react';
import {
  buildUniversalReferralUrl,
  ensureUserReferralCode,
  fetchMyReferralStats,
  generateUserReferralCode,
  recordReferralShareEvent,
} from '../lib/referrals';
import type { User } from '../types';

interface ShareAppModalProps {
  isOpen: boolean;
  user: User;
  onClose: () => void;
  onNotify?: (msg: string, type?: 'success' | 'error') => void;
}

export function ShareAppModal({ isOpen, user, onClose, onNotify }: ShareAppModalProps) {
  const [referralCode, setReferralCode] = useState(() => generateUserReferralCode(user.id, user.role));
  const [registeredCount, setRegisteredCount] = useState<number>(0);
  const [copiedLink, setCopiedLink] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);

  useEffect(() => {
    if (!isOpen || !user?.id) return;
    let cancelled = false;
    void ensureUserReferralCode(user).then((code) => {
      if (!cancelled) setReferralCode(code);
    });
    void fetchMyReferralStats(user.id).then((stats) => {
      if (!cancelled) setRegisteredCount(stats.registeredCount);
    });
    return () => {
      cancelled = true;
    };
  }, [isOpen, user]);

  if (!isOpen) return null;

  const referralUrl = buildUniversalReferralUrl(referralCode);
  const shareMessageEn = `Join Muzammil Collection — Multi-Shop Clothing Marketplace & Smart POS!\nUse my referral link to sign up:\n${referralUrl}\nReferral Code: ${referralCode}`;
  const shareMessageUr = `مزمل کلیکشن جوائن کریں — ملٹی شاپ کپڑوں کی مارکیٹ پلیس اور اسمارٹ پی او ایس!\nمیرے ریفرل لنک سے سائن اپ کریں:\n${referralUrl}`;
  const fullShareText = `${shareMessageEn}\n\n${shareMessageUr}`;

  const whatsappHref = `https://wa.me/?text=${encodeURIComponent(fullShareText)}`;
  const facebookHref = `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(referralUrl)}&quote=${encodeURIComponent(shareMessageEn)}`;
  const smsHref = `sms:?&body=${encodeURIComponent(shareMessageEn)}`;

  const handleCopyLink = async () => {
    await navigator.clipboard?.writeText(referralUrl).catch(() => {});
    setCopiedLink(true);
    setTimeout(() => setCopiedLink(false), 2000);
    void recordReferralShareEvent(user, 'copy', referralCode);
    onNotify?.('App referral link copied to clipboard.');
  };

  const handleCopyCode = async () => {
    await navigator.clipboard?.writeText(referralCode).catch(() => {});
    setCopiedCode(true);
    setTimeout(() => setCopiedCode(false), 2000);
    onNotify?.('Referral code copied to clipboard.');
  };

  const handleNativeShare = async () => {
    void recordReferralShareEvent(user, 'native_share', referralCode);
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({
          title: 'MUZAMMIL COLLECTION',
          text: shareMessageEn,
          url: referralUrl,
        });
        onNotify?.('Muzammil Collection app link shared successfully.');
        return;
      } catch {
        // User dismissed or share unavailable — fallback to clipboard copy
      }
    }
    await navigator.clipboard?.writeText(fullShareText).catch(() => {});
    setCopiedLink(true);
    setTimeout(() => setCopiedLink(false), 2000);
    onNotify?.('App referral link copied to clipboard.');
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg rounded-2xl bg-white border border-[#D4AF37]/50 shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="bg-[#080A0F] px-5 py-4 text-white flex items-center justify-between border-b border-[#D4AF37]/30">
          <div className="space-y-0.5">
            <div className="flex items-center gap-2 text-[#D4AF37] font-display font-bold text-base">
              <Share2 className="w-5 h-5" />
              <span>Share Muzammil Collection</span>
            </div>
            <p className="text-xs text-slate-300" dir="rtl">
              مزمل کلیکشن ایپ اپنے ریفرل لنک کے ساتھ شیئر کریں
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Share Modal"
            className="p-2 rounded-lg bg-white/10 hover:bg-white/20 text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4 text-xs">
          {/* Unique Referral Code & My Referral Stats */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="rounded-xl bg-[#F4F6F9] border border-slate-200 p-3 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                  Your Referral Code
                </div>
                <div className="font-mono text-sm font-extrabold text-[#10182D] truncate">
                  {referralCode}
                </div>
              </div>
              <button
                type="button"
                onClick={() => void handleCopyCode()}
                className="h-8 px-2.5 rounded-lg bg-white border border-slate-300 hover:bg-slate-100 text-[#10182D] font-bold inline-flex items-center gap-1 cursor-pointer shrink-0"
              >
                {copiedCode ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedCode ? 'Copied' : 'Copy'}</span>
              </button>
            </div>

            <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-3 flex items-center gap-3">
              <div className="w-9 h-9 rounded-lg bg-emerald-600 text-white flex items-center justify-center shrink-0">
                <Users className="w-4 h-4" />
              </div>
              <div>
                <div className="text-[10px] font-bold uppercase tracking-wider text-emerald-800">
                  My Registered Referrals
                </div>
                <div className="text-lg font-black text-emerald-900 tabular-nums leading-tight">
                  {registeredCount}
                </div>
              </div>
            </div>
          </div>

          {/* Universal Referral Link Box */}
          <div className="space-y-1.5">
            <label className="font-bold text-[#10182D] flex items-center gap-1.5">
              <Link2 className="w-3.5 h-3.5 text-[#A8821A]" />
              <span>Universal App Referral Link</span>
            </label>
            <div className="flex items-stretch gap-2">
              <input
                type="text"
                readOnly
                value={referralUrl}
                aria-label="Universal App Referral Link"
                className="flex-1 min-w-0 h-10 px-3 rounded-xl bg-slate-50 border border-slate-300 font-mono text-[11px] text-[#10182D]"
              />
              <button
                type="button"
                onClick={() => void handleCopyLink()}
                className="h-10 px-3.5 rounded-xl bg-[#10182D] hover:bg-[#192647] text-[#D4AF37] font-bold inline-flex items-center gap-1.5 shrink-0 cursor-pointer"
              >
                {copiedLink ? <Check className="w-4 h-4 text-emerald-400" /> : <Copy className="w-4 h-4" />}
                <span>{copiedLink ? 'COPIED' : 'COPY LINK'}</span>
              </button>
            </div>
          </div>

          {/* Share Channel Buttons */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            <a
              href={whatsappHref}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => void recordReferralShareEvent(user, 'whatsapp', referralCode)}
              className="min-h-[44px] px-3 py-2.5 rounded-xl bg-[#25D366] hover:brightness-95 text-[#082B16] font-extrabold flex flex-col items-center justify-center gap-1 text-center"
            >
              <MessageCircle className="w-4 h-4" />
              <span>WhatsApp</span>
            </a>

            <a
              href={facebookHref}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => void recordReferralShareEvent(user, 'facebook', referralCode)}
              className="min-h-[44px] px-3 py-2.5 rounded-xl bg-[#1877F2] hover:brightness-95 text-white font-extrabold flex flex-col items-center justify-center gap-1 text-center"
            >
              <Share2 className="w-4 h-4" />
              <span>Facebook</span>
            </a>

            <a
              href={smsHref}
              onClick={() => void recordReferralShareEvent(user, 'sms', referralCode)}
              className="min-h-[44px] px-3 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-white font-extrabold flex flex-col items-center justify-center gap-1 text-center"
            >
              <MessageSquare className="w-4 h-4" />
              <span>SMS</span>
            </a>

            <button
              type="button"
              onClick={() => void handleNativeShare()}
              className="min-h-[44px] px-3 py-2.5 rounded-xl bg-[#D4AF37] hover:brightness-95 text-[#080A0F] font-extrabold flex flex-col items-center justify-center gap-1 text-center cursor-pointer"
            >
              <Share2 className="w-4 h-4" />
              <span>Device Share</span>
            </button>
          </div>

          {/* Role & Ownership Protection Notice */}
          <div className="rounded-xl bg-amber-50 border border-amber-200 p-3 text-[11px] text-amber-950 flex items-start gap-2">
            <ShieldCheck className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
            <div className="space-y-0.5">
              <p dir="ltr" className="font-medium">
                Sharing your referral link tracks new registrations only. It never grants admin privileges, elevated roles, or transfers shop ownership.
              </p>
              <p dir="rtl" className="text-amber-900 font-semibold">
                ریفرل لنک شیئر کرنا صرف نئی رجسٹریشن ریکارڈ کرتا ہے؛ اس سے کوئی ایڈمن اختیارات یا دکان کی ملکیت منتقل نہیں ہوتی۔
              </p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

interface ShareAppQuickButtonsProps {
  user: User;
  onOpenShareModal?: () => void;
  onNotify?: (msg: string, type?: 'success' | 'error') => void;
  compact?: boolean;
  darkSurface?: boolean;
}

/**
 * Reusable SHARE APP and COPY APP LINK buttons displayed on every role's dashboard.
 */
export function ShareAppQuickButtons({
  user,
  onOpenShareModal,
  onNotify,
  compact = false,
  darkSurface = false,
}: ShareAppQuickButtonsProps) {
  const [copied, setCopied] = useState(false);
  const [internalModalOpen, setInternalModalOpen] = useState(false);

  const handleCopy = async () => {
    const code = await ensureUserReferralCode(user);
    const url = buildUniversalReferralUrl(code);
    await navigator.clipboard?.writeText(url).catch(() => {});
    void recordReferralShareEvent(user, 'copy', code);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
    onNotify?.('App referral link copied to clipboard.');
  };

  const handleShareClick = () => {
    if (onOpenShareModal) {
      onOpenShareModal();
    } else {
      setInternalModalOpen(true);
    }
  };

  return (
    <>
      <div className="inline-flex items-center gap-1.5 shrink-0">
        <button
          type="button"
          onClick={handleShareClick}
          className={`${
            compact ? 'h-8 px-2.5 text-[11px]' : 'h-10 px-3.5 text-xs'
          } rounded-lg bg-[#D4AF37] hover:brightness-105 text-[#080A0F] font-extrabold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap`}
        >
          <Share2 className="w-3.5 h-3.5 shrink-0" />
          <span>SHARE APP</span>
        </button>

        <button
          type="button"
          onClick={() => void handleCopy()}
          className={`${
            compact ? 'h-8 px-2.5 text-[11px]' : 'h-10 px-3.5 text-xs'
          } rounded-lg border font-bold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap ${
            darkSurface
              ? 'border-white/20 bg-white/10 hover:bg-white/20 text-white'
              : 'border-slate-300 bg-white hover:bg-slate-100 text-[#10182D]'
          }`}
        >
          {copied ? (
            <Check className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
          ) : (
            <Copy className="w-3.5 h-3.5 shrink-0" />
          )}
          <span>{copied ? 'COPIED' : compact ? 'COPY LINK' : 'COPY APP LINK'}</span>
        </button>
      </div>

      {!onOpenShareModal && (
        <ShareAppModal
          isOpen={internalModalOpen}
          user={user}
          onClose={() => setInternalModalOpen(false)}
          onNotify={onNotify}
        />
      )}
    </>
  );
}
