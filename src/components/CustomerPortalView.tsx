import React, { useEffect, useState } from 'react';
import {
  Ban,
  Camera,
  CheckCircle2,
  Download,
  FileText,
  Heart,
  HelpCircle,
  ImagePlus,
  KeyRound,
  Lock,
  MapPin,
  Package,
  Plus,
  Printer,
  RotateCcw,
  Scissors,
  ShieldCheck,
  Star,
  Truck,
  Upload,
  X,
} from 'lucide-react';
import { collection, limit, onSnapshot, query, where } from 'firebase/firestore';
import { OperationType, db, handleSnapshotError } from '../lib/firebase';
import { compressImageFileToDataUrl, uploadMediaWithProgress } from '../lib/mediaUpload';
import {
  DEFAULT_RETURN_POLICY,
  createCustomClothingRequest,
  createMarketplaceReturnRequest,
  evaluateReturnEligibility,
  fetchApprovedMarketplaceShops,
  fetchCustomerProfile,
  fetchOrderDeliveryOtpStatus,
  fetchPublicMarketplaceProducts,
  isOrderCancelledStatus,
  isOrderDeliveryOrLaterStatus,
  normalizeOrderStatus,
  requestOrderCancellation,
  respondCustomerToCustomQuote,
  respondToOrderAmendment,
  submitOrderPaymentProof,
  submitVerifiedReview,
  subscribeCustomerOrders,
  subscribeOrderAmendments,
  toggleCustomerWishlistProduct,
  upsertCustomerProfile,
} from '../lib/marketplaceOps';
import {
  downloadMarketplaceOrderPdf,
  printOrderViaBluetoothEscPos,
} from '../lib/printerAndPoster';
import { ShareAppQuickButtons } from './ShareAppModal';
import type {
  CustomClothingRequest,
  CustomerAddress,
  CustomerProfile,
  DeliveryOtpStatusResponse,
  MarketplaceOrder,
  MarketplaceProductRecord,
  MarketplaceReturnRequest,
  MarketplaceShopProfile,
  OrderAmendmentRequest,
  OrderPaymentMethod,
  PageId,
  User,
} from '../types';

interface CustomerPortalViewProps {
  user: User;
  defaultTab?: 'orders' | 'wishlist' | 'custom' | 'addresses';
  preselectedCustomShopId?: string;
  onNavigate?: (page: PageId) => void;
}

