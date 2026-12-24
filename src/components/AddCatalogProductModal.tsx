import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { BookOpen, Plus, X } from 'lucide-react';
import {
  ALL_DEFAULT_SIZES,
  CLOTHING_CATEGORIES,
  DEFAULT_CLOTHING_BRANDS,
  DEFAULT_CLOTHING_QUALITIES,
  DEFAULT_DESIGNS,
  PRODUCT_SEASONS,
  PRODUCT_UNITS,
  getDefaultSeasonForCategory,
  getDefaultUnitForCategory,
  getRecommendedSizesForCategory,
} from '../lib/clothingCatalog';
import {
  addCustomCatalogOptionInShop,
  subscribeShopCatalogColors,
  upsertBrandInShop,
  upsertCatalogProductTemplateInShop,
} from '../lib/firebaseStoreOps';
import { SearchableSelect, type SearchableOption } from './SearchableSelect';
import { UniversalColorPicker } from './UniversalColorPicker';
import { t } from '../i18n';
import type {
  Brand,
  CatalogColorItem,
  CatalogProductTemplate,
  Language,
  ProductSeason,
  ShopCatalogPreferences,
  User,
} from '../types';

interface AddCatalogProductModalProps {
  open: boolean;
  onClose: () => void;
  lang: Language;
  user: User;
  brands: Brand[];
  catalogPrefs: ShopCatalogPreferences;
  canViewCost: boolean;
  initialCategory?: string;
  onSaved: (template: CatalogProductTemplate) => void;
  onNotify: (msg: string, type?: 'success' | 'error') => void;
}

