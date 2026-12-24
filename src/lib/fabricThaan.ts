/**
 * Complete Fabric Thaan, Cutting, Measurement, Colour-Wise & Unstitched Suit Engine.
 * Integrates directly into the SAME existing Muzammil Collection Firebase DB under:
 *   - shops/{shopId}/fabric_thaans/{thaanId}
 *   - shops/{shopId}/fabric_thaan_costs/{thaanId}   (strictly owner / canViewPurchasePrice)
 *   - shops/{shopId}/fabric_cut_logs/{logId}         (append-only audit history)
 *   - shops/{shopId}/fabric_settings/{units|categories|colors}
 *   - shops/{shopId}/products/{productId}            (unstitched suits & linked fabric items)
 */
import {
  collection,
  doc,
  onSnapshot,
  query,
  orderBy,
  limit,
  where,
  setDoc,
  runTransaction,
  type Unsubscribe,
} from 'firebase/firestore';
import { db } from './firebase';
import { getUtcIsoNow } from './timePkt';
import { COLOR_MASTER_GROUPS } from './colorMaster';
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

// ---------------------------------------------------------------------------
// Precision Helper (3 decimal places — avoids IEEE-754 drift like 48.75000001)
// ---------------------------------------------------------------------------
export function roundQty(val: number): number {
  const n = Number(val);
  if (!Number.isFinite(n)) return 0;
  return Math.round(n * 1000) / 1000;
}

export function roundMoney(val: number): number {
  const n = Number(val);
  if (!Number.isFinite(n)) return 0;
  return Math.round(n * 100) / 100;
}

// ---------------------------------------------------------------------------
// Default Fabric Categories (Group A, Group B, Group C — Urdu + English)
// ---------------------------------------------------------------------------
export const DEFAULT_FABRIC_CATEGORIES: FabricCategoryEntry[] = [
  // Group A — Cotton & Cotton Fabrics
  { id: 'cat_a_cotton', group: 'A', nameEn: 'Cotton', nameUr: 'کاٹن', active: true },
  { id: 'cat_a_pure_cotton', group: 'A', nameEn: 'Pure Cotton', nameUr: 'خالص کاٹن', active: true },
  { id: 'cat_a_white_cotton', group: 'A', nameEn: 'White Cotton Thaan', nameUr: 'سفید کاٹن تھان', active: true },
  { id: 'cat_a_coloured_cotton', group: 'A', nameEn: 'Coloured Cotton', nameUr: 'رنگین کاٹن', active: true },
  { id: 'cat_a_printed_cotton', group: 'A', nameEn: 'Printed Cotton', nameUr: 'پرنٹڈ کاٹن', active: true },
  { id: 'cat_a_plain_cotton', group: 'A', nameEn: 'Plain Cotton', nameUr: 'سادہ کاٹن', active: true },
  { id: 'cat_a_dyed_cotton', group: 'A', nameEn: 'Dyed Cotton', nameUr: 'ڈائیڈ کاٹن', active: true },
  { id: 'cat_a_cotton_suiting', group: 'A', nameEn: 'Cotton Suiting', nameUr: 'کاٹن سوٹنگ', active: true },
  { id: 'cat_a_cotton_lawn', group: 'A', nameEn: 'Cotton Lawn', nameUr: 'کاٹن لان', active: true },
  { id: 'cat_a_cotton_cambric', group: 'A', nameEn: 'Cotton Cambric', nameUr: 'کاٹن کیمبرک', active: true },
  { id: 'cat_a_cotton_khaddar', group: 'A', nameEn: 'Cotton Khaddar', nameUr: 'کاٹن کھدر', active: true },
  { id: 'cat_a_cotton_satin', group: 'A', nameEn: 'Cotton Satin', nameUr: 'کاٹن ساٹن', active: true },
  { id: 'cat_a_blended_cotton', group: 'A', nameEn: 'Blended Cotton', nameUr: 'بلینڈڈ کاٹن', active: true },

  // Group B — Wash & Wear Fabrics
  { id: 'cat_b_ww', group: 'B', nameEn: 'Wash & Wear', nameUr: 'واش اینڈ ویئر', active: true },
  { id: 'cat_b_ww_premium', group: 'B', nameEn: 'Premium Wash & Wear', nameUr: 'پریمیم واش اینڈ ویئر', active: true },
  { id: 'cat_b_ww_soft', group: 'B', nameEn: 'Soft Wash & Wear', nameUr: 'نرم واش اینڈ ویئر', active: true },
  { id: 'cat_b_ww_summer', group: 'B', nameEn: 'Summer Wash & Wear', nameUr: 'سمر واش اینڈ ویئر', active: true },
  { id: 'cat_b_ww_winter', group: 'B', nameEn: 'Winter Wash & Wear', nameUr: 'ونٹر واش اینڈ ویئر', active: true },
  { id: 'cat_b_ww_plain', group: 'B', nameEn: 'Plain Wash & Wear', nameUr: 'سادہ واش اینڈ ویئر', active: true },
  { id: 'cat_b_ww_printed', group: 'B', nameEn: 'Printed Wash & Wear', nameUr: 'پرنٹڈ واش اینڈ ویئر', active: true },
  { id: 'cat_b_ww_dyed', group: 'B', nameEn: 'Dyed Wash & Wear', nameUr: 'ڈائیڈ واش اینڈ ویئر', active: true },
  { id: 'cat_b_ww_suiting', group: 'B', nameEn: 'Wash & Wear Suiting', nameUr: 'واش اینڈ ویئر سوٹنگ', active: true },

  // Group C — Other Common Fabrics
  { id: 'cat_c_lawn', group: 'C', nameEn: 'Lawn', nameUr: 'لان', active: true },
  { id: 'cat_c_cambric', group: 'C', nameEn: 'Cambric', nameUr: 'کیمبرک', active: true },
  { id: 'cat_c_khaddar', group: 'C', nameEn: 'Khaddar', nameUr: 'کھدر', active: true },
  { id: 'cat_c_linen', group: 'C', nameEn: 'Linen', nameUr: 'لیلن', active: true },
  { id: 'cat_c_karandi', group: 'C', nameEn: 'Karandi', nameUr: 'کرنڈی', active: true },
  { id: 'cat_c_boski', group: 'C', nameEn: 'Boski', nameUr: 'بوسکی', active: true },
  { id: 'cat_c_silk', group: 'C', nameEn: 'Silk', nameUr: 'سلک / ریشم', active: true },
  { id: 'cat_c_art_silk', group: 'C', nameEn: 'Artificial Silk', nameUr: 'آرٹیفیشل سلک', active: true },
  { id: 'cat_c_satin', group: 'C', nameEn: 'Satin', nameUr: 'ساٹن', active: true },
  { id: 'cat_c_chiffon', group: 'C', nameEn: 'Chiffon', nameUr: 'شفون', active: true },
  { id: 'cat_c_georgette', group: 'C', nameEn: 'Georgette', nameUr: 'جارجٹ', active: true },
  { id: 'cat_c_organza', group: 'C', nameEn: 'Organza', nameUr: 'آرگنزا', active: true },
  { id: 'cat_c_velvet', group: 'C', nameEn: 'Velvet', nameUr: 'مخمل / ویلوٹ', active: true },
  { id: 'cat_c_marina', group: 'C', nameEn: 'Marina', nameUr: 'مرینہ', active: true },
  { id: 'cat_c_fleece', group: 'C', nameEn: 'Fleece', nameUr: 'فلیس', active: true },
  { id: 'cat_c_polyester', group: 'C', nameEn: 'Polyester', nameUr: 'پالئیسٹر', active: true },
  { id: 'cat_c_viscose', group: 'C', nameEn: 'Viscose', nameUr: 'وسکوس', active: true },
  { id: 'cat_c_denim', group: 'C', nameEn: 'Denim', nameUr: 'ڈینم / جینز', active: true },
  { id: 'cat_c_jersey', group: 'C', nameEn: 'Jersey', nameUr: 'جرسی', active: true },
  { id: 'cat_c_wool', group: 'C', nameEn: 'Wool', nameUr: 'اون / وول', active: true },
  { id: 'cat_c_blended', group: 'C', nameEn: 'Blended Fabrics', nameUr: 'بلینڈڈ کپڑا', active: true },
  { id: 'cat_c_embroidered', group: 'C', nameEn: 'Embroidered Fabrics', nameUr: 'کڑھائی والا کپڑا', active: true },
  { id: 'cat_c_fancy', group: 'C', nameEn: 'Fancy Fabrics', nameUr: 'فینسی کپڑا', active: true },
  { id: 'cat_c_wedding', group: 'C', nameEn: 'Wedding & Party Fabrics', nameUr: 'شادی اور پارٹی کپڑا', active: true },
  { id: 'cat_c_suiting_shirting', group: 'C', nameEn: 'Suiting & Shirting', nameUr: 'سوٹنگ اور شرٹنگ', active: true },
  { id: 'cat_c_seasonal', group: 'C', nameEn: 'Seasonal Fabrics', nameUr: 'موسمی کپڑا', active: true },
];

