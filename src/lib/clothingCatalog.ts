import type { CatalogProductTemplate, ProductSeason } from '../types';

export interface CatalogCategoryMeta {
  id: string;
  name: string;
  urduName: string;
  mainGroup?: string;
  defaultSubcategory?: string;
  subSubcategories?: Array<{ en: string; ur: string }>;
  defaultUnit: string;
  defaultSeason: ProductSeason;
  sizeGroup: 'standard' | 'numeric' | 'blouse' | 'socks' | 'fabric' | 'bedding' | 'shoes' | 'accessories';
  baseProducts: Array<{
    en: string;
    ur: string;
    season?: ProductSeason;
    unit?: string;
    subcategory?: string;
    sub_subcategory?: string;
    material?: string;
  }>;
  variants: Array<{ en: string; ur: string; season?: ProductSeason }>;
}

// ── 19 Built-in Brands (Never auto-assigned unless user explicitly selects) ──
export const DEFAULT_CLOTHING_BRANDS: readonly string[] = [
  'Gul Ahmed',
  'Alkaram',
  'Nishat',
  'Sapphire',
  'Khaadi',
  'Bonanza Satrangi',
  'Cambridge',
  'Lawrencepur',
  'J.',
  'Ideas',
  'Limelight',
  'Maria B.',
  'Sana Safinaz',
  'Warda',
  'Khass',
  'HSY',
  'Local Brand',
  'Unbranded',
  'Other Brand',
] as const;

// ── 18 Built-in Qualities (Plus unlimited custom) ──
export const DEFAULT_CLOTHING_QUALITIES: readonly string[] = [
  'Premium Quality',
  'Super Premium Quality',
  'First Quality',
  'Second Quality',
  'Standard Quality',
  'Normal Quality',
  'Economy Quality',
  'Local Quality',
  'Imported Quality',
  'Light Quality',
  'Heavy Quality',
  'Soft Fabric',
  'Thick Fabric',
  'Thin Fabric',
  'Daily Use',
  'Bridal',
  'Wholesale Quality',
  'Retail Quality',
] as const;

// ── Sizes System (Standard, Numeric 16–60 incl. 45/49, Blouses 28–52 incl. 45/49, Socks, Bedding) ──
export const STANDARD_GARMENT_SIZES: readonly string[] = [
  'Newborn (0-3M)',
  'Baby 3-6 Months',
  'Baby 6-12 Months',
  'Baby 12-18 Months',
  'Baby 18-24 Months',
  'Kids 2-3 Years',
  'Kids 4-5 Years',
  'Kids 6-7 Years',
  'Kids 8-9 Years',
  'Kids 10-12 Years',
  'Kids 13-14 Years',
  'Small',
  'Medium',
  'Large',
  'XL',
  'XXL',
  'XXXL',
  '4XL',
  '5XL',
  '6XL',
  'Free Size',
] as const;

export const NUMERIC_GARMENT_SIZES: readonly string[] = [
  '16',
  '18',
  '20',
  '22',
  '24',
  '26',
  '28',
  '30',
  '32',
  '34',
  '36',
  '38',
  '40',
  '42',
  '44',
  '45',
  '46',
  '48',
  '49',
  '50',
  '52',
  '54',
  '56',
  '58',
  '60',
] as const;

export const BLOUSE_SIZES: readonly string[] = [
  '28',
  '30',
  '32',
  '34',
  '36',
  '38',
  '40',
  '42',
  '44',
  '45',
  '46',
  '48',
  '49',
  '50',
  '52',
  'Custom Measurement',
] as const;

export const SOCKS_SIZES: readonly string[] = [
  'Baby Size (Newborn - 1 Yr)',
  'Baby Size (1 - 2 Yrs)',
  'Kids Size (3 - 5 Yrs)',
  'Kids Size (6 - 9 Yrs)',
  'Kids Size (10 - 14 Yrs)',
  'Adult Shoe Size 6-8 (EU 39-42)',
  'Adult Shoe Size 9-11 (EU 43-45)',
  'Adult Shoe Size 12+ (EU 46+)',
  'Free Size',
] as const;

export const FABRIC_SIZES: readonly string[] = [
  'Unstitched (4.5 Meter)',
  'Unstitched (4 Meter)',
  'Unstitched (3.5 Meter)',
  '2-Piece Suit',
  '3-Piece Suit',
  '1 Meter Cut',
  'Full Than (20 Meter)',
  'Full Than (40 Yard)',
  'Width 36 Inch',
  'Width 54 Inch',
] as const;

export const BEDDING_SIZES: readonly string[] = [
  'Baby Size',
  'Single',
  'Twin',
  'Double',
  'Queen',
  'King',
  'Super King',
  'Standard',
] as const;

export const SHOE_SIZES: readonly string[] = [
  'Kids 4-6',
  'Kids 7-10',
  'Kids 11-13',
  '1 / EU 34',
  '2 / EU 35',
  '3 / EU 36',
  '4 / EU 37',
  '5 / EU 38',
  '6 / EU 39',
  '7 / EU 40',
  '8 / EU 41',
  '9 / EU 42',
  '10 / EU 43',
  '11 / EU 44',
  '12 / EU 45',
] as const;

export const ALL_DEFAULT_SIZES: readonly string[] = Array.from(
  new Set([
    ...STANDARD_GARMENT_SIZES,
    ...NUMERIC_GARMENT_SIZES,
    ...BLOUSE_SIZES,
    ...SOCKS_SIZES,
    ...FABRIC_SIZES,
    ...BEDDING_SIZES,
    ...SHOE_SIZES,
  ])
);

// ── 13 Exact Units & Measurements ──
export const PRODUCT_UNITS: readonly string[] = [
  'Piece',
  'Pair',
  'Packet',
  'Dozen',
  'Meter',
  'Yard',
  'Than (Fabric Roll)',
  'Roll',
  'Set',
  'Bundle',
  'Kilogram',
  'Gram',
  'Box',
] as const;

export const PRODUCT_SEASONS: readonly ProductSeason[] = ['Summer', 'Winter', 'All Season'] as const;

export {
  ALL_COLOR_ENTRIES,
  COLOR_MASTER_GROUPS,
  COLOR_PATTERN_OPTIONS,
  COLOR_SHADE_TONES,
  DEFAULT_COLORS,
  findBuiltInColorMeta,
  formatProductColorSummary,
  getRecommendedColorsForCategory,
  type ColorMasterEntry,
  type ColorMasterGroup,
} from './colorMaster';

export const DEFAULT_DESIGNS: readonly string[] = [
  'Plain / Solid',
  'Printed',
  'Embroidered',
  'Floral',
  'Striped',
  'Checked',
  'Self-Design / Jacquard',
  'Fancy / Party Wear',
  'Traditional / Ethnic',
  'Casual Daily Wear',
  'Formal',
  'Ribbed / Textured',
  'Border Design',
  'Digital Print',
  'Block Print',
] as const;

// ── Common Variant Presets for Dense, Realistic Pakistani Textile Coverage ──
const READY_VARIANTS = [
  { en: 'Plain Classic', ur: 'سادہ کلاسک' },
  { en: 'Formal Wear', ur: 'فارمل سوٹ' },
  { en: 'Casual Daily', ur: 'روزمرہ کیژول' },
  { en: 'Embroidered', ur: 'کڑھائی والا' },
  { en: 'Printed Design', ur: 'پرنٹڈ ڈیزائن' },
  { en: 'Festive Eid Edition', ur: 'عید اسپیشل' },
  { en: 'Slim Fit', ur: 'سلم فٹ' },
  { en: 'Regular Fit', ur: 'ریگولر فٹ' },
  { en: 'Premium Stitch', ur: 'اعلیٰ سلائی' },
  { en: 'Boutique Cut', ur: 'بوتیک کٹ' },
];

const FABRIC_VARIANTS = [
  { en: '4.5 Meter Unstitched Cut', ur: 'ساڑھے چار میٹر کٹ' },
  { en: '4 Meter Suit Cut', ur: 'چار میٹر سوٹ' },
  { en: 'Full Than (Fabric Roll)', ur: 'مکمل تھان' },
  { en: '3-Piece Unstitched Suit', ur: 'تھری پیس ان سلے سوٹ' },
  { en: '2-Piece Unstitched Suit', ur: 'ٹو پیس ان سلے سوٹ' },
  { en: 'Plain Dyed', ur: 'سادہ رنگا ہوا' },
  { en: 'Digital Printed', ur: 'ڈیجیٹل پرنٹڈ' },
  { en: 'Embroidered Front', ur: 'کڑھائی فرنٹ' },
  { en: 'Self-Jacquard', ur: 'سیلف جیکارڈ' },
  { en: 'Heavy Finish', ur: 'بھاری کوالٹی' },
];

const WINTER_VARIANTS = [
  { en: 'Heavy Thermal Warm', ur: 'گرم تھرمل' },
  { en: 'Fleece Lined', ur: 'فلیس اندرونی تہہ' },
  { en: 'Knitted Wool', ur: 'بُنا ہوا اونی' },
  { en: 'Windproof Padded', ur: 'ونڈ پروف پیڈڈ' },
  { en: 'Soft Cashmere Feel', ur: 'نرم کشمیری انداز' },
  { en: 'Classic Striped', ur: 'کلاسک دھاری دار' },
  { en: 'Solid Executive', ur: 'سادہ ایگزیکٹو' },
];

const ACCESSORY_VARIANTS = [
  { en: 'Per Piece / Single', ur: 'سنگل پیس' },
  { en: 'Pack of 6', ur: 'چھ کا پیکٹ' },
  { en: 'Dozen Pack (12)', ur: 'درجن پیک' },
  { en: 'Full Roll / Bundle', ur: 'مکمل رول / بنڈل' },
  { en: 'Box Pack', ur: 'باکس پیک' },
  { en: 'Fine Finish', ur: 'عمدہ فنشنگ' },
  { en: 'Heavy Duty', ur: 'مضبوط کوالٹی' },
];

