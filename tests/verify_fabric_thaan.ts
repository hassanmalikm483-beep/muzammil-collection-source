import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  DEFAULT_FABRIC_CATEGORIES,
  computeFabricLineTotal,
  computeFabricProfit,
  convertLength,
  createDefaultFabricColors,
  createDefaultUnitConfig,
  deductThaanLength,
  parseFabricVoiceText,
  resolveUnitRateFromThaan,
  sellSuitComponent,
  splitUnstitchedSuitIntoComponents,
} from '../src/lib/fabricThaan';

console.log('Running Part 13 Fabric, Thaan, Cutting, Colour & Unstitched Suit Verification...');

// 1. Default categories cover Groups A, B, and C
assert(DEFAULT_FABRIC_CATEGORIES.some((c) => c.group === 'A' && /white cotton/i.test(c.nameEn)), 'Group A White Cotton missing');
assert(DEFAULT_FABRIC_CATEGORIES.some((c) => c.group === 'B' && /wash & wear/i.test(c.nameEn)), 'Group B Wash & Wear missing');
assert(DEFAULT_FABRIC_CATEGORIES.some((c) => c.group === 'C' && /lawn/i.test(c.nameEn)), 'Group C Lawn missing');
assert(DEFAULT_FABRIC_CATEGORIES.some((c) => c.group === 'C' && /khaddar/i.test(c.nameEn)), 'Group C Khaddar missing');
assert(DEFAULT_FABRIC_CATEGORIES.some((c) => c.group === 'C' && /boski/i.test(c.nameEn)), 'Group C Boski missing');

// 2. Colour master contains White, Black, Blue, Maroon, etc. with hex swatches
const colors = createDefaultFabricColors();
assert(colors.length >= 24, `Expected >=24 colours, got ${colors.length}`);
assert(colors.some((c) => c.nameEn === 'White' && c.hexCode === '#FFFFFF'), 'White swatch missing');
assert(colors.some((c) => c.nameEn === 'Black' && c.hexCode), 'Black swatch missing');

// 3. Configurable unit conversions — DO NOT assume yard == gaz == meter
const cfg = createDefaultUnitConfig('shop_test');
assert.equal(convertLength(10, 'meter', 'meter', cfg), 10);
assert.equal(convertLength(1, 'yard', 'meter', cfg), 0.914); // 0.9144 rounded to 3 decimals
const customGazCfg = { toMeters: { ...cfg.toMeters, gaz: 0.95 } };
assert.equal(convertLength(2, 'gaz', 'meter', customGazCfg), 1.9);
assert.notEqual(
  convertLength(5, 'gaz', 'meter', customGazCfg),
  convertLength(5, 'yard', 'meter', customGazCfg),
  'Custom gaz must differ from yard!'
);

// 4. Fractional cuts & exact precision (50 - 3 = 47, 50 - 1.25 = 48.75, 48.75 - 0.5 = 48.25)
const whiteCottonThaan = {
  baseUnit: 'meter' as const,
  originalLength: 50,
  remainingLength: 50,
  fabricName: 'White Cotton Thaan',
  thaanCode: 'THN-WC-01',
  sellingPriceFullThaan: 20000,
  sellingPricePerUnit: { meter: 450 },
};

const cut1 = deductThaanLength(whiteCottonThaan, 3, 'meter', cfg);
assert.equal(cut1.ok, true);
if (cut1.ok) {
  assert.equal(cut1.newRemaining, 47);
  assert.equal(cut1.newStatus, 'in_stock');
}

const cut2 = deductThaanLength({ ...whiteCottonThaan, remainingLength: 50 }, 1.25, 'meter', cfg);
assert.equal(cut2.ok, true);
if (cut2.ok) assert.equal(cut2.newRemaining, 48.75);

const cut3 = deductThaanLength({ ...whiteCottonThaan, remainingLength: 48.75 }, 0.5, 'meter', cfg);
assert.equal(cut3.ok, true);
if (cut3.ok) assert.equal(cut3.newRemaining, 48.25);

// 5. Negative stock strictly blocked
const overCut = deductThaanLength({ ...whiteCottonThaan, remainingLength: 2.5 }, 3, 'meter', cfg);
assert.equal(overCut.ok, false, 'Overselling must be rejected');

// 6. Zero/negative quantity blocked
const zeroCut = deductThaanLength(whiteCottonThaan, 0, 'meter', cfg);
assert.equal(zeroCut.ok, false);