export const FABRIC_GROUP_META: Record<'A' | 'B' | 'C' | 'custom', { en: string; ur: string }> = {
  A: { en: 'Group A — Cotton & Cotton Fabrics', ur: 'گروپ A — کاٹن اور کاٹن کپڑے' },
  B: { en: 'Group B — Wash & Wear Fabrics', ur: 'گروپ B — واش اینڈ ویئر' },
  C: { en: 'Group C — Other Common Fabrics', ur: 'گروپ C — دیگر عام کپڑے' },
  custom: { en: 'Custom Shop Categories', ur: 'دکان کی اپنی اقسام' },
};

// ---------------------------------------------------------------------------
// Default Measurement Units (Configurable per shop — never assume Yard == Gaz == Meter!)
// ---------------------------------------------------------------------------
export const FABRIC_UNIT_LABELS: Record<FabricMeasurementUnit, { en: string; ur: string; short: string }> = {
  meter: { en: 'Meter', ur: 'میٹر', short: 'm' },
  yard: { en: 'Yard', ur: 'یارڈ', short: 'yd' },
  gaz: { en: 'Gaz', ur: 'گز', short: 'gaz' },
  foot: { en: 'Foot', ur: 'فٹ', short: 'ft' },
  inch: { en: 'Inch', ur: 'انچ', short: 'in' },
  custom: { en: 'Custom Unit', ur: 'مخصوص اکائی', short: 'unit' },
};

export function createDefaultUnitConfig(shopId: string): FabricUnitConfig {
  return {
    id: 'units',
    shopId,
    defaultUnit: 'meter',
    customUnitNameEn: 'Piece',
    customUnitNameUr: 'پیس',
    // Standard mathematical ratios to meters (shopkeeper can customize Gaz/Yard/Custom anytime!)
    toMeters: {
      meter: 1,
      yard: 0.9144,
      gaz: 0.9144,
      foot: 0.3048,
      inch: 0.0254,
      custom: 1,
    },
    updatedAtUtc: getUtcIsoNow(),
  };
}

export function getUnitLabel(
  unit: FabricMeasurementUnit,
  cfg?: FabricUnitConfig | null,
  isUrdu = false
): string {
  if (unit === 'custom' && cfg) {
    return isUrdu ? cfg.customUnitNameUr || cfg.customUnitNameEn : cfg.customUnitNameEn;
  }
  return isUrdu ? FABRIC_UNIT_LABELS[unit].ur : FABRIC_UNIT_LABELS[unit].en;
}

// ---------------------------------------------------------------------------
// Default Fabric Colour Swatches (24+ leveraging existing colorMaster.ts)
// ---------------------------------------------------------------------------
const PRIORITY_FABRIC_COLOR_NAMES = [
  'White',
  'Off White',
  'Cream',
  'Black',
  'Blue',
  'Navy Blue',
  'Sky Blue',
  'Light Blue',
  'Dark Blue',
  'Grey',
  'Brown',
  'Green',
  'Red',
  'Maroon',
  'Pink',
  'Yellow',
  'Orange',
  'Purple',
  'Beige',
  'Skin',
  'Peach',
  'Golden',
  'Silver',
  'Ivory',
];

