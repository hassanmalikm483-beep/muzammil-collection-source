import { useMemo, useState, type FormEvent } from 'react';
import {
  Ban,
  CheckCircle2,
  Download,
  Edit3,
  FileSpreadsheet,
  FolderTree,
  Plus,
  RotateCcw,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import {
  CLOTHING_CATEGORIES,
  MAIN_CATEGORY_GROUPS,
  PRODUCT_SEASONS,
  PRODUCT_UNITS,
  resolveMainGroupForCategory,
} from '../lib/clothingCatalog';
import {
  addCustomCatalogOptionInShop,
  deleteCustomCatalogCategoryNodeInShop,
  toggleCatalogCategoryDisabledInShop,
  upsertCatalogCategoryNodeInShop,
} from '../lib/firebaseStoreOps';
import { getLanguageDirection } from '../lib/worldLanguages';
import {
  exportCatalogHierarchyExcel,
  exportCatalogHierarchyPDF,
  type CatalogExportRow,
} from '../lib/exportUtils';
import type {
  CatalogCategoryLevel,
  CatalogCategoryNode,
  Language,
  Product,
  ProductSeason,
  User,
} from '../types';

interface CategoryManagementModalProps {
  open: boolean;
  onClose: () => void;
  lang: Language;
  user: User;
  shopName?: string;
  customNodes: CatalogCategoryNode[];
  products: Product[];
  onNotify: (msg: string, type?: 'success' | 'error') => void;
}

interface UnifiedCategoryRow {
  id: string;
  level: CatalogCategoryLevel;
  mainCategory: string;
  subcategory: string;
  subSubcategory: string;
  name: string;
  urduName: string;
  parentName: string;
  defaultUnit: string;
  defaultSeason: ProductSeason;
  isCustom: boolean;
  disabled: boolean;
  productCount: number;
  customNode?: CatalogCategoryNode;
}

const PAGE_SIZE = 40;

export function CategoryManagementModal({
  open,
  onClose,
  lang,
  user,
  shopName,
  customNodes,
  products,
  onNotify,
}: CategoryManagementModalProps) {
  const isUr = lang === 'ur';

  const [searchQuery, setSearchQuery] = useState('');
  const [levelFilter, setLevelFilter] = useState<'all' | CatalogCategoryLevel>('all');
  const [mainGroupFilter, setMainGroupFilter] = useState('all');
  const [showDisabled, setShowDisabled] = useState(true);
  const [visibleLimit, setVisibleLimit] = useState(PAGE_SIZE);

  // Add / Edit Form State
  const [editingNode, setEditingNode] = useState<CatalogCategoryNode | null>(null);
  const [formLevel, setFormLevel] = useState<CatalogCategoryLevel>('main');
  const [formName, setFormName] = useState('');
  const [formUrduName, setFormUrduName] = useState('');
  const [formParentName, setFormParentName] = useState('');
  const [formUnit, setFormUnit] = useState('Piece');
  const [formSeason, setFormSeason] = useState<ProductSeason>('All Season');
  const [saving, setSaving] = useState(false);

  const countByCategory = useMemo(() => {
    const map = new Map<string, number>();
    for (const p of products) {
      const cat = (p.category || '').trim().toLowerCase();
      if (cat) map.set(cat, (map.get(cat) || 0) + 1);
      const sub = (p.subcategory || '').trim().toLowerCase();
      if (sub) map.set(sub, (map.get(sub) || 0) + 1);
      const subSub = (p.sub_subcategory || '').trim().toLowerCase();
      if (subSub) map.set(subSub, (map.get(subSub) || 0) + 1);
    }
    return map;
  }, [products]);

  const unifiedRows: UnifiedCategoryRow[] = useMemo(() => {
    const rows: UnifiedCategoryRow[] = [];

    // 1. Built-in Main Groups
    for (const grp of MAIN_CATEGORY_GROUPS) {
      rows.push({
        id: grp.id,
        level: 'main',
        mainCategory: grp.name,
        subcategory: '',
        subSubcategory: '',
        name: grp.name,
        urduName: grp.urduName,
        parentName: '',
        defaultUnit: 'Piece',
        defaultSeason: 'All Season',
        isCustom: false,
        disabled: false,
        productCount: countByCategory.get(grp.name.toLowerCase()) || 0,
      });
    }

    // 2. Built-in Categories (as Subcategories / Master Categories) & Base Product Types
    for (const cat of CLOTHING_CATEGORIES) {
      const mainGrp = resolveMainGroupForCategory(cat.name);
      rows.push({
        id: cat.id,
        level: 'subcategory',
        mainCategory: mainGrp,
        subcategory: cat.name,
        subSubcategory: '',
        name: cat.name,
        urduName: cat.urduName,
        parentName: mainGrp,
        defaultUnit: cat.defaultUnit,
        defaultSeason: cat.defaultSeason,
        isCustom: false,
        disabled: false,
        productCount: countByCategory.get(cat.name.toLowerCase()) || 0,
      });

      for (let i = 0; i < cat.baseProducts.length; i++) {
        const bp = cat.baseProducts[i];
        rows.push({
          id: `${cat.id}_pt_${i}`,
          level: 'product_type',
          mainCategory: mainGrp,
          subcategory: cat.name,
          subSubcategory: bp.en,
          name: bp.en,
          urduName: bp.ur,
          parentName: cat.name,
          defaultUnit: bp.unit || cat.defaultUnit,
          defaultSeason: bp.season || cat.defaultSeason,
          isCustom: false,
          disabled: false,
          productCount: 0,
        });
      }
    }

    // 3. Shop Custom Hierarchical Category Nodes (unlimited add/rename/disable/restore)
    for (const node of customNodes) {
      rows.push({
        id: node.id,
        level: node.level,
        mainCategory: node.level === 'main' ? node.name : node.parentName || 'Custom Hierarchy',
        subcategory: node.level === 'subcategory' ? node.name : node.parentName || '',
        subSubcategory: node.level === 'sub_subcategory' || node.level === 'product_type' ? node.name : '',
        name: node.name,
        urduName: node.urduName || '',
        parentName: node.parentName || '',
        defaultUnit: node.defaultUnit || 'Piece',
        defaultSeason: node.defaultSeason || 'All Season',
        isCustom: true,
        disabled: Boolean(node.disabled),
        productCount: countByCategory.get(node.name.toLowerCase()) || 0,
        customNode: node,
      });
    }

    return rows;
  }, [countByCategory, customNodes]);

  const filteredRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return unifiedRows.filter((r) => {
      if (!showDisabled && r.disabled) return false;
      if (levelFilter !== 'all' && r.level !== levelFilter) return false;
      if (mainGroupFilter !== 'all' && r.mainCategory !== mainGroupFilter) return false;
      if (!q) return true;
      const hay = `${r.name} ${r.urduName} ${r.mainCategory} ${r.subcategory} ${r.parentName}`.toLowerCase();
      return hay.includes(q);
    });
  }, [levelFilter, mainGroupFilter, searchQuery, showDisabled, unifiedRows]);

  const visibleRows = useMemo(() => filteredRows.slice(0, visibleLimit), [filteredRows, visibleLimit]);

  const mainGroupChoices = useMemo(() => {
    const customs = customNodes.filter((n) => n.level === 'main' && !n.disabled).map((n) => n.name);
    return Array.from(new Set([...MAIN_CATEGORY_GROUPS.map((g) => g.name), ...customs]));
  }, [customNodes]);

  const parentChoices = useMemo(() => {
    if (formLevel === 'main') return [];
    if (formLevel === 'subcategory') return mainGroupChoices;
    const catNames = CLOTHING_CATEGORIES.map((c) => c.name);
    const customSubs = customNodes
      .filter((n) => (n.level === 'subcategory' || n.level === 'sub_subcategory') && !n.disabled)
      .map((n) => n.name);
    return Array.from(new Set([...catNames, ...customSubs]));
  }, [customNodes, formLevel, mainGroupChoices]);

  if (!open) return null;

  const resetForm = () => {
    setEditingNode(null);
    setFormName('');
    setFormUrduName('');
    setFormParentName('');
    setFormUnit('Piece');
    setFormSeason('All Season');
  };

  const startEditNode = (node: CatalogCategoryNode) => {
    setEditingNode(node);
    setFormLevel(node.level);
    setFormName(node.name);
    setFormUrduName(node.urduName || '');
    setFormParentName(node.parentName || '');
    setFormUnit(node.defaultUnit || 'Piece');
    setFormSeason(node.defaultSeason || 'All Season');
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const cleanName = formName.trim();
    if (!cleanName) {
      onNotify(isUr ? 'کیٹیگری کا نام درج کریں' : 'Category name is required.', 'error');
      return;
    }

    // Prevent duplicating built-in names at same level
    const builtInDuplicate = unifiedRows.some(
      (r) =>
        !r.isCustom &&
        r.level === formLevel &&
        r.name.trim().toLowerCase() === cleanName.toLowerCase() &&
        r.parentName.trim().toLowerCase() === formParentName.trim().toLowerCase()
    );
    if (!editingNode && builtInDuplicate) {
      onNotify(
        isUr ? `"${cleanName}" پہلے سے موجود ہے۔` : `Duplicate blocked: "${cleanName}" already exists in built-in catalog.`,
        'error'
      );
      return;
    }

    setSaving(true);
    try {
      await upsertCatalogCategoryNodeInShop(user.shopId, user, {
        id: editingNode?.id,
        name: cleanName,
        urduName: formUrduName.trim(),
        level: formLevel,
        parentName: formParentName.trim(),
        defaultUnit: formUnit,
        defaultSeason: formSeason,
        disabled: editingNode?.disabled || false,
      });

      // Also sync top-level custom categories to ShopCatalogPreferences for dropdown compatibility
      if (formLevel === 'main' || formLevel === 'subcategory') {
        await addCustomCatalogOptionInShop(user.shopId, user, 'customCategories', cleanName).catch(() => {});
      }

      onNotify(
        editingNode
          ? isUr
            ? 'کیٹیگری اپڈیٹ ہو گئی (موجودہ اسٹاک محفوظ ہے)'
            : `Updated "${cleanName}" (existing inventory preserved).`
          : isUr
          ? 'نئی کیٹیگری کامیابی سے شامل ہو گئی'
          : `Added "${cleanName}" to catalog hierarchy.`,
        'success'
      );
      resetForm();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to save category.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleDisable = async (node: CatalogCategoryNode) => {
    try {
      await toggleCatalogCategoryDisabledInShop(user.shopId, user, node.id, !node.disabled);
      onNotify(
        !node.disabled
          ? `Disabled "${node.name}" from new dropdowns without affecting existing stock.`
          : `Restored "${node.name}" in catalog.`,
        'success'
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Action failed.', 'error');
    }
  };

  const handleDeleteNode = async (row: UnifiedCategoryRow) => {
    if (!row.customNode) return;
    if (row.productCount > 0) {
      onNotify(
        `Cannot delete "${row.name}" while ${row.productCount} stock item(s) reference it. Disable it instead to hide from new selections safely.`,
        'error'
      );
      return;
    }
    try {
      await deleteCustomCatalogCategoryNodeInShop(user.shopId, user, row.customNode.id);
      onNotify(`Removed custom category "${row.name}".`, 'success');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Delete failed.', 'error');
    }
  };

  const buildExportRows = (): CatalogExportRow[] =>
    filteredRows.map((r) => ({
      level: r.level,
      mainCategory: r.mainCategory,
      subcategory: r.subcategory,
      subSubcategory: r.subSubcategory,
      name: r.name,
      urduName: r.urduName,
      unit: r.defaultUnit,
      season: r.defaultSeason,
      status: r.disabled ? 'Disabled' : 'Active',
    }));

  return (
    <div className="fixed inset-0 z-50 bg-black/65 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4">
      <div
        dir={getLanguageDirection(lang)}
        className="bg-white rounded-2xl border border-[#D4AF37]/60 shadow-2xl w-full max-w-6xl max-h-[92vh] flex flex-col overflow-hidden"
      >
        {/* Header */}
        <div className="bg-[#080A0F] px-5 py-4 flex flex-wrap items-center justify-between gap-3 border-b border-[#D4AF37]/30 shrink-0">
          <div className="flex items-center gap-2.5">
            <FolderTree className="w-5 h-5 text-[#D4AF37]" />
            <div>
              <h3 className="text-base font-bold text-[#D4AF37]">
                {isUr
                  ? 'ماسٹر کیٹلاگ اور لامحدود کیٹیگری مینجمنٹ'
                  : 'Unlimited Hierarchical Catalog & Category Management'}
              </h3>
              <p className="text-[11px] text-slate-300">
                {isUr
                  ? 'مین کیٹیگری -> ذیلی کیٹیگری -> مزید قسم -> پروڈکٹ ٹائپ شامل/ترمیم/غیر فعال کریں۔ موجودہ اسٹاک ہمیشہ محفوظ رہتا ہے۔'
                  : 'Main Category -> Subcategory -> Sub-Subcategory -> Product Type. No fixed limit. Built-in items do not auto-create inventory.'}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => exportCatalogHierarchyExcel(buildExportRows(), shopName)}
              className="h-8 px-3 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              <span>Export Excel</span>
            </button>
            <button
              type="button"
              onClick={() => exportCatalogHierarchyPDF(buildExportRows(), shopName)}
              className="h-8 px-3 rounded-lg bg-[#D4AF37] hover:bg-[#E5C158] text-[#080A0F] text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export PDF</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg text-slate-300 hover:text-white cursor-pointer"
              aria-label="Close"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
          {/* Add / Edit Category Hierarchy Form */}
          <form
            onSubmit={handleSubmit}
            className="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-3 text-xs"
          >
            <div className="flex items-center justify-between">
              <span className="font-bold text-slate-900">
                {editingNode
                  ? `Editing Custom Node: ${editingNode.name}`
                  : isUr
                  ? 'نئی کیٹیگری / ذیلی کیٹیگری / پروڈکٹ قسم شامل کریں'
                  : 'Add Unlimited Main Category, Subcategory, Sub-Subcategory or Product Type'}
              </span>
              {editingNode && (
                <button
                  type="button"
                  onClick={resetForm}
                  className="text-xs font-semibold text-rose-600 hover:underline cursor-pointer"
                >
                  Cancel Edit
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2.5">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Hierarchy Level *</label>
                <select
                  value={formLevel}
                  onChange={(e) => {
                    setFormLevel(e.target.value as CatalogCategoryLevel);
                    setFormParentName('');
                  }}
                  className="w-full h-9 px-2.5 rounded-lg border border-slate-300 bg-white font-semibold"
                >
                  <option value="main">Main Category</option>
                  <option value="subcategory">Subcategory</option>
                  <option value="sub_subcategory">Sub-Subcategory</option>
                  <option value="product_type">Product Type</option>
                </select>
              </div>

              {formLevel !== 'main' && (
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Parent Category</label>
                  <select
                    value={formParentName}
                    onChange={(e) => setFormParentName(e.target.value)}
                    className="w-full h-9 px-2.5 rounded-lg border border-slate-300 bg-white"
                  >
                    <option value="">-- Optional / Root --</option>
                    {parentChoices.map((p) => (
                      <option key={p} value={p}>
                        {p}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div>
                <label className="block font-semibold text-slate-700 mb-1">Name (English) *</label>
                <input
                  type="text"
                  required
                  value={formName}
                  onChange={(e) => setFormName(e.target.value)}
                  placeholder="e.g. Boski 8-Pound, Silk Suits..."
                  className="w-full h-9 px-2.5 rounded-lg border border-slate-300 bg-white"
                />
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">Urdu Name (Optional)</label>
                <input
                  type="text"
                  dir="rtl"
                  value={formUrduName}
                  onChange={(e) => setFormUrduName(e.target.value)}
                  placeholder="اردو نام..."
                  className="w-full h-9 px-2.5 rounded-lg border border-slate-300 bg-white"
                />
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">Default Unit</label>
                <select
                  value={formUnit}
                  onChange={(e) => setFormUnit(e.target.value)}
                  className="w-full h-9 px-2.5 rounded-lg border border-slate-300 bg-white"
                >
                  {PRODUCT_UNITS.map((u) => (
                    <option key={u} value={u}>
                      {u}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex items-end gap-2">
                <div className="flex-1">
                  <label className="block font-semibold text-slate-700 mb-1">Season</label>
                  <select
                    value={formSeason}
                    onChange={(e) => setFormSeason(e.target.value as ProductSeason)}
                    className="w-full h-9 px-2 rounded-lg border border-slate-300 bg-white"
                  >
                    {PRODUCT_SEASONS.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>
                </div>
                <button
                  type="submit"
                  disabled={saving}
                  className="h-9 px-3.5 rounded-lg bg-[#080A0F] hover:bg-slate-800 text-[#D4AF37] font-bold inline-flex items-center gap-1 cursor-pointer shrink-0 disabled:opacity-60"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>{saving ? '...' : editingNode ? 'Update' : 'Add'}</span>
                </button>
              </div>
            </div>
          </form>

          {/* Search & Hierarchy Filters */}
          <div className="flex flex-wrap items-center gap-2.5 text-xs">
            <div className="relative flex-1 min-w-[220px]">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute start-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setVisibleLimit(PAGE_SIZE);
                }}
                placeholder={isUr ? 'انگریزی یا اردو نام سے تلاش کریں...' : 'Search categories, subcategories or Urdu names...'}
                className="w-full h-9 ps-8 pe-3 rounded-lg border border-slate-300"
              />
            </div>

            <select
              value={levelFilter}
              onChange={(e) => {
                setLevelFilter(e.target.value as 'all' | CatalogCategoryLevel);
                setVisibleLimit(PAGE_SIZE);
              }}
              className="h-9 px-3 rounded-lg border border-slate-300 bg-white font-semibold"
            >
              <option value="all">All Levels ({unifiedRows.length})</option>
              <option value="main">Main Categories</option>
              <option value="subcategory">Subcategories</option>
              <option value="sub_subcategory">Sub-Subcategories</option>
              <option value="product_type">Product Types</option>
            </select>

            <select
              value={mainGroupFilter}
              onChange={(e) => {
                setMainGroupFilter(e.target.value);
                setVisibleLimit(PAGE_SIZE);
              }}
              className="h-9 px-3 rounded-lg border border-slate-300 bg-white font-semibold"
            >
              <option value="all">All Main Domains</option>
              {mainGroupChoices.map((g) => (
                <option key={g} value={g}>
                  {g}
                </option>
              ))}
            </select>

            <label className="inline-flex items-center gap-1.5 font-semibold text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={showDisabled}
                onChange={(e) => setShowDisabled(e.target.checked)}
                className="w-4 h-4 accent-[#080A0F]"
              />
              <span>Show Disabled</span>
            </label>
          </div>

          {/* Paginated Hierarchical Directory Table */}
          <div className="border border-slate-200 rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-start">
                <thead className="bg-slate-900 text-[#D4AF37] text-[11px] uppercase">
                  <tr>
                    <th className="py-2.5 px-3">Name / Urdu</th>
                    <th className="py-2.5 px-3">Level &amp; Parent</th>
                    <th className="py-2.5 px-3">Unit &amp; Season</th>
                    <th className="py-2.5 px-3">Stock Items</th>
                    <th className="py-2.5 px-3">Source / Status</th>
                    <th className="py-2.5 px-3 text-end">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {visibleRows.map((row) => (
                    <tr key={row.id} className={row.disabled ? 'bg-slate-100/80 opacity-65' : 'hover:bg-slate-50'}>
                      <td className="py-2.5 px-3">
                        <div className="font-bold text-slate-900">{row.name}</div>
                        {row.urduName && (
                          <div className="text-[11px] text-slate-600" dir="rtl">
                            {row.urduName}
                          </div>
                        )}
                      </td>
                      <td className="py-2.5 px-3">
                        <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-800 text-[10px] font-bold uppercase">
                          {row.level.replace(/_/g, ' ')}
                        </span>
                        {row.parentName && (
                          <div className="text-[11px] text-slate-500 mt-0.5">under {row.parentName}</div>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-slate-700">
                        <div>{row.defaultUnit}</div>
                        <div className="text-[11px] text-slate-500">{row.defaultSeason}</div>
                      </td>
                      <td className="py-2.5 px-3 tabular-nums font-semibold text-slate-800">
                        {row.productCount}
                      </td>
                      <td className="py-2.5 px-3">
                        <span
                          className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                            row.disabled
                              ? 'bg-rose-100 text-rose-800'
                              : row.isCustom
                              ? 'bg-amber-100 text-amber-900'
                              : 'bg-emerald-100 text-emerald-800'
                          }`}
                        >
                          {row.disabled ? 'Disabled' : row.isCustom ? 'Custom' : 'Built-in'}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 text-end">
                        {row.customNode ? (
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => startEditNode(row.customNode!)}
                              className="p-1.5 rounded border border-slate-200 hover:bg-slate-100 text-slate-700 cursor-pointer"
                              title="Edit / Rename"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleToggleDisable(row.customNode!)}
                              className="p-1.5 rounded border border-slate-200 hover:bg-amber-50 text-amber-700 cursor-pointer"
                              title={row.disabled ? 'Restore Category' : 'Disable Category (Preserves Stock)'}
                            >
                              {row.disabled ? <RotateCcw className="w-3.5 h-3.5" /> : <Ban className="w-3.5 h-3.5" />}
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleDeleteNode(row)}
                              className="p-1.5 rounded border border-rose-200 hover:bg-rose-50 text-rose-600 cursor-pointer"
                              title="Delete unused custom node"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-[11px] text-emerald-700 font-semibold">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            Protected Core
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {filteredRows.length > visibleLimit && (
              <div className="p-3 bg-slate-50 border-t border-slate-200 flex items-center justify-between text-xs">
                <span className="text-slate-600">
                  Showing {visibleRows.length} of {filteredRows.length} entries
                </span>
                <button
                  type="button"
                  onClick={() => setVisibleLimit((v) => v + PAGE_SIZE)}
                  className="px-4 py-1.5 rounded-lg bg-[#080A0F] text-[#D4AF37] font-bold cursor-pointer"
                >
                  Load {Math.min(PAGE_SIZE, filteredRows.length - visibleLimit)} More
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
