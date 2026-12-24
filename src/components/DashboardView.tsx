import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  BarChart3,
  Boxes,
  Building2,
  Calendar,
  CalendarCheck,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  CreditCard,
  DollarSign,
  FileText,
  Home,
  KeyRound,
  Layers,
  Menu,
  Package,
  PackagePlus,
  Receipt,
  RefreshCw,
  Share2,
  ShieldCheck,
  ShoppingBag,
  TrendingUp,
  Truck,
  UserCheck,
  Users,
  XCircle,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  buildShopDashboardData,
  computeEmployeeSalesBreakdown,
  fetchShopExpenses,
  fetchShopExchanges,
  fetchShopPayments,
  fetchShopPurchases,
  fetchShopReturns,
  fetchShopSuppliers,
  subscribeShopCustomers,
  subscribeShopProducts,
  subscribeShopSales,
} from '../lib/firebaseStoreOps';
import { isDateInRange, resolveKarachiDateRange } from '../lib/timePkt';
import { getLanguageDirection, isRtlLanguage } from '../lib/worldLanguages';
import {
  approveEmployeeJoinRequest,
  fetchSuperAdminConsolidatedData,
  hasSuperAdminAccess,
  hasSuperAdminPermission,
  isSyntheticAuthEmail,
  rejectEmployeeJoinRequest,
  subscribeShopJoinRequests,
  type SuperAdminConsolidatedData,
} from '../lib/firebaseAuthShop';
import {
  DEFAULT_PLATFORM_SUBSCRIPTION_SETTINGS,
  evaluateShopSubscription,
  resolveShopStartDisplay,
  type ShopSubscriptionEvaluation,
} from '../lib/subscription';
import { SubscriptionStatusBadge } from './SubscriptionBannerAndModal';
import { BismillahDuroodBanner, OFFICIAL_DEVELOPER_CREDIT } from './BismillahDuroodBanner';
import { ShareAppQuickButtons } from './ShareAppModal';
import { formatDateWithDay, getKarachiCurrentYear, getKarachiTodayISO } from '../lib/dateUtils';
import { formatPKR, t } from '../i18n';
import { DateFilterBar, YearSelect } from './DateControls';
import type {
  Customer,
  DatePreset,
  EmployeeJoinRequest,
  ExchangeRecord,
  Expense,
  Language,
  PageId,
  Payment,
  PlatformSubscriptionSettings,
  Product,
  Purchase,
  ReturnRecord,
  Sale,
  ShopDocument,
  Supplier,
  User,
} from '../types';

interface DashboardViewProps {
  lang: Language;
  user: User;
  shop?: ShopDocument | null;
  platformShops?: ShopDocument[];
  subEvaluation?: ShopSubscriptionEvaluation;
  subConfig?: PlatformSubscriptionSettings;
  onSelectShop?: (shopId: string) => void;
  onNavigate: (page: PageId) => void;
  onOpenMenu?: () => void;
  onOpenRenewModal?: () => void;
  onNotify?: (msg: string, type?: 'success' | 'error') => void;
}

const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function getLiveKarachiTimeString(): string {
  return new Intl.DateTimeFormat('en-PK', {
    timeZone: 'Asia/Karachi',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: true,
  }).format(new Date());
}

