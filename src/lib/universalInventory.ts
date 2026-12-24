import type { Product, ProductVariant } from '../types';

export interface BusinessShopCategoryDef {
  id: string;
  nameEn: string;
  nameUr: string;
  defaultUnit: string;
  subcategories: string[];
}

export const BUSINESS_SHOP_CATEGORIES: readonly BusinessShopCategoryDef[] = [
  {
    id: 'clothing',
    nameEn: 'Clothing & Apparel',
    nameUr: 'کپڑوں کی دکان',
    defaultUnit: 'Piece',
    subcategories: [
      "Men's Clothing",
      "Women's Clothing",
      "Children's Clothing",
      'Stitched Clothes',
      'Unstitched Clothes',
      'Suits',
      'Shirts',
      'Trousers',
      'Dresses',
      'Shalwar Kameez',
      'Fabric',
      'Winter Clothing',
      'Summer Clothing',
      'Other Clothing',
    ],
  },
  {
    id: 'shoes',
    nameEn: 'Shoes & Footwear',
    nameUr: 'جوتوں کی دکان',
    defaultUnit: 'Pair',
    subcategories: [
      "Men's Shoes",
      "Women's Shoes",
      "Children's Shoes",
      'Baby Shoes',
      'School Shoes',
      'Sports Shoes',
      'Running Shoes',
      'Football Shoes',
      'Formal Shoes',
      'Casual Shoes',
      'Leather Shoes',
      'Sandals',
      'Slippers',
      'Heels',
      'Flats',
      'Sneakers',
      'Boots',
      'Safety Shoes',
      'Other Footwear',
    ],
  },
  {
    id: 'general_store',
    nameEn: 'General Store',
    nameUr: 'جنرل اسٹور',
    defaultUnit: 'Piece',
    subcategories: [
      'Rice', 'Flour', 'Wheat', 'Sugar', 'Pulses', 'Lentils', 'Cooking Oil', 'Ghee',
      'Tea', 'Coffee', 'Salt', 'Spices', 'Biscuits', 'Snacks', 'Chips', 'Chocolates',
      'Sweets', 'Juices', 'Water Bottles', 'Soft Drinks', 'Milk', 'Yogurt', 'Butter',
      'Household Cleaning Products', 'Detergents', 'Washing Powder', 'Dishwashing Products',
      'Soaps', 'Shampoo', 'Toothpaste', 'Toothbrushes', 'Personal Care', 'Kitchen Items',
      'Disposable Items', 'Plastic Products', 'Household Accessories', 'Baby Care Products',
      'Other General Store Products',
    ],
  },
  {
    id: 'grocery',
    nameEn: 'Grocery & Mart',
    nameUr: 'کریانہ اور گروسری',
    defaultUnit: 'Kilogram (kg)',
    subcategories: [
      'Rice', 'Flour', 'Wheat', 'Sugar', 'Pulses', 'Lentils', 'Cooking Oil', 'Ghee',
      'Tea', 'Coffee', 'Salt', 'Spices', 'Biscuits', 'Snacks', 'Juices', 'Water Bottles',
      'Soft Drinks', 'Milk', 'Yogurt', 'Butter', 'Baby Care Products', 'Other Grocery',
    ],
  },
  {
    id: 'perfumes',
    nameEn: 'Perfumes & Attars',
    nameUr: 'پرفیوم اور عطر',
    defaultUnit: 'Bottle',
    subcategories: ['Perfumes', 'Attar', 'Fragrances', 'Body Spray', 'Gift Sets', 'Other Fragrances'],
  },
  {
    id: 'cosmetics',
    nameEn: 'Cosmetics & Beauty',
    nameUr: 'کاسمیٹکس اور بیوٹی',
    defaultUnit: 'Piece',
    subcategories: [
      'Makeup', 'Foundation', 'Lipstick', 'Skincare', 'Haircare', 'Beauty Accessories',
      'Personal Care', 'Other Cosmetics',
    ],
  },
  {
    id: 'electronics',
    nameEn: 'Electronics',
    nameUr: 'الیکٹرانکس',
    defaultUnit: 'Piece',
    subcategories: [
      'Chargers', 'Cables', 'Earphones', 'Headphones', 'Speakers', 'Power Banks',
      'Batteries', 'Smart Watches', 'Electronic Accessories', 'Other Electronics',
    ],
  },
  {
    id: 'mobile',
    nameEn: 'Mobile Phones & Accessories',
    nameUr: 'موبائل فون اور لوازمات',
    defaultUnit: 'Piece',
    subcategories: [
      'Mobile Phones', 'Chargers', 'Cables', 'Earphones', 'Headphones',
      'Power Banks', 'Covers & Protectors', 'Batteries', 'Smart Watches', 'Other Mobile Accessories',
    ],
  },
  {
    id: 'stationery',
    nameEn: 'Stationery & Books',
    nameUr: 'اسٹیشنری اور کتابیں',
    defaultUnit: 'Piece',
    subcategories: ['Books', 'Notebooks', 'Pens & Pencils', 'School Supplies', 'Office Supplies', 'Art Materials', 'Other Stationery'],
  },
  {
    id: 'toys',
    nameEn: 'Toys & Games',
    nameUr: 'کھلونے اور گیمز',
    defaultUnit: 'Piece',
    subcategories: ['Educational Toys', 'Action Figures', 'Dolls', 'Remote Control', 'Board Games', 'Outdoor Toys', 'Other Toys'],
  },
  {
    id: 'bags',
    nameEn: 'Bags & Accessories',
    nameUr: 'بیگز اور لوازمات',
    defaultUnit: 'Piece',
    subcategories: ['Handbags', 'School Bags', 'Travel Bags', 'Backpacks', 'Wallets', 'Belts', 'Other Bags'],
  },
  {
    id: 'watches_jewelry',
    nameEn: 'Watches & Jewelry',
    nameUr: 'گھڑیاں اور جیولری',
    defaultUnit: 'Piece',
    subcategories: ['Watches', 'Rings', 'Necklaces', 'Bracelets', 'Earrings', 'Bridal Sets', 'Other Jewelry'],
  },
  {
    id: 'bedding',
    nameEn: 'Bedding & Blankets',
    nameUr: 'بستر اور کمبل',
    defaultUnit: 'Piece',
    subcategories: ['Blankets', 'Razai', 'Quilts & Comforters', 'Bedsheets', 'Pillows & Covers', 'Khes', 'Towels', 'Curtains'],
  },
  {
    id: 'furniture',
    nameEn: 'Furniture',
    nameUr: 'فرنیچر',
    defaultUnit: 'Piece',
    subcategories: ['Beds', 'Sofas', 'Chairs', 'Tables', 'Wardrobes', 'Office Furniture', 'Other Furniture'],
  },
  {
    id: 'kitchenware',
    nameEn: 'Kitchenware & Home Accessories',
    nameUr: 'کچن ویئر اور گھریلو اشیاء',
    defaultUnit: 'Piece',
    subcategories: ['Cookware', 'Dinner Sets', 'Storage Containers', 'Utensils', 'Home Decor', 'Other Home Items'],
  },
  {
    id: 'sports',
    nameEn: 'Sports Goods',
    nameUr: 'کھیلوں کا سامان',
    defaultUnit: 'Piece',
    subcategories: ['Cricket', 'Football', 'Badminton', 'Gym & Fitness', 'Sportswear', 'Protective Gear', 'Other Sports'],
  },
  {
    id: 'other',
    nameEn: 'Other Business',
    nameUr: 'دیگر کاروبار',
    defaultUnit: 'Piece',
    subcategories: ['General Item', 'Custom Category'],
  },
] as const;

