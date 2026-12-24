import React, { useMemo, useState } from 'react';
import { CheckCircle2, KeyRound, MessageCircle, ShieldCheck } from 'lucide-react';
import { formatInternationalWhatsAppWithCountry, getCountryByIso } from '../lib/worldCountries';
import type { Language } from '../types';
import { t } from '../i18n';

interface WhatsAppOtpVerifierProps {
  countryIso: string;
  rawWhatsAppNumber: string;
  verified: boolean;
  onChangeVerified: (verified: boolean, otpConfirmed?: boolean) => void;
  lang?: Language;
  disabled?: boolean;
}

export const WhatsAppOtpVerifier: React.FC<WhatsAppOtpVerifierProps> = ({
  countryIso,
  rawWhatsAppNumber,
  verified,
  onChangeVerified,
  lang = 'en',
  disabled = false,
}) => {
  const [issuedOtp, setIssuedOtp] = useState<string>('');
  const [otpInput, setOtpInput] = useState<string>('');
  const [otpConfirmed, setOtpConfirmed] = useState<boolean>(false);
  const [otpError, setOtpError] = useState<string>('');

  const country = useMemo(() => getCountryByIso(countryIso), [countryIso]);
  const formatted = useMemo(
    () => formatInternationalWhatsAppWithCountry(rawWhatsAppNumber, country || countryIso),
    [rawWhatsAppNumber, country, countryIso]
  );

  const handleGenerateOtp = () => {
    setOtpError('');
    if (!formatted.valid) {
      setOtpError(formatted.error || 'Please enter a valid WhatsApp number first.');
      return;
    }
    const randomCode = String(Math.floor(100000 + Math.random() * 900000));
    setIssuedOtp(randomCode);
    setOtpInput('');
  };

  const handleConfirmOtp = () => {
    setOtpError('');
    if (!issuedOtp) {
      setOtpError('Generate a verification code first.');
      return;
    }
    if (otpInput.trim() !== issuedOtp) {
      setOtpError('Verification code does not match. Please enter the 6-digit code shown above.');
      return;
    }
    setOtpConfirmed(true);
    onChangeVerified(true, true);
  };

  return (
    <div className="space-y-2 rounded-xl border border-emerald-200 bg-emerald-50/70 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <span className="font-bold text-emerald-900 flex items-center gap-1.5">
          <MessageCircle className="w-4 h-4 text-emerald-700" />
          <span>
            {formatted.countryFlag}{' '}
            {formatted.valid
              ? formatted.e164
              : `${formatted.countryCode} ${formatted.localDisplay || '...'}`}
          </span>
        </span>
        {formatted.valid ? (
          <span className="px-2 py-0.5 rounded bg-emerald-100 text-emerald-800 text-[11px] font-bold">
            E.164 Ready
          </span>
        ) : rawWhatsAppNumber.trim() ? (
          <span className="text-[11px] font-bold text-rose-600">{formatted.error}</span>
        ) : (
          <span className="text-[11px] text-slate-500">
            Enter digits without repeating {formatted.countryCode}
          </span>
        )}
      </div>

      <label className="flex items-start gap-2.5 cursor-pointer select-none">
        <input
          type="checkbox"
          disabled={disabled}
          checked={verified}
          onChange={(e) => onChangeVerified(e.target.checked, otpConfirmed)}
          className="mt-0.5 w-4 h-4 rounded border-emerald-400 text-emerald-600 focus:ring-emerald-500"
        />
        <span className="text-xs font-bold text-emerald-900">
          {t(lang, 'whatsappVerifiedLabel')} — I confirm this active WhatsApp number belongs to the
          Original Shop Owner ({formatted.countryFlag} {formatted.countryName}).
        </span>
      </label>

      {formatted.valid && !otpConfirmed && (
        <div className="pt-1 border-t border-emerald-200/80 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[11px] font-semibold text-emerald-800 flex items-center gap-1">
              <ShieldCheck className="w-3.5 h-3.5" />
              {t(lang, 'otpVerifyTitle')}
            </span>
            <button
              type="button"
              disabled={disabled}
              onClick={handleGenerateOtp}
              className="px-2.5 py-1 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-[11px] font-bold transition disabled:opacity-50"
            >
              {t(lang, 'otpGenerateCode')}
            </button>
          </div>

          {issuedOtp && (
            <div className="rounded-lg bg-white border border-emerald-300 p-2.5 space-y-2">
              <p className="text-[11px] font-semibold text-slate-700 flex items-center gap-1.5">
                <KeyRound className="w-3.5 h-3.5 text-emerald-600" />
                <span>
                  Verification code for <strong>{formatted.e164}</strong>:{' '}
                  <strong className="font-mono text-sm tracking-widest text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded">
                    {issuedOtp}
                  </strong>
                </span>
              </p>
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  value={otpInput}
                  onChange={(e) => setOtpInput(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  placeholder="Enter 6-digit code"
                  className="flex-1 px-2.5 py-1.5 border border-slate-300 rounded-lg text-xs font-mono font-bold focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
                <button
                  type="button"
                  onClick={handleConfirmOtp}
                  className="px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold"
                >
                  {t(lang, 'otpVerifyBtn')}
                </button>
              </div>
            </div>
          )}
          {otpError && <p className="text-[11px] font-bold text-rose-600">{otpError}</p>}
        </div>
      )}

      {otpConfirmed && (
        <p className="text-[11px] font-bold text-emerald-700 flex items-center gap-1">
          <CheckCircle2 className="w-3.5 h-3.5" />
          WhatsApp ownership code confirmed ({formatted.e164}).
        </p>
      )}
    </div>
  );
};