export function DashboardView({
  lang,
  user,
  shop,
  platformShops,
  subEvaluation,
  subConfig = DEFAULT_PLATFORM_SUBSCRIPTION_SETTINGS,
  onSelectShop,
  onNavigate,
  onOpenMenu,
  onOpenRenewModal,
  onNotify,
}: DashboardViewProps) {
  const isStrictSuperAdmin =
    hasSuperAdminAccess(user) && hasSuperAdminPermission(user, 'canViewConsolidatedReports');
  const isOwner = user.role === 'owner' || isStrictSuperAdmin;
  const isUr = lang === 'ur';
  const activeSubEval = useMemo(
    () => subEvaluation || evaluateShopSubscription(shop, Date.now(), subConfig),
    [subEvaluation, shop, subConfig]
  );

  const [scopeMode, setScopeMode] = useState<'shop' | 'consolidated'>('shop');
  const [consolidated, setConsolidated] = useState<SuperAdminConsolidatedData | null>(null);

  const [liveTime, setLiveTime] = useState<string>(() => getLiveKarachiTimeString());
  const [joinRequests, setJoinRequests] = useState<EmployeeJoinRequest[]>([]);
  const [copiedCode, setCopiedCode] = useState(false);
  const [sharedFeedback, setSharedFeedback] = useState(false);
  const [busyRequestUid, setBusyRequestUid] = useState<string | null>(null);

  const [products, setProducts] = useState<Product[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [sales, setSales] = useState<Sale[]>([]);
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [payments, setPayments] = useState<Payment[]>([]);
  const [purchases, setPurchases] = useState<Purchase[]>([]);
  const [returns, setReturns] = useState<ReturnRecord[]>([]);
  const [exchanges, setExchanges] = useState<ExchangeRecord[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);

  const [selectedYear, setSelectedYear] = useState<number>(() => getKarachiCurrentYear());
  const [datePreset, setDatePreset] = useState<DatePreset>('all');
  const [startDate, setStartDate] = useState<string>(() => getKarachiTodayISO());
  const [endDate, setEndDate] = useState<string>(() => getKarachiTodayISO());
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const timer = window.setInterval(() => {
      setLiveTime(getLiveKarachiTimeString());
    }, 1000);
    return () => window.clearInterval(timer);
  }, []);

  const userRef = useRef(user);
  userRef.current = user;

  const loadAuxData = useCallback(async () => {
    if (!isOwner) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const currentUser = userRef.current;
      if (isStrictSuperAdmin && scopeMode === 'consolidated') {
        const all = await fetchSuperAdminConsolidatedData(currentUser);
        setConsolidated(all);
      } else if (user.shopId && user.shopId !== 'PLATFORM_ADMIN') {
        const [exp, pay, pur, ret, exc, sup] = await Promise.all([
          fetchShopExpenses(user.shopId),
          fetchShopPayments(user.shopId),
          fetchShopPurchases(user.shopId),
          fetchShopReturns(user.shopId),
          fetchShopExchanges(user.shopId),
          fetchShopSuppliers(user.shopId),
        ]);
        setExpenses(exp);
        setPayments(pay);
        setPurchases(pur);
        setReturns(ret);
        setExchanges(exc);
        setSuppliers(sup);
      }
    } finally {
      setLoading(false);
    }
  }, [isOwner, isStrictSuperAdmin, scopeMode, user.id, user.shopId]);

  useEffect(() => {
    if (!isOwner) return;
    void loadAuxData();
  }, [isOwner, loadAuxData]);

  useEffect(() => {
    if (!isOwner || !user.shopId || user.shopId === 'PLATFORM_ADMIN') {
      return;
    }
    const unsubP = subscribeShopProducts(user.shopId, true, setProducts);
    const unsubC = subscribeShopCustomers(user.shopId, true, setCustomers);
    const unsubS = subscribeShopSales(user.shopId, true, setSales);
    const unsubReqs = subscribeShopJoinRequests(user.shopId, setJoinRequests);
    return () => {
      unsubP();
      unsubC();
      unsubS();
      unsubReqs();
    };
  }, [isOwner, user.shopId]);

  const data = useMemo(() => {
    if (isStrictSuperAdmin && scopeMode === 'consolidated' && consolidated) {
      return buildShopDashboardData({
        products: consolidated.products,
        customers: consolidated.customers,
        sales: consolidated.sales,
        expenses: consolidated.expenses,
        payments: consolidated.payments,
        purchases: consolidated.purchases,
        returns: consolidated.returns,
        exchanges: consolidated.exchanges,
        suppliers: consolidated.suppliers,
        selectedYear,
        datePreset,
        startDate,
        endDate,
        canViewProfit: true,
        shopCount: consolidated.shops.length,
      });
    }
    return buildShopDashboardData({
      products,
      customers,
      sales,
      expenses,
      payments,
      purchases,
      returns,
      exchanges,
      suppliers,
      selectedYear,
      datePreset,
      startDate,
      endDate,
      canViewProfit: isOwner,
      shopCount: isStrictSuperAdmin && platformShops ? Math.max(1, platformShops.length) : 1,
    });
  }, [
    isStrictSuperAdmin,
    scopeMode,
    consolidated,
    products,
    customers,
    sales,
    expenses,
    payments,
    purchases,
    returns,
    exchanges,
    suppliers,
    selectedYear,
    datePreset,
    startDate,
    endDate,
    isOwner,
    platformShops,
  ]);

  const employeeSalesBreakdown = useMemo(() => {
    if (!isOwner) return [];
    const activeSales =
      isStrictSuperAdmin && scopeMode === 'consolidated' && consolidated
        ? consolidated.sales
        : sales;
    const range = resolveKarachiDateRange(
      datePreset,
      startDate,
      endDate,
      datePreset === 'all' ? selectedYear : null
    );
    const periodSales = activeSales.filter((s) => isDateInRange(s.tx_date, range));
    return computeEmployeeSalesBreakdown(periodSales);
  }, [isOwner, isStrictSuperAdmin, scopeMode, consolidated, sales, datePreset, startDate, endDate, selectedYear]);

  const homeQuickNavBar = (
    <nav
      aria-label="Home Screen Primary Navigation"
      className="rounded-2xl bg-[#080A0F] border border-[#D6AF37]/35 p-2 shadow-sm grid grid-cols-3 sm:grid-cols-6 gap-2 text-[11px] font-bold tracking-wide uppercase"
    >
      <button
        type="button"
        onClick={() => onNavigate('home')}
        className="min-h-[44px] px-2.5 py-2 rounded-xl bg-[#10182D] border border-[#D6AF37]/60 text-[#D6AF37] flex items-center justify-center gap-1.5 cursor-pointer"
      >
        <Home className="w-4 h-4 shrink-0" />
        <span className="truncate">1. HOME</span>
      </button>
      <button
        type="button"
        onClick={() => onNavigate('stock')}
        className="min-h-[44px] px-2.5 py-2 rounded-xl bg-white/5 hover:bg-white/10 text-slate-200 flex items-center justify-center gap-1.5 cursor-pointer"
      >
        <Boxes className="w-4 h-4 text-[#D6AF37] shrink-0" />
        <span className="truncate">2. STOCK</span>
      </button>
      <button
        type="button"
        onClick={() => onNavigate('add-stock')}
        className="min-h-[44px] px-2.5 py-2 rounded-xl bg-white/5 hover:bg-white/10 text-slate-200 flex items-center justify-center gap-1.5 cursor-pointer"
      >
        <PackagePlus className="w-4 h-4 text-[#D6AF37] shrink-0" />
        <span className="truncate">3. ADD STOCK</span>
      </button>
      <button
        type="button"
        onClick={() => onNavigate('sales')}
        className="min-h-[44px] px-2.5 py-2 rounded-xl bg-white/5 hover:bg-white/10 text-slate-200 flex items-center justify-center gap-1.5 cursor-pointer"
      >
        <ShoppingBag className="w-4 h-4 text-[#D6AF37] shrink-0" />
        <span className="truncate">4. POS SALES</span>
      </button>
      <button
        type="button"
        onClick={() => onNavigate('subscription')}
        className="min-h-[44px] px-2.5 py-2 rounded-xl bg-[#D6AF37] hover:brightness-105 text-[#080A0F] flex items-center justify-center gap-1.5 font-extrabold cursor-pointer"
      >
        <ShieldCheck className="w-4 h-4 shrink-0" />
        <span className="truncate">{isOwner ? '5. RENEW / SUBSCRIPTION' : '5. SHOP ACCESS (FREE)'}</span>
      </button>
      <button
        type="button"
        onClick={() => (onOpenMenu ? onOpenMenu() : onNavigate('settings'))}
        className="min-h-[44px] px-2.5 py-2 rounded-xl bg-white/5 hover:bg-white/10 text-slate-200 flex items-center justify-center gap-1.5 cursor-pointer"
      >
        <Menu className="w-4 h-4 text-[#D6AF37] shrink-0" />
        <span className="truncate">6. MENU</span>
      </button>
    </nav>
  );

  // Clean non-financial Employee Shift Home
  if (!isOwner) {
    const todayDisplay = formatDateWithDay(getKarachiTodayISO(), lang);
    return (
      <div className="space-y-5">
        <BismillahDuroodBanner variant="home" />
        <div className="rounded-2xl bg-[#10182D] text-white p-6 shadow-sm border border-slate-800">
          <div className="text-[11px] font-bold uppercase tracking-[0.16em] text-[#D6AF37]">
            MUZAMMIL COLLECTION · {OFFICIAL_DEVELOPER_CREDIT}
          </div>
          <h1 className="mt-1 font-display text-2xl font-bold text-white">
            Welcome, {user.name}
          </h1>
          <p className="mt-1 text-xs text-slate-300">
            {shop?.name || user.shopName || 'Assigned Shop'} · Active Shift Portal · Owner:{' '}
            <strong>{shop?.ownerName || user.ownerName || 'Shop Owner'}</strong>
          </p>
          <div className="mt-3 flex flex-wrap items-center gap-2 text-[11px] font-mono">
            {user.employeeCode && (
              <span className="px-2.5 py-1 rounded-lg bg-[#D6AF37] text-[#080A0F] font-extrabold">
                Employee Code: {user.employeeCode}
              </span>
            )}
            <span className="px-2.5 py-1 rounded-lg bg-white/10 text-slate-100">
              Shop ID: {shop?.shopCode || user.shopCode || '—'}
            </span>
            <span className="px-2.5 py-1 rounded-lg bg-white/10 text-slate-200">
              Owner ID: {shop?.ownerId || user.ownerId || '—'}
            </span>
            <span className="px-2.5 py-1 rounded-lg bg-emerald-500/20 border border-emerald-400/40 text-emerald-200 font-sans font-bold">
              100% Free Employee Access
            </span>
          </div>
          <div className="mt-4 flex flex-wrap items-center gap-3 text-xs tabular-nums">
            <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/10 text-slate-100">
              <Calendar className="w-3.5 h-3.5 text-[#D6AF37]" />
              {todayDisplay}
            </span>
            <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/10 text-[#D6AF37] font-semibold">
              <Clock className="w-3.5 h-3.5" />
              {liveTime} PKT
            </span>
            {shop && (
              <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-500/15 border border-emerald-400/35 text-emerald-200 font-semibold">
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-300" />
                {isUr
                  ? `دکان کی سبسکرپشن فعال ہے (ملازمین کے لیے مفت) · ${activeSubEval.remainingDays} دن باقی`
                  : `Shop Subscription Active (Free for Employees) · ${activeSubEval.remainingDays}d left`}
              </span>
            )}
          </div>
          <div className="mt-4 pt-3 border-t border-white/10 flex flex-wrap items-center justify-between gap-2">
            <span className="text-[11px] text-slate-300">Share Muzammil Collection &amp; track your referrals</span>
            <ShareAppQuickButtons user={user} darkSurface compact onNotify={onNotify} />
          </div>
        </div>

        {homeQuickNavBar}

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <button
            type="button"
            onClick={() => onNavigate('sales')}
            className="bg-white border border-slate-200 hover:border-[#10182D] rounded-xl p-5 text-start transition-colors cursor-pointer"
          >
            <div className="w-10 h-10 rounded-lg bg-[#10182D] text-[#D6AF37] flex items-center justify-center">
              <ShoppingBag className="w-5 h-5" />
            </div>
            <div className="mt-3 font-semibold text-sm text-[#10182D]">{t(lang, 'navSales')}</div>
            <div className="mt-0.5 text-xs text-slate-500">Create new customer bill &amp; checkout</div>
          </button>

          <button
            type="button"
            onClick={() => onNavigate('stock')}
            className="bg-white border border-slate-200 hover:border-[#10182D] rounded-xl p-5 text-start transition-colors cursor-pointer"
          >
            <div className="w-10 h-10 rounded-lg bg-[#F4F6F9] text-[#10182D] flex items-center justify-center">
              <Boxes className="w-5 h-5" />
            </div>
            <div className="mt-3 font-semibold text-sm text-[#10182D]">{t(lang, 'navStock')}</div>
            <div className="mt-0.5 text-xs text-slate-500">Browse available garments, sizes &amp; selling prices</div>
          </button>

          <button
            type="button"
            onClick={() => onNavigate('attendance')}
            className="bg-white border border-slate-200 hover:border-[#10182D] rounded-xl p-5 text-start transition-colors cursor-pointer"
          >
            <div className="w-10 h-10 rounded-lg bg-[#F4F6F9] text-[#10182D] flex items-center justify-center">
              <CalendarCheck className="w-5 h-5" />
            </div>
            <div className="mt-3 font-semibold text-sm text-[#10182D]">{t(lang, 'navAttendance')}</div>
            <div className="mt-0.5 text-xs text-slate-500">Daily shift check-in &amp; check-out log</div>
          </button>
        </div>
      </div>
    );
  }

  const k = data.kpis;
  const displayShopName =
    isStrictSuperAdmin && scopeMode === 'consolidated'
      ? 'All Shops (Consolidated)'
      : shop?.name || user.shopName || 'MUZAMMIL COLLECTION';
  const uniqueShopCode = shop?.inviteCode || user.inviteCode || shop?.shopCode || user.shopCode || '';
  const pendingRequests = joinRequests.filter((r) => r.status === 'pending');

  const coreKpiCards = [
    { label: t(lang, 'todaySales'), value: formatPKR(k.todaySales), icon: DollarSign, accent: true },
    { label: t(lang, 'yesterdaySales'), value: formatPKR(k.yesterdaySales), icon: TrendingUp },
    { label: t(lang, 'monthlySales'), value: formatPKR(k.monthlySales), icon: BarChart3 },
    { label: `${t(lang, 'yearlySales')} (${selectedYear})`, value: formatPKR(k.yearlySales), icon: ShoppingBag },
    {
      label: t(lang, 'totalProducts'),
      value: `${k.totalStockQuantity.toLocaleString()} pcs`,
      sub: `${k.totalProducts} Designs / SKUs`,
      icon: Boxes,
    },
    { label: t(lang, 'totalStockValue'), value: formatPKR(k.totalStockPurchaseValue), icon: Layers },
    { label: t(lang, 'totalPurchases'), value: formatPKR(k.totalPurchases), icon: Truck },
    {
      label: t(lang, 'totalProfit'),
      value: formatPKR(k.netProfit),
      sub: `Gross: ${formatPKR(k.grossProfit)}`,
      icon: TrendingUp,
    },
    { label: t(lang, 'totalExpenses'), value: formatPKR(k.totalExpenses), icon: CreditCard },
    { label: t(lang, 'numberOfShops'), value: String(k.shopCount), icon: Building2 },
  ];

  const secondaryMetrics = [
    { label: t(lang, 'totalSales'), value: formatPKR(k.totalSales) },
    { label: t(lang, 'outstandingUdhaar'), value: formatPKR(k.outstandingUdhaar) },
    { label: t(lang, 'totalCustomers'), value: String(k.totalCustomers) },
    { label: t(lang, 'totalCustomerPayments'), value: formatPKR(k.totalCustomerPayments) },
    { label: t(lang, 'totalSuppliers'), value: String(k.totalSuppliers) },
  ];

  const monthlyChartData = MONTH_NAMES.map((m, idx) => {
    const found = data.charts.monthlySalesChart.find((x) => Number(x.month) === idx + 1);
    return {
      month: m,
      sales: found ? Number(found.sales) : 0,
      profit: found ? Number(found.profit) : 0,
    };
  });

  const profitVsExpenseData = [
    {
      name: String(selectedYear),
      Sales: k.totalSales,
      GrossProfit: k.grossProfit,
      Expenses: k.totalExpenses,
      NetProfit: k.netProfit,
    },
  ];

  const shareText = `MUZAMMIL COLLECTION — Shop Connection Code\nShop Name: ${displayShopName}\nUnique Shop Code: ${uniqueShopCode}\nOpen Employee Login in MUZAMMIL COLLECTION and enter this code to request access.`;
  const whatsappShareUrl = `https://wa.me/?text=${encodeURIComponent(shareText)}`;

  const handleCopyShopCode = async () => {
    if (!uniqueShopCode) return;
    await navigator.clipboard?.writeText(uniqueShopCode).catch(() => {});
    setCopiedCode(true);
    setTimeout(() => setCopiedCode(false), 2000);
    onNotify?.(`Shop Connection Code copied: ${uniqueShopCode}`);
  };

  const handleShareShopCode = async () => {
    if (!uniqueShopCode) return;
    try {
      if (typeof navigator !== 'undefined' && navigator.share) {
        await navigator.share({
          title: `${displayShopName} — Shop Connection Code`,
          text: shareText,
        });
        onNotify?.('Shop Connection Code shared cleanly.');
        return;
      }
    } catch {
      // User dismissed or share unavailable
    }
    await navigator.clipboard?.writeText(shareText).catch(() => {});
    setSharedFeedback(true);
    setTimeout(() => setSharedFeedback(false), 2500);
    onNotify?.('Share message with Shop Code copied — send via WhatsApp or SMS.');
  };

  const handleApprovePending = async (req: EmployeeJoinRequest) => {
    const targetShop: ShopDocument =
      shop ||
      ({
        shopId: user.shopId,
        shopCode: uniqueShopCode,
        name: displayShopName,
        ownerUid: user.id,
        ownerName: user.name,
        ownerEmail: user.email,
        inviteCode: uniqueShopCode,
        status: 'active',
        currency: 'PKR',
        timezone: 'Asia/Karachi',
        phone: '',
        address: '',
        logoUrl: '/logo-192.webp',
        invoiceHeader: displayShopName,
        invoiceFooter: 'MUZAMMIL COLLECTION',
        defaultInvoiceLayout: 'a4',
        defaultLanguage: 'en',
        allowEmployeeBillDiscount: true,
        maxGlobalDiscountPct: 50,
        createdAtUtc: user.created_at || '',
        updatedAtUtc: '',
      } as ShopDocument);

    setBusyRequestUid(req.uid);
    try {
      const assignedEmpCode = await approveEmployeeJoinRequest(targetShop, user, req);
      onNotify?.(`${req.name} approved with Employee Code ${assignedEmpCode} and connected to ${displayShopName}.`);
    } catch (err) {
      onNotify?.(err instanceof Error ? err.message : 'Failed to approve employee', 'error');
    } finally {
      setBusyRequestUid(null);
    }
  };

  const handleRejectPending = async (req: EmployeeJoinRequest) => {
    setBusyRequestUid(req.uid);
    try {
      await rejectEmployeeJoinRequest(user.shopId, user, req);
      onNotify?.(`Joining request from ${req.name} was rejected.`);
    } catch (err) {
      onNotify?.(err instanceof Error ? err.message : 'Failed to reject request', 'error');
    } finally {
      setBusyRequestUid(null);
    }
  };

  return (
    <div className="space-y-6">
      <BismillahDuroodBanner variant="home" />

      {/* Executive Header: MUZAMMIL COLLECTION + Live PKT Date & Time + Year + Refresh + POS */}
      <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-xs">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <div className="text-[11px] font-bold uppercase tracking-[0.16em] text-[#A8821A]">
              MUZAMMIL COLLECTION · {OFFICIAL_DEVELOPER_CREDIT}
            </div>
            <h1 className="mt-1 font-display text-2xl sm:text-3xl font-bold text-[#10182D]">
              {displayShopName}
            </h1>
            <div className="mt-2 flex flex-wrap items-center gap-3 text-xs text-slate-600 tabular-nums">
              <span className="inline-flex items-center gap-1.5 font-medium text-[#10182D]">
                <Calendar className="w-3.5 h-3.5 text-[#A8821A]" />
                {formatDateWithDay(data.karachiToday, lang)}
              </span>
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md bg-[#F4F6F9] border border-slate-200 font-mono font-semibold text-[#10182D]">
                <Clock className="w-3.5 h-3.5 text-[#A8821A]" />
                {liveTime} PKT
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {isStrictSuperAdmin && platformShops && platformShops.length > 0 && (
              <div className="flex items-center gap-1.5 bg-[#F4F6F9] p-1 rounded-lg border border-slate-200 text-xs">
                <button
                  type="button"
                  onClick={() => setScopeMode('consolidated')}
                  className={`px-2.5 py-1.5 rounded-md font-semibold cursor-pointer ${
                    scopeMode === 'consolidated'
                      ? 'bg-[#10182D] text-[#D6AF37]'
                      : 'text-slate-600 hover:text-[#10182D]'
                  }`}
                >
                  All Shops ({platformShops.length})
                </button>
                <button
                  type="button"
                  onClick={() => setScopeMode('shop')}
                  className={`px-2.5 py-1.5 rounded-md font-semibold cursor-pointer ${
                    scopeMode === 'shop'
                      ? 'bg-[#10182D] text-[#D6AF37]'
                      : 'text-slate-600 hover:text-[#10182D]'
                  }`}
                >
                  Single Shop
                </button>
                {scopeMode === 'shop' && onSelectShop && (
                  <select
                    value={user.shopId}
                    onChange={(e) => onSelectShop(e.target.value)}
                    className="h-8 px-2 rounded-md border border-slate-300 bg-white text-xs font-medium text-[#10182D]"
                  >
                    {platformShops.map((sh) => (
                      <option key={sh.shopId} value={sh.shopId}>
                        {sh.name}
                      </option>
                    ))}
                  </select>
                )}
              </div>
            )}

            <div className="flex items-center gap-1.5">
              <span className="text-xs font-medium text-slate-500">{t(lang, 'year')}:</span>
              <YearSelect
                value={selectedYear}
                onChange={setSelectedYear}
                ariaLabel="Dashboard Year (2026-3000)"
                className="h-10"
              />
            </div>

            <button
              type="button"
              onClick={() => void loadAuxData()}
              className="h-10 px-3.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-[#10182D] flex items-center gap-1.5 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>{lang === 'ur' ? 'تازہ کریں' : 'Refresh'}</span>
            </button>

            <button
              type="button"
              onClick={() => onNavigate('sales-history')}
              className="h-10 px-3.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-[#10182D] flex items-center gap-1.5 cursor-pointer"
            >
              <Receipt className="w-3.5 h-3.5 text-[#A8821A]" />
              <span>Sales History</span>
            </button>

            <button
              type="button"
              onClick={() => onNavigate('reports')}
              className="h-10 px-3.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-[#10182D] flex items-center gap-1.5 cursor-pointer"
            >
              <FileText className="w-3.5 h-3.5 text-[#A8821A]" />
              <span>{t(lang, 'navReports')}</span>
            </button>

            <button
              type="button"
              onClick={() => (onOpenRenewModal ? onOpenRenewModal() : onNavigate('subscription'))}
              className="min-h-[40px] h-10 px-3.5 rounded-lg bg-[#D6AF37] hover:brightness-105 text-[#080A0F] text-xs font-bold flex items-center gap-1.5 cursor-pointer"
            >
              <CreditCard className="w-3.5 h-3.5" />
              <span>{t(lang, 'subRenewBtn')}</span>
            </button>

            <ShareAppQuickButtons user={user} compact onNotify={onNotify} />

            <button
              type="button"
              onClick={() => onNavigate('sales')}
              className="h-10 px-4 rounded-lg bg-[#10182D] hover:bg-[#182342] text-[#D6AF37] text-xs font-bold flex items-center gap-1.5 cursor-pointer"
            >
              <span>{t(lang, 'navSales')}</span>
              <ArrowUpRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>

      {homeQuickNavBar}

      {/* Home Screen Subscription & EasyPaisa Renew Information Card */}
      {scopeMode !== 'consolidated' && shop && (
        <div
          dir={getLanguageDirection(lang)}
          className="rounded-2xl bg-white border border-[#D4AF37]/45 p-4 sm:p-5 shadow-xs space-y-4"
        >
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-extrabold uppercase tracking-wider text-[#10182D]">
                  {t(lang, 'subStatusLabel')}
                </span>
                <SubscriptionStatusBadge status={activeSubEval.effectiveStatus} lang={lang} showBoth />
              </div>
              <p className="text-xs text-slate-600">
                {isUr ? activeSubEval.statusMeta.descriptionUr : activeSubEval.statusMeta.descriptionEn}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2.5 shrink-0">
              <button
                type="button"
                onClick={() => onNavigate('subscription')}
                className="min-h-[44px] px-4 py-2 rounded-xl border border-slate-300 bg-[#F4F6F9] hover:bg-slate-200/70 text-[#10182D] text-xs font-bold flex items-center gap-1.5 cursor-pointer"
              >
                <FileText className="w-4 h-4 text-[#A8821A]" />
                <span>{isUr ? 'سبسکرپشن اور ایزی پیسہ تفصیلات' : 'EasyPaisa & Billing Details'}</span>
              </button>
              <button
                type="button"
                onClick={() => (onOpenRenewModal ? onOpenRenewModal() : onNavigate('subscription'))}
                className="min-h-[44px] px-5 py-2 rounded-xl bg-[#080A0F] hover:bg-[#10182D] border border-[#D4AF37]/60 text-[#D6AF37] text-xs font-extrabold flex items-center gap-2 cursor-pointer"
              >
                <CreditCard className="w-4 h-4" />
                <span>{t(lang, 'subRenewNow')}</span>
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 lg:grid-cols-5 gap-3 pt-3 border-t border-slate-100 text-xs">
            <div className="rounded-xl bg-[#F4F6F9] border border-slate-200/80 p-3">
              <div className="text-[11px] font-medium text-slate-500">{t(lang, 'subStatusLabel')}</div>
              <div className="mt-1 font-bold text-[#10182D]">
                {isUr ? activeSubEval.statusMeta.labelUr : activeSubEval.statusMeta.labelEn}
              </div>
              <div className="text-[11px] text-slate-500 mt-0.5" dir={isRtlLanguage(lang) ? 'ltr' : 'rtl'}>
                {isUr ? activeSubEval.statusMeta.labelEn : activeSubEval.statusMeta.labelUr}
              </div>
            </div>

            <div className="rounded-xl bg-[#F4F6F9] border border-slate-200/80 p-3">
              <div className="text-[11px] font-medium text-slate-500">{t(lang, 'subStartDate')} (PKT)</div>
              <div className="mt-1 font-bold text-[#10182D] tabular-nums">{resolveShopStartDisplay(shop)}</div>
            </div>

            <div className="rounded-xl bg-[#F4F6F9] border border-slate-200/80 p-3">
              <div className="text-[11px] font-medium text-slate-500">{t(lang, 'subExpiryDate')} (PKT)</div>
              <div className="mt-1 font-bold text-[#10182D] tabular-nums">{activeSubEval.expiresAtPkt}</div>
            </div>

            <div className="rounded-xl bg-[#F4F6F9] border border-slate-200/80 p-3">
              <div className="text-[11px] font-medium text-slate-500">{t(lang, 'subRemainingDays')}</div>
              <div className="mt-1 text-base font-extrabold text-[#A8821A] tabular-nums">
                {activeSubEval.isExpired
                  ? t(lang, 'expired')
                  : isUr
                  ? `${activeSubEval.remainingDays} دن (${activeSubEval.remainingHours} گھنٹے)`
                  : `${activeSubEval.remainingDays} Days (${activeSubEval.remainingHours}h)`}
              </div>
            </div>

            <div className="rounded-xl bg-[#080A0F] border border-[#D4AF37]/40 p-3 text-white col-span-2 lg:col-span-1">
              <div className="text-[11px] font-medium text-slate-300">{t(lang, 'subChargePerMonth')}</div>
              <div className="mt-1 text-sm font-extrabold text-[#D6AF37] tabular-nums">
                Rs. {subConfig.subscriptionPricePkr} / {subConfig.subscriptionDurationDays}{' '}
                {isUr ? 'دن' : 'Days'}
              </div>
              <div className="text-[10px] text-emerald-300 mt-0.5">
                {isUr ? 'ایزی پیسہ کے ذریعے ادائیگی' : 'Pay via EasyPaisa'}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Owner Shop Identity & Unique Connection Code Card */}
      {scopeMode !== 'consolidated' && (
        <div className="rounded-2xl bg-[#10182D] border border-slate-800 p-5 text-white shadow-sm">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 flex-1">
              <div className="p-3.5 rounded-xl bg-white/[0.05] border border-white/10">
                <div className="text-[11px] font-bold uppercase tracking-[0.15em] text-[#D6AF37]">
                  MY SHOP NAME
                </div>
                <div className="mt-1 font-display text-lg font-bold text-white truncate">
                  {displayShopName}
                </div>
                <div className="mt-0.5 text-[11px] text-slate-300 font-mono">
                  Shop ID: {shop?.shopCode || user.shopCode || '—'} · Owner ID: {shop?.ownerId || user.ownerId || '—'}
                </div>
              </div>

              <div className="p-3.5 rounded-xl bg-[#080A0F]/60 border border-[#D6AF37]/25">
                <div className="text-[11px] font-bold uppercase tracking-[0.15em] text-[#D6AF37] flex items-center gap-1.5">
                  <KeyRound className="w-3.5 h-3.5" />
                  MY UNIQUE SHOP CODE
                </div>
                <div className="mt-1 font-mono text-xl font-extrabold tracking-widest text-[#F6E27A] tabular-nums select-all">
                  {uniqueShopCode || 'GENERATING...'}
                </div>
                <div className="mt-0.5 text-[11px] text-slate-300">
                  Share only with your authorized shop employees
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => void handleCopyShopCode()}
                className="h-10 px-3.5 rounded-lg bg-white/10 hover:bg-white/15 border border-white/15 text-xs font-bold tracking-wide text-white flex items-center gap-1.5 cursor-pointer"
              >
                {copiedCode ? <Check className="w-4 h-4 text-emerald-400" /> : <Copy className="w-4 h-4 text-[#D6AF37]" />}
                <span>{copiedCode ? 'COPIED!' : 'COPY CODE'}</span>
              </button>

              <button
                type="button"
                onClick={() => void handleShareShopCode()}
                className="h-10 px-3.5 rounded-lg bg-[#D6AF37] hover:brightness-105 text-[#080A0F] text-xs font-bold tracking-wide flex items-center gap-1.5 cursor-pointer"
              >
                <Share2 className="w-4 h-4" />
                <span>{sharedFeedback ? 'MESSAGE COPIED!' : 'SHARE CODE'}</span>
              </button>

              <a
                href={whatsappShareUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="h-10 px-3.5 rounded-lg border border-emerald-500/35 bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 text-xs font-semibold flex items-center gap-1.5"
              >
                <span>WhatsApp</span>
              </a>
            </div>
          </div>
        </div>
      )}

      {/* Live Pending Employee Joining Requests */}
      {pendingRequests.length > 0 && scopeMode !== 'consolidated' && (
        <div className="rounded-2xl bg-amber-50 border border-amber-200 p-4 sm:p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <UserCheck className="w-5 h-5 text-amber-700" />
              <h3 className="text-sm font-bold text-[#10182D]">
                Pending Employee Joining Requests ({pendingRequests.length})
              </h3>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('employees')}
              className="text-xs font-semibold text-amber-900 hover:underline cursor-pointer"
            >
              Manage All Employees →
            </button>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {pendingRequests.map((req) => (
              <div
                key={req.uid}
                className="bg-white rounded-xl border border-amber-200 p-3.5 flex flex-wrap items-center justify-between gap-3 text-xs"
              >
                <div className="min-w-0 space-y-0.5">
                  <div className="font-bold text-sm text-[#10182D] flex flex-wrap items-center gap-2">
                    <span className="truncate">{req.name}</span>
                    {req.employeeCode && (
                      <span className="px-2 py-0.5 rounded bg-[#10182D] text-[#D6AF37] font-mono text-[10px]">
                        {req.employeeCode}
                      </span>
                    )}
                  </div>
                  <div className="text-slate-600 truncate">
                    Mobile: <strong className="font-mono">{req.phone || '—'}</strong> ·{' '}
                    {req.contactEmail || (!isSyntheticAuthEmail(req.email) ? req.email : 'No email')}
                  </div>
                  <div className="text-[11px] text-amber-800 font-mono">
                    Code: {req.connectionCode} · Owner ID: {req.ownerId || shop?.ownerId || '—'}
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    disabled={busyRequestUid === req.uid}
                    onClick={() => void handleApprovePending(req)}
                    className="h-9 px-3 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-semibold flex items-center gap-1 cursor-pointer disabled:opacity-50"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>Approve</span>
                  </button>
                  <button
                    type="button"
                    disabled={busyRequestUid === req.uid}
                    onClick={() => void handleRejectPending(req)}
                    className="h-9 px-3 rounded-lg border border-red-200 text-red-700 hover:bg-red-50 font-semibold flex items-center gap-1 cursor-pointer disabled:opacity-50"
                  >
                    <XCircle className="w-3.5 h-3.5" />
                    <span>Reject</span>
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      <DateFilterBar
        lang={lang}
        preset={datePreset}
        onPresetChange={setDatePreset}
        startDate={startDate}
        endDate={endDate}
        onStartDateChange={setStartDate}
        onEndDateChange={setEndDate}
        showYearSelect={false}
      />

      {datePreset !== 'all' && data.filteredPeriod && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 bg-[#10182D] text-white rounded-xl p-4 border border-slate-800 tabular-nums text-xs">
          <div>
            <div className="text-slate-300">{t(lang, 'totalSales')} ({t(lang, 'filter')})</div>
            <div className="mt-1 text-base font-bold text-[#D6AF37]">{formatPKR(data.filteredPeriod.sales)}</div>
          </div>
          <div>
            <div className="text-slate-300">{t(lang, 'grossProfit')}</div>
            <div className="mt-1 text-base font-bold text-emerald-400">{formatPKR(data.filteredPeriod.profit)}</div>
          </div>
          <div>
            <div className="text-slate-300">{t(lang, 'totalExpenses')}</div>
            <div className="mt-1 text-base font-bold text-rose-400">{formatPKR(data.filteredPeriod.expenses)}</div>
          </div>
          <div>
            <div className="text-slate-300">{t(lang, 'navInvoices')}</div>
            <div className="mt-1 text-base font-bold text-white">{data.filteredPeriod.invoices}</div>
          </div>
        </div>
      )}

      {/* All 10 Primary Financial & Inventory KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-4">
        {coreKpiCards.map((card, i) => {
          const Icon = card.icon;
          return (
            <div
              key={i}
              className={`rounded-xl p-4 sm:p-5 border shadow-xs transition-shadow hover:shadow-sm ${
                card.accent
                  ? 'bg-[#10182D] border-[#10182D] text-white'
                  : 'bg-white border-slate-200 text-[#10182D]'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className={`text-xs font-medium ${card.accent ? 'text-slate-300' : 'text-slate-500'}`}>
                  {card.label}
                </span>
                <div
                  className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
                    card.accent ? 'bg-white/10 text-[#D6AF37]' : 'bg-[#F4F6F9] text-[#10182D]'
                  }`}
                >
                  <Icon className="w-4 h-4" />
                </div>
              </div>
              <div
                className={`mt-2.5 text-lg sm:text-xl font-bold tabular-nums tracking-tight ${
                  card.accent ? 'text-[#D6AF37]' : 'text-[#10182D]'
                }`}
              >
                {card.value}
              </div>
              {card.sub && (
                <div className={`mt-0.5 text-[11px] tabular-nums ${card.accent ? 'text-slate-300' : 'text-slate-500'}`}>
                  {card.sub}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Secondary Shop Metrics Strip */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-xs">
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-y-5 gap-x-4">
          {secondaryMetrics.map((item, idx) => (
            <div key={idx} className="border-s border-slate-100 ps-3 first:border-s-0 first:ps-0">
              <div className="text-xs text-slate-500">{item.label}</div>
              <div className="mt-1 text-base font-semibold text-[#10182D] tabular-nums">{item.value}</div>
            </div>
          ))}
        </div>
      </div>

      {/* Employee-Wise Sales Breakdown (Total, Cash, Online, Credit / Udhaar) */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-xs space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Users className="w-4 h-4 text-[#A8821A]" />
            <div>
              <h3 className="text-sm font-semibold text-[#10182D]">
                Employee-Wise Sales Breakdown
              </h3>
              <p className="text-[11px] text-slate-500">
                Seller-wise Cash, Online, and Credit (Udhaar) totals for{' '}
                {datePreset === 'all' ? `Year ${selectedYear}` : 'selected date range'}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-3 text-xs">
            <button
              type="button"
              onClick={() => onNavigate('sales-history')}
              className="font-semibold text-[#10182D] hover:underline cursor-pointer"
            >
              Sales History →
            </button>
            <button
              type="button"
              onClick={() => onNavigate('reports')}
              className="font-semibold text-[#A8821A] hover:underline cursor-pointer"
            >
              Full Reports →
            </button>
          </div>
        </div>

        {employeeSalesBreakdown.length === 0 ? (
          <div className="py-6 text-center text-xs text-slate-400">
            No seller sales recorded in this period yet.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-start border border-slate-200 rounded-lg overflow-hidden">
              <thead className="bg-[#F4F6F9] text-slate-600">
                <tr>
                  <th className="py-2.5 px-3 text-start font-semibold">Seller / Employee</th>
                  <th className="py-2.5 px-3 text-end font-semibold tabular-nums">Bills</th>
                  <th className="py-2.5 px-3 text-end font-semibold tabular-nums">Cash Sales</th>
                  <th className="py-2.5 px-3 text-end font-semibold tabular-nums">Online Sales</th>
                  <th className="py-2.5 px-3 text-end font-semibold tabular-nums">Credit / Udhaar</th>
                  <th className="py-2.5 px-3 text-end font-semibold tabular-nums">Total Sales</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 tabular-nums">
                {employeeSalesBreakdown.map((row) => (
                  <tr key={row.employee_name} className="hover:bg-slate-50/70">
                    <td className="py-2.5 px-3 font-semibold text-[#10182D]">{row.employee_name}</td>
                    <td className="py-2.5 px-3 text-end text-slate-600">{row.total_invoices}</td>
                    <td className="py-2.5 px-3 text-end font-medium text-emerald-700">
                      {formatPKR(row.cash_sales)}
                    </td>
                    <td className="py-2.5 px-3 text-end font-medium text-sky-700">
                      {formatPKR(row.online_sales)}
                    </td>
                    <td className="py-2.5 px-3 text-end font-medium text-amber-700">
                      {formatPKR(row.credit_sales)}
                    </td>
                    <td className="py-2.5 px-3 text-end font-bold text-[#10182D]">
                      {formatPKR(row.total_sales)}
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot className="bg-slate-50 border-t border-slate-200 font-bold text-[#10182D] tabular-nums">
                <tr>
                  <td className="py-2.5 px-3">Total ({employeeSalesBreakdown.length})</td>
                  <td className="py-2.5 px-3 text-end">
                    {employeeSalesBreakdown.reduce((s, r) => s + r.total_invoices, 0)}
                  </td>
                  <td className="py-2.5 px-3 text-end text-emerald-700">
                    {formatPKR(employeeSalesBreakdown.reduce((s, r) => s + r.cash_sales, 0))}
                  </td>
                  <td className="py-2.5 px-3 text-end text-sky-700">
                    {formatPKR(employeeSalesBreakdown.reduce((s, r) => s + r.online_sales, 0))}
                  </td>
                  <td className="py-2.5 px-3 text-end text-amber-700">
                    {formatPKR(employeeSalesBreakdown.reduce((s, r) => s + r.credit_sales, 0))}
                  </td>
                  <td className="py-2.5 px-3 text-end">
                    {formatPKR(employeeSalesBreakdown.reduce((s, r) => s + r.total_sales, 0))}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </div>

      {/* Low Stock Alerts & Monthly Sales Chart */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <div className="lg:col-span-1 bg-white border border-slate-200 rounded-xl p-5 flex flex-col shadow-xs">
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-amber-600" />
              <h3 className="text-sm font-semibold text-[#10182D]">
                {t(lang, 'lowStockAlerts')} ({k.lowStockCount})
              </h3>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('add-stock')}
              className="text-xs font-semibold text-[#A8821A] hover:underline cursor-pointer"
            >
              {t(lang, 'navAddStock')}
            </button>
          </div>

          {data.lowStockProducts.length === 0 ? (
            <div className="flex-1 flex flex-col items-center justify-center py-8 text-center text-slate-400">
              <Boxes className="w-7 h-7 mb-2 opacity-60" />
              <p className="text-xs">{t(lang, 'noRecords')}</p>
            </div>
          ) : (
            <div className="divide-y divide-slate-100 max-h-72 overflow-y-auto">
              {data.lowStockProducts.map((p) => (
                <div key={p.id} className="py-2.5 flex items-center justify-between gap-2 text-xs">
                  <div className="min-w-0">
                    <div className="font-medium text-[#10182D] truncate">{p.name}</div>
                    <div className="text-slate-500 tabular-nums">
                      {p.product_code} · {p.color || '-'} · {p.size || '-'}
                    </div>
                  </div>
                  <div className="text-end shrink-0 tabular-nums">
                    <div className="font-semibold text-red-600">
                      {p.quantity} / {p.min_stock_level}
                    </div>
                    <div className="text-[11px] text-slate-500">
                      +{p.required_restock} {t(lang, 'requiredRestock')}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="lg:col-span-2 bg-white border border-slate-200 rounded-xl p-5 shadow-xs">
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-sm font-semibold text-[#10182D]">
              {t(lang, 'monthlySalesChart')} ({selectedYear})
            </h3>
            <span className="text-xs text-slate-500 tabular-nums">PKR</span>
          </div>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={monthlyChartData}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                <XAxis dataKey="month" tick={{ fontSize: 11, fill: '#64748B' }} />
                <YAxis tick={{ fontSize: 11, fill: '#64748B' }} />
                <Tooltip />
                <Legend wrapperStyle={{ fontSize: 11 }} />
                <Bar dataKey="sales" name={t(lang, 'totalSales')} fill="#10182D" radius={[4, 4, 0, 0]} />
                <Bar dataKey="profit" name={t(lang, 'grossProfit')} fill="#D6AF37" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Daily Trend, P&L & Category Stock Charts */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-xs">
          <h3 className="text-sm font-semibold text-[#10182D] mb-4">{t(lang, 'dailySalesChart')}</h3>
          {data.charts.dailySalesChart.length === 0 ? (
            <div className="h-52 flex items-center justify-center text-xs text-slate-400">{t(lang, 'noRecords')}</div>
          ) : (
            <div className="h-52">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={data.charts.dailySalesChart}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                  <XAxis dataKey="label" tick={{ fontSize: 10, fill: '#64748B' }} />
                  <YAxis tick={{ fontSize: 10, fill: '#64748B' }} />
                  <Tooltip />
                  <Line type="monotone" dataKey="sales" stroke="#10182D" strokeWidth={2} dot={{ r: 3 }} />
                </LineChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-xs">
          <h3 className="text-sm font-semibold text-[#10182D] mb-4">{t(lang, 'profitLossChart')}</h3>
          <div className="h-52">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={profitVsExpenseData}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                <XAxis dataKey="name" tick={{ fontSize: 11 }} />
                <YAxis tick={{ fontSize: 10 }} />
                <Tooltip />
                <Legend wrapperStyle={{ fontSize: 11 }} />
                <Bar dataKey="Sales" name={t(lang, 'totalSales')} fill="#10182D" />
                <Bar dataKey="NetProfit" name={t(lang, 'netProfit')} fill="#D6AF37" />
                <Bar dataKey="Expenses" name={t(lang, 'totalExpenses')} fill="#DC2626" />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-xs">
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-sm font-semibold text-[#10182D]">{t(lang, 'stockLevelsChart')}</h3>
            <Package className="w-4 h-4 text-slate-400" />
          </div>
          {data.charts.stockByCategory.length === 0 ? (
            <div className="h-52 flex items-center justify-center text-xs text-slate-400">{t(lang, 'noRecords')}</div>
          ) : (
            <div className="h-52">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={data.charts.stockByCategory}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                  <XAxis dataKey="category" tick={{ fontSize: 10, fill: '#64748B' }} />
                  <YAxis tick={{ fontSize: 10, fill: '#64748B' }} />
                  <Tooltip />
                  <Bar dataKey="quantity" name={t(lang, 'quantity')} fill="#182342" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
