import { useMemo, useState, type FormEvent } from 'react';
import {
  Ban,
  CheckCircle2,
  Edit3,
  Palette,
  Plus,
  RotateCcw,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import {
  ALL_COLOR_ENTRIES,
  COLOR_MASTER_GROUPS,
  COLOR_SHADE_TONES,
} from '../lib/colorMaster';
import {
  addCustomCatalogOptionInShop,
  deleteCustomCatalogColorInShop,
  toggleCatalogColorDisabledInShop,
  upsertCatalogColorInShop,
} from '../lib/firebaseStoreOps';
import { getLanguageDirection } from '../lib/worldLanguages';
import type {
  CatalogColorItem,
  ColorShadeTone,
  Language,
  Product,
  User,
} from '../types';

interface ColorManagementModalProps {
  open: boolean;
  onClose: () => void;
  lang: Language;
  user: User;
  customColors: CatalogColorItem[];
  products: Product[];
  onNotify: (msg: string, type?: 'success' | 'error') => void;
}

interface UnifiedColorRow {
  id: string;
  name: string;
  urduName: string;
  group: string;
  shadeTone: ColorShadeTone;
  hexCode: string;
  colorCode: string;
  isCustom: boolean;
  disabled: boolean;
  stockCount: number;
  customItem?: CatalogColorItem;
}

const PAGE_SIZE = 50;

export function ColorManagementModal({
  open,
  onClose,
  lang,
  user,
  customColors,
  products,
  onNotify,
}: ColorManagementModalProps) {
  const isUr = lang === 'ur';

  const [searchQuery, setSearchQuery] = useState('');
  const [groupFilter, setGroupFilter] = useState('all');
  const [toneFilter, setToneFilter] = useState<'all' | ColorShadeTone>('all');
  const [showDisabled, setShowDisabled] = useState(true);
  const [visibleLimit, setVisibleLimit] = useState(PAGE_SIZE);

  // Add / Edit Color Form State
  const [editingItem, setEditingItem] = useState<CatalogColorItem | null>(null);
  const [formName, setFormName] = useState('');
  const [formUrduName, setFormUrduName] = useState('');
  const [formGroup, setFormGroup] = useState('Custom Shop Shades');
  const [formTone, setFormTone] = useState<ColorShadeTone>('Custom');
  const [formHex, setFormHex] = useState('#D4AF37');
  const [formColorCode, setFormColorCode] = useState('');
  const [saving, setSaving] = useState(false);

  const stockCountByColor = useMemo(() => {
    const map = new Map<string, number>();
    for (const p of products) {
      const primary = (p.color || '').trim().toLowerCase();
      if (primary) map.set(primary, (map.get(primary) || 0) + 1);
      if (Array.isArray(p.secondary_colors)) {
        for (const sc of p.secondary_colors) {
          const clean = String(sc || '').trim().toLowerCase();
          if (clean && clean !== primary) {
            map.set(clean, (map.get(clean) || 0) + 1);
          }
        }
      }
    }
    return map;
  }, [products]);

  const unifiedRows: UnifiedColorRow[] = useMemo(() => {
    const customById = new Map<string, CatalogColorItem>();
    const customByName = new Map<string, CatalogColorItem>();
    for (const c of customColors) {
      customById.set(c.id, c);
      customByName.set(c.name.trim().toLowerCase(), c);
    }

    const rows: UnifiedColorRow[] = [];
    const seenIds = new Set<string>();

    // 1. All 12 built-in groups (190+ distinct shades)
    for (const entry of ALL_COLOR_ENTRIES) {
      const override =
        customById.get(entry.id) || customByName.get(entry.name.trim().toLowerCase());
      if (override) seenIds.add(override.id);
      rows.push({
        id: entry.id,
        name: override?.name || entry.name,
        urduName: override?.urduName || entry.urduName,
        group: override?.group || entry.group,
        shadeTone: override?.shadeTone || entry.shadeTone,
        hexCode: override?.hexCode || entry.hexCode,
        colorCode: override?.colorCode || '',
        isCustom: false,
        disabled: Boolean(override?.disabled),
        stockCount: stockCountByColor.get(entry.name.trim().toLowerCase()) || 0,
        customItem: override,
      });
    }

    // 2. Unlimited shop custom colors/shades
    for (const c of customColors) {
      if (seenIds.has(c.id)) continue;
      rows.unshift({
        id: c.id,
        name: c.name,
        urduName: c.urduName || '',
        group: c.group || 'Custom Shop Shades',
        shadeTone: c.shadeTone || 'Custom',
        hexCode: c.hexCode || '#D4AF37',
        colorCode: c.colorCode || '',
        isCustom: c.isCustom !== false,
        disabled: Boolean(c.disabled),
        stockCount: stockCountByColor.get(c.name.trim().toLowerCase()) || 0,
        customItem: c,
      });
    }

    return rows;
  }, [customColors, stockCountByColor]);

  const filteredRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return unifiedRows.filter((r) => {
      if (!showDisabled && r.disabled) return false;
      if (groupFilter !== 'all' && r.group !== groupFilter) return false;
      if (toneFilter !== 'all' && r.shadeTone !== toneFilter) return false;
      if (!q) return true;
      const hay = `${r.name} ${r.urduName} ${r.group} ${r.shadeTone} ${r.colorCode}`.toLowerCase();
      return hay.includes(q);
    });
  }, [groupFilter, searchQuery, showDisabled, toneFilter, unifiedRows]);

  const visibleRows = useMemo(() => filteredRows.slice(0, visibleLimit), [filteredRows, visibleLimit]);

  const groupChoices = useMemo(
    () => [
      'Custom Shop Shades',
      ...COLOR_MASTER_GROUPS.map((g) => g.title),
    ],
    []
  );

  if (!open) return null;

  const resetForm = () => {
    setEditingItem(null);
    setFormName('');
    setFormUrduName('');
    setFormGroup('Custom Shop Shades');
    setFormTone('Custom');
    setFormHex('#D4AF37');
    setFormColorCode('');
  };

  const startEdit = (row: UnifiedColorRow) => {
    if (row.customItem) {
      setEditingItem(row.customItem);
      setFormName(row.customItem.name);
      setFormUrduName(row.customItem.urduName || '');
      setFormGroup(row.customItem.group || 'Custom Shop Shades');
      setFormTone(row.customItem.shadeTone || 'Custom');
      setFormHex(row.customItem.hexCode && row.customItem.hexCode !== 'rainbow' ? row.customItem.hexCode : '#D4AF37');
      setFormColorCode(row.customItem.colorCode || '');
      return;
    }
    setEditingItem({
      id: row.id,
      shopId: user.shopId,
      name: row.name,
      urduName: row.urduName,
      group: row.group,
      shadeTone: row.shadeTone,
      hexCode: row.hexCode,
      colorCode: row.colorCode,
      disabled: row.disabled,
      isCustom: false,
      isBuiltInOverride: true,
      createdAtUtc: '',
      updatedAtUtc: '',
    });
    setFormName(row.name);
    setFormUrduName(row.urduName || '');
    setFormGroup(row.group);
    setFormTone(row.shadeTone);
    setFormHex(row.hexCode && row.hexCode !== 'rainbow' ? row.hexCode : '#D4AF37');
    setFormColorCode(row.colorCode || '');
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const cleanName = formName.trim();
    if (!cleanName) {
      onNotify(isUr ? 'رنگ یا شیڈ کا نام درج کریں' : 'Color or shade name is required.', 'error');
      return;
    }

    if (!editingItem) {
      const builtInDup = ALL_COLOR_ENTRIES.some(
        (c) => c.name.trim().toLowerCase() === cleanName.toLowerCase()
      );
      if (builtInDup) {
        onNotify(
          isUr
            ? `"${cleanName}" پہلے سے ماسٹر کلر لسٹ میں موجود ہے۔`
            : `"${cleanName}" already exists in the Universal Color Master List.`,
          'error'
        );
        return;
      }
    }

    setSaving(true);
    try {
      await upsertCatalogColorInShop(user.shopId, user, {
        id: editingItem?.id,
        name: cleanName,
        urduName: formUrduName.trim(),
        group: formGroup,
        shadeTone: formTone,
        hexCode: formHex || '#D4AF37',
        colorCode: formColorCode.trim(),
        disabled: editingItem?.disabled || false,
        isCustom: editingItem ? editingItem.isCustom : true,
        isBuiltInOverride: editingItem?.isBuiltInOverride || false,
      });

      await addCustomCatalogOptionInShop(user.shopId, user, 'customColors', cleanName).catch(() => {});

      onNotify(
        editingItem
          ? isUr
            ? `"${cleanName}" اپڈیٹ ہو گیا (پرانے اسٹاک کا رنگ محفوظ ہے)`
            : `Updated "${cleanName}" (existing stock records preserved).`
          : isUr
          ? `نیا رنگ "${cleanName}" شامل ہو گیا`
          : `Added custom color/shade "${cleanName}" across all categories.`,
        'success'
      );
      resetForm();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to save color.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleDisable = async (row: UnifiedColorRow) => {
    try {
      await toggleCatalogColorDisabledInShop(user.shopId, user, row.id, !row.disabled, {
        name: row.name,
        urduName: row.urduName,
        group: row.group,
        shadeTone: row.shadeTone,
        hexCode: row.hexCode,
      });
      onNotify(
        !row.disabled
          ? `Disabled "${row.name}" from new dropdowns without removing existing stock records.`
          : `Restored "${row.name}" in color dropdowns.`,
        'success'
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to update color status.', 'error');
    }
  };

  const handleDeleteCustom = async (row: UnifiedColorRow) => {
    if (!row.customItem || !row.isCustom) return;
    if (row.stockCount > 0) {
      onNotify(
        `Cannot delete "${row.name}" while ${row.stockCount} product(s) use it. Disable it safely instead so old stock records stay intact.`,
        'error'
      );
      return;
    }
    try {
      await deleteCustomCatalogColorInShop(user.shopId, user, row.customItem.id);
      onNotify(`Removed custom color "${row.name}".`, 'success');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Delete failed.', 'error');
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/65 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4">
      <div
        dir={getLanguageDirection(lang)}
        className="bg-white rounded-2xl border border-[#D4AF37]/60 shadow-2xl w-full max-w-6xl max-h-[92vh] flex flex-col overflow-hidden"
      >
        {/* Header */}
        <div className="bg-[#080A0F] px-5 py-4 flex flex-wrap items-center justify-between gap-3 border-b border-[#D4AF37]/30 shrink-0">
          <div className="flex items-center gap-2.5">
            <Palette className="w-5 h-5 text-[#D4AF37]" />
            <div>
              <h3 className="text-base font-bold text-[#D4AF37]">
                {isUr
                  ? 'یونیورسل کلر، شیڈز اور کسٹم رنگ مینجمنٹ'
                  : 'Universal Color, Shade & Custom Color Management'}
              </h3>
              <p className="text-[11px] text-slate-300">
                {isUr
                  ? '190+ بنیادی، قدرتی، پیسٹل، میٹالک، روایتی پاکستانی رنگ اور لامحدود کسٹم شیڈز۔ پرانا اسٹاک ہمیشہ محفوظ رہتا ہے۔'
                  : `${ALL_COLOR_ENTRIES.length} built-in colors across 12 groups + unlimited custom shades. Disabling hides from new dropdowns without altering existing stock.`}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-300 hover:text-white cursor-pointer"
            aria-label="Close"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
          {/* Add / Edit Color Form */}
          <form
            onSubmit={handleSubmit}
            className="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-3 text-xs"
          >
            <div className="flex items-center justify-between">
              <span className="font-bold text-slate-900">
                {editingItem
                  ? `Editing Color: ${editingItem.name}`
                  : isUr
                  ? 'نیا کسٹم رنگ یا شیڈ شامل کریں'
                  : 'Add Unlimited Custom Color / Shade / Color Code'}
              </span>
              {editingItem && (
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
                <label className="block font-semibold text-slate-700 mb-1">Color / Shade Name *</label>
                <input
                  type="text"
                  required
                  value={formName}
                  onChange={(e) => setFormName(e.target.value)}
                  placeholder="e.g. Pistachio Gold, Ice Mint..."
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
                <label className="block font-semibold text-slate-700 mb-1">Color Group</label>
                <select
                  value={formGroup}
                  onChange={(e) => setFormGroup(e.target.value)}
                  className="w-full h-9 px-2.5 rounded-lg border border-slate-300 bg-white"
                >
                  {groupChoices.map((g) => (
                    <option key={g} value={g}>
                      {g}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">Shade Tone</label>
                <select
                  value={formTone}
                  onChange={(e) => setFormTone(e.target.value as ColorShadeTone)}
                  className="w-full h-9 px-2.5 rounded-lg border border-slate-300 bg-white"
                >
                  {COLOR_SHADE_TONES.map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">Color Code (Optional)</label>
                <input
                  type="text"
                  value={formColorCode}
                  onChange={(e) => setFormColorCode(e.target.value)}
                  placeholder="e.g. CLR-204"
                  className="w-full h-9 px-2.5 rounded-lg border border-slate-300 bg-white font-mono"
                />
              </div>

              <div className="flex items-end gap-2">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Swatch</label>
                  <input
                    type="color"
                    value={formHex}
                    onChange={(e) => setFormHex(e.target.value)}
                    className="w-10 h-9 p-0.5 rounded-lg border border-slate-300 bg-white cursor-pointer"
                  />
                </div>
                <button
                  type="submit"
                  disabled={saving}
                  className="flex-1 h-9 px-3 rounded-lg bg-[#080A0F] hover:bg-slate-800 text-[#D4AF37] font-bold inline-flex items-center justify-center gap-1 cursor-pointer disabled:opacity-60"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>{saving ? '...' : editingItem ? 'Update' : 'Add Color'}</span>
                </button>
              </div>
            </div>
          </form>

          {/* Search & Filters */}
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
                placeholder={isUr ? 'رنگ، شیڈ یا کوڈ تلاش کریں...' : 'Search colors, Urdu names, shades or codes...'}
                className="w-full h-9 ps-8 pe-3 rounded-lg border border-slate-300"
              />
            </div>

            <select
              value={groupFilter}
              onChange={(e) => {
                setGroupFilter(e.target.value);
                setVisibleLimit(PAGE_SIZE);
              }}
              className="h-9 px-3 rounded-lg border border-slate-300 bg-white font-semibold"
            >
              <option value="all">All 12 Color Groups ({unifiedRows.length})</option>
              {groupChoices.map((g) => (
                <option key={g} value={g}>
                  {g}
                </option>
              ))}
            </select>

            <select
              value={toneFilter}
              onChange={(e) => {
                setToneFilter(e.target.value as 'all' | ColorShadeTone);
                setVisibleLimit(PAGE_SIZE);
              }}
              className="h-9 px-3 rounded-lg border border-slate-300 bg-white font-semibold"
            >
              <option value="all">All Shade Tones</option>
              {COLOR_SHADE_TONES.map((t) => (
                <option key={t} value={t}>
                  {t}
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

          {/* Color Directory Table */}
          <div className="border border-slate-200 rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-start">
                <thead className="bg-slate-900 text-[#D4AF37] text-[11px] uppercase">
                  <tr>
                    <th className="py-2.5 px-3">Color &amp; Swatch</th>
                    <th className="py-2.5 px-3">Group</th>
                    <th className="py-2.5 px-3">Shade Tone &amp; Code</th>
                    <th className="py-2.5 px-3">Stock Items</th>
                    <th className="py-2.5 px-3">Status</th>
                    <th className="py-2.5 px-3 text-end">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {visibleRows.map((row) => (
                    <tr key={row.id} className={row.disabled ? 'bg-slate-100/80 opacity-65' : 'hover:bg-slate-50'}>
                      <td className="py-2 px-3">
                        <div className="flex items-center gap-2.5">
                          <span
                            className={`w-5 h-5 rounded-full border border-slate-300 shrink-0 ${
                              row.hexCode === 'rainbow'
                                ? 'bg-gradient-to-tr from-rose-500 via-amber-400 via-emerald-500 to-indigo-600'
                                : ''
                            }`}
                            style={row.hexCode === 'rainbow' ? undefined : { backgroundColor: row.hexCode }}
                          />
                          <div>
                            <div className="font-bold text-slate-900">{row.name}</div>
                            {row.urduName && (
                              <div className="text-[11px] text-slate-500" dir="rtl">
                                {row.urduName}
                              </div>
                            )}
                          </div>
                        </div>
                      </td>
                      <td className="py-2 px-3 text-slate-700">{row.group}</td>
                      <td className="py-2 px-3">
                        <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-800 text-[10px] font-bold">
                          {row.shadeTone}
                        </span>
                        {row.colorCode && (
                          <span className="ms-1.5 font-mono text-[10px] text-slate-500">{row.colorCode}</span>
                        )}
                      </td>
                      <td className="py-2 px-3 tabular-nums font-semibold text-slate-800">{row.stockCount}</td>
                      <td className="py-2 px-3">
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
                      <td className="py-2 px-3 text-end">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => startEdit(row)}
                            className="p-1.5 rounded border border-slate-200 hover:bg-slate-100 text-slate-700 cursor-pointer"
                            title="Edit / Rename / Shade Code"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleToggleDisable(row)}
                            className="p-1.5 rounded border border-slate-200 hover:bg-amber-50 text-amber-700 cursor-pointer"
                            title={row.disabled ? 'Restore Color' : 'Disable from new dropdowns (Stock preserved)'}
                          >
                            {row.disabled ? <RotateCcw className="w-3.5 h-3.5" /> : <Ban className="w-3.5 h-3.5" />}
                          </button>
                          {row.isCustom && row.customItem ? (
                            <button
                              type="button"
                              onClick={() => void handleDeleteCustom(row)}
                              className="p-1.5 rounded border border-rose-200 hover:bg-rose-50 text-rose-600 cursor-pointer"
                              title="Delete unused custom color"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          ) : (
                            <span
                              className="inline-flex items-center text-emerald-700"
                              title="Built-in master shade (never auto-deleted)"
                            >
                              <CheckCircle2 className="w-3.5 h-3.5" />
                            </span>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {filteredRows.length > visibleLimit && (
              <div className="p-3 bg-slate-50 border-t border-slate-200 flex items-center justify-between text-xs">
                <span className="text-slate-600">
                  Showing {visibleRows.length} of {filteredRows.length} colors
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
