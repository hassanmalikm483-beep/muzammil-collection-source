import React, { useState } from 'react';
import { Check, Copy, ExternalLink, PackageCheck, ShieldCheck, Smartphone, Store } from 'lucide-react';

const SHORT_DESC =
  'Complete Multi-Shop Clothing Marketplace, POS, AI Smart Stock, Delivery, Returns & 2% Commission System.';

const FULL_DESC = `MUZAMMIL COLLECTION — Multi-Shop Clothing Marketplace, Retail POS & AI Smart Stock Platform.

Key Capabilities:
• Multi-Shop Fashion Marketplace: Independent clothing boutiques register, configure store profiles, QR links, return policies, delivery fees, and publish verified catalogs after Super Admin approval.
• Customer Shopping & Custom Tailoring: Unified multi-shop cart with independent store checkout, Easypaisa payment proof uploads (03028808901 · Hassan Ayoub), verified reviews, return/exchange tracking, and custom clothing price quotes.
• AI Smart Stock Add (Photo / Video / Voice): Catalog suits rapidly via camera, shelf videos, or Urdu/Hindi/English voice commands with strict manual stock count verification.
• Offline-Capable POS & Thermal Printing: 58mm/80mm Web Bluetooth ESC/POS thermal receipts, A4/A5 PDF invoices, barcode scanning, customer Udhaar ledgers, promotional PNG poster generator, and transparent 2% delivered commission accounting.

Created by Malik Hassan Ayub (HASAN AYUB).`;

