import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  Activity,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Database,
  DatabaseBackup,
  Download,
  Eye,
  EyeOff,
  KeyRound,
  RefreshCw,
  RotateCcw,
  Settings,
  Share2,
  Shield,
  Ticket,
  Trash2,
  Upload,
  UserCheck,
  UserPlus,
  UserX,
  XCircle,
} from 'lucide-react';
import { auth } from '../lib/firebase';
import {
  approveEmployeeJoinRequest,
  changeCurrentUserPassword,
  createDirectEmployeeInShop,
  fetchShopMembers,
  isSyntheticAuthEmail,
  mapShopDocToSettings,
  reactivateShopEmployee,
  regenerateShopInviteCode,
  rejectEmployeeJoinRequest,
  removeShopEmployee,
  subscribeShopJoinRequests,
  updateShopMemberAccess,
  updateShopSettingsDoc,
  updateOwnerWhatsAppContactInShop,
  uploadShopImageFile,
} from '../lib/firebaseAuthShop';
import { EmployeePrintingMonitorView } from './EmployeePrintingMonitorView';
import {
  getAccountSaveDecision,
  saveCredentialsWithConsent,
} from '../lib/credentialManager';
import {
  MediaCompressionError,
  compressImageAdaptive,
  revokeCompressionPreview,
  type CompressedMediaResult,
  type CompressionProgressEvent,
} from '../lib/mediaCompression';
import { uploadMediaWithProgress } from '../lib/mediaUpload';
import { MediaCompressionPreviewModal } from './MediaCompressionPreviewModal';
import {
  exportShopBackupJson,
  fetchShopAuditLogs,
  migrateLegacyDataIntoShop,
  restoreShopBackupInShop,
} from '../lib/firebaseStoreOps';
import { DEFAULT_COUNTRY, getCountryByIso } from '../lib/worldCountries';
import { formatDateWithDay } from '../lib/dateUtils';
import { formatUtcToKarachi } from '../lib/timePkt';
import { normalizePaperSize, PAPER_SIZE_OPTIONS, type NormalizedPaperSize } from '../lib/printSystem';
import { formatPKR, t } from '../i18n';
import { CountrySelector } from './CountrySelector';
import { LanguageSelector } from './LanguageSelector';
import { WhatsAppOtpVerifier } from './WhatsAppOtpVerifier';
import type {
  AuditLog,
  EmployeeJoinRequest,
  EmployeePermissions,
  Language,
  ShopDocument,
  ShopSettings,
  User,
} from '../types';

interface AdminModulesViewProps {
  lang: Language;
  user: User;
  shop: ShopDocument | null;
  settings: ShopSettings | null;
  defaultTab?: 'employees' | 'settings' | 'backup';
  onShopUpdated: (s: ShopDocument) => void;
  onSettingsUpdated: (s: ShopSettings) => void;
  onNotify: (msg: string, type?: 'success' | 'error') => void;
}

const PERMISSION_ITEMS: Array<{ key: keyof EmployeePermissions; label: string }> = [
  { key: 'canViewPurchasePrice', label: 'View Purchase Cost Prices' },
  { key: 'canViewProfit', label: 'View Profit & Margins' },
  { key: 'canManageStock', label: 'Add/Edit Stock & Brands' },
  { key: 'canDeleteProduct', label: 'Delete Stock Items' },
  { key: 'canManageCustomers', label: 'Customer Udhaar & Payments' },
  { key: 'canManageDiscounts', label: 'Manage Discount Rules' },
  { key: 'canManagePurchases', label: 'Manage Purchases & Suppliers' },
  { key: 'canProcessReturns', label: 'Process Returns & Exchanges' },
  { key: 'canManageExpenses', label: 'Record Shop Expenses' },
  { key: 'canPrintReceipts', label: 'Allow Receipt & Invoice Printing' },
  { key: 'canReprintReceipts', label: 'Allow Duplicate Invoice Reprints' },
];

