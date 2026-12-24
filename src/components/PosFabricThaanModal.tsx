import React, { useMemo, useState } from 'react';
import { Scissors, Search, X, CheckCircle2 } from 'lucide-react';
import {
  FABRIC_UNIT_LABELS,
  computeFabricLineTotal,
  convertLength,
  getUnitLabel,
  resolveUnitRateFromThaan,
  roundQty,
} from '../lib/fabricThaan';
import type {
  FabricMeasurementUnit,
  FabricThaanRecord,
  FabricUnitConfig,
  Product,
} from '../types';

export interface FabricPosSelection {
  mode: 'fabric_cut' | 'full_thaan' | 'suit_piece';
  thaan?: FabricThaanRecord;
  suitProduct?: Product;
  suitComponent?: 'shirt' | 'trouser' | 'dupatta';
  unit: FabricMeasurementUnit;
  quantity: number; // Fractional allowed for fabric_cut!
  ratePerUnit: number;
  lineTotal: number;
  deductedInBaseUnit: number;
  remainingAfterSale: number;
}

interface Props {
  thaans: FabricThaanRecord[];
  products: Product[];
  unitConfig: FabricUnitConfig;
  isUrdu: boolean;
  onClose: () => void;
  onAddSelection: (sel: FabricPosSelection) => void;
}

const UNITS: FabricMeasurementUnit[] = ['meter', 'yard', 'gaz', 'foot', 'inch', 'custom'];

