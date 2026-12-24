import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { doc, updateDoc } from 'firebase/firestore';
import {
  AlertTriangle,
  BookOpen,
  CheckCircle2,
  Download,
  Edit3,
  FolderTree,
  Layers,
  Palette,
  Plus,
  Printer,
  Receipt,
  Search,
  ShieldCheck,
  Trash2,
  Truck,
  X,
} from 'lucide-react';
import { db } from '../lib/firebase';
import {
  ALL_DEFAULT_SIZES,
  CLOTHING_CATEGORIES,
  DEFAULT_CLOTHING_BRANDS,
  DEFAULT_CLOTHING_QUALITIES,
  DEFAULT_DESIGNS,
  PRODUCT_SEASONS,
  PRODUCT_UNITS,
  getBuiltInClothingCatalog,
  getDefaultSeasonForCategory,
  getDefaultUnitForCategory,
  getRecommendedSizesForCategory,
  isFabricOrMeterUnit,
  searchCatalogTemplates,
} from '../lib/clothingCatalog';
import { formatProductColorSummary } from '../lib/colorMaster';
import {
  addCustomCatalogOptionInShop,
  createPurchaseAndRestockInShop,
  createSupplierInShop,
  fetchShopPurchases,
  fetchShopSuppliers,
  subscribeShopBrands,
  subscribeShopCatalogCategories,
  subscribeShopCatalogColors,
  subscribeShopCatalogPreferences,
  subscribeShopCatalogProducts,
  subscribeShopProducts,
  upsertBrandInShop,
} from '../lib/firebaseStoreOps';
import { downloadPurchaseReceiptPDF } from '../lib/exportUtils';
import { isDateInRange, resolveKarachiDateRange } from '../lib/timePkt';
import { formatPKR, t } from '../i18n';
import {
  formatDateWithDay,
  formatDDMMYYYY,
  getKarachiCurrentYear,
  getKarachiTodayISO,
  getWeekdayName,
} from '../lib/dateUtils';
import { DateFilterBar, DatePickerWithDay } from './DateControls';
import { SearchableSelect, type SearchableOption } from './SearchableSelect';
import { AddCatalogProductModal } from './AddCatalogProductModal';
import { CategoryManagementModal } from './CategoryManagementModal';
import { ColorManagementModal } from './ColorManagementModal';
import { UniversalColorPicker } from './UniversalColorPicker';
import type {
  Brand,
  CatalogCategoryNode,
  CatalogColorItem,
  CatalogProductTemplate,
  DatePreset,
  Language,
  Product,
  ProductSeason,
  Purchase,
  ShopCatalogPreferences,
  ShopSettings,
  Supplier,
  User,
} from '../types';

interface PurchaseViewProps {
  lang: Language;
  user: User;
  settings?: ShopSettings | null;
  defaultTab?: 'new-purchase' | 'purchases' | 'suppliers';
  onNotify: (msg: string, type?: 'success' | 'error') => void;
}

interface DraftPurchaseItem {
  product_code: string;
  barcode: string;
  product_name: string;
  urdu_name: string;
  catalog_id: string;
  category: string;
  subcategory: string;
  sub_subcategory: string;
  material: string;
  brand_name: string;
  quality: string;
  color: string;
  color_shade: string;
  secondary_colors: string[];
  color_pattern: string;
  color_code: string;
  size: string;
  design: string;
  season: ProductSeason;
  unit: string;
  quantity: number;
  min_stock_level: number;
  per_meter_price: number;
  total_meters: number;
  purchase_price: number;
  regular_selling_price: number;
  wholesale_price: number;
  discount_type: 'none' | 'percentage' | 'fixed';
  discount_amount: number;
  offer_status: 'active' | 'inactive' | 'scheduled';
  offer_start_date: string;
  offer_end_date: string;
}

const emptyItem = (): DraftPurchaseItem => ({
  product_code: '',
  barcode: '',
  product_name: '',
  urdu_name: '',
  catalog_id: '',
  category: '',
  subcategory: '',
  sub_subcategory: '',
  material: '',
  brand_name: '',
  quality: '',
  color: '',
  color_shade: '',
  secondary_colors: [],
  color_pattern: '',
  color_code: '',
  size: '',
  design: '',
  season: 'All Season',
  unit: 'Piece',
  quantity: 1,
  min_stock_level: 5,
  per_meter_price: 0,
  total_meters: 0,
  purchase_price: 0,
  regular_selling_price: 0,
  wholesale_price: 0,
  discount_type: 'none',
  discount_amount: 0,
  offer_status: 'active',
  offer_start_date: '',
  offer_end_date: '',
});

const PURCHASE_PAYMENT_METHODS = ['Easypaisa'] as const;

