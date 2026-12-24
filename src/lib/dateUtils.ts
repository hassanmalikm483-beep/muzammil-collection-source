import type { DatePreset, Language } from '../types';

export const MIN_YEAR = 2026;
export const MAX_YEAR = 3000;

export const ALL_SUPPORTED_YEARS: number[] = Array.from(
  { length: MAX_YEAR - MIN_YEAR + 1 },
  (_, idx) => MIN_YEAR + idx
);

const WEEKDAYS_EN = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'] as const;
const WEEKDAYS_UR = ['اتوار', 'پیر', 'منگل', 'بدھ', 'جمعرات', 'جمعہ', 'ہفتہ'] as const;

export function getKarachiTodayISO(): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Karachi',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());
  const map: Record<string, string> = {};
  for (const p of parts) {
    if (p.type !== 'literal') map[p.type] = p.value;
  }
  const iso = `${map.year}-${map.month}-${map.day}`;
  if (iso < '2026-01-01') return '2026-01-01';
  if (iso > '3000-12-31') return '3000-12-31';
  return iso;
}

export function getKarachiCurrentYear(): number {
  const y = Number(getKarachiTodayISO().slice(0, 4));
  return Math.min(MAX_YEAR, Math.max(MIN_YEAR, y));
}

export function formatDDMMYYYY(yyyyMmDd?: string | null): string {
  if (!yyyyMmDd) return '-';
  const clean = String(yyyyMmDd).trim();
  const parts = clean.split('-');
  if (parts.length !== 3) return clean;
  return `${parts[2]}-${parts[1]}-${parts[0]}`;
}

export function getWeekdayName(yyyyMmDd?: string | null, lang: Language = 'en'): string {
  if (!yyyyMmDd || !/^\d{4}-\d{2}-\d{2}$/.test(yyyyMmDd)) return '';
  const [y, m, d] = yyyyMmDd.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
  if (Number.isNaN(dt.getTime())) return '';
  const dow = dt.getUTCDay();
  return lang === 'ur' ? WEEKDAYS_UR[dow] : WEEKDAYS_EN[dow];
}

export function formatDateWithDay(yyyyMmDd?: string | null, lang: Language = 'en'): string {
  if (!yyyyMmDd) return '-';
  const ddmmyyyy = formatDDMMYYYY(yyyyMmDd);
  const day = getWeekdayName(yyyyMmDd, lang);
  return day ? `${ddmmyyyy} (${day})` : ddmmyyyy;
}

export function buildDateFilterQuery(params: {
  preset?: DatePreset;
  startDate?: string;
  endDate?: string;
  year?: number | null;
}): URLSearchParams {
  const sp = new URLSearchParams();
  if (params.preset && params.preset !== 'all') {
    sp.set('datePreset', params.preset);
  }
  if (params.preset === 'custom') {
    if (params.startDate) sp.set('startDate', params.startDate);
    if (params.endDate) sp.set('endDate', params.endDate);
  }
  if (params.year && (!params.preset || params.preset === 'all')) {
    sp.set('year', String(params.year));
  }
  return sp;
}
