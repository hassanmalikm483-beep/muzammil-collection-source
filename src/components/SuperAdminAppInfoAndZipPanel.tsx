import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  Archive,
  CalendarClock,
  CheckCircle2,
  Clock,
  Download,
  History,
  Info,
  Lock,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import { auth } from '../lib/firebase';
import { isPrimarySuperAdminUser } from '../lib/firebaseAuthShop';
import type { User } from '../types';

interface AppMetadataPayload {
  appName: string;
  originalCreationIso: string;
  creationVerified: boolean;
  creationSource: string;
  lockedByEmail: string;
  lockedAtUtc: string;
  lastMajorUpgradeDate: string;
  lastCodeUpdateDate: string;
  currentVersion: string;
  updatedAtUtc: string;
}

interface EarliestRecordItem {
  label: string;
  iso: string;
  source: string;
}

interface ZipSummaryPayload {
  ready: boolean;
  filename: string;
  version: string;
  sizeBytes: number;
  fileCount: number;
  updatedAtUtc: string;
  lastGeneratedAtUtc: string;
  generationStatus: string;
  note: string;
}

interface ZipHistoryItem {
  id: string;
  version: string;
  filename: string;
  sizeBytes: number;
  fileCount: number;
  action: string;
  status: string;
  errorMessage: string;
  actorEmail: string;
  createdAtUtc: string;
}

interface AppMetadataApiResponse {
  isPrimarySuperAdmin: boolean;
  metadata: AppMetadataPayload;
  earliestVerifiableRecords: {
    verifiedOriginAvailable: boolean;
    reason: string;
    backupSnapshotPresent: boolean;
    backupFilename: string;
    records: EarliestRecordItem[];
  };
  currentZip: ZipSummaryPayload;
  history: ZipHistoryItem[];
}

export interface PktBreakdownAndAge {
  dateLabel: string;
  timeLabel: string;
  weekday: string;
  month: string;
  year: number;
  totalDays: number;
  totalMonths: number;
  years: number;
  months: number;
  days: number;
}

function getPktDateParts(date: Date): { year: number; month: number; day: number } {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Karachi',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  return {
    year: Number(parts.find((p) => p.type === 'year')?.value || date.getUTCFullYear()),
    month: Number(parts.find((p) => p.type === 'month')?.value || date.getUTCMonth() + 1),
    day: Number(parts.find((p) => p.type === 'day')?.value || date.getUTCDate()),
  };
}

export function computePktBreakdownAndAge(iso: string, nowMs: number = Date.now()): PktBreakdownAndAge | null {
  const origin = new Date(iso);
  if (Number.isNaN(origin.getTime())) return null;
  const now = new Date(nowMs);

  const dateLabel = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Karachi',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(origin);
  const timeLabel = `${new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Karachi',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  }).format(origin)} PKT (UTC+05:00)`;
  const weekday = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Karachi',
    weekday: 'long',
  }).format(origin);
  const month = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Karachi',
    month: 'long',
  }).format(origin);
  const originParts = getPktDateParts(origin);
  const nowParts = getPktDateParts(now);

  let years = nowParts.year - originParts.year;
  let months = nowParts.month - originParts.month;
  let days = nowParts.day - originParts.day;

  if (days < 0) {
    months -= 1;
    const prevMonthLastDay = new Date(Date.UTC(nowParts.year, nowParts.month - 1, 0)).getUTCDate();
    days += prevMonthLastDay;
  }
  if (months < 0) {
    years -= 1;
    months += 12;
  }
  if (years < 0) {
    years = 0;
    months = 0;
    days = 0;
  }

  const totalDays = Math.max(0, Math.floor((nowMs - origin.getTime()) / 86_400_000));
  const totalMonths = Math.max(0, years * 12 + months);

  return {
    dateLabel,
    timeLabel,
    weekday,
    month,
    year: originParts.year,
    totalDays,
    totalMonths,
    years,
    months,
    days,
  };
}

function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 B';
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB (${bytes.toLocaleString()} bytes)`;
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(1)} KB (${bytes.toLocaleString()} bytes)`;
  return `${bytes.toLocaleString()} bytes`;
}

function formatPktTimestamp(iso: string): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return `${new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Karachi',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  }).format(d)} PKT`;
}

interface SuperAdminAppInfoAndZipPanelProps {
  user: User;
  onNotify: (msg: string, type?: 'success' | 'error') => void;
}

