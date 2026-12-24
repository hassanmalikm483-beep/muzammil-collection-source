import { useEffect, useState } from 'react';
import { CheckCircle2, Edit3, Info, Mail, MapPin, Phone, Save, ShieldCheck, X } from 'lucide-react';
import { BrandMark } from './BrandMark';
import { t } from '../i18n';
import {
  DEFAULT_CONTACT_SETTINGS,
  fetchPlatformContactSettings,
  savePlatformContactSettings,
} from '../lib/marketplaceOps';
import type { Language, PlatformContactSettings, User } from '../types';

interface ContactUsViewProps {
  lang: Language;
  shopName?: string;
  designerName?: string;
  logoUrl?: string;
  currentUser?: User | null;
  isPrimarySuperAdmin?: boolean;
  onNotify?: (msg: string, type?: 'success' | 'error') => void;
}

export function ContactUsView({
  lang,
  shopName = 'MUZAMMIL COLLECTION',
  logoUrl,
  currentUser = null,
  isPrimarySuperAdmin = false,
  onNotify,
}: ContactUsViewProps) {
  const [settings, setSettings] = useState<PlatformContactSettings>(DEFAULT_CONTACT_SETTINGS);
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState('');

  const [phoneInput, setPhoneInput] = useState(DEFAULT_CONTACT_SETTINGS.supportPhone);
  const [waInput, setWaInput] = useState(DEFAULT_CONTACT_SETTINGS.supportWhatsapp);
  const [supportEmailInput, setSupportEmailInput] = useState(DEFAULT_CONTACT_SETTINGS.supportEmail || '');
  const [hoursInput, setHoursInput] = useState(DEFAULT_CONTACT_SETTINGS.supportHours || '');
  const [addressInput, setAddressInput] = useState(DEFAULT_CONTACT_SETTINGS.officeAddress || '');
  const [noticeInput, setNoticeInput] = useState(DEFAULT_CONTACT_SETTINGS.officialNotice || '');

  useEffect(() => {
    void fetchPlatformContactSettings().then((loaded) => {
      setSettings(loaded);
      setPhoneInput(loaded.supportPhone);
      setWaInput(loaded.supportWhatsapp);
      setSupportEmailInput(loaded.supportEmail || '');
      setHoursInput(loaded.supportHours || '');
      setAddressInput(loaded.officeAddress || '');
      setNoticeInput(loaded.officialNotice || '');
    });
  }, []);

  const cleanWaDigits = (settings.supportWhatsapp || '923028808901').replace(/\D/g, '');
  const waHref = `https://wa.me/${cleanWaDigits.startsWith('0') ? `92${cleanWaDigits.slice(1)}` : cleanWaDigits}`;
  const cleanTelDigits = (settings.supportPhone || '03028808901').replace(/\D/g, '');
  const telHref = `tel:${cleanTelDigits.startsWith('0') ? `+92${cleanTelDigits.slice(1)}` : cleanTelDigits}`;

  const handleSave = async () => {
    if (!currentUser || !isPrimarySuperAdmin) return;
    setSaving(true);
    try {
      const updated = await savePlatformContactSettings(currentUser, {
        supportPhone: phoneInput,
        supportWhatsapp: waInput,
        supportEmail: supportEmailInput,
        supportHours: hoursInput,
        officeAddress: addressInput,
        officialNotice: noticeInput,
      });
      setSettings(updated);
      setEditing(false);
      setSavedNotice('Official Admin / Owner Contact settings updated.');
      onNotify?.('Official contact settings updated successfully.', 'success');
      setTimeout(() => setSavedNotice(''), 3500);
    } catch (err) {
      onNotify?.(err instanceof Error ? err.message : 'Unable to save contact settings.', 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="max-w-3xl mx-auto py-4 sm:py-8 space-y-5">
      <div className="relative overflow-hidden rounded-2xl bg-[#090B10] border border-[#D4AF37]/35 text-white p-6 sm:p-10 shadow-xl">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-24 -end-24 w-72 h-72 rounded-full bg-[#D4AF37]/12 blur-3xl"
        />

        {isPrimarySuperAdmin && (
          <div className="relative z-10 flex justify-end mb-2">
            <button
              type="button"
              onClick={() => setEditing((v) => !v)}
              className="px-3 py-1.5 rounded-lg bg-[#D4AF37]/20 border border-[#D4AF37]/45 text-[#F6E27A] text-xs font-bold flex items-center gap-1.5 cursor-pointer hover:bg-[#D4AF37]/30"
            >
              {editing ? <X className="w-3.5 h-3.5" /> : <Edit3 className="w-3.5 h-3.5" />}
              {editing ? 'Cancel Edit' : 'Edit Contact Settings'}
            </button>
          </div>
        )}

        <div className="relative z-10 flex flex-col items-center text-center">
          <div className="rounded-2xl p-0.5 bg-gradient-to-br from-[#F6E27A] via-[#D4AF37] to-[#8B6914] shadow-lg">
            <BrandMark logoUrl={logoUrl} size="xl" />
          </div>

          <h1 className="mt-6 font-display text-2xl sm:text-4xl font-bold tracking-wider bg-gradient-to-r from-[#FFF2B2] via-[#D4AF37] to-[#B08314] bg-clip-text text-transparent text-balance">
            {shopName}
          </h1>

          <p className="mt-2 text-sm sm:text-base font-semibold text-[#F6E27A]">
            Official Admin &amp; Owner Support Desk
          </p>
          <p className="mt-1 text-xs text-slate-400">
            Credit by Malik Hassan Ayub • All customer &amp; seller escalations, payment queries, and delivery assistance are handled exclusively by Official Support.
          </p>

          <div className="my-7 h-px w-full max-w-md bg-gradient-to-r from-transparent via-[#D4AF37]/40 to-transparent" />

          <div className="space-y-2">
            <p className="text-xs font-medium tracking-widest uppercase text-slate-400">
              {t(lang, 'contactNumber')}
            </p>
            <p className="font-mono tabular-nums text-2xl sm:text-3xl font-bold tracking-wider text-[#F6E27A]">
              {settings.supportPhone}
            </p>
            {settings.supportHours && (
              <p className="text-xs text-slate-400">Support Hours: {settings.supportHours}</p>
            )}
          </div>

          <div className="mt-8 w-full max-w-lg grid grid-cols-1 sm:grid-cols-2 gap-4">
            <a
              href={telHref}
              className="min-h-[52px] px-6 py-3.5 rounded-xl bg-gradient-to-r from-[#F6E27A] via-[#D4AF37] to-[#B8891B] hover:brightness-105 active:scale-[0.99] text-[#090B10] font-bold text-sm tracking-wide flex items-center justify-center gap-2.5 transition-all whitespace-nowrap shadow-md"
            >
              <Phone className="w-5 h-5 shrink-0" />
              <span>{t(lang, 'callNow').toUpperCase()}</span>
            </a>

            <a
              href={waHref}
              target="_blank"
              rel="noopener noreferrer"
              className="min-h-[52px] px-6 py-3.5 rounded-xl bg-gradient-to-r from-[#F6E27A] via-[#D4AF37] to-[#B8891B] hover:brightness-105 active:scale-[0.99] text-[#090B10] font-bold text-sm tracking-wide flex items-center justify-center gap-2.5 transition-all whitespace-nowrap shadow-md"
            >
              <svg
                viewBox="0 0 24 24"
                className="w-5 h-5 shrink-0 fill-current"
                aria-hidden="true"
              >
                <path d="M12.04 2C6.58 2 2.13 6.45 2.13 11.91c0 1.75.46 3.45 1.32 4.95L2.05 22l5.25-1.38c1.45.79 3.08 1.21 4.74 1.21 5.46 0 9.91-4.45 9.91-9.91C21.95 6.45 17.5 2 12.04 2zm5.79 14.08c-.24.68-1.41 1.3-1.95 1.38-.5.08-1.13.11-1.82-.11-.42-.13-.96-.31-1.65-.61-2.9-1.25-4.79-4.18-4.94-4.37-.14-.2-1.18-1.57-1.18-3 0-1.42.75-2.12 1.01-2.41.27-.29.58-.36.77-.36.19 0 .39 0 .56.01.18.01.42-.07.66.5.24.59.82 2.02.89 2.17.07.15.12.32.02.52-.1.2-.15.32-.29.49-.15.17-.31.38-.44.51-.15.15-.3.31-.13.6.17.29.76 1.25 1.63 2.03 1.12.99 2.06 1.3 2.35 1.44.29.15.46.12.63-.07.17-.2.73-.85.92-1.14.19-.29.39-.24.65-.15.27.1 1.7.8 1.99.95.29.15.48.22.55.34.07.12.07.69-.17 1.37z" />
              </svg>
              <span>OFFICIAL SUPPORT CHAT</span>
            </a>
          </div>

          {settings.officialNotice && (
            <div className="mt-6 w-full max-w-lg rounded-xl bg-white/5 border border-[#D4AF37]/25 p-3.5 text-xs text-slate-200 leading-relaxed">
              {settings.officialNotice}
            </div>
          )}

          {(settings.supportEmail || settings.officeAddress) && (
            <div className="mt-5 flex flex-wrap justify-center gap-4 text-xs text-slate-300">
              {settings.supportEmail && (
                <a href={`mailto:${settings.supportEmail}`} className="flex items-center gap-1.5 hover:text-[#F6E27A]">
                  <Mail className="w-3.5 h-3.5 text-[#D4AF37]" />
                  <span>{settings.supportEmail}</span>
                </a>
              )}
              {settings.officeAddress && (
                <span className="flex items-center gap-1.5">
                  <MapPin className="w-3.5 h-3.5 text-[#D4AF37]" />
                  <span>{settings.officeAddress}</span>
                </span>
              )}
            </div>
          )}
        </div>
      </div>

      {savedNotice && (
        <div className="rounded-xl bg-emerald-50 border border-emerald-200 px-4 py-3 text-xs font-semibold text-emerald-800 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{savedNotice}</span>
        </div>
      )}

      {/* Primary Super Admin Official Contact Editor */}
      {isPrimarySuperAdmin && editing && (
        <div className="bg-white border border-[#D4AF37]/50 rounded-2xl p-5 space-y-3 text-xs shadow-sm">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-black text-[#10182D]">Edit Official Admin / Owner Contact Desk</h2>
            <span className="text-[11px] text-slate-500">Primary Super Admin Only</span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="space-y-1">
              <span className="font-bold text-slate-700">Support Phone Number</span>
              <input
                type="text"
                value={phoneInput}
                onChange={(e) => setPhoneInput(e.target.value)}
                className="w-full border border-slate-300 rounded-lg px-3 py-2"
              />
            </label>
            <label className="space-y-1">
              <span className="font-bold text-slate-700">Official Support WhatsApp Number</span>
              <input
                type="text"
                value={waInput}
                onChange={(e) => setWaInput(e.target.value)}
                placeholder="e.g. 923028808901"
                className="w-full border border-slate-300 rounded-lg px-3 py-2"
              />
            </label>
            <label className="space-y-1">
              <span className="font-bold text-slate-700">Public Support Email (Optional — Never expose personal login email)</span>
              <input
                type="email"
                value={supportEmailInput}
                onChange={(e) => setSupportEmailInput(e.target.value)}
                placeholder="e.g. support@muzammilcollection.pk"
                className="w-full border border-slate-300 rounded-lg px-3 py-2"
              />
            </label>
            <label className="space-y-1">
              <span className="font-bold text-slate-700">Support Hours</span>
              <input
                type="text"
                value={hoursInput}
                onChange={(e) => setHoursInput(e.target.value)}
                className="w-full border border-slate-300 rounded-lg px-3 py-2"
              />
            </label>
            <label className="space-y-1 sm:col-span-2">
              <span className="font-bold text-slate-700">Office / Business Location</span>
              <input
                type="text"
                value={addressInput}
                onChange={(e) => setAddressInput(e.target.value)}
                className="w-full border border-slate-300 rounded-lg px-3 py-2"
              />
            </label>
            <label className="space-y-1 sm:col-span-2">
              <span className="font-bold text-slate-700">Official Platform Notice</span>
              <textarea
                rows={2}
                value={noticeInput}
                onChange={(e) => setNoticeInput(e.target.value)}
                className="w-full border border-slate-300 rounded-lg px-3 py-2"
              />
            </label>
          </div>
          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={() => setEditing(false)}
              className="px-4 py-2 rounded-lg border border-slate-300 font-semibold text-slate-700"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleSave()}
              className="px-4 py-2 rounded-lg bg-[#10182D] text-[#D4AF37] font-extrabold flex items-center gap-1.5 disabled:opacity-50"
            >
              <Save className="w-3.5 h-3.5" /> {saving ? 'Saving...' : 'Save Contact Settings'}
            </button>
          </div>
        </div>
      )}

      {/* About Application Card */}
      <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-3 shadow-xs">
        <div className="flex items-center gap-2.5 text-sm font-bold text-[#10182D]">
          <Info className="w-4 h-4 text-[#C59B27]" />
          <span>About Application — MUZAMMIL COLLECTION</span>
        </div>
        <p className="text-xs text-slate-600 leading-relaxed">
          <strong>MUZAMMIL COLLECTION</strong> is a professional cloud multi-shop management application designed for clothing boutiques and garment businesses. It provides real-time inventory management, barcode &amp; POS billing, A4 &amp; thermal PDF invoicing, customer Udhaar (credit) ledgers, staff attendance &amp; sales tracking, verified multi-shop orders with Delivery OTP verification, and shop financial reporting.
        </p>
        <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="inline-flex items-center gap-1.5 font-semibold text-[#10182D]">
            <ShieldCheck className="w-4 h-4 text-[#C59B27]" />
            Credit by Malik Hassan Ayub
          </span>
          <span className="font-mono text-slate-500">Official Support: {settings.supportPhone}</span>
        </div>
        <p className="text-[11px] text-slate-500">
          Note: Developer credit is for attribution only and never grants admin or Super Admin permissions.
        </p>
      </div>
    </div>
  );
}
