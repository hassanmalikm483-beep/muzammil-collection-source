import crypto from 'node:crypto';

export interface KarachiStamp {
  txDate: string; // YYYY-MM-DD
  txTime: string; // HH:mm:ss
  txDay: number;
  txMonth: number;
  txYear: number;
  txDayName: string;
  isoKarachi: string;
}

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'] as const;

export function getDayName(yyyyMmDd: string): string {
  const parts = yyyyMmDd.split('-');
  if (parts.length !== 3) return '';
  const y = Number(parts[0]);
  const m = Number(parts[1]);
  const d = Number(parts[2]);
  if (!Number.isInteger(y) || !Number.isInteger(m) || !Number.isInteger(d)) return '';
  const utc = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
  if (Number.isNaN(utc.getTime())) return '';
  return WEEKDAYS[utc.getUTCDay()];
}

export function isValidSupportedDate(yyyyMmDd: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(yyyyMmDd)) return false;
  const [y, m, d] = yyyyMmDd.split('-').map(Number);
  if (y < 2026 || y > 3000 || m < 1 || m > 12 || d < 1 || d > 31) return false;
  const utc = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
  return utc.getUTCFullYear() === y && utc.getUTCMonth() === m - 1 && utc.getUTCDate() === d;
}

export function formatDDMMYYYY(yyyyMmDd: string): string {
  const parts = yyyyMmDd.split('-');
  if (parts.length !== 3) return yyyyMmDd;
  return `${parts[2]}-${parts[1]}-${parts[0]}`;
}

export function getKarachiNow(date: Date = new Date()): KarachiStamp {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Karachi',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).formatToParts(date);

  const map: Record<string, string> = {};
  for (const p of parts) {
    if (p.type !== 'literal') {
      map[p.type] = p.value;
    }
  }

  const year = Number(map.year);
  const month = Number(map.month);
  const day = Number(map.day);
  const hour = map.hour === '24' ? '00' : map.hour;
  const txDate = `${map.year}-${map.month}-${map.day}`;
  const txTime = `${hour}:${map.minute}:${map.second}`;

  return {
    txDate,
    txTime,
    txDay: day,
    txMonth: month,
    txYear: year,
    txDayName: getDayName(txDate),
    isoKarachi: `${txDate}T${txTime}+05:00`,
  };
}

export function getStampForDate(requestedDate?: string | null): KarachiStamp {
  const now = getKarachiNow();
  if (!requestedDate || typeof requestedDate !== 'string' || !requestedDate.trim()) {
    return now;
  }
  const clean = requestedDate.trim();
  if (!isValidSupportedDate(clean)) {
    throw new Error('Date must be valid and between 01-01-2026 and 31-12-3000.');
  }
  const [y, m, d] = clean.split('-').map(Number);
  return {
    txDate: clean,
    txTime: now.txTime,
    txDay: d,
    txMonth: m,
    txYear: y,
    txDayName: getDayName(clean),
    isoKarachi: `${clean}T${now.txTime}+05:00`,
  };
}

export function resolveDateFilter(
  preset?: string,
  startDate?: string,
  endDate?: string,
  year?: number
): { startDate?: string; endDate?: string; year?: number } {
  const now = getKarachiNow();
  const todayUtc = new Date(Date.UTC(now.txYear, now.txMonth - 1, now.txDay, 12, 0, 0));
  const fmt = (d: Date) =>
    `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;

  if (preset === 'today') {
    return { startDate: now.txDate, endDate: now.txDate };
  }
  if (preset === 'yesterday') {
    const y = new Date(todayUtc);
    y.setUTCDate(y.getUTCDate() - 1);
    const ys = fmt(y);
    return { startDate: ys, endDate: ys };
  }
  if (preset === 'this_week') {
    const dow = todayUtc.getUTCDay(); // 0=Sun..6=Sat
    const diffToMon = dow === 0 ? 6 : dow - 1;
    const mon = new Date(todayUtc);
    mon.setUTCDate(mon.getUTCDate() - diffToMon);
    const sun = new Date(mon);
    sun.setUTCDate(sun.getUTCDate() + 6);
    return { startDate: fmt(mon), endDate: fmt(sun) };
  }
  if (preset === 'this_month') {
    const mm = String(now.txMonth).padStart(2, '0');
    const lastDay = new Date(Date.UTC(now.txYear, now.txMonth, 0, 12, 0, 0));
    return { startDate: `${now.txYear}-${mm}-01`, endDate: fmt(lastDay) };
  }
  if (preset === 'this_year') {
    return { year: now.txYear };
  }
  if (preset === 'custom' && startDate && endDate) {
    return { startDate, endDate };
  }
  return {
    startDate: startDate && isValidSupportedDate(startDate) ? startDate : undefined,
    endDate: endDate && isValidSupportedDate(endDate) ? endDate : undefined,
    year: year && year >= 2026 && year <= 3000 ? year : undefined,
  };
}

export function generateTxId(prefix = 'TXN'): string {
  const { txDate } = getKarachiNow();
  const compact = txDate.replace(/-/g, '');
  const rand = crypto.randomBytes(3).toString('hex').toUpperCase();
  return `${prefix}-${compact}-${rand}`;
}

export function generateId(): string {
  return crypto.randomUUID();
}
