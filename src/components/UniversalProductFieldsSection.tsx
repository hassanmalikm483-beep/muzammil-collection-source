import { useState } from 'react';
import { AlertTriangle, Layers, Plus, Trash2 } from 'lucide-react';
import {
  BUSINESS_SHOP_CATEGORIES,
  SHOE_SOLE_TYPES,
  UNIVERSAL_UNITS,
  convertPackToUnits,
  evaluateExpiryStatus,
} from '../lib/universalInventory';
import type { Product } from '../types';

export type UniversalFieldsDraft = Pick<
  Product,
  | 'business_type'
  | 'sku'
  | 'model'
  | 'weight'
  | 'volume'
  | 'packing_type'
  | 'packet_size'
  | 'bottle_size'
  | 'box_quantity'
  | 'carton_quantity'
  | 'pieces_per_pack'
  | 'purchase_unit'
  | 'selling_unit'
  | 'batch_number'
  | 'mfg_date'
  | 'expiry_date'
  | 'storage_notes'
  | 'sole_type'
  | 'manufacturer'
  | 'origin_country'
  | 'warranty'
  | 'imei'
  | 'specifications'
  | 'compatibility'
  | 'capacity'
  | 'fragrance'
  | 'author'
  | 'publisher'
  | 'edition'
  | 'subject'
  | 'isbn'
  | 'paper_type'
  | 'age_suitability'
  | 'dimensions'
  | 'assembly_info'
  | 'sport_type'
  | 'custom_fields'
>;

interface UniversalProductFieldsSectionProps {
  value: UniversalFieldsDraft;
  onChange: (next: UniversalFieldsDraft) => void;
}

