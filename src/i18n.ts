import type { Language } from './types';
import {
  EN_TRANSLATIONS,
  UR_TRANSLATIONS,
  type TranslationKey,
} from './lib/i18nLocales/baseEnUr';
import { MIDDLE_EAST_TRANSLATIONS } from './lib/i18nLocales/middleEastLanguages';
import { SOUTH_ASIA_TRANSLATIONS } from './lib/i18nLocales/southAsiaLanguages';
import { EAST_ASIA_AFRICA_TRANSLATIONS } from './lib/i18nLocales/eastAsiaAfricaLanguages';
import { EUROPE_TRANSLATIONS_A } from './lib/i18nLocales/europeLanguagesA';
import { EUROPE_TRANSLATIONS_B } from './lib/i18nLocales/europeLanguagesB';

export type { TranslationKey };
export { isRtlLanguage, getLanguageDirection } from './lib/worldLanguages';

export function formatPKR(amount: number | string | undefined | null): string {
  const num = Number(amount ?? 0);
  return `${num.toLocaleString('en-PK', { minimumFractionDigits: 0, maximumFractionDigits: 2 })} PKR`;
}

export const translations: Record<string, Record<TranslationKey, string>> = {
  en: EN_TRANSLATIONS,
  ur: UR_TRANSLATIONS,
  ...MIDDLE_EAST_TRANSLATIONS,
  ...SOUTH_ASIA_TRANSLATIONS,
  ...EAST_ASIA_AFRICA_TRANSLATIONS,
  ...EUROPE_TRANSLATIONS_A,
  ...EUROPE_TRANSLATIONS_B,
};

const customRuntimeTranslations: Record<string, Record<string, string>> = {};

export function registerCustomLanguageTranslations(
  code: string,
  dict?: Record<string, string> | null
): void {
  if (!code || !dict) return;
  customRuntimeTranslations[code] = { ...dict };
}

export function t(lang: Language | string, key: TranslationKey): string {
  const cleanLang = (lang || 'en').trim();
  const customMap = customRuntimeTranslations[cleanLang];
  if (customMap && customMap[key]) {
    return customMap[key];
  }
  const exactMap = translations[cleanLang];
  if (exactMap && exactMap[key]) {
    return exactMap[key];
  }
  const baseLang = cleanLang.split('-')[0];
  const baseMap = translations[baseLang];
  if (baseMap && baseMap[key]) {
    return baseMap[key];
  }
  return translations.en[key];
}