// ── Complete 58 Categories with Curated Base Products & Urdu Keywords ──
export const CLOTHING_CATEGORIES: readonly CatalogCategoryMeta[] = [
  {
    id: 'cat_01',
    name: "Men's Ready-Made Clothes",
    urduName: 'مردانہ تیار ملبوسات',
    defaultUnit: 'Piece',
    defaultSeason: 'All Season',
    sizeGroup: 'standard',
    baseProducts: [
      { en: "Men's Shalwar Kameez Suit", ur: 'مردانہ شلوار قمیض سوٹ' },
      { en: "Men's Cotton Kurta", ur: 'مردانہ کاٹن کرتہ', season: 'Summer' },
      { en: "Men's Kurta Pajama", ur: 'مردانہ کرتہ پاجامہ' },
      { en: "Men's Waistcoat", ur: 'مردانہ واسکٹ' },
      { en: "Men's Dress Shirt", ur: 'مردانہ ڈریس شرٹ' },
      { en: "Men's Casual Polo Shirt", ur: 'مردانہ پولو شرٹ', season: 'Summer' },
      { en: "Men's T-Shirt", ur: 'مردانہ ٹی شرٹ', season: 'Summer' },
      { en: "Men's Dress Pant", ur: 'مردانہ ڈریس پینٹ' },
      { en: "Men's Chinos Trouser", ur: 'مردانہ چینو ٹراؤزر' },
      { en: "Men's Prince Coat", ur: 'مردانہ پرنس کوٹ', season: 'Winter' },
      { en: "Men's Sherwani", ur: 'مردانہ شیروانی', season: 'Winter' },
      { en: "Men's Night Suit", ur: 'مردانہ نائٹ سوٹ' },
    ],
    variants: READY_VARIANTS,
  },
  {
    id: 'cat_02',
    name: "Women's Ready-Made Clothes",
    urduName: 'زنانہ تیار ملبوسات',
    defaultUnit: 'Piece',
    defaultSeason: 'All Season',
    sizeGroup: 'standard',
    baseProducts: [
      { en: "Women's 3-Piece Stitched Suit", ur: 'زنانہ تھری پیس سلے سوٹ' },
      { en: "Women's 2-Piece Stitched Kurti Trouser", ur: 'زنانہ ٹو پیس کرتی ٹراؤزر' },
      { en: "Women's Lawn Kurti", ur: 'زنانہ لان کرتی', season: 'Summer' },
      { en: "Women's Embroidered Shirt", ur: 'زنانہ کڑھائی قمیض' },
      { en: "Women's Abaya / Burqa", ur: 'عبایا / برقعہ' },
      { en: "Women's Frock / Maxi", ur: 'فراک / میکسی' },
      { en: "Women's Plazo / Gharara", ur: 'پلازو / غرارہ' },
      { en: "Women's Shalwar", ur: 'زنانہ شلوار' },
      { en: "Women's Cigarette Trouser", ur: 'سگریٹ ٹراؤزر' },
      { en: "Women's Fancy Party Suit", ur: 'فینسی پارٹی سوٹ' },
      { en: "Women's Summer Nightwear", ur: 'گرمیوں کا نائٹ ویئر', season: 'Summer' },
      { en: "Women's Khaddar Stitched Suit", ur: 'کھدر سلا ہوا سوٹ', season: 'Winter' },
    ],
    variants: READY_VARIANTS,
  },
  {
    id: 'cat_03',
    name: "Children's Ready-Made Clothes",
    urduName: 'بچوں کے تیار ملبوسات',
    defaultUnit: 'Piece',
    defaultSeason: 'All Season',
    sizeGroup: 'standard',
    baseProducts: [
      { en: 'Boys Shalwar Kameez', ur: 'لڑکوں کی شلوار قمیض' },
      { en: 'Boys Kurta Waistcoat Set', ur: 'لڑکوں کا کرتہ واسکٹ سیٹ' },
      { en: 'Girls Party Frock', ur: 'بچیوں کا پارٹی فراک' },
      { en: 'Girls 2-Piece Summer Suit', ur: 'بچیوں کا گرمیوں کا سوٹ', season: 'Summer' },
      { en: 'Kids T-Shirt & Shorts Set', ur: 'بچوں کی ٹی شرٹ نیکر سیٹ', season: 'Summer' },
      { en: 'Kids Jeans & Shirt', ur: 'بچوں کی جینز شرٹ' },
      { en: 'Kids Tracksuit', ur: 'بچوں کا ٹریک سوٹ' },
      { en: 'Kids Night Suit', ur: 'بچوں کا نائٹ سوٹ' },
      { en: 'Kids Festive Sherwani', ur: 'بچوں کی شیروانی' },
      { en: 'Kids School Uniform Set', ur: 'اسکول یونیفارم سیٹ' },
    ],
    variants: READY_VARIANTS.slice(0, 8),
  },
  {
    id: 'cat_04',
    name: 'Newborn Baby Clothes',
    urduName: 'نوزائیدہ بچوں کے کپڑے',
    defaultUnit: 'Set',
    defaultSeason: 'All Season',
    sizeGroup: 'standard',
    baseProducts: [
      { en: 'Newborn Baby Gift Set (5-Piece)', ur: 'نوزائیدہ بیبی گفٹ سیٹ' },
      { en: 'Newborn Cotton Romper', ur: 'نوزائیدہ کاٹن رومپر', season: 'Summer' },
      { en: 'Baby Jhabley / Cotton Vest', ur: 'بیبی جھبلے' },
      { en: 'Newborn Thermal Baby Suit', ur: 'نوزائیدہ گرم بیبی سوٹ', season: 'Winter' },
      { en: 'Baby Receiving Blanket & Cap Set', ur: 'بیبی ریسیونگ کمبل و ٹوپی سیٹ' },
      { en: 'Baby Cotton Banyan & Knicker', ur: 'بیبی بنیان اور نیکر' },
      { en: 'Newborn Mittens & Booties Set', ur: 'نوزائیدہ دستانے و موزے سیٹ' },
      { en: 'Baby Velvet Winter Suit', ur: 'بیبی ویلوٹ سردیوں کا سوٹ', season: 'Winter' },
    ],
    variants: READY_VARIANTS.slice(0, 7),
  },
  {
    id: 'cat_05',
    name: "Men's Unstitched Fabrics",
    urduName: 'مردانہ ان سلے کپڑے',
    defaultUnit: 'Meter',
    defaultSeason: 'All Season',
    sizeGroup: 'fabric',
    baseProducts: [
      { en: "Men's Blended Suiting", ur: 'مردانہ بلینڈڈ سوٹنگ' },
      { en: "Men's Tropical Suiting", ur: 'ٹراپیکل سوٹنگ', season: 'Summer' },
      { en: "Men's Wool Blended Suiting", ur: 'وول بلینڈ سوٹنگ', season: 'Winter' },
      { en: "Men's Pasha / Karandi Blend", ur: 'پاشا / کرنڈی مکس', season: 'Winter' },
      { en: "Men's Grace / Dynastic Fabric", ur: 'گریس / ڈائناسٹک کپڑا' },
      { en: "Men's Egyptian Cotton Suit", ur: 'مصری کاٹن سوٹ', season: 'Summer' },
      { en: "Men's Men's Kurta Fabric", ur: 'مردانہ کرتہ کپڑا' },
      { en: "Men's Waistcoat Jamawar / Tweed", ur: 'واسکٹ جامہ وار / ٹویڈ' },
    ],
    variants: FABRIC_VARIANTS,
  },
  {
    id: 'cat_06',
    name: "Women's Unstitched Suits",
    urduName: 'زنانہ ان سلے سوٹ',
    defaultUnit: 'Set',
    defaultSeason: 'All Season',
    sizeGroup: 'fabric',
    baseProducts: [
      { en: "Women's 3-Piece Lawn Suit", ur: 'زنانہ تھری پیس لان سوٹ', season: 'Summer' },
      { en: "Women's 3-Piece Khaddar Suit", ur: 'زنانہ تھری پیس کھدر سوٹ', season: 'Winter' },
      { en: "Women's 3-Piece Linen Suit", ur: 'زنانہ تھری پیس لیلن سوٹ', season: 'Winter' },
      { en: "Women's 2-Piece Printed Suit", ur: 'زنانہ ٹو پیس پرنٹڈ سوٹ' },
      { en: "Women's Embroidered Festive Suit", ur: 'زنانہ کڑھائی فیسٹیو سوٹ' },
      { en: "Women's Organza Party Suit", ur: 'اورگنزا پارٹی سوٹ' },
      { en: "Women's Chikankari Unstitched Suit", ur: 'چکن کاری سوٹ', season: 'Summer' },
      { en: "Women's Karandi Winter Suit", ur: 'کرنڈی سردیوں کا سوٹ', season: 'Winter' },
      { en: "Women's Dhanak Unstitched Suit", ur: 'دھنک ان سلا سوٹ', season: 'Winter' },
    ],
    variants: FABRIC_VARIANTS,
  },
  {
    id: 'cat_07',
    name: "Children's Fabrics",
    urduName: 'بچوں کے ان سلے کپڑے',
    defaultUnit: 'Meter',
    defaultSeason: 'All Season',
    sizeGroup: 'fabric',
    baseProducts: [
      { en: 'Boys Cotton Shalwar Kameez Cut', ur: 'بچوں کا کاٹن کٹ' },
      { en: 'Boys Wash & Wear Suit Cut', ur: 'بچوں کا واش اینڈ ویئر کٹ' },
      { en: 'Girls Printed Lawn Fabric', ur: 'بچیوں کا پرنٹڈ لان کپڑا', season: 'Summer' },
      { en: 'Girls Soft Linen Fabric', ur: 'بچیوں کا نرم لیلن کپڑا', season: 'Winter' },
      { en: 'Kids Soft Khaddar Cut', ur: 'بچوں کا نرم کھدر کٹ', season: 'Winter' },
      { en: 'Kids Festive Jamawar Cut', ur: 'بچوں کا جامہ وار کپڑا' },
    ],
    variants: FABRIC_VARIANTS.slice(0, 7),
  },
  {
    id: 'cat_08',
    name: 'Cotton Fabrics',
    urduName: 'کاٹن فیبرکس',
    defaultUnit: 'Meter',
    defaultSeason: 'Summer',
    sizeGroup: 'fabric',
    baseProducts: [
      { en: 'Pure Soft Cotton', ur: 'خالص نرم کاٹن', season: 'Summer' },
      { en: 'Mercerized Giza Cotton', ur: 'مرسرائزڈ گیزا کاٹن', season: 'Summer' },
      { en: 'Swiss Cotton Fabric', ur: 'سوئس کاٹن کپڑا', season: 'Summer' },
      { en: 'Slub Cotton Fabric', ur: 'سلب کاٹن کپڑا', season: 'Summer' },
      { en: 'Printed Cotton Dress Material', ur: 'پرنٹڈ کاٹن کپڑا', season: 'Summer' },
      { en: 'White & Cream Executive Cotton', ur: 'سفید اور کریم کاٹن', season: 'Summer' },
      { en: '100% Combed Cotton Suiting', ur: 'کومبڈ کاٹن سوٹنگ', season: 'Summer' },
    ],
    variants: FABRIC_VARIANTS,
  },
  {
    id: 'cat_09',
    name: 'Cotton Latha',
    urduName: 'کاٹن لٹھہ',
    defaultUnit: 'Meter',
    defaultSeason: 'All Season',
    sizeGroup: 'fabric',
    baseProducts: [
      { en: 'Pure Cotton Latha White', ur: 'خالص سفید کاٹن لٹھہ' },
      { en: 'Cream / Off-White Latha', ur: 'کریم / آف وائٹ لٹھہ' },
      { en: 'Mercerized Latha', ur: 'مرسرائزڈ لٹھہ' },
      { en: 'Chair / Double Width Latha', ur: 'ڈبل عرض لٹھہ' },
      { en: 'Soft Finish Latha', ur: 'سافٹ فنش لٹھہ' },
      { en: 'Karachi / Faisalabad Mill Latha', ur: 'فیصل آباد مل لٹھہ' },
      { en: 'Colored Cotton Latha', ur: 'رنگین کاٹن لٹھہ' },
    ],
    variants: FABRIC_VARIANTS,
  },
  {
    id: 'cat_10',
    name: 'Wash & Wear',
    urduName: 'واش اینڈ ویئر',
    defaultUnit: 'Meter',
    defaultSeason: 'All Season',
    sizeGroup: 'fabric',
    baseProducts: [
      { en: 'Classic Wash & Wear Suiting', ur: 'کلاسک واش اینڈ ویئر' },
      { en: 'Soft Fall Wash & Wear', ur: 'سافٹ فال واش اینڈ ویئر' },
      { en: 'Wrinkle-Free Micro Wash & Wear', ur: 'مائیکرو واش اینڈ ویئر' },
      { en: 'Winter Heavy Wash & Wear', ur: 'سردیوں کا موٹا واش اینڈ ویئر', season: 'Winter' },
      { en: 'Summer Light Wash & Wear', ur: 'گرمیوں کا ہلکا واش اینڈ ویئر', season: 'Summer' },
      { en: 'Twill Weave Wash & Wear', ur: 'ٹول واش اینڈ ویئر' },
      { en: 'Self-Texture Wash & Wear', ur: 'سیلف ڈیزائن واش اینڈ ویئر' },
    ],
    variants: FABRIC_VARIANTS,
  },
  {
    id: 'cat_11',
    name: 'Boski',
    urduName: 'بوسکی',
    defaultUnit: 'Meter',
    defaultSeason: 'All Season',
    sizeGroup: 'fabric',
    baseProducts: [
      { en: 'Original 8-Pound Boski', ur: 'اصل 8 پونڈ بوسکی' },
      { en: 'Double Horse Boski', ur: 'ڈبل گھوڑا بوسکی' },
      { en: 'Summer Light Boski', ur: 'گرمیوں کی ہلکی بوسکی', season: 'Summer' },
      { en: 'Cream Natural Boski', ur: 'قدرتی کریم بوسکی' },
      { en: 'Swiss Silk Boski', ur: 'سوئس سلک بوسکی' },
      { en: 'Winter Heavy Boski', ur: 'سردیوں کی بھاری بوسکی', season: 'Winter' },
    ],
    variants: FABRIC_VARIANTS.slice(0, 7),
  },
  {
    id: 'cat_12',
    name: 'Khaddar',
    urduName: 'کھدر',
    defaultUnit: 'Meter',
    defaultSeason: 'Winter',
    sizeGroup: 'fabric',
    baseProducts: [
      { en: 'Kamalia Khaddar', ur: 'کمالیہ کھدر', season: 'Winter' },
      { en: 'Handloom Soft Khaddar', ur: 'ہینڈ لوم نرم کھدر', season: 'Winter' },
      { en: 'Slub Winter Khaddar', ur: 'سلب سردیوں کا کھدر', season: 'Winter' },
      { en: 'Printed Women Khaddar', ur: 'پرنٹڈ زنانہ کھدر', season: 'Winter' },
      { en: 'Embroidered Khaddar Suit', ur: 'کڑھائی کھدر سوٹ', season: 'Winter' },
      { en: "Men's Warm Khaddar Suit", ur: 'مردانہ گرم کھدر سوٹ', season: 'Winter' },
    ],
    variants: FABRIC_VARIANTS,
  },
  {
    id: 'cat_13',
    name: 'Karandi',
    urduName: 'کرنڈی',
    defaultUnit: 'Meter',
    defaultSeason: 'Winter',
    sizeGroup: 'fabric',
    baseProducts: [
      { en: 'Winter Slub Karandi', ur: 'سردیوں کی سلب کرنڈی', season: 'Winter' },
      { en: "Men's Grace Karandi", ur: 'مردانہ گریس کرنڈی', season: 'Winter' },
      { en: 'Embroidered Marina Karandi', ur: 'کڑھائی مرینہ کرنڈی', season: 'Winter' },
      { en: 'Printed Women Karandi', ur: 'پرنٹڈ زنانہ کرنڈی', season: 'Winter' },
      { en: 'Cotton Karandi', ur: 'کاٹن کرنڈی', season: 'All Season' },
      { en: 'Wool Karandi', ur: 'اونی کرنڈی', season: 'Winter' },
    ],
    variants: FABRIC_VARIANTS.slice(0, 8),
  },
  {
    id: 'cat_14',
    name: 'Linen',
    urduName: 'لیلن',
    defaultUnit: 'Meter',
    defaultSeason: 'All Season',
    sizeGroup: 'fabric',
    baseProducts: [
      { en: '68/68 Viscose Linen', ur: '68/68 وسکوز لیلن', season: 'Winter' },
      { en: 'Printed Women Linen', ur: 'پرنٹڈ زنانہ لیلن', season: 'Winter' },
      { en: 'Embroidered Linen Suit', ur: 'کڑھائی لیلن سوٹ', season: 'Winter' },
      { en: 'Pure Summer Linen', ur: 'خالص گرمیوں کی لیلن', season: 'Summer' },
      { en: 'Cotton Linen Blend', ur: 'کاٹن لیلن بلینڈ' },
      { en: 'Plain Dyed Linen', ur: 'سادہ لیلن' },
    ],
    variants: FABRIC_VARIANTS.slice(0, 8),
  },
  {
    id: 'cat_15',
    name: 'Cambric',
    urduName: 'کیمبرک',
    defaultUnit: 'Meter',
    defaultSeason: 'All Season',
    sizeGroup: 'fabric',
    baseProducts: [
      { en: 'Cotton Cambric Trouser Fabric', ur: 'کیمبرک ٹراؤزر کپڑا' },
      { en: 'Printed Cambric Suit Fabric', ur: 'پرنٹڈ کیمبرک سوٹ' },
      { en: 'Embroidered Cambric Shirt', ur: 'کڑھائی کیمبرک قمیض' },
      { en: 'Mid-Season Cambric Suit', ur: 'مڈ سیزن کیمبرک سوٹ' },
      { en: 'Solid Dyed Cambric', ur: 'سادہ کیمبرک' },
    ],
    variants: FABRIC_VARIANTS.slice(0, 7),
  },
  {
    id: 'cat_16',
    name: 'Lawn',
    urduName: 'لان',
    defaultUnit: 'Meter',
    defaultSeason: 'Summer',
    sizeGroup: 'fabric',
    baseProducts: [
      { en: '90/70 Pure Lawn Fabric', ur: '90/70 خالص لان', season: 'Summer' },
      { en: 'Swiss Voile Lawn', ur: 'سوئس وائل لان', season: 'Summer' },
      { en: 'Digital Printed Lawn Shirt', ur: 'ڈیجیٹل پرنٹڈ لان شرٹ', season: 'Summer' },
      { en: '3-Piece Embroidered Lawn Suit', ur: 'تھری پیس کڑھائی لان سوٹ', season: 'Summer' },
      { en: 'Jacquard / Dobby Lawn', ur: 'جیکارڈ / ڈوبی لان', season: 'Summer' },
      { en: 'Chikankari Lawn Fabric', ur: 'چکن کاری لان', season: 'Summer' },
      { en: 'Plain Dyed Lawn Trouser & Shirt', ur: 'سادہ لان', season: 'Summer' },
    ],
    variants: FABRIC_VARIANTS,
  },
  {
    id: 'cat_17',
    name: 'Poplin',
    urduName: 'پوپلین',
    defaultUnit: 'Meter',
    defaultSeason: 'Summer',
    sizeGroup: 'fabric',
    baseProducts: [
      { en: '100% Cotton Poplin', ur: 'خالص کاٹن پوپلین', season: 'Summer' },
      { en: 'Shirting Poplin', ur: 'شرٹنگ پوپلین', season: 'Summer' },
      { en: 'Uniform Poplin Fabric', ur: 'یونیفارم پوپلین' },
      { en: 'Lining & Petticoat Poplin', ur: 'استر پوپلین' },
      { en: 'Printed Poplin', ur: 'پرنٹڈ پوپلین', season: 'Summer' },
    ],
    variants: FABRIC_VARIANTS.slice(0, 6),
  },
  {
    id: 'cat_18',
    name: 'Malmal',
    urduName: 'ململ',
    defaultUnit: 'Meter',
    defaultSeason: 'Summer',
    sizeGroup: 'fabric',
    baseProducts: [
      { en: 'Soft Pure Cotton Malmal', ur: 'خالص نرم ململ', season: 'Summer' },
      { en: 'Malmal Dupatta Fabric', ur: 'ململ دوپٹہ کپڑا', season: 'Summer' },
      { en: 'White Malmal Pagri / Turban', ur: 'سفید ململ پگڑی', season: 'Summer' },
      { en: 'Printed Malmal', ur: 'پرنٹڈ ململ', season: 'Summer' },
      { en: 'Summer Baby Malmal Fabric', ur: 'بچوں کے لیے ململ', season: 'Summer' },
    ],
    variants: FABRIC_VARIANTS.slice(0, 6),
  },
  {
    id: 'cat_19',
    name: 'Silk',
    urduName: 'سلک / ریشم',
    defaultUnit: 'Meter',
    defaultSeason: 'All Season',
    sizeGroup: 'fabric',
    baseProducts: [
      { en: 'Pure Grip Silk', ur: 'خالص گرپ سلک' },
      { en: 'Chinese Silk Fabric', ur: 'چائنا سلک کپڑا' },
      { en: 'Printed Silk Shirt & Dupatta', ur: 'پرنٹڈ سلک قمیض و دوپٹہ' },
      { en: 'Satin Silk Lining & Suit', ur: 'ساٹن سلک' },
      { en: 'Jamawar Silk', ur: 'جامہ وار سلک' },
      { en: 'Shamoz Silk', ur: 'شموز سلک' },
    ],
    variants: FABRIC_VARIANTS.slice(0, 7),
  },
  {
    id: 'cat_20',
    name: 'Raw Silk',
    urduName: 'را سلک',
    defaultUnit: 'Meter',
    defaultSeason: 'All Season',
    sizeGroup: 'fabric',
    baseProducts: [
      { en: 'Pure Indian Raw Silk', ur: 'خالص انڈین را سلک' },
      { en: 'Korean / Crushed Raw Silk', ur: 'کورین را سلک' },
      { en: 'Blouse & Lehnga Raw Silk', ur: 'بلاؤز و لہنگا را سلک' },
      { en: 'Embroidered Raw Silk', ur: 'کڑھائی را سلک' },
      { en: 'Fancy Party Wear Raw Silk', ur: 'فینسی را سلک' },
    ],
    variants: FABRIC_VARIANTS.slice(0, 6),
  },
  {
    id: 'cat_21',
    name: 'Chiffon',
    urduName: 'شفون',
    defaultUnit: 'Meter',
    defaultSeason: 'All Season',
    sizeGroup: 'fabric',
    baseProducts: [
      { en: 'Bamber Crinkle Chiffon', ur: 'بیمبر کرنکل شفون' },
      { en: 'Pure Silk Chiffon', ur: 'خالص سلک شفون' },
      { en: 'Embroidered Chiffon Shirt', ur: 'کڑھائی شفون قمیض' },
      { en: 'Printed Chiffon Dupatta', ur: 'پرنٹڈ شفون دوپٹہ' },
      { en: 'Fancy Stone-Work Chiffon', ur: 'فینسی نگینہ شفون' },
    ],
    variants: FABRIC_VARIANTS.slice(0, 7),
  },
  {
    id: 'cat_22',
    name: 'Georgette',
    urduName: 'جارجٹ',
    defaultUnit: 'Meter',
    defaultSeason: 'All Season',
    sizeGroup: 'fabric',
    baseProducts: [
      { en: 'Plain Pure Georgette', ur: 'سادہ جارجٹ' },
      { en: 'Printed Floral Georgette', ur: 'پرنٹڈ جارجٹ' },
      { en: 'Embroidered Fancy Georgette', ur: 'کڑھائی جارجٹ' },
      { en: 'Crushed Georgette Fabric', ur: 'کرش جارجٹ' },
      { en: 'Georgette Saree / Suit Cut', ur: 'جارجٹ ساڑھی / سوٹ' },
    ],
    variants: FABRIC_VARIANTS.slice(0, 6),
  },
  {
    id: 'cat_23',
    name: 'Velvet',
    urduName: 'ویلوٹ / مخمل',
    defaultUnit: 'Meter',
    defaultSeason: 'Winter',
    sizeGroup: 'fabric',
    baseProducts: [
      { en: '9000 Micro Velvet', ur: '9000 مائیکرو ویلوٹ', season: 'Winter' },
      { en: 'Embroidered Bridal Velvet', ur: 'کڑھائی برائیڈل ویلوٹ', season: 'Winter' },
      { en: 'Silk Velvet Shawl Fabric', ur: 'سلک ویلوٹ شال کپڑا', season: 'Winter' },
      { en: 'Plain Velvet Dress Fabric', ur: 'سادہ مخمل کپڑا', season: 'Winter' },
      { en: 'Stretch Velvet', ur: 'اسٹریچ ویلوٹ', season: 'Winter' },
    ],
    variants: FABRIC_VARIANTS.slice(0, 6),
  },
  {
    id: 'cat_24',
    name: 'Denim',
    urduName: 'ڈینم / جینز',
    defaultUnit: 'Meter',
    defaultSeason: 'All Season',
    sizeGroup: 'fabric',
    baseProducts: [
      { en: 'Stretch Denim Fabric', ur: 'اسٹریچ ڈینم کپڑا' },
      { en: 'Heavy Indigo Denim', ur: 'بھاری نیلا ڈینم' },
      { en: 'Black Cotton Denim', ur: 'سیاہ ڈینم' },
      { en: "Men's Denim Jeans Ready-Made", ur: 'مردانہ جینز پینٹ' },
      { en: 'Denim Jacket Fabric', ur: 'ڈینم جیکٹ کپڑا' },
    ],
    variants: FABRIC_VARIANTS.slice(0, 6),
  },
  {
    id: 'cat_25',
    name: 'Trouser Fabrics',
    urduName: 'ٹراؤزر فیبرکس',
    defaultUnit: 'Meter',
    defaultSeason: 'All Season',
    sizeGroup: 'fabric',
    baseProducts: [
      { en: 'Cotton Stretch Trouser Fabric', ur: 'کاٹن اسٹریچ ٹراؤزر کپڑا' },
      { en: 'Gabardine Suiting Trouser', ur: 'گیبرڈین ٹراؤزر کپڑا' },
      { en: 'Marina / Winter Trouser Fabric', ur: 'مرینہ سردیوں کا ٹراؤزر', season: 'Winter' },
      { en: 'Women Cambric Trouser Cut', ur: 'زنانہ کیمبرک ٹراؤزر کٹ' },
      { en: 'Poly-Viscose Formal Pant Fabric', ur: 'پینٹ کوٹ کپڑا' },
    ],
    variants: FABRIC_VARIANTS.slice(0, 6),
  },
  {
    id: 'cat_26',
    name: 'Shirt Fabrics',
    urduName: 'شرٹ فیبرکس',
    defaultUnit: 'Meter',
    defaultSeason: 'All Season',
    sizeGroup: 'fabric',
    baseProducts: [
      { en: 'Cotton Oxford Shirting', ur: 'کاٹن آکسفورڈ شرٹنگ' },
      { en: 'Striped Formal Shirt Fabric', ur: 'دھاری دار شرٹ کپڑا' },
      { en: 'Checked Casual Shirting', ur: 'چیک شرٹنگ' },
      { en: 'Plain White Dress Shirt Fabric', ur: 'سفید ڈریس شرٹ کپڑا' },
      { en: 'Flannel Winter Shirt Fabric', ur: 'فلالین سردیوں کا شرٹ کپڑا', season: 'Winter' },
    ],
    variants: FABRIC_VARIANTS.slice(0, 6),
  },
  {
    id: 'cat_27',
    name: 'School Uniform Fabrics',
    urduName: 'اسکول یونیفارم کپڑا',
    defaultUnit: 'Meter',
    defaultSeason: 'All Season',
    sizeGroup: 'fabric',
    baseProducts: [
      { en: 'School Uniform White Shirt Fabric', ur: 'اسکول سفید شرٹ کپڑا' },
      { en: 'School Uniform Grey Pant Fabric', ur: 'اسکول گرے پینٹ کپڑا' },
      { en: 'School Uniform Navy Blue Fabric', ur: 'اسکول نیوی بلیو کپڑا' },
      { en: 'School Uniform Check / Tartan Fabric', ur: 'اسکول چیک کپڑا' },
      { en: 'Girls Uniform Shalwar & Dupatta Cut', ur: 'اسکول شلوار دوپٹہ کپڑا' },
      { en: 'Madrasa / College Uniform Cotton', ur: 'مدرسہ / کالج یونیفارم کاٹن' },
    ],
    variants: FABRIC_VARIANTS.slice(0, 6),
  },
  {
    id: 'cat_28',
    name: 'Socks',
    urduName: 'جرابیں / موزے',
    defaultUnit: 'Pair',
    defaultSeason: 'All Season',
    sizeGroup: 'socks',
    baseProducts: [
      { en: "Men's Cotton Socks", ur: 'مردانہ کاٹن جرابیں', season: 'Summer' },
      { en: "Women's Cotton Socks", ur: 'زنانہ کاٹن جرابیں', season: 'Summer' },
      { en: "Children's Cotton Socks", ur: 'بچوں کی کاٹن جرابیں', season: 'Summer' },
      { en: 'Wool Socks', ur: 'اونی جرابیں', season: 'Winter' },
      { en: 'Winter Wool Socks', ur: 'سردیوں کی گرم اونی جرابیں', season: 'Winter' },
      { en: 'Thermal Socks', ur: 'تھرمل گرم جرابیں', season: 'Winter' },
      { en: 'Sports Socks', ur: 'اسپورٹس جرابیں', season: 'All Season' },
      { en: 'School Socks', ur: 'اسکول جرابیں', season: 'All Season' },
      { en: 'Office Socks', ur: 'آفس / فارمل جرابیں', season: 'All Season' },
      { en: 'Fancy Socks', ur: 'فینسی جرابیں', season: 'All Season' },
      { en: 'Nylon Socks', ur: 'نائلون جرابیں', season: 'Summer' },
      { en: 'Polyester Socks', ur: 'پالی ایسٹر جرابیں', season: 'All Season' },
      { en: 'Bamboo Fiber Socks', ur: 'بیمبو فائبر جرابیں', season: 'Summer' },
      { en: 'Terry Socks', ur: 'ٹیری موٹی جرابیں', season: 'Winter' },
      { en: 'Ankle Socks', ur: 'اینکل / چھوٹی جرابیں', season: 'Summer' },
      { en: 'Long Socks', ur: 'لمبی جرابیں', season: 'Winter' },
      { en: 'Short Socks', ur: 'شارٹ جرابیں', season: 'Summer' },
      { en: 'No-Show Socks', ur: 'نو شو جرابیں', season: 'Summer' },
      { en: 'Anti-Slip Socks', ur: 'اینٹی سلپ جرابیں', season: 'All Season' },
      { en: 'Baby Socks', ur: 'بیبی / نوزائیدہ جرابیں', season: 'All Season' },
      { en: 'School Uniform Socks', ur: 'اسکول یونیفارم جرابیں', season: 'All Season' },
      { en: 'Summer Socks', ur: 'گرمیوں کی جرابیں', season: 'Summer' },
      { en: 'Winter Socks', ur: 'سردیوں کی جرابیں', season: 'Winter' },
    ],
    variants: [
      { en: 'Single Pair', ur: 'سنگل جوڑا' },
      { en: '3-Pair Packet', ur: '3 جوڑوں کا پیکٹ' },
      { en: '6-Pair Packet', ur: '6 جوڑوں کا پیکٹ' },
      { en: '12-Pair Dozen Box', ur: 'درجن باکس' },
      { en: 'Breathable Mesh', ur: 'ہوادار جالی دار' },
      { en: 'Cushioned Sole', ur: 'نرم تلوے والی' },
    ],
  },
  {
    id: 'cat_29',
    name: "Men's Vests and Banyan",
    urduName: 'مردانہ بنیان',
    defaultUnit: 'Piece',
    defaultSeason: 'All Season',
    sizeGroup: 'standard',
    baseProducts: [
      { en: "Men's Cotton Banyan", ur: 'مردانہ کاٹن بنیان', season: 'Summer' },
      { en: "Men's Latha Banyan", ur: 'مردانہ لٹھہ بنیان', season: 'Summer' },
      { en: "Men's Mesh Banyan", ur: 'مردانہ جالی بنیان', season: 'Summer' },
      { en: "Men's Thermal Banyan", ur: 'مردانہ گرم تھرمل بنیان', season: 'Winter' },
      { en: "Men's Sleeveless Vest / Banyan", ur: 'بغیر بازو مردانہ بنیان', season: 'Summer' },
      { en: "Men's Half-Sleeve Banyan", ur: 'ہاف سلیو مردانہ بنیان', season: 'All Season' },
      { en: "Men's Full-Sleeve Thermal Vest", ur: 'فل سلیو گرم بنیان', season: 'Winter' },
      { en: "Baby Cotton Vest / Banyan", ur: 'بیبی کاٹن بنیان', season: 'All Season' },
    ],
    variants: [
      { en: 'Single Piece', ur: 'سنگل پیس' },
      { en: 'Pack of 3', ur: '3 پیس پیکٹ' },
      { en: 'Pack of 6', ur: '6 پیس پیکٹ' },
      { en: 'Box of 12 (Dozen)', ur: 'درجن باکس' },
      { en: 'Combed Pure White', ur: 'خالص سفید' },
      { en: 'Ribbed Fine Cotton', ur: 'رِب فائن کاٹن' },
    ],
  },
  {
    id: 'cat_30',
    name: "Women's Banyan",
    urduName: 'زنانہ بنیان / شیمیز',
    defaultUnit: 'Piece',
    defaultSeason: 'All Season',
    sizeGroup: 'standard',
    baseProducts: [
      { en: "Women's Cotton Banyan / Slip", ur: 'زنانہ کاٹن بنیان / سلپ', season: 'Summer' },
      { en: "Women's Sleeveless Banyan", ur: 'بغیر بازو زنانہ بنیان', season: 'Summer' },
      { en: "Women's Half-Sleeve Banyan", ur: 'ہاف سلیو زنانہ بنیان' },
      { en: "Women's Full-Sleeve Thermal Banyan", ur: 'فل سلیو گرم زنانہ بنیان', season: 'Winter' },
      { en: "Women's Long Chemise / Inner", ur: 'لانگ شیمیز / انر' },
      { en: "Women's Latha / Lawn Slip", ur: 'لٹھہ / لان سلپ', season: 'Summer' },
    ],
    variants: [
      { en: 'Single Piece', ur: 'سنگل پیس' },
      { en: 'Pack of 3', ur: '3 پیس پیکٹ' },
      { en: 'Dozen Pack', ur: 'درجن پیک' },
      { en: 'Lace Border', ur: 'لیس بارڈر' },
      { en: 'Plain Soft Cotton', ur: 'سادہ نرم کاٹن' },
    ],
  },
  {
    id: 'cat_31',
    name: 'Blouses',
    urduName: 'بلاؤز',
    defaultUnit: 'Piece',
    defaultSeason: 'All Season',
    sizeGroup: 'blouse',
    baseProducts: [
      { en: 'Plain Blouse', ur: 'سادہ بلاؤز' },
      { en: 'Cotton Blouse', ur: 'کاٹن بلاؤز', season: 'Summer' },
      { en: 'Silk Blouse', ur: 'سلک بلاؤز' },
      { en: 'Fancy Blouse', ur: 'فینسی بلاؤز' },
      { en: 'Embroidered Blouse', ur: 'کڑھائی بلاؤز' },
      { en: 'Printed Blouse', ur: 'پرنٹڈ بلاؤز' },
      { en: 'Padded Blouse', ur: 'پیڈڈ بلاؤز' },
      { en: 'Non-Padded Blouse', ur: 'نان پیڈڈ بلاؤز' },
      { en: 'Ready-Made Blouse', ur: 'ریڈی میڈ بلاؤز' },
      { en: 'Sleeveless Blouse', ur: 'بغیر بازو بلاؤز', season: 'Summer' },
      { en: 'Full-Sleeve Blouse', ur: 'فل سلیو بلاؤز' },
      { en: 'Front-Open Blouse', ur: 'فرنٹ اوپن بلاؤز' },
      { en: 'Back-Open Blouse', ur: 'بیک اوپن بلاؤز' },
    ],
    variants: [
      { en: 'Standard Cut', ur: 'معیاری کٹ' },
      { en: 'Princess Cut', ur: 'پرنسس کٹ' },
      { en: 'Boat Neck', ur: 'بوٹ نیک' },
      { en: 'Deep Back / Dori', ur: 'ڈوری ڈیزائن' },
      { en: 'Bridal Work', ur: 'برائیڈل کام' },
      { en: 'Everyday Wear', ur: 'روزمرہ استعمال' },
    ],
  },
  {
    id: 'cat_32',
    name: 'Undergarments',
    urduName: 'انڈرگارمنٹس',
    defaultUnit: 'Piece',
    defaultSeason: 'All Season',
    sizeGroup: 'blouse',
    baseProducts: [
      { en: "Men's Cotton Brief / Underwear", ur: 'مردانہ کاٹن انڈروئیر' },
      { en: "Men's Boxer Shorts", ur: 'مردانہ باکسر شارٹس' },
      { en: "Women's Cotton Bra", ur: 'زنانہ کاٹن برا' },
      { en: "Women's Padded / Fancy Bra", ur: 'پیڈڈ / فینسی برا' },
      { en: "Women's Cotton Panties", ur: 'زنانہ کاٹن پینٹیز' },
      { en: 'Thermal Inner Suit (Top & Bottom)', ur: 'تھرمل انر سیٹ', season: 'Winter' },
      { en: "Kids Cotton Underwear", ur: 'بچوں کا انڈروئیر' },
    ],
    variants: [
      { en: 'Single Piece', ur: 'سنگل پیس' },
      { en: 'Pack of 3', ur: '3 کا پیکٹ' },
      { en: 'Box Pack', ur: 'باکس پیک' },
      { en: 'Seamless Stretch', ur: 'سیم لیس اسٹریچ' },
    ],
  },
  {
    id: 'cat_33',
    name: 'Dupattas',
    urduName: 'دوپٹے',
    defaultUnit: 'Piece',
    defaultSeason: 'All Season',
    sizeGroup: 'fabric',
    baseProducts: [
      { en: 'Pure Crinkle Chiffon Dupatta', ur: 'خالص شفون دوپٹہ' },
      { en: 'Swiss Voile Lawn Light Dupatta', ur: 'ہلکا لان دوپٹہ', season: 'Summer' },
      { en: 'Malmal Summer Dupatta', ur: 'ململ دوپٹہ', season: 'Summer' },
      { en: 'Silk Printed Dupatta', ur: 'پرنٹڈ سلک دوپٹہ' },
      { en: 'Banarsi Fancy Dupatta', ur: 'بنارسی فینسی دوپٹہ' },
      { en: 'Organza Embroidered Dupatta', ur: 'اورگنزا کڑھائی دوپٹہ' },
      { en: 'Phulkari Bridal Dupatta', ur: 'پھلکاری دوپٹہ' },
      { en: 'School Uniform White Dupatta', ur: 'اسکول سفید دوپٹہ' },
    ],
    variants: READY_VARIANTS.slice(0, 6),
  },
  {
    id: 'cat_34',
    name: 'Shawls',
    urduName: 'شالیں / چادریں',
    defaultUnit: 'Piece',
    defaultSeason: 'Winter',
    sizeGroup: 'bedding',
    baseProducts: [
      { en: "Men's Pashmina / Wool Shawl", ur: 'مردانہ اونی شال', season: 'Winter' },
      { en: "Men's Swati / Chitrali Patti Chaddar", ur: 'سواتی / چترالی چادر', season: 'Winter' },
      { en: "Women's Karandi Winter Shawl", ur: 'زنانہ کرنڈی شال', season: 'Winter' },
      { en: "Women's Velvet Embroidered Shawl", ur: 'ویلوٹ کڑھائی شال', season: 'Winter' },
      { en: "Women's Kashmiri Wool Shawl", ur: 'کشمیری اونی شال', season: 'Winter' },
      { en: "Women's Marina Printed Shawl", ur: 'مرینہ پرنٹڈ شال', season: 'Winter' },
    ],
    variants: WINTER_VARIANTS,
  },
  {
    id: 'cat_35',
    name: 'Mufflers',
    urduName: 'مفلر',
    defaultUnit: 'Piece',
    defaultSeason: 'Winter',
    sizeGroup: 'standard',
    baseProducts: [
      { en: 'Winter Wool Muffler', ur: 'سردیوں کا اونی مفلر', season: 'Winter' },
      { en: 'Checkered Cashmere Muffler', ur: 'چیک کشمیری مفلر', season: 'Winter' },
      { en: 'Knitted Neck Scarf / Muffler', ur: 'بُنا ہوا مفلر', season: 'Winter' },
      { en: 'Fleece Neck Warmer', ur: 'فلیس نیک وارمر', season: 'Winter' },
      { en: 'Kids Soft Winter Muffler', ur: 'بچوں کا نرم مفلر', season: 'Winter' },
    ],
    variants: WINTER_VARIANTS,
  },
  {
    id: 'cat_36',
    name: 'Winter Caps',
    urduName: 'سردیوں کی ٹوپیاں',
    defaultUnit: 'Piece',
    defaultSeason: 'Winter',
    sizeGroup: 'standard',
    baseProducts: [
      { en: 'Wool Beanie Winter Cap', ur: 'اونی بینی ٹوپی', season: 'Winter' },
      { en: 'Fleece Lined Skull Cap', ur: 'فلیس ٹوپی', season: 'Winter' },
      { en: 'Pakol / Chitrali Wool Cap', ur: 'پکول / چترالی ٹوپی', season: 'Winter' },
      { en: 'Baby & Kids Pom-Pom Cap', ur: 'بچوں کی گرم ٹوپی', season: 'Winter' },
      { en: 'Balaclava / Monkey Cap', ur: 'منکی کیپ / فل فیس ٹوپی', season: 'Winter' },
    ],
    variants: WINTER_VARIANTS.slice(0, 6),
  },
  {
    id: 'cat_37',
    name: 'Gloves',
    urduName: 'دستانے',
    defaultUnit: 'Pair',
    defaultSeason: 'Winter',
    sizeGroup: 'standard',
    baseProducts: [
      { en: 'Winter Wool Gloves', ur: 'اونی دستانے', season: 'Winter' },
      { en: 'Thermal Touch-Screen Gloves', ur: 'تھرمل ٹچ اسکرین دستانے', season: 'Winter' },
      { en: 'Bike / Leather Winter Gloves', ur: 'موٹر سائیکل لیدر دستانے', season: 'Winter' },
      { en: 'Kids Warm Knitted Gloves', ur: 'بچوں کے گرم دستانے', season: 'Winter' },
      { en: 'Ladies Lace / Modesty Gloves', ur: 'لیڈیز دستانے', season: 'All Season' },
    ],
    variants: WINTER_VARIANTS.slice(0, 5),
  },
  {
    id: 'cat_38',
    name: 'Sweaters',
    urduName: 'سویٹر / جرسی',
    defaultUnit: 'Piece',
    defaultSeason: 'Winter',
    sizeGroup: 'standard',
    baseProducts: [
      { en: "Men's V-Neck Wool Sweater", ur: 'مردانہ وی نیک سویٹر', season: 'Winter' },
      { en: "Men's Sleeveless Sweater Vest", ur: 'مردانہ ہاف جرسی', season: 'Winter' },
      { en: "Men's Zip-Up Cardigan", ur: 'مردانہ زپ کارڈیگن', season: 'Winter' },
      { en: "Women's Knitted Cardigan Sweater", ur: 'زنانہ کارڈیگن سویٹر', season: 'Winter' },
      { en: "Kids School Uniform Sweater", ur: 'اسکول یونیفارم سویٹر', season: 'Winter' },
      { en: 'Kids Pullover Sweater', ur: 'بچوں کا پل اوور سویٹر', season: 'Winter' },
    ],
    variants: WINTER_VARIANTS,
  },
  {
    id: 'cat_39',
    name: 'Jackets',
    urduName: 'جیکٹس اور ہڈیز',
    defaultUnit: 'Piece',
    defaultSeason: 'Winter',
    sizeGroup: 'standard',
    baseProducts: [
      { en: "Men's Puffer Winter Jacket", ur: 'مردانہ پفر جیکٹ', season: 'Winter' },
      { en: "Men's Leather / Faux Leather Jacket", ur: 'لیدر جیکٹ', season: 'Winter' },
      { en: "Men's Fleece Hoodie", ur: 'مردانہ فلیس ہڈی', season: 'Winter' },
      { en: "Women's Long Coat / Jacket", ur: 'زنانہ لانگ کوٹ / جیکٹ', season: 'Winter' },
      { en: "Kids Padded Winter Jacket", ur: 'بچوں کی گرم جیکٹ', season: 'Winter' },
      { en: 'Unisex Denim Jacket', ur: 'ڈینم جیکٹ', season: 'Winter' },
      { en: 'Sleeveless Puffer Waistcoat Jacket', ur: 'ہاف پفر جیکٹ', season: 'Winter' },
    ],
    variants: WINTER_VARIANTS,
  },
  {
    id: 'cat_40',
    name: 'Blankets',
    urduName: 'کمبل',
    defaultUnit: 'Piece',
    defaultSeason: 'Winter',
    sizeGroup: 'bedding',
    baseProducts: [
      { en: 'Single Blanket', ur: 'سنگل کمبل', season: 'Winter' },
      { en: 'Double Blanket', ur: 'ڈبل کمبل', season: 'Winter' },
      { en: 'Mink Blanket', ur: 'منک کمبل', season: 'Winter' },
      { en: 'Wool Blanket', ur: 'اونی کمبل', season: 'Winter' },
      { en: 'Cotton Blanket', ur: 'کاٹن کمبل', season: 'All Season' },
      { en: 'Fiber Blanket', ur: 'فائبر کمبل', season: 'Winter' },
      { en: 'Fleece Blanket', ur: 'فلیس کمبل', season: 'Winter' },
      { en: 'Baby Blanket', ur: 'بیبی کمبل', season: 'All Season' },
      { en: 'Light Blanket', ur: 'ہلکا کمبل', season: 'All Season' },
      { en: 'Heavy Blanket', ur: 'بھاری کمبل', season: 'Winter' },
    ],
    variants: [
      { en: '1-Ply Soft', ur: 'سنگل پلائی' },
      { en: '2-Ply Embossed', ur: 'ڈبل پلائی ابھرا ڈیزائن' },
      { en: 'Floral Printed', ur: 'پھولدار پرنٹ' },
      { en: 'Solid Color', ur: 'سادہ رنگ' },
      { en: 'Bridal Gift Bag', ur: 'برائیڈل بیگ پیک' },
    ],
  },
  {
    id: 'cat_41',
    name: 'Razai',
    urduName: 'رضائی',
    defaultUnit: 'Piece',
    defaultSeason: 'Winter',
    sizeGroup: 'bedding',
    baseProducts: [
      { en: 'Single Razai', ur: 'سنگل رضائی', season: 'Winter' },
      { en: 'Double Razai', ur: 'ڈبل رضائی', season: 'Winter' },
      { en: 'Cotton Razai', ur: 'روئی / کاٹن رضائی', season: 'Winter' },
      { en: 'Fiber Razai', ur: 'فائبر رضائی', season: 'Winter' },
      { en: 'Wool Razai', ur: 'اونی رضائی', season: 'Winter' },
      { en: 'Baby Razai', ur: 'بیبی رضائی', season: 'Winter' },
      { en: 'Light Razai', ur: 'ہلکی رضائی', season: 'Winter' },
      { en: 'Heavy Razai', ur: 'بھاری رضائی', season: 'Winter' },
    ],
    variants: [
      { en: 'Printed Cotton Cover', ur: 'پرنٹڈ کاٹن غلاف' },
      { en: 'Velvet Finish Cover', ur: 'ویلوٹ غلاف' },
      { en: 'Hand-Tacked Traditional', ur: 'روایتی ٹانکے والی' },
      { en: 'Quilted Machine Stitch', ur: 'مشینی سلائی والی' },
      { en: 'Zippered Carry Bag', ur: 'زپ بیگ پیک' },
    ],
  },
  {
    id: 'cat_42',
    name: 'Quilts and Comforters',
    urduName: 'لحاف اور کمفرٹر سیٹ',
    defaultUnit: 'Set',
    defaultSeason: 'Winter',
    sizeGroup: 'bedding',
    baseProducts: [
      { en: 'Bridal Comforter Set (6-Piece)', ur: 'برائیڈل کمفرٹر سیٹ', season: 'Winter' },
      { en: 'Microfiber Double Comforter', ur: 'مائیکرو فائبر کمفرٹر', season: 'Winter' },
      { en: 'Single Reversible Quilt / Dohar', ur: 'سنگل ریورسبل لحاف', season: 'All Season' },
      { en: 'AC Summer Quilt / Dohar', ur: 'اے سی گرمیوں کا لحاف', season: 'Summer' },
      { en: 'Quilt Cover (Razai Ghilaf)', ur: 'رضائی کا غلاف', season: 'Winter' },
    ],
    variants: READY_VARIANTS.slice(0, 5),
  },
  {
    id: 'cat_43',
    name: 'Khes',
    urduName: 'کھیس',
    defaultUnit: 'Piece',
    defaultSeason: 'All Season',
    sizeGroup: 'bedding',
    baseProducts: [
      { en: 'Khes (Traditional Handloom)', ur: 'روایتی کھیس' },
      { en: 'Cotton Khes', ur: 'کاٹن کھیس' },
      { en: 'Printed Khes', ur: 'پرنٹڈ کھیس' },
      { en: 'Double Bed Heavy Khes', ur: 'ڈبل بیڈ بھاری کھیس' },
      { en: 'Single Bed Cotton Khes', ur: 'سنگل بیڈ کاٹن کھیس' },
    ],
    variants: [
      { en: 'Traditional Check', ur: 'روایتی چیک' },
      { en: 'Multani Design', ur: 'ملتانی ڈیزائن' },
      { en: 'Jacquard Border', ur: 'جیکارڈ بارڈر' },
      { en: 'Soft Export Quality', ur: 'ایکسپورٹ کوالٹی' },
    ],
  },
  {
    id: 'cat_44',
    name: 'Bedsheets',
    urduName: 'بیڈ شیٹس / بستر کی چادریں',
    defaultUnit: 'Set',
    defaultSeason: 'All Season',
    sizeGroup: 'bedding',
    baseProducts: [
      { en: 'Double Bed Cotton Bedsheet + 2 Pillow Covers', ur: 'ڈبل بیڈ کاٹن بیڈ شیٹ سیٹ' },
      { en: 'King Size Bridal Bedsheet Set', ur: 'کنگ سائز برائیڈل بیڈ شیٹ' },
      { en: 'Single Bed Cotton Bedsheet + 1 Pillow Cover', ur: 'سنگل بیڈ کاٹن چادر' },
      { en: 'Summer Light Percale Bedsheet', ur: 'گرمیوں کی ہلکی بیڈ شیٹ', season: 'Summer' },
      { en: 'Fitted Elastic Bedsheet', ur: 'فٹڈ لاسٹک بیڈ شیٹ' },
      { en: 'Waterproof Mattress Protector Cover', ur: 'میٹرس پروٹیکٹر کور' },
    ],
    variants: [
      { en: '3D Floral Print', ur: 'تھری ڈی پھولدار' },
      { en: 'Hotel White Stripe', ur: 'ہوٹل وائٹ اسٹرپ' },
      { en: 'Embroidered Fancy', ur: 'کڑھائی فینسی' },
      { en: 'Pastel Solid Cotton', ur: 'سادہ کاٹن' },
    ],
  },
  {
    id: 'cat_45',
    name: 'Pillows and Pillow Covers',
    urduName: 'تکیے اور تکیہ غلاف',
    defaultUnit: 'Pair',
    defaultSeason: 'All Season',
    sizeGroup: 'bedding',
    baseProducts: [
      { en: 'Ball Fiber Sleeping Pillow', ur: 'بال فائبر تکیہ' },
      { en: 'Cotton Pillow Cover Pair', ur: 'کاٹن تکیہ غلاف جوڑا' },
      { en: 'Cushion & Sofa Cushion Covers', ur: 'صوفہ کشن و غلاف' },
      { en: 'Bolster / Masnad & Cover', ur: 'گاؤ تکیہ و غلاف' },
      { en: 'Embroidered Bridal Pillow Cover', ur: 'کڑھائی تکیہ غلاف' },
    ],
    variants: ACCESSORY_VARIANTS.slice(0, 5),
  },
  {
    id: 'cat_46',
    name: 'Towels',
    urduName: 'تولیے',
    defaultUnit: 'Piece',
    defaultSeason: 'All Season',
    sizeGroup: 'bedding',
    baseProducts: [
      { en: 'Large Bath Towel (100% Cotton)', ur: 'بڑا نہانے کا تولیہ' },
      { en: 'Hand & Face Towel', ur: 'ہاتھ منہ کا تولیہ' },
      { en: 'Ihram / Hajj Umrah Towel Set', ur: 'احرام سیٹ' },
      { en: 'Baby Hooded Soft Towel', ur: 'بیبی نرم تولیہ' },
      { en: 'Hotel Terry Towel', ur: 'ہوٹل ٹیری تولیہ' },
    ],
    variants: [
      { en: '400 GSM Light', ur: 'ہلکا 400 جی ایس ایم' },
      { en: '600 GSM Heavy Plush', ur: 'موٹا نرم 600 جی ایس ایم' },
      { en: 'Set of 2', ur: 'دو کا سیٹ' },
      { en: 'Jacquard Border', ur: 'جیکارڈ بارڈر' },
    ],
  },
  {
    id: 'cat_47',
    name: 'Curtains',
    urduName: 'پردے',
    defaultUnit: 'Piece',
    defaultSeason: 'All Season',
    sizeGroup: 'bedding',
    baseProducts: [
      { en: 'Ready-Made Eyelet Door Curtain', ur: 'تیار دروازے کا پردہ' },
      { en: 'Window Blackout Curtain', ur: 'کھڑکی کا بلیک آؤٹ پردہ' },
      { en: 'Net / Sheer Lace Curtain', ur: 'نیٹ / جالی پردہ' },
      { en: 'Velvet Heavy Drawing Room Curtain', ur: 'ویلوٹ ڈرائنگ روم پردہ' },
      { en: 'Unstitched Curtain Fabric (Per Meter)', ur: 'پردے کا کپڑا' },
    ],
    variants: [
      { en: '7 Foot Standard Door', ur: '7 فٹ دروازہ' },
      { en: '8 Foot Long', ur: '8 فٹ لمبا' },
      { en: '5 Foot Window', ur: '5 فٹ کھڑکی' },
      { en: 'Pair (2 Panels)', ur: 'جوڑا (2 پینل)' },
    ],
  },
  {
    id: 'cat_48',
    name: 'Khussa',
    urduName: 'کھسہ',
    defaultUnit: 'Pair',
    defaultSeason: 'All Season',
    sizeGroup: 'shoes',
    baseProducts: [
      { en: "Men's Leather Plain Khussa", ur: 'مردانہ سادہ لیدر کھسہ' },
      { en: "Men's Tilla / Embroidered Khussa", ur: 'مردانہ تلہ کڑھائی کھسہ' },
      { en: "Women's Fancy Bridal Khussa", ur: 'زنانہ فینسی برائیڈل کھسہ' },
      { en: "Women's Casual Multani Khussa", ur: 'ملتانی کھسہ' },
      { en: 'Kids Festive Khussa', ur: 'بچوں کا کھسہ' },
    ],
    variants: [
      { en: 'Handcrafted Pure Leather', ur: 'خالص چمڑے کا ہاتھ کا بنا' },
      { en: 'Padded Soft Sole', ur: 'نرم تلوے والا' },
      { en: 'Zari & Tilla Work', ur: 'زری و تلہ ورک' },
      { en: 'Simple Matte Finish', ur: 'سادہ میٹ فنش' },
    ],
  },
  {
    id: 'cat_49',
    name: 'Shoes and Slippers',
    urduName: 'جوتے اور چپلیں',
    defaultUnit: 'Pair',
    defaultSeason: 'All Season',
    sizeGroup: 'shoes',
    baseProducts: [
      { en: 'Peshawari Chappal', ur: 'پشاوری چپل' },
      { en: "Men's Casual Sandal / Slipper", ur: 'مردانہ سینڈل / چپل' },
      { en: "Women's Fancy Heel / Sandal", ur: 'زنانہ فینسی سینڈل' },
      { en: "Women's Flat Daily Chappal", ur: 'زنانہ فلیٹ چپل' },
      { en: 'Kids School Shoes', ur: 'بچوں کے اسکول شوز' },
      { en: 'Sports Joggers / Sneakers', ur: 'اسپورٹس جاگرز / بوٹ' },
      { en: 'Winter Closed Pump / Loafers', ur: 'سردیوں کے بند جوتے', season: 'Winter' },
    ],
    variants: [
      { en: 'Pair Box Pack', ur: 'باکس پیک جوڑا' },
      { en: 'Soft Medicated Sole', ur: 'نرم میڈیکیٹڈ سول' },
      { en: 'Waterproof EVA', ur: 'واٹر پروف' },
      { en: 'Party & Wedding Wear', ur: 'شادی بیاہ' },
    ],
  },
  {
    id: 'cat_50',
    name: 'Lace and Gota',
    urduName: 'لیس اور گوٹا کناری',
    defaultUnit: 'Meter',
    defaultSeason: 'All Season',
    sizeGroup: 'accessories',
    baseProducts: [
      { en: 'Shuttle / Milki Cotton Lace', ur: 'شٹل / ملکی لیس' },
      { en: 'Golden / Silver Gota Kinari', ur: 'سنہری / چاندی گوٹا کناری' },
      { en: 'Fancy Mirror / Kundan Lace', ur: 'شیشہ / کندن لیس' },
      { en: 'Organza Frill & Tissue Lace', ur: 'اورگنزا / ٹشو لیس' },
      { en: 'Dupatta Pallu & Piping Patti', ur: 'دوپٹہ پلو پٹی' },
    ],
    variants: ACCESSORY_VARIANTS,
  },
  {
    id: 'cat_51',
    name: 'Sewing Threads',
    urduName: 'سلائی کا دھاگہ / نلکی',
    defaultUnit: 'Roll',
    defaultSeason: 'All Season',
    sizeGroup: 'accessories',
    baseProducts: [
      { en: 'Polyester Sewing Thread Reel (Nalki)', ur: 'پالی ایسٹر سلائی نلکی' },
      { en: 'Overlock / Safety Cone Thread', ur: 'اوورلاک کون دھاگہ' },
      { en: 'Embroidery Anchor / Silk Thread', ur: 'کڑھائی / ریشم دھاگہ' },
      { en: 'Zari / Tilla Metallic Thread', ur: 'زری / تلہ دھاگہ' },
      { en: 'Multi-Color Thread Box (12 / 24 Reels)', ur: 'ملٹی کلر نلکی باکس' },
    ],
    variants: ACCESSORY_VARIANTS.slice(0, 6),
  },
  {
    id: 'cat_52',
    name: 'Buttons',
    urduName: 'بٹن',
    defaultUnit: 'Packet',
    defaultSeason: 'All Season',
    sizeGroup: 'accessories',
    baseProducts: [
      { en: "Men's Kurta Metal / Fancy Buttons", ur: 'مردانہ کرتہ فینسی بٹن' },
      { en: 'Shirt & Trouser Plastic Buttons', ur: 'شرٹ پینٹ بٹن' },
      { en: 'Coat & Waistcoat Brass Buttons', ur: 'کوٹ واسکٹ بٹن' },
      { en: 'Pearl / Stone Fancy Women Buttons', ur: 'موتی / نگینہ زنانہ بٹن' },
      { en: 'Tich / Snap Press Buttons', ur: 'ٹچ بٹن' },
    ],
    variants: ACCESSORY_VARIANTS.slice(0, 6),
  },
  {
    id: 'cat_53',
    name: 'Zippers',
    urduName: 'زپ / چَین',
    defaultUnit: 'Piece',
    defaultSeason: 'All Season',
    sizeGroup: 'accessories',
    baseProducts: [
      { en: 'Invisible / Concealed Dress Zipper', ur: 'خفیہ سوٹ زپ' },
      { en: 'Metal Pant / Jeans Zipper', ur: 'پینٹ جینز زپ' },
      { en: 'Open-End Jacket Zipper', ur: 'جیکٹ زپ', season: 'Winter' },
      { en: 'Pillow / Cushion Nylon Zipper Roll', ur: 'تکیہ کشن زپ رول' },
      { en: 'Zipper Sliders / Runners Pack', ur: 'زپ رنر پیک' },
    ],
    variants: [
      { en: '8 Inch', ur: '8 انچ' },
      { en: '12 Inch', ur: '12 انچ' },
      { en: '18 Inch', ur: '18 انچ' },
      { en: '24 Inch', ur: '24 انچ' },
      { en: 'Dozen Packet (12 pcs)', ur: 'درجن پیکٹ' },
    ],
  },
  {
    id: 'cat_54',
    name: 'Elastic',
    urduName: 'لاسٹک / ایلاسٹک',
    defaultUnit: 'Roll',
    defaultSeason: 'All Season',
    sizeGroup: 'accessories',
    baseProducts: [
      { en: 'Trouser / Shalwar Flat Elastic (1 Inch)', ur: 'ٹراؤزر شلوار لاسٹک (1 انچ)' },
      { en: 'Slim Elastic (0.5 Inch / Half Inch)', ur: 'باریک لاسٹک (آدھا انچ)' },
      { en: 'Heavy Waistband Elastic (1.5 Inch)', ur: 'چوڑا لاسٹک (ڈیڑھ انچ)' },
      { en: 'Sleeve & Cuff Round Elastic Cord', ur: 'گول ڈوری لاسٹک' },
      { en: 'Smocking / Bobbin Elastic Thread', ur: 'اسموكنگ لاسٹک دھاگہ' },
    ],
    variants: ACCESSORY_VARIANTS.slice(0, 6),
  },
  {
    id: 'cat_55',
    name: 'Ribbons',
    urduName: 'رِبن / فیتہ',
    defaultUnit: 'Roll',
    defaultSeason: 'All Season',
    sizeGroup: 'accessories',
    baseProducts: [
      { en: 'Satin Ribbon Roll', ur: 'ساٹن ربن رول' },
      { en: 'School Uniform Hair Ribbon', ur: 'اسکول بالوں کا فیتہ' },
      { en: 'Grosgrain / Gift Packing Ribbon', ur: 'گفٹ پیکنگ ربن' },
      { en: 'Velvet Decorative Ribbon', ur: 'ویلوٹ ربن' },
      { en: 'Cotton Twill Tape / Azarband', ur: 'کاٹن ازاربند / فیتہ' },
    ],
    variants: ACCESSORY_VARIANTS.slice(0, 5),
  },
  {
    id: 'cat_56',
    name: 'Sewing Accessories',
    urduName: 'سلائی کے لوازمات',
    defaultUnit: 'Piece',
    defaultSeason: 'All Season',
    sizeGroup: 'accessories',
    baseProducts: [
      { en: 'Bukram / Collar Fuse Roll (Hard & Soft)', ur: 'بکرم / کالر فیوزنگ' },
      { en: 'Tailoring Scissors (Steel)', ur: 'درزی قینچی' },
      { en: 'Measuring Tape (Inch Tape)', ur: 'انچی ٹیپ' },
      { en: 'Sewing Machine & Hand Needles Pack', ur: 'سلائی مشین و ہاتھ سوئی پیک' },
      { en: 'Chalk / Fabric Marker & Ripper', ur: 'درزی چاک اور کٹر' },
      { en: 'Hook, Eye & Pearl Pin Pack', ur: 'ہک، آئی اور موتی پن' },
      { en: 'Dori / Piping Cord & Shoulder Pads', ur: 'ڈوری پائپنگ اور پیڈ' },
    ],
    variants: ACCESSORY_VARIANTS.slice(0, 5),
  },
  {
    id: 'cat_57',
    name: 'Home Textile Products',
    urduName: 'ہوم ٹیکسٹائل مصنوعات',
    defaultUnit: 'Set',
    defaultSeason: 'All Season',
    sizeGroup: 'bedding',
    baseProducts: [
      { en: 'Mattress Cover (Zippered Waterproof)', ur: 'میٹرس کور' },
      { en: 'Sofa Cover Stretchable Set', ur: 'صوفہ کور سیٹ' },
      { en: 'Table Cloth & Dining Runner', ur: 'میز پوش / دسترخوان' },
      { en: 'Prayer Mat (Ja-e-Namaz Velvet/Cotton)', ur: 'جائے نماز' },
      { en: 'Kitchen & Cleaning Napkin Set', ur: 'کچن رومال سیٹ' },
      { en: 'Dastarkhwan (Large Family)', ur: 'بڑا دسترخوان' },
    ],
    variants: [
      { en: 'Standard Size', ur: 'معیاری سائز' },
      { en: 'Large Family Size', ur: 'بڑا سائز' },
      { en: 'Printed Cotton', ur: 'پرنٹڈ کاٹن' },
      { en: 'Velvet Turkish Design', ur: 'ترکش ویلوٹ' },
    ],
  },
  {
    id: 'cat_58_sports',
    name: 'Sports & Gym Wear',
    urduName: 'اسپورٹس اور جم ویئر',
    defaultUnit: 'Piece',
    defaultSeason: 'All Season',
    sizeGroup: 'standard',
    baseProducts: [
      { en: 'Dry-Fit Sports T-Shirt', ur: 'ڈرائی فٹ اسپورٹس ٹی شرٹ', material: 'Dry-Fit Polyester' },
      { en: 'Gym & Running Tracksuit', ur: 'جم و رننگ ٹریک سوٹ', material: 'Polyester Fleece' },
      { en: 'Athletic Compression Trousers', ur: 'اسپورٹس ٹراؤزر', material: 'Stretch Lycra' },
      { en: 'Cricket & Football Jersey Kit', ur: 'کرکٹ و فٹبال کٹ', material: 'Mesh Jersey' },
      { en: 'Sports Hoodie & Zip Sweatshirt', ur: 'اسپورٹس ہوڈی', season: 'Winter', material: 'Fleece' },
    ],
    variants: READY_VARIANTS.slice(0, 7),
  },
  {
    id: 'cat_59_workwear',
    name: 'Raincoats & Protective Workwear',
    urduName: 'رین کوٹ اور ورک ویئر',
    defaultUnit: 'Piece',
    defaultSeason: 'All Season',
    sizeGroup: 'standard',
    baseProducts: [
      { en: 'Waterproof Raincoat Suit', ur: 'واٹر پروف رین کوٹ', material: 'PVC / Waterproof Nylon' },
      { en: 'Bike Rider Raincoat Poncho', ur: 'بائیک رائڈر رین کوٹ', material: 'Waterproof PVC' },
      { en: 'Industrial Coverall / Boilersuit', ur: 'انڈسٹریل ورک اوور آل', material: 'Heavy Cotton Drill' },
      { en: 'High-Visibility Safety Vest', ur: 'سیفٹی جیکٹ / واسکٹ', material: 'Reflective Mesh' },
      { en: 'Chef Apron & Kitchen Uniform', ur: 'شیف ایپرن و یونیفارم', material: 'Cotton Twill' },
    ],
    variants: READY_VARIANTS.slice(0, 5),
  },
  {
    id: 'cat_60_linen',
    name: 'Hospital & Hotel Linen',
    urduName: 'ہسپتال اور ہوٹل لینن',
    defaultUnit: 'Piece',
    defaultSeason: 'All Season',
    sizeGroup: 'bedding',
    baseProducts: [
      { en: 'Hotel White Stripe Bedsheet', ur: 'ہوٹل سفید دھاری دار بیڈ شیٹ', material: '300TC Percale Cotton' },
      { en: 'Hospital Patient Gown & Scrub', ur: 'ہسپتال مریض و ڈاکٹر اسکرپ', material: 'Poly-Cotton' },
      { en: 'Hotel Heavy White Bath Towel', ur: 'ہوٹل سفید تولیہ', material: '100% Terry Cotton' },
      { en: 'Hospital Washable Pillow & Sheet', ur: 'ہسپتال تکیہ و چادر', material: 'Cotton Blend' },
    ],
    variants: [
      { en: 'Single Commercial', ur: 'سنگل کمرشل' },
      { en: 'Double Commercial', ur: 'ڈبل کمرشل' },
      { en: 'Wholesale Pack of 10', ur: 'تھوک پیکٹ 10' },
    ],
  },
  {
    id: 'cat_61_prayer',
    name: 'Travel Blankets & Prayer Items',
    urduName: 'سفری کمبل اور عبادت کا سامان',
    defaultUnit: 'Piece',
    defaultSeason: 'All Season',
    sizeGroup: 'bedding',
    baseProducts: [
      { en: 'Compact Travel Fleece Blanket', ur: 'سفری فلیس کمبل', season: 'Winter', material: 'Microfiber Fleece' },
      { en: 'Velvet Cushioned Ja-e-Namaz', ur: 'مخملی جائے نماز', material: 'Turkish Velvet' },
      { en: 'Cotton Hajj & Umrah Ihram Sheet Set', ur: 'حج و عمرہ احرام سیٹ', material: '100% Pure Cotton' },
      { en: 'Women Prayer Chadar / Namaz Abaya', ur: 'نماز چادر / عبایا', material: 'Cotton / Jersey' },
      { en: 'Portable Pocket Prayer Mat', ur: 'سفری پاکٹ جائے نماز', material: 'Waterproof Nylon' },
    ],
    variants: [
      { en: 'Standard Travel Pack', ur: 'سفری پیک' },
      { en: 'Heavy Plush Grade', ur: 'بھاری کوالٹی' },
      { en: 'Gift Box Pack', ur: 'گفٹ باکس' },
    ],
  },
  {
    id: 'cat_62_bags',
    name: 'Fabric & Shopping Bags',
    urduName: 'کپڑے کے تھیلے اور بیگز',
    defaultUnit: 'Piece',
    defaultSeason: 'All Season',
    sizeGroup: 'accessories',
    baseProducts: [
      { en: 'Printed Boutique Garment Bag', ur: 'بوتیک گارمنٹ بیگ', material: 'Non-Woven / Canvas' },
      { en: 'Heavy Canvas Tote Shopping Bag', ur: 'کینوس شاپنگ بیگ', material: 'Pure Cotton Canvas' },
      { en: 'Bridal Suit Storage Zip Cover', ur: 'برائیڈل سوٹ زپ بیگ', material: 'Non-Woven & PVC' },
      { en: 'Quilt & Blanket Jumbo Storage Bag', ur: 'رضائی و کمبل اسٹوریج بیگ', material: 'Padded Oxford' },
    ],
    variants: ACCESSORY_VARIANTS.slice(0, 5),
  },
  {
    id: 'cat_63_industrial_fabrics',
    name: 'Industrial & Tailoring Fabrics (Thaan)',
    urduName: 'انڈسٹریل اور ٹیلرنگ تھان کپڑا',
    defaultUnit: 'Than (Fabric Roll)',
    defaultSeason: 'All Season',
    sizeGroup: 'fabric',
    baseProducts: [
      { en: 'Astar / Suit Lining Fabric Thaan', ur: 'استر / لائیننگ تھان', unit: 'Than (Fabric Roll)', material: 'Malai / Cotton Astar' },
      { en: 'Pocketing & Collar Canvas Thaan', ur: 'پاکٹنگ و کالر کینوس تھان', unit: 'Than (Fabric Roll)', material: 'Cotton Canvas' },
      { en: 'Uniform Khaki & Navy Drill Thaan', ur: 'یونیفارم ڈرل کپڑا تھان', unit: 'Than (Fabric Roll)', material: 'Heavy Twill' },
      { en: 'Dyeable Raw Grey Greige Fabric Thaan', ur: 'کورا کپڑا تھان', unit: 'Than (Fabric Roll)', material: '100% Cotton Greige' },
      { en: 'Cotton Poplin & Shirting Roll', ur: 'کاٹن پاپلن تھان', unit: 'Than (Fabric Roll)', material: 'Cotton Poplin' },
    ],
    variants: FABRIC_VARIANTS,
  },
  {
    id: 'cat_58',
    name: 'Other Clothing Products',
    urduName: 'دیگر ملبوسات و اشیاء',
    defaultUnit: 'Piece',
    defaultSeason: 'All Season',
    sizeGroup: 'standard',
    baseProducts: [
      { en: 'Prayer Topi / Namaz Cap', ur: 'نماز ٹوپی' },
      { en: 'Men Cotton Handkerchief (Rumal)', ur: 'مردانہ رومال' },
      { en: 'Hijab / Scarf & Inner Cap', ur: 'حجاب / اسکارف اور انر کیپ' },
      { en: 'Ihram Belt & Accessories', ur: 'احرام بیلٹ و سامان' },
      { en: 'Clothing Gift Box / Bridal Packaging', ur: 'بری / گفٹ باکس' },
      { en: 'Belt / Wallet / Tie Set', ur: 'بیلٹ اور ٹائی سیٹ' },
    ],
    variants: [
      { en: 'Standard', ur: 'معیاری' },
      { en: 'Gift Pack', ur: 'گفٹ پیک' },
      { en: 'Premium Quality', ur: 'پریمیم کوالٹی' },
      { en: 'Packet of 6', ur: '6 کا پیکٹ' },
    ],
  },
] as const;

