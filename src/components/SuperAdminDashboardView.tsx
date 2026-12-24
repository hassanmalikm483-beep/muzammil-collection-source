import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  Activity,
  Archive,
  ArrowUpRight,
  BadgePercent,
  BarChart3,
  Bell,
  Building2,
  Cloud,
  Crown,
  Download,
  Eye,
  EyeOff,
  FileText,
  Filter,
  Globe2,
  Info,
  MessageCircle,
  MessageSquareHeart,
  Package,
  Pencil,
  Phone,
  Plus,
  Receipt,
  RefreshCw,
  RotateCcw,
  Search,
  Share2,
  ShieldCheck,
  Star,
  Store,
  Trash2,
  UserCheck,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import {
  createDirectEmployeeInShop,
  exportFullPlatformBackupJson,
  fetchSuperAdminConsolidatedData,
  fetchSuperAdminDashboardData,
  hasSuperAdminAccess,
  hasSuperAdminPermission,
  isPrimarySuperAdminUser,
  isSyntheticAuthEmail,
  superAdminCreateShopAndOwner,
  superAdminDeleteSaleRecord,
  superAdminDeleteShop,
  superAdminDeleteUserPermanently,
  superAdminUpdateShopDetails,
  superAdminUpdateShopStatus,
  superAdminUpdateUserProfile,
  superAdminUpdateUserStatus,
  type SuperAdminConsolidatedData,
  type SuperAdminPlatformReport,
} from '../lib/firebaseAuthShop';
import { auth } from '../lib/firebase';
import { formatUtcToKarachi } from '../lib/timePkt';
import { getKarachiCurrentYear, getKarachiTodayISO } from '../lib/dateUtils';
import { DEFAULT_COUNTRY, getCountryByIso } from '../lib/worldCountries';
import { CountrySelector } from './CountrySelector';
import { DateFilterBar, YearSelect } from './DateControls';
import { PrivacyPolicyView } from './PrivacyPolicyView';
import { SubscriptionStatusBadge } from './SubscriptionBannerAndModal';
import {
  SuperAdminAuditLogsPanel,
  SuperAdminHealthChecksPanel,
} from './SuperAdminAuditAndHealthPanel';
import { SuperAdminBackupsPanel } from './SuperAdminBackupsPanel';
import { SuperAdminStoragePanel } from './SuperAdminStoragePanel';
import { SuperAdminLanguageCountryPanel } from './SuperAdminLanguageCountryPanel';
import { SuperAdminManagementPanel } from './SuperAdminManagementPanel';
import { SuperAdminSubscriptionsPanel } from './SuperAdminSubscriptionsPanel';
import { SuperAdminMarketplaceCommissionsPanel } from './SuperAdminMarketplaceCommissionsPanel';
import { SuperAdminReferralsPanel } from './SuperAdminReferralsPanel';
import { SuperAdminAppInfoAndZipPanel } from './SuperAdminAppInfoAndZipPanel';
import { SuperAdminFeaturedShopsPanel } from './SuperAdminFeaturedShopsPanel';
import { SuperAdminPrivateFeedbackPanel } from './SuperAdminPrivateFeedbackPanel';
import { ComplaintsView } from './ComplaintsView';
import { AppStoreGuideView } from './AppStoreGuideView';
import {
  SUBSCRIPTION_PRICE_PKR,
  buildOwnerWhatsAppReminderLink,
  evaluateShopSubscription,
  fetchSuperAdminSubscriptionOverview,
} from '../lib/subscription';
import { formatPKR, t } from '../i18n';
import type { DatePreset, Language, PlatformUserRow, ShopDocument, SubscriptionPayment, User } from '../types';

interface SuperAdminDashboardViewProps {
  lang: Language;
  user: User;
  onEnterShop?: (shop: ShopDocument) => void;
  onOpenNotifications?: () => void;
  unreadNotificationsCount?: number;
  onNotify: (msg: string, type?: 'success' | 'error') => void;
}

