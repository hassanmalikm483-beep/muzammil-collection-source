import type { Language, WorldLanguageMeta } from '../types';
import { getCountryByCallingCode, getCountryByIso } from './worldCountries';

export const WORLD_LANGUAGES: WorldLanguageMeta[] = [
  { code: 'en', name: 'English', nativeName: 'English', dir: 'ltr', countryAssociations: ['United States', 'United Kingdom', 'Pakistan', 'UAE', 'Global'], samplePreview: 'Welcome back to MUZAMMIL COLLECTION', enabled: true },
  { code: 'ur', name: 'Urdu', nativeName: 'اردو', dir: 'rtl', countryAssociations: ['Pakistan', 'India', 'UAE', 'Saudi Arabia'], samplePreview: 'مزمل کلیکشن میں خوش آمدید', enabled: true },
  { code: 'ar', name: 'Arabic', nativeName: 'العربية', dir: 'rtl', countryAssociations: ['UAE', 'Qatar', 'Kuwait', 'Oman', 'Bahrain', 'Egypt', 'Jordan'], samplePreview: 'مرحباً بكم في مزمل كوليكشن', enabled: true },
  { code: 'ar-SA', name: 'Arabic (Saudi Arabia)', nativeName: 'العربية (السعودية)', dir: 'rtl', countryAssociations: ['Saudi Arabia'], samplePreview: 'أهلاً وسهلاً في متجر مزمل كوليكشن', enabled: true },
  { code: 'hi', name: 'Hindi', nativeName: 'हिन्दी', dir: 'ltr', countryAssociations: ['India', 'Nepal', 'Fiji'], samplePreview: 'मुज़म्मिल कलेक्शन में आपका स्वागत है', enabled: true },
  { code: 'bn', name: 'Bengali', nativeName: 'বাংলা', dir: 'ltr', countryAssociations: ['Bangladesh', 'India'], samplePreview: 'মুজাম্মিল কালেকশনে স্বাগতম', enabled: true },
  { code: 'pa', name: 'Punjabi', nativeName: 'ਪੰਜਾਬੀ / پنجابی', dir: 'ltr', countryAssociations: ['Pakistan', 'India', 'Canada', 'United Kingdom'], samplePreview: 'ਮੁਜ਼ੱਮਿਲ ਕਲੈਕਸ਼ਨ ਵਿੱਚ ਜੀ ਆਇਆਂ ਨੂੰ', enabled: true },
  { code: 'ps', name: 'Pashto', nativeName: 'پښتو', dir: 'rtl', countryAssociations: ['Afghanistan', 'Pakistan'], samplePreview: 'مزمل کلیکشن ته ښه راغلاست', enabled: true },
  { code: 'fa', name: 'Persian / Farsi', nativeName: 'فارسی', dir: 'rtl', countryAssociations: ['Iran', 'Afghanistan', 'Tajikistan'], samplePreview: 'به مجموعه مزمل خوش آمدید', enabled: true },
  { code: 'tr', name: 'Turkish', nativeName: 'Türkçe', dir: 'ltr', countryAssociations: ['Turkey', 'Cyprus', 'Germany'], samplePreview: 'MUZAMMIL COLLECTION mağazasına hoş geldiniz', enabled: true },
  { code: 'zh-CN', name: 'Chinese (Simplified)', nativeName: '简体中文', dir: 'ltr', countryAssociations: ['China', 'Singapore', 'Malaysia'], samplePreview: '欢迎来到 MUZAMMIL COLLECTION', enabled: true },
  { code: 'zh-TW', name: 'Chinese (Traditional)', nativeName: '繁體中文', dir: 'ltr', countryAssociations: ['Taiwan', 'Hong Kong', 'Macau'], samplePreview: '歡迎來到 MUZAMMIL COLLECTION', enabled: true },
  { code: 'ja', name: 'Japanese', nativeName: '日本語', dir: 'ltr', countryAssociations: ['Japan'], samplePreview: 'MUZAMMIL COLLECTIONへようこそ', enabled: true },
  { code: 'ko', name: 'Korean', nativeName: '한국어', dir: 'ltr', countryAssociations: ['South Korea'], samplePreview: 'MUZAMMIL COLLECTION에 오신 것을 환영합니다', enabled: true },
  { code: 'fr', name: 'French', nativeName: 'Français', dir: 'ltr', countryAssociations: ['France', 'Canada', 'Belgium', 'Switzerland', 'Morocco'], samplePreview: 'Bienvenue chez MUZAMMIL COLLECTION', enabled: true },
  { code: 'de', name: 'German', nativeName: 'Deutsch', dir: 'ltr', countryAssociations: ['Germany', 'Austria', 'Switzerland'], samplePreview: 'Willkommen bei MUZAMMIL COLLECTION', enabled: true },
  { code: 'es', name: 'Spanish', nativeName: 'Español', dir: 'ltr', countryAssociations: ['Spain', 'Mexico', 'Argentina', 'Colombia', 'United States'], samplePreview: 'Bienvenido a MUZAMMIL COLLECTION', enabled: true },
  { code: 'pt', name: 'Portuguese', nativeName: 'Português', dir: 'ltr', countryAssociations: ['Portugal', 'Brazil', 'Angola', 'Mozambique'], samplePreview: 'Bem-vindo à MUZAMMIL COLLECTION', enabled: true },
  { code: 'it', name: 'Italian', nativeName: 'Italiano', dir: 'ltr', countryAssociations: ['Italy', 'Switzerland', 'San Marino'], samplePreview: 'Benvenuto in MUZAMMIL COLLECTION', enabled: true },
  { code: 'ru', name: 'Russian', nativeName: 'Русский', dir: 'ltr', countryAssociations: ['Russia', 'Kazakhstan', 'Kyrgyzstan', 'Uzbekistan'], samplePreview: 'Добро пожаловать в MUZAMMIL COLLECTION', enabled: true },
  { code: 'id', name: 'Indonesian', nativeName: 'Bahasa Indonesia', dir: 'ltr', countryAssociations: ['Indonesia'], samplePreview: 'Selamat datang di MUZAMMIL COLLECTION', enabled: true },
  { code: 'ms', name: 'Malay', nativeName: 'Bahasa Melayu', dir: 'ltr', countryAssociations: ['Malaysia', 'Brunei', 'Singapore'], samplePreview: 'Selamat datang ke MUZAMMIL COLLECTION', enabled: true },
  { code: 'th', name: 'Thai', nativeName: 'ไทย', dir: 'ltr', countryAssociations: ['Thailand'], samplePreview: 'ยินดีต้อนรับสู่ MUZAMMIL COLLECTION', enabled: true },
  { code: 'vi', name: 'Vietnamese', nativeName: 'Tiếng Việt', dir: 'ltr', countryAssociations: ['Vietnam'], samplePreview: 'Chào mừng đến với MUZAMMIL COLLECTION', enabled: true },
  { code: 'ta', name: 'Tamil', nativeName: 'தமிழ்', dir: 'ltr', countryAssociations: ['India', 'Sri Lanka', 'Singapore', 'Malaysia'], samplePreview: 'முஸம்மில் கலெக்ஷனுக்கு வரவேற்கிறோம்', enabled: true },
  { code: 'te', name: 'Telugu', nativeName: 'తెలుగు', dir: 'ltr', countryAssociations: ['India'], samplePreview: 'ముజమ్మిల్ కలెక్షన్‌కు స్వాగతం', enabled: true },
  { code: 'si', name: 'Sinhala', nativeName: 'සිංහල', dir: 'ltr', countryAssociations: ['Sri Lanka'], samplePreview: 'මුසම්මිල් කලෙක්ෂන් වෙත සාදරයෙන් පිළිගනිමු', enabled: true },
  { code: 'ne', name: 'Nepali', nativeName: 'नेपाली', dir: 'ltr', countryAssociations: ['Nepal', 'Bhutan'], samplePreview: 'मुजम्मिल कलेक्सनमा स्वागत छ', enabled: true },
  { code: 'prs', name: 'Dari', nativeName: 'دری', dir: 'rtl', countryAssociations: ['Afghanistan'], samplePreview: 'به مجموعه مزمل خوش آمدید', enabled: true },
  { code: 'ku', name: 'Kurdish', nativeName: 'کوردی / Kurdî', dir: 'rtl', countryAssociations: ['Iraq', 'Turkey', 'Syria', 'Iran'], samplePreview: 'بەخێربێیت بۆ موزممیل کۆلێکشن', enabled: true },
  { code: 'nl', name: 'Dutch', nativeName: 'Nederlands', dir: 'ltr', countryAssociations: ['Netherlands', 'Belgium', 'Suriname'], samplePreview: 'Welkom bij MUZAMMIL COLLECTION', enabled: true },
  { code: 'pl', name: 'Polish', nativeName: 'Polski', dir: 'ltr', countryAssociations: ['Poland'], samplePreview: 'Witamy w MUZAMMIL COLLECTION', enabled: true },
  { code: 'el', name: 'Greek', nativeName: 'Ελληνικά', dir: 'ltr', countryAssociations: ['Greece', 'Cyprus'], samplePreview: 'Καλώς ήρθατε στο MUZAMMIL COLLECTION', enabled: true },
  { code: 'he', name: 'Hebrew', nativeName: 'עברית', dir: 'rtl', countryAssociations: [], samplePreview: 'ברוכים הבאים ל-MUZAMMIL COLLECTION', enabled: true },
  { code: 'sv', name: 'Swedish', nativeName: 'Svenska', dir: 'ltr', countryAssociations: ['Sweden', 'Finland'], samplePreview: 'Välkommen till MUZAMMIL COLLECTION', enabled: true },
  { code: 'no', name: 'Norwegian', nativeName: 'Norsk', dir: 'ltr', countryAssociations: ['Norway'], samplePreview: 'Velkommen til MUZAMMIL COLLECTION', enabled: true },
  { code: 'da', name: 'Danish', nativeName: 'Dansk', dir: 'ltr', countryAssociations: ['Denmark', 'Greenland', 'Faroe Islands'], samplePreview: 'Velkommen til MUZAMMIL COLLECTION', enabled: true },
  { code: 'fi', name: 'Finnish', nativeName: 'Suomi', dir: 'ltr', countryAssociations: ['Finland'], samplePreview: 'Tervetuloa MUZAMMIL COLLECTION -kauppaan', enabled: true },
  { code: 'uk', name: 'Ukrainian', nativeName: 'Українська', dir: 'ltr', countryAssociations: ['Ukraine'], samplePreview: 'Ласкаво просимо до MUZAMMIL COLLECTION', enabled: true },
  { code: 'sw', name: 'Swahili', nativeName: 'Kiswahili', dir: 'ltr', countryAssociations: ['Kenya', 'Tanzania', 'Uganda', 'Rwanda'], samplePreview: 'Karibu MUZAMMIL COLLECTION', enabled: true },
];

