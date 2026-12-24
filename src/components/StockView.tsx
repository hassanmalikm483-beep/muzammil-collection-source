import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  Barcode,
  BookOpen,
  Camera,
  Download,
  Edit3,
  Eye,
  FileSpreadsheet,
  FolderTree,
  LayoutGrid,
  List,
  Palette,
  Plus,
  Search,
  Shirt,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { uploadShopImageFile } from '../lib/firebaseAuthShop';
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
import {
  COLOR_PATTERN_OPTIONS,
  COLOR_SHADE_TONES,
  findBuiltInColorMeta,
  formatProductColorSummary,
} from '../lib/colorMaster';
import {
  addCustomCatalogOptionInShop,
  deleteProductFromShop,
  fetchProductMovementsInShop,
  subscribeShopBrands,
  subscribeShopCatalogCategories,
  subscribeShopCatalogColors,
  subscribeShopCatalogPreferences,
  subscribeShopCatalogProducts,
  subscribeShopProducts,
  upsertBrandInShop,
  upsertProductInShop,
} from '../lib/firebaseStoreOps';
import { downloadTablePDF, exportToExcel } from '../lib/exportUtils';
import { formatDateWithDay, getKarachiTodayISO } from '../lib/dateUtils';
import { formatPKR, t } from '../i18n';
import { SearchableSelect, type SearchableOption } from './SearchableSelect';
import { AddCatalogProductModal } from './AddCatalogProductModal';
import { CategoryManagementModal } from './CategoryManagementModal';
import { ColorManagementModal } from './ColorManagementModal';
import { UniversalColorPicker } from './UniversalColorPicker';
import { AISmartStockAddModal } from './AISmartStockAddModal';
import { ProductMediaManagerModal } from './ProductMediaManagerModal';
import {
  UniversalProductFieldsSection,
  type UniversalFieldsDraft,
} from './UniversalProductFieldsSection';
import { evaluateExpiryStatus } from '../lib/universalInventory';
import { FabricThaanManagerPanel } from './FabricThaanManagerPanel';
import { Scissors } from 'lucide-react';
import type {
  Brand,
  CatalogCategoryNode,
  CatalogColorItem,
  CatalogProductTemplate,
  Language,
  Product,
  ProductSeason,
  ShopCatalogPreferences,
  StockMovement,
  User,
} from '../types';

interface StockViewProps {
  lang: Language;
  user: User;
  initialBrandFilter?: string;
  onNotify: (msg: string, type?: 'success' | 'error') => void;
}

const emptyForm = {
  serial_number: '',
  name: '',
  urdu_name: '',
  catalog_id: '',
  category: '',
  subcategory: '',
  sub_subcategory: '',
  material: '',
  brand_name: '',
  quality: '',
  product_code: '',
  barcode: '',
  color: '',
  color_shade: '',
  secondary_colors: [] as string[],
  color_pattern: '',
  color_code: '',
  size: '',
  design: '',
  season: 'All Season' as ProductSeason,
  gender_audience: 'Unisex' as NonNullable<Product['gender_audience']>,
  unit: 'Piece',
  description: '',
  quantity: 0,
  min_stock_level: 5,
  per_meter_price: 0,
  total_meters: 0,
  remaining_meters: 0,
  purchase_date: '',
  purchase_price: 0,
  regular_selling_price: 0,
  wholesale_price: 0,
  discount_type: 'none' as 'none' | 'percentage' | 'fixed',
  discount_amount: 0,
  supplier_name: '',
  image_url: '',
  adjustment_note: '',
};

