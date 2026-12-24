import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  ArrowLeftRight,
  Crown,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  UserCheck,
  UserMinus,
  UserPlus,
  X,
} from 'lucide-react';
import {
  DEFAULT_SECONDARY_SUPER_ADMIN_PERMISSIONS,
  createOrdinaryAccountByPrimaryAdmin,
  fetchSuperAdminsDirectory,
  isPrimarySuperAdminUser,
  isSyntheticAuthEmail,
  promoteUserToSecondarySuperAdmin,
  switchPrimaryAdminToOrdinaryAccount,
  updateSecondarySuperAdmin,
} from '../lib/firebaseAuthShop';
import { formatUtcToKarachi } from '../lib/timePkt';
import type {
  PlatformUserRow,
  SecondarySuperAdminPermissions,
  ShopDocument,
  SuperAdminRecord,
  User,
} from '../types';

interface SuperAdminManagementPanelProps {
  user: User;
  users: PlatformUserRow[];
  shops: ShopDocument[];
  onRefreshPlatform: () => Promise<void>;
  onNotify: (msg: string, type?: 'success' | 'error') => void;
}

const PERMISSION_LABELS: Array<{ key: keyof SecondarySuperAdminPermissions; label: string; desc: string }> = [
  { key: 'canViewUsers', label: 'View Users & Emails', desc: 'Inspect platform owners & employees directory' },
  { key: 'canManageUsers', label: 'Manage Users & Accounts', desc: 'Edit roles, suspend or restore ordinary accounts' },
  { key: 'canManagePayments', label: 'Review Subscription Payments', desc: 'Approve or reject submitted Easypaisa renewals' },
  { key: 'canSuspendShops', label: 'Suspend / Restore Shops', desc: 'Toggle active/suspended state (never extra time)' },
  { key: 'canViewAuditLogs', label: 'View Audit Logs', desc: 'Inspect Super Admin and security event logs' },
  { key: 'canViewBackups', label: 'Manage Cloud Backups', desc: 'Create, download, or verify platform backups' },
  { key: 'canViewHealthChecks', label: 'View System Health Checks', desc: 'Check database, auth, rules, and rate-limit health' },
  { key: 'canViewConsolidatedReports', label: 'View Consolidated Stock & P&L', desc: 'Inspect cross-shop reports & sales analytics' },
];