export function createDefaultFabricColors(): FabricColorOption[] {
  const flatMaster = COLOR_MASTER_GROUPS.flatMap((g) => g.colors);
  const byName = new Map(flatMaster.map((c) => [c.name.toLowerCase(), c]));
  const items: FabricColorOption[] = PRIORITY_FABRIC_COLOR_NAMES.map((name) => {
    const found = byName.get(name.toLowerCase());
    const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '_');
    return {
      id: `fcol_${slug}`,
      nameEn: name,
      nameUr: found?.urduName || name,
      hexCode: found?.hexCode || '#64748B',
      active: true,
    };
  });
  // Add common Pakistani suiting shades if not already listed
  const extra: Array<{ en: string; ur: string; hex: string }> = [
    { en: 'Ferozi / Turquoise', ur: 'فیروزی', hex: '#06B6D4' },
    { en: 'Mehndi Green', ur: 'مہندی سبز', hex: '#657C2A' },
    { en: 'Bottle Green', ur: 'بوٹل گرین', hex: '#064E3B' },
    { en: 'Mustard', ur: 'مسٹرڈ / سرسوں', hex: '#CA8A04' },
    { en: 'Tea Pink', ur: 'ٹی پنک', hex: '#E18D96' },
    { en: 'Dark Brown / Coffee', ur: 'گہرا بھورا / کافی', hex: '#4B2E1E' },
    { en: 'Charcoal', ur: 'چارکول گرے', hex: '#374151' },
    { en: 'Rust', ur: 'رسٹ / زنگ', hex: '#B45309' },
  ];
  for (const e of extra) {
    const slug = e.en.toLowerCase().replace(/[^a-z0-9]+/g, '_');
    items.push({ id: `fcol_${slug}`, nameEn: e.en, nameUr: e.ur, hexCode: e.hex, active: true });
  }
  return items;
}

// ---------------------------------------------------------------------------
// Pure Conversion, Pricing, Cutting & Unstitched Suit Math (Unit-Testable!)
// ---------------------------------------------------------------------------
export function convertLength(
  qty: number,
  fromUnit: FabricMeasurementUnit,
  toUnit: FabricMeasurementUnit,
  unitConfig?: Pick<FabricUnitConfig, 'toMeters'> | null
): number {
  const safeQty = Number(qty);
  if (!Number.isFinite(safeQty) || safeQty <= 0) return 0;
  if (fromUnit === toUnit) return roundQty(safeQty);
  const map = unitConfig?.toMeters || {
    meter: 1,
    yard: 0.9144,
    gaz: 0.9144,
    foot: 0.3048,
    inch: 0.0254,
    custom: 1,
  };
  const fromFactor = Math.max(0.0001, Number(map[fromUnit] || 1));
  const toFactor = Math.max(0.0001, Number(map[toUnit] || 1));
  const meters = safeQty * fromFactor;
  return roundQty(meters / toFactor);
}

export function resolveUnitRateFromThaan(
  thaan: Pick<FabricThaanRecord, 'baseUnit' | 'sellingPricePerUnit' | 'sellingPriceFullThaan' | 'originalLength'>,
  targetUnit: FabricMeasurementUnit,
  unitConfig?: Pick<FabricUnitConfig, 'toMeters'> | null
): number {
  const explicit = Number(thaan.sellingPricePerUnit?.[targetUnit] || 0);
  if (explicit > 0) return roundMoney(explicit);
  const baseExplicit = Number(thaan.sellingPricePerUnit?.[thaan.baseUnit] || 0);
  const baseRate =
    baseExplicit > 0
      ? baseExplicit
      : thaan.originalLength > 0
      ? thaan.sellingPriceFullThaan / thaan.originalLength
      : 0;
  if (baseRate <= 0) return 0;
  // 1 targetUnit = X baseUnits => price per targetUnit = baseRate * X
  const basePerTarget = convertLength(1, targetUnit, thaan.baseUnit, unitConfig);
  return roundMoney(baseRate * basePerTarget);
}

export function computeFabricLineTotal(quantity: number, ratePerUnit: number): number {
  const q = roundQty(quantity);
  const r = Math.max(0, Number(ratePerUnit) || 0);
  if (q <= 0 || r <= 0) return 0;
  return roundMoney(q * r);
}

export function computeThaanStatus(
  remainingLength: number,
  originalLength: number,
  lowStockPct = 0.2
): FabricThaanRecord['status'] {
  if (remainingLength <= 0.0005) return 'sold_out';
  if (originalLength > 0 && remainingLength / originalLength <= lowStockPct) return 'low_stock';
  return 'in_stock';
}

export type DeductThaanResult =
  | {
      ok: true;
      deductedInBaseUnit: number;
      previousRemaining: number;
      newRemaining: number;
      newStatus: FabricThaanRecord['status'];
    }
  | { ok: false; error: string };

/** Strictly blocks negative stock and converts sold unit to thaan base unit accurately. */
export function deductThaanLength(
  thaan: Pick<FabricThaanRecord, 'baseUnit' | 'originalLength' | 'remainingLength' | 'fabricName' | 'thaanCode'>,
  soldQty: number,
  soldUnit: FabricMeasurementUnit,
  unitConfig?: Pick<FabricUnitConfig, 'toMeters'> | null
): DeductThaanResult {
  const q = roundQty(soldQty);
  if (q <= 0) {
    return { ok: false, error: 'Quantity must be greater than zero.' };
  }
  const deducted = convertLength(q, soldUnit, thaan.baseUnit, unitConfig);
  const prev = roundQty(thaan.remainingLength);
  if (deducted > prev + 0.0005) {
    return {
      ok: false,
      error: `Insufficient fabric in ${thaan.fabricName} (${thaan.thaanCode}): available ${prev} ${thaan.baseUnit}, requested ${deducted} ${thaan.baseUnit}.`,
    };
  }
  const next = roundQty(Math.max(0, prev - deducted));
  return {
    ok: true,
    deductedInBaseUnit: deducted,
    previousRemaining: prev,
    newRemaining: next,
    newStatus: computeThaanStatus(next, thaan.originalLength),
  };
}

export function computeFabricProfit(
  sellingTotal: number,
  purchaseCostPerBaseUnit: number,
  deductedInBaseUnit: number
): { cogs: number; profit: number; marginPct: number } {
  const sale = roundMoney(Math.max(0, sellingTotal));
  const cogs = roundMoney(Math.max(0, purchaseCostPerBaseUnit) * Math.max(0, deductedInBaseUnit));
  const profit = roundMoney(sale - cogs);
  const marginPct = sale > 0 ? roundMoney((profit / sale) * 100) : 0;
  return { cogs, profit, marginPct };
}

