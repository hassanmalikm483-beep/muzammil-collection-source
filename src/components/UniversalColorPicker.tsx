import { useMemo } from 'react';
import { Palette, Plus, X } from 'lucide-react';
import {
  COLOR_PATTERN_OPTIONS,
  COLOR_SHADE_TONES,
  findBuiltInColorMeta,
  formatProductColorSummary,
  getRecommendedColorsForCategory,
} from '../lib/colorMaster';
import { SearchableSelect, type SearchableOption } from './SearchableSelect';
import type { CatalogColorItem } from '../types';

export interface UniversalColorChangePayload {
  color: string;
  color_shade: string;
  secondary_colors: string[];
  color_pattern: string;
  color_code: string;
}

interface UniversalColorPickerProps {
  label?: string;
  category: string;
  primaryColor: string;
  colorShade: string;
  secondaryColors: string[];
  colorPattern: string;
  colorCode: string;
  customColors: CatalogColorItem[];
  legacyCustomColors?: string[];
  onChange: (next: UniversalColorChangePayload) => void;
  onAddCustomColor?: (name: string) => void | Promise<void>;
  onOpenColorManager?: () => void;
  optional?: boolean;
  compact?: boolean;
}

export function UniversalColorPicker({
  label = 'Color & Multi-Color Shades',
  category,
  primaryColor,
  colorShade,
  secondaryColors,
  colorPattern,
  colorCode,
  customColors,
  legacyCustomColors = [],
  onChange,
  onAddCustomColor,
  onOpenColorManager,
  optional = true,
  compact = false,
}: UniversalColorPickerProps) {
  const disabledSet = useMemo(
    () => new Set(customColors.filter((c) => c.disabled).map((c) => c.name.trim().toLowerCase())),
    [customColors]
  );

  const mergedCustomColors = useMemo(() => {
    const activeCustoms = customColors.filter((c) => !c.disabled);
    const seen = new Set(activeCustoms.map((c) => c.name.trim().toLowerCase()));
    const combined: CatalogColorItem[] = [...activeCustoms];
    for (const name of legacyCustomColors) {
      const clean = String(name || '').trim();
      const k = clean.toLowerCase();
      if (!clean || seen.has(k) || disabledSet.has(k)) continue;
      seen.add(k);
      const built = findBuiltInColorMeta(clean);
      combined.push({
        id: `legacy_${k}`,
        shopId: '',
        name: clean,
        urduName: built?.urduName || '',
        group: built?.group || 'Custom Shop Shades',
        shadeTone: built?.shadeTone || 'Custom',
        hexCode: built?.hexCode || '#D4AF37',
        disabled: false,
        isCustom: !built,
        createdAtUtc: '',
        updatedAtUtc: '',
      });
    }
    return combined;
  }, [customColors, disabledSet, legacyCustomColors]);

  const colorChoices = useMemo(
    () => getRecommendedColorsForCategory(category, mergedCustomColors, disabledSet),
    [category, disabledSet, mergedCustomColors]
  );

  const primaryOptions: SearchableOption[] = useMemo(
    () =>
      colorChoices.map((c) => ({
        value: c.name,
        label: c.name,
        subtitle: c.urduName ? `${c.urduName} • ${c.group}` : c.group,
        badge: c.isCustom ? 'Custom' : c.isPriority ? 'Suggested' : c.shadeTone,
        swatchHex: c.hexCode,
      })),
    [colorChoices]
  );

  const secondaryOptions: SearchableOption[] = useMemo(
    () =>
      primaryOptions.filter(
        (opt) =>
          opt.value.toLowerCase() !== primaryColor.trim().toLowerCase() &&
          !secondaryColors.some((sc) => sc.toLowerCase() === opt.value.toLowerCase())
      ),
    [primaryColor, primaryOptions, secondaryColors]
  );

  const emit = (patch: Partial<UniversalColorChangePayload>) => {
    onChange({
      color: patch.color !== undefined ? patch.color : primaryColor,
      color_shade: patch.color_shade !== undefined ? patch.color_shade : colorShade,
      secondary_colors: patch.secondary_colors !== undefined ? patch.secondary_colors : secondaryColors,
      color_pattern: patch.color_pattern !== undefined ? patch.color_pattern : colorPattern,
      color_code: patch.color_code !== undefined ? patch.color_code : colorCode,
    });
  };

  const handlePrimaryChange = (val: string) => {
    const clean = val.trim();
    const meta =
      colorChoices.find((c) => c.name.toLowerCase() === clean.toLowerCase()) ||
      findBuiltInColorMeta(clean);
    const nextShade = !colorShade && meta ? meta.shadeTone : colorShade;
    const nextSecondary = secondaryColors.filter((s) => s.toLowerCase() !== clean.toLowerCase());
    emit({ color: val, color_shade: nextShade, secondary_colors: nextSecondary });
  };

  const handleAddSecondary = (val: string) => {
    const clean = val.trim();
    if (!clean) return;
    if (clean.toLowerCase() === primaryColor.trim().toLowerCase()) return;
    if (secondaryColors.some((s) => s.toLowerCase() === clean.toLowerCase())) return;
    const nextList = [...secondaryColors, clean];
    let nextPattern = colorPattern;
    if (!nextPattern || nextPattern === 'Single Color') {
      nextPattern =
        nextList.length === 1
          ? 'Two-Color Combination'
          : nextList.length === 2
          ? 'Three-Color Combination'
          : 'Multiple Colors';
    }
    emit({ secondary_colors: nextList, color_pattern: nextPattern });
  };

  const handleRemoveSecondary = (name: string) => {
    const nextList = secondaryColors.filter((s) => s.toLowerCase() !== name.toLowerCase());
    emit({ secondary_colors: nextList });
  };

  const summary = formatProductColorSummary(primaryColor, secondaryColors, colorShade, colorPattern);

  return (
    <div className={`rounded-xl border border-slate-200 bg-slate-50/70 ${compact ? 'p-2.5' : 'p-3'} space-y-2.5 text-xs`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-semibold text-slate-800 flex items-center gap-1.5">
          <Palette className="w-3.5 h-3.5 text-[#A8821A]" />
          <span>
            {label} {optional ? '(Optional)' : ''}
          </span>
        </span>
        <div className="flex items-center gap-2">
          {summary && (
            <span className="px-2 py-0.5 rounded bg-white border border-slate-200 text-[10px] font-semibold text-slate-700 max-w-[230px] truncate">
              {summary}
            </span>
          )}
          {onOpenColorManager && (
            <button
              type="button"
              onClick={onOpenColorManager}
              className="px-2 py-1 rounded-md bg-white border border-slate-300 hover:border-[#D4AF37] text-[10px] font-bold text-[#080A0F] inline-flex items-center gap-1 cursor-pointer"
            >
              <Plus className="w-3 h-3 text-[#A8821A]" />
              <span>Manage Colors</span>
            </button>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
        {/* Primary Color */}
        <div className="sm:col-span-2 lg:col-span-2">
          <SearchableSelect
            label="Primary Color (190+ Shades & Custom)"
            value={primaryColor}
            onChange={handlePrimaryChange}
            options={primaryOptions}
            placeholder="Select or type any color / shade..."
            allowCustom
            customActionLabel="Add custom color:"
            onAddCustom={onAddCustomColor}
            heightClass="h-9"
          />
        </div>

        {/* Shade Tone */}
        <div>
          <label className="block font-medium text-slate-700 mb-1">Shade Tone</label>
          <select
            value={colorShade}
            onChange={(e) => emit({ color_shade: e.target.value })}
            className="w-full h-9 px-2.5 rounded-lg border border-slate-300 bg-white"
          >
            <option value="">Auto / Any Shade</option>
            {COLOR_SHADE_TONES.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>
        </div>

        {/* Pattern / Combination */}
        <div>
          <label className="block font-medium text-slate-700 mb-1">Color Pattern / Design</label>
          <select
            value={colorPattern}
            onChange={(e) => emit({ color_pattern: e.target.value })}
            className="w-full h-9 px-2.5 rounded-lg border border-slate-300 bg-white"
          >
            <option value="">-- Optional --</option>
            {COLOR_PATTERN_OPTIONS.map((p) => (
              <option key={p} value={p}>
                {p}
              </option>
            ))}
          </select>
        </div>

        {/* Secondary / Multi-Color Adder */}
        <div className="sm:col-span-2 lg:col-span-3">
          <SearchableSelect
            label="Secondary / Multi-Color Combination (Add multiple colors)"
            value=""
            onChange={handleAddSecondary}
            options={secondaryOptions}
            placeholder="Add 2nd / 3rd color for multi-color suits or printed designs..."
            allowClear={false}
            allowCustom
            customActionLabel="Add custom secondary color:"
            onAddCustom={onAddCustomColor}
            heightClass="h-9"
          />
          {secondaryColors.length > 0 && (
            <div className="flex flex-wrap gap-1.5 mt-1.5">
              {secondaryColors.map((sc) => {
                const meta =
                  colorChoices.find((c) => c.name.toLowerCase() === sc.toLowerCase()) ||
                  findBuiltInColorMeta(sc);
                return (
                  <span
                    key={sc}
                    className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-white border border-slate-300 text-[11px] font-semibold text-slate-800"
                  >
                    <span
                      className={`w-2.5 h-2.5 rounded-full border border-slate-300 ${
                        meta?.hexCode === 'rainbow'
                          ? 'bg-gradient-to-tr from-rose-500 via-amber-400 to-indigo-600'
                          : ''
                      }`}
                      style={
                        meta?.hexCode === 'rainbow'
                          ? undefined
                          : { backgroundColor: meta?.hexCode || '#D4AF37' }
                      }
                    />
                    <span>{sc}</span>
                    <button
                      type="button"
                      onClick={() => handleRemoveSecondary(sc)}
                      className="text-slate-400 hover:text-rose-600 cursor-pointer"
                      aria-label={`Remove ${sc}`}
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </span>
                );
              })}
            </div>
          )}
        </div>

        {/* Color Code */}
        <div>
          <label className="block font-medium text-slate-700 mb-1">Color Code (Optional)</label>
          <input
            type="text"
            value={colorCode}
            onChange={(e) => emit({ color_code: e.target.value })}
            placeholder="e.g. BLK-01"
            className="w-full h-9 px-2.5 rounded-lg border border-slate-300 bg-white font-mono"
          />
        </div>
      </div>
    </div>
  );
}
