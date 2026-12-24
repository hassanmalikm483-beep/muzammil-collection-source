import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Cloud,
  Copy,
  Database,
  HardDrive,
  RefreshCw,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import { auth } from '../lib/firebase';
import { isPrimarySuperAdminUser } from '../lib/firebaseAuthShop';
import { formatUtcToKarachi } from '../lib/timePkt';
import type { User } from '../types';

type StorageProviderId = 'firebase' | 'cloudflare_r2' | 'backblaze_b2' | 'supabase';

interface StorageProviderReport {
  provider: StorageProviderId;
  displayName: string;
  enabled: boolean;
  priority: number;
  configured: boolean;
  reachable: boolean;
  status: 'live' | 'not_configured' | 'bucket_missing' | 'auth_error' | 'unreachable';
  statusMessageEn: string;
  statusMessageUr: string;
  httpStatus: number | null;
  egressNoteEn: string;
  egressNoteUr: string;
  setupEnvVars: string[];
  freeStorageLimitBytes: number;
  configuredMaxStorageBytes: number;
  effectiveMaxStorageBytes: number;
  storedBytes: number;
  availableBytes: number;
  fileCount: number;
  monthlyUploadsBytes: number;
  monthlyDownloadsBytes: number;
  monthlyUploadsCount: number;
  monthlyDownloadsCount: number;
  failedUploadsCount: number;
  dedupSavedBytes: number;
  paidUpgradeApproved: boolean;
  estimatedMonthlyOverageUsd: number;
  estimatedMonthlyOveragePkr: number;
  withinFreeTier: boolean;
  backupStats: {
    verifiedCount: number;
    pendingCount: number;
    failedCount: number;
  };
}

interface StoredFileItem {
  id: string;
  provider: StorageProviderId;
  shop_id: string;
  category: string;
  original_filename: string;
  mime_type: string;
  size_bytes: number;
  sha256: string;
  visibility: string;
  backup_status: string;
  backup_provider: string;
  created_at_utc: string;
}

interface StorageAuditItem {
  id: string;
  event_type: string;
  provider: string;
  severity: string;
  title_en: string;
  title_ur: string;
  message_en: string;
  message_ur: string;
  created_at_utc: string;
}

interface StorageDashboardResponse {
  ok: boolean;
  monthKey: string;
  checkedAtUtc: string;
  billingProtection: {
    freePlansOnlyByDefault: boolean;
    autoPaidUpgradeDisabled: boolean;
    approxUsdToPkrRate: number;
  };
  totals: {
    storedBytes: number;
    fileCount: number;
    monthlyUploadsBytes: number;
    monthlyDownloadsBytes: number;
    failedUploadsCount: number;
    dedupSavedBytes: number;
    estimatedMonthlyOveragePkr: number;
    liveProvidersCount: number;
    liveAvailableBytes: number;
  };
  providers: StorageProviderReport[];
  recentFiles: StoredFileItem[];
  recentLogs: StorageAuditItem[];
}