export type SplitSuitResult =
  | {
      ok: true;
      nextCompleteSuitQty: number;
      nextShirtQty: number;
      nextTrouserQty: number;
      nextDupattaQty: number;
    }
  | { ok: false; error: string };

/** Splits complete unstitched suit(s) into separate Shirt/Trouser/Dupatta pieces with ZERO double-counting. */
export function splitUnstitchedSuitIntoComponents(
  product: Pick<Product, 'quantity' | 'suit_type' | 'shirt_qty' | 'trouser_qty' | 'dupatta_qty' | 'name'>,
  suitsToSplit = 1
): SplitSuitResult {
  const count = Math.floor(Number(suitsToSplit) || 0);
  if (count <= 0) {
    return { ok: false, error: 'Number of suits to split must be at least 1.' };
  }
  const avail = Math.floor(Number(product.quantity) || 0);
  if (avail < count) {
    return {
      ok: false,
      error: `Only ${avail} complete suit(s) available for "${product.name}". Cannot split ${count}.`,
    };
  }
  const isThreePiece = product.suit_type === '3-piece' || product.suit_type === undefined;
  return {
    ok: true,
    nextCompleteSuitQty: avail - count,
    nextShirtQty: Math.max(0, Number(product.shirt_qty || 0)) + count,
    nextTrouserQty: Math.max(0, Number(product.trouser_qty || 0)) + count,
    nextDupattaQty: Math.max(0, Number(product.dupatta_qty || 0)) + (isThreePiece ? count : 0),
  };
}

export type SellSuitComponentResult =
  | { ok: true; field: 'shirt_qty' | 'trouser_qty' | 'dupatta_qty'; prevQty: number; nextQty: number }
  | { ok: false; error: string };

export function sellSuitComponent(
  product: Pick<Product, 'shirt_qty' | 'trouser_qty' | 'dupatta_qty' | 'allow_split_sale' | 'name'>,
  component: 'shirt' | 'trouser' | 'dupatta',
  qty = 1
): SellSuitComponentResult {
  if (!product.allow_split_sale) {
    return { ok: false, error: `Separate component sale is not enabled for "${product.name}".` };
  }
  const field: 'shirt_qty' | 'trouser_qty' | 'dupatta_qty' =
    component === 'shirt' ? 'shirt_qty' : component === 'trouser' ? 'trouser_qty' : 'dupatta_qty';
  const prev = Math.max(0, Math.floor(Number(product[field] || 0)));
  const sell = Math.max(1, Math.floor(Number(qty) || 0));
  if (prev < sell) {
    return {
      ok: false,
      error: `Insufficient ${component} stock for "${product.name}": available ${prev}, requested ${sell}.`,
    };
  }
  return { ok: true, field, prevQty: prev, nextQty: prev - sell };
}

// ---------------------------------------------------------------------------
// Urdu + English Offline Voice / Quick-Text Fabric & Thaan Parser (Zero Paid AI)
// ---------------------------------------------------------------------------
export interface ParsedFabricVoiceEntry {
  isFabric: boolean;
  fabricName?: string;
  categoryGroup?: 'A' | 'B' | 'C';
  colorName?: string;
  colorHex?: string;
  length?: number;
  unit?: FabricMeasurementUnit;
  isFullThaan?: boolean;
  isSuit?: boolean;
  suitType?: '2-piece' | '3-piece';
  price?: number;
}

export function parseFabricVoiceText(input: string): ParsedFabricVoiceEntry {
  const raw = (input || '').trim();
  const low = raw.toLowerCase();
  if (!raw) return { isFabric: false };

  const isFullThaan = /thaan|than|تھان|roll|رول/.test(low);
  const isSuit = /suit|سوٹ|unstitched|بغیر سلا/.test(low);
  const isThreePiece = /3\s*piece|three\s*piece|تھری پیس|3\s*پیس/.test(low);
  const isTwoPiece = /2\s*piece|two\s*piece|ٹو پیس|2\s*پیس/.test(low);

  let unit: FabricMeasurementUnit | undefined;
  if (/meter|metre|میٹر|\bm\b/.test(low)) unit = 'meter';
  else if (/yard|یارڈ|\byd\b/.test(low)) unit = 'yard';
  else if (/gaz|گز/.test(low)) unit = 'gaz';
  else if (/foot|feet|فٹ|\bft\b/.test(low)) unit = 'foot';
  else if (/inch|انچ/.test(low)) unit = 'inch';

  let categoryGroup: 'A' | 'B' | 'C' | undefined;
  let fabricName: string | undefined;
  if (/wash\s*(&|and)?\s*wear|واش اینڈ ویئر|واش ویئر/.test(low)) {
    categoryGroup = 'B';
    fabricName = 'Wash & Wear';
  } else if (/cotton|کاٹن/.test(low)) {
    categoryGroup = 'A';
    fabricName = /white|سفید/.test(low) ? 'White Cotton Thaan' : 'Cotton';
  } else if (/lawn|لان/.test(low)) {
    categoryGroup = 'C';
    fabricName = 'Lawn';
  } else if (/khaddar|کھدر/.test(low)) {
    categoryGroup = 'C';
    fabricName = 'Khaddar';
  } else if (/linen|لیلن/.test(low)) {
    categoryGroup = 'C';
    fabricName = 'Linen';
  } else if (/karandi|کرنڈی/.test(low)) {
    categoryGroup = 'C';
    fabricName = 'Karandi';
  } else if (/boski|بوسکی/.test(low)) {
    categoryGroup = 'C';
    fabricName = 'Boski';
  } else if (/silk|سلک|ریشم/.test(low)) {
    categoryGroup = 'C';
    fabricName = 'Silk';
  } else if (/chiffon|شفون/.test(low)) {
    categoryGroup = 'C';
    fabricName = 'Chiffon';
  } else if (/velvet|مخمل|ویلوٹ/.test(low)) {
    categoryGroup = 'C';
    fabricName = 'Velvet';
  } else if (/cambric|کیمبرک/.test(low)) {
    categoryGroup = 'C';
    fabricName = 'Cambric';
  }

  let colorName: string | undefined;
  let colorHex: string | undefined;
  const colorHints: Array<{ re: RegExp; en: string; hex: string }> = [
    { re: /off\s*white|آف وائٹ/, en: 'Off White', hex: '#FAF9F6' },
    { re: /white|سفید/, en: 'White', hex: '#FFFFFF' },
    { re: /black|کالا|سیاہ/, en: 'Black', hex: '#111827' },
    { re: /navy|نیوی/, en: 'Navy Blue', hex: '#1E3A8A' },
    { re: /sky\s*blue|آسمانی/, en: 'Sky Blue', hex: '#38BDF8' },
    { re: /blue|نیلا/, en: 'Blue', hex: '#2563EB' },
    { re: /maroon|میرون|عنابی/, en: 'Maroon', hex: '#800000' },
    { re: /red|لال|سرخ/, en: 'Red', hex: '#DC2626' },
    { re: /green|سبز|ہرا/, en: 'Green', hex: '#16A34A' },
    { re: /brown|بھورا/, en: 'Brown', hex: '#78350F' },
    { re: /grey|gray|گرے|سرمئی/, en: 'Grey', hex: '#6B7280' },
    { re: /cream|کریم/, en: 'Cream', hex: '#FEF3C7' },
    { re: /pink|گلابی/, en: 'Pink', hex: '#EC4899' },
    { re: /yellow|پیلا/, en: 'Yellow', hex: '#EAB308' },
  ];
  for (const h of colorHints) {
    if (h.re.test(low)) {
      colorName = h.en;
      colorHex = h.hex;
      break;
    }
  }

  // Extract length right before unit keyword if possible (e.g. "50 meter", "2.5 میٹر")
  const lenMatch = raw.match(/(\d+(?:\.\d+)?)\s*(?:meter|metre|میٹر|yard|یارڈ|gaz|گز|foot|feet|فٹ|inch|انچ|thaan|تھان)/i);
  const length = lenMatch ? roundQty(Number(lenMatch[1])) : undefined;

  const priceMatch = raw.match(/(?:rs\.?|pkr|rupees?|روپے|قیمت|rate)\s*(\d+(?:\.\d+)?)|(\d+(?:\.\d+)?)\s*(?:rs\.?|pkr|روپے)/i);
  const price = priceMatch ? roundMoney(Number(priceMatch[1] || priceMatch[2])) : undefined;

  const isFabric = Boolean(isFullThaan || unit || fabricName || (isSuit && (isThreePiece || isTwoPiece)));
  return {
    isFabric,
    fabricName,
    categoryGroup,
    colorName,
    colorHex,
    length,
    unit: unit || (isFullThaan ? 'meter' : undefined),
    isFullThaan,
    isSuit,
    suitType: isThreePiece ? '3-piece' : isTwoPiece ? '2-piece' : undefined,
    price,
  };
}