export const RTL_LANGUAGE_CODES = new Set<string>([
  'ur',
  'ar',
  'ar-SA',
  'ps',
  'fa',
  'prs',
  'ku',
  'he',
]);

let runtimeCustomLanguages: WorldLanguageMeta[] = [];
let runtimeEnabledCodes: string[] | null = null;

export function syncPlatformLanguageCatalog(
  enabledCodes?: string[] | null,
  customLanguages?: WorldLanguageMeta[] | null
): void {
  runtimeEnabledCodes =
    Array.isArray(enabledCodes) && enabledCodes.length > 0 ? enabledCodes : null;
  runtimeCustomLanguages = Array.isArray(customLanguages)
    ? customLanguages.map((c) => ({ ...c, isCustom: true, enabled: true }))
    : [];
}

export function getAllWorldLanguages(includeDisabled = false): WorldLanguageMeta[] {
  const combined = [...WORLD_LANGUAGES, ...runtimeCustomLanguages];
  if (includeDisabled || !runtimeEnabledCodes) {
    return combined;
  }
  const allowed = new Set(runtimeEnabledCodes);
  allowed.add('en'); // Always keep English accessible as safety fallback
  return combined.filter((l) => allowed.has(l.code) || l.isCustom);
}

export function getLanguageMeta(
  code?: string | null,
  customLanguages?: WorldLanguageMeta[]
): WorldLanguageMeta {
  const clean = (code || 'en').trim();
  const pool = [...WORLD_LANGUAGES, ...runtimeCustomLanguages, ...(customLanguages || [])];
  const exact = pool.find((l) => l.code.toLowerCase() === clean.toLowerCase());
  if (exact) return exact;
  const baseCode = clean.split('-')[0].toLowerCase();
  const baseMatch = pool.find((l) => l.code.toLowerCase() === baseCode);
  return baseMatch || WORLD_LANGUAGES[0];
}

