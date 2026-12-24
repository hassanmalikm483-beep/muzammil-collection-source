import { useEffect, useState } from 'react';
import { doc, getDoc, onSnapshot, setDoc, type Unsubscribe } from 'firebase/firestore';
import { db } from '../lib/firebase';
import { getUtcIsoNow } from '../lib/timePkt';
import type { User } from '../types';

export const BISMILLAH_ARABIC = 'بِسْمِ اللّٰهِ الرَّحْمٰنِ الرَّحِيْمِ';

export const DUROOD_IBRAHIM_LINE_1 =
  'اَللّٰهُمَّ صَلِّ عَلٰى مُحَمَّدٍ وَعَلٰى آلِ مُحَمَّدٍ كَمَا صَلَّيْتَ عَلٰى إِبْرَاهِيمَ وَعَلٰى آلِ إِبْرَاهِيمَ إِنَّكَ حَمِيدٌ مَجِيدٌ';

export const DUROOD_IBRAHIM_LINE_2 =
  'اَللّٰهُمَّ بَارِكْ عَلٰى مُحَمَّدٍ وَعَلٰى آلِ مُحَمَّدٍ كَمَا بَارَكْتَ عَلٰى إِبْرَاهِيمَ وَعَلٰى آلِ إِبْرَاهِيمَ إِنَّكَ حَمِيدٌ مَجِيدٌ';

export const OFFICIAL_DEVELOPER_CREDIT = 'Credit by Malik Hassan Ayub';

export interface PlatformBrandingSettings {
  id: 'branding';
  showBismillahDurood: boolean;
  updatedAtUtc: string;
  updatedByUid?: string;
  updatedByName?: string;
}

export const DEFAULT_BRANDING_SETTINGS: PlatformBrandingSettings = {
  id: 'branding',
  showBismillahDurood: true,
  updatedAtUtc: '',
};

export interface PlatformStorageSettings {
  id: 'storage';
  maxProductImageMb: number;
  maxProductVideoMb: number;
  maxDocumentMb: number;
  updatedAtUtc: string;
  updatedByUid?: string;
  updatedByName?: string;
}

export const DEFAULT_STORAGE_SETTINGS: PlatformStorageSettings = {
  id: 'storage',
  maxProductImageMb: 2,
  maxProductVideoMb: 20,
  maxDocumentMb: 5,
  updatedAtUtc: '',
};

export function subscribePlatformBrandingSettings(
  onUpdate: (settings: PlatformBrandingSettings) => void
): Unsubscribe {
  try {
    return onSnapshot(
      doc(db, 'platform_settings', 'branding'),
      (snap) => {
        if (!snap.exists()) {
          onUpdate(DEFAULT_BRANDING_SETTINGS);
          return;
        }
        const raw = snap.data() as Partial<PlatformBrandingSettings>;
        onUpdate({
          id: 'branding',
          showBismillahDurood: raw.showBismillahDurood !== false,
          updatedAtUtc: String(raw.updatedAtUtc || ''),
          updatedByUid: raw.updatedByUid,
          updatedByName: raw.updatedByName,
        });
      },
      () => onUpdate(DEFAULT_BRANDING_SETTINGS)
    );
  } catch {
    onUpdate(DEFAULT_BRANDING_SETTINGS);
    return () => {};
  }
}

export async function savePlatformBrandingSettings(
  actor: User,
  showBismillahDurood: boolean
): Promise<PlatformBrandingSettings> {
  const payload: PlatformBrandingSettings = {
    id: 'branding',
    showBismillahDurood: Boolean(showBismillahDurood),
    updatedAtUtc: getUtcIsoNow(),
    updatedByUid: actor.id,
    updatedByName: actor.name,
  };
  await setDoc(doc(db, 'platform_settings', 'branding'), payload, { merge: true });
  return payload;
}

export async function fetchPlatformStorageSettings(): Promise<PlatformStorageSettings> {
  try {
    const snap = await getDoc(doc(db, 'platform_settings', 'storage'));
    if (!snap.exists()) return DEFAULT_STORAGE_SETTINGS;
    const raw = snap.data() as Partial<PlatformStorageSettings>;
    return {
      id: 'storage',
      maxProductImageMb: Math.max(1, Math.min(20, Number(raw.maxProductImageMb) || 2)),
      maxProductVideoMb: Math.max(5, Math.min(100, Number(raw.maxProductVideoMb) || 20)),
      maxDocumentMb: Math.max(1, Math.min(25, Number(raw.maxDocumentMb) || 5)),
      updatedAtUtc: String(raw.updatedAtUtc || ''),
      updatedByUid: raw.updatedByUid,
      updatedByName: raw.updatedByName,
    };
  } catch {
    return DEFAULT_STORAGE_SETTINGS;
  }
}