// 7. Unit rate derivation & line total
assert.equal(resolveUnitRateFromThaan(whiteCottonThaan, 'meter', cfg), 450);
assert.equal(computeFabricLineTotal(2.5, 450), 1125);

// 8. Full thaan sale brings remaining to 0 & status sold_out
const fullSale = deductThaanLength(whiteCottonThaan, 50, 'meter', cfg);
assert.equal(fullSale.ok, true);
if (fullSale.ok) {
  assert.equal(fullSale.newRemaining, 0);
  assert.equal(fullSale.newStatus, 'sold_out');
}

// 9. Authorized profit math
const prof = computeFabricProfit(1125, 360, 2.5);
assert.equal(prof.cogs, 900);
assert.equal(prof.profit, 225);
assert.equal(prof.marginPct, 20);

// 10. Unstitched 3-piece suit split — ZERO double-counting
const suit = {
  name: 'Gul Ahmed Unstitched Lawn 3-Piece',
  quantity: 10,
  suit_type: '3-piece' as const,
  allow_split_sale: true,
  shirt_qty: 0,
  trouser_qty: 0,
  dupatta_qty: 0,
};
const splitRes = splitUnstitchedSuitIntoComponents(suit, 2);
assert.equal(splitRes.ok, true);
if (splitRes.ok) {
  assert.equal(splitRes.nextCompleteSuitQty, 8);
  assert.equal(splitRes.nextShirtQty, 2);
  assert.equal(splitRes.nextTrouserQty, 2);
  assert.equal(splitRes.nextDupattaQty, 2);
}
const splitOver = splitUnstitchedSuitIntoComponents({ ...suit, quantity: 1 }, 2);
assert.equal(splitOver.ok, false);

// 11. Sell individual suit piece
const pieceSale = sellSuitComponent(
  { ...suit, shirt_qty: 2, trouser_qty: 2, dupatta_qty: 2 },
  'shirt',
  1
);
assert.equal(pieceSale.ok, true);
if (pieceSale.ok) assert.equal(pieceSale.nextQty, 1);

const pieceBlocked = sellSuitComponent({ ...suit, allow_split_sale: false, shirt_qty: 2 }, 'shirt', 1);
assert.equal(pieceBlocked.ok, false);

// 12. Urdu + English offline voice parser
const parsedUr = parseFabricVoiceText('سفید کاٹن تھان 50 میٹر قیمت 15000');
assert.equal(parsedUr.isFabric, true);
assert.equal(parsedUr.colorName, 'White');
assert.equal(parsedUr.categoryGroup, 'A');
assert.equal(parsedUr.length, 50);
assert.equal(parsedUr.unit, 'meter');
assert.equal(parsedUr.price, 15000);

const parsedEn = parseFabricVoiceText('Black Wash & Wear 2.5 yard');
assert.equal(parsedEn.isFabric, true);
assert.equal(parsedEn.colorName, 'Black');
assert.equal(parsedEn.categoryGroup, 'B');
assert.equal(parsedEn.length, 2.5);
assert.equal(parsedEn.unit, 'yard');

// 13. Strict security & bill privacy static checks
const rules = fs.readFileSync('firestore.rules', 'utf8');
assert(rules.includes('match /fabric_thaans/{thaanId}'), 'Missing fabric_thaans rule');
assert(rules.includes('match /fabric_thaan_costs/{thaanId}'), 'Missing fabric_thaan_costs rule');
assert(rules.includes('match /fabric_cut_logs/{logId}'), 'Missing fabric_cut_logs rule');
assert(rules.includes('allow update: if false;'), 'fabric_cut_logs must be append-only');
assert(
  rules.includes("affectedKeys().hasOnly(['remainingLength', 'status', 'updatedAtUtc'])"),
  'fabric_thaans must block regular employees from altering prices or originalLength'
);
assert(
  rules.includes('request.resource.data.remainingLength <= resource.data.remainingLength'),
  'Regular employees may only decrement remainingLength on fabric_thaans'
);
const ftSrc = fs.readFileSync('src/lib/fabricThaan.ts', 'utf8');
assert(ftSrc.includes("where('actorUid', '==', actorUidFilter)"), 'Non-owner cut-log query must filter by actorUid');

const billSrc = fs.readFileSync('src/components/BillManagementView.tsx', 'utf8');
assert(!/MUZAMMIL COLLECTION/.test(billSrc), 'BillManagementView must not hardcode MUZAMMIL COLLECTION');

console.log('ALL FABRIC, THAAN, CUTTING, MEASUREMENT, COLOUR, UNSTITCHED SUIT, VOICE & SECURITY CHECKS PASSED!');