export const DEFAULT_CATEGORY_NAMES: readonly string[] = CLOTHING_CATEGORIES.map((c) => c.name);

export function getCategoryMeta(categoryName: string): CatalogCategoryMeta | undefined {
  const norm = categoryName.trim().toLowerCase();
  return CLOTHING_CATEGORIES.find(
    (c) => c.name.toLowerCase() === norm || c.urduName.toLowerCase() === norm
  );
}

export function getDefaultUnitForCategory(categoryName: string): string {
  return getCategoryMeta(categoryName)?.defaultUnit || 'Piece';
}

export function getDefaultSeasonForCategory(categoryName: string): ProductSeason {
  return getCategoryMeta(categoryName)?.defaultSeason || 'All Season';
}

export function getRecommendedSizesForCategory(categoryName: string, customSizes: string[] = []): string[] {
  const meta = getCategoryMeta(categoryName);
  let base: readonly string[] = ALL_DEFAULT_SIZES;
  if (meta) {
    switch (meta.sizeGroup) {
      case 'blouse':
        base = BLOUSE_SIZES;
        break;
      case 'socks':
        base = SOCKS_SIZES;
        break;
      case 'fabric':
        base = [...FABRIC_SIZES, ...STANDARD_GARMENT_SIZES.slice(-4)];
        break;
      case 'bedding':
        base = BEDDING_SIZES;
        break;
      case 'shoes':
        base = SHOE_SIZES;
        break;
      case 'numeric':
        base = [...NUMERIC_GARMENT_SIZES, ...STANDARD_GARMENT_SIZES];
        break;
      case 'standard':
        base = [...STANDARD_GARMENT_SIZES, ...NUMERIC_GARMENT_SIZES];
        break;
      case 'accessories':
      default:
        base = ['Free Size', 'Standard', ...FABRIC_SIZES.slice(0, 4)];
        break;
    }
  }
  return Array.from(new Set([...base, ...customSizes]));
}

