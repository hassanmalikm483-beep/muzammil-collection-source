import React, { useEffect, useMemo, useState } from 'react';
import {
  Plus,
  Scissors,
  Layers,
  Palette,
  Ruler,
  History,
  Download,
  RotateCcw,
  CheckCircle2,
  AlertTriangle,
  Search,
  Lock,
  ImagePlus,
  X,
  Package,
  SplitSquareVertical,
  Sparkles,
  Mic,
  Square,
} from 'lucide-react';
import { doc, updateDoc } from 'firebase/firestore';
import { db } from '../lib/firebase';
import { formatUtcToKarachi, getUtcIsoNow } from '../lib/timePkt';
import { isSpeechRecognitionAvailable, startLiveSpeechRecognition } from '../lib/voiceAssistant';
import { compressImageAdaptive } from '../lib/mediaCompression';
import {
  DEFAULT_FABRIC_CATEGORIES,
  FABRIC_GROUP_META,
  FABRIC_UNIT_LABELS,
  createDefaultFabricColors,
  createDefaultUnitConfig,
  exportFabricCsv,
  generateThaanCode,
  getUnitLabel,
  parseFabricVoiceText,
  recordFabricReturnOrCorrection,
  roundMoney,
  roundQty,
  saveFabricCategoriesConfig,
  saveFabricColorsConfig,
  saveFabricThaanWithOptionalCost,
  saveFabricUnitConfig,
  splitCompleteSuitTransaction,
  subscribeFabricCategoriesConfig,
  subscribeFabricColorsConfig,
  subscribeFabricCutLogs,
  subscribeFabricThaanCosts,
  subscribeFabricThaans,
  subscribeFabricUnitConfig,
} from '../lib/fabricThaan';
import type {
  FabricCategoriesConfig,
  FabricCategoryEntry,
  FabricColorOption,
  FabricColorsConfig,
  FabricCutLogAction,
  FabricCutLogRecord,
  FabricMeasurementUnit,
  FabricThaanCostRecord,
  FabricThaanRecord,
  FabricUnitConfig,
  Product,
  User,
} from '../types';

type SubTab = 'thaans' | 'suits' | 'catalog' | 'units' | 'history';

interface Props {
  shopId: string;
  user: User;
  products: Product[];
  isUrdu: boolean;
  onNotify: (msg: string, tone?: 'success' | 'error' | 'info') => void;
}

const ALL_UNITS: FabricMeasurementUnit[] = ['meter', 'yard', 'gaz', 'foot', 'inch', 'custom'];

function getPktDateTime(isoUtc: string): string {
  try {
    return formatUtcToKarachi(isoUtc).pktDisplay || isoUtc.slice(0, 16).replace('T', ' ');
  } catch {
    return isoUtc.slice(0, 16).replace('T', ' ');
  }
}

function fileToDataUrl(file: File | Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Failed to read image'));
    reader.readAsDataURL(file);
  });
}