// ---------------------------------------------------------------------------
// Firestore Subscriptions & Mutations (Same Existing DB, Strictly Shop-Scoped)
// ---------------------------------------------------------------------------
export function subscribeFabricUnitConfig(
  shopId: string,
  cb: (cfg: FabricUnitConfig) => void
): Unsubscribe {
  return onSnapshot(
    doc(db, 'shops', shopId, 'fabric_settings', 'units'),
    (snap) => {
      if (snap.exists()) {
        const d = snap.data() as Partial<FabricUnitConfig>;
        const def = createDefaultUnitConfig(shopId);
        cb({
          ...def,
          ...d,
          toMeters: { ...def.toMeters, ...(d.toMeters || {}) },
        });
      } else {
        cb(createDefaultUnitConfig(shopId));
      }
    },
    () => cb(createDefaultUnitConfig(shopId))
  );
}

export async function saveFabricUnitConfig(
  shopId: string,
  user: User,
  cfg: Omit<FabricUnitConfig, 'id' | 'shopId' | 'updatedAtUtc' | 'updatedByUid'>
): Promise<void> {
  await setDoc(doc(db, 'shops', shopId, 'fabric_settings', 'units'), {
    id: 'units',
    shopId,
    ...cfg,
    updatedAtUtc: getUtcIsoNow(),
    updatedByUid: user.id,
  });
}

export function subscribeFabricCategoriesConfig(
  shopId: string,
  cb: (cfg: FabricCategoriesConfig) => void
): Unsubscribe {
  return onSnapshot(
    doc(db, 'shops', shopId, 'fabric_settings', 'categories'),
    (snap) => {
      if (snap.exists()) {
        const d = snap.data() as Partial<FabricCategoriesConfig>;
        cb({
          id: 'categories',
          shopId,
          items: Array.isArray(d.items) && d.items.length > 0 ? d.items : DEFAULT_FABRIC_CATEGORIES,
          customBrands: Array.isArray(d.customBrands) ? d.customBrands : [],
          customQualities: Array.isArray(d.customQualities) ? d.customQualities : [],
          updatedAtUtc: d.updatedAtUtc || getUtcIsoNow(),
          updatedByUid: d.updatedByUid,
        });
      } else {
        cb({
          id: 'categories',
          shopId,
          items: DEFAULT_FABRIC_CATEGORIES,
          customBrands: [],
          customQualities: [],
          updatedAtUtc: getUtcIsoNow(),
        });
      }
    },
    () =>
      cb({
        id: 'categories',
        shopId,
        items: DEFAULT_FABRIC_CATEGORIES,
        customBrands: [],
        customQualities: [],
        updatedAtUtc: getUtcIsoNow(),
      })
  );
}

export async function saveFabricCategoriesConfig(
  shopId: string,
  user: User,
  items: FabricCategoryEntry[],
  customBrands: string[],
  customQualities: string[]
): Promise<void> {
  await setDoc(doc(db, 'shops', shopId, 'fabric_settings', 'categories'), {
    id: 'categories',
    shopId,
    items,
    customBrands,
    customQualities,
    updatedAtUtc: getUtcIsoNow(),
    updatedByUid: user.id,
  });
}

export function subscribeFabricColorsConfig(
  shopId: string,
  cb: (cfg: FabricColorsConfig) => void
): Unsubscribe {
  return onSnapshot(
    doc(db, 'shops', shopId, 'fabric_settings', 'colors'),
    (snap) => {
      if (snap.exists()) {
        const d = snap.data() as Partial<FabricColorsConfig>;
        cb({
          id: 'colors',
          shopId,
          items: Array.isArray(d.items) && d.items.length > 0 ? d.items : createDefaultFabricColors(),
          updatedAtUtc: d.updatedAtUtc || getUtcIsoNow(),
          updatedByUid: d.updatedByUid,
        });
      } else {
        cb({
          id: 'colors',
          shopId,
          items: createDefaultFabricColors(),
          updatedAtUtc: getUtcIsoNow(),
        });
      }
    },
    () =>
      cb({
        id: 'colors',
        shopId,
        items: createDefaultFabricColors(),
        updatedAtUtc: getUtcIsoNow(),
      })
  );
}