export function isFabricOrMeterUnit(unit?: string): boolean {
  const u = String(unit || '').trim().toLowerCase();
  return u === 'meter' || u === 'yard' || u === 'roll' || u.includes('than') || u.includes('thaan');
}

export interface MainCategoryGroupMeta {
  id: string;
  name: string;
  urduName: string;
  categories: string[];
}

export const MAIN_CATEGORY_GROUPS: readonly MainCategoryGroupMeta[] = [
  {
    id: 'grp_mens',
    name: "Men's Apparel",
    urduName: 'مردانہ ملبوسات',
    categories: [
      "Men's Ready-Made Clothes",
      'Kurtas',
      'Shalwar Kameez',
      'Waistcoats',
      'Pants',
      'Jeans',
      'T-Shirts',
      'Shirts',
      'Banyan / Vests',
      'Boxers & Underwear',
    ],
  },
  {
    id: 'grp_womens',
    name: "Women's Apparel",
    urduName: 'زنانہ ملبوسات',
    categories: [
      "Women's Ready-Made Clothes",
      'Blouses',
      'Kurtis',
      'Fancy Party Wear Suits',
      'Bridal Wear',
      'Dupatta',
      'Chadar / Stole',
      "Women's Undergarments",
    ],
  },
  {
    id: 'grp_kids',
    name: 'Kids & Newborn Wear',
    urduName: 'بچوں اور نوزائیدہ کے کپڑے',
    categories: ["Children's Ready-Made Clothes", 'Newborn Baby Clothes', "Children's Fabrics"],
  },
  {
    id: 'grp_fabrics',
    name: 'Unstitched Fabrics & Thaan',
    urduName: 'ان سلے کپڑے اور تھان',
    categories: [
      "Men's Unstitched Fabrics",
      "Women's Unstitched Suits",
      'Cotton Fabrics',
      'Cotton Latha',
      'Wash & Wear',
      'Boski',
      'Khaddar',
      'Karandi',
      'Marina',
      'Linen',
      'Lawn',
      'Chiffon',
      'Silk',
      'Organza',
      'Net Fabric',
      'Velvet',
      'Twill / Blended Suiting',
      'Summer Collection Fabrics',
      'Winter Collection Fabrics',
      'Industrial & Tailoring Fabrics (Thaan)',
    ],
  },
  {
    id: 'grp_winter',
    name: 'Winter & Seasonal Outerwear',
    urduName: 'سردیوں کے ملبوسات',
    categories: ['Jackets', 'Sweaters', 'Upper & Hoodies', 'Shawls', 'Caps / Mufflers', 'Gloves'],
  },
  {
    id: 'grp_socks',
    name: 'Socks & Hosiery',
    urduName: 'موزے اور ہوزری',
    categories: ['Socks', 'Warm Innerwear'],
  },
  {
    id: 'grp_bedding',
    name: 'Bedding, Towels & Home Textiles',
    urduName: 'بستر، تولیے اور ہوم ٹیکسٹائل',
    categories: [
      'Bed Sheets',
      'Blankets',
      'Comforters',
      'Razai',
      'Pillows and Pillow Covers',
      'Towels',
      'Curtains',
      'Home Textile Products',
      'Hospital & Hotel Linen',
      'Travel Blankets & Prayer Items',
    ],
  },
  {
    id: 'grp_footwear',
    name: 'Footwear & Khussa',
    urduName: 'جوتے اور کھسہ',
    categories: ['Khussa', 'Shoes and Slippers'],
  },
  {
    id: 'grp_tailoring',
    name: 'Tailoring & Sewing Accessories',
    urduName: 'سلائی اور ٹیلرنگ لوازمات',
    categories: ['Lace and Gota', 'Sewing Threads', 'Buttons', 'Zippers', 'Elastic', 'Ribbons', 'Sewing Accessories'],
  },
  {
    id: 'grp_specialty',
    name: 'Sports, Workwear, Bags & Others',
    urduName: 'اسپورٹس، ورک ویئر، بیگز و دیگر',
    categories: ['Sports & Gym Wear', 'Raincoats & Protective Workwear', 'Fabric & Shopping Bags', 'Other Clothing Products'],
  },
] as const;