export const UNIVERSAL_UNITS: readonly string[] = [
  'Piece',
  'Pair',
  'Kilogram (kg)',
  'Gram (g)',
  'Liter (L)',
  'Milliliter (ml)',
  'Packet',
  'Box',
  'Carton',
  'Bottle',
  'Dozen',
  'Bundle',
  'Meter',
  'Yard',
  'Than (Fabric Roll)',
  'Roll',
  'Set',
] as const;

export const SHOE_SOLE_TYPES: readonly string[] = [
  'Rubber', 'PU', 'PVC', 'EVA Foam', 'Leather', 'TPR', 'Air Cushion', 'Crepe', 'Other',
] as const;

export function getShopCategoryMeta(idOrName?: string): BusinessShopCategoryDef {
  if (!idOrName) return BUSINESS_SHOP_CATEGORIES[0];
  const q = idOrName.trim().toLowerCase();
  return (
    BUSINESS_SHOP_CATEGORIES.find(
      (c) => c.id === q || c.nameEn.toLowerCase() === q || c.nameUr === idOrName.trim()
    ) || BUSINESS_SHOP_CATEGORIES[BUSINESS_SHOP_CATEGORIES.length - 1]
  );
}

export function detectBusinessTypeFromCategory(category?: string): string {
  const c = (category || '').toLowerCase();
  if (!c) return 'clothing';
  if (/shoe|slipper|sandal|khussa|sneaker|boot|heel|flat|footwear|جوتا|جوتے|چپل/.test(c)) return 'shoes';
  if (/rice|flour|wheat|sugar|pulse|lentil|oil|ghee|tea|coffee|salt|spice|biscuit|snack|chip|chocolate|sweet|juice|water|soft drink|milk|yogurt|butter|detergent|washing|dishwash|soap|shampoo|toothpaste|toothbrush|grocery|general store|disposable|plastic|baby care|چینی|چاول|آٹا|تیل/.test(c)) {
    return 'general_store';
  }
  if (/perfume|attar|fragrance|makeup|foundation|lipstick|skincare|haircare|cosmetic|beauty|پرفیوم|عطر/.test(c)) {
    return 'perfumes';
  }
  if (/mobile|phone|charger|cable|earphone|headphone|speaker|power bank|batter|smart watch|electronic|موبائل|چارجر/.test(c)) {
    return 'electronics';
  }
  if (/book|stationery|pen|pencil|notebook|isbn/.test(c)) return 'stationery';
  if (/toy|game|doll|کھلون/.test(c)) return 'toys';
  if (/bag|wallet|belt|backpack|handbag/.test(c)) return 'bags';
  if (/watch|jewel|ring|necklace|bracelet|earring/.test(c)) return 'watches_jewelry';
  if (/furniture|sofa|chair|table|wardrobe/.test(c)) return 'furniture';
  if (/kitchen|cookware|dinner|utensil/.test(c)) return 'kitchenware';
  if (/sport|cricket|football|badminton|gym/.test(c)) return 'sports';
  if (/blanket|razai|quilt|comforter|bedsheet|pillow|khes|towel|curtain/.test(c)) return 'bedding';
  return 'clothing';
}