export async function saveFabricColorsConfig(
  shopId: string,
  user: User,
  items: FabricColorOption[]
): Promise<void> {
  await setDoc(doc(db, 'shops', shopId, 'fabric_settings', 'colors'), {
    id: 'colors',
    shopId,
    items,
    updatedAtUtc: getUtcIsoNow(),
    updatedByUid: user.id,
  });
}

export function subscribeFabricThaans(
  shopId: string,
  cb: (thaans: FabricThaanRecord[]) => void
): Unsubscribe {
  const q = query(
    collection(db, 'shops', shopId, 'fabric_thaans'),
    orderBy('updatedAtUtc', 'desc'),
    limit(500)
  );
  return onSnapshot(
    q,
    (snap) => cb(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<FabricThaanRecord, 'id'>) }))),
    () => cb([])
  );
}

export function subscribeFabricThaanCosts(
  shopId: string,
  canViewPurchasePrice: boolean,
  cb: (costs: Record<string, FabricThaanCostRecord>) => void
): Unsubscribe {
  if (!canViewPurchasePrice) {
    cb({});
    return () => {};
  }
  return onSnapshot(
    collection(db, 'shops', shopId, 'fabric_thaan_costs'),
    (snap) => {
      const map: Record<string, FabricThaanCostRecord> = {};
      for (const d of snap.docs) {
        map[d.id] = { thaanId: d.id, ...(d.data() as Omit<FabricThaanCostRecord, 'thaanId'>) };
      }
      cb(map);
    },
    () => cb({})
  );
}

export function subscribeFabricCutLogs(
  shopId: string,
  cb: (logs: FabricCutLogRecord[]) => void,
  maxItems = 300,
  actorUidFilter?: string
): Unsubscribe {
  const q = actorUidFilter
    ? query(
        collection(db, 'shops', shopId, 'fabric_cut_logs'),
        where('actorUid', '==', actorUidFilter),
        limit(maxItems)
      )
    : query(
        collection(db, 'shops', shopId, 'fabric_cut_logs'),
        orderBy('createdAtUtc', 'desc'),
        limit(maxItems)
      );
  return onSnapshot(
    q,
    (snap) => {
      const rows = snap.docs.map((d) => ({
        id: d.id,
        ...(d.data() as Omit<FabricCutLogRecord, 'id'>),
      }));
      if (actorUidFilter) {
        rows.sort((a, b) => String(b.createdAtUtc || '').localeCompare(String(a.createdAtUtc || '')));
      }
      cb(rows);
    },
    () => cb([])
  );
}

export function generateThaanCode(): string {
  const rand = Math.floor(1000 + Math.random() * 8999);
  const stamp = Date.now().toString(36).slice(-4).toUpperCase();
  return `THN-${stamp}-${rand}`;
}

export async function saveFabricThaanWithOptionalCost(
  shopId: string,
  user: User,
  thaan: Omit<
    FabricThaanRecord,
    'id' | 'shopId' | 'status' | 'createdByUid' | 'createdByName' | 'createdAtUtc' | 'updatedAtUtc'
  > & { id?: string },
  cost?: {
    purchasePriceFullThaan: number;
    purchaseCostPerUnit: Partial<Record<FabricMeasurementUnit, number>>;
    supplierName?: string;
  }
): Promise<FabricThaanRecord> {
  const nowUtc = getUtcIsoNow();
  const id = thaan.id || `thn_${crypto.randomUUID().replace(/-/g, '').slice(0, 14)}`;
  const isNew = !thaan.id;
  const orig = roundQty(Math.max(0.001, thaan.originalLength));
  const rem = roundQty(Math.max(0, Math.min(orig * 10, thaan.remainingLength)));
  const record: FabricThaanRecord = {
    ...thaan,
    id,
    shopId,
    thaanCode: (thaan.thaanCode || '').trim() || generateThaanCode(),
    originalLength: orig,
    remainingLength: rem,
    sellingPriceFullThaan: roundMoney(Math.max(0, thaan.sellingPriceFullThaan)),
    status: computeThaanStatus(rem, orig),
    createdByUid: user.id,
    createdByName: user.name || 'Staff',
    createdAtUtc: nowUtc,
    updatedAtUtc: nowUtc,
  };

  await setDoc(doc(db, 'shops', shopId, 'fabric_thaans', id), record, { merge: true });

  const canWriteCost =
    user.role === 'owner' ||
    user.role === 'super_admin' ||
    Boolean(user.permissions.canViewPurchasePrice);
  if (cost && canWriteCost) {
    const costDoc: FabricThaanCostRecord = {
      thaanId: id,
      shopId,
      purchasePriceFullThaan: roundMoney(Math.max(0, cost.purchasePriceFullThaan)),
      purchaseCostPerUnit: cost.purchaseCostPerUnit || {},
      supplierName: cost.supplierName || thaan.supplierName || '',
      updatedAtUtc: nowUtc,
      updatedByUid: user.id,
    };
    await setDoc(doc(db, 'shops', shopId, 'fabric_thaan_costs', id), costDoc, { merge: true });
  }

  if (isNew) {
    const logId = `flog_${crypto.randomUUID().replace(/-/g, '').slice(0, 14)}`;
    const log: FabricCutLogRecord = {
      id: logId,
      shopId,
      action: 'THAAN_ADDED',
      thaanId: id,
      thaanCode: record.thaanCode,
      productId: record.productId || '',
      productName: record.fabricName,
      categoryName: record.categoryName,
      colorName: record.colorName,
      colorHex: record.colorHex,
      design: record.design || '',
      unit: record.baseUnit,
      quantityDelta: rem,
      previousRemaining: 0,
      newRemaining: rem,
      reason: `Added complete thaan (${rem} ${record.baseUnit})`,
      actorUid: user.id,
      actorName: user.name || 'Staff',
      createdAtUtc: nowUtc,
    };
    await setDoc(doc(db, 'shops', shopId, 'fabric_cut_logs', logId), log);
  }

  return record;
}