export function UniversalProductFieldsSection({
  value,
  onChange,
}: UniversalProductFieldsSectionProps) {
  const [newFieldKey, setNewFieldKey] = useState('');
  const [newFieldVal, setNewFieldVal] = useState('');
  const activeType = value.business_type || 'clothing';
  const expiryInfo = evaluateExpiryStatus(value.expiry_date);
  const packConverted =
    value.carton_quantity && value.pieces_per_pack
      ? convertPackToUnits(value.carton_quantity, value.pieces_per_pack)
      : null;

  const set = <K extends keyof UniversalFieldsDraft>(key: K, val: UniversalFieldsDraft[K]) => {
    onChange({ ...value, [key]: val });
  };

  const addCustomField = () => {
    const k = newFieldKey.trim().slice(0, 50);
    const v = newFieldVal.trim().slice(0, 180);
    if (!k) return;
    onChange({
      ...value,
      custom_fields: { ...(value.custom_fields || {}), [k]: v },
    });
    setNewFieldKey('');
    setNewFieldVal('');
  };

  const removeCustomField = (key: string) => {
    const next = { ...(value.custom_fields || {}) };
    delete next[key];
    onChange({ ...value, custom_fields: next });
  };

  const customEntries = Object.entries(value.custom_fields || {});

  return (
    <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3.5 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="font-extrabold text-[#10182D] flex items-center gap-1.5">
          <Layers className="w-4 h-4 text-[#A8821A]" />
          Universal Business &amp; Category Fields (Optional)
        </div>
        <select
          value={activeType}
          onChange={(e) => set('business_type', e.target.value)}
          className="px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-[#10182D]"
        >
          {BUSINESS_SHOP_CATEGORIES.map((cat) => (
            <option key={cat.id} value={cat.id}>
              {cat.nameEn} ({cat.nameUr})
            </option>
          ))}
        </select>
      </div>

      {/* Common Universal SKU & Model */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
        <label className="block">
          <span className="text-[11px] font-semibold text-slate-600">SKU</span>
          <input
            type="text"
            value={value.sku || ''}
            onChange={(e) => set('sku', e.target.value)}
            placeholder="Optional SKU"
            className="mt-1 w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white"
          />
        </label>
        <label className="block">
          <span className="text-[11px] font-semibold text-slate-600">Model</span>
          <input
            type="text"
            value={value.model || ''}
            onChange={(e) => set('model', e.target.value)}
            placeholder="Model name/number"
            className="mt-1 w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white"
          />
        </label>
        <label className="block">
          <span className="text-[11px] font-semibold text-slate-600">Manufacturer / Origin</span>
          <input
            type="text"
            value={value.origin_country || ''}
            onChange={(e) => set('origin_country', e.target.value)}
            placeholder="e.g. Pakistan / China"
            className="mt-1 w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white"
          />
        </label>
      </div>

      {/* Shoe-Specific Fields */}
      {activeType === 'shoes' && (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-2 border-t border-slate-200">
          <label className="block">
            <span className="text-[11px] font-semibold text-slate-600">Sole Type</span>
            <select
              value={value.sole_type || ''}
              onChange={(e) => set('sole_type', e.target.value)}
              className="mt-1 w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white"
            >
              <option value="">Select Sole</option>
              {SHOE_SOLE_TYPES.map((s) => (
                <option key={s} value={s}>{s}</option>
              ))}
            </select>
          </label>
          <label className="block">
            <span className="text-[11px] font-semibold text-slate-600">Manufacturer</span>
            <input
              type="text"
              value={value.manufacturer || ''}
              onChange={(e) => set('manufacturer', e.target.value)}
              placeholder="Shoe manufacturer"
              className="mt-1 w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white"
            />
          </label>
          <label className="block">
            <span className="text-[11px] font-semibold text-slate-600">Warranty (if any)</span>
            <input
              type="text"
              value={value.warranty || ''}
              onChange={(e) => set('warranty', e.target.value)}
              placeholder="e.g. 3 Months"
              className="mt-1 w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white"
            />
          </label>
        </div>
      )}

      {/* General Store / Grocery / Pack Conversion & Expiry */}
      {(activeType === 'general_store' || activeType === 'grocery') && (
        <div className="space-y-2.5 pt-2 border-t border-slate-200">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            <label className="block">
              <span className="text-[11px] font-semibold text-slate-600">Weight / Net Size</span>
              <input
                type="text"
                value={value.weight || ''}
                onChange={(e) => set('weight', e.target.value)}
                placeholder="e.g. 1 kg / 500 g"
                className="mt-1 w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white"
              />
            </label>
            <label className="block">
              <span className="text-[11px] font-semibold text-slate-600">Volume</span>
              <input
                type="text"
                value={value.volume || ''}
                onChange={(e) => set('volume', e.target.value)}
                placeholder="e.g. 1 L / 500 ml"
                className="mt-1 w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white"
              />
            </label>
            <label className="block">
              <span className="text-[11px] font-semibold text-slate-600">Packing Type</span>
              <input
                type="text"
                value={value.packing_type || ''}
                onChange={(e) => set('packing_type', e.target.value)}
                placeholder="Packet / Bottle / Box"
                className="mt-1 w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white"
              />
            </label>
            <label className="block">
              <span className="text-[11px] font-semibold text-slate-600">Pieces per Pack</span>
              <input
                type="number"
                min={0}
                value={value.pieces_per_pack ?? ''}
                onChange={(e) =>
                  set('pieces_per_pack', e.target.value ? Math.max(0, Number(e.target.value)) : undefined)
                }
                placeholder="e.g. 12"
                className="mt-1 w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white"
              />
            </label>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            <label className="block">
              <span className="text-[11px] font-semibold text-slate-600">Purchase Unit</span>
              <select
                value={value.purchase_unit || ''}
                onChange={(e) => set('purchase_unit', e.target.value)}
                className="mt-1 w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white"
              >
                <option value="">Same as base</option>
                {UNIVERSAL_UNITS.map((u) => (
                  <option key={u} value={u}>{u}</option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="text-[11px] font-semibold text-slate-600">Selling Unit</span>
              <select
                value={value.selling_unit || ''}
                onChange={(e) => set('selling_unit', e.target.value)}
                className="mt-1 w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white"
              >
                <option value="">Same as base</option>
                {UNIVERSAL_UNITS.map((u) => (
                  <option key={u} value={u}>{u}</option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="text-[11px] font-semibold text-slate-600">Carton Qty</span>
              <input
                type="number"
                min={0}
                value={value.carton_quantity ?? ''}
                onChange={(e) =>
                  set('carton_quantity', e.target.value ? Math.max(0, Number(e.target.value)) : undefined)
                }
                placeholder="Optional"
                className="mt-1 w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white"
              />
            </label>
            <label className="block">
              <span className="text-[11px] font-semibold text-slate-600">Storage Notes</span>
              <input
                type="text"
                value={value.storage_notes || ''}
                onChange={(e) => set('storage_notes', e.target.value)}
                placeholder="Cool dry place..."
                className="mt-1 w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white"
              />
            </label>
          </div>
          {packConverted !== null && (
            <div className="text-[11px] font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg px-2.5 py-1.5">
              Configured conversion: {value.carton_quantity} pack(s) × {value.pieces_per_pack} ={' '}
              <strong>{packConverted}</strong> selling units.
            </div>
          )}
        </div>
      )}

      {/* Batch & Expiry (Grocery, General Store, Perfumes, Cosmetics) */}
      {(activeType === 'general_store' ||
        activeType === 'grocery' ||
        activeType === 'perfumes' ||
        activeType === 'cosmetics') && (
        <div className="space-y-2 pt-2 border-t border-slate-200">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <label className="block">
              <span className="text-[11px] font-semibold text-slate-600">Batch Number</span>
              <input
                type="text"
                value={value.batch_number || ''}
                onChange={(e) => set('batch_number', e.target.value)}
                placeholder="Optional batch #"
                className="mt-1 w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white"
              />
            </label>
            <label className="block">
              <span className="text-[11px] font-semibold text-slate-600">Manufacturing Date</span>
              <input
                type="date"
                value={value.mfg_date || ''}
                onChange={(e) => set('mfg_date', e.target.value)}
                className="mt-1 w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white"
              />
            </label>
            <label className="block">
              <span className="text-[11px] font-semibold text-slate-600">Expiry Date (Optional)</span>
              <input
                type="date"
                value={value.expiry_date || ''}
                onChange={(e) => set('expiry_date', e.target.value)}
                className="mt-1 w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white"
              />
            </label>
          </div>
          {expiryInfo.level === 'expired' && (
            <div className="p-2 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 text-[11px] font-bold flex items-center gap-1.5">
              <AlertTriangle className="w-3.5 h-3.5" /> {expiryInfo.labelEn} — {expiryInfo.labelUr}
            </div>
          )}
          {expiryInfo.level === 'expiring_soon' && (
            <div className="p-2 rounded-lg bg-amber-50 border border-amber-200 text-amber-900 text-[11px] font-bold flex items-center gap-1.5">
              <AlertTriangle className="w-3.5 h-3.5" /> {expiryInfo.labelEn} — {expiryInfo.labelUr}
            </div>
          )}
        </div>
      )}

      {/* Perfume / Cosmetics Fields */}
      {(activeType === 'perfumes' || activeType === 'cosmetics') && (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-2 border-t border-slate-200">
          <label className="block">
            <span className="text-[11px] font-semibold text-slate-600">Fragrance / Type</span>
            <input
              type="text"
              value={value.fragrance || ''}
              onChange={(e) => set('fragrance', e.target.value)}
              placeholder="Oud / Floral / Matte..."
              className="mt-1 w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white"
            />
          </label>
          <label className="block">
            <span className="text-[11px] font-semibold text-slate-600">Volume / Bottle Size</span>
            <input
              type="text"
              value={value.bottle_size || value.volume || ''}
              onChange={(e) => onChange({ ...value, bottle_size: e.target.value, volume: e.target.value })}
              placeholder="e.g. 50 ml / 100 ml"
              className="mt-1 w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white"
            />
          </label>
          <label className="block">
            <span className="text-[11px] font-semibold text-slate-600">Packaging</span>
            <input
              type="text"
              value={value.packing_type || ''}
              onChange={(e) => set('packing_type', e.target.value)}
              placeholder="Spray Bottle / Glass / Box"
              className="mt-1 w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white"
            />
          </label>
        </div>
      )}

      {/* Electronics / Mobile Fields */}
      {(activeType === 'electronics' || activeType === 'mobile') && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-2 border-t border-slate-200">
          <label className="block">
            <span className="text-[11px] font-semibold text-slate-600">IMEI (Protected Identifier)</span>
            <input
              type="text"
              value={value.imei || ''}
              onChange={(e) => set('imei', e.target.value)}
              placeholder="Optional — never shown on public catalog"
              className="mt-1 w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white"
            />
          </label>
          <label className="block">
            <span className="text-[11px] font-semibold text-slate-600">Warranty</span>
            <input
              type="text"
              value={value.warranty || ''}
              onChange={(e) => set('warranty', e.target.value)}
              placeholder="e.g. 1 Year Official"
              className="mt-1 w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white"
            />
          </label>
          <label className="block">
            <span className="text-[11px] font-semibold text-slate-600">Capacity / Compatibility</span>
            <input
              type="text"
              value={value.compatibility || ''}
              onChange={(e) => set('compatibility', e.target.value)}
              placeholder="e.g. 128GB / Type-C / Universal"
              className="mt-1 w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white"
            />
          </label>
          <label className="block">
            <span className="text-[11px] font-semibold text-slate-600">Specifications</span>
            <input
              type="text"
              value={value.specifications || ''}
              onChange={(e) => set('specifications', e.target.value)}
              placeholder="20W Fast Charge, Dual SIM..."
              className="mt-1 w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white"
            />
          </label>
        </div>
      )}

      {/* Stationery & Books */}
      {activeType === 'stationery' && (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-2 border-t border-slate-200">
          <label className="block">
            <span className="text-[11px] font-semibold text-slate-600">Author</span>
            <input type="text" value={value.author || ''} onChange={(e) => set('author', e.target.value)} className="mt-1 w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white" />
          </label>
          <label className="block">
            <span className="text-[11px] font-semibold text-slate-600">Publisher / Edition</span>
            <input type="text" value={value.publisher || ''} onChange={(e) => set('publisher', e.target.value)} className="mt-1 w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white" />
          </label>
          <label className="block">
            <span className="text-[11px] font-semibold text-slate-600">ISBN / Subject</span>
            <input type="text" value={value.isbn || ''} onChange={(e) => set('isbn', e.target.value)} className="mt-1 w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white" />
          </label>
        </div>
      )}

      {/* Toys / Bags / Furniture / Watches / Sports / Kitchenware */}
      {(activeType === 'toys' ||
        activeType === 'bags' ||
        activeType === 'furniture' ||
        activeType === 'watches_jewelry' ||
        activeType === 'sports' ||
        activeType === 'kitchenware') && (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-2 border-t border-slate-200">
          <label className="block">
            <span className="text-[11px] font-semibold text-slate-600">
              {activeType === 'toys'
                ? 'Age Suitability'
                : activeType === 'sports'
                  ? 'Sport Type'
                  : 'Dimensions / Capacity'}
            </span>
            <input
              type="text"
              value={
                activeType === 'toys'
                  ? value.age_suitability || ''
                  : activeType === 'sports'
                    ? value.sport_type || ''
                    : value.dimensions || value.capacity || ''
              }
              onChange={(e) => {
                if (activeType === 'toys') set('age_suitability', e.target.value);
                else if (activeType === 'sports') set('sport_type', e.target.value);
                else onChange({ ...value, dimensions: e.target.value, capacity: e.target.value });
              }}
              className="mt-1 w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white"
            />
          </label>
          <label className="block">
            <span className="text-[11px] font-semibold text-slate-600">
              {activeType === 'furniture' ? 'Assembly Info' : 'Warranty'}
            </span>
            <input
              type="text"
              value={activeType === 'furniture' ? value.assembly_info || '' : value.warranty || ''}
              onChange={(e) =>
                activeType === 'furniture'
                  ? set('assembly_info', e.target.value)
                  : set('warranty', e.target.value)
              }
              className="mt-1 w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white"
            />
          </label>
          <label className="block">
            <span className="text-[11px] font-semibold text-slate-600">Weight</span>
            <input
              type="text"
              value={value.weight || ''}
              onChange={(e) => set('weight', e.target.value)}
              className="mt-1 w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white"
            />
          </label>
        </div>
      )}

      {/* Custom Dynamic Fields for Any Business */}
      <div className="pt-2 border-t border-slate-200 space-y-2">
        <div className="text-[11px] font-bold text-slate-700">
          Custom Fields (Any Business Type)
        </div>
        {customEntries.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {customEntries.map(([k, v]) => (
              <span
                key={k}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white border border-slate-300 text-[11px]"
              >
                <strong>{k}:</strong> {v}
                <button
                  type="button"
                  onClick={() => removeCustomField(k)}
                  className="text-rose-600 hover:text-rose-800 cursor-pointer"
                >
                  <Trash2 className="w-3 h-3" />
                </button>
              </span>
            ))}
          </div>
        )}
        <div className="flex flex-wrap gap-2">
          <input
            type="text"
            placeholder="Field name (e.g. Shelf #)"
            value={newFieldKey}
            onChange={(e) => setNewFieldKey(e.target.value)}
            className="flex-1 min-w-[120px] px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white"
          />
          <input
            type="text"
            placeholder="Value"
            value={newFieldVal}
            onChange={(e) => setNewFieldVal(e.target.value)}
            className="flex-1 min-w-[120px] px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white"
          />
          <button
            type="button"
            onClick={addCustomField}
            className="px-3 py-1.5 rounded-lg bg-[#10182D] text-[#D6AF37] font-bold inline-flex items-center gap-1 cursor-pointer"
          >
            <Plus className="w-3 h-3" /> Add Field
          </button>
        </div>
      </div>
    </div>
  );
}