export function AdminModulesView({
  lang,
  user,
  shop,
  settings,
  defaultTab = 'settings',
  onShopUpdated,
  onSettingsUpdated,
  onNotify,
}: AdminModulesViewProps) {
  const isOwner = user.role === 'owner' || user.role === 'super_admin';
  const [tab, setTab] = useState<'employees' | 'settings' | 'backup'>(!isOwner ? 'settings' : defaultTab);
  const [members, setMembers] = useState<User[]>([]);
  const [joinRequests, setJoinRequests] = useState<EmployeeJoinRequest[]>([]);
  const [busyReqUid, setBusyReqUid] = useState<string | null>(null);
  const [confirmRemoveEmp, setConfirmRemoveEmp] = useState<User | null>(null);
  const [removeReason, setRemoveReason] = useState('');
  const [removingEmp, setRemovingEmp] = useState(false);
  const [logs, setLogs] = useState<AuditLog[]>([]);
  const [copiedInvite, setCopiedInvite] = useState(false);
  const [regenBusy, setRegenBusy] = useState(false);
  const [migrating, setMigrating] = useState(false);
  const [uploadingLogo, setUploadingLogo] = useState(false);
  const [compModalOpen, setCompModalOpen] = useState(false);
  const [compProgress, setCompProgress] = useState<CompressionProgressEvent | null>(null);
  const [compResult, setCompResult] = useState<CompressedMediaResult | null>(null);
  const [compErrorUr, setCompErrorUr] = useState('');
  const [compUploading, setCompUploading] = useState(false);
  const [compUploadPct, setCompUploadPct] = useState<number | null>(null);
  const [showAddEmp, setShowAddEmp] = useState(false);
  const [addingEmp, setAddingEmp] = useState(false);
  const [staffSearch, setStaffSearch] = useState('');
  const [newEmpForm, setNewEmpForm] = useState({
    name: '',
    email: '',
    password: '',
    phone: '',
    maxDiscountPct: '0',
    maxDiscountFixed: '0',
  });

  // Settings form (each shop owns its complete independent business profile)
  const [setForm, setSetForm] = useState({
    shop_name: shop?.name || settings?.shop_name || user.shopName || '',
    owner_name: shop?.ownerName || settings?.owner_name || user.name || '',
    business_shop_code: shop?.businessShopCode || settings?.business_shop_code || shop?.shopCode || '',
    province: shop?.province || settings?.province || '',
    city: shop?.city || settings?.city || '',
    area: shop?.area || settings?.area || '',
    shop_address: shop?.address || settings?.shop_address || '',
    shop_phone: shop?.phone || settings?.shop_phone || '',
    owner_email: shop?.ownerEmail || settings?.owner_email || '',
    currency: shop?.currency || settings?.currency || 'PKR',
    logo_url: shop?.logoUrl || settings?.logo_url || '/logo-192.webp',
    default_language: (shop?.defaultLanguage || settings?.default_language || 'en') as Language,
    invoice_header: shop?.invoiceHeader || settings?.invoice_header || '',
    invoice_footer: shop?.invoiceFooter || settings?.invoice_footer || '',
    thank_you_message: shop?.thankYouMessage || settings?.thank_you_message || '',
    default_invoice_layout: normalizePaperSize(
      shop?.defaultInvoiceLayout || settings?.default_invoice_layout || 'a4'
    ) as NormalizedPaperSize,
    allow_employee_bill_discount: shop ? shop.allowEmployeeBillDiscount : settings?.allow_employee_bill_discount === 1,
    max_global_discount_pct: shop?.maxGlobalDiscountPct ?? settings?.max_global_discount_pct ?? 50,
  });

  useEffect(() => {
    setSetForm({
      shop_name: shop?.name || settings?.shop_name || user.shopName || '',
      owner_name: shop?.ownerName || settings?.owner_name || user.name || '',
      business_shop_code: shop?.businessShopCode || settings?.business_shop_code || shop?.shopCode || '',
      province: shop?.province || settings?.province || '',
      city: shop?.city || settings?.city || '',
      area: shop?.area || settings?.area || '',
      shop_address: shop?.address || settings?.shop_address || '',
      shop_phone: shop?.phone || settings?.shop_phone || '',
      owner_email: shop?.ownerEmail || settings?.owner_email || '',
      currency: shop?.currency || settings?.currency || 'PKR',
      logo_url: shop?.logoUrl || settings?.logo_url || '/logo-192.webp',
      default_language: (shop?.defaultLanguage || settings?.default_language || 'en') as Language,
      invoice_header: shop?.invoiceHeader || settings?.invoice_header || '',
      invoice_footer: shop?.invoiceFooter || settings?.invoice_footer || '',
      thank_you_message: shop?.thankYouMessage || settings?.thank_you_message || '',
      default_invoice_layout: normalizePaperSize(
        shop?.defaultInvoiceLayout || settings?.default_invoice_layout || 'a4'
      ),
      allow_employee_bill_discount: shop ? shop.allowEmployeeBillDiscount : settings?.allow_employee_bill_discount === 1,
      max_global_discount_pct: shop?.maxGlobalDiscountPct ?? settings?.max_global_discount_pct ?? 50,
    });
  }, [shop, settings, user.name, user.shopName]);

  // Original Shop Owner Contact & WhatsApp state (Owner / Super Admin only)
  const [ownerContactForm, setOwnerContactForm] = useState({
    ownerName: shop?.ownerName || settings?.owner_name || user.name || '',
    shopName: shop?.name || settings?.shop_name || user.shopName || '',
    ownerPhone: shop?.ownerPhone || shop?.phone || settings?.shop_phone || '',
    countryIso:
      getCountryByIso(shop?.ownerCountryIso || shop?.ownerWhatsAppCountryCode || DEFAULT_COUNTRY.iso2)?.iso2 ||
      DEFAULT_COUNTRY.iso2,
    countryCode: shop?.ownerWhatsAppCountryCode || '+92',
    whatsappNumber: shop?.ownerWhatsApp || '',
    alternativePhone: shop?.ownerAlternativePhone || '',
    verifyWhatsApp: shop?.ownerWhatsAppVerified !== false,
    whatsappOtpVerified: Boolean(shop?.ownerWhatsAppOtpVerified),
  });
  const [savingOwnerContact, setSavingOwnerContact] = useState(false);

  useEffect(() => {
    setOwnerContactForm({
      ownerName: shop?.ownerName || settings?.owner_name || user.name || '',
      shopName: shop?.name || settings?.shop_name || user.shopName || '',
      ownerPhone: shop?.ownerPhone || shop?.phone || settings?.shop_phone || '',
      countryIso:
        getCountryByIso(shop?.ownerCountryIso || shop?.ownerWhatsAppCountryCode || DEFAULT_COUNTRY.iso2)?.iso2 ||
        DEFAULT_COUNTRY.iso2,
      countryCode: shop?.ownerWhatsAppCountryCode || '+92',
      whatsappNumber: shop?.ownerWhatsApp || '',
      alternativePhone: shop?.ownerAlternativePhone || '',
      verifyWhatsApp: shop?.ownerWhatsAppVerified !== false,
      whatsappOtpVerified: Boolean(shop?.ownerWhatsAppOtpVerified),
    });
  }, [shop, settings, user.name, user.shopName]);

  // Password change
  const [pwForm, setPwForm] = useState({ currentPassword: '', newPassword: '', confirmPassword: '' });
  const [showEmpCreatePw, setShowEmpCreatePw] = useState(false);
  const [showCurrentPw, setShowCurrentPw] = useState(false);
  const [showNewPw, setShowNewPw] = useState(false);
  const [showConfirmPw, setShowConfirmPw] = useState(false);

  useEffect(() => {
    setTab(!isOwner ? 'settings' : defaultTab);
  }, [defaultTab, isOwner]);

  const loadAdminData = useCallback(async () => {
    if (!isOwner) return;
    try {
      const [empRows, logRows] = await Promise.all([
        fetchShopMembers(user.shopId),
        fetchShopAuditLogs(user.shopId),
      ]);
      setMembers(empRows);
      setLogs(logRows);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to load shop admin data', 'error');
    }
  }, [user.shopId, isOwner, onNotify]);

  useEffect(() => {
    void loadAdminData();
  }, [loadAdminData]);

  useEffect(() => {
    if (!isOwner) return;
    return subscribeShopJoinRequests(user.shopId, setJoinRequests);
  }, [isOwner, user.shopId]);

  const inviteCode = shop?.inviteCode || user.inviteCode || shop?.shopCode || user.shopCode || '';
  const shopCode = shop?.inviteCode || shop?.shopCode || user.shopCode || '';

  const handleCopyInvite = async () => {
    if (!inviteCode) return;
    await navigator.clipboard?.writeText(inviteCode).catch(() => {});
    setCopiedInvite(true);
    setTimeout(() => setCopiedInvite(false), 2000);
    onNotify('Unique Shop Connection Code copied');
  };

  const handleShareInvite = async () => {
    if (!inviteCode) return;
    const text = `MUZAMMIL COLLECTION — Shop Connection Code\nShop Name: ${shop?.name || user.shopName}\nUnique Shop Code: ${inviteCode}`;
    try {
      if (typeof navigator !== 'undefined' && navigator.share) {
        await navigator.share({ title: 'MUZAMMIL COLLECTION — Shop Code', text });
        return;
      }
    } catch {
      // Fallback to clipboard copy
    }
    await navigator.clipboard?.writeText(text).catch(() => {});
    onNotify('Share text with Unique Shop Code copied');
  };

  const handleRegenerateInvite = async () => {
    if (!shop || !isOwner) return;
    setRegenBusy(true);
    try {
      const nextCode = await regenerateShopInviteCode(shop, user);
      onShopUpdated({ ...shop, inviteCode: nextCode });
      onNotify(`New Unique Shop Code generated: ${nextCode}`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to regenerate code', 'error');
    } finally {
      setRegenBusy(false);
    }
  };

  const handleApproveRequest = async (req: EmployeeJoinRequest) => {
    if (!shop || !isOwner) return;
    setBusyReqUid(req.uid);
    try {
      const assignedCode = await approveEmployeeJoinRequest(shop, user, req);
      onNotify(`${req.name} approved with Employee Code ${assignedCode} and connected to ${shop.name}`);
      await loadAdminData();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to approve employee', 'error');
    } finally {
      setBusyReqUid(null);
    }
  };

  const handleRejectRequest = async (req: EmployeeJoinRequest) => {
    if (!isOwner) return;
    setBusyReqUid(req.uid);
    try {
      await rejectEmployeeJoinRequest(user.shopId, user, req);
      onNotify(`Rejected joining request from ${req.name}`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to reject request', 'error');
    } finally {
      setBusyReqUid(null);
    }
  };

  const toggleEmployeeActive = async (emp: User) => {
    if (!isOwner) return;
    try {
      await updateShopMemberAccess(
        user.shopId,
        emp.id,
        { status: emp.isActive ? 'inactive' : 'active' },
        user
      );
      onNotify(`${emp.name} ${emp.isActive ? 'deactivated' : 'activated'}`);
      await loadAdminData();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to update employee', 'error');
    }
  };

  const togglePermission = async (emp: User, key: keyof EmployeePermissions) => {
    if (!isOwner) return;
    try {
      const nextPerms: EmployeePermissions = {
        ...emp.permissions,
        [key]: !emp.permissions[key],
      };
      await updateShopMemberAccess(user.shopId, emp.id, { permissions: nextPerms }, user);
      setMembers((prev) =>
        prev.map((m) => (m.id === emp.id ? { ...m, permissions: nextPerms } : m))
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to update permission', 'error');
    }
  };

  const updateEmployeeDiscountCap = async (emp: User, pct: number, fixed: number) => {
    if (!isOwner) return;
    try {
      await updateShopMemberAccess(
        user.shopId,
        emp.id,
        { maxDiscountPct: pct, maxDiscountFixed: fixed },
        user
      );
      onNotify(`Discount caps saved for ${emp.name}`);
      await loadAdminData();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to update discount limits', 'error');
    }
  };

  const handleConfirmRemoveEmployee = async () => {
    if (!isOwner || !confirmRemoveEmp) return;
    setRemovingEmp(true);
    try {
      await removeShopEmployee(
        user.shopId,
        confirmRemoveEmp,
        user,
        removeReason.trim() || 'Removed by Shop Owner'
      );
      onNotify(
        `${confirmRemoveEmp.name} removed from active shop access. All historical bills, sales, salaries & attendance remain preserved.`
      );
      setConfirmRemoveEmp(null);
      setRemoveReason('');
      await loadAdminData();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to remove employee', 'error');
    } finally {
      setRemovingEmp(false);
    }
  };

  const handleReactivateEmployee = async (emp: User) => {
    if (!isOwner) return;
    try {
      await reactivateShopEmployee(user.shopId, emp, user);
      onNotify(`${emp.name} restored to active shop access`);
      await loadAdminData();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to restore employee', 'error');
    }
  };

  const handleCreateDirectEmployee = async (e: FormEvent) => {
    e.preventDefault();
    if (!isOwner || !shop) return;
    setAddingEmp(true);
    try {
      const created = await createDirectEmployeeInShop(shop, user, {
        name: newEmpForm.name,
        email: newEmpForm.email,
        password: newEmpForm.password,
        phone: newEmpForm.phone,
        maxDiscountPct: Number(newEmpForm.maxDiscountPct || 0),
        maxDiscountFixed: Number(newEmpForm.maxDiscountFixed || 0),
      });
      onNotify(
        `Employee ${created.name} (${created.employeeCode || 'Assigned'}) created and connected to ${shop.name}.`
      );
      setShowAddEmp(false);
      setNewEmpForm({ name: '', email: '', password: '', phone: '', maxDiscountPct: '0', maxDiscountFixed: '0' });
      await loadAdminData();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to create employee', 'error');
    } finally {
      setAddingEmp(false);
    }
  };

  const closeCompModal = () => {
    setCompResult((prev) => {
      revokeCompressionPreview(prev);
      return null;
    });
    setCompErrorUr('');
    setCompProgress(null);
    setCompUploading(false);
    setCompUploadPct(null);
    setCompModalOpen(false);
  };

  const handleLogoUpload = async (file: File | undefined) => {
    if (!file || !isOwner) return;
    setCompModalOpen(true);
    setCompErrorUr('');
    setCompUploadPct(null);
    setCompResult((prev) => {
      revokeCompressionPreview(prev);
      return null;
    });
    setCompProgress({
      stage: 'preparing',
      percent: 5,
      messageUr: 'دکان کی تصویر کا سائز اور معیار جانچا جا رہا ہے...',
    });
    try {
      const res = await compressImageAdaptive(file, setCompProgress);
      setCompResult(res);
    } catch (err) {
      setCompErrorUr(
        err instanceof MediaCompressionError
          ? err.message
          : 'دکان کی تصویر کمپریس نہیں ہو سکی۔ آپ کی اصل فائل محفوظ ہے۔'
      );
      setCompProgress({ stage: 'error', percent: 0, messageUr: 'کمپریشن ناکام ہو گئی۔' });
    }
  };

  const handleConfirmLogoUpload = async (result: CompressedMediaResult) => {
    if (result.kind !== 'image') return;
    setCompUploading(true);
    setUploadingLogo(true);
    setCompUploadPct(5);
    setCompErrorUr('');
    try {
      const safeBase = result.originalFile.name.replace(/\.[^.]+$/, '').replace(/[^a-zA-Z0-9._-]/g, '_') || 'logo';
      const uploaded = await uploadMediaWithProgress({
        fileOrBlob: result.compressedBlob,
        contentType: result.mimeType,
        storagePath: `shops/${user.shopId}/branding/${Date.now()}_${safeBase}.${result.extension}`,
        fallbackCompressedDataUrl: result.dataUrl || undefined,
        onProgress: (p) => setCompUploadPct(p.percent),
      });
      setSetForm((prev) => ({ ...prev, logo_url: uploaded.url }));
      onNotify(`دکان کا لوگو کامیابی سے کمپریس اور اپ لوڈ ہو گیا ہے (${result.savingsPct}% بچت)۔`);
      closeCompModal();
    } catch (err) {
      setCompErrorUr(
        err instanceof Error
          ? err.message
          : 'لوگو اپ لوڈ ناکام ہو گیا۔ آپ کی اصل فائل محفوظ ہے، دوبارہ کوشش کریں۔'
      );
      setCompUploading(false);
    } finally {
      setUploadingLogo(false);
    }
  };

  const handleSaveSettings = async (e: FormEvent) => {
    e.preventDefault();
    if (!isOwner) return;
    try {
      const updatedShop = await updateShopSettingsDoc(
        user.shopId,
        {
          name: setForm.shop_name.trim() || shop?.name || user.shopName || 'CLOTHING SHOP',
          ownerName: setForm.owner_name.trim() || shop?.ownerName || user.name || '',
          businessShopCode: setForm.business_shop_code.trim().toUpperCase(),
          province: setForm.province.trim(),
          city: setForm.city.trim(),
          area: setForm.area.trim(),
          address: setForm.shop_address.trim(),
          phone: setForm.shop_phone.trim(),
          ownerEmail: setForm.owner_email.trim(),
          currency: setForm.currency.trim().toUpperCase() || 'PKR',
          logoUrl: setForm.logo_url,
          defaultLanguage: setForm.default_language,
          invoiceHeader: setForm.invoice_header.trim(),
          invoiceFooter: setForm.invoice_footer.trim(),
          thankYouMessage: setForm.thank_you_message.trim(),
          defaultInvoiceLayout: setForm.default_invoice_layout,
          allowEmployeeBillDiscount: setForm.allow_employee_bill_discount,
          maxGlobalDiscountPct: setForm.max_global_discount_pct,
        },
        user
      );
      onShopUpdated(updatedShop);
      onSettingsUpdated(mapShopDocToSettings(updatedShop));
      onNotify('Shop business profile & invoice settings saved cleanly');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to save settings', 'error');
    }
  };

  const handleSaveOwnerContact = async (e: FormEvent) => {
    e.preventDefault();
    if (!isOwner) {
      onNotify('Employees cannot edit Original Shop Owner contact details.', 'error');
      return;
    }
    setSavingOwnerContact(true);
    try {
      const updatedShop = await updateOwnerWhatsAppContactInShop(user.shopId, user, {
        ownerName: ownerContactForm.ownerName,
        shopName: ownerContactForm.shopName,
        ownerPhone: ownerContactForm.ownerPhone,
        whatsappNumber: ownerContactForm.whatsappNumber,
        countryCode: ownerContactForm.countryCode,
        countryIso: ownerContactForm.countryIso,
        alternativePhone: ownerContactForm.alternativePhone,
        verifyWhatsApp: ownerContactForm.verifyWhatsApp,
        whatsappOtpVerified: ownerContactForm.whatsappOtpVerified,
      });
      onShopUpdated(updatedShop);
      onSettingsUpdated(mapShopDocToSettings(updatedShop));
      setSetForm((prev) => ({
        ...prev,
        shop_name: updatedShop.name || prev.shop_name,
        owner_name: updatedShop.ownerName || prev.owner_name,
        shop_phone: updatedShop.phone || prev.shop_phone,
      }));
      onNotify('Original Shop Owner Mobile & WhatsApp contact verified and saved.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to update owner WhatsApp contact', 'error');
    } finally {
      setSavingOwnerContact(false);
    }
  };

  const handleChangePassword = async (e: FormEvent) => {
    e.preventDefault();
    if (pwForm.newPassword !== pwForm.confirmPassword) {
      onNotify('New Password and Confirm New Password do not match.', 'error');
      return;
    }
    try {
      const nextPw = pwForm.newPassword;
      await changeCurrentUserPassword(pwForm.currentPassword, nextPw);
      const accountId = auth.currentUser?.email || user.email || '';
      let syncedToPm = false;
      if (accountId && getAccountSaveDecision(accountId) === 'saved') {
        const res = await saveCredentialsWithConsent({
          id: accountId,
          password: nextPw,
          name: user.name || accountId,
        });
        syncedToPm = res.storedInPasswordManager;
      }
      setPwForm({ currentPassword: '', newPassword: '', confirmPassword: '' });
      setShowCurrentPw(false);
      setShowNewPw(false);
      setShowConfirmPw(false);
      onNotify(
        syncedToPm
          ? 'Password updated. Your device Password Manager was asked to update the saved credential.'
          : 'Password updated cleanly. If saved in Chrome/Android Password Manager, accept its update prompt.'
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Password change failed', 'error');
    }
  };

  const handleDownloadBackup = async () => {
    if (!isOwner) return;
    try {
      const data = await exportShopBackupJson(user.shopId);
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `muzammil-collection-${shopCode || 'shop'}-backup-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
      onNotify('Full cloud backup exported');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Backup export failed', 'error');
    }
  };

  const handleMigrateLegacySqlite = async () => {
    if (!isOwner) return;
    setMigrating(true);
    try {
      const idToken = await auth.currentUser?.getIdToken();
      if (!idToken) throw new Error('Active Firebase session required for migration.');
      const res = await fetch('/api/migration/sqlite-export', {
        headers: { Authorization: `Bearer ${idToken}` },
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.error || 'Could not read legacy SQLite store.');
      }
      const legacyPayload = (await res.json()) as { data: Record<string, Array<Record<string, unknown>>> };
      const result = await migrateLegacyDataIntoShop(
        user.shopId,
        shop?.name || 'MUZAMMIL COLLECTION',
        user,
        legacyPayload.data
      );
      onNotify(
        `Migrated cleanly: ${result.imported.products} products, ${result.imported.customers} customers, ${result.imported.sales} sales.`
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'SQLite migration failed', 'error');
    } finally {
      setMigrating(false);
    }
  };

  const handleImportJsonToShop = async (file: File | undefined) => {
    if (!file || !isOwner) return;
    setMigrating(true);
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as Record<string, unknown>;
      if (parsed.backupVersion || Array.isArray(parsed.product_costs) || Array.isArray(parsed.bills_employee)) {
        const res = await restoreShopBackupInShop(user.shopId, user, parsed);
        onNotify(`Cloud backup restored cleanly (${res.restoredCount} records merged without deleting existing data).`);
      } else {
        const result = await migrateLegacyDataIntoShop(
          user.shopId,
          shop?.name || 'MUZAMMIL COLLECTION',
          user,
          parsed as Record<string, Array<Record<string, unknown>>>
        );
        onNotify(
          `Imported from JSON: ${result.imported.products} products, ${result.imported.customers} customers, ${result.imported.sales} sales.`
        );
      }
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'JSON import failed', 'error');
    } finally {
      setMigrating(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-display text-2xl font-semibold text-[#090B10]">
          {tab === 'employees' ? t(lang, 'navEmployees') : tab === 'backup' ? t(lang, 'navBackup') : t(lang, 'navSettings')}
        </h2>

        <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg text-xs font-medium">
          <button
            type="button"
            onClick={() => setTab('settings')}
            className={`px-3 py-1.5 rounded-md cursor-pointer ${tab === 'settings' ? 'bg-white text-[#090B10]' : 'text-slate-600'}`}
          >
            {t(lang, 'navSettings')}
          </button>
          {isOwner && (
            <>
              <button
                type="button"
                onClick={() => setTab('employees')}
                className={`px-3 py-1.5 rounded-md cursor-pointer ${tab === 'employees' ? 'bg-white text-[#090B10]' : 'text-slate-600'}`}
              >
                {t(lang, 'navEmployees')} ({members.filter((m) => m.role === 'employee').length})
              </button>
              <button
                type="button"
                onClick={() => setTab('backup')}
                className={`px-3 py-1.5 rounded-md cursor-pointer ${tab === 'backup' ? 'bg-white text-[#090B10]' : 'text-slate-600'}`}
              >
                {t(lang, 'navBackup')}
              </button>
            </>
          )}
        </div>
      </div>

      {tab === 'employees' && isOwner && (
        <div className="space-y-5">
          {/* Dedicated Shop Owner Section: EMPLOYEE SALES & PRINTING RECORDS */}
          <EmployeePrintingMonitorView
            user={user}
            members={members}
            onToggleEmployeePermission={(emp, key) => togglePermission(emp, key)}
            onToggleEmployeeSuspend={async (emp) => {
              if (emp.status === 'active') {
                await updateShopMemberAccess(user.shopId, emp.id, { status: 'inactive' }, user);
                onNotify(`${emp.name} suspended and permissions revoked. Previous records preserved.`);
              } else {
                await reactivateShopEmployee(user.shopId, emp, user);
                onNotify(`${emp.name} restored to active status.`);
              }
              await loadAdminData();
            }}
            onNotify={onNotify}
          />

          {/* Shop Code & Employee Invitation Card */}
          <div className="bg-[#090B10] border border-[#D4AF37]/40 rounded-2xl p-5 text-white flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="text-[11px] font-semibold uppercase tracking-[0.18em] text-[#D4AF37] flex items-center gap-1.5">
                <Ticket className="w-3.5 h-3.5" />
                MY SHOP NAME &amp; MY UNIQUE SHOP CODE
              </div>
              <div className="text-sm font-bold text-white">{shop?.name || 'MUZAMMIL COLLECTION'}</div>
              <div className="text-[11px] font-mono text-[#F6E27A]">
                Shop ID: {shop?.shopCode || user.shopCode || '—'} · Owner ID: {shop?.ownerId || user.ownerId || '—'}
              </div>
              <p className="text-xs text-slate-300 max-w-xl">
                Copy and share this unique code with employees so they can submit a joining request from the Employee Login page. They connect only after you approve them below.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2.5 shrink-0">
              <div className="px-4 py-2 rounded-xl bg-white/5 border border-[#D4AF37]/40 font-mono text-base font-bold tracking-wider text-[#F6E27A] select-all">
                {inviteCode || 'N/A'}
              </div>
              <button
                type="button"
                onClick={() => void handleCopyInvite()}
                className="h-10 px-3.5 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
              >
                {copiedInvite ? <Check className="w-4 h-4 text-emerald-400" /> : <Copy className="w-4 h-4 text-[#D4AF37]" />}
                <span>COPY CODE</span>
              </button>
              <button
                type="button"
                onClick={() => void handleShareInvite()}
                className="h-10 px-3.5 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
              >
                <Share2 className="w-4 h-4 text-[#D4AF37]" />
                <span>SHARE CODE</span>
              </button>
              <button
                type="button"
                disabled={regenBusy}
                onClick={() => void handleRegenerateInvite()}
                className="h-10 px-3.5 rounded-xl bg-[#D4AF37] hover:brightness-105 text-[#090B10] text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${regenBusy ? 'animate-spin' : ''}`} />
                <span>Regenerate</span>
              </button>
            </div>
          </div>

          {/* Search Bar by Employee Code, Name, Phone, or Email */}
          <div className="bg-white border border-slate-200 rounded-xl p-3 flex flex-wrap items-center justify-between gap-2 text-xs">
            <input
              type="text"
              value={staffSearch}
              onChange={(e) => setStaffSearch(e.target.value)}
              placeholder="Search staff or requests by Employee Code (MC-EMP-...), Name, Mobile, or Email..."
              className="flex-1 min-w-[240px] h-9 px-3 rounded-lg border border-slate-300 bg-white text-slate-900"
            />
            {staffSearch && (
              <button
                type="button"
                onClick={() => setStaffSearch('')}
                className="h-9 px-3 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50 font-semibold cursor-pointer"
              >
                Clear
              </button>
            )}
          </div>

          {/* Direct Employee Provisioning Form */}
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-5 py-3.5 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-bold text-[#090B10] flex items-center gap-2">
                <UserPlus className="w-4 h-4 text-[#A8821A]" />
                <span>Add Shop Employee Directly</span>
              </div>
              <button
                type="button"
                onClick={() => setShowAddEmp((v) => !v)}
                className="h-8 px-3 rounded-lg bg-[#090B10] text-[#D4AF37] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <UserPlus className="w-3.5 h-3.5" />
                <span>{showAddEmp ? 'Close Form' : '+ Add New Employee'}</span>
              </button>
            </div>
            {showAddEmp && (
              <form onSubmit={handleCreateDirectEmployee} className="p-5 grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                <input
                  required
                  placeholder="Employee Full Name *"
                  value={newEmpForm.name}
                  onChange={(e) => setNewEmpForm({ ...newEmpForm, name: e.target.value })}
                  className="h-9 px-3 rounded-lg border border-slate-300"
                />
                <input
                  required
                  placeholder="Mobile Number (e.g., 03028808901) *"
                  value={newEmpForm.phone}
                  onChange={(e) => setNewEmpForm({ ...newEmpForm, phone: e.target.value })}
                  className="h-9 px-3 rounded-lg border border-slate-300 font-mono"
                />
                <input
                  type="email"
                  placeholder="Employee Email (Optional)"
                  value={newEmpForm.email}
                  onChange={(e) => setNewEmpForm({ ...newEmpForm, email: e.target.value })}
                  className="h-9 px-3 rounded-lg border border-slate-300"
                />
                <div className="relative">
                  <input
                    required
                    type={showEmpCreatePw ? 'text' : 'password'}
                    minLength={8}
                    autoComplete="new-password"
                    placeholder="Initial Password (8+ chars, A-Z, a-z, 0-9) *"
                    value={newEmpForm.password}
                    onChange={(e) => setNewEmpForm({ ...newEmpForm, password: e.target.value })}
                    className="w-full h-9 ps-3 pe-9 rounded-lg border border-slate-300"
                  />
                  <button
                    type="button"
                    onClick={() => setShowEmpCreatePw((v) => !v)}
                    aria-label={showEmpCreatePw ? 'Hide initial password' : 'Show initial password'}
                    className="absolute top-0.5 end-0.5 w-8 h-8 flex items-center justify-center text-slate-500 cursor-pointer"
                  >
                    {showEmpCreatePw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
                <input
                  type="number"
                  min={0}
                  max={100}
                  placeholder="Max Discount %"
                  value={newEmpForm.maxDiscountPct}
                  onChange={(e) => setNewEmpForm({ ...newEmpForm, maxDiscountPct: e.target.value })}
                  className="h-9 px-3 rounded-lg border border-slate-300 tabular-nums"
                />
                <input
                  type="number"
                  min={0}
                  placeholder="Max Fixed Discount (PKR)"
                  value={newEmpForm.maxDiscountFixed}
                  onChange={(e) => setNewEmpForm({ ...newEmpForm, maxDiscountFixed: e.target.value })}
                  className="h-9 px-3 rounded-lg border border-slate-300 tabular-nums"
                />
                <div className="sm:col-span-3 flex justify-end">
                  <button
                    type="submit"
                    disabled={addingEmp}
                    className="h-9 px-5 rounded-lg bg-[#090B10] text-[#D4AF37] font-bold cursor-pointer disabled:opacity-60"
                  >
                    {addingEmp ? 'Creating Account...' : 'Create & Activate Employee'}
                  </button>
                </div>
              </form>
            )}
          </div>

          {/* Pending & Reviewed Employee Joining Requests */}
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-5 py-3.5 bg-amber-50/70 border-b border-amber-200 text-xs font-bold text-[#090B10] flex items-center justify-between">
              <span className="flex items-center gap-2">
                <Clock className="w-4 h-4 text-amber-700" />
                Employee Joining Requests ({joinRequests.filter((r) => r.status === 'pending').length} Pending)
              </span>
            </div>
            {joinRequests.length === 0 ? (
              <div className="p-5 text-xs text-slate-400">
                No employee joining requests yet. Share MY UNIQUE SHOP CODE above with your staff.
              </div>
            ) : (
              <div className="divide-y divide-slate-200 text-xs">
                {joinRequests
                  .filter((req) => {
                    const q = staffSearch.trim().toLowerCase();
                    if (!q) return true;
                    return (
                      (req.name || '').toLowerCase().includes(q) ||
                      (req.employeeCode || '').toLowerCase().includes(q) ||
                      (req.phone || '').toLowerCase().includes(q) ||
                      (req.contactEmail || req.email || '').toLowerCase().includes(q)
                    );
                  })
                  .map((req) => {
                    const reqEmail =
                      req.contactEmail || (!isSyntheticAuthEmail(req.email) ? req.email : 'Not provided');
                    return (
                      <div key={req.uid} className="p-4 sm:px-5 flex flex-wrap items-center justify-between gap-3">
                        <div className="space-y-1">
                          <div className="font-semibold text-sm text-[#090B10] flex flex-wrap items-center gap-2">
                            <span>{req.name}</span>
                            {req.employeeCode && (
                              <span className="px-2 py-0.5 rounded bg-[#10182D] text-[#D6AF37] font-mono text-[10px] font-bold">
                                Employee Code: {req.employeeCode}
                              </span>
                            )}
                            <span
                              className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                                req.status === 'pending'
                                  ? 'bg-amber-100 text-amber-800'
                                  : req.status === 'approved'
                                    ? 'bg-emerald-100 text-emerald-800'
                                    : 'bg-red-100 text-red-700'
                              }`}
                            >
                              {req.status}
                            </span>
                          </div>
                          <div className="text-slate-600 tabular-nums">
                            Mobile: <strong className="font-mono">{req.phone || '—'}</strong> · Email: <strong>{reqEmail}</strong>
                          </div>
                          <div className="text-[11px] text-slate-500 tabular-nums">
                            Shop: <strong>{req.shopName}</strong> ({req.shopCode || shop?.shopCode || '—'}) · Owner:{' '}
                            <strong>{req.ownerName || shop?.ownerName || '—'}</strong> (
                            {req.ownerId || shop?.ownerId || '—'}) · Code:{' '}
                            <strong className="font-mono">{req.connectionCode}</strong> · Requested:{' '}
                            {formatUtcToKarachi(req.requestedAtUtc).pktDisplay}
                          </div>
                        </div>
                        {req.status === 'pending' && (
                          <div className="flex items-center gap-2 shrink-0">
                            <button
                              type="button"
                              disabled={busyReqUid === req.uid}
                              onClick={() => void handleApproveRequest(req)}
                              className="h-9 px-3.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                            >
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              <span>Approve &amp; Connect</span>
                            </button>
                            <button
                              type="button"
                              disabled={busyReqUid === req.uid}
                              onClick={() => void handleRejectRequest(req)}
                              className="h-9 px-3.5 rounded-lg border border-red-200 text-red-600 hover:bg-red-50 font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                            >
                              <XCircle className="w-3.5 h-3.5" />
                              <span>Reject</span>
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })}
              </div>
            )}
          </div>

          {/* Active Shop Members & Permission Matrix */}
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-5 py-3.5 bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-700 flex items-center justify-between gap-2">
              <span>
                Active Shop Staff &amp; Access Controls ({members.filter((m) => m.status !== 'removed').length})
              </span>
              <span className="text-[11px] font-normal text-slate-500">
                Removing a former employee blocks login immediately while preserving 100% of past bills, sales, salaries &amp; attendance.
              </span>
            </div>
            <div className="divide-y divide-slate-200 text-xs">
              {members
                .filter((emp) => {
                  if (emp.status === 'removed') return false;
                  const q = staffSearch.trim().toLowerCase();
                  if (!q) return true;
                  return (
                    (emp.name || '').toLowerCase().includes(q) ||
                    (emp.employeeCode || '').toLowerCase().includes(q) ||
                    (emp.phone || '').toLowerCase().includes(q) ||
                    (emp.contactEmail || emp.email || '').toLowerCase().includes(q)
                  );
                })
                .map((emp) => {
                  const cleanEmail =
                    emp.contactEmail || (!isSyntheticAuthEmail(emp.email) ? emp.email : 'Not provided');
                  return (
                  <div key={emp.id} className="p-5 space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <div className="font-semibold text-sm text-[#090B10] flex flex-wrap items-center gap-2">
                          <Shield className="w-4 h-4 text-[#A8821A]" />
                          <span>{emp.name}</span>
                          {emp.employeeCode && (
                            <span className="px-2 py-0.5 rounded bg-[#10182D] text-[#D6AF37] font-mono text-[10px] font-bold">
                              Employee Code: {emp.employeeCode}
                            </span>
                          )}
                          <span className="px-2 py-0.5 rounded bg-slate-100 text-[10px] font-bold uppercase text-slate-700">
                            {emp.role}
                          </span>
                          <span className="px-2 py-0.5 rounded bg-emerald-50 text-emerald-700 text-[10px] font-bold uppercase">
                            {emp.approvalStatus || 'APPROVED'}
                          </span>
                        </div>
                        <div className="text-slate-500 mt-0.5 tabular-nums">
                          Mobile: <strong className="font-mono">{emp.phone || '—'}</strong> · Email: <strong>{cleanEmail}</strong> · Status:{' '}
                          <strong>{emp.isActive ? t(lang, 'active') : t(lang, 'inactive')}</strong>
                          {emp.shopCode ? ` · Shop ID: ${emp.shopCode}` : ''}
                          {emp.ownerId ? ` · Owner ID: ${emp.ownerId}` : ''}
                        </div>
                      </div>

                      {emp.role !== 'owner' && (
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            onClick={() => void toggleEmployeeActive(emp)}
                            className={`h-8 px-3 rounded-lg border text-xs font-medium flex items-center gap-1 cursor-pointer ${
                              emp.isActive ? 'border-amber-200 text-amber-700 hover:bg-amber-50' : 'border-emerald-200 text-emerald-700 hover:bg-emerald-50'
                            }`}
                          >
                            {emp.isActive ? <UserX className="w-3.5 h-3.5" /> : <UserCheck className="w-3.5 h-3.5" />}
                            {emp.isActive ? 'Deactivate' : 'Activate'}
                          </button>

                          <button
                            type="button"
                            onClick={() => {
                              setConfirmRemoveEmp(emp);
                              setRemoveReason('');
                            }}
                            className="h-8 px-3 rounded-lg border border-red-200 bg-red-50/70 text-red-700 hover:bg-red-100 text-xs font-semibold flex items-center gap-1 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            <span>Remove Employee</span>
                          </button>
                        </div>
                      )}
                    </div>

                    {confirmRemoveEmp?.id === emp.id && (
                      <div className="p-4 rounded-xl bg-red-50 border border-red-200 space-y-3">
                        <div className="font-semibold text-red-900">
                          Confirm Remove Former Employee: {emp.name}
                        </div>
                        <p className="text-[11px] text-red-800 leading-relaxed">
                          This immediately blocks {emp.name} from logging in or viewing shop records, and moves them out of the active staff list.
                          <strong className="ms-1">
                            Previous bills, invoices, customer transactions, payment history, salaries, and attendance records will NEVER be deleted.
                          </strong>
                        </p>
                        <div className="flex flex-wrap items-center gap-2">
                          <input
                            type="text"
                            value={removeReason}
                            onChange={(e) => setRemoveReason(e.target.value)}
                            placeholder="Optional reason (e.g., Left job / Resigned)"
                            className="flex-1 min-w-[200px] h-9 px-3 rounded-lg border border-red-300 bg-white text-xs"
                          />
                          <button
                            type="button"
                            disabled={removingEmp}
                            onClick={() => void handleConfirmRemoveEmployee()}
                            className="h-9 px-4 rounded-lg bg-red-700 hover:bg-red-800 text-white font-semibold cursor-pointer disabled:opacity-60"
                          >
                            {removingEmp ? 'Removing...' : 'Confirm Remove Employee'}
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setConfirmRemoveEmp(null);
                              setRemoveReason('');
                            }}
                            className="h-9 px-3 rounded-lg border border-slate-300 bg-white text-slate-700 font-medium cursor-pointer"
                          >
                            {t(lang, 'cancel')}
                          </button>
                        </div>
                      </div>
                    )}

                    {emp.role === 'employee' && (
                      <div className="space-y-3 pt-2 border-t border-slate-100">
                        <div className="flex flex-wrap items-end gap-3 bg-slate-50 p-3 rounded-lg">
                          <div>
                            <label className="block text-[11px] text-slate-500 mb-1">Max Bill Discount %</label>
                            <input
                              type="number"
                              min={0}
                              max={100}
                              defaultValue={emp.maxDiscountPct}
                              onBlur={(e) =>
                                void updateEmployeeDiscountCap(emp, Number(e.target.value), emp.maxDiscountFixed)
                              }
                              className="w-28 h-8 px-2.5 rounded border border-slate-300 bg-white tabular-nums"
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] text-slate-500 mb-1">Max Fixed Discount (PKR)</label>
                            <input
                              type="number"
                              min={0}
                              defaultValue={emp.maxDiscountFixed}
                              onBlur={(e) =>
                                void updateEmployeeDiscountCap(emp, emp.maxDiscountPct, Number(e.target.value))
                              }
                              className="w-32 h-8 px-2.5 rounded border border-slate-300 bg-white tabular-nums"
                            />
                          </div>
                          <span className="text-[11px] text-slate-500">
                            Current limits: {emp.maxDiscountPct}% / {formatPKR(emp.maxDiscountFixed)}
                          </span>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                          {PERMISSION_ITEMS.map((perm) => (
                            <label
                              key={perm.key}
                              className="flex items-center gap-2 p-2.5 rounded-lg border border-slate-200 hover:bg-slate-50 cursor-pointer"
                            >
                              <input
                                type="checkbox"
                                checked={Boolean(emp.permissions[perm.key])}
                                onChange={() => void togglePermission(emp, perm.key)}
                              />
                              <span className="text-slate-700 font-medium">{perm.label}</span>
                            </label>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                  );
                })}
            </div>
          </div>

          {/* Former / Removed Employees Archive (History Intact) */}
          {members.some((m) => m.status === 'removed') && (
            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="px-5 py-3.5 bg-slate-100 border-b border-slate-200 text-xs font-semibold text-slate-700 flex items-center justify-between">
                <span>
                  Removed / Former Employees ({members.filter((m) => m.status === 'removed').length})
                </span>
                <span className="text-[11px] font-normal text-slate-500">
                  Login blocked · All historical bills, sales, salaries &amp; attendance preserved
                </span>
              </div>
              <div className="divide-y divide-slate-100 text-xs">
                {members
                  .filter((m) => m.status === 'removed')
                  .map((emp) => (
                    <div key={emp.id} className="p-4 sm:px-5 flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <div className="font-semibold text-slate-900 flex flex-wrap items-center gap-2">
                          <span>{emp.name}</span>
                          {emp.employeeCode && (
                            <span className="px-2 py-0.5 rounded bg-slate-200 text-slate-800 font-mono text-[10px] font-bold">
                              {emp.employeeCode}
                            </span>
                          )}
                          <span className="px-2 py-0.5 rounded bg-red-100 text-red-700 text-[10px] font-bold uppercase">
                            Removed
                          </span>
                        </div>
                        <div className="text-slate-500 mt-0.5">
                          Mobile: {emp.phone || '—'} ·{' '}
                          {emp.contactEmail || (!isSyntheticAuthEmail(emp.email) ? emp.email : 'No email')}
                          {emp.removalReason ? ` · Reason: ${emp.removalReason}` : ''}
                          {emp.removedByName ? ` · Removed by ${emp.removedByName}` : ''}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => void handleReactivateEmployee(emp)}
                        className="h-8 px-3 rounded-lg border border-emerald-200 text-emerald-700 hover:bg-emerald-50 font-semibold flex items-center gap-1 cursor-pointer"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        <span>Restore Access</span>
                      </button>
                    </div>
                  ))}
              </div>
            </div>
          )}

          {/* Activity Logs */}
          <div className="bg-white border border-slate-200 rounded-xl p-5">
            <h3 className="font-semibold text-sm mb-3 flex items-center gap-2">
              <Activity className="w-4 h-4 text-[#A8821A]" /> {t(lang, 'activityLogs')}
            </h3>
            {logs.length === 0 ? (
              <p className="text-xs text-slate-400">{t(lang, 'noRecords')}</p>
            ) : (
              <div className="divide-y divide-slate-100 max-h-72 overflow-y-auto text-xs">
                {logs.map((l) => (
                  <div key={l.id} className="py-2.5 flex justify-between gap-3">
                    <div>
                      <span className="font-semibold text-[#090B10]">{l.action}</span> · {l.details}
                    </div>
                    <div className="text-slate-500 tabular-nums shrink-0">
                      {l.employee_name} · {formatDateWithDay(l.tx_date, lang)} {l.tx_time}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {tab === 'settings' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5 text-xs">
          {isOwner && (
            <form onSubmit={handleSaveSettings} className="lg:col-span-2 bg-white border border-slate-200 rounded-xl p-5 space-y-4">
              <h3 className="font-semibold text-sm flex items-center gap-2">
                <Settings className="w-4 h-4 text-[#A8821A]" /> {t(lang, 'shopSettings')} — Independent Shop Business Profile
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Business / Shop Name *</label>
                  <input
                    required
                    value={setForm.shop_name}
                    onChange={(e) => setSetForm({ ...setForm, shop_name: e.target.value })}
                    placeholder="e.g. IMRAN GARMENTS"
                    className="w-full h-10 px-3 rounded-lg border border-slate-300"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Owner Name (Printed on Bills)</label>
                  <input
                    value={setForm.owner_name}
                    onChange={(e) => setSetForm({ ...setForm, owner_name: e.target.value })}
                    placeholder="e.g. Muhammad Imran"
                    className="w-full h-10 px-3 rounded-lg border border-slate-300"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Unique Business Shop Code</label>
                  <input
                    value={setForm.business_shop_code}
                    onChange={(e) => setSetForm({ ...setForm, business_shop_code: e.target.value.toUpperCase() })}
                    placeholder="e.g. IG-001, ACH-002"
                    className="w-full h-10 px-3 rounded-lg border border-slate-300 font-mono uppercase"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Mobile / Phone Number</label>
                  <input
                    value={setForm.shop_phone}
                    onChange={(e) => setSetForm({ ...setForm, shop_phone: e.target.value })}
                    className="w-full h-10 px-3 rounded-lg border border-slate-300 tabular-nums"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Business Email Address</label>
                  <input
                    type="email"
                    value={setForm.owner_email}
                    onChange={(e) => setSetForm({ ...setForm, owner_email: e.target.value })}
                    placeholder="shop@example.com"
                    className="w-full h-10 px-3 rounded-lg border border-slate-300"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">City</label>
                  <input
                    value={setForm.city}
                    onChange={(e) => setSetForm({ ...setForm, city: e.target.value })}
                    placeholder="e.g. Mianwali, Lahore, Karachi"
                    className="w-full h-10 px-3 rounded-lg border border-slate-300"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Province / State</label>
                  <input
                    value={setForm.province}
                    onChange={(e) => setSetForm({ ...setForm, province: e.target.value })}
                    placeholder="e.g. Punjab, Sindh, KPK"
                    className="w-full h-10 px-3 rounded-lg border border-slate-300"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Area / Market</label>
                  <input
                    value={setForm.area}
                    onChange={(e) => setSetForm({ ...setForm, area: e.target.value })}
                    placeholder="e.g. Main Bazar, Liberty Market"
                    className="w-full h-10 px-3 rounded-lg border border-slate-300"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block font-medium text-slate-700 mb-1">Full Shop Address</label>
                  <input
                    value={setForm.shop_address}
                    onChange={(e) => setSetForm({ ...setForm, shop_address: e.target.value })}
                    className="w-full h-10 px-3 rounded-lg border border-slate-300"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Default Invoice Paper Size</label>
                  <select
                    value={setForm.default_invoice_layout}
                    onChange={(e) => setSetForm({ ...setForm, default_invoice_layout: e.target.value as NormalizedPaperSize })}
                    className="w-full h-10 px-3 rounded-lg border border-slate-300 bg-white"
                  >
                    {PAPER_SIZE_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Currency &amp; System Reference</label>
                  <div className="flex gap-2">
                    <select
                      value={setForm.currency}
                      onChange={(e) => setSetForm({ ...setForm, currency: e.target.value })}
                      className="w-28 h-10 px-2 rounded-lg border border-slate-300 bg-white font-semibold"
                    >
                      <option value="PKR">PKR</option>
                      <option value="SAR">SAR</option>
                      <option value="AED">AED</option>
                      <option value="USD">USD</option>
                      <option value="GBP">GBP</option>
                      <option value="EUR">EUR</option>
                      <option value="INR">INR</option>
                      <option value="BDT">BDT</option>
                    </select>
                    <input
                      disabled
                      value={`${shop?.shopCode || user.shopCode || 'SHOP'} · ${shop?.ownerCountryName || 'Asia/Karachi'}`}
                      className="flex-1 h-10 px-3 rounded-lg border border-slate-200 bg-slate-50 text-slate-500 font-mono text-[11px]"
                    />
                  </div>
                </div>
                <div className="sm:col-span-2">
                  <LanguageSelector
                    label="Shop Default Language (Initial Default for New Accounts)"
                    selectedLanguage={setForm.default_language}
                    onSelectLanguage={(nextLang) => setSetForm({ ...setForm, default_language: nextLang })}
                    countryIso={ownerContactForm.countryIso}
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Invoice Thank You Message</label>
                  <input
                    value={setForm.thank_you_message}
                    onChange={(e) => setSetForm({ ...setForm, thank_you_message: e.target.value })}
                    placeholder="e.g. THANK YOU FOR YOUR BUSINESS!"
                    className="w-full h-10 px-3 rounded-lg border border-slate-300"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Additional Invoice Footer Note</label>
                  <input
                    value={setForm.invoice_footer}
                    onChange={(e) => setSetForm({ ...setForm, invoice_footer: e.target.value })}
                    className="w-full h-10 px-3 rounded-lg border border-slate-300"
                  />
                </div>
                <div className="sm:col-span-2 flex flex-wrap items-center gap-3 p-3 rounded-lg border border-slate-200 bg-slate-50">
                  <label className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-white border border-slate-300 font-semibold cursor-pointer">
                    <Upload className="w-3.5 h-3.5 text-amber-600" />
                    <span>{uploadingLogo ? 'Uploading...' : 'Upload Shop Logo'}</span>
                    <input
                      type="file"
                      accept="image/*"
                      disabled={uploadingLogo}
                      className="hidden"
                      onChange={(e) => void handleLogoUpload(e.target.files?.[0])}
                    />
                  </label>
                  {setForm.logo_url && (
                    <img src={setForm.logo_url} alt="Shop Logo" className="w-10 h-10 rounded-lg object-cover border border-slate-200" />
                  )}
                </div>
              </div>
              <label className="flex items-center gap-2 text-slate-700">
                <input
                  type="checkbox"
                  checked={setForm.allow_employee_bill_discount}
                  onChange={(e) => setSetForm({ ...setForm, allow_employee_bill_discount: e.target.checked })}
                />
                Allow employees to apply extra bill discounts within their limit
              </label>
              <button type="submit" className="h-10 px-5 rounded-lg bg-[#0F172A] text-[#D4AF37] font-semibold cursor-pointer">
                {t(lang, 'save')}
              </button>
            </form>
          )}

          {/* Original Shop Owner Mobile & Mandatory WhatsApp Contact (Strictly Owner / Super Admin Only) */}
          <div className={`${isOwner ? 'lg:col-span-2' : 'lg:col-span-2'} bg-white border border-emerald-200 rounded-xl p-5 space-y-4`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-semibold text-sm text-[#090B10] flex items-center gap-2">
                <Shield className="w-4 h-4 text-emerald-700" />
                <span>Original Shop Owner Mobile &amp; WhatsApp Verification</span>
              </h3>
              {shop?.ownerWhatsAppVerified && shop?.ownerWhatsApp ? (
                <span className="px-2.5 py-1 rounded-md bg-emerald-100 text-emerald-800 text-[11px] font-bold inline-flex items-center gap-1">
                  <CheckCircle2 className="w-3.5 h-3.5" /> Verified WhatsApp
                </span>
              ) : (
                <span className="px-2.5 py-1 rounded-md bg-amber-100 text-amber-800 text-[11px] font-bold">
                  WhatsApp Verification Required
                </span>
              )}
            </div>

            {!isOwner ? (
              <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
                <p className="text-[11px] font-semibold text-slate-700">
                  Read-Only View: Employees cannot edit, replace, or delete Original Shop Owner mobile or WhatsApp contact details.
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs text-slate-700">
                  <div>Original Owner: <strong>{shop?.ownerName || '—'}</strong></div>
                  <div>Shop Name: <strong>{shop?.name || '—'}</strong></div>
                  <div>
                    Country:{' '}
                    <strong>
                      {shop?.ownerCountryFlag || DEFAULT_COUNTRY.flag}{' '}
                      {shop?.ownerCountryName || DEFAULT_COUNTRY.name}
                    </strong>
                  </div>
                  <div>Personal Mobile: <strong className="font-mono">{shop?.ownerPhone || shop?.phone || '—'}</strong></div>
                  <div>WhatsApp: <strong className="font-mono text-emerald-800">{shop?.ownerWhatsApp || 'Not Verified'}</strong></div>
                </div>
              </div>
            ) : (
              <form onSubmit={handleSaveOwnerContact} className="space-y-3">
                <p className="text-[11px] text-slate-600">
                  Strictly linked to this shop ({shop?.shopCode || user.shopCode}). Used for official shop verification, subscription notices, and direct payment reminders. Employees cannot change these details.
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block font-medium text-slate-700 mb-1">Original Shop Owner Full Name *</label>
                    <input
                      required
                      value={ownerContactForm.ownerName}
                      onChange={(e) => setOwnerContactForm({ ...ownerContactForm, ownerName: e.target.value })}
                      className="w-full h-10 px-3 rounded-lg border border-slate-300"
                    />
                  </div>
                  <div>
                    <label className="block font-medium text-slate-700 mb-1">Shop Name *</label>
                    <input
                      required
                      value={ownerContactForm.shopName}
                      onChange={(e) => setOwnerContactForm({ ...ownerContactForm, shopName: e.target.value })}
                      className="w-full h-10 px-3 rounded-lg border border-slate-300"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <CountrySelector
                      selectedIso={ownerContactForm.countryIso}
                      onSelectCountry={(c) =>
                        setOwnerContactForm({
                          ...ownerContactForm,
                          countryIso: c.iso2,
                          countryCode: c.callingCode,
                        })
                      }
                      lang={lang}
                      label={`${t(lang, 'country')} & International Dialing Code`}
                      showSuggestedLanguages={false}
                    />
                  </div>
                  <div>
                    <label className="block font-medium text-slate-700 mb-1">Owner Personal Mobile Number *</label>
                    <input
                      type="tel"
                      required
                      value={ownerContactForm.ownerPhone}
                      onChange={(e) => setOwnerContactForm({ ...ownerContactForm, ownerPhone: e.target.value })}
                      placeholder="03XXXXXXXXX"
                      className="w-full h-10 px-3 rounded-lg border border-slate-300 font-mono"
                    />
                  </div>
                  <div>
                    <label className="block font-medium text-slate-700 mb-1">Owner WhatsApp Number (Mandatory) *</label>
                    <div className="flex gap-2">
                      <span className="h-10 px-2.5 rounded-lg border border-emerald-300 bg-emerald-50 text-xs font-mono font-bold text-emerald-900 flex items-center gap-1 shrink-0">
                        <span>{getCountryByIso(ownerContactForm.countryIso)?.flag || '🌐'}</span>
                        <span>{ownerContactForm.countryCode}</span>
                      </span>
                      <input
                        type="tel"
                        required
                        value={ownerContactForm.whatsappNumber}
                        onChange={(e) => setOwnerContactForm({ ...ownerContactForm, whatsappNumber: e.target.value })}
                        placeholder="3001234567"
                        className="flex-1 h-10 px-3 rounded-lg border border-emerald-300 bg-white font-mono"
                      />
                    </div>
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block font-medium text-slate-700 mb-1">Alternative Contact Number (Optional)</label>
                    <input
                      type="tel"
                      value={ownerContactForm.alternativePhone}
                      onChange={(e) => setOwnerContactForm({ ...ownerContactForm, alternativePhone: e.target.value })}
                      placeholder="Optional secondary number"
                      className="w-full h-10 px-3 rounded-lg border border-slate-300 font-mono"
                    />
                  </div>
                </div>
                <WhatsAppOtpVerifier
                  countryIso={ownerContactForm.countryIso}
                  rawWhatsAppNumber={ownerContactForm.whatsappNumber}
                  verified={ownerContactForm.verifyWhatsApp}
                  onChangeVerified={(v, otpConfirmed) =>
                    setOwnerContactForm((prev) => ({
                      ...prev,
                      verifyWhatsApp: v,
                      whatsappOtpVerified: otpConfirmed ?? prev.whatsappOtpVerified,
                    }))
                  }
                  lang={lang}
                />
                <button
                  type="submit"
                  disabled={savingOwnerContact}
                  className="h-10 px-5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white font-semibold cursor-pointer disabled:opacity-60"
                >
                  {savingOwnerContact ? 'Saving & Verifying...' : 'Save & Verify Owner WhatsApp'}
                </button>
              </form>
            )}
          </div>

          {/* Account Password Change */}
          <form method="post" action="#" onSubmit={handleChangePassword} className="bg-white border border-slate-200 rounded-xl p-5 space-y-3 h-fit">
            <input
              type="text"
              name="username"
              autoComplete="username"
              readOnly
              value={auth.currentUser?.email || user.email || ''}
              className="sr-only"
              tabIndex={-1}
              aria-hidden="true"
            />
            <h3 className="font-semibold text-sm flex items-center gap-2">
              <KeyRound className="w-4 h-4 text-[#A8821A]" /> {t(lang, 'changeMyPassword')}
            </h3>
            <div className="relative">
              <input
                type={showCurrentPw ? 'text' : 'password'}
                name="current-password"
                autoComplete="current-password"
                required
                placeholder="Current Password"
                value={pwForm.currentPassword}
                onChange={(e) => setPwForm({ ...pwForm, currentPassword: e.target.value })}
                className="w-full h-10 ps-3 pe-10 rounded-lg border border-slate-300"
              />
              <button
                type="button"
                onClick={() => setShowCurrentPw((v) => !v)}
                aria-label={showCurrentPw ? 'Hide current password' : 'Show current password'}
                className="absolute top-1 end-1 w-8 h-8 flex items-center justify-center text-slate-500 cursor-pointer"
              >
                {showCurrentPw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
            <div className="relative">
              <input
                type={showNewPw ? 'text' : 'password'}
                name="new-password"
                autoComplete="new-password"
                required
                minLength={8}
                placeholder="New Password (8+ chars, A-Z, a-z, 0-9)"
                value={pwForm.newPassword}
                onChange={(e) => setPwForm({ ...pwForm, newPassword: e.target.value })}
                className="w-full h-10 ps-3 pe-10 rounded-lg border border-slate-300"
              />
              <button
                type="button"
                onClick={() => setShowNewPw((v) => !v)}
                aria-label={showNewPw ? 'Hide new password' : 'Show new password'}
                className="absolute top-1 end-1 w-8 h-8 flex items-center justify-center text-slate-500 cursor-pointer"
              >
                {showNewPw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
            <div className="relative">
              <input
                type={showConfirmPw ? 'text' : 'password'}
                name="confirm-new-password"
                autoComplete="new-password"
                required
                minLength={8}
                placeholder="Confirm New Password"
                value={pwForm.confirmPassword}
                onChange={(e) => setPwForm({ ...pwForm, confirmPassword: e.target.value })}
                className="w-full h-10 ps-3 pe-10 rounded-lg border border-slate-300"
              />
              <button
                type="button"
                onClick={() => setShowConfirmPw((v) => !v)}
                aria-label={showConfirmPw ? 'Hide confirm new password' : 'Show confirm new password'}
                className="absolute top-1 end-1 w-8 h-8 flex items-center justify-center text-slate-500 cursor-pointer"
              >
                {showConfirmPw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
            <p className="text-[11px] text-slate-500">
              {t(lang, 'passwordStrengthHint')}
            </p>
            <button type="submit" className="w-full h-10 rounded-lg bg-[#0F172A] text-white font-semibold cursor-pointer">
              {t(lang, 'resetPassword')}
            </button>
          </form>
        </div>
      )}

      {tab === 'backup' && isOwner && (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-5 text-xs">
          <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-3">
            <DatabaseBackup className="w-6 h-6 text-[#A8821A]" />
            <h3 className="font-semibold text-base text-[#090B10]">{t(lang, 'exportBackup')}</h3>
            <p className="text-slate-600 leading-relaxed">
              Export your cloud inventory, cost ledgers, sales, customer Udhaar ledgers, purchases, and expenses to JSON.
            </p>
            <button
              type="button"
              onClick={() => void handleDownloadBackup()}
              className="h-10 px-4 rounded-lg bg-[#0F172A] text-[#D4AF37] font-semibold inline-flex items-center gap-2 cursor-pointer"
            >
              <Download className="w-4 h-4" /> {t(lang, 'exportBackup')}
            </button>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-3">
            <Upload className="w-6 h-6 text-slate-700" />
            <h3 className="font-semibold text-base text-[#090B10]">{t(lang, 'restoreBackup')}</h3>
            <p className="text-slate-600 leading-relaxed">
              Import records from a previously exported MUZAMMIL COLLECTION JSON backup into this shop workspace.
            </p>
            <label className="h-10 px-4 rounded-lg border border-slate-300 hover:bg-slate-50 font-semibold inline-flex items-center gap-2 cursor-pointer">
              <Upload className="w-4 h-4" /> Select Backup JSON
              <input
                type="file"
                accept=".json,application/json"
                disabled={migrating}
                className="hidden"
                onChange={(e) => void handleImportJsonToShop(e.target.files?.[0])}
              />
            </label>
          </div>

          <div className="bg-[#090B10] border border-[#D4AF37]/35 rounded-xl p-6 space-y-3 text-white">
            <Database className="w-6 h-6 text-[#D4AF37]" />
            <h3 className="font-semibold text-base text-[#F6E27A]">Migrate Legacy Local SQLite Data</h3>
            <p className="text-slate-300 leading-relaxed">
              Non-destructive idempotent import of existing legacy brands, stock items, customers, sales, and expenses
              into this cloud shop.
            </p>
            <button
              type="button"
              disabled={migrating}
              onClick={() => void handleMigrateLegacySqlite()}
              className="h-10 px-4 rounded-lg bg-[#D4AF37] hover:brightness-105 text-[#090B10] font-bold inline-flex items-center gap-2 cursor-pointer disabled:opacity-60"
            >
              <Database className="w-4 h-4" />
              <span>{migrating ? 'Migrating...' : 'Run Non-Destructive Migration'}</span>
            </button>
          </div>
        </div>
      )}

      <MediaCompressionPreviewModal
        isOpen={compModalOpen}
        progress={compProgress}
        result={compResult}
        errorMessageUr={compErrorUr}
        uploadPercent={compUploadPct}
        isUploading={compUploading}
        onConfirmUpload={(res) => void handleConfirmLogoUpload(res)}
        onCancel={closeCompModal}
      />
    </div>
  );
}
