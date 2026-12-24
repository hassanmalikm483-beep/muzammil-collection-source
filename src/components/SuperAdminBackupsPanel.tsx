import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  Archive,
  CheckCircle2,
  Clock,
  Cloud,
  Download,
  History,
  RefreshCw,
  RotateCcw,
  Save,
  Settings,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import { hasSuperAdminPermission } from '../lib/firebaseAuthShop';
import { formatUtcToKarachi } from '../lib/timePkt';
import { getLanguageDirection } from '../lib/worldLanguages';
import {
  DEFAULT_BACKUP_SETTINGS,
  createPlatformBackupSnapshot,
  deleteOldPlatformBackup,
  downloadPlatformBackupJson,
  fetchBackupRestoreLogs,
  fetchBackupSettings,
  fetchPlatformBackups,
  restorePlatformBackupSnapshot,
  saveBackupSettings,
  verifyPlatformBackupIntegrity,
} from '../lib/backups';
import { t } from '../i18n';
import type {
  BackupRestoreLog,
  Language,
  PlatformBackupRecord,
  PlatformBackupSettings,
  User,
} from '../types';

interface SuperAdminBackupsPanelProps {
  lang?: Language;
  user: User;
  onRefreshPlatform: () => Promise<void>;
  onNotify: (msg: string, type?: 'success' | 'error') => void;
}

