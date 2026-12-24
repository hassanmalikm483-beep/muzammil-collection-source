import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  BadgePercent,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Filter,
  Heart,
  HelpCircle,
  Loader2,
  MapPin,
  Package,
  QrCode,
  Search,
  Send,
  Shirt,
  ShoppingBag,
  Sparkles,
  Star,
  Store,
  Tag,
  Trash2,
  Truck,
  Upload,
  UserPlus,
  X,
} from 'lucide-react';
import { collection, getDocs, limit, query } from 'firebase/firestore';
import { auth, db } from '../lib/firebase';
import { compressImageFileToDataUrl, uploadMediaWithProgress } from '../lib/mediaUpload';
import {
  buildCustomerPublicShopUrl,
  evaluateShopOffersForItems,
  fetchApprovedMarketplaceShops,
  fetchCustomerProfile,
  fetchMarketplaceOffers,
  fetchPublicMarketplaceProducts,
  placeMultiShopOrders,
  toggleCustomerWishlistProduct,
  type ShopCheckoutSelection,
} from '../lib/marketplaceOps';
import { generatePromotionalPosterPng } from '../lib/printerAndPoster';
import { sortShopsWithPinnedFirst } from '../lib/feedbackAndPins';
import { BUSINESS_SHOP_CATEGORIES, getShopCategoryMeta } from '../lib/universalInventory';
import { renderQrSvg } from '../lib/qrCode';
import { ProductPublicDetailModal } from './ProductPublicDetailModal';
import { BismillahDuroodBanner } from './BismillahDuroodBanner';
import { ShareAppQuickButtons } from './ShareAppModal';
import type {
  CartItem,
  CustomerProfile,
  MarketplaceOffer,
  MarketplaceOrder,
  MarketplaceProductRecord,
  MarketplaceReview,
  MarketplaceShopProfile,
  OrderPaymentMethod,
  PageId,
  ProductVariant,
  User,
} from '../types';

interface PublicMarketplaceViewProps {
  currentUser: User | null;
  initialShopCodeOrId?: string;
  initialMode?: 'explore' | 'shops' | 'become-seller';
  initialReferralCode?: string;
  cartItems: CartItem[];
  onUpdateCart: (next: CartItem[]) => void;
  onOpenLoginModal: (
    mode?: 'customer' | 'owner' | 'register_customer' | 'register_shop',
    referralCode?: string
  ) => void;
  onNavigate?: (page: PageId) => void;
  onOpenCustomRequestForShop?: (shopId: string) => void;
}