export type ExpiryAlertLevel = 'none' | 'expired' | 'expiring_soon' | 'valid';

export interface ExpiryEvaluation {
  level: ExpiryAlertLevel;
  daysLeft: number | null;
  labelEn: string;
  labelUr: string;
  blockedFromSale: boolean;
}

export function evaluateExpiryStatus(
  expiryDate?: string,
  nearExpiryThresholdDays: number = 30,
  nowMs: number = Date.now()
): ExpiryEvaluation {
  if (!expiryDate || !/^\d{4}-\d{2}-\d{2}$/.test(expiryDate.trim())) {
    return { level: 'none', daysLeft: null, labelEn: '', labelUr: '', blockedFromSale: false };
  }
  const expMs = Date.parse(`${expiryDate.trim()}T23:59:59+05:00`);
  if (Number.isNaN(expMs)) {
    return { level: 'none', daysLeft: null, labelEn: '', labelUr: '', blockedFromSale: false };
  }
  const daysLeft = Math.floor((expMs - nowMs) / 86_400_000);
  if (daysLeft < 0) {
    return {
      level: 'expired',
      daysLeft,
      labelEn: `Expired (${Math.abs(daysLeft)}d ago)`,
      labelUr: `مدت ختم ہو چکی (${Math.abs(daysLeft)} دن پہلے)`,
      blockedFromSale: true,
    };
  }
  if (daysLeft <= nearExpiryThresholdDays) {
    return {
      level: 'expiring_soon',
      daysLeft,
      labelEn: `Near Expiry (${daysLeft}d left)`,
      labelUr: `قریب المیعاد (${daysLeft} دن باقی)`,
      blockedFromSale: false,
    };
  }
  return {
    level: 'valid',
    daysLeft,
    labelEn: `Exp: ${expiryDate}`,
    labelUr: `میعاد: ${expiryDate}`,
    blockedFromSale: false,
  };
}

