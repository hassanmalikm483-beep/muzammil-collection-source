import { Lock, Shield, ShieldCheck, Users } from 'lucide-react';
import { t } from '../i18n';
import type { Language } from '../types';

interface PrivacyPolicyViewProps {
  lang: Language;
}

export function PrivacyPolicyView({ lang }: PrivacyPolicyViewProps) {
  const isUr = lang === 'ur';

  return (
    <div className="max-w-4xl mx-auto space-y-5">
      <div className="rounded-2xl bg-[#090B10] border border-[#D4AF37]/35 p-6 sm:p-8 text-white shadow-lg">
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-xl bg-[#D4AF37]/15 border border-[#D4AF37]/40 flex items-center justify-center text-[#D4AF37]">
            <ShieldCheck className="w-6 h-6" />
          </div>
          <div>
            <h1 className="font-display text-2xl font-bold text-[#F6E27A]">
              {t(lang, 'appName')} — {t(lang, 'navPrivacy')}
            </h1>
            <p className="text-xs text-[#E8D595]/90 mt-0.5">
              Credit by Malik Hassan Ayub · Support: 03028808901
            </p>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-2">
          <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
            <Lock className="w-4 h-4 text-amber-600" />
            <span>{isUr ? 'ملٹی شاپ ڈیٹا علیحدگی' : 'Multi-Shop Data Isolation'}</span>
          </div>
          <p className="text-xs text-slate-600 leading-relaxed">
            Every shop registered on MUZAMMIL COLLECTION receives an isolated workspace (`shopId`, `shopCode`, and Shop
            Invitation Code). Cloud Firestore security rules verify shop membership on every read and write so shops
            never see another shop&apos;s inventory, designs, customers, ledgers, or invoices.
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-2">
          <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
            <Shield className="w-4 h-4 text-amber-600" />
            <span>{isUr ? 'مالی رازداری اور رول کنٹرول' : 'Financial Privacy & Role Separation'}</span>
          </div>
          <p className="text-xs text-slate-600 leading-relaxed">
            Shop Employees can check synced shop stock and generate live customer bills at the POS counter. Once saved,
            financial bill totals, purchase prices, profit margins, and Udhaar ledgers are segregated from employee
            access unless explicitly permitted by the Shop Owner.
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-2">
          <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
            <Users className="w-4 h-4 text-amber-600" />
            <span>{isUr ? 'حاضری اور آڈٹ لاگز' : 'Attendance & Immutable Audit Logs'}</span>
          </div>
          <p className="text-xs text-slate-600 leading-relaxed">
            Employee check-in and check-out events store authoritative UTC timestamps displayed accurately in
            Asia/Karachi (PKT) time. Owner attendance corrections require an explicit reason and write an immutable
            audit entry for accountability.
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-2">
          <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
            <ShieldCheck className="w-4 h-4 text-amber-600" />
            <span>{isUr ? 'تصاویر، بیک اپ اور رابطہ' : 'Cloud Storage & Support'}</span>
          </div>
          <p className="text-xs text-slate-600 leading-relaxed">
            Product photos, garment designs, and shop logos are stored securely in Firebase Storage under each
            shop&apos;s scoped path. Shop Owners can download full JSON backups anytime. Support inquiries: 03028808901.
          </p>
        </div>
      </div>
    </div>
  );
}