export const CustomerPortalView: React.FC<CustomerPortalViewProps> = ({
  user,
  defaultTab = 'orders',
  preselectedCustomShopId = '',
  onNavigate,
}) => {
  const [tab, setTab] = useState<'orders' | 'wishlist' | 'custom' | 'addresses'>(defaultTab);
  const [orders, setOrders] = useState<MarketplaceOrder[]>([]);
  const [amendments, setAmendments] = useState<OrderAmendmentRequest[]>([]);
  const [customRequests, setCustomRequests] = useState<CustomClothingRequest[]>([]);
  const [returnsList, setReturnsList] = useState<MarketplaceReturnRequest[]>([]);
  const [shops, setShops] = useState<MarketplaceShopProfile[]>([]);
  const [catalogProducts, setCatalogProducts] = useState<MarketplaceProductRecord[]>([]);
  const [profile, setProfile] = useState<CustomerProfile | null>(null);
  const [feedbackMsg, setFeedbackMsg] = useState('');

  // Live Delivery OTP responses keyed by orderId
  const [otpStateByOrder, setOtpStateByOrder] = useState<Record<string, DeliveryOtpStatusResponse>>({});
  const [otpLoadingOrderId, setOtpLoadingOrderId] = useState<string | null>(null);

  // Proof upload modal
  const [proofOrder, setProofOrder] = useState<MarketplaceOrder | null>(null);
  const [txIdInput, setTxIdInput] = useState('');
  const [senderInput, setSenderInput] = useState('');
  const [proofUrlInput, setProofUrlInput] = useState('');
  const [busyAction, setBusyAction] = useState(false);

  // Locked confirmation snapshot modal
  const [snapshotOrder, setSnapshotOrder] = useState<MarketplaceOrder | null>(null);

  // Cancel order modal
  const [cancelOrder, setCancelOrder] = useState<MarketplaceOrder | null>(null);
  const [cancelReason, setCancelReason] = useState('');

  // Return modal
  const [returnOrder, setReturnOrder] = useState<MarketplaceOrder | null>(null);
  const [returnType, setReturnType] = useState<'return' | 'exchange'>('return');
  const [returnReason, setReturnReason] = useState('');
  const [returnNotes, setReturnNotes] = useState('');
  const [returnPhotos, setReturnPhotos] = useState<string[]>([]);

  // Review modal
  const [reviewOrder, setReviewOrder] = useState<MarketplaceOrder | null>(null);
  const [reviewRating, setReviewRating] = useState(5);
  const [reviewComment, setReviewComment] = useState('');

  // Custom request builder
  const [showCustomForm, setShowCustomForm] = useState(Boolean(preselectedCustomShopId));
  const [crShopId, setCrShopId] = useState(preselectedCustomShopId);
  const [crTitle, setCrTitle] = useState('');
  const [crCategory, setCrCategory] = useState('Unstitched Suit');
  const [crDescription, setCrDescription] = useState('');
  const [crFabric, setCrFabric] = useState('');
  const [crColor, setCrColor] = useState('');
  const [crSize, setCrSize] = useState('M');
  const [crQty, setCrQty] = useState(1);
  const [crBudget, setCrBudget] = useState<string>('');
  const [crNeededBy, setCrNeededBy] = useState('');
  const [crPhotos, setCrPhotos] = useState<string[]>([]);
  const [crVideo, setCrVideo] = useState('');
  const [crFiles, setCrFiles] = useState<Array<{ name: string; url: string }>>([]);

  // Accept quote choice
  const [acceptQuoteReq, setAcceptQuoteReq] = useState<CustomClothingRequest | null>(null);
  const [quoteFulfillment, setQuoteFulfillment] = useState<'delivery' | 'pickup'>('delivery');
  const [quotePaymentMethod, setQuotePaymentMethod] = useState<OrderPaymentMethod>('Easypaisa');

  // New saved address
  const [addrLabel, setAddrLabel] = useState('Home');
  const [addrCity, setAddrCity] = useState('');
  const [addrArea, setAddrArea] = useState('');
  const [addrFull, setAddrFull] = useState('');

  useEffect(() => {
    setTab(defaultTab);
  }, [defaultTab]);

  useEffect(() => {
    if (preselectedCustomShopId) {
      setCrShopId(preselectedCustomShopId);
      setShowCustomForm(true);
    }
  }, [preselectedCustomShopId]);

  useEffect(() => {
    const unsubOrders = subscribeCustomerOrders(user.id, setOrders);
    const unsubAmends = subscribeOrderAmendments({ customerUid: user.id }, setAmendments);
    const unsubReqs = onSnapshot(
      query(collection(db, 'custom_clothing_requests'), where('customerUid', '==', user.id), limit(100)),
      (snap) => {
        const list = snap.docs
          .map((d) => d.data() as CustomClothingRequest)
          .sort((a, b) => (b.createdAtUtc || '').localeCompare(a.createdAtUtc || ''));
        setCustomRequests(list);
      },
      (err) => handleSnapshotError(err, OperationType.LIST, 'custom_clothing_requests')
    );
    const unsubReturns = onSnapshot(
      query(collection(db, 'marketplace_returns'), where('customerUid', '==', user.id), limit(100)),
      (snap) => {
        const list = snap.docs
          .map((d) => d.data() as MarketplaceReturnRequest)
          .sort((a, b) => (b.createdAtUtc || '').localeCompare(a.createdAtUtc || ''));
        setReturnsList(list);
      },
      (err) => handleSnapshotError(err, OperationType.LIST, 'marketplace_returns')
    );

    void fetchApprovedMarketplaceShops().then((sh) => {
      setShops(sh);
      if (!crShopId && sh.length > 0) setCrShopId(sh[0].shopId);
    });
    void fetchPublicMarketplaceProducts().then(setCatalogProducts).catch(() => {});
    void fetchCustomerProfile(user.id).then((prof) => {
      if (prof) {
        setProfile(prof);
      } else {
        setProfile({
          uid: user.id,
          name: user.name,
          email: user.email,
          phone: user.phone || '',
          addresses: [],
          savedProductIds: [],
          createdAtUtc: new Date().toISOString(),
          updatedAtUtc: new Date().toISOString(),
        });
      }
    });

    return () => {
      unsubOrders();
      unsubAmends();
      unsubReqs();
      unsubReturns();
    };
  }, [user.id]);

  const notify = (msg: string) => {
    setFeedbackMsg(msg);
    setTimeout(() => setFeedbackMsg(''), 4500);
  };

  const handleLoadDeliveryOtp = async (ord: MarketplaceOrder) => {
    setOtpLoadingOrderId(ord.id);
    try {
      const res = await fetchOrderDeliveryOtpStatus(ord.id, ord.shopId);
      setOtpStateByOrder((prev) => ({ ...prev, [ord.id]: res }));
      if (!res.exists || res.status === 'none') {
        notify('Shop has not issued a Delivery OTP yet for this order.');
      }
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to fetch Delivery OTP.');
    } finally {
      setOtpLoadingOrderId(null);
    }
  };

  const handleCancelSubmit = async () => {
    if (!cancelOrder || !cancelReason.trim()) return;
    setBusyAction(true);
    try {
      const res = await requestOrderCancellation(cancelOrder, user, cancelReason);
      setCancelOrder(null);
      setCancelReason('');
      notify(
        res === 'DIRECT_CANCELLED'
          ? 'Order cancelled and reserved stock released.'
          : 'Cancellation request submitted to shop for review.'
      );
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to cancel order.');
    } finally {
      setBusyAction(false);
    }
  };

  const handleSubmitProof = async () => {
    if (!proofOrder || !txIdInput.trim() || !proofUrlInput) return;
    setBusyAction(true);
    try {
      await submitOrderPaymentProof(proofOrder, user, {
        transactionId: txIdInput,
        senderNumber: senderInput,
        proofUrl: proofUrlInput,
      });
      setProofOrder(null);
      setTxIdInput('');
      setSenderInput('');
      setProofUrlInput('');
      notify('Payment proof submitted to shop for verification.');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Upload failed.');
    } finally {
      setBusyAction(false);
    }
  };

  const handleSubmitReturn = async () => {
    if (!returnOrder || !returnReason.trim()) return;
    const shop = shops.find((s) => s.shopId === returnOrder.shopId);
    const policy = shop?.returnPolicy || DEFAULT_RETURN_POLICY;
    setBusyAction(true);
    try {
      await createMarketplaceReturnRequest(user, returnOrder, policy, {
        type: returnType,
        items: returnOrder.items.map((it) => ({
          productId: it.productId,
          productName: it.productName,
          quantity: it.quantity,
          unitFinalPrice: it.discountedUnitPrice,
        })),
        reason: returnReason,
        customerNotes: returnNotes,
        evidencePhotos: returnPhotos,
      });
      setReturnOrder(null);
      setReturnReason('');
      setReturnNotes('');
      setReturnPhotos([]);
      notify(`${returnType === 'return' ? 'Return' : 'Exchange'} request submitted cleanly.`);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Request could not be submitted.');
    } finally {
      setBusyAction(false);
    }
  };

  const handleCreateCustomRequest = async () => {
    const shop = shops.find((s) => s.shopId === crShopId);
    if (!shop || !crTitle.trim() || !crDescription.trim()) return;
    setBusyAction(true);
    try {
      await createCustomClothingRequest(user, shop, {
        title: crTitle.trim(),
        category: crCategory,
        designNotes: crDescription.trim(),
        fabricPreference: crFabric.trim(),
        colorPreference: crColor.trim(),
        size: crSize,
        quantity: Math.max(1, crQty),
        budgetPkr: crBudget ? Number(crBudget) : undefined,
        expectedDeliveryDate: crNeededBy || undefined,
        referencePhotos: crPhotos,
        referenceVideos: crVideo ? [crVideo] : [],
        referenceFiles: crFiles,
      });
      setShowCustomForm(false);
      setCrTitle('');
      setCrDescription('');
      setCrPhotos([]);
      setCrVideo('');
      setCrFiles([]);
      notify('Custom clothing request sent to shop!');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to send custom request.');
    } finally {
      setBusyAction(false);
    }
  };

  const handleAddAddress = async () => {
    if (!profile || !addrCity.trim() || !addrFull.trim()) return;
    const newAddr: CustomerAddress = {
      id: `addr_${Date.now()}`,
      label: addrLabel || 'Home',
      recipientName: user.name,
      phone: user.phone || '',
      city: addrCity.trim(),
      streetAddress: addrFull.trim(),
      landmark: addrArea.trim() || undefined,
      isDefault: profile.addresses.length === 0,
    };
    const updated: CustomerProfile = {
      ...profile,
      city: profile.city || addrCity.trim(),
      addresses: [...profile.addresses, newAddr],
    };
    await upsertCustomerProfile(updated);
    setProfile(updated);
    setAddrCity('');
    setAddrArea('');
    setAddrFull('');
    notify('Delivery address saved.');
  };

  const savedProducts = catalogProducts.filter((p) => (profile?.savedProductIds || []).includes(p.id));

  return (
    <div className="max-w-6xl mx-auto px-4 py-5 space-y-5 text-white">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-black text-[#F5D77F]">Customer Portal</h1>
          <p className="text-xs text-slate-400">
            Track multi-shop orders, view Delivery OTPs, review saved wishlist, request custom stitched clothing &amp; manage returns
          </p>
          <div className="mt-2.5">
            <ShareAppQuickButtons user={user} compact darkSurface />
          </div>
        </div>

        <div className="flex flex-wrap bg-[#111827] border border-white/10 rounded-xl p-1 text-xs gap-1">
          <button
            type="button"
            onClick={() => setTab('orders')}
            className={`px-3 py-1.5 rounded-lg font-bold ${
              tab === 'orders' ? 'bg-[#D6AF37] text-black' : 'text-slate-300'
            }`}
          >
            My Orders ({orders.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('wishlist')}
            className={`px-3 py-1.5 rounded-lg font-bold flex items-center gap-1 ${
              tab === 'wishlist' ? 'bg-[#D6AF37] text-black' : 'text-slate-300'
            }`}
          >
            <Heart className="w-3.5 h-3.5" /> Wishlist ({profile?.savedProductIds?.length || 0})
          </button>
          <button
            type="button"
            onClick={() => setTab('custom')}
            className={`px-3 py-1.5 rounded-lg font-bold ${
              tab === 'custom' ? 'bg-[#D6AF37] text-black' : 'text-slate-300'
            }`}
          >
            Custom Requests ({customRequests.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('addresses')}
            className={`px-3 py-1.5 rounded-lg font-bold ${
              tab === 'addresses' ? 'bg-[#D6AF37] text-black' : 'text-slate-300'
            }`}
          >
            Addresses ({profile?.addresses.length || 0})
          </button>
        </div>
      </div>

      {feedbackMsg && (
        <div className="p-3 rounded-xl bg-emerald-950/60 border border-emerald-500/40 text-xs text-emerald-200 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" /> {feedbackMsg}
        </div>
      )}

      {/* TAB 1: MY ORDERS & RETURNS */}
      {tab === 'orders' && (
        <div className="space-y-4">
          {orders.length === 0 ? (
            <div className="bg-[#111827] border border-white/10 rounded-2xl p-10 text-center space-y-2 text-slate-400">
              <Package className="w-10 h-10 mx-auto opacity-40" />
              <p className="text-sm font-semibold">No orders placed yet.</p>
              <p className="text-xs">Explore the marketplace to order from verified clothing shops.</p>
            </div>
          ) : (
            orders.map((ord) => {
              const normStatus = normalizeOrderStatus(ord.status);
              const shop = shops.find((s) => s.shopId === ord.shopId);
              const policy = shop?.returnPolicy || DEFAULT_RETURN_POLICY;
              const retElig = evaluateReturnEligibility(ord, policy, 'return');
              const exchElig = evaluateReturnEligibility(ord, policy, 'exchange');
              const orderReturns = returnsList.filter((r) => r.orderId === ord.id);
              const pendingAmendments = amendments.filter(
                (a) => a.orderId === ord.id && a.status === 'pending_customer'
              );
              const otpInfo = otpStateByOrder[ord.id];
              const canShowOtpArea =
                normStatus === 'Shipped' ||
                normStatus === 'Out for Delivery' ||
                ord.deliveryOtpStatus === 'active' ||
                ord.deliveryOtpStatus === 'verified' ||
                ord.deliveryOtpStatus === 'overridden';
              const canCancel =
                !isOrderDeliveryOrLaterStatus(normStatus) &&
                !isOrderCancelledStatus(normStatus) &&
                normStatus !== 'Cancellation Requested';

              return (
                <div key={ord.id} className="bg-[#111827] border border-white/15 rounded-2xl p-4 sm:p-5 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-3">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-black text-[#F5D77F]">{ord.orderNumber}</span>
                        <span className="px-2 py-0.5 rounded bg-[#D6AF37]/20 text-[#F5D77F] text-[10px] font-extrabold">
                          {normStatus}
                        </span>
                        {ord.orderLocked && (
                          <span className="px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-300 text-[10px] font-bold flex items-center gap-1">
                            <Lock className="w-3 h-3" /> Locked Terms
                          </span>
                        )}
                        {ord.parentCheckoutId && (
                          <span className="px-2 py-0.5 rounded bg-white/10 text-slate-300 text-[10px] font-mono">
                            Batch: {ord.parentCheckoutId.slice(-8)}
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-slate-400 mt-0.5">
                        {ord.shopName} • {ord.fulfillmentType.toUpperCase()} • {ord.paymentMethod} (
                        {ord.paymentStatus || ord.paymentVerificationStatus})
                      </p>
                    </div>
                    <div className="text-right">
                      <span className="text-base font-black text-white">
                        Rs {ord.grandTotalPayable.toLocaleString()}
                      </span>
                      <p className="text-[10px] text-slate-400">{ord.createdAtUtc.slice(0, 10)}</p>
                    </div>
                  </div>

                  {/* Pending Customer Amendment Approval Banner */}
                  {pendingAmendments.map((am) => (
                    <div
                      key={am.id}
                      className="p-3 rounded-xl bg-amber-950/50 border border-amber-400/50 space-y-2 text-xs"
                    >
                      <div className="font-extrabold text-amber-200 flex items-center justify-between gap-2">
                        <span>Shop Proposed Order Amendment ({am.amendmentType.replace('_', ' ')})</span>
                        <span>New Total: Rs {am.proposedSummary.grandTotalPayable.toLocaleString()}</span>
                      </div>
                      <p className="text-slate-200">Reason: {am.reason}</p>
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={async () => {
                            await respondToOrderAmendment(am, user, 'approved');
                            notify('Amendment approved & order updated.');
                          }}
                          className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-bold"
                        >
                          Approve Amendment
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            await respondToOrderAmendment(am, user, 'rejected', 'Customer preferred original terms');
                            notify('Amendment declined. Original locked order terms remain active.');
                          }}
                          className="px-3 py-1.5 rounded-lg bg-rose-600/80 hover:bg-rose-600 text-white font-bold"
                        >
                          Keep Original Locked Order
                        </button>
                      </div>
                    </div>
                  ))}

                  {/* Items */}
                  <div className="space-y-1.5 text-xs">
                    {ord.items.map((it, idx) => (
                      <div key={idx} className="flex justify-between text-slate-300">
                        <span>
                          {it.productName} {[it.color, it.size].filter(Boolean).join('/')}{' '}
                          <strong className="text-white">×{it.quantity}</strong>
                        </span>
                        <span>Rs {it.lineFinalTotal.toLocaleString()}</span>
                      </div>
                    ))}
                    {ord.deliveryChargePkr > 0 && (
                      <div className="flex justify-between text-slate-400">
                        <span>Delivery Charges</span>
                        <span>Rs {ord.deliveryChargePkr.toLocaleString()}</span>
                      </div>
                    )}
                  </div>

                  {/* Courier / Tracking */}
                  {(ord.courierName || ord.trackingNumber || ord.driverName || ord.driverPhone) && (
                    <div className="p-2.5 rounded-xl bg-black/30 border border-white/10 text-xs text-slate-300 flex flex-wrap gap-3">
                      <span className="flex items-center gap-1 text-[#F5D77F] font-semibold">
                        <Truck className="w-3.5 h-3.5" /> {ord.courierName || 'Shop Delivery'}
                      </span>
                      {ord.driverName && <span>Rider: {ord.driverName}</span>}
                      {ord.trackingNumber && <span>Tracking: {ord.trackingNumber}</span>}
                      {ord.driverPhone && <span>Driver Phone: {ord.driverPhone}</span>}
                      {ord.expectedDeliveryDate && <span>ETA: {ord.expectedDeliveryDate}</span>}
                    </div>
                  )}

                  {/* Cryptographic Delivery OTP Box */}
                  {canShowOtpArea && (
                    <div className="p-3 rounded-xl bg-black/40 border border-[#D6AF37]/35 flex flex-wrap items-center justify-between gap-2 text-xs">
                      <div className="flex items-center gap-2">
                        <KeyRound className="w-4 h-4 text-[#D6AF37] shrink-0" />
                        <div>
                          <span className="font-bold text-[#F5D77F]">
                            {ord.deliveryOtpStatus === 'verified'
                              ? 'Delivery OTP Verified ✓'
                              : ord.deliveryOtpStatus === 'overridden'
                                ? 'Delivery Verified by Admin Override'
                                : 'Delivery Verification OTP'}
                          </span>
                          <p className="text-[11px] text-slate-400">
                            Share this 6-digit code ONLY with the rider when inspecting your parcel.
                          </p>
                        </div>
                      </div>
                      {otpInfo?.customerOtp ? (
                        <div className="px-3 py-1.5 rounded-lg bg-[#D6AF37] text-black font-mono font-black text-base tracking-widest">
                          {otpInfo.customerOtp}
                        </div>
                      ) : ord.deliveryOtpStatus === 'verified' || ord.deliveryOtpStatus === 'overridden' ? null : (
                        <button
                          type="button"
                          disabled={otpLoadingOrderId === ord.id}
                          onClick={() => void handleLoadDeliveryOtp(ord)}
                          className="px-3 py-1.5 rounded-lg bg-[#D6AF37]/20 border border-[#D6AF37]/50 text-[#F5D77F] font-bold hover:bg-[#D6AF37]/30"
                        >
                          {otpLoadingOrderId === ord.id ? 'Checking...' : 'Reveal 6-Digit Delivery OTP'}
                        </button>
                      )}
                    </div>
                  )}

                  {/* Actions */}
                  <div className="flex flex-wrap gap-2 pt-1">
                    {ord.paymentMethod !== 'COD' &&
                      (ord.paymentVerificationStatus === 'awaiting_proof' ||
                        ord.paymentVerificationStatus === 'rejected') && (
                        <button
                          type="button"
                          onClick={() => setProofOrder(ord)}
                          className="px-3 py-1.5 rounded-lg bg-amber-500 text-black font-bold text-xs flex items-center gap-1"
                        >
                          <Upload className="w-3.5 h-3.5" /> Upload Payment Proof
                        </button>
                      )}
                    {ord.confirmationSnapshot && (
                      <button
                        type="button"
                        onClick={() => setSnapshotOrder(ord)}
                        className="px-3 py-1.5 rounded-lg bg-emerald-500/15 border border-emerald-400/35 text-emerald-200 text-xs font-semibold flex items-center gap-1"
                      >
                        <ShieldCheck className="w-3.5 h-3.5" /> Locked Snapshot
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => downloadMarketplaceOrderPdf(ord)}
                      className="px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-xs flex items-center gap-1"
                    >
                      <Download className="w-3.5 h-3.5" /> PDF Invoice
                    </button>
                    <button
                      type="button"
                      onClick={() => void printOrderViaBluetoothEscPos(ord)}
                      className="px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-xs flex items-center gap-1"
                    >
                      <Printer className="w-3.5 h-3.5" /> Print Receipt
                    </button>
                    {canCancel && (
                      <button
                        type="button"
                        onClick={() => {
                          setCancelOrder(ord);
                          setCancelReason('');
                        }}
                        className="px-3 py-1.5 rounded-lg bg-rose-600/25 border border-rose-400/40 text-rose-200 hover:bg-rose-600/40 text-xs font-semibold flex items-center gap-1"
                      >
                        <Ban className="w-3.5 h-3.5" />
                        {normStatus === 'Pending' && !ord.orderLocked ? 'Cancel Order' : 'Request Cancellation'}
                      </button>
                    )}
                    {onNavigate && (
                      <button
                        type="button"
                        onClick={() => onNavigate('contact')}
                        className="px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-xs flex items-center gap-1"
                      >
                        <HelpCircle className="w-3.5 h-3.5 text-[#D6AF37]" /> Contact Admin / Owner
                      </button>
                    )}
                    {isOrderDeliveryOrLaterStatus(normStatus) && (
                      <>
                        {(retElig.eligible || exchElig.eligible) && (
                          <button
                            type="button"
                            onClick={() => {
                              setReturnOrder(ord);
                              setReturnType(retElig.eligible ? 'return' : 'exchange');
                            }}
                            className="px-3 py-1.5 rounded-lg bg-rose-600/80 hover:bg-rose-600 text-xs font-semibold flex items-center gap-1"
                          >
                            <RotateCcw className="w-3.5 h-3.5" /> Return / Exchange
                            {retElig.daysRemaining ? ` (${retElig.daysRemaining}d left)` : ''}
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setReviewOrder(ord)}
                          className="px-3 py-1.5 rounded-lg bg-[#D6AF37]/20 border border-[#D6AF37]/40 text-[#F5D77F] text-xs font-bold flex items-center gap-1"
                        >
                          <Star className="w-3.5 h-3.5" /> Write Review
                        </button>
                      </>
                    )}
                  </div>

                  {orderReturns.length > 0 && (
                    <div className="pt-2 border-t border-white/10 space-y-1">
                      {orderReturns.map((r) => (
                        <div key={r.id} className="text-xs text-amber-200 flex justify-between">
                          <span>
                            {r.returnNumber} ({r.type.toUpperCase()}): {r.status}
                          </span>
                          <span>Requested Refund: Rs {r.requestedRefundAmountPkr.toLocaleString()}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      )}

      {/* TAB: SAVED WISHLIST */}
      {tab === 'wishlist' && (
        <div className="space-y-4">
          {savedProducts.length === 0 ? (
            <div className="bg-[#111827] border border-white/10 rounded-2xl p-10 text-center space-y-2 text-slate-400">
              <Heart className="w-10 h-10 mx-auto opacity-40" />
              <p className="text-sm font-semibold">No saved clothing items yet.</p>
              <p className="text-xs">Tap the heart icon on any product in the marketplace to bookmark it here.</p>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {savedProducts.map((p) => (
                <div
                  key={p.id}
                  className="bg-[#111827] border border-white/15 rounded-2xl p-4 flex gap-3 items-center"
                >
                  <img
                    src={p.photos?.[0]?.url || p.imageUrl || '/logo-192.webp'}
                    alt={p.name}
                    className="w-16 h-16 rounded-xl object-cover bg-black shrink-0"
                  />
                  <div className="flex-1 min-w-0 text-xs space-y-1">
                    <p className="text-[#D6AF37] font-semibold truncate">{p.shopName}</p>
                    <h3 className="font-bold text-white truncate">{p.name}</h3>
                    <p className="text-[#F5D77F] font-black">Rs {p.finalSellingPrice.toLocaleString()}</p>
                  </div>
                  <div className="flex flex-col gap-1.5">
                    <button
                      type="button"
                      onClick={async () => {
                        const updatedIds = await toggleCustomerWishlistProduct(user, p.id);
                        setProfile((prev) => (prev ? { ...prev, savedProductIds: updatedIds } : prev));
                        notify('Removed from wishlist.');
                      }}
                      className="px-2.5 py-1 rounded-lg bg-rose-500/20 text-rose-200 text-[11px] font-bold"
                    >
                      Remove
                    </button>
                    {onNavigate && (
                      <button
                        type="button"
                        onClick={() => onNavigate('marketplace')}
                        className="px-2.5 py-1 rounded-lg bg-[#D6AF37] text-black text-[11px] font-extrabold"
                      >
                        Shop
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* TAB 2: REQUEST A CLOTHING ITEM (CUSTOM CLOTHING REQUESTS) */}
      {tab === 'custom' && (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-base font-extrabold text-[#F5D77F]">Custom Clothing Requests</h2>
              <p className="text-xs text-slate-400">
                Upload reference photos, video, or measurement files to get custom price quotes from shops
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowCustomForm((s) => !s)}
              className="px-4 py-2 rounded-xl bg-[#D6AF37] text-black font-extrabold text-xs flex items-center gap-1.5"
            >
              <Scissors className="w-4 h-4" /> REQUEST A CLOTHING ITEM
            </button>
          </div>

          {showCustomForm && (
            <div className="bg-[#111827] border border-[#D6AF37]/40 rounded-2xl p-5 space-y-3 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="space-y-1">
                  <span className="text-slate-300 font-semibold">Select Shop *</span>
                  <select
                    value={crShopId}
                    onChange={(e) => setCrShopId(e.target.value)}
                    className="w-full bg-[#080A0F] border border-white/15 rounded-xl px-3 py-2"
                  >
                    {shops.map((s) => (
                      <option key={s.shopId} value={s.shopId}>
                        {s.name} ({s.city || 'Pakistan'})
                      </option>
                    ))}
                  </select>
                </label>
                <label className="space-y-1">
                  <span className="text-slate-300 font-semibold">Clothing Category *</span>
                  <input
                    type="text"
                    value={crCategory}
                    onChange={(e) => setCrCategory(e.target.value)}
                    placeholder="Bridal, Lawn Suit, Kurta, Abaya..."
                    className="w-full bg-[#080A0F] border border-white/15 rounded-xl px-3 py-2"
                  />
                </label>
                <label className="space-y-1 sm:col-span-2">
                  <span className="text-slate-300 font-semibold">Request Title *</span>
                  <input
                    type="text"
                    value={crTitle}
                    onChange={(e) => setCrTitle(e.target.value)}
                    placeholder="e.g., Custom Embroidered Emerald Velvet 3-Piece Suit"
                    className="w-full bg-[#080A0F] border border-white/15 rounded-xl px-3 py-2"
                  />
                </label>
                <label className="space-y-1 sm:col-span-2">
                  <span className="text-slate-300 font-semibold">Detailed Description & Stitching Notes *</span>
                  <textarea
                    rows={3}
                    value={crDescription}
                    onChange={(e) => setCrDescription(e.target.value)}
                    placeholder="Describe neck style, sleeves, embroidery, dupatta, measurements..."
                    className="w-full bg-[#080A0F] border border-white/15 rounded-xl px-3 py-2"
                  />
                </label>
                <input
                  type="text"
                  placeholder="Preferred Fabric (Lawn, Silk, Cotton...)"
                  value={crFabric}
                  onChange={(e) => setCrFabric(e.target.value)}
                  className="bg-[#080A0F] border border-white/15 rounded-xl px-3 py-2"
                />
                <input
                  type="text"
                  placeholder="Preferred Color"
                  value={crColor}
                  onChange={(e) => setCrColor(e.target.value)}
                  className="bg-[#080A0F] border border-white/15 rounded-xl px-3 py-2"
                />
                <input
                  type="text"
                  placeholder="Size / Measurements"
                  value={crSize}
                  onChange={(e) => setCrSize(e.target.value)}
                  className="bg-[#080A0F] border border-white/15 rounded-xl px-3 py-2"
                />
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="number"
                    min={1}
                    placeholder="Quantity"
                    value={crQty}
                    onChange={(e) => setCrQty(Math.max(1, Number(e.target.value) || 1))}
                    className="bg-[#080A0F] border border-white/15 rounded-xl px-3 py-2"
                  />
                  <input
                    type="number"
                    placeholder="Budget (PKR)"
                    value={crBudget}
                    onChange={(e) => setCrBudget(e.target.value)}
                    className="bg-[#080A0F] border border-white/15 rounded-xl px-3 py-2"
                  />
                </div>
                <label className="space-y-1">
                  <span className="text-slate-400">Needed By Date</span>
                  <input
                    type="date"
                    value={crNeededBy}
                    onChange={(e) => setCrNeededBy(e.target.value)}
                    className="w-full bg-[#080A0F] border border-white/15 rounded-xl px-3 py-2"
                  />
                </label>
              </div>

              {/* Reference Media */}
              <div className="flex flex-wrap gap-2 pt-2">
                <label className="px-3 py-2 rounded-lg bg-white/10 hover:bg-white/20 cursor-pointer flex items-center gap-1.5">
                  <Camera className="w-4 h-4 text-[#D6AF37]" /> Take Photo
                  <input
                    type="file"
                    accept="image/*"
                    capture="environment"
                    className="hidden"
                    onChange={async (e) => {
                      const f = e.target.files?.[0];
                      if (!f) return;
                      const comp = await compressImageFileToDataUrl(f, 1280, 0.82);
                      const res = await uploadMediaWithProgress({
                        fileOrBlob: comp.blob,
                        contentType: 'image/jpeg',
                        storagePath: `marketplace_media/${user.id}/custom_requests/${Date.now()}_${f.name.replace(/\.[^.]+$/, '')}.jpg`,
                        fallbackCompressedDataUrl: comp.dataUrl,
                      });
                      setCrPhotos((p) => [...p, res.url]);
                      e.target.value = '';
                    }}
                  />
                </label>
                <label className="px-3 py-2 rounded-lg bg-white/10 hover:bg-white/20 cursor-pointer flex items-center gap-1.5">
                  <ImagePlus className="w-4 h-4 text-[#D6AF37]" /> Reference Photos ({crPhotos.length})
                  <input
                    type="file"
                    accept="image/*"
                    multiple
                    className="hidden"
                    onChange={async (e) => {
                      for (const f of Array.from(e.target.files || [])) {
                        const comp = await compressImageFileToDataUrl(f, 1280, 0.82);
                        const res = await uploadMediaWithProgress({
                          fileOrBlob: comp.blob,
                          contentType: 'image/jpeg',
                          storagePath: `marketplace_media/${user.id}/custom_requests/${Date.now()}_${f.name.replace(/\.[^.]+$/, '')}.jpg`,
                          fallbackCompressedDataUrl: comp.dataUrl,
                        });
                        setCrPhotos((p) => [...p, res.url]);
                      }
                      e.target.value = '';
                    }}
                  />
                </label>
                <label className="px-3 py-2 rounded-lg bg-white/10 hover:bg-white/20 cursor-pointer flex items-center gap-1.5">
                  <FileText className="w-4 h-4 text-[#D6AF37]" /> Size Chart / PDF ({crFiles.length})
                  <input
                    type="file"
                    accept=".pdf,application/pdf,image/*"
                    className="hidden"
                    onChange={async (e) => {
                      const f = e.target.files?.[0];
                      if (!f) return;
                      let fileOrBlob: File | Blob = f;
                      let contentType = f.type || 'application/pdf';
                      let fallbackCompressedDataUrl: string | undefined;
                      if (f.type.startsWith('image/')) {
                        const comp = await compressImageFileToDataUrl(f, 1280, 0.82);
                        fileOrBlob = comp.blob;
                        contentType = 'image/jpeg';
                        fallbackCompressedDataUrl = comp.dataUrl;
                      }
                      const res = await uploadMediaWithProgress({
                        fileOrBlob,
                        contentType,
                        storagePath: `marketplace_media/${user.id}/custom_requests/${Date.now()}_${f.name}`,
                        fallbackCompressedDataUrl,
                      });
                      setCrFiles((prev) => [...prev, { name: f.name, url: res.url }]);
                      e.target.value = '';
                    }}
                  />
                </label>
              </div>

              {crPhotos.length > 0 && (
                <div className="flex gap-2 overflow-x-auto py-1">
                  {crPhotos.map((u, idx) => (
                    <img key={idx} src={u} alt="" className="w-16 h-16 rounded-lg object-cover border border-white/15" />
                  ))}
                </div>
              )}

              <div className="flex gap-2 pt-2">
                <button
                  type="button"
                  disabled={busyAction || !crTitle.trim() || !crDescription.trim()}
                  onClick={handleCreateCustomRequest}
                  className="px-5 py-2.5 rounded-xl bg-[#D6AF37] text-black font-extrabold disabled:opacity-50"
                >
                  {busyAction ? 'Sending...' : 'Submit Custom Request'}
                </button>
                <button
                  type="button"
                  onClick={() => setShowCustomForm(false)}
                  className="px-4 py-2.5 rounded-xl bg-white/10"
                >
                  Cancel
                </button>
              </div>
            </div>
          )}

          {/* Requests List */}
          <div className="space-y-3">
            {customRequests.map((cr) => (
              <div key={cr.id} className="bg-[#111827] border border-white/15 rounded-2xl p-4 space-y-2.5 text-xs">
                <div className="flex flex-wrap justify-between gap-2">
                  <div>
                    <span className="font-black text-[#F5D77F]">{cr.requestNumber}</span>
                    <span className="ml-2 px-2 py-0.5 rounded bg-white/10 font-bold">{cr.status}</span>
                    <h3 className="font-bold text-sm text-white mt-1">{cr.title}</h3>
                    <p className="text-slate-400">
                      Shop: {cr.shopName} • Qty: {cr.quantity} • Size: {cr.size}
                    </p>
                  </div>
                  {cr.budgetPkr && (
                    <span className="text-slate-300 font-semibold">Budget: Rs {cr.budgetPkr.toLocaleString()}</span>
                  )}
                </div>
                <p className="text-slate-300">{cr.designNotes}</p>

                {cr.status === 'QUOTED' && cr.shopResponse && (
                  <div className="p-3 rounded-xl bg-emerald-950/40 border border-emerald-500/40 space-y-2">
                    <div className="flex justify-between font-bold text-emerald-300">
                      <span>Shop Quote: Rs {cr.shopResponse.quotedTotalPkr.toLocaleString()}</span>
                      <span>Ready in: {cr.shopResponse.estimatedReadyDays}</span>
                    </div>
                    {cr.shopResponse.notes && <p className="text-slate-300">{cr.shopResponse.notes}</p>}
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => setAcceptQuoteReq(cr)}
                        className="px-3 py-1.5 rounded-lg bg-[#D6AF37] text-black font-bold"
                      >
                        Accept Quote & Confirm Order
                      </button>
                      <button
                        type="button"
                        onClick={() => respondCustomerToCustomQuote(cr, user, false)}
                        className="px-3 py-1.5 rounded-lg bg-red-600/70 text-white font-semibold"
                      >
                        Decline Quote
                      </button>
                    </div>
                  </div>
                )}

                {cr.rejectionReason && (
                  <p className="text-red-300">Shop Note: {cr.rejectionReason}</p>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* TAB 3: SAVED ADDRESSES */}
      {tab === 'addresses' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
          <div className="bg-[#111827] border border-white/15 rounded-2xl p-4 space-y-3">
            <h3 className="font-bold text-sm text-[#F5D77F] flex items-center gap-1.5">
              <MapPin className="w-4 h-4" /> Saved Delivery Addresses
            </h3>
            {profile?.addresses.length === 0 ? (
              <p className="text-slate-400">No saved delivery addresses yet.</p>
            ) : (
              profile?.addresses.map((a) => (
                <div key={a.id} className="p-3 rounded-xl bg-black/30 border border-white/10">
                  <div className="font-bold text-white">
                    {a.label} — {a.city}
                  </div>
                  <p className="text-slate-300">
                    {a.streetAddress} {a.landmark ? `(${a.landmark})` : ''}
                  </p>
                </div>
              ))
            )}
          </div>

          <div className="bg-[#111827] border border-white/15 rounded-2xl p-4 space-y-3">
            <h3 className="font-bold text-sm text-[#F5D77F] flex items-center gap-1.5">
              <Plus className="w-4 h-4" /> Add New Address
            </h3>
            <input
              type="text"
              placeholder="Label (Home, Office...)"
              value={addrLabel}
              onChange={(e) => setAddrLabel(e.target.value)}
              className="w-full bg-[#080A0F] border border-white/15 rounded-xl px-3 py-2"
            />
            <input
              type="text"
              placeholder="City *"
              value={addrCity}
              onChange={(e) => setAddrCity(e.target.value)}
              className="w-full bg-[#080A0F] border border-white/15 rounded-xl px-3 py-2"
            />
            <input
              type="text"
              placeholder="Area / Block"
              value={addrArea}
              onChange={(e) => setAddrArea(e.target.value)}
              className="w-full bg-[#080A0F] border border-white/15 rounded-xl px-3 py-2"
            />
            <input
              type="text"
              placeholder="Complete Street Address *"
              value={addrFull}
              onChange={(e) => setAddrFull(e.target.value)}
              className="w-full bg-[#080A0F] border border-white/15 rounded-xl px-3 py-2"
            />
            <button
              type="button"
              onClick={handleAddAddress}
              className="w-full py-2.5 rounded-xl bg-[#D6AF37] text-black font-extrabold"
            >
              Save Address
            </button>
          </div>
        </div>
      )}

      {/* Locked Confirmation Snapshot Viewer Modal */}
      {snapshotOrder?.confirmationSnapshot && (
        <div className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4">
          <div className="bg-[#111827] border border-[#D6AF37]/40 rounded-2xl max-w-lg w-full p-5 space-y-3 text-xs max-h-[85vh] overflow-y-auto">
            <div className="flex justify-between items-center border-b border-white/10 pb-2">
              <h3 className="font-bold text-sm text-[#F5D77F] flex items-center gap-1.5">
                <Lock className="w-4 h-4" /> Immutable Order Snapshot ({snapshotOrder.orderNumber})
              </h3>
              <button onClick={() => setSnapshotOrder(null)}>
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="space-y-1 text-slate-300">
              <p>Accepted By: <strong className="text-white">{snapshotOrder.confirmationSnapshot.acceptedByName}</strong></p>
              <p>Timestamp (PKT): <strong className="text-white">{snapshotOrder.confirmationSnapshot.acceptedAtPkt}</strong></p>
              <p>Payment Method: <strong className="text-white">{snapshotOrder.confirmationSnapshot.paymentMethod}</strong></p>
            </div>
            <div className="space-y-1.5 bg-black/40 rounded-xl p-3 border border-white/10">
              {snapshotOrder.confirmationSnapshot.items.map((it, idx) => (
                <div key={idx} className="flex justify-between">
                  <span>{it.productName} ({[it.color, it.size].filter(Boolean).join('/')}) ×{it.quantity}</span>
                  <strong>Rs {it.lineFinalTotal.toLocaleString()}</strong>
                </div>
              ))}
            </div>
            <div className="flex justify-between font-black text-sm text-[#F5D77F]">
              <span>Locked Grand Total:</span>
              <span>Rs {snapshotOrder.confirmationSnapshot.totalPayablePkr.toLocaleString()}</span>
            </div>
          </div>
        </div>
      )}

      {/* Cancel Order Modal */}
      {cancelOrder && (
        <div className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4">
          <div className="bg-[#111827] border border-rose-500/40 rounded-2xl max-w-md w-full p-5 space-y-3 text-xs">
            <div className="flex justify-between items-center">
              <h3 className="font-bold text-sm text-rose-300">
                Cancel Order ({cancelOrder.orderNumber})
              </h3>
              <button onClick={() => setCancelOrder(null)}>
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-slate-300">
              {normalizeOrderStatus(cancelOrder.status) === 'Pending' && !cancelOrder.orderLocked
                ? 'This order has not been locked yet and will be cancelled immediately.'
                : 'This order is already confirmed/locked. Your cancellation request will be sent to the shop & admin for approval.'}
            </p>
            <textarea
              rows={3}
              placeholder="Reason for cancellation (required) *"
              value={cancelReason}
              onChange={(e) => setCancelReason(e.target.value)}
              className="w-full bg-[#080A0F] border border-white/15 rounded-xl px-3 py-2"
            />
            <button
              type="button"
              disabled={busyAction || cancelReason.trim().length < 4}
              onClick={() => void handleCancelSubmit()}
              className="w-full py-2.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white font-extrabold disabled:opacity-50"
            >
              {busyAction ? 'Processing...' : 'Confirm Cancellation'}
            </button>
          </div>
        </div>
      )}

      {/* Payment Proof Modal */}
      {proofOrder && (
        <div className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4">
          <div className="bg-[#111827] border border-[#D6AF37]/40 rounded-2xl max-w-md w-full p-5 space-y-3 text-xs">
            <div className="flex justify-between items-center">
              <h3 className="font-bold text-sm text-[#F5D77F]">
                Upload Payment Proof ({proofOrder.orderNumber})
              </h3>
              <button onClick={() => setProofOrder(null)}>
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-2.5 rounded-xl bg-black/40 border border-[#D6AF37]/30 text-[11px] text-[#F5D77F]">
              Payment Method: <strong>Easypaisa</strong> • Number: <strong className="font-mono text-white">03028808901</strong> • Account Name: <strong className="text-white">Hassan Ayoub</strong>
            </div>
            <input
              type="text"
              placeholder="Transaction ID *"
              value={txIdInput}
              onChange={(e) => setTxIdInput(e.target.value)}
              className="w-full bg-[#080A0F] border border-white/15 rounded-xl px-3 py-2"
            />
            <input
              type="text"
              placeholder="Sender Mobile / Account *"
              value={senderInput}
              onChange={(e) => setSenderInput(e.target.value)}
              className="w-full bg-[#080A0F] border border-white/15 rounded-xl px-3 py-2"
            />
            <label className="block px-3 py-2.5 rounded-xl bg-white/10 hover:bg-white/20 cursor-pointer text-center font-semibold">
              {proofUrlInput ? 'Screenshot Uploaded ✓' : 'Select Payment Screenshot *'}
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
                    storagePath: `marketplace_media/${user.id}/payment_proofs/${Date.now()}_${f.name.replace(/\.[^.]+$/, '')}.jpg`,
                    fallbackCompressedDataUrl: comp.dataUrl,
                  });
                  setProofUrlInput(res.url);
                }}
              />
            </label>
            <button
              type="button"
              disabled={busyAction || !txIdInput.trim() || !proofUrlInput}
              onClick={handleSubmitProof}
              className="w-full py-2.5 rounded-xl bg-[#D6AF37] text-black font-extrabold disabled:opacity-50"
            >
              {busyAction ? 'Submitting...' : 'Submit for Shop Verification'}
            </button>
          </div>
        </div>
      )}

      {/* Return / Exchange Modal */}
      {returnOrder && (
        <div className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4">
          <div className="bg-[#111827] border border-[#D6AF37]/40 rounded-2xl max-w-md w-full p-5 space-y-3 text-xs">
            <div className="flex justify-between items-center">
              <h3 className="font-bold text-sm text-[#F5D77F]">
                Return / Exchange ({returnOrder.orderNumber})
              </h3>
              <button onClick={() => setReturnOrder(null)}>
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-2">
              {(['return', 'exchange'] as const).map((tp) => (
                <button
                  key={tp}
                  type="button"
                  onClick={() => setReturnType(tp)}
                  className={`py-2 rounded-lg font-bold capitalize ${
                    returnType === tp ? 'bg-[#D6AF37] text-black' : 'bg-white/10'
                  }`}
                >
                  {tp}
                </button>
              ))}
            </div>
            <input
              type="text"
              placeholder="Reason (Wrong size, defective stitching, color mismatch...) *"
              value={returnReason}
              onChange={(e) => setReturnReason(e.target.value)}
              className="w-full bg-[#080A0F] border border-white/15 rounded-xl px-3 py-2"
            />
            <textarea
              rows={2}
              placeholder="Additional notes"
              value={returnNotes}
              onChange={(e) => setReturnNotes(e.target.value)}
              className="w-full bg-[#080A0F] border border-white/15 rounded-xl px-3 py-2"
            />
            <label className="block px-3 py-2 rounded-xl bg-white/10 hover:bg-white/20 cursor-pointer text-center">
              Upload Evidence Photos ({returnPhotos.length})
              <input
                type="file"
                accept="image/*"
                multiple
                className="hidden"
                onChange={async (e) => {
                  for (const f of Array.from(e.target.files || [])) {
                    const comp = await compressImageFileToDataUrl(f, 1280, 0.82);
                    const res = await uploadMediaWithProgress({
                      fileOrBlob: comp.blob,
                      contentType: 'image/jpeg',
                      storagePath: `marketplace_media/${user.id}/returns/${Date.now()}_${f.name.replace(/\.[^.]+$/, '')}.jpg`,
                      fallbackCompressedDataUrl: comp.dataUrl,
                    });
                    setReturnPhotos((p) => [...p, res.url]);
                  }
                }}
              />
            </label>
            <button
              type="button"
              disabled={busyAction || !returnReason.trim()}
              onClick={handleSubmitReturn}
              className="w-full py-2.5 rounded-xl bg-[#D6AF37] text-black font-extrabold disabled:opacity-50"
            >
              {busyAction ? 'Submitting...' : 'Submit Return / Exchange Request'}
            </button>
          </div>
        </div>
      )}

      {/* Review Modal */}
      {reviewOrder && (
        <div className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4">
          <div className="bg-[#111827] border border-[#D6AF37]/40 rounded-2xl max-w-md w-full p-5 space-y-3 text-xs">
            <div className="flex justify-between items-center">
              <h3 className="font-bold text-sm text-[#F5D77F]">Review {reviewOrder.shopName}</h3>
              <button onClick={() => setReviewOrder(null)}>
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex gap-2">
              {[1, 2, 3, 4, 5].map((n) => (
                <button
                  key={n}
                  type="button"
                  onClick={() => setReviewRating(n)}
                  className={`p-2 rounded-lg ${
                    reviewRating >= n ? 'text-[#D6AF37]' : 'text-slate-600'
                  }`}
                >
                  <Star className="w-5 h-5 fill-current" />
                </button>
              ))}
            </div>
            <textarea
              rows={3}
              placeholder="Share your honest experience with fabric quality & stitching..."
              value={reviewComment}
              onChange={(e) => setReviewComment(e.target.value)}
              className="w-full bg-[#080A0F] border border-white/15 rounded-xl px-3 py-2"
            />
            <button
              type="button"
              disabled={!reviewComment.trim()}
              onClick={async () => {
                await submitVerifiedReview(user, reviewOrder, {
                  productId: reviewOrder.items[0]?.productId,
                  productName: reviewOrder.items[0]?.productName,
                  rating: reviewRating,
                  comment: reviewComment,
                });
                setReviewOrder(null);
                setReviewComment('');
                notify('Thank you! Your verified buyer review is live.');
              }}
              className="w-full py-2.5 rounded-xl bg-[#D6AF37] text-black font-extrabold"
            >
              Publish Verified Review
            </button>
          </div>
        </div>
      )}

      {/* Accept Quote Modal */}
      {acceptQuoteReq && (
        <div className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4">
          <div className="bg-[#111827] border border-[#D6AF37]/40 rounded-2xl max-w-md w-full p-5 space-y-3 text-xs">
            <div className="flex justify-between items-center">
              <h3 className="font-bold text-sm text-[#F5D77F]">Confirm Custom Order</h3>
              <button onClick={() => setAcceptQuoteReq(null)}>
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-slate-300">
              Total Quote: Rs {acceptQuoteReq.shopResponse?.quotedTotalPkr.toLocaleString()} + Delivery Rs{' '}
              {(quoteFulfillment === 'pickup'
                ? 0
                : acceptQuoteReq.shopResponse?.deliveryChargePkr || 0
              ).toLocaleString()}
            </p>
            <select
              value={quoteFulfillment}
              onChange={(e) => setQuoteFulfillment(e.target.value as 'delivery' | 'pickup')}
              className="w-full bg-[#080A0F] border border-white/15 rounded-xl px-3 py-2"
            >
              <option value="delivery">Home Delivery</option>
              <option value="pickup">Shop Pickup</option>
            </select>
            <select
              value={quotePaymentMethod}
              onChange={(e) => setQuotePaymentMethod(e.target.value as OrderPaymentMethod)}
              className="w-full bg-[#080A0F] border border-white/15 rounded-xl px-3 py-2"
            >
              <option value="Easypaisa">Easypaisa (03028808901 • Hassan Ayoub)</option>
              <option value="COD">Cash on Delivery (COD)</option>
            </select>
            {quotePaymentMethod !== 'COD' && (
              <div className="p-2.5 rounded-xl bg-black/40 border border-[#D6AF37]/30 text-[11px] text-[#F5D77F]">
                Pay via <strong>Easypaisa</strong> • Number: <strong className="font-mono text-white">03028808901</strong> • Account Name: <strong className="text-white">Hassan Ayoub</strong>
              </div>
            )}
            <button
              type="button"
              onClick={async () => {
                const def = profile?.addresses[0];
                await respondCustomerToCustomQuote(
                  acceptQuoteReq,
                  user,
                  true,
                  {
                    recipientName: user.name,
                    phone: user.phone || '',
                    city: def?.city || profile?.city || 'Pakistan',
                    streetAddress: def?.streetAddress || 'Shop Pickup',
                  },
                  quoteFulfillment,
                  quotePaymentMethod
                );
                setAcceptQuoteReq(null);
                setTab('orders');
                notify('Custom quote accepted & converted into a confirmed order!');
              }}
              className="w-full py-2.5 rounded-xl bg-[#D6AF37] text-black font-extrabold"
            >
              Confirm Custom Order
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
