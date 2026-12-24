import React, { useEffect, useMemo, useState } from 'react';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  ExternalLink,
  Flag,
  Heart,
  QrCode,
  ShieldCheck,
  ShoppingBag,
  Star,
  Store,
  Video,
  X,
} from 'lucide-react';
import { buildCustomerPublicShopUrl, reportMarketplaceReview } from '../lib/marketplaceOps';
import { generatePromotionalPosterPng } from '../lib/printerAndPoster';
import { renderQrSvg } from '../lib/qrCode';
import type {
  MarketplaceOffer,
  MarketplaceProductRecord,
  MarketplaceReview,
  MarketplaceShopProfile,
  ProductVariant,
  User,
} from '../types';

interface ProductPublicDetailModalProps {
  product: MarketplaceProductRecord | null;
  shop?: MarketplaceShopProfile | null;
  shopOffers?: MarketplaceOffer[];
  reviews?: MarketplaceReview[];
  currentUser?: User | null;
  isWishlisted?: boolean;
  onToggleWishlist?: (productId: string) => void;
  onClose: () => void;
  onAddToCart: (product: MarketplaceProductRecord, qty: number, variant?: ProductVariant) => void;
  onVisitShop?: (shopId: string) => void;
}

export const ProductPublicDetailModal: React.FC<ProductPublicDetailModalProps> = ({
  product,
  shop,
  shopOffers = [],
  reviews = [],
  currentUser = null,
  isWishlisted = false,
  onToggleWishlist,
  onClose,
  onAddToCart,
  onVisitShop,
}) => {
  const [activeMediaIndex, setActiveMediaIndex] = useState(0);
  const [selectedVariantId, setSelectedVariantId] = useState<string>('');
  const [qty, setQty] = useState(1);
  const [showQrModal, setShowQrModal] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [generatingPoster, setGeneratingPoster] = useState(false);
  const [reportingReviewId, setReportingReviewId] = useState<string | null>(null);
  const [reportReason, setReportReason] = useState('');
  const [reportMsg, setReportMsg] = useState('');

  useEffect(() => {
    setActiveMediaIndex(0);
    setQty(1);
    setReportingReviewId(null);
    setReportReason('');
    setReportMsg('');
    if (product?.variants && product.variants.length > 0) {
      const firstAvail = product.variants.find((v) => v.quantity > 0) || product.variants[0];
      setSelectedVariantId(firstAvail.id);
    } else {
      setSelectedVariantId('');
    }
  }, [product?.id]);

  const mediaGallery = useMemo(() => {
    if (!product) return [];
    const items: Array<{ type: 'photo' | 'video'; url: string; caption?: string; poster?: string }> = [];
    for (const p of product.photos || []) {
      items.push({ type: 'photo', url: p.url, caption: p.caption });
    }
    if (items.length === 0 && product.imageUrl) {
      items.push({ type: 'photo', url: product.imageUrl });
    }
    for (const v of product.videos || []) {
      items.push({ type: 'video', url: v.url, caption: v.caption, poster: v.thumbnailUrl });
    }
    return items;
  }, [product]);

  if (!product) return null;

  const selectedVariant = product.variants?.find((v) => v.id === selectedVariantId);
  const effectiveStock = selectedVariant ? selectedVariant.quantity : product.quantity;
  const variantPrice = selectedVariant
    ? selectedVariant.discountedPrice || selectedVariant.sellingPrice
    : 0;
  const effectivePrice = variantPrice > 0 ? variantPrice : product.finalSellingPrice;
  const stockLevelLabel =
    effectiveStock <= 0 ? 'OUT OF STOCK' : effectiveStock <= (product.minStockLevel || 5) ? 'LOW STOCK' : 'IN STOCK';

  const shareUrl = `${buildCustomerPublicShopUrl(shop?.shopCode || product.shopCode || product.shopId)}&product=${encodeURIComponent(product.id)}`;
  const qrSvg = renderQrSvg(shareUrl);

  const activeOffer = shopOffers.find((o) => {
    if (!o.active) return false;
    const now = Date.now();
    if (o.startsAtUtc && now < Date.parse(o.startsAtUtc)) return false;
    if (o.endsAtUtc && now > Date.parse(o.endsAtUtc)) return false;
    return !o.targetProductIds?.length || o.targetProductIds.includes(product.id);
  });

  const handleCopyShareLink = async () => {
    await navigator.clipboard?.writeText(shareUrl).catch(() => {});
    setCopiedLink(true);
    setTimeout(() => setCopiedLink(false), 1800);
  };

  const handleDownloadPoster = async () => {
    setGeneratingPoster(true);
    try {
      const pngUrl = await generatePromotionalPosterPng({
        shop: {
          name: shop?.name || product.shopName,
          shopCode: shop?.shopCode || product.shopCode,
          city: shop?.city || product.shopCity || '',
          phone: shop?.phone || '',
          logoUrl: shop?.logoUrl || '/logo-192.webp',
        },
        product,
        offerBadge: activeOffer?.title,
        shareUrl,
      });
      if (pngUrl) {
        const a = document.createElement('a');
        a.href = pngUrl;
        a.download = `${product.name.replace(/[^a-zA-Z0-9]+/g, '_')}_Poster.png`;
        a.click();
      }
    } finally {
      setGeneratingPoster(false);
    }
  };

  const productReviews = reviews.filter(
    (r) =>
      r.moderationStatus !== 'hidden' &&
      (r.productId === product.id || (!r.productId && r.shopId === product.shopId))
  );

  const currentMedia = mediaGallery[activeMediaIndex];

  const handleReportReviewSubmit = async (rev: MarketplaceReview) => {
    if (!currentUser || !reportReason.trim()) return;
    try {
      await reportMarketplaceReview(rev, currentUser, reportReason);
      setReportingReviewId(null);
      setReportReason('');
      setReportMsg('Review reported to Platform Admin for moderation.');
      setTimeout(() => setReportMsg(''), 3500);
    } catch (err) {
      setReportMsg(err instanceof Error ? err.message : 'Unable to report review.');
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm overflow-y-auto p-3 sm:p-6 flex items-start justify-center">
      <div className="bg-[#0B0F19] border border-[#D6AF37]/30 rounded-2xl w-full max-w-4xl overflow-hidden shadow-2xl text-white my-4">
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-white/10 bg-[#111827]">
          <div className="flex items-center gap-2 min-w-0">
            <Store className="w-4 h-4 text-[#D6AF37] shrink-0" />
            <span className="text-sm font-bold text-[#F5D77F] truncate">{product.shopName}</span>
            {product.shopCity && <span className="text-xs text-slate-400">({product.shopCity})</span>}
          </div>
          <div className="flex items-center gap-2">
            {onToggleWishlist && (
              <button
                type="button"
                onClick={() => onToggleWishlist(product.id)}
                className={`p-1.5 rounded-lg border text-xs flex items-center gap-1 ${
                  isWishlisted
                    ? 'bg-rose-500/20 border-rose-400/50 text-rose-300'
                    : 'bg-white/5 border-white/10 text-slate-300 hover:text-white'
                }`}
                aria-label={isWishlisted ? 'Remove from saved wishlist' : 'Save to wishlist'}
              >
                <Heart className={`w-4 h-4 ${isWishlisted ? 'fill-current' : ''}`} />
                <span className="hidden sm:inline">{isWishlisted ? 'Saved' : 'Save'}</span>
              </button>
            )}
            <button
              onClick={onClose}
              className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/10"
              aria-label="Close product modal"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-12 gap-6 p-5">
          {/* Media Gallery */}
          <div className="md:col-span-6 space-y-3">
            <div className="relative aspect-square rounded-2xl bg-[#070A12] border border-white/10 overflow-hidden flex items-center justify-center">
              {currentMedia ? (
                currentMedia.type === 'video' ? (
                  <video
                    src={currentMedia.url}
                    poster={currentMedia.poster}
                    controls
                    playsInline
                    className="w-full h-full object-contain"
                  />
                ) : (
                  <img src={currentMedia.url} alt={product.name} className="w-full h-full object-contain" />
                )
              ) : (
                <div className="text-center text-slate-500 text-xs">No product photo</div>
              )}

              {mediaGallery.length > 1 && (
                <>
                  <button
                    type="button"
                    onClick={() =>
                      setActiveMediaIndex((prev) => (prev - 1 + mediaGallery.length) % mediaGallery.length)
                    }
                    className="absolute left-2 top-1/2 -translate-y-1/2 p-1.5 rounded-full bg-black/70 text-white hover:bg-black"
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveMediaIndex((prev) => (prev + 1) % mediaGallery.length)}
                    className="absolute right-2 top-1/2 -translate-y-1/2 p-1.5 rounded-full bg-black/70 text-white hover:bg-black"
                  >
                    <ChevronRight className="w-4 h-4" />
                  </button>
                </>
              )}

              {activeOffer && (
                <span className="absolute top-3 left-3 px-2.5 py-1 rounded-md bg-[#D6AF37] text-black text-xs font-extrabold shadow">
                  {activeOffer.title}
                </span>
              )}
            </div>

            {mediaGallery.length > 1 && (
              <div className="flex gap-2 overflow-x-auto pb-1">
                {mediaGallery.map((m, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => setActiveMediaIndex(idx)}
                    className={`relative w-16 h-16 rounded-lg overflow-hidden border-2 shrink-0 ${
                      idx === activeMediaIndex ? 'border-[#D6AF37]' : 'border-white/10 opacity-70'
                    }`}
                  >
                    {m.type === 'video' ? (
                      <div className="w-full h-full bg-slate-900 flex items-center justify-center">
                        <Video className="w-5 h-5 text-[#D6AF37]" />
                      </div>
                    ) : (
                      <img src={m.url} alt="" className="w-full h-full object-cover" />
                    )}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Info & Variants */}
          <div className="md:col-span-6 space-y-4">
            <div>
              <div className="flex flex-wrap items-center gap-2 mb-1.5">
                <span className="text-[11px] px-2 py-0.5 rounded bg-white/10 text-slate-300">
                  {product.category}
                </span>
                {product.genderAudience && (
                  <span className="text-[11px] px-2 py-0.5 rounded bg-[#D6AF37]/15 text-[#F5D77F] font-semibold">
                    {product.genderAudience}
                  </span>
                )}
                {(product.fabric || product.material) && (
                  <span className="text-[11px] px-2 py-0.5 rounded bg-white/10 text-slate-300">
                    {product.fabric || product.material}
                  </span>
                )}
                <span
                  className={`text-[11px] px-2 py-0.5 rounded font-bold ${
                    effectiveStock <= 0
                      ? 'bg-red-500/20 text-red-300'
                      : effectiveStock <= (product.minStockLevel || 5)
                        ? 'bg-amber-500/20 text-amber-300'
                        : 'bg-emerald-500/20 text-emerald-300'
                  }`}
                >
                  {stockLevelLabel} ({effectiveStock} {product.unit || 'pcs'})
                </span>
              </div>
              <h1 className="text-xl font-extrabold text-white">{product.name}</h1>
              {product.urduName && <p className="text-sm text-[#F5D77F] mt-0.5">{product.urduName}</p>}
              <p className="text-xs text-slate-400 mt-1">
                Code: {selectedVariant?.sku || product.productCode} • Brand: {product.brandName || product.shopName}
              </p>
            </div>

            <div className="flex items-baseline gap-3">
              <span className="text-2xl font-black text-[#F5D77F]">
                Rs {effectivePrice.toLocaleString()}
              </span>
              {product.regularSellingPrice > effectivePrice && (
                <span className="text-sm line-through text-slate-500">
                  Rs {product.regularSellingPrice.toLocaleString()}
                </span>
              )}
            </div>

            {product.description && (
              <p className="text-xs text-slate-300 leading-relaxed bg-white/5 rounded-xl p-3 border border-white/10">
                {product.description}
              </p>
            )}

            {/* Variant Selection (Never mixes stock across color/design/size) */}
            {product.variants && product.variants.length > 0 ? (
              <div className="space-y-2">
                <span className="text-xs font-bold text-slate-300">Select Color / Design / Size:</span>
                <div className="grid grid-cols-2 gap-2">
                  {product.variants.map((v) => (
                    <button
                      key={v.id}
                      type="button"
                      disabled={v.quantity <= 0}
                      onClick={() => {
                        setSelectedVariantId(v.id);
                        setQty(1);
                      }}
                      className={`p-2 rounded-xl border text-left text-xs transition ${
                        selectedVariantId === v.id
                          ? 'border-[#D6AF37] bg-[#D6AF37]/15 text-white'
                          : 'border-white/10 bg-white/5 text-slate-300 hover:bg-white/10'
                      } ${v.quantity <= 0 ? 'opacity-40 cursor-not-allowed' : ''}`}
                    >
                      <div className="font-bold truncate">
                        {v.color} • Size {v.size}
                      </div>
                      <div className="text-[10px] text-slate-400">
                        {v.design ? `${v.design} • ` : ''}
                        {v.quantity > 0 ? `${v.quantity} left` : 'Out of Stock'}
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-3 gap-2 text-xs">
                <div className="bg-white/5 rounded-lg p-2 border border-white/10">
                  <span className="text-[10px] text-slate-400 block">Color</span>
                  <span className="font-semibold">{product.color || 'Standard'}</span>
                </div>
                <div className="bg-white/5 rounded-lg p-2 border border-white/10">
                  <span className="text-[10px] text-slate-400 block">Size</span>
                  <span className="font-semibold">{product.size || 'Free / Standard'}</span>
                </div>
                <div className="bg-white/5 rounded-lg p-2 border border-white/10">
                  <span className="text-[10px] text-slate-400 block">Design</span>
                  <span className="font-semibold">{product.design || product.quality || 'Classic'}</span>
                </div>
              </div>
            )}

            {/* Quantity & Add to Cart */}
            <div className="flex items-center gap-3 pt-1">
              <div className="flex items-center border border-white/15 rounded-xl bg-black/40">
                <button
                  type="button"
                  onClick={() => setQty((q) => Math.max(1, q - 1))}
                  className="px-3 py-2 text-sm font-bold hover:text-[#D6AF37]"
                >
                  -
                </button>
                <span className="px-3 text-sm font-bold">{qty}</span>
                <button
                  type="button"
                  onClick={() => setQty((q) => Math.min(Math.max(1, effectiveStock), q + 1))}
                  className="px-3 py-2 text-sm font-bold hover:text-[#D6AF37]"
                >
                  +
                </button>
              </div>
              <button
                type="button"
                disabled={effectiveStock <= 0}
                onClick={() => {
                  onAddToCart(product, qty, selectedVariant);
                  onClose();
                }}
                className="flex-1 py-3 rounded-xl bg-[#D6AF37] hover:bg-[#e0ba45] text-black font-extrabold text-sm flex items-center justify-center gap-2 disabled:opacity-40"
              >
                <ShoppingBag className="w-4 h-4" />
                {effectiveStock <= 0 ? 'Out of Stock' : 'Add to Cart'}
              </button>
            </div>

            {/* Shop Policy & Actions (No direct shopkeeper P2P WhatsApp chat) */}
            <div className="bg-white/5 border border-white/10 rounded-xl p-3 space-y-2 text-xs">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-1.5 text-emerald-300 font-semibold">
                  <ShieldCheck className="w-4 h-4" />
                  <span>
                    {shop?.returnPolicy?.returnsAllowed
                      ? `${shop.returnPolicy.returnDays}-Day Return & Exchange Policy`
                      : 'Shop Verified Catalog'}
                  </span>
                </div>
                {onVisitShop && (
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onVisitShop(product.shopId);
                    }}
                    className="text-[#D6AF37] hover:underline font-bold flex items-center gap-1"
                  >
                    Visit Shop <ExternalLink className="w-3 h-3" />
                  </button>
                )}
              </div>

              <div className="flex flex-wrap gap-2 pt-1">
                <button
                  type="button"
                  onClick={handleCopyShareLink}
                  className="px-2.5 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 flex items-center gap-1"
                >
                  {copiedLink ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                  {copiedLink ? 'Copied!' : 'Copy Link'}
                </button>
                <button
                  type="button"
                  onClick={() => setShowQrModal((s) => !s)}
                  className="px-2.5 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 flex items-center gap-1"
                >
                  <QrCode className="w-3.5 h-3.5" /> QR Code
                </button>
                <button
                  type="button"
                  disabled={generatingPoster}
                  onClick={handleDownloadPoster}
                  className="px-2.5 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 flex items-center gap-1"
                >
                  <Download className="w-3.5 h-3.5" /> {generatingPoster ? 'Creating...' : 'Promo Poster'}
                </button>
              </div>

              {showQrModal && (
                <div className="mt-2 p-3 rounded-xl bg-white text-black flex flex-col items-center gap-2">
                  <img
                    src={`data:image/svg+xml;utf8,${encodeURIComponent(qrSvg)}`}
                    alt={`QR code for ${product.name}`}
                    className="w-36 h-36 object-contain"
                  />
                  <p className="text-[11px] font-bold">Scan to view {product.name}</p>
                </div>
              )}
            </div>

            {reportMsg && (
              <div className="p-2 rounded-lg bg-emerald-500/15 border border-emerald-500/30 text-[11px] text-emerald-200">
                {reportMsg}
              </div>
            )}

            {/* Verified Buyer Reviews */}
            {productReviews.length > 0 && (
              <div className="space-y-2 pt-1">
                <h4 className="text-xs font-bold text-[#F5D77F]">
                  Verified Buyer Reviews ({productReviews.length})
                </h4>
                <div className="max-h-44 overflow-y-auto space-y-2 pr-1">
                  {productReviews.map((rev) => (
                    <div key={rev.id} className="bg-white/5 border border-white/10 rounded-lg p-2.5 text-xs space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-white">{rev.customerName}</span>
                        <div className="flex items-center gap-2">
                          <span className="flex items-center gap-0.5 text-[#D6AF37]">
                            <Star className="w-3.5 h-3.5 fill-current" /> {rev.rating}/5
                          </span>
                          {currentUser && !rev.reported && (
                            <button
                              type="button"
                              onClick={() => {
                                setReportingReviewId(reportingReviewId === rev.id ? null : rev.id);
                                setReportReason('');
                              }}
                              className="text-[10px] text-slate-400 hover:text-rose-300 flex items-center gap-0.5"
                            >
                              <Flag className="w-3 h-3" /> Report
                            </button>
                          )}
                        </div>
                      </div>
                      <p className="text-slate-300">{rev.comment}</p>
                      {rev.shopReply && (
                        <p className="text-[11px] text-emerald-300 pl-2 border-l-2 border-emerald-500">
                          Shop Reply: {rev.shopReply}
                        </p>
                      )}
                      {reportingReviewId === rev.id && (
                        <div className="pt-1.5 flex gap-1.5">
                          <input
                            type="text"
                            placeholder="Reason for reporting..."
                            value={reportReason}
                            onChange={(e) => setReportReason(e.target.value)}
                            className="flex-1 bg-black/50 border border-white/15 rounded px-2 py-1 text-[11px]"
                          />
                          <button
                            type="button"
                            onClick={() => void handleReportReviewSubmit(rev)}
                            className="px-2 py-1 rounded bg-rose-600 text-white text-[11px] font-bold"
                          >
                            Send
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
      </div>
    </div>
  );
};