function formatBytes(bytes: number): string {
  const safe = Math.max(0, Number(bytes) || 0);
  if (safe < 1024) return `${safe} B`;
  if (safe < 1024 * 1024) return `${(safe / 1024).toFixed(1)} KB`;
  if (safe < 1024 * 1024 * 1024) return `${(safe / (1024 * 1024)).toFixed(2)} MB`;
  return `${(safe / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

function statusBadgeClass(status: StorageProviderReport['status']): string {
  switch (status) {
    case 'live':
      return 'bg-emerald-100 text-emerald-900 border-emerald-200';
    case 'bucket_missing':
      return 'bg-amber-100 text-amber-900 border-amber-200';
    case 'auth_error':
    case 'unreachable':
      return 'bg-rose-100 text-rose-900 border-rose-200';
    default:
      return 'bg-slate-100 text-slate-700 border-slate-200';
  }
}

function statusLabel(status: StorageProviderReport['status']): string {
  switch (status) {
    case 'live':
      return 'Live / فعال';
    case 'bucket_missing':
      return 'Bucket Missing / بکٹ غیر فعال';
    case 'auth_error':
      return 'Auth Error / چابی غلط';
    case 'unreachable':
      return 'Unreachable / رابطہ ناکام';
    default:
      return 'Not Configured / غیر کنفیگرڈ';
  }
}

interface SuperAdminStoragePanelProps {
  user: User;
  onNotify: (msg: string, type?: 'success' | 'error') => void;
}

export function SuperAdminStoragePanel({ user, onNotify }: SuperAdminStoragePanelProps) {
  const isPrimary = isPrimarySuperAdminUser(user);
  const [data, setData] = useState<StorageDashboardResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busyKey, setBusyKey] = useState('');

  const loadStatus = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const token = await auth.currentUser?.getIdToken();
      if (!token) {
        setError('Sign in again to inspect multi-cloud storage.\nاسٹوریج دیکھنے کے لیے دوبارہ لاگ اِن کریں۔');
        return;
      }
      const resp = await fetch('/api/storage/status', {
        headers: { Authorization: `Bearer ${token}` },
      });
      const json = (await resp.json().catch(() => ({}))) as StorageDashboardResponse & { error?: string };
      if (!resp.ok || !json.ok) {
        throw new Error(json.error || `HTTP ${resp.status}`);
      }
      setData(json);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load multi-cloud storage status.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadStatus();
  }, [loadStatus]);

  const handleProbe = async (provider: StorageProviderId) => {
    setBusyKey(`probe:${provider}`);
    try {
      const token = await auth.currentUser?.getIdToken();
      const resp = await fetch(`/api/storage/probe/${provider}`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token || ''}` },
      });
      const json = (await resp.json().catch(() => ({}))) as {
        ok?: boolean;
        probe?: { messageEn?: string; messageUr?: string; reachable?: boolean };
        error?: string;
      };
      if (!resp.ok) throw new Error(json.error || `HTTP ${resp.status}`);
      onNotify(
        `${json.probe?.messageEn || 'Probe completed.'}\n${json.probe?.messageUr || ''}`,
        json.probe?.reachable ? 'success' : 'error'
      );
      await loadStatus();
    } catch (err) {
      onNotify(
        `${err instanceof Error ? err.message : 'Probe failed.'}\nپرووائیڈر جانچ ناکام ہو گئی۔`,
        'error'
      );
    } finally {
      setBusyKey('');
    }
  };

  const handleToggleEnabled = async (p: StorageProviderReport) => {
    if (!isPrimary) return;
    setBusyKey(`toggle:${p.provider}`);
    try {
      const token = await auth.currentUser?.getIdToken();
      const resp = await fetch(`/api/storage/providers/${p.provider}`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token || ''}`,
        },
        body: JSON.stringify({
          enabled: !p.enabled,
          priority: p.priority,
          maxStorageBytes: p.configuredMaxStorageBytes,
        }),
      });
      const json = (await resp.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!resp.ok) throw new Error(json.error || `HTTP ${resp.status}`);
      onNotify(
        `${p.displayName} ${!p.enabled ? 'enabled' : 'paused'}.\n${p.displayName} کو ${!p.enabled ? 'فعال' : 'عارضی طور پر بند'} کر دیا گیا ہے۔`
      );
      await loadStatus();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to update provider.', 'error');
    } finally {
      setBusyKey('');
    }
  };

  const handleVerifyFile = async (file: StoredFileItem) => {
    setBusyKey(`verify:${file.id}`);
    try {
      const token = await auth.currentUser?.getIdToken();
      const resp = await fetch(`/api/storage/files/${encodeURIComponent(file.id)}/verify`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token || ''}` },
      });
      const json = (await resp.json().catch(() => ({}))) as {
        integrityVerified?: boolean;
        error?: string;
      };
      if (!resp.ok) throw new Error(json.error || `HTTP ${resp.status}`);
      onNotify(
        json.integrityVerified
          ? `SHA-256 verified for ${file.original_filename}.\nفائل کی درستگی کی تصدیق ہو گئی ہے۔`
          : `Checksum mismatch detected for ${file.original_filename}!\nفائل کے چیک سم میں فرق ملا ہے!`,
        json.integrityVerified ? 'success' : 'error'
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Integrity check failed.', 'error');
    } finally {
      setBusyKey('');
    }
  };

  const handleMigrateBackup = async (file: StoredFileItem, targetProvider: StorageProviderId) => {
    setBusyKey(`migrate:${file.id}`);
    try {
      const token = await auth.currentUser?.getIdToken();
      const resp = await fetch(`/api/storage/files/${encodeURIComponent(file.id)}/migrate`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token || ''}`,
        },
        body: JSON.stringify({ targetProvider }),
      });
      const json = (await resp.json().catch(() => ({}))) as { error?: string };
      if (!resp.ok) throw new Error(json.error || `HTTP ${resp.status}`);
      onNotify(
        `Verified backup copy created on ${targetProvider}. Original preserved.\nبیک اپ کاپی کی تصدیق ہو گئی ہے۔ اصل فائل محفوظ ہے۔`
      );
      await loadStatus();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Backup copy failed.', 'error');
    } finally {
      setBusyKey('');
    }
  };

  const liveAlternativeTargets = (data?.providers || []).filter((p) => p.configured && p.reachable);

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="rounded-2xl bg-[#090B10] border border-[#D4AF37]/40 p-5 text-white flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-xl bg-[#D4AF37]/15 border border-[#D4AF37]/40 flex items-center justify-center text-[#F6E27A]">
            <Cloud className="w-5 h-5" />
          </div>
          <div>
            <h2 className="font-display text-lg font-bold text-[#F6E27A]">
              Multi-Cloud Storage Manager
            </h2>
            <p className="text-xs text-slate-300">
              Cloudflare R2 · Backblaze B2 · Supabase Storage · Existing Firebase Storage — Free Tiers Only by Default
            </p>
            <p className="text-[11px] text-amber-200/90 mt-0.5" dir="rtl">
              ملٹی کلاؤڈ اسٹوریج مینیجر — تمام اعداد و شمار حقیقی ہیں؛ کوئی جعلی کنکشن یا پیڈ اپ گریڈ فعال نہیں کیا گیا۔
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => void loadStatus()}
          disabled={loading}
          className="h-9 px-3.5 rounded-lg bg-[#D4AF37] text-[#050608] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>Refresh Live Probes</span>
        </button>
      </div>

      {/* Billing Protection Notice */}
      <div className="rounded-xl bg-amber-50 border border-amber-200 p-4 text-xs text-amber-950 space-y-1">
        <div className="font-bold flex items-center gap-1.5">
          <ShieldCheck className="w-4 h-4 text-amber-700 shrink-0" />
          <span>Billing Protection Active — Free Plans Only by Default</span>
        </div>
        <p>
          Automatic paid upgrades are strictly disabled. Uploads pause safely if all authorized free storage capacity is exhausted.
          All credentials remain strictly server-side in environment secrets — never exposed to browser code.
          No provider is claimed as unlimited or permanently free.
        </p>
        <p dir="rtl" className="text-amber-900">
          خودکار پیڈ اپ گریڈ مکمل طور پر بند ہے، تمام خفیہ چابیاں صرف سرور پر محفوظ ہیں، اور مفت حد ختم ہونے پر اپ لوڈز محفوظ طریقے سے رک جائیں گے۔
        </p>
      </div>

      {error && (
        <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-medium whitespace-pre-line">
          {error}
        </div>
      )}

      {/* Totals */}
      {data && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
          <div className="bg-white border border-slate-200 rounded-xl p-3.5">
            <div className="text-slate-500 font-semibold">Live Providers</div>
            <div className="text-xl font-bold text-slate-900 mt-1 tabular-nums">
              {data.totals.liveProvidersCount} / {data.providers.length}
            </div>
            <div className="text-[11px] text-slate-500 mt-0.5">
              Available: {formatBytes(data.totals.liveAvailableBytes)}
            </div>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl p-3.5">
            <div className="text-slate-500 font-semibold">Tracked Stored Files</div>
            <div className="text-xl font-bold text-slate-900 mt-1 tabular-nums">
              {data.totals.fileCount}
            </div>
            <div className="text-[11px] text-slate-500 mt-0.5">
              Used: {formatBytes(data.totals.storedBytes)}
            </div>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl p-3.5">
            <div className="text-slate-500 font-semibold">Monthly Transfer ({data.monthKey})</div>
            <div className="text-sm font-bold text-slate-900 mt-1 tabular-nums">
              ↑ {formatBytes(data.totals.monthlyUploadsBytes)} · ↓ {formatBytes(data.totals.monthlyDownloadsBytes)}
            </div>
            <div className="text-[11px] text-rose-600 mt-0.5 tabular-nums">
              Failed uploads: {data.totals.failedUploadsCount}
            </div>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl p-3.5">
            <div className="text-slate-500 font-semibold">Est. Monthly Overage (PKR)</div>
            <div className="text-xl font-bold text-emerald-700 mt-1 tabular-nums">
              Rs. {data.totals.estimatedMonthlyOveragePkr.toLocaleString('en-PK')}
            </div>
            <div className="text-[11px] text-slate-500 mt-0.5">
              Dedup saved: {formatBytes(data.totals.dedupSavedBytes)}
            </div>
          </div>
        </div>
      )}

      {/* Provider Cards */}
      {data && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {data.providers.map((p) => {
            const pct = p.effectiveMaxStorageBytes > 0
              ? Math.min(100, Math.round((p.storedBytes / p.effectiveMaxStorageBytes) * 100))
              : 0;
            return (
              <div
                key={p.provider}
                className="bg-white border border-slate-200 rounded-2xl p-4 space-y-3 text-xs"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <div className="w-9 h-9 rounded-lg bg-slate-900 text-[#F6E27A] flex items-center justify-center shrink-0">
                      {p.provider === 'firebase' ? <Database className="w-4 h-4" /> : <HardDrive className="w-4 h-4" />}
                    </div>
                    <div>
                      <div className="font-bold text-slate-900 text-sm">
                        {p.displayName} <span className="text-[11px] font-normal text-slate-500">· Priority #{p.priority}</span>
                      </div>
                      <span className={`inline-flex items-center gap-1 mt-0.5 px-2 py-0.5 rounded border font-semibold text-[10px] ${statusBadgeClass(p.status)}`}>
                        {p.status === 'live' ? (
                          <CheckCircle2 className="w-3 h-3" />
                        ) : p.status === 'bucket_missing' ? (
                          <AlertTriangle className="w-3 h-3" />
                        ) : (
                          <XCircle className="w-3 h-3" />
                        )}
                        {statusLabel(p.status)}
                      </span>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={busyKey === `probe:${p.provider}`}
                      onClick={() => void handleProbe(p.provider)}
                      className="px-2.5 py-1 rounded-lg border border-slate-300 bg-slate-50 hover:bg-slate-100 font-semibold cursor-pointer disabled:opacity-50"
                    >
                      {busyKey === `probe:${p.provider}` ? 'Testing...' : 'Test Connection'}
                    </button>
                    {isPrimary && (
                      <button
                        type="button"
                        disabled={busyKey === `toggle:${p.provider}`}
                        onClick={() => void handleToggleEnabled(p)}
                        className={`px-2.5 py-1 rounded-lg font-semibold cursor-pointer disabled:opacity-50 ${
                          p.enabled ? 'bg-emerald-600 text-white' : 'bg-slate-200 text-slate-800'
                        }`}
                      >
                        {p.enabled ? 'Enabled' : 'Paused'}
                      </button>
                    )}
                  </div>
                </div>

                {/* Live honest status message */}
                <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200 space-y-0.5">
                  <div className="text-slate-800">{p.statusMessageEn}</div>
                  <div className="text-slate-600 text-[11px]" dir="rtl">{p.statusMessageUr}</div>
                </div>

                {/* Capacity bar */}
                <div className="space-y-1">
                  <div className="flex justify-between text-[11px] font-semibold text-slate-700 tabular-nums">
                    <span>Used: {formatBytes(p.storedBytes)} ({pct}%)</span>
                    <span>Cap: {formatBytes(p.effectiveMaxStorageBytes)} · Free: {formatBytes(p.availableBytes)}</span>
                  </div>
                  <div className="h-2 rounded-full bg-slate-100 overflow-hidden">
                    <div
                      className={`h-full rounded-full ${pct >= 90 ? 'bg-rose-500' : pct >= 70 ? 'bg-amber-500' : 'bg-emerald-500'}`}
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>

                {/* Real monthly metrics */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px] tabular-nums">
                  <div className="p-2 rounded bg-slate-50">
                    <div className="text-slate-500">Uploads / mo</div>
                    <div className="font-bold text-slate-900">{p.monthlyUploadsCount} ({formatBytes(p.monthlyUploadsBytes)})</div>
                  </div>
                  <div className="p-2 rounded bg-slate-50">
                    <div className="text-slate-500">Downloads / mo</div>
                    <div className="font-bold text-slate-900">{p.monthlyDownloadsCount} ({formatBytes(p.monthlyDownloadsBytes)})</div>
                  </div>
                  <div className="p-2 rounded bg-slate-50">
                    <div className="text-slate-500">Failed / Backups</div>
                    <div className="font-bold text-slate-900">{p.failedUploadsCount} fail · {p.backupStats.verifiedCount} ok</div>
                  </div>
                  <div className="p-2 rounded bg-slate-50">
                    <div className="text-slate-500">Est. Overage</div>
                    <div className={`font-bold ${p.withinFreeTier ? 'text-emerald-700' : 'text-rose-700'}`}>
                      Rs. {p.estimatedMonthlyOveragePkr.toLocaleString('en-PK')}
                    </div>
                  </div>
                </div>

                <div className="text-[11px] text-slate-600 space-y-0.5">
                  <div>{p.egressNoteEn}</div>
                  {!p.configured && (
                    <div className="font-mono text-[10px] text-slate-500 break-all">
                      Server env vars required: {p.setupEnvVars.join(', ')}
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Tracked Files + Verification & Safe Replication */}
      {data && (
        <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden text-xs">
          <div className="p-3.5 border-b border-slate-200 flex items-center justify-between">
            <h3 className="font-bold text-slate-900">
              Tracked Multi-Cloud Files ({data.recentFiles.length})
            </h3>
            <span className="text-[11px] text-slate-500">Originals are never deleted before backup verification</span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-[11px]">
              <thead className="bg-slate-900 text-[#F6E27A] uppercase">
                <tr>
                  <th className="py-2 px-3">File</th>
                  <th className="py-2 px-3">Provider</th>
                  <th className="py-2 px-3">Shop / Category</th>
                  <th className="py-2 px-3">Size</th>
                  <th className="py-2 px-3">Backup</th>
                  <th className="py-2 px-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.recentFiles.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-8 text-center text-slate-400">
                      No files uploaded through the multi-cloud manager yet. Existing Firebase files remain preserved.
                    </td>
                  </tr>
                ) : (
                  data.recentFiles.map((f) => {
                    const altTargets = liveAlternativeTargets.filter((t) => t.provider !== f.provider);
                    return (
                      <tr key={f.id} className="hover:bg-slate-50">
                        <td className="py-2 px-3">
                          <div className="font-semibold text-slate-900 truncate max-w-[180px]">{f.original_filename}</div>
                          <div className="font-mono text-[10px] text-slate-400">{f.sha256.slice(0, 12)}…</div>
                        </td>
                        <td className="py-2 px-3 font-semibold">{f.provider}</td>
                        <td className="py-2 px-3">
                          <div>{f.shop_id}</div>
                          <div className="text-slate-500">{f.category} · {f.visibility}</div>
                        </td>
                        <td className="py-2 px-3 tabular-nums">{formatBytes(f.size_bytes)}</td>
                        <td className="py-2 px-3">
                          {f.backup_status === 'verified' ? (
                            <span className="text-emerald-700 font-bold">Verified ({f.backup_provider})</span>
                          ) : (
                            <span className="text-slate-500">{f.backup_status}</span>
                          )}
                        </td>
                        <td className="py-2 px-3 text-right space-x-1 whitespace-nowrap">
                          <button
                            type="button"
                            disabled={busyKey === `verify:${f.id}`}
                            onClick={() => void handleVerifyFile(f)}
                            className="px-2 py-1 rounded border border-slate-300 font-semibold cursor-pointer"
                          >
                            Verify SHA-256
                          </button>
                          {altTargets.length > 0 && (
                            <button
                              type="button"
                              disabled={busyKey === `migrate:${f.id}`}
                              onClick={() => void handleMigrateBackup(f, altTargets[0].provider)}
                              className="px-2 py-1 rounded bg-[#10182D] text-[#F6E27A] font-semibold inline-flex items-center gap-1 cursor-pointer"
                            >
                              <Copy className="w-3 h-3" /> Backup → {altTargets[0].provider}
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Bilingual Storage Audit Trail */}
      {data && data.recentLogs.length > 0 && (
        <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-2 text-xs">
          <h3 className="font-bold text-slate-900">Recent Storage Events (English + Urdu)</h3>
          <div className="divide-y divide-slate-100 max-h-64 overflow-y-auto">
            {data.recentLogs.map((log) => (
              <div key={log.id} className="py-2 space-y-0.5">
                <div className="flex flex-wrap justify-between gap-1">
                  <span className="font-bold text-slate-900">{log.title_en}</span>
                  <span className="text-[10px] text-slate-500 tabular-nums">
                    {formatUtcToKarachi(log.created_at_utc).pktDisplay}
                  </span>
                </div>
                <div className="text-slate-700">{log.message_en}</div>
                <div className="text-slate-600 text-[11px]" dir="rtl">
                  <strong>{log.title_ur}:</strong> {log.message_ur}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