export function SuperAdminBackupsPanel({
  lang = 'en',
  user,
  onRefreshPlatform,
  onNotify,
}: SuperAdminBackupsPanelProps) {
  const isUr = lang === 'ur';

  const [loading, setLoading] = useState(true);
  const [backups, setBackups] = useState<PlatformBackupRecord[]>([]);
  const [restoreLogs, setRestoreLogs] = useState<BackupRestoreLog[]>([]);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [backupSettings, setBackupSettings] = useState<PlatformBackupSettings>(DEFAULT_BACKUP_SETTINGS);
  const [savingSettings, setSavingSettings] = useState(false);
  const [creatingBackup, setCreatingBackup] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [subTab, setSubTab] = useState<'history' | 'restore-logs'>('history');

  // Double confirmation modal before restoring
  const [restoreTarget, setRestoreTarget] = useState<PlatformBackupRecord | null>(null);
  const [restoreConfirmText, setRestoreConfirmText] = useState('');
  const [restoring, setRestoring] = useState(false);

  // Delete confirmation modal
  const [deleteTarget, setDeleteTarget] = useState<PlatformBackupRecord | null>(null);
  const [deleting, setDeleting] = useState(false);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [list, logs, cfg] = await Promise.all([
        fetchPlatformBackups(user),
        fetchBackupRestoreLogs(user),
        fetchBackupSettings(),
      ]);
      setBackups(list);
      setRestoreLogs(logs);
      setBackupSettings(cfg);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to load backup vault.', 'error');
    } finally {
      setLoading(false);
    }
  }, [onNotify, user]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const validBackupsCount = useMemo(
    () => backups.filter((b) => b.verificationStatus === 'valid' && b.status !== 'failed').length,
    [backups]
  );

  const latestValidBackup = useMemo(
    () => backups.find((b) => b.verificationStatus === 'valid' && b.status !== 'failed') || null,
    [backups]
  );

  if (!hasSuperAdminPermission(user, 'canViewBackups')) {
    return (
      <div className="p-5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-semibold">
        Access Restricted: Platform Backup &amp; Recovery requires Backup View authorization.
      </div>
    );
  }

  const handleBackupNow = async () => {
    setCreatingBackup(true);
    try {
      const rec = await createPlatformBackupSnapshot(user, 'manual');
      onNotify(
        isUr
          ? `مکمل بیک اپ (${Math.round(rec.sizeBytes / 1024)} KB) کامیابی اور SHA-256 تصدیق کے ساتھ محفوظ ہو گیا۔`
          : `Manual backup ${rec.id} created & verified via SHA-256 (${Math.round(rec.sizeBytes / 1024)} KB).`,
        'success'
      );
      await loadAll();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Backup creation failed.', 'error');
    } finally {
      setCreatingBackup(false);
    }
  };

  const handleSaveBackupSettings = async (e: FormEvent) => {
    e.preventDefault();
    setSavingSettings(true);
    try {
      const saved = await saveBackupSettings(user, {
        autoBackupEnabled: backupSettings.autoBackupEnabled,
        schedulePktHour: backupSettings.schedulePktHour,
        retentionDays: backupSettings.retentionDays,
        cloudStorageMirrorEnabled: backupSettings.cloudStorageMirrorEnabled,
      });
      setBackupSettings(saved);
      onNotify(
        isUr ? 'خودکار بیک اپ سیٹنگز محفوظ ہو گئیں۔' : 'Automatic backup settings saved successfully.',
        'success'
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to save backup settings.', 'error');
    } finally {
      setSavingSettings(false);
    }
  };

  const handleVerifyBackup = async (b: PlatformBackupRecord) => {
    setBusyId(b.id);
    try {
      const res = await verifyPlatformBackupIntegrity(user, b.id);
      if (res.valid) {
        onNotify(
          isUr
            ? `بیک اپ ${b.id} کی SHA-256 تصدیق مکمل اور محفوظ ہے۔`
            : `Backup ${b.id} passed SHA-256 integrity verification.`,
          'success'
        );
      } else {
        onNotify(
          isUr
            ? `انتباہ: بیک اپ ${b.id} کا ڈیٹا یا چیک سم خراب ہے۔`
            : `Warning: Backup ${b.id} failed SHA-256 checksum verification.`,
          'error'
        );
      }
      await loadAll();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Verification failed.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleDownloadBackup = async (b: PlatformBackupRecord) => {
    setBusyId(b.id);
    try {
      const { fileName, jsonStr } = await downloadPlatformBackupJson(user, b.id);
      const blob = new Blob([jsonStr], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = fileName;
      a.click();
      URL.revokeObjectURL(url);
      onNotify(
        isUr ? `بیک اپ فائل ${fileName} ڈاؤن لوڈ ہو گئی۔` : `Downloaded verified backup: ${fileName}`,
        'success'
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Download failed.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleConfirmRestore = async (e: FormEvent) => {
    e.preventDefault();
    if (!restoreTarget) return;
    if (restoreConfirmText.trim().toUpperCase() !== 'RESTORE') {
      onNotify('Please type RESTORE exactly to confirm data recovery.', 'error');
      return;
    }
    setRestoring(true);
    try {
      const rlog = await restorePlatformBackupSnapshot(user, restoreTarget.id);
      onNotify(
        isUr
          ? `بیک اپ ${restoreTarget.id} سے تمام دکانوں اور ریکارڈز کو کامیابی سے بحال کر دیا گیا۔`
          : `Safely restored backup ${restoreTarget.id} (${rlog.restoredCounts?.shops || 0} shops, ${rlog.restoredCounts?.shopSubdocuments || 0} records). Pre-restore safety snapshot saved.`,
        'success'
      );
      setRestoreTarget(null);
      setRestoreConfirmText('');
      await Promise.all([loadAll(), onRefreshPlatform()]);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Backup restoration failed.', 'error');
    } finally {
      setRestoring(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await deleteOldPlatformBackup(user, deleteTarget.id, backups);
      onNotify(
        isUr ? `پرانا بیک اپ ${deleteTarget.id} حذف کر دیا گیا۔` : `Deleted old backup ${deleteTarget.id}.`,
        'success'
      );
      setDeleteTarget(null);
      await loadAll();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Delete failed.', 'error');
    } finally {
      setDeleting(false);
    }
  };

  const formatTriggerLabel = (trigger: PlatformBackupRecord['triggerType']) => {
    if (trigger === 'automatic_daily') return isUr ? 'روزانہ خودکار بیک اپ' : 'Automatic Daily (PKT)';
    if (trigger === 'pre_restore_snapshot') return isUr ? 'بحالی سے پہلے سیفٹی کاپی' : 'Pre-Restore Safety Snapshot';
    return isUr ? 'دستی بیک اپ' : 'Manual Backup';
  };

  return (
    <div dir={getLanguageDirection(lang)} className="space-y-6">
      {/* Top Luxury Command Header with All Primary Controls */}
      <div className="rounded-2xl bg-[#080A0F] border border-[#D4AF37]/45 p-5 text-white shadow-xl space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-xl bg-gradient-to-br from-[#F6E27A] via-[#D4AF37] to-[#8B6914] text-[#050608] flex items-center justify-center shrink-0">
              <Archive className="w-6 h-6" />
            </div>
            <div>
              <div className="text-[11px] font-bold uppercase tracking-[0.18em] text-[#D4AF37]">
                {isUr
                  ? 'نجی سپر ایڈمن بیک اپ اور ڈیٹا ریکوری سینٹر · ملک حسن ایوب'
                  : 'PRIVATE SUPER ADMIN BACKUP & DATA RECOVERY VAULT · MALIK HASSAN AYUB'}
              </div>
              <h2 className="text-lg sm:text-xl font-bold text-white mt-0.5">
                {isUr
                  ? 'خودکار روزانہ بیک اپ، تصدیق اور محفوظ بحالی'
                  : 'Automatic Daily Backups, Integrity Verification & Safe Platform Restore'}
              </h2>
              <p className="text-xs text-slate-300 mt-0.5">
                {isUr
                  ? 'تمام دکانیں، مالکان، ملازمین، اسٹاک، فروخت، بل، صارفین، سبسکرپشنز اور ادائیگیوں کا SHA-256 تصدیق شدہ بیک اپ۔'
                  : 'Complete SHA-256 verified backup vault covering all shops, stock, sales, invoices, customers, employees, subscriptions & payments.'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => void loadAll()}
            className="h-9 px-3 rounded-lg bg-white/10 hover:bg-white/15 text-[#F6E27A] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>{isUr ? 'تازہ کریں' : 'Refresh'}</span>
          </button>
        </div>

        {/* Action Controls Row */}
        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            disabled={creatingBackup}
            onClick={() => void handleBackupNow()}
            className="min-h-[42px] px-4 py-2 rounded-xl bg-[#D4AF37] hover:bg-[#E5C158] text-[#080A0F] font-extrabold text-xs inline-flex items-center gap-2 cursor-pointer shadow-md disabled:opacity-60"
          >
            <Archive className="w-4 h-4" />
            <span>
              {creatingBackup
                ? isUr
                  ? 'بیک اپ بن رہا ہے...'
                  : 'Creating Verified Backup...'
                : `${t(lang, 'backupNowBtn')} / ابھی بیک اپ بنائیں`}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setSettingsOpen((v) => !v)}
            className={`min-h-[42px] px-4 py-2 rounded-xl border text-xs font-bold inline-flex items-center gap-2 cursor-pointer ${
              settingsOpen
                ? 'bg-white text-[#080A0F] border-white'
                : 'bg-white/10 hover:bg-white/15 text-[#F6E27A] border-white/15'
            }`}
          >
            <Settings className="w-4 h-4" />
            <span>{t(lang, 'autoBackupSettingsBtn')}</span>
          </button>

          <button
            type="button"
            onClick={() => setSubTab('history')}
            className={`min-h-[42px] px-4 py-2 rounded-xl border text-xs font-bold inline-flex items-center gap-2 cursor-pointer ${
              subTab === 'history'
                ? 'bg-emerald-600 border-emerald-500 text-white'
                : 'bg-white/10 hover:bg-white/15 text-slate-200 border-white/15'
            }`}
          >
            <History className="w-4 h-4" />
            <span>
              {t(lang, 'viewBackupHistoryBtn')} ({backups.length})
            </span>
          </button>

          <button
            type="button"
            onClick={() => setSubTab('restore-logs')}
            className={`min-h-[42px] px-4 py-2 rounded-xl border text-xs font-bold inline-flex items-center gap-2 cursor-pointer ${
              subTab === 'restore-logs'
                ? 'bg-amber-600 border-amber-500 text-white'
                : 'bg-white/10 hover:bg-white/15 text-slate-200 border-white/15'
            }`}
          >
            <RotateCcw className="w-4 h-4" />
            <span>
              {isUr ? 'بحالی کے لاگز' : 'Restore Audit Logs'} ({restoreLogs.length})
            </span>
          </button>
        </div>

        {/* Summary KPI Strip */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-1">
          <div className="rounded-xl bg-white/5 border border-white/10 px-3.5 py-2.5">
            <div className="text-[11px] text-slate-400">{isUr ? 'کل محفوظ بیک اپس' : 'Verified Snapshots'}</div>
            <div className="text-lg font-bold text-[#F6E27A] tabular-nums mt-0.5">{validBackupsCount}</div>
          </div>
          <div className="rounded-xl bg-white/5 border border-white/10 px-3.5 py-2.5">
            <div className="text-[11px] text-slate-400">{isUr ? 'آخری محفوظ بیک اپ (PKT)' : 'Latest Backup (PKT)'}</div>
            <div className="text-xs font-bold text-white tabular-nums mt-1">
              {latestValidBackup ? latestValidBackup.createdAtPkt : isUr ? 'ابھی کوئی نہیں' : 'None yet'}
            </div>
          </div>
          <div className="rounded-xl bg-white/5 border border-white/10 px-3.5 py-2.5">
            <div className="text-[11px] text-slate-400">{isUr ? 'روزانہ شیڈول (PKT)' : 'Daily Schedule (PKT)'}</div>
            <div className="text-xs font-bold text-emerald-400 tabular-nums mt-1">
              {backupSettings.autoBackupEnabled
                ? `${String(backupSettings.schedulePktHour).padStart(2, '0')}:00 PKT (${backupSettings.retentionDays}d)`
                : isUr
                ? 'عارضی بند'
                : 'Paused'}
            </div>
          </div>
          <div className="rounded-xl bg-white/5 border border-white/10 px-3.5 py-2.5">
            <div className="text-[11px] text-slate-400">{isUr ? 'کلاؤڈ اسٹوریج مرر' : 'Cloud Storage Mirror'}</div>
            <div className="text-xs font-bold text-slate-200 mt-1 flex items-center gap-1">
              <Cloud className="w-3.5 h-3.5 text-[#D4AF37]" />
              <span>{backupSettings.cloudStorageMirrorEnabled ? 'Enabled (Deploy Fn)' : 'Vault Only'}</span>
            </div>
          </div>
        </div>
      </div>

      {/* Automatic Backup Settings Drawer */}
      {settingsOpen && (
        <form
          onSubmit={handleSaveBackupSettings}
          className="bg-white border border-slate-200 rounded-xl p-5 space-y-4 text-xs shadow-xs"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
            <div className="flex items-center gap-2">
              <Settings className="w-4 h-4 text-[#B5891B]" />
              <div>
                <h3 className="text-sm font-bold text-slate-900">{t(lang, 'autoBackupSettingsBtn')}</h3>
                <p className="text-[11px] text-slate-500">
                  {isUr
                    ? 'روزانہ پاکستان کے معیاری وقت کے مطابق خودکار بیک اپ، 30 دن برقرار رکھنے اور ہفتہ وار بیک اپ کی حفاظت سیٹ کریں۔'
                    : 'Configure automated PKT daily backup schedule, 30-day retention window, and Cloud Storage mirror policy.'}
                </p>
              </div>
            </div>
            {backupSettings.lastAutoBackupAtPkt && (
              <span className="text-[11px] text-emerald-700 font-semibold tabular-nums">
                Last Auto Backup: {backupSettings.lastAutoBackupAtPkt}
              </span>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <label className="flex items-center gap-2.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 cursor-pointer">
              <input
                type="checkbox"
                checked={backupSettings.autoBackupEnabled}
                onChange={(e) =>
                  setBackupSettings({ ...backupSettings, autoBackupEnabled: e.target.checked })
                }
                className="w-4 h-4 accent-[#080A0F]"
              />
              <div>
                <div className="font-bold text-slate-900">
                  {isUr ? 'روزانہ خودکار بیک اپ فعال' : 'Enable Daily Auto-Backup'}
                </div>
                <div className="text-[11px] text-slate-500">Asia/Karachi (PKT)</div>
              </div>
            </label>

            <div>
              <label className="block font-semibold text-slate-700 mb-1">
                {isUr ? 'روزانہ بیک اپ کا وقت (PKT گھنٹہ)' : 'Daily Schedule Hour (PKT 0–23)'}
              </label>
              <input
                type="number"
                min={0}
                max={23}
                value={backupSettings.schedulePktHour}
                onChange={(e) =>
                  setBackupSettings({ ...backupSettings, schedulePktHour: Number(e.target.value || 2) })
                }
                className="w-full h-9 px-3 rounded-lg border border-slate-300 tabular-nums"
              />
            </div>

            <div>
              <label className="block font-semibold text-slate-700 mb-1">
                {isUr ? 'بیک اپ محفوظ رکھنے کے دن' : 'Daily Retention Days'}
              </label>
              <input
                type="number"
                min={7}
                max={365}
                value={backupSettings.retentionDays}
                onChange={(e) =>
                  setBackupSettings({ ...backupSettings, retentionDays: Number(e.target.value || 30) })
                }
                className="w-full h-9 px-3 rounded-lg border border-slate-300 tabular-nums"
              />
            </div>

            <label className="flex items-center gap-2.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 cursor-pointer">
              <input
                type="checkbox"
                checked={backupSettings.cloudStorageMirrorEnabled}
                onChange={(e) =>
                  setBackupSettings({ ...backupSettings, cloudStorageMirrorEnabled: e.target.checked })
                }
                className="w-4 h-4 accent-[#080A0F]"
              />
              <div>
                <div className="font-bold text-slate-900">
                  {isUr ? 'کلاؤڈ اسٹوریج مرر محفوظ کریں' : 'Cloud Storage JSON Mirror'}
                </div>
                <div className="text-[11px] text-slate-500">Protected Bucket Archive</div>
              </div>
            </label>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <span className="text-[11px] text-slate-500">
              {isUr
                ? 'نوٹ: بیک گراؤنڈ 24/7 خودکار شیڈولنگ کے لیے Firebase Cloud Functions تعینات ہونا ضروری ہے۔ آخری محفوظ بیک اپ کبھی حذف نہیں ہو گا۔'
                : 'Note: 24/7 background scheduling runs via deployed Cloud Function dailyPlatformBackupFn (02:00 AM PKT). Weekly backups are kept longer & the last valid backup can never be deleted.'}
            </span>
            <button
              type="submit"
              disabled={savingSettings}
              className="h-9 px-4 rounded-lg bg-[#080A0F] text-[#D4AF37] font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
            >
              <Save className="w-3.5 h-3.5" />
              <span>{savingSettings ? 'Saving...' : t(lang, 'save')}</span>
            </button>
          </div>
        </form>
      )}

      {/* Backup History Table OR Restore Audit Logs */}
      {subTab === 'history' ? (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-xs">
          <div className="px-4 py-3 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <History className="w-4 h-4 text-[#B5891B]" />
              <h3 className="text-sm font-bold text-slate-900">
                {t(lang, 'viewBackupHistoryBtn')} ({backups.length})
              </h3>
            </div>
            <span className="text-[11px] text-slate-500">
              {isUr
                ? 'بحال کرنے سے پہلے موجودہ ڈیٹا کا خودکار سیفٹی بیک اپ بنے گا'
                : 'SHA-256 verified · Pre-restore safety snapshot auto-created before every restore'}
            </span>
          </div>

          {backups.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-500">
              {loading
                ? t(lang, 'loading')
                : isUr
                ? 'ابھی کوئی بیک اپ موجود نہیں۔ اوپر "ابھی بیک اپ بنائیں" بٹن دبائیں۔'
                : 'No backup snapshots stored yet. Click "BACKUP NOW" above to create your first verified snapshot.'}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-start">
                <thead className="bg-slate-900 text-[#F6E27A] text-[11px] uppercase">
                  <tr>
                    <th className="py-2.5 px-3">{isUr ? 'بیک اپ آئی ڈی اور تاریخ (PKT)' : 'Backup ID & PKT Time'}</th>
                    <th className="py-2.5 px-3">{isUr ? 'قسم' : 'Type'}</th>
                    <th className="py-2.5 px-3">{isUr ? 'سائز اور تعداد' : 'Size & Counts'}</th>
                    <th className="py-2.5 px-3">{isUr ? 'SHA-256 تصدیق' : 'Verification & Checksum'}</th>
                    <th className="py-2.5 px-3 text-end">{isUr ? 'اعمال' : 'Controls'}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {backups.map((b) => {
                    const isLastValid =
                      validBackupsCount <= 1 && b.verificationStatus === 'valid' && b.status !== 'failed';
                    const busy = busyId === b.id;
                    return (
                      <tr key={b.id} className="hover:bg-slate-50">
                        <td className="py-2.5 px-3">
                          <div className="font-mono font-bold text-slate-900 text-[11px]">{b.id}</div>
                          <div className="text-[11px] text-slate-600 tabular-nums mt-0.5 flex items-center gap-1">
                            <Clock className="w-3 h-3 text-slate-400" />
                            <span>{b.createdAtPkt}</span>
                          </div>
                          <div className="text-[10px] text-slate-400 mt-0.5">{b.storageLocation}</div>
                        </td>
                        <td className="py-2.5 px-3">
                          <div className="font-semibold text-slate-800">{formatTriggerLabel(b.triggerType)}</div>
                          <div className="text-[10px] uppercase tracking-wider text-slate-500 mt-0.5">
                            Tier: {b.retentionTier}
                          </div>
                        </td>
                        <td className="py-2.5 px-3 tabular-nums">
                          <div className="font-bold text-slate-900">
                            {b.sizeBytes > 0 ? `${(b.sizeBytes / 1024).toFixed(1)} KB` : '0 KB'}
                          </div>
                          {b.recordCounts && (
                            <div className="text-[10px] text-slate-500 mt-0.5">
                              {b.recordCounts.shops ?? 0} shops · {b.recordCounts.users ?? 0} users ·{' '}
                              {b.recordCounts.subscription_payments ?? 0} payments
                            </div>
                          )}
                        </td>
                        <td className="py-2.5 px-3">
                          <div className="flex items-center gap-1.5">
                            {b.verificationStatus === 'valid' && b.status !== 'failed' ? (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[10px] font-bold uppercase">
                                <CheckCircle2 className="w-3 h-3" />
                                <span>Verified Valid</span>
                              </span>
                            ) : b.verificationStatus === 'corrupted' || b.status === 'failed' ? (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-rose-100 text-rose-800 text-[10px] font-bold uppercase">
                                <AlertTriangle className="w-3 h-3" />
                                <span>{b.status === 'failed' ? 'Failed' : 'Corrupted'}</span>
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 text-[10px] font-bold uppercase">
                                <span>Unverified</span>
                              </span>
                            )}
                          </div>
                          {b.checksumSha256 && (
                            <div className="font-mono text-[10px] text-slate-500 mt-1">
                              SHA256: {b.checksumSha256.slice(0, 14)}...
                            </div>
                          )}
                          {b.errorMessage && (
                            <div className="text-[10px] text-rose-700 mt-0.5">{b.errorMessage}</div>
                          )}
                        </td>
                        <td className="py-2.5 px-3">
                          <div className="flex flex-wrap items-center justify-end gap-1.5">
                            <button
                              type="button"
                              disabled={busy || b.chunkCount === 0}
                              onClick={() => void handleVerifyBackup(b)}
                              className="h-7 px-2.5 rounded-md border border-slate-300 bg-white hover:bg-slate-100 text-slate-800 text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                              title={t(lang, 'verifyBackupBtn')}
                            >
                              <ShieldCheck className="w-3 h-3 text-emerald-600" />
                              <span>{t(lang, 'verifyBackupBtn')}</span>
                            </button>

                            <button
                              type="button"
                              disabled={busy || b.chunkCount === 0}
                              onClick={() => void handleDownloadBackup(b)}
                              className="h-7 px-2.5 rounded-md border border-slate-300 bg-white hover:bg-slate-100 text-slate-800 text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                              title={t(lang, 'downloadBackupBtn')}
                            >
                              <Download className="w-3 h-3 text-slate-700" />
                              <span>{t(lang, 'downloadBackupBtn')}</span>
                            </button>

                            <button
                              type="button"
                              disabled={busy || b.status === 'failed' || b.chunkCount === 0}
                              onClick={() => {
                                setRestoreTarget(b);
                                setRestoreConfirmText('');
                              }}
                              className="h-7 px-2.5 rounded-md bg-[#080A0F] hover:bg-slate-800 text-[#D4AF37] text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                              title={t(lang, 'restoreBackupBtn')}
                            >
                              <RotateCcw className="w-3 h-3" />
                              <span>{t(lang, 'restoreBackupBtn')}</span>
                            </button>

                            <button
                              type="button"
                              disabled={busy || isLastValid}
                              onClick={() => setDeleteTarget(b)}
                              className="h-7 px-2.5 rounded-md border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer disabled:opacity-40"
                              title={
                                isLastValid
                                  ? 'Safety lock: cannot delete the last valid backup'
                                  : t(lang, 'deleteOldBackupBtn')
                              }
                            >
                              <Trash2 className="w-3 h-3" />
                              <span>{t(lang, 'deleteOldBackupBtn')}</span>
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      ) : (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-xs">
          <div className="px-4 py-3 border-b border-slate-100 flex items-center gap-2">
            <RotateCcw className="w-4 h-4 text-[#B5891B]" />
            <h3 className="text-sm font-bold text-slate-900">
              {isUr ? 'بیک اپ بحالی کے مکمل آڈٹ لاگز' : 'Platform Restore Audit Logs'} ({restoreLogs.length})
            </h3>
          </div>
          {restoreLogs.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-500">
              {isUr ? 'ابھی تک کوئی بیک اپ بحال نہیں کیا گیا۔' : 'No platform restores have been executed.'}
            </div>
          ) : (
            <div className="divide-y divide-slate-100 text-xs">
              {restoreLogs.map((rlog) => (
                <div key={rlog.id} className="px-4 py-3 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-mono font-bold text-slate-900">{rlog.backupId}</span>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                          rlog.status === 'completed'
                            ? 'bg-emerald-100 text-emerald-800'
                            : 'bg-rose-100 text-rose-800'
                        }`}
                      >
                        {rlog.status}
                      </span>
                    </div>
                    <div className="text-slate-600 mt-0.5">{rlog.notes}</div>
                    <div className="text-[11px] text-slate-400 mt-0.5">
                      By: {rlog.actorName} ({rlog.actorEmail})
                    </div>
                  </div>
                  <div className="text-[11px] text-slate-500 tabular-nums">
                    {rlog.restoredAtPkt || formatUtcToKarachi(rlog.restoredAtUtc).pktDisplay}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Explicit Double-Confirmation Warning Modal before Restoring */}
      {restoreTarget && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <form
            onSubmit={handleConfirmRestore}
            className="bg-white rounded-2xl border-2 border-amber-500 max-w-md w-full p-5 space-y-4 text-xs shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <div className="flex items-center gap-2 text-amber-900">
                <AlertTriangle className="w-5 h-5 text-amber-600" />
                <div>
                  <h3 className="font-bold text-sm">{t(lang, 'restoreBackupBtn')} — Confirm Recovery</h3>
                  <p className="text-[11px] text-amber-700 font-semibold" dir="rtl">
                    بیک اپ بحال کرنے کی حتمی تصدیق
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setRestoreTarget(null)}
                className="p-1 text-slate-400 hover:text-slate-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="rounded-lg bg-amber-50 border border-amber-200 p-3 space-y-1.5 text-amber-950">
              <p className="font-semibold">
                Restoring snapshot <span className="font-mono">{restoreTarget.id}</span> ({restoreTarget.createdAtPkt}).
              </p>
              <p>
                Safety Guarantee: The system will first verify the SHA-256 checksum and automatically create a{' '}
                <strong>Pre-Restore Safety Snapshot</strong> of live data before applying restored documents.
              </p>
              <p dir="rtl" className="text-amber-900 font-medium pt-1">
                حفاظتی اصول: ڈیٹا بحال کرنے سے پہلے موجودہ لائیو ڈیٹا کا ایک خودکار سیفٹی بیک اپ محفوظ کیا جائے گا۔
              </p>
            </div>

            <div>
              <label className="block font-bold text-slate-700 mb-1">
                Type <span className="font-mono text-rose-700">RESTORE</span> below to proceed *
              </label>
              <input
                type="text"
                required
                value={restoreConfirmText}
                onChange={(e) => setRestoreConfirmText(e.target.value)}
                placeholder="RESTORE"
                className="w-full h-9 px-3 rounded-lg border border-slate-300 font-mono uppercase"
              />
            </div>

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setRestoreTarget(null)}
                className="h-9 px-4 rounded-lg border border-slate-300 text-slate-700 font-medium cursor-pointer"
              >
                {t(lang, 'cancel')}
              </button>
              <button
                type="submit"
                disabled={restoring || restoreConfirmText.trim().toUpperCase() !== 'RESTORE'}
                className="h-9 px-4 rounded-lg bg-[#080A0F] text-[#D4AF37] font-extrabold cursor-pointer disabled:opacity-50"
              >
                {restoring
                  ? isUr
                    ? 'بحال ہو رہا ہے...'
                    : 'Snapshotting & Restoring...'
                  : t(lang, 'restoreBackupBtn')}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Delete Old Backup Confirmation Modal */}
      {deleteTarget && (
        <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-rose-200 max-w-md w-full p-5 space-y-4 text-xs shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h3 className="font-bold text-sm text-rose-900">{t(lang, 'deleteOldBackupBtn')}</h3>
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="p-1 text-slate-400 hover:text-slate-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-slate-700 leading-relaxed">
              Delete backup snapshot <span className="font-mono font-bold">{deleteTarget.id}</span> (created{' '}
              {deleteTarget.createdAtPkt})? At least one verified valid backup is always protected from deletion.
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="h-9 px-4 rounded-lg border border-slate-300 text-slate-700 font-medium cursor-pointer"
              >
                {t(lang, 'cancel')}
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={() => void handleConfirmDelete()}
                className="h-9 px-4 rounded-lg bg-rose-700 hover:bg-rose-800 text-white font-bold cursor-pointer disabled:opacity-60"
              >
                {deleting ? 'Deleting...' : t(lang, 'deleteOldBackupBtn')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
