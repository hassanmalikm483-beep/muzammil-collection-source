import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardCheck,
  Mic,
  Minus,
  Plus,
  Scissors,
  Search,
  ShoppingCart,
  Sparkles,
  Square,
  Trash2,
  UserCheck,
  UserPlus,
  X,
} from 'lucide-react';
import { auth } from '../lib/firebase';
import {
  isSpeechRecognitionAvailable,
  speakBilingualGuidance,
  speakGuidance,
  startLiveSpeechRecognition,
} from '../lib/voiceAssistant';
import { fetchShopMembers } from '../lib/firebaseAuthShop';
import {
  createBillAtomicInShop,
  recordInvoiceReprintInShop,
  subscribeEmployeeBillShells,
  subscribeShopBrands,
  subscribeShopCustomers,
  subscribeShopProducts,
  upsertCustomerInShop,
} from '../lib/firebaseStoreOps';
import {
  getEffectiveInvoiceConfig,
} from '../lib/exportUtils';
import {
  formatMoneyWithCurrency,
  normalizePaperSize,
  type NormalizedPaperSize,
} from '../lib/printSystem';
import { PRODUCT_SEASONS, isFabricOrMeterUnit } from '../lib/clothingCatalog';
import {
  COLOR_PATTERN_OPTIONS,
  findBuiltInColorMeta,
  formatProductColorSummary,
} from '../lib/colorMaster';
import { formatDateWithDay, getKarachiTodayISO } from '../lib/dateUtils';
import { DatePickerWithDay } from './DateControls';
import { InvoiceVisualCard } from './BillManagementView';
import { InvoicePrintToolbar } from './InvoicePrintToolbar';
import { PosFabricThaanModal, type FabricPosSelection } from './PosFabricThaanModal';
import {
  createDefaultUnitConfig,
  deductThaanLength,
  getUnitLabel,
  recordFabricThaanSaleOrCut,
  roundMoney,
  roundQty,
  sellSuitComponentTransaction,
  subscribeFabricThaans,
  subscribeFabricUnitConfig,
} from '../lib/fabricThaan';
import { formatPKR, t } from '../i18n';
import type {
  Brand,
  Customer,
  EmployeeBillShell,
  FabricMeasurementUnit,
  FabricThaanRecord,
  FabricUnitConfig,
  InvoiceCopyType,
  Language,
  Product,
  Sale,
  ShopSettings,
  User,
} from '../types';

interface PosViewProps {
  lang: Language;
  user: User;
  settings: ShopSettings | null;
  onNotify: (msg: string, type?: 'success' | 'error') => void;
}

interface CartLine {
  product: Product;
  quantity: number;
  fabricMeta?: {
    lineKey: string;
    mode: 'fabric_cut' | 'full_thaan' | 'suit_piece';
    thaanId?: string;
    thaanCode?: string;
    suitProductId?: string;
    suitComponent?: 'shirt' | 'trouser' | 'dupatta';
    unit: FabricMeasurementUnit;
    unitLabel: string;
    remainingAfterSale: number;
    design?: string;
    suitPiecesLabel?: string;
    fixedTotal?: number;
  };
}

const PAYMENT_METHODS = ['Easypaisa'] as const;

