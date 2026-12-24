import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  BadgePercent,
  CheckCircle2,
  Copy,
  Download,
  Edit3,
  KeyRound,
  Lock,
  Package,
  Printer,
  ShieldCheck,
  Sparkles,
  Store,
  X,
} from 'lucide-react';
import { collection, limit, onSnapshot, query, where } from 'firebase/firestore';
import { OperationType, auth, db, handleSnapshotError } from '../lib/firebase';
import { subscribeShopProducts } from '../lib/firebaseStoreOps';
import {
  DEFAULT_RETURN_POLICY,
  acceptAndLockMarketplaceOrder,
  buildCustomerPublicShopUrl,
  buildSellerSignupUrl,
  fetchMarketplaceOffers,
  fetchPlatformMarketplaceSettings,
  fetchShopMarketplaceProfile,
  isOrderDeliveryOrLaterStatus,
  normalizeOrderStatus,
  recordFailedDeliveryAttempt,
  rejectMarketplaceOrder,
  replyToMarketplaceReview,
  requestDeliveryOtp,
  requestOrderAmendment,
  respondCustomClothingRequest,
  reviewOrderCancellation,
  saveMarketplaceOffer,
  saveShopMarketplaceProfile,
  submitCommissionPayout,
  subscribeOrderAmendments,
  subscribeOrderCancellations,
  subscribeShopCommissions,
  subscribeShopMarketplaceOrders,
  syncProductToMarketplace,
  toggleMarketplaceOfferActive,
  updateMarketplaceOrderStatus,
  updateMarketplaceReturnStatus,
  verifyOrderDeliveryOtp,
  verifyOrderPaymentProof,
} from '../lib/marketplaceOps';
import { compressImageFileToDataUrl, uploadMediaWithProgress } from '../lib/mediaUpload';
import {
  downloadCommissionReportPdf,
  downloadMarketplaceOrderPdf,
  downloadReturnReceiptPdf,
  generatePromotionalPosterPng,
  printOrderViaBluetoothEscPos,
} from '../lib/printerAndPoster';
import { renderQrSvg } from '../lib/qrCode';
import { BUSINESS_SHOP_CATEGORIES } from '../lib/universalInventory';
import type {
  CommissionEntry,
  CommissionPayoutRecord,
  CustomClothingRequest,
  MarketplaceOffer,
  MarketplaceOrder,
  MarketplaceOrderStatus,
  MarketplaceReturnRequest,
  MarketplaceReview,
  MarketplaceShopProfile,
  OrderAmendmentRequest,
  OrderCancellationRequest,
  PlatformMarketplaceSettings,
  Product,
  ShopDocument,
  ShopReturnPolicy,
  User,
} from '../types';

interface SellerMarketplaceAndOrdersViewProps {
  user: User;
  shop: ShopDocument | null;
  defaultTab?: 'orders' | 'storefront' | 'custom' | 'returns' | 'commissions';
  onNotify?: (msg: string, type?: 'success' | 'error') => void;
}

const CANONICAL_ORDER_STATUSES: MarketplaceOrderStatus[] = [
  'Pending',
  'Confirmed',
  'Processing',
  'Ready for Dispatch',
  'Shipped',
  'Out for Delivery',
  'Delivered',
  'Completed',
  'Cancellation Requested',
  'Cancelled',
  'Return Requested',
  'Returned',
  'Refund Pending',
  'Refunded',
];

interface CourierDraft {
  courierName: string;
  driverName: string;
  driverPhone: string;
  trackingNumber: string;
  expectedDeliveryDate: string;
}

