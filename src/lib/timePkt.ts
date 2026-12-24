import type { DatePreset } from '../types';

export const PKT_TIMEZONE = 'Asia/Karachi';

const WEEKDAYS_EN = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'] as const;

export function getUtcIsoNow(): string {
  return new Date().toISOString();
}

export interface KarachiParts {
  isoDate: string; // YYYY-MM-DD
  timeStr: string; // HH:mm:ss
  day: number;
  month: number;
  year: number;
  dayName: string;
  pktDisplay: string;
}

export function formatUtcToKarachi(dateInput: unknown = new Date()): KarachiParts {
  let dt: Date;
  if (dateInput instanceof Date) {
    dt = dateInput;
  } else if (typeof dateInput === 'string' || typeof dateInput === 'number') {
    dt = new Date(dateInput);
  } else if (dateInput && typeof dateInput === 'object') {
    const obj = dateInput as { toMillis?: () => number; seconds?: number; nanoseconds?: number };
    if (typeof obj.toMillis === 'function') {
      dt = new Date(obj.toMillis());
    } else if (typeof obj.seconds === 'number') {
      dt = new Date(obj.seconds * 1000 + Math.floor((obj.nanoseconds || 0) / 1e6));
    } else {
      dt = new Date();
    }
  } else {
    dt = new Date();
  }
  const validDt = Number.isNaN(dt.getTime()) ? new Date() : dt;

  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: PKT_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).formatToParts(validDt);

  const m: Record<string, string> = {};
  for (const p of parts) {
    if (p.type !== 'literal') m[p.type] = p.value;
  }
  const hr = m.hour === '24' ? '00' : m.hour;
  const isoDate = `${m.year}-${m.month}-${m.day}`;
  const timeStr = `${hr}:${m.minute}:${m.second}`;
  const year = Number(m.year);
  const month = Number(m.month);
  const day = Number(m.day);
  const dow = new Date(Date.UTC(year, month - 1, day, 12, 0, 0)).getUTCDay();
  const dayName = WEEKDAYS_EN[dow] || '';

  return {
    isoDate,
    timeStr,
    day,
    month,
    year,
    dayName,
    pktDisplay: `${day.toString().padStart(2, '0')}-${month.toString().padStart(2, '0')}-${year} ${timeStr} PKT`,
  };
}

export function resolveKarachiDateRange(
  preset: DatePreset,
  customStart?: string,
  customEnd?: string,
  year?: number | null
): { startDate: string | null; endDate: string | null } {
  const today = formatUtcToKarachi(new Date()).isoDate;
  if (preset === 'today') {
    return { startDate: today, endDate: today };
  }
  if (preset === 'yesterday') {
    const dt = new Date(`${today}T12:00:00Z`);
    dt.setUTCDate(dt.getUTCDate() - 1);
    const y = dt.toISOString().slice(0, 10);
    return { startDate: y, endDate: y };
  }
  if (preset === 'this_week') {
    const dt = new Date(`${today}T12:00:00Z`);
    const dow = dt.getUTCDay(); // 0=Sun..6=Sat -> start Monday
    const diff = dow === 0 ? 6 : dow - 1;
    dt.setUTCDate(dt.getUTCDate() - diff);
    return { startDate: dt.toISOString().slice(0, 10), endDate: today };
  }
  if (preset === 'this_month') {
    return { startDate: `${today.slice(0, 7)}-01`, endDate: today };
  }
  if (preset === 'this_year') {
    const yr = today.slice(0, 4);
    return { startDate: `${yr}-01-01`, endDate: `${yr}-12-31` };
  }
  if (preset === 'custom') {
    return {
      startDate: customStart || null,
      endDate: customEnd || null,
    };
  }
  if (year && year >= 2026 && year <= 3000) {
    return { startDate: `${year}-01-01`, endDate: `${year}-12-31` };
  }
  return { startDate: null, endDate: null };
}

export function isDateInRange(
  txDate: string | undefined,
  range: { startDate: string | null; endDate: string | null }
): boolean {
  if (!txDate) return false;
  if (range.startDate && txDate < range.startDate) return false;
  if (range.endDate && txDate > range.endDate) return false;
  return true;
}