export function PosFabricThaanModal({ thaans, products, unitConfig, isUrdu, onClose, onAddSelection }: Props) {
  const [tab, setTab] = useState<'thaan' | 'suit'>('thaan');
  const [search, setSearch] = useState('');
  const [selectedThaanId, setSelectedThaanId] = useState<string>('');
  const [saleMode, setSaleMode] = useState<'fabric_cut' | 'full_thaan'>('fabric_cut');
  const [unit, setUnit] = useState<FabricMeasurementUnit>(unitConfig.defaultUnit);
  const [qtyStr, setQtyStr] = useState('2.5');
  const [customRateStr, setCustomRateStr] = useState('');

  // Suit piece state
  const [selectedSuitId, setSelectedSuitId] = useState('');
  const [suitPiece, setSuitPiece] = useState<'shirt' | 'trouser' | 'dupatta'>('shirt');
  const [suitPieceQty, setSuitPieceQty] = useState('1');

  const availableThaans = useMemo(() => {
    const q = search.trim().toLowerCase();
    return thaans.filter((t) => {
      if (t.remainingLength <= 0 || t.status === 'archived') return false;
      if (!q) return true;
      return `${t.thaanCode} ${t.fabricName} ${t.categoryName} ${t.colorName} ${t.brandName || ''} ${t.design || ''}`
        .toLowerCase()
        .includes(q);
    });
  }, [thaans, search]);

  const splitSuits = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter((p) => {
      if (!p.allow_split_sale) return false;
      if ((p.shirt_qty || 0) + (p.trouser_qty || 0) + (p.dupatta_qty || 0) <= 0) return false;
      if (!q) return true;
      return `${p.name} ${p.color} ${p.brand_name || ''}`.toLowerCase().includes(q);
    });
  }, [products, search]);

  const activeThaan = availableThaans.find((t) => t.id === selectedThaanId) || availableThaans[0] || null;

  const autoRate = useMemo(() => {
    if (!activeThaan) return 0;
    if (saleMode === 'full_thaan') return activeThaan.sellingPriceFullThaan;
    return resolveUnitRateFromThaan(activeThaan, unit, unitConfig);
  }, [activeThaan, saleMode, unit, unitConfig]);

  const qtyNum = useMemo(() => {
    if (!activeThaan) return 0;
    if (saleMode === 'full_thaan') return activeThaan.remainingLength;
    return roundQty(Number(qtyStr) || 0);
  }, [activeThaan, saleMode, qtyStr]);

  const effectiveRate = Number(customRateStr) > 0 ? Number(customRateStr) : autoRate;
  const deductedBase = useMemo(() => {
    if (!activeThaan) return 0;
    if (saleMode === 'full_thaan') return activeThaan.remainingLength;
    return convertLength(qtyNum, unit, activeThaan.baseUnit, unitConfig);
  }, [activeThaan, saleMode, qtyNum, unit, unitConfig]);

  const remainingAfter = activeThaan ? roundQty(activeThaan.remainingLength - deductedBase) : 0;
  const isOver = Boolean(activeThaan && (qtyNum <= 0 || deductedBase > activeThaan.remainingLength + 0.0005));
  const lineTotal =
    saleMode === 'full_thaan'
      ? Number(customRateStr) > 0
        ? Number(customRateStr)
        : autoRate
      : computeFabricLineTotal(qtyNum, effectiveRate);

  function confirmThaan() {
    if (!activeThaan || isOver) return;
    onAddSelection({
      mode: saleMode,
      thaan: activeThaan,
      unit: saleMode === 'full_thaan' ? activeThaan.baseUnit : unit,
      quantity: qtyNum,
      ratePerUnit: effectiveRate,
      lineTotal,
      deductedInBaseUnit: deductedBase,
      remainingAfterSale: Math.max(0, remainingAfter),
    });
    onClose();
  }

  const activeSuit = splitSuits.find((p) => p.id === selectedSuitId) || splitSuits[0] || null;
  const activePieceAvail = activeSuit
    ? suitPiece === 'shirt'
      ? activeSuit.shirt_qty || 0
      : suitPiece === 'trouser'
      ? activeSuit.trouser_qty || 0
      : activeSuit.dupatta_qty || 0
    : 0;
  const activePiecePrice = activeSuit
    ? suitPiece === 'shirt'
      ? activeSuit.shirt_price || 0
      : suitPiece === 'trouser'
      ? activeSuit.trouser_price || 0
      : activeSuit.dupatta_price || 0
    : 0;

  function confirmSuitPiece() {
    if (!activeSuit) return;
    const q = Math.max(1, Math.floor(Number(suitPieceQty) || 1));
    if (q > activePieceAvail) return;
    onAddSelection({
      mode: 'suit_piece',
      suitProduct: activeSuit,
      suitComponent: suitPiece,
      unit: 'custom',
      quantity: q,
      ratePerUnit: activePiecePrice,
      lineTotal: activePiecePrice * q,
      deductedInBaseUnit: q,
      remainingAfterSale: activePieceAvail - q,
    });
    onClose();
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-3 backdrop-blur-xs">
      <div className="w-full max-w-2xl max-h-[92vh] overflow-y-auto rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-2xl text-xs">
        <div className="sticky top-0 z-10 flex items-center justify-between bg-[#0B1A33] px-5 py-3.5 text-white">
          <div className="flex items-center gap-2 font-bold text-sm">
            <Scissors className="h-4 w-4 text-[#D6AF37]" />
            {isUrdu ? 'کپڑا کٹنگ / پورا تھان / سوٹ پیس فروخت' : 'Sell Fabric Cut / Full Thaan / Suit Piece'}
          </div>
          <button type="button" onClick={onClose}><X className="h-5 w-5" /></button>
        </div>

        <div className="p-4 space-y-4">
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => setTab('thaan')}
              className={`px-3 py-1.5 rounded-lg font-bold ${tab === 'thaan' ? 'bg-[#0B1A33] text-white' : 'bg-slate-100 dark:bg-slate-800'}`}
            >
              {isUrdu ? `تھان اور کٹنگ (${availableThaans.length})` : `Fabric Thaans (${availableThaans.length})`}
            </button>
            <button
              type="button"
              onClick={() => setTab('suit')}
              className={`px-3 py-1.5 rounded-lg font-bold ${tab === 'suit' ? 'bg-[#0B1A33] text-white' : 'bg-slate-100 dark:bg-slate-800'}`}
            >
              {isUrdu ? `الگ سوٹ پیسز (${splitSuits.length})` : `Split Suit Pieces (${splitSuits.length})`}
            </button>
          </div>

          <div className="relative">
            <Search className="h-3.5 w-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={isUrdu ? 'تھان کوڈ، رنگ، برانڈ تلاش کریں...' : 'Search thaan code, fabric, colour, brand...'}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 pl-8 pr-3 py-2"
            />
          </div>

          {tab === 'thaan' ? (
            availableThaans.length === 0 ? (
              <div className="rounded-lg border border-dashed p-6 text-center text-slate-500">
                {isUrdu ? 'کوئی دستیاب تھان نہیں ملا۔ اسٹاک میں تھان شامل کریں۔' : 'No in-stock fabric thaans found. Add thaans in Stock → Fabric Thaan & Cutting.'}
              </div>
            ) : (
              <div className="space-y-3">
                <div className="max-h-44 overflow-y-auto grid grid-cols-1 sm:grid-cols-2 gap-2 pr-1">
                  {availableThaans.map((t) => {
                    const selected = activeThaan?.id === t.id;
                    return (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => {
                          setSelectedThaanId(t.id);
                          setUnit(t.baseUnit);
                          setCustomRateStr('');
                        }}
                        className={`text-left rounded-lg border p-2.5 flex items-center gap-2.5 transition ${
                          selected
                            ? 'border-[#1D4ED8] bg-blue-50 dark:bg-blue-950/40 ring-1 ring-[#1D4ED8]'
                            : 'border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800'
                        }`}
                      >
                        <span
                          className="h-8 w-8 rounded-md border border-slate-300 shrink-0"
                          style={{ backgroundColor: t.colorHex }}
                        />
                        <div className="min-w-0">
                          <div className="font-bold text-[#0B1A33] dark:text-white truncate">{t.fabricName}</div>
                          <div className="text-[10px] text-slate-500 truncate">
                            {t.thaanCode} · {t.colorName}
                          </div>
                          <div className="text-[10px] font-bold text-emerald-700 dark:text-emerald-400">
                            Rem: {t.remainingLength} {getUnitLabel(t.baseUnit, unitConfig, isUrdu)}
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>

                {activeThaan && (
                  <div className="rounded-xl bg-slate-50 dark:bg-slate-800/70 p-3.5 space-y-3">
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => setSaleMode('fabric_cut')}
                        className={`flex-1 rounded-lg py-2 font-bold border ${
                          saleMode === 'fabric_cut'
                            ? 'bg-[#1D4ED8] text-white border-[#1D4ED8]'
                            : 'bg-white dark:bg-slate-900 border-slate-300 dark:border-slate-600'
                        }`}
                      >
                        {isUrdu ? 'کٹنگ (میٹر/گز/یارڈ/فٹ)' : 'Partial Cut Sale'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setSaleMode('full_thaan')}
                        className={`flex-1 rounded-lg py-2 font-bold border ${
                          saleMode === 'full_thaan'
                            ? 'bg-[#0B1A33] text-white border-[#0B1A33]'
                            : 'bg-white dark:bg-slate-900 border-slate-300 dark:border-slate-600'
                        }`}
                      >
                        {isUrdu ? `مکمل تھان (${activeThaan.remainingLength})` : `Full Thaan (${activeThaan.remainingLength} ${activeThaan.baseUnit})`}
                      </button>
                    </div>

                    {saleMode === 'fabric_cut' && (
                      <div className="grid grid-cols-3 gap-2">
                        <div>
                          <label className="text-[10px] text-slate-500">{isUrdu ? 'اکائی' : 'Unit'}</label>
                          <select
                            value={unit}
                            onChange={(e) => {
                              setUnit(e.target.value as FabricMeasurementUnit);
                              setCustomRateStr('');
                            }}
                            className="mt-0.5 w-full rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-2 py-2"
                          >
                            {UNITS.map((u) => (
                              <option key={u} value={u}>
                                {FABRIC_UNIT_LABELS[u].en} ({FABRIC_UNIT_LABELS[u].ur})
                              </option>
                            ))}
                          </select>
                        </div>
                        <div>
                          <label className="text-[10px] text-slate-500">{isUrdu ? 'مقدار (0.5 / 1.25 / 2.5)' : 'Length (Fractional OK)'}</label>
                          <input
                            type="number"
                            step="0.001"
                            min="0.001"
                            value={qtyStr}
                            onChange={(e) => setQtyStr(e.target.value)}
                            className="mt-0.5 w-full rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-2.5 py-2 tabular-nums font-bold"
                          />
                        </div>
                        <div>
                          <label className="text-[10px] text-slate-500">{isUrdu ? 'ریٹ (PKR)' : 'Rate / Unit'}</label>
                          <input
                            type="number"
                            min="0"
                            placeholder={String(autoRate)}
                            value={customRateStr}
                            onChange={(e) => setCustomRateStr(e.target.value)}
                            className="mt-0.5 w-full rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-2.5 py-2 tabular-nums"
                          />
                        </div>
                      </div>
                    )}

                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 p-3">
                      <div>
                        <div className="text-[10px] text-slate-500">
                          {isUrdu ? 'کٹنے کے بعد بقیہ:' : 'Projected Remaining:'}{' '}
                          <span className={`font-bold tabular-nums ${isOver ? 'text-red-600' : 'text-emerald-600'}`}>
                            {remainingAfter} {activeThaan.baseUnit}
                          </span>
                        </div>
                        {unit !== activeThaan.baseUnit && saleMode === 'fabric_cut' && (
                          <div className="text-[10px] text-slate-500">
                            Converts to {deductedBase} {activeThaan.baseUnit}
                          </div>
                        )}
                      </div>
                      <div className="text-right">
                        <div className="text-[10px] text-slate-500">{isUrdu ? 'کل قیمت' : 'Line Total'}</div>
                        <div className="text-lg font-bold text-[#0B1A33] dark:text-[#D6AF37] tabular-nums">
                          Rs {lineTotal.toLocaleString()}
                        </div>
                      </div>
                    </div>

                    {isOver && (
                      <div className="text-red-600 font-semibold text-[11px]">
                        {isUrdu ? 'مطلوبہ مقدار تھان کی بقیہ لمبائی سے زیادہ ہے۔' : 'Requested length exceeds remaining stock in this thaan!'}
                      </div>
                    )}

                    <button
                      type="button"
                      disabled={isOver}
                      onClick={confirmThaan}
                      className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-40 py-2.5 font-bold text-white"
                    >
                      <CheckCircle2 className="h-4 w-4" />
                      {isUrdu ? 'بل میں شامل کریں اور تھان سے کاٹیں' : 'Add to Cart & Cut From Thaan'}
                    </button>
                  </div>
                )}
              </div>
            )
          ) : splitSuits.length === 0 ? (
            <div className="rounded-lg border border-dashed p-6 text-center text-slate-500">
              {isUrdu
                ? 'کوئی الگ شدہ سوٹ پیسز موجود نہیں۔ اسٹاک → بغیر سلے سوٹ میں سوٹ تقسیم کریں۔'
                : 'No split suit pieces available. Split a suit first in Stock → Fabric Thaan & Cutting → Unstitched Suits.'}
            </div>
          ) : (
            <div className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {splitSuits.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => setSelectedSuitId(p.id)}
                    className={`text-left rounded-lg border p-2.5 ${
                      activeSuit?.id === p.id ? 'border-[#1D4ED8] bg-blue-50 dark:bg-blue-950/40' : 'border-slate-200 dark:border-slate-700'
                    }`}
                  >
                    <div className="font-bold">{p.name}</div>
                    <div className="text-[10px] text-slate-500">
                      Shirt: {p.shirt_qty || 0} · Trouser: {p.trouser_qty || 0} · Dupatta: {p.dupatta_qty || 0}
                    </div>
                  </button>
                ))}
              </div>
              {activeSuit && (
                <div className="rounded-xl bg-slate-50 dark:bg-slate-800 p-3 space-y-3">
                  <div className="grid grid-cols-3 gap-2">
                    {(['shirt', 'trouser', 'dupatta'] as const).map((comp) => (
                      <button
                        key={comp}
                        type="button"
                        onClick={() => setSuitPiece(comp)}
                        className={`rounded-lg py-2 font-bold capitalize border ${
                          suitPiece === comp ? 'bg-[#0B1A33] text-white' : 'bg-white dark:bg-slate-900 border-slate-300 dark:border-slate-600'
                        }`}
                      >
                        {comp}
                      </button>
                    ))}
                  </div>
                  <div className="flex items-center justify-between gap-3">
                    <div>
                      <span className="text-slate-500">Avail: </span><b>{activePieceAvail}</b> · Price: <b>Rs {activePiecePrice}</b>
                    </div>
                    <input
                      type="number"
                      min="1"
                      max={Math.max(1, activePieceAvail)}
                      value={suitPieceQty}
                      onChange={(e) => setSuitPieceQty(e.target.value)}
                      className="w-20 rounded-lg border px-2 py-1.5 dark:bg-slate-900 dark:border-slate-600 tabular-nums"
                    />
                  </div>
                  <button
                    type="button"
                    disabled={activePieceAvail < 1}
                    onClick={confirmSuitPiece}
                    className="w-full rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-40 py-2 font-bold text-white"
                  >
                    {isUrdu ? 'پیس بل میں شامل کریں' : 'Add Piece to Cart'}
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