export function SuperAdminDashboardView({
  lang,
  user,
  onEnterShop,
  onOpenNotifications,
  unreadNotificationsCount = 0,
  onNotify,
}: SuperAdminDashboardViewProps) {
  const [tab, setTab] = useState<
    | 'overview'
    | 'marketplace-commissions'
    | 'featured-shops'
    | 'private-feedback'
    | 'referrals'
    | 'complaints'
    | 'subscriptions'
    | 'admin-management'
    | 'audit-logs'
    | 'health-checks'
    | 'languages'
    | 'backups'
    | 'storage'
    | 'consolidated'
    | 'cross-sales'
    | 'app-info'
    | 'store-guide'
    | 'privacy'
  >('overview');
  const [report, setReport] = useState<SuperAdminPlatformReport | null>(null);
  const [consolidated, setConsolidated] = useState<SuperAdminConsolidatedData | null>(null);
  const [consolidatedShopFilter, setConsolidatedShopFilter] = useState('');
  const [consolidatedSearch, setConsolidatedSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [preset, setPreset] = useState<DatePreset>('this_month');
  const [startDate, setStartDate] = useState(() => getKarachiTodayISO());
  const [endDate, setEndDate] = useState(() => getKarachiTodayISO());
  const [year, setYear] = useState<number>(() => getKarachiCurrentYear());
  const [month, setMonth] = useState<string>('');
  const [filterShopId, setFilterShopId] = useState<string>('');
  const [filterOwner, setFilterOwner] = useState<string>('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [backingUpAll, setBackingUpAll] = useState(false);
  const [downloadingSourceZip, setDownloadingSourceZip] = useState(false);
  const [pendingPaymentsCount, setPendingPaymentsCount] = useState(0);
  const [subOverviewPayments, setSubOverviewPayments] = useState<SubscriptionPayment[]>([]);

  // User & Email Management filters & close confirmation
  const [userSearch, setUserSearch] = useState('');
  const [userRoleFilter, setUserRoleFilter] = useState<'all' | 'owner' | 'employee' | 'super_admin'>('all');
  const [userStatusFilter, setUserStatusFilter] = useState<'all' | 'active' | 'suspended' | 'inactive' | 'removed'>('all');
  const [closingUserConfirm, setClosingUserConfirm] = useState<PlatformUserRow | null>(null);
  const [closingUserReason, setClosingUserReason] = useState('');

  // Create Shop & Owner Modal
  const [showCreateShop, setShowCreateShop] = useState(false);
  const [creatingShop, setCreatingShop] = useState(false);
  const [createShopForm, setCreateShopForm] = useState({
    shopName: '',
    phone: '',
    whatsappNumber: '',
    countryIso: DEFAULT_COUNTRY.iso2,
    countryCode: '+92',
    alternativePhone: '',
    address: '',
    currency: 'PKR',
    ownerMode: 'new' as 'new' | 'self' | 'existing',
    ownerName: '',
    ownerEmail: '',
    ownerPassword: '',
    existingOwnerUid: '',
  });

  // Edit Shop Modal
  const [editingShop, setEditingShop] = useState<ShopDocument | null>(null);
  const [savingShop, setSavingShop] = useState(false);
  const [editShopForm, setEditShopForm] = useState({
    name: '',
    ownerName: '',
    phone: '',
    whatsappNumber: '',
    countryIso: DEFAULT_COUNTRY.iso2,
    countryCode: '+92',
    alternativePhone: '',
    address: '',
    currency: 'PKR',
    status: 'active' as 'active' | 'suspended',
  });

  // Delete Shop Modal
  const [deletingShop, setDeletingShop] = useState<ShopDocument | null>(null);
  const [deletingShopBusy, setDeletingShopBusy] = useState(false);

  // Create Direct Employee Modal
  const [showCreateEmp, setShowCreateEmp] = useState(false);
  const [creatingEmp, setCreatingEmp] = useState(false);
  const [createEmpForm, setCreateEmpForm] = useState({
    shopId: '',
    name: '',
    email: '',
    password: '',
    phone: '',
    maxDiscountPct: '0',
    maxDiscountFixed: '0',
  });
  const [showCreateOwnerPw, setShowCreateOwnerPw] = useState(false);
  const [showCreateEmpPw, setShowCreateEmpPw] = useState(false);

  // Edit User Modal
  const [editingUser, setEditingUser] = useState<PlatformUserRow | null>(null);
  const [savingUser, setSavingUser] = useState(false);
  const [editUserForm, setEditUserForm] = useState({
    name: '',
    role: 'employee' as 'owner' | 'employee',
    status: 'active' as 'active' | 'inactive' | 'suspended' | 'removed',
    shopId: '',
    removalReason: '',
  });

  // Delete Cross-Shop Bill Confirmation
  const [deletingSale, setDeletingSale] = useState<{
    id: string;
    shopId: string;
    invoiceNumber: string;
    finalPayable: number;
  } | null>(null);

  const loadData = useCallback(async () => {
    if (!hasSuperAdminAccess(user)) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError('');
    try {
      const canConsolidated = hasSuperAdminPermission(user, 'canViewConsolidatedReports');
      const canPayments = hasSuperAdminPermission(user, 'canManagePayments');
      const [res, cons, subOverview] = await Promise.all([
        fetchSuperAdminDashboardData(user, {
          preset,
          startDate,
          endDate,
          year,
          month,
          shopId: filterShopId,
          ownerEmail: filterOwner,
        }),
        canConsolidated ? fetchSuperAdminConsolidatedData(user).catch(() => null) : Promise.resolve(null),
        canPayments ? fetchSuperAdminSubscriptionOverview(user).catch(() => null) : Promise.resolve(null),
      ]);
      setReport(res);
      setConsolidated(cons);
      if (subOverview) {
        setSubOverviewPayments(subOverview.payments);
        setPendingPaymentsCount(subOverview.payments.filter((p) => p.status === 'pending').length);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load Super Admin analytics.');
    } finally {
      setLoading(false);
    }
  }, [user, preset, startDate, endDate, year, month, filterShopId, filterOwner]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  if (!hasSuperAdminAccess(user)) {
    return (
      <div className="p-6 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-sm font-semibold">
        Access Restricted: Super Admin console is available only to authorized Super Admin accounts.
      </div>
    );
  }

  const isPrimary = isPrimarySuperAdminUser(user);
  const canManagePayments = hasSuperAdminPermission(user, 'canManagePayments');
  const canManageUsers = hasSuperAdminPermission(user, 'canManageUsers');
  const canViewUsers = hasSuperAdminPermission(user, 'canViewUsers') || canManageUsers;
  const canSuspendShops = hasSuperAdminPermission(user, 'canSuspendShops');
  const canViewAuditLogs = hasSuperAdminPermission(user, 'canViewAuditLogs');
  const canViewBackups = hasSuperAdminPermission(user, 'canViewBackups');
  const canViewHealthChecks = hasSuperAdminPermission(user, 'canViewHealthChecks');
  const canViewConsolidated = hasSuperAdminPermission(user, 'canViewConsolidatedReports');

  const handleToggleShop = async (shopId: string, current: 'active' | 'suspended') => {
    const next = current === 'active' ? 'suspended' : 'active';
    setBusyId(shopId);
    try {
      await superAdminUpdateShopStatus(user, shopId, next);
      onNotify(`Shop ${next === 'active' ? 'activated' : 'suspended'} successfully.`);
      await loadData();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Update failed.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleToggleUser = async (uid: string, current: string, shopId?: string) => {
    const next = current === 'active' ? 'suspended' : 'active';
    setBusyId(uid);
    try {
      await superAdminUpdateUserStatus(user, uid, next, shopId);
      onNotify(`User account ${next}.`);
      await loadData();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Update failed.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleCreateShopSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setCreatingShop(true);
    try {
      const created = await superAdminCreateShopAndOwner(user, createShopForm);
      onNotify(`Shop "${created.shop.name}" created with Unique Code: ${created.inviteCode}`);
      setShowCreateShop(false);
      setCreateShopForm({
        shopName: '',
        phone: '',
        whatsappNumber: '',
        countryIso: DEFAULT_COUNTRY.iso2,
        countryCode: '+92',
        alternativePhone: '',
        address: '',
        currency: 'PKR',
        ownerMode: 'new',
        ownerName: '',
        ownerEmail: '',
        ownerPassword: '',
        existingOwnerUid: '',
      });
      await loadData();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to create shop & owner.', 'error');
    } finally {
      setCreatingShop(false);
    }
  };

  const openEditShop = (s: ShopDocument) => {
    const resolvedCountry =
      getCountryByIso(s.ownerCountryIso || s.ownerWhatsAppCountryCode || DEFAULT_COUNTRY.iso2) ||
      DEFAULT_COUNTRY;
    setEditingShop(s);
    setEditShopForm({
      name: s.name,
      ownerName: s.ownerName || '',
      phone: s.ownerPhone || s.phone || '',
      whatsappNumber: s.ownerWhatsApp || s.ownerPhone || s.phone || '',
      countryIso: resolvedCountry.iso2,
      countryCode: s.ownerWhatsAppCountryCode || resolvedCountry.callingCode,
      alternativePhone: s.ownerAlternativePhone || '',
      address: s.address || '',
      currency: s.currency || 'PKR',
      status: s.status,
    });
  };

  const handleSaveShopEdit = async (e: FormEvent) => {
    e.preventDefault();
    if (!editingShop) return;
    setSavingShop(true);
    try {
      await superAdminUpdateShopDetails(user, editingShop.shopId, {
        ...editShopForm,
        whatsappVerified: Boolean(editShopForm.whatsappNumber.trim()),
        inviteCode: editingShop.inviteCode,
      });
      onNotify(`Shop "${editShopForm.name}" updated.`);
      setEditingShop(null);
      await loadData();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to update shop.', 'error');
    } finally {
      setSavingShop(false);
    }
  };

  const handleConfirmDeleteShop = async () => {
    if (!deletingShop) return;
    setDeletingShopBusy(true);
    try {
      await superAdminDeleteShop(user, deletingShop.shopId);
      onNotify(`Shop "${deletingShop.name}" deleted cleanly.`);
      setDeletingShop(null);
      await loadData();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to delete shop.', 'error');
    } finally {
      setDeletingShopBusy(false);
    }
  };

  const handleCreateEmployeeSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!report) return;
    const targetShop = report.shops.find((s) => s.shopId === createEmpForm.shopId);
    if (!targetShop) {
      onNotify('Please select a target shop.', 'error');
      return;
    }
    setCreatingEmp(true);
    try {
      const created = await createDirectEmployeeInShop(targetShop, user, {
        name: createEmpForm.name,
        email: createEmpForm.email,
        password: createEmpForm.password,
        phone: createEmpForm.phone,
        maxDiscountPct: Number(createEmpForm.maxDiscountPct || 0),
        maxDiscountFixed: Number(createEmpForm.maxDiscountFixed || 0),
      });
      onNotify(`Employee "${created.name}" (${created.employeeCode || 'Assigned'}) created in ${targetShop.name}.`);
      setShowCreateEmp(false);
      setCreateEmpForm({
        shopId: '',
        name: '',
        email: '',
        password: '',
        phone: '',
        maxDiscountPct: '0',
        maxDiscountFixed: '0',
      });
      await loadData();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to create employee.', 'error');
    } finally {
      setCreatingEmp(false);
    }
  };

  const openEditUser = (u: PlatformUserRow) => {
    const safeStatus: 'active' | 'inactive' | 'suspended' | 'removed' =
      u.status === 'active' || u.status === 'suspended' || u.status === 'removed' ? u.status : 'inactive';
    setEditingUser(u);
    setEditUserForm({
      name: u.name,
      role: u.role === 'owner' ? 'owner' : 'employee',
      status: safeStatus,
      shopId: u.shopId || '',
      removalReason: '',
    });
  };

  const handleSaveUserEdit = async (e: FormEvent) => {
    e.preventDefault();
    if (!editingUser || !report) return;
    setSavingUser(true);
    try {
      const targetShop = report.shops.find((s) => s.shopId === editUserForm.shopId);
      await superAdminUpdateUserProfile(user, editingUser, {
        name: editUserForm.name,
        role: editUserForm.role,
        status: editUserForm.status,
        shopId: targetShop?.shopId || editUserForm.shopId,
        shopName: targetShop?.name || editingUser.shopName,
        shopCode: targetShop?.inviteCode || targetShop?.shopCode || editingUser.shopCode,
        removalReason: editUserForm.removalReason,
      });
      onNotify(`User "${editUserForm.name}" updated cleanly.`);
      setEditingUser(null);
      await loadData();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to update user.', 'error');
    } finally {
      setSavingUser(false);
    }
  };

  const handleNonDestructiveRemoveUser = async (u: PlatformUserRow, reason?: string) => {
    setBusyId(u.uid);
    try {
      if (isPrimary) {
        await superAdminDeleteUserPermanently(user, u, reason);
      } else {
        await superAdminUpdateUserProfile(user, u, {
          name: u.name,
          role: u.role === 'owner' ? 'owner' : 'employee',
          status: 'removed',
          shopId: u.shopId,
          shopName: u.shopName,
          shopCode: u.shopCode,
          removalReason: reason || 'Closed by Super Admin (Historical records preserved)',
        });
      }
      onNotify(`${u.name} access closed. All historical invoices, bills, sales, salaries & attendance remain preserved.`);
      setClosingUserConfirm(null);
      setClosingUserReason('');
      await loadData();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Removal failed.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleConfirmDeleteSale = async () => {
    if (!deletingSale) return;
    setBusyId(deletingSale.id);
    try {
      await superAdminDeleteSaleRecord(user, deletingSale.shopId, deletingSale.id, deletingSale.invoiceNumber);
      onNotify(`Invoice ${deletingSale.invoiceNumber} deleted.`);
      setDeletingSale(null);
      await loadData();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to delete invoice.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleDownloadFullPlatformBackup = async () => {
    setBackingUpAll(true);
    try {
      const data = await exportFullPlatformBackupJson(user);
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `muzammil-collection-complete-platform-backup-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
      const counts = (data.counts as { shops?: number; users?: number }) || {};
      onNotify(`Complete platform backup downloaded (${counts.shops || 0} shops, ${counts.users || 0} users).`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Platform backup failed.', 'error');
    } finally {
      setBackingUpAll(false);
    }
  };

  const handleDownloadCompleteSourceZip = async () => {
    setDownloadingSourceZip(true);
    try {
      const token = await auth.currentUser?.getIdToken(true);
      if (!token) {
        throw new Error('Please sign in again as Primary Super Admin to download the source ZIP.');
      }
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
      onNotify(
        `Downloaded ${filename} (${(blob.size / (1024 * 1024)).toFixed(2)} MB).`
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to download source code ZIP.', 'error');
    } finally {
      setDownloadingSourceZip(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Luxury Main Owner & Super Admin Banner */}
      <div className="rounded-2xl bg-[#090B10] border border-[#D4AF37]/45 p-5 sm:p-6 text-white shadow-xl flex flex-col xl:flex-row xl:items-center xl:justify-between gap-4">
        <div className="flex items-center gap-3.5">
          <div className="w-12 h-12 rounded-xl bg-gradient-to-br from-[#F6E27A] via-[#D4AF37] to-[#8B6914] flex items-center justify-center text-[#050608] shrink-0">
            <Crown className="w-6 h-6" />
          </div>
          <div>
            <div className="text-[11px] uppercase tracking-[0.2em] text-[#D4AF37] font-bold">
              MUZAMMIL COLLECTION — {isPrimary ? 'PRIMARY SUPER ADMIN CONSOLE' : 'DELEGATED SUPER ADMIN CONSOLE'} · Created By: Malik Hassan Ayub
            </div>
            <h1 className="font-display text-xl sm:text-2xl font-bold text-white mt-0.5">
              {isPrimary ? 'Primary Root Command Center' : 'Super Admin Console'} · {user.name}
            </h1>
            <p className="text-xs text-[#E8D595]/85">
              {isPrimary
                ? `Private Authenticated Identity: ${user.email} · Full Platform, Admin Management, Extra Time & Security Control`
                : `Authorized Secondary Super Admin (${user.email}) · Permission-Scoped Platform Management`}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          {isPrimary && (
            <button
              type="button"
              onClick={() => void handleDownloadCompleteSourceZip()}
              disabled={downloadingSourceZip}
              className="px-4 py-2 rounded-lg text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer bg-gradient-to-r from-[#F6E27A] via-[#D6AF37] to-[#B89020] text-[#050608] shadow-md hover:brightness-105 disabled:opacity-60"
            >
              <Download className="w-4 h-4" />
              <span>
                {downloadingSourceZip ? 'PREPARING ZIP...' : 'DOWNLOAD COMPLETE SOURCE CODE ZIP'}
              </span>
            </button>
          )}
          <button
            type="button"
            onClick={() => setTab('overview')}
            className={`px-3.5 py-2 rounded-lg text-xs font-bold cursor-pointer ${
              tab === 'overview' ? 'bg-[#D6AF37] text-[#080A0F]' : 'bg-white/10 text-white hover:bg-white/15'
            }`}
          >
            Shops, Owners &amp; Users
          </button>
          <button
            type="button"
            onClick={() => setTab('marketplace-commissions')}
            className={`px-3.5 py-2 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer ${
              tab === 'marketplace-commissions'
                ? 'bg-[#D6AF37] text-[#080A0F]'
                : 'bg-white/10 text-[#F6E27A] hover:bg-white/15'
            }`}
          >
            <BadgePercent className="w-3.5 h-3.5" />
            <span>Marketplace &amp; 2% Commissions</span>
          </button>
          <button
            type="button"
            onClick={() => setTab('referrals')}
            className={`px-3.5 py-2 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer ${
              tab === 'referrals'
                ? 'bg-[#D6AF37] text-[#080A0F]'
                : 'bg-white/10 text-[#F6E27A] hover:bg-white/15'
            }`}
          >
            <Share2 className="w-3.5 h-3.5" />
            <span>Referrals &amp; Sharing</span>
          </button>
          <button
            type="button"
            onClick={() => setTab('complaints')}
            className={`px-3.5 py-2 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer ${
              tab === 'complaints'
                ? 'bg-[#D6AF37] text-[#080A0F]'
                : 'bg-white/10 text-white hover:bg-white/15'
            }`}
          >
            <FileText className="w-3.5 h-3.5" />
            <span>Complaints &amp; Disputes</span>
          </button>
          {canManagePayments && (
            <button
              type="button"
              onClick={() => setTab('subscriptions')}
              className={`px-3.5 py-2 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer ${
                tab === 'subscriptions' ? 'bg-[#D6AF37] text-[#080A0F]' : 'bg-white/10 text-white hover:bg-white/15'
              }`}
            >
              <span>Subscriptions &amp; Payments</span>
              {pendingPaymentsCount > 0 && (
                <span className="px-1.5 py-0.5 rounded-full bg-emerald-500 text-white text-[10px] font-extrabold tabular-nums">
                  {pendingPaymentsCount}
                </span>
              )}
            </button>
          )}
          {isPrimary && (
            <>
              <button
                type="button"
                onClick={() => setTab('featured-shops')}
                className={`px-3.5 py-2 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer ${
                  tab === 'featured-shops' ? 'bg-[#D6AF37] text-[#080A0F]' : 'bg-white/10 text-[#F6E27A] hover:bg-white/15'
                }`}
              >
                <Star className="w-3.5 h-3.5" />
                <span>Featured Shops</span>
              </button>
              <button
                type="button"
                onClick={() => setTab('private-feedback')}
                className={`px-3.5 py-2 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer ${
                  tab === 'private-feedback' ? 'bg-[#D6AF37] text-[#080A0F]' : 'bg-white/10 text-[#F6E27A] hover:bg-white/15'
                }`}
              >
                <MessageSquareHeart className="w-3.5 h-3.5" />
                <span>Private Feedback</span>
              </button>
              <button
                type="button"
                onClick={() => setTab('admin-management')}
                className={`px-3.5 py-2 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer ${
                  tab === 'admin-management' ? 'bg-[#D6AF37] text-[#080A0F]' : 'bg-white/10 text-[#F6E27A] hover:bg-white/15'
                }`}
              >
                <Crown className="w-3.5 h-3.5" />
                <span>Super Admins &amp; Switch</span>
              </button>
            </>
          )}
          {canViewAuditLogs && (
            <button
              type="button"
              onClick={() => setTab('audit-logs')}
              className={`px-3.5 py-2 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer ${
                tab === 'audit-logs' ? 'bg-[#D6AF37] text-[#080A0F]' : 'bg-white/10 text-white hover:bg-white/15'
              }`}
            >
              <FileText className="w-3.5 h-3.5" />
              <span>Audit Logs</span>
            </button>
          )}
          {canViewHealthChecks && (
            <button
              type="button"
              onClick={() => setTab('health-checks')}
              className={`px-3.5 py-2 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer ${
                tab === 'health-checks' ? 'bg-[#D6AF37] text-[#080A0F]' : 'bg-white/10 text-white hover:bg-white/15'
              }`}
            >
              <ShieldCheck className="w-3.5 h-3.5" />
              <span>System Health</span>
            </button>
          )}
          {canViewBackups && (
            <>
              <button
                type="button"
                onClick={() => setTab('backups')}
                className={`px-3.5 py-2 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer ${
                  tab === 'backups' ? 'bg-[#D6AF37] text-[#080A0F]' : 'bg-white/10 text-white hover:bg-white/15'
                }`}
              >
                <Archive className="w-3.5 h-3.5" />
                <span>{t(lang, 'navBackup')}</span>
              </button>
              <button
                type="button"
                onClick={() => setTab('storage')}
                className={`px-3.5 py-2 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer ${
                  tab === 'storage' ? 'bg-[#D6AF37] text-[#080A0F]' : 'bg-white/10 text-white hover:bg-white/15'
                }`}
              >
                <Cloud className="w-3.5 h-3.5" />
                <span>Multi-Cloud Storage</span>
              </button>
            </>
          )}
          {canViewConsolidated && (
            <>
              <button
                type="button"
                onClick={() => setTab('consolidated')}
                className={`px-3.5 py-2 rounded-lg text-xs font-bold cursor-pointer ${
                  tab === 'consolidated' ? 'bg-[#D6AF37] text-[#080A0F]' : 'bg-white/10 text-white hover:bg-white/15'
                }`}
              >
                Consolidated Stock &amp; P&amp;L
              </button>
              <button
                type="button"
                onClick={() => setTab('cross-sales')}
                className={`px-3.5 py-2 rounded-lg text-xs font-bold cursor-pointer ${
                  tab === 'cross-sales' ? 'bg-[#D6AF37] text-[#080A0F]' : 'bg-white/10 text-white hover:bg-white/15'
                }`}
              >
                Cross-Shop Sales &amp; Bills
              </button>
            </>
          )}
          <button
            type="button"
            onClick={() => setTab('languages')}
            className={`px-3.5 py-2 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer ${
              tab === 'languages' ? 'bg-[#D6AF37] text-[#080A0F]' : 'bg-white/10 text-white hover:bg-white/15'
            }`}
          >
            <Globe2 className="w-3.5 h-3.5" />
            <span>Countries &amp; Languages</span>
          </button>
          <button
            type="button"
            onClick={() => setTab('app-info')}
            className={`px-3.5 py-2 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer ${
              tab === 'app-info' ? 'bg-[#D6AF37] text-[#080A0F]' : 'bg-white/10 text-[#F6E27A] hover:bg-white/15'
            }`}
          >
            <Info className="w-3.5 h-3.5" />
            <span>App Info &amp; ZIP</span>
          </button>
          <button
            type="button"
            onClick={() => setTab('store-guide')}
            className={`px-3.5 py-2 rounded-lg text-xs font-bold cursor-pointer ${
              tab === 'store-guide' ? 'bg-[#D4AF37] text-[#050608]' : 'bg-white/10 text-white hover:bg-white/15'
            }`}
          >
            Store Listing &amp; APK
          </button>
          <button
            type="button"
            onClick={() => setTab('privacy')}
            className={`px-3.5 py-2 rounded-lg text-xs font-bold cursor-pointer ${
              tab === 'privacy' ? 'bg-[#D4AF37] text-[#050608]' : 'bg-white/10 text-white hover:bg-white/15'
            }`}
          >
            Privacy Policy
          </button>
          {onOpenNotifications && (
            <button
              type="button"
              onClick={onOpenNotifications}
              className="px-3.5 py-2 rounded-lg bg-white/10 hover:bg-white/15 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Bell className="w-3.5 h-3.5 text-[#D4AF37]" />
              <span>{t(lang, 'navNotifications')}</span>
              {unreadNotificationsCount > 0 && (
                <span className="px-1.5 py-0.5 rounded-full bg-rose-600 text-white text-[10px] font-extrabold tabular-nums">
                  {unreadNotificationsCount}
                </span>
              )}
            </button>
          )}
          {canManageUsers && (
            <>
              <button
                type="button"
                onClick={() => setShowCreateShop(true)}
                className="px-3.5 py-2 rounded-lg bg-[#D4AF37] hover:brightness-105 text-[#050608] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>+ Create Shop &amp; Owner</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setCreateEmpForm((p) => ({ ...p, shopId: report?.shops[0]?.shopId || '' }));
                  setShowCreateEmp(true);
                }}
                className="px-3.5 py-2 rounded-lg bg-white/10 hover:bg-white/15 text-[#F6E27A] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <UserPlus className="w-3.5 h-3.5" />
                <span>+ Add Employee</span>
              </button>
            </>
          )}
          {canViewBackups && (
            <button
              type="button"
              disabled={backingUpAll}
              onClick={() => void handleDownloadFullPlatformBackup()}
              className="px-3.5 py-2 rounded-lg bg-emerald-600/90 hover:bg-emerald-600 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
            >
              <Download className="w-3.5 h-3.5" />
              <span>{backingUpAll ? 'Backing Up...' : 'Full Platform Backup'}</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => void loadData()}
            className="px-3 py-2 rounded-lg bg-white/10 text-[#F6E27A] text-xs font-semibold hover:bg-white/15 inline-flex items-center gap-1 cursor-pointer"
            title="Refresh Platform Data"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {error && (
        <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-medium">{error}</div>
      )}

      {tab === 'privacy' && <PrivacyPolicyView lang={lang} />}

      {tab === 'app-info' && <SuperAdminAppInfoAndZipPanel user={user} onNotify={onNotify} />}

      {tab === 'store-guide' && <AppStoreGuideView />}

      {tab === 'marketplace-commissions' && (
        <SuperAdminMarketplaceCommissionsPanel user={user} onNotify={onNotify} />
      )}

      {tab === 'featured-shops' && isPrimary && (
        <SuperAdminFeaturedShopsPanel user={user} onNotify={onNotify} />
      )}

      {tab === 'private-feedback' && isPrimary && (
        <SuperAdminPrivateFeedbackPanel user={user} onNotify={onNotify} />
      )}

      {tab === 'referrals' && (
        <SuperAdminReferralsPanel adminUser={user} onNotify={onNotify} />
      )}

      {tab === 'complaints' && (
        <ComplaintsView user={user} mode="admin" onNotify={onNotify} />
      )}

      {tab === 'languages' && (
        <SuperAdminLanguageCountryPanel lang={lang} user={user} onNotify={onNotify} />
      )}

      {tab === 'admin-management' && isPrimary && report && (
        <SuperAdminManagementPanel
          user={user}
          users={report.users}
          shops={report.shops}
          onRefreshPlatform={loadData}
          onNotify={onNotify}
        />
      )}

      {tab === 'audit-logs' && canViewAuditLogs && (
        <SuperAdminAuditLogsPanel user={user} onNotify={onNotify} />
      )}

      {tab === 'health-checks' && canViewHealthChecks && (
        <SuperAdminHealthChecksPanel user={user} />
      )}

      {tab === 'subscriptions' && canManagePayments && report && (
        <SuperAdminSubscriptionsPanel
          lang={lang}
          user={user}
          shops={report.shops}
          users={report.users}
          onRefreshPlatform={loadData}
          onOpenNotifications={onOpenNotifications}
          onNotify={onNotify}
        />
      )}

      {tab === 'backups' && canViewBackups && (
        <SuperAdminBackupsPanel
          lang={lang}
          user={user}
          onRefreshPlatform={loadData}
          onNotify={onNotify}
        />
      )}

      {tab === 'storage' && canViewBackups && (
        <SuperAdminStoragePanel user={user} onNotify={onNotify} />
      )}

      {tab === 'overview' && report && (
        <div className="space-y-6">
          {/* Platform KPIs */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3.5">
            {[
              {
                label: 'Total Shops',
                val: report.platformTotals.totalShops,
                sub: `${report.platformTotals.activeShops} Active / ${report.platformTotals.suspendedShops} Suspended`,
                icon: Store,
              },
              {
                label: 'Shop Owners',
                val: canViewUsers ? report.platformTotals.totalOwners : '—',
                sub: canViewUsers ? 'Registered Principals' : 'Permission-restricted',
                icon: Building2,
              },
              {
                label: 'Shop Employees',
                val: canViewUsers ? report.platformTotals.totalEmployees : '—',
                sub: canViewUsers ? 'Invited & Direct Staff' : 'Permission-restricted',
                icon: Users,
              },
              {
                label: 'Total Users',
                val: canViewUsers ? report.platformTotals.totalUsers : '—',
                sub: canViewUsers
                  ? `${report.platformTotals.activeUsers} Active / ${report.platformTotals.inactiveUsers} Inactive`
                  : 'Permission-restricted',
                icon: UserCheck,
              },
              {
                label: 'Registrations Today',
                val: canViewUsers ? report.platformTotals.registrationsToday : '—',
                sub: 'Asia/Karachi (PKT)',
                icon: Activity,
              },
              {
                label: 'Registrations This Week',
                val: canViewUsers ? report.platformTotals.registrationsThisWeek : '—',
                sub: 'Weekly Signups',
                icon: Activity,
              },
              {
                label: 'Registrations This Month',
                val: canViewUsers ? report.platformTotals.registrationsThisMonth : '—',
                sub: 'Monthly Growth',
                icon: ShieldCheck,
              },
              {
                label: 'Platform Monthly Sales',
                val: canViewConsolidated ? formatPKR(report.salesTotals.monthlySales) : '—',
                sub: canViewConsolidated
                  ? `Today: ${formatPKR(report.salesTotals.todaySales)}`
                  : 'Permission-restricted',
                icon: BarChart3,
              },
            ].map((card) => {
              const Icon = card.icon;
              return (
                <div key={card.label} className="bg-white border border-slate-200 rounded-xl p-4">
                  <div className="flex items-center justify-between text-xs text-slate-500">
                    <span>{card.label}</span>
                    <Icon className="w-4 h-4 text-amber-600" />
                  </div>
                  <div className="mt-2 text-xl font-bold text-slate-900 tabular-nums">{card.val}</div>
                  <div className="text-[11px] text-slate-500 mt-0.5">{card.sub}</div>
                </div>
              );
            })}
          </div>

          {/* Super Admin Only: Original Shop Owner Contact & WhatsApp Directory */}
          <div className="bg-white border border-emerald-200 rounded-xl overflow-hidden shadow-xs">
            <div className="px-4 py-3 bg-emerald-950 text-white border-b border-emerald-900 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <MessageCircle className="w-4 h-4 text-emerald-400" />
                <div>
                  <h2 className="text-sm font-bold text-white">
                    Original Shop Owner Contact &amp; WhatsApp Directory ({report.shops.length})
                  </h2>
                  <p className="text-[11px] text-emerald-200">
                    Super Admin Only · Direct 1-Click WhatsApp payment reminders &amp; per-shop contact isolation
                  </p>
                </div>
              </div>
              {canManagePayments && (
                <button
                  type="button"
                  onClick={() => setTab('subscriptions')}
                  className="px-3 py-1.5 rounded-lg bg-[#D4AF37] text-[#080A0F] text-xs font-extrabold cursor-pointer"
                >
                  Open Payment Approvals
                </button>
              )}
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-900 text-amber-400 text-[11px] uppercase">
                  <tr>
                    <th className="py-2.5 px-3">Original Owner</th>
                    <th className="py-2.5 px-3">Shop Name</th>
                    <th className="py-2.5 px-3">Mobile Number</th>
                    <th className="py-2.5 px-3">WhatsApp Number</th>
                    <th className="py-2.5 px-3">Subscription &amp; Payment Status</th>
                    <th className="py-2.5 px-3 text-right">Pending Amount</th>
                    <th className="py-2.5 px-3 text-right">WhatsApp Contact</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {report.shops.map((s) => {
                    const evalRes = evaluateShopSubscription(s);
                    const shopPayments = subOverviewPayments.filter((p) => p.shopId === s.shopId);
                    const pendingPmt = shopPayments.find((p) => p.status === 'pending');
                    const latestPmt = shopPayments[0];
                    const planAmount = Number(s.subscriptionPlanAmount || SUBSCRIPTION_PRICE_PKR);
                    const pendingAmount = pendingPmt
                      ? Number(pendingPmt.amount || planAmount)
                      : evalRes.isExpired ||
                          evalRes.isLocked ||
                          evalRes.isReminderWindow ||
                          evalRes.effectiveStatus === 'payment_rejected' ||
                          latestPmt?.status === 'rejected'
                        ? planAmount
                        : 0;
                    const paymentStatusLabel = pendingPmt
                      ? `Pending Approval (TID: ${pendingPmt.transactionRef})`
                      : evalRes.effectiveStatus === 'payment_rejected' || latestPmt?.status === 'rejected'
                        ? 'Payment Rejected — Renewal Required'
                        : evalRes.isExpired || evalRes.isLocked
                          ? 'Payment Due (Expired)'
                          : evalRes.effectiveStatus === 'free_trial'
                            ? evalRes.isReminderWindow
                              ? 'Trial Ending — Payment Due'
                              : 'Free Trial'
                            : evalRes.isReminderWindow
                              ? 'Renewal Due Soon'
                              : 'Paid / Active';
                    const waInfo = buildOwnerWhatsAppReminderLink(s, pendingAmount > 0 ? pendingAmount : planAmount, paymentStatusLabel);
                    return (
                      <tr key={`wa_dir_${s.shopId}`} className="hover:bg-slate-50">
                        <td className="py-2.5 px-3">
                          <div className="font-bold text-slate-900">{s.ownerName}</div>
                          <div className="font-mono text-[10px] text-slate-500">{s.ownerId || '—'}</div>
                        </td>
                        <td className="py-2.5 px-3">
                          <div className="font-semibold text-slate-900">{s.name}</div>
                          <div className="font-mono text-[10px] text-slate-500">{s.shopCode}</div>
                        </td>
                        <td className="py-2.5 px-3 font-mono text-slate-800">
                          {s.ownerPhone || s.phone || '—'}
                        </td>
                        <td className="py-2.5 px-3">
                          <div className="flex items-center gap-1.5 flex-wrap font-mono text-slate-900">
                            <span>
                              {waInfo.countryFlag} {s.ownerWhatsApp || (waInfo.hasWhatsApp ? waInfo.displayNumber : 'Not Set')}
                            </span>
                            <span className="font-sans text-[10px] text-slate-500">
                              ({waInfo.countryName})
                            </span>
                            {s.ownerWhatsAppVerified ? (
                              <span className="px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 font-sans text-[10px] font-bold">
                                Verified
                              </span>
                            ) : (
                              <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 font-sans text-[10px] font-bold">
                                Unverified
                              </span>
                            )}
                          </div>
                          {s.ownerAlternativePhone && (
                            <div className="font-mono text-[10px] text-slate-500 mt-0.5">
                              Alt: {s.ownerAlternativePhone}
                            </div>
                          )}
                        </td>
                        <td className="py-2.5 px-3 space-y-1">
                          <SubscriptionStatusBadge status={evalRes.effectiveStatus} lang={lang} />
                          <div className="text-[11px] font-medium text-slate-700">{paymentStatusLabel}</div>
                        </td>
                        <td className="py-2.5 px-3 text-right font-bold tabular-nums">
                          <span className={pendingAmount > 0 ? 'text-rose-700' : 'text-emerald-700'}>
                            {formatPKR(pendingAmount)}
                          </span>
                        </td>
                        <td className="py-2.5 px-3 text-right">
                          {waInfo.hasWhatsApp ? (
                            <a
                              href={waInfo.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold"
                            >
                              <MessageCircle className="w-3.5 h-3.5" />
                              <span>WhatsApp Owner</span>
                            </a>
                          ) : canManageUsers ? (
                            <button
                              type="button"
                              onClick={() => openEditShop(s)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-amber-300 bg-amber-50 text-amber-900 text-[11px] font-bold cursor-pointer"
                            >
                              <Phone className="w-3 h-3" />
                              <span>Add WhatsApp</span>
                            </button>
                          ) : (
                            <span className="text-[11px] text-slate-400">—</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* All Registered Shops */}
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-bold text-slate-900">All Shops ({report.shops.length})</h2>
              {canManageUsers && (
                <button
                  type="button"
                  onClick={() => setShowCreateShop(true)}
                  className="px-3 py-1.5 rounded-lg bg-[#090B10] text-[#D4AF37] text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Create Unlimited Shop</span>
                </button>
              )}
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-900 text-amber-400 text-[11px] uppercase">
                  <tr>
                    <th className="py-2.5 px-3">Shop &amp; Code</th>
                    <th className="py-2.5 px-3">Owner</th>
                    <th className="py-2.5 px-3">Staff</th>
                    <th className="py-2.5 px-3">Registered (PKT)</th>
                    <th className="py-2.5 px-3 text-right">Today Sales</th>
                    <th className="py-2.5 px-3 text-right">Monthly Sales</th>
                    <th className="py-2.5 px-3">Status</th>
                    <th className="py-2.5 px-3 text-right">Root Control</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {report.shops.map((s) => {
                    const rowWaInfo = buildOwnerWhatsAppReminderLink(s);
                    return (
                    <tr key={s.shopId} className="hover:bg-slate-50">
                      <td className="py-2.5 px-3">
                        <div className="font-bold text-slate-900">{s.name}</div>
                        <div className="font-mono text-[10px] text-slate-500">
                          Shop ID: {s.shopCode} · Code: {s.inviteCode || '—'}
                        </div>
                      </td>
                      <td className="py-2.5 px-3">
                        <div className="font-medium text-slate-900">{s.ownerName}</div>
                        <div className="font-mono text-[10px] text-slate-500">
                          Owner ID: {s.ownerId || '—'} · {s.ownerEmail}
                        </div>
                        {(s.ownerWhatsApp || s.ownerPhone || s.phone) && (
                          <div className="font-mono text-[10px] text-emerald-700">
                            WA: {rowWaInfo.countryFlag} {s.ownerWhatsApp || (rowWaInfo.hasWhatsApp ? rowWaInfo.displayNumber : s.ownerPhone || s.phone)}
                          </div>
                        )}
                      </td>
                      <td className="py-2.5 px-3 tabular-nums">{s.employeeCount}</td>
                      <td className="py-2.5 px-3 text-slate-600 tabular-nums">
                        {formatUtcToKarachi(s.createdAtUtc).pktDisplay}
                      </td>
                      <td className="py-2.5 px-3 text-right font-semibold tabular-nums">{formatPKR(s.todaySales)}</td>
                      <td className="py-2.5 px-3 text-right font-bold tabular-nums">{formatPKR(s.monthlySales)}</td>
                      <td className="py-2.5 px-3">
                        <div className="space-y-1">
                          <span
                            className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                              s.status === 'active' ? 'bg-emerald-50 text-emerald-700' : 'bg-rose-50 text-rose-700'
                            }`}
                          >
                            {s.status}
                          </span>
                          <div>
                            <SubscriptionStatusBadge status={evaluateShopSubscription(s).effectiveStatus} />
                          </div>
                        </div>
                      </td>
                      <td className="py-2.5 px-3 text-right">
                        <div className="inline-flex items-center gap-1.5 justify-end flex-wrap">
                          {rowWaInfo.hasWhatsApp && (
                            <a
                              href={rowWaInfo.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="px-2 py-1 rounded bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold inline-flex items-center gap-1"
                              title={`WhatsApp ${s.ownerName}`}
                            >
                              <MessageCircle className="w-3 h-3" />
                              <span>WhatsApp</span>
                            </a>
                          )}
                          {onEnterShop && canViewConsolidated && (
                            <button
                              type="button"
                              onClick={() => onEnterShop(s)}
                              className="px-2.5 py-1 rounded bg-[#090B10] hover:bg-[#141923] text-[#D4AF37] text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                            >
                              <span>Open Full Control</span>
                              <ArrowUpRight className="w-3 h-3" />
                            </button>
                          )}
                          {canManageUsers && (
                            <button
                              type="button"
                              onClick={() => openEditShop(s)}
                              className="p-1.5 rounded border border-slate-200 hover:bg-slate-100 text-slate-700 cursor-pointer"
                              title="Edit Shop"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                          )}
                          {canSuspendShops && (
                            <button
                              type="button"
                              disabled={busyId === s.shopId}
                              onClick={() => handleToggleShop(s.shopId, s.status)}
                              className="px-2.5 py-1 rounded border border-slate-200 hover:bg-slate-100 text-[11px] font-semibold cursor-pointer"
                            >
                              {s.status === 'active' ? 'Suspend' : 'Activate'}
                            </button>
                          )}
                          {isPrimary && (
                            <button
                              type="button"
                              onClick={() => setDeletingShop(s)}
                              className="p-1.5 rounded border border-red-200 hover:bg-red-50 text-red-600 cursor-pointer"
                              title="Delete Shop"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* User & Email Management Directory */}
          {canViewUsers && (() => {
            const shopById = new Map(report.shops.map((sh) => [sh.shopId, sh]));
            const uq = userSearch.trim().toLowerCase();
            const filteredUsers = report.users.filter((u) => {
              if (userRoleFilter !== 'all' && u.role !== userRoleFilter) return false;
              if (userStatusFilter !== 'all' && u.status !== userStatusFilter) return false;
              if (!uq) return true;
              return (
                u.name.toLowerCase().includes(uq) ||
                (u.email || '').toLowerCase().includes(uq) ||
                (u.contactEmail || '').toLowerCase().includes(uq) ||
                (u.phone || '').toLowerCase().includes(uq) ||
                (u.shopName || '').toLowerCase().includes(uq) ||
                (u.shopCode || '').toLowerCase().includes(uq) ||
                (u.employeeCode || '').toLowerCase().includes(uq)
              );
            });
            return (
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2.5">
              <div>
                <h2 className="text-sm font-bold text-slate-900">
                  User &amp; Email Management ({filteredUsers.length} / {report.users.length})
                </h2>
                <p className="text-[11px] text-slate-500">
                  Search &amp; filter accounts, edit roles/permissions, suspend/reactivate, or close access safely while preserving all business records.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute top-2.5 start-2.5" />
                  <input
                    value={userSearch}
                    onChange={(e) => setUserSearch(e.target.value)}
                    placeholder="Search name, email, phone, shop..."
                    className="h-8 ps-8 pe-3 rounded-lg border border-slate-300 text-xs"
                  />
                </div>
                <select
                  value={userRoleFilter}
                  onChange={(e) => setUserRoleFilter(e.target.value as typeof userRoleFilter)}
                  className="h-8 px-2.5 rounded-lg border border-slate-300 text-xs bg-white"
                >
                  <option value="all">All Roles</option>
                  <option value="owner">Shop Owners</option>
                  <option value="employee">Employees</option>
                  <option value="super_admin">Super Admins</option>
                </select>
                <select
                  value={userStatusFilter}
                  onChange={(e) => setUserStatusFilter(e.target.value as typeof userStatusFilter)}
                  className="h-8 px-2.5 rounded-lg border border-slate-300 text-xs bg-white"
                >
                  <option value="all">All Statuses</option>
                  <option value="active">Active</option>
                  <option value="suspended">Suspended</option>
                  <option value="inactive">Inactive</option>
                  <option value="removed">Closed / Removed</option>
                </select>
                {canManageUsers && (
                  <button
                    type="button"
                    onClick={() => {
                      setCreateEmpForm((p) => ({ ...p, shopId: report.shops[0]?.shopId || '' }));
                      setShowCreateEmp(true);
                    }}
                    className="px-3 py-1.5 rounded-lg bg-[#090B10] text-[#D4AF37] text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                  >
                    <UserPlus className="w-3.5 h-3.5" />
                    <span>+ Add Employee</span>
                  </button>
                )}
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 uppercase text-[11px]">
                  <tr>
                    <th className="py-2.5 px-3">Name &amp; Email</th>
                    <th className="py-2.5 px-3">Role</th>
                    <th className="py-2.5 px-3">Shop &amp; Payment</th>
                    <th className="py-2.5 px-3">Joined (PKT)</th>
                    <th className="py-2.5 px-3">Last Login (PKT)</th>
                    <th className="py-2.5 px-3">Status</th>
                    <th className="py-2.5 px-3 text-right">Control</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredUsers.map((u) => {
                    const displayEmail = !isSyntheticAuthEmail(u.email) ? u.email : 'Mobile-only account';
                    const linkedShop = u.shopId ? shopById.get(u.shopId) : undefined;
                    const shopSubEval = linkedShop ? evaluateShopSubscription(linkedShop) : null;
                    return (
                    <tr key={u.uid} className="hover:bg-slate-50">
                      <td className="py-2.5 px-3">
                        <div className="font-semibold text-slate-900 flex flex-wrap items-center gap-1.5">
                          <span>{u.name}</span>
                          {u.employeeCode && (
                            <span className="px-1.5 py-0.5 rounded bg-[#10182D] text-[#D6AF37] font-mono text-[10px]">
                              {u.employeeCode}
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {u.phone ? `Mob: ${u.phone} · ` : ''}{displayEmail}
                        </div>
                      </td>
                      <td className="py-2.5 px-3">
                        <div className="uppercase font-bold text-[10px] text-slate-800">
                          {u.accountType || u.role}
                        </div>
                        {u.ownerId && (
                          <div className="font-mono text-[10px] text-slate-500">Owner: {u.ownerId}</div>
                        )}
                      </td>
                      <td className="py-2.5 px-3 space-y-1">
                        <div className="text-slate-800">{u.shopName || '-'}</div>
                        <div className="font-mono text-[10px] text-slate-400">{u.shopCode || u.shopId}</div>
                        {shopSubEval && u.role === 'owner' && (
                          <SubscriptionStatusBadge status={shopSubEval.effectiveStatus} />
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-slate-600 tabular-nums">
                        {formatUtcToKarachi(u.createdAtUtc).pktDisplay}
                      </td>
                      <td className="py-2.5 px-3 text-slate-600 tabular-nums">
                        {u.lastLoginAtUtc ? formatUtcToKarachi(u.lastLoginAtUtc).pktDisplay : '-'}
                      </td>
                      <td className="py-2.5 px-3 space-y-1">
                        <span
                          className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                            u.status === 'active'
                              ? 'bg-emerald-50 text-emerald-700'
                              : u.status === 'removed'
                                ? 'bg-red-100 text-red-700'
                                : 'bg-rose-50 text-rose-700'
                          }`}
                        >
                          {u.status}
                        </span>
                        {u.approvalStatus && (
                          <div className="text-[10px] font-semibold uppercase text-slate-500">
                            {u.approvalStatus}
                          </div>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-right">
                        {u.role !== 'super_admin' && canManageUsers && (
                          <div className="inline-flex items-center gap-1.5 justify-end">
                            <button
                              type="button"
                              onClick={() => openEditUser(u)}
                              className="p-1.5 rounded border border-slate-200 hover:bg-slate-100 text-slate-700 cursor-pointer"
                              title="Edit User / Role / Shop"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                            {u.status !== 'removed' ? (
                              <>
                                <button
                                  type="button"
                                  disabled={busyId === u.uid}
                                  onClick={() => handleToggleUser(u.uid, u.status, u.shopId)}
                                  className="px-2.5 py-1 rounded border border-slate-200 hover:bg-slate-100 text-[11px] font-semibold cursor-pointer"
                                >
                                  {u.status === 'active' ? 'Suspend' : 'Reactivate'}
                                </button>
                                <button
                                  type="button"
                                  disabled={busyId === u.uid}
                                  onClick={() => {
                                    setClosingUserConfirm(u);
                                    setClosingUserReason('');
                                  }}
                                  className="px-2.5 py-1 rounded border border-red-200 bg-red-50 text-red-700 hover:bg-red-100 text-[11px] font-semibold cursor-pointer"
                                  title="Close account access while preserving all invoices, bills, sales, salaries & attendance"
                                >
                                  Close Account
                                </button>
                              </>
                            ) : (
                              <button
                                type="button"
                                disabled={busyId === u.uid}
                                onClick={() => handleToggleUser(u.uid, 'inactive', u.shopId)}
                                className="px-2.5 py-1 rounded border border-emerald-200 bg-emerald-50 text-emerald-700 text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                              >
                                <RotateCcw className="w-3 h-3" />
                                <span>Restore</span>
                              </button>
                            )}
                          </div>
                        )}
                      </td>
                    </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
            );
          })()}
        </div>
      )}

      {tab === 'consolidated' && consolidated && (() => {
        const q = consolidatedSearch.trim().toLowerCase();
        const filteredStock = consolidated.products.filter((p) => {
          if (consolidatedShopFilter && p.shopId !== consolidatedShopFilter) return false;
          if (!q) return true;
          return (
            p.name.toLowerCase().includes(q) ||
            p.product_code.toLowerCase().includes(q) ||
            (p.brand_name || '').toLowerCase().includes(q) ||
            (p.supplier_name || '').toLowerCase().includes(q) ||
            p.shop_name.toLowerCase().includes(q)
          );
        });
        const filteredSales = consolidated.sales.filter(
          (s) => !consolidatedShopFilter || s.shopId === consolidatedShopFilter
        );
        const filteredPurchases = consolidated.purchases.filter(
          (p) => !consolidatedShopFilter || p.shopId === consolidatedShopFilter
        );
        const filteredExpenses = consolidated.expenses.filter(
          (e) => !consolidatedShopFilter || e.shopId === consolidatedShopFilter
        );

        const totalStockUnits = filteredStock.reduce((sum, p) => sum + Number(p.quantity || 0), 0);
        const totalStockVal = filteredStock.reduce((sum, p) => sum + Number(p.total_purchase_value || 0), 0);
        const totalPurchasesVal = filteredPurchases.reduce(
          (sum, p) => sum + Number(p.final_amount ?? p.total_amount ?? 0),
          0
        );
        const totalSalesVal = filteredSales.reduce((sum, s) => sum + Number(s.final_payable || 0), 0);
        const totalGrossProfit = filteredSales.reduce((sum, s) => sum + Number(s.gross_profit || 0), 0);
        const totalExpVal = filteredExpenses.reduce((sum, e) => sum + Number(e.amount || 0), 0);
        const netProfit = totalGrossProfit - totalExpVal;

        return (
          <div className="space-y-5">
            <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center gap-3">
              <select
                value={consolidatedShopFilter}
                onChange={(e) => setConsolidatedShopFilter(e.target.value)}
                className="h-10 px-3 rounded-lg border border-slate-300 text-xs bg-white"
              >
                <option value="">All Shops Combined ({consolidated.shops.length})</option>
                {consolidated.shops.map((s) => (
                  <option key={s.shopId} value={s.shopId}>
                    {s.name} ({s.shopCode})
                  </option>
                ))}
              </select>
              <input
                type="text"
                value={consolidatedSearch}
                onChange={(e) => setConsolidatedSearch(e.target.value)}
                placeholder="Search across all shops by product, code, supplier, or shop..."
                className="flex-1 min-w-[220px] h-10 px-3 rounded-lg border border-slate-300 text-xs"
              />
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3.5">
              {[
                { label: 'Total Revenue', val: formatPKR(totalSalesVal), dark: true },
                { label: 'Gross Profit', val: formatPKR(totalGrossProfit) },
                { label: 'Total Expenses', val: formatPKR(totalExpVal) },
                { label: 'Net Profit', val: formatPKR(netProfit), dark: true },
                { label: 'Total Purchases', val: formatPKR(totalPurchasesVal) },
                { label: 'Stock Value', val: formatPKR(totalStockVal), sub: `${totalStockUnits.toLocaleString()} pcs` },
              ].map((m) => (
                <div
                  key={m.label}
                  className={`rounded-xl p-4 border ${
                    m.dark ? 'bg-[#10182D] border-[#10182D] text-white' : 'bg-white border-slate-200 text-[#10182D]'
                  }`}
                >
                  <div className={`text-[11px] ${m.dark ? 'text-slate-300' : 'text-slate-500'}`}>{m.label}</div>
                  <div className={`mt-1.5 text-base font-bold tabular-nums ${m.dark ? 'text-[#D6AF37]' : 'text-[#10182D]'}`}>
                    {m.val}
                  </div>
                  {m.sub && <div className="text-[10px] text-slate-500 mt-0.5 tabular-nums">{m.sub}</div>}
                </div>
              ))}
            </div>

            {/* Consolidated Cross-Shop Inventory */}
            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between">
                <span className="text-sm font-bold text-[#10182D]">
                  Consolidated Cross-Shop Stock ({filteredStock.length} Items)
                </span>
                <span className="text-xs text-slate-500 tabular-nums">
                  {totalStockUnits.toLocaleString()} total pcs · {formatPKR(totalStockVal)} value
                </span>
              </div>
              <div className="overflow-x-auto max-h-96">
                <table className="w-full text-xs text-left">
                  <thead className="bg-[#10182D] text-[#D6AF37] text-[11px] uppercase sticky top-0">
                    <tr>
                      <th className="py-2.5 px-3">Product &amp; Code</th>
                      <th className="py-2.5 px-3">Shop</th>
                      <th className="py-2.5 px-3">Supplier</th>
                      <th className="py-2.5 px-3 text-right">Qty</th>
                      <th className="py-2.5 px-3 text-right">Purchase Price</th>
                      <th className="py-2.5 px-3 text-right">Selling Price</th>
                      <th className="py-2.5 px-3 text-right">Stock Value</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredStock.length === 0 ? (
                      <tr>
                        <td colSpan={7} className="py-8 text-center text-slate-400">
                          {t(lang, 'noRecords')}
                        </td>
                      </tr>
                    ) : (
                      filteredStock.slice(0, 150).map((p) => (
                        <tr key={`${p.shopId}_${p.id}`} className="hover:bg-slate-50">
                          <td className="py-2.5 px-3">
                            <div className="font-semibold text-[#10182D]">{p.name}</div>
                            <div className="font-mono text-[10px] text-slate-500">
                              {p.product_code} · {p.category} {p.brand_name ? `· ${p.brand_name}` : ''}
                            </div>
                          </td>
                          <td className="py-2.5 px-3 font-medium text-slate-700">{p.shop_name}</td>
                          <td className="py-2.5 px-3 text-slate-600">{p.supplier_name || '-'}</td>
                          <td className="py-2.5 px-3 text-right tabular-nums font-semibold">
                            <span className={p.quantity <= p.min_stock_level ? 'text-red-600' : 'text-[#10182D]'}>
                              {p.quantity}
                            </span>
                          </td>
                          <td className="py-2.5 px-3 text-right tabular-nums text-slate-600">
                            {formatPKR(p.purchase_price)}
                          </td>
                          <td className="py-2.5 px-3 text-right tabular-nums font-semibold text-[#10182D]">
                            {formatPKR(p.final_selling_price)}
                          </td>
                          <td className="py-2.5 px-3 text-right tabular-nums font-bold text-[#10182D]">
                            {formatPKR(p.total_purchase_value)}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Consolidated Purchases & Expenses */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
              <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                <div className="px-4 py-3 border-b border-slate-100 text-sm font-bold text-[#10182D]">
                  Recent Cross-Shop Purchases ({filteredPurchases.length})
                </div>
                <div className="max-h-72 overflow-y-auto divide-y divide-slate-100 text-xs">
                  {filteredPurchases.length === 0 ? (
                    <div className="py-8 text-center text-slate-400">{t(lang, 'noRecords')}</div>
                  ) : (
                    filteredPurchases.slice(0, 50).map((pur) => (
                      <div key={`${pur.shopId}_${pur.id}`} className="px-4 py-2.5 flex items-center justify-between gap-2">
                        <div>
                          <div className="font-semibold text-[#10182D]">
                            {pur.purchase_number} · {pur.supplier_name}
                          </div>
                          <div className="text-[11px] text-slate-500">
                            {pur.shop_name} · {pur.purchase_date}
                          </div>
                        </div>
                        <div className="text-end tabular-nums">
                          <div className="font-bold text-[#10182D]">
                            {formatPKR(pur.final_amount ?? pur.total_amount)}
                          </div>
                          <div className="text-[11px] text-slate-500">{pur.total_quantity} pcs</div>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>

              <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                <div className="px-4 py-3 border-b border-slate-100 text-sm font-bold text-[#10182D]">
                  Recent Cross-Shop Expenses ({filteredExpenses.length})
                </div>
                <div className="max-h-72 overflow-y-auto divide-y divide-slate-100 text-xs">
                  {filteredExpenses.length === 0 ? (
                    <div className="py-8 text-center text-slate-400">{t(lang, 'noRecords')}</div>
                  ) : (
                    filteredExpenses.slice(0, 50).map((ex) => (
                      <div key={`${ex.shopId}_${ex.id}`} className="px-4 py-2.5 flex items-center justify-between gap-2">
                        <div>
                          <div className="font-semibold text-[#10182D]">{ex.category}</div>
                          <div className="text-[11px] text-slate-500">
                            {ex.shop_name} · {ex.tx_date} · {ex.description}
                          </div>
                        </div>
                        <div className="font-bold text-rose-700 tabular-nums">{formatPKR(ex.amount)}</div>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          </div>
        );
      })()}

      {tab === 'cross-sales' && report && (
        <div className="space-y-5">
          {/* Cross-Shop Filters */}
          <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
            <div className="flex items-center gap-2 text-xs font-bold text-slate-700 uppercase">
              <Filter className="w-3.5 h-3.5 text-amber-600" />
              <span>Filter Cross-Shop Sales &amp; Invoices</span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
              <select
                value={filterShopId}
                onChange={(e) => setFilterShopId(e.target.value)}
                className="h-10 px-3 border border-slate-300 rounded-lg text-xs bg-white"
              >
                <option value="">All Shops Combined</option>
                {report.shops.map((s) => (
                  <option key={s.shopId} value={s.shopId}>
                    {s.name} ({s.shopCode})
                  </option>
                ))}
              </select>
              <input
                type="text"
                value={filterOwner}
                onChange={(e) => setFilterOwner(e.target.value)}
                placeholder="Filter by Owner Name or Email..."
                className="h-10 px-3 border border-slate-300 rounded-lg text-xs"
              />
              <select
                value={month}
                onChange={(e) => setMonth(e.target.value)}
                className="h-10 px-3 border border-slate-300 rounded-lg text-xs bg-white"
              >
                <option value="">All Months</option>
                {Array.from({ length: 12 }, (_, i) => i + 1).map((m) => (
                  <option key={m} value={String(m)}>
                    Month {String(m).padStart(2, '0')}
                  </option>
                ))}
              </select>
              <YearSelect value={year} onChange={setYear} ariaLabel="Cross-Shop Year (2026-3000)" className="h-10" />
            </div>

            <DateFilterBar
              lang={lang}
              preset={preset}
              onPresetChange={setPreset}
              startDate={startDate}
              endDate={endDate}
              onStartDateChange={setStartDate}
              onEndDateChange={setEndDate}
              showYearSelect={false}
            />
          </div>

          {/* Combined Cross-Shop Totals */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
            {[
              { label: 'Today (PKT)', val: formatPKR(report.salesTotals.todaySales) },
              { label: 'Yesterday', val: formatPKR(report.salesTotals.yesterdaySales) },
              { label: 'This Week', val: formatPKR(report.salesTotals.weeklySales) },
              { label: 'This Month', val: formatPKR(report.salesTotals.monthlySales) },
              { label: 'This Year', val: formatPKR(report.salesTotals.yearlySales) },
              { label: 'Filtered Period', val: formatPKR(report.salesTotals.filteredSales), gold: true },
            ].map((k) => (
              <div
                key={k.label}
                className={`rounded-xl p-4 border ${
                  k.gold ? 'bg-[#090B10] border-[#D4AF37]/40 text-white' : 'bg-white border-slate-200'
                }`}
              >
                <div className={`text-[11px] ${k.gold ? 'text-[#E8D595]' : 'text-slate-500'}`}>{k.label}</div>
                <div className={`mt-1.5 text-base font-bold tabular-nums ${k.gold ? 'text-[#F6E27A]' : 'text-slate-900'}`}>
                  {k.val}
                </div>
              </div>
            ))}
          </div>

          {/* Shop-Wise Sales Breakdown */}
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between">
              <span className="text-sm font-bold text-slate-900">Shop-Wise Sales Breakdown</span>
              <span className="text-xs text-slate-500">
                Bills: {report.salesTotals.totalBills} · Units Sold: {report.salesTotals.totalProductsSold}
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-900 text-amber-400 text-[11px] uppercase">
                  <tr>
                    <th className="py-2.5 px-3">Shop</th>
                    <th className="py-2.5 px-3">Owner</th>
                    <th className="py-2.5 px-3 text-right">Bills</th>
                    <th className="py-2.5 px-3 text-right">Units Sold</th>
                    <th className="py-2.5 px-3 text-right">Today</th>
                    <th className="py-2.5 px-3 text-right">Month</th>
                    <th className="py-2.5 px-3 text-right">Filtered Total</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {report.shops.map((sh) => (
                    <tr key={sh.shopId} className="hover:bg-slate-50">
                      <td className="py-2.5 px-3 font-semibold text-slate-900">
                        {sh.name} <span className="font-mono text-[10px] text-slate-400">({sh.shopCode})</span>
                      </td>
                      <td className="py-2.5 px-3 text-slate-600">{sh.ownerName}</td>
                      <td className="py-2.5 px-3 text-right tabular-nums">{sh.billCount}</td>
                      <td className="py-2.5 px-3 text-right tabular-nums">{sh.productsSold}</td>
                      <td className="py-2.5 px-3 text-right tabular-nums">{formatPKR(sh.todaySales)}</td>
                      <td className="py-2.5 px-3 text-right tabular-nums">{formatPKR(sh.monthlySales)}</td>
                      <td className="py-2.5 px-3 text-right font-bold text-slate-900 tabular-nums">
                        {formatPKR(sh.filteredSales)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Product-Wise & Recent Invoices */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="px-4 py-3 border-b border-slate-100 flex items-center gap-2 text-sm font-bold text-slate-900">
                <Package className="w-4 h-4 text-amber-600" />
                <span>Product-Wise Cross-Shop Sales</span>
              </div>
              <div className="max-h-80 overflow-y-auto divide-y divide-slate-100 text-xs">
                {report.productWiseSales.length === 0 ? (
                  <div className="py-10 text-center text-slate-400">{t(lang, 'noRecords')}</div>
                ) : (
                  report.productWiseSales.slice(0, 40).map((p, idx) => (
                    <div key={idx} className="px-4 py-2.5 flex items-center justify-between gap-2">
                      <div>
                        <div className="font-semibold text-slate-900">{p.productName}</div>
                        <div className="text-[11px] text-slate-500">{p.shopName}</div>
                      </div>
                      <div className="text-right tabular-nums">
                        <div className="font-bold text-slate-900">{formatPKR(p.revenue)}</div>
                        <div className="text-[11px] text-slate-500">{p.qtySold} pcs</div>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="px-4 py-3 border-b border-slate-100 flex items-center gap-2 text-sm font-bold text-slate-900">
                <Receipt className="w-4 h-4 text-amber-600" />
                <span>Shop-Wise Sales History ({report.salesList.length})</span>
              </div>
              <div className="max-h-80 overflow-y-auto divide-y divide-slate-100 text-xs">
                {report.salesList.length === 0 ? (
                  <div className="py-10 text-center text-slate-400">{t(lang, 'noRecords')}</div>
                ) : (
                  report.salesList.slice(0, 60).map((s) => {
                    const invNo = s.invoice_number || (s as unknown as { invoiceNumber: string }).invoiceNumber;
                    const amount = s.final_payable ?? (s as unknown as { finalPayable: number }).finalPayable;
                    return (
                      <div key={s.id} className="px-4 py-2.5 flex items-center justify-between gap-2">
                        <div>
                          <div className="font-mono font-bold text-slate-900">{invNo}</div>
                          <div className="text-[11px] text-slate-500">
                            {s.shopName} · {s.tx_date || (s as unknown as { txDate: string }).txDate}{' '}
                            {s.tx_time || (s as unknown as { txTime: string }).txTime}
                          </div>
                        </div>
                        <div className="flex items-center gap-2.5">
                          <div className="text-right tabular-nums">
                            <div className="font-bold text-emerald-700">{formatPKR(amount)}</div>
                            <div className="text-[11px] text-slate-500">
                              {s.employee_name || (s as unknown as { employeeName: string }).employeeName}
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() =>
                              setDeletingSale({
                                id: s.id,
                                shopId: s.shopId,
                                invoiceNumber: invNo,
                                finalPayable: Number(amount || 0),
                              })
                            }
                            className="p-1.5 rounded border border-red-200 hover:bg-red-50 text-red-600 cursor-pointer"
                            title="Delete Bill"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Create Unlimited Shop & Owner Account */}
      {showCreateShop && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <form
            onSubmit={handleCreateShopSubmit}
            className="bg-white rounded-2xl border border-[#D4AF37]/40 max-w-lg w-full max-h-[90vh] overflow-y-auto p-5 space-y-4 text-xs"
          >
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <div>
                <h3 className="font-display text-base font-bold text-[#090B10]">
                  Create New Shop &amp; Owner Account
                </h3>
                <p className="text-[11px] text-slate-500">
                  Creates an isolated cloud shop with a unique Shop Connection Code without leaving your Super Admin session.
                </p>
              </div>
              <button type="button" onClick={() => setShowCreateShop(false)} className="p-1 text-slate-400 hover:text-slate-800 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="sm:col-span-2">
                <label className="block font-medium text-slate-700 mb-1">Shop Name *</label>
                <input
                  required
                  placeholder="e.g., MUZAMMIL COLLECTION LAHORE BRANCH"
                  value={createShopForm.shopName}
                  onChange={(e) => setCreateShopForm({ ...createShopForm, shopName: e.target.value })}
                  className="w-full h-9 px-3 rounded-lg border border-slate-300"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Owner Mobile Number</label>
                <input
                  placeholder="03028808901"
                  value={createShopForm.phone}
                  onChange={(e) => setCreateShopForm({ ...createShopForm, phone: e.target.value })}
                  className="w-full h-9 px-3 rounded-lg border border-slate-300 font-mono"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Currency</label>
                <input
                  value={createShopForm.currency}
                  onChange={(e) => setCreateShopForm({ ...createShopForm, currency: e.target.value })}
                  className="w-full h-9 px-3 rounded-lg border border-slate-300"
                />
              </div>
              <div className="sm:col-span-2">
                <CountrySelector
                  compact
                  selectedIso={createShopForm.countryIso}
                  onSelectCountry={(c) =>
                    setCreateShopForm({
                      ...createShopForm,
                      countryIso: c.iso2,
                      countryCode: c.callingCode,
                    })
                  }
                  lang={lang}
                  label={`${t(lang, 'country')} & International Code`}
                  showSuggestedLanguages={false}
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Owner WhatsApp Number</label>
                <div className="flex gap-1.5">
                  <span className="h-9 px-2 rounded-lg border border-slate-300 bg-slate-50 font-mono font-bold text-slate-700 inline-flex items-center shrink-0">
                    {createShopForm.countryCode}
                  </span>
                  <input
                    placeholder="3028808901"
                    value={createShopForm.whatsappNumber}
                    onChange={(e) => setCreateShopForm({ ...createShopForm, whatsappNumber: e.target.value })}
                    className="flex-1 h-9 px-3 rounded-lg border border-slate-300 font-mono"
                  />
                </div>
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Alternative Contact (Optional)</label>
                <input
                  placeholder="Optional backup number"
                  value={createShopForm.alternativePhone}
                  onChange={(e) => setCreateShopForm({ ...createShopForm, alternativePhone: e.target.value })}
                  className="w-full h-9 px-3 rounded-lg border border-slate-300 font-mono"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Shop Address</label>
                <input
                  placeholder="City, Market / Address"
                  value={createShopForm.address}
                  onChange={(e) => setCreateShopForm({ ...createShopForm, address: e.target.value })}
                  className="w-full h-9 px-3 rounded-lg border border-slate-300"
                />
              </div>
            </div>

            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
              <div className="font-semibold text-slate-800">Shop Owner Assignment</div>
              <div className="grid grid-cols-3 gap-2">
                {[
                  { id: 'new', label: 'New Owner Account' },
                  { id: 'self', label: 'HASAN AYUB (Self)' },
                  { id: 'existing', label: 'Existing User' },
                ].map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() =>
                      setCreateShopForm({ ...createShopForm, ownerMode: opt.id as 'new' | 'self' | 'existing' })
                    }
                    className={`h-8 px-2 rounded-lg font-semibold border cursor-pointer ${
                      createShopForm.ownerMode === opt.id
                        ? 'bg-[#090B10] border-[#090B10] text-[#D4AF37]'
                        : 'bg-white border-slate-300 text-slate-700'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>

              {createShopForm.ownerMode === 'new' && (
                <div className="space-y-2">
                  <input
                    required
                    placeholder="Owner Full Name *"
                    value={createShopForm.ownerName}
                    onChange={(e) => setCreateShopForm({ ...createShopForm, ownerName: e.target.value })}
                    className="w-full h-9 px-3 rounded-lg border border-slate-300 bg-white"
                  />
                  <input
                    required
                    type="email"
                    placeholder="Owner Login Email *"
                    value={createShopForm.ownerEmail}
                    onChange={(e) => setCreateShopForm({ ...createShopForm, ownerEmail: e.target.value })}
                    className="w-full h-9 px-3 rounded-lg border border-slate-300 bg-white"
                  />
                  <div className="relative">
                    <input
                      required
                      type={showCreateOwnerPw ? 'text' : 'password'}
                      minLength={8}
                      autoComplete="new-password"
                      placeholder="Owner Password (8+ chars) *"
                      value={createShopForm.ownerPassword}
                      onChange={(e) => setCreateShopForm({ ...createShopForm, ownerPassword: e.target.value })}
                      className="w-full h-9 ps-3 pe-9 rounded-lg border border-slate-300 bg-white"
                    />
                    <button
                      type="button"
                      onClick={() => setShowCreateOwnerPw((v) => !v)}
                      aria-label={showCreateOwnerPw ? 'Hide owner password' : 'Show owner password'}
                      className="absolute top-0.5 end-0.5 w-8 h-8 flex items-center justify-center text-slate-500 cursor-pointer"
                    >
                      {showCreateOwnerPw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>
              )}

              {createShopForm.ownerMode === 'self' && (
                <div className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded-lg p-2.5">
                  This shop will be owned directly by <strong>{user.name}</strong> ({user.email}).
                </div>
              )}

              {createShopForm.ownerMode === 'existing' && report && (
                <select
                  required
                  value={createShopForm.existingOwnerUid}
                  onChange={(e) => setCreateShopForm({ ...createShopForm, existingOwnerUid: e.target.value })}
                  className="w-full h-9 px-3 rounded-lg border border-slate-300 bg-white"
                >
                  <option value="">Select Existing User...</option>
                  {report.users
                    .filter((u) => u.role !== 'super_admin')
                    .map((u) => (
                      <option key={u.uid} value={u.uid}>
                        {u.name} ({u.email}) — {u.role}
                      </option>
                    ))}
                </select>
              )}
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-200">
              <button
                type="button"
                onClick={() => setShowCreateShop(false)}
                className="h-9 px-4 rounded-lg border border-slate-300 bg-white text-slate-700 font-medium cursor-pointer"
              >
                {t(lang, 'cancel')}
              </button>
              <button
                type="submit"
                disabled={creatingShop}
                className="h-9 px-5 rounded-lg bg-[#090B10] text-[#D4AF37] font-bold cursor-pointer disabled:opacity-60"
              >
                {creatingShop ? 'Creating...' : 'Create Shop Now'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal: Edit Shop */}
      {editingShop && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <form onSubmit={handleSaveShopEdit} className="bg-white rounded-2xl border border-slate-200 max-w-md w-full p-5 space-y-4 text-xs">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h3 className="font-display text-base font-bold text-[#090B10]">Edit Shop · {editingShop.shopCode}</h3>
              <button type="button" onClick={() => setEditingShop(null)} className="p-1 text-slate-400 hover:text-slate-800 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="space-y-3">
              <div>
                <label className="block font-medium text-slate-700 mb-1">Shop Name</label>
                <input
                  required
                  value={editShopForm.name}
                  onChange={(e) => setEditShopForm({ ...editShopForm, name: e.target.value })}
                  className="w-full h-9 px-3 rounded-lg border border-slate-300"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Original Owner Full Name</label>
                <input
                  value={editShopForm.ownerName}
                  onChange={(e) => setEditShopForm({ ...editShopForm, ownerName: e.target.value })}
                  className="w-full h-9 px-3 rounded-lg border border-slate-300"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Owner Mobile Number</label>
                <input
                  value={editShopForm.phone}
                  onChange={(e) => setEditShopForm({ ...editShopForm, phone: e.target.value })}
                  className="w-full h-9 px-3 rounded-lg border border-slate-300 font-mono"
                />
              </div>
              <div>
                <CountrySelector
                  compact
                  selectedIso={editShopForm.countryIso}
                  onSelectCountry={(c) =>
                    setEditShopForm({
                      ...editShopForm,
                      countryIso: c.iso2,
                      countryCode: c.callingCode,
                    })
                  }
                  lang={lang}
                  label={`${t(lang, 'country')} & International Code`}
                  showSuggestedLanguages={false}
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Owner WhatsApp Number</label>
                <div className="flex gap-1.5">
                  <span className="h-9 px-2 rounded-lg border border-slate-300 bg-slate-50 font-mono font-bold text-slate-700 inline-flex items-center shrink-0">
                    {editShopForm.countryCode}
                  </span>
                  <input
                    placeholder="3028808901"
                    value={editShopForm.whatsappNumber}
                    onChange={(e) => setEditShopForm({ ...editShopForm, whatsappNumber: e.target.value })}
                    className="flex-1 h-9 px-3 rounded-lg border border-slate-300 font-mono"
                  />
                </div>
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Alternative Contact (Optional)</label>
                <input
                  value={editShopForm.alternativePhone}
                  onChange={(e) => setEditShopForm({ ...editShopForm, alternativePhone: e.target.value })}
                  className="w-full h-9 px-3 rounded-lg border border-slate-300 font-mono"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Address</label>
                <input
                  value={editShopForm.address}
                  onChange={(e) => setEditShopForm({ ...editShopForm, address: e.target.value })}
                  className="w-full h-9 px-3 rounded-lg border border-slate-300"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Currency</label>
                  <input
                    value={editShopForm.currency}
                    onChange={(e) => setEditShopForm({ ...editShopForm, currency: e.target.value })}
                    className="w-full h-9 px-3 rounded-lg border border-slate-300"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Status</label>
                  <select
                    value={editShopForm.status}
                    onChange={(e) => setEditShopForm({ ...editShopForm, status: e.target.value as 'active' | 'suspended' })}
                    className="w-full h-9 px-3 rounded-lg border border-slate-300 bg-white"
                  >
                    <option value="active">Active</option>
                    <option value="suspended">Suspended</option>
                  </select>
                </div>
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2 border-t border-slate-200">
              <button
                type="button"
                onClick={() => setEditingShop(null)}
                className="h-9 px-4 rounded-lg border border-slate-300 bg-white text-slate-700 font-medium cursor-pointer"
              >
                {t(lang, 'cancel')}
              </button>
              <button
                type="submit"
                disabled={savingShop}
                className="h-9 px-5 rounded-lg bg-[#090B10] text-[#D4AF37] font-bold cursor-pointer disabled:opacity-60"
              >
                {savingShop ? 'Saving...' : 'Save Shop'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal: Delete Shop */}
      {deletingShop && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-red-200 max-w-md w-full p-5 space-y-4 text-xs">
            <h3 className="font-display text-base font-bold text-red-900">Delete Shop: {deletingShop.name}?</h3>
            <p className="text-slate-600 leading-relaxed">
              This removes shop <strong>{deletingShop.name}</strong> ({deletingShop.shopCode}) and its shop collections cleanly. Export a Full Platform Backup first if you want a cold archive.
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeletingShop(null)}
                className="h-9 px-4 rounded-lg border border-slate-300 bg-white text-slate-700 font-medium cursor-pointer"
              >
                {t(lang, 'cancel')}
              </button>
              <button
                type="button"
                disabled={deletingShopBusy}
                onClick={() => void handleConfirmDeleteShop()}
                className="h-9 px-4 rounded-lg bg-red-700 hover:bg-red-800 text-white font-bold cursor-pointer disabled:opacity-60"
              >
                {deletingShopBusy ? 'Deleting...' : 'Confirm Delete Shop'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Create Employee in Any Shop */}
      {showCreateEmp && report && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <form onSubmit={handleCreateEmployeeSubmit} className="bg-white rounded-2xl border border-slate-200 max-w-md w-full p-5 space-y-3 text-xs">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h3 className="font-display text-base font-bold text-[#090B10]">Add Employee To Any Shop</h3>
              <button type="button" onClick={() => setShowCreateEmp(false)} className="p-1 text-slate-400 hover:text-slate-800 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Target Shop *</label>
              <select
                required
                value={createEmpForm.shopId}
                onChange={(e) => setCreateEmpForm({ ...createEmpForm, shopId: e.target.value })}
                className="w-full h-9 px-3 rounded-lg border border-slate-300 bg-white"
              >
                <option value="">Select Shop...</option>
                {report.shops.map((s) => (
                  <option key={s.shopId} value={s.shopId}>
                    {s.name} ({s.inviteCode || s.shopCode})
                  </option>
                ))}
              </select>
            </div>
            <input
              required
              placeholder="Employee Full Name *"
              value={createEmpForm.name}
              onChange={(e) => setCreateEmpForm({ ...createEmpForm, name: e.target.value })}
              className="w-full h-9 px-3 rounded-lg border border-slate-300"
            />
            <input
              required
              placeholder="Mobile Number (e.g., 03028808901) *"
              value={createEmpForm.phone}
              onChange={(e) => setCreateEmpForm({ ...createEmpForm, phone: e.target.value })}
              className="w-full h-9 px-3 rounded-lg border border-slate-300 font-mono"
            />
            <input
              type="email"
              placeholder="Employee Email (Optional)"
              value={createEmpForm.email}
              onChange={(e) => setCreateEmpForm({ ...createEmpForm, email: e.target.value })}
              className="w-full h-9 px-3 rounded-lg border border-slate-300"
            />
            <div className="relative">
              <input
                required
                type={showCreateEmpPw ? 'text' : 'password'}
                minLength={8}
                autoComplete="new-password"
                placeholder="Initial Password (8+ chars) *"
                value={createEmpForm.password}
                onChange={(e) => setCreateEmpForm({ ...createEmpForm, password: e.target.value })}
                className="w-full h-9 ps-3 pe-9 rounded-lg border border-slate-300"
              />
              <button
                type="button"
                onClick={() => setShowCreateEmpPw((v) => !v)}
                aria-label={showCreateEmpPw ? 'Hide employee password' : 'Show employee password'}
                className="absolute top-0.5 end-0.5 w-8 h-8 flex items-center justify-center text-slate-500 cursor-pointer"
              >
                {showCreateEmpPw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] text-slate-600 mb-1">Max Discount %</label>
                <input
                  type="number"
                  min={0}
                  max={100}
                  value={createEmpForm.maxDiscountPct}
                  onChange={(e) => setCreateEmpForm({ ...createEmpForm, maxDiscountPct: e.target.value })}
                  className="w-full h-9 px-3 rounded-lg border border-slate-300 tabular-nums"
                />
              </div>
              <div>
                <label className="block text-[11px] text-slate-600 mb-1">Max Fixed Discount (PKR)</label>
                <input
                  type="number"
                  min={0}
                  value={createEmpForm.maxDiscountFixed}
                  onChange={(e) => setCreateEmpForm({ ...createEmpForm, maxDiscountFixed: e.target.value })}
                  className="w-full h-9 px-3 rounded-lg border border-slate-300 tabular-nums"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2 border-t border-slate-200">
              <button
                type="button"
                onClick={() => setShowCreateEmp(false)}
                className="h-9 px-4 rounded-lg border border-slate-300 bg-white text-slate-700 font-medium cursor-pointer"
              >
                {t(lang, 'cancel')}
              </button>
              <button
                type="submit"
                disabled={creatingEmp}
                className="h-9 px-5 rounded-lg bg-[#090B10] text-[#D4AF37] font-bold cursor-pointer disabled:opacity-60"
              >
                {creatingEmp ? 'Creating...' : 'Create Employee'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal: Edit User (Owner / Employee) */}
      {editingUser && report && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <form onSubmit={handleSaveUserEdit} className="bg-white rounded-2xl border border-slate-200 max-w-md w-full p-5 space-y-3 text-xs">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h3 className="font-display text-base font-bold text-[#090B10]">Edit User · {editingUser.email}</h3>
              <button type="button" onClick={() => setEditingUser(null)} className="p-1 text-slate-400 hover:text-slate-800 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Full Name</label>
              <input
                required
                value={editUserForm.name}
                onChange={(e) => setEditUserForm({ ...editUserForm, name: e.target.value })}
                className="w-full h-9 px-3 rounded-lg border border-slate-300"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block font-medium text-slate-700 mb-1">Role</label>
                <select
                  value={editUserForm.role}
                  onChange={(e) => setEditUserForm({ ...editUserForm, role: e.target.value as 'owner' | 'employee' })}
                  className="w-full h-9 px-3 rounded-lg border border-slate-300 bg-white"
                >
                  <option value="owner">Shop Owner</option>
                  <option value="employee">Shop Employee</option>
                </select>
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Status</label>
                <select
                  value={editUserForm.status}
                  onChange={(e) =>
                    setEditUserForm({
                      ...editUserForm,
                      status: e.target.value as 'active' | 'inactive' | 'suspended' | 'removed',
                    })
                  }
                  className="w-full h-9 px-3 rounded-lg border border-slate-300 bg-white"
                >
                  <option value="active">Active</option>
                  <option value="inactive">Inactive</option>
                  <option value="suspended">Suspended</option>
                  <option value="removed">Removed (History Preserved)</option>
                </select>
              </div>
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Assigned Shop</label>
              <select
                value={editUserForm.shopId}
                onChange={(e) => setEditUserForm({ ...editUserForm, shopId: e.target.value })}
                className="w-full h-9 px-3 rounded-lg border border-slate-300 bg-white"
              >
                <option value="">Keep Current</option>
                {report.shops.map((s) => (
                  <option key={s.shopId} value={s.shopId}>
                    {s.name} ({s.shopCode})
                  </option>
                ))}
              </select>
            </div>
            {editUserForm.status === 'removed' && (
              <div>
                <label className="block font-medium text-slate-700 mb-1">Removal Reason</label>
                <input
                  placeholder="Optional removal reason..."
                  value={editUserForm.removalReason}
                  onChange={(e) => setEditUserForm({ ...editUserForm, removalReason: e.target.value })}
                  className="w-full h-9 px-3 rounded-lg border border-slate-300"
                />
              </div>
            )}
            <div className="flex justify-end gap-2 pt-2 border-t border-slate-200">
              <button
                type="button"
                onClick={() => setEditingUser(null)}
                className="h-9 px-4 rounded-lg border border-slate-300 bg-white text-slate-700 font-medium cursor-pointer"
              >
                {t(lang, 'cancel')}
              </button>
              <button
                type="submit"
                disabled={savingUser}
                className="h-9 px-5 rounded-lg bg-[#090B10] text-[#D4AF37] font-bold cursor-pointer disabled:opacity-60"
              >
                {savingUser ? 'Saving...' : 'Save Changes'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal: Delete Cross-Shop Bill */}
      {deletingSale && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-red-200 max-w-md w-full p-5 space-y-4 text-xs">
            <h3 className="font-display text-base font-bold text-red-900">
              Delete Invoice {deletingSale.invoiceNumber}?
            </h3>
            <p className="text-slate-600 leading-relaxed">
              This removes invoice <strong>{deletingSale.invoiceNumber}</strong> ({formatPKR(deletingSale.finalPayable)}) permanently and logs the action in the Super Admin audit log.
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeletingSale(null)}
                className="h-9 px-4 rounded-lg border border-slate-300 bg-white text-slate-700 font-medium cursor-pointer"
              >
                {t(lang, 'cancel')}
              </button>
              <button
                type="button"
                disabled={busyId === deletingSale.id}
                onClick={() => void handleConfirmDeleteSale()}
                className="h-9 px-4 rounded-lg bg-red-700 hover:bg-red-800 text-white font-bold cursor-pointer disabled:opacity-60"
              >
                {busyId === deletingSale.id ? 'Deleting...' : 'Confirm Delete'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Close / Remove User Account Confirmation */}
      {closingUserConfirm && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-rose-200 max-w-md w-full p-5 space-y-4 text-xs">
            <h3 className="font-display text-base font-bold text-rose-900">
              Close Account Access: {closingUserConfirm.name}?
            </h3>
            <p className="text-slate-600 leading-relaxed">
              This revokes login access for <strong>{closingUserConfirm.name}</strong> ({closingUserConfirm.email}). All historical bills, invoices, sales, attendance, and salary records remain safely preserved.
            </p>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Audit Reason (Optional)</label>
              <input
                value={closingUserReason}
                onChange={(e) => setClosingUserReason(e.target.value)}
                placeholder="Reason for closing account..."
                className="w-full h-9 px-3 rounded-lg border border-slate-300"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setClosingUserConfirm(null)}
                className="h-9 px-4 rounded-lg border border-slate-300 bg-white text-slate-700 font-medium cursor-pointer"
              >
                {t(lang, 'cancel')}
              </button>
              <button
                type="button"
                disabled={busyId === closingUserConfirm.uid}
                onClick={() => void handleNonDestructiveRemoveUser(closingUserConfirm, closingUserReason)}
                className="h-9 px-4 rounded-lg bg-rose-700 hover:bg-rose-800 text-white font-bold cursor-pointer disabled:opacity-60"
              >
                {busyId === closingUserConfirm.uid ? 'Closing...' : 'Confirm Close Account'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