export const PublicMarketplaceView: React.FC<PublicMarketplaceViewProps> = ({
  currentUser,
  initialShopCodeOrId = '',
  initialMode = 'explore',
  initialReferralCode = '',
  cartItems,
  onUpdateCart,
  onOpenLoginModal,
  onNavigate,
  onOpenCustomRequestForShop,
}) => {
  const [viewTab, setViewTab] = useState<'explore' | 'shops' | 'become-seller'>(initialMode);
  const [shops, setShops] = useState<MarketplaceShopProfile[]>([]);
  const [products, setProducts] = useState<MarketplaceProductRecord[]>([]);
  const [offers, setOffers] = useState<MarketplaceOffer[]>([]);
  const [reviews, setReviews] = useState<MarketplaceReview[]>([]);
  const [loading, setLoading] = useState(true);

  const [selectedShopId, setSelectedShopId] = useState<string>('');
  const [selectedProduct, setSelectedProduct] = useState<MarketplaceProductRecord | null>(null);

  // Filters & sorting
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('ALL');
  const [shopCategoryFilter, setShopCategoryFilter] = useState('ALL');
  const [genderFilter, setGenderFilter] = useState('ALL');
  const [fabricFilter, setFabricFilter] = useState('ALL');
  const [cityFilter, setCityFilter] = useState('ALL');
  const [colorFilter, setColorFilter] = useState('ALL');
  const [sizeFilter, setSizeFilter] = useState('ALL');
  const [minPriceFilter, setMinPriceFilter] = useState('');
  const [maxPriceFilter, setMaxPriceFilter] = useState('');
  const [inStockOnly, setInStockOnly] = useState(false);
  const [savedOnly, setSavedOnly] = useState(false);
  const [sortBy, setSortBy] = useState<'newest' | 'price_asc' | 'price_desc'>('newest');
  const [showFilters, setShowFilters] = useState(false);

  // Wishlist & Bilingual AI Q&A Drawer
  const [savedProductIds, setSavedProductIds] = useState<string[]>([]);
  const [aiDrawerOpen, setAiDrawerOpen] = useState(false);
  const [aiLang, setAiLang] = useState<'ur' | 'en'>('ur');
  const [aiPrompt, setAiPrompt] = useState('');
  const [aiAnswer, setAiAnswer] = useState('');
  const [aiBusy, setAiBusy] = useState(false);
  const [aiError, setAiError] = useState('');

  // Storefront sharing
  const [showShopQr, setShowShopQr] = useState(false);
  const [copiedShopUrl, setCopiedShopUrl] = useState(false);
  const [posterBusy, setPosterBusy] = useState(false);

  // Cart & Multi-Shop Checkout Drawer
  const [cartOpen, setCartOpen] = useState(false);
  const [customerProfile, setCustomerProfile] = useState<CustomerProfile | null>(null);
  const [perShopSel, setPerShopSel] = useState<Record<string, ShopCheckoutSelection>>({});
  const [addressFullName, setAddressFullName] = useState(currentUser?.name || '');
  const [addressPhone, setAddressPhone] = useState(currentUser?.phone || '');
  const [addressCity, setAddressCity] = useState('');
  const [addressArea, setAddressArea] = useState('');
  const [addressFull, setAddressFull] = useState('');
  const [proofUploadingShopId, setProofUploadingShopId] = useState<string | null>(null);
  const [placingOrders, setPlacingOrders] = useState(false);
  const [checkoutError, setCheckoutError] = useState('');
  const [placedOrders, setPlacedOrders] = useState<MarketplaceOrder[]>([]);
  const [clientRequestId, setClientRequestId] = useState(
    () => `req_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`
  );

  useEffect(() => {
    setViewTab(initialMode);
  }, [initialMode]);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      setLoading(true);
      try {
        const [sh, pr, of, revSnap] = await Promise.all([
          fetchApprovedMarketplaceShops(),
          fetchPublicMarketplaceProducts(),
          fetchMarketplaceOffers(),
          getDocs(query(collection(db, 'marketplace_reviews'), limit(250))).catch(() => null),
        ]);
        if (cancelled) return;
        setShops(sh);
        setProducts(pr);
        setOffers(of);
        if (revSnap) {
          setReviews(revSnap.docs.map((d) => d.data() as MarketplaceReview));
        }
        if (initialShopCodeOrId) {
          const clean = initialShopCodeOrId.trim().toLowerCase();
          const matched = sh.find(
            (s) => s.shopId.toLowerCase() === clean || s.shopCode.toLowerCase() === clean
          );
          if (matched) {
            setSelectedShopId(matched.shopId);
          }
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    void load();
    return () => {
      cancelled = true;
    };
  }, [initialShopCodeOrId]);

  useEffect(() => {
    if (!currentUser) return;
    setAddressFullName((prev) => prev || currentUser.name);
    setAddressPhone((prev) => prev || currentUser.phone || '');
    void fetchCustomerProfile(currentUser.id).then((prof) => {
      if (!prof) return;
      setCustomerProfile(prof);
      setSavedProductIds(Array.isArray(prof.savedProductIds) ? prof.savedProductIds : []);
      const def = prof.addresses.find((a) => a.isDefault) || prof.addresses[0];
      if (def) {
        setAddressFullName(def.recipientName || currentUser.name);
        setAddressPhone(def.phone || currentUser.phone || '');
        setAddressCity(def.city || prof.city || '');
        setAddressArea(def.landmark || '');
        setAddressFull(def.streetAddress || '');
      } else if (prof.city) {
        setAddressCity(prof.city);
      }
    });
  }, [currentUser?.id]);

  const shopsMap = useMemo(() => {
    const map = new Map<string, MarketplaceShopProfile>();
    for (const s of shops) map.set(s.shopId, s);
    return map;
  }, [shops]);

  const offersByShop = useMemo(() => {
    const map = new Map<string, MarketplaceOffer[]>();
    for (const o of offers) {
      const list = map.get(o.shopId) || [];
      list.push(o);
      map.set(o.shopId, list);
    }
    return map;
  }, [offers]);

  const categories = useMemo(
    () => Array.from(new Set(products.map((p) => p.category).filter(Boolean))).sort(),
    [products]
  );
  const cities = useMemo(
    () => Array.from(new Set(shops.map((s) => s.city).filter(Boolean))).sort(),
    [shops]
  );
  const colors = useMemo(
    () => Array.from(new Set(products.map((p) => p.color).filter(Boolean))).sort(),
    [products]
  );
  const sizes = useMemo(
    () => Array.from(new Set(products.map((p) => p.size).filter(Boolean))).sort(),
    [products]
  );

  const fabrics = useMemo(
    () => Array.from(new Set(products.map((p) => p.fabric || p.material || '').filter(Boolean))).sort(),
    [products]
  );

  const activeShop = selectedShopId ? shopsMap.get(selectedShopId) || null : null;

  const sortedPublicShops = useMemo(() => {
    const ordered = sortShopsWithPinnedFirst(shops);
    return ordered.filter((s) => {
      if (cityFilter !== 'ALL' && s.city !== cityFilter) return false;
      if (shopCategoryFilter !== 'ALL' && (s.shopCategory || 'clothing') !== shopCategoryFilter) {
        return false;
      }
      return true;
    });
  }, [shops, cityFilter, shopCategoryFilter]);

  const pinnedPublicShopsCount = useMemo(
    () => sortedPublicShops.filter((s) => s.isPinned === true).length,
    [sortedPublicShops]
  );

  const filteredProducts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const minP = minPriceFilter.trim() ? Math.max(0, Number(minPriceFilter) || 0) : null;
    const maxP = maxPriceFilter.trim() ? Math.max(0, Number(maxPriceFilter) || 0) : null;
    return products
      .filter((p) => {
        if (selectedShopId && p.shopId !== selectedShopId) return false;
        if (shopCategoryFilter !== 'ALL') {
          const shopRec = shopsMap.get(p.shopId);
          if ((shopRec?.shopCategory || 'clothing') !== shopCategoryFilter) return false;
        }
        if (categoryFilter !== 'ALL' && p.category !== categoryFilter) return false;
        if (genderFilter !== 'ALL' && (p.genderAudience || 'Unisex') !== genderFilter) return false;
        if (fabricFilter !== 'ALL' && (p.fabric || p.material || '') !== fabricFilter) return false;
        if (cityFilter !== 'ALL' && p.shopCity !== cityFilter) return false;
        if (colorFilter !== 'ALL' && p.color !== colorFilter) return false;
        if (sizeFilter !== 'ALL' && p.size !== sizeFilter) return false;
        if (inStockOnly && p.quantity <= 0) return false;
        if (savedOnly && !savedProductIds.includes(p.id)) return false;
        if (minP !== null && p.finalSellingPrice < minP) return false;
        if (maxP !== null && p.finalSellingPrice > maxP) return false;
        if (q) {
          const hay = `${p.name} ${p.urduName || ''} ${p.shopName} ${p.shopCity || ''} ${p.category} ${p.genderAudience || ''} ${p.color} ${p.fabric || p.material || ''} ${p.productCode}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => {
        if (sortBy === 'price_asc') return a.finalSellingPrice - b.finalSellingPrice;
        if (sortBy === 'price_desc') return b.finalSellingPrice - a.finalSellingPrice;
        return (b.updatedAtUtc || '').localeCompare(a.updatedAtUtc || '');
      });
  }, [
    products,
    selectedShopId,
    shopCategoryFilter,
    shopsMap,
    categoryFilter,
    genderFilter,
    fabricFilter,
    cityFilter,
    colorFilter,
    sizeFilter,
    minPriceFilter,
    maxPriceFilter,
    inStockOnly,
    savedOnly,
    savedProductIds,
    searchQuery,
    sortBy,
  ]);

  const handleToggleWishlist = async (productId: string) => {
    if (!currentUser) {
      onOpenLoginModal('customer');
      return;
    }
    try {
      const nextIds = await toggleCustomerWishlistProduct(currentUser, productId);
      setSavedProductIds(nextIds);
    } catch {
      // ignore transient error
    }
  };

  const handleAskShoppingAssistant = async () => {
    if (!aiPrompt.trim()) return;
    if (!currentUser) {
      onOpenLoginModal('customer');
      return;
    }
    setAiBusy(true);
    setAiError('');
    try {
      const token = auth.currentUser ? await auth.currentUser.getIdToken() : '';
      const resp = await fetch('/api/ai/assistant', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          mode: 'customer_qa',
          language: aiLang,
          prompt: aiPrompt.trim(),
          shopContext: activeShop
            ? {
                shopName: activeShop.name,
                city: activeShop.city,
                returnDays: activeShop.returnPolicy?.returnDays,
                codEnabled: activeShop.paymentConfig?.codEnabled !== false,
                deliveryChargePkr: activeShop.deliveryConfig?.deliveryChargePkr,
              }
            : { platform: 'MUZAMMIL COLLECTION', totalShops: shops.length },
          catalogSample: filteredProducts.slice(0, 10).map((p) => ({
            name: p.name,
            urduName: p.urduName,
            category: p.category,
            fabric: p.fabric || p.material,
            size: p.size,
            color: p.color,
            pricePkr: p.finalSellingPrice,
            shopName: p.shopName,
          })),
        }),
      });
      const json = (await resp.json()) as { ok?: boolean; reply?: string; error?: string };
      if (!resp.ok || !json.ok) {
        throw new Error(json.error || 'AI Assistant could not respond.');
      }
      setAiAnswer(json.reply || '');
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'Unable to reach AI Assistant.');
    } finally {
      setAiBusy(false);
    }
  };

  const handleAddToCart = (
    product: MarketplaceProductRecord,
    qty = 1,
    variant?: ProductVariant
  ) => {
    const avail = variant ? variant.quantity : product.quantity;
    if (avail <= 0) return;
    const variantPrice = variant
      ? variant.discountedPrice || variant.sellingPrice
      : 0;
    const price = variantPrice > 0 ? variantPrice : product.finalSellingPrice;
    const coverImg =
      product.photos?.find((p) => p.isCover)?.url || product.photos?.[0]?.url || product.imageUrl || '';

    const idx = cartItems.findIndex(
      (c) => c.productId === product.id && (c.variantId || '') === (variant?.id || '')
    );
    const next = [...cartItems];
    if (idx >= 0) {
      next[idx] = {
        ...next[idx],
        quantity: Math.min(avail, next[idx].quantity + qty),
      };
    } else {
      next.push({
        id: `${product.id}_${variant?.id || 'base'}`,
        productId: product.id,
        variantId: variant?.id,
        shopId: product.shopId,
        shopCode: product.shopCode,
        shopName: product.shopName,
        name: product.name,
        imageUrl: coverImg,
        color: variant?.color || product.color || '',
        size: variant?.size || product.size || '',
        design: variant?.design || product.design,
        unitPrice: product.regularSellingPrice,
        discountedUnitPrice: price,
        quantity: Math.min(avail, qty),
        maxAvailableQty: avail,
      });
    }
    onUpdateCart(next);
    setCartOpen(true);
    setPlacedOrders([]);
  };

  const cartGroups = useMemo(() => {
    const map = new Map<string, CartItem[]>();
    for (const item of cartItems) {
      const list = map.get(item.shopId) || [];
      list.push(item);
      map.set(item.shopId, list);
    }
    return Array.from(map.entries());
  }, [cartItems]);

  const getSelectionForShop = (shopId: string): ShopCheckoutSelection => {
    const shop = shopsMap.get(shopId);
    const existing = perShopSel[shopId];
    if (existing) return existing;
    return {
      shopId,
      fulfillmentType:
        shop?.deliveryConfig?.deliveryEnabled === false && shop?.deliveryConfig?.pickupEnabled
          ? 'pickup'
          : 'delivery',
      paymentMethod: 'Easypaisa',
    };
  };

  const updateShopSelection = (shopId: string, patch: Partial<ShopCheckoutSelection>) => {
    setPerShopSel((prev) => ({
      ...prev,
      [shopId]: { ...getSelectionForShop(shopId), ...patch },
    }));
  };

  const cartTotalsSummary = useMemo(() => {
    let clothingBefore = 0;
    let offerDiscounts = 0;
    let deliveryTotal = 0;

    for (const [shopId, items] of cartGroups) {
      const shop = shopsMap.get(shopId);
      const sel = getSelectionForShop(shopId);
      const sub = items.reduce((s, it) => s + it.discountedUnitPrice * it.quantity, 0);
      clothingBefore += sub;
      const evalRes = evaluateShopOffersForItems(
        items,
        offersByShop.get(shopId) || [],
        Date.now(),
        sel.couponCode
      );
      offerDiscounts += evalRes.discountAmount;
      const discountedSub = Math.max(0, sub - evalRes.discountAmount);
      if (sel.fulfillmentType === 'delivery' && !evalRes.freeDelivery) {
        const threshold = Number(shop?.deliveryConfig?.freeDeliveryAbovePkr || 0);
        const baseCharge = Number(shop?.deliveryConfig?.deliveryChargePkr || 0);
        if (!(threshold > 0 && discountedSub >= threshold)) {
          deliveryTotal += baseCharge;
        }
      }
    }

    return {
      clothingBefore,
      offerDiscounts,
      deliveryTotal,
      grandTotal: Math.max(0, clothingBefore - offerDiscounts) + deliveryTotal,
    };
  }, [cartGroups, perShopSel, shopsMap, offersByShop]);

  const handleUploadShopPaymentProof = async (shopId: string, file?: File | null) => {
    if (!file || !currentUser) return;
    setProofUploadingShopId(shopId);
    try {
      const compressed = await compressImageFileToDataUrl(file, 1280, 0.82);
      const res = await uploadMediaWithProgress({
        fileOrBlob: compressed.blob,
        contentType: 'image/jpeg',
        storagePath: `marketplace_media/${currentUser.id}/payment_proofs/${Date.now()}_${file.name.replace(/\.[^.]+$/, '')}.jpg`,
        fallbackCompressedDataUrl: compressed.dataUrl,
      });
      updateShopSelection(shopId, { paymentProofUrl: res.url });
    } catch (err) {
      setCheckoutError(err instanceof Error ? err.message : 'Unable to upload payment proof.');
    } finally {
      setProofUploadingShopId(null);
    }
  };

  const handleCheckoutSubmit = async () => {
    if (!currentUser) {
      onOpenLoginModal('customer');
      return;
    }
    const needsDelivery = cartGroups.some(
      ([shopId]) => getSelectionForShop(shopId).fulfillmentType === 'delivery'
    );
    if (needsDelivery && (!addressFullName.trim() || !addressPhone.trim() || !addressCity.trim() || !addressFull.trim())) {
      setCheckoutError('Please complete recipient name, phone, city, and full street address.');
      return;
    }

    setPlacingOrders(true);
    setCheckoutError('');
    try {
      const selectionRecord: Record<string, ShopCheckoutSelection> = {};
      for (const [shopId] of cartGroups) {
        selectionRecord[shopId] = getSelectionForShop(shopId);
      }

      const created = await placeMultiShopOrders({
        customer: currentUser,
        cartItems,
        shopsMap,
        offersByShop,
        perShopSelection: selectionRecord,
        deliveryAddress: {
          recipientName: addressFullName.trim() || currentUser.name,
          phone: addressPhone.trim() || currentUser.phone || '',
          city: addressCity.trim() || 'Pakistan',
          streetAddress: addressFull.trim() || 'Shop Pickup',
          landmark: addressArea.trim() || undefined,
        },
        clientRequestId,
      });

      setPlacedOrders(created);
      onUpdateCart([]);
      setClientRequestId(`req_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`);
    } catch (err) {
      setCheckoutError(err instanceof Error ? err.message : 'Checkout could not be completed.');
    } finally {
      setPlacingOrders(false);
    }
  };

  const totalCartCount = cartItems.reduce((s, it) => s + it.quantity, 0);

  return (
    <div className="min-h-screen bg-[#080A0F] text-white pb-20">
      {/* Top Marketplace Bar */}
      <header className="sticky top-0 z-30 bg-[#0B0F19]/95 backdrop-blur border-b border-[#D6AF37]/25 px-4 py-3">
        <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <img src="/logo-192.webp" alt="MUZAMMIL COLLECTION" className="w-10 h-10 rounded-xl border border-[#D6AF37]/40 object-cover" />
            <div>
              <h1 className="text-base sm:text-lg font-black tracking-wide text-[#F5D77F]">
                MUZAMMIL COLLECTION
              </h1>
              <p className="text-[11px] text-slate-400">
                Universal Multi-Shop Marketplace • Clothing, Shoes, Grocery, Electronics &amp; More
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex bg-white/5 rounded-xl p-1 border border-white/10 text-xs">
              <button
                type="button"
                onClick={() => {
                  setViewTab('explore');
                  setSelectedShopId('');
                }}
                className={`px-3 py-1.5 rounded-lg font-semibold ${
                  viewTab === 'explore' && !activeShop
                    ? 'bg-[#D6AF37] text-black'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                Catalog
              </button>
              <button
                type="button"
                onClick={() => {
                  setViewTab('shops');
                  setSelectedShopId('');
                }}
                className={`px-3 py-1.5 rounded-lg font-semibold ${
                  viewTab === 'shops' || Boolean(activeShop)
                    ? 'bg-[#D6AF37] text-black'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                Shops ({shops.length})
              </button>
              <button
                type="button"
                onClick={() => setViewTab('become-seller')}
                className={`px-3 py-1.5 rounded-lg font-semibold ${
                  viewTab === 'become-seller'
                    ? 'bg-[#D6AF37] text-black'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                Become a Seller
              </button>
            </div>

            <button
              type="button"
              onClick={() => setAiDrawerOpen(true)}
              className="px-3 py-2 rounded-xl bg-[#D6AF37]/15 hover:bg-[#D6AF37]/25 border border-[#D6AF37]/40 text-[#F5D77F] text-xs font-bold flex items-center gap-1.5"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>AI Assistant / مددگار</span>
            </button>

            <button
              type="button"
              onClick={() => setCartOpen(true)}
              className="relative px-3.5 py-2 rounded-xl bg-[#D6AF37] text-black font-extrabold text-xs flex items-center gap-1.5"
            >
              <ShoppingBag className="w-4 h-4" />
              Cart
              {totalCartCount > 0 && (
                <span className="px-1.5 py-0.5 rounded-full bg-black text-[#F5D77F] text-[10px] font-black">
                  {totalCartCount}
                </span>
              )}
            </button>

            {onNavigate && (
              <button
                type="button"
                onClick={() => onNavigate('contact')}
                className="px-3 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-xs font-semibold flex items-center gap-1.5"
              >
                <HelpCircle className="w-3.5 h-3.5 text-[#D6AF37]" />
                <span>Support</span>
              </button>
            )}

            {currentUser && (
              <ShareAppQuickButtons user={currentUser} compact darkSurface />
            )}

            {!currentUser ? (
              <button
                type="button"
                onClick={() => onOpenLoginModal('customer')}
                className="px-3 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-xs font-bold"
              >
                Sign In / Register
              </button>
            ) : currentUser.role === 'customer' && onNavigate ? (
              <button
                type="button"
                onClick={() => onNavigate('my-orders')}
                className="px-3 py-2 rounded-xl bg-emerald-600/80 hover:bg-emerald-600 text-xs font-bold"
              >
                My Orders & Wishlist
              </button>
            ) : null}
          </div>
        </div>
      </header>

      <div className="max-w-7xl mx-auto px-4 pt-4">
        <BismillahDuroodBanner variant="home" />
      </div>

      <main className="max-w-7xl mx-auto px-4 pt-5 space-y-6">
        {/* Become a Seller View */}
        {viewTab === 'become-seller' && (
          <div className="bg-[#111827] border border-[#D6AF37]/30 rounded-2xl p-6 sm:p-8 space-y-6">
            <div className="max-w-2xl space-y-3">
              <span className="px-3 py-1 rounded-md bg-[#D6AF37]/20 text-[#F5D77F] text-xs font-bold">
                MULTI-SHOP SELLER PARTNER PROGRAM
              </span>
              <h2 className="text-2xl sm:text-3xl font-black text-white">
                Open Your Online Clothing Store & POS on MUZAMMIL COLLECTION
              </h2>
              <p className="text-sm text-slate-300 leading-relaxed">
                Manage physical POS billing, barcode stock, AI Photo/Video/Voice Stock Add, online
                multi-shop orders, custom stitching requests, customer dues, and promotional posters
                from a single mobile-first workspace.
              </p>
              {initialReferralCode && (
                <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-emerald-950/60 border border-emerald-500/40 text-xs text-emerald-300 font-semibold">
                  <CheckCircle2 className="w-4 h-4" />
                  Referral Code Applied: <strong className="text-white">{initialReferralCode}</strong>
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
              <div className="p-4 rounded-xl bg-black/30 border border-white/10 space-y-1.5">
                <Store className="w-6 h-6 text-[#D6AF37]" />
                <h3 className="font-bold text-sm">Own Storefront & QR</h3>
                <p className="text-slate-400">
                  Get a unique Shop Code, shareable storefront link, scannable QR code, and Super Admin verified trust badge.
                </p>
              </div>
              <div className="p-4 rounded-xl bg-black/30 border border-white/10 space-y-1.5">
                <Sparkles className="w-6 h-6 text-[#D6AF37]" />
                <h3 className="font-bold text-sm">AI Smart Stock Add</h3>
                <p className="text-slate-400">
                  Snap fabric photos, record shop video, or speak in Urdu/Hindi/English to catalog suits rapidly.
                </p>
              </div>
              <div className="p-4 rounded-xl bg-black/30 border border-white/10 space-y-1.5">
                <BadgePercent className="w-6 h-6 text-[#D6AF37]" />
                <h3 className="font-bold text-sm">Fair 2% Delivered Order Fee</h3>
                <p className="text-slate-400">
                  Pay only a transparent 2% platform commission on completed delivered clothing totals — zero fee on cancelled orders or delivery charges.
                </p>
              </div>
            </div>

            <div className="flex flex-wrap gap-3">
              <button
                type="button"
                onClick={() => onOpenLoginModal('register_shop', initialReferralCode)}
                className="px-6 py-3 rounded-xl bg-[#D6AF37] text-black font-extrabold text-sm flex items-center gap-2"
              >
                <UserPlus className="w-4 h-4" /> Register Your Clothing Shop Now
              </button>
              <button
                type="button"
                onClick={() => onOpenLoginModal('owner', initialReferralCode)}
                className="px-5 py-3 rounded-xl bg-white/10 hover:bg-white/20 text-white font-semibold text-sm"
              >
                Existing Shop Owner Sign In
              </button>
            </div>
          </div>
        )}

        {/* Active Public Shop Storefront Profile */}
        {activeShop && viewTab !== 'become-seller' && (
          <div className="bg-[#111827] border border-[#D6AF37]/30 rounded-2xl overflow-hidden">
            <div className="p-5 sm:p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <button
                  type="button"
                  onClick={() => setSelectedShopId('')}
                  className="text-xs text-[#D6AF37] hover:underline flex items-center gap-1 font-semibold"
                >
                  <ArrowLeft className="w-4 h-4" /> All Approved Shops
                </button>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      void navigator.clipboard?.writeText(buildCustomerPublicShopUrl(activeShop.shopCode));
                      setCopiedShopUrl(true);
                      setTimeout(() => setCopiedShopUrl(false), 1800);
                    }}
                    className="px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-xs flex items-center gap-1"
                  >
                    {copiedShopUrl ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                    {copiedShopUrl ? 'Link Copied' : 'Share Shop URL'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowShopQr((s) => !s)}
                    className="px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-xs flex items-center gap-1"
                  >
                    <QrCode className="w-3.5 h-3.5" /> Shop QR
                  </button>
                  <button
                    type="button"
                    disabled={posterBusy}
                    onClick={async () => {
                      setPosterBusy(true);
                      try {
                        const url = await generatePromotionalPosterPng({
                          shop: activeShop,
                          shareUrl: buildCustomerPublicShopUrl(activeShop.shopCode),
                        });
                        if (url) {
                          const a = document.createElement('a');
                          a.href = url;
                          a.download = `${activeShop.shopCode}_Store_Poster.png`;
                          a.click();
                        }
                      } finally {
                        setPosterBusy(false);
                      }
                    }}
                    className="px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-xs flex items-center gap-1"
                  >
                    <Sparkles className="w-3.5 h-3.5 text-[#D6AF37]" /> {posterBusy ? 'Creating...' : 'Promo Poster'}
                  </button>
                </div>
              </div>

              <div className="flex flex-col sm:flex-row gap-5 items-start">
                <img
                  src={activeShop.logoUrl || '/logo-192.webp'}
                  alt={activeShop.name}
                  className="w-20 h-20 rounded-2xl object-cover border-2 border-[#D6AF37]/50 bg-black"
                />
                <div className="flex-1 space-y-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-xl sm:text-2xl font-black text-white">{activeShop.name}</h2>
                    <span className="px-2 py-0.5 rounded bg-[#D6AF37]/20 text-[#F5D77F] text-xs font-bold">
                      {activeShop.shopCode}
                    </span>
                    <span className="flex items-center gap-1 text-xs text-[#D6AF37] font-bold">
                      <Star className="w-3.5 h-3.5 fill-current" />
                      {activeShop.ratingAvg ? activeShop.ratingAvg.toFixed(1) : 'New'} ({activeShop.reviewCount || 0})
                    </span>
                  </div>
                  <p className="text-xs text-slate-300">{activeShop.description || 'Verified Clothing Store'}</p>
                  <div className="flex flex-wrap gap-4 text-xs text-slate-400">
                    <span className="flex items-center gap-1">
                      <MapPin className="w-3.5 h-3.5 text-[#D6AF37]" /> {activeShop.address}, {activeShop.city}
                    </span>
                    <span className="flex items-center gap-1">
                      <Clock className="w-3.5 h-3.5 text-[#D6AF37]" /> {activeShop.openingHours || '10:00 AM - 10:00 PM'}
                    </span>
                    <span className="flex items-center gap-1">
                      <Truck className="w-3.5 h-3.5 text-[#D6AF37]" />
                      {activeShop.deliveryConfig?.deliveryEnabled
                        ? (activeShop.deliveryConfig?.deliveryChargePkr || 0) > 0
                          ? `Delivery Rs ${activeShop.deliveryConfig.deliveryChargePkr}`
                          : 'Free Delivery'
                        : 'Store Pickup Only'}
                    </span>
                  </div>

                  <div className="flex flex-wrap gap-2 pt-1">
                    {onNavigate && (
                      <button
                        type="button"
                        onClick={() => onNavigate('contact')}
                        className="px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-white text-xs font-bold flex items-center gap-1"
                      >
                        <HelpCircle className="w-3.5 h-3.5 text-[#D6AF37]" /> Contact Admin / Owner
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        if (!currentUser) {
                          onOpenLoginModal('customer');
                          return;
                        }
                        if (onOpenCustomRequestForShop) {
                          onOpenCustomRequestForShop(activeShop.shopId);
                        } else if (onNavigate) {
                          onNavigate('custom-requests');
                        }
                      }}
                      className="px-3 py-1.5 rounded-lg bg-[#D6AF37]/20 border border-[#D6AF37]/40 text-[#F5D77F] text-xs font-bold"
                    >
                      Request Custom Clothing Item
                    </button>
                  </div>
                </div>
              </div>

              {showShopQr && (
                <div className="p-4 rounded-xl bg-white text-black inline-flex flex-col items-center gap-2">
                  <img
                    src={`data:image/svg+xml;utf8,${encodeURIComponent(renderQrSvg(buildCustomerPublicShopUrl(activeShop.shopCode)))}`}
                    alt={`${activeShop.name} QR Code`}
                    className="w-40 h-40 object-contain"
                  />
                  <span className="text-xs font-bold">{activeShop.name} ({activeShop.shopCode})</span>
                </div>
              )}

              {/* Shop Return & Payment Policy Strip */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs pt-2">
                <div className="p-3 rounded-xl bg-black/30 border border-white/10">
                  <strong className="text-[#F5D77F] block mb-1">Return & Exchange Policy</strong>
                  <p className="text-slate-300">
                    {activeShop.returnPolicy?.returnsAllowed
                      ? `${activeShop.returnPolicy.returnDays}-Day Return & ${activeShop.returnPolicy.exchangeDays}-Day Exchange • ${activeShop.returnPolicy.conditionRequirements}`
                      : 'Final Sale unless defective on arrival.'}
                  </p>
                </div>
                <div className="p-3 rounded-xl bg-black/30 border border-white/10">
                  <strong className="text-[#F5D77F] block mb-1">Accepted Payment Methods</strong>
                  <p className="text-slate-300">
                    Easypaisa (03028808901 • Hassan Ayoub)
                    {activeShop.paymentConfig?.codEnabled !== false ? ' & Cash on Delivery (COD)' : ''}
                  </p>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Shops Directory Grid (Pinned / Featured First, ALL Approved Shops Below) */}
        {viewTab === 'shops' && !activeShop && (
          <section className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2.5">
              <div>
                <h2 className="text-lg font-extrabold text-[#F5D77F]">
                  Verified Marketplace Shops ({sortedPublicShops.length})
                </h2>
                {pinnedPublicShopsCount > 0 && (
                  <p className="text-[11px] text-slate-400">
                    <span className="text-[#F5D77F] font-bold">{pinnedPublicShopsCount} Featured / Pinned</span> shown first · All approved active shops visible below
                  </p>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={shopCategoryFilter}
                  onChange={(e) => setShopCategoryFilter(e.target.value)}
                  className="bg-[#111827] border border-white/15 rounded-xl px-3 py-1.5 text-xs text-white"
                >
                  <option value="ALL">All Business Types (17+)</option>
                  {BUSINESS_SHOP_CATEGORIES.map((cat) => (
                    <option key={cat.id} value={cat.id}>
                      {cat.nameEn} ({cat.nameUr})
                    </option>
                  ))}
                </select>
                {cities.length > 0 && (
                  <select
                    value={cityFilter}
                    onChange={(e) => setCityFilter(e.target.value)}
                    className="bg-[#111827] border border-white/15 rounded-xl px-3 py-1.5 text-xs text-white"
                  >
                    <option value="ALL">All Cities</option>
                    {cities.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                )}
              </div>
            </div>

            {loading ? (
              <div className="p-10 text-center text-slate-400 text-sm">
                <Loader2 className="w-6 h-6 animate-spin mx-auto mb-2 text-[#D6AF37]" /> Loading approved shops...
              </div>
            ) : sortedPublicShops.length === 0 ? (
              <div className="p-10 text-center bg-[#111827] rounded-2xl border border-white/10 text-slate-400 text-sm">
                No approved shops match this filter yet.
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                {sortedPublicShops.map((s) => {
                  const catMeta = getShopCategoryMeta(s.shopCategory);
                  const isFeatured = s.isPinned === true;
                  return (
                    <div
                      key={s.shopId}
                      onClick={() => {
                        setSelectedShopId(s.shopId);
                        setViewTab('explore');
                      }}
                      className={`cursor-pointer bg-[#111827] rounded-2xl p-4 space-y-3 transition relative ${
                        isFeatured
                          ? 'border-2 border-[#D6AF37]/80 shadow-[0_0_20px_rgba(214,175,55,0.16)]'
                          : 'border border-white/10 hover:border-[#D6AF37]/60'
                      }`}
                    >
                      {isFeatured && (
                        <div className="flex items-center justify-between gap-2">
                          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-gradient-to-r from-[#F6E27A] via-[#D6AF37] to-[#B8891B] text-[#050608] text-[10px] font-black uppercase tracking-wide">
                            <Star className="w-3 h-3 fill-current" />
                            {s.featuredLabel || 'Featured Shop'}
                          </span>
                          <span className="text-[10px] text-[#F5D77F]/90 font-semibold" dir="rtl">نمایاں دکان</span>
                        </div>
                      )}
                      <div className="flex items-center gap-3">
                        <img
                          src={s.logoUrl || '/logo-192.webp'}
                          alt={s.name}
                          className="w-14 h-14 rounded-xl object-cover border border-[#D6AF37]/30 bg-black"
                        />
                        <div className="min-w-0 flex-1">
                          <h3 className="font-bold text-white truncate">{s.name}</h3>
                          <p className="text-xs text-slate-400 truncate">
                            {s.city || 'Pakistan'} • {s.shopCode}
                          </p>
                          <div className="flex flex-wrap items-center gap-2 text-[11px] mt-0.5">
                            <span className="px-2 py-0.5 rounded bg-white/10 text-[#F5D77F] font-semibold">
                              {catMeta.nameEn}
                            </span>
                            <span className="flex items-center gap-0.5 text-[#D6AF37]">
                              <Star className="w-3 h-3 fill-current" />
                              {s.ratingAvg ? s.ratingAvg.toFixed(1) : 'New'}
                            </span>
                          </div>
                        </div>
                      </div>
                      <p className="text-xs text-slate-300 line-clamp-2">
                        {s.description || 'Verified shop on Muzammil Collection Universal Marketplace.'}
                      </p>
                      <div className="flex items-center justify-between text-[11px] pt-1 border-t border-white/10">
                        <span className="text-emerald-300 font-semibold">
                          {s.returnPolicy?.returnsAllowed ? `${s.returnPolicy.returnDays}d Returns` : 'Shop Verified'}
                        </span>
                        <span className="text-[#D6AF37] font-bold">Browse Store →</span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        )}

        {/* Explore Product Catalog */}
        {(viewTab === 'explore' || Boolean(activeShop)) && viewTab !== 'become-seller' && (
          <section className="space-y-4">
            {/* Search & Filters */}
            <div className="bg-[#111827] border border-white/10 rounded-2xl p-3.5 space-y-3">
              <div className="flex flex-wrap gap-2">
                <div className="relative flex-1 min-w-[200px]">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search suits, fabric, color, shop or city..."
                    className="w-full bg-[#080A0F] border border-white/15 rounded-xl pl-9 pr-3 py-2 text-xs text-white"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => setSavedOnly((v) => !v)}
                  className={`px-3 py-2 rounded-xl border text-xs font-semibold flex items-center gap-1.5 ${
                    savedOnly
                      ? 'bg-rose-500/20 border-rose-400/50 text-rose-200'
                      : 'bg-white/10 border-white/10 hover:bg-white/20 text-white'
                  }`}
                >
                  <Heart className={`w-3.5 h-3.5 ${savedOnly ? 'fill-current' : ''}`} /> Saved ({savedProductIds.length})
                </button>
                <button
                  type="button"
                  onClick={() => setShowFilters((f) => !f)}
                  className="px-3 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-xs font-semibold flex items-center gap-1.5"
                >
                  <Filter className="w-3.5 h-3.5 text-[#D6AF37]" /> Filters
                </button>
                <select
                  value={sortBy}
                  onChange={(e) => setSortBy(e.target.value as 'newest' | 'price_asc' | 'price_desc')}
                  className="bg-[#080A0F] border border-white/15 rounded-xl px-3 py-2 text-xs text-white"
                >
                  <option value="newest">Newest First</option>
                  <option value="price_asc">Price: Low to High</option>
                  <option value="price_desc">Price: High to Low</option>
                </select>
              </div>

              {showFilters && (
                <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2 pt-2 border-t border-white/10 text-xs">
                  <select
                    value={genderFilter}
                    onChange={(e) => setGenderFilter(e.target.value)}
                    className="bg-[#080A0F] border border-white/15 rounded-lg px-2.5 py-2"
                  >
                    <option value="ALL">All Genders</option>
                    <option value="Women">Women</option>
                    <option value="Men">Men</option>
                    <option value="Children">Children</option>
                    <option value="Unisex">Unisex</option>
                  </select>
                  <select
                    value={categoryFilter}
                    onChange={(e) => setCategoryFilter(e.target.value)}
                    className="bg-[#080A0F] border border-white/15 rounded-lg px-2.5 py-2"
                  >
                    <option value="ALL">All Categories</option>
                    {categories.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                  <select
                    value={fabricFilter}
                    onChange={(e) => setFabricFilter(e.target.value)}
                    className="bg-[#080A0F] border border-white/15 rounded-lg px-2.5 py-2"
                  >
                    <option value="ALL">All Fabrics</option>
                    {fabrics.map((fb) => (
                      <option key={fb} value={fb}>
                        {fb}
                      </option>
                    ))}
                  </select>
                  <select
                    value={cityFilter}
                    onChange={(e) => setCityFilter(e.target.value)}
                    className="bg-[#080A0F] border border-white/15 rounded-lg px-2.5 py-2"
                  >
                    <option value="ALL">All Cities</option>
                    {cities.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                  <select
                    value={colorFilter}
                    onChange={(e) => setColorFilter(e.target.value)}
                    className="bg-[#080A0F] border border-white/15 rounded-lg px-2.5 py-2"
                  >
                    <option value="ALL">All Colors</option>
                    {colors.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                  <select
                    value={sizeFilter}
                    onChange={(e) => setSizeFilter(e.target.value)}
                    className="bg-[#080A0F] border border-white/15 rounded-lg px-2.5 py-2"
                  >
                    <option value="ALL">All Sizes</option>
                    {sizes.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>
                  <div className="flex gap-1">
                    <input
                      type="number"
                      min={0}
                      placeholder="Min Rs"
                      value={minPriceFilter}
                      onChange={(e) => setMinPriceFilter(e.target.value)}
                      className="w-1/2 bg-[#080A0F] border border-white/15 rounded-lg px-2 py-2"
                    />
                    <input
                      type="number"
                      min={0}
                      placeholder="Max Rs"
                      value={maxPriceFilter}
                      onChange={(e) => setMaxPriceFilter(e.target.value)}
                      className="w-1/2 bg-[#080A0F] border border-white/15 rounded-lg px-2 py-2"
                    />
                  </div>
                  <label className="flex items-center gap-2 px-2 py-1.5 bg-[#080A0F] border border-white/15 rounded-lg cursor-pointer">
                    <input
                      type="checkbox"
                      checked={inStockOnly}
                      onChange={(e) => setInStockOnly(e.target.checked)}
                      className="accent-[#D6AF37]"
                    />
                    In Stock Only
                  </label>
                </div>
              )}
            </div>

            {loading ? (
              <div className="p-12 text-center text-slate-400 text-sm">
                <Loader2 className="w-6 h-6 animate-spin mx-auto mb-2 text-[#D6AF37]" /> Loading marketplace catalog...
              </div>
            ) : filteredProducts.length === 0 ? (
              <div className="p-12 text-center bg-[#111827] rounded-2xl border border-white/10 space-y-2">
                <Shirt className="w-10 h-10 mx-auto text-slate-500" />
                <p className="text-sm text-slate-300 font-semibold">No matching clothing items found.</p>
                <p className="text-xs text-slate-400">
                  Try clearing filters or ask a shop directly via Custom Clothing Request!
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3.5 sm:gap-4">
                {filteredProducts.map((p) => {
                  const thumb = p.photos?.find((x) => x.isCover)?.url || p.photos?.[0]?.url || p.imageUrl;
                  const shopOffer = (offersByShop.get(p.shopId) || []).find(
                    (o) =>
                      o.active &&
                      (!o.endsAtUtc || Date.parse(o.endsAtUtc) >= Date.now()) &&
                      (!o.startsAtUtc || Date.parse(o.startsAtUtc) <= Date.now())
                  );
                  return (
                    <div
                      key={p.id}
                      className="bg-[#111827] border border-white/10 hover:border-[#D6AF37]/50 rounded-2xl overflow-hidden flex flex-col transition"
                    >
                      <div
                        onClick={() => setSelectedProduct(p)}
                        className="relative aspect-[4/5] bg-[#070A12] cursor-pointer overflow-hidden"
                      >
                        {thumb ? (
                          <img src={thumb} alt={p.name} className="w-full h-full object-cover hover:scale-105 transition duration-300" />
                        ) : (
                          <div className="w-full h-full flex items-center justify-center text-slate-600">
                            <Shirt className="w-10 h-10" />
                          </div>
                        )}
                        {shopOffer && (
                          <span className="absolute top-2 left-2 px-2 py-0.5 rounded bg-[#D6AF37] text-black text-[10px] font-black shadow">
                            {shopOffer.title}
                          </span>
                        )}
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            void handleToggleWishlist(p.id);
                          }}
                          className={`absolute bottom-2 right-2 p-1.5 rounded-full backdrop-blur border ${
                            savedProductIds.includes(p.id)
                              ? 'bg-rose-600/90 border-rose-300 text-white'
                              : 'bg-black/60 border-white/20 text-slate-200 hover:text-white'
                          }`}
                          aria-label={savedProductIds.includes(p.id) ? 'Remove from wishlist' : 'Save to wishlist'}
                        >
                          <Heart className={`w-3.5 h-3.5 ${savedProductIds.includes(p.id) ? 'fill-current' : ''}`} />
                        </button>
                        <span
                          className={`absolute top-2 right-2 px-1.5 py-0.5 rounded text-[9px] font-bold ${
                            p.quantity <= 0
                              ? 'bg-red-600 text-white'
                              : p.quantity <= (p.minStockLevel || 5)
                                ? 'bg-amber-500 text-black'
                                : 'bg-emerald-600/90 text-white'
                          }`}
                        >
                          {p.quantity <= 0 ? 'OUT' : p.quantity <= (p.minStockLevel || 5) ? 'LOW' : 'IN STOCK'}
                        </span>
                      </div>

                      <div className="p-3 flex-1 flex flex-col justify-between gap-2">
                        <div>
                          <p className="text-[10px] text-[#D6AF37] font-semibold truncate">
                            {p.shopName} {p.shopCity ? `• ${p.shopCity}` : ''}
                          </p>
                          <h3
                            onClick={() => setSelectedProduct(p)}
                            className="text-xs sm:text-sm font-bold text-white line-clamp-2 cursor-pointer hover:text-[#F5D77F]"
                          >
                            {p.name}
                          </h3>
                          <p className="text-[10px] text-slate-400 truncate mt-0.5">
                            {[p.color, p.size, p.fabric].filter(Boolean).join(' • ') || p.category}
                          </p>
                        </div>

                        <div className="space-y-2">
                          <div className="flex items-baseline gap-2">
                            <span className="text-sm sm:text-base font-black text-[#F5D77F]">
                              Rs {p.finalSellingPrice.toLocaleString()}
                            </span>
                            {p.regularSellingPrice > p.finalSellingPrice && (
                              <span className="text-[11px] line-through text-slate-500">
                                Rs {p.regularSellingPrice.toLocaleString()}
                              </span>
                            )}
                          </div>
                          <button
                            type="button"
                            disabled={p.quantity <= 0}
                            onClick={() => handleAddToCart(p, 1)}
                            className="w-full py-2 rounded-xl bg-[#D6AF37]/15 hover:bg-[#D6AF37] text-[#F5D77F] hover:text-black border border-[#D6AF37]/40 font-bold text-xs transition disabled:opacity-40"
                          >
                            {p.quantity <= 0 ? 'Out of Stock' : 'Add to Cart'}
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        )}
      </main>

      {/* Product Public Detail Modal */}
      <ProductPublicDetailModal
        product={selectedProduct}
        shop={selectedProduct ? shopsMap.get(selectedProduct.shopId) : null}
        shopOffers={selectedProduct ? offersByShop.get(selectedProduct.shopId) || [] : []}
        reviews={reviews}
        currentUser={currentUser}
        isWishlisted={Boolean(selectedProduct && savedProductIds.includes(selectedProduct.id))}
        onToggleWishlist={handleToggleWishlist}
        onClose={() => setSelectedProduct(null)}
        onAddToCart={handleAddToCart}
        onVisitShop={(shopId) => {
          setSelectedShopId(shopId);
          setViewTab('explore');
        }}
      />

      {/* Bilingual Urdu / English Shopping Q&A Assistant Drawer */}
      {aiDrawerOpen && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex justify-end">
          <div className="w-full max-w-md bg-[#0B0F19] border-l border-[#D6AF37]/30 h-full overflow-y-auto p-5 space-y-4 text-white">
            <div className="flex items-center justify-between border-b border-white/10 pb-3">
              <div>
                <h2 className="text-base font-extrabold text-[#F5D77F] flex items-center gap-1.5">
                  <Sparkles className="w-4 h-4 text-[#D6AF37]" /> Shopping Assistant / خریداری مددگار
                </h2>
                <p className="text-[11px] text-slate-400">
                  Ask about fabric, sizing, offers, or delivery in Urdu, Roman Urdu, or English
                </p>
              </div>
              <button
                type="button"
                onClick={() => setAiDrawerOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/10"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex gap-2 text-xs">
              <button
                type="button"
                onClick={() => setAiLang('ur')}
                className={`flex-1 py-2 rounded-xl font-bold ${
                  aiLang === 'ur' ? 'bg-[#D6AF37] text-black' : 'bg-white/10 text-slate-300'
                }`}
              >
                اردو / Roman Urdu
              </button>
              <button
                type="button"
                onClick={() => setAiLang('en')}
                className={`flex-1 py-2 rounded-xl font-bold ${
                  aiLang === 'en' ? 'bg-[#D6AF37] text-black' : 'bg-white/10 text-slate-300'
                }`}
              >
                English
              </button>
            </div>

            <div className="space-y-2 text-xs">
              <textarea
                rows={3}
                value={aiPrompt}
                onChange={(e) => setAiPrompt(e.target.value)}
                placeholder={
                  aiLang === 'ur'
                    ? 'سوال لکھیں: مثلاً گرمیوں کے لیے کون سا لان سوٹ بہتر ہے یا سائز M کس قد کے لیے ٹھیک رہے گا؟'
                    : 'Ask e.g. Which summer lawn fabric breathes best or how does return policy work?'
                }
                className="w-full bg-[#111827] border border-white/15 rounded-xl p-3 text-white"
              />
              <button
                type="button"
                disabled={aiBusy || !aiPrompt.trim()}
                onClick={() => void handleAskShoppingAssistant()}
                className="w-full py-2.5 rounded-xl bg-[#D6AF37] text-black font-extrabold flex items-center justify-center gap-1.5 disabled:opacity-50"
              >
                {aiBusy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
                {aiBusy ? 'Thinking...' : aiLang === 'ur' ? 'جواب حاصل کریں' : 'Ask Assistant'}
              </button>
            </div>

            {aiError && (
              <div className="p-3 rounded-xl bg-red-500/15 border border-red-500/30 text-xs text-red-200">
                {aiError}
              </div>
            )}

            {aiAnswer && (
              <div className="p-4 rounded-xl bg-[#111827] border border-[#D6AF37]/30 text-xs text-slate-200 leading-relaxed whitespace-pre-wrap">
                {aiAnswer}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Slide-over Multi-Shop Cart & Split Checkout Drawer */}
      {cartOpen && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex justify-end">
          <div className="w-full max-w-xl bg-[#0B0F19] border-l border-[#D6AF37]/30 h-full overflow-y-auto p-5 space-y-5 text-white">
            <div className="flex items-center justify-between border-b border-white/10 pb-3">
              <div>
                <h2 className="text-lg font-extrabold text-[#F5D77F]">
                  Multi-Shop Cart & Checkout
                </h2>
                <p className="text-xs text-slate-400">
                  Items are neatly grouped & fulfilled independently per clothing store
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCartOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/10"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {placedOrders.length > 0 ? (
              <div className="bg-emerald-950/40 border border-emerald-500/40 rounded-2xl p-5 space-y-4">
                <div className="flex items-center gap-2 text-emerald-300 font-extrabold text-base">
                  <CheckCircle2 className="w-6 h-6" /> Orders Placed Successfully!
                </div>
                <p className="text-xs text-slate-300">
                  {placedOrders.length} separate shop order(s) have been created and sent to their respective stores:
                </p>
                {placedOrders[0]?.parentCheckoutId && (
                  <div className="text-[11px] font-mono px-2.5 py-1.5 rounded-lg bg-black/50 border border-[#D6AF37]/30 text-[#F5D77F]">
                    Parent Checkout ID: {placedOrders[0].parentCheckoutId}
                  </div>
                )}
                <div className="space-y-2">
                  {placedOrders.map((ord) => (
                    <div key={ord.id} className="p-3 rounded-xl bg-black/40 border border-white/10 text-xs flex justify-between">
                      <div>
                        <p className="font-bold text-[#F5D77F]">{ord.orderNumber}</p>
                        <p className="text-slate-300">{ord.shopName} • {ord.paymentMethod}</p>
                      </div>
                      <div className="text-right">
                        <p className="font-bold">Rs {ord.grandTotalPayable.toLocaleString()}</p>
                        <p className="text-[10px] text-slate-400">
                          {ord.paymentStatus || ord.paymentVerificationStatus}
                        </p>
                      </div>
                    </div>
                  ))}
                </div>
                <div className="flex gap-2">
                  {onNavigate && (
                    <button
                      type="button"
                      onClick={() => {
                        setCartOpen(false);
                        onNavigate('my-orders');
                      }}
                      className="flex-1 py-2.5 rounded-xl bg-[#D6AF37] text-black font-extrabold text-xs"
                    >
                      Track My Orders
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setPlacedOrders([]);
                      setCartOpen(false);
                    }}
                    className="px-4 py-2.5 rounded-xl bg-white/10 text-xs font-semibold"
                  >
                    Continue Shopping
                  </button>
                </div>
              </div>
            ) : cartItems.length === 0 ? (
              <div className="py-16 text-center space-y-2 text-slate-400">
                <ShoppingBag className="w-12 h-12 mx-auto opacity-40" />
                <p className="text-sm font-semibold">Your cart is empty.</p>
                <p className="text-xs">Add outfits from any shop in MUZAMMIL COLLECTION.</p>
              </div>
            ) : (
              <>
                {cartGroups.map(([shopId, items]) => {
                  const shop = shopsMap.get(shopId);
                  const sel = getSelectionForShop(shopId);
                  const evalRes = evaluateShopOffersForItems(
                    items,
                    offersByShop.get(shopId) || [],
                    Date.now(),
                    sel.couponCode
                  );
                  const sub = items.reduce((s, it) => s + it.discountedUnitPrice * it.quantity, 0);
                  const discountedSub = Math.max(0, sub - evalRes.discountAmount);
                  let shopDelivery = 0;
                  if (sel.fulfillmentType === 'delivery' && !evalRes.freeDelivery) {
                    const thr = Number(shop?.deliveryConfig?.freeDeliveryAbovePkr || 0);
                    const base = Number(shop?.deliveryConfig?.deliveryChargePkr || 0);
                    if (!(thr > 0 && discountedSub >= thr)) shopDelivery = base;
                  }

                  return (
                    <div key={shopId} className="bg-[#111827] border border-white/15 rounded-2xl p-4 space-y-3">
                      <div className="flex items-center justify-between border-b border-white/10 pb-2">
                        <span className="font-bold text-sm text-[#F5D77F] flex items-center gap-1.5">
                          <Store className="w-4 h-4" /> {shop?.name || items[0].shopName}
                        </span>
                        <span className="text-[11px] text-slate-400">{items.length} line(s)</span>
                      </div>

                      {items.map((it) => (
                        <div key={`${it.productId}_${it.variantId || ''}`} className="flex items-center gap-3 text-xs">
                          <img
                            src={it.imageUrl || '/logo-192.webp'}
                            alt={it.name}
                            className="w-12 h-12 rounded-lg object-cover bg-black"
                          />
                          <div className="flex-1 min-w-0">
                            <p className="font-bold truncate">{it.name}</p>
                            <p className="text-[11px] text-slate-400">
                              {[it.color, it.size].filter(Boolean).join(' • ')} • Rs{' '}
                              {it.discountedUnitPrice.toLocaleString()}
                            </p>
                          </div>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => {
                                const next = cartItems.map((c) =>
                                  c.productId === it.productId && (c.variantId || '') === (it.variantId || '')
                                    ? { ...c, quantity: Math.max(1, c.quantity - 1) }
                                    : c
                                );
                                onUpdateCart(next);
                              }}
                              className="w-6 h-6 rounded bg-white/10 font-bold"
                            >
                              -
                            </button>
                            <span className="w-5 text-center font-bold">{it.quantity}</span>
                            <button
                              type="button"
                              onClick={() => {
                                const next = cartItems.map((c) =>
                                  c.productId === it.productId && (c.variantId || '') === (it.variantId || '')
                                    ? { ...c, quantity: Math.min(c.maxAvailableQty, c.quantity + 1) }
                                    : c
                                );
                                onUpdateCart(next);
                              }}
                              className="w-6 h-6 rounded bg-white/10 font-bold"
                            >
                              +
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                onUpdateCart(
                                  cartItems.filter(
                                    (c) =>
                                      !(
                                        c.productId === it.productId &&
                                        (c.variantId || '') === (it.variantId || '')
                                      )
                                  )
                                )
                              }
                              className="p-1 text-red-400 hover:text-red-300"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      ))}

                      {/* Per-shop Coupon, Fulfillment & Payment */}
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-2 border-t border-white/10 text-xs">
                        <div className="flex gap-1.5">
                          <Tag className="w-3.5 h-3.5 text-[#D6AF37] shrink-0 mt-2" />
                          <input
                            type="text"
                            value={sel.couponCode || ''}
                            onChange={(e) => updateShopSelection(shopId, { couponCode: e.target.value })}
                            placeholder="Coupon / Promo code"
                            className="w-full bg-[#080A0F] border border-white/15 rounded-lg px-2.5 py-1.5 text-xs"
                          />
                        </div>
                        <select
                          value={sel.fulfillmentType}
                          onChange={(e) =>
                            updateShopSelection(shopId, {
                              fulfillmentType: e.target.value as 'delivery' | 'pickup',
                            })
                          }
                          className="bg-[#080A0F] border border-white/15 rounded-lg px-2.5 py-1.5 text-xs"
                        >
                          {shop?.deliveryConfig?.deliveryEnabled !== false && <option value="delivery">Home Delivery</option>}
                          {shop?.deliveryConfig?.pickupEnabled !== false && <option value="pickup">Shop Pickup (Free)</option>}
                        </select>
                      </div>

                      {evalRes.discountAmount > 0 && (
                        <p className="text-[11px] text-emerald-300 font-semibold">
                          Offer Applied ({evalRes.appliedOfferTitle}): -Rs{' '}
                          {evalRes.discountAmount.toLocaleString()}
                        </p>
                      )}
                      {evalRes.reason && <p className="text-[11px] text-amber-300">{evalRes.reason}</p>}

                      {/* Payment Method (Easypaisa & Cash on Delivery) */}
                      <div className="space-y-2 text-xs">
                        <label className="text-[11px] text-slate-400 block">Payment Method for {shop?.name}:</label>
                        <select
                          value={sel.paymentMethod}
                          onChange={(e) =>
                            updateShopSelection(shopId, { paymentMethod: e.target.value as OrderPaymentMethod })
                          }
                          className="w-full bg-[#080A0F] border border-white/15 rounded-lg px-2.5 py-2 text-xs"
                        >
                          <option value="Easypaisa">Easypaisa (03028808901 • Hassan Ayoub)</option>
                          {shop?.paymentConfig?.codEnabled !== false && (
                            <option value="COD">Cash on Delivery (COD)</option>
                          )}
                        </select>

                        {sel.paymentMethod === 'COD' ? (
                          <div className="p-2.5 rounded-xl bg-emerald-950/35 border border-emerald-500/25 text-[11px] text-emerald-200">
                            Cash on Delivery selected. Pay <strong>Rs {(discountedSub + shopDelivery).toLocaleString()}</strong> to the rider upon receiving your parcel &amp; verifying your Delivery OTP.
                          </div>
                        ) : (
                          <div className="p-2.5 rounded-xl bg-black/40 border border-[#D6AF37]/25 space-y-2">
                            <p className="text-[11px] text-[#F5D77F] font-semibold">
                              Send Rs {(discountedSub + shopDelivery).toLocaleString()} via Easypaisa:
                              <br />
                              Easypaisa Number: <strong className="font-mono text-white">03028808901</strong> • Account Name: <strong className="text-white">Hassan Ayoub</strong>
                            </p>
                            <div className="grid grid-cols-2 gap-2">
                              <input
                                type="text"
                                placeholder="Transaction ID (Optional now)"
                                value={sel.paymentTransactionId || ''}
                                onChange={(e) =>
                                  updateShopSelection(shopId, { paymentTransactionId: e.target.value })
                                }
                                className="bg-[#080A0F] border border-white/15 rounded-lg px-2 py-1.5 text-[11px]"
                              />
                              <input
                                type="text"
                                placeholder="Sender Mobile"
                                value={sel.paymentSenderNumber || ''}
                                onChange={(e) =>
                                  updateShopSelection(shopId, { paymentSenderNumber: e.target.value })
                                }
                                className="bg-[#080A0F] border border-white/15 rounded-lg px-2 py-1.5 text-[11px]"
                              />
                            </div>
                            <label className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 cursor-pointer text-[11px]">
                              <Upload className="w-3.5 h-3.5 text-[#D6AF37]" />
                              {proofUploadingShopId === shopId
                                ? 'Uploading Proof...'
                                : sel.paymentProofUrl
                                  ? 'Payment Screenshot Attached ✓'
                                  : 'Upload Payment Proof Screenshot'}
                              <input
                                type="file"
                                accept="image/*"
                                className="hidden"
                                onChange={(e) => {
                                  void handleUploadShopPaymentProof(shopId, e.target.files?.[0]);
                                  e.target.value = '';
                                }}
                              />
                            </label>
                          </div>
                        )}
                      </div>

                      <div className="flex justify-between text-xs pt-1 text-slate-300">
                        <span>Shop Total (Incl. Rs {shopDelivery.toLocaleString()} delivery):</span>
                        <strong className="text-white">
                          Rs {(discountedSub + shopDelivery).toLocaleString()}
                        </strong>
                      </div>
                    </div>
                  );
                })}

                {/* Delivery Address */}
                <div className="bg-[#111827] border border-white/15 rounded-2xl p-4 space-y-2.5 text-xs">
                  <h3 className="font-bold text-[#F5D77F]">Delivery Address & Contact</h3>
                  {customerProfile && customerProfile.addresses.length > 0 && (
                    <select
                      onChange={(e) => {
                        const found = customerProfile.addresses.find((a) => a.id === e.target.value);
                        if (found) {
                          setAddressFullName(found.recipientName);
                          setAddressPhone(found.phone);
                          setAddressCity(found.city);
                          setAddressArea(found.landmark || '');
                          setAddressFull(found.streetAddress);
                        }
                      }}
                      className="w-full bg-[#080A0F] border border-white/15 rounded-lg px-2.5 py-2"
                    >
                      <option value="">Load Saved Address...</option>
                      {customerProfile.addresses.map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.label}: {a.streetAddress}, {a.city}
                        </option>
                      ))}
                    </select>
                  )}
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      type="text"
                      placeholder="Recipient Full Name *"
                      value={addressFullName}
                      onChange={(e) => setAddressFullName(e.target.value)}
                      className="bg-[#080A0F] border border-white/15 rounded-lg px-2.5 py-2"
                    />
                    <input
                      type="tel"
                      placeholder="Mobile Number *"
                      value={addressPhone}
                      onChange={(e) => setAddressPhone(e.target.value)}
                      className="bg-[#080A0F] border border-white/15 rounded-lg px-2.5 py-2"
                    />
                    <input
                      type="text"
                      placeholder="City *"
                      value={addressCity}
                      onChange={(e) => setAddressCity(e.target.value)}
                      className="bg-[#080A0F] border border-white/15 rounded-lg px-2.5 py-2"
                    />
                    <input
                      type="text"
                      placeholder="Area / Sector"
                      value={addressArea}
                      onChange={(e) => setAddressArea(e.target.value)}
                      className="bg-[#080A0F] border border-white/15 rounded-lg px-2.5 py-2"
                    />
                  </div>
                  <input
                    type="text"
                    placeholder="House / Street / Complete Address *"
                    value={addressFull}
                    onChange={(e) => setAddressFull(e.target.value)}
                    className="w-full bg-[#080A0F] border border-white/15 rounded-lg px-2.5 py-2"
                  />
                </div>

                {checkoutError && (
                  <div className="p-3 rounded-xl bg-red-500/15 border border-red-500/30 text-xs text-red-200">
                    {checkoutError}
                  </div>
                )}

                <div className="bg-[#111827] border border-[#D6AF37]/30 rounded-2xl p-4 space-y-2 text-xs">
                  <div className="flex justify-between text-slate-300">
                    <span>Clothing Subtotal:</span>
                    <span>Rs {cartTotalsSummary.clothingBefore.toLocaleString()}</span>
                  </div>
                  {cartTotalsSummary.offerDiscounts > 0 && (
                    <div className="flex justify-between text-emerald-300">
                      <span>Promotional Discounts:</span>
                      <span>-Rs {cartTotalsSummary.offerDiscounts.toLocaleString()}</span>
                    </div>
                  )}
                  <div className="flex justify-between text-slate-300">
                    <span>Total Delivery Fees:</span>
                    <span>Rs {cartTotalsSummary.deliveryTotal.toLocaleString()}</span>
                  </div>
                  <div className="flex justify-between text-base font-black text-[#F5D77F] pt-2 border-t border-white/10">
                    <span>Grand Total ({cartGroups.length} Shop Order{cartGroups.length > 1 ? 's' : ''}):</span>
                    <span>Rs {cartTotalsSummary.grandTotal.toLocaleString()}</span>
                  </div>
                  <button
                    type="button"
                    disabled={placingOrders}
                    onClick={handleCheckoutSubmit}
                    className="w-full mt-2 py-3 rounded-xl bg-gradient-to-r from-[#D6AF37] to-[#B78B20] text-black font-black text-sm flex items-center justify-center gap-2 disabled:opacity-50"
                  >
                    {placingOrders ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" /> Confirming Split Orders...
                      </>
                    ) : !currentUser ? (
                      'Sign In / Register to Place Order'
                    ) : (
                      `Confirm & Place ${cartGroups.length} Order${cartGroups.length > 1 ? 's' : ''}`
                    )}
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