export function FabricThaanManagerPanel({ shopId, user, products, isUrdu, onNotify }: Props) {
  const isOwner = user.role === 'owner' || user.role === 'super_admin';
  const canViewPurchasePrice = isOwner || Boolean(user.permissions.canViewPurchasePrice);
  const canViewProfit = isOwner || Boolean(user.permissions.canViewProfit);
  const canManageStock = isOwner || Boolean(user.permissions.canManageStock) || Boolean(user.permissions.canManagePurchases);
  const canAdjustStock = isOwner || Boolean(user.permissions.canAdjustStock) || Boolean(user.permissions.canProcessReturns);
  const canManageCatalog = isOwner || Boolean(user.permissions.canManageFabricCatalog);

  const [subTab, setSubTab] = useState<SubTab>('thaans');
  const [thaans, setThaans] = useState<FabricThaanRecord[]>([]);
  const [costs, setCosts] = useState<Record<string, FabricThaanCostRecord>>({});
  const [cutLogs, setCutLogs] = useState<FabricCutLogRecord[]>([]);
  const [unitCfg, setUnitCfg] = useState<FabricUnitConfig>(() => createDefaultUnitConfig(shopId));
  const [catCfg, setCatCfg] = useState<FabricCategoriesConfig>(() => ({
    id: 'categories',
    shopId,
    items: DEFAULT_FABRIC_CATEGORIES,
    customBrands: [],
    customQualities: [],
    updatedAtUtc: getUtcIsoNow(),
  }));
  const [colCfg, setColCfg] = useState<FabricColorsConfig>(() => ({
    id: 'colors',
    shopId,
    items: createDefaultFabricColors(),
    updatedAtUtc: getUtcIsoNow(),
  }));

  // Filters
  const [search, setSearch] = useState('');
  const [groupFilter, setGroupFilter] = useState<'all' | 'A' | 'B' | 'C' | 'custom'>('all');
  const [colorFilter, setColorFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'in_stock' | 'low_stock' | 'sold_out' | 'damaged'>('all');
  const [historyActionFilter, setHistoryActionFilter] = useState<'all' | FabricCutLogAction>('all');

  // Add/Edit Thaan Modal
  const [showThaanModal, setShowThaanModal] = useState(false);
  const [editingThaanId, setEditingThaanId] = useState<string | null>(null);
  const [quickVoiceText, setQuickVoiceText] = useState('');
  const [voiceListening, setVoiceListening] = useState(false);
  const stopVoiceRef = React.useRef<(() => void) | null>(null);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({
    thaanCode: '',
    barcode: '',
    fabricName: '',
    fabricNameUr: '',
    categoryGroup: 'A' as 'A' | 'B' | 'C' | 'custom',
    categoryName: 'White Cotton Thaan',
    fabricType: '',
    brandName: '',
    design: '',
    quality: '',
    colorName: 'White',
    colorNameUr: 'سفید',
    colorHex: '#FFFFFF',
    imageUrls: [] as string[],
    supplierName: '',
    purchaseDate: new Date().toISOString().slice(0, 10),
    baseUnit: 'meter' as FabricMeasurementUnit,
    originalLength: '50',
    remainingLength: '50',
    sellingPriceFullThaan: '',
    pricePerMeter: '',
    pricePerYard: '',
    pricePerGaz: '',
    pricePerFoot: '',
    purchasePriceFullThaan: '',
    purchaseCostPerUnit: '',
    notes: '',
  });

  // Return / Exchange / Correction Modal
  const [adjustThaan, setAdjustThaan] = useState<FabricThaanRecord | null>(null);
  const [adjustForm, setAdjustForm] = useState({
    action: 'FABRIC_RETURN' as
      | 'FABRIC_RETURN'
      | 'COLOR_EXCHANGE'
      | 'MEASUREMENT_CORRECTION'
      | 'DAMAGED_FABRIC'
      | 'STOCK_ADJUSTMENT',
    direction: 'add' as 'add' | 'deduct',
    qty: '',
    unit: 'meter' as FabricMeasurementUnit,
    invoiceNumber: '',
    reason: '',
  });

  // Unstitched Suit Split Modal
  const [splitSuitTarget, setSplitSuitTarget] = useState<Product | null>(null);
  const [splitCount, setSplitCount] = useState('1');
  const [splitReason, setSplitReason] = useState('Open complete suit for separate shirt/trouser/dupatta sale');

  // Unstitched Suit Component Price Editor
  const [editingSuitId, setEditingSuitId] = useState<string | null>(null);
  const [suitCompForm, setSuitCompForm] = useState({
    suit_type: '3-piece' as '2-piece' | '3-piece' | '1-piece',
    allow_split_sale: false,
    shirt_qty: '0',
    trouser_qty: '0',
    dupatta_qty: '0',
    shirt_price: '0',
    trouser_price: '0',
    dupatta_price: '0',
  });

  // Custom Category / Brand / Colour Forms
  const [newCatEn, setNewCatEn] = useState('');
  const [newCatUr, setNewCatUr] = useState('');
  const [newCatGroup, setNewCatGroup] = useState<'A' | 'B' | 'C' | 'custom'>('custom');
  const [newBrand, setNewBrand] = useState('');
  const [newQuality, setNewQuality] = useState('');
  const [newColorEn, setNewColorEn] = useState('');
  const [newColorUr, setNewColorUr] = useState('');
  const [newColorHex, setNewColorHex] = useState('#2563EB');

  // Unit config local draft
  const [unitDraft, setUnitDraft] = useState<FabricUnitConfig>(() => createDefaultUnitConfig(shopId));

  useEffect(() => {
    const u1 = subscribeFabricThaans(shopId, setThaans);
    const u2 = subscribeFabricThaanCosts(shopId, canViewPurchasePrice, setCosts);
    const u3 = subscribeFabricCutLogs(shopId, setCutLogs, 300, !isOwner ? user.id : undefined);
    const u4 = subscribeFabricUnitConfig(shopId, (c) => {
      setUnitCfg(c);
      setUnitDraft(c);
    });
    const u5 = subscribeFabricCategoriesConfig(shopId, setCatCfg);
    const u6 = subscribeFabricColorsConfig(shopId, setColCfg);
    return () => {
      u1();
      u2();
      u3();
      u4();
      u5();
      u6();
      stopVoiceRef.current?.();
    };
  }, [shopId, canViewPurchasePrice, isOwner, user.id]);

  const activeCategories = useMemo(() => catCfg.items.filter((c) => c.active), [catCfg.items]);
  const activeColors = useMemo(() => colCfg.items.filter((c) => c.active), [colCfg.items]);

  const filteredThaans = useMemo(() => {
    const q = search.trim().toLowerCase();
    return thaans.filter((t) => {
      if (groupFilter !== 'all' && t.categoryGroup !== groupFilter) return false;
      if (colorFilter !== 'all' && t.colorName.toLowerCase() !== colorFilter.toLowerCase()) return false;
      if (statusFilter !== 'all' && t.status !== statusFilter) return false;
      if (!q) return true;
      return [
        t.thaanCode,
        t.barcode,
        t.fabricName,
        t.fabricNameUr,
        t.categoryName,
        t.brandName,
        t.design,
        t.quality,
        t.colorName,
        t.colorNameUr,
        t.supplierName,
      ]
        .filter(Boolean)
        .some((v) => String(v).toLowerCase().includes(q));
    });
  }, [thaans, search, groupFilter, colorFilter, statusFilter]);

  const summary = useMemo(() => {
    let totalRemaining = 0;
    let totalOriginal = 0;
    let whiteCottonLen = 0;
    let cottonLen = 0;
    let wwLen = 0;
    let inStockCount = 0;
    let lowStockCount = 0;
    for (const t of thaans) {
      totalRemaining += t.remainingLength;
      totalOriginal += t.originalLength;
      if (t.status === 'in_stock') inStockCount += 1;
      if (t.status === 'low_stock') lowStockCount += 1;
      if (t.categoryGroup === 'A') {
        cottonLen += t.remainingLength;
        if (t.colorName.toLowerCase().includes('white') || t.categoryName.toLowerCase().includes('white')) {
          whiteCottonLen += t.remainingLength;
        }
      }
      if (t.categoryGroup === 'B') wwLen += t.remainingLength;
    }
    return {
      totalThaans: thaans.length,
      inStockCount,
      lowStockCount,
      totalOriginal: roundQty(totalOriginal),
      totalRemaining: roundQty(totalRemaining),
      whiteCottonLen: roundQty(whiteCottonLen),
      cottonLen: roundQty(cottonLen),
      wwLen: roundQty(wwLen),
    };
  }, [thaans]);

  const unstitchedSuits = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter((p) => {
      const looksLikeSuit =
        p.product_type === 'unstitched_suit' ||
        /unstitched|suit|سوٹ|3-piece|2-piece|three piece|two piece/i.test(`${p.name} ${p.category} ${p.subcategory || ''}`);
      if (!looksLikeSuit) return false;
      if (!q) return true;
      return `${p.name} ${p.category} ${p.brand_name || ''} ${p.color || ''} ${p.design || ''} ${p.product_code || ''}`
        .toLowerCase()
        .includes(q);
    });
  }, [products, search]);

  const filteredLogs = useMemo(() => {
    const q = search.trim().toLowerCase();
    return cutLogs.filter((l) => {
      if (historyActionFilter !== 'all' && l.action !== historyActionFilter) return false;
      if (!q) return true;
      return `${l.productName} ${l.thaanCode || ''} ${l.colorName || ''} ${l.actorName} ${l.invoiceNumber || ''} ${l.reason || ''}`
        .toLowerCase()
        .includes(q);
    });
  }, [cutLogs, search, historyActionFilter]);

  function openNewThaan() {
    setEditingThaanId(null);
    setQuickVoiceText('');
    setForm({
      thaanCode: generateThaanCode(),
      barcode: '',
      fabricName: '',
      fabricNameUr: '',
      categoryGroup: 'A',
      categoryName: 'White Cotton Thaan',
      fabricType: '',
      brandName: '',
      design: '',
      quality: '',
      colorName: 'White',
      colorNameUr: 'سفید',
      colorHex: '#FFFFFF',
      imageUrls: [],
      supplierName: '',
      purchaseDate: new Date().toISOString().slice(0, 10),
      baseUnit: unitCfg.defaultUnit,
      originalLength: '50',
      remainingLength: '50',
      sellingPriceFullThaan: '',
      pricePerMeter: '',
      pricePerYard: '',
      pricePerGaz: '',
      pricePerFoot: '',
      purchasePriceFullThaan: '',
      purchaseCostPerUnit: '',
      notes: '',
    });
    setShowThaanModal(true);
  }

  function openEditThaan(t: FabricThaanRecord) {
    setEditingThaanId(t.id);
    const c = costs[t.id];
    setForm({
      thaanCode: t.thaanCode,
      barcode: t.barcode || '',
      fabricName: t.fabricName,
      fabricNameUr: t.fabricNameUr || '',
      categoryGroup: t.categoryGroup,
      categoryName: t.categoryName,
      fabricType: t.fabricType || '',
      brandName: t.brandName || '',
      design: t.design || '',
      quality: t.quality || '',
      colorName: t.colorName,
      colorNameUr: t.colorNameUr || '',
      colorHex: t.colorHex,
      imageUrls: t.imageUrls || [],
      supplierName: t.supplierName || '',
      purchaseDate: t.purchaseDate,
      baseUnit: t.baseUnit,
      originalLength: String(t.originalLength),
      remainingLength: String(t.remainingLength),
      sellingPriceFullThaan: String(t.sellingPriceFullThaan || ''),
      pricePerMeter: String(t.sellingPricePerUnit.meter || ''),
      pricePerYard: String(t.sellingPricePerUnit.yard || ''),
      pricePerGaz: String(t.sellingPricePerUnit.gaz || ''),
      pricePerFoot: String(t.sellingPricePerUnit.foot || ''),
      purchasePriceFullThaan: c ? String(c.purchasePriceFullThaan || '') : '',
      purchaseCostPerUnit: c?.purchaseCostPerUnit?.[t.baseUnit] ? String(c.purchaseCostPerUnit[t.baseUnit]) : '',
      notes: t.notes || '',
    });
    setShowThaanModal(true);
  }

  function applyQuickVoiceFill() {
    const parsed = parseFabricVoiceText(quickVoiceText);
    if (!parsed.isFabric) {
      onNotify(
        isUrdu
          ? 'کپڑے کی تفصیل واضح نہیں ملی۔ مثال: سفید کاٹن تھان 50 میٹر'
          : 'No fabric pattern matched. Try: "White Cotton thaan 50 meter Rs 12000"',
        'info'
      );
      return;
    }
    setForm((prev) => ({
      ...prev,
      fabricName: parsed.fabricName || prev.fabricName,
      categoryGroup: parsed.categoryGroup || prev.categoryGroup,
      categoryName: parsed.fabricName || prev.categoryName,
      colorName: parsed.colorName || prev.colorName,
      colorHex: parsed.colorHex || prev.colorHex,
      baseUnit: parsed.unit || prev.baseUnit,
      originalLength: parsed.length ? String(parsed.length) : prev.originalLength,
      remainingLength: parsed.length ? String(parsed.length) : prev.remainingLength,
      sellingPriceFullThaan: parsed.price && parsed.isFullThaan ? String(parsed.price) : prev.sellingPriceFullThaan,
      pricePerMeter: parsed.price && !parsed.isFullThaan && parsed.unit === 'meter' ? String(parsed.price) : prev.pricePerMeter,
    }));
    onNotify(isUrdu ? 'آواز/ٹیکسٹ سے تفصیل بھر دی گئی۔' : 'Fabric fields filled from Urdu/English text.', 'success');
  }

  async function handleImagePick(e: React.ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files || []).slice(0, 3);
    if (files.length === 0) return;
    try {
      const urls: string[] = [];
      for (const f of files) {
        const res = await compressImageAdaptive(f, undefined, { maxOutputBytes: 180_000 });
        urls.push(await fileToDataUrl(res.compressedBlob));
      }
      setForm((prev) => ({ ...prev, imageUrls: [...prev.imageUrls, ...urls].slice(0, 4) }));
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Image upload failed', 'error');
    }
  }

  async function handleSaveThaan(e: React.FormEvent) {
    e.preventDefault();
    if (!form.fabricName.trim()) {
      onNotify(isUrdu ? 'کپڑے کا نام درج کریں' : 'Please enter fabric name', 'error');
      return;
    }
    const orig = roundQty(Number(form.originalLength));
    const rem = roundQty(Number(form.remainingLength));
    if (orig <= 0 || rem < 0) {
      onNotify(isUrdu ? 'درست لمبائی درج کریں' : 'Please enter valid positive thaan length', 'error');
      return;
    }
    setSaving(true);
    try {
      const sellingPricePerUnit: Partial<Record<FabricMeasurementUnit, number>> = {};
      if (Number(form.pricePerMeter) > 0) sellingPricePerUnit.meter = roundMoney(Number(form.pricePerMeter));
      if (Number(form.pricePerYard) > 0) sellingPricePerUnit.yard = roundMoney(Number(form.pricePerYard));
      if (Number(form.pricePerGaz) > 0) sellingPricePerUnit.gaz = roundMoney(Number(form.pricePerGaz));
      if (Number(form.pricePerFoot) > 0) sellingPricePerUnit.foot = roundMoney(Number(form.pricePerFoot));

      const costPayload = canViewPurchasePrice
        ? {
            purchasePriceFullThaan: roundMoney(Number(form.purchasePriceFullThaan || 0)),
            purchaseCostPerUnit:
              Number(form.purchaseCostPerUnit) > 0
                ? { [form.baseUnit]: roundMoney(Number(form.purchaseCostPerUnit)) }
                : orig > 0 && Number(form.purchasePriceFullThaan) > 0
                ? { [form.baseUnit]: roundMoney(Number(form.purchasePriceFullThaan) / orig) }
                : {},
            supplierName: form.supplierName.trim(),
          }
        : undefined;

      await saveFabricThaanWithOptionalCost(
        shopId,
        user,
        {
          id: editingThaanId || undefined,
          thaanCode: form.thaanCode.trim() || generateThaanCode(),
          barcode: form.barcode.trim(),
          fabricName: form.fabricName.trim(),
          fabricNameUr: form.fabricNameUr.trim(),
          categoryGroup: form.categoryGroup,
          categoryName: form.categoryName.trim(),
          fabricType: form.fabricType.trim(),
          brandName: form.brandName.trim(),
          design: form.design.trim(),
          quality: form.quality.trim(),
          colorName: form.colorName.trim(),
          colorNameUr: form.colorNameUr.trim(),
          colorHex: form.colorHex,
          imageUrls: form.imageUrls,
          supplierName: form.supplierName.trim(),
          purchaseDate: form.purchaseDate,
          baseUnit: form.baseUnit,
          originalLength: orig,
          remainingLength: rem,
          sellingPriceFullThaan: roundMoney(Number(form.sellingPriceFullThaan || 0)),
          sellingPricePerUnit,
          notes: form.notes.trim(),
        },
        costPayload
      );
      setShowThaanModal(false);
      onNotify(
        isUrdu
          ? editingThaanId
            ? 'تھان اپ ڈیٹ ہوگیا۔'
            : 'نیا تھان محفوظ ہوگیا۔'
          : editingThaanId
          ? 'Fabric thaan updated.'
          : 'New fabric thaan saved.',
        'success'
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to save thaan', 'error');
    } finally {
      setSaving(false);
    }
  }

  async function handleSubmitAdjustment(e: React.FormEvent) {
    e.preventDefault();
    if (!adjustThaan) return;
    const rawQty = Number(adjustForm.qty);
    if (!Number.isFinite(rawQty) || rawQty <= 0) {
      onNotify(isUrdu ? 'درست مقدار درج کریں' : 'Enter a valid quantity greater than 0', 'error');
      return;
    }
    if (!adjustForm.reason.trim()) {
      onNotify(isUrdu ? 'وجہ لکھنا لازمی ہے' : 'Please enter a reason for the audit record', 'error');
      return;
    }
    setSaving(true);
    try {
      const signed = adjustForm.direction === 'deduct' ? -rawQty : rawQty;
      await recordFabricReturnOrCorrection(shopId, user, {
        thaanId: adjustThaan.id,
        action: adjustForm.action,
        deltaQty: signed,
        unit: adjustForm.unit,
        reason: adjustForm.reason.trim(),
        invoiceNumber: adjustForm.invoiceNumber.trim(),
        unitConfig: unitCfg,
      });
      setAdjustThaan(null);
      onNotify(isUrdu ? 'اسٹاک تبدیلی اور آڈٹ لاگ محفوظ ہوگیا۔' : 'Adjustment & audit log recorded.', 'success');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Adjustment failed', 'error');
    } finally {
      setSaving(false);
    }
  }

  async function handleSplitSuit(e: React.FormEvent) {
    e.preventDefault();
    if (!splitSuitTarget) return;
    const n = Math.max(1, Math.floor(Number(splitCount) || 1));
    setSaving(true);
    try {
      await splitCompleteSuitTransaction(shopId, user, splitSuitTarget.id, n, splitReason);
      setSplitSuitTarget(null);
      onNotify(
        isUrdu ? `${n} مکمل سوٹ الگ پیسز میں تقسیم ہوگئے (کوئی ڈبل گنتی نہیں)۔` : `Split ${n} complete suit(s) into pieces with zero double-counting.`,
        'success'
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Split failed', 'error');
    } finally {
      setSaving(false);
    }
  }

  async function handleSaveSuitComponents(productId: string) {
    setSaving(true);
    try {
      await updateDoc(doc(db, 'shops', shopId, 'products', productId), {
        productType: 'unstitched_suit',
        suitType: suitCompForm.suit_type,
        allowSplitSale: suitCompForm.allow_split_sale,
        shirtQty: Math.max(0, Math.floor(Number(suitCompForm.shirt_qty) || 0)),
        trouserQty: Math.max(0, Math.floor(Number(suitCompForm.trouser_qty) || 0)),
        dupattaQty: Math.max(0, Math.floor(Number(suitCompForm.dupatta_qty) || 0)),
        shirtPrice: roundMoney(Math.max(0, Number(suitCompForm.shirt_price) || 0)),
        trouserPrice: roundMoney(Math.max(0, Number(suitCompForm.trouser_price) || 0)),
        dupattaPrice: roundMoney(Math.max(0, Number(suitCompForm.dupatta_price) || 0)),
        updatedAtUtc: getUtcIsoNow(),
      });
      setEditingSuitId(null);
      onNotify(isUrdu ? 'سوٹ پیسز کی تفصیل محفوظ ہوگئی۔' : 'Unstitched suit component settings saved.', 'success');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to update suit', 'error');
    } finally {
      setSaving(false);
    }
  }

  async function handleAddCategory() {
    if (!newCatEn.trim()) return;
    const entry: FabricCategoryEntry = {
      id: `cat_custom_${Date.now().toString(36)}`,
      group: newCatGroup,
      nameEn: newCatEn.trim(),
      nameUr: newCatUr.trim() || newCatEn.trim(),
      active: true,
      isCustom: true,
    };
    await saveFabricCategoriesConfig(shopId, user, [...catCfg.items, entry], catCfg.customBrands, catCfg.customQualities);
    setNewCatEn('');
    setNewCatUr('');
    onNotify(isUrdu ? 'نئی قسم شامل ہوگئی۔' : 'Fabric category added.', 'success');
  }

  async function handleToggleCategory(id: string) {
    const next = catCfg.items.map((c) => (c.id === id ? { ...c, active: !c.active } : c));
    await saveFabricCategoriesConfig(shopId, user, next, catCfg.customBrands, catCfg.customQualities);
  }

  async function handleAddBrandOrQuality(kind: 'brand' | 'quality') {
    const val = (kind === 'brand' ? newBrand : newQuality).trim();
    if (!val) return;
    const brands = kind === 'brand' ? Array.from(new Set([...catCfg.customBrands, val])) : catCfg.customBrands;
    const quals = kind === 'quality' ? Array.from(new Set([...catCfg.customQualities, val])) : catCfg.customQualities;
    await saveFabricCategoriesConfig(shopId, user, catCfg.items, brands, quals);
    if (kind === 'brand') setNewBrand('');
    else setNewQuality('');
    onNotify(isUrdu ? 'محفوظ ہوگیا۔' : `${kind === 'brand' ? 'Brand' : 'Quality'} added.`, 'success');
  }

  async function handleAddColor() {
    if (!newColorEn.trim()) return;
    const next: FabricColorOption[] = [
      ...colCfg.items,
      {
        id: `fcol_custom_${Date.now().toString(36)}`,
        nameEn: newColorEn.trim(),
        nameUr: newColorUr.trim() || newColorEn.trim(),
        hexCode: newColorHex,
        active: true,
        isCustom: true,
      },
    ];
    await saveFabricColorsConfig(shopId, user, next);
    setNewColorEn('');
    setNewColorUr('');
    onNotify(isUrdu ? 'نیا رنگ شامل ہوگیا۔' : 'Custom fabric colour added.', 'success');
  }

  async function handleSaveUnitSettings() {
    setSaving(true);
    try {
      await saveFabricUnitConfig(shopId, user, {
        defaultUnit: unitDraft.defaultUnit,
        customUnitNameEn: unitDraft.customUnitNameEn.trim() || 'Unit',
        customUnitNameUr: unitDraft.customUnitNameUr.trim() || 'اکائی',
        toMeters: {
          meter: Math.max(0.0001, Number(unitDraft.toMeters.meter) || 1),
          yard: Math.max(0.0001, Number(unitDraft.toMeters.yard) || 0.9144),
          gaz: Math.max(0.0001, Number(unitDraft.toMeters.gaz) || 0.9144),
          foot: Math.max(0.0001, Number(unitDraft.toMeters.foot) || 0.3048),
          inch: Math.max(0.0001, Number(unitDraft.toMeters.inch) || 0.0254),
          custom: Math.max(0.0001, Number(unitDraft.toMeters.custom) || 1),
        },
      });
      onNotify(isUrdu ? 'پیمائش کی اکائیاں محفوظ ہوگئیں۔' : 'Measurement unit conversions saved.', 'success');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to save unit config', 'error');
    } finally {
      setSaving(false);
    }
  }

  function handleExportThaansCsv() {
    const headers = [
      'Thaan Code',
      'Barcode',
      'Fabric Name',
      'Group',
      'Category',
      'Brand',
      'Design',
      'Quality',
      'Color',
      'Base Unit',
      'Original Length',
      'Remaining Length',
      'Full Thaan Price (PKR)',
      'Per Unit Price (PKR)',
      'Status',
      ...(canViewPurchasePrice ? ['Purchase Price Full Thaan (PKR)'] : []),
    ];
    const rows = filteredThaans.map((t) => [
      t.thaanCode,
      t.barcode || '',
      t.fabricName,
      t.categoryGroup,
      t.categoryName,
      t.brandName || '',
      t.design || '',
      t.quality || '',
      t.colorName,
      t.baseUnit,
      t.originalLength,
      t.remainingLength,
      t.sellingPriceFullThaan,
      t.sellingPricePerUnit[t.baseUnit] || '',
      t.status,
      ...(canViewPurchasePrice ? [costs[t.id]?.purchasePriceFullThaan || ''] : []),
    ]);
    exportFabricCsv(`fabric-thaans-${new Date().toISOString().slice(0, 10)}.csv`, headers, rows);
  }

  function handleExportLogsCsv() {
    const headers = [
      'Date (PKT)',
      'Action',
      'Thaan Code',
      'Product',
      'Color',
      'Unit',
      'Delta',
      'Prev Remaining',
      'New Remaining',
      'Total Sale (PKR)',
      'Invoice',
      'Employee',
      'Reason',
    ];
    const rows = filteredLogs.map((l) => [
      getPktDateTime(l.createdAtUtc),
      l.action,
      l.thaanCode || '',
      l.productName,
      l.colorName || '',
      l.unit,
      l.quantityDelta,
      l.previousRemaining,
      l.newRemaining,
      l.totalSellingAmount || '',
      l.invoiceNumber || '',
      l.actorName,
      l.reason || '',
    ]);
    exportFabricCsv(`fabric-cut-history-${new Date().toISOString().slice(0, 10)}.csv`, headers, rows);
  }

  return (
    <div className="space-y-4">
      {/* KPI Overview Strip */}
      <div className="grid grid-cols-2 md:grid-cols-4 xl:grid-cols-6 gap-3">
        <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-3.5 shadow-sm">
          <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
            {isUrdu ? 'کل تھان' : 'Total Thaans'}
          </div>
          <div className="mt-1 text-2xl font-bold text-[#0B1A33] dark:text-white tabular-nums">
            {summary.totalThaans}
          </div>
          <div className="text-[11px] text-emerald-600 dark:text-emerald-400">
            {summary.inStockCount} {isUrdu ? 'دستیاب' : 'in stock'} · {summary.lowStockCount} {isUrdu ? 'کم' : 'low'}
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-3.5 shadow-sm">
          <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
            {isUrdu ? 'بقیہ لمبائی' : 'Remaining Length'}
          </div>
          <div className="mt-1 text-2xl font-bold text-blue-700 dark:text-blue-400 tabular-nums">
            {summary.totalRemaining}
          </div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400">
            {isUrdu ? 'اصل' : 'of'} {summary.totalOriginal}
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-3.5 shadow-sm">
          <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
            {isUrdu ? 'سفید کاٹن' : 'White Cotton'}
          </div>
          <div className="mt-1 text-2xl font-bold text-slate-800 dark:text-slate-100 tabular-nums">
            {summary.whiteCottonLen}
          </div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400">
            {isUrdu ? 'بقیہ تھان لمبائی' : 'remaining units'}
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-3.5 shadow-sm">
          <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
            {isUrdu ? 'کاٹن (گروپ A)' : 'Cotton (Group A)'}
          </div>
          <div className="mt-1 text-2xl font-bold text-emerald-700 dark:text-emerald-400 tabular-nums">
            {summary.cottonLen}
          </div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400">
            {isUrdu ? 'بقیہ مقدار' : 'remaining'}
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-3.5 shadow-sm">
          <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
            {isUrdu ? 'واش اینڈ ویئر' : 'Wash & Wear (B)'}
          </div>
          <div className="mt-1 text-2xl font-bold text-amber-700 dark:text-amber-400 tabular-nums">
            {summary.wwLen}
          </div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400">
            {isUrdu ? 'بقیہ مقدار' : 'remaining'}
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-3.5 shadow-sm">
          <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
            {isUrdu ? 'بغیر سلے سوٹ' : 'Unstitched Suits'}
          </div>
          <div className="mt-1 text-2xl font-bold text-[#0B1A33] dark:text-[#D6AF37] tabular-nums">
            {unstitchedSuits.reduce((s, p) => s + Number(p.quantity || 0), 0)}
          </div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400">
            {unstitchedSuits.length} {isUrdu ? 'آئٹمز' : 'items'}
          </div>
        </div>
      </div>

      {/* Navigation Tabs & Primary Actions */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-2.5 shadow-sm">
        <div className="flex flex-wrap gap-1.5">
          {[
            { id: 'thaans' as SubTab, icon: Layers, en: 'Fabric Thaans', ur: 'کپڑے کے تھان' },
            { id: 'suits' as SubTab, icon: Package, en: 'Unstitched Suits', ur: 'بغیر سلے سوٹ' },
            { id: 'catalog' as SubTab, icon: Palette, en: 'Categories & Colours', ur: 'اقسام اور رنگ' },
            { id: 'units' as SubTab, icon: Ruler, en: 'Measurement Units', ur: 'پیمائش کی اکائیاں' },
            { id: 'history' as SubTab, icon: History, en: 'Cutting & Audit Log', ur: 'کٹنگ اور آڈٹ ہسٹری' },
          ].map((tab) => {
            const Icon = tab.icon;
            const active = subTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setSubTab(tab.id)}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold transition ${
                  active
                    ? 'bg-[#0B1A33] text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                <span>{isUrdu ? tab.ur : tab.en}</span>
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-2">
          {subTab === 'thaans' && (
            <>
              <button
                type="button"
                onClick={handleExportThaansCsv}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-600 px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                <Download className="h-3.5 w-3.5" />
                {isUrdu ? 'CSV' : 'Export CSV'}
              </button>
              {canManageStock && (
                <button
                  type="button"
                  onClick={openNewThaan}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#1D4ED8] hover:bg-blue-800 px-3.5 py-2 text-xs font-bold text-white shadow-sm"
                >
                  <Plus className="h-4 w-4" />
                  {isUrdu ? 'نیا تھان شامل کریں' : 'Add Complete Thaan'}
                </button>
              )}
            </>
          )}
          {subTab === 'history' && (
            <button
              type="button"
              onClick={handleExportLogsCsv}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-600 px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              <Download className="h-3.5 w-3.5" />
              {isUrdu ? 'ہسٹری CSV' : 'Export History CSV'}
            </button>
          )}
        </div>
      </div>

      {/* Privacy Notice for Restricted Employees */}
      {!canViewPurchasePrice && (
        <div className="flex items-center gap-2 rounded-lg border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 px-3 py-2 text-xs text-amber-800 dark:text-amber-300">
          <Lock className="h-3.5 w-3.5 shrink-0" />
          <span>
            {isUrdu
              ? 'خرید قیمت، سپلائر لاگت اور منافع کی رپورٹس صرف مالک یا مجاز عملے کے لیے ہیں۔'
              : 'Purchase prices, supplier costs, and profit margins are hidden for your role.'}
          </span>
        </div>
      )}

      {/* ---------------- TAB 1: FABRIC THAANS ---------------- */}
      {subTab === 'thaans' && (
        <div className="space-y-3">
          <div className="flex flex-wrap gap-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-3">
            <div className="relative flex-1 min-w-[200px]">
              <Search className="h-4 w-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={isUrdu ? 'تھان کوڈ، کپڑا، برانڈ، رنگ تلاش کریں...' : 'Search thaan code, fabric, brand, design, colour...'}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 pl-9 pr-3 py-2 text-xs text-slate-800 dark:text-slate-100"
              />
            </div>
            <select
              value={groupFilter}
              onChange={(e) => setGroupFilter(e.target.value as typeof groupFilter)}
              className="rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-3 py-2 text-xs text-slate-800 dark:text-slate-100"
            >
              <option value="all">{isUrdu ? 'تمام گروپ' : 'All Groups (A/B/C)'}</option>
              <option value="A">{isUrdu ? 'گروپ A — کاٹن' : 'Group A — Cotton'}</option>
              <option value="B">{isUrdu ? 'گروپ B — واش اینڈ ویئر' : 'Group B — Wash & Wear'}</option>
              <option value="C">{isUrdu ? 'گروپ C — دیگر کپڑے' : 'Group C — Other Fabrics'}</option>
              <option value="custom">{isUrdu ? 'مخصوص اقسام' : 'Custom'}</option>
            </select>
            <select
              value={colorFilter}
              onChange={(e) => setColorFilter(e.target.value)}
              className="rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-3 py-2 text-xs text-slate-800 dark:text-slate-100"
            >
              <option value="all">{isUrdu ? 'تمام رنگ' : 'All Colours'}</option>
              {activeColors.map((c) => (
                <option key={c.id} value={c.nameEn}>
                  {isUrdu ? `${c.nameUr} (${c.nameEn})` : c.nameEn}
                </option>
              ))}
            </select>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as typeof statusFilter)}
              className="rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-3 py-2 text-xs text-slate-800 dark:text-slate-100"
            >
              <option value="all">{isUrdu ? 'تمام حالتیں' : 'All Status'}</option>
              <option value="in_stock">{isUrdu ? 'دستیاب' : 'In Stock'}</option>
              <option value="low_stock">{isUrdu ? 'کم اسٹاک' : 'Low Stock'}</option>
              <option value="sold_out">{isUrdu ? 'ختم' : 'Sold Out'}</option>
              <option value="damaged">{isUrdu ? 'خراب' : 'Damaged'}</option>
            </select>
          </div>

          {filteredThaans.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 p-10 text-center">
              <Layers className="h-8 w-8 mx-auto text-slate-400 mb-2" />
              <div className="text-sm font-semibold text-slate-700 dark:text-slate-200">
                {isUrdu ? 'ابھی کوئی تھان موجود نہیں۔' : 'No fabric thaans found yet.'}
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                {isUrdu
                  ? 'کاٹن، سفید کاٹن، واش اینڈ ویئر، لان یا کھدر کا پورا تھان شامل کریں تاکہ پیمائش کے مطابق کٹنگ اور فروخت ہوسکے۔'
                  : 'Add complete rolls/thaans (White Cotton, Wash & Wear, Lawn, etc.) to track exact cutting, fractional sales & remaining length.'}
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
              {filteredThaans.map((t) => {
                const pct = t.originalLength > 0 ? Math.min(100, Math.round((t.remainingLength / t.originalLength) * 100)) : 0;
                const costDoc = costs[t.id];
                return (
                  <div
                    key={t.id}
                    className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-4 shadow-sm flex flex-col gap-3"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-start gap-3 min-w-0">
                        {t.imageUrls?.[0] ? (
                          <img
                            src={t.imageUrls[0]}
                            alt={t.fabricName}
                            className="h-14 w-14 rounded-lg object-cover border border-slate-200 dark:border-slate-700 shrink-0"
                          />
                        ) : (
                          <div
                            className="h-14 w-14 rounded-lg border border-slate-300 dark:border-slate-600 shrink-0 flex items-center justify-center text-[10px] font-bold"
                            style={{ backgroundColor: t.colorHex || '#E2E8F0', color: t.colorHex?.toLowerCase() === '#ffffff' || t.colorHex?.toLowerCase() === '#faf9f6' ? '#334155' : '#FFFFFF' }}
                          >
                            {t.colorName.slice(0, 6)}
                          </div>
                        )}
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="font-mono text-[10px] font-bold text-[#1D4ED8] dark:text-blue-400">
                              {t.thaanCode}
                            </span>
                            <span
                              className={`text-[10px] font-bold px-1.5 py-0.5 rounded ${
                                t.status === 'in_stock'
                                  ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/50 dark:text-emerald-300'
                                  : t.status === 'low_stock'
                                  ? 'bg-amber-100 text-amber-800 dark:bg-amber-900/50 dark:text-amber-300'
                                  : 'bg-red-100 text-red-800 dark:bg-red-900/50 dark:text-red-300'
                              }`}
                            >
                              {t.status.replace('_', ' ').toUpperCase()}
                            </span>
                          </div>
                          <h4 className="font-bold text-sm text-[#0B1A33] dark:text-white truncate mt-0.5">
                            {isUrdu && t.fabricNameUr ? t.fabricNameUr : t.fabricName}
                          </h4>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                            {t.categoryName} {t.brandName ? `· ${t.brandName}` : ''} {t.design ? `· ${t.design}` : ''}
                          </div>
                        </div>
                      </div>
                      <span
                        title={t.colorName}
                        className="h-5 w-5 rounded-full border border-slate-300 dark:border-slate-500 shrink-0 shadow-inner"
                        style={{ backgroundColor: t.colorHex }}
                      />
                    </div>

                    {/* Remaining Length Progress Bar */}
                    <div>
                      <div className="flex items-center justify-between text-xs mb-1">
                        <span className="font-semibold text-slate-700 dark:text-slate-200">
                          {isUrdu ? 'بقیہ لمبائی:' : 'Remaining:'}{' '}
                          <span className="tabular-nums font-bold text-[#0B1A33] dark:text-white">
                            {t.remainingLength} {getUnitLabel(t.baseUnit, unitCfg, isUrdu)}
                          </span>
                        </span>
                        <span className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                          / {t.originalLength} ({pct}%)
                        </span>
                      </div>
                      <div className="h-2 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                        <div
                          className={`h-full rounded-full transition-all ${
                            pct <= 20 ? 'bg-amber-500' : 'bg-emerald-600'
                          }`}
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </div>

                    {/* Pricing Row */}
                    <div className="grid grid-cols-2 gap-2 text-xs rounded-lg bg-slate-50 dark:bg-slate-800/70 p-2.5">
                      <div>
                        <div className="text-[10px] text-slate-500 dark:text-slate-400">
                          {isUrdu ? 'پورا تھان قیمت' : 'Full Thaan Price'}
                        </div>
                        <div className="font-bold text-[#0B1A33] dark:text-white tabular-nums">
                          Rs {t.sellingPriceFullThaan.toLocaleString()}
                        </div>
                      </div>
                      <div>
                        <div className="text-[10px] text-slate-500 dark:text-slate-400">
                          {isUrdu ? `فی ${getUnitLabel(t.baseUnit, unitCfg, true)}` : `Per ${getUnitLabel(t.baseUnit, unitCfg, false)}`}
                        </div>
                        <div className="font-bold text-emerald-700 dark:text-emerald-400 tabular-nums">
                          Rs {(t.sellingPricePerUnit[t.baseUnit] || 0).toLocaleString()}
                        </div>
                      </div>
                      {canViewPurchasePrice && costDoc && (
                        <div className="col-span-2 pt-1.5 border-t border-slate-200 dark:border-slate-700 flex items-center justify-between text-[11px]">
                          <span className="text-amber-700 dark:text-amber-400 font-semibold">
                            {isUrdu ? 'خرید (نجی):' : 'Cost (Private):'} Rs {costDoc.purchasePriceFullThaan.toLocaleString()}
                          </span>
                          {canViewProfit && t.sellingPriceFullThaan > 0 && costDoc.purchasePriceFullThaan > 0 && (
                            <span className="text-emerald-700 dark:text-emerald-400 font-semibold">
                              {isUrdu ? 'تخمینی منافع:' : 'Est. Profit:'} Rs{' '}
                              {(t.sellingPriceFullThaan - costDoc.purchasePriceFullThaan).toLocaleString()}
                            </span>
                          )}
                        </div>
                      )}
                    </div>

                    <div className="flex items-center justify-between gap-2 pt-1">
                      <span className="text-[11px] text-slate-500 dark:text-slate-400">
                        {t.colorName} {t.supplierName ? `· ${t.supplierName}` : ''}
                      </span>
                      <div className="flex items-center gap-1.5">
                        {canAdjustStock && (
                          <button
                            type="button"
                            onClick={() => {
                              setAdjustThaan(t);
                              setAdjustForm({
                                action: 'FABRIC_RETURN',
                                direction: 'add',
                                qty: '',
                                unit: t.baseUnit,
                                invoiceNumber: '',
                                reason: '',
                              });
                            }}
                            className="inline-flex items-center gap-1 rounded-md border border-slate-300 dark:border-slate-600 px-2 py-1 text-[11px] font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
                          >
                            <RotateCcw className="h-3 w-3" />
                            {isUrdu ? 'واپسی/درستگی' : 'Adjust'}
                          </button>
                        )}
                        {canManageStock && (
                          <button
                            type="button"
                            onClick={() => openEditThaan(t)}
                            className="inline-flex items-center gap-1 rounded-md bg-[#0B1A33] text-white px-2.5 py-1 text-[11px] font-semibold hover:opacity-90"
                          >
                            {isUrdu ? 'ترمیم' : 'Edit'}
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* ---------------- TAB 2: UNSTITCHED SUITS ---------------- */}
      {subTab === 'suits' && (
        <div className="space-y-3">
          <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-3 flex flex-wrap items-center justify-between gap-2">
            <div className="text-xs text-slate-600 dark:text-slate-300">
              {isUrdu
                ? 'مکمل 2 پیس / 3 پیس بغیر سلا ہوا سوٹ فروخت کریں یا قمیض/شلوار/دوپٹہ الگ فروخت کے لیے تقسیم کریں۔ تقسیم پر مکمل سوٹ خودبخود کم ہوگا — کوئی ڈبل گنتی نہیں۔'
                : 'Sell complete 2-piece / 3-piece unstitched suits or atomically split a suit into Shirt / Trouser / Dupatta pieces with ZERO double-counting.'}
            </div>
            <div className="relative min-w-[220px]">
              <Search className="h-3.5 w-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={isUrdu ? 'سوٹ تلاش کریں...' : 'Search suits...'}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 pl-8 pr-3 py-1.5 text-xs"
              />
            </div>
          </div>

          {unstitchedSuits.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 p-8 text-center text-xs text-slate-500">
              {isUrdu
                ? 'کوئی بغیر سلا ہوا سوٹ نہیں ملا۔ پہلے اسٹاک میں "Unstitched Suit" زمرے میں پروڈکٹ شامل کریں۔'
                : 'No unstitched suit products found. Add products under category "Unstitched Suit" (or with "Suit" in the name) in the All Stock tab.'}
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {unstitchedSuits.map((p) => {
                const isEditing = editingSuitId === p.id;
                return (
                  <div
                    key={p.id}
                    className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-4 shadow-sm space-y-3"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-1.5">
                          <span className="rounded bg-[#0B1A33] text-[#D6AF37] px-1.5 py-0.5 text-[10px] font-bold">
                            {p.suit_type || '3-piece'}
                          </span>
                          <span className="text-[11px] text-slate-500">{p.color}</span>
                        </div>
                        <h4 className="font-bold text-sm text-[#0B1A33] dark:text-white mt-0.5">{p.name}</h4>
                        <div className="text-[11px] text-slate-500">
                          {p.category} {p.brand_name ? `· ${p.brand_name}` : ''} {p.design ? `· ${p.design}` : ''}
                        </div>
                      </div>
                      <div className="text-right">
                        <div className="text-[10px] text-slate-500">{isUrdu ? 'مکمل سوٹ' : 'Complete Suits'}</div>
                        <div className="text-xl font-bold text-emerald-700 dark:text-emerald-400 tabular-nums">
                          {p.quantity}
                        </div>
                        <div className="text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                          Rs {p.final_selling_price.toLocaleString()}
                        </div>
                      </div>
                    </div>

                    <div className="grid grid-cols-3 gap-2 rounded-lg bg-slate-50 dark:bg-slate-800/70 p-2.5 text-center text-xs">
                      <div>
                        <div className="text-[10px] text-slate-500">{isUrdu ? 'قمیض' : 'Shirt'}</div>
                        <div className="font-bold tabular-nums">{p.shirt_qty || 0}</div>
                        <div className="text-[10px] text-slate-500">Rs {p.shirt_price || 0}</div>
                      </div>
                      <div>
                        <div className="text-[10px] text-slate-500">{isUrdu ? 'شلوار' : 'Trouser'}</div>
                        <div className="font-bold tabular-nums">{p.trouser_qty || 0}</div>
                        <div className="text-[10px] text-slate-500">Rs {p.trouser_price || 0}</div>
                      </div>
                      <div>
                        <div className="text-[10px] text-slate-500">{isUrdu ? 'دوپٹہ' : 'Dupatta'}</div>
                        <div className="font-bold tabular-nums">{p.dupatta_qty || 0}</div>
                        <div className="text-[10px] text-slate-500">Rs {p.dupatta_price || 0}</div>
                      </div>
                    </div>

                    {isEditing ? (
                      <div className="space-y-2 border-t border-slate-200 dark:border-slate-700 pt-2.5 text-xs">
                        <div className="flex items-center justify-between gap-2">
                          <select
                            value={suitCompForm.suit_type}
                            onChange={(e) => setSuitCompForm((f) => ({ ...f, suit_type: e.target.value as '1-piece' | '2-piece' | '3-piece' }))}
                            className="rounded border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-2 py-1"
                          >
                            <option value="3-piece">3-Piece Suit</option>
                            <option value="2-piece">2-Piece Suit</option>
                            <option value="1-piece">1-Piece</option>
                          </select>
                          <label className="inline-flex items-center gap-1.5">
                            <input
                              type="checkbox"
                              checked={suitCompForm.allow_split_sale}
                              onChange={(e) => setSuitCompForm((f) => ({ ...f, allow_split_sale: e.target.checked }))}
                            />
                            {isUrdu ? 'الگ فروخت کی اجازت' : 'Allow Separate Piece Sale'}
                          </label>
                        </div>
                        <div className="grid grid-cols-3 gap-2">
                          <div>
                            <label className="text-[10px] text-slate-500">Shirt Qty / Price</label>
                            <div className="flex gap-1">
                              <input type="number" min="0" value={suitCompForm.shirt_qty} onChange={(e) => setSuitCompForm((f) => ({ ...f, shirt_qty: e.target.value }))} className="w-1/2 rounded border px-1.5 py-1 dark:bg-slate-800 dark:border-slate-600" />
                              <input type="number" min="0" value={suitCompForm.shirt_price} onChange={(e) => setSuitCompForm((f) => ({ ...f, shirt_price: e.target.value }))} className="w-1/2 rounded border px-1.5 py-1 dark:bg-slate-800 dark:border-slate-600" />
                            </div>
                          </div>
                          <div>
                            <label className="text-[10px] text-slate-500">Trouser Qty / Price</label>
                            <div className="flex gap-1">
                              <input type="number" min="0" value={suitCompForm.trouser_qty} onChange={(e) => setSuitCompForm((f) => ({ ...f, trouser_qty: e.target.value }))} className="w-1/2 rounded border px-1.5 py-1 dark:bg-slate-800 dark:border-slate-600" />
                              <input type="number" min="0" value={suitCompForm.trouser_price} onChange={(e) => setSuitCompForm((f) => ({ ...f, trouser_price: e.target.value }))} className="w-1/2 rounded border px-1.5 py-1 dark:bg-slate-800 dark:border-slate-600" />
                            </div>
                          </div>
                          <div>
                            <label className="text-[10px] text-slate-500">Dupatta Qty / Price</label>
                            <div className="flex gap-1">
                              <input type="number" min="0" value={suitCompForm.dupatta_qty} onChange={(e) => setSuitCompForm((f) => ({ ...f, dupatta_qty: e.target.value }))} className="w-1/2 rounded border px-1.5 py-1 dark:bg-slate-800 dark:border-slate-600" />
                              <input type="number" min="0" value={suitCompForm.dupatta_price} onChange={(e) => setSuitCompForm((f) => ({ ...f, dupatta_price: e.target.value }))} className="w-1/2 rounded border px-1.5 py-1 dark:bg-slate-800 dark:border-slate-600" />
                            </div>
                          </div>
                        </div>
                        <div className="flex justify-end gap-1.5">
                          <button type="button" onClick={() => setEditingSuitId(null)} className="px-2.5 py-1 rounded border text-xs">
                            Cancel
                          </button>
                          <button
                            type="button"
                            disabled={saving}
                            onClick={() => handleSaveSuitComponents(p.id)}
                            className="px-3 py-1 rounded bg-emerald-600 text-white text-xs font-semibold"
                          >
                            Save
                          </button>
                        </div>
                      </div>
                    ) : (
                      canManageStock && (
                        <div className="flex items-center justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              setEditingSuitId(p.id);
                              setSuitCompForm({
                                suit_type: p.suit_type || '3-piece',
                                allow_split_sale: Boolean(p.allow_split_sale),
                                shirt_qty: String(p.shirt_qty || 0),
                                trouser_qty: String(p.trouser_qty || 0),
                                dupatta_qty: String(p.dupatta_qty || 0),
                                shirt_price: String(p.shirt_price || 0),
                                trouser_price: String(p.trouser_price || 0),
                                dupatta_price: String(p.dupatta_price || 0),
                              });
                            }}
                            className="rounded-lg border border-slate-300 dark:border-slate-600 px-2.5 py-1.5 text-[11px] font-semibold"
                          >
                            {isUrdu ? 'پیسز قیمت سیٹنگ' : 'Piece Settings'}
                          </button>
                          <button
                            type="button"
                            disabled={p.quantity < 1}
                            onClick={() => {
                              setSplitSuitTarget(p);
                              setSplitCount('1');
                            }}
                            className="inline-flex items-center gap-1 rounded-lg bg-[#1D4ED8] disabled:opacity-40 text-white px-3 py-1.5 text-[11px] font-bold"
                          >
                            <SplitSquareVertical className="h-3.5 w-3.5" />
                            {isUrdu ? 'سوٹ تقسیم کریں' : 'Split Suit into Pieces'}
                          </button>
                        </div>
                      )
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* ---------------- TAB 3: CATEGORIES & COLOURS ---------------- */}
      {subTab === 'catalog' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {/* Categories */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-4 space-y-3">
            <h3 className="text-sm font-bold text-[#0B1A33] dark:text-white flex items-center gap-2">
              <Layers className="h-4 w-4 text-[#D6AF37]" />
              {isUrdu ? 'کپڑے کی اقسام (گروپ A / B / C)' : 'Fabric Categories (Groups A / B / C)'}
            </h3>
            {canManageCatalog && (
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
                <select
                  value={newCatGroup}
                  onChange={(e) => setNewCatGroup(e.target.value as 'A' | 'B' | 'C' | 'custom')}
                  className="rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-2 py-1.5 text-xs"
                >
                  <option value="A">Group A</option>
                  <option value="B">Group B</option>
                  <option value="C">Group C</option>
                  <option value="custom">Custom</option>
                </select>
                <input
                  value={newCatEn}
                  onChange={(e) => setNewCatEn(e.target.value)}
                  placeholder="English name"
                  className="rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-2.5 py-1.5 text-xs"
                />
                <input
                  value={newCatUr}
                  onChange={(e) => setNewCatUr(e.target.value)}
                  placeholder="اردو نام"
                  dir="rtl"
                  className="rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-2.5 py-1.5 text-xs"
                />
                <button
                  type="button"
                  onClick={handleAddCategory}
                  className="rounded-lg bg-[#1D4ED8] text-white px-3 py-1.5 text-xs font-bold"
                >
                  + {isUrdu ? 'شامل کریں' : 'Add'}
                </button>
              </div>
            )}

            <div className="max-h-96 overflow-y-auto space-y-3 pr-1">
              {(['A', 'B', 'C', 'custom'] as const).map((grp) => {
                const list = catCfg.items.filter((c) => c.group === grp);
                if (list.length === 0) return null;
                return (
                  <div key={grp}>
                    <div className="text-[11px] font-bold text-[#0B1A33] dark:text-[#D6AF37] mb-1.5">
                      {isUrdu ? FABRIC_GROUP_META[grp].ur : FABRIC_GROUP_META[grp].en}
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {list.map((c) => (
                        <button
                          key={c.id}
                          type="button"
                          disabled={!canManageCatalog}
                          onClick={() => handleToggleCategory(c.id)}
                          className={`rounded-md border px-2 py-1 text-[11px] font-medium transition ${
                            c.active
                              ? 'border-emerald-300 bg-emerald-50 text-emerald-900 dark:border-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-200'
                              : 'border-slate-200 bg-slate-100 text-slate-400 line-through dark:border-slate-700 dark:bg-slate-800'
                          }`}
                        >
                          {isUrdu ? c.nameUr : c.nameEn}
                        </button>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>

            {canManageCatalog && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-2 border-t border-slate-200 dark:border-slate-700">
                <div className="flex gap-1.5">
                  <input
                    value={newBrand}
                    onChange={(e) => setNewBrand(e.target.value)}
                    placeholder={isUrdu ? 'نیا برانڈ...' : 'Add fabric brand...'}
                    className="flex-1 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-2.5 py-1.5 text-xs"
                  />
                  <button
                    type="button"
                    onClick={() => handleAddBrandOrQuality('brand')}
                    className="rounded-lg bg-[#0B1A33] text-white px-2.5 py-1.5 text-xs font-semibold"
                  >
                    +
                  </button>
                </div>
                <div className="flex gap-1.5">
                  <input
                    value={newQuality}
                    onChange={(e) => setNewQuality(e.target.value)}
                    placeholder={isUrdu ? 'نئی کوالٹی...' : 'Add quality...'}
                    className="flex-1 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-2.5 py-1.5 text-xs"
                  />
                  <button
                    type="button"
                    onClick={() => handleAddBrandOrQuality('quality')}
                    className="rounded-lg bg-[#0B1A33] text-white px-2.5 py-1.5 text-xs font-semibold"
                  >
                    +
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Colours */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-4 space-y-3">
            <h3 className="text-sm font-bold text-[#0B1A33] dark:text-white flex items-center gap-2">
              <Palette className="h-4 w-4 text-[#D6AF37]" />
              {isUrdu ? 'رنگوں کا ماسٹر (سفید کاٹن اور تمام رنگ)' : 'Fabric Colours & Swatches'}
            </h3>
            {canManageCatalog && (
              <div className="flex flex-wrap gap-2">
                <input
                  type="color"
                  value={newColorHex}
                  onChange={(e) => setNewColorHex(e.target.value)}
                  className="h-8 w-10 rounded border border-slate-300 cursor-pointer"
                />
                <input
                  value={newColorEn}
                  onChange={(e) => setNewColorEn(e.target.value)}
                  placeholder="Colour (English)"
                  className="flex-1 min-w-[110px] rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-2.5 py-1.5 text-xs"
                />
                <input
                  value={newColorUr}
                  onChange={(e) => setNewColorUr(e.target.value)}
                  placeholder="رنگ (اردو)"
                  dir="rtl"
                  className="flex-1 min-w-[100px] rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-2.5 py-1.5 text-xs"
                />
                <button
                  type="button"
                  onClick={handleAddColor}
                  className="rounded-lg bg-[#1D4ED8] text-white px-3 py-1.5 text-xs font-bold"
                >
                  + {isUrdu ? 'شامل کریں' : 'Add'}
                </button>
              </div>
            )}
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 max-h-96 overflow-y-auto pr-1">
              {colCfg.items.map((col) => (
                <div
                  key={col.id}
                  className="flex items-center gap-2 rounded-lg border border-slate-200 dark:border-slate-700 px-2.5 py-1.5 text-xs"
                >
                  <span
                    className="h-5 w-5 rounded-full border border-slate-300 dark:border-slate-500 shrink-0"
                    style={{ backgroundColor: col.hexCode }}
                  />
                  <div className="min-w-0">
                    <div className="font-semibold text-slate-800 dark:text-slate-100 truncate">
                      {isUrdu ? col.nameUr : col.nameEn}
                    </div>
                    <div className="text-[10px] text-slate-500 truncate">
                      {isUrdu ? col.nameEn : col.nameUr}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* ---------------- TAB 4: MEASUREMENT UNITS ---------------- */}
      {subTab === 'units' && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-4 space-y-4">
          <div>
            <h3 className="text-sm font-bold text-[#0B1A33] dark:text-white flex items-center gap-2">
              <Ruler className="h-4 w-4 text-[#D6AF37]" />
              {isUrdu ? 'پیمائش کی اکائیاں اور کنورژن (میٹر / یارڈ / گز / فٹ / انچ)' : 'Configurable Measurement Units & Conversions'}
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              {isUrdu
                ? 'یارڈ، گز اور میٹر کو برابر فرض نہیں کیا جاتا۔ اپنی دکان کے حساب سے ہر اکائی کی قیمت 1 میٹر کے برابر درج کریں۔'
                : 'Do NOT assume Yard, Gaz, and Meter are identical. Set your shop’s exact conversion factor to Meters for each unit below.'}
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
            <div>
              <label className="font-semibold text-slate-700 dark:text-slate-300">
                {isUrdu ? 'ڈیفالٹ فروخت اکائی' : 'Default Selling Unit'}
              </label>
              <select
                value={unitDraft.defaultUnit}
                disabled={!canManageCatalog}
                onChange={(e) => setUnitDraft((d) => ({ ...d, defaultUnit: e.target.value as FabricMeasurementUnit }))}
                className="mt-1 w-full rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-3 py-2"
              >
                {ALL_UNITS.map((u) => (
                  <option key={u} value={u}>
                    {FABRIC_UNIT_LABELS[u].en} ({FABRIC_UNIT_LABELS[u].ur})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="font-semibold text-slate-700 dark:text-slate-300">
                {isUrdu ? 'مخصوص اکائی کا نام (انگریزی)' : 'Custom Unit Name (English)'}
              </label>
              <input
                value={unitDraft.customUnitNameEn}
                disabled={!canManageCatalog}
                onChange={(e) => setUnitDraft((d) => ({ ...d, customUnitNameEn: e.target.value }))}
                className="mt-1 w-full rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-3 py-2"
              />
            </div>
            <div>
              <label className="font-semibold text-slate-700 dark:text-slate-300">
                {isUrdu ? 'مخصوص اکائی کا نام (اردو)' : 'Custom Unit Name (Urdu)'}
              </label>
              <input
                value={unitDraft.customUnitNameUr}
                disabled={!canManageCatalog}
                dir="rtl"
                onChange={(e) => setUnitDraft((d) => ({ ...d, customUnitNameUr: e.target.value }))}
                className="mt-1 w-full rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-3 py-2"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3 text-xs">
            {ALL_UNITS.map((u) => (
              <div key={u} className="rounded-lg border border-slate-200 dark:border-slate-700 p-3 bg-slate-50 dark:bg-slate-800/60">
                <div className="font-bold text-[#0B1A33] dark:text-white">
                  1 {isUrdu ? FABRIC_UNIT_LABELS[u].ur : FABRIC_UNIT_LABELS[u].en}
                </div>
                <div className="text-[10px] text-slate-500 mb-1">= meters</div>
                <input
                  type="number"
                  step="0.0001"
                  disabled={!canManageCatalog || u === 'meter'}
                  value={unitDraft.toMeters[u]}
                  onChange={(e) =>
                    setUnitDraft((d) => ({
                      ...d,
                      toMeters: { ...d.toMeters, [u]: Number(e.target.value) },
                    }))
                  }
                  className="w-full rounded border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-2 py-1.5 font-mono tabular-nums"
                />
              </div>
            ))}
          </div>

          {canManageCatalog && (
            <div className="flex justify-end">
              <button
                type="button"
                disabled={saving}
                onClick={handleSaveUnitSettings}
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 px-4 py-2 text-xs font-bold text-white"
              >
                <CheckCircle2 className="h-4 w-4" />
                {isUrdu ? 'اکائیاں محفوظ کریں' : 'Save Unit Conversions'}
              </button>
            </div>
          )}
        </div>
      )}

      {/* ---------------- TAB 5: CUTTING & AUDIT HISTORY ---------------- */}
      {subTab === 'history' && (
        <div className="space-y-3">
          <div className="flex flex-wrap gap-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-3">
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={isUrdu ? 'تھان، کپڑا، بل نمبر، عملہ تلاش کریں...' : 'Search thaan, fabric, invoice, employee, reason...'}
              className="flex-1 min-w-[200px] rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-3 py-2 text-xs"
            />
            <select
              value={historyActionFilter}
              onChange={(e) => setHistoryActionFilter(e.target.value as typeof historyActionFilter)}
              className="rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-3 py-2 text-xs"
            >
              <option value="all">{isUrdu ? 'تمام کارروائیاں' : 'All Actions'}</option>
              <option value="THAAN_ADDED">Thaan Added</option>
              <option value="FABRIC_CUT_SOLD">Fabric Cut Sold</option>
              <option value="FULL_THAAN_SOLD">Full Thaan Sold</option>
              <option value="SUIT_SPLIT">Suit Split</option>
              <option value="SUIT_PIECE_SOLD">Suit Piece Sold</option>
              <option value="FABRIC_RETURN">Fabric Return</option>
              <option value="COLOR_EXCHANGE">Colour Exchange</option>
              <option value="MEASUREMENT_CORRECTION">Measurement Correction</option>
              <option value="DAMAGED_FABRIC">Damaged Fabric</option>
              <option value="STOCK_ADJUSTMENT">Stock Adjustment</option>
            </select>
          </div>

          <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-sm">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#0B1A33] text-white">
                <tr>
                  <th className="px-3 py-2.5">{isUrdu ? 'تاریخ/وقت' : 'Date/Time'}</th>
                  <th className="px-3 py-2.5">{isUrdu ? 'کارروائی' : 'Action'}</th>
                  <th className="px-3 py-2.5">{isUrdu ? 'تھان / کپڑا' : 'Thaan / Fabric'}</th>
                  <th className="px-3 py-2.5">{isUrdu ? 'تبدیلی' : 'Change'}</th>
                  <th className="px-3 py-2.5">{isUrdu ? 'پہلے → بعد' : 'Prev → New'}</th>
                  <th className="px-3 py-2.5">{isUrdu ? 'ملازم' : 'By'}</th>
                  <th className="px-3 py-2.5">{isUrdu ? 'وجہ / بل' : 'Reason / Bill'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {filteredLogs.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-4 py-8 text-center text-slate-400">
                      {isUrdu ? 'کوئی ریکارڈ موجود نہیں۔' : 'No cutting or adjustment logs yet.'}
                    </td>
                  </tr>
                ) : (
                  filteredLogs.map((l) => (
                    <tr key={l.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/50">
                      <td className="px-3 py-2 whitespace-nowrap text-slate-600 dark:text-slate-300 tabular-nums">
                        {getPktDateTime(l.createdAtUtc)}
                      </td>
                      <td className="px-3 py-2 whitespace-nowrap">
                        <span className="rounded bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5 text-[10px] font-bold">
                          {l.action.replace(/_/g, ' ')}
                        </span>
                      </td>
                      <td className="px-3 py-2">
                        <div className="font-semibold text-[#0B1A33] dark:text-white">{l.productName}</div>
                        <div className="text-[10px] text-slate-500">
                          {l.thaanCode || ''} {l.colorName ? `· ${l.colorName}` : ''}
                        </div>
                      </td>
                      <td
                        className={`px-3 py-2 font-bold tabular-nums whitespace-nowrap ${
                          l.quantityDelta >= 0 ? 'text-emerald-600' : 'text-orange-600'
                        }`}
                      >
                        {l.quantityDelta >= 0 ? '+' : ''}
                        {l.quantityDelta} {l.unit}
                      </td>
                      <td className="px-3 py-2 tabular-nums whitespace-nowrap">
                        {l.previousRemaining} → <span className="font-bold">{l.newRemaining}</span>
                      </td>
                      <td className="px-3 py-2 whitespace-nowrap">{l.actorName}</td>
                      <td className="px-3 py-2 text-slate-600 dark:text-slate-300 max-w-xs truncate">
                        {l.invoiceNumber ? `[${l.invoiceNumber}] ` : ''}
                        {l.reason || ''}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ---------------- ADD / EDIT THAAN MODAL ---------------- */}
      {showThaanModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-3 backdrop-blur-xs">
          <div className="w-full max-w-2xl max-h-[92vh] overflow-y-auto rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-2xl">
            <div className="sticky top-0 z-10 flex items-center justify-between bg-[#0B1A33] px-5 py-3.5 text-white">
              <div className="flex items-center gap-2">
                <Scissors className="h-4 w-4 text-[#D6AF37]" />
                <h3 className="font-bold text-sm">
                  {editingThaanId
                    ? isUrdu ? 'تھان میں ترمیم' : 'Edit Fabric Thaan'
                    : isUrdu ? 'نیا مکمل تھان شامل کریں' : 'Add Complete Fabric Thaan'}
                </h3>
              </div>
              <button type="button" onClick={() => setShowThaanModal(false)} className="text-slate-300 hover:text-white">
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleSaveThaan} className="p-5 space-y-4 text-xs">
              {/* Smart Urdu/English Quick-Text / Voice Fill */}
              {!editingThaanId && (
                <div className="rounded-xl border border-blue-200 dark:border-blue-800 bg-blue-50/70 dark:bg-blue-950/30 p-3 space-y-2">
                  <div className="flex items-center gap-1.5 font-bold text-[#1D4ED8] dark:text-blue-300 text-[11px]">
                    <Sparkles className="h-3.5 w-3.5" />
                    {isUrdu
                      ? 'آواز / فوری ٹیکسٹ سے بھریں (مفت آف لائن پارسر)'
                      : 'Smart Urdu/English Quick-Fill (Free Offline Parser)'}
                  </div>
                  <div className="flex gap-2">
                    <input
                      value={quickVoiceText}
                      onChange={(e) => setQuickVoiceText(e.target.value)}
                      placeholder={
                        isUrdu
                          ? 'مثال: سفید کاٹن تھان 50 میٹر قیمت 15000'
                          : 'e.g. White Cotton thaan 50 meter Rs 15000'
                      }
                      className="flex-1 rounded-lg border border-blue-300 dark:border-blue-700 bg-white dark:bg-slate-800 px-3 py-1.5 text-xs"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        if (voiceListening) {
                          stopVoiceRef.current?.();
                          stopVoiceRef.current = null;
                          setVoiceListening(false);
                          return;
                        }
                        if (!isSpeechRecognitionAvailable()) {
                          onNotify(
                            isUrdu
                              ? 'اس براؤزر میں مائیک کی سہولت دستیاب نہیں۔ ٹیکسٹ لکھ کر بھریں۔'
                              : 'Microphone speech recognition is unavailable in this browser. Type your fabric details instead.',
                            'info'
                          );
                          return;
                        }
                        setVoiceListening(true);
                        stopVoiceRef.current = startLiveSpeechRecognition({
                          language: isUrdu ? 'ur' : 'en',
                          onResult: (text, isFinal) => {
                            setQuickVoiceText(text);
                            if (isFinal) {
                              setVoiceListening(false);
                              stopVoiceRef.current = null;
                            }
                          },
                          onError: (msg) => {
                            setVoiceListening(false);
                            stopVoiceRef.current = null;
                            onNotify(msg, 'error');
                          },
                          onEnd: () => {
                            setVoiceListening(false);
                            stopVoiceRef.current = null;
                          },
                        });
                      }}
                      title={voiceListening ? 'Stop Listening' : 'Speak Urdu / English'}
                      className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-bold shrink-0 text-white ${
                        voiceListening ? 'bg-red-600' : 'bg-[#0B1A33] hover:opacity-90'
                      }`}
                    >
                      {voiceListening ? <Square className="h-3.5 w-3.5" /> : <Mic className="h-3.5 w-3.5" />}
                    </button>
                    <button
                      type="button"
                      onClick={applyQuickVoiceFill}
                      className="rounded-lg bg-[#1D4ED8] text-white px-3 py-1.5 text-xs font-bold shrink-0"
                    >
                      {isUrdu ? 'بھریں' : 'Fill'}
                    </button>
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="font-semibold">{isUrdu ? 'تھان کوڈ / آئی ڈی' : 'Thaan Code / ID'}</label>
                  <input
                    value={form.thaanCode}
                    onChange={(e) => setForm((f) => ({ ...f, thaanCode: e.target.value }))}
                    className="mt-1 w-full rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-3 py-2 font-mono"
                  />
                </div>
                <div>
                  <label className="font-semibold">{isUrdu ? 'بارکوڈ (اختیاری)' : 'Barcode (Optional)'}</label>
                  <input
                    value={form.barcode}
                    onChange={(e) => setForm((f) => ({ ...f, barcode: e.target.value }))}
                    className="mt-1 w-full rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-3 py-2 font-mono"
                  />
                </div>
                <div>
                  <label className="font-semibold">{isUrdu ? 'خریداری تاریخ' : 'Purchase Date'}</label>
                  <input
                    type="date"
                    value={form.purchaseDate}
                    onChange={(e) => setForm((f) => ({ ...f, purchaseDate: e.target.value }))}
                    className="mt-1 w-full rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-3 py-2"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="font-semibold">{isUrdu ? 'کپڑے کا نام (انگریزی) *' : 'Fabric Name (English) *'}</label>
                  <input
                    required
                    value={form.fabricName}
                    onChange={(e) => setForm((f) => ({ ...f, fabricName: e.target.value }))}
                    placeholder="e.g. White Cotton Latha"
                    className="mt-1 w-full rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-3 py-2"
                  />
                </div>
                <div>
                  <label className="font-semibold">{isUrdu ? 'کپڑے کا نام (اردو)' : 'Fabric Name (Urdu)'}</label>
                  <input
                    dir="rtl"
                    value={form.fabricNameUr}
                    onChange={(e) => setForm((f) => ({ ...f, fabricNameUr: e.target.value }))}
                    placeholder="سفید کاٹن لٹھا"
                    className="mt-1 w-full rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-3 py-2"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="font-semibold">{isUrdu ? 'گروپ' : 'Category Group'}</label>
                  <select
                    value={form.categoryGroup}
                    onChange={(e) => setForm((f) => ({ ...f, categoryGroup: e.target.value as 'A' | 'B' | 'C' | 'custom' }))}
                    className="mt-1 w-full rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-3 py-2"
                  >
                    <option value="A">A — Cotton</option>
                    <option value="B">B — Wash & Wear</option>
                    <option value="C">C — Other Fabrics</option>
                    <option value="custom">Custom</option>
                  </select>
                </div>
                <div className="sm:col-span-2">
                  <label className="font-semibold">{isUrdu ? 'کپڑے کی قسم' : 'Fabric Category'}</label>
                  <select
                    value={form.categoryName}
                    onChange={(e) => {
                      const picked = activeCategories.find((c) => c.nameEn === e.target.value);
                      setForm((f) => ({
                        ...f,
                        categoryName: e.target.value,
                        categoryGroup: picked?.group || f.categoryGroup,
                      }));
                    }}
                    className="mt-1 w-full rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-3 py-2"
                  >
                    {activeCategories.map((c) => (
                      <option key={c.id} value={c.nameEn}>
                        [{c.group}] {c.nameEn} — {c.nameUr}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="font-semibold">{isUrdu ? 'برانڈ' : 'Brand'}</label>
                  <input
                    value={form.brandName}
                    onChange={(e) => setForm((f) => ({ ...f, brandName: e.target.value }))}
                    list="fabric-brand-list"
                    className="mt-1 w-full rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-3 py-2"
                  />
                  <datalist id="fabric-brand-list">
                    {catCfg.customBrands.map((b) => (
                      <option key={b} value={b} />
                    ))}
                  </datalist>
                </div>
                <div>
                  <label className="font-semibold">{isUrdu ? 'ڈیزائن' : 'Design'}</label>
                  <input
                    value={form.design}
                    onChange={(e) => setForm((f) => ({ ...f, design: e.target.value }))}
                    placeholder="Plain / Printed / Self"
                    className="mt-1 w-full rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-3 py-2"
                  />
                </div>
                <div>
                  <label className="font-semibold">{isUrdu ? 'کوالٹی' : 'Quality'}</label>
                  <input
                    value={form.quality}
                    onChange={(e) => setForm((f) => ({ ...f, quality: e.target.value }))}
                    placeholder="Premium / Soft"
                    className="mt-1 w-full rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-3 py-2"
                  />
                </div>
              </div>

              {/* Colour & Supplier */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="sm:col-span-2">
                  <label className="font-semibold">{isUrdu ? 'رنگ منتخب کریں' : 'Colour'}</label>
                  <div className="flex gap-2 mt-1">
                    <span
                      className="h-9 w-9 rounded-lg border border-slate-300 shrink-0"
                      style={{ backgroundColor: form.colorHex }}
                    />
                    <select
                      value={form.colorName}
                      onChange={(e) => {
                        const c = activeColors.find((x) => x.nameEn === e.target.value);
                        setForm((f) => ({
                          ...f,
                          colorName: e.target.value,
                          colorNameUr: c?.nameUr || '',
                          colorHex: c?.hexCode || f.colorHex,
                        }));
                      }}
                      className="flex-1 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-3 py-2"
                    >
                      {activeColors.map((c) => (
                        <option key={c.id} value={c.nameEn}>
                          {c.nameEn} — {c.nameUr}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
                <div>
                  <label className="font-semibold">{isUrdu ? 'سپلائر' : 'Supplier'}</label>
                  <input
                    value={form.supplierName}
                    onChange={(e) => setForm((f) => ({ ...f, supplierName: e.target.value }))}
                    className="mt-1 w-full rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-3 py-2"
                  />
                </div>
              </div>

              {/* Measurements */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 p-3">
                <div>
                  <label className="font-semibold">{isUrdu ? 'بنیادی اکائی' : 'Base Unit'}</label>
                  <select
                    value={form.baseUnit}
                    onChange={(e) => setForm((f) => ({ ...f, baseUnit: e.target.value as FabricMeasurementUnit }))}
                    className="mt-1 w-full rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-3 py-2"
                  >
                    {ALL_UNITS.map((u) => (
                      <option key={u} value={u}>
                        {FABRIC_UNIT_LABELS[u].en} ({FABRIC_UNIT_LABELS[u].ur})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="font-semibold">{isUrdu ? 'کل لمبائی *' : 'Original Length *'}</label>
                  <input
                    type="number"
                    step="0.001"
                    min="0.001"
                    required
                    value={form.originalLength}
                    onChange={(e) =>
                      setForm((f) => ({
                        ...f,
                        originalLength: e.target.value,
                        remainingLength: editingThaanId ? f.remainingLength : e.target.value,
                      }))
                    }
                    className="mt-1 w-full rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-3 py-2 tabular-nums"
                  />
                </div>
                <div>
                  <label className="font-semibold">{isUrdu ? 'بقیہ لمبائی' : 'Remaining Length'}</label>
                  <input
                    type="number"
                    step="0.001"
                    min="0"
                    required
                    value={form.remainingLength}
                    onChange={(e) => setForm((f) => ({ ...f, remainingLength: e.target.value }))}
                    className="mt-1 w-full rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-3 py-2 tabular-nums"
                  />
                </div>
              </div>

              {/* Selling Prices */}
              <div className="space-y-2">
                <div className="font-bold text-slate-700 dark:text-slate-200">
                  {isUrdu ? 'فروخت قیمتیں (PKR)' : 'Selling Prices (PKR)'}
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                  <div>
                    <label className="text-[10px] text-slate-500">{isUrdu ? 'پورا تھان' : 'Full Thaan'}</label>
                    <input type="number" min="0" value={form.sellingPriceFullThaan} onChange={(e) => setForm((f) => ({ ...f, sellingPriceFullThaan: e.target.value }))} className="mt-0.5 w-full rounded-lg border px-2.5 py-1.5 dark:bg-slate-800 dark:border-slate-600" />
                  </div>
                  <div>
                    <label className="text-[10px] text-slate-500">{isUrdu ? 'فی میٹر' : 'Per Meter'}</label>
                    <input type="number" min="0" value={form.pricePerMeter} onChange={(e) => setForm((f) => ({ ...f, pricePerMeter: e.target.value }))} className="mt-0.5 w-full rounded-lg border px-2.5 py-1.5 dark:bg-slate-800 dark:border-slate-600" />
                  </div>
                  <div>
                    <label className="text-[10px] text-slate-500">{isUrdu ? 'فی یارڈ' : 'Per Yard'}</label>
                    <input type="number" min="0" value={form.pricePerYard} onChange={(e) => setForm((f) => ({ ...f, pricePerYard: e.target.value }))} className="mt-0.5 w-full rounded-lg border px-2.5 py-1.5 dark:bg-slate-800 dark:border-slate-600" />
                  </div>
                  <div>
                    <label className="text-[10px] text-slate-500">{isUrdu ? 'فی گز' : 'Per Gaz'}</label>
                    <input type="number" min="0" value={form.pricePerGaz} onChange={(e) => setForm((f) => ({ ...f, pricePerGaz: e.target.value }))} className="mt-0.5 w-full rounded-lg border px-2.5 py-1.5 dark:bg-slate-800 dark:border-slate-600" />
                  </div>
                  <div>
                    <label className="text-[10px] text-slate-500">{isUrdu ? 'فی فٹ' : 'Per Foot'}</label>
                    <input type="number" min="0" value={form.pricePerFoot} onChange={(e) => setForm((f) => ({ ...f, pricePerFoot: e.target.value }))} className="mt-0.5 w-full rounded-lg border px-2.5 py-1.5 dark:bg-slate-800 dark:border-slate-600" />
                  </div>
                </div>
              </div>

              {/* Private Purchase Prices (Authorized ONLY) */}
              {canViewPurchasePrice && (
                <div className="rounded-xl border border-amber-200 dark:border-amber-800 bg-amber-50/70 dark:bg-amber-950/30 p-3 space-y-2">
                  <div className="flex items-center gap-1.5 font-bold text-amber-800 dark:text-amber-300 text-[11px]">
                    <Lock className="h-3.5 w-3.5" />
                    {isUrdu
                      ? 'نجی خرید لاگت (صرف مالک/مجاز عملہ — کسٹمر بل پر کبھی ظاہر نہیں ہوگی)'
                      : 'Private Purchase Cost (Authorized Only — NEVER printed on customer bills)'}
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="text-[10px]">{isUrdu ? 'پورا تھان خرید قیمت' : 'Full Thaan Purchase Price'}</label>
                      <input type="number" min="0" value={form.purchasePriceFullThaan} onChange={(e) => setForm((f) => ({ ...f, purchasePriceFullThaan: e.target.value }))} className="mt-0.5 w-full rounded-lg border border-amber-300 dark:border-amber-700 bg-white dark:bg-slate-800 px-2.5 py-1.5" />
                    </div>
                    <div>
                      <label className="text-[10px]">{isUrdu ? `فی ${form.baseUnit} لاگت` : `Cost per ${form.baseUnit}`}</label>
                      <input type="number" min="0" value={form.purchaseCostPerUnit} onChange={(e) => setForm((f) => ({ ...f, purchaseCostPerUnit: e.target.value }))} className="mt-0.5 w-full rounded-lg border border-amber-300 dark:border-amber-700 bg-white dark:bg-slate-800 px-2.5 py-1.5" />
                    </div>
                  </div>
                </div>
              )}

              {/* Image Upload */}
              <div>
                <label className="font-semibold flex items-center gap-1.5 mb-1.5">
                  <ImagePlus className="h-3.5 w-3.5" />
                  {isUrdu ? 'کپڑے کی تصاویر (اختیاری)' : 'Fabric Images (Optional)'}
                </label>
                <div className="flex flex-wrap items-center gap-2">
                  {form.imageUrls.map((url, idx) => (
                    <div key={idx} className="relative h-14 w-14 rounded-lg overflow-hidden border">
                      <img src={url} alt="" className="h-full w-full object-cover" />
                      <button
                        type="button"
                        onClick={() => setForm((f) => ({ ...f, imageUrls: f.imageUrls.filter((_, i) => i !== idx) }))}
                        className="absolute top-0 right-0 bg-black/70 text-white p-0.5"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </div>
                  ))}
                  <label className="h-14 w-14 rounded-lg border border-dashed border-slate-400 flex items-center justify-center cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800">
                    <Plus className="h-5 w-5 text-slate-500" />
                    <input type="file" accept="image/*" multiple className="hidden" onChange={handleImagePick} />
                  </label>
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-slate-200 dark:border-slate-700">
                <button
                  type="button"
                  onClick={() => setShowThaanModal(false)}
                  className="rounded-lg border border-slate-300 dark:border-slate-600 px-4 py-2 font-semibold"
                >
                  {isUrdu ? 'منسوخ' : 'Cancel'}
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="rounded-lg bg-emerald-600 hover:bg-emerald-700 px-5 py-2 font-bold text-white"
                >
                  {saving ? '...' : isUrdu ? 'تھان محفوظ کریں' : 'Save Thaan'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ---------------- RETURN / EXCHANGE / CORRECTION MODAL ---------------- */}
      {adjustThaan && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-3 backdrop-blur-xs">
          <form
            onSubmit={handleSubmitAdjustment}
            className="w-full max-w-md rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-2xl overflow-hidden text-xs"
          >
            <div className="flex items-center justify-between bg-[#0B1A33] px-4 py-3 text-white">
              <div className="font-bold flex items-center gap-1.5">
                <AlertTriangle className="h-4 w-4 text-[#D6AF37]" />
                {isUrdu ? 'واپسی / تبدیلی / درستگی' : 'Return / Exchange / Correction'}
              </div>
              <button type="button" onClick={() => setAdjustThaan(null)}>
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="p-4 space-y-3">
              <div className="rounded-lg bg-slate-50 dark:bg-slate-800 p-2.5">
                <div className="font-bold">{adjustThaan.fabricName} ({adjustThaan.thaanCode})</div>
                <div className="text-[11px] text-slate-500">
                  {adjustThaan.colorName} · Remaining: {adjustThaan.remainingLength} {adjustThaan.baseUnit}
                </div>
              </div>
              <div>
                <label className="font-semibold">{isUrdu ? 'کارروائی' : 'Action Type'}</label>
                <select
                  value={adjustForm.action}
                  onChange={(e) => {
                    const a = e.target.value as typeof adjustForm.action;
                    setAdjustForm((f) => ({
                      ...f,
                      action: a,
                      direction: a === 'DAMAGED_FABRIC' ? 'deduct' : a === 'FABRIC_RETURN' ? 'add' : f.direction,
                    }));
                  }}
                  className="mt-1 w-full rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-3 py-2"
                >
                  <option value="FABRIC_RETURN">Fabric Return (+ Add Back)</option>
                  <option value="COLOR_EXCHANGE">Colour Exchange</option>
                  <option value="MEASUREMENT_CORRECTION">Measurement Correction</option>
                  <option value="DAMAGED_FABRIC">Damaged Fabric (- Deduct)</option>
                  <option value="STOCK_ADJUSTMENT">Stock Adjustment</option>
                </select>
              </div>
              <div className="grid grid-cols-3 gap-2">
                <select
                  value={adjustForm.direction}
                  onChange={(e) => setAdjustForm((f) => ({ ...f, direction: e.target.value as 'add' | 'deduct' }))}
                  className="rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-2 py-2"
                >
                  <option value="add">+ Add</option>
                  <option value="deduct">- Deduct</option>
                </select>
                <input
                  type="number"
                  step="0.001"
                  min="0.001"
                  required
                  placeholder="Qty"
                  value={adjustForm.qty}
                  onChange={(e) => setAdjustForm((f) => ({ ...f, qty: e.target.value }))}
                  className="rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-2.5 py-2 tabular-nums"
                />
                <select
                  value={adjustForm.unit}
                  onChange={(e) => setAdjustForm((f) => ({ ...f, unit: e.target.value as FabricMeasurementUnit }))}
                  className="rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-2 py-2"
                >
                  {ALL_UNITS.map((u) => (
                    <option key={u} value={u}>{FABRIC_UNIT_LABELS[u].en}</option>
                  ))}
                </select>
              </div>
              <input
                value={adjustForm.invoiceNumber}
                onChange={(e) => setAdjustForm((f) => ({ ...f, invoiceNumber: e.target.value }))}
                placeholder={isUrdu ? 'بل نمبر (اختیاری)' : 'Invoice # (Optional)'}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-3 py-2"
              />
              <textarea
                required
                rows={2}
                value={adjustForm.reason}
                onChange={(e) => setAdjustForm((f) => ({ ...f, reason: e.target.value }))}
                placeholder={isUrdu ? 'وجہ لکھنا لازمی ہے...' : 'Mandatory reason for audit trail...'}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-3 py-2"
              />
              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => setAdjustThaan(null)} className="px-3 py-2 rounded-lg border">
                  Cancel
                </button>
                <button type="submit" disabled={saving} className="px-4 py-2 rounded-lg bg-[#1D4ED8] text-white font-bold">
                  {isUrdu ? 'محفوظ کریں' : 'Confirm & Log'}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      {/* ---------------- SPLIT UNSTITCHED SUIT MODAL ---------------- */}
      {splitSuitTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-3 backdrop-blur-xs">
          <form
            onSubmit={handleSplitSuit}
            className="w-full max-w-sm rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-2xl overflow-hidden text-xs"
          >
            <div className="flex items-center justify-between bg-[#0B1A33] px-4 py-3 text-white font-bold">
              <span>{isUrdu ? 'سوٹ الگ پیسز میں تقسیم کریں' : 'Split Complete Suit into Pieces'}</span>
              <button type="button" onClick={() => setSplitSuitTarget(null)}><X className="h-4 w-4" /></button>
            </div>
            <div className="p-4 space-y-3">
              <div className="text-slate-700 dark:text-slate-200">
                <span className="font-bold">{splitSuitTarget.name}</span> — {splitSuitTarget.quantity}{' '}
                {isUrdu ? 'مکمل سوٹ دستیاب' : 'complete suit(s) available'}.
              </div>
              <div>
                <label className="font-semibold">{isUrdu ? 'کتنے سوٹ تقسیم کرنے ہیں؟' : 'Suits to Split'}</label>
                <input
                  type="number"
                  min="1"
                  max={splitSuitTarget.quantity}
                  required
                  value={splitCount}
                  onChange={(e) => setSplitCount(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-3 py-2 tabular-nums"
                />
              </div>
              <input
                value={splitReason}
                onChange={(e) => setSplitReason(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-3 py-2"
              />
              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => setSplitSuitTarget(null)} className="px-3 py-2 rounded-lg border">
                  Cancel
                </button>
                <button type="submit" disabled={saving} className="px-4 py-2 rounded-lg bg-emerald-600 text-white font-bold">
                  {isUrdu ? 'تقسیم کریں' : 'Split Now'}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