export function PurchaseView({
  lang,
  user,
  settings = null,
  defaultTab = 'new-purchase',
  onNotify,
}: PurchaseViewProps) {
  const canManage = user.role === 'owner' || user.role === 'super_admin' || user.permissions.canManagePurchases;
  const isOwner = user.role === 'owner' || user.role === 'super_admin';
  const canViewPurchaseCost =
    user.role === 'owner' || user.role === 'super_admin' || user.permissions.canViewPurchasePrice;

  const [tab, setTab] = useState<'new-purchase' | 'purchases' | 'suppliers'>(defaultTab);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [purchases, setPurchases] = useState<Purchase[]>([]);
  const [brands, setBrands] = useState<Brand[]>([]);
  const [shopProducts, setShopProducts] = useState<Product[]>([]);
  const [customCatalog, setCustomCatalog] = useState<CatalogProductTemplate[]>([]);
  const [catalogNodes, setCatalogNodes] = useState<CatalogCategoryNode[]>([]);
  const [catalogColors, setCatalogColors] = useState<CatalogColorItem[]>([]);
  const [catalogPrefs, setCatalogPrefs] = useState<ShopCatalogPreferences>({
    id: 'preferences',
    shopId: user.shopId,
    customCategories: [],
    customQualities: [],
    customSizes: [],
    customDesigns: [],
    customColors: [],
    updatedAtUtc: '',
  });
  const [search, setSearch] = useState('');
  const [datePreset, setDatePreset] = useState<DatePreset>('all');
  const [startDate, setStartDate] = useState(getKarachiTodayISO());
  const [endDate, setEndDate] = useState(getKarachiTodayISO());
  const [selectedYear, setSelectedYear] = useState<number>(getKarachiCurrentYear());

  // Smart 17-Field Add Stock state
  const [smartItem, setSmartItem] = useState<DraftPurchaseItem>(() => emptyItem());
  const [smartProductQuery, setSmartProductQuery] = useState('');
  const [smartPickerOpen, setSmartPickerOpen] = useState(false);
  const [catalogModalOpen, setCatalogModalOpen] = useState(false);
  const [catModalOpen, setCatModalOpen] = useState(false);
  const [colorModalOpen, setColorModalOpen] = useState(false);

  const [supplierName, setSupplierName] = useState('');
  const [supplierPhone, setSupplierPhone] = useState('');
  const [purchaseDate, setPurchaseDate] = useState(getKarachiTodayISO());
  const [notes, setNotes] = useState('');
  const [discountAmount, setDiscountAmount] = useState(0);
  const [additionalExpenses, setAdditionalExpenses] = useState(0);
  const [paymentMethod, setPaymentMethod] = useState<string>('Easypaisa');
  const [paymentStatus, setPaymentStatus] = useState<'paid' | 'partial' | 'unpaid'>('paid');
  const [paidAmountInput, setPaidAmountInput] = useState<string>('');
  const [receivedBy, setReceivedBy] = useState(user.name);
  const [authorizedBy, setAuthorizedBy] = useState(user.name);
  const [items, setItems] = useState<DraftPurchaseItem[]>([]);
  const [saving, setSaving] = useState(false);

  const [supForm, setSupForm] = useState({ name: '', phone: '', address: '', notes: '' });
  const [editingPurchase, setEditingPurchase] = useState<Purchase | null>(null);

  const [selectedReceipt, setSelectedReceipt] = useState<Purchase | null>(null);
  const [receiptPaperSize, setReceiptPaperSize] = useState<'58mm' | '80mm' | 'a4'>('80mm');

  const builtInCatalog = useMemo(() => getBuiltInClothingCatalog(), []);

  useEffect(() => {
    setTab(defaultTab);
  }, [defaultTab]);

  useEffect(() => {
    const unsubBrands = subscribeShopBrands(user.shopId, setBrands);
    const unsubProds = subscribeShopProducts(user.shopId, canViewPurchaseCost, setShopProducts);
    const unsubCustomCatalog = subscribeShopCatalogProducts(user.shopId, setCustomCatalog);
    const unsubCatNodes = subscribeShopCatalogCategories(user.shopId, setCatalogNodes);
    const unsubCatColors = subscribeShopCatalogColors(user.shopId, setCatalogColors);
    const unsubPrefs = subscribeShopCatalogPreferences(user.shopId, setCatalogPrefs);
    return () => {
      unsubBrands();
      unsubProds();
      unsubCustomCatalog();
      unsubCatNodes();
      unsubCatColors();
      unsubPrefs();
    };
  }, [user.shopId, canViewPurchaseCost]);

  const loadData = useCallback(async () => {
    try {
      const [sRows, pRows] = await Promise.all([
        fetchShopSuppliers(user.shopId),
        canViewPurchaseCost || canManage ? fetchShopPurchases(user.shopId) : Promise.resolve([]),
      ]);
      setSuppliers(sRows);
      setPurchases(pRows);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to load purchases', 'error');
    }
  }, [user.shopId, canViewPurchaseCost, canManage, onNotify]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  // Auto-fill supplier phone when matching an existing supplier name
  const handleSupplierNameChange = (val: string) => {
    setSupplierName(val);
    const match = suppliers.find((s) => s.name.trim().toLowerCase() === val.trim().toLowerCase());
    if (match && match.phone) {
      setSupplierPhone(match.phone);
    }
  };

  // Option lists for SearchableSelect dropdowns
  const disabledCategoryNames = useMemo(
    () =>
      new Set(
        catalogNodes
          .filter((n) => n.disabled && (n.level === 'main' || n.level === 'subcategory'))
          .map((n) => n.name.trim().toLowerCase())
      ),
    [catalogNodes]
  );

  const categoryOptions: SearchableOption[] = useMemo(() => {
    const seen = new Set<string>();
    const out: SearchableOption[] = [];

    for (const node of catalogNodes) {
      if (node.disabled || (node.level !== 'main' && node.level !== 'subcategory')) continue;
      const key = node.name.trim().toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        out.push({
          value: node.name,
          label: node.name,
          subtitle: node.urduName || (node.parentName ? `${node.parentName} (${node.level})` : 'Custom Category'),
        });
      }
    }

    for (const c of catalogPrefs.customCategories) {
      const key = c.trim().toLowerCase();
      if (!seen.has(key) && !disabledCategoryNames.has(key)) {
        seen.add(key);
        out.push({ value: c, label: c, subtitle: 'Custom Category' });
      }
    }

    for (const c of CLOTHING_CATEGORIES) {
      const key = c.name.toLowerCase();
      if (!seen.has(key) && !disabledCategoryNames.has(key)) {
        seen.add(key);
        out.push({ value: c.name, label: c.name, subtitle: `${c.urduName} · ${c.mainGroup}` });
      }
    }

    return out;
  }, [catalogNodes, catalogPrefs.customCategories, disabledCategoryNames]);

  const subcategoryOptions: SearchableOption[] = useMemo(() => {
    const out: SearchableOption[] = [];
    const seen = new Set<string>();
    const catLower = smartItem.category.trim().toLowerCase();
    for (const n of catalogNodes) {
      if (n.disabled) continue;
      if (n.level !== 'subcategory' && n.level !== 'sub_subcategory') continue;
      if (catLower && n.parentName && n.parentName.toLowerCase() !== catLower) continue;
      const key = n.name.trim().toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        out.push({ value: n.name, label: n.name, subtitle: n.urduName || n.parentName || n.level });
      }
    }
    const matchedCat = CLOTHING_CATEGORIES.find((c) => c.name.toLowerCase() === catLower);
    if (matchedCat) {
      if (matchedCat.defaultSubcategory && !seen.has(matchedCat.defaultSubcategory.toLowerCase())) {
        seen.add(matchedCat.defaultSubcategory.toLowerCase());
        out.push({ value: matchedCat.defaultSubcategory, label: matchedCat.defaultSubcategory, subtitle: matchedCat.mainGroup });
      }
      for (const b of matchedCat.baseProducts) {
        if (b.subcategory && !seen.has(b.subcategory.toLowerCase())) {
          seen.add(b.subcategory.toLowerCase());
          out.push({ value: b.subcategory, label: b.subcategory });
        }
      }
    }
    return out;
  }, [catalogNodes, smartItem.category]);

  const brandOptions: SearchableOption[] = useMemo(() => {
    const shopSet = new Set(brands.map((b) => b.name.trim().toLowerCase()));
    const list: SearchableOption[] = brands.map((b) => ({
      value: b.name,
      label: b.name,
      badge: 'Shop Brand',
    }));
    for (const def of DEFAULT_CLOTHING_BRANDS) {
      if (!shopSet.has(def.toLowerCase())) {
        list.push({ value: def, label: def, badge: 'Catalog' });
      }
    }
    return list;
  }, [brands]);

  const qualityOptions: SearchableOption[] = useMemo(
    () =>
      Array.from(new Set([...catalogPrefs.customQualities, ...DEFAULT_CLOTHING_QUALITIES])).map((q) => ({
        value: q,
        label: q,
      })),
    [catalogPrefs.customQualities]
  );

  const smartSizeOptions: SearchableOption[] = useMemo(() => {
    const rec = smartItem.category
      ? getRecommendedSizesForCategory(smartItem.category, catalogPrefs.customSizes)
      : [...catalogPrefs.customSizes, ...ALL_DEFAULT_SIZES];
    return Array.from(new Set([...rec, ...ALL_DEFAULT_SIZES, ...catalogPrefs.customSizes])).map((s) => ({
      value: s,
      label: s,
    }));
  }, [smartItem.category, catalogPrefs.customSizes]);

  const designOptions: SearchableOption[] = useMemo(
    () =>
      Array.from(new Set([...catalogPrefs.customDesigns, ...DEFAULT_DESIGNS])).map((d) => ({
        value: d,
        label: d,
      })),
    [catalogPrefs.customDesigns]
  );

  const supplierOptions: SearchableOption[] = useMemo(
    () =>
      suppliers.map((s) => ({
        value: s.name,
        label: s.name,
        subtitle: s.phone || s.address || undefined,
        badge: canViewPurchaseCost && s.total_supplied > 0 ? formatPKR(s.total_supplied) : undefined,
      })),
    [suppliers, canViewPurchaseCost]
  );

  // Unified bilingual product search across: (A) Actual Shop Stock, (B) Custom Catalog, (C) Built-in Hierarchical Catalog
  const smartSearchResults = useMemo(() => {
    const q = smartProductQuery.trim().toLowerCase();
    const tokens = q ? q.split(/\s+/).filter(Boolean) : [];
    const catFilter = smartItem.category.trim().toLowerCase();
    const subFilter = smartItem.subcategory.trim().toLowerCase();

    const matchedStock = shopProducts
      .filter((p) => {
        if (catFilter && p.category.trim().toLowerCase() !== catFilter) return false;
        if (subFilter && (p.subcategory || '').trim().toLowerCase() !== subFilter) return false;
        if (tokens.length === 0) return true;
        const hay = `${p.name} ${p.urdu_name || ''} ${p.category} ${p.subcategory || ''} ${p.material || ''} ${p.brand_name || ''} ${p.product_code} ${p.barcode} ${p.quality} ${p.size} ${p.color} ${p.color_shade || ''} ${(p.secondary_colors || []).join(' ')} ${p.color_pattern || ''} ${p.color_code || ''} ${p.design || ''}`.toLowerCase();
        return tokens.every((tk) => hay.includes(tk));
      })
      .slice(0, 20);

    const matchedCustom = searchCatalogTemplates(customCatalog, smartProductQuery, {
      category: smartItem.category || undefined,
      subcategory: smartItem.subcategory || undefined,
      limit: 25,
    });

    const matchedBuiltIn = searchCatalogTemplates(builtInCatalog, smartProductQuery, {
      category: smartItem.category || undefined,
      subcategory: smartItem.subcategory || undefined,
      limit: 45,
    });

    return { matchedStock, matchedCustom, matchedBuiltIn };
  }, [shopProducts, customCatalog, builtInCatalog, smartProductQuery, smartItem.category, smartItem.subcategory]);

  const applyStockProductToSmart = (p: Product) => {
    setSmartItem((prev) => ({
      ...prev,
      product_code: p.product_code,
      barcode: p.barcode,
      product_name: p.name,
      urdu_name: p.urdu_name || '',
      catalog_id: p.catalog_id || '',
      category: p.category,
      subcategory: p.subcategory || '',
      sub_subcategory: p.sub_subcategory || '',
      material: p.material || '',
      // Only carry over brand if already explicitly stored on this shop's verified SKU
      brand_name: p.brand_name || '',
      quality: p.quality || '',
      color: p.color || '',
      color_shade: p.color_shade || '',
      secondary_colors: Array.isArray(p.secondary_colors) ? p.secondary_colors : [],
      color_pattern: p.color_pattern || '',
      color_code: p.color_code || '',
      size: p.size || '',
      design: p.design || '',
      season: (p.season as ProductSeason) || getDefaultSeasonForCategory(p.category),
      unit: p.unit || getDefaultUnitForCategory(p.category),
      min_stock_level: p.min_stock_level ?? 5,
      per_meter_price: p.per_meter_price || 0,
      total_meters: prev.total_meters || 0,
      purchase_price: canViewPurchaseCost ? p.purchase_price || 0 : 0,
      regular_selling_price: p.regular_selling_price || 0,
      wholesale_price: p.wholesale_price || 0,
    }));
    setSmartProductQuery(p.name);
    setSmartPickerOpen(false);
  };

  const applyTemplateToSmart = (tpl: CatalogProductTemplate) => {
    setSmartItem((prev) => ({
      ...prev,
      product_code: '',
      barcode: tpl.barcode || '',
      product_name: tpl.name,
      urdu_name: tpl.urdu_name || '',
      catalog_id: tpl.id,
      category: tpl.category,
      subcategory: tpl.subcategory || prev.subcategory || '',
      sub_subcategory: tpl.sub_subcategory || prev.sub_subcategory || '',
      material: tpl.material || prev.material || '',
      // Strict Rule: NEVER auto-assign a brand unless explicitly chosen by user on a custom template
      brand_name: tpl.isCustom && tpl.default_brand ? tpl.default_brand : '',
      quality: tpl.default_quality || prev.quality || '',
      color: tpl.default_color || prev.color || '',
      color_shade: tpl.default_color_shade || prev.color_shade || '',
      secondary_colors: prev.secondary_colors || [],
      color_pattern: tpl.default_color_pattern || prev.color_pattern || '',
      size: tpl.default_size || prev.size || '',
      design: tpl.default_design || prev.design || '',
      season: tpl.default_season || getDefaultSeasonForCategory(tpl.category),
      unit: tpl.default_unit || getDefaultUnitForCategory(tpl.category),
      purchase_price: canViewPurchaseCost ? tpl.default_purchase_price || 0 : 0,
      regular_selling_price: tpl.default_selling_price || 0,
      wholesale_price: tpl.default_wholesale_price || 0,
    }));
    setSmartProductQuery(tpl.name);
    setSmartPickerOpen(false);
  };

  const matchingRestockSku = useMemo(() => {
    if (!smartItem.product_name.trim() || !smartItem.category.trim()) return null;
    const targetSecKey = smartItem.secondary_colors.map((c) => c.trim().toLowerCase()).filter(Boolean).sort().join('|');
    return (
      shopProducts.find((p) => {
        const epSecKey = (p.secondary_colors || []).map((c) => c.trim().toLowerCase()).filter(Boolean).sort().join('|');
        return (
          p.name.trim().toLowerCase() === smartItem.product_name.trim().toLowerCase() &&
          p.category.trim().toLowerCase() === smartItem.category.trim().toLowerCase() &&
          (p.brand_name || '').trim().toLowerCase() === smartItem.brand_name.trim().toLowerCase() &&
          (p.quality || '').trim().toLowerCase() === smartItem.quality.trim().toLowerCase() &&
          (p.size || '').trim().toLowerCase() === smartItem.size.trim().toLowerCase() &&
          (p.color || '').trim().toLowerCase() === smartItem.color.trim().toLowerCase() &&
          epSecKey === targetSecKey &&
          (p.color_pattern || '').trim().toLowerCase() === smartItem.color_pattern.trim().toLowerCase() &&
          (p.design || '').trim().toLowerCase() === smartItem.design.trim().toLowerCase()
        );
      }) || null
    );
  }, [
    shopProducts,
    smartItem.product_name,
    smartItem.category,
    smartItem.brand_name,
    smartItem.quality,
    smartItem.size,
    smartItem.color,
    smartItem.secondary_colors,
    smartItem.color_pattern,
    smartItem.design,
  ]);

  const smartBarcodeConflict = useMemo(() => {
    const code = smartItem.barcode.trim().toLowerCase();
    if (!code) return null;
    const hit = shopProducts.find((p) => (p.barcode || '').trim().toLowerCase() === code);
    if (!hit) return null;
    // Allow when restocking that exact same SKU
    if (matchingRestockSku && hit.id === matchingRestockSku.id) return null;
    if (smartItem.product_code && hit.product_code.toLowerCase() === smartItem.product_code.toLowerCase()) return null;
    return hit;
  }, [smartItem.barcode, smartItem.product_code, shopProducts, matchingRestockSku]);

  const filteredPurchases = useMemo(() => {
    const range = resolveKarachiDateRange(datePreset, startDate, endDate, datePreset === 'all' ? selectedYear : null);
    const q = search.trim().toLowerCase();
    return purchases.filter((p) => {
      if (!isDateInRange(p.purchase_date, range)) return false;
      if (!q) return true;
      return (
        p.purchase_number.toLowerCase().includes(q) ||
        p.supplier_name.toLowerCase().includes(q) ||
        p.employee_name.toLowerCase().includes(q)
      );
    });
  }, [purchases, datePreset, startDate, endDate, selectedYear, search]);

  // Total calculation includes smartItem when no batch items or combined with batch items
  const effectiveDraftItems: DraftPurchaseItem[] = useMemo(() => {
    if (items.length > 0 && smartItem.product_name.trim()) {
      return [...items, smartItem];
    }
    if (items.length > 0) return items;
    return [smartItem];
  }, [items, smartItem]);

  const subtotalDraftAmount = effectiveDraftItems.reduce(
    (sum, it) => sum + Math.max(0, it.quantity) * Math.max(0, it.purchase_price),
    0
  );
  const finalDraftAmount = Math.max(
    0,
    subtotalDraftAmount - Math.max(0, discountAmount) + Math.max(0, additionalExpenses)
  );
  const effectivePaidAmount =
    paymentStatus === 'paid'
      ? finalDraftAmount
      : paymentStatus === 'unpaid'
        ? 0
        : Math.min(finalDraftAmount, Math.max(0, Number(paidAmountInput || 0)));
  const draftRemainingBalance = Math.max(0, finalDraftAmount - effectivePaidAmount);

  const persistSmartBrandIfCustom = async (bName: string) => {
    const clean = bName.trim();
    if (!clean) return;
    if (!brands.some((b) => b.name.trim().toLowerCase() === clean.toLowerCase())) {
      await upsertBrandInShop(user.shopId, user, clean, '').catch(() => {});
    }
  };

  const handleAddSmartToBatch = () => {
    if (!smartItem.product_name.trim() || !smartItem.category.trim()) {
      onNotify(
        lang === 'ur' ? 'پروڈکٹ کا نام اور کیٹیگری منتخب کریں' : 'Please select Product Name and Category first.',
        'error'
      );
      return;
    }
    if (smartBarcodeConflict) {
      onNotify(
        `Duplicate Barcode: "${smartItem.barcode.trim()}" belongs to "${smartBarcodeConflict.name}".`,
        'error'
      );
      return;
    }
    setItems((prev) => [...prev, { ...smartItem }]);
    setSmartItem(emptyItem());
    setSmartProductQuery('');
    onNotify(lang === 'ur' ? 'آئٹم بیچ لسٹ میں شامل ہو گیا' : 'Added to multi-item invoice batch');
  };

  const handleSavePurchase = async (e: FormEvent) => {
    e.preventDefault();
    if (!canManage) {
      onNotify('Permission denied to record purchases.', 'error');
      return;
    }
    if (smartBarcodeConflict && smartItem.product_name.trim()) {
      onNotify(
        `Duplicate Barcode: "${smartItem.barcode.trim()}" belongs to "${smartBarcodeConflict.name}".`,
        'error'
      );
      return;
    }
    const itemsToSubmit = effectiveDraftItems.filter((it) => it.product_name.trim() && it.category.trim());
    if (itemsToSubmit.length === 0) {
      onNotify(
        lang === 'ur' ? 'کم از کم ایک پروڈکٹ اور کیٹیگری منتخب کریں' : 'Select at least one product and category before saving stock.',
        'error'
      );
      return;
    }
    setSaving(true);
    try {
      for (const it of itemsToSubmit) {
        if (it.brand_name.trim()) {
          await persistSmartBrandIfCustom(it.brand_name);
        }
      }
      const saved = await createPurchaseAndRestockInShop(user.shopId, user, {
        supplier_name: supplierName.trim() || 'Direct Stock',
        supplier_phone: supplierPhone,
        purchase_date: purchaseDate,
        discount_amount: discountAmount,
        additional_expenses: additionalExpenses,
        payment_method: paymentMethod,
        payment_status: paymentStatus,
        paid_amount: effectivePaidAmount,
        received_by: receivedBy.trim() || user.name,
        authorized_by: authorizedBy.trim() || user.name,
        shop_name: settings?.shop_name || user.shopName || 'MUZAMMIL COLLECTION',
        notes,
        items: itemsToSubmit,
      });
      onNotify(
        lang === 'ur'
          ? 'اسٹاک کامیابی سے محفوظ ہو گیا اور دکان کے اسٹاک میں شامل ہو گیا'
          : 'Stock saved, inventory updated & existing SKUs restocked cleanly'
      );
      setSupplierName('');
      setSupplierPhone('');
      setNotes('');
      setDiscountAmount(0);
      setAdditionalExpenses(0);
      setPaymentMethod('Easypaisa');
      setPaymentStatus('paid');
      setPaidAmountInput('');
      setSmartItem(emptyItem());
      setSmartProductQuery('');
      setItems([]);
      setTab('purchases');
      await loadData();
      if (canViewPurchaseCost) {
        setSelectedReceipt(saved);
      }
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to save purchase', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleCreateSupplier = async (e: FormEvent) => {
    e.preventDefault();
    if (!canManage) return;
    try {
      await createSupplierInShop(user.shopId, supForm);
      onNotify(lang === 'ur' ? 'سپلائر محفوظ ہو گیا' : 'Supplier saved');
      setSupForm({ name: '', phone: '', address: '', notes: '' });
      await loadData();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to create supplier', 'error');
    }
  };

  const handleSaveEditPurchase = async (e: FormEvent) => {
    e.preventDefault();
    if (!editingPurchase || !isOwner) return;
    try {
      await updateDoc(doc(db, 'shops', user.shopId, 'purchases', editingPurchase.id), {
        notes: editingPurchase.notes,
      });
      onNotify('Purchase note updated');
      setEditingPurchase(null);
      await loadData();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to update purchase', 'error');
    }
  };

  return (
    <>
      <div className={`space-y-5 ${selectedReceipt && canViewPurchaseCost ? 'no-print' : ''}`}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-2xl font-bold text-[#10182D] tracking-tight">{t(lang, 'newPurchase')}</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Existing SKUs restock automatically without duplicating catalog entries.
            </p>
          </div>
          <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg text-xs font-medium">
            <button
              type="button"
              onClick={() => setTab('new-purchase')}
              className={`px-3 py-1.5 rounded-md cursor-pointer ${tab === 'new-purchase' ? 'bg-white text-[#10182D] shadow-xs' : 'text-slate-600'}`}
            >
              {t(lang, 'navAddStock')}
            </button>
            <button
              type="button"
              onClick={() => setTab('purchases')}
              className={`px-3 py-1.5 rounded-md cursor-pointer ${tab === 'purchases' ? 'bg-white text-[#10182D] shadow-xs' : 'text-slate-600'}`}
            >
              {t(lang, 'navPurchases')} ({filteredPurchases.length})
            </button>
            <button
              type="button"
              onClick={() => setTab('suppliers')}
              className={`px-3 py-1.5 rounded-md cursor-pointer ${tab === 'suppliers' ? 'bg-white text-[#10182D] shadow-xs' : 'text-slate-600'}`}
            >
              {t(lang, 'navSuppliers')} ({suppliers.length})
            </button>
          </div>
        </div>

        {tab === 'new-purchase' && (
          <form onSubmit={handleSavePurchase} className="space-y-5 text-xs">
            {/* ── SMART ADD STOCK WORKFLOW (17 Guided Fields + Add New Product) ── */}
            <div className="bg-white border border-slate-200 rounded-xl shadow-xs overflow-visible">
              <div className="bg-[#10182D] px-5 py-3.5 rounded-t-xl flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <Layers className="w-5 h-5 text-[#D6AF37] shrink-0" />
                  <div>
                    <h3 className="font-display text-sm sm:text-base font-bold text-[#D6AF37]">
                      {t(lang, 'smartAddStockTitle')} (17-Step Catalog Workflow)
                    </h3>
                    <p className="text-[11px] text-slate-300">
                      {lang === 'ur'
                        ? 'کیٹلاگ سے پروڈکٹ منتخب کریں یا نئی پروڈکٹ شامل کریں — صرف "Save Stock" پر کلک کرنے سے دکان کے اسٹاک میں شامل ہوگا۔'
                        : 'Select from 64+ clothing & textile categories, subcategories & thousands of items. Browsing never adds stock until you click Save Stock.'}
                    </p>
                  </div>
                </div>
                {canManage && (
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => setColorModalOpen(true)}
                      className="h-9 px-3 rounded-lg bg-white/10 hover:bg-white/20 text-white border border-white/20 font-semibold text-xs inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Palette className="w-3.5 h-3.5 text-[#D6AF37]" />
                      <span>{lang === 'ur' ? 'رنگ مینجمنٹ' : 'Manage Colors'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setCatModalOpen(true)}
                      className="h-9 px-3 rounded-lg bg-white/10 hover:bg-white/20 text-white border border-white/20 font-semibold text-xs inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <FolderTree className="w-3.5 h-3.5 text-[#D6AF37]" />
                      <span>{lang === 'ur' ? 'کیٹیگری مینجمنٹ' : 'Manage Categories'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setCatalogModalOpen(true)}
                      className="h-9 px-3.5 rounded-lg bg-[#D6AF37] hover:bg-[#c59f2c] text-[#10182D] font-bold text-xs inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <BookOpen className="w-3.5 h-3.5" />
                      <span>+ {t(lang, 'addNewProductCatalog')}</span>
                    </button>
                  </div>
                )}
              </div>

              <div className="p-5 space-y-4">
                {matchingRestockSku && (
                  <div className="p-2.5 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-900 flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                    <span>
                      Restocking Existing SKU: <strong>{matchingRestockSku.name}</strong> ({matchingRestockSku.product_code}, current stock: {matchingRestockSku.quantity} {matchingRestockSku.unit || 'pcs'}) — quantities will be added without duplicating product.
                    </span>
                  </div>
                )}

                {/* Step 1, 2, 3: Category -> Search Existing Product -> Select Product */}
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
                  {/* 1. Select Category */}
                  <div className="lg:col-span-4 space-y-2.5">
                    <SearchableSelect
                      label={`1. ${t(lang, 'category')} (64+ Categories)`}
                      required
                      value={smartItem.category}
                      onChange={(cat) => {
                        setSmartItem((prev) => ({
                          ...prev,
                          category: cat,
                          unit: cat ? getDefaultUnitForCategory(cat) : prev.unit,
                          season: cat ? getDefaultSeasonForCategory(cat) : prev.season,
                        }));
                      }}
                      options={categoryOptions}
                      placeholder={lang === 'ur' ? 'کیٹیگری منتخب کریں...' : 'Select clothing category...'}
                      allowCustom
                      customActionLabel="Add Custom Category:"
                      onAddCustom={(val) => addCustomCatalogOptionInShop(user.shopId, user, 'customCategories', val)}
                    />
                    <SearchableSelect
                      label={lang === 'ur' ? 'ذیلی کیٹیگری (اختیاری)' : 'Subcategory (Optional)'}
                      value={smartItem.subcategory}
                      onChange={(sub) => setSmartItem((prev) => ({ ...prev, subcategory: sub }))}
                      options={subcategoryOptions}
                      placeholder="Filter / tag subcategory..."
                      allowCustom
                      customActionLabel="Use Subcategory:"
                    />
                  </div>

                  {/* 2 & 3. Search Existing Product & Select Product */}
                  <div className="lg:col-span-8 relative">
                    <label className="block font-medium text-slate-700 mb-1">
                      2. Search Existing Product &amp; 3. Select Product (English / اردو / Barcode){' '}
                      <span className="text-rose-600">*</span>
                    </label>
                    <div className="flex gap-2">
                      <div className="relative flex-1">
                        <Search className="w-4 h-4 text-slate-400 absolute top-3 start-3" />
                        <input
                          type="text"
                          value={smartProductQuery}
                          onFocus={() => setSmartPickerOpen(true)}
                          onChange={(e) => {
                            const val = e.target.value;
                            setSmartProductQuery(val);
                            setSmartItem((prev) => ({ ...prev, product_name: val }));
                            setSmartPickerOpen(true);
                          }}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' && smartProductQuery.trim()) {
                              const exactBarcode = shopProducts.find(
                                (p) => p.barcode.toLowerCase() === smartProductQuery.trim().toLowerCase()
                              );
                              if (exactBarcode) {
                                e.preventDefault();
                                applyStockProductToSmart(exactBarcode);
                              }
                            }
                          }}
                          placeholder={
                            lang === 'ur'
                              ? 'کیٹلاگ یا موجودہ اسٹاک میں تلاش کریں (مثال: Socks, Blouse 45, جرابیں, لٹھا)...'
                              : 'Search built-in catalog, custom catalog, or existing shop stock (e.g. Socks, Blouse 45, لٹھا)...'
                          }
                          className="w-full h-10 ps-9 pe-8 rounded-lg border border-slate-300 bg-white text-xs focus:outline-none focus:border-[#10182D]"
                        />
                        {smartProductQuery && (
                          <button
                            type="button"
                            onClick={() => {
                              setSmartProductQuery('');
                              setSmartItem((prev) => ({ ...prev, product_name: '', catalog_id: '', urdu_name: '' }));
                            }}
                            className="absolute top-2.5 end-2.5 p-0.5 text-slate-400 hover:text-rose-600 cursor-pointer"
                            aria-label="Clear search"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => setSmartPickerOpen((v) => !v)}
                        className="h-10 px-3 rounded-lg border border-slate-300 bg-slate-50 hover:bg-slate-100 font-semibold text-[#10182D] cursor-pointer whitespace-nowrap"
                      >
                        {smartPickerOpen ? 'Hide List' : '3. Browse Catalog'}
                      </button>
                    </div>

                    {smartItem.product_name && (
                      <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-slate-600">
                        <span className="font-semibold text-[#10182D]">Selected: {smartItem.product_name}</span>
                        {smartItem.urdu_name && <span className="text-slate-500">({smartItem.urdu_name})</span>}
                        {smartItem.catalog_id && (
                          <span className="px-1.5 py-0.5 rounded bg-[#FAF3DC] text-[#8B6914] font-semibold text-[10px]">
                            Catalog Match
                          </span>
                        )}
                      </div>
                    )}

                    {/* Searchable Product Dropdown Panel */}
                    {smartPickerOpen && (
                      <div className="mt-1.5 border border-slate-300 rounded-xl bg-white shadow-xl max-h-72 overflow-y-auto divide-y divide-slate-100 z-30 relative">
                        <div className="px-3 py-2 bg-slate-50 flex items-center justify-between text-[11px] text-slate-600 sticky top-0 border-b border-slate-200">
                          <span>
                            {smartItem.category
                              ? `Showing matches in "${smartItem.category}"${smartItem.subcategory ? ` › ${smartItem.subcategory}` : ''}`
                              : 'Searching across all 64+ clothing & textile categories'}
                          </span>
                          <button
                            type="button"
                            onClick={() => setSmartPickerOpen(false)}
                            className="text-slate-500 hover:text-[#10182D] font-semibold cursor-pointer"
                          >
                            Close
                          </button>
                        </div>

                        {/* Section A: Existing Actual Shop Stock SKUs (Restock) */}
                        {smartSearchResults.matchedStock.length > 0 && (
                          <div>
                            <div className="px-3 py-1.5 bg-emerald-50 text-[10px] font-bold uppercase tracking-wider text-emerald-800">
                              Actual Shop Stock (Restock Existing SKU)
                            </div>
                            {smartSearchResults.matchedStock.map((sp) => (
                              <button
                                key={`sp-${sp.id}`}
                                type="button"
                                onClick={() => applyStockProductToSmart(sp)}
                                className="w-full px-3 py-2 text-start hover:bg-emerald-50/50 flex items-center justify-between gap-2 cursor-pointer"
                              >
                                <div className="min-w-0">
                                  <div className="font-semibold text-[#10182D] truncate">
                                    {sp.name} {sp.urdu_name ? `· ${sp.urdu_name}` : ''}
                                  </div>
                                  <div className="text-[11px] text-slate-500 truncate">
                                    {sp.category}
                                    {sp.brand_name ? ` · Brand: ${sp.brand_name}` : ''}
                                    {sp.size ? ` · Size: ${sp.size}` : ''}
                                    {sp.color ? ` · ${sp.color}` : ''}
                                    {sp.barcode ? ` · ${sp.barcode}` : ''}
                                  </div>
                                </div>
                                <span className="px-2 py-0.5 rounded bg-emerald-100 text-emerald-800 font-semibold text-[10px] shrink-0 tabular-nums">
                                  In Stock: {sp.quantity} {sp.unit || 'pcs'}
                                </span>
                              </button>
                            ))}
                          </div>
                        )}

                        {/* Section B: Shop Custom Catalog Templates */}
                        {smartSearchResults.matchedCustom.length > 0 && (
                          <div>
                            <div className="px-3 py-1.5 bg-[#FAF3DC] text-[10px] font-bold uppercase tracking-wider text-[#8B6914]">
                              Shop Custom Product Catalog
                            </div>
                            {smartSearchResults.matchedCustom.map((tpl) => (
                              <button
                                key={`cc-${tpl.id}`}
                                type="button"
                                onClick={() => applyTemplateToSmart(tpl)}
                                className="w-full px-3 py-2 text-start hover:bg-amber-50/40 flex items-center justify-between gap-2 cursor-pointer"
                              >
                                <div className="min-w-0">
                                  <div className="font-semibold text-[#10182D] truncate">
                                    {tpl.name} {tpl.urdu_name ? `· ${tpl.urdu_name}` : ''}
                                  </div>
                                  <div className="text-[11px] text-slate-500 truncate">
                                    {tpl.category} · {tpl.default_unit} · {tpl.default_season}
                                  </div>
                                </div>
                                <span className="px-2 py-0.5 rounded bg-[#FAF3DC] text-[#8B6914] font-semibold text-[10px] shrink-0">
                                  Custom Catalog
                                </span>
                              </button>
                            ))}
                          </div>
                        )}

                        {/* Section C: Built-in 64+ Category Product Catalog (Zero Auto-Brand, Zero Auto-Stock) */}
                        <div>
                          <div className="px-3 py-1.5 bg-slate-100 text-[10px] font-bold uppercase tracking-wider text-slate-700">
                            Built-in Clothing &amp; Textile Catalog (64+ Categories)
                          </div>
                          {smartSearchResults.matchedBuiltIn.length === 0 ? (
                            <div className="px-3 py-4 text-center text-slate-400 text-[11px]">
                              No built-in catalog match. Click &ldquo;+ Add New Product&rdquo; above or keep typing to use custom name.
                            </div>
                          ) : (
                            smartSearchResults.matchedBuiltIn.map((tpl) => (
                              <button
                                key={tpl.id}
                                type="button"
                                onClick={() => applyTemplateToSmart(tpl)}
                                className="w-full px-3 py-2 text-start hover:bg-slate-50 flex items-center justify-between gap-2 cursor-pointer"
                              >
                                <div className="min-w-0">
                                  <div className="font-medium text-[#10182D] truncate">
                                    {tpl.name} <span className="text-slate-500">· {tpl.urdu_name}</span>
                                  </div>
                                  <div className="text-[11px] text-slate-500 truncate">
                                    {tpl.category} · Unit: {tpl.default_unit} · {tpl.default_season}
                                  </div>
                                </div>
                                <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-600 font-semibold text-[10px] shrink-0">
                                  Catalog
                                </span>
                              </button>
                            ))
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                </div>

                {/* Steps 4–10: Brand, Quality, Size, Color, Design, Season, Unit */}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                  {/* 4. Select Brand */}
                  <SearchableSelect
                    label={`4. ${t(lang, 'brand')} (Optional — Never Auto-Assigned)`}
                    value={smartItem.brand_name}
                    onChange={(v) => setSmartItem((prev) => ({ ...prev, brand_name: v }))}
                    options={brandOptions}
                    placeholder={lang === 'ur' ? 'برانڈ منتخب کریں (اختیاری)' : 'Leave empty or select brand...'}
                    allowCustom
                    customActionLabel="Add New Brand:"
                    onAddCustom={(val) => upsertBrandInShop(user.shopId, user, val, '')}
                  />

                  {/* 5. Select Quality */}
                  <SearchableSelect
                    label={`5. ${t(lang, 'quality')}`}
                    value={smartItem.quality}
                    onChange={(v) => setSmartItem((prev) => ({ ...prev, quality: v }))}
                    options={qualityOptions}
                    placeholder="Select quality..."
                    allowCustom
                    customActionLabel="Add Custom Quality:"
                    onAddCustom={(val) => addCustomCatalogOptionInShop(user.shopId, user, 'customQualities', val)}
                  />

                  {/* 6. Select Size */}
                  <SearchableSelect
                    label={`6. ${t(lang, 'size')}`}
                    value={smartItem.size}
                    onChange={(v) => setSmartItem((prev) => ({ ...prev, size: v }))}
                    options={smartSizeOptions}
                    placeholder="Select size..."
                    allowCustom
                    customActionLabel="Add Custom Size:"
                    onAddCustom={(val) => addCustomCatalogOptionInShop(user.shopId, user, 'customSizes', val)}
                  />

                  {/* 7. Universal Color, Shades & Multi-Color Picker */}
                  <div className="sm:col-span-2 lg:col-span-4">
                    <UniversalColorPicker
                      label={`7. ${t(lang, 'color')} & Multi-Color Shades`}
                      category={smartItem.category}
                      primaryColor={smartItem.color}
                      colorShade={smartItem.color_shade}
                      secondaryColors={smartItem.secondary_colors}
                      colorPattern={smartItem.color_pattern}
                      colorCode={smartItem.color_code}
                      customColors={catalogColors}
                      legacyCustomColors={catalogPrefs.customColors}
                      onChange={(next) =>
                        setSmartItem((prev) => ({
                          ...prev,
                          color: next.color,
                          color_shade: next.color_shade,
                          secondary_colors: next.secondary_colors,
                          color_pattern: next.color_pattern,
                          color_code: next.color_code,
                        }))
                      }
                      onAddCustomColor={(val) => addCustomCatalogOptionInShop(user.shopId, user, 'customColors', val)}
                      onOpenColorManager={() => setColorModalOpen(true)}
                    />
                  </div>

                  {/* 8. Select Design */}
                  <SearchableSelect
                    label={`8. ${t(lang, 'design')}`}
                    value={smartItem.design}
                    onChange={(v) => setSmartItem((prev) => ({ ...prev, design: v }))}
                    options={designOptions}
                    placeholder="Select design..."
                    allowCustom
                    customActionLabel="Add Custom Design:"
                    onAddCustom={(val) => addCustomCatalogOptionInShop(user.shopId, user, 'customDesigns', val)}
                  />

                  {/* 9. Select Season */}
                  <div>
                    <label className="block font-medium text-slate-700 mb-1">9. {t(lang, 'season')}</label>
                    <select
                      value={smartItem.season}
                      onChange={(e) =>
                        setSmartItem((prev) => ({ ...prev, season: e.target.value as ProductSeason }))
                      }
                      className="w-full h-10 px-3 rounded-lg border border-slate-300 bg-white"
                    >
                      {PRODUCT_SEASONS.map((s) => (
                        <option key={s} value={s}>
                          {s}
                        </option>
                      ))}
                    </select>
                  </div>

                  {/* 10. Select Unit */}
                  <div>
                    <label className="block font-medium text-slate-700 mb-1">10. {t(lang, 'unit')}</label>
                    <select
                      value={smartItem.unit}
                      onChange={(e) => setSmartItem((prev) => ({ ...prev, unit: e.target.value }))}
                      className="w-full h-10 px-3 rounded-lg border border-slate-300 bg-white"
                    >
                      {PRODUCT_UNITS.map((u) => (
                        <option key={u} value={u}>
                          {u}
                        </option>
                      ))}
                    </select>
                  </div>

                  {/* Sub-Subcategory / Style & Material */}
                  <div>
                    <label className="block font-medium text-slate-700 mb-1">Sub-Subcategory / Style</label>
                    <input
                      value={smartItem.sub_subcategory}
                      onChange={(e) => setSmartItem((prev) => ({ ...prev, sub_subcategory: e.target.value }))}
                      placeholder="e.g. Unstitched Suit, Kids Winter..."
                      className="w-full h-10 px-3 rounded-lg border border-slate-300"
                    />
                  </div>

                  <div>
                    <label className="block font-medium text-slate-700 mb-1">Material / Fabric Type</label>
                    <input
                      value={smartItem.material}
                      onChange={(e) => setSmartItem((prev) => ({ ...prev, material: e.target.value }))}
                      placeholder="e.g. Cotton, Khaddar, Boski, Linen"
                      className="w-full h-10 px-3 rounded-lg border border-slate-300"
                    />
                  </div>

                  {/* Product Code (optional SKU override) */}
                  <div>
                    <label className="block font-medium text-slate-700 mb-1">{t(lang, 'productCode')} (Optional)</label>
                    <input
                      value={smartItem.product_code}
                      onChange={(e) => setSmartItem((prev) => ({ ...prev, product_code: e.target.value }))}
                      placeholder="Auto-generated if empty"
                      className="w-full h-10 px-3 rounded-lg border border-slate-300 font-mono"
                    />
                  </div>

                  <div>
                    <label className="block font-medium text-slate-700 mb-1">{t(lang, 'minStockLevel')} Alert</label>
                    <input
                      type="number"
                      min={0}
                      value={smartItem.min_stock_level}
                      onChange={(e) =>
                        setSmartItem((prev) => ({ ...prev, min_stock_level: Math.max(0, Number(e.target.value)) }))
                      }
                      className="w-full h-10 px-3 rounded-lg border border-slate-300 tabular-nums"
                    />
                  </div>
                </div>

                {/* Fabric Thaan / Meter Tracking Row (auto-appears for Meter / Yard / Roll / Than) */}
                {(isFabricOrMeterUnit(smartItem.unit) || smartItem.total_meters > 0 || smartItem.per_meter_price > 0) && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 p-3 rounded-lg bg-[#FAF3DC]/60 border border-[#D6AF37]/40">
                    <div>
                      <label className="block font-medium text-[#10182D] mb-1">
                        Total Meters in Thaan / Roll (Meter/Yard Tracking)
                      </label>
                      <input
                        type="number"
                        min={0}
                        step="0.1"
                        value={smartItem.total_meters}
                        onChange={(e) =>
                          setSmartItem((prev) => ({ ...prev, total_meters: Math.max(0, Number(e.target.value)) }))
                        }
                        placeholder="e.g. 40"
                        className="w-full h-9 px-3 rounded-lg border border-slate-300 bg-white tabular-nums"
                      />
                    </div>
                    <div>
                      <label className="block font-medium text-[#10182D] mb-1">Per Meter Selling Price (PKR)</label>
                      <input
                        type="number"
                        min={0}
                        step="0.01"
                        value={smartItem.per_meter_price}
                        onChange={(e) =>
                          setSmartItem((prev) => ({ ...prev, per_meter_price: Math.max(0, Number(e.target.value)) }))
                        }
                        placeholder="e.g. 450"
                        className="w-full h-9 px-3 rounded-lg border border-slate-300 bg-white tabular-nums"
                      />
                    </div>
                  </div>
                )}

                {/* Steps 11–16: Purchase Price, Selling Price, Wholesale Price, Quantity, Barcode, Supplier */}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-4 pt-3 border-t border-slate-100">
                  {canViewPurchaseCost && (
                    <div>
                      <label className="block font-medium text-slate-700 mb-1">11. {t(lang, 'purchasePrice')} *</label>
                      <input
                        type="number"
                        min={0}
                        step="0.01"
                        value={smartItem.purchase_price}
                        onChange={(e) =>
                          setSmartItem((prev) => ({ ...prev, purchase_price: Math.max(0, Number(e.target.value)) }))
                        }
                        className="w-full h-10 px-3 rounded-lg border border-slate-300 tabular-nums"
                      />
                    </div>
                  )}

                  <div>
                    <label className="block font-medium text-slate-700 mb-1">
                      12. {t(lang, 'regularSellingPrice')} *
                    </label>
                    <input
                      type="number"
                      min={0}
                      step="0.01"
                      value={smartItem.regular_selling_price}
                      onChange={(e) =>
                        setSmartItem((prev) => ({
                          ...prev,
                          regular_selling_price: Math.max(0, Number(e.target.value)),
                        }))
                      }
                      className="w-full h-10 px-3 rounded-lg border border-slate-300 tabular-nums"
                    />
                  </div>

                  <div>
                    <label className="block font-medium text-slate-700 mb-1">13. {t(lang, 'wholesalePrice')}</label>
                    <input
                      type="number"
                      min={0}
                      step="0.01"
                      value={smartItem.wholesale_price}
                      onChange={(e) =>
                        setSmartItem((prev) => ({ ...prev, wholesale_price: Math.max(0, Number(e.target.value)) }))
                      }
                      className="w-full h-10 px-3 rounded-lg border border-slate-300 tabular-nums"
                    />
                  </div>

                  <div>
                    <label className="block font-medium text-slate-700 mb-1">14. {t(lang, 'quantity')} *</label>
                    <input
                      type="number"
                      min={1}
                      value={smartItem.quantity}
                      onChange={(e) =>
                        setSmartItem((prev) => ({ ...prev, quantity: Math.max(1, Number(e.target.value)) }))
                      }
                      className="w-full h-10 px-3 rounded-lg border border-slate-300 tabular-nums font-semibold"
                    />
                  </div>

                  <div>
                    <label className="block font-medium text-slate-700 mb-1">15. {t(lang, 'barcode')}</label>
                    <input
                      value={smartItem.barcode}
                      onChange={(e) => setSmartItem((prev) => ({ ...prev, barcode: e.target.value }))}
                      placeholder="Auto if empty"
                      className={`w-full h-10 px-3 rounded-lg border font-mono ${smartBarcodeConflict ? 'border-rose-500 bg-rose-50/40' : 'border-slate-300'}`}
                    />
                    {smartBarcodeConflict && (
                      <div className="mt-1 text-[10px] text-rose-600 font-medium flex items-center gap-1">
                        <AlertTriangle className="w-3 h-3 shrink-0" />
                        <span>Already used by {smartBarcodeConflict.name}</span>
                      </div>
                    )}
                  </div>

                  <div>
                    <SearchableSelect
                      label={`16. ${t(lang, 'supplierName')}`}
                      value={supplierName}
                      onChange={handleSupplierNameChange}
                      options={supplierOptions}
                      placeholder="Select or type supplier"
                      allowCustom
                      customActionLabel="Use Supplier:"
                    />
                  </div>
                </div>

                {/* Supplier Phone, Purchase Date, Notes + Step 17 Actions */}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 items-end pt-2">
                  <div>
                    <label className="block font-medium text-slate-700 mb-1">{t(lang, 'mobileNumber')}</label>
                    <input
                      value={supplierPhone}
                      onChange={(e) => setSupplierPhone(e.target.value)}
                      placeholder="0300-0000000"
                      className="w-full h-10 px-3 rounded-lg border border-slate-300"
                    />
                  </div>
                  <DatePickerWithDay
                    lang={lang}
                    label={`${t(lang, 'purchaseDate')} & ${t(lang, 'day')}`}
                    value={purchaseDate}
                    onChange={setPurchaseDate}
                    required
                  />
                  <div>
                    <label className="block font-medium text-slate-700 mb-1">{t(lang, 'notes')}</label>
                    <input
                      value={notes}
                      onChange={(e) => setNotes(e.target.value)}
                      placeholder="Invoice reference or batch note"
                      className="w-full h-10 px-3 rounded-lg border border-slate-300"
                    />
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={handleAddSmartToBatch}
                      className="h-10 px-3.5 rounded-lg border border-slate-300 text-slate-700 font-semibold flex items-center gap-1.5 cursor-pointer hover:bg-slate-50"
                    >
                      <Plus className="w-4 h-4" />
                      <span>Add to Batch</span>
                    </button>
                    <button
                      type="submit"
                      disabled={saving}
                      className="flex-1 h-10 px-4 rounded-lg bg-[#10182D] hover:bg-[#182342] text-[#D6AF37] font-bold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60"
                    >
                      <CheckCircle2 className="w-4 h-4" />
                      <span>{saving ? t(lang, 'loading') : '17. Save Stock'}</span>
                    </button>
                  </div>
                </div>
              </div>
            </div>

            {/* Optional Multi-Item Batch Queue (when user clicks "Add to Batch") */}
            {items.length > 0 && (
              <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-xs space-y-3">
                <div className="flex items-center justify-between">
                  <h4 className="font-semibold text-sm text-[#10182D]">
                    Multi-Item Purchase Batch ({items.length} queued)
                  </h4>
                  <button
                    type="button"
                    onClick={() => setItems([])}
                    className="text-rose-600 hover:underline text-xs cursor-pointer"
                  >
                    Clear Batch
                  </button>
                </div>

                {items.map((item, idx) => {
                  const discPrice =
                    item.discount_type === 'percentage'
                      ? Math.max(0, item.regular_selling_price * (1 - item.discount_amount / 100))
                      : item.discount_type === 'fixed'
                        ? Math.max(0, item.regular_selling_price - item.discount_amount)
                        : item.regular_selling_price;
                  return (
                    <div key={idx} className="p-4 rounded-xl border border-slate-200 bg-[#F4F6F9]/70 space-y-3">
                      <div className="flex items-center justify-between">
                        <span className="font-semibold text-[#10182D]">
                          Batch Item #{idx + 1} · {item.product_name} ({item.category})
                        </span>
                        <button
                          type="button"
                          onClick={() => setItems(items.filter((_, i) => i !== idx))}
                          className="text-rose-600 hover:underline flex items-center gap-1 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" /> {t(lang, 'delete')}
                        </button>
                      </div>

                      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2.5">
                        <input
                          placeholder="Code"
                          value={item.product_code}
                          onChange={(e) => {
                            const copy = [...items];
                            copy[idx].product_code = e.target.value;
                            setItems(copy);
                          }}
                          className="h-9 px-2.5 rounded-lg border border-slate-300 bg-white font-mono"
                        />
                        <input
                          placeholder={t(lang, 'brand')}
                          value={item.brand_name}
                          onChange={(e) => {
                            const copy = [...items];
                            copy[idx].brand_name = e.target.value;
                            setItems(copy);
                          }}
                          className="h-9 px-2.5 rounded-lg border border-slate-300 bg-white"
                        />
                        <input
                          placeholder={t(lang, 'quality')}
                          value={item.quality}
                          onChange={(e) => {
                            const copy = [...items];
                            copy[idx].quality = e.target.value;
                            setItems(copy);
                          }}
                          className="h-9 px-2.5 rounded-lg border border-slate-300 bg-white"
                        />
                        <input
                          placeholder={t(lang, 'size')}
                          value={item.size}
                          onChange={(e) => {
                            const copy = [...items];
                            copy[idx].size = e.target.value;
                            setItems(copy);
                          }}
                          className="h-9 px-2.5 rounded-lg border border-slate-300 bg-white"
                        />
                        <input
                          placeholder={t(lang, 'color')}
                          value={item.color}
                          onChange={(e) => {
                            const copy = [...items];
                            copy[idx].color = e.target.value;
                            setItems(copy);
                          }}
                          className="h-9 px-2.5 rounded-lg border border-slate-300 bg-white"
                        />
                        <input
                          placeholder={t(lang, 'design')}
                          value={item.design}
                          onChange={(e) => {
                            const copy = [...items];
                            copy[idx].design = e.target.value;
                            setItems(copy);
                          }}
                          className="h-9 px-2.5 rounded-lg border border-slate-300 bg-white"
                        />
                        <input
                          placeholder={t(lang, 'unit')}
                          value={item.unit}
                          onChange={(e) => {
                            const copy = [...items];
                            copy[idx].unit = e.target.value;
                            setItems(copy);
                          }}
                          className="h-9 px-2.5 rounded-lg border border-slate-300 bg-white"
                        />
                      </div>

                      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
                        <div>
                          <label className="text-[11px] text-slate-500">{t(lang, 'quantity')}</label>
                          <input
                            type="number"
                            min={1}
                            required
                            value={item.quantity}
                            onChange={(e) => {
                              const copy = [...items];
                              copy[idx].quantity = Math.max(1, Number(e.target.value));
                              setItems(copy);
                            }}
                            className="w-full h-9 px-2.5 rounded-lg border border-slate-300 bg-white tabular-nums"
                          />
                        </div>
                        {canViewPurchaseCost && (
                          <div>
                            <label className="text-[11px] text-slate-500">{t(lang, 'purchasePrice')}</label>
                            <input
                              type="number"
                              min={0}
                              required
                              value={item.purchase_price}
                              onChange={(e) => {
                                const copy = [...items];
                                copy[idx].purchase_price = Math.max(0, Number(e.target.value));
                                setItems(copy);
                              }}
                              className="w-full h-9 px-2.5 rounded-lg border border-slate-300 bg-white tabular-nums"
                            />
                          </div>
                        )}
                        <div>
                          <label className="text-[11px] text-slate-500">{t(lang, 'regularSellingPrice')}</label>
                          <input
                            type="number"
                            min={0}
                            required
                            value={item.regular_selling_price}
                            onChange={(e) => {
                              const copy = [...items];
                              copy[idx].regular_selling_price = Math.max(0, Number(e.target.value));
                              setItems(copy);
                            }}
                            className="w-full h-9 px-2.5 rounded-lg border border-slate-300 bg-white tabular-nums"
                          />
                        </div>
                        <div>
                          <label className="text-[11px] text-slate-500">{t(lang, 'wholesalePrice')}</label>
                          <input
                            type="number"
                            min={0}
                            value={item.wholesale_price}
                            onChange={(e) => {
                              const copy = [...items];
                              copy[idx].wholesale_price = Math.max(0, Number(e.target.value));
                              setItems(copy);
                            }}
                            className="w-full h-9 px-2.5 rounded-lg border border-slate-300 bg-white tabular-nums"
                          />
                        </div>
                        <div>
                          <label className="text-[11px] text-slate-500">{t(lang, 'discountType')}</label>
                          <select
                            value={item.discount_type}
                            onChange={(e) => {
                              const copy = [...items];
                              copy[idx].discount_type = e.target.value as 'none' | 'percentage' | 'fixed';
                              setItems(copy);
                            }}
                            className="w-full h-9 px-2 rounded-lg border border-slate-300 bg-white"
                          >
                            <option value="none">{t(lang, 'none')}</option>
                            <option value="percentage">{t(lang, 'percentage')}</option>
                            <option value="fixed">{t(lang, 'fixedPkr')}</option>
                          </select>
                        </div>
                        <div>
                          <label className="text-[11px] text-slate-500">{t(lang, 'discountAmount')}</label>
                          <input
                            type="number"
                            min={0}
                            disabled={item.discount_type === 'none'}
                            value={item.discount_amount}
                            onChange={(e) => {
                              const copy = [...items];
                              copy[idx].discount_amount = Math.max(0, Number(e.target.value));
                              setItems(copy);
                            }}
                            className="w-full h-9 px-2.5 rounded-lg border border-slate-300 bg-white tabular-nums disabled:bg-slate-100"
                          />
                        </div>
                      </div>

                      <div className="flex flex-wrap justify-end gap-4 text-[11px] text-slate-600 tabular-nums">
                        <span>{t(lang, 'discountedSellingPrice')}: <strong>{formatPKR(discPrice)}</strong></span>
                        {canViewPurchaseCost && (
                          <span>
                            Line Total ({item.quantity} × {formatPKR(item.purchase_price)}):{' '}
                            <strong className="text-[#10182D]">{formatPKR(item.quantity * item.purchase_price)}</strong>
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {/* Summary, Payment Status & Signatures Card */}
            <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-xs">

            {/* Summary, Payment Status & Signatures */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 pt-2">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Purchase Discount (PKR)</label>
                  <input
                    type="number"
                    min={0}
                    value={discountAmount}
                    onChange={(e) => setDiscountAmount(Math.max(0, Number(e.target.value)))}
                    className="w-full h-10 px-3 rounded-lg border border-slate-300 tabular-nums"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Additional Expenses (Freight/Delivery)</label>
                  <input
                    type="number"
                    min={0}
                    value={additionalExpenses}
                    onChange={(e) => setAdditionalExpenses(Math.max(0, Number(e.target.value)))}
                    className="w-full h-10 px-3 rounded-lg border border-slate-300 tabular-nums"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">{t(lang, 'paymentMethod')}</label>
                  <select
                    value="Easypaisa"
                    onChange={() => setPaymentMethod('Easypaisa')}
                    className="w-full h-10 px-3 rounded-lg border border-slate-300 bg-white font-semibold"
                  >
                    {PURCHASE_PAYMENT_METHODS.map((m) => (
                      <option key={m} value={m}>
                        {m} (03028808901 · Hassan Ayoub)
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Payment Status</label>
                  <select
                    value={paymentStatus}
                    onChange={(e) => setPaymentStatus(e.target.value as 'paid' | 'partial' | 'unpaid')}
                    className="w-full h-10 px-3 rounded-lg border border-slate-300 bg-white"
                  >
                    <option value="paid">Paid in Full</option>
                    <option value="partial">Partial Payment</option>
                    <option value="unpaid">Unpaid / Credit</option>
                  </select>
                </div>
                {paymentStatus === 'partial' && (
                  <div className="sm:col-span-2">
                    <label className="block font-medium text-slate-700 mb-1">Paid Amount (PKR)</label>
                    <input
                      type="number"
                      min={0}
                      max={finalDraftAmount}
                      value={paidAmountInput}
                      onChange={(e) => setPaidAmountInput(e.target.value)}
                      placeholder={String(finalDraftAmount)}
                      className="w-full h-10 px-3 rounded-lg border border-slate-300 tabular-nums"
                    />
                  </div>
                )}
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Received By</label>
                  <input
                    value={receivedBy}
                    onChange={(e) => setReceivedBy(e.target.value)}
                    className="w-full h-10 px-3 rounded-lg border border-slate-300"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Authorized By</label>
                  <input
                    value={authorizedBy}
                    onChange={(e) => setAuthorizedBy(e.target.value)}
                    className="w-full h-10 px-3 rounded-lg border border-slate-300"
                  />
                </div>
              </div>

              <div className="bg-[#F4F6F9] border border-slate-200 rounded-xl p-4 flex flex-col justify-between space-y-3 tabular-nums">
                <div className="space-y-1.5">
                  <div className="flex justify-between text-slate-600">
                    <span>Subtotal:</span>
                    <span>{formatPKR(subtotalDraftAmount)}</span>
                  </div>
                  <div className="flex justify-between text-emerald-700">
                    <span>Discount:</span>
                    <span>-{formatPKR(discountAmount)}</span>
                  </div>
                  <div className="flex justify-between text-slate-600">
                    <span>Additional Expenses:</span>
                    <span>{formatPKR(additionalExpenses)}</span>
                  </div>
                  <div className="flex justify-between text-base font-bold text-[#10182D] pt-2 border-t border-slate-200">
                    <span>Final Amount:</span>
                    <span>{formatPKR(finalDraftAmount)}</span>
                  </div>
                  <div className="flex justify-between text-slate-700">
                    <span>Paid Amount ({paymentMethod}):</span>
                    <strong>{formatPKR(effectivePaidAmount)}</strong>
                  </div>
                  <div className="flex justify-between text-amber-800">
                    <span>Remaining Balance:</span>
                    <strong>{formatPKR(draftRemainingBalance)}</strong>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={saving}
                  className="w-full h-11 rounded-xl bg-[#10182D] hover:bg-[#182342] text-[#D6AF37] font-semibold text-sm cursor-pointer disabled:opacity-60 transition-colors"
                >
                  {saving ? t(lang, 'loading') : t(lang, 'completePurchase')}
                </button>
              </div>
            </div>
            </div>
          </form>
        )}

        {tab === 'purchases' && (
          <div className="space-y-4">
            <div className="flex items-center gap-2 bg-white border border-slate-200 rounded-xl p-3">
              <Search className="w-4 h-4 text-slate-400" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={t(lang, 'search')}
                className="flex-1 text-sm focus:outline-none"
              />
            </div>

            <DateFilterBar
              lang={lang}
              preset={datePreset}
              onPresetChange={setDatePreset}
              startDate={startDate}
              endDate={endDate}
              onStartDateChange={setStartDate}
              onEndDateChange={setEndDate}
              selectedYear={selectedYear}
              onYearChange={setSelectedYear}
            />

            <div className="bg-white border border-slate-200 rounded-xl shadow-xs overflow-hidden">
              {filteredPurchases.length === 0 ? (
                <div className="p-12 text-center text-sm text-slate-500">{t(lang, 'noRecords')}</div>
              ) : (
                <div className="divide-y divide-slate-100">
                  {filteredPurchases.map((p) => {
                    const finalAmt = Number(p.final_amount ?? p.total_amount);
                    const remBal = Number(p.remaining_balance ?? 0);
                    return (
                      <div key={p.id} className="p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
                        <div>
                          <div className="font-semibold text-sm text-[#10182D] tabular-nums">
                            {p.purchase_number} · {p.supplier_name}
                          </div>
                          <div className="text-slate-500 mt-0.5 tabular-nums">
                            {formatDateWithDay(p.purchase_date, lang)} {p.tx_time} · {p.employee_name} · {p.items.length} item(s) · {p.payment_method || 'Easypaisa'}
                          </div>
                        </div>
                        <div className="flex flex-wrap items-center gap-3 tabular-nums">
                          {canViewPurchaseCost && (
                            <div className="text-end">
                              <div className="font-bold text-[#10182D]">{formatPKR(finalAmt)}</div>
                              <div className="text-slate-500">
                                {p.total_quantity} pcs
                                {remBal > 0 ? ` · Bal: ${formatPKR(remBal)}` : ' · Paid'}
                              </div>
                            </div>
                          )}
                          {canViewPurchaseCost && (
                            <button
                              type="button"
                              onClick={() => setSelectedReceipt(p)}
                              className="h-9 px-3 rounded-lg bg-[#10182D] hover:bg-[#182342] text-[#D6AF37] font-semibold flex items-center gap-1.5 cursor-pointer"
                              title="View / Print Confidential Purchase Receipt"
                            >
                              <Receipt className="w-3.5 h-3.5" />
                              <span>Receipt</span>
                            </button>
                          )}
                          {isOwner && (
                            <button
                              type="button"
                              onClick={() => setEditingPurchase(p)}
                              className="p-2 rounded-lg border border-slate-200 hover:bg-slate-50 text-slate-700 cursor-pointer"
                              title="Edit notes"
                            >
                              <Edit3 className="w-4 h-4" />
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}

        {tab === 'suppliers' && (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
            {canManage && (
              <form onSubmit={handleCreateSupplier} className="bg-white border border-slate-200 rounded-xl p-5 space-y-3 text-xs h-fit">
                <h3 className="font-semibold text-sm text-[#10182D] flex items-center gap-2">
                  <Truck className="w-4 h-4 text-[#A8821A]" /> {t(lang, 'navSuppliers')}
                </h3>
                <input
                  required
                  placeholder={`${t(lang, 'supplierName')} *`}
                  value={supForm.name}
                  onChange={(e) => setSupForm({ ...supForm, name: e.target.value })}
                  className="w-full h-10 px-3 rounded-lg border border-slate-300"
                />
                <input
                  placeholder={t(lang, 'mobileNumber')}
                  value={supForm.phone}
                  onChange={(e) => setSupForm({ ...supForm, phone: e.target.value })}
                  className="w-full h-10 px-3 rounded-lg border border-slate-300"
                />
                <input
                  placeholder={t(lang, 'address')}
                  value={supForm.address}
                  onChange={(e) => setSupForm({ ...supForm, address: e.target.value })}
                  className="w-full h-10 px-3 rounded-lg border border-slate-300"
                />
                <input
                  placeholder={t(lang, 'notes')}
                  value={supForm.notes}
                  onChange={(e) => setSupForm({ ...supForm, notes: e.target.value })}
                  className="w-full h-10 px-3 rounded-lg border border-slate-300"
                />
                <button type="submit" className="w-full h-10 rounded-lg bg-[#10182D] text-[#D6AF37] font-semibold cursor-pointer">
                  {t(lang, 'save')}
                </button>
              </form>
            )}

            <div className={`${canManage ? 'lg:col-span-2' : 'lg:col-span-3'} bg-white border border-slate-200 rounded-xl overflow-hidden`}>
              {suppliers.length === 0 ? (
                <div className="p-12 text-center text-sm text-slate-500">{t(lang, 'noRecords')}</div>
              ) : (
                <div className="divide-y divide-slate-100">
                  {suppliers.map((s) => (
                    <div key={s.id} className="p-4 flex items-center justify-between text-xs">
                      <div>
                        <div className="font-semibold text-sm text-[#10182D]">{s.name}</div>
                        <div className="text-slate-500">{s.phone || '-'} · {s.address || '-'}</div>
                      </div>
                      {canViewPurchaseCost && (
                        <div className="text-end tabular-nums">
                          <div className="text-slate-500">{t(lang, 'totalPurchases')}</div>
                          <div className="font-bold text-[#10182D]">{formatPKR(s.total_supplied)}</div>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {editingPurchase && isOwner && (
          <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
            <div className="bg-white rounded-2xl border border-slate-200 w-full max-w-md p-6 text-xs">
              <div className="flex items-center justify-between pb-3 border-b border-slate-200">
                <h3 className="font-semibold text-sm">{t(lang, 'edit')}: {editingPurchase.purchase_number}</h3>
                <button type="button" onClick={() => setEditingPurchase(null)} className="cursor-pointer">
                  <X className="w-4 h-4" />
                </button>
              </div>
              <form onSubmit={handleSaveEditPurchase} className="mt-4 space-y-3">
                <input
                  value={editingPurchase.notes}
                  onChange={(e) => setEditingPurchase({ ...editingPurchase, notes: e.target.value })}
                  placeholder={t(lang, 'notes')}
                  className="w-full h-10 px-3 rounded-lg border border-slate-300"
                />
                <div className="flex justify-end gap-2 pt-2">
                  <button type="button" onClick={() => setEditingPurchase(null)} className="h-9 px-3 rounded border border-slate-300 cursor-pointer">
                    {t(lang, 'cancel')}
                  </button>
                  <button type="submit" className="h-9 px-4 rounded bg-[#10182D] text-[#D6AF37] font-semibold cursor-pointer">
                    {t(lang, 'save')}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}
      </div>

      {/* Private Confidential Purchase Receipt Print & PDF Modal (Owner / Super Admin / Permitted Only) */}
      {selectedReceipt && canViewPurchaseCost && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex flex-col items-center p-4 overflow-y-auto print:static print:bg-white print:p-0 print:block">
          {/* Controls Toolbar (hidden during print) */}
          <div className="no-print w-full max-w-3xl bg-[#10182D] text-white rounded-xl p-3.5 mb-4 flex flex-wrap items-center justify-between gap-3 border border-white/10 shadow-lg">
            <div className="flex items-center gap-2 text-xs">
              <ShieldCheck className="w-4 h-4 text-[#D6AF37]" />
              <span className="font-semibold">Confidential Purchase Receipt</span>
              <span className="text-slate-400">· {selectedReceipt.purchase_number}</span>
            </div>

            <div className="flex flex-wrap items-center gap-2 text-xs">
              <div className="flex items-center gap-1 p-1 bg-white/10 rounded-lg">
                {(['58mm', '80mm', 'a4'] as const).map((sz) => (
                  <button
                    key={sz}
                    type="button"
                    onClick={() => setReceiptPaperSize(sz)}
                    className={`px-2.5 py-1 rounded-md font-medium uppercase cursor-pointer ${
                      receiptPaperSize === sz ? 'bg-[#D6AF37] text-[#10182D]' : 'text-slate-300 hover:text-white'
                    }`}
                  >
                    {sz}
                  </button>
                ))}
              </div>

              <button
                type="button"
                onClick={() => window.print()}
                className="h-9 px-3.5 rounded-lg bg-[#D6AF37] text-[#10182D] font-semibold flex items-center gap-1.5 cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>Print Receipt</span>
              </button>

              <button
                type="button"
                onClick={() => downloadPurchaseReceiptPDF(selectedReceipt, settings, receiptPaperSize)}
                className="h-9 px-3.5 rounded-lg bg-white/10 hover:bg-white/20 text-white font-medium flex items-center gap-1.5 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Download PDF</span>
              </button>

              <button
                type="button"
                onClick={() => setSelectedReceipt(null)}
                className="h-9 w-9 rounded-lg bg-white/10 hover:bg-white/20 text-white flex items-center justify-center cursor-pointer"
                title={t(lang, 'close')}
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Printable Receipt Paper */}
          <div
            className={`print-receipt-root bg-white text-black rounded-xl border border-slate-200 shadow-2xl mx-auto p-5 ${
              receiptPaperSize === '58mm'
                ? 'receipt-paper-58mm max-w-[240px] text-[10px]'
                : receiptPaperSize === '80mm'
                  ? 'receipt-paper-80mm max-w-[330px] text-[11px]'
                  : 'receipt-paper-a4 w-full max-w-[790px] p-8 text-xs'
            }`}
          >
            {/* Header */}
            <div className="text-center border-b border-dashed border-slate-400 pb-3 space-y-0.5">
              <div className="font-display font-bold text-base tracking-wide text-[#10182D]">
                MUZAMMIL COLLECTION
              </div>
              <div className="font-semibold text-slate-800">
                {selectedReceipt.shop_name || settings?.shop_name || user.shopName || 'MUZAMMIL COLLECTION'}
              </div>
              {(settings?.shop_address || settings?.shop_phone) && (
                <div className="text-[11px] text-slate-600">
                  {[settings?.shop_address, settings?.shop_phone ? `Tel: ${settings.shop_phone}` : '']
                    .filter(Boolean)
                    .join(' | ')}
                </div>
              )}
              <div className="pt-1 font-bold uppercase tracking-wider text-[10px] text-slate-700">
                Purchase Receipt (Private Cost Copy)
              </div>
            </div>

            {/* Meta Info */}
            <div className="py-3 border-b border-dashed border-slate-400 space-y-1 tabular-nums">
              <div className="flex justify-between gap-2">
                <span className="text-slate-600">Receipt No:</span>
                <strong className="font-mono">{selectedReceipt.purchase_number}</strong>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-600">Date & Time:</span>
                <span>
                  {formatDDMMYYYY(selectedReceipt.purchase_date)} ({selectedReceipt.tx_day_name || getWeekdayName(selectedReceipt.purchase_date, 'en')}) {selectedReceipt.tx_time} PKT
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-600">Supplier:</span>
                <strong>{selectedReceipt.supplier_name}</strong>
              </div>
              {selectedReceipt.supplier_phone && (
                <div className="flex justify-between gap-2">
                  <span className="text-slate-600">Supplier Contact:</span>
                  <span>{selectedReceipt.supplier_phone}</span>
                </div>
              )}
            </div>

            {/* Item Table */}
            <div className="py-3 border-b border-dashed border-slate-400 overflow-x-auto">
              <table className="w-full text-start border-collapse tabular-nums">
                <thead>
                  <tr className="border-b border-slate-300 text-slate-700">
                    <th className="py-1.5 pe-1 text-start">No.</th>
                    <th className="py-1.5 px-1 text-start">Product Name</th>
                    <th className="py-1.5 px-1 text-start">Code</th>
                    <th className="py-1.5 px-1 text-end">Qty</th>
                    <th className="py-1.5 px-1 text-end">Purchase Price</th>
                    <th className="py-1.5 ps-1 text-end">Total</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {selectedReceipt.items.map((it, idx) => {
                    const colorTxt = formatProductColorSummary(it.color, it.secondary_colors, it.color_shade, it.color_pattern);
                    return (
                    <tr key={it.id || idx}>
                      <td className="py-1.5 pe-1">{idx + 1}</td>
                      <td className="py-1.5 px-1 font-medium">
                        {it.product_name}
                        {colorTxt || it.size ? ` (${[colorTxt, it.size].filter(Boolean).join(' / ')})` : ''}
                      </td>
                      <td className="py-1.5 px-1 font-mono">{it.product_code || '-'}</td>
                      <td className="py-1.5 px-1 text-end">{it.quantity}</td>
                      <td className="py-1.5 px-1 text-end">{formatPKR(it.purchase_price)}</td>
                      <td className="py-1.5 ps-1 text-end font-semibold">{formatPKR(it.line_total)}</td>
                    </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Bottom Totals & Signatures */}
            <div className="pt-3 space-y-1.5 tabular-nums">
              <div className="flex justify-between">
                <span className="text-slate-600">Subtotal:</span>
                <span>{formatPKR(selectedReceipt.total_amount)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-600">Discount:</span>
                <span>-{formatPKR(selectedReceipt.discount_amount ?? 0)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-600">Additional Expenses:</span>
                <span>{formatPKR(selectedReceipt.additional_expenses ?? 0)}</span>
              </div>
              <div className="flex justify-between text-sm font-bold border-t border-slate-300 pt-1.5">
                <span>Grand Total:</span>
                <span>{formatPKR(selectedReceipt.final_amount ?? selectedReceipt.total_amount)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-600">Paid Amount ({selectedReceipt.payment_method || 'Easypaisa'}):</span>
                <strong>{formatPKR(selectedReceipt.paid_amount ?? selectedReceipt.final_amount ?? selectedReceipt.total_amount)}</strong>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-600">Remaining Balance:</span>
                <strong>{formatPKR(selectedReceipt.remaining_balance ?? 0)}</strong>
              </div>

              <div className="pt-3 mt-2 border-t border-dashed border-slate-300 space-y-1 text-[11px]">
                <div className="flex justify-between">
                  <span className="text-slate-600">Received by:</span>
                  <span className="font-medium">{selectedReceipt.received_by || selectedReceipt.employee_name}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-600">Authorized by:</span>
                  <span className="font-medium">{selectedReceipt.authorized_by || selectedReceipt.employee_name}</span>
                </div>
              </div>

              <div className="pt-6 grid grid-cols-2 gap-6 text-center text-[10px] text-slate-500">
                <div className="border-t border-slate-400 pt-1">Receiver Signature</div>
                <div className="border-t border-slate-400 pt-1">Authorized Signature</div>
              </div>

              <div className="pt-3 text-center text-[10px] text-slate-600">
                <div>Thank you for supplying MUZAMMIL COLLECTION.</div>
                <div className="font-semibold text-[#10182D] mt-0.5">CREATED BY: MALIK HASSAN AYUB</div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Add New Product to Product Catalog Modal */}
      <AddCatalogProductModal
        open={catalogModalOpen}
        onClose={() => setCatalogModalOpen(false)}
        lang={lang}
        user={user}
        brands={brands}
        catalogPrefs={catalogPrefs}
        canViewCost={canViewPurchaseCost}
        initialCategory={smartItem.category}
        onSaved={(tpl) => applyTemplateToSmart(tpl)}
        onNotify={onNotify}
      />

      {/* Hierarchical Category Management Modal */}
      <CategoryManagementModal
        open={catModalOpen}
        onClose={() => setCatModalOpen(false)}
        lang={lang}
        user={user}
        shopName={settings?.shop_name || user.shopName}
        customNodes={catalogNodes}
        products={shopProducts}
        onNotify={onNotify}
      />

      {/* Universal Color & Shade Master Management Modal */}
      <ColorManagementModal
        open={colorModalOpen}
        onClose={() => setColorModalOpen(false)}
        lang={lang}
        user={user}
        customColors={catalogColors}
        products={shopProducts}
        onNotify={onNotify}
      />
    </>
  );
}