export function AddCatalogProductModal({
  open,
  onClose,
  lang,
  user,
  brands,
  catalogPrefs,
  canViewCost,
  initialCategory = '',
  onSaved,
  onNotify,
}: AddCatalogProductModalProps) {
  const [name, setName] = useState('');
  const [urduName, setUrduName] = useState('');
  const [category, setCategory] = useState(initialCategory);
  const [subcategory, setSubcategory] = useState('');
  const [subSubcategory, setSubSubcategory] = useState('');
  const [material, setMaterial] = useState('');
  // Strict Rule: Brand must remain empty unless explicitly selected or typed by the user
  const [brandName, setBrandName] = useState('');
  const [quality, setQuality] = useState('');
  const [size, setSize] = useState('');
  const [color, setColor] = useState('');
  const [colorShade, setColorShade] = useState('');
  const [secondaryColors, setSecondaryColors] = useState<string[]>([]);
  const [colorPattern, setColorPattern] = useState('');
  const [colorCode, setColorCode] = useState('');
  const [catalogColors, setCatalogColors] = useState<CatalogColorItem[]>([]);
  const [design, setDesign] = useState('');
  const [unit, setUnit] = useState(() => (initialCategory ? getDefaultUnitForCategory(initialCategory) : 'Piece'));
  const [season, setSeason] = useState<ProductSeason>(() =>
    initialCategory ? getDefaultSeasonForCategory(initialCategory) : 'All Season'
  );
  const [purchasePrice, setPurchasePrice] = useState<number>(0);
  const [sellingPrice, setSellingPrice] = useState<number>(0);
  const [wholesalePrice, setWholesalePrice] = useState<number>(0);
  const [barcode, setBarcode] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    return subscribeShopCatalogColors(user.shopId, setCatalogColors);
  }, [open, user.shopId]);

  const categoryOptions: SearchableOption[] = useMemo(() => {
    const builtIn = CLOTHING_CATEGORIES.map((c) => ({
      value: c.name,
      label: c.name,
      subtitle: c.urduName,
    }));
    const builtInSet = new Set(CLOTHING_CATEGORIES.map((c) => c.name.toLowerCase()));
    const customs = catalogPrefs.customCategories
      .filter((c) => !builtInSet.has(c.toLowerCase()))
      .map((c) => ({ value: c, label: c, subtitle: 'Custom Category' }));
    return [...customs, ...builtIn];
  }, [catalogPrefs.customCategories]);

  const brandOptions: SearchableOption[] = useMemo(() => {
    const shopMap = new Map<string, string>();
    for (const b of brands) {
      shopMap.set(b.name.trim().toLowerCase(), b.name.trim());
    }
    const out: SearchableOption[] = brands.map((b) => ({
      value: b.name,
      label: b.name,
      badge: 'Shop Brand',
    }));
    for (const def of DEFAULT_CLOTHING_BRANDS) {
      if (!shopMap.has(def.toLowerCase())) {
        out.push({ value: def, label: def, badge: 'Catalog' });
      }
    }
    return out;
  }, [brands]);

  const qualityOptions: SearchableOption[] = useMemo(() => {
    const combined = Array.from(new Set([...catalogPrefs.customQualities, ...DEFAULT_CLOTHING_QUALITIES]));
    return combined.map((q) => ({ value: q, label: q }));
  }, [catalogPrefs.customQualities]);

  const sizeOptions: SearchableOption[] = useMemo(() => {
    const recommended = category
      ? getRecommendedSizesForCategory(category, catalogPrefs.customSizes)
      : [...catalogPrefs.customSizes, ...ALL_DEFAULT_SIZES];
    const combined = Array.from(new Set([...recommended, ...ALL_DEFAULT_SIZES, ...catalogPrefs.customSizes]));
    return combined.map((s) => ({ value: s, label: s }));
  }, [category, catalogPrefs.customSizes]);

  const designOptions: SearchableOption[] = useMemo(() => {
    const combined = Array.from(new Set([...catalogPrefs.customDesigns, ...DEFAULT_DESIGNS]));
    return combined.map((d) => ({ value: d, label: d }));
  }, [catalogPrefs.customDesigns]);

  if (!open) return null;

  const handleCategoryChange = (nextCat: string) => {
    setCategory(nextCat);
    if (nextCat) {
      setUnit(getDefaultUnitForCategory(nextCat));
      setSeason(getDefaultSeasonForCategory(nextCat));
    }
  };

  const resetAndClose = () => {
    setName('');
    setUrduName('');
    setCategory('');
    setSubcategory('');
    setSubSubcategory('');
    setMaterial('');
    setBrandName('');
    setQuality('');
    setSize('');
    setColor('');
    setColorShade('');
    setSecondaryColors([]);
    setColorPattern('');
    setColorCode('');
    setDesign('');
    setUnit('Piece');
    setSeason('All Season');
    setPurchasePrice(0);
    setSellingPrice(0);
    setWholesalePrice(0);
    setBarcode('');
    onClose();
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !category.trim()) {
      onNotify(
        lang === 'ur' ? 'پروڈکٹ کا نام اور کیٹیگری لازمی ہے' : 'Product Name and Category are required.',
        'error'
      );
      return;
    }

    setSaving(true);
    try {
      // Save brand to shop Brands directory only if explicitly entered by user
      if (brandName.trim()) {
        const existsBrand = brands.some((b) => b.name.trim().toLowerCase() === brandName.trim().toLowerCase());
        if (!existsBrand) {
          await upsertBrandInShop(user.shopId, user, brandName.trim(), '').catch(() => {});
        }
      }

      const saved = await upsertCatalogProductTemplateInShop(user.shopId, user, {
        name: name.trim(),
        urdu_name: urduName.trim(),
        category: category.trim(),
        subcategory: subcategory.trim(),
        sub_subcategory: subSubcategory.trim(),
        material: material.trim(),
        default_brand: brandName.trim(),
        default_quality: quality.trim(),
        default_size: size.trim(),
        default_color: color.trim(),
        default_color_shade: colorShade.trim(),
        default_color_pattern: colorPattern.trim(),
        default_design: design.trim(),
        default_unit: unit.trim() || 'Piece',
        default_season: season,
        default_purchase_price: canViewCost ? Number(purchasePrice || 0) : 0,
        default_selling_price: Number(sellingPrice || 0),
        default_wholesale_price: Number(wholesalePrice || 0),
        barcode: barcode.trim(),
      });

      onNotify(
        lang === 'ur'
          ? 'پروڈکٹ کیٹلاگ میں محفوظ ہو گئی (اسٹاک میں شامل نہیں کی گئی)'
          : 'Saved to Product Catalog only (actual shop stock remains separate)'
      );
      onSaved(saved);
      resetAndClose();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to save catalog product', 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/55 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-3xl max-h-[92vh] overflow-y-auto">
        <div className="bg-[#10182D] px-6 py-4 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <BookOpen className="w-5 h-5 text-[#D6AF37]" />
            <div>
              <h3 className="font-display text-base font-bold text-[#D6AF37]">
                {t(lang, 'addNewProductCatalog')} ({t(lang, 'productCatalogLabel')})
              </h3>
              <p className="text-[11px] text-slate-300">
                {lang === 'ur'
                  ? 'یہ صرف کیٹلاگ میں شامل ہوگی؛ جب تک آپ اسٹاک نہ ڈالیں دکان کے اسٹاک میں شامل نہیں ہوگی۔'
                  : 'Adds product template to your reusable catalog only — does not alter actual shop stock quantities.'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={resetAndClose}
            className="p-1 text-slate-300 hover:text-white cursor-pointer"
            aria-label="Close"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 text-xs">
          <div className="sm:col-span-2">
            <label className="block font-medium text-slate-700 mb-1">
              {t(lang, 'productName')} (English) <span className="text-rose-600">*</span>
            </label>
            <input
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g., Mens Cotton Kurta, Bridal Blouse 45, Wool Socks..."
              className="w-full h-10 px-3 rounded-lg border border-slate-300 focus:outline-none focus:border-[#10182D]"
            />
          </div>

          <div>
            <label className="block font-medium text-slate-700 mb-1">Urdu Name / اردو نام (Optional)</label>
            <input
              value={urduName}
              onChange={(e) => setUrduName(e.target.value)}
              placeholder="مثال: مردانہ کاٹن کرتہ"
              className="w-full h-10 px-3 rounded-lg border border-slate-300 focus:outline-none focus:border-[#10182D]"
            />
          </div>

          <SearchableSelect
            label={t(lang, 'category')}
            required
            value={category}
            onChange={handleCategoryChange}
            options={categoryOptions}
            placeholder="Select or add category..."
            allowCustom
            customActionLabel="Add custom category:"
            onAddCustom={(val) => addCustomCatalogOptionInShop(user.shopId, user, 'customCategories', val)}
          />

          <div>
            <label className="block font-medium text-slate-700 mb-1">Subcategory (Optional)</label>
            <input
              value={subcategory}
              onChange={(e) => setSubcategory(e.target.value)}
              placeholder="e.g., Men's Apparel, Winter Collection..."
              className="w-full h-10 px-3 rounded-lg border border-slate-300 focus:outline-none focus:border-[#10182D]"
            />
          </div>

          <div>
            <label className="block font-medium text-slate-700 mb-1">Sub-Subcategory / Style (Optional)</label>
            <input
              value={subSubcategory}
              onChange={(e) => setSubSubcategory(e.target.value)}
              placeholder="e.g., Full Sleeve, Unstitched Thaan..."
              className="w-full h-10 px-3 rounded-lg border border-slate-300 focus:outline-none focus:border-[#10182D]"
            />
          </div>

          <div>
            <label className="block font-medium text-slate-700 mb-1">Material / Fabric Type (Optional)</label>
            <input
              value={material}
              onChange={(e) => setMaterial(e.target.value)}
              placeholder="e.g., 100% Cotton, Wash & Wear, Merino Wool..."
              className="w-full h-10 px-3 rounded-lg border border-slate-300 focus:outline-none focus:border-[#10182D]"
            />
          </div>

          <SearchableSelect
            label={`${t(lang, 'brand')} (Optional — Never auto-assigned)`}
            value={brandName}
            onChange={setBrandName}
            options={brandOptions}
            placeholder="Leave empty or select brand..."
            allowCustom
            customActionLabel="Add brand:"
          />

          <SearchableSelect
            label={t(lang, 'quality')}
            value={quality}
            onChange={setQuality}
            options={qualityOptions}
            placeholder="Select or add quality..."
            allowCustom
            customActionLabel="Add quality:"
            onAddCustom={(val) => addCustomCatalogOptionInShop(user.shopId, user, 'customQualities', val)}
          />

          <SearchableSelect
            label={t(lang, 'size')}
            value={size}
            onChange={setSize}
            options={sizeOptions}
            placeholder="Select or add size..."
            allowCustom
            customActionLabel="Add custom size:"
            onAddCustom={(val) => addCustomCatalogOptionInShop(user.shopId, user, 'customSizes', val)}
          />

          <div className="sm:col-span-2 lg:col-span-3">
            <UniversalColorPicker
              label={t(lang, 'color')}
              category={category}
              primaryColor={color}
              colorShade={colorShade}
              secondaryColors={secondaryColors}
              colorPattern={colorPattern}
              colorCode={colorCode}
              customColors={catalogColors}
              legacyCustomColors={catalogPrefs.customColors}
              onChange={(next) => {
                setColor(next.color);
                setColorShade(next.color_shade);
                setSecondaryColors(next.secondary_colors);
                setColorPattern(next.color_pattern);
                setColorCode(next.color_code);
              }}
              onAddCustomColor={(val) => addCustomCatalogOptionInShop(user.shopId, user, 'customColors', val)}
              compact
            />
          </div>

          <SearchableSelect
            label={t(lang, 'design')}
            value={design}
            onChange={setDesign}
            options={designOptions}
            placeholder="Select or add design..."
            allowCustom
            customActionLabel="Add custom design:"
            onAddCustom={(val) => addCustomCatalogOptionInShop(user.shopId, user, 'customDesigns', val)}
          />

          <div>
            <label className="block font-medium text-slate-700 mb-1">{t(lang, 'unit')}</label>
            <select
              value={unit}
              onChange={(e) => setUnit(e.target.value)}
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
            <label className="block font-medium text-slate-700 mb-1">{t(lang, 'season')}</label>
            <select
              value={season}
              onChange={(e) => setSeason(e.target.value as ProductSeason)}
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
            <label className="block font-medium text-slate-700 mb-1">{t(lang, 'barcode')} (Optional)</label>
            <input
              value={barcode}
              onChange={(e) => setBarcode(e.target.value)}
              placeholder="Scan or enter barcode"
              className="w-full h-10 px-3 rounded-lg border border-slate-300 font-mono"
            />
          </div>

          {canViewCost && (
            <div>
              <label className="block font-medium text-slate-700 mb-1">{t(lang, 'purchasePrice')} (PKR)</label>
              <input
                type="number"
                min={0}
                step="0.01"
                value={purchasePrice}
                onChange={(e) => setPurchasePrice(Math.max(0, Number(e.target.value)))}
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
              value={sellingPrice}
              onChange={(e) => setSellingPrice(Math.max(0, Number(e.target.value)))}
              className="w-full h-10 px-3 rounded-lg border border-slate-300 tabular-nums"
            />
          </div>

          <div>
            <label className="block font-medium text-slate-700 mb-1">{t(lang, 'wholesalePrice')} (PKR)</label>
            <input
              type="number"
              min={0}
              step="0.01"
              value={wholesalePrice}
              onChange={(e) => setWholesalePrice(Math.max(0, Number(e.target.value)))}
              className="w-full h-10 px-3 rounded-lg border border-slate-300 tabular-nums"
            />
          </div>

          <div className="sm:col-span-2 lg:col-span-3 flex items-center justify-end gap-2 pt-3 border-t border-slate-200">
            <button
              type="button"
              onClick={resetAndClose}
              className="h-10 px-4 rounded-lg border border-slate-300 text-slate-700 font-medium cursor-pointer"
            >
              {t(lang, 'cancel')}
            </button>
            <button
              type="submit"
              disabled={saving}
              className="h-10 px-5 rounded-lg bg-[#10182D] hover:bg-[#182342] text-[#D6AF37] font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
            >
              <Plus className="w-4 h-4" />
              <span>{saving ? t(lang, 'loading') : t(lang, 'save')}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