export function SuperAdminManagementPanel({
  user,
  users,
  shops,
  onRefreshPlatform,
  onNotify,
}: SuperAdminManagementPanelProps) {
  const [admins, setAdmins] = useState<SuperAdminRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyUid, setBusyUid] = useState<string | null>(null);

  // Promote existing verified user
  const [selectedCandidateUid, setSelectedCandidateUid] = useState('');
  const [promoteNote, setPromoteNote] = useState('');
  const [promotePerms, setPromotePerms] = useState<SecondarySuperAdminPermissions>({
    ...DEFAULT_SECONDARY_SUPER_ADMIN_PERMISSIONS,
  });
  const [promoting, setPromoting] = useState(false);

  // Edit Secondary Admin Permissions Modal
  const [editingAdmin, setEditingAdmin] = useState<SuperAdminRecord | null>(null);
  const [editPerms, setEditPerms] = useState<SecondarySuperAdminPermissions>({
    ...DEFAULT_SECONDARY_SUPER_ADMIN_PERMISSIONS,
  });
  const [savingPerms, setSavingPerms] = useState(false);

  // Create Ordinary Account Form (Owner / Employee under another email)
  const [ordinaryForm, setOrdinaryForm] = useState({
    name: '',
    email: '',
    password: '',
    phone: '',
    role: 'owner' as 'owner' | 'employee',
    shopName: '',
    shopId: shops[0]?.shopId || '',
  });
  const [creatingOrdinary, setCreatingOrdinary] = useState(false);
  const [showOrdinaryPw, setShowOrdinaryPw] = useState(false);
  const [showSwitchPw, setShowSwitchPw] = useState(false);

  // Clean Session Switch Form
  const [switchForm, setSwitchForm] = useState({
    email: '',
    password: '',
    confirmed: false,
  });
  const [switchingSession, setSwitchingSession] = useState(false);

  const isPrimary = isPrimarySuperAdminUser(user);

  const loadAdmins = useCallback(async () => {
    if (!isPrimary) return;
    setLoading(true);
    try {
      const list = await fetchSuperAdminsDirectory(user);
      setAdmins(list);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to load Super Admins.', 'error');
    } finally {
      setLoading(false);
    }
  }, [isPrimary, user, onNotify]);

  useEffect(() => {
    void loadAdmins();
  }, [loadAdmins]);

  if (!isPrimary) {
    return (
      <div className="p-6 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-sm font-semibold">
        Restricted: Super Admin Management &amp; Authority Controls are exclusively reserved for the Primary Super Admin.
      </div>
    );
  }

  const eligibleCandidates = users.filter((u) => {
    if (u.role === 'super_admin' || u.status === 'suspended' || u.status === 'removed') return false;
    const candidateEmail = (u.contactEmail || u.email || '').trim().toLowerCase();
    return Boolean(candidateEmail && !isSyntheticAuthEmail(candidateEmail) && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(candidateEmail));
  });

  const secondaryAdmins = admins.filter((a) => a.adminTier !== 'primary');

  const handlePromoteSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!selectedCandidateUid) {
      onNotify('Please select a verified email account to promote.', 'error');
      return;
    }
    setPromoting(true);
    try {
      const created = await promoteUserToSecondarySuperAdmin(user, {
        targetUid: selectedCandidateUid,
        permissions: promotePerms,
        note: promoteNote,
      });
      onNotify(`Promoted ${created.name} (${created.email}) to Secondary Super Admin.`);
      setSelectedCandidateUid('');
      setPromoteNote('');
      setPromotePerms({ ...DEFAULT_SECONDARY_SUPER_ADMIN_PERMISSIONS });
      await Promise.all([loadAdmins(), onRefreshPlatform()]);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Promotion failed.', 'error');
    } finally {
      setPromoting(false);
    }
  };

  const handleAdminStatusChange = async (
    record: SuperAdminRecord,
    status: 'active' | 'suspended' | 'removed'
  ) => {
    setBusyUid(record.uid);
    try {
      await updateSecondarySuperAdmin(user, record.uid, {
        status,
        reason:
          status === 'removed'
            ? 'Demoted & removed from Super Admin role by Primary Super Admin'
            : status === 'suspended'
              ? 'Suspended by Primary Super Admin'
              : 'Reactivated by Primary Super Admin',
      });
      onNotify(`Secondary Super Admin ${record.name} -> ${status}.`);
      await Promise.all([loadAdmins(), onRefreshPlatform()]);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Action failed.', 'error');
    } finally {
      setBusyUid(null);
    }
  };

  const handleSavePermissions = async (e: FormEvent) => {
    e.preventDefault();
    if (!editingAdmin) return;
    setSavingPerms(true);
    try {
      await updateSecondarySuperAdmin(user, editingAdmin.uid, {
        adminPermissions: editPerms,
        reason: 'Updated Secondary Super Admin permissions',
      });
      onNotify(`Permissions updated for ${editingAdmin.name}.`);
      setEditingAdmin(null);
      await loadAdmins();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to update permissions.', 'error');
    } finally {
      setSavingPerms(false);
    }
  };

  const handleCreateOrdinaryAccount = async (e: FormEvent) => {
    e.preventDefault();
    setCreatingOrdinary(true);
    try {
      const created = await createOrdinaryAccountByPrimaryAdmin(user, {
        ...ordinaryForm,
        shopId: ordinaryForm.shopId || shops[0]?.shopId,
      });
      onNotify(`Created ordinary ${created.role} account (${created.email}). Your Primary Super Admin session remained active.`);
      setSwitchForm((prev) => ({
        ...prev,
        email: created.email,
        password: ordinaryForm.password,
      }));
      setOrdinaryForm({
        name: '',
        email: '',
        password: '',
        phone: '',
        role: 'owner',
        shopName: '',
        shopId: shops[0]?.shopId || '',
      });
      await onRefreshPlatform();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to create ordinary account.', 'error');
    } finally {
      setCreatingOrdinary(false);
    }
  };

  const handleSwitchSession = async (e: FormEvent) => {
    e.preventDefault();
    if (!switchForm.confirmed) {
      onNotify('Please tick the confirmation checkbox before switching out of Primary Super Admin.', 'error');
      return;
    }
    setSwitchingSession(true);
    try {
      await switchPrimaryAdminToOrdinaryAccount(user, switchForm.email, switchForm.password);
      onNotify(`Switched cleanly to ${switchForm.email}.`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Session switch failed.', 'error');
      setSwitchingSession(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Primary Authority Banner (Visible ONLY to authenticated Primary Super Admin) */}
      <div className="rounded-2xl bg-[#090B10] border border-[#D4AF37]/45 p-5 text-white flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div className="flex items-start gap-3.5">
          <div className="w-11 h-11 rounded-xl bg-gradient-to-br from-[#F6E27A] via-[#D4AF37] to-[#8B6914] text-[#080A0F] flex items-center justify-center shrink-0">
            <Crown className="w-6 h-6" />
          </div>
          <div>
            <div className="text-[11px] font-bold uppercase tracking-[0.18em] text-[#D4AF37]">
              Primary Super Admin Authority · Private Session View
            </div>
            <h2 className="font-display text-lg font-bold text-white mt-0.5">
              {user.name} · Verified Primary Root Account
            </h2>
            <p className="text-xs text-[#E8D595] mt-0.5">
              Authenticated Private Email: <strong className="font-mono">{user.email}</strong> (Hidden from all ordinary users, Shop Owners, employees &amp; Secondary Super Admins)
            </p>
          </div>
        </div>
        <div className="px-3 py-1.5 rounded-lg bg-emerald-500/15 border border-emerald-400/40 text-emerald-200 text-xs font-bold inline-flex items-center gap-1.5 shrink-0">
          <Lock className="w-3.5 h-3.5" />
          <span>Immune to Deletion / Suspension</span>
        </div>
      </div>

      {/* Promote Secondary Super Admin + Rules */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <form
          onSubmit={handlePromoteSubmit}
          className="bg-white border border-slate-200 rounded-xl p-5 space-y-4 text-xs"
        >
          <div className="flex items-center justify-between border-b border-slate-100 pb-3">
            <div className="flex items-center gap-2">
              <UserPlus className="w-4 h-4 text-[#A8821A]" />
              <h3 className="font-display text-sm font-bold text-[#090B10]">
                Promote Verified Account to Secondary Super Admin
              </h3>
            </div>
          </div>

          <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-[11px] text-amber-950 flex items-start gap-2">
            <ShieldAlert className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
            <span>
              Secondary Super Admins can NEVER approve/grant Extra Payment Time, view Extra Time Requests, promote/demote Super Admins, or view/modify the Primary Super Admin account.
            </span>
          </div>

          <div>
            <label className="block font-semibold text-slate-700 mb-1">
              Select Verified-Email User Account *
            </label>
            <select
              required
              value={selectedCandidateUid}
              onChange={(e) => setSelectedCandidateUid(e.target.value)}
              className="w-full h-10 px-3 rounded-lg border border-slate-300 bg-white"
            >
              <option value="">Choose eligible verified account...</option>
              {eligibleCandidates.map((u) => (
                <option key={u.uid} value={u.uid}>
                  {u.name} ({u.contactEmail || u.email}) — {u.role}
                </option>
              ))}
            </select>
            {eligibleCandidates.length === 0 && (
              <p className="text-[11px] text-slate-500 mt-1">
                No eligible non-admin users with real emails found. Create an ordinary email account first if needed.
              </p>
            )}
          </div>

          <div className="space-y-2">
            <div className="font-semibold text-slate-700">Delegated Secondary Admin Permissions</div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {PERMISSION_LABELS.map((item) => (
                <label
                  key={item.key}
                  className="p-2.5 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 flex items-start gap-2 cursor-pointer"
                >
                  <input
                    type="checkbox"
                    checked={Boolean(promotePerms[item.key])}
                    onChange={(e) =>
                      setPromotePerms((prev) => ({ ...prev, [item.key]: e.target.checked }))
                    }
                    className="mt-0.5 w-4 h-4 accent-[#090B10]"
                  />
                  <div>
                    <div className="font-bold text-slate-900">{item.label}</div>
                    <div className="text-[10px] text-slate-500">{item.desc}</div>
                  </div>
                </label>
              ))}
            </div>
          </div>

          <div>
            <label className="block font-semibold text-slate-700 mb-1">Audit Note (Optional)</label>
            <input
              value={promoteNote}
              onChange={(e) => setPromoteNote(e.target.value)}
              placeholder="e.g., Regional payment & user support supervisor"
              className="w-full h-9 px-3 rounded-lg border border-slate-300"
            />
          </div>

          <button
            type="submit"
            disabled={promoting || !selectedCandidateUid}
            className="w-full h-10 rounded-lg bg-[#090B10] text-[#D4AF37] font-bold flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
          >
            <ShieldCheck className="w-4 h-4" />
            <span>{promoting ? 'Promoting...' : 'Promote to Secondary Super Admin'}</span>
          </button>
        </form>

        {/* Create Ordinary Account + Clean Session Switch */}
        <div className="space-y-5">
          <form
            onSubmit={handleCreateOrdinaryAccount}
            className="bg-white border border-slate-200 rounded-xl p-5 space-y-3 text-xs"
          >
            <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
              <UserCheck className="w-4 h-4 text-emerald-700" />
              <div>
                <h3 className="font-display text-sm font-bold text-[#090B10]">
                  Create Ordinary User Account Under Separate Email
                </h3>
                <p className="text-[11px] text-slate-500">
                  Creates an isolated Shop Owner or Employee account without exposing or altering Primary Super Admin.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <input
                required
                placeholder="Full Name *"
                value={ordinaryForm.name}
                onChange={(e) => setOrdinaryForm({ ...ordinaryForm, name: e.target.value })}
                className="h-9 px-3 rounded-lg border border-slate-300"
              />
              <input
                required
                type="email"
                placeholder="Separate Email *"
                value={ordinaryForm.email}
                onChange={(e) => setOrdinaryForm({ ...ordinaryForm, email: e.target.value })}
                className="h-9 px-3 rounded-lg border border-slate-300"
              />
              <div className="relative">
                <input
                  required
                  type={showOrdinaryPw ? 'text' : 'password'}
                  minLength={8}
                  autoComplete="new-password"
                  placeholder="Password (8+ chars) *"
                  value={ordinaryForm.password}
                  onChange={(e) => setOrdinaryForm({ ...ordinaryForm, password: e.target.value })}
                  className="w-full h-9 ps-3 pe-9 rounded-lg border border-slate-300"
                />
                <button
                  type="button"
                  onClick={() => setShowOrdinaryPw((v) => !v)}
                  aria-label={showOrdinaryPw ? 'Hide ordinary user password' : 'Show ordinary user password'}
                  className="absolute top-0.5 end-0.5 w-8 h-8 flex items-center justify-center text-slate-500 cursor-pointer"
                >
                  {showOrdinaryPw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
              <input
                required
                placeholder="Mobile Number *"
                value={ordinaryForm.phone}
                onChange={(e) => setOrdinaryForm({ ...ordinaryForm, phone: e.target.value })}
                className="h-9 px-3 rounded-lg border border-slate-300 font-mono"
              />
              <select
                value={ordinaryForm.role}
                onChange={(e) =>
                  setOrdinaryForm({ ...ordinaryForm, role: e.target.value as 'owner' | 'employee' })
                }
                className="h-9 px-3 rounded-lg border border-slate-300 bg-white"
              >
                <option value="owner">Ordinary Shop Owner</option>
                <option value="employee">Ordinary Shop Employee</option>
              </select>
              {ordinaryForm.role === 'owner' ? (
                <input
                  placeholder="Shop Name (Optional)"
                  value={ordinaryForm.shopName}
                  onChange={(e) => setOrdinaryForm({ ...ordinaryForm, shopName: e.target.value })}
                  className="h-9 px-3 rounded-lg border border-slate-300"
                />
              ) : (
                <select
                  required
                  value={ordinaryForm.shopId}
                  onChange={(e) => setOrdinaryForm({ ...ordinaryForm, shopId: e.target.value })}
                  className="h-9 px-3 rounded-lg border border-slate-300 bg-white"
                >
                  <option value="">Target Shop...</option>
                  {shops.map((s) => (
                    <option key={s.shopId} value={s.shopId}>
                      {s.name} ({s.shopCode})
                    </option>
                  ))}
                </select>
              )}
            </div>

            <button
              type="submit"
              disabled={creatingOrdinary}
              className="w-full h-9 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white font-bold cursor-pointer disabled:opacity-60"
            >
              {creatingOrdinary ? 'Creating Account...' : 'Create Isolated Ordinary Account'}
            </button>
          </form>

          {/* Clean Session Switching */}
          <form
            onSubmit={handleSwitchSession}
            className="bg-slate-900 border border-[#D4AF37]/40 rounded-xl p-5 space-y-3 text-xs text-white"
          >
            <div className="flex items-center gap-2 border-b border-white/10 pb-2.5">
              <ArrowLeftRight className="w-4 h-4 text-[#D4AF37]" />
              <div>
                <h3 className="font-display text-sm font-bold text-[#F6E27A]">
                  Secure Clean Session Switch (Ordinary Email)
                </h3>
                <p className="text-[11px] text-slate-300">
                  Completely signs out of Primary Super Admin so zero admin tokens, UI, or privileges leak into the ordinary session.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <input
                required
                type="email"
                placeholder="Ordinary Account Email *"
                value={switchForm.email}
                onChange={(e) => setSwitchForm({ ...switchForm, email: e.target.value })}
                className="h-9 px-3 rounded-lg border border-slate-700 bg-slate-800 text-white"
              />
              <div className="relative">
                <input
                  required
                  type={showSwitchPw ? 'text' : 'password'}
                  autoComplete="current-password"
                  placeholder="Ordinary Account Password *"
                  value={switchForm.password}
                  onChange={(e) => setSwitchForm({ ...switchForm, password: e.target.value })}
                  className="w-full h-9 ps-3 pe-9 rounded-lg border border-slate-700 bg-slate-800 text-white"
                />
                <button
                  type="button"
                  onClick={() => setShowSwitchPw((v) => !v)}
                  aria-label={showSwitchPw ? 'Hide account password' : 'Show account password'}
                  className="absolute top-0.5 end-0.5 w-8 h-8 flex items-center justify-center text-slate-400 hover:text-white cursor-pointer"
                >
                  {showSwitchPw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <label className="flex items-start gap-2 text-[11px] text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={switchForm.confirmed}
                onChange={(e) => setSwitchForm({ ...switchForm, confirmed: e.target.checked })}
                className="mt-0.5 accent-[#D4AF37]"
              />
              <span>
                Confirm clean sign-out from Primary Super Admin and sign in as an isolated ordinary user.
              </span>
            </label>

            <button
              type="submit"
              disabled={switchingSession || !switchForm.confirmed}
              className="w-full h-9 rounded-lg bg-[#D4AF37] text-[#080A0F] font-bold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <ArrowLeftRight className="w-3.5 h-3.5" />
              <span>{switchingSession ? 'Switching Session...' : 'Sign Out & Switch to Ordinary Account'}</span>
            </button>
          </form>
        </div>
      </div>

      {/* Secondary Super Admins Directory */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between gap-2">
          <h3 className="text-sm font-bold text-slate-900">
            Super Admin Directory ({secondaryAdmins.length} Secondary + 1 Primary Protected)
          </h3>
          <button
            type="button"
            onClick={() => void loadAdmins()}
            className="h-8 px-3 rounded-lg border border-slate-200 text-xs font-semibold flex items-center gap-1 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="bg-slate-900 text-amber-400 text-[11px] uppercase">
              <tr>
                <th className="py-2.5 px-3">Admin Name &amp; Email</th>
                <th className="py-2.5 px-3">Tier</th>
                <th className="py-2.5 px-3">Status</th>
                <th className="py-2.5 px-3">Granted Permissions</th>
                <th className="py-2.5 px-3">Updated (PKT)</th>
                <th className="py-2.5 px-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {/* Always show immutable Primary Super Admin row ONLY inside Primary's own screen */}
              <tr className="bg-amber-50/40">
                <td className="py-2.5 px-3">
                  <div className="font-bold text-[#090B10] flex items-center gap-1.5">
                    <Crown className="w-3.5 h-3.5 text-[#A8821A]" />
                    <span>{user.name}</span>
                  </div>
                  <div className="font-mono text-[11px] text-slate-600">{user.email}</div>
                </td>
                <td className="py-2.5 px-3">
                  <span className="px-2 py-0.5 rounded bg-[#090B10] text-[#D4AF37] font-bold text-[10px] uppercase">
                    PRIMARY ROOT
                  </span>
                </td>
                <td className="py-2.5 px-3">
                  <span className="px-2 py-0.5 rounded bg-emerald-100 text-emerald-800 font-bold text-[10px] uppercase">
                    PERMANENT ACTIVE
                  </span>
                </td>
                <td className="py-2.5 px-3 text-[11px] text-slate-700">
                  Full Unrestricted Authority (Extra Time, Admin Control, Payments, Users, Backups)
                </td>
                <td className="py-2.5 px-3 text-slate-500">—</td>
                <td className="py-2.5 px-3 text-right text-[11px] font-semibold text-slate-400">
                  Protected
                </td>
              </tr>

              {secondaryAdmins.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-slate-400">
                    No Secondary Super Admins appointed yet.
                  </td>
                </tr>
              ) : (
                secondaryAdmins.map((sa) => {
                  const enabledPerms = PERMISSION_LABELS.filter(
                    (p) => sa.adminPermissions?.[p.key]
                  ).map((p) => p.label);
                  return (
                    <tr key={sa.uid} className="hover:bg-slate-50">
                      <td className="py-2.5 px-3">
                        <div className="font-bold text-slate-900">{sa.name}</div>
                        <div className="font-mono text-[11px] text-slate-500">{sa.email}</div>
                      </td>
                      <td className="py-2.5 px-3">
                        <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-800 font-bold text-[10px] uppercase">
                          SECONDARY
                        </span>
                      </td>
                      <td className="py-2.5 px-3">
                        <span
                          className={`px-2 py-0.5 rounded font-bold text-[10px] uppercase ${
                            sa.status === 'active'
                              ? 'bg-emerald-100 text-emerald-800'
                              : sa.status === 'suspended'
                                ? 'bg-amber-100 text-amber-800'
                                : 'bg-rose-100 text-rose-800'
                          }`}
                        >
                          {sa.status}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 text-[11px] text-slate-600 max-w-xs">
                        {enabledPerms.length > 0 ? enabledPerms.join(', ') : 'View-only minimal'}
                      </td>
                      <td className="py-2.5 px-3 text-slate-500 tabular-nums">
                        {sa.updatedAtUtc ? formatUtcToKarachi(sa.updatedAtUtc).pktDisplay : '—'}
                      </td>
                      <td className="py-2.5 px-3 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              setEditingAdmin(sa);
                              setEditPerms({
                                ...DEFAULT_SECONDARY_SUPER_ADMIN_PERMISSIONS,
                                ...(sa.adminPermissions || {}),
                              });
                            }}
                            className="px-2.5 py-1 rounded border border-slate-200 hover:bg-slate-100 text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                          >
                            <KeyRound className="w-3 h-3" />
                            <span>Permissions</span>
                          </button>
                          {sa.status !== 'removed' && (
                            <button
                              type="button"
                              disabled={busyUid === sa.uid}
                              onClick={() =>
                                void handleAdminStatusChange(
                                  sa,
                                  sa.status === 'active' ? 'suspended' : 'active'
                                )
                              }
                              className="px-2.5 py-1 rounded border border-amber-200 bg-amber-50 text-amber-900 text-[11px] font-semibold cursor-pointer"
                            >
                              {sa.status === 'active' ? 'Suspend' : 'Reactivate'}
                            </button>
                          )}
                          {sa.status !== 'removed' && (
                            <button
                              type="button"
                              disabled={busyUid === sa.uid}
                              onClick={() => void handleAdminStatusChange(sa, 'removed')}
                              className="px-2.5 py-1 rounded border border-rose-200 bg-rose-50 text-rose-700 text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                            >
                              <UserMinus className="w-3 h-3" />
                              <span>Remove</span>
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Modal: Edit Secondary Admin Permissions */}
      {editingAdmin && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <form
            onSubmit={handleSavePermissions}
            className="bg-white rounded-2xl border border-slate-200 max-w-lg w-full p-5 space-y-4 text-xs"
          >
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <div>
                <h3 className="font-display text-base font-bold text-[#090B10]">
                  Edit Permissions · {editingAdmin.name}
                </h3>
                <p className="text-[11px] text-slate-500">{editingAdmin.email}</p>
              </div>
              <button
                type="button"
                onClick={() => setEditingAdmin(null)}
                className="p-1 text-slate-400 hover:text-slate-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {PERMISSION_LABELS.map((item) => (
                <label
                  key={item.key}
                  className="p-2.5 rounded-lg border border-slate-200 bg-slate-50 flex items-start gap-2 cursor-pointer"
                >
                  <input
                    type="checkbox"
                    checked={Boolean(editPerms[item.key])}
                    onChange={(e) =>
                      setEditPerms((prev) => ({ ...prev, [item.key]: e.target.checked }))
                    }
                    className="mt-0.5 w-4 h-4 accent-[#090B10]"
                  />
                  <div>
                    <div className="font-bold text-slate-900">{item.label}</div>
                    <div className="text-[10px] text-slate-500">{item.desc}</div>
                  </div>
                </label>
              ))}
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-200">
              <button
                type="button"
                onClick={() => setEditingAdmin(null)}
                className="h-9 px-4 rounded-lg border border-slate-300 bg-white text-slate-700 font-medium cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingPerms}
                className="h-9 px-5 rounded-lg bg-[#090B10] text-[#D4AF37] font-bold cursor-pointer disabled:opacity-60"
              >
                {savingPerms ? 'Saving...' : 'Save Permissions'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
