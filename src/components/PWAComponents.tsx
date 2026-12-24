import React, { useState } from 'react';
import { Download, Smartphone, WifiOff, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import type { Language } from '../types';

export const PWAInstallButton: React.FC<{ lang?: Language; compact?: boolean }> = ({
  lang = 'en',
  compact = false,
}) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={() => void install()}
        className="h-8 px-2.5 rounded-lg bg-[#0F172A] hover:bg-[#162038] border border-[#D4AF37]/40 text-[#D4AF37] text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
        title={lang === 'ur' ? 'ایپ انسٹال کریں' : 'Install App'}
      >
        <Download className="w-3.5 h-3.5" />
        <span>{compact ? (lang === 'ur' ? 'انسٹال' : 'Install') : lang === 'ur' ? 'ایپ انسٹال کریں' : 'Install App'}</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          className="h-8 px-2.5 rounded-lg border border-[#D4AF37]/40 bg-[#14171F] hover:bg-[#1E232F] text-xs font-semibold text-[#D4AF37] flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
        >
          <Smartphone className="w-3.5 h-3.5 text-[#D4AF37]" />
          <span>{lang === 'ur' ? 'ایپ انسٹال' : 'Install App'}</span>
        </button>

        {showIOSGuide && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
            <div className="w-full max-w-sm rounded-2xl bg-white border border-slate-200 p-6 shadow-xl text-xs space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="font-display text-base font-semibold text-[#090B10]">
                  Install MUZAMMIL COLLECTION
                </h3>
                <button type="button" onClick={() => setShowIOSGuide(false)} className="text-slate-500">
                  <X className="w-4 h-4" />
                </button>
              </div>
              <p className="text-slate-600 leading-relaxed">
                1. Tap the <strong>Share</strong> icon in Safari toolbar.
                <br />
                2. Scroll down and tap <strong>Add to Home Screen</strong>.
              </p>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="w-full h-9 rounded-lg bg-[#0F172A] text-[#D4AF37] font-semibold"
              >
                OK
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
};

export const OfflineIndicator: React.FC<{ lang?: Language }> = ({ lang = 'en' }) => {
  const isOnline = useOnlineStatus();
  if (isOnline) return null;

  return (
    <div className="fixed bottom-[calc(4.75rem+env(safe-area-inset-bottom))] lg:bottom-5 start-4 z-50 flex items-center gap-2 rounded-xl bg-amber-600 px-3.5 py-2 text-xs font-semibold text-white shadow-lg border border-amber-400">
      <WifiOff className="w-3.5 h-3.5 shrink-0" />
      <span>
        {lang === 'ur'
          ? 'آف لائن موڈ — لائیو ڈیٹا کے لیے انٹرنیٹ سے منسلک ہوں'
          : 'Offline — Reconnect to sync live shop records'}
      </span>
    </div>
  );
};