export function PosView({ lang, user, settings, onNotify }: PosViewProps) {
  const isOwner = user.role === 'owner' || user.role === 'super_admin';
  const canViewCustLedgers = isOwner || user.permissions.canManageCustomers;
  const [empTab, setEmpTab] = useState<'pos' | 'recent-shells'>('pos');
  const [products, setProducts] = useState<Product[]>([]);
  const [brands, setBrands] = useState<Brand[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [shopMembers, setShopMembers] = useState<User[]>([]);
  const [employeeShells, setEmployeeShells] = useState<EmployeeBillShell[]>([]);

  const [search, setSearch] = useState('');
  const [brandFilter, setBrandFilter] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [subcategoryFilter, setSubcategoryFilter] = useState('');
  const [seasonFilter, setSeasonFilter] = useState('');
  const [sizeFilter, setSizeFilter] = useState('');
  const [colorFilter, setColorFilter] = useState('');
  const [patternFilter, setPatternFilter] = useState('');
  const [cart, setCart] = useState<CartLine[]>([]);
  const [fabricThaans, setFabricThaans] = useState<FabricThaanRecord[]>([]);
  const [fabricUnitCfg, setFabricUnitCfg] = useState<FabricUnitConfig>(() => createDefaultUnitConfig(user.shopId));
  const [fabricModalOpen, setFabricModalOpen] = useState(false);

  const [txDate, setTxDate] = useState(getKarachiTodayISO());
  const [sellerName, setSellerName] = useState(user.name || '');

  // Customer selection + inline search/auto-save (never inherits seller city!)
  const [customerSearch, setCustomerSearch] = useState('');
  const [selectedCustomerId, setSelectedCustomerId] = useState('');
  const [customerNameInput, setCustomerNameInput] = useState('');
  const [customerShopInput, setCustomerShopInput] = useState('');
  const [customerCodeInput, setCustomerCodeInput] = useState('');
  const [customerCityInput, setCustomerCityInput] = useState('');
  const [customerAddressInput, setCustomerAddressInput] = useState('');
  const [customerPhoneInput, setCustomerPhoneInput] = useState('');
  const [customerWhatsappInput, setCustomerWhatsappInput] = useState('');
  const [applyCustomerDiscount, setApplyCustomerDiscount] = useState(true);

  const [extraType, setExtraType] = useState<'none' | 'percentage' | 'fixed'>('none');
  const [extraValue, setExtraValue] = useState(0);
  const [taxPct, setTaxPct] = useState<number>(settings?.invoice_config?.defaultTaxPct ?? 0);
  const [deliveryCharges, setDeliveryCharges] = useState<number>(0);
  const [discountReason, setDiscountReason] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<string>('Easypaisa');
  const [amountReceivedInput, setAmountReceivedInput] = useState<string>('');
  const [notes, setNotes] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [clientRequestId, setClientRequestId] = useState(() => crypto.randomUUID());

  const [custModal, setCustModal] = useState(false);
  const [newCust, setNewCust] = useState({
    name: '',
    shop_name: '',
    customer_code: '',
    city: '',
    address: '',
    phone: '',
    whatsapp: '',
  });

  const [completedSale, setCompletedSale] = useState<Sale | null>(null);
  const [completedShell, setCompletedShell] = useState<EmployeeBillShell | null>(null);
  const [receiptLayout, setReceiptLayout] = useState<NormalizedPaperSize>(() =>
    normalizePaperSize(settings?.default_invoice_layout || 'a4')
  );
  const [receiptCopyType, setReceiptCopyType] = useState<InvoiceCopyType>('ORIGINAL SALE');

  // AI Voice & Urdu/English POS Bill Draft Assistant
  const [aiBillModal, setAiBillModal] = useState(false);
  const [aiBillLang, setAiBillLang] = useState<'ur' | 'en' | 'hi'>(lang === 'ur' ? 'ur' : 'en');
  const [aiBillPrompt, setAiBillPrompt] = useState('');
  const [aiBillBusy, setAiBillBusy] = useState(false);
  const [aiBillError, setAiBillError] = useState('');
  const [aiListening, setAiListening] = useState(false);
  const stopListeningRef = useRef<(() => void) | null>(null);
  const [aiBillResult, setAiBillResult] = useState<{
    heardTranscript: string;
    spokenConfirmationEn: string;
    spokenConfirmationUr: string;
    draft: {
      requiresConfirmation: true;
      items: Array<{
        productId: string;
        productCode: string;
        productName: string;
        matchedQuery: string;
        color: string;
        size: string;
        unit: string;
        requestedQuantity: number;
        quantity: number;
        availableStock: number;
        unitPricePkr: number;
        lineDiscountPkr: number;
        lineSubtotalPkr: number;
        lineTotalPkr: number;
        stockWarning: string;
      }>;
      unmatchedQueries: string[];
      warnings: string[];
      subtotalPkr: number;
      totalDiscountPkr: number;
      payableTotalPkr: number;
    };
  } | null>(null);

  const invoiceCfg = getEffectiveInvoiceConfig(settings);
  const shopCurrency = settings?.currency || 'PKR';
  const money = (v: number) => formatMoneyWithCurrency(v, shopCurrency);

  useEffect(() => {
    const unsubP = subscribeShopProducts(user.shopId, false, setProducts);
    const unsubB = subscribeShopBrands(user.shopId, setBrands);
    const unsubC = subscribeShopCustomers(user.shopId, canViewCustLedgers, setCustomers);
    const unsubFT = subscribeFabricThaans(user.shopId, setFabricThaans);
    const unsubFU = subscribeFabricUnitConfig(user.shopId, setFabricUnitCfg);
    const unsubShells = !isOwner
      ? subscribeEmployeeBillShells(user.shopId, user.id, false, setEmployeeShells)
      : () => {};

    if (isOwner) {
      void fetchShopMembers(user.shopId)
        .then((rows) => setShopMembers(rows.filter((m) => m.status !== 'removed' && m.isActive)))
        .catch(() => {});
    }

    return () => {
      unsubP();
      unsubB();
      unsubC();
      unsubFT();
      unsubFU();
      unsubShells();
    };
  }, [user.shopId, user.id, isOwner, canViewCustLedgers]);

  const sellerOptions = useMemo(() => {
    const names = new Set<string>();
    if (user.name) names.add(user.name);
    for (const m of shopMembers) {
      if (m.name) names.add(m.name);
    }
    return Array.from(names);
  }, [user.name, shopMembers]);

  const categoriesInStock = useMemo(
    () => Array.from(new Set(products.map((p) => p.category).filter(Boolean))).sort(),
    [products]
  );
  const subcategoriesInStock = useMemo(
    () => Array.from(new Set(products.map((p) => p.subcategory || '').filter(Boolean))).sort(),
    [products]
  );
  const sizesInStock = useMemo(
    () => Array.from(new Set(products.map((p) => p.size).filter(Boolean))).sort(),
    [products]
  );
  const colorsInStock = useMemo(() => {
    const set = new Set<string>();
    for (const p of products) {
      if (p.color) set.add(p.color);
      if (Array.isArray(p.secondary_colors)) {
        for (const sc of p.secondary_colors) {
          if (sc) set.add(sc);
        }
      }
    }
    return Array.from(set).sort();
  }, [products]);

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter((p) => {
      if (brandFilter && (p.brand_name || '').toLowerCase() !== brandFilter.toLowerCase()) return false;
      if (categoryFilter && p.category !== categoryFilter) return false;
      if (subcategoryFilter && (p.subcategory || '') !== subcategoryFilter) return false;
      if (seasonFilter && (p.season || 'All Season').toLowerCase() !== seasonFilter.toLowerCase()) return false;
      if (sizeFilter && (p.size || '').toLowerCase() !== sizeFilter.toLowerCase()) return false;
      if (colorFilter) {
        const cf = colorFilter.toLowerCase();
        const hitPrimary = (p.color || '').toLowerCase() === cf;
        const hitSec = (p.secondary_colors || []).some((sc) => sc.toLowerCase() === cf);
        if (!hitPrimary && !hitSec) return false;
      }
      if (patternFilter && (p.color_pattern || '').toLowerCase() !== patternFilter.toLowerCase()) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        (p.urdu_name || '').toLowerCase().includes(q) ||
        p.product_code.toLowerCase().includes(q) ||
        p.barcode.toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q) ||
        (p.subcategory || '').toLowerCase().includes(q) ||
        (p.sub_subcategory || '').toLowerCase().includes(q) ||
        (p.material || '').toLowerCase().includes(q) ||
        (p.brand_name || '').toLowerCase().includes(q) ||
        (p.quality || '').toLowerCase().includes(q) ||
        (p.size || '').toLowerCase().includes(q) ||
        (p.color || '').toLowerCase().includes(q) ||
        (p.color_shade || '').toLowerCase().includes(q) ||
        (p.secondary_colors || []).some((sc) => sc.toLowerCase().includes(q)) ||
        (p.color_pattern || '').toLowerCase().includes(q) ||
        (p.color_code || '').toLowerCase().includes(q) ||
        (p.design || '').toLowerCase().includes(q) ||
        (p.season || '').toLowerCase().includes(q)
      );
    });
  }, [products, brandFilter, categoryFilter, subcategoryFilter, seasonFilter, sizeFilter, colorFilter, patternFilter, search]);

  const filteredCustomers = useMemo(() => {
    const q = customerSearch.trim().toLowerCase();
    if (!q) return customers;
    return customers.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        (c.shop_name || '').toLowerCase().includes(q) ||
        (c.city || '').toLowerCase().includes(q) ||
        (c.phone || '').toLowerCase().includes(q) ||
        (c.whatsapp || '').toLowerCase().includes(q) ||
        (c.customer_code || '').toLowerCase().includes(q)
    );
  }, [customers, customerSearch]);

  const addToCart = (p: Product) => {
    if (p.quantity <= 0) {
      onNotify(`${p.name} is out of stock`, 'error');
      return;
    }
    setCart((prev) => {
      const idx = prev.findIndex((c) => c.product.id === p.id);
      if (idx >= 0) {
        if (prev[idx].quantity + 1 > p.quantity) {
          onNotify(`Only ${p.quantity} available in stock`, 'error');
          return prev;
        }
        const next = [...prev];
        next[idx] = { ...next[idx], quantity: next[idx].quantity + 1 };
        return next;
      }
      return [...prev, { product: p, quantity: 1 }];
    });
  };

  const handleAddFabricSelection = (sel: FabricPosSelection) => {
    const unitLabel = sel.mode === 'suit_piece' ? 'piece' : getUnitLabel(sel.unit, fabricUnitCfg, lang === 'ur');
    const nowIso = new Date().toISOString();
    const synthId = `fab_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
    if (sel.thaan) {
      const th = sel.thaan;
      const effectiveUnitPrice =
        sel.mode === 'full_thaan' && sel.quantity > 0
          ? roundMoney(sel.lineTotal / sel.quantity)
          : sel.ratePerUnit;
      const synthProduct: Product = {
        id: synthId,
        serial_number: th.thaanCode,
        name:
          sel.mode === 'full_thaan'
            ? `${th.fabricName} (Full Thaan)`
            : `${th.fabricName}`,
        category: th.categoryName,
        brand_name: th.brandName || '',
        quality: th.quality || '',
        product_code: th.thaanCode,
        barcode: th.barcode || '',
        color: th.colorName,
        size: sel.mode === 'full_thaan' ? `Full ${th.originalLength} ${th.baseUnit}` : `${sel.quantity} ${unitLabel}`,
        design: th.design || '',
        unit: unitLabel,
        quantity: sel.quantity,
        min_stock_level: 0,
        purchase_price: 0,
        regular_selling_price: effectiveUnitPrice,
        discount_type: 'none',
        discount_amount: 0,
        discounted_selling_price: effectiveUnitPrice,
        final_selling_price: effectiveUnitPrice,
        total_purchase_value: 0,
        image_url: th.imageUrls?.[0] || '',
        created_by: user.id,
        created_at: nowIso,
        updated_at: nowIso,
      };
      setCart((prev) => [
        ...prev,
        {
          product: synthProduct,
          quantity: sel.quantity,
          fabricMeta: {
            lineKey: synthId,
            mode: sel.mode,
            thaanId: th.id,
            thaanCode: th.thaanCode,
            unit: sel.unit,
            unitLabel,
            remainingAfterSale: sel.remainingAfterSale,
            design: th.design,
            fixedTotal: sel.mode === 'full_thaan' ? sel.lineTotal : undefined,
          },
        },
      ]);
    } else if (sel.suitProduct && sel.suitComponent) {
      const sp = sel.suitProduct;
      const compLabel = sel.suitComponent.charAt(0).toUpperCase() + sel.suitComponent.slice(1);
      const synthProduct: Product = {
        ...sp,
        id: synthId,
        name: `${sp.name} — ${compLabel} Piece`,
        regular_selling_price: sel.ratePerUnit,
        discounted_selling_price: sel.ratePerUnit,
        final_selling_price: sel.ratePerUnit,
        discount_type: 'none',
        discount_amount: 0,
        unit: 'piece',
      };
      setCart((prev) => [
        ...prev,
        {
          product: synthProduct,
          quantity: sel.quantity,
          fabricMeta: {
            lineKey: synthId,
            mode: 'suit_piece',
            suitProductId: sp.id,
            suitComponent: sel.suitComponent,
            unit: 'custom',
            unitLabel: 'piece',
            remainingAfterSale: sel.remainingAfterSale,
            design: sp.design,
            suitPiecesLabel: `${compLabel} Only`,
          },
        },
      ]);
    }
    onNotify(lang === 'ur' ? 'کپڑا بل میں شامل ہوگیا' : 'Fabric item added to cart');
  };

  const updateCartQty = (pid: string, delta: number) => {
    setCart((prev) =>
      prev
        .map((c) => {
          if (c.product.id !== pid) return c;
          if (c.fabricMeta?.mode === 'full_thaan') {
            return delta < 0 ? { ...c, quantity: 0 } : c;
          }
          const step = c.fabricMeta?.mode === 'fabric_cut' ? (delta > 0 ? 0.5 : -0.5) : delta;
          const nextQty = roundQty(c.quantity + step);
          if (nextQty > c.product.quantity + 0.0005 && !c.fabricMeta) {
            onNotify(`Max available stock is ${c.product.quantity}`, 'error');
            return c;
          }
          return { ...c, quantity: nextQty };
        })
        .filter((c) => c.quantity > 0)
    );
  };

  const selectedCustomer = customers.find((c) => c.id === selectedCustomerId) || null;

  const handleSelectCustomer = (custId: string) => {
    setSelectedCustomerId(custId);
    const match = customers.find((c) => c.id === custId);
    if (match) {
      setCustomerNameInput(match.name);
      setCustomerShopInput(match.shop_name || '');
      setCustomerCodeInput(match.customer_code || '');
      setCustomerCityInput(match.city || '');
      setCustomerAddressInput(match.address || '');
      setCustomerPhoneInput(match.phone || '');
      setCustomerWhatsappInput(match.whatsapp || match.phone || '');
    } else {
      setCustomerNameInput('');
      setCustomerShopInput('');
      setCustomerCodeInput('');
      setCustomerCityInput('');
      setCustomerAddressInput('');
      setCustomerPhoneInput('');
      setCustomerWhatsappInput('');
    }
  };

  const originalSubtotal = cart.reduce(
    (s, c) => s + (c.fabricMeta?.fixedTotal ?? roundMoney(c.product.regular_selling_price * c.quantity)),
    0
  );
  const afterProductTotal = cart.reduce(
    (s, c) => s + (c.fabricMeta?.fixedTotal ?? roundMoney(c.product.final_selling_price * c.quantity)),
    0
  );
  const productDiscountTotal = Math.max(0, originalSubtotal - afterProductTotal);

  let customerDiscountTotal = 0;
  if (selectedCustomer && applyCustomerDiscount && selectedCustomer.default_discount_type !== 'none') {
    customerDiscountTotal =
      selectedCustomer.default_discount_type === 'percentage'
        ? (afterProductTotal * Math.min(100, selectedCustomer.default_discount_value)) / 100
        : Math.min(afterProductTotal, selectedCustomer.default_discount_value);
  }
  const afterCustTotal = Math.max(0, afterProductTotal - customerDiscountTotal);

  let extraDiscountAmount = 0;
  if (extraType === 'percentage') {
    extraDiscountAmount = (afterCustTotal * Math.min(100, Math.max(0, extraValue))) / 100;
  } else if (extraType === 'fixed') {
    extraDiscountAmount = Math.min(afterCustTotal, Math.max(0, extraValue));
  }

  const exceedsEmployeeCap =
    !isOwner &&
    ((extraType === 'percentage' && extraValue > user.maxDiscountPct) ||
      (extraType === 'fixed' && extraValue > user.maxDiscountFixed));

  const totalDiscount = productDiscountTotal + customerDiscountTotal + extraDiscountAmount;
  const taxable = Math.max(0, originalSubtotal - totalDiscount);
  const taxAmount = taxPct > 0 ? Number(((taxable * Math.min(100, taxPct)) / 100).toFixed(2)) : 0;
  const cleanDelivery = Math.max(0, Number(deliveryCharges || 0));
  const finalPayable = Number((taxable + taxAmount + cleanDelivery).toFixed(2));

  const effectiveReceived =
    amountReceivedInput !== ''
      ? Math.min(finalPayable, Math.max(0, Number(amountReceivedInput)))
      : finalPayable;
  const remainingBalance = Math.max(0, Number((finalPayable - effectiveReceived).toFixed(2)));

  const submitSale = async () => {
    if (cart.length === 0) return;
    if (!sellerName.trim()) {
      onNotify('Please select or enter Seller / Employee Name before completing checkout.', 'error');
      return;
    }
    if (exceedsEmployeeCap) {
      onNotify(
        `Extra discount exceeds your allowed limit (${user.maxDiscountPct}% / ${formatPKR(user.maxDiscountFixed)}).`,
        'error'
      );
      return;
    }

    // Pre-validate CUMULATIVE fabric thaan & split suit piece availability BEFORE creating any bill
    // (Prevents overselling when multiple cut lines share the same thaan or suit component!)
    const usedByThaan = new Map<string, number>();
    const usedBySuitPiece = new Map<string, number>();
    for (const line of cart) {
      if (!line.fabricMeta) continue;
      if (line.fabricMeta.thaanId && (line.fabricMeta.mode === 'fabric_cut' || line.fabricMeta.mode === 'full_thaan')) {
        const liveThaan = fabricThaans.find((t) => t.id === line.fabricMeta!.thaanId);
        if (!liveThaan) {
          onNotify(`Selected fabric thaan (${line.fabricMeta.thaanCode || line.product.name}) is no longer available.`, 'error');
          return;
        }
        const alreadyUsed = usedByThaan.get(liveThaan.id) || 0;
        const effectiveThaan = {
          ...liveThaan,
          remainingLength: roundQty(Math.max(0, liveThaan.remainingLength - alreadyUsed)),
        };
        const check = deductThaanLength(effectiveThaan, line.quantity, line.fabricMeta.unit, fabricUnitCfg);
        if (!check.ok) {
          onNotify(check.error, 'error');
          return;
        }
        usedByThaan.set(liveThaan.id, roundQty(alreadyUsed + check.deductedInBaseUnit));
      } else if (line.fabricMeta.mode === 'suit_piece' && line.fabricMeta.suitProductId && line.fabricMeta.suitComponent) {
        const liveProd = products.find((p) => p.id === line.fabricMeta!.suitProductId);
        const key = `${line.fabricMeta.suitProductId}:${line.fabricMeta.suitComponent}`;
        const alreadyUsed = usedBySuitPiece.get(key) || 0;
        const avail = liveProd
          ? line.fabricMeta.suitComponent === 'shirt'
            ? liveProd.shirt_qty || 0
            : line.fabricMeta.suitComponent === 'trouser'
            ? liveProd.trouser_qty || 0
            : liveProd.dupatta_qty || 0
          : 0;
        if (!liveProd || avail - alreadyUsed < line.quantity) {
          onNotify(`Insufficient ${line.fabricMeta.suitComponent} stock (remaining: ${Math.max(0, avail - alreadyUsed)}).`, 'error');
          return;
        }
        usedBySuitPiece.set(key, alreadyUsed + line.quantity);
      }
    }

    setSubmitting(true);
    try {
      let resolvedCustomerId: string | null = selectedCustomerId || null;
      const typedName = customerNameInput.trim();
      const typedPhone = customerPhoneInput.trim();
      const typedShop = customerShopInput.trim();
      const typedCode = customerCodeInput.trim();
      const typedCity = customerCityInput.trim();
      const typedAddress = customerAddressInput.trim();
      const typedWhatsapp = customerWhatsappInput.trim();

      let resolvedCustomerName = selectedCustomer?.name || typedName || 'Walk-in Customer';
      let resolvedCustomerPhone = typedPhone || selectedCustomer?.phone || '';
      let resolvedCustomerShop = typedShop || selectedCustomer?.shop_name || '';
      let resolvedCustomerCode = typedCode || selectedCustomer?.customer_code || '';
      let resolvedCustomerCity = typedCity || selectedCustomer?.city || '';
      let resolvedCustomerAddress = typedAddress || selectedCustomer?.address || '';
      let resolvedCustomerWhatsapp = typedWhatsapp || selectedCustomer?.whatsapp || resolvedCustomerPhone;

      // Auto-save new customer into shop Customers list if name entered and not already linked
      if (!resolvedCustomerId && typedName && typedName.toLowerCase() !== 'walk-in customer') {
        const phoneMatch = typedPhone
          ? customers.find((c) => c.phone && c.phone.replace(/\D/g, '') === typedPhone.replace(/\D/g, ''))
          : undefined;
        if (phoneMatch) {
          resolvedCustomerId = phoneMatch.id;
          resolvedCustomerName = phoneMatch.name;
          resolvedCustomerPhone = phoneMatch.phone || typedPhone;
          resolvedCustomerShop = phoneMatch.shop_name || typedShop;
          resolvedCustomerCode = phoneMatch.customer_code || typedCode;
          resolvedCustomerCity = phoneMatch.city || typedCity;
          resolvedCustomerAddress = phoneMatch.address || typedAddress;
          resolvedCustomerWhatsapp = phoneMatch.whatsapp || typedWhatsapp || resolvedCustomerPhone;
        } else {
          const createdCust = await upsertCustomerInShop(user.shopId, {
            name: typedName,
            shop_name: typedShop,
            customer_code: typedCode,
            city: typedCity,
            address: typedAddress,
            phone: typedPhone,
            whatsapp: typedWhatsapp || typedPhone,
          });
          resolvedCustomerId = createdCust.id;
          resolvedCustomerName = createdCust.name;
          resolvedCustomerPhone = createdCust.phone || typedPhone;
          resolvedCustomerShop = createdCust.shop_name || typedShop;
          resolvedCustomerCode = createdCust.customer_code || typedCode;
          resolvedCustomerCity = createdCust.city || typedCity;
          resolvedCustomerAddress = createdCust.address || typedAddress;
          resolvedCustomerWhatsapp = createdCust.whatsapp || typedWhatsapp || resolvedCustomerPhone;
        }
      }

      const res = await createBillAtomicInShop(
        user.shopId,
        settings?.shop_name || user.shopName || 'CLOTHING SHOP',
        user.id,
        user,
        {
          client_request_id: clientRequestId,
          tx_date: txDate,
          seller_name: sellerName.trim(),
          customer_id: resolvedCustomerId,
          customer_name: resolvedCustomerName,
          customer_phone: resolvedCustomerPhone,
          customer_shop_name: resolvedCustomerShop,
          customer_shop_code: resolvedCustomerCode,
          customer_city: resolvedCustomerCity,
          customer_address: resolvedCustomerAddress,
          customer_whatsapp: resolvedCustomerWhatsapp,
          apply_customer_discount: applyCustomerDiscount,
          extra_bill_discount_type: extraType,
          extra_bill_discount_value: extraValue,
          tax_pct: taxPct,
          delivery_charges: cleanDelivery,
          discount_reason: discountReason,
          payment_method: paymentMethod,
          amount_received: effectiveReceived,
          notes,
          items: cart.map((c) => {
            if (c.fabricMeta) {
              return {
                product_id: null,
                is_custom: true,
                product_name: c.product.name,
                brand_name: c.product.brand_name,
                quality: c.product.quality,
                color: c.product.color,
                size: c.product.size,
                quantity: c.quantity,
                unit_price: c.product.final_selling_price,
                sale_mode: c.fabricMeta.mode,
                thaan_id: c.fabricMeta.thaanId,
                thaan_code: c.fabricMeta.thaanCode,
                measurement_unit: c.fabricMeta.unit,
                unit_label: c.fabricMeta.unitLabel,
                remaining_after_sale: c.fabricMeta.remainingAfterSale,
                design: c.fabricMeta.design,
                suit_pieces_label: c.fabricMeta.suitPiecesLabel,
              };
            }
            return { product_id: c.product.id, quantity: c.quantity };
          }),
        }
      );

      // Atomically deduct Fabric Thaan lengths & Split Suit pieces + write immutable audit logs
      const invNo = (res.sale?.invoice_number || res.shell?.invoiceNumber || '').trim();
      for (const line of cart) {
        if (!line.fabricMeta) continue;
        if (line.fabricMeta.thaanId && (line.fabricMeta.mode === 'fabric_cut' || line.fabricMeta.mode === 'full_thaan')) {
          await recordFabricThaanSaleOrCut(user.shopId, user, {
            thaanId: line.fabricMeta.thaanId,
            mode: line.fabricMeta.mode,
            soldQty: line.quantity,
            soldUnit: line.fabricMeta.unit,
            ratePerUnit: line.product.final_selling_price,
            totalSellingAmount: line.fabricMeta.fixedTotal ?? roundMoney(line.product.final_selling_price * line.quantity),
            invoiceNumber: invNo,
            unitConfig: fabricUnitCfg,
          });
        } else if (line.fabricMeta.mode === 'suit_piece' && line.fabricMeta.suitProductId && line.fabricMeta.suitComponent) {
          await sellSuitComponentTransaction(
            user.shopId,
            user,
            line.fabricMeta.suitProductId,
            line.fabricMeta.suitComponent,
            line.quantity,
            line.product.final_selling_price,
            invNo
          );
        }
      }

      // Immediately clear billing workspace after SAVE
      setCart([]);
      setSelectedCustomerId('');
      setCustomerSearch('');
      setCustomerNameInput('');
      setCustomerShopInput('');
      setCustomerCodeInput('');
      setCustomerCityInput('');
      setCustomerAddressInput('');
      setCustomerPhoneInput('');
      setCustomerWhatsappInput('');
      setExtraType('none');
      setExtraValue(0);
      setDeliveryCharges(0);
      setDiscountReason('');
      setAmountReceivedInput('');
      setNotes('');
      setClientRequestId(crypto.randomUUID());

      if (isOwner && res.sale) {
        setReceiptCopyType('ORIGINAL SALE');
        setReceiptLayout(normalizePaperSize(settings?.default_invoice_layout || 'a4'));
        setCompletedSale(res.sale);
        speakBilingualGuidance('invoice_created', { cooldownMs: 3000 });
        onNotify(lang === 'ur' ? 'بل کامیابی سے بن گیا' : `Invoice ${res.sale.invoice_number} completed`);
      } else {
        setCompletedShell(res.shell);
        speakBilingualGuidance('invoice_created', { cooldownMs: 3000 });
        onNotify(
          lang === 'ur'
            ? `بل ${res.shell.invoiceNumber} محفوظ ہو گیا`
            : `Bill ${res.shell.invoiceNumber} saved`
        );
      }
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Checkout failed', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleQuickCustomer = async () => {
    if (!newCust.name.trim()) return;
    try {
      const created = await upsertCustomerInShop(user.shopId, newCust);
      setSelectedCustomerId(created.id);
      setCustomerNameInput(created.name);
      setCustomerShopInput(created.shop_name || '');
      setCustomerCodeInput(created.customer_code || '');
      setCustomerCityInput(created.city || '');
      setCustomerAddressInput(created.address || '');
      setCustomerPhoneInput(created.phone || '');
      setCustomerWhatsappInput(created.whatsapp || created.phone || '');
      setCustModal(false);
      setNewCust({
        name: '',
        shop_name: '',
        customer_code: '',
        city: '',
        address: '',
        phone: '',
        whatsapp: '',
      });
      onNotify('Customer added & linked');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to add customer', 'error');
    }
  };

  const handleToggleAiMic = () => {
    if (aiListening) {
      stopListeningRef.current?.();
      stopListeningRef.current = null;
      setAiListening(false);
      return;
    }
    setAiBillError('');
    setAiListening(true);
    stopListeningRef.current = startLiveSpeechRecognition({
      language: aiBillLang,
      onResult: (transcript) => {
        setAiBillPrompt(transcript);
      },
      onError: (msg) => {
        setAiBillError(msg);
      },
      onEnd: () => {
        setAiListening(false);
        stopListeningRef.current = null;
      },
    });
  };

  const handleRunAiBillDraft = async () => {
    if (!aiBillPrompt.trim()) {
      setAiBillError(
        aiBillLang === 'ur'
          ? 'براہ کرم بل کے آئٹمز بولیں یا لکھیں۔'
          : 'Please speak or enter clothing items to draft the bill.'
      );
      return;
    }
    setAiBillBusy(true);
    setAiBillError('');
    try {
      const token = auth.currentUser ? await auth.currentUser.getIdToken() : '';
      const resp = await fetch('/api/ai/parse-voice-bill', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          shopId: user.shopId,
          language: aiBillLang,
          text: aiBillPrompt.trim(),
          catalog: products.map((p) => ({
            id: p.id,
            productCode: p.product_code,
            barcode: p.barcode,
            name: p.name,
            urduName: p.urdu_name || '',
            category: p.category,
            color: p.color,
            size: p.size,
            unit: p.unit || 'pcs',
            sellingPrice: p.final_selling_price,
            availableStock: p.quantity,
          })),
        }),
      });
      const json = (await resp.json()) as {
        ok?: boolean;
        error?: string;
        heardTranscript?: string;
        spokenConfirmationEn?: string;
        spokenConfirmationUr?: string;
        draft?: NonNullable<typeof aiBillResult>['draft'];
      };
      if (!resp.ok || !json.ok || !json.draft) {
        throw new Error(json.error || 'Could not draft POS bill from input.');
      }
      setAiBillResult({
        heardTranscript: json.heardTranscript || aiBillPrompt.trim(),
        spokenConfirmationEn: json.spokenConfirmationEn || '',
        spokenConfirmationUr: json.spokenConfirmationUr || '',
        draft: json.draft,
      });
      const speakLine =
        aiBillLang === 'ur'
          ? json.spokenConfirmationUr || json.spokenConfirmationEn
          : json.spokenConfirmationEn || json.spokenConfirmationUr;
      if (speakLine) speakGuidance(speakLine);
    } catch (err) {
      setAiBillError(err instanceof Error ? err.message : 'Unable to parse voice bill draft.');
    } finally {
      setAiBillBusy(false);
    }
  };

  const handleApplyAiBillDraft = () => {
    if (!aiBillResult) return;
    const validLines = aiBillResult.draft.items.filter((it) => it.quantity > 0);
    if (validLines.length === 0) {
      setAiBillError('No in-stock items matched your command to add.');
      return;
    }

    setCart((prev) => {
      const next = [...prev];
      for (const line of validLines) {
        const prod = products.find((p) => p.id === line.productId);
        if (!prod || prod.quantity <= 0) continue;
        const idx = next.findIndex((c) => c.product.id === prod.id);
        if (idx >= 0) {
          const capped = Math.min(prod.quantity, next[idx].quantity + line.quantity);
          next[idx] = { ...next[idx], quantity: capped };
        } else {
          next.push({ product: prod, quantity: Math.min(prod.quantity, line.quantity) });
        }
      }
      return next;
    });

    if (aiBillResult.draft.totalDiscountPkr > 0) {
      setExtraType('fixed');
      setExtraValue(aiBillResult.draft.totalDiscountPkr);
      setDiscountReason('AI Voice Bill Discount (Confirmed)');
    }

    onNotify(`Added ${validLines.length} verified item(s) to POS cart — review and click Complete Sale.`);
    setAiBillModal(false);
    setAiBillResult(null);
    setAiBillPrompt('');
  };

  return (
    <>
      <div className={completedSale ? 'space-y-4 no-print' : 'space-y-4'}>
        {!isOwner && (
          <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg text-xs font-medium w-fit">
            <button
              type="button"
              onClick={() => setEmpTab('pos')}
              className={`px-3.5 py-1.5 rounded-md cursor-pointer ${empTab === 'pos' ? 'bg-white text-[#10182D] shadow-xs' : 'text-slate-600'}`}
            >
              {t(lang, 'posTerminal')}
            </button>
            <button
              type="button"
              onClick={() => setEmpTab('recent-shells')}
              className={`px-3.5 py-1.5 rounded-md cursor-pointer ${empTab === 'recent-shells' ? 'bg-white text-[#10182D] shadow-xs' : 'text-slate-600'}`}
            >
              My Recent Bills ({employeeShells.length})
            </button>
          </div>
        )}

        {!isOwner && empTab === 'recent-shells' ? (
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex items-center justify-between text-xs">
              <span className="font-semibold text-slate-700 flex items-center gap-1.5">
                <ClipboardCheck className="w-4 h-4 text-amber-600" />
                My Completed Bills (Non-Financial Reference)
              </span>
              <span className="text-[11px] text-slate-500">Financial totals are hidden after bill save</span>
            </div>
            {employeeShells.length === 0 ? (
              <div className="p-10 text-center text-sm text-slate-500">{t(lang, 'noRecords')}</div>
            ) : (
              <div className="divide-y divide-slate-100 text-xs">
                {employeeShells.map((sh) => (
                  <div key={sh.id} className="p-4 flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <div className="font-mono font-bold text-[#10182D]">{sh.invoiceNumber}</div>
                      <div className="text-slate-500 mt-0.5">
                        {sh.customerName} · Seller: {sh.employeeName} · {formatDateWithDay(sh.txDate, lang)} {sh.txTime} PKT
                      </div>
                    </div>
                    <div className="flex items-center gap-3 tabular-nums">
                      <span className="text-slate-600">
                        {sh.itemCount} item(s) · {sh.totalUnits} pcs
                      </span>
                      <span className="px-2.5 py-1 rounded-md bg-emerald-50 border border-emerald-200 text-emerald-700 font-semibold uppercase text-[10px]">
                        {sh.status}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            {/* Product Catalog */}
            <div className="lg:col-span-7 space-y-4">
              <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="font-display text-xl font-semibold text-[#10182D]">{t(lang, 'posTerminal')}</h2>
                  <button
                    type="button"
                    onClick={() => {
                      setAiBillError('');
                      setAiBillModal(true);
                    }}
                    className="h-9 px-3 rounded-lg bg-[#090B10] hover:bg-[#17223B] text-[#D6AF37] border border-[#D4AF37]/40 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    AI Voice / Urdu Bill
                  </button>
                </div>
                <div className="flex flex-col sm:flex-row gap-2">
                  <div className="relative flex-1">
                    <Search className="w-4 h-4 text-slate-400 absolute top-3 start-3" />
                    <input
                      type="text"
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && search.trim()) {
                          const exact = products.find(
                            (p) =>
                              p.barcode.toLowerCase() === search.trim().toLowerCase() ||
                              p.product_code.toLowerCase() === search.trim().toLowerCase()
                          );
                          if (exact) {
                            addToCart(exact);
                            setSearch('');
                          }
                        }
                      }}
                      placeholder={t(lang, 'scanOrSearch')}
                      className="w-full h-10 ps-9 pe-3 rounded-lg border border-slate-200 text-sm focus:outline-none focus:border-[#10182D]"
                    />
                  </div>
                  <select
                    value={brandFilter}
                    onChange={(e) => setBrandFilter(e.target.value)}
                    className="h-10 px-3 rounded-lg border border-slate-200 text-xs bg-white"
                  >
                    <option value="">{t(lang, 'all')} {t(lang, 'brand')}</option>
                    {brands.map((b) => (
                      <option key={b.id} value={b.name}>
                        {b.name}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Category, Season & Size Fast Filters */}
                <div className="flex flex-wrap items-center gap-2">
                  <select
                    value={categoryFilter}
                    onChange={(e) => setCategoryFilter(e.target.value)}
                    className="h-9 px-2.5 rounded-lg border border-slate-200 text-xs bg-white"
                  >
                    <option value="">{t(lang, 'all')} {t(lang, 'category')}</option>
                    {categoriesInStock.map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>
                  {subcategoriesInStock.length > 0 && (
                    <select
                      value={subcategoryFilter}
                      onChange={(e) => setSubcategoryFilter(e.target.value)}
                      className="h-9 px-2.5 rounded-lg border border-slate-200 text-xs bg-white"
                    >
                      <option value="">All Subcategories</option>
                      {subcategoriesInStock.map((sc) => (
                        <option key={sc} value={sc}>
                          {sc}
                        </option>
                      ))}
                    </select>
                  )}
                  <select
                    value={seasonFilter}
                    onChange={(e) => setSeasonFilter(e.target.value)}
                    className="h-9 px-2.5 rounded-lg border border-slate-200 text-xs bg-white"
                  >
                    <option value="">{t(lang, 'all')} {t(lang, 'season')}</option>
                    {PRODUCT_SEASONS.map((sn) => (
                      <option key={sn} value={sn}>
                        {sn}
                      </option>
                    ))}
                  </select>
                  <select
                    value={sizeFilter}
                    onChange={(e) => setSizeFilter(e.target.value)}
                    className="h-9 px-2.5 rounded-lg border border-slate-200 text-xs bg-white"
                  >
                    <option value="">{t(lang, 'all')} {t(lang, 'size')}</option>
                    {sizesInStock.map((sz) => (
                      <option key={sz} value={sz}>
                        {sz}
                      </option>
                    ))}
                  </select>
                  <select
                    value={colorFilter}
                    onChange={(e) => setColorFilter(e.target.value)}
                    className="h-9 px-2.5 rounded-lg border border-slate-200 text-xs bg-white"
                  >
                    <option value="">{t(lang, 'all')} {t(lang, 'color')}</option>
                    {colorsInStock.map((cl) => (
                      <option key={cl} value={cl}>
                        {cl}
                      </option>
                    ))}
                  </select>
                  <select
                    value={patternFilter}
                    onChange={(e) => setPatternFilter(e.target.value)}
                    className="h-9 px-2.5 rounded-lg border border-slate-200 text-xs bg-white"
                  >
                    <option value="">All Patterns</option>
                    {COLOR_PATTERN_OPTIONS.map((pt) => (
                      <option key={pt} value={pt}>
                        {pt}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {filteredProducts.length === 0 ? (
                <div className="bg-white border border-slate-200 rounded-xl p-12 text-center text-sm text-slate-500">
                  {t(lang, 'noRecords')}
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3">
                  {filteredProducts.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => addToCart(p)}
                      disabled={p.quantity <= 0}
                      className="text-start bg-white border border-slate-200 hover:border-[#10182D] rounded-xl p-4 transition-colors disabled:opacity-50 cursor-pointer flex flex-col justify-between"
                    >
                      <div>
                        <div className="flex items-center justify-between gap-1 text-[11px] font-mono text-slate-500">
                          <span className="truncate">
                            {p.product_code} · {p.category}
                            {p.subcategory ? ` › ${p.subcategory}` : ''}
                          </span>
                          {p.season && (
                            <span className="font-sans px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 text-[10px] shrink-0">
                              {p.season}
                            </span>
                          )}
                        </div>
                        <div className="mt-1 font-semibold text-sm text-[#10182D] line-clamp-1">{p.name}</div>
                        {p.urdu_name && (
                          <div className="text-[11px] text-slate-500 line-clamp-1">{p.urdu_name}</div>
                        )}
                        {p.brand_name && (
                          <div className="text-[11px] font-semibold text-amber-800">{p.brand_name}</div>
                        )}
                        {(() => {
                          const meta = findBuiltInColorMeta(p.color);
                          const colorTxt = formatProductColorSummary(p.color, p.secondary_colors, p.color_shade, p.color_pattern);
                          return (
                            <div className="mt-0.5 text-xs text-slate-500 flex items-center gap-1.5 flex-wrap">
                              {meta && (
                                <span
                                  className={`w-2.5 h-2.5 rounded-full border border-slate-300 shrink-0 ${
                                    meta.hexCode === 'rainbow' ? 'bg-gradient-to-tr from-rose-500 via-amber-400 to-indigo-600' : ''
                                  }`}
                                  style={meta.hexCode === 'rainbow' ? undefined : { backgroundColor: meta.hexCode }}
                                />
                              )}
                              <span>
                                {colorTxt || '-'} · {p.size || '-'} {p.quality ? `· ${p.quality}` : ''}
                                {p.material ? ` · ${p.material}` : ''}
                              </span>
                            </div>
                          );
                        })()}
                        {(isFabricOrMeterUnit(p.unit) || Number(p.total_meters || 0) > 0 || Number(p.per_meter_price || 0) > 0) && (
                          <div className="mt-0.5 text-[11px] font-medium text-[#8B6914] tabular-nums">
                            {Number(p.remaining_meters ?? p.total_meters ?? 0) > 0 && `${p.remaining_meters ?? p.total_meters}m left`}
                            {Number(p.remaining_meters ?? p.total_meters ?? 0) > 0 && Number(p.per_meter_price || 0) > 0 ? ' · ' : ''}
                            {Number(p.per_meter_price || 0) > 0 && `${formatPKR(p.per_meter_price!)}/m`}
                          </div>
                        )}
                      </div>

                      <div className="mt-3 pt-2.5 border-t border-slate-100 flex items-center justify-between tabular-nums">
                        <div>
                          <div className="font-bold text-sm text-[#10182D]">{formatPKR(p.final_selling_price)}</div>
                          {Number(p.wholesale_price || 0) > 0 && (
                            <div className="text-[10px] text-slate-500">WS: {formatPKR(p.wholesale_price!)}</div>
                          )}
                          {p.final_selling_price < p.regular_selling_price && (
                            <div className="text-[11px] text-slate-400 line-through">
                              {formatPKR(p.regular_selling_price)}
                            </div>
                          )}
                        </div>
                        <span className={`text-xs font-semibold ${p.quantity <= p.min_stock_level ? 'text-red-600' : 'text-emerald-700'}`}>
                          {p.quantity} {p.unit || 'pcs'}
                        </span>
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Invoice / Billing Cart */}
            <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-5 flex flex-col justify-between h-fit sticky top-4 space-y-4">
              <div className="space-y-3.5">
                <div className="flex items-center justify-between border-b border-slate-200 pb-3">
                  <h3 className="font-semibold text-sm text-[#10182D] flex items-center gap-2">
                    <ShoppingCart className="w-4 h-4 text-[#A8821A]" />
                    {t(lang, 'cartItems')} ({cart.reduce((s, c) => s + c.quantity, 0)})
                  </h3>
                  {cart.length > 0 && (
                    <button type="button" onClick={() => setCart([])} className="text-xs text-red-600 hover:underline cursor-pointer">
                      Clear
                    </button>
                  )}
                </div>

                {/* Date + Mandatory Seller / Employee Name */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                  <DatePickerWithDay
                    lang={lang}
                    label={`${t(lang, 'date')} & ${t(lang, 'day')}`}
                    value={txDate}
                    onChange={setTxDate}
                  />
                  <div>
                    <label className="block font-semibold text-[#10182D] mb-1">
                      Seller / Employee Name *
                    </label>
                    <input
                      type="text"
                      required
                      list="pos-seller-options"
                      value={sellerName}
                      onChange={(e) => setSellerName(e.target.value)}
                      placeholder="Select or enter seller..."
                      className={`w-full h-10 px-3 rounded-lg border text-xs font-medium ${
                        !sellerName.trim() ? 'border-rose-400 bg-rose-50/40' : 'border-slate-300 bg-white'
                      }`}
                    />
                    <datalist id="pos-seller-options">
                      {sellerOptions.map((n) => (
                        <option key={n} value={n} />
                      ))}
                    </datalist>
                  </div>
                </div>

                {sellerOptions.length > 1 && (
                  <div className="flex flex-wrap gap-1.5 text-[11px]">
                    {sellerOptions.slice(0, 5).map((n) => (
                      <button
                        key={n}
                        type="button"
                        onClick={() => setSellerName(n)}
                        className={`px-2.5 py-1 rounded-md border font-medium cursor-pointer ${
                          sellerName === n
                            ? 'bg-[#090B10] border-[#D4AF37] text-[#D4AF37]'
                            : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
                        }`}
                      >
                        {n}
                      </button>
                    ))}
                  </div>
                )}

                {/* Customer Search, Previous Balance & Quick New Customer */}
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-2 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-[#10182D] flex items-center gap-1.5">
                      <UserCheck className="w-3.5 h-3.5 text-[#A8821A]" />
                      Customer Account / Walk-in
                    </span>
                    <button
                      type="button"
                      onClick={() => setCustModal(true)}
                      className="text-[11px] font-semibold text-[#A8821A] hover:underline flex items-center gap-1 cursor-pointer"
                    >
                      <UserPlus className="w-3 h-3" /> Full Profile
                    </button>
                  </div>

                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      value={customerSearch}
                      onChange={(e) => setCustomerSearch(e.target.value)}
                      placeholder="Filter saved customer by name or phone..."
                      className="flex-1 h-9 px-2.5 rounded-lg border border-slate-300 bg-white text-xs"
                    />
                    <select
                      value={selectedCustomerId}
                      onChange={(e) => handleSelectCustomer(e.target.value)}
                      className="flex-1 h-9 px-2.5 rounded-lg border border-slate-300 bg-white text-xs"
                    >
                      <option value="">{t(lang, 'walkInCustomer')} / New</option>
                      {filteredCustomers.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                          {c.shop_name ? ` — ${c.shop_name}` : ''}
                          {c.city ? ` (${c.city})` : ''}
                          {c.phone ? ` · ${c.phone}` : ''}
                        </option>
                      ))}
                    </select>
                  </div>

                  {/* Quick inline Customer/Retailer Details (completely separate from seller info) */}
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      type="text"
                      value={customerNameInput}
                      onChange={(e) => {
                        setCustomerNameInput(e.target.value);
                        if (selectedCustomerId) setSelectedCustomerId('');
                      }}
                      placeholder="Customer Name (optional)"
                      className="h-9 px-2.5 rounded-lg border border-slate-300 bg-white text-xs"
                    />
                    <input
                      type="tel"
                      value={customerPhoneInput}
                      onChange={(e) => setCustomerPhoneInput(e.target.value)}
                      placeholder="Mobile # (auto-saves)"
                      className="h-9 px-2.5 rounded-lg border border-slate-300 bg-white text-xs tabular-nums"
                    />
                    <input
                      type="text"
                      value={customerShopInput}
                      onChange={(e) => setCustomerShopInput(e.target.value)}
                      placeholder="Customer Shop Name (optional)"
                      className="h-9 px-2.5 rounded-lg border border-slate-300 bg-white text-xs"
                    />
                    <input
                      type="text"
                      value={customerCityInput}
                      onChange={(e) => setCustomerCityInput(e.target.value)}
                      placeholder="Customer City (independent)"
                      className="h-9 px-2.5 rounded-lg border border-slate-300 bg-white text-xs"
                    />
                    <input
                      type="text"
                      value={customerCodeInput}
                      onChange={(e) => setCustomerCodeInput(e.target.value)}
                      placeholder="Cust Shop Code (opt)"
                      className="h-9 px-2.5 rounded-lg border border-slate-300 bg-white text-xs font-mono"
                    />
                    <input
                      type="tel"
                      value={customerWhatsappInput}
                      onChange={(e) => setCustomerWhatsappInput(e.target.value)}
                      placeholder="WhatsApp # (optional)"
                      className="h-9 px-2.5 rounded-lg border border-slate-300 bg-white text-xs tabular-nums"
                    />
                  </div>
                  {(customerAddressInput || selectedCustomer?.address) && (
                    <input
                      type="text"
                      value={customerAddressInput}
                      onChange={(e) => setCustomerAddressInput(e.target.value)}
                      placeholder="Customer Address"
                      className="w-full h-8 px-2.5 rounded-lg border border-slate-300 bg-white text-xs"
                    />
                  )}

                  {selectedCustomer && canViewCustLedgers && (
                    <div className="p-2.5 rounded-lg bg-white border border-slate-200 grid grid-cols-3 gap-2 tabular-nums">
                      <div>
                        <div className="text-[10px] text-slate-500">Previous Purchases</div>
                        <div className="font-bold text-[#10182D]">{money(selectedCustomer.total_purchases)}</div>
                      </div>
                      <div className="text-center">
                        <div className="text-[10px] text-slate-500">Last Recovery</div>
                        <div className="font-bold text-emerald-700">
                          {Number(selectedCustomer.last_recovery_amount || 0) > 0
                            ? money(selectedCustomer.last_recovery_amount!)
                            : '—'}
                        </div>
                        {selectedCustomer.last_recovery_date && (
                          <div className="text-[9px] text-slate-400">{selectedCustomer.last_recovery_date}</div>
                        )}
                      </div>
                      <div className="text-end">
                        <div className="text-[10px] text-slate-500">Previous Balance</div>
                        <div className={`font-bold ${selectedCustomer.outstanding_dues > 0 ? 'text-rose-600' : 'text-emerald-700'}`}>
                          {money(selectedCustomer.outstanding_dues)}
                        </div>
                      </div>
                    </div>
                  )}

                  {selectedCustomer && selectedCustomer.default_discount_type !== 'none' && (
                    <label className="flex items-center justify-between p-2 rounded-lg bg-[#FAF3DC] text-[#10182D]">
                      <span>
                        Customer Offer:{' '}
                        <strong>
                          {selectedCustomer.default_discount_type === 'percentage'
                            ? `${selectedCustomer.default_discount_value}%`
                            : formatPKR(selectedCustomer.default_discount_value)}
                        </strong>
                      </span>
                      <input
                        type="checkbox"
                        checked={applyCustomerDiscount}
                        onChange={(e) => setApplyCustomerDiscount(e.target.checked)}
                      />
                    </label>
                  )}
                </div>

                {/* Quick Fabric Thaan / Cutting / Suit Piece Action */}
                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={() => setFabricModalOpen(true)}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#1D4ED8] hover:bg-blue-800 px-3 py-1.5 text-[11px] font-bold text-white cursor-pointer"
                  >
                    <Scissors className="w-3.5 h-3.5" />
                    {lang === 'ur' ? 'تھان / کٹنگ / سوٹ پیس شامل کریں' : 'Cut Fabric / Full Thaan / Suit Piece'}
                  </button>
                </div>

                {/* Cart Items */}
                {cart.length === 0 ? (
                  <div className="py-8 text-center text-xs text-slate-400 border border-dashed border-slate-200 rounded-lg">
                    {t(lang, 'noRecords')}
                  </div>
                ) : (
                  <div className="divide-y divide-slate-100 max-h-56 overflow-y-auto text-xs">
                    {cart.map((c) => (
                      <div key={c.product.id} className="py-2.5 flex items-center justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <div className="font-semibold text-[#10182D] truncate">
                            {c.product.name}
                            {c.product.brand_name ? ` (${c.product.brand_name})` : ''}
                          </div>
                          <div className="text-[11px] text-slate-500 truncate">
                            {[
                              c.product.subcategory,
                              c.product.size,
                              formatProductColorSummary(
                                c.product.color,
                                c.product.secondary_colors,
                                c.product.color_shade,
                                c.product.color_pattern
                              ),
                              c.product.quality,
                              c.product.material,
                              c.product.season,
                            ]
                              .filter(Boolean)
                              .join(' · ')}
                          </div>
                          <div className="text-slate-600 tabular-nums">
                            {formatPKR(c.product.final_selling_price)} × {c.quantity} {c.product.unit || 'pcs'}
                            {Number(c.product.per_meter_price || 0) > 0 ? ` (${formatPKR(c.product.per_meter_price!)}/m)` : ''}
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => updateCartQty(c.product.id, -1)}
                            className="w-7 h-7 rounded border border-slate-200 flex items-center justify-center cursor-pointer"
                          >
                            <Minus className="w-3 h-3" />
                          </button>
                          <span className="w-6 text-center font-semibold tabular-nums">{c.quantity}</span>
                          <button
                            type="button"
                            onClick={() => updateCartQty(c.product.id, 1)}
                            className="w-7 h-7 rounded border border-slate-200 flex items-center justify-center cursor-pointer"
                          >
                            <Plus className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() => updateCartQty(c.product.id, -c.quantity)}
                            className="p-1.5 text-red-500 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {/* Extra Bill Discount, Tax & Delivery */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs pt-2 border-t border-slate-200">
                  <select
                    value={extraType}
                    onChange={(e) => setExtraType(e.target.value as 'none' | 'percentage' | 'fixed')}
                    className="h-9 px-2 rounded-lg border border-slate-300 bg-white"
                  >
                    <option value="none">{t(lang, 'extraBillDiscount')}: {t(lang, 'none')}</option>
                    <option value="percentage">{t(lang, 'percentage')}</option>
                    <option value="fixed">Fixed ({shopCurrency})</option>
                  </select>
                  <input
                    type="number"
                    min={0}
                    disabled={extraType === 'none'}
                    value={extraValue}
                    onChange={(e) => setExtraValue(Math.max(0, Number(e.target.value)))}
                    placeholder={t(lang, 'discountAmount')}
                    className="h-9 px-2 rounded-lg border border-slate-300 tabular-nums disabled:bg-slate-100"
                  />
                  <input
                    type="number"
                    min={0}
                    max={100}
                    step="0.5"
                    value={taxPct}
                    onChange={(e) => setTaxPct(Math.max(0, Math.min(100, Number(e.target.value))))}
                    placeholder="Tax %"
                    title={t(lang, 'taxPct')}
                    className="h-9 px-2 rounded-lg border border-slate-300 tabular-nums"
                  />
                  <input
                    type="number"
                    min={0}
                    value={deliveryCharges}
                    onChange={(e) => setDeliveryCharges(Math.max(0, Number(e.target.value)))}
                    placeholder="Delivery Fee"
                    title="Delivery / Courier Charges"
                    className="h-9 px-2 rounded-lg border border-slate-300 tabular-nums"
                  />
                  {exceedsEmployeeCap && (
                    <div className="col-span-2 sm:col-span-4 p-2 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-[11px]">
                      Discount limit for your account: max {user.maxDiscountPct}% or {money(user.maxDiscountFixed)}.
                    </div>
                  )}
                  {extraType !== 'none' && (
                    <input
                      value={discountReason}
                      onChange={(e) => setDiscountReason(e.target.value)}
                      placeholder={t(lang, 'discountReason')}
                      className="col-span-2 sm:col-span-4 h-9 px-2.5 rounded-lg border border-slate-300"
                    />
                  )}
                </div>

                {/* Pre-Save Bill Totals Summary */}
                <div className="bg-slate-50 rounded-xl p-3.5 space-y-1.5 text-xs tabular-nums">
                  <div className="flex justify-between text-slate-500 text-[11px]">
                    <span>Total Products / Quantity</span>
                    <span>{cart.length} products · {cart.reduce((s, c) => s + c.quantity, 0)} qty</span>
                  </div>
                  <div className="flex justify-between text-slate-600">
                    <span>{t(lang, 'originalSubtotal')}</span>
                    <span>{money(originalSubtotal)}</span>
                  </div>
                  <div className="flex justify-between text-emerald-700">
                    <span>{t(lang, 'productDiscount')}</span>
                    <span>-{money(productDiscountTotal)}</span>
                  </div>
                  <div className="flex justify-between text-emerald-700">
                    <span>{t(lang, 'customerDiscount')}</span>
                    <span>-{money(customerDiscountTotal)}</span>
                  </div>
                  <div className="flex justify-between text-emerald-700">
                    <span>{t(lang, 'extraBillDiscount')}</span>
                    <span>-{money(extraDiscountAmount)}</span>
                  </div>
                  {taxAmount > 0 && (
                    <div className="flex justify-between text-slate-700">
                      <span>{t(lang, 'taxAmount')} ({taxPct}%)</span>
                      <span>{money(taxAmount)}</span>
                    </div>
                  )}
                  {cleanDelivery > 0 && (
                    <div className="flex justify-between text-slate-700">
                      <span>Delivery Charges</span>
                      <span>{money(cleanDelivery)}</span>
                    </div>
                  )}
                  <div className="flex justify-between font-bold text-base text-[#10182D] pt-2 border-t border-slate-200">
                    <span>{t(lang, 'finalPayable')}</span>
                    <span>{money(finalPayable)}</span>
                  </div>
                </div>

                {/* Payment Details (Easypaisa ONLY) */}
                <div className="grid grid-cols-2 gap-2.5 text-xs">
                  <div>
                    <label className="block font-medium text-slate-700 mb-1">{t(lang, 'paymentMethod')}</label>
                    <select
                      value="Easypaisa"
                      onChange={() => setPaymentMethod('Easypaisa')}
                      className="w-full h-10 px-2.5 rounded-lg border border-slate-300 bg-white font-semibold"
                    >
                      {PAYMENT_METHODS.map((m) => (
                        <option key={m} value={m}>
                          {m}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block font-medium text-slate-700 mb-1">{t(lang, 'amountReceived')}</label>
                    <input
                      type="number"
                      min={0}
                      value={amountReceivedInput}
                      onChange={(e) => setAmountReceivedInput(e.target.value)}
                      placeholder={String(finalPayable)}
                      className="w-full h-10 px-2.5 rounded-lg border border-slate-300 tabular-nums"
                    />
                  </div>
                </div>
                <div className="p-2 rounded-lg bg-emerald-50 border border-emerald-200 text-[11px] text-emerald-900 flex flex-wrap items-center justify-between gap-1">
                  <span className="font-semibold">Easypaisa ONLY: 03028808901</span>
                  <span>Account Name: <strong>Hassan Ayoub</strong></span>
                </div>

                {remainingBalance > 0 && (
                  <div className="p-2.5 rounded-lg bg-amber-50 border border-amber-200 flex justify-between text-xs font-semibold text-amber-900 tabular-nums">
                    <span>{t(lang, 'remainingBalance')}</span>
                    <span>{money(remainingBalance)}</span>
                  </div>
                )}
              </div>

              <button
                type="button"
                disabled={cart.length === 0 || submitting || exceedsEmployeeCap || !sellerName.trim()}
                onClick={() => void submitSale()}
                className="w-full h-11 rounded-xl bg-[#10182D] hover:bg-[#182342] text-[#D6AF37] font-semibold text-sm disabled:opacity-50 cursor-pointer"
              >
                {submitting ? t(lang, 'loading') : t(lang, 'completeSale')}
              </button>
            </div>
          </div>
        )}

        {/* Quick Full Customer Profile Modal */}
        {custModal && (
          <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
            <div className="bg-white rounded-2xl border border-slate-200 w-full max-w-md p-6 text-xs space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="font-semibold text-sm">{t(lang, 'addCustomer')} / Retailer Profile</h3>
                <button type="button" onClick={() => setCustModal(false)} className="cursor-pointer">
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <input
                  placeholder={`${t(lang, 'customerName')} *`}
                  value={newCust.name}
                  onChange={(e) => setNewCust({ ...newCust, name: e.target.value })}
                  className="w-full h-10 px-3 rounded-lg border border-slate-300"
                />
                <input
                  placeholder="Customer Shop Name (optional)"
                  value={newCust.shop_name}
                  onChange={(e) => setNewCust({ ...newCust, shop_name: e.target.value })}
                  className="w-full h-10 px-3 rounded-lg border border-slate-300"
                />
                <input
                  placeholder="Customer Shop Code (auto if empty)"
                  value={newCust.customer_code}
                  onChange={(e) => setNewCust({ ...newCust, customer_code: e.target.value })}
                  className="w-full h-10 px-3 rounded-lg border border-slate-300 font-mono"
                />
                <input
                  placeholder="Customer City (independent)"
                  value={newCust.city}
                  onChange={(e) => setNewCust({ ...newCust, city: e.target.value })}
                  className="w-full h-10 px-3 rounded-lg border border-slate-300"
                />
                <input
                  placeholder={t(lang, 'mobileNumber')}
                  value={newCust.phone}
                  onChange={(e) => setNewCust({ ...newCust, phone: e.target.value })}
                  className="w-full h-10 px-3 rounded-lg border border-slate-300 tabular-nums"
                />
                <input
                  placeholder="WhatsApp Number"
                  value={newCust.whatsapp}
                  onChange={(e) => setNewCust({ ...newCust, whatsapp: e.target.value })}
                  className="w-full h-10 px-3 rounded-lg border border-slate-300 tabular-nums"
                />
              </div>
              <input
                placeholder={t(lang, 'address')}
                value={newCust.address}
                onChange={(e) => setNewCust({ ...newCust, address: e.target.value })}
                className="w-full h-10 px-3 rounded-lg border border-slate-300"
              />
              <button
                type="button"
                onClick={() => void handleQuickCustomer()}
                className="w-full h-10 rounded-lg bg-[#10182D] text-[#D4AF37] font-semibold cursor-pointer"
              >
                {t(lang, 'save')}
              </button>
            </div>
          </div>
        )}

        {/* Employee Strict Non-Financial Save Confirmation Modal */}
        {completedShell && !isOwner && (
          <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
            <div className="bg-white rounded-2xl border border-slate-200 w-full max-w-sm p-6 text-xs space-y-4">
              <div className="flex items-center gap-2.5 text-emerald-700">
                <CheckCircle2 className="w-6 h-6 shrink-0" />
                <div>
                  <h3 className="font-semibold text-base text-[#10182D]">Bill Recorded</h3>
                  <p className="text-[11px] text-slate-500">Inventory deducted and synced cleanly.</p>
                </div>
              </div>
              <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-1.5 tabular-nums">
                <div className="flex justify-between">
                  <span className="text-slate-500">Reference #:</span>
                  <strong className="font-mono text-[#10182D]">{completedShell.invoiceNumber}</strong>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Seller:</span>
                  <strong className="text-[#10182D]">{completedShell.employeeName}</strong>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Line Items / Units:</span>
                  <strong>{completedShell.itemCount} items ({completedShell.totalUnits} pcs)</strong>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Timestamp:</span>
                  <span>{formatDateWithDay(completedShell.txDate, lang)} {completedShell.txTime} PKT</span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setCompletedShell(null)}
                className="w-full h-10 rounded-xl bg-[#10182D] text-[#D6AF37] font-semibold cursor-pointer"
              >
                Start Next Bill
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Owner Full Financial Invoice Post-Sale Modal (Printable in isolation across 58mm/80mm/A4/A5) */}
      {completedSale && isOwner && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-3 sm:p-5 overflow-y-auto print:static print:bg-white print:p-0">
          <div className="bg-slate-100 rounded-2xl border border-slate-300 shadow-2xl w-full max-w-4xl max-h-[94vh] flex flex-col overflow-hidden print:max-h-none print:border-0 print:shadow-none print:bg-white">
            <div className="p-3 sm:p-4 border-b border-slate-200 bg-white space-y-2.5 no-print">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-emerald-700">
                  <CheckCircle2 className="w-5 h-5" />
                  <div>
                    <div className="font-bold text-sm text-[#10182D]">{completedSale.invoice_number} Saved</div>
                    <div className="text-[11px] text-slate-500">
                      Seller: {completedSale.employee_name} · {money(completedSale.final_payable)}
                      {completedSale.customer_city ? ` · ${completedSale.customer_city}` : ''}
                    </div>
                  </div>
                </div>
              </div>
              <InvoicePrintToolbar
                sale={completedSale}
                settings={settings}
                currentUser={user}
                paperSize={receiptLayout}
                onPaperSizeChange={setReceiptLayout}
                copyType={receiptCopyType}
                onCopyTypeChange={setReceiptCopyType}
                onNotify={onNotify}
                onClose={() => setCompletedSale(null)}
                showReprintButton
                onReprintClick={async (copy) => {
                  await recordInvoiceReprintInShop(user.shopId, completedSale.id, copy, user).catch(() => {});
                  setCompletedSale((prev) =>
                    prev
                      ? {
                          ...prev,
                          reprint_count: Number(prev.reprint_count || 0) + 1,
                          last_print_copy_type: copy,
                        }
                      : prev
                  );
                }}
              />
            </div>

            <div className="p-4 sm:p-6 overflow-y-auto print:p-0 print:overflow-visible">
              <div className={`print-receipt-root receipt-paper-${receiptLayout}`}>
                <InvoiceVisualCard
                  sale={completedSale}
                  settings={settings}
                  config={invoiceCfg}
                  lang={lang}
                  paperSize={receiptLayout}
                  copyType={receiptCopyType}
                />
              </div>
            </div>
          </div>
        </div>
      )}

      {/* AI Voice & Urdu/English Bill Draft Modal */}
      {aiBillModal && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4 overflow-y-auto no-print">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-2xl p-5 space-y-4 text-xs">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <div>
                <h3 className="font-display text-base font-bold text-[#10182D] flex items-center gap-2">
                  <Sparkles className="w-4 h-4 text-[#A8821A]" />
                  AI Voice &amp; Urdu Bill Assistant
                </h3>
                <p className="text-[11px] text-slate-500">
                  Speak or type items in Urdu, Roman Urdu, or English. Catalog prices &amp; totals are server-verified before adding to your bill.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  stopListeningRef.current?.();
                  setAiListening(false);
                  setAiBillModal(false);
                }}
                className="p-1.5 rounded-lg hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <span className="font-semibold text-slate-600">Language:</span>
              {(['ur', 'en', 'hi'] as const).map((code) => (
                <button
                  key={code}
                  type="button"
                  onClick={() => setAiBillLang(code)}
                  className={`px-3 py-1 rounded-md border font-semibold cursor-pointer ${
                    aiBillLang === code
                      ? 'bg-[#10182D] text-[#D6AF37] border-[#10182D]'
                      : 'bg-white text-slate-700 border-slate-200'
                  }`}
                >
                  {code === 'ur' ? 'اردو (Urdu)' : code === 'hi' ? 'Hindi' : 'English'}
                </button>
              ))}
            </div>

            <div className="space-y-2">
              <div className="flex gap-2">
                <textarea
                  rows={2}
                  value={aiBillPrompt}
                  onChange={(e) => setAiBillPrompt(e.target.value)}
                  placeholder={
                    aiBillLang === 'ur'
                      ? 'مثال: 2 بلیک لان سوٹ اور 1 سفید کرتا لکھیں...'
                      : 'e.g. "2 black lawn suits and 1 white kurta with 200 discount"'
                  }
                  className="flex-1 p-2.5 rounded-xl border border-slate-300 text-xs focus:outline-none focus:border-[#10182D]"
                />
                {isSpeechRecognitionAvailable() && (
                  <button
                    type="button"
                    onClick={handleToggleAiMic}
                    className={`px-3.5 rounded-xl border font-semibold flex flex-col items-center justify-center gap-1 cursor-pointer shrink-0 ${
                      aiListening
                        ? 'bg-rose-600 text-white border-rose-700 animate-pulse'
                        : 'bg-slate-50 text-[#10182D] border-slate-300 hover:bg-slate-100'
                    }`}
                  >
                    {aiListening ? <Square className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
                    <span className="text-[10px]">{aiListening ? 'Stop' : 'Speak'}</span>
                  </button>
                )}
              </div>

              <button
                type="button"
                disabled={aiBillBusy || !aiBillPrompt.trim()}
                onClick={() => void handleRunAiBillDraft()}
                className="w-full h-10 rounded-xl bg-[#10182D] hover:bg-[#182342] text-[#D6AF37] font-semibold disabled:opacity-50 cursor-pointer"
              >
                {aiBillBusy ? 'Drafting & Verifying Catalog Prices...' : 'Draft Verified Bill Preview'}
              </button>
            </div>

            {aiBillError && (
              <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 font-medium">
                {aiBillError}
              </div>
            )}

            {aiBillResult && (
              <div className="space-y-3 border-t border-slate-200 pt-3">
                <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
                  <div className="text-[10px] font-bold uppercase text-slate-500">AI Confirmation Preview</div>
                  {aiBillResult.spokenConfirmationUr && (
                    <div className="text-slate-800 font-medium" dir="rtl">
                      {aiBillResult.spokenConfirmationUr}
                    </div>
                  )}
                  {aiBillResult.spokenConfirmationEn && (
                    <div className="text-slate-600">{aiBillResult.spokenConfirmationEn}</div>
                  )}
                </div>

                {aiBillResult.draft.warnings.length > 0 && (
                  <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 space-y-1">
                    {aiBillResult.draft.warnings.map((w, idx) => (
                      <div key={idx} className="flex items-center gap-1.5">
                        <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                        <span>{w}</span>
                      </div>
                    ))}
                  </div>
                )}

                {aiBillResult.draft.unmatchedQueries.length > 0 && (
                  <div className="p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800">
                    Unmatched items: {aiBillResult.draft.unmatchedQueries.join(', ')}
                  </div>
                )}

                {aiBillResult.draft.items.length > 0 && (
                  <div className="border border-slate-200 rounded-xl overflow-hidden">
                    <table className="w-full text-left border-collapse">
                      <thead className="bg-slate-50 text-[10px] uppercase text-slate-500">
                        <tr>
                          <th className="p-2.5">Product</th>
                          <th className="p-2.5 text-center">Qty</th>
                          <th className="p-2.5 text-right">Unit Price</th>
                          <th className="p-2.5 text-right">Discount</th>
                          <th className="p-2.5 text-right">Line Total</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 tabular-nums">
                        {aiBillResult.draft.items.map((it) => (
                          <tr key={it.productId}>
                            <td className="p-2.5">
                              <div className="font-semibold text-[#10182D]">{it.productName}</div>
                              <div className="text-[10px] text-slate-500">
                                {it.productCode} {it.color ? `· ${it.color}` : ''} {it.size ? `· ${it.size}` : ''} · Stock: {it.availableStock}
                              </div>
                            </td>
                            <td className="p-2.5 text-center font-bold">{it.quantity}</td>
                            <td className="p-2.5 text-right">{money(it.unitPricePkr)}</td>
                            <td className="p-2.5 text-right text-emerald-700">
                              {it.lineDiscountPkr > 0 ? `-${money(it.lineDiscountPkr)}` : '—'}
                            </td>
                            <td className="p-2.5 text-right font-bold text-[#10182D]">{money(it.lineTotalPkr)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    <div className="p-3 bg-slate-50 border-t border-slate-200 flex items-center justify-between font-bold text-sm text-[#10182D] tabular-nums">
                      <span>Server-Verified Total (Requires Your Confirmation):</span>
                      <span>{money(aiBillResult.draft.payableTotalPkr)}</span>
                    </div>
                  </div>
                )}

                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setAiBillResult(null)}
                    className="h-9 px-4 rounded-lg border border-slate-300 font-semibold cursor-pointer"
                  >
                    Clear Draft
                  </button>
                  <button
                    type="button"
                    disabled={aiBillResult.draft.items.filter((i) => i.quantity > 0).length === 0}
                    onClick={handleApplyAiBillDraft}
                    className="h-9 px-4 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white font-semibold disabled:opacity-50 cursor-pointer"
                  >
                    Confirm &amp; Add Items to Cart
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {fabricModalOpen && (
        <PosFabricThaanModal
          thaans={fabricThaans}
          products={products}
          unitConfig={fabricUnitCfg}
          isUrdu={lang === 'ur'}
          onClose={() => setFabricModalOpen(false)}
          onAddSelection={handleAddFabricSelection}
        />
      )}
    </>
  );
}