/**
 * Atomic transaction for fabric cutting or full-thaan sale.
 * Blocks negative stock and writes immutable cut audit log.
 */
export async function recordFabricThaanSaleOrCut(
  shopId: string,
  user: User,
  params: {
    thaanId: string;
    mode: 'full_thaan' | 'fabric_cut';
    soldQty: number;
    soldUnit: FabricMeasurementUnit;
    ratePerUnit: number;
    totalSellingAmount: number;
    invoiceNumber?: string;
    unitConfig?: Pick<FabricUnitConfig, 'toMeters'> | null;
  }
): Promise<{ previousRemaining: number; newRemaining: number; deductedInBaseUnit: number; thaanCode: string }> {
  const nowUtc = getUtcIsoNow();
  return await runTransaction(db, async (tx) => {
    const ref = doc(db, 'shops', shopId, 'fabric_thaans', params.thaanId);
    const snap = await tx.get(ref);
    if (!snap.exists()) {
      throw new Error('Selected fabric thaan no longer exists.');
    }
    const thaan = { id: snap.id, ...(snap.data() as Omit<FabricThaanRecord, 'id'>) };
    const qtyToDeduct = params.mode === 'full_thaan' ? thaan.remainingLength : params.soldQty;
    const unitToDeduct = params.mode === 'full_thaan' ? thaan.baseUnit : params.soldUnit;

    const res = deductThaanLength(thaan, qtyToDeduct, unitToDeduct, params.unitConfig);
    if (!res.ok) throw new Error(res.error);

    tx.update(ref, {
      remainingLength: res.newRemaining,
      status: res.newStatus,
      updatedAtUtc: nowUtc,
    });

    const logId = `flog_${crypto.randomUUID().replace(/-/g, '').slice(0, 14)}`;
    const log: FabricCutLogRecord = {
      id: logId,
      shopId,
      action: params.mode === 'full_thaan' ? 'FULL_THAAN_SOLD' : 'FABRIC_CUT_SOLD',
      thaanId: thaan.id,
      thaanCode: thaan.thaanCode,
      productId: thaan.productId || '',
      productName: thaan.fabricName,
      categoryName: thaan.categoryName,
      colorName: thaan.colorName,
      colorHex: thaan.colorHex,
      design: thaan.design || '',
      unit: unitToDeduct,
      quantityDelta: -res.deductedInBaseUnit,
      quantitySold: roundQty(qtyToDeduct),
      deductedInBaseUnit: res.deductedInBaseUnit,
      previousRemaining: res.previousRemaining,
      newRemaining: res.newRemaining,
      ratePerUnit: roundMoney(params.ratePerUnit),
      totalSellingAmount: roundMoney(params.totalSellingAmount),
      invoiceNumber: params.invoiceNumber || '',
      reason:
        params.mode === 'full_thaan'
          ? `Full thaan sold (${res.previousRemaining} ${thaan.baseUnit})`
          : `Cut ${roundQty(qtyToDeduct)} ${unitToDeduct} (${res.deductedInBaseUnit} ${thaan.baseUnit})`,
      actorUid: user.id,
      actorName: user.name || 'Staff',
      createdAtUtc: nowUtc,
    };
    tx.set(doc(db, 'shops', shopId, 'fabric_cut_logs', logId), log);

    return {
      previousRemaining: res.previousRemaining,
      newRemaining: res.newRemaining,
      deductedInBaseUnit: res.deductedInBaseUnit,
      thaanCode: thaan.thaanCode,
    };
  });
}

/**
 * Atomic return, colour exchange, measurement correction, or damaged fabric record.
 * Never deletes or silently alters historical sales/financial records!
 */
export async function recordFabricReturnOrCorrection(
  shopId: string,
  user: User,
  params: {
    thaanId: string;
    action: Extract<
      FabricCutLogAction,
      'FABRIC_RETURN' | 'COLOR_EXCHANGE' | 'MEASUREMENT_CORRECTION' | 'DAMAGED_FABRIC' | 'STOCK_ADJUSTMENT'
    >;
    deltaQty: number;
    unit: FabricMeasurementUnit;
    reason: string;
    invoiceNumber?: string;
    unitConfig?: Pick<FabricUnitConfig, 'toMeters'> | null;
  }
): Promise<{ previousRemaining: number; newRemaining: number }> {
  const cleanReason = (params.reason || '').trim();
  if (!cleanReason) {
    throw new Error('A clear reason is required for fabric returns, exchanges, or stock corrections.');
  }
  const nowUtc = getUtcIsoNow();
  return await runTransaction(db, async (tx) => {
    const ref = doc(db, 'shops', shopId, 'fabric_thaans', params.thaanId);
    const snap = await tx.get(ref);
    if (!snap.exists()) throw new Error('Fabric thaan record not found.');
    const thaan = { id: snap.id, ...(snap.data() as Omit<FabricThaanRecord, 'id'>) };

    const absConverted = convertLength(Math.abs(params.deltaQty), params.unit, thaan.baseUnit, params.unitConfig);
    if (absConverted <= 0) throw new Error('Adjustment quantity must be greater than zero.');
    const signedDelta = params.deltaQty < 0 ? -absConverted : absConverted;
    const prev = roundQty(thaan.remainingLength);
    const next = roundQty(prev + signedDelta);
    if (next < 0) {
      throw new Error(`Adjustment would make remaining length negative (${prev} ${signedDelta} = ${next}).`);
    }

    tx.update(ref, {
      remainingLength: next,
      status: params.action === 'DAMAGED_FABRIC' && next === 0 ? 'damaged' : computeThaanStatus(next, thaan.originalLength),
      updatedAtUtc: nowUtc,
    });

    const logId = `flog_${crypto.randomUUID().replace(/-/g, '').slice(0, 14)}`;
    const log: FabricCutLogRecord = {
      id: logId,
      shopId,
      action: params.action,
      thaanId: thaan.id,
      thaanCode: thaan.thaanCode,
      productId: thaan.productId || '',
      productName: thaan.fabricName,
      categoryName: thaan.categoryName,
      colorName: thaan.colorName,
      colorHex: thaan.colorHex,
      design: thaan.design || '',
      unit: thaan.baseUnit,
      quantityDelta: signedDelta,
      previousRemaining: prev,
      newRemaining: next,
      invoiceNumber: params.invoiceNumber || '',
      reason: cleanReason,
      actorUid: user.id,
      actorName: user.name || 'Staff',
      createdAtUtc: nowUtc,
    };
    tx.set(doc(db, 'shops', shopId, 'fabric_cut_logs', logId), log);

    return { previousRemaining: prev, newRemaining: next };
  });
}