/**
 * Safely converts bulk packs/cartons into selling units ONLY when explicit piecesPerPack is configured.
 * Never guesses conversion ratios.
 */
export function convertPackToUnits(packCount: number, piecesPerPack?: number): number | null {
  if (!Number.isFinite(packCount) || packCount < 0) return null;
  if (!piecesPerPack || !Number.isFinite(piecesPerPack) || piecesPerPack <= 0) return null;
  return Number((packCount * piecesPerPack).toFixed(3));
}

export function computeItemGrossProfit(sellingPrice: number, purchasePrice: number, soldQty: number = 1) {
  const unitProfit = Number((sellingPrice - purchasePrice).toFixed(2));
  const totalProfit = Number((unitProfit * soldQty).toFixed(2));
  return { unitProfit, totalProfit };
}

/**
 * Safe variant-level stock deduction. Never deducts wrong size/color and never allows negative stock.
 */
export function deductProductVariantStock(
  variants: ProductVariant[],
  match: { variantId?: string; size?: string; color?: string },
  qty: number
): { ok: true; nextVariants: ProductVariant[]; matchedVariant: ProductVariant } | { ok: false; error: string } {
  const deduct = Math.max(1, Math.floor(qty));
  const idx = variants.findIndex((v) => {
    if (match.variantId && v.id === match.variantId) return true;
    const sizeOk = !match.size || v.size.trim().toLowerCase() === match.size.trim().toLowerCase();
    const colorOk = !match.color || v.color.trim().toLowerCase() === match.color.trim().toLowerCase();
    return Boolean(match.size || match.color) && sizeOk && colorOk;
  });
  if (idx === -1) {
    return { ok: false, error: 'Selected size/color variant was not found.' };
  }
  const target = variants[idx];
  if (target.quantity < deduct) {
    return {
      ok: false,
      error: `Insufficient stock for ${target.size}${target.color ? ` / ${target.color}` : ''} (available: ${target.quantity}).`,
    };
  }
  const updated: ProductVariant = { ...target, quantity: target.quantity - deduct };
  const nextVariants = variants.map((v, i) => (i === idx ? updated : v));
  return { ok: true, nextVariants, matchedVariant: updated };
}

export interface ParsedUniversalVoiceStock {
  name: string;
  businessType: string;
  category: string;
  brand: string;
  size: string;
  color: string;
  unit: string;
  purchasePrice: number | null;
  sellingPrice: number | null;
  quantity: number | null;
  rawText: string;
  uncertainFields: string[];
}

