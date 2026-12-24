import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  BadgePercent,
  CheckCircle2,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  KeyRound,
  MessageSquareWarning,
  Phone,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Users,
  X,
  XCircle,
} from 'lucide-react';
import { collection, getDocs, limit, query } from 'firebase/firestore';
import { auth, db } from '../lib/firebase';
import { exportToExcel } from '../lib/exportUtils';
import { isPrimarySuperAdminUser } from '../lib/firebaseAuthShop';
import {
  CANONICAL_ORDER_STATUSES,
  DEFAULT_CONTACT_SETTINGS,
  DEFAULT_MARKETPLACE_SETTINGS,
  fetchAllCommissionsForSuperAdmin,
  fetchAllMarketplaceShopsForAdmin,
  fetchDeliveryOtpAdminLogs,
  fetchMarketplaceOverviewForSuperAdmin,
  fetchPlatformContactSettings,
  fetchPlatformMarketplaceSettings,
  moderateMarketplaceReview,
  normalizeOrderStatus,
  overrideDeliveryOtpAsAdmin,
  savePlatformContactSettings,
  savePlatformMarketplaceSettings,
  superAdminMarkCommissionPaidDirect,
  superAdminSetMarketplaceApproval,
  superAdminVerifyCommissionPayout,
} from '../lib/marketplaceOps';
import { downloadCommissionReportPdf } from '../lib/printerAndPoster';
import type {
  CommissionEntry,
  CommissionPayoutRecord,
  MarketplaceOrder,
  MarketplaceReturnRequest,
  MarketplaceReview,
  MarketplaceShopProfile,
  OrderAmendmentRequest,
  OrderCancellationRequest,
  PlatformContactSettings,
  PlatformMarketplaceSettings,
  ShopReferralRecord,
  User,
} from '../types';

interface SuperAdminMarketplaceCommissionsPanelProps {
  user: User;
  onNotify?: (msg: string, type?: 'success' | 'error') => void;
}

export const SuperAdminMarketplaceCommissionsPanel: React.FC<
  SuperAdminMarketplaceCommissionsPanelProps