export const AppStoreGuideView: React.FC = () => {
  const [copiedKey, setCopiedKey] = useState('');

  const copyText = (key: string, val: string) => {
    void navigator.clipboard?.writeText(val);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(''), 1800);
  };

  return (
    <div className="max-w-5xl mx-auto space-y-5 text-[#10182D] text-xs">
      <div className="bg-[#10182D] text-white rounded-2xl p-5 flex items-center justify-between">
        <div>
          <h1 className="text-xl font-black text-[#F5D77F] flex items-center gap-2">
            <Store className="w-5 h-5" /> Uptodown Store Listing & Android APK Guide
          </h1>
          <p className="text-slate-300 text-xs mt-1">
            Official publishing details, Android APK build guide, and store-ready descriptions for MUZAMMIL COLLECTION
          </p>
        </div>
        <img src="/logo-192.webp" alt="Logo" className="w-12 h-12 rounded-xl border border-[#D6AF37]/40" />
      </div>

      {/* Uptodown Listing Details */}
      <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-black">1. Ready-to-Publish Uptodown Store Listing</h2>
          <span className="px-2.5 py-1 rounded bg-emerald-100 text-emerald-800 font-bold">
            Category: Shopping / Business & POS
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
            <span className="text-[11px] font-bold text-slate-500">App Name</span>
            <p className="font-bold text-sm mt-0.5">MUZAMMIL COLLECTION</p>
          </div>
          <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
            <span className="text-[11px] font-bold text-slate-500">Suggested Android Package ID</span>
            <p className="font-mono font-bold text-sm mt-0.5">com.muzammilcollection.app</p>
          </div>
          <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 sm:col-span-2">
            <div className="flex justify-between items-center mb-1">
              <span className="text-[11px] font-bold text-slate-500">Short Description</span>
              <button
                type="button"
                onClick={() => copyText('short', SHORT_DESC)}
                className="px-2 py-1 rounded bg-white border border-slate-300 font-bold flex items-center gap-1"
              >
                {copiedKey === 'short' ? <Check className="w-3 h-3 text-emerald-600" /> : <Copy className="w-3 h-3" />}
                {copiedKey === 'short' ? 'Copied' : 'Copy'}
              </button>
            </div>
            <p className="text-slate-700">{SHORT_DESC}</p>
          </div>
          <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 sm:col-span-2">
            <div className="flex justify-between items-center mb-1">
              <span className="text-[11px] font-bold text-slate-500">Full Description</span>
              <button
                type="button"
                onClick={() => copyText('full', FULL_DESC)}
                className="px-2 py-1 rounded bg-white border border-slate-300 font-bold flex items-center gap-1"
              >
                {copiedKey === 'full' ? <Check className="w-3 h-3 text-emerald-600" /> : <Copy className="w-3 h-3" />}
                {copiedKey === 'full' ? 'Copied' : 'Copy All'}
              </button>
            </div>
            <pre className="whitespace-pre-wrap font-sans text-slate-700 leading-relaxed">{FULL_DESC}</pre>
          </div>
        </div>

        <div className="flex flex-wrap gap-2 text-[11px]">
          {[
            'Clothing Marketplace',
            'Fashion POS',
            'AI Smart Stock',
            'Urdu Voice Inventory',
            'Thermal Receipt Printer',
            'Multi-Shop Storefront',
          ].map((tag) => (
            <span key={tag} className="px-2.5 py-1 rounded-md bg-slate-100 border border-slate-200 font-semibold">
              #{tag}
            </span>
          ))}
        </div>
      </div>

      {/* Android APK Generation Guide (Mobile & PC Compatible) */}
      <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-3">
        <h2 className="text-base font-black flex items-center gap-2">
          <Smartphone className="w-5 h-5 text-[#A8821A]" /> 2. Build Signed Android APK (Phone & Cloud Method)
        </h2>
        <p className="text-slate-600 leading-relaxed">
          MUZAMMIL COLLECTION is built as a Progressive Web App (PWA) with a complete{' '}
          <code className="bg-slate-100 px-1 rounded">manifest.json</code> and Service Worker (
          <code className="bg-slate-100 px-1 rounded">sw.js</code>), so Android users can install it directly
          OR generate a signed Play Store / Uptodown APK/AAB bundle from your Android phone browser without a computer:
        </p>

        <ol className="list-decimal pl-5 space-y-2 text-slate-700">
          <li>
            <strong>Publish or Host the Built App URL:</strong> Ensure your app is accessible at its HTTPS URL (with valid SSL and{' '}
            <code className="bg-slate-100 px-1 rounded">/manifest.json</code>).
          </li>
          <li>
            <strong>Direct Mobile Install (Instant PWA App):</strong> Open the app URL in Chrome on Android, tap the{' '}
            <strong>Install MUZAMMIL COLLECTION</strong> button or Chrome Menu → <em>Install app</em>.
          </li>
          <li>
            <strong>Generate Signed APK from Android Phone (PWABuilder):</strong> Visit{' '}
            <a
              href="https://www.pwabuilder.com"
              target="_blank"
              rel="noopener noreferrer"
              className="text-blue-700 underline font-bold inline-flex items-center gap-0.5"
            >
              pwabuilder.com <ExternalLink className="w-3 h-3" />
            </a>{' '}
            on your phone, enter your published app HTTPS URL, choose <strong>Package for Stores → Android</strong>,
            set Package ID <code className="bg-slate-100 px-1 rounded">com.muzammilcollection.app</code>, and download
            the signed <code className="bg-slate-100 px-1 rounded">.apk</code> + keystore ZIP cleanly.
          </li>
          <li>
            <strong>Submit to Uptodown:</strong> Upload the signed APK, app icon (<code className="bg-slate-100 px-1 rounded">/logo-192.webp</code>),
            screenshots, and the copied Uptodown description above inside the Uptodown Developers console.
          </li>
        </ol>

        <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 flex items-start gap-2.5 text-emerald-900">
          <PackageCheck className="w-5 h-5 shrink-0 mt-0.5" />
          <div>
            <strong>Security & Backup Note:</strong> Always retain a copy of your Android signing keystore and
            use <strong>Super Admin → Backups</strong> to export full JSON + SHA-256 verified snapshots before publishing updates.
          </div>
        </div>
      </div>
    </div>
  );
};