const URDU_WORD_NUMBERS: Array<[RegExp, number]> = [
  [/دس\s*ہزار|ten\s*thousand/i, 10000],
  [/پانچ\s*ہزار|five\s*thousand/i, 5000],
  [/تین\s*ہزار|three\s*thousand/i, 3000],
  [/ڈھائی\s*ہزار|پچیس\s*سو|پچیسو|2500/i, 2500],
  [/دو\s*ہزار|2000/i, 2000],
  [/ڈیڑھ\s*ہزار|پندرہ\s*سو|1500/i, 1500],
  [/ایک\s*ہزار|ہزار|1000/i, 1000],
  [/ساڑھے\s*پانچ\s*سو|550/i, 550],
  [/پانچ\s*سو|500/i, 500],
  [/پچاس|50\b/i, 50],
  [/بیس|20\b/i, 20],
  [/پندرہ|15\b/i, 15],
  [/بارہ|12\b/i, 12],
  [/دس\b|10\b/i, 10],
  [/آٹھ\b|8\b/i, 8],
  [/سات\b|7\b/i, 7],
  [/چھ\b|6\b/i, 6],
  [/پانچ\b|5\b/i, 5],
  [/چار\b|4\b/i, 4],
  [/تین\b|3\b/i, 3],
  [/دو\b|2\b/i, 2],
  [/ایک\b|1\b/i, 1],
];

function extractSpokenNumber(snippet: string): number | null {
  if (!snippet) return null;
  const normalized = snippet.replace(/,/g, '').replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)));
  const digitMatch = normalized.match(/\b(\d+(?:\.\d+)?)\b/);
  if (digitMatch) {
    const val = Number(digitMatch[1]);
    return Number.isFinite(val) ? val : null;
  }
  for (const [re, val] of URDU_WORD_NUMBERS) {
    if (re.test(normalized)) return val;
  }
  return null;
}

/**
 * Free, deterministic, offline Urdu & English Voice Stock Parser.
 * Never invents missing purchase price, selling price, quantity, expiry date, or serial numbers.
 */