> = ({ user, onNotify }) => {
  const isPrimary = isPrimarySuperAdminUser(user);
  const [subTab, setSubTab] = useState<'commissions' | 'operations' | 'approvals' | 'payouts' | 'settings'>(
    'commissions'
  );
  const [commissions, setCommissions] = useState<CommissionEntry[]>([]);
  const [payouts, setPayouts] = useState<CommissionPayoutRecord[]>([]);
  const [shops, setShops] = useState<MarketplaceShopProfile[]>([]);
  const [referrals, setReferrals] = useState<ShopReferralRecord[]>([]);
  const [orders, setOrders] = useState<MarketplaceOrder[]>([]);
  const [amendments, setAmendments] = useState<OrderAmendmentRequest[]>([]);
  const [cancellations, setCancellations] = useState<OrderCancellationRequest[]>([]);
  const [returnsList, setReturnsList] = useState<MarketplaceReturnRequest[]>([]);
  const [reviews, setReviews] = useState<MarketplaceReview[]>([]);
  const [otpChallenges, setOtpChallenges] = useState<Array<Record<string, unknown>>>([]);
  const [otpAuditLogs, setOtpAuditLogs] = useState<Array<Record<string, unknown>>>([]);
  const [aiStats, setAiStats] = useState<{
    dailyLimitPerUser: number;
    summary: { totalToday: number; successToday: number; rateLimitedToday: number; avgLatencyMs: number };
    byEndpoint: Array<{ endpoint: string; count: number; successCount: number }>;
  } | null>(null);
  const [settings, setSettings] = useState<PlatformMarketplaceSettings>(DEFAULT_MARKETPLACE_SETTINGS);
  const [contactSettings, setContactSettings] = useState<PlatformContactSettings>(DEFAULT_CONTACT_SETTINGS);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [shopFilter, setShopFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState('ALL');

  // Primary Super Admin OTP Override Modal
  const [otpOverrideOrder, setOtpOverrideOrder] = useState<MarketplaceOrder | null>(null);
  const [otpOverrideReason, setOtpOverrideReason] = useState('');
  const [otpOverrideMarkDelivered, setOtpOverrideMarkDelivered] = useState(true);

  const loadAll = async () => {
    setLoading(true);
    try {
      const token = await auth.currentUser?.getIdToken().catch(() => '');
      const [commData, shList, platSettings, contactCfg, refSnap, overview, otpLogs, aiResp] = await Promise.all([
        fetchAllCommissionsForSuperAdmin(),
        fetchAllMarketplaceShopsForAdmin(),
        fetchPlatformMarketplaceSettings(),
        fetchPlatformContactSettings(),
        getDocs(query(collection(db, 'shop_referrals'), limit(100))).catch(() => null),
        fetchMarketplaceOverviewForSuperAdmin().catch(() => ({
          orders: [],
          amendments: [],
          cancellations: [],
          returns: [],
          reviews: [],
        })),
        fetchDeliveryOtpAdminLogs().catch(() => ({ challenges: [], auditLogs: [] })),
        token
          ? fetch('/api/ai/usage-stats', { headers: { Authorization: `Bearer ${token}` } })
              .then((r) => (r.ok ? r.json() : null))
              .catch(() => null)
          : Promise.resolve(null),
      ]);
      setCommissions(commData.commissions);
      setPayouts(commData.payouts);
      setShops(shList);
      setSettings(platSettings);
      setContactSettings(contactCfg);
      setOrders(overview.orders);
      setAmendments(overview.amendments);
      setCancellations(overview.cancellations);
      setReturnsList(overview.returns);
      setReviews(overview.reviews);
      setOtpChallenges(otpLogs.challenges);
      setOtpAuditLogs(otpLogs.auditLogs);
      if (aiResp && aiResp.ok) {
        setAiStats({
          dailyLimitPerUser: Number(aiResp.dailyLimitPerUser || 150),
          summary: aiResp.summary,
          byEndpoint: Array.isArray(aiResp.byEndpoint) ? aiResp.byEndpoint : [],
        });
      }
      if (refSnap) {
        setReferrals(refSnap.docs.map((d) => d.data() as ShopReferralRecord).slice(0, 100));
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadAll();
  }, []);

  const stats = useMemo(() => {
    const nowMs = Date.now();
    const weekCutoffMs = nowMs - 7 * 24 * 60 * 60 * 1000;
    const todayPrefix = new Date(nowMs).toISOString().slice(0, 10);
    const monthPrefix = new Date(nowMs).toISOString().slice(0, 7);
    let totalNet = 0;
    let dailyNet = 0;
    let weeklyNet = 0;
    let monthlyNet = 0;
    let paidTotal = 0;
    let unpaidTotal = 0;

    for (const c of commissions) {
      const net = Number(c.netCommissionPayablePkr || 0);
      const refIso = c.deliveredAtUtc || c.createdAtUtc || '';
      const refMs = Date.parse(refIso);
      totalNet += net;
      if (refIso.startsWith(todayPrefix)) dailyNet += net;
      if (Number.isFinite(refMs) && refMs >= weekCutoffMs) weeklyNet += net;
      if (refIso.startsWith(monthPrefix)) monthlyNet += net;
      if (c.status === 'paid') paidTotal += net;
      else if (c.status === 'unpaid' || c.status === 'paid_pending_verify') unpaidTotal += net;
    }
    return { totalNet, dailyNet, weeklyNet, monthlyNet, paidTotal, unpaidTotal };
  }, [commissions]);

  const lifecycleBreakdown = useMemo(() => {
    const counts = new Map<string, number>();
    for (const st of CANONICAL_ORDER_STATUSES) counts.set(st, 0);
    for (const o of orders) {
      const norm = normalizeOrderStatus(o.status);
      counts.set(norm, (counts.get(norm) || 0) + 1);
    }
    return CANONICAL_ORDER_STATUSES.map((st) => ({ status: st, count: counts.get(st) || 0 }));
  }, [orders]);

  const cancellationRiskShops = useMemo(() => {
    const map = new Map<string, { shopId: string; shopName: string; total: number; cancelled: number; returnsCount: number }>();
    for (const o of orders) {
      const prev = map.get(o.shopId) || { shopId: o.shopId, shopName: o.shopName, total: 0, cancelled: 0, returnsCount: 0 };
      prev.total += 1;
      const norm = normalizeOrderStatus(o.status);
      if (norm === 'Cancelled' || norm === 'Cancellation Requested') prev.cancelled += 1;
      if (norm === 'Returned' || norm === 'Return Requested' || norm === 'Refunded') prev.returnsCount += 1;
      map.set(o.shopId, prev);
    }
    return Array.from(map.values())
      .map((r) => ({ ...r, cancelRatePct: r.total > 0 ? Math.round((r.cancelled / r.total) * 100) : 0 }))
      .filter((r) => r.cancelled > 0 || r.returnsCount > 0)
      .sort((a, b) => b.cancelRatePct - a.cancelRatePct);
  }, [orders]);

  const reportedOrHiddenReviews = useMemo(
    () => reviews.filter((r) => r.reported || r.moderationStatus === 'hidden'),
    [reviews]
  );

  const shopBreakdown = useMemo(() => {
    const map = new Map<
      string,
      { shopId: string; shopName: string; ordersCount: number; net: number; paid: number; unpaid: number }
    >();
    for (const c of commissions) {
      const prev = map.get(c.shopId) || {
        shopId: c.shopId,
        shopName: c.shopName,
        ordersCount: 0,
        net: 0,
        paid: 0,
        unpaid: 0,
      };
      const val = Number(c.netCommissionPayablePkr || 0);
      prev.ordersCount += 1;
      prev.net += val;
      if (c.status === 'paid') prev.paid += val;
      else if (c.status === 'unpaid' || c.status === 'paid_pending_verify') prev.unpaid += val;
      map.set(c.shopId, prev);
    }
    return Array.from(map.values()).sort((a, b) => b.unpaid - a.unpaid);
  }, [commissions]);

  const filteredCommissions = useMemo(() => {
    return commissions.filter((c) => {
      if (shopFilter !== 'ALL' && c.shopId !== shopFilter) return false;
      if (statusFilter !== 'ALL' && c.status !== statusFilter) return false;
      return true;
    });
  }, [commissions, shopFilter, statusFilter]);

  return (
    <div className="space-y-5 text-xs">
      <div className="bg-[#10182D] text-white rounded-2xl p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-black text-[#F5D77F] flex items-center gap-2">
            <BadgePercent className="w-5 h-5" /> Multi-Shop Marketplace & Fixed 2% Commission Control
          </h2>
          <p className="text-[11px] text-slate-300">
            Fixed 2% commission applies strictly to discounted clothing subtotal on DELIVERED orders (0% on delivery or cancelled orders)
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              ['commissions', '2% Commission Ledger'],
              ['operations', `Orders, OTP & AI (${orders.length})`],
              ['payouts', `Payout Proofs (${payouts.filter((p) => p.status === 'pending_verification').length})`],
              ['approvals', `Shop Approvals (${shops.length})`],
              ['settings', 'Accounts & Support Desk'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setSubTab(id)}
              className={`px-3 py-1.5 rounded-lg font-bold cursor-pointer ${
                subTab === id ? 'bg-[#D6AF37] text-black' : 'bg-white/10 text-white'
              }`}
            >
              {label}
            </button>
          ))}
          <button
            type="button"
            onClick={() => void loadAll()}
            className="p-2 rounded-lg bg-white/10 hover:bg-white/20 cursor-pointer"
            title="Refresh"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {/* KPI Row */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        <div className="bg-white border border-slate-200 rounded-xl p-3.5">
          <span className="text-slate-500 block">Platform Total (2%)</span>
          <strong className="text-lg text-[#10182D] tabular-nums">Rs {stats.totalNet.toLocaleString()}</strong>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-3.5">
          <span className="text-slate-500 block">Today&apos;s Commission</span>
          <strong className="text-lg text-indigo-700 tabular-nums">Rs {stats.dailyNet.toLocaleString()}</strong>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-3.5">
          <span className="text-slate-500 block">Last 7 Days</span>
          <strong className="text-lg text-sky-700 tabular-nums">Rs {stats.weeklyNet.toLocaleString()}</strong>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-3.5">
          <span className="text-slate-500 block">This Month</span>
          <strong className="text-lg text-[#A8821A] tabular-nums">Rs {stats.monthlyNet.toLocaleString()}</strong>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-3.5">
          <span className="text-slate-500 block">Verified Paid</span>
          <strong className="text-lg text-emerald-700 tabular-nums">Rs {stats.paidTotal.toLocaleString()}</strong>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-3.5">
          <span className="text-slate-500 block">Unpaid Receivable</span>
          <strong className="text-lg text-rose-700 tabular-nums">Rs {stats.unpaidTotal.toLocaleString()}</strong>
        </div>
      </div>

      {/* SUBTAB 1: 2% COMMISSION LEDGER & SHOP BREAKDOWN */}
      {subTab === 'commissions' && (
        <div className="space-y-4">
          <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-black text-sm">Shop-Wise Commission Breakdown</h3>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => downloadCommissionReportPdf(filteredCommissions, 'All Marketplace Shops')}
                  className="px-3 py-1.5 rounded-lg border border-slate-300 font-bold flex items-center gap-1"
                >
                  <Download className="w-3.5 h-3.5" /> Export PDF
                </button>
                <button
                  type="button"
                  onClick={() =>
                    exportToExcel(
                      [
                        {
                          name: '2% Commissions',
                          data: filteredCommissions.map((c) => ({
                            OrderNumber: c.orderNumber,
                            ShopName: c.shopName,
                            ShopCode: c.shopCode,
                            ClothingSubtotalPKR: c.discountedClothingSubtotal,
                            DeliveryExcludedPKR: c.deliveryChargeExcluded,
                            Gross2PctPKR: c.grossCommissionPkr,
                            RefundAdjPKR: c.refundCommissionAdjustmentPkr,
                            NetCommissionPKR: c.netCommissionPayablePkr,
                            Status: c.status,
                            DeliveredAt: c.deliveredAtUtc,
                          })),
                        },
                      ],
                      'muzammil-2pct-commissions'
                    )
                  }
                  className="px-3 py-1.5 rounded-lg border border-slate-300 font-bold"
                >
                  Export Excel
                </button>
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead className="bg-slate-50 border-b border-slate-200 text-[11px] uppercase text-slate-500">
                  <tr>
                    <th className="p-2.5">Shop Name</th>
                    <th className="p-2.5">Delivered Orders</th>
                    <th className="p-2.5">Net 2% Total</th>
                    <th className="p-2.5">Paid</th>
                    <th className="p-2.5">Unpaid Balance</th>
                  </tr>
                </thead>
                <tbody>
                  {shopBreakdown.map((row) => (
                    <tr key={row.shopId} className="border-b border-slate-100">
                      <td className="p-2.5 font-bold">{row.shopName}</td>
                      <td className="p-2.5">{row.ordersCount}</td>
                      <td className="p-2.5">Rs {row.net.toLocaleString()}</td>
                      <td className="p-2.5 text-emerald-700 font-semibold">Rs {row.paid.toLocaleString()}</td>
                      <td className="p-2.5 text-rose-700 font-black">Rs {row.unpaid.toLocaleString()}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Individual Commission Rows */}
          <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-3">
            <div className="flex flex-wrap gap-2">
              <select
                value={shopFilter}
                onChange={(e) => setShopFilter(e.target.value)}
                className="border border-slate-300 rounded-lg px-2.5 py-1.5"
              >
                <option value="ALL">All Shops</option>
                {shops.map((s) => (
                  <option key={s.shopId} value={s.shopId}>
                    {s.name}
                  </option>
                ))}
              </select>
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="border border-slate-300 rounded-lg px-2.5 py-1.5"
              >
                <option value="ALL">All Statuses</option>
                <option value="unpaid">Unpaid</option>
                <option value="paid_pending_verify">Payout Submitted</option>
                <option value="paid">Paid</option>
                <option value="refunded_reversed">Refund Reversed</option>
              </select>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead className="bg-slate-50 border-b border-slate-200 text-[11px] uppercase text-slate-500">
                  <tr>
                    <th className="p-2.5">Order #</th>
                    <th className="p-2.5">Shop</th>
                    <th className="p-2.5">Clothing (Excl. Delivery)</th>
                    <th className="p-2.5">Net 2%</th>
                    <th className="p-2.5">Status</th>
                    <th className="p-2.5">Action</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredCommissions.map((c) => (
                    <tr key={c.id} className="border-b border-slate-100">
                      <td className="p-2.5 font-bold">{c.orderNumber}</td>
                      <td className="p-2.5">{c.shopName}</td>
                      <td className="p-2.5">Rs {c.discountedClothingSubtotal.toLocaleString()}</td>
                      <td className="p-2.5 font-black">Rs {c.netCommissionPayablePkr.toLocaleString()}</td>
                      <td className="p-2.5 uppercase font-bold">{c.status}</td>
                      <td className="p-2.5">
                        {c.status !== 'paid' && c.status !== 'refunded_reversed' && (
                          <button
                            type="button"
                            disabled={busyId === c.id}
                            onClick={async () => {
                              setBusyId(c.id);
                              try {
                                await superAdminMarkCommissionPaidDirect(
                                  user,
                                  c.id,
                                  'Easypaisa',
                                  'Direct Easypaisa Verification'
                                );
                                await loadAll();
                                onNotify?.(`Marked ${c.orderNumber} commission PAID.`, 'success');
                              } finally {
                                setBusyId(null);
                              }
                            }}
                            className="px-2.5 py-1 rounded bg-emerald-600 text-white font-bold"
                          >
                            Mark Paid
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* SUBTAB: 14-STATE ORDERS, OTP CHALLENGES & OVERRIDE, AI TELEMETRY, AMENDMENTS & REVIEW MODERATION */}
      {subTab === 'operations' && (
        <div className="space-y-5">
          {/* 14-Status Order Lifecycle Breakdown */}
          <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-black text-sm text-[#10182D] flex items-center gap-2">
                <Activity className="w-4 h-4 text-[#A8821A]" />
                14-Status Order Lifecycle Breakdown ({orders.length} orders)
              </h3>
              <span className="text-[11px] text-slate-500">
                Amendments: {amendments.length} · Cancellations: {cancellations.length} · Returns: {returnsList.length}
              </span>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2">
              {lifecycleBreakdown.map((item) => (
                <div key={item.status} className="p-2.5 rounded-xl bg-slate-50 border border-slate-200">
                  <div className="text-[10px] font-semibold text-slate-500 truncate">{item.status}</div>
                  <div className="text-base font-black text-[#10182D] tabular-nums">{item.count}</div>
                </div>
              ))}
            </div>
          </div>

          {/* AI Assistant Usage Telemetry */}
          <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-black text-sm text-[#10182D] flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-[#A8821A]" />
                AI Usage Telemetry (Server Gemini Interactions)
              </h3>
              {aiStats && (
                <span className="text-[11px] font-semibold text-slate-500">
                  Daily Quota/User: {aiStats.dailyLimitPerUser}
                </span>
              )}
            </div>
            {aiStats ? (
              <div className="space-y-3">
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 tabular-nums">
                  <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                    <span className="text-slate-500 block text-[11px]">Calls Today</span>
                    <strong className="text-base text-[#10182D]">{aiStats.summary.totalToday}</strong>
                  </div>
                  <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200">
                    <span className="text-emerald-700 block text-[11px]">Successful</span>
                    <strong className="text-base text-emerald-900">{aiStats.summary.successToday}</strong>
                  </div>
                  <div className="p-3 rounded-xl bg-amber-50 border border-amber-200">
                    <span className="text-amber-700 block text-[11px]">Rate Limited</span>
                    <strong className="text-base text-amber-900">{aiStats.summary.rateLimitedToday}</strong>
                  </div>
                  <div className="p-3 rounded-xl bg-sky-50 border border-sky-200">
                    <span className="text-sky-700 block text-[11px]">Avg Latency</span>
                    <strong className="text-base text-sky-900">{aiStats.summary.avgLatencyMs} ms</strong>
                  </div>
                </div>
                {aiStats.byEndpoint.length > 0 && (
                  <div className="flex flex-wrap gap-2">
                    {aiStats.byEndpoint.map((ep) => (
                      <span
                        key={ep.endpoint}
                        className="px-2.5 py-1 rounded-lg bg-slate-100 border border-slate-200 text-[11px] font-mono"
                      >
                        {ep.endpoint}: {ep.count} ({ep.successCount} ok)
                      </span>
                    ))}
                  </div>
                )}
              </div>
            ) : (
              <p className="text-slate-500">No AI usage logged yet today.</p>
            )}
          </div>

          {/* Delivery OTP Challenges, Failed Attempts & Audited Primary Super Admin Override */}
          <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-black text-sm text-[#10182D] flex items-center gap-2">
                <KeyRound className="w-4 h-4 text-[#A8821A]" />
                Delivery OTP Security Logs &amp; Dispatch Exceptions
              </h3>
              <span className="text-[11px] text-slate-500">
                Active/Logged OTPs: {otpChallenges.length} · Audit Events: {otpAuditLogs.length}
              </span>
            </div>

            {/* Active Out-for-Delivery / Shipped Orders eligible for Primary Super Admin audited OTP override */}
            {isPrimary && (
              <div className="space-y-2">
                <div className="text-[11px] font-bold text-slate-700">
                  Orders Out for Delivery / Pending OTP Verification (Primary Super Admin Audited Override):
                </div>
                <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
                  {orders
                    .filter((o) => {
                      const norm = normalizeOrderStatus(o.status);
                      return norm === 'Shipped' || norm === 'Out for Delivery' || (o.failedDeliveryAttempts || []).length > 0;
                    })
                    .slice(0, 10)
                    .map((ord) => (
                      <div key={ord.id} className="p-3 flex flex-wrap items-center justify-between gap-2 bg-white">
                        <div>
                          <div className="font-bold text-[#10182D]">
                            {ord.orderNumber} · {ord.shopName} ({ord.customerName})
                          </div>
                          <div className="text-[11px] text-slate-500">
                            Status: <strong>{normalizeOrderStatus(ord.status)}</strong> · OTP:{' '}
                            <strong>{ord.deliveryOtpStatus || 'not_issued'}</strong>
                            {(ord.failedDeliveryAttempts || []).length > 0 && (
                              <span className="text-rose-700 font-semibold">
                                {' '}· {(ord.failedDeliveryAttempts || []).length} failed delivery attempt(s)
                              </span>
                            )}
                          </div>
                        </div>
                        {ord.deliveryOtpStatus !== 'verified' && ord.deliveryOtpStatus !== 'overridden' && (
                          <button
                            type="button"
                            onClick={() => {
                              setOtpOverrideOrder(ord);
                              setOtpOverrideReason('');
                              setOtpOverrideMarkDelivered(true);
                            }}
                            className="px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white font-bold cursor-pointer"
                          >
                            Audited OTP Override
                          </button>
                        )}
                      </div>
                    ))}
                </div>
              </div>
            )}

            {otpChallenges.length > 0 && (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead className="bg-slate-50 border-b border-slate-200 text-[10px] uppercase text-slate-500">
                    <tr>
                      <th className="p-2">Order ID</th>
                      <th className="p-2">OTP Hint</th>
                      <th className="p-2">Status</th>
                      <th className="p-2">Attempts</th>
                      <th className="p-2">Override Reason</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 tabular-nums">
                    {otpChallenges.slice(0, 15).map((ch, idx) => (
                      <tr key={String(ch.order_id || idx)}>
                        <td className="p-2 font-mono font-semibold">{String(ch.order_id || '')}</td>
                        <td className="p-2 font-mono">••••{String(ch.otp_last2 || '')}</td>
                        <td className="p-2 uppercase font-bold">{String(ch.status || '')}</td>
                        <td className="p-2">
                          {String(ch.attempts || 0)}/{String(ch.max_attempts || 5)}
                        </td>
                        <td className="p-2 text-slate-600">{String(ch.override_reason || '—')}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* High-Cancellation Risk Shops & Order Amendments */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-2.5">
              <h3 className="font-black text-sm text-[#10182D] flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-amber-600" />
                Cancellation &amp; Return Risk Monitor
              </h3>
              {cancellationRiskShops.length === 0 ? (
                <p className="text-slate-500">No high-cancellation or return-risk shops flagged.</p>
              ) : (
                <div className="divide-y divide-slate-100">
                  {cancellationRiskShops.slice(0, 10).map((row) => (
                    <div key={row.shopId} className="py-2 flex items-center justify-between">
                      <div>
                        <div className="font-bold text-[#10182D]">{row.shopName}</div>
                        <div className="text-[11px] text-slate-500">
                          {row.total} orders · {row.cancelled} cancelled · {row.returnsCount} returns
                        </div>
                      </div>
                      <span
                        className={`px-2 py-0.5 rounded font-bold text-[11px] ${
                          row.cancelRatePct >= 25 ? 'bg-rose-100 text-rose-800' : 'bg-amber-100 text-amber-800'
                        }`}
                      >
                        {row.cancelRatePct}% cancel rate
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-2.5">
              <h3 className="font-black text-sm text-[#10182D]">Recent Order Amendments ({amendments.length})</h3>
              {amendments.length === 0 ? (
                <p className="text-slate-500">No order amendments recorded yet.</p>
              ) : (
                <div className="divide-y divide-slate-100 max-h-60 overflow-y-auto">
                  {amendments.slice(0, 15).map((am) => (
                    <div key={am.id} className="py-2 flex items-center justify-between gap-2">
                      <div>
                        <div className="font-bold text-[#10182D]">
                          {am.orderNumber} · {am.shopName}
                        </div>
                        <div className="text-[11px] text-slate-600">
                          {am.reason} (Rs {am.originalSummary.grandTotalPayable.toLocaleString()} → Rs {am.proposedSummary.grandTotalPayable.toLocaleString()})
                        </div>
                      </div>
                      <span className="px-2 py-0.5 rounded bg-slate-100 font-bold uppercase text-[10px]">
                        {am.status}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Reported Buyer Reviews Moderation */}
          <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-black text-sm text-[#10182D] flex items-center gap-2">
                <MessageSquareWarning className="w-4 h-4 text-rose-600" />
                Buyer Review Moderation ({reportedOrHiddenReviews.length} reported/hidden · {reviews.length} total)
              </h3>
            </div>
            {reviews.length === 0 ? (
              <p className="text-slate-500">No buyer reviews submitted yet.</p>
            ) : (
              <div className="divide-y divide-slate-100">
                {(reportedOrHiddenReviews.length > 0 ? reportedOrHiddenReviews : reviews.slice(0, 8)).map((rev) => (
                  <div key={rev.id} className="py-3 flex flex-wrap items-center justify-between gap-3">
                    <div className="space-y-0.5 max-w-2xl">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-bold text-[#10182D]">{rev.customerName}</span>
                        <span className="text-slate-500">on {rev.shopName} ({rev.productName})</span>
                        <span className="px-2 py-0.5 rounded bg-amber-100 text-amber-900 font-bold text-[10px]">
                          {rev.rating}★
                        </span>
                        {rev.reported && (
                          <span className="px-2 py-0.5 rounded bg-rose-100 text-rose-800 font-bold text-[10px]">
                            REPORTED: {rev.reportReason || 'Flagged'}
                          </span>
                        )}
                        {rev.moderationStatus === 'hidden' && (
                          <span className="px-2 py-0.5 rounded bg-slate-200 text-slate-700 font-bold text-[10px] uppercase">
                            Hidden
                          </span>
                        )}
                      </div>
                      <p className="text-slate-700">{rev.comment}</p>
                    </div>
                    <div className="flex gap-2">
                      {rev.moderationStatus !== 'hidden' ? (
                        <button
                          type="button"
                          disabled={busyId === rev.id}
                          onClick={async () => {
                            setBusyId(rev.id);
                            try {
                              await moderateMarketplaceReview(rev, user, 'hide');
                              await loadAll();
                              onNotify?.('Review hidden from public marketplace.', 'success');
                            } finally {
                              setBusyId(null);
                            }
                          }}
                          className="px-3 py-1.5 rounded-lg bg-rose-600 text-white font-bold flex items-center gap-1 cursor-pointer"
                        >
                          <EyeOff className="w-3.5 h-3.5" /> Hide
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={busyId === rev.id}
                          onClick={async () => {
                            setBusyId(rev.id);
                            try {
                              await moderateMarketplaceReview(rev, user, 'restore');
                              await loadAll();
                              onNotify?.('Review restored.', 'success');
                            } finally {
                              setBusyId(null);
                            }
                          }}
                          className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white font-bold flex items-center gap-1 cursor-pointer"
                        >
                          <Eye className="w-3.5 h-3.5" /> Restore
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* SUBTAB 2: COMMISSION PAYOUT VERIFICATION QUEUE */}
      {subTab === 'payouts' && (
        <div className="space-y-3">
          {payouts.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-2xl p-8 text-center text-slate-500">
              No shop owner commission payout submissions yet.
            </div>
          ) : (
            payouts.map((p) => (
              <div key={p.id} className="bg-white border border-slate-200 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="font-black text-sm">
                    {p.shopName} ({p.shopCode}) — Rs {p.amountPkr.toLocaleString()}
                  </div>
                  <p className="text-slate-600">
                    Method: {p.method} • Ref: <strong>{p.transactionRef}</strong> • Commissions:{' '}
                    {p.commissionIds.length} • Status: <strong className="uppercase">{p.status}</strong>
                  </p>
                  {p.proofUrl && (
                    <a
                      href={p.proofUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-blue-700 underline font-bold inline-flex items-center gap-1 mt-1"
                    >
                      View Payment Screenshot <ExternalLink className="w-3 h-3" />
                    </a>
                  )}
                </div>
                {p.status === 'pending_verification' && (
                  <div className="flex gap-2">
                    <button
                      type="button"
                      disabled={busyId === p.id}
                      onClick={async () => {
                        setBusyId(p.id);
                        try {
                          await superAdminVerifyCommissionPayout(user, p, 'verified');
                          await loadAll();
                          onNotify?.(`Verified payout from ${p.shopName}!`, 'success');
                        } finally {
                          setBusyId(null);
                        }
                      }}
                      className="px-3 py-2 rounded-lg bg-emerald-600 text-white font-bold flex items-center gap-1"
                    >
                      <CheckCircle2 className="w-4 h-4" /> Verify & Mark Paid
                    </button>
                    <button
                      type="button"
                      disabled={busyId === p.id}
                      onClick={async () => {
                        setBusyId(p.id);
                        try {
                          await superAdminVerifyCommissionPayout(user, p, 'rejected', 'Proof mismatch');
                          await loadAll();
                        } finally {
                          setBusyId(null);
                        }
                      }}
                      className="px-3 py-2 rounded-lg bg-rose-600 text-white font-bold flex items-center gap-1"
                    >
                      <XCircle className="w-4 h-4" /> Reject
                    </button>
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      )}

      {/* SUBTAB 3: SHOP MARKETPLACE APPROVALS & REFERRALS */}
      {subTab === 'approvals' && (
        <div className="space-y-4">
          <div className="space-y-2.5">
            {shops.map((s) => (
              <div key={s.shopId} className="bg-white border border-slate-200 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2">
                    <strong className="text-sm">{s.name}</strong>
                    <span className="px-2 py-0.5 rounded bg-slate-100 font-mono text-[11px]">{s.shopCode}</span>
                    <span
                      className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                        s.approvalStatus === 'approved'
                          ? 'bg-emerald-100 text-emerald-800'
                          : s.approvalStatus === 'suspended'
                            ? 'bg-rose-100 text-rose-800'
                            : 'bg-amber-100 text-amber-800'
                      }`}
                    >
                      {s.approvalStatus}
                    </span>
                  </div>
                  <p className="text-slate-600 mt-0.5">
                    Owner: {s.ownerName} • Phone: {s.phone} • City: {s.city || 'Not specified'}
                  </p>
                </div>
                <div className="flex gap-2">
                  {s.approvalStatus !== 'approved' && (
                    <button
                      type="button"
                      disabled={busyId === s.shopId}
                      onClick={async () => {
                        setBusyId(s.shopId);
                        try {
                          await superAdminSetMarketplaceApproval(user, s, 'approved');
                          await loadAll();
                          onNotify?.(`${s.name} approved for public marketplace!`, 'success');
                        } finally {
                          setBusyId(null);
                        }
                      }}
                      className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white font-bold flex items-center gap-1"
                    >
                      <ShieldCheck className="w-4 h-4" /> Approve Public Store
                    </button>
                  )}
                  {s.approvalStatus !== 'suspended' && (
                    <button
                      type="button"
                      disabled={busyId === s.shopId}
                      onClick={async () => {
                        setBusyId(s.shopId);
                        try {
                          await superAdminSetMarketplaceApproval(user, s, 'suspended');
                          await loadAll();
                        } finally {
                          setBusyId(null);
                        }
                      }}
                      className="px-3 py-1.5 rounded-lg bg-rose-600 text-white font-bold flex items-center gap-1"
                    >
                      <ShieldAlert className="w-4 h-4" /> Suspend Visibility
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>

          {referrals.length > 0 && (
            <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-2">
              <h3 className="font-black text-sm flex items-center gap-1.5">
                <Users className="w-4 h-4 text-[#A8821A]" /> Shop Referral Records ({referrals.length})
              </h3>
              {referrals.map((r) => (
                <div key={r.id} className="flex justify-between p-2 rounded bg-slate-50 border">
                  <span>
                    Code <strong>{r.referralCode}</strong> → Referred Shop: {r.referredShopName}
                  </span>
                  <span className="font-bold uppercase">{r.status}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* SUBTAB 4: PLATFORM RECEIVING ACCOUNTS (2% RATE LOCKED) + OFFICIAL CONTACT DESK */}
      {subTab === 'settings' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-3">
            <h3 className="font-black text-sm">
              App Owner Receiving Account &amp; 2% Commission Policy
            </h3>
            <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 font-bold text-amber-900">
              Platform Commission Rate: 2.0% (LOCKED) — Applied strictly to discounted clothing total upon Delivered status.
            </div>
            <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 space-y-2">
              <div className="font-bold text-emerald-950">Official Receiving Payment Method: Easypaisa ONLY</div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">Account Name</label>
                  <input
                    type="text"
                    readOnly
                    value="Hassan Ayoub"
                    className="w-full border border-slate-300 bg-white rounded-lg px-3 py-2 font-bold text-slate-900"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">Easypaisa Number</label>
                  <input
                    type="text"
                    readOnly
                    value="03028808901"
                    className="w-full border border-slate-300 bg-white rounded-lg px-3 py-2 font-mono font-bold text-slate-900"
                  />
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={async () => {
                await savePlatformMarketplaceSettings(user, settings);
                onNotify?.('Marketplace receiving accounts saved cleanly.', 'success');
              }}
              className="px-5 py-2.5 rounded-xl bg-[#10182D] text-[#D6AF37] font-extrabold cursor-pointer"
            >
              Save Commission Receiving Settings
            </button>
          </div>

          <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-3">
            <h3 className="font-black text-sm flex items-center gap-2">
              <Phone className="w-4 h-4 text-[#A8821A]" />
              Official Admin &amp; Owner Support Desk (`platform_settings/contact`)
            </h3>
            <p className="text-[11px] text-slate-500">
              All marketplace &quot;Contact Admin / Owner&quot; links route here instead of exposing customer-to-shopkeeper direct numbers or personal admin login emails.
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <label className="space-y-1">
                <span className="font-bold text-slate-700">Support Phone</span>
                <input
                  type="text"
                  disabled={!isPrimary}
                  value={contactSettings.supportPhone}
                  onChange={(e) => setContactSettings((p) => ({ ...p, supportPhone: e.target.value }))}
                  className="w-full border border-slate-300 rounded-lg px-3 py-2 disabled:bg-slate-100"
                />
              </label>
              <label className="space-y-1">
                <span className="font-bold text-slate-700">Support WhatsApp</span>
                <input
                  type="text"
                  disabled={!isPrimary}
                  value={contactSettings.supportWhatsapp}
                  onChange={(e) => setContactSettings((p) => ({ ...p, supportWhatsapp: e.target.value }))}
                  className="w-full border border-slate-300 rounded-lg px-3 py-2 disabled:bg-slate-100"
                />
              </label>
              <label className="space-y-1">
                <span className="font-bold text-slate-700">Public Support Email (Optional)</span>
                <input
                  type="email"
                  disabled={!isPrimary}
                  value={contactSettings.supportEmail || ''}
                  onChange={(e) => setContactSettings((p) => ({ ...p, supportEmail: e.target.value }))}
                  className="w-full border border-slate-300 rounded-lg px-3 py-2 disabled:bg-slate-100"
                />
              </label>
              <label className="space-y-1">
                <span className="font-bold text-slate-700">Support Hours</span>
                <input
                  type="text"
                  disabled={!isPrimary}
                  value={contactSettings.supportHours || ''}
                  onChange={(e) => setContactSettings((p) => ({ ...p, supportHours: e.target.value }))}
                  className="w-full border border-slate-300 rounded-lg px-3 py-2 disabled:bg-slate-100"
                />
              </label>
              <label className="space-y-1 sm:col-span-2">
                <span className="font-bold text-slate-700">Official Support Notice</span>
                <textarea
                  rows={2}
                  disabled={!isPrimary}
                  value={contactSettings.officialNotice || ''}
                  onChange={(e) => setContactSettings((p) => ({ ...p, officialNotice: e.target.value }))}
                  className="w-full border border-slate-300 rounded-lg px-3 py-2 disabled:bg-slate-100"
                />
              </label>
            </div>
            {isPrimary && (
              <button
                type="button"
                onClick={async () => {
                  const saved = await savePlatformContactSettings(user, contactSettings);
                  setContactSettings(saved);
                  onNotify?.('Official Support Desk settings saved.', 'success');
                }}
                className="px-5 py-2.5 rounded-xl bg-[#10182D] text-[#D6AF37] font-extrabold cursor-pointer"
              >
                Save Support Desk Settings
              </button>
            )}
          </div>
        </div>
      )}

      {/* Primary Super Admin Audited Delivery OTP Override Modal */}
      {otpOverrideOrder && isPrimary && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 w-full max-w-md p-5 space-y-3 text-xs">
            <div className="flex items-center justify-between border-b border-slate-100 pb-2">
              <h3 className="font-black text-sm text-[#10182D]">
                Audited Delivery OTP Override — {otpOverrideOrder.orderNumber}
              </h3>
              <button type="button" onClick={() => setOtpOverrideOrder(null)} className="p-1 rounded hover:bg-slate-100 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-slate-600">
              Restricted strictly to Primary Super Admin. This writes a permanent audit trail entry (`DELIVERY_OTP_ADMIN_OVERRIDE`).
            </p>
            <textarea
              rows={3}
              value={otpOverrideReason}
              onChange={(e) => setOtpOverrideReason(e.target.value)}
              placeholder="Enter detailed audit reason (minimum 5 characters)..."
              className="w-full border border-slate-300 rounded-xl p-2.5"
            />
            <label className="flex items-center gap-2 font-semibold text-[#10182D]">
              <input
                type="checkbox"
                checked={otpOverrideMarkDelivered}
                onChange={(e) => setOtpOverrideMarkDelivered(e.target.checked)}
              />
              Also advance order status to Delivered
            </label>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setOtpOverrideOrder(null)}
                className="px-4 py-2 rounded-lg border border-slate-300 font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={busyId === otpOverrideOrder.id || otpOverrideReason.trim().length < 5}
                onClick={async () => {
                  setBusyId(otpOverrideOrder.id);
                  try {
                    await overrideDeliveryOtpAsAdmin(
                      otpOverrideOrder,
                      user,
                      otpOverrideReason,
                      otpOverrideMarkDelivered
                    );
                    onNotify?.(`Delivery OTP overridden cleanly for ${otpOverrideOrder.orderNumber}.`, 'success');
                    setOtpOverrideOrder(null);
                    await loadAll();
                  } catch (err) {
                    onNotify?.(err instanceof Error ? err.message : 'Override failed.', 'error');
                  } finally {
                    setBusyId(null);
                  }
                }}
                className="px-4 py-2 rounded-lg bg-amber-600 text-white font-bold disabled:opacity-50 cursor-pointer"
              >
                Confirm Audited Override
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