export const SellerMarketplaceAndOrdersView: React.FC<SellerMarketplaceAndOrdersViewProps> = ({
  user,
  shop,
  defaultTab = 'orders',
  onNotify,
}) => {
  const [tab, setTab] = useState<'orders' | 'storefront' | 'custom' | 'returns' | 'commissions'>(
    defaultTab
  );
  const [orders, setOrders] = useState<MarketplaceOrder[]>([]);
  const [amendments, setAmendments] = useState<OrderAmendmentRequest[]>([]);
  const [cancellations, setCancellations] = useState<OrderCancellationRequest[]>([]);
  const [commissions, setCommissions] = useState<CommissionEntry[]>([]);
  const [payouts, setPayouts] = useState<CommissionPayoutRecord[]>([]);
  const [customRequests, setCustomRequests] = useState<CustomClothingRequest[]>([]);
  const [returnsList, setReturnsList] = useState<MarketplaceReturnRequest[]>([]);
  const [reviews, setReviews] = useState<MarketplaceReview[]>([]);
  const [offers, setOffers] = useState<MarketplaceOffer[]>([]);
  const [shopProducts, setShopProducts] = useState<Product[]>([]);
  const [platformSettings, setPlatformSettings] = useState<PlatformMarketplaceSettings | null>(null);
  const [profile, setProfile] = useState<MarketplaceShopProfile | null>(null);

  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [courierDrafts, setCourierDrafts] = useState<Record<string, CourierDraft>>({});
  const [rejectProofReason, setRejectProofReason] = useState('');

  // Seller order action modals
  const [snapshotOrder, setSnapshotOrder] = useState<MarketplaceOrder | null>(null);
  const [rejectOrderTarget, setRejectOrderTarget] = useState<MarketplaceOrder | null>(null);
  const [rejectOrderReason, setRejectOrderReason] = useState('');
  const [verifyOtpOrder, setVerifyOtpOrder] = useState<MarketplaceOrder | null>(null);
  const [verifyOtpInput, setVerifyOtpInput] = useState('');
  const [failedOrderTarget, setFailedOrderTarget] = useState<MarketplaceOrder | null>(null);
  const [failedReason, setFailedReason] = useState('');
  const [amendOrderTarget, setAmendOrderTarget] = useState<MarketplaceOrder | null>(null);
  const [amendType, setAmendType] = useState<OrderAmendmentRequest['amendmentType']>('delivery_fee');
  const [amendReason, setAmendReason] = useState('');
  const [amendDeliveryFee, setAmendDeliveryFee] = useState('0');
  const [busyOrderAction, setBusyOrderAction] = useState(false);

  // Return inspection verification state keyed by returnId
  const [returnChecks, setReturnChecks] = useState<Record<string, { verified: boolean; notes: string; restock: boolean }>>({});

  // Storefront editor state
  const [sfCity, setSfCity] = useState(shop?.city || '');
  const [sfDescription, setSfDescription] = useState(shop?.description || '');
  const [sfHours, setSfHours] = useState(shop?.openingHours || '10:00 AM - 10:00 PM Daily');
  const [sfShopCategory, setSfShopCategory] = useState('clothing');
  const [sfDeliveryEnabled, setSfDeliveryEnabled] = useState(true);
  const [sfDeliveryCharge, setSfDeliveryCharge] = useState('250');
  const [sfFreeThreshold, setSfFreeThreshold] = useState('5000');
  const [sfPickupEnabled, setSfPickupEnabled] = useState(true);
  const [sfCodEnabled, setSfCodEnabled] = useState(true);
  const [sfPolicy, setSfPolicy] = useState<ShopReturnPolicy>(DEFAULT_RETURN_POLICY);
  const [savingStorefront, setSavingStorefront] = useState(false);

  // Bilingual Seller AI Copywriter
  const [aiCopyPrompt, setAiCopyPrompt] = useState('');
  const [aiCopyLang, setAiCopyLang] = useState<'ur' | 'en'>('ur');
  const [aiCopyOutput, setAiCopyOutput] = useState('');
  const [aiCopyBusy, setAiCopyBusy] = useState(false);

  // Offer creator state
  const [offerTitle, setOfferTitle] = useState('');
  const [offerType, setOfferType] = useState<MarketplaceOffer['offerType']>('b1g1');
  const [offerPct, setOfferPct] = useState('15');
  const [offerFixed, setOfferFixed] = useState('500');
  const [offerCoupon, setOfferCoupon] = useState('');
  const [offerEndDate, setOfferEndDate] = useState('');
  const [offerMinPurchase, setOfferMinPurchase] = useState('0');
  const [posterProductId, setPosterProductId] = useState('');
  const [posterHeadline, setPosterHeadline] = useState('NEW COLLECTION');
  const [posterBusy, setPosterBusy] = useState(false);
  const [copiedUrl, setCopiedUrl] = useState('');

  // Custom quote response
  const [quotingReq, setQuotingReq] = useState<CustomClothingRequest | null>(null);
  const [quoteUnitPrice, setQuoteUnitPrice] = useState('');
  const [quoteDeliveryFee, setQuoteDeliveryFee] = useState('250');
  const [quoteReadyDays, setQuoteReadyDays] = useState('5-7 Business Days');
  const [quoteNotes, setQuoteNotes] = useState('');

  // Commission payout submission
  const [payoutMethod] = useState<CommissionPayoutRecord['method']>('Easypaisa');
  const [payoutTxRef, setPayoutTxRef] = useState('');
  const [payoutProofUrl, setPayoutProofUrl] = useState('');
  const [submittingPayout, setSubmittingPayout] = useState(false);

  // Review reply
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});

  useEffect(() => {
    setTab(defaultTab);
  }, [defaultTab]);

  useEffect(() => {
    const unsubOrders = subscribeShopMarketplaceOrders(user.shopId, setOrders);
    const unsubAmends = subscribeOrderAmendments({ shopId: user.shopId }, setAmendments);
    const unsubCancels = subscribeOrderCancellations({ shopId: user.shopId }, setCancellations);
    const unsubComm = subscribeShopCommissions(user.shopId, setCommissions);
    const unsubProds = subscribeShopProducts(user.shopId, false, setShopProducts);
    const unsubPayouts = onSnapshot(
      query(collection(db, 'commission_payouts'), where('shopId', '==', user.shopId), limit(150)),
      (snap) => {
        setPayouts(
          snap.docs
            .map((d) => d.data() as CommissionPayoutRecord)
            .sort((a, b) => (b.submittedAtUtc || '').localeCompare(a.submittedAtUtc || ''))
        );
      },
      (err) => handleSnapshotError(err, OperationType.LIST, 'commission_payouts')
    );
    const unsubReqs = onSnapshot(
      query(collection(db, 'custom_clothing_requests'), where('shopId', '==', user.shopId), limit(150)),
      (snap) => {
        setCustomRequests(
          snap.docs
            .map((d) => d.data() as CustomClothingRequest)
            .sort((a, b) => (b.createdAtUtc || '').localeCompare(a.createdAtUtc || ''))
        );
      },
      (err) => handleSnapshotError(err, OperationType.LIST, 'custom_clothing_requests')
    );
    const unsubRets = onSnapshot(
      query(collection(db, 'marketplace_returns'), where('shopId', '==', user.shopId), limit(150)),
      (snap) => {
        setReturnsList(
          snap.docs
            .map((d) => d.data() as MarketplaceReturnRequest)
            .sort((a, b) => (b.createdAtUtc || '').localeCompare(a.createdAtUtc || ''))
        );
      },
      (err) => handleSnapshotError(err, OperationType.LIST, 'marketplace_returns')
    );
    const unsubRevs = onSnapshot(
      query(collection(db, 'marketplace_reviews'), where('shopId', '==', user.shopId), limit(200)),
      (snap) => {
        setReviews(snap.docs.map((d) => d.data() as MarketplaceReview));
      },
      (err) => handleSnapshotError(err, OperationType.LIST, 'marketplace_reviews')
    );

    void fetchMarketplaceOffers(user.shopId).then(setOffers);
    void fetchPlatformMarketplaceSettings().then(setPlatformSettings);
    void fetchShopMarketplaceProfile(user.shopId).then((prof) => {
      if (prof) {
        setProfile(prof);
        setSfCity(prof.city || '');
        setSfDescription(prof.description || '');
        setSfHours(prof.openingHours || '10:00 AM - 10:00 PM Daily');
        setSfShopCategory(prof.shopCategory || 'clothing');
        setSfDeliveryEnabled(prof.deliveryConfig?.deliveryEnabled !== false);
        setSfDeliveryCharge(String(prof.deliveryConfig?.deliveryChargePkr ?? 250));
        setSfFreeThreshold(String(prof.deliveryConfig?.freeDeliveryAbovePkr ?? 5000));
        setSfPickupEnabled(prof.deliveryConfig?.pickupEnabled !== false);
        setSfCodEnabled(prof.paymentConfig?.codEnabled !== false);
        if (prof.returnPolicy) setSfPolicy(prof.returnPolicy);
      }
    });

    return () => {
      unsubOrders();
      unsubAmends();
      unsubCancels();
      unsubComm();
      unsubProds();
      unsubPayouts();
      unsubReqs();
      unsubRets();
      unsubRevs();
    };
  }, [user.shopId]);

  const commSummary = useMemo(() => {
    const netTotal = commissions.reduce((s, c) => s + Number(c.netCommissionPayablePkr || 0), 0);
    const paid = commissions
      .filter((c) => c.status === 'paid')
      .reduce((s, c) => s + Number(c.netCommissionPayablePkr || 0), 0);
    const unpaid = commissions
      .filter((c) => c.status === 'unpaid' || c.status === 'paid_pending_verify')
      .reduce((s, c) => s + Number(c.netCommissionPayablePkr || 0), 0);
    const deliveryRevenue = orders
      .filter((o) => isOrderDeliveryOrLaterStatus(o.status))
      .reduce((s, o) => s + Number(o.deliveryChargePkr || 0), 0);
    return { netTotal, paid, unpaid, deliveryRevenue };
  }, [commissions, orders]);

  const filteredOrders = useMemo(
    () =>
      statusFilter === 'ALL'
        ? orders
        : orders.filter((o) => normalizeOrderStatus(o.status) === statusFilter),
    [orders, statusFilter]
  );

  const shopPublicUrl = buildCustomerPublicShopUrl(shop?.shopCode || user.shopCode || user.shopId);
  const referralUrl = buildSellerSignupUrl(shop?.shopCode || user.shopCode || user.shopId);

  const getCourierDraft = (ord: MarketplaceOrder): CourierDraft =>
    courierDrafts[ord.id] || {
      courierName: ord.courierName || '',
      driverName: ord.driverName || '',
      driverPhone: ord.driverPhone || '',
      trackingNumber: ord.trackingNumber || '',
      expectedDeliveryDate: ord.expectedDeliveryDate || '',
    };

  const updateCourierDraft = (ord: MarketplaceOrder, patch: Partial<CourierDraft>) => {
    setCourierDrafts((prev) => ({
      ...prev,
      [ord.id]: { ...getCourierDraft(ord), ...patch },
    }));
  };

  const handleSaveStorefront = async () => {
    if (!shop) return;
    setSavingStorefront(true);
    try {
      const saved = await saveShopMarketplaceProfile(shop, user, {
        city: sfCity.trim(),
        description: sfDescription.trim(),
        openingHours: sfHours.trim(),
        shopCategory: sfShopCategory,
        deliveryConfig: {
          deliveryEnabled: sfDeliveryEnabled,
          deliveryChargePkr: Math.max(0, Number(sfDeliveryCharge) || 0),
          freeDeliveryAbovePkr: Math.max(0, Number(sfFreeThreshold) || 0),
          pickupEnabled: sfPickupEnabled,
          estimatedDeliveryDays: profile?.deliveryConfig?.estimatedDeliveryDays || '2–4 Working Days',
          deliveryCities: profile?.deliveryConfig?.deliveryCities || [],
          pickupAddress: profile?.deliveryConfig?.pickupAddress || shop.address || '',
        },
        paymentConfig: {
          codEnabled: sfCodEnabled,
          easypaisaEnabled: true,
          accountTitle: 'Hassan Ayoub',
          easypaisaNumber: '03028808901',
        },
        returnPolicy: sfPolicy,
      });
      setProfile(saved);
      for (const p of shopProducts.slice(0, 50)) {
        await syncProductToMarketplace(shop, p, saved);
      }
      onNotify?.('Storefront settings & policies saved cleanly!', 'success');
    } catch (err) {
      onNotify?.(err instanceof Error ? err.message : 'Unable to save storefront.', 'error');
    } finally {
      setSavingStorefront(false);
    }
  };

  const handleGenerateAiCopy = async () => {
    if (!aiCopyPrompt.trim()) return;
    setAiCopyBusy(true);
    try {
      const token = auth.currentUser ? await auth.currentUser.getIdToken() : '';
      const resp = await fetch('/api/ai/assistant', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          mode: 'seller_listing',
          language: aiCopyLang,
          prompt: aiCopyPrompt.trim(),
          shopContext: {
            shopName: shop?.name || user.shopName,
            city: sfCity,
          },
        }),
      });
      const json = (await resp.json()) as { ok?: boolean; reply?: string; error?: string };
      if (!resp.ok || !json.ok) {
        throw new Error(json.error || 'AI Assistant could not generate copy.');
      }
      setAiCopyOutput(json.reply || '');
    } catch (err) {
      onNotify?.(err instanceof Error ? err.message : 'Unable to generate listing copy.', 'error');
    } finally {
      setAiCopyBusy(false);
    }
  };

  const handleCreateOffer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!offerTitle.trim()) return;
    const saved = await saveMarketplaceOffer(user.shopId, shop?.name || user.shopName || '', {
      id: `off_${Date.now()}`,
      title: offerTitle.trim(),
      offerType,
      buyQty: offerType === 'b1g1' ? 1 : offerType === 'b2g1' ? 2 : offerType === 'b3g1' ? 3 : undefined,
      getQty: offerType.startsWith('b') ? 1 : undefined,
      discountPct:
        offerType === 'percentage' || offerType === 'seasonal' || offerType === 'coupon'
          ? Math.max(0, Number(offerPct) || 0)
          : undefined,
      discountFixed:
        offerType === 'fixed' || offerType === 'bundle' || offerType === 'min_purchase'
          ? Math.max(0, Number(offerFixed) || 0)
          : undefined,
      minPurchaseAmount: Math.max(0, Number(offerMinPurchase) || 0),
      couponCode: offerType === 'coupon' ? offerCoupon.trim().toUpperCase() : undefined,
      startsAtUtc: new Date().toISOString(),
      endsAtUtc: offerEndDate
        ? new Date(`${offerEndDate}T23:59:59Z`).toISOString()
        : new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString(),
      active: true,
    });
    setOffers((prev) => [saved, ...prev]);
    setOfferTitle('');
    setOfferCoupon('');
    onNotify?.('Marketplace promotion published!', 'success');
  };

  const handleSubmitCommissionPayout = async () => {
    const unpaidEntries = commissions.filter((c) => c.status === 'unpaid');
    if (!shop || unpaidEntries.length === 0 || !payoutTxRef.trim()) return;
    setSubmittingPayout(true);
    try {
      await submitCommissionPayout(user, shop, unpaidEntries, {
        method: payoutMethod,
        transactionRef: payoutTxRef.trim(),
        proofUrl: payoutProofUrl || undefined,
      });
      setPayoutTxRef('');
      setPayoutProofUrl('');
      onNotify?.(
        '2% commission payout submitted! Super Admin will verify and mark commissions Paid.',
        'success'
      );
    } catch (err) {
      onNotify?.(err instanceof Error ? err.message : 'Unable to submit payout.', 'error');
    } finally {
      setSubmittingPayout(false);
    }
  };

  return (
    <div className="space-y-5 text-[#10182D]">
      {/* Header & Tabs */}
      <div className="bg-[#10182D] text-white rounded-2xl p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg sm:text-xl font-black text-[#F5D77F] flex items-center gap-2">
            <Store className="w-5 h-5" /> Seller Online Marketplace &amp; Orders
          </h1>
          <p className="text-xs text-slate-300">
            Accept &amp; lock orders, manage Delivery OTP, BOGO offers, custom quotes, inspected returns &amp; 2% delivered commission
          </p>
        </div>

        <div className="flex flex-wrap gap-1.5 text-xs">
          {(
            [
              ['orders', `Orders (${orders.length})`],
              ['storefront', 'Storefront & Offers'],
              ['custom', `Custom Quotes (${customRequests.length})`],
              ['returns', `Returns (${returnsList.length})`],
              ['commissions', '2% Commission Ledger'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              className={`px-3 py-1.5 rounded-lg font-bold ${
                tab === id ? 'bg-[#D6AF37] text-black' : 'bg-white/10 text-white hover:bg-white/20'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* TAB 1: ORDERS PIPELINE */}
      {tab === 'orders' && (
        <div className="space-y-4">
          <div className="flex flex-wrap gap-1.5 text-xs">
            <button
              type="button"
              onClick={() => setStatusFilter('ALL')}
              className={`px-3 py-1.5 rounded-lg font-bold border ${
                statusFilter === 'ALL' ? 'bg-[#10182D] text-[#D6AF37]' : 'bg-white border-slate-200'
              }`}
            >
              All ({orders.length})
            </button>
            {CANONICAL_ORDER_STATUSES.map((st) => {
              const count = orders.filter((o) => normalizeOrderStatus(o.status) === st).length;
              if (count === 0) return null;
              return (
                <button
                  key={st}
                  type="button"
                  onClick={() => setStatusFilter(st)}
                  className={`px-2.5 py-1.5 rounded-lg font-bold border ${
                    statusFilter === st ? 'bg-[#10182D] text-[#D6AF37]' : 'bg-white border-slate-200'
                  }`}
                >
                  {st} ({count})
                </button>
              );
            })}
          </div>

          {filteredOrders.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-2xl p-10 text-center text-slate-500 text-sm">
              <Package className="w-10 h-10 mx-auto mb-2 opacity-40" /> No marketplace orders in this filter.
            </div>
          ) : (
            <div className="space-y-3">
              {filteredOrders.map((ord) => {
                const normStatus = normalizeOrderStatus(ord.status);
                const draft = getCourierDraft(ord);
                const pendingCancel = cancellations.find(
                  (c) => c.orderId === ord.id && c.status === 'pending'
                );
                const pendingAmend = amendments.find(
                  (a) => a.orderId === ord.id && a.status === 'pending_customer'
                );

                return (
                  <div key={ord.id} className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 space-y-3 shadow-xs">
                    <div className="flex flex-wrap items-start justify-between gap-2 border-b border-slate-100 pb-3">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-black text-base text-[#10182D]">{ord.orderNumber}</span>
                          <span className="px-2 py-0.5 rounded bg-[#10182D] text-[#F5D77F] text-[10px] font-bold">
                            {normStatus}
                          </span>
                          <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 text-[10px] font-bold">
                            {ord.fulfillmentType.toUpperCase()}
                          </span>
                          {ord.orderLocked && (
                            <span className="px-2 py-0.5 rounded bg-emerald-100 text-emerald-800 text-[10px] font-bold flex items-center gap-1">
                              <Lock className="w-3 h-3" /> Locked
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-slate-600 mt-1">
                          Customer: <strong>{ord.customerName}</strong> ({ord.customerPhone}) •{' '}
                          {ord.deliveryAddress
                            ? `${ord.deliveryAddress.streetAddress}, ${ord.deliveryAddress.city}`
                            : 'Pickup'}
                        </p>
                      </div>
                      <div className="text-right text-xs">
                        <div className="text-base font-black text-[#10182D]">
                          Rs {ord.grandTotalPayable.toLocaleString()}
                        </div>
                        <div className="text-slate-500">
                          Clothing: Rs {ord.discountedClothingTotal.toLocaleString()} + Delivery Rs{' '}
                          {ord.deliveryChargePkr.toLocaleString()}
                        </div>
                        <div className="text-[11px] font-bold text-[#A8821A]">
                          Est. 2% Commission on Delivery: Rs {ord.commissionAmountPkr.toLocaleString()}
                        </div>
                      </div>
                    </div>

                    {/* Pending Cancellation Request Alert */}
                    {pendingCancel && (
                      <div className="p-3 rounded-xl bg-rose-50 border border-rose-300 text-xs flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <strong className="text-rose-900">Customer Cancellation Requested:</strong>{' '}
                          <span className="text-rose-800">{pendingCancel.reason}</span>
                        </div>
                        <div className="flex gap-1.5">
                          <button
                            type="button"
                            onClick={() =>
                              void reviewOrderCancellation(pendingCancel, ord, user, 'approved').then(() =>
                                onNotify?.(`Cancellation approved for ${ord.orderNumber}.`, 'success')
                              )
                            }
                            className="px-2.5 py-1 rounded-lg bg-rose-600 text-white font-bold"
                          >
                            Approve Cancellation
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              void reviewOrderCancellation(
                                pendingCancel,
                                ord,
                                user,
                                'rejected',
                                'Already prepared for dispatch'
                              ).then(() =>
                                onNotify?.(`Cancellation declined; order restored.`, 'success')
                              )
                            }
                            className="px-2.5 py-1 rounded-lg bg-white border border-slate-300 font-bold"
                          >
                            Decline &amp; Restore
                          </button>
                        </div>
                      </div>
                    )}

                    {pendingAmend && (
                      <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-[11px] text-amber-900">
                        Pending Customer Approval for Amendment ({pendingAmend.amendmentType}): New Total Rs{' '}
                        {pendingAmend.proposedSummary.grandTotalPayable.toLocaleString()}
                      </div>
                    )}

                    <div className="text-xs space-y-1 bg-slate-50 rounded-xl p-3">
                      {ord.items.map((it, idx) => (
                        <div key={idx} className="flex justify-between">
                          <span>
                            {it.productName} {[it.color, it.size].filter(Boolean).join('/')} ×{it.quantity}
                          </span>
                          <strong>Rs {it.lineFinalTotal.toLocaleString()}</strong>
                        </div>
                      ))}
                    </div>

                    {/* Manual Payment Verification Block */}
                    {ord.paymentMethod !== 'COD' ? (
                      <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <strong>{ord.paymentMethod}</strong> — Status:{' '}
                          <span className="font-bold uppercase">
                            {ord.paymentStatus || ord.paymentVerificationStatus}
                          </span>
                          {ord.paymentTransactionId && ` • Ref: ${ord.paymentTransactionId}`}
                          {ord.paymentProofUrl && (
                            <a
                              href={ord.paymentProofUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="ml-2 text-blue-700 underline font-bold"
                            >
                              View Proof Screenshot
                            </a>
                          )}
                        </div>
                        {ord.paymentVerificationStatus === 'pending_verification' && (
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => verifyOrderPaymentProof(ord, user, 'verified')}
                              className="px-2.5 py-1 rounded-lg bg-emerald-600 text-white font-bold"
                            >
                              Verify Payment
                            </button>
                            <input
                              type="text"
                              placeholder="Rejection reason"
                              value={rejectProofReason}
                              onChange={(e) => setRejectProofReason(e.target.value)}
                              className="bg-white border border-amber-300 rounded px-2 py-1 text-[11px]"
                            />
                            <button
                              type="button"
                              onClick={() =>
                                verifyOrderPaymentProof(
                                  ord,
                                  user,
                                  'rejected',
                                  rejectProofReason || 'Unverified reference'
                                )
                              }
                              className="px-2.5 py-1 rounded-lg bg-rose-600 text-white font-bold"
                            >
                              Reject
                            </button>
                          </div>
                        )}
                      </div>
                    ) : (
                      <div className="p-2.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 font-semibold">
                        Cash on Delivery (COD) Order — Collect Rs {ord.grandTotalPayable.toLocaleString()} upon Delivery OTP verification.
                      </div>
                    )}

                    {/* Accept & Lock / Amendment / Delivery OTP Action Strip */}
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      {normStatus === 'Pending' && !ord.orderLocked && (
                        <>
                          <button
                            type="button"
                            disabled={busyOrderAction}
                            onClick={async () => {
                              setBusyOrderAction(true);
                              try {
                                await acceptAndLockMarketplaceOrder(ord, user);
                                onNotify?.(`Order ${ord.orderNumber} accepted & permanently locked!`, 'success');
                              } catch (err) {
                                onNotify?.(err instanceof Error ? err.message : 'Unable to lock order.', 'error');
                              } finally {
                                setBusyOrderAction(false);
                              }
                            }}
                            className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold flex items-center gap-1"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" /> Accept &amp; Lock Order
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setRejectOrderTarget(ord);
                              setRejectOrderReason('');
                            }}
                            className="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white font-bold"
                          >
                            Reject Order
                          </button>
                        </>
                      )}

                      {ord.confirmationSnapshot && (
                        <button
                          type="button"
                          onClick={() => setSnapshotOrder(ord)}
                          className="px-2.5 py-1.5 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 font-bold flex items-center gap-1"
                        >
                          <ShieldCheck className="w-3.5 h-3.5" /> View Locked Snapshot
                        </button>
                      )}

                      {!isOrderDeliveryOrLaterStatus(normStatus) && normStatus !== 'Cancelled' && (
                        <button
                          type="button"
                          onClick={() => {
                            setAmendOrderTarget(ord);
                            setAmendReason('');
                            setAmendDeliveryFee(String(ord.deliveryChargePkr));
                          }}
                          className="px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold flex items-center gap-1"
                        >
                          <Edit3 className="w-3.5 h-3.5" /> Propose Amendment
                        </button>
                      )}

                      {(normStatus === 'Ready for Dispatch' ||
                        normStatus === 'Shipped' ||
                        normStatus === 'Out for Delivery') && (
                        <>
                          <button
                            type="button"
                            onClick={async () => {
                              try {
                                const res = await requestDeliveryOtp(ord, user);
                                onNotify?.(
                                  `6-Digit Delivery OTP issued to customer (${res.maskedHint}). Valid until ${res.expiresAtUtc.slice(11, 16)} UTC.`,
                                  'success'
                                );
                              } catch (err) {
                                onNotify?.(err instanceof Error ? err.message : 'Unable to issue OTP.', 'error');
                              }
                            }}
                            className="px-2.5 py-1.5 rounded-lg bg-[#FAF3DC] border border-[#D6AF37] text-[#10182D] font-bold flex items-center gap-1"
                          >
                            <KeyRound className="w-3.5 h-3.5 text-[#A8821A]" />
                            {ord.deliveryOtpStatus === 'active' ? 'Re-Issue Delivery OTP' : 'Issue 6-Digit Delivery OTP'}
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setVerifyOtpOrder(ord);
                              setVerifyOtpInput('');
                            }}
                            className="px-2.5 py-1.5 rounded-lg bg-[#10182D] text-[#D6AF37] font-extrabold flex items-center gap-1"
                          >
                            <KeyRound className="w-3.5 h-3.5" /> Verify Delivery OTP
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setFailedOrderTarget(ord);
                              setFailedReason('');
                            }}
                            className="px-2.5 py-1.5 rounded-lg bg-amber-100 text-amber-900 font-bold flex items-center gap-1"
                          >
                            <AlertTriangle className="w-3.5 h-3.5" /> Log Failed Delivery
                          </button>
                        </>
                      )}
                    </div>

                    {(ord.failedDeliveryAttempts || []).length > 0 && (
                      <div className="p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-[11px] text-rose-900 space-y-0.5">
                        <strong>Failed Delivery Attempts ({ord.failedDeliveryAttempts!.length}):</strong>
                        {ord.failedDeliveryAttempts!.map((att) => (
                          <div key={att.attemptNumber}>
                            #{att.attemptNumber}: {att.reason} ({att.actorName} · {att.atUtc.slice(0, 16)})
                          </div>
                        ))}
                      </div>
                    )}

                    {/* Courier Fields + Lifecycle Step Controls (No customer P2P WhatsApp) */}
                    <div className="grid grid-cols-2 sm:grid-cols-6 gap-2 text-xs pt-1">
                      <input
                        type="text"
                        placeholder="Courier Name"
                        value={draft.courierName}
                        onChange={(e) => updateCourierDraft(ord, { courierName: e.target.value })}
                        className="bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1.5"
                      />
                      <input
                        type="text"
                        placeholder="Rider Name"
                        value={draft.driverName}
                        onChange={(e) => updateCourierDraft(ord, { driverName: e.target.value })}
                        className="bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1.5"
                      />
                      <input
                        type="text"
                        placeholder="Driver Phone"
                        value={draft.driverPhone}
                        onChange={(e) => updateCourierDraft(ord, { driverPhone: e.target.value })}
                        className="bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1.5"
                      />
                      <input
                        type="text"
                        placeholder="Tracking #"
                        value={draft.trackingNumber}
                        onChange={(e) => updateCourierDraft(ord, { trackingNumber: e.target.value })}
                        className="bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1.5"
                      />
                      <input
                        type="date"
                        value={draft.expectedDeliveryDate}
                        onChange={(e) => updateCourierDraft(ord, { expectedDeliveryDate: e.target.value })}
                        className="bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1.5"
                      />
                      <select
                        value={normStatus}
                        onChange={(e) =>
                          void updateMarketplaceOrderStatus(
                            ord,
                            user,
                            e.target.value as MarketplaceOrderStatus,
                            {
                              courierName: draft.courierName || ord.courierName,
                              driverName: draft.driverName || ord.driverName,
                              driverPhone: draft.driverPhone || ord.driverPhone,
                              trackingNumber: draft.trackingNumber || ord.trackingNumber,
                              expectedDeliveryDate: draft.expectedDeliveryDate || ord.expectedDeliveryDate,
                              shopReturnDays: sfPolicy.returnDays,
                            }
                          )
                            .then(() => onNotify?.(`Order ${ord.orderNumber} updated.`, 'success'))
                            .catch((err) =>
                              onNotify?.(err instanceof Error ? err.message : 'Status transition blocked.', 'error')
                            )
                        }
                        className="bg-[#10182D] text-[#F5D77F] font-bold rounded-lg px-2.5 py-1.5"
                      >
                        {CANONICAL_ORDER_STATUSES.map((st) => (
                          <option key={st} value={st}>
                            Status: {st}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="flex flex-wrap gap-2 text-xs">
                      <button
                        type="button"
                        onClick={() => downloadMarketplaceOrderPdf(ord)}
                        className="px-2.5 py-1.5 rounded-lg border border-slate-300 hover:bg-slate-50 flex items-center gap-1"
                      >
                        <Download className="w-3.5 h-3.5" /> Invoice PDF
                      </button>
                      <button
                        type="button"
                        onClick={() => void printOrderViaBluetoothEscPos(ord)}
                        className="px-2.5 py-1.5 rounded-lg border border-slate-300 hover:bg-slate-50 flex items-center gap-1"
                      >
                        <Printer className="w-3.5 h-3.5" /> Print 58/80mm
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* TAB 2: STOREFRONT, QR, POSTERS & BOGO OFFERS */}
      {tab === 'storefront' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 text-xs">
          <div className="lg:col-span-7 bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-black text-[#10182D]">Public Storefront &amp; Policy</h2>
              <span
                className={`px-2.5 py-1 rounded-md font-bold uppercase ${
                  profile?.approvalStatus === 'approved'
                    ? 'bg-emerald-100 text-emerald-800'
                    : 'bg-amber-100 text-amber-800'
                }`}
              >
                {profile?.approvalStatus || 'pending_approval'}
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="space-y-1">
                <span className="font-bold">City *</span>
                <input
                  type="text"
                  value={sfCity}
                  onChange={(e) => setSfCity(e.target.value)}
                  className="w-full border border-slate-300 rounded-lg px-3 py-2"
                />
              </label>
              <label className="space-y-1">
                <span className="font-bold">Opening Hours</span>
                <input
                  type="text"
                  value={sfHours}
                  onChange={(e) => setSfHours(e.target.value)}
                  className="w-full border border-slate-300 rounded-lg px-3 py-2"
                />
              </label>
              <label className="space-y-1 sm:col-span-2">
                <span className="font-bold">Shop Business Category / کاروبار کی قسم</span>
                <select
                  value={sfShopCategory}
                  onChange={(e) => setSfShopCategory(e.target.value)}
                  className="w-full border border-slate-300 rounded-lg px-3 py-2 bg-white font-semibold"
                >
                  {BUSINESS_SHOP_CATEGORIES.map((cat) => (
                    <option key={cat.id} value={cat.id}>
                      {cat.nameEn} ({cat.nameUr})
                    </option>
                  ))}
                </select>
              </label>
              <label className="space-y-1 sm:col-span-2">
                <span className="font-bold">Store Description</span>
                <textarea
                  rows={2}
                  value={sfDescription}
                  onChange={(e) => setSfDescription(e.target.value)}
                  className="w-full border border-slate-300 rounded-lg px-3 py-2"
                />
              </label>
              <label className="space-y-1">
                <span className="font-bold">Delivery Charge (PKR)</span>
                <input
                  type="number"
                  value={sfDeliveryCharge}
                  onChange={(e) => setSfDeliveryCharge(e.target.value)}
                  className="w-full border border-slate-300 rounded-lg px-3 py-2"
                />
              </label>
              <label className="space-y-1">
                <span className="font-bold">Free Delivery Over (PKR)</span>
                <input
                  type="number"
                  value={sfFreeThreshold}
                  onChange={(e) => setSfFreeThreshold(e.target.value)}
                  className="w-full border border-slate-300 rounded-lg px-3 py-2"
                />
              </label>
              <label className="flex items-center gap-2 font-bold">
                <input
                  type="checkbox"
                  checked={sfDeliveryEnabled}
                  onChange={(e) => setSfDeliveryEnabled(e.target.checked)}
                />
                Home Delivery Enabled
              </label>
              <label className="flex items-center gap-2 font-bold">
                <input
                  type="checkbox"
                  checked={sfPickupEnabled}
                  onChange={(e) => setSfPickupEnabled(e.target.checked)}
                />
                Shop Pickup Enabled
              </label>
              <label className="flex items-center gap-2 font-bold sm:col-span-2">
                <input
                  type="checkbox"
                  checked={sfCodEnabled}
                  onChange={(e) => setSfCodEnabled(e.target.checked)}
                />
                Cash on Delivery (COD) Enabled on Marketplace Checkout
              </label>
              <div className="sm:col-span-2 rounded-lg bg-emerald-50 border border-emerald-200 px-3 py-2 text-emerald-950 font-semibold">
                Online Wallet Payment: <strong>Easypaisa ONLY</strong> · Number: <span className="font-mono">03028808901</span> · Account Name: <strong>Hassan Ayoub</strong>
              </div>
            </div>

            {/* Bilingual AI Listing & Marketing Copy Helper */}
            <div className="p-3.5 rounded-xl bg-[#FAF3DC]/60 border border-[#D6AF37]/40 space-y-2">
              <div className="flex items-center justify-between">
                <strong className="text-sm flex items-center gap-1.5 text-[#10182D]">
                  <Sparkles className="w-4 h-4 text-[#A8821A]" /> Urdu / English AI Store &amp; Product Copy Helper
                </strong>
                <div className="flex gap-1">
                  <button
                    type="button"
                    onClick={() => setAiCopyLang('ur')}
                    className={`px-2 py-0.5 rounded font-bold ${
                      aiCopyLang === 'ur' ? 'bg-[#10182D] text-[#D6AF37]' : 'bg-white border border-slate-300'
                    }`}
                  >
                    اردو
                  </button>
                  <button
                    type="button"
                    onClick={() => setAiCopyLang('en')}
                    className={`px-2 py-0.5 rounded font-bold ${
                      aiCopyLang === 'en' ? 'bg-[#10182D] text-[#D6AF37]' : 'bg-white border border-slate-300'
                    }`}
                  >
                    EN
                  </button>
                </div>
              </div>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={aiCopyPrompt}
                  onChange={(e) => setAiCopyPrompt(e.target.value)}
                  placeholder="Describe suit/collection (e.g., Summer Lawn 3-pc embroidered floral Eid collection)..."
                  className="flex-1 bg-white border border-slate-300 rounded-lg px-2.5 py-1.5"
                />
                <button
                  type="button"
                  disabled={aiCopyBusy || !aiCopyPrompt.trim()}
                  onClick={() => void handleGenerateAiCopy()}
                  className="px-3 py-1.5 rounded-lg bg-[#10182D] text-[#D6AF37] font-bold disabled:opacity-50"
                >
                  {aiCopyBusy ? 'Writing...' : 'Generate Copy'}
                </button>
              </div>
              {aiCopyOutput && (
                <div className="p-2.5 rounded-lg bg-white border border-slate-200 whitespace-pre-wrap text-slate-800 space-y-2">
                  <p>{aiCopyOutput}</p>
                  <button
                    type="button"
                    onClick={() => setSfDescription(aiCopyOutput.slice(0, 400))}
                    className="px-2.5 py-1 rounded bg-emerald-50 border border-emerald-200 text-emerald-800 font-bold"
                  >
                    Use as Store Description
                  </button>
                </div>
              )}
            </div>

            {/* Configurable Return & Exchange Policy */}
            <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2.5">
              <strong className="text-sm block">Return &amp; Exchange Policy Configuration</strong>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                <label className="flex items-center gap-1.5 font-semibold">
                  <input
                    type="checkbox"
                    checked={sfPolicy.returnsAllowed}
                    onChange={(e) => setSfPolicy({ ...sfPolicy, returnsAllowed: e.target.checked })}
                  />
                  Returns Allowed
                </label>
                <label className="flex items-center gap-1.5 font-semibold">
                  <input
                    type="checkbox"
                    checked={sfPolicy.exchangesAllowed}
                    onChange={(e) => setSfPolicy({ ...sfPolicy, exchangesAllowed: e.target.checked })}
                  />
                  Exchanges Allowed
                </label>
                <select
                  value={sfPolicy.returnDays}
                  onChange={(e) =>
                    setSfPolicy({ ...sfPolicy, returnDays: Number(e.target.value) as ShopReturnPolicy['returnDays'] })
                  }
                  className="bg-white border border-slate-300 rounded px-2 py-1.5"
                >
                  {[1, 2, 3, 5, 7, 14, 30].map((d) => (
                    <option key={d} value={d}>
                      {d} Days Return
                    </option>
                  ))}
                </select>
                <select
                  value={sfPolicy.exchangeDays}
                  onChange={(e) =>
                    setSfPolicy({
                      ...sfPolicy,
                      exchangeDays: Number(e.target.value) as ShopReturnPolicy['exchangeDays'],
                    })
                  }
                  className="bg-white border border-slate-300 rounded px-2 py-1.5"
                >
                  {[1, 2, 3, 5, 7, 14, 30].map((d) => (
                    <option key={d} value={d}>
                      {d} Days Exchange
                    </option>
                  ))}
                </select>
              </div>
              <input
                type="text"
                value={sfPolicy.conditionRequirements}
                onChange={(e) => setSfPolicy({ ...sfPolicy, conditionRequirements: e.target.value })}
                placeholder="Condition requirements..."
                className="w-full bg-white border border-slate-300 rounded-lg px-3 py-1.5"
              />
            </div>

            <button
              type="button"
              disabled={savingStorefront}
              onClick={handleSaveStorefront}
              className="px-5 py-2.5 rounded-xl bg-[#10182D] text-[#D6AF37] font-extrabold"
            >
              {savingStorefront ? 'Saving & Syncing Catalog...' : 'Save Storefront & Sync Marketplace'}
            </button>
          </div>

          {/* Right Column: QR, Posters, Referrals, Offers, Reviews */}
          <div className="lg:col-span-5 space-y-4">
            <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-3">
              <h3 className="text-sm font-black">Public Shop Link, QR &amp; Poster Studio</h3>
              <div className="flex items-center gap-3">
                <img
                  src={`data:image/svg+xml;utf8,${encodeURIComponent(renderQrSvg(shopPublicUrl))}`}
                  alt="Shop Public QR Code"
                  className="w-28 h-28 border border-slate-200 rounded-xl p-1.5 bg-white shrink-0 object-contain"
                />
                <div className="space-y-2 min-w-0 flex-1">
                  <button
                    type="button"
                    onClick={() => {
                      void navigator.clipboard?.writeText(shopPublicUrl);
                      setCopiedUrl('shop');
                      setTimeout(() => setCopiedUrl(''), 1500);
                    }}
                    className="w-full py-1.5 px-3 rounded-lg bg-slate-100 hover:bg-slate-200 font-bold flex items-center justify-center gap-1"
                  >
                    <Copy className="w-3.5 h-3.5" /> {copiedUrl === 'shop' ? 'Copied Shop URL!' : 'Copy Shop URL'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      void navigator.clipboard?.writeText(referralUrl);
                      setCopiedUrl('ref');
                      setTimeout(() => setCopiedUrl(''), 1500);
                    }}
                    className="w-full py-1.5 px-3 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 font-bold flex items-center justify-center gap-1"
                  >
                    <Copy className="w-3.5 h-3.5" /> {copiedUrl === 'ref' ? 'Referral Copied!' : 'Copy Seller Referral Link'}
                  </button>
                </div>
              </div>

              <div className="pt-2 border-t border-slate-100 space-y-2">
                <select
                  value={posterProductId}
                  onChange={(e) => setPosterProductId(e.target.value)}
                  className="w-full border border-slate-300 rounded-lg px-2.5 py-1.5"
                >
                  <option value="">Shop General Poster (Or Select Product...)</option>
                  {shopProducts.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} (Rs {p.final_selling_price})
                    </option>
                  ))}
                </select>
                <input
                  type="text"
                  value={posterHeadline}
                  onChange={(e) => setPosterHeadline(e.target.value)}
                  placeholder="Poster Headline (e.g. EID SALE 2026)"
                  className="w-full border border-slate-300 rounded-lg px-2.5 py-1.5"
                />
                <button
                  type="button"
                  disabled={posterBusy}
                  onClick={async () => {
                    setPosterBusy(true);
                    try {
                      const prod = shopProducts.find((x) => x.id === posterProductId);
                      const png = await generatePromotionalPosterPng({
                        shop: {
                          name: shop?.name || user.shopName || 'MUZAMMIL COLLECTION',
                          shopCode: shop?.shopCode || user.shopCode || 'MC',
                          city: sfCity,
                          phone: shop?.phone || user.phone || '',
                          logoUrl: shop?.logoUrl || '/logo-192.webp',
                        },
                        product: prod
                          ? {
                              name: prod.name,
                              category: prod.category,
                              color: prod.color,
                              size: prod.size,
                              finalSellingPrice: prod.final_selling_price,
                              regularSellingPrice: prod.regular_selling_price,
                              imageUrl: prod.image_url,
                              photos: prod.photos,
                            }
                          : undefined,
                        headline: posterHeadline,
                        shareUrl: shopPublicUrl,
                      });
                      if (png) {
                        const a = document.createElement('a');
                        a.href = png;
                        a.download = `Poster_${shop?.shopCode || 'Shop'}.png`;
                        a.click();
                      }
                    } finally {
                      setPosterBusy(false);
                    }
                  }}
                  className="w-full py-2 rounded-xl bg-[#D6AF37] text-black font-extrabold flex items-center justify-center gap-1.5"
                >
                  <Sparkles className="w-4 h-4" /> {posterBusy ? 'Rendering Poster...' : 'Download PNG Promo Poster'}
                </button>
              </div>
            </div>

            {/* Offers & BOGO Manager */}
            <form onSubmit={handleCreateOffer} className="bg-white border border-slate-200 rounded-2xl p-5 space-y-2.5">
              <h3 className="text-sm font-black flex items-center gap-1.5">
                <BadgePercent className="w-4 h-4 text-[#A8821A]" /> Create BOGO / Offer / Coupon
              </h3>
              <input
                type="text"
                required
                placeholder="Offer Title (e.g., Buy 1 Get 1 Lawn Offer) *"
                value={offerTitle}
                onChange={(e) => setOfferTitle(e.target.value)}
                className="w-full border border-slate-300 rounded-lg px-2.5 py-1.5"
              />
              <div className="grid grid-cols-2 gap-2">
                <select
                  value={offerType}
                  onChange={(e) => setOfferType(e.target.value as MarketplaceOffer['offerType'])}
                  className="border border-slate-300 rounded-lg px-2 py-1.5"
                >
                  <option value="b1g1">Buy 1 Get 1 (B1G1)</option>
                  <option value="b2g1">Buy 2 Get 1 (B2G1)</option>
                  <option value="b3g1">Buy 3 Get 1 (B3G1)</option>
                  <option value="percentage">% Off</option>
                  <option value="fixed">Fixed PKR Off</option>
                  <option value="coupon">Promo Coupon Code</option>
                  <option value="free_delivery">Free Delivery</option>
                </select>
                {offerType === 'coupon' ? (
                  <input
                    type="text"
                    placeholder="COUPON CODE"
                    value={offerCoupon}
                    onChange={(e) => setOfferCoupon(e.target.value)}
                    className="border border-slate-300 rounded-lg px-2.5 py-1.5 uppercase"
                  />
                ) : offerType === 'percentage' ? (
                  <input
                    type="number"
                    placeholder="% Discount"
                    value={offerPct}
                    onChange={(e) => setOfferPct(e.target.value)}
                    className="border border-slate-300 rounded-lg px-2.5 py-1.5"
                  />
                ) : (
                  <input
                    type="number"
                    placeholder="Min Order (PKR)"
                    value={offerMinPurchase}
                    onChange={(e) => setOfferMinPurchase(e.target.value)}
                    className="border border-slate-300 rounded-lg px-2.5 py-1.5"
                  />
                )}
              </div>
              <input
                type="date"
                value={offerEndDate}
                onChange={(e) => setOfferEndDate(e.target.value)}
                className="w-full border border-slate-300 rounded-lg px-2.5 py-1.5"
              />
              <button
                type="submit"
                className="w-full py-2 rounded-xl bg-[#10182D] text-[#D6AF37] font-extrabold"
              >
                Publish Offer
              </button>

              {offers.length > 0 && (
                <div className="pt-2 space-y-1.5 max-h-40 overflow-y-auto">
                  {offers.map((o) => (
                    <div key={o.id} className="flex items-center justify-between p-2 rounded-lg bg-slate-50 border border-slate-200">
                      <span className="font-semibold truncate">{o.title}</span>
                      <button
                        type="button"
                        onClick={() =>
                          void toggleMarketplaceOfferActive(o.id, !o.active).then(() =>
                            setOffers((prev) =>
                              prev.map((x) => (x.id === o.id ? { ...x, active: !o.active } : x))
                            )
                          )
                        }
                        className={`px-2 py-0.5 rounded font-bold ${
                          o.active ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-200 text-slate-600'
                        }`}
                      >
                        {o.active ? 'Active' : 'Paused'}
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </form>

            {/* Buyer Reviews Reply Box */}
            {reviews.length > 0 && (
              <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-2.5">
                <h3 className="text-sm font-black">Customer Reviews ({reviews.length})</h3>
                <div className="space-y-2 max-h-56 overflow-y-auto">
                  {reviews.map((rev) => (
                    <div key={rev.id} className="p-2.5 rounded-xl bg-slate-50 border border-slate-200 space-y-1.5">
                      <div className="flex justify-between font-bold">
                        <span>{rev.customerName} ({rev.rating}/5★)</span>
                        <span className="text-slate-400">{rev.orderNumber}</span>
                      </div>
                      <p className="text-slate-700">{rev.comment}</p>
                      {rev.shopReply ? (
                        <p className="text-emerald-700 font-semibold">Replied: {rev.shopReply}</p>
                      ) : (
                        <div className="flex gap-1.5">
                          <input
                            type="text"
                            placeholder="Write official shop reply..."
                            value={replyDrafts[rev.id] || ''}
                            onChange={(e) => setReplyDrafts((prev) => ({ ...prev, [rev.id]: e.target.value }))}
                            className="flex-1 border border-slate-300 rounded px-2 py-1"
                          />
                          <button
                            type="button"
                            onClick={async () => {
                              const txt = (replyDrafts[rev.id] || '').trim();
                              if (!txt) return;
                              await replyToMarketplaceReview(rev.id, txt);
                              setReplyDrafts((prev) => ({ ...prev, [rev.id]: '' }));
                              onNotify?.('Shop reply published.', 'success');
                            }}
                            className="px-2.5 py-1 rounded bg-[#10182D] text-[#D6AF37] font-bold"
                          >
                            Reply
                          </button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 3: CUSTOM REQUESTS & QUOTES */}
      {tab === 'custom' && (
        <div className="space-y-3 text-xs">
          {customRequests.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-2xl p-10 text-center text-slate-500">
              No custom clothing requests received yet.
            </div>
          ) : (
            customRequests.map((cr) => (
              <div key={cr.id} className="bg-white border border-slate-200 rounded-2xl p-4 space-y-2">
                <div className="flex justify-between">
                  <div>
                    <span className="font-black text-sm">{cr.requestNumber}</span>
                    <span className="ml-2 px-2 py-0.5 rounded bg-slate-100 font-bold">{cr.status}</span>
                    <h3 className="font-bold text-sm mt-1">{cr.title}</h3>
                    <p className="text-slate-600">
                      Customer: {cr.customerName} ({cr.customerPhone}) • Qty: {cr.quantity} • Size: {cr.size}
                    </p>
                  </div>
                  {cr.budgetPkr && <span className="font-bold">Budget: Rs {cr.budgetPkr.toLocaleString()}</span>}
                </div>
                <p className="text-slate-700">{cr.designNotes}</p>
                {cr.referencePhotos.length > 0 && (
                  <div className="flex gap-2">
                    {cr.referencePhotos.map((u, idx) => (
                      <img key={idx} src={u} alt="" className="w-16 h-16 rounded-lg object-cover border" />
                    ))}
                  </div>
                )}
                {cr.status === 'PENDING_SHOP' && (
                  <div className="flex gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => {
                        setQuotingReq(cr);
                        setQuoteUnitPrice(String(cr.budgetPkr ? Math.round(cr.budgetPkr / cr.quantity) : 3500));
                      }}
                      className="px-3 py-1.5 rounded-lg bg-[#10182D] text-[#D6AF37] font-bold"
                    >
                      Send Price Quote
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        respondCustomClothingRequest(cr.id, user, 'SHOP_REJECTED', undefined, 'Unable to fulfill timeline')
                      }
                      className="px-3 py-1.5 rounded-lg bg-rose-100 text-rose-800 font-bold"
                    >
                      Decline
                    </button>
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      )}

      {/* TAB 4: RETURNS & EXCHANGES (PHYSICAL INSPECTION VERIFICATION GATE) */}
      {tab === 'returns' && (
        <div className="space-y-3 text-xs">
          {returnsList.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-2xl p-10 text-center text-slate-500">
              No return or exchange requests yet.
            </div>
          ) : (
            returnsList.map((r) => {
              const checkState = returnChecks[r.id] || {
                verified: Boolean(r.conditionVerified),
                notes: r.conditionNotes || '',
                restock: true,
              };
              const setCheck = (patch: Partial<typeof checkState>) =>
                setReturnChecks((prev) => ({ ...prev, [r.id]: { ...checkState, ...patch } }));

              return (
                <div key={r.id} className="bg-white border border-slate-200 rounded-2xl p-4 space-y-2.5">
                  <div className="flex justify-between">
                    <div>
                      <span className="font-black text-sm">{r.returnNumber}</span>
                      <span className="ml-2 px-2 py-0.5 rounded bg-amber-100 text-amber-900 font-bold">
                        {r.status}
                      </span>
                      <p className="text-slate-600 mt-1">
                        Order {r.orderNumber} • {r.customerName} ({r.customerPhone}) • Reason: {r.reason}
                      </p>
                    </div>
                    <strong className="text-sm">Rs {r.requestedRefundAmountPkr.toLocaleString()}</strong>
                  </div>

                  {(r.status === 'APPROVED' || r.status === 'RECEIVED') && (
                    <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
                      <label className="flex items-center gap-2 font-bold text-[#10182D]">
                        <input
                          type="checkbox"
                          checked={checkState.verified}
                          onChange={(e) => setCheck({ verified: e.target.checked })}
                        />
                        Physical Garment Condition Verified (tags intact / resalable) *
                      </label>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <input
                          type="text"
                          placeholder="Inspection condition notes (e.g., Intact packaging & clean) *"
                          value={checkState.notes}
                          onChange={(e) => setCheck({ notes: e.target.value })}
                          className="bg-white border border-slate-300 rounded-lg px-2.5 py-1.5"
                        />
                        <label className="flex items-center gap-2 font-semibold">
                          <input
                            type="checkbox"
                            checked={checkState.restock}
                            onChange={(e) => setCheck({ restock: e.target.checked })}
                          />
                          Restock items back to shop inventory
                        </label>
                      </div>
                    </div>
                  )}

                  <div className="flex flex-wrap gap-2">
                    {r.status === 'REQUESTED' && (
                      <>
                        <button
                          type="button"
                          onClick={() => updateMarketplaceReturnStatus(r, user, 'APPROVED')}
                          className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white font-bold"
                        >
                          Approve Request
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            updateMarketplaceReturnStatus(r, user, 'REJECTED', {
                              rejectionReason: 'Outside shop return condition guidelines',
                            })
                          }
                          className="px-3 py-1.5 rounded-lg bg-rose-600 text-white font-bold"
                        >
                          Reject
                        </button>
                      </>
                    )}
                    {(r.status === 'APPROVED' || r.status === 'RECEIVED') && (
                      <button
                        type="button"
                        disabled={!checkState.verified || !checkState.notes.trim()}
                        onClick={() =>
                          void updateMarketplaceReturnStatus(
                            r,
                            user,
                            r.type === 'exchange' ? 'EXCHANGED' : 'REFUNDED',
                            {
                              approvedRefundAmountPkr: r.requestedRefundAmountPkr,
                              conditionVerified: true,
                              conditionNotes: checkState.notes.trim(),
                              restockItems: checkState.restock,
                            }
                          )
                            .then(() =>
                              onNotify?.('Return inspected, completed, inventory updated & 2% commission adjusted.', 'success')
                            )
                            .catch((err) =>
                              onNotify?.(err instanceof Error ? err.message : 'Return completion failed.', 'error')
                            )
                        }
                        className="px-3 py-1.5 rounded-lg bg-[#10182D] text-[#D6AF37] font-bold disabled:opacity-40"
                      >
                        Verify &amp; Complete {r.type === 'exchange' ? 'Exchange' : 'Refund'}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => downloadReturnReceiptPdf(r)}
                      className="px-3 py-1.5 rounded-lg border border-slate-300 font-semibold flex items-center gap-1"
                    >
                      <Download className="w-3.5 h-3.5" /> Return Receipt PDF
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      )}

      {/* TAB 5: 2% COMMISSION LEDGER (OWN SHOP ONLY) */}
      {tab === 'commissions' && (
        <div className="space-y-4 text-xs">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <span className="text-slate-500 block">Net 2% Commission Total</span>
              <strong className="text-lg text-[#10182D]">Rs {commSummary.netTotal.toLocaleString()}</strong>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <span className="text-slate-500 block">Verified Paid</span>
              <strong className="text-lg text-emerald-700">Rs {commSummary.paid.toLocaleString()}</strong>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <span className="text-slate-500 block">Unpaid / Pending Payout</span>
              <strong className="text-lg text-amber-700">Rs {commSummary.unpaid.toLocaleString()}</strong>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <span className="text-slate-500 block">0% Delivery Revenue (100% Yours)</span>
              <strong className="text-lg text-blue-700">Rs {commSummary.deliveryRevenue.toLocaleString()}</strong>
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-black text-sm">
                Submit 2% Platform Commission Settlement to MUZAMMIL COLLECTION
              </h3>
              <button
                type="button"
                onClick={() => downloadCommissionReportPdf(commissions, shop?.name || user.shopName || 'My Shop')}
                className="px-3 py-1.5 rounded-lg border border-slate-300 font-bold flex items-center gap-1"
              >
                <Download className="w-3.5 h-3.5" /> Export Statement PDF
              </button>
            </div>
            {platformSettings && (
              <p className="text-slate-700 bg-emerald-50 p-3 rounded-xl border border-emerald-200 font-semibold">
                Payment Method: <strong>Easypaisa</strong> • Easypaisa Number:{' '}
                <strong className="font-mono">03028808901</strong> • Account Name: <strong>Hassan Ayoub</strong>
              </p>
            )}
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
              <div className="border border-slate-300 rounded-lg px-2.5 py-2 bg-slate-50 font-semibold">
                Easypaisa (03028808901)
              </div>
              <input
                type="text"
                placeholder="Transaction / Slip Reference *"
                value={payoutTxRef}
                onChange={(e) => setPayoutTxRef(e.target.value)}
                className="border border-slate-300 rounded-lg px-2.5 py-2"
              />
              <label className="px-3 py-2 rounded-lg bg-slate-100 border border-slate-300 cursor-pointer text-center font-semibold">
                {payoutProofUrl ? 'Proof Attached ✓' : 'Attach Proof Screenshot'}
                <input
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={async (e) => {
                    const f = e.target.files?.[0];
                    if (!f) return;
                    const comp = await compressImageFileToDataUrl(f, 1280, 0.82);
                    const res = await uploadMediaWithProgress({
                      fileOrBlob: comp.blob,
                      contentType: 'image/jpeg',
                      storagePath: `marketplace_media/${user.id}/commission_payouts/${Date.now()}_${f.name.replace(/\.[^.]+$/, '')}.jpg`,
                      fallbackCompressedDataUrl: comp.dataUrl,
                    });
                    setPayoutProofUrl(res.url);
                  }}
                />
              </label>
              <button
                type="button"
                disabled={submittingPayout || !payoutTxRef.trim()}
                onClick={handleSubmitCommissionPayout}
                className="rounded-lg bg-[#10182D] text-[#D6AF37] font-extrabold disabled:opacity-50"
              >
                {submittingPayout ? 'Submitting...' : 'Submit Commission Payout'}
              </button>
            </div>
            {payouts.length > 0 && (
              <p className="text-[11px] text-slate-500">
                Recent payouts submitted: {payouts.length} (Latest status: {payouts[0].status})
              </p>
            )}
          </div>

          {/* Commission Entries Table */}
          <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead className="bg-slate-50 border-b border-slate-200 text-[11px] uppercase text-slate-500">
                  <tr>
                    <th className="p-3">Order #</th>
                    <th className="p-3">Clothing Subtotal (Excl. Delivery)</th>
                    <th className="p-3">Delivery (Exempt)</th>
                    <th className="p-3">2% Gross Fee</th>
                    <th className="p-3">Refund Adj</th>
                    <th className="p-3">Net Payable</th>
                    <th className="p-3">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {commissions.map((c) => (
                    <tr key={c.id} className="border-b border-slate-100">
                      <td className="p-3 font-bold">{c.orderNumber}</td>
                      <td className="p-3">Rs {c.discountedClothingSubtotal.toLocaleString()}</td>
                      <td className="p-3 text-slate-500">Rs {c.deliveryChargeExcluded.toLocaleString()}</td>
                      <td className="p-3">Rs {c.grossCommissionPkr.toLocaleString()}</td>
                      <td className="p-3 text-rose-600">-Rs {c.refundCommissionAdjustmentPkr.toLocaleString()}</td>
                      <td className="p-3 font-black">Rs {c.netCommissionPayablePkr.toLocaleString()}</td>
                      <td className="p-3">
                        <span className="px-2 py-0.5 rounded bg-slate-100 font-bold uppercase text-[10px]">
                          {c.status}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Reject Order Modal */}
      {rejectOrderTarget && (
        <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-5 space-y-3 text-xs">
            <div className="flex justify-between items-center">
              <h3 className="font-bold text-sm text-rose-700">Reject Order {rejectOrderTarget.orderNumber}</h3>
              <button onClick={() => setRejectOrderTarget(null)}>
                <X className="w-4 h-4" />
              </button>
            </div>
            <textarea
              rows={3}
              placeholder="Mandatory rejection reason (e.g., Item out of stock in requested size) *"
              value={rejectOrderReason}
              onChange={(e) => setRejectOrderReason(e.target.value)}
              className="w-full border border-slate-300 rounded-lg px-3 py-2"
            />
            <button
              type="button"
              disabled={rejectOrderReason.trim().length < 3}
              onClick={async () => {
                await rejectMarketplaceOrder(rejectOrderTarget, user, rejectOrderReason);
                setRejectOrderTarget(null);
                onNotify?.('Order rejected cleanly and stock released.', 'success');
              }}
              className="w-full py-2.5 rounded-xl bg-rose-600 text-white font-extrabold disabled:opacity-50"
            >
              Confirm Rejection &amp; Release Stock
            </button>
          </div>
        </div>
      )}

      {/* Verify Delivery OTP Modal */}
      {verifyOtpOrder && (
        <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-5 space-y-3 text-xs">
            <div className="flex justify-between items-center">
              <h3 className="font-bold text-sm">Verify Delivery OTP ({verifyOtpOrder.orderNumber})</h3>
              <button onClick={() => setVerifyOtpOrder(null)}>
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-slate-600">
              Ask the customer for the 6-digit OTP displayed inside their MUZAMMIL COLLECTION app.
            </p>
            <input
              type="text"
              maxLength={6}
              placeholder="Enter 6-Digit Delivery OTP *"
              value={verifyOtpInput}
              onChange={(e) => setVerifyOtpInput(e.target.value.replace(/\D/g, ''))}
              className="w-full border border-slate-300 rounded-lg px-3 py-2.5 text-center font-mono text-lg tracking-widest"
            />
            <button
              type="button"
              disabled={verifyOtpInput.trim().length !== 6}
              onClick={async () => {
                try {
                  await verifyOrderDeliveryOtp(verifyOtpOrder, user, verifyOtpInput, sfPolicy.returnDays);
                  setVerifyOtpOrder(null);
                  onNotify?.('Delivery OTP verified! Order marked Delivered & 2% commission recorded.', 'success');
                } catch (err) {
                  onNotify?.(err instanceof Error ? err.message : 'OTP verification failed.', 'error');
                }
              }}
              className="w-full py-2.5 rounded-xl bg-emerald-600 text-white font-extrabold disabled:opacity-50"
            >
              Verify OTP &amp; Mark Delivered
            </button>
          </div>
        </div>
      )}

      {/* Log Failed Delivery Attempt Modal */}
      {failedOrderTarget && (
        <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-5 space-y-3 text-xs">
            <div className="flex justify-between items-center">
              <h3 className="font-bold text-sm text-amber-800">
                Log Failed Delivery ({failedOrderTarget.orderNumber})
              </h3>
              <button onClick={() => setFailedOrderTarget(null)}>
                <X className="w-4 h-4" />
              </button>
            </div>
            <textarea
              rows={3}
              placeholder="Reason (e.g., Customer phone switched off, premises closed) *"
              value={failedReason}
              onChange={(e) => setFailedReason(e.target.value)}
              className="w-full border border-slate-300 rounded-lg px-3 py-2"
            />
            <button
              type="button"
              disabled={failedReason.trim().length < 3}
              onClick={async () => {
                await recordFailedDeliveryAttempt(failedOrderTarget, user, failedReason);
                setFailedOrderTarget(null);
                onNotify?.('Failed delivery attempt logged & customer notified.', 'success');
              }}
              className="w-full py-2.5 rounded-xl bg-amber-600 text-white font-extrabold disabled:opacity-50"
            >
              Save Attempt Log
            </button>
          </div>
        </div>
      )}

      {/* Propose Order Amendment Modal */}
      {amendOrderTarget && (
        <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-5 space-y-3 text-xs">
            <div className="flex justify-between items-center">
              <h3 className="font-bold text-sm">Propose Amendment ({amendOrderTarget.orderNumber})</h3>
              <button onClick={() => setAmendOrderTarget(null)}>
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-slate-600">
              Locked orders require customer approval before any fee or item adjustment applies.
            </p>
            <select
              value={amendType}
              onChange={(e) => setAmendType(e.target.value as OrderAmendmentRequest['amendmentType'])}
              className="w-full border border-slate-300 rounded-lg px-3 py-2"
            >
              <option value="delivery_fee">Delivery Fee Adjustment</option>
              <option value="price_discount">Price / Discount Adjustment</option>
              <option value="delivery_address">Delivery Address Note</option>
              <option value="other">Other Term Change</option>
            </select>
            <label className="block space-y-1">
              <span className="font-bold">Proposed Delivery Fee (PKR)</span>
              <input
                type="number"
                value={amendDeliveryFee}
                onChange={(e) => setAmendDeliveryFee(e.target.value)}
                className="w-full border border-slate-300 rounded-lg px-3 py-2"
              />
            </label>
            <textarea
              rows={3}
              placeholder="Explain why this amendment is requested *"
              value={amendReason}
              onChange={(e) => setAmendReason(e.target.value)}
              className="w-full border border-slate-300 rounded-lg px-3 py-2"
            />
            <button
              type="button"
              disabled={amendReason.trim().length < 4}
              onClick={async () => {
                await requestOrderAmendment(amendOrderTarget, user, {
                  amendmentType: amendType,
                  reason: amendReason,
                  proposedItems: amendOrderTarget.items,
                  proposedDeliveryChargePkr: Math.max(0, Number(amendDeliveryFee) || 0),
                });
                setAmendOrderTarget(null);
                onNotify?.('Amendment request sent to customer for approval.', 'success');
              }}
              className="w-full py-2.5 rounded-xl bg-[#10182D] text-[#D6AF37] font-extrabold disabled:opacity-50"
            >
              Send Amendment to Customer
            </button>
          </div>
        </div>
      )}

      {/* Locked Snapshot Viewer Modal */}
      {snapshotOrder?.confirmationSnapshot && (
        <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-lg w-full p-5 space-y-3 text-xs max-h-[85vh] overflow-y-auto">
            <div className="flex justify-between items-center border-b border-slate-100 pb-2">
              <h3 className="font-bold text-sm flex items-center gap-1.5">
                <Lock className="w-4 h-4 text-emerald-700" /> Locked Confirmation Snapshot ({snapshotOrder.orderNumber})
              </h3>
              <button onClick={() => setSnapshotOrder(null)}>
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-slate-600">
              Accepted By: <strong>{snapshotOrder.confirmationSnapshot.acceptedByName}</strong> •{' '}
              {snapshotOrder.confirmationSnapshot.acceptedAtPkt}
            </p>
            <div className="space-y-1 bg-slate-50 rounded-xl p-3 border border-slate-200">
              {snapshotOrder.confirmationSnapshot.items.map((it, idx) => (
                <div key={idx} className="flex justify-between">
                  <span>{it.productName} ({[it.color, it.size].filter(Boolean).join('/')}) ×{it.quantity}</span>
                  <strong>Rs {it.lineFinalTotal.toLocaleString()}</strong>
                </div>
              ))}
            </div>
            <div className="flex justify-between font-black text-sm">
              <span>Locked Total:</span>
              <span>Rs {snapshotOrder.confirmationSnapshot.totalPayablePkr.toLocaleString()}</span>
            </div>
          </div>
        </div>
      )}

      {/* Custom Quote Modal */}
      {quotingReq && (
        <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-5 space-y-3 text-xs">
            <div className="flex justify-between items-center">
              <h3 className="font-bold text-sm">Quote {quotingReq.requestNumber}</h3>
              <button onClick={() => setQuotingReq(null)}>
                <X className="w-4 h-4" />
              </button>
            </div>
            <input
              type="number"
              placeholder="Unit Price (PKR) *"
              value={quoteUnitPrice}
              onChange={(e) => setQuoteUnitPrice(e.target.value)}
              className="w-full border border-slate-300 rounded-lg px-3 py-2"
            />
            <input
              type="number"
              placeholder="Delivery Charge (PKR)"
              value={quoteDeliveryFee}
              onChange={(e) => setQuoteDeliveryFee(e.target.value)}
              className="w-full border border-slate-300 rounded-lg px-3 py-2"
            />
            <input
              type="text"
              placeholder="Estimated Ready Time"
              value={quoteReadyDays}
              onChange={(e) => setQuoteReadyDays(e.target.value)}
              className="w-full border border-slate-300 rounded-lg px-3 py-2"
            />
            <textarea
              rows={2}
              placeholder="Tailoring / fabric notes"
              value={quoteNotes}
              onChange={(e) => setQuoteNotes(e.target.value)}
              className="w-full border border-slate-300 rounded-lg px-3 py-2"
            />
            <button
              type="button"
              onClick={async () => {
                const unitP = Math.max(0, Number(quoteUnitPrice) || 0);
                await respondCustomClothingRequest(quotingReq.id, user, 'QUOTED', {
                  quotedUnitPricePkr: unitP,
                  quotedTotalPkr: unitP * quotingReq.quantity,
                  deliveryChargePkr: Math.max(0, Number(quoteDeliveryFee) || 0),
                  estimatedReadyDays: quoteReadyDays,
                  notes: quoteNotes,
                });
                setQuotingReq(null);
                onNotify?.('Custom clothing quote sent to customer!', 'success');
              }}
              className="w-full py-2.5 rounded-xl bg-[#10182D] text-[#D6AF37] font-extrabold"
            >
              Send Quote (Total: Rs {(Number(quoteUnitPrice || 0) * quotingReq.quantity).toLocaleString()})
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