export function resolveMainGroupForCategory(categoryName: string): string {
  const norm = categoryName.trim().toLowerCase();
  const hit = MAIN_CATEGORY_GROUPS.find((g) => g.categories.some((c) => c.toLowerCase() === norm));
  return hit?.name || 'Clothing & Textiles';
}

// ── Deterministic Preloaded Built-in Catalog (Thousands of Clothing Variations, ZERO auto-assigned brand) ──
let cachedCatalog: CatalogProductTemplate[] | null = null;

export function getBuiltInClothingCatalog(): CatalogProductTemplate[] {
  if (cachedCatalog) return cachedCatalog;

  const list: CatalogProductTemplate[] = [];
  let seq = 1;

  for (const cat of CLOTHING_CATEGORIES) {
    const sizeChoices = getRecommendedSizesForCategory(cat.name).slice(0, 3);
    const mainGroup = cat.mainGroup || resolveMainGroupForCategory(cat.name);

    for (const bp of cat.baseProducts) {
      const season = bp.season || cat.defaultSeason;
      const unit = bp.unit || cat.defaultUnit;
      const subcat = bp.subcategory || mainGroup;
      const subSubcat = bp.sub_subcategory || bp.en;
      const material = bp.material || (cat.sizeGroup === 'fabric' ? cat.name : '');

      // 1. Primary pure base item (exact name so e.g. "Wool Socks", "Blouse", "Double Razai" appears first)
      list.push({
        id: `cat_tpl_${seq++}`,
        name: bp.en,
        urdu_name: bp.ur,
        category: cat.name,
        subcategory: subcat,
        sub_subcategory: subSubcat,
        material,
        default_unit: unit,
        default_season: season,
        default_size: sizeChoices[0] || '',
        default_quality: 'Standard Quality',
        default_design: 'Plain / Solid',
        default_brand: '',
        keywords: `${bp.en} ${bp.ur} ${cat.name} ${cat.urduName} ${subcat} ${subSubcat} ${material} ${season} ${unit}`.toLowerCase(),
        isCustom: false,
      });

      // 2. Style/pack/material variations -> expands catalog cleanly into 3,000+ realistic searchable variations
      for (const variant of cat.variants) {
        const vSeason = variant.season || season;
        const fullName = `${bp.en} (${variant.en})`;
        const fullUr = `${bp.ur} - ${variant.ur}`;
        const vUnit = variant.en.toLowerCase().includes('than')
          ? 'Than (Fabric Roll)'
          : variant.en.toLowerCase().includes('dozen')
          ? 'Dozen'
          : unit;
        list.push({
          id: `cat_tpl_${seq++}`,
          name: fullName,
          urdu_name: fullUr,
          category: cat.name,
          subcategory: subcat,
          sub_subcategory: subSubcat,
          material,
          default_unit: vUnit,
          default_season: vSeason,
          default_size: sizeChoices[0] || '',
          default_quality: 'Standard Quality',
          default_design: variant.en,
          default_brand: '',
          keywords: `${fullName} ${fullUr} ${cat.name} ${cat.urduName} ${subcat} ${subSubcat} ${material} ${vSeason} ${vUnit}`.toLowerCase(),
          isCustom: false,
        });
      }

      // 3. Dedicated Size-Keyed Blouse variations (ensuring sizes 28-52 incl. 45 & 49 are directly searchable)
      if (cat.name === 'Blouses') {
        for (const blSize of ['28', '32', '36', '40', '44', '45', '48', '49', '52']) {
          const fullName = `${bp.en} - Size ${blSize}`;
          const fullUr = `${bp.ur} سائز ${blSize}`;
          list.push({
            id: `cat_tpl_${seq++}`,
            name: fullName,
            urdu_name: fullUr,
            category: cat.name,
            subcategory: subcat,
            sub_subcategory: `Size ${blSize}`,
            material,
            default_unit: 'Piece',
            default_season: season,
            default_size: blSize,
            default_quality: 'Standard Quality',
            default_design: 'Ready-Made',
            default_brand: '',
            keywords: `${fullName} ${fullUr} ${cat.name} ${cat.urduName} ${subcat} ${blSize}`.toLowerCase(),
            isCustom: false,
          });
        }
      }
    }
  }

  cachedCatalog = list;
  return list;
}