/**
 * Atomically splits complete unstitched suit(s) into Shirt + Trouser (+ Dupatta for 3-piece)
 * inside shops/{shopId}/products/{productId} with ZERO double-counting!
 */
export async function splitCompleteSuitTransaction(
  shopId: string,
  user: User,
  productId: string,
  suitsToSplit = 1,
  reason = 'Split complete suit into individual pieces for separate sale'
): Promise<void> {
  const nowUtc = getUtcIsoNow();
  await runTransaction(db, async (tx) => {
    const pRef = doc(db, 'shops', shopId, 'products', productId);
    const snap = await tx.get(pRef);
    if (!snap.exists()) throw new Error('Unstitched suit product not found.');
    const raw = snap.data() as Record<string, unknown>;
    const suitLike = {
      name: String(raw.name || 'Unstitched Suit'),
      quantity: Number(raw.quantity || 0),
      suit_type: (raw.suitType || raw.suit_type || '3-piece') as '1-piece' | '2-piece' | '3-piece',
      shirt_qty: Number(raw.shirtQty ?? raw.shirt_qty ?? 0),
      trouser_qty: Number(raw.trouserQty ?? raw.trouser_qty ?? 0),
      dupatta_qty: Number(raw.dupattaQty ?? raw.dupatta_qty ?? 0),
    };
    const res = splitUnstitchedSuitIntoComponents(suitLike, suitsToSplit);
    if (!res.ok) throw new Error(res.error);

    tx.update(pRef, {
      quantity: res.nextCompleteSuitQty,
      allowSplitSale: true,
      shirtQty: res.nextShirtQty,
      trouserQty: res.nextTrouserQty,
      dupattaQty: res.nextDupattaQty,
      updatedAtUtc: nowUtc,
    });

    const logId = `flog_${crypto.randomUUID().replace(/-/g, '').slice(0, 14)}`;
    const log: FabricCutLogRecord = {
      id: logId,
      shopId,
      action: 'SUIT_SPLIT',
      productId,
      productName: suitLike.name,
      colorName: String(raw.color || ''),
      colorHex: String(raw.colorHex || ''),
      design: String(raw.design || ''),
      unit: 'suit',
      quantityDelta: -suitsToSplit,
      previousRemaining: suitLike.quantity,
      newRemaining: res.nextCompleteSuitQty,
      reason: `${reason} (+${suitsToSplit} shirt, +${suitsToSplit} trouser${suitLike.suit_type === '3-piece' ? `, +${suitsToSplit} dupatta` : ''})`,
      actorUid: user.id,
      actorName: user.name || 'Staff',
      createdAtUtc: nowUtc,
    };
    tx.set(doc(db, 'shops', shopId, 'fabric_cut_logs', logId), log);
  });
}

/**
 * Atomically sells individual component piece(s) from a split unstitched suit.
 */
export async function sellSuitComponentTransaction(
  shopId: string,
  user: User,
  productId: string,
  component: 'shirt' | 'trouser' | 'dupatta',
  qty: number,
  ratePerPiece: number,
  invoiceNumber?: string
): Promise<{ previousRemaining: number; newRemaining: number }> {
  const nowUtc = getUtcIsoNow();
  return await runTransaction(db, async (tx) => {
    const pRef = doc(db, 'shops', shopId, 'products', productId);
    const snap = await tx.get(pRef);
    if (!snap.exists()) throw new Error('Unstitched suit product not found.');
    const raw = snap.data() as Record<string, unknown>;
    const suitLike = {
      name: String(raw.name || 'Unstitched Suit'),
      allow_split_sale: Boolean(raw.allowSplitSale ?? raw.allow_split_sale),
      shirt_qty: Number(raw.shirtQty ?? raw.shirt_qty ?? 0),
      trouser_qty: Number(raw.trouserQty ?? raw.trouser_qty ?? 0),
      dupatta_qty: Number(raw.dupattaQty ?? raw.dupatta_qty ?? 0),
    };
    const res = sellSuitComponent(suitLike, component, qty);
    if (!res.ok) throw new Error(res.error);
    const camelField =
      res.field === 'shirt_qty' ? 'shirtQty' : res.field === 'trouser_qty' ? 'trouserQty' : 'dupattaQty';

    tx.update(pRef, { [camelField]: res.nextQty, updatedAtUtc: nowUtc });

    const logId = `flog_${crypto.randomUUID().replace(/-/g, '').slice(0, 14)}`;
    const log: FabricCutLogRecord = {
      id: logId,
      shopId,
      action: 'SUIT_PIECE_SOLD',
      productId,
      productName: `${suitLike.name} (${component})`,
      colorName: String(raw.color || ''),
      colorHex: String(raw.colorHex || ''),
      design: String(raw.design || ''),
      unit: 'piece',
      quantityDelta: -qty,
      quantitySold: qty,
      previousRemaining: res.prevQty,
      newRemaining: res.nextQty,
      ratePerUnit: roundMoney(ratePerPiece),
      totalSellingAmount: roundMoney(ratePerPiece * qty),
      invoiceNumber: invoiceNumber || '',
      reason: `Sold ${qty} separate ${component} piece(s)`,
      actorUid: user.id,
      actorName: user.name || 'Staff',
      createdAtUtc: nowUtc,
    };
    tx.set(doc(db, 'shops', shopId, 'fabric_cut_logs', logId), log);
    return { previousRemaining: res.prevQty, newRemaining: res.nextQty };
  });
}

// ---------------------------------------------------------------------------
// CSV Export Helper for Fabric Reports & Cut Logs (Zero Cost, Browser-Native)
// ---------------------------------------------------------------------------
export function exportFabricCsv(filename: string, headers: string[], rows: Array<Array<string | number>>): void {
  const esc = (v: string | number) => {
    const s = String(v ?? '');
    if (s.includes(',') || s.includes('"') || s.includes('\n')) {
      return `"${s.replace(/"/g, '""')}"`;
    }
    return s;
  };
  const csv = [headers.map(esc).join(','), ...rows.map((r) => r.map(esc).join(','))].join('\n');
  const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename.endsWith('.csv') ? filename : `${filename}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