export function parseUniversalVoiceStockText(rawText: string): ParsedUniversalVoiceStock {
  const text = (rawText || '').trim();
  const uncertainFields: string[] = [];

  // Normalize Urdu digits to ASCII for reliable extraction
  const norm = text.replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)));

  let businessType = 'clothing';
  let category = '';
  let name = '';
  let unit = 'Piece';

  if (/جوتا|جوتے|چپل|سینڈل|shoe|sneaker|sandal|slipper|boot|khussa/i.test(norm)) {
    businessType = 'shoes';
    category = /sports|سپورٹس/i.test(norm) ? 'Sports Shoes' : 'Shoes & Footwear';
    name = /sports|سپورٹس/i.test(norm) ? 'Sports Shoe' : 'Shoe';
    unit = 'Pair';
  } else if (/چینی|sugar/i.test(norm)) {
    businessType = 'general_store';
    category = 'Sugar';
    name = 'Sugar (چینی)';
    unit = 'Kilogram (kg)';
  } else if (/چاول|rice/i.test(norm)) {
    businessType = 'general_store';
    category = 'Rice';
    name = 'Rice (چاول)';
    unit = 'Kilogram (kg)';
  } else if (/آٹا|flour/i.test(norm)) {
    businessType = 'general_store';
    category = 'Flour';
    name = 'Flour (آٹا)';
    unit = 'Kilogram (kg)';
  } else if (/تیل|oil/i.test(norm)) {
    businessType = 'general_store';
    category = 'Cooking Oil';
    name = 'Cooking Oil (کوکنگ آئل)';
    unit = /liter|لیٹر|l\b/i.test(norm) ? 'Liter (L)' : 'Bottle';
  } else if (/پرفیوم|perfume|attar|عطر/i.test(norm)) {
    businessType = 'perfumes';
    category = /attar|عطر/i.test(norm) ? 'Attar' : 'Perfumes';
    name = /attar|عطر/i.test(norm) ? 'Attar (عطر)' : 'Perfume (پرفیوم)';
    unit = 'Bottle';
  } else if (/چارجر|charger|موبائل|mobile|cable|کیبل/i.test(norm)) {
    businessType = 'electronics';
    category = /charger|چارجر/i.test(norm) ? 'Chargers' : /mobile|موبائل/i.test(norm) ? 'Mobile Phones' : 'Electronic Accessories';
    name = category;
    unit = 'Piece';
  } else if (/سوٹ|suit/i.test(norm)) {
    businessType = 'clothing';
    category = 'Suits';
    name = 'Suit (سوٹ)';
    unit = 'Piece';
  } else if (/کمبل|blanket/i.test(norm)) {
    businessType = 'bedding';
    category = 'Blankets';
    name = 'Blanket (کمبل)';
    unit = 'Piece';
  } else if (/کلو|kg/i.test(norm)) {
    businessType = 'general_store';
    unit = 'Kilogram (kg)';
  }

  if (/جوڑے|جوڑا|pair/i.test(norm)) unit = 'Pair';
  else if (/کلو|kg/i.test(norm)) unit = 'Kilogram (kg)';
  else if (/گرام|gram|\bg\b/i.test(norm)) unit = 'Gram (g)';
  else if (/لیٹر|liter/i.test(norm)) unit = 'Liter (L)';
  else if (/کارٹن|carton/i.test(norm)) unit = 'Carton';
  else if (/ڈبہ|box/i.test(norm)) unit = 'Box';
  else if (/پیکٹ|packet/i.test(norm)) unit = 'Packet';
  else if (/درجن|dozen/i.test(norm)) unit = 'Dozen';
  else if (/میٹر|meter/i.test(norm)) unit = 'Meter';

  const brandMatch = norm.match(/(?:برانڈ|brand)\s+([A-Za-z0-9._\u0600-\u06FF-]{2,24})/i);
  const brand = brandMatch ? brandMatch[1].trim() : '';

  const sizeMatch = norm.match(/(?:سائز|size)\s+([A-Za-z0-9.-]{1,12})/i);
  const size = sizeMatch ? sizeMatch[1].trim() : '';

  const purchaseClause = norm.match(/(?:خریداری\s*قیمت|خرید\s*قیمت|purchase\s*price|cost)\s*([^،,.;]+)/i);
  const sellingClause = norm.match(/(?:فروخت\s*قیمت|بیچنے\s*کی\s*قیمت|selling\s*price|sale\s*price)\s*([^،,.;]+)/i);
  const qtyClause = norm.match(/(?:مقدار|تعداد|qty|quantity)\s*([^،,.;]+)/i);

  const purchasePrice = purchaseClause ? extractSpokenNumber(purchaseClause[1]) : null;
  const sellingPrice = sellingClause ? extractSpokenNumber(sellingClause[1]) : null;
  const quantity = qtyClause ? extractSpokenNumber(qtyClause[1]) : null;

  if (!name) uncertainFields.push('name');
  if (purchasePrice === null) uncertainFields.push('purchasePrice');
  if (sellingPrice === null) uncertainFields.push('sellingPrice');
  if (quantity === null) uncertainFields.push('quantity');

  return {
    name,
    businessType,
    category,
    brand,
    size,
    color: '',
    unit,
    purchasePrice,
    sellingPrice,
    quantity,
    rawText: text,
    uncertainFields,
  };
}

export function getUniversalProductBadges(product: Partial<Product>): string[] {
  const badges: string[] = [];
  if (product.business_type) {
    badges.push(getShopCategoryMeta(product.business_type).nameEn);
  }
  if (product.expiry_date) {
    const exp = evaluateExpiryStatus(product.expiry_date);
    if (exp.level === 'expired' || exp.level === 'expiring_soon') badges.push(exp.labelEn);
  }
  if (product.warranty) badges.push(`Warranty: ${product.warranty}`);
  if (product.volume) badges.push(product.volume);
  if (product.weight) badges.push(product.weight);
  return badges;
}