export function StockView({ lang, user, initialBrandFilter = '', onNotify }: StockViewProps) {
  const canViewCost = user.role === 'owner' || user.role === 'super_admin' || user.permissions.canViewPurchasePrice;
  const canManage = user.role === 'owner' || user.role === 'super_admin' || user.permissions.canManageStock;
  const canDelete = user.role === 'owner' || user.role === 'super_admin' || user.permissions.canDeleteProduct;

  const [products, setProducts] = useState<Product[]>([]);
  const [brands, setBrands] = useState<Brand[]>([]);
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
  const [loading, setLoading] = useState(true);
  const [compModalOpen, setCompModalOpen] = useState(false);
  const [compProgress, setCompProgress] = useState<CompressionProgressEvent | null>(null);
  const [compResult, setCompResult] = useState<CompressedMediaResult | null>(null);
  const [compErrorUr, setCompErrorUr] = useState('');
  const [compUploading, setCompUploading] = useState(false);
  const [compUploadPct, setCompUploadPct] = useState<number | null>(null);
  const [viewMode, setViewMode] = useState<'cards' | 'table'>('cards');
  const [stockSubTab, setStockSubTab] = useState<'all' | 'fabric_thaan'>('all');
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [subcategoryFilter, setSubcategoryFilter] = useState('');
  const [brandFilter, setBrandFilter] = useState(initialBrandFilter);
  const [qualityFilter, setQualityFilter] = useState('');
  const [sizeFilter, setSizeFilter] = useState('');
  const [colorFilter, setColorFilter] = useState('');
  const [shadeFilter, setShadeFilter] = useState('');
  const [patternFilter, setPatternFilter] = useState('');
  const [seasonFilter, setSeasonFilter] = useState('');
  const [genderFilter, setGenderFilter] = useState('');
  const [lowStockOnly, setLowStockOnly] = useState(false);
  const [visibleLimit, setVisibleLimit] = useState(40);

  const [modalOpen, setModalOpen] = useState(false);
  const [aiSmartStockOpen, setAiSmartStockOpen] = useState(false);
  const [mediaManagerProduct, setMediaManagerProduct] = useState<Product | null>(null);
  const [catalogModalOpen, setCatalogModalOpen] = useState(false);
  const [catModalOpen, setCatModalOpen] = useState(false);
  const [colorModalOpen, setColorModalOpen] = useState(false);
  const [catalogPickerQuery, setCatalogPickerQuery] = useState('');
  const [catalogPickerOpen, setCatalogPickerOpen] = useState(false);
  const [editing, setEditing] = useState<Product | null>(null);
  const [form, setForm] = useState(emptyForm);
  const [universalFields, setUniversalFields] = useState<UniversalFieldsDraft>({});
  const [uploadingImage, setUploadingImage] = useState(false);
  const [saving, setSaving] = useState(false);

  const [detailData, setDetailData] = useState<{ product: Product; movements: StockMovement[] } | null>(null);
  const [confirmDeleteProduct, setConfirmDeleteProduct] = useState<Product | null>(null);
  const [deleting, setDeleting] = useState(false);

  const builtInCatalog = useMemo(() => getBuiltInClothingCatalog(), []);

  useEffect(() => {
    setBrandFilter(initialBrandFilter);
  }, [initialBrandFilter]);

  useEffect(() => {
    setLoading(true);
    const unsubProds = subscribeShopProducts(user.shopId, canViewCost, (rows) => {
      setProducts(rows);
      setLoading(false);
    });
    const unsubBrands = subscribeShopBrands(user.shopId, setBrands);
    const unsubCustomCat = subscribeShopCatalogProducts(user.shopId, setCustomCatalog);
    const unsubCatNodes = subscribeShopCatalogCategories(user.shopId, setCatalogNodes);
    const unsubCatColors = subscribeShopCatalogColors(user.shopId, setCatalogColors);
    const unsubPrefs = subscribeShopCatalogPreferences(user.shopId, setCatalogPrefs);
    return () => {
      unsubProds();
      unsubBrands();
      unsubCustomCat();
      unsubCatNodes();
      unsubCatColors();
      unsubPrefs();
    };
  }, [user.shopId, canViewCost]);

  const categories = useMemo(
    () => Array.from(new Set(products.map((p) => p.category).filter(Boolean))).sort(),
    [products]
  );
  const subcategoriesInStock = useMemo(
    () => Array.from(new Set(products.map((p) => p.subcategory || '').filter(Boolean))).sort(),
    [products]
  );
  const qualitiesInStock = useMemo(
    () => Array.from(new Set(products.map((p) => p.quality).filter(Boolean))).sort(),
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
      if (categoryFilter && p.category !== categoryFilter) return false;
      if (subcategoryFilter && (p.subcategory || '') !== subcategoryFilter) return false;
      if (brandFilter && (p.brand_name || '').toLowerCase() !== brandFilter.toLowerCase()) return false;
      if (qualityFilter && (p.quality || '').toLowerCase() !== qualityFilter.toLowerCase()) return false;
      if (sizeFilter && (p.size || '').toLowerCase() !== sizeFilter.toLowerCase()) return false;
      if (colorFilter) {
        const cf = colorFilter.toLowerCase();
        const matchPrimary = (p.color || '').toLowerCase() === cf;
        const matchSec = (p.secondary_colors || []).some((sc) => sc.toLowerCase() === cf);
        if (!matchPrimary && !matchSec) return false;
      }
      if (shadeFilter && (p.color_shade || '').toLowerCase() !== shadeFilter.toLowerCase()) return false;
      if (patternFilter && (p.color_pattern || '').toLowerCase() !== patternFilter.toLowerCase()) return false;
      if (seasonFilter && (p.season || 'All Season').toLowerCase() !== seasonFilter.toLowerCase()) return false;
      if (genderFilter && (p.gender_audience || 'Unisex').toLowerCase() !== genderFilter.toLowerCase()) return false;
      if (lowStockOnly && p.quantity > p.min_stock_level) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        (p.urdu_name || '').toLowerCase().includes(q) ||
        p.product_code.toLowerCase().includes(q) ||
        p.barcode.toLowerCase().includes(q) ||
        p.serial_number.toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q) ||
        (p.subcategory || '').toLowerCase().includes(q) ||
        (p.sub_subcategory || '').toLowerCase().includes(q) ||
        (p.material || '').toLowerCase().includes(q) ||
        (p.brand_name || '').toLowerCase().includes(q) ||
        (p.quality || '').toLowerCase().includes(q) ||
        (p.color || '').toLowerCase().includes(q) ||
        (p.color_shade || '').toLowerCase().includes(q) ||
        (p.secondary_colors || []).some((sc) => sc.toLowerCase().includes(q)) ||
        (p.color_pattern || '').toLowerCase().includes(q) ||
        (p.color_code || '').toLowerCase().includes(q) ||
        (p.size || '').toLowerCase().includes(q) ||
        (p.design || '').toLowerCase().includes(q) ||
        (p.season || '').toLowerCase().includes(q) ||
        (p.supplier_name || '').toLowerCase().includes(q)
      );
    });
  }, [
    products,
    search,
    categoryFilter,
    subcategoryFilter,
    brandFilter,
    qualityFilter,
    sizeFilter,
    colorFilter,
    shadeFilter,
    patternFilter,
    seasonFilter,
    genderFilter,
    lowStockOnly,
  ]);

  const paginatedProducts = useMemo(
    () => filteredProducts.slice(0, visibleLimit),
    [filteredProducts, visibleLimit]
  );

  const totalFilteredUnits = useMemo(
    () => filteredProducts.reduce((sum, p) => sum + Number(p.quantity || 0), 0),
    [filteredProducts]
  );

  const totalFilteredStockValue = useMemo(
    () => (canViewCost ? filteredProducts.reduce((sum, p) => sum + Number(p.total_purchase_value || 0), 0) : 0),
    [filteredProducts, canViewCost]
  );

  // Modal Searchable Options (merging active custom hierarchy nodes + built-in categories)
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
    const catLower = form.category.trim().toLowerCase();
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
  }, [catalogNodes, form.category]);

  const brandOptions: SearchableOption[] = useMemo(() => {
    const shopSet = new Set(brands.map((b) => b.name.trim().toLowerCase()));
    const list: SearchableOption[] = brands.map((b) => ({ value: b.name, label: b.name, badge: 'Shop Brand' }));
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

  const sizeOptions: SearchableOption[] = useMemo(() => {
    const rec = form.category
      ? getRecommendedSizesForCategory(form.category, catalogPrefs.customSizes)
      : [...catalogPrefs.customSizes, ...ALL_DEFAULT_SIZES];
    return Array.from(new Set([...rec, ...ALL_DEFAULT_SIZES, ...catalogPrefs.customSizes])).map((s) => ({
      value: s,
      label: s,
    }));
  }, [form.category, catalogPrefs.customSizes]);

  const designOptions: SearchableOption[] = useMemo(
    () =>
      Array.from(new Set([...catalogPrefs.customDesigns, ...DEFAULT_DESIGNS])).map((d) => ({
        value: d,
        label: d,
      })),
    [catalogPrefs.customDesigns]
  );

  const catalogMatches = useMemo(() => {
    if (!catalogPickerOpen) return [];
    const custom = searchCatalogTemplates(customCatalog, catalogPickerQuery, { limit: 15 });
    const built = searchCatalogTemplates(builtInCatalog, catalogPickerQuery, { limit: 30 });
    return [...custom, ...built];
  }, [catalogPickerOpen, customCatalog, builtInCatalog, catalogPickerQuery]);

  const applyCatalogTemplateToForm = (tpl: CatalogProductTemplate) => {
    setForm((prev) => ({
      ...prev,
      name: tpl.name,
      urdu_name: tpl.urdu_name || '',
      catalog_id: tpl.id,
      category: tpl.category,
      subcategory: tpl.subcategory || prev.subcategory || '',
      sub_subcategory: tpl.sub_subcategory || prev.sub_subcategory || '',
      material: tpl.material || prev.material || '',
      // Never auto-assign brand unless explicitly stored on a custom template
      brand_name: tpl.isCustom && tpl.default_brand ? tpl.default_brand : '',
      quality: tpl.default_quality || prev.quality || '',
      color: tpl.default_color || prev.color || '',
      color_shade: tpl.default_color_shade || prev.color_shade || '',
      color_pattern: tpl.default_color_pattern || prev.color_pattern || '',
      size: tpl.default_size || prev.size || '',
      design: tpl.default_design || prev.design || '',
      season: tpl.default_season || getDefaultSeasonForCategory(tpl.category),
      unit: tpl.default_unit || getDefaultUnitForCategory(tpl.category),
      barcode: tpl.barcode || prev.barcode,
      purchase_price: canViewCost ? tpl.default_purchase_price || prev.purchase_price : prev.purchase_price,
      regular_selling_price: tpl.default_selling_price || prev.regular_selling_price,
      wholesale_price: tpl.default_wholesale_price || prev.wholesale_price,
    }));
    setCatalogPickerOpen(false);
    setCatalogPickerQuery('');
  };

  const openAdd = () => {
    setEditing(null);
    setForm({ ...emptyForm, purchase_date: getKarachiTodayISO() });
    setUniversalFields({});
    setCatalogPickerOpen(false);
    setCatalogPickerQuery('');
    setModalOpen(true);
  };

  const openEdit = (p: Product) => {
    setEditing(p);
    setCatalogPickerOpen(false);
    setCatalogPickerQuery('');
    setUniversalFields({
      business_type: p.business_type,
      sku: p.sku,
      model: p.model,
      weight: p.weight,
      volume: p.volume,
      packing_type: p.packing_type,
      packet_size: p.packet_size,
      bottle_size: p.bottle_size,
      box_quantity: p.box_quantity,
      carton_quantity: p.carton_quantity,
      pieces_per_pack: p.pieces_per_pack,
      purchase_unit: p.purchase_unit,
      selling_unit: p.selling_unit,
      batch_number: p.batch_number,
      mfg_date: p.mfg_date,
      expiry_date: p.expiry_date,
      storage_notes: p.storage_notes,
      sole_type: p.sole_type,
      manufacturer: p.manufacturer,
      origin_country: p.origin_country,
      warranty: p.warranty,
      imei: p.imei,
      specifications: p.specifications,
      compatibility: p.compatibility,
      capacity: p.capacity,
      fragrance: p.fragrance,
      author: p.author,
      publisher: p.publisher,
      edition: p.edition,
      subject: p.subject,
      isbn: p.isbn,
      paper_type: p.paper_type,
      age_suitability: p.age_suitability,
      dimensions: p.dimensions,
      assembly_info: p.assembly_info,
      sport_type: p.sport_type,
      custom_fields: p.custom_fields,
    });
    setForm({
      serial_number: p.serial_number,
      name: p.name,
      urdu_name: p.urdu_name || '',
      catalog_id: p.catalog_id || '',
      category: p.category,
      subcategory: p.subcategory || '',
      sub_subcategory: p.sub_subcategory || '',
      material: p.material || '',
      brand_name: p.brand_name || '',
      quality: p.quality,
      product_code: p.product_code,
      barcode: p.barcode,
      color: p.color,
      color_shade: p.color_shade || '',
      secondary_colors: Array.isArray(p.secondary_colors) ? p.secondary_colors : [],
      color_pattern: p.color_pattern || '',
      color_code: p.color_code || '',
      size: p.size,
      design: p.design || '',
      season: (p.season as ProductSeason) || 'All Season',
      gender_audience: p.gender_audience || 'Unisex',
      unit: p.unit || 'Piece',
      description: p.description || '',
      quantity: p.quantity,
      min_stock_level: p.min_stock_level,
      per_meter_price: p.per_meter_price || 0,
      total_meters: p.total_meters || 0,
      remaining_meters: p.remaining_meters ?? p.total_meters ?? 0,
      purchase_date: p.purchase_date || '',
      purchase_price: canViewCost ? p.purchase_price : 0,
      regular_selling_price: p.regular_selling_price,
      wholesale_price: p.wholesale_price || 0,
      discount_type: p.discount_type,
      discount_amount: p.discount_amount,
      supplier_name: p.supplier_name || '',
      image_url: p.image_url || '',
      adjustment_note: '',
    });
    setModalOpen(true);
  };

  const openDetails = async (p: Product) => {
    try {
      const movements = await fetchProductMovementsInShop(user.shopId, p.id);
      setDetailData({ product: p, movements });
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to load details', 'error');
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

  const handleImageUpload = async (file: File | undefined) => {
    if (!file) return;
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
      messageUr: 'تصویر کا سائز اور کوالٹی جانچی جا رہی ہے...',
    });
    try {
      const res = await compressImageAdaptive(file, setCompProgress);
      setCompResult(res);
    } catch (err) {
      setCompErrorUr(
        err instanceof MediaCompressionError
          ? err.message
          : 'تصویر کمپریس کرنے میں ناکامی ہوئی۔ آپ کی اصل فائل محفوظ ہے۔'
      );
      setCompProgress({ stage: 'error', percent: 0, messageUr: 'کمپریشن ناکام ہو گئی۔' });
    }
  };

  const handleConfirmStockPhotoUpload = async (result: CompressedMediaResult) => {
    if (result.kind !== 'image') return;
    setCompUploading(true);
    setUploadingImage(true);
    setCompUploadPct(5);
    setCompErrorUr('');
    try {
      const safeBase = result.originalFile.name.replace(/\.[^.]+$/, '').replace(/[^a-zA-Z0-9._-]/g, '_') || 'product';
      const uploaded = await uploadMediaWithProgress({
        fileOrBlob: result.compressedBlob,
        contentType: result.mimeType,
        storagePath: `shops/${user.shopId}/products/${Date.now()}_${safeBase}.${result.extension}`,
        fallbackCompressedDataUrl: result.dataUrl || undefined,
        onProgress: (p) => setCompUploadPct(p.percent),
      });
      setForm((prev) => ({ ...prev, image_url: uploaded.url }));
      onNotify(`تصویر کامیابی سے کمپریس اور اپ لوڈ ہو گئی ہے (${result.savingsPct}% بچت)۔`);
      closeCompModal();
    } catch (err) {
      setCompErrorUr(
        err instanceof Error
          ? err.message
          : 'تصویر اپ لوڈ ناکام ہو گئی۔ آپ کی اصل فائل محفوظ ہے، دوبارہ کوشش کریں۔'
      );
      setCompUploading(false);
    } finally {
      setUploadingImage(false);
    }
  };

  const previewFinalPrice = (() => {
    const reg = Math.max(0, Number(form.regular_selling_price) || 0);
    const amt = Math.max(0, Number(form.discount_amount) || 0);
    if (form.discount_type === 'percentage') return Math.max(0, reg - (reg * Math.min(100, amt)) / 100);
    if (form.discount_type === 'fixed') return Math.max(0, reg - Math.min(reg, amt));
    return reg;
  })();

  const duplicateBarcodeConflict = useMemo(() => {
    const code = form.barcode.trim().toLowerCase();
    if (!code) return null;
    return products.find((p) => p.id !== editing?.id && (p.barcode || '').trim().toLowerCase() === code) || null;
  }, [form.barcode, products, editing?.id]);

  const duplicateVariantMatch = useMemo(() => {
    if (editing || !form.name.trim() || !form.category.trim()) return null;
    return (
      products.find(
        (p) =>
          p.name.trim().toLowerCase() === form.name.trim().toLowerCase() &&
          p.category.trim().toLowerCase() === form.category.trim().toLowerCase() &&
          (p.brand_name || '').trim().toLowerCase() === form.brand_name.trim().toLowerCase() &&
          (p.quality || '').trim().toLowerCase() === form.quality.trim().toLowerCase() &&
          (p.size || '').trim().toLowerCase() === form.size.trim().toLowerCase() &&
          (p.color || '').trim().toLowerCase() === form.color.trim().toLowerCase() &&
          (p.design || '').trim().toLowerCase() === form.design.trim().toLowerCase()
      ) || null
    );
  }, [editing, form.name, form.category, form.brand_name, form.quality, form.size, form.color, form.design, products]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (duplicateBarcodeConflict) {
      onNotify(
        `Duplicate Barcode: "${form.barcode.trim()}" is already assigned to "${duplicateBarcodeConflict.name}".`,
        'error'
      );
      return;
    }
    setSaving(true);
    try {
      if (form.brand_name.trim()) {
        const hasBrand = brands.some((b) => b.name.trim().toLowerCase() === form.brand_name.trim().toLowerCase());
        if (!hasBrand) {
          await upsertBrandInShop(user.shopId, user, form.brand_name.trim(), '').catch(() => {});
        }
      }

      await upsertProductInShop(
        user.shopId,
        user,
        {
          serial_number: form.serial_number,
          name: form.name,
          urdu_name: form.urdu_name,
          catalog_id: form.catalog_id,
          category: form.category,
          subcategory: form.subcategory,
          sub_subcategory: form.sub_subcategory,
          material: form.material,
          brand_name: form.brand_name,
          quality: form.quality,
          product_code: form.product_code,
          barcode: form.barcode,
          color: form.color,
          color_shade: form.color_shade,
          secondary_colors: form.secondary_colors,
          color_pattern: form.color_pattern,
          color_code: form.color_code,
          size: form.size,
          design: form.design,
          season: form.season,
          gender_audience: form.gender_audience,
          unit: form.unit,
          description: form.description,
          quantity: form.quantity,
          min_stock_level: form.min_stock_level,
          per_meter_price: form.per_meter_price,
          total_meters: form.total_meters,
          remaining_meters: form.remaining_meters,
          purchase_date: form.purchase_date || undefined,
          purchase_price: canViewCost ? form.purchase_price : undefined,
          regular_selling_price: form.regular_selling_price,
          wholesale_price: form.wholesale_price,
          discount_type: form.discount_type,
          discount_amount: form.discount_amount,
          supplier_name: form.supplier_name,
          shop_name: user.shopName || 'MUZAMMIL COLLECTION',
          image_url: form.image_url,
          adjustment_note: form.adjustment_note,
          universal_fields: universalFields,
        },
        editing
      );
      onNotify(
        editing
          ? lang === 'ur'
            ? 'پروڈکٹ کامیابی سے اپ ڈیٹ ہو گئی'
            : 'Product updated in real-time catalog'
          : lang === 'ur'
            ? 'پروڈکٹ کامیابی سے شامل ہو گئی'
            : 'Product added to real-time inventory'
      );
      setModalOpen(false);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to save product', 'error');
    } finally {
      setSaving(false);
    }
  };

  const executeDelete = async () => {
    if (!canDelete || !confirmDeleteProduct) return;
    setDeleting(true);
    try {
      await deleteProductFromShop(user.shopId, confirmDeleteProduct.id, user);
      onNotify(lang === 'ur' ? 'پروڈکٹ حذف کر دی گئی' : 'Product removed from catalog');
      setConfirmDeleteProduct(null);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Cannot delete product', 'error');
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Page Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-2xl font-bold text-[#10182D] tracking-tight">{t(lang, 'navStock')}</h2>
          <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-500 tabular-nums">
            <span>{filteredProducts.length} {t(lang, 'totalProducts')}</span>
            <span aria-hidden="true">·</span>
            <span>{totalFilteredUnits} pcs available</span>
            {canViewCost && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-medium text-[#10182D]">
                  Stock Value: {formatPKR(totalFilteredStockValue)}
                </span>
              </>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              const headers = canViewCost
                ? ['Code', 'Brand', 'Name', 'Category', 'Subcategory', 'Material', 'Quality', 'Color/Size', 'Design', 'Season', 'Unit', 'Qty', 'Meters', 'Per Meter', 'Purchase', 'Selling', 'Wholesale', 'Stock Value', 'Supplier']
                : ['Code', 'Brand', 'Name', 'Category', 'Subcategory', 'Material', 'Quality', 'Color/Size', 'Design', 'Season', 'Unit', 'Qty', 'Meters', 'Per Meter', 'Selling', 'Wholesale'];
              const rows = filteredProducts.map((p) => {
                const fullColor = formatProductColorSummary(p.color, p.secondary_colors, p.color_shade, p.color_pattern);
                return canViewCost
                  ? [
                      p.product_code,
                      p.brand_name || '-',
                      p.name,
                      p.category,
                      p.subcategory || '-',
                      p.material || '-',
                      p.quality || '-',
                      `${fullColor || '-'} / ${p.size || '-'}`,
                      p.design || '-',
                      p.season || 'All Season',
                      p.unit || 'Piece',
                      p.quantity,
                      p.total_meters ? `${p.remaining_meters ?? p.total_meters}/${p.total_meters}m` : '-',
                      p.per_meter_price || 0,
                      p.purchase_price,
                      p.final_selling_price,
                      p.wholesale_price || 0,
                      p.total_purchase_value,
                      p.supplier_name || '-',
                    ]
                  : [
                      p.product_code,
                      p.brand_name || '-',
                      p.name,
                      p.category,
                      p.subcategory || '-',
                      p.material || '-',
                      p.quality || '-',
                      `${fullColor || '-'} / ${p.size || '-'}`,
                      p.design || '-',
                      p.season || 'All Season',
                      p.unit || 'Piece',
                      p.quantity,
                      p.total_meters ? `${p.remaining_meters ?? p.total_meters}/${p.total_meters}m` : '-',
                      p.per_meter_price || 0,
                      p.final_selling_price,
                      p.wholesale_price || 0,
                    ];
              });
              downloadTablePDF('Inventory Stock Report', `Total Items: ${filteredProducts.length}`, headers, rows, 'muzammil-stock-report');
            }}
            className="h-10 px-3 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50 flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5" />
            <span>{t(lang, 'downloadPdf')}</span>
          </button>

          <button
            type="button"
            onClick={() =>
              exportToExcel(
                [
                  {
                    name: 'Stock',
                    data: filteredProducts.map((p) => {
                      const base: Record<string, unknown> = {
                        Serial: p.serial_number,
                        Code: p.product_code,
                        Barcode: p.barcode,
                        Brand: p.brand_name || '',
                        Name: p.name,
                        UrduName: p.urdu_name || '',
                        Category: p.category,
                        Subcategory: p.subcategory || '',
                        SubSubcategory: p.sub_subcategory || '',
                        Material: p.material || '',
                        Quality: p.quality,
                        Color: p.color,
                        ColorShade: p.color_shade || '',
                        SecondaryColors: (p.secondary_colors || []).join(', '),
                        ColorPattern: p.color_pattern || '',
                        ColorCode: p.color_code || '',
                        Size: p.size,
                        Design: p.design || '',
                        Season: p.season || 'All Season',
                        Unit: p.unit || 'Piece',
                        Quantity: p.quantity,
                        MinStock: p.min_stock_level,
                        TotalMeters: p.total_meters || 0,
                        RemainingMeters: p.remaining_meters || 0,
                        PerMeterPrice: p.per_meter_price || 0,
                        RegularPrice: p.regular_selling_price,
                        FinalSellingPrice: p.final_selling_price,
                        WholesalePrice: p.wholesale_price || 0,
                        ShopName: p.shop_name || user.shopName || '',
                        UpdatedAt: p.updated_at,
                      };
                      if (canViewCost) {
                        base.PurchasePrice = p.purchase_price;
                        base.TotalPurchaseValue = p.total_purchase_value;
                        base.Supplier = p.supplier_name || '';
                      }
                      return base;
                    }),
                  },
                ],
                'muzammil-stock'
              )
            }
            className="h-10 px-3 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50 flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            <span>{t(lang, 'exportExcel')}</span>
          </button>

          {canManage && (
            <>
              <button
                type="button"
                onClick={() => setColorModalOpen(true)}
                className="h-10 px-3 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-[#10182D] text-xs font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
              >
                <Palette className="w-3.5 h-3.5 text-[#A8821A]" />
                <span>{lang === 'ur' ? 'رنگ مینجمنٹ' : 'Manage Colors'}</span>
              </button>
              <button
                type="button"
                onClick={() => setCatModalOpen(true)}
                className="h-10 px-3 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-[#10182D] text-xs font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
              >
                <FolderTree className="w-3.5 h-3.5 text-[#A8821A]" />
                <span>{lang === 'ur' ? 'کیٹیگری مینجمنٹ' : 'Manage Categories'}</span>
              </button>
              <button
                type="button"
                onClick={() => setCatalogModalOpen(true)}
                className="h-10 px-3 rounded-lg border border-[#D6AF37] bg-[#FAF3DC] hover:bg-[#F5E8BA] text-[#10182D] text-xs font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
              >
                <BookOpen className="w-3.5 h-3.5 text-[#A8821A]" />
                <span>{t(lang, 'addNewProductCatalog')}</span>
              </button>
              <button
                type="button"
                onClick={() => setAiSmartStockOpen(true)}
                className="h-10 px-3.5 rounded-lg bg-gradient-to-r from-[#D6AF37] to-[#B78B20] hover:opacity-95 text-[#080A0F] text-xs font-extrabold flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 shadow-xs"
              >
                <Sparkles className="w-4 h-4" />
                <span>AI SMART STOCK ADD</span>
              </button>
              <button
                type="button"
                onClick={openAdd}
                className="h-10 px-4 rounded-lg bg-[#10182D] hover:bg-[#182342] text-[#D6AF37] text-xs font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 transition-colors"
              >
                <Plus className="w-4 h-4" />
                <span>{t(lang, 'addProduct')}</span>
              </button>
            </>
          )}
        </div>
      </div>

      {/* Unified Inventory Mode Switcher (Zero Duplicate Inventory System) */}
      <div className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-1.5 w-fit">
        <button
          type="button"
          onClick={() => setStockSubTab('all')}
          className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-bold transition ${
            stockSubTab === 'all'
              ? 'bg-[#0B1A33] text-white shadow-sm'
              : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
          }`}
        >
          <Shirt className="h-3.5 w-3.5" />
          {lang === 'ur' ? 'تمام اسٹاک اور پروڈکٹس' : 'All Stock & Products'}
        </button>
        <button
          type="button"
          onClick={() => setStockSubTab('fabric_thaan')}
          className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-bold transition ${
            stockSubTab === 'fabric_thaan'
              ? 'bg-[#1D4ED8] text-white shadow-sm'
              : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
          }`}
        >
          <Scissors className="h-3.5 w-3.5" />
          {lang === 'ur' ? 'کپڑا تھان، کٹنگ اور بغیر سلے سوٹ' : 'Fabric Thaan, Cutting & Suits'}
        </button>
      </div>

      {stockSubTab === 'fabric_thaan' ? (
        <FabricThaanManagerPanel
          shopId={user.shopId}
          user={user}
          products={products}
          isUrdu={lang === 'ur'}
          onNotify={(msg, tone) => onNotify(msg, tone === 'error' ? 'error' : 'success')}
        />
      ) : (
        <>
      {/* Search, Multi-Attribute Filters & View Mode Switcher */}
      <div className="bg-white border border-slate-200 rounded-xl p-3.5 shadow-xs space-y-2.5">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="relative flex-1 min-w-[220px]">
            <Search className="w-4 h-4 text-slate-400 absolute top-3 start-3" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={
                lang === 'ur'
                  ? 'نام، اردو نام، بارکوڈ، کوالٹی، سائز یا رنگ سے تلاش کریں...'
                  : 'Search name, اردو, barcode, quality, size, color, design...'
              }
              className="w-full h-10 ps-9 pe-3 rounded-lg border border-slate-200 text-sm focus:outline-none focus:border-[#10182D]"
            />
          </div>

          <button
            type="button"
            onClick={() => setLowStockOnly((v) => !v)}
            className={`h-10 px-3 rounded-lg border text-xs font-medium cursor-pointer flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors ${
              lowStockOnly
                ? 'bg-rose-50 border-rose-200 text-rose-700'
                : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
            }`}
          >
            <AlertTriangle className="w-3.5 h-3.5" />
            <span>{t(lang, 'lowStockAlerts')}</span>
          </button>

          {/* Cards / Table segmented toggle */}
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg shrink-0">
            <button
              type="button"
              onClick={() => setViewMode('cards')}
              className={`h-8 px-2.5 rounded-md text-xs font-medium flex items-center gap-1.5 cursor-pointer transition-colors ${
                viewMode === 'cards' ? 'bg-white text-[#10182D] shadow-xs' : 'text-slate-600 hover:text-[#10182D]'
              }`}
            >
              <LayoutGrid className="w-3.5 h-3.5" />
              <span>Cards</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode('table')}
              className={`h-8 px-2.5 rounded-md text-xs font-medium flex items-center gap-1.5 cursor-pointer transition-colors ${
                viewMode === 'table' ? 'bg-white text-[#10182D] shadow-xs' : 'text-slate-600 hover:text-[#10182D]'
              }`}
            >
              <List className="w-3.5 h-3.5" />
              <span>Table</span>
            </button>
          </div>
        </div>

        {/* Category, Brand, Quality, Size, Color, Season Filters */}
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            className="h-9 px-2.5 rounded-lg border border-slate-200 text-xs font-medium text-slate-700 bg-white"
          >
            <option value="">{t(lang, 'all')} {t(lang, 'category')}</option>
            {categories.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>

          {subcategoriesInStock.length > 0 && (
            <select
              value={subcategoryFilter}
              onChange={(e) => setSubcategoryFilter(e.target.value)}
              className="h-9 px-2.5 rounded-lg border border-slate-200 text-xs font-medium text-slate-700 bg-white"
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
            value={brandFilter}
            onChange={(e) => setBrandFilter(e.target.value)}
            className="h-9 px-2.5 rounded-lg border border-slate-200 text-xs font-medium text-slate-700 bg-white"
          >
            <option value="">{t(lang, 'all')} {t(lang, 'brand')}</option>
            {brands.map((b) => (
              <option key={b.id} value={b.name}>
                {b.name}
              </option>
            ))}
          </select>

          <select
            value={qualityFilter}
            onChange={(e) => setQualityFilter(e.target.value)}
            className="h-9 px-2.5 rounded-lg border border-slate-200 text-xs font-medium text-slate-700 bg-white"
          >
            <option value="">{t(lang, 'all')} {t(lang, 'quality')}</option>
            {qualitiesInStock.map((qVal) => (
              <option key={qVal} value={qVal}>
                {qVal}
              </option>
            ))}
          </select>

          <select
            value={sizeFilter}
            onChange={(e) => setSizeFilter(e.target.value)}
            className="h-9 px-2.5 rounded-lg border border-slate-200 text-xs font-medium text-slate-700 bg-white"
          >
            <option value="">{t(lang, 'all')} {t(lang, 'size')}</option>
            {sizesInStock.map((sVal) => (
              <option key={sVal} value={sVal}>
                {sVal}
              </option>
            ))}
          </select>

          <select
            value={colorFilter}
            onChange={(e) => setColorFilter(e.target.value)}
            className="h-9 px-2.5 rounded-lg border border-slate-200 text-xs font-medium text-slate-700 bg-white"
          >
            <option value="">{t(lang, 'all')} {t(lang, 'color')}</option>
            {colorsInStock.map((cVal) => (
              <option key={cVal} value={cVal}>
                {cVal}
              </option>
            ))}
          </select>

          <select
            value={shadeFilter}
            onChange={(e) => setShadeFilter(e.target.value)}
            className="h-9 px-2.5 rounded-lg border border-slate-200 text-xs font-medium text-slate-700 bg-white"
          >
            <option value="">All Shades</option>
            {COLOR_SHADE_TONES.map((st) => (
              <option key={st} value={st}>
                {st}
              </option>
            ))}
          </select>

          <select
            value={patternFilter}
            onChange={(e) => setPatternFilter(e.target.value)}
            className="h-9 px-2.5 rounded-lg border border-slate-200 text-xs font-medium text-slate-700 bg-white"
          >
            <option value="">All Patterns</option>
            {COLOR_PATTERN_OPTIONS.map((pt) => (
              <option key={pt} value={pt}>
                {pt}
              </option>
            ))}
          </select>

          <select
            value={seasonFilter}
            onChange={(e) => setSeasonFilter(e.target.value)}
            className="h-9 px-2.5 rounded-lg border border-slate-200 text-xs font-medium text-slate-700 bg-white"
          >
            <option value="">{t(lang, 'all')} {t(lang, 'season')}</option>
            {PRODUCT_SEASONS.map((sn) => (
              <option key={sn} value={sn}>
                {sn}
              </option>
            ))}
          </select>

          <select
            value={genderFilter}
            onChange={(e) => setGenderFilter(e.target.value)}
            className="h-9 px-2.5 rounded-lg border border-slate-200 text-xs font-medium text-slate-700 bg-white"
          >
            <option value="">All Audiences</option>
            <option value="Men">Men</option>
            <option value="Women">Women</option>
            <option value="Children">Children</option>
            <option value="Unisex">Unisex</option>
          </select>

          {(categoryFilter || subcategoryFilter || brandFilter || qualityFilter || sizeFilter || colorFilter || shadeFilter || patternFilter || seasonFilter || genderFilter || lowStockOnly) && (
            <button
              type="button"
              onClick={() => {
                setCategoryFilter('');
                setSubcategoryFilter('');
                setBrandFilter('');
                setQualityFilter('');
                setSizeFilter('');
                setColorFilter('');
                setShadeFilter('');
                setPatternFilter('');
                setSeasonFilter('');
                setGenderFilter('');
                setLowStockOnly(false);
              }}
              className="h-9 px-2.5 rounded-lg border border-slate-200 text-xs text-rose-600 hover:bg-rose-50 cursor-pointer"
            >
              Reset Filters
            </button>
          )}
        </div>
      </div>

      {/* Catalog Content */}
      {loading ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((n) => (
            <div key={n} className="bg-white border border-slate-200 rounded-xl p-4 h-72 animate-pulse" />
          ))}
        </div>
      ) : filteredProducts.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-12 text-center space-y-3">
          <Shirt className="w-10 h-10 text-slate-300 mx-auto" />
          <div className="text-sm font-medium text-slate-600">{t(lang, 'noRecords')}</div>
          {canManage && (
            <button
              type="button"
              onClick={openAdd}
              className="h-9 px-4 rounded-lg bg-[#10182D] text-[#D6AF37] text-xs font-semibold cursor-pointer"
            >
              {t(lang, 'addProduct')}
            </button>
          )}
        </div>
      ) : viewMode === 'cards' ? (
        /* Clean White Product Catalog Cards */
        <div className="space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
          {paginatedProducts.map((p) => {
            const isLow = p.quantity <= p.min_stock_level;
            return (
              <div
                key={p.id}
                className="bg-white border border-slate-200 rounded-xl shadow-xs hover:shadow-md transition-all flex flex-col overflow-hidden"
              >
                {/* Media Frame */}
                <div className="relative h-44 bg-[#F4F6F9] border-b border-slate-100 flex items-center justify-center overflow-hidden">
                  {p.image_url ? (
                    <img
                      src={p.image_url}
                      alt={p.name}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <div className="flex flex-col items-center justify-center text-slate-300">
                      <Shirt className="w-12 h-12" />
                      <span className="mt-1 text-[11px] font-mono text-slate-400">{p.product_code}</span>
                    </div>
                  )}

                  <div
                    className={`absolute top-2.5 end-2.5 px-2 py-0.5 rounded-md text-[11px] font-bold tabular-nums border ${
                      p.quantity <= 0
                        ? 'bg-rose-600 text-white border-rose-700'
                        : isLow
                          ? 'bg-amber-100 text-amber-900 border-amber-300'
                          : 'bg-emerald-100 text-emerald-800 border-emerald-300'
                    }`}
                  >
                    {p.quantity <= 0
                      ? 'OUT: 0'
                      : isLow
                        ? `LOW: ${p.quantity} ${p.unit || 'pcs'}`
                        : `IN STOCK: ${p.quantity} ${p.unit || 'pcs'}`}
                  </div>
                </div>

                {/* Card Body */}
                <div className="p-4 flex-1 flex flex-col justify-between gap-3">
                  <div>
                    <div className="flex items-center justify-between gap-1.5 text-[11px] text-slate-500 truncate">
                      <div className="truncate">
                        {p.brand_name && <span className="font-semibold text-[#A8821A]">{p.brand_name} · </span>}
                        <span className="truncate">
                          {p.category}
                          {p.subcategory ? ` › ${p.subcategory}` : ''}
                        </span>
                      </div>
                      {p.season && (
                        <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 text-[10px] font-medium shrink-0">
                          {p.season}
                        </span>
                      )}
                    </div>

                    <h3 className="mt-1 font-semibold text-sm text-[#10182D] line-clamp-1">{p.name}</h3>
                    {p.urdu_name && (
                      <div className="text-[11px] text-slate-500 truncate">{p.urdu_name}</div>
                    )}

                    <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500 font-mono tabular-nums">
                      <span>{p.product_code}</span>
                      <span aria-hidden="true">·</span>
                      {(() => {
                        const meta = findBuiltInColorMeta(p.color);
                        const colorDisplay = formatProductColorSummary(p.color, p.secondary_colors, p.color_shade, p.color_pattern);
                        return (
                          <span className="inline-flex items-center gap-1 truncate font-sans">
                            {meta && (
                              <span
                                className={`w-2.5 h-2.5 rounded-full border border-slate-300 shrink-0 ${
                                  meta.hexCode === 'rainbow' ? 'bg-gradient-to-tr from-rose-500 via-amber-400 to-indigo-600' : ''
                                }`}
                                style={meta.hexCode === 'rainbow' ? undefined : { backgroundColor: meta.hexCode }}
                              />
                            )}
                            <span>{colorDisplay || '-'} / {p.size || '-'}</span>
                          </span>
                        );
                      })()}
                      {p.quality && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-sans truncate">{p.quality}</span>
                        </>
                      )}
                      {p.material && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-sans truncate">{p.material}</span>
                        </>
                      )}
                      {p.design && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-sans truncate">{p.design}</span>
                        </>
                      )}
                    </div>
                    {(Number(p.total_meters || 0) > 0 || Number(p.per_meter_price || 0) > 0) && (
                      <div className="mt-1 text-[11px] text-[#8B6914] font-medium tabular-nums">
                        {Number(p.total_meters || 0) > 0 && `Meters: ${p.remaining_meters ?? p.total_meters}/${p.total_meters}m`}
                        {Number(p.total_meters || 0) > 0 && Number(p.per_meter_price || 0) > 0 ? ' · ' : ''}
                        {Number(p.per_meter_price || 0) > 0 && `${formatPKR(p.per_meter_price!)}/m`}
                      </div>
                    )}
                    {p.expiry_date && (() => {
                      const exp = evaluateExpiryStatus(p.expiry_date);
                      if (exp.level !== 'expired' && exp.level !== 'expiring_soon') return null;
                      return (
                        <div
                          className={`mt-1.5 inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold ${
                            exp.level === 'expired'
                              ? 'bg-rose-100 text-rose-800 border border-rose-200'
                              : 'bg-amber-100 text-amber-900 border border-amber-200'
                          }`}
                        >
                          {exp.labelEn} · {p.expiry_date}
                        </div>
                      );
                    })()}
                  </div>

                  {/* Pricing & Cost Details */}
                  <div className="pt-3 border-t border-slate-100 space-y-2 tabular-nums">
                    <div className="flex items-baseline justify-between gap-2">
                      <div>
                        <div className="text-[11px] text-slate-500">Selling Price</div>
                        <div className="flex items-baseline gap-1.5">
                          <span className="text-base font-bold text-[#10182D]">
                            {formatPKR(p.final_selling_price)}
                          </span>
                          {p.final_selling_price < p.regular_selling_price && (
                            <span className="text-[11px] text-slate-400 line-through">
                              {formatPKR(p.regular_selling_price)}
                            </span>
                          )}
                        </div>
                        {Number(p.wholesale_price || 0) > 0 && (
                          <div className="text-[11px] text-slate-500">
                            Wholesale: <strong className="text-[#10182D]">{formatPKR(p.wholesale_price!)}</strong>
                          </div>
                        )}
                      </div>
                      <div className="text-end">
                        <div className="text-[11px] text-slate-500">Min Alert</div>
                        <div className="text-xs font-medium text-slate-700">{p.min_stock_level} {p.unit || 'pcs'}</div>
                      </div>
                    </div>

                    {canViewCost && (
                      <div className="grid grid-cols-2 gap-2 pt-2 border-t border-slate-100 text-[11px]">
                        <div>
                          <span className="text-slate-500 block">Purchase Price</span>
                          <span className="font-semibold text-[#10182D]">{formatPKR(p.purchase_price)}</span>
                        </div>
                        <div className="text-end">
                          <span className="text-slate-500 block">Stock Value</span>
                          <span className="font-semibold text-[#A8821A]">{formatPKR(p.total_purchase_value)}</span>
                        </div>
                      </div>
                    )}

                    <div className="flex items-center justify-between text-[11px] text-slate-500 pt-1">
                      <span className="truncate">{p.supplier_name || 'Direct Stock'}</span>
                      <span className="truncate ms-2">{p.shop_name || user.shopName || 'Shop'}</span>
                    </div>
                  </div>

                  {/* Actions */}
                  <div className="pt-2 border-t border-slate-100 flex items-center justify-between gap-1.5">
                    <button
                      type="button"
                      onClick={() => void openDetails(p)}
                      className="flex-1 h-9 px-2 rounded-lg border border-slate-200 hover:bg-slate-50 text-xs font-medium text-slate-700 flex items-center justify-center gap-1 cursor-pointer"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      <span>History</span>
                    </button>
                    {canManage && (
                      <button
                        type="button"
                        onClick={() => setMediaManagerProduct(p)}
                        className="h-9 px-2.5 rounded-lg border border-[#D6AF37]/50 bg-[#FAF3DC] hover:bg-[#F5E8BA] text-xs font-semibold text-[#10182D] flex items-center justify-center gap-1 cursor-pointer"
                        title="PRODUCT PHOTOS & VIDEOS"
                      >
                        <Camera className="w-3.5 h-3.5 text-[#A8821A]" />
                        <span>Media</span>
                      </button>
                    )}
                    {canManage && (
                      <button
                        type="button"
                        onClick={() => openEdit(p)}
                        className="h-9 px-2.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-xs font-medium text-[#10182D] flex items-center justify-center gap-1 cursor-pointer"
                        title={t(lang, 'edit')}
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                        <span>{t(lang, 'edit')}</span>
                      </button>
                    )}
                    {canDelete && (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteProduct(p)}
                        className="h-9 px-2.5 rounded-lg border border-rose-200 hover:bg-rose-50 text-rose-600 flex items-center justify-center cursor-pointer"
                        title={t(lang, 'delete')}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
        {filteredProducts.length > visibleLimit && (
          <div className="flex justify-center">
            <button
              type="button"
              onClick={() => setVisibleLimit((v) => v + 40)}
              className="h-9 px-5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-[#10182D] cursor-pointer"
            >
              Load More ({filteredProducts.length - visibleLimit} remaining)
            </button>
          </div>
        )}
        </div>
      ) : (
        /* Dense Table View */
        <div className="bg-white border border-slate-200 rounded-xl shadow-xs overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-start">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <tr>
                  <th className="py-3 px-4 text-start font-semibold">{t(lang, 'productCode')}</th>
                  <th className="py-3 px-4 text-start font-semibold">{t(lang, 'productName')}</th>
                  <th className="py-3 px-4 text-start font-semibold">{t(lang, 'brand')}</th>
                  <th className="py-3 px-4 text-start font-semibold">{t(lang, 'category')}</th>
                  <th className="py-3 px-4 text-start font-semibold">{t(lang, 'color')} / {t(lang, 'size')} / {t(lang, 'design')}</th>
                  <th className="py-3 px-4 text-end font-semibold">{t(lang, 'availableStock')}</th>
                  {canViewCost && (
                    <th className="py-3 px-4 text-end font-semibold">{t(lang, 'purchasePrice')}</th>
                  )}
                  <th className="py-3 px-4 text-end font-semibold">{t(lang, 'finalSellingPrice')}</th>
                  {canViewCost && (
                    <th className="py-3 px-4 text-end font-semibold">{t(lang, 'totalStockValue')}</th>
                  )}
                  <th className="py-3 px-4 text-end font-semibold">{t(lang, 'actions')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {paginatedProducts.map((p) => {
                  const isLow = p.quantity <= p.min_stock_level;
                  return (
                    <tr key={p.id} className="hover:bg-slate-50/70">
                      <td className="py-3 px-4 font-mono tabular-nums text-slate-700">
                        <div>{p.product_code}</div>
                        <div className="text-[11px] text-slate-400 flex items-center gap-1">
                          <Barcode className="w-3 h-3" /> {p.barcode}
                        </div>
                      </td>
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-2.5">
                          {p.image_url ? (
                            <img
                              src={p.image_url}
                              alt={p.name}
                              referrerPolicy="no-referrer"
                              className="w-9 h-9 rounded-lg object-cover border border-slate-200 shrink-0"
                            />
                          ) : (
                            <div className="w-9 h-9 rounded-lg bg-[#F4F6F9] border border-slate-200 flex items-center justify-center text-slate-400 shrink-0">
                              <Shirt className="w-4 h-4" />
                            </div>
                          )}
                          <div>
                            <div className="font-semibold text-[#10182D]">{p.name}</div>
                            <div className="text-[11px] text-slate-500">
                              {p.urdu_name ? `${p.urdu_name} · ` : ''}
                              {p.quality || '-'} · {p.season || 'All Season'}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="py-3 px-4 font-medium text-[#A8821A]">{p.brand_name || '-'}</td>
                      <td className="py-3 px-4 text-slate-700">{p.category}</td>
                      <td className="py-3 px-4 text-slate-600">
                        <div>
                          {formatProductColorSummary(p.color, p.secondary_colors, p.color_shade, p.color_pattern) || '-'} · {p.size || '-'}
                        </div>
                        {(p.design || p.color_code) && (
                          <div className="text-[11px] text-slate-400">
                            {[p.design, p.color_code].filter(Boolean).join(' · ')}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-4 text-end tabular-nums">
                        <span className={`font-semibold ${isLow ? 'text-rose-600' : 'text-[#10182D]'}`}>
                          {p.quantity} {p.unit || 'pcs'}
                        </span>
                        <div className="text-[10px] text-slate-400">Min: {p.min_stock_level}</div>
                        {p.expiry_date && (() => {
                          const exp = evaluateExpiryStatus(p.expiry_date);
                          if (exp.level !== 'expired' && exp.level !== 'expiring_soon') return null;
                          return (
                            <div
                              className={`mt-0.5 inline-block px-1.5 py-0.5 rounded text-[9px] font-bold ${
                                exp.level === 'expired'
                                  ? 'bg-rose-100 text-rose-800'
                                  : 'bg-amber-100 text-amber-900'
                              }`}
                            >
                              {exp.labelEn}
                            </div>
                          );
                        })()}
                      </td>
                      {canViewCost && (
                        <td className="py-3 px-4 text-end tabular-nums text-slate-700">
                          {formatPKR(p.purchase_price)}
                        </td>
                      )}
                      <td className="py-3 px-4 text-end tabular-nums">
                        <div className="font-semibold text-[#10182D]">{formatPKR(p.final_selling_price)}</div>
                        {Number(p.wholesale_price || 0) > 0 && (
                          <div className="text-[10px] text-slate-500">WS: {formatPKR(p.wholesale_price!)}</div>
                        )}
                        {p.final_selling_price < p.regular_selling_price && (
                          <div className="text-[10px] text-emerald-700 line-through">
                            {formatPKR(p.regular_selling_price)}
                          </div>
                        )}
                      </td>
                      {canViewCost && (
                        <td className="py-3 px-4 text-end tabular-nums font-medium text-slate-800">
                          {formatPKR(p.total_purchase_value)}
                        </td>
                      )}
                      <td className="py-3 px-4 text-end">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => void openDetails(p)}
                            className="p-1.5 rounded hover:bg-slate-100 text-slate-600 cursor-pointer"
                            title="Details & History"
                          >
                            <Eye className="w-4 h-4" />
                          </button>
                          {canManage && (
                            <button
                              type="button"
                              onClick={() => openEdit(p)}
                              className="p-1.5 rounded hover:bg-slate-100 text-slate-700 cursor-pointer"
                              title={t(lang, 'edit')}
                            >
                              <Edit3 className="w-4 h-4" />
                            </button>
                          )}
                          {canDelete && (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteProduct(p)}
                              className="p-1.5 rounded hover:bg-rose-50 text-rose-600 cursor-pointer"
                              title={t(lang, 'delete')}
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {filteredProducts.length > visibleLimit && (
            <div className="p-3 border-t border-slate-100 flex justify-center bg-slate-50/50">
              <button
                type="button"
                onClick={() => setVisibleLimit((v) => v + 40)}
                className="h-8 px-4 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-[#10182D] cursor-pointer"
              >
                Load More ({filteredProducts.length - visibleLimit} remaining)
              </button>
            </div>
          )}
        </div>
      )}

      {/* Add/Edit Product Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 w-full max-w-3xl max-h-[90vh] overflow-y-auto p-6">
            <div className="flex items-center justify-between pb-4 border-b border-slate-200">
              <h3 className="font-display text-lg font-semibold text-[#10182D]">
                {editing ? t(lang, 'editProduct') : t(lang, 'addProduct')}
              </h3>
              <button type="button" onClick={() => setModalOpen(false)} className="p-1.5 text-slate-400 hover:text-slate-700 cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Optional Catalog Pre-fill Picker when adding new stock */}
            {!editing && (
              <div className="mt-4 p-3 rounded-xl border border-slate-200 bg-slate-50 space-y-2 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold text-[#10182D] flex items-center gap-1.5">
                    <BookOpen className="w-3.5 h-3.5 text-[#A8821A]" />
                    Load from Clothing Product Catalog (64+ Categories &amp; Subcategories)
                  </span>
                  <button
                    type="button"
                    onClick={() => setCatalogPickerOpen((v) => !v)}
                    className="text-[#A8821A] font-semibold hover:underline cursor-pointer"
                  >
                    {catalogPickerOpen ? 'Hide Catalog Search' : 'Search Catalog...'}
                  </button>
                </div>
                {catalogPickerOpen && (
                  <div className="space-y-2">
                    <input
                      value={catalogPickerQuery}
                      onChange={(e) => setCatalogPickerQuery(e.target.value)}
                      placeholder="Search English or اردو catalog name (e.g. Socks, Blouse 45, لٹھا)..."
                      className="w-full h-9 px-3 rounded-lg border border-slate-300 bg-white text-xs"
                    />
                    <div className="max-h-44 overflow-y-auto bg-white border border-slate-200 rounded-lg divide-y divide-slate-100">
                      {catalogMatches.map((tpl) => (
                        <button
                          key={tpl.id}
                          type="button"
                          onClick={() => applyCatalogTemplateToForm(tpl)}
                          className="w-full px-3 py-2 text-start hover:bg-slate-50 flex items-center justify-between gap-2 cursor-pointer"
                        >
                          <div className="min-w-0">
                            <div className="font-medium text-[#10182D] truncate">
                              {tpl.name} <span className="text-slate-500">· {tpl.urdu_name}</span>
                            </div>
                            <div className="text-[11px] text-slate-500 truncate">
                              {tpl.category}
                              {tpl.subcategory ? ` › ${tpl.subcategory}` : ''} · {tpl.default_unit} · {tpl.default_season}
                            </div>
                          </div>
                          <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 shrink-0">
                            Select
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            <form onSubmit={handleSubmit} className="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
              {duplicateVariantMatch && (
                <div className="sm:col-span-2 p-2.5 rounded-lg bg-amber-50 border border-amber-300 text-amber-900 flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0 text-amber-600" />
                  <span>
                    Exact product variant already exists in stock: <strong>{duplicateVariantMatch.name}</strong> ({duplicateVariantMatch.product_code}, Qty: {duplicateVariantMatch.quantity}). Consider editing or restocking via Add Stock.
                  </span>
                </div>
              )}

              <div>
                <label className="block font-medium text-slate-700 mb-1">{t(lang, 'productName')} *</label>
                <input
                  required
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  className="w-full h-10 px-3 rounded-lg border border-slate-300"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Urdu Name / اردو نام</label>
                <input
                  value={form.urdu_name}
                  onChange={(e) => setForm({ ...form, urdu_name: e.target.value })}
                  placeholder="اختیاری اردو نام"
                  className="w-full h-10 px-3 rounded-lg border border-slate-300"
                />
              </div>

              <SearchableSelect
                label={t(lang, 'category')}
                required
                value={form.category}
                onChange={(cat) =>
                  setForm((prev) => ({
                    ...prev,
                    category: cat,
                    unit: prev.unit || getDefaultUnitForCategory(cat),
                    season: cat ? getDefaultSeasonForCategory(cat) : prev.season,
                  }))
                }
                options={categoryOptions}
                placeholder="Select clothing category..."
                allowCustom
                customActionLabel="Add Custom Category:"
                onAddCustom={(val) => addCustomCatalogOptionInShop(user.shopId, user, 'customCategories', val)}
              />

              <SearchableSelect
                label={lang === 'ur' ? 'ذیلی کیٹیگری (Subcategory)' : 'Subcategory (Optional)'}
                value={form.subcategory}
                onChange={(val) => setForm({ ...form, subcategory: val })}
                options={subcategoryOptions}
                placeholder="e.g. Men Shalwar Kameez, Unstitched..."
                allowCustom
                customActionLabel="Use Subcategory:"
              />

              <div>
                <label className="block font-medium text-slate-700 mb-1">
                  {lang === 'ur' ? 'ذیلی قسم / سٹائل' : 'Sub-Subcategory / Style'}
                </label>
                <input
                  value={form.sub_subcategory}
                  onChange={(e) => setForm({ ...form, sub_subcategory: e.target.value })}
                  placeholder="e.g. Embroidered 3-Piece, Boski Thaan"
                  className="w-full h-10 px-3 rounded-lg border border-slate-300"
                />
              </div>

              <div>
                <label className="block font-medium text-slate-700 mb-1">
                  {lang === 'ur' ? 'مٹیریل / کپڑا' : 'Material / Fabric Type'}
                </label>
                <input
                  value={form.material}
                  onChange={(e) => setForm({ ...form, material: e.target.value })}
                  placeholder="e.g. Pure Cotton, Wash & Wear, Khaddar, Silk"
                  className="w-full h-10 px-3 rounded-lg border border-slate-300"
                />
              </div>

              <SearchableSelect
                label={`${t(lang, 'brand')} (Optional — Never Auto-Assigned)`}
                value={form.brand_name}
                onChange={(val) => setForm({ ...form, brand_name: val })}
                options={brandOptions}
                placeholder={lang === 'ur' ? 'برانڈ منتخب کریں (اختیاری)' : 'Leave empty or select brand...'}
                allowCustom
                customActionLabel="Add Brand:"
              />

              <SearchableSelect
                label={t(lang, 'quality')}
                value={form.quality}
                onChange={(val) => setForm({ ...form, quality: val })}
                options={qualityOptions}
                placeholder="Select quality..."
                allowCustom
                customActionLabel="Add Quality:"
                onAddCustom={(val) => addCustomCatalogOptionInShop(user.shopId, user, 'customQualities', val)}
              />

              <SearchableSelect
                label={t(lang, 'size')}
                value={form.size}
                onChange={(val) => setForm({ ...form, size: val })}
                options={sizeOptions}
                placeholder="Select size..."
                allowCustom
                customActionLabel="Add Size:"
                onAddCustom={(val) => addCustomCatalogOptionInShop(user.shopId, user, 'customSizes', val)}
              />

              <div className="sm:col-span-2">
                <UniversalColorPicker
                  label={`${t(lang, 'color')} & Multi-Color Shades`}
                  category={form.category}
                  primaryColor={form.color}
                  colorShade={form.color_shade}
                  secondaryColors={form.secondary_colors}
                  colorPattern={form.color_pattern}
                  colorCode={form.color_code}
                  customColors={catalogColors}
                  legacyCustomColors={catalogPrefs.customColors}
                  onChange={(next) =>
                    setForm((prev) => ({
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

              <SearchableSelect
                label={t(lang, 'design')}
                value={form.design}
                onChange={(val) => setForm({ ...form, design: val })}
                options={designOptions}
                placeholder="Select design..."
                allowCustom
                customActionLabel="Add Design:"
                onAddCustom={(val) => addCustomCatalogOptionInShop(user.shopId, user, 'customDesigns', val)}
              />

              <div>
                <label className="block font-medium text-slate-700 mb-1">{t(lang, 'season')}</label>
                <select
                  value={form.season}
                  onChange={(e) => setForm({ ...form, season: e.target.value as ProductSeason })}
                  className="w-full h-10 px-3 rounded-lg border border-slate-300 bg-white"
                >
                  {PRODUCT_SEASONS.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block font-medium text-slate-700 mb-1">{t(lang, 'unit')}</label>
                <select
                  value={form.unit}
                  onChange={(e) => setForm({ ...form, unit: e.target.value })}
                  className="w-full h-10 px-3 rounded-lg border border-slate-300 bg-white"
                >
                  {PRODUCT_UNITS.map((u) => (
                    <option key={u} value={u}>
                      {u}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block font-medium text-slate-700 mb-1">
                  {lang === 'ur' ? 'کس کے لیے (Gender / Audience)' : 'Target Audience / Gender'}
                </label>
                <select
                  value={form.gender_audience}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      gender_audience: e.target.value as NonNullable<Product['gender_audience']>,
                    })
                  }
                  className="w-full h-10 px-3 rounded-lg border border-slate-300 bg-white"
                >
                  <option value="Unisex">Unisex</option>
                  <option value="Women">Women / Ladies</option>
                  <option value="Men">Men / Gents</option>
                  <option value="Children">Children / Kids</option>
                </select>
              </div>

              <div>
                <label className="block font-medium text-slate-700 mb-1">{t(lang, 'serialNumber')}</label>
                <input
                  value={form.serial_number}
                  onChange={(e) => setForm({ ...form, serial_number: e.target.value })}
                  placeholder="Auto if empty"
                  className="w-full h-10 px-3 rounded-lg border border-slate-300"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">{t(lang, 'productCode')}</label>
                <input
                  value={form.product_code}
                  onChange={(e) => setForm({ ...form, product_code: e.target.value })}
                  placeholder="Auto if empty"
                  className="w-full h-10 px-3 rounded-lg border border-slate-300"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">{t(lang, 'barcode')}</label>
                <input
                  value={form.barcode}
                  onChange={(e) => setForm({ ...form, barcode: e.target.value })}
                  placeholder="Auto if empty"
                  className={`w-full h-10 px-3 rounded-lg border ${duplicateBarcodeConflict ? 'border-rose-500 bg-rose-50/40' : 'border-slate-300'}`}
                />
                {duplicateBarcodeConflict && (
                  <p className="mt-1 text-[11px] text-rose-600 font-medium">
                    Barcode already used by &ldquo;{duplicateBarcodeConflict.name}&rdquo;.
                  </p>
                )}
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">{t(lang, 'quantity')}</label>
                <input
                  type="number"
                  min={0}
                  required
                  value={form.quantity}
                  onChange={(e) => setForm({ ...form, quantity: Math.max(0, Number(e.target.value)) })}
                  className="w-full h-10 px-3 rounded-lg border border-slate-300 tabular-nums"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">{t(lang, 'minStockLevel')}</label>
                <input
                  type="number"
                  min={0}
                  required
                  value={form.min_stock_level}
                  onChange={(e) => setForm({ ...form, min_stock_level: Math.max(0, Number(e.target.value)) })}
                  className="w-full h-10 px-3 rounded-lg border border-slate-300 tabular-nums"
                />
              </div>

              {(isFabricOrMeterUnit(form.unit) || form.total_meters > 0 || form.per_meter_price > 0) && (
                <div className="sm:col-span-2 grid grid-cols-1 sm:grid-cols-3 gap-3 p-3 rounded-lg bg-[#FAF3DC]/60 border border-[#D6AF37]/40">
                  <div>
                    <label className="block font-medium text-[#10182D] mb-1">Per Meter Price (PKR)</label>
                    <input
                      type="number"
                      min={0}
                      step="0.01"
                      value={form.per_meter_price}
                      onChange={(e) => setForm({ ...form, per_meter_price: Math.max(0, Number(e.target.value)) })}
                      className="w-full h-9 px-3 rounded-lg border border-slate-300 bg-white tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block font-medium text-[#10182D] mb-1">Total Meters (Thaan/Roll)</label>
                    <input
                      type="number"
                      min={0}
                      step="0.1"
                      value={form.total_meters}
                      onChange={(e) => setForm({ ...form, total_meters: Math.max(0, Number(e.target.value)) })}
                      className="w-full h-9 px-3 rounded-lg border border-slate-300 bg-white tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block font-medium text-[#10182D] mb-1">Remaining Meters</label>
                    <input
                      type="number"
                      min={0}
                      step="0.1"
                      value={form.remaining_meters}
                      onChange={(e) => setForm({ ...form, remaining_meters: Math.max(0, Number(e.target.value)) })}
                      className="w-full h-9 px-3 rounded-lg border border-slate-300 bg-white tabular-nums"
                    />
                  </div>
                </div>
              )}
              {canViewCost && (
                <div>
                  <label className="block font-medium text-slate-700 mb-1">{t(lang, 'purchasePrice')} (PKR)</label>
                  <input
                    type="number"
                    min={0}
                    step="0.01"
                    required
                    value={form.purchase_price}
                    onChange={(e) => setForm({ ...form, purchase_price: Math.max(0, Number(e.target.value)) })}
                    className="w-full h-10 px-3 rounded-lg border border-slate-300 tabular-nums"
                  />
                </div>
              )}
              <div>
                <label className="block font-medium text-slate-700 mb-1">{t(lang, 'regularSellingPrice')} (PKR)</label>
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  required
                  value={form.regular_selling_price}
                  onChange={(e) => setForm({ ...form, regular_selling_price: Math.max(0, Number(e.target.value)) })}
                  className="w-full h-10 px-3 rounded-lg border border-slate-300 tabular-nums"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">{t(lang, 'wholesalePrice')} (PKR)</label>
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  value={form.wholesale_price}
                  onChange={(e) => setForm({ ...form, wholesale_price: Math.max(0, Number(e.target.value)) })}
                  className="w-full h-10 px-3 rounded-lg border border-slate-300 tabular-nums"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">{t(lang, 'discountType')}</label>
                <select
                  value={form.discount_type}
                  onChange={(e) =>
                    setForm({ ...form, discount_type: e.target.value as 'none' | 'percentage' | 'fixed' })
                  }
                  className="w-full h-10 px-3 rounded-lg border border-slate-300 bg-white"
                >
                  <option value="none">{t(lang, 'none')}</option>
                  <option value="percentage">{t(lang, 'percentage')}</option>
                  <option value="fixed">{t(lang, 'fixedPkr')}</option>
                </select>
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">{t(lang, 'discountAmount')}</label>
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  disabled={form.discount_type === 'none'}
                  value={form.discount_amount}
                  onChange={(e) => setForm({ ...form, discount_amount: Math.max(0, Number(e.target.value)) })}
                  className="w-full h-10 px-3 rounded-lg border border-slate-300 tabular-nums disabled:bg-slate-100"
                />
              </div>

              <div>
                <label className="block font-medium text-slate-700 mb-1">{t(lang, 'supplierName')}</label>
                <input
                  value={form.supplier_name}
                  onChange={(e) => setForm({ ...form, supplier_name: e.target.value })}
                  placeholder="Optional supplier name"
                  className="w-full h-10 px-3 rounded-lg border border-slate-300"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="block font-medium text-slate-700 mb-1">{t(lang, 'description')}</label>
                <textarea
                  rows={2}
                  value={form.description}
                  onChange={(e) => setForm({ ...form, description: e.target.value })}
                  placeholder="Design notes, stitching details, fabric description..."
                  className="w-full px-3 py-2 rounded-lg border border-slate-300"
                />
              </div>

              <div className="sm:col-span-2 flex flex-wrap items-center gap-3 p-3 rounded-lg border border-slate-200 bg-slate-50">
                <label className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-white border border-slate-300 text-slate-700 font-semibold cursor-pointer hover:bg-slate-100">
                  <Upload className="w-3.5 h-3.5 text-[#A8821A]" />
                  <span>{uploadingImage ? 'Uploading...' : 'Upload Garment Photo'}</span>
                  <input
                    type="file"
                    accept="image/*"
                    className="hidden"
                    disabled={uploadingImage}
                    onChange={(e) => void handleImageUpload(e.target.files?.[0])}
                  />
                </label>
                {form.image_url && (
                  <div className="flex items-center gap-2">
                    <img
                      src={form.image_url}
                      alt="Preview"
                      referrerPolicy="no-referrer"
                      className="w-12 h-12 rounded-lg object-cover border border-slate-200"
                    />
                    <button
                      type="button"
                      onClick={() => setForm({ ...form, image_url: '' })}
                      className="text-rose-600 hover:underline cursor-pointer"
                    >
                      Remove
                    </button>
                  </div>
                )}
              </div>

              <div className="sm:col-span-2 p-3 rounded-lg bg-slate-50 border border-slate-200 flex items-center justify-between">
                <span className="text-slate-600">{t(lang, 'finalSellingPrice')}:</span>
                <span className="text-sm font-bold text-[#10182D] tabular-nums">{formatPKR(previewFinalPrice)}</span>
              </div>

              <div className="sm:col-span-2">
                <UniversalProductFieldsSection
                  value={universalFields}
                  onChange={setUniversalFields}
                />
              </div>

              {editing && (
                <div className="sm:col-span-2">
                  <label className="block font-medium text-slate-700 mb-1">{t(lang, 'notes')}</label>
                  <input
                    value={form.adjustment_note}
                    onChange={(e) => setForm({ ...form, adjustment_note: e.target.value })}
                    placeholder="Reason for stock/price edit"
                    className="w-full h-10 px-3 rounded-lg border border-slate-300"
                  />
                </div>
              )}

              <div className="sm:col-span-2 flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="h-10 px-4 rounded-lg border border-slate-300 text-slate-700 font-medium cursor-pointer"
                >
                  {t(lang, 'cancel')}
                </button>
                <button
                  type="submit"
                  disabled={saving || uploadingImage}
                  className="h-10 px-5 rounded-lg bg-[#10182D] text-[#D6AF37] font-semibold cursor-pointer disabled:opacity-60"
                >
                  {saving ? t(lang, 'loading') : t(lang, 'save')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Product Details & Stock History Modal */}
      {detailData && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 w-full max-w-2xl max-h-[90vh] overflow-y-auto p-6">
            <div className="flex items-center justify-between pb-4 border-b border-slate-200">
              <div className="flex items-center gap-3">
                {detailData.product.image_url && (
                  <img
                    src={detailData.product.image_url}
                    alt={detailData.product.name}
                    referrerPolicy="no-referrer"
                    className="w-12 h-12 rounded-xl object-cover border border-slate-200"
                  />
                )}
                <div>
                  <h3 className="font-display text-lg font-semibold text-[#10182D]">{detailData.product.name}</h3>
                  <p className="text-xs text-slate-500 tabular-nums">
                    {detailData.product.brand_name ? `${detailData.product.brand_name} · ` : ''}
                    {detailData.product.product_code} · Barcode: {detailData.product.barcode}
                  </p>
                </div>
              </div>
              <button type="button" onClick={() => setDetailData(null)} className="p-1.5 text-slate-400 hover:text-slate-700 cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>

            {detailData.product.description && (
              <p className="mt-3 text-xs text-slate-600 bg-slate-50 p-3 rounded-lg">{detailData.product.description}</p>
            )}

            <div className={`mt-4 grid grid-cols-2 ${canViewCost ? 'sm:grid-cols-4' : 'sm:grid-cols-2'} gap-3 text-xs`}>
              <div className="p-3 rounded-lg bg-slate-50">
                <div className="text-slate-500">{t(lang, 'availableStock')}</div>
                <div className="mt-1 font-bold text-sm tabular-nums">
                  {detailData.product.quantity} {detailData.product.unit || 'pcs'}
                </div>
              </div>
              {canViewCost && (
                <div className="p-3 rounded-lg bg-slate-50">
                  <div className="text-slate-500">{t(lang, 'purchasePrice')}</div>
                  <div className="mt-1 font-bold text-sm tabular-nums">{formatPKR(detailData.product.purchase_price)}</div>
                </div>
              )}
              <div className="p-3 rounded-lg bg-slate-50">
                <div className="text-slate-500">{t(lang, 'finalSellingPrice')}</div>
                <div className="mt-1 font-bold text-sm tabular-nums">{formatPKR(detailData.product.final_selling_price)}</div>
              </div>
              {canViewCost && (
                <div className="p-3 rounded-lg bg-slate-50">
                  <div className="text-slate-500">{t(lang, 'totalStockValue')}</div>
                  <div className="mt-1 font-bold text-sm tabular-nums">{formatPKR(detailData.product.total_purchase_value)}</div>
                </div>
              )}
              <div className="p-3 rounded-lg bg-slate-50">
                <div className="text-slate-500">{t(lang, 'quality')} / {t(lang, 'design')}</div>
                <div className="mt-1 font-semibold text-xs text-[#10182D]">
                  {[detailData.product.quality, detailData.product.design].filter(Boolean).join(' · ') || '-'}
                </div>
              </div>
              <div className="p-3 rounded-lg bg-slate-50">
                <div className="text-slate-500">{t(lang, 'color')} / {t(lang, 'size')}</div>
                <div className="mt-1 font-semibold text-xs text-[#10182D]">
                  {formatProductColorSummary(
                    detailData.product.color,
                    detailData.product.secondary_colors,
                    detailData.product.color_shade,
                    detailData.product.color_pattern
                  ) || '-'}{' '}
                  / {detailData.product.size || '-'}
                  {detailData.product.color_code ? ` (${detailData.product.color_code})` : ''}
                </div>
              </div>
              <div className="p-3 rounded-lg bg-slate-50">
                <div className="text-slate-500">{t(lang, 'season')} / {t(lang, 'unit')}</div>
                <div className="mt-1 font-semibold text-xs text-[#10182D]">
                  {detailData.product.season || 'All Season'} · {detailData.product.unit || 'Piece'}
                </div>
              </div>
              <div className="p-3 rounded-lg bg-slate-50">
                <div className="text-slate-500">{t(lang, 'wholesalePrice')}</div>
                <div className="mt-1 font-semibold text-xs tabular-nums text-[#10182D]">
                  {Number(detailData.product.wholesale_price || 0) > 0
                    ? formatPKR(detailData.product.wholesale_price!)
                    : '-'}
                </div>
              </div>
            </div>

            <h4 className="mt-6 mb-2 text-xs font-semibold text-slate-700">{t(lang, 'stockHistory')}</h4>
            {detailData.movements.length === 0 ? (
              <p className="text-xs text-slate-400 py-4">{t(lang, 'noRecords')}</p>
            ) : (
              <div className="border border-slate-200 rounded-lg divide-y divide-slate-100 text-xs max-h-64 overflow-y-auto">
                {detailData.movements.map((m) => (
                  <div key={m.id} className="p-3 flex items-center justify-between gap-3">
                    <div>
                      <div className="font-medium text-[#10182D]">
                        {m.movement_type} · {m.reference_id}
                      </div>
                      <div className="text-slate-500">{m.notes} · {m.employee_name}</div>
                    </div>
                    <div className="text-end tabular-nums">
                      <div className={`font-semibold ${m.quantity_delta >= 0 ? 'text-emerald-700' : 'text-rose-600'}`}>
                        {m.quantity_delta >= 0 ? `+${m.quantity_delta}` : m.quantity_delta} ({m.previous_qty} → {m.new_qty})
                      </div>
                      <div className="text-[11px] text-slate-400">{formatDateWithDay(m.tx_date, lang)} {m.tx_time}</div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Non-native Delete Confirmation Modal */}
      {confirmDeleteProduct && canDelete && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 w-full max-w-sm p-6 text-xs space-y-4">
            <h3 className="font-display text-base font-bold text-[#10182D]">Remove Product?</h3>
            <p className="text-slate-600 leading-relaxed">
              Confirm removing <strong>{confirmDeleteProduct.name}</strong> ({confirmDeleteProduct.product_code}) from your live inventory catalog.
            </p>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setConfirmDeleteProduct(null)}
                className="h-9 px-4 rounded-lg border border-slate-300 text-slate-700 font-medium cursor-pointer"
              >
                {t(lang, 'cancel')}
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={() => void executeDelete()}
                className="h-9 px-4 rounded-lg bg-rose-600 hover:bg-rose-700 text-white font-semibold cursor-pointer disabled:opacity-60"
              >
                {deleting ? t(lang, 'loading') : t(lang, 'delete')}
              </button>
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
        canViewCost={canViewCost}
        onSaved={(tpl) => {
          onNotify(
            lang === 'ur'
              ? `${tpl.name} کیٹلاگ میں شامل ہو گیا (اب Add Stock میں دستیاب ہے)`
              : `"${tpl.name}" added to Product Catalog (available in Add Stock)`
          );
        }}
        onNotify={onNotify}
      />

      {/* Category & Hierarchy Management Modal */}
      <CategoryManagementModal
        open={catModalOpen}
        onClose={() => setCatModalOpen(false)}
        lang={lang}
        user={user}
        shopName={user.shopName}
        customNodes={catalogNodes}
        products={products}
        onNotify={onNotify}
      />

      {/* Universal Color & Shade Master Management Modal */}
      <ColorManagementModal
        open={colorModalOpen}
        onClose={() => setColorModalOpen(false)}
        lang={lang}
        user={user}
        customColors={catalogColors}
        products={products}
        onNotify={onNotify}
      />

      <AISmartStockAddModal
        isOpen={aiSmartStockOpen}
        onClose={() => setAiSmartStockOpen(false)}
        user={user}
        onNotify={onNotify}
        onSaved={() => {
          setAiSmartStockOpen(false);
        }}
      />

      <ProductMediaManagerModal
        product={mediaManagerProduct}
        user={user}
        onClose={() => setMediaManagerProduct(null)}
        onNotify={onNotify}
      />

      <MediaCompressionPreviewModal
        isOpen={compModalOpen}
        progress={compProgress}
        result={compResult}
        errorMessageUr={compErrorUr}
        uploadPercent={compUploadPct}
        isUploading={compUploading}
        onConfirmUpload={(res) => void handleConfirmStockPhotoUpload(res)}
        onCancel={closeCompModal}
      />
        </>
      )}
    </div>
  );
}