export async function savePlatformStorageSettings(
  actor: User,
  next: Pick<PlatformStorageSettings, 'maxProductImageMb' | 'maxProductVideoMb' | 'maxDocumentMb'>
): Promise<PlatformStorageSettings> {
  const payload: PlatformStorageSettings = {
    id: 'storage',
    maxProductImageMb: Math.max(1, Math.min(20, Math.round(Number(next.maxProductImageMb) || 2))),
    maxProductVideoMb: Math.max(5, Math.min(100, Math.round(Number(next.maxProductVideoMb) || 20))),
    maxDocumentMb: Math.max(1, Math.min(25, Math.round(Number(next.maxDocumentMb) || 5))),
    updatedAtUtc: getUtcIsoNow(),
    updatedByUid: actor.id,
    updatedByName: actor.name,
  };
  await setDoc(doc(db, 'platform_settings', 'storage'), payload, { merge: true });
  return payload;
}

interface BismillahDuroodBannerProps {
  variant?: 'splash' | 'home' | 'compact';
  enabled?: boolean;
  className?: string;
}

export function BismillahDuroodBanner({
  variant = 'home',
  enabled = true,
  className = '',
}: BismillahDuroodBannerProps) {
  const [liveEnabled, setLiveEnabled] = useState(enabled);

  useEffect(() => {
    setLiveEnabled(enabled);
  }, [enabled]);

  useEffect(() => {
    if (variant === 'splash') return;
    return subscribePlatformBrandingSettings((cfg) => {
      setLiveEnabled(cfg.showBismillahDurood);
    });
  }, [variant]);

  if (!liveEnabled) return null;

  if (variant === 'splash') {
    return (
      <section
        dir="rtl"
        lang="ar"
        aria-label="Bismillah and Durood Shareef"
        className={`w-full max-w-2xl mx-auto rounded-2xl border border-[#D4AF37]/45 bg-[#0D1419]/90 p-1.5 shadow-lg ${className}`}
        style={{
          fontFamily:
            "'Amiri', 'Noto Naskh Arabic', 'Traditional Arabic', 'Scheherazade New', 'Arabic Typesetting', serif",
        }}
      >
        <div className="rounded-xl border border-[#D4AF37]/25 bg-gradient-to-br from-[#10201C]/80 via-[#0C1219]/90 to-[#19160E]/80 px-4 sm:px-6 py-4 sm:py-5 text-center space-y-2.5">
          <p className="text-[19px] sm:text-[22px] md:text-[24px] font-bold leading-[2] text-[#F6E27A] tracking-normal">
            {BISMILLAH_ARABIC}
          </p>
          <div className="flex items-center justify-center gap-2.5 w-36 mx-auto" aria-hidden="true">
            <span className="h-px flex-1 bg-gradient-to-r from-transparent to-[#D4AF37]/50" />
            <span className="w-1.5 h-1.5 rotate-45 bg-[#D4AF37]/80" />
            <span className="h-px flex-1 bg-gradient-to-l from-transparent to-[#D4AF37]/50" />
          </div>
          <div className="space-y-1.5 text-[15.5px] sm:text-[17.5px] md:text-[19px] leading-[2.2] text-[#FFF4CC] px-1">
            <p className="break-words">{DUROOD_IBRAHIM_LINE_1}</p>
            <p className="break-words">{DUROOD_IBRAHIM_LINE_2}</p>
          </div>
        </div>
      </section>
    );
  }

  return (
    <section
      dir="rtl"
      lang="ar"
      aria-label="Bismillah and Durood Shareef"
      className={`rounded-2xl border border-[#C9A43B]/45 bg-gradient-to-br from-[#FBF8EE] via-[#F7F3E6] to-[#EDF4EF] p-1.5 shadow-sm ${className}`}
      style={{
        fontFamily:
          "'Amiri', 'Noto Naskh Arabic', 'Traditional Arabic', 'Scheherazade New', 'Arabic Typesetting', serif",
      }}
    >
      <div className="rounded-xl border border-[#0F5132]/15 bg-white/60 px-4 sm:px-7 py-4 sm:py-5 text-center space-y-2.5">
        <p className="text-[20px] sm:text-[23px] md:text-[25px] font-bold leading-[2] text-[#0F4C3A] tracking-normal">
          {BISMILLAH_ARABIC}
        </p>
        <div className="flex items-center justify-center gap-2.5 w-40 mx-auto" aria-hidden="true">
          <span className="h-px flex-1 bg-gradient-to-r from-transparent to-[#B89020]/55" />
          <span className="w-1.5 h-1.5 rotate-45 bg-[#B89020]" />
          <span className="h-px flex-1 bg-gradient-to-l from-transparent to-[#B89020]/55" />
        </div>
        <div className="space-y-2 text-[16px] sm:text-[18px] md:text-[20px] font-medium leading-[2.25] text-[#172B24] max-w-4xl mx-auto px-1">
          <p className="break-words">{DUROOD_IBRAHIM_LINE_1}</p>
          <p className="break-words">{DUROOD_IBRAHIM_LINE_2}</p>
        </div>
      </div>
    </section>
  );
}
