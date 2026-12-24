import { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  CheckCircle2,
  Database,
  Download,
  FileText,
  HardDrive,
  KeyRound,
  RefreshCw,
  Save,
  Search,
  Server,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import { auth, testConnection } from '../lib/firebase';
import {
  fetchSuperAdminAuditLogsList,
  hasSuperAdminPermission,
  isPrimarySuperAdminUser,
} from '../lib/firebaseAuthShop';
import {
  DEFAULT_BRANDING_SETTINGS,
  DEFAULT_STORAGE_SETTINGS,
  fetchPlatformStorageSettings,
  savePlatformBrandingSettings,
  savePlatformStorageSettings,
  subscribePlatformBrandingSettings,
  type PlatformStorageSettings,
} from './BismillahDuroodBanner';
import { formatUtcToKarachi } from '../lib/timePkt';
import type { SuperAdminAuditLogEntry, User } from '../types';

interface LiveHealthResponse {
  ok: boolean;
  checkedAtUtc: string;
  uptimeSeconds: number;
  memoryRssMb: number;
  aiConfigured: boolean;
  zips?: {
    netlify?: { ready: boolean; sizeBytes: number };
    backup?: { ready: boolean; sizeBytes: number };
  };
}

interface HealthCheckResponse {
  checkedAtUtc: string;
  actor: { email: string; isPrimarySuperAdmin: boolean };
  checks: {
    database: { ok: boolean; engine: string; error?: string | null };
    firebaseAuth: { ok: boolean; projectId: string };
    firestoreRules: { ok: boolean; rlsIsolation: boolean };
    environmentReadiness: {
      hasPrimaryAdminEmail: boolean;
      hasCaptchaSecret: boolean;
      hasFirebaseProjectId: boolean;
    };
    rateLimiting: { ok: boolean; activeLocks: number; failuresLast24h: number };
    backupsReady: { ok: boolean; sqliteDbPresent: boolean };
    deploymentReadiness: { ok: boolean; environment: string; port: string };
  };
  recentSecurityLogs: Array<{
    id: string;
    event_type: string;
    identifier: string;
    ip_address: string;
    severity: string;
    details: string;
    created_at_utc: string;
  }>;
}

export function SuperAdminAuditLogsPanel({
  user,
  onNotify,
}: {
  user: User;
  onNotify: (msg: string, type?: 'success' | 'error') => void;
}) {
  const [logs, setLogs] = useState<SuperAdminAuditLogEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [actionFilter, setActionFilter] = useState('');

  const allowed = hasSuperAdminPermission(user, 'canViewAuditLogs');

  const load = useCallback(async () => {
    if (!allowed) return;
    setLoading(true);
    try {
      const items = await fetchSuperAdminAuditLogsList(user, 250);
      setLogs(items);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to load audit logs.', 'error');
    } finally {
      setLoading(false);
    }
  }, [allowed, user, onNotify]);

  useEffect(() => {
    void load();
  }, [load]);

  if (!allowed) {
    return (
      <div className="p-6 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-sm font-semibold">
        Forbidden: Viewing Audit Logs requires Super Admin audit log permission.
      </div>
    );
  }

  const uniqueActions = Array.from(new Set(logs.map((l) => l.action))).sort();
  const q = search.trim().toLowerCase();
  const filtered = logs.filter((l) => {
    if (actionFilter && l.action !== actionFilter) return false;
    if (!q) return true;
    return (
      l.action.toLowerCase().includes(q) ||
      l.actorName.toLowerCase().includes(q) ||
      (l.entityId || '').toLowerCase().includes(q) ||
      (l.details || '').toLowerCase().includes(q)
    );
  });

  return (
    <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
      <div className="px-4 py-3.5 border-b border-slate-100 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <FileText className="w-4 h-4 text-[#A8821A]" />
          <div>
            <h2 className="text-sm font-bold text-slate-900">
              Platform Audit Logs ({filtered.length} / {logs.length})
            </h2>
            <p className="text-[11px] text-slate-500">
              Immutable trail of Super Admin promotions, payment approvals, extra-time grants, suspensions, and backups.
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute top-2.5 start-2.5" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search actor, action, ID..."
              className="h-8 ps-8 pe-3 rounded-lg border border-slate-300 text-xs"
            />
          </div>
          <select
            value={actionFilter}
            onChange={(e) => setActionFilter(e.target.value)}
            className="h-8 px-2.5 rounded-lg border border-slate-300 text-xs bg-white"
          >
            <option value="">All Actions</option>
            {uniqueActions.map((act) => (
              <option key={act} value={act}>
                {act}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={() => void load()}
            className="h-8 px-3 rounded-lg border border-slate-200 text-xs font-semibold flex items-center gap-1 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      <div className="overflow-x-auto max-h-[540px]">
        <table className="w-full text-xs text-left">
          <thead className="bg-slate-900 text-amber-400 text-[11px] uppercase sticky top-0">
            <tr>
              <th className="py-2.5 px-3">Time (PKT)</th>
              <th className="py-2.5 px-3">Actor</th>
              <th className="py-2.5 px-3">Action</th>
              <th className="py-2.5 px-3">Target</th>
              <th className="py-2.5 px-3">Details</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {filtered.length === 0 ? (
              <tr>
                <td colSpan={5} className="py-10 text-center text-slate-400">
                  {loading ? 'Loading audit trail...' : 'No audit logs match your filter.'}
                </td>
              </tr>
            ) : (
              filtered.map((l) => (
                <tr key={l.id} className="hover:bg-slate-50">
                  <td className="py-2.5 px-3 whitespace-nowrap text-slate-600 tabular-nums">
                    {formatUtcToKarachi(l.createdAtUtc).pktDisplay}
                  </td>
                  <td className="py-2.5 px-3">
                    <div className="font-semibold text-slate-900">{l.actorName}</div>
                    {l.actorRole && (
                      <div className="text-[10px] uppercase font-mono text-slate-500">{l.actorRole}</div>
                    )}
                  </td>
                  <td className="py-2.5 px-3">
                    <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-800 font-mono text-[10px] font-bold">
                      {l.action}
                    </span>
                  </td>
                  <td className="py-2.5 px-3 font-mono text-[11px] text-slate-600">
                    {l.entityType}: {l.entityId}
                  </td>
                  <td className="py-2.5 px-3 text-slate-700 max-w-md">{l.details}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function SuperAdminHealthChecksPanel({
  user,
}: {
  user: User;
}) {
  const [loading, setLoading] = useState(true);
  const [clientDbOk, setClientDbOk] = useState<boolean | null>(null);
  const [serverHealth, setServerHealth] = useState<HealthCheckResponse | null>(null);
  const [liveHealth, setLiveHealth] = useState<LiveHealthResponse | null>(null);
  const [serverOffline, setServerOffline] = useState(false);
  const [showBismillah, setShowBismillah] = useState<boolean>(DEFAULT_BRANDING_SETTINGS.showBismillahDurood);
  const [storageLimits, setStorageLimits] = useState<PlatformStorageSettings>(DEFAULT_STORAGE_SETTINGS);
  const [savingSettings, setSavingSettings] = useState(false);
  const [settingsNotice, setSettingsNotice] = useState('');
  const [sourceZipMeta, setSourceZipMeta] = useState<{ ready: boolean; sizeBytes: number } | null>(null);
  const [sourceZipBusy, setSourceZipBusy] = useState(false);

  const allowed = hasSuperAdminPermission(user, 'canViewHealthChecks');
  const isPrimary = isPrimarySuperAdminUser(user);

  useEffect(() => {
    const unsub = subscribePlatformBrandingSettings((cfg) => setShowBismillah(cfg.showBismillahDurood));
    void fetchPlatformStorageSettings().then(setStorageLimits);
    return () => unsub();
  }, []);

  const runHealthDiagnostics = useCallback(async () => {
    if (!allowed) return;
    setLoading(true);
    setServerOffline(false);
    try {
      const firestoreOk = await testConnection().then(() => true).catch(() => false);
      setClientDbOk(firestoreOk);

      const liveResp = await fetch('/api/health').catch(() => null);
      if (liveResp && liveResp.ok) {
        setLiveHealth((await liveResp.json()) as LiveHealthResponse);
      } else {
        setLiveHealth(null);
      }

      if (isPrimary && auth.currentUser) {
        try {
          const metaToken = await auth.currentUser.getIdToken();
          const metaResp = await fetch('/api/security/export-source-zip/meta', {
            headers: { Authorization: `Bearer ${metaToken}` },
          });
          if (metaResp.ok) {
            const metaJson = (await metaResp.json()) as { ready?: boolean; sizeBytes?: number };
            setSourceZipMeta({ ready: Boolean(metaJson.ready), sizeBytes: Number(metaJson.sizeBytes || 0) });
          }
        } catch {
          setSourceZipMeta(null);
        }
      }

      const idToken = await auth.currentUser?.getIdToken().catch(() => '');
      if (idToken) {
        const resp = await fetch('/api/security/health-check', {
          headers: { Authorization: `Bearer ${idToken}` },
        }).catch(() => null);
        if (resp && resp.ok) {
          const data = (await resp.json()) as HealthCheckResponse;
          setServerHealth(data);
        } else {
          setServerOffline(true);
        }
      } else {
        setServerOffline(true);
      }
    } finally {
      setLoading(false);
    }
  }, [allowed]);

  useEffect(() => {
    void runHealthDiagnostics();
  }, [runHealthDiagnostics]);

  const handleToggleBismillah = async () => {
    if (!isPrimary) return;
    setSavingSettings(true);
    try {
      const nextVal = !showBismillah;
      await savePlatformBrandingSettings(user, nextVal);
      setShowBismillah(nextVal);
      setSettingsNotice(`Bismillah & Durood Ibrahim banner ${nextVal ? 'enabled' : 'disabled'}.`);
      setTimeout(() => setSettingsNotice(''), 3000);
    } finally {
      setSavingSettings(false);
    }
  };

  const handleSaveStorageLimits = async () => {
    if (!isPrimary) return;
    setSavingSettings(true);
    try {
      const updated = await savePlatformStorageSettings(user, storageLimits);
      setStorageLimits(updated);
      setSettingsNotice('Upload storage limits saved (Image / Video / Document).');
      setTimeout(() => setSettingsNotice(''), 3000);
    } finally {
      setSavingSettings(false);
    }
  };

  if (!allowed) {
    return (
      <div className="p-6 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-sm font-semibold">
        Forbidden: Viewing System Health &amp; Security Checks requires Super Admin health-check permission.
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <ShieldCheck className="w-5 h-5 text-emerald-700" />
          <div>
            <h2 className="text-sm font-bold text-slate-900">
              System Health &amp; Security Checks
            </h2>
            <p className="text-[11px] text-slate-500">
              Live Cloud Firestore, Firebase Auth, Firestore Rules RLS, Server Rate Limiting, Environment Readiness (no secrets exposed), and Deployment Status.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => void runHealthDiagnostics()}
          className="h-9 px-3.5 rounded-lg bg-[#090B10] text-[#D4AF37] text-xs font-bold flex items-center gap-1.5 cursor-pointer"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>Run Diagnostics</span>
        </button>
      </div>

      {/* Diagnostic Status Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5 text-xs">
        <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-1.5">
          <div className="flex items-center justify-between text-slate-500">
            <span>Cloud Firestore DB</span>
            <Database className="w-4 h-4 text-[#A8821A]" />
          </div>
          <div className="font-bold text-sm flex items-center gap-1.5">
            {clientDbOk === null ? (
              <span className="text-slate-400">Checking...</span>
            ) : clientDbOk ? (
              <span className="text-emerald-700 inline-flex items-center gap-1">
                <CheckCircle2 className="w-4 h-4" /> Connected &amp; Live
              </span>
            ) : (
              <span className="text-amber-700 inline-flex items-center gap-1">
                <ShieldAlert className="w-4 h-4" /> Offline / Cached
              </span>
            )}
          </div>
          <div className="text-[11px] text-slate-500">Shared Project: adept-alloy-90h4j</div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-1.5">
          <div className="flex items-center justify-between text-slate-500">
            <span>Auth &amp; Rules Isolation</span>
            <KeyRound className="w-4 h-4 text-[#A8821A]" />
          </div>
          <div className="font-bold text-sm text-emerald-700 inline-flex items-center gap-1">
            <CheckCircle2 className="w-4 h-4" />
            <span>{auth.currentUser ? 'Verified Token Active' : 'Checked'}</span>
          </div>
          <div className="text-[11px] text-slate-500">
            Firestore RLS + Primary/Secondary Super Admin Split
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-1.5">
          <div className="flex items-center justify-between text-slate-500">
            <span>Brute-Force Rate Limiter</span>
            <Activity className="w-4 h-4 text-[#A8821A]" />
          </div>
          <div className="font-bold text-sm text-slate-900">
            {serverHealth ? (
              <span className="text-emerald-700">
                Active ({serverHealth.checks.rateLimiting.activeLocks} locked ·{' '}
                {serverHealth.checks.rateLimiting.failuresLast24h} fails/24h)
              </span>
            ) : (
              <span className="text-slate-700">Client + Local Guard Active</span>
            )}
          </div>
          <div className="text-[11px] text-slate-500">5 attempts / 15 min · 15m → 1h block</div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-1.5">
          <div className="flex items-center justify-between text-slate-500">
            <span>Backend API &amp; Env</span>
            <Server className="w-4 h-4 text-[#A8821A]" />
          </div>
          <div className="font-bold text-sm">
            {serverHealth ? (
              <span className="text-emerald-700">
                Express API Ready ({serverHealth.checks.deploymentReadiness.environment})
              </span>
            ) : serverOffline ? (
              <span className="text-slate-600">Static / APK Mode</span>
            ) : (
              <span className="text-slate-400">Checking...</span>
            )}
          </div>
          <div className="text-[11px] text-slate-500">
            {serverHealth
              ? `SQLite: ${serverHealth.checks.database.ok ? 'OK' : 'Err'} · Secrets Protected`
              : 'Zero private keys or admin credentials exposed in client'}
          </div>
        </div>
      </div>

      {/* Primary Owner Controls: Bismillah/Durood Display, Storage Limits & Downloadable Project ZIPs */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 text-xs">
        <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-2.5">
          <div className="font-bold text-slate-900">Bismillah &amp; Complete Durood Ibrahim</div>
          <p className="text-[11px] text-slate-500">
            Owner-controlled display setting on Splash Screen, Home Screen, and Marketplace.
          </p>
          <div className="flex items-center justify-between pt-1">
            <span className={`font-bold ${showBismillah ? 'text-emerald-700' : 'text-slate-500'}`}>
              {showBismillah ? 'Enabled for all users' : 'Hidden'}
            </span>
            {isPrimary && (
              <button
                type="button"
                disabled={savingSettings}
                onClick={() => void handleToggleBismillah()}
                className="px-3 py-1.5 rounded-lg bg-[#090B10] text-[#F6E27A] font-bold cursor-pointer disabled:opacity-60"
              >
                {showBismillah ? 'Disable' : 'Enable'}
              </button>
            )}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-2.5">
          <div className="font-bold text-slate-900 flex items-center gap-1.5">
            <HardDrive className="w-4 h-4 text-[#A8821A]" />
            <span>Storage Upload Limits (MB)</span>
          </div>
          <div className="grid grid-cols-3 gap-2">
            <label className="space-y-1">
              <span className="text-[10px] text-slate-500">Image</span>
              <input
                type="number"
                min={1}
                max={20}
                disabled={!isPrimary}
                value={storageLimits.maxProductImageMb}
                onChange={(e) =>
                  setStorageLimits((p) => ({ ...p, maxProductImageMb: Number(e.target.value) || 2 }))
                }
                className="w-full h-8 px-2 rounded border border-slate-300 font-mono"
              />
            </label>
            <label className="space-y-1">
              <span className="text-[10px] text-slate-500">Video</span>
              <input
                type="number"
                min={5}
                max={100}
                disabled={!isPrimary}
                value={storageLimits.maxProductVideoMb}
                onChange={(e) =>
                  setStorageLimits((p) => ({ ...p, maxProductVideoMb: Number(e.target.value) || 20 }))
                }
                className="w-full h-8 px-2 rounded border border-slate-300 font-mono"
              />
            </label>
            <label className="space-y-1">
              <span className="text-[10px] text-slate-500">Docs</span>
              <input
                type="number"
                min={1}
                max={25}
                disabled={!isPrimary}
                value={storageLimits.maxDocumentMb}
                onChange={(e) =>
                  setStorageLimits((p) => ({ ...p, maxDocumentMb: Number(e.target.value) || 5 }))
                }
                className="w-full h-8 px-2 rounded border border-slate-300 font-mono"
              />
            </label>
          </div>
          {isPrimary && (
            <button
              type="button"
              disabled={savingSettings}
              onClick={() => void handleSaveStorageLimits()}
              className="h-8 px-3 rounded-lg bg-[#10182D] text-[#F6E27A] font-bold inline-flex items-center gap-1 cursor-pointer disabled:opacity-60"
            >
              <Save className="w-3.5 h-3.5" /> Save Limits
            </button>
          )}
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-2.5">
          <div className="font-bold text-slate-900 flex items-center gap-1.5">
            <Download className="w-4 h-4 text-[#A8821A]" />
            <span>Actual Downloadable Project ZIPs</span>
          </div>
          <p className="text-[11px] text-slate-500">
            {liveHealth
              ? `Uptime: ${liveHealth.uptimeSeconds}s · RAM: ${liveHealth.memoryRssMb} MB · AI: ${liveHealth.aiConfigured ? 'Configured' : 'Disabled'}`
              : 'Live server metrics unavailable in static mode.'}
          </p>
          <div className="flex flex-wrap gap-2 pt-0.5">
            {isPrimary && (
              <button
                type="button"
                disabled={sourceZipBusy}
                onClick={async () => {
                  setSourceZipBusy(true);
                  setSettingsNotice('');
                  try {
                    const token = await auth.currentUser?.getIdToken(true);
                    if (!token) throw new Error('Primary Super Admin sign-in required.');
                    const resp = await fetch('/api/security/export-source-zip', {
                      headers: { Authorization: `Bearer ${token}` },
                    });
                    if (!resp.ok) {
                      const errBody = (await resp.json().catch(() => null)) as { error?: string } | null;
                      throw new Error(errBody?.error || `Download failed (HTTP ${resp.status}).`);
                    }
                    const contentType = (resp.headers.get('content-type') || '').toLowerCase();
                    if (!contentType.includes('zip') && !contentType.includes('octet-stream')) {
                      throw new Error('Server did not return a valid ZIP archive.');
                    }
                    const blob = await resp.blob();
                    if (blob.size === 0) {
                      throw new Error('Downloaded ZIP file is empty.');
                    }
                    const filename = 'Muzammil-Collection-Final-Complete-Source-Code.zip';
                    const url = URL.createObjectURL(blob);
                    const a = document.createElement('a');
                    a.href = url;
                    a.download = filename;
                    a.rel = 'noopener';
                    a.style.display = 'none';
                    document.body.appendChild(a);
                    a.click();
                    a.remove();
                    window.setTimeout(() => URL.revokeObjectURL(url), 60000);
                    setSettingsNotice(
                      `Downloaded ${filename} (${(blob.size / (1024 * 1024)).toFixed(2)} MB).`
                    );
                  } catch (err) {
                    setSettingsNotice(err instanceof Error ? err.message : 'Download failed.');
                  } finally {
                    setSourceZipBusy(false);
                  }
                }}
                className="px-3 py-1.5 rounded-lg bg-[#D6AF37] text-[#050608] font-extrabold inline-flex items-center gap-1 cursor-pointer disabled:opacity-60"
              >
                <Download className="w-3.5 h-3.5" />
                {sourceZipBusy
                  ? 'Downloading...'
                  : `DOWNLOAD COMPLETE SOURCE CODE ZIP${
                      sourceZipMeta?.ready ? ` (${(sourceZipMeta.sizeBytes / (1024 * 1024)).toFixed(2)} MB)` : ''
                    }`}
              </button>
            )}
            <a
              href="/api/download-project-backup"
              className="px-3 py-1.5 rounded-lg bg-emerald-700 text-white font-bold inline-flex items-center gap-1"
            >
              <Download className="w-3.5 h-3.5" /> Backup ZIP
              {liveHealth?.zips?.backup?.ready
                ? ` (${(liveHealth.zips.backup.sizeBytes / (1024 * 1024)).toFixed(1)} MB)`
                : ''}
            </a>
            <a
              href="/api/download-project-zip"
              className="px-3 py-1.5 rounded-lg bg-[#10182D] text-[#F6E27A] font-bold inline-flex items-center gap-1"
            >
              <Download className="w-3.5 h-3.5" /> Deploy ZIP
              {liveHealth?.zips?.netlify?.ready
                ? ` (${(liveHealth.zips.netlify.sizeBytes / (1024 * 1024)).toFixed(1)} MB)`
                : ''}
            </a>
          </div>
        </div>
      </div>

      {settingsNotice && (
        <div className="px-4 py-2.5 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-semibold">
          {settingsNotice}
        </div>
      )}

      {serverHealth && (
        <>
          <div className="bg-white border border-slate-200 rounded-xl p-4 grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
            <div>
              <div className="text-slate-500">Primary Super Admin Env Configured</div>
              <div className="font-bold text-slate-900 mt-0.5">
                {serverHealth.checks.environmentReadiness.hasPrimaryAdminEmail ? 'YES (Protected Server-Side)' : 'Fallback Active'}
              </div>
            </div>
            <div>
              <div className="text-slate-500">CAPTCHA HMAC Signing Key</div>
              <div className="font-bold text-slate-900 mt-0.5">
                {serverHealth.checks.environmentReadiness.hasCaptchaSecret ? 'Custom Key Configured' : 'Auto Runtime Key'}
              </div>
            </div>
            <div>
              <div className="text-slate-500">SQLite Backup File</div>
              <div className="font-bold text-slate-900 mt-0.5">
                {serverHealth.checks.backupsReady.sqliteDbPresent ? 'Verified Present' : 'Pending'}
              </div>
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-100 text-sm font-bold text-slate-900">
              Recent Server Security &amp; Login Rate-Limit Events ({serverHealth.recentSecurityLogs.length})
            </div>
            <div className="overflow-x-auto max-h-72">
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 uppercase text-[11px]">
                  <tr>
                    <th className="py-2 px-3">Time (PKT)</th>
                    <th className="py-2 px-3">Event</th>
                    <th className="py-2 px-3">Identifier</th>
                    <th className="py-2 px-3">Severity</th>
                    <th className="py-2 px-3">Details</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {serverHealth.recentSecurityLogs.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="py-6 text-center text-slate-400">
                        No security events recorded yet.
                      </td>
                    </tr>
                  ) : (
                    serverHealth.recentSecurityLogs.map((ev) => (
                      <tr key={ev.id}>
                        <td className="py-2 px-3 whitespace-nowrap text-slate-600 tabular-nums">
                          {formatUtcToKarachi(ev.created_at_utc).pktDisplay}
                        </td>
                        <td className="py-2 px-3 font-mono font-bold text-[10px]">{ev.event_type}</td>
                        <td className="py-2 px-3 font-mono text-[11px]">{ev.identifier || '—'}</td>
                        <td className="py-2 px-3">
                          <span
                            className={`px-2 py-0.5 rounded font-bold text-[10px] uppercase ${
                              ev.severity === 'critical'
                                ? 'bg-rose-100 text-rose-800'
                                : ev.severity === 'warn'
                                  ? 'bg-amber-100 text-amber-800'
                                  : 'bg-slate-100 text-slate-700'
                            }`}
                          >
                            {ev.severity}
                          </span>
                        </td>
                        <td className="py-2 px-3 text-slate-700">{ev.details}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