export function searchCatalogTemplates(
  templates: CatalogProductTemplate[],
  queryText: string,
  options?: {
    category?: string;
    subcategory?: string;
    sub_subcategory?: string;
    season?: string;
    unit?: string;
    offset?: number;
    limit?: number;
  }
): CatalogProductTemplate[] {
  const q = queryText.trim().toLowerCase();
  const tokens = q ? q.split(/\s+/).filter(Boolean) : [];
  const catFilter = (options?.category || '').trim().toLowerCase();
  const subFilter = (options?.subcategory || '').trim().toLowerCase();
  const subSubFilter = (options?.sub_subcategory || '').trim().toLowerCase();
  const seasonFilter = (options?.season || '').trim().toLowerCase();
  const unitFilter = (options?.unit || '').trim().toLowerCase();
  const offset = Math.max(0, options?.offset ?? 0);
  const maxResults = options?.limit ?? 80;

  const matched: CatalogProductTemplate[] = [];
  for (const item of templates) {
    if (catFilter && item.category.toLowerCase() !== catFilter) continue;
    if (subFilter && (item.subcategory || '').toLowerCase() !== subFilter) continue;
    if (subSubFilter && (item.sub_subcategory || '').toLowerCase() !== subSubFilter) continue;
    if (seasonFilter && item.default_season.toLowerCase() !== seasonFilter) continue;
    if (unitFilter && item.default_unit.toLowerCase() !== unitFilter) continue;
    if (tokens.length > 0) {
      const hay =
        item.keywords ||
        `${item.name} ${item.urdu_name} ${item.category} ${item.subcategory || ''} ${item.sub_subcategory || ''} ${item.material || ''}`.toLowerCase();
      let allMatch = true;
      for (const tok of tokens) {
        if (!hay.includes(tok)) {
          allMatch = false;
          break;
        }
      }
      if (!allMatch) continue;
    }
    matched.push(item);
    if (matched.length >= offset + maxResults) break;
  }
  return matched.slice(offset, offset + maxResults);
}