export function SuperAdminAppInfoAndZipPanel({
  user,
  onNotify,
}: SuperAdminAppInfoAndZipPanelProps) {
  const isPrimary = isPrimarySuperAdminUser(user);
  const [data, setData] = useState<AppMetadataApiResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [nowMs, setNowMs] = useState(() => Date.now());

  const [lockIsoInput, setLockIsoInput] = useState('');
  const [lockSourceNote, setLockSourceNote] = useState('');
  const [locking, setLocking] = useState(false);

  const [generatingZip, setGeneratingZip] = useState(false);
  const [downloadingZip, setDownloadingZip] = useState(false);

  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  const loadMetadata = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const idToken = await auth.currentUser?.getIdToken(true);
      if (!idToken) throw new Error('Authenticated session required.');
      const resp = await fetch('/api/security/app-metadata', {
        headers: { Authorization: `Bearer ${idToken}` },
        cache: 'no-store',
      });
      const json = (await resp.json().catch(() => ({}))) as Partial<AppMetadataApiResponse> & { error?: string };
      if (!resp.ok) throw new Error(json.error || `HTTP ${resp.status}`);
      setData(json as AppMetadataApiResponse);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load application metadata.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadMetadata();
  }, [loadMetadata]);

  const activeOrigin = useMemo(() => {
    if (!data) return null;
    if (data.metadata.creationVerified && data.metadata.originalCreationIso) {
      return {
        isVerifiedOrigin: true,
        iso: data.metadata.originalCreationIso,
        label: 'Verified Permanent Original Creation Timestamp',
      };
    }
    const earliest = data.earliestVerifiableRecords.records[0];
    if (earliest) {
      return {
        isVerifiedOrigin: false,
        iso: earliest.iso,
        label: `Earliest Verifiable Backup Record (${earliest.label})`,
      };
    }
    return null;
  }, [data]);

  const ageBreakdown = useMemo(() => {
    if (!activeOrigin) return null;
    return computePktBreakdownAndAge(activeOrigin.iso, nowMs);
  }, [activeOrigin, nowMs]);

  const handleLockCreationDate = async (e: FormEvent) => {
    e.preventDefault();
    if (!isPrimary || !lockIsoInput.trim() || !lockSourceNote.trim()) return;
    setLocking(true);
    try {
      const idToken = await auth.currentUser?.getIdToken(true);
      if (!idToken) throw new Error('Authenticated session required.');
      const parsed = new Date(lockIsoInput.includes('T') && !/[zZ]|[+-]\d\d:\d\d$/.test(lockIsoInput)
        ? `${lockIsoInput}:00+05:00`
        : lockIsoInput);
      if (Number.isNaN(parsed.getTime())) {
        throw new Error('Please choose a valid date and time.');
      }
      const resp = await fetch('/api/security/app-metadata/lock-creation-date', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${idToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          isoTimestamp: parsed.toISOString(),
          sourceNote: lockSourceNote.trim(),
        }),
      });
      const json = (await resp.json().catch(() => ({}))) as { error?: string };
      if (!resp.ok) throw new Error(json.error || `HTTP ${resp.status}`);
      onNotify('Original creation date permanently locked and verified.', 'success');
      setLockIsoInput('');
      setLockSourceNote('');
      await loadMetadata();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to lock creation date.', 'error');
    } finally {
      setLocking(false);
    }
  };

  const handleGenerateFreshZip = async () => {
    if (!isPrimary) return;
    setGeneratingZip(true);
    try {
      const idToken = await auth.currentUser?.getIdToken(true);
      if (!idToken) throw new Error('Authenticated session required.');
      const resp = await fetch('/api/security/export-source-zip/regenerate', {
        method: 'POST',
        headers: { Authorization: `Bearer ${idToken}` },
      });
      const json = (await resp.json().catch(() => ({}))) as {
        error?: string;
        currentZip?: ZipSummaryPayload;
      };
      if (!resp.ok) throw new Error(json.error || `HTTP ${resp.status}`);
      onNotify(
        `Fresh source code ZIP generated (${json.currentZip?.fileCount || 0} files).`,
        'success'
      );
      await loadMetadata();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'ZIP generation failed.', 'error');
      await loadMetadata();
    } finally {
      setGeneratingZip(false);
    }
  };

  const handleDownloadLatestZip = async () => {
    if (!isPrimary) return;
    setDownloadingZip(true);
    try {
      const idToken = await auth.currentUser?.getIdToken(true);
      if (!idToken) throw new Error('Authenticated session required.');
      const resp = await fetch('/api/security/export-source-zip', {
        headers: { Authorization: `Bearer ${idToken}` },
        cache: 'no-store',
      });
      const contentType = resp.headers.get('content-type') || '';
      if (!resp.ok || !contentType.includes('zip')) {
        const json = (await resp.json().catch(() => ({}))) as { error?: string };
        throw new Error(json.error || `Download failed (HTTP ${resp.status})`);
      }
      const blob = await resp.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = data?.currentZip.filename || 'Muzammil-Collection-Final-Complete-Source-Code.zip';
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
      onNotify('Latest complete source code ZIP downloaded.', 'success');
      await loadMetadata();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to download source code ZIP.', 'error');
    } finally {
      setDownloadingZip(false);
    }
  };

  if (loading && !data) {
    return (
      <div className="p-8 rounded-2xl bg-white border border-slate-200 text-center text-sm text-slate-600">
        <RefreshCw className="w-5 h-5 animate-spin mx-auto mb-2 text-[#D4AF37]" />
        Loading Application Information &amp; ZIP History...
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {error && (
        <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-medium">
          {error}
        </div>
      )}

      {/* Card 1: Application Information & Creation History */}
      <div className="rounded-2xl bg-white border border-slate-200 shadow-sm overflow-hidden">
        <div className="px-5 py-4 bg-gradient-to-r from-[#0B1220] via-[#131C30] to-[#0B1220] text-white flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <CalendarClock className="w-5 h-5 text-[#D4AF37]" />
            <div>
              <h2 className="text-base font-extrabold tracking-wide">
                Application Information &amp; Creation History
              </h2>
              <p className="text-[11px] text-[#F6E27A]/90">
                Permanent App Identity, Age Counter (PKT UTC+05:00) &amp; Upgrade Log
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            {data?.metadata.creationVerified ? (
              <span className="px-2.5 py-1 rounded-full bg-emerald-500/20 border border-emerald-400/40 text-emerald-200 text-[11px] font-bold inline-flex items-center gap-1">
                <Lock className="w-3 h-3" />
                Verified &amp; Locked
              </span>
            ) : (
              <span className="px-2.5 py-1 rounded-full bg-amber-500/20 border border-amber-400/40 text-amber-200 text-[11px] font-bold inline-flex items-center gap-1">
                <AlertTriangle className="w-3 h-3" />
                Original Creation Date Not Verified
              </span>
            )}
            <button
              type="button"
              onClick={() => void loadMetadata()}
              className="p-2 rounded-lg bg-white/10 hover:bg-white/20 text-[#F6E27A] cursor-pointer"
              title="Refresh Metadata"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>

        <div className="p-5 space-y-5">
          {data && (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
                <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200">
                  <div className="text-[11px] font-semibold text-slate-500 uppercase tracking-wide">
                    Application Name
                  </div>
                  <div className="mt-1 text-sm font-extrabold text-[#0B1220]">
                    {data.metadata.appName}
                  </div>
                </div>
                <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200">
                  <div className="text-[11px] font-semibold text-slate-500 uppercase tracking-wide">
                    Current App Version
                  </div>
                  <div className="mt-1 text-sm font-extrabold text-[#0B1220] tabular-nums">
                    v{data.metadata.currentVersion}
                  </div>
                </div>
                <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200">
                  <div className="text-[11px] font-semibold text-slate-500 uppercase tracking-wide">
                    Last Major Upgrade Date
                  </div>
                  <div className="mt-1 text-sm font-extrabold text-[#0B1220] tabular-nums">
                    {data.metadata.lastMajorUpgradeDate}
                  </div>
                </div>
                <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200">
                  <div className="text-[11px] font-semibold text-slate-500 uppercase tracking-wide">
                    Last Code Update Date
                  </div>
                  <div className="mt-1 text-sm font-extrabold text-[#0B1220] tabular-nums">
                    {data.metadata.lastCodeUpdateDate}
                  </div>
                </div>
              </div>

              {/* Creation Timestamp & Live Age Breakdown */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
                <div className="p-3.5 rounded-xl bg-[#FDFBF3] border border-[#D4AF37]/40">
                  <div className="text-[11px] font-semibold text-[#7A5E14] uppercase tracking-wide">
                    Original Creation Date
                  </div>
                  <div className="mt-1 text-sm font-extrabold text-[#0B1220]">
                    {data.metadata.creationVerified && ageBreakdown
                      ? ageBreakdown.dateLabel
                      : 'Original Creation Date Not Verified'}
                  </div>
                </div>
                <div className="p-3.5 rounded-xl bg-[#FDFBF3] border border-[#D4AF37]/40">
                  <div className="text-[11px] font-semibold text-[#7A5E14] uppercase tracking-wide">
                    Original Creation Time
                  </div>
                  <div className="mt-1 text-sm font-extrabold text-[#0B1220]">
                    {data.metadata.creationVerified && ageBreakdown
                      ? ageBreakdown.timeLabel
                      : 'Not Verified (PKT UTC+05:00)'}
                  </div>
                </div>
                <div className="p-3.5 rounded-xl bg-[#FDFBF3] border border-[#D4AF37]/40">
                  <div className="text-[11px] font-semibold text-[#7A5E14] uppercase tracking-wide">
                    Day / Month / Year
                  </div>
                  <div className="mt-1 text-sm font-extrabold text-[#0B1220]">
                    {data.metadata.creationVerified && ageBreakdown
                      ? `${ageBreakdown.weekday} • ${ageBreakdown.month} ${ageBreakdown.year}`
                      : ageBreakdown
                        ? `Earliest Backup: ${ageBreakdown.weekday}, ${ageBreakdown.month} ${ageBreakdown.year}`
                        : '—'}
                  </div>
                </div>
                <div className="p-3.5 rounded-xl bg-[#FDFBF3] border border-[#D4AF37]/40">
                  <div className="text-[11px] font-semibold text-[#7A5E14] uppercase tracking-wide inline-flex items-center gap-1">
                    <Clock className="w-3 h-3" />
                    {data.metadata.creationVerified
                      ? 'Current App Age'
                      : 'Age Since Earliest Backup'}
                  </div>
                  <div className="mt-1 text-sm font-extrabold text-[#0B1220] tabular-nums">
                    {ageBreakdown
                      ? `${ageBreakdown.years} Years, ${ageBreakdown.months} Months, ${ageBreakdown.days} Days`
                      : '—'}
                  </div>
                </div>
              </div>

              {ageBreakdown && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between">
                    <span className="text-xs font-semibold text-slate-600">
                      {data.metadata.creationVerified
                        ? 'Total Days Since Original Creation'
                        : 'Total Days Since Earliest Verifiable Record'}
                    </span>
                    <span className="text-base font-extrabold text-[#0B1220] tabular-nums">
                      {ageBreakdown.totalDays.toLocaleString()} days
                    </span>
                  </div>
                  <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between">
                    <span className="text-xs font-semibold text-slate-600">
                      {data.metadata.creationVerified
                        ? 'Total Months Since Creation'
                        : 'Total Months Since Earliest Verifiable Record'}
                    </span>
                    <span className="text-base font-extrabold text-[#0B1220] tabular-nums">
                      {ageBreakdown.years} yrs / {ageBreakdown.totalMonths} mos
                    </span>
                  </div>
                </div>
              )}

              {/* Locked confirmation or honest unverified evidence */}
              {data.metadata.creationVerified ? (
                <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 space-y-1">
                  <div className="font-bold flex items-center gap-1.5">
                    <CheckCircle2 className="w-4 h-4 text-emerald-700" />
                    Permanently Verified &amp; Immutable Original Creation Record
                  </div>
                  <p>Source: {data.metadata.creationSource}</p>
                  <p className="text-emerald-800/80">
                    Locked by {data.metadata.lockedByEmail || 'Primary Super Admin'} on{' '}
                    {formatPktTimestamp(data.metadata.lockedAtUtc)}. This timestamp cannot be modified.
                  </p>
                </div>
              ) : (
                <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 space-y-3">
                  <div className="flex items-start gap-2 text-xs text-amber-950">
                    <Info className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                    <div>
                      <div className="font-bold">
                        Original Creation Date Not Verified — No Date Invented
                      </div>
                      <p className="mt-0.5 text-amber-900/90">
                        {data.earliestVerifiableRecords.reason} Below are the earliest verifiable local
                        backup records preserved in this workspace for reference only.
                      </p>
                    </div>
                  </div>
                  {data.earliestVerifiableRecords.records.length > 0 && (
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-xs border border-amber-200 bg-white rounded-lg overflow-hidden">
                        <thead className="bg-amber-100/70 text-amber-950 font-bold">
                          <tr>
                            <th className="px-3 py-2">Record</th>
                            <th className="px-3 py-2">PKT Timestamp</th>
                            <th className="px-3 py-2">Verification Source</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-amber-100 text-slate-700">
                          {data.earliestVerifiableRecords.records.map((rec) => (
                            <tr key={rec.label}>
                              <td className="px-3 py-2 font-semibold text-slate-900">{rec.label}</td>
                              <td className="px-3 py-2 tabular-nums">{formatPktTimestamp(rec.iso)}</td>
                              <td className="px-3 py-2 text-slate-500 break-all">{rec.source}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}

                  {isPrimary && (
                    <form
                      onSubmit={handleLockCreationDate}
                      className="pt-3 border-t border-amber-200/80 space-y-3"
                    >
                      <div className="text-xs font-bold text-[#0B1220] flex items-center gap-1.5">
                        <Lock className="w-3.5 h-3.5 text-[#7A5E14]" />
                        Primary Super Admin Only: Permanently Lock Verified Original Creation Date (One-Time)
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <label className="block text-[11px] font-semibold text-slate-700">
                          Verified Original Date &amp; Time (PKT)
                          <input
                            type="datetime-local"
                            required
                            value={lockIsoInput}
                            onChange={(e) => setLockIsoInput(e.target.value)}
                            className="mt-1 w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-xs text-slate-900"
                          />
                        </label>
                        <label className="block text-[11px] font-semibold text-slate-700">
                          Verification Source Note (e.g. Firebase Console / First Receipt)
                          <input
                            type="text"
                            required
                            minLength={5}
                            maxLength={300}
                            placeholder="Verified from original project creation log"
                            value={lockSourceNote}
                            onChange={(e) => setLockSourceNote(e.target.value)}
                            className="mt-1 w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-xs text-slate-900"
                          />
                        </label>
                      </div>
                      <button
                        type="submit"
                        disabled={locking}
                        className="px-4 py-2 rounded-lg bg-[#0B1220] hover:bg-[#1A243A] text-[#F6E27A] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                      >
                        <ShieldCheck className="w-3.5 h-3.5" />
                        <span>{locking ? 'Locking Permanently...' : 'Lock Original Creation Date Forever'}</span>
                      </button>
                    </form>
                  )}
                </div>
              )}
            </>
          )}
        </div>
      </div>

      {/* Card 2: Latest Source Code ZIP Export & History */}
      <div className="rounded-2xl bg-white border border-slate-200 shadow-sm overflow-hidden">
        <div className="px-5 py-4 bg-gradient-to-r from-[#0B1220] via-[#131C30] to-[#0B1220] text-white flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <Archive className="w-5 h-5 text-[#D4AF37]" />
            <div>
              <h2 className="text-base font-extrabold tracking-wide">
                Complete Source Code ZIP Export &amp; History
              </h2>
              <p className="text-[11px] text-[#F6E27A]/90">
                Primary Super Admin Only — Clean, Secret-Scanned Source Archive
              </p>
            </div>
          </div>
          {isPrimary && (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={generatingZip}
                onClick={() => void handleGenerateFreshZip()}
                className="px-3.5 py-2 rounded-lg bg-white/10 hover:bg-white/20 text-[#F6E27A] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${generatingZip ? 'animate-spin' : ''}`} />
                <span>{generatingZip ? 'Generating...' : 'Generate Fresh ZIP'}</span>
              </button>
              <button
                type="button"
                disabled={downloadingZip || !data?.currentZip.ready}
                onClick={() => void handleDownloadLatestZip()}
                className="px-3.5 py-2 rounded-lg bg-[#D4AF37] hover:brightness-105 text-[#050608] text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <Download className="w-3.5 h-3.5" />
                <span>{downloadingZip ? 'Preparing...' : 'Download Latest ZIP'}</span>
              </button>
            </div>
          )}
        </div>

        <div className="p-5 space-y-4">
          <div className="p-3.5 rounded-xl bg-sky-50 border border-sky-200 text-xs text-sky-950 flex items-start gap-2">
            <Info className="w-4 h-4 text-sky-700 shrink-0 mt-0.5" />
            <span>
              <strong>Important Notice:</strong> This Source Code ZIP contains application code and
              config only — it is <strong>NOT a Firebase business-data backup</strong>. Excludes
              secrets, <code className="px-1 bg-sky-100 rounded">.env</code>, local databases,
              backups, and <code className="px-1 bg-sky-100 rounded">node_modules</code>.
            </span>
          </div>

          {!isPrimary && (
            <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-700 flex items-center gap-2">
              <Lock className="w-4 h-4 text-slate-500" />
              <span>ZIP generation and download controls are restricted to the Primary Super Admin.</span>
            </div>
          )}

          {data && (
            <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                <div className="text-[11px] font-semibold text-slate-500">Version</div>
                <div className="mt-0.5 text-sm font-extrabold text-[#0B1220] tabular-nums">
                  v{data.currentZip.version}
                </div>
              </div>
              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                <div className="text-[11px] font-semibold text-slate-500">Status</div>
                <div className="mt-0.5 text-sm font-extrabold text-emerald-700 uppercase">
                  {data.currentZip.generationStatus}
                </div>
              </div>
              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                <div className="text-[11px] font-semibold text-slate-500">File Count</div>
                <div className="mt-0.5 text-sm font-extrabold text-[#0B1220] tabular-nums">
                  {data.currentZip.fileCount ? data.currentZip.fileCount.toLocaleString() : '—'}
                </div>
              </div>
              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                <div className="text-[11px] font-semibold text-slate-500">Archive Size</div>
                <div className="mt-0.5 text-xs font-extrabold text-[#0B1220] tabular-nums">
                  {formatBytes(data.currentZip.sizeBytes)}
                </div>
              </div>
              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 col-span-2 lg:col-span-1">
                <div className="text-[11px] font-semibold text-slate-500">Last Updated (PKT)</div>
                <div className="mt-0.5 text-xs font-bold text-[#0B1220]">
                  {formatPktTimestamp(data.currentZip.lastGeneratedAtUtc || data.currentZip.updatedAtUtc)}
                </div>
              </div>
            </div>
          )}

          {/* History Table */}
          <div className="space-y-2">
            <h3 className="text-xs font-extrabold text-[#0B1220] uppercase tracking-wide flex items-center gap-1.5">
              <History className="w-3.5 h-3.5 text-[#7A5E14]" />
              ZIP Generation &amp; Download History
            </h3>
            {!data || data.history.length === 0 ? (
              <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-500 text-center">
                No ZIP generation or download events recorded yet.
              </div>
            ) : (
              <div className="overflow-x-auto rounded-xl border border-slate-200">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-100 text-slate-700 font-bold">
                    <tr>
                      <th className="px-3 py-2">Action</th>
                      <th className="px-3 py-2">Status</th>
                      <th className="px-3 py-2">Version</th>
                      <th className="px-3 py-2">Files</th>
                      <th className="px-3 py-2">Size</th>
                      <th className="px-3 py-2">Actor</th>
                      <th className="px-3 py-2">Time (PKT)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {data.history.map((row) => (
                      <tr key={row.id} className="hover:bg-slate-50">
                        <td className="px-3 py-2 font-semibold capitalize text-slate-900">
                          {row.action}
                        </td>
                        <td className="px-3 py-2">
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                              row.status === 'success'
                                ? 'bg-emerald-100 text-emerald-800'
                                : 'bg-rose-100 text-rose-800'
                            }`}
                          >
                            {row.status}
                          </span>
                          {row.errorMessage && (
                            <div className="text-[10px] text-rose-700 mt-0.5 max-w-[220px] truncate">
                              {row.errorMessage}
                            </div>
                          )}
                        </td>
                        <td className="px-3 py-2 tabular-nums">v{row.version}</td>
                        <td className="px-3 py-2 tabular-nums">{row.fileCount || '—'}</td>
                        <td className="px-3 py-2 tabular-nums whitespace-nowrap">
                          {formatBytes(row.sizeBytes)}
                        </td>
                        <td className="px-3 py-2 text-slate-600">{row.actorEmail || '—'}</td>
                        <td className="px-3 py-2 text-slate-600 whitespace-nowrap">
                          {formatPktTimestamp(row.createdAtUtc)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