export function isRtlLanguage(lang?: Language | string | null): boolean {
  if (!lang) return false;
  const clean = String(lang).trim();
  if (RTL_LANGUAGE_CODES.has(clean)) return true;
  const meta = getLanguageMeta(clean);
  return meta.dir === 'rtl';
}

export function getLanguageDirection(lang?: Language | string | null): 'rtl' | 'ltr' {
  return isRtlLanguage(lang) ? 'rtl' : 'ltr';
}

export function isSupportedLanguageCode(code?: string | null): boolean {
  if (!code) return false;
  const clean = code.trim().toLowerCase();
  return [...WORLD_LANGUAGES, ...runtimeCustomLanguages].some(
    (l) => l.code.toLowerCase() === clean
  );
}

export function getSuggestedLanguagesForCountry(
  isoOrCallingCode?: string | null
): WorldLanguageMeta[] {
  const country =
    getCountryByIso(isoOrCallingCode) || getCountryByCallingCode(isoOrCallingCode);
  const codes = country?.suggestedLanguages?.length
    ? country.suggestedLanguages
    : ['en', 'ur'];
  const allowed = new Set(getAllWorldLanguages(false).map((l) => l.code));
  const resolved: WorldLanguageMeta[] = [];
  for (const code of codes) {
    if (allowed.has(code)) {
      resolved.push(getLanguageMeta(code));
    }
  }
  if (!resolved.some((l) => l.code === 'en')) {
    resolved.push(getLanguageMeta('en'));
  }
  return resolved;
}

export function searchWorldLanguages(
  query: string,
  includeDisabled = false
): WorldLanguageMeta[] {
  const q = query.trim().toLowerCase();
  const base = getAllWorldLanguages(includeDisabled);
  if (!q) return base;
  return base.filter(
    (l) =>
      l.name.toLowerCase().includes(q) ||
      l.nativeName.toLowerCase().includes(q) ||
      l.code.toLowerCase().includes(q) ||
      l.countryAssociations.some((c) => c.toLowerCase().includes(q))
  );
}
