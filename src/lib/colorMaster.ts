import type { CatalogColorItem, ColorShadeTone } from '../types';

export interface ColorMasterEntry {
  id: string;
  name: string;
  urduName: string;
  group: string;
  groupCode: string;
  shadeTone: ColorShadeTone;
  hexCode: string;
  keywords: string;
}

export interface ColorMasterGroup {
  code: string;
  title: string;
  urduTitle: string;
  colors: ColorMasterEntry[];
}

export const COLOR_SHADE_TONES: readonly ColorShadeTone[] = [
  'Basic',
  'Light',
  'Dark',
  'Pastel',
  'Metallic',
  'Traditional',
  'Special',
  'Multi-Color',
  'Custom',
] as const;

export const COLOR_PATTERN_OPTIONS: readonly string[] = [
  'Single Color',
  'Two-Color Combination',
  'Three-Color Combination',
  'Multiple Colors',
  'Multi-color',
  'Rainbow',
  'Plain Design',
  'Printed Design',
  'Floral Print',
  'Digital Print',
  'Embroidered Design',
  'Striped Design',
  'Checked Design',
  'Geometric Design',
  'Traditional Design',
  'Fancy Design',
] as const;

function entry(
  groupCode: string,
  group: string,
  name: string,
  urduName: string,
  shadeTone: ColorShadeTone,
  hexCode: string,
  extraKeywords = ''
): ColorMasterEntry {
  const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
  return {
    id: `clr_${groupCode.toLowerCase()}_${slug}`,
    name,
    urduName,
    group,
    groupCode,
    shadeTone,
    hexCode,
    keywords: `${name} ${urduName} ${group} ${shadeTone} ${extraKeywords}`.toLowerCase(),
  };
}

export const COLOR_MASTER_GROUPS: readonly ColorMasterGroup[] = [
  {
    code: 'A',
    title: 'A. Basic Colors',
    urduTitle: 'بنیادی رنگ',
    colors: [
      entry('A', 'A. Basic Colors', 'Black', 'کالا / سیاہ', 'Basic', '#111827'),
      entry('A', 'A. Basic Colors', 'White', 'سفید', 'Basic', '#FFFFFF'),
      entry('A', 'A. Basic Colors', 'Red', 'لال / سرخ', 'Basic', '#DC2626'),
      entry('A', 'A. Basic Colors', 'Green', 'سبز / ہرا', 'Basic', '#16A34A'),
      entry('A', 'A. Basic Colors', 'Blue', 'نیلا', 'Basic', '#2563EB'),
      entry('A', 'A. Basic Colors', 'Yellow', 'پیلا', 'Basic', '#EAB308'),
      entry('A', 'A. Basic Colors', 'Pink', 'گلابی', 'Basic', '#EC4899'),
      entry('A', 'A. Basic Colors', 'Orange', 'نارنجی', 'Basic', '#F97316'),
      entry('A', 'A. Basic Colors', 'Purple', 'جامنی', 'Basic', '#9333EA'),
      entry('A', 'A. Basic Colors', 'Violet', 'بنفشی', 'Basic', '#7C3AED'),
      entry('A', 'A. Basic Colors', 'Brown', 'بھورا', 'Basic', '#78350F'),
      entry('A', 'A. Basic Colors', 'Grey', 'سرمئی / گرے', 'Basic', '#6B7280'),
      entry('A', 'A. Basic Colors', 'Gray', 'سرمئی / گرے', 'Basic', '#71717A'),
      entry('A', 'A. Basic Colors', 'Silver', 'چاندی / سلور', 'Metallic', '#C0C0C0'),
      entry('A', 'A. Basic Colors', 'Golden', 'سنہری / گولڈن', 'Metallic', '#D4AF37'),
      entry('A', 'A. Basic Colors', 'Gold', 'سنہری / گولڈ', 'Metallic', '#EAB308'),
      entry('A', 'A. Basic Colors', 'Maroon', 'عنابی / میرون', 'Dark', '#800000'),
      entry('A', 'A. Basic Colors', 'Navy Blue', 'نیوی بلیو', 'Dark', '#1E3A8A'),
      entry('A', 'A. Basic Colors', 'Sky Blue', 'آسمانی نیلا', 'Light', '#38BDF8'),
      entry('A', 'A. Basic Colors', 'Light Blue', 'ہلکا نیلا', 'Light', '#93C5FD'),
      entry('A', 'A. Basic Colors', 'Dark Blue', 'گہرا نیلا', 'Dark', '#1E40AF'),
    ],
  },
  {
    code: 'B',
    title: 'B. Skin & Natural Shades',
    urduTitle: 'اسکن اور قدرتی شیڈز',
    colors: [
      entry('B', 'B. Skin & Natural Shades', 'Skin', 'اسکن', 'Basic', '#E8C5A5'),
      entry('B', 'B. Skin & Natural Shades', 'Light Skin', 'ہلکا اسکن', 'Light', '#F3D8BE'),
      entry('B', 'B. Skin & Natural Shades', 'Dark Skin', 'گہرا اسکن', 'Dark', '#C6956E'),
      entry('B', 'B. Skin & Natural Shades', 'Nude', 'نیوڈ', 'Light', '#E3BC9A'),
      entry('B', 'B. Skin & Natural Shades', 'Peach', 'آڑو / پیچ', 'Light', '#FDBA74'),
      entry('B', 'B. Skin & Natural Shades', 'Light Peach', 'ہلکا پیچ', 'Light', '#FED7AA'),
      entry('B', 'B. Skin & Natural Shades', 'Dark Peach', 'گہرا پیچ', 'Dark', '#FB923C'),
      entry('B', 'B. Skin & Natural Shades', 'Beige', 'بیج / بادامی', 'Basic', '#D6C5B3'),
      entry('B', 'B. Skin & Natural Shades', 'Cream', 'کریم', 'Light', '#FEF3C7'),
      entry('B', 'B. Skin & Natural Shades', 'Ivory', 'آئیوری', 'Light', '#FFFFF0'),
      entry('B', 'B. Skin & Natural Shades', 'Off White', 'آف وائٹ', 'Light', '#FAF9F6'),
      entry('B', 'B. Skin & Natural Shades', 'Wheat', 'گندمی', 'Basic', '#F5DEB3'),
      entry('B', 'B. Skin & Natural Shades', 'Sand', 'ریتلا', 'Basic', '#C2B280'),
      entry('B', 'B. Skin & Natural Shades', 'Tan', 'ٹین', 'Basic', '#D2B48C'),
      entry('B', 'B. Skin & Natural Shades', 'Camel', 'کیمل', 'Basic', '#C19A6B'),
      entry('B', 'B. Skin & Natural Shades', 'Coffee', 'کافی', 'Dark', '#6F4E37'),
      entry('B', 'B. Skin & Natural Shades', 'Chocolate', 'چاکلیٹ', 'Dark', '#4E342E'),
      entry('B', 'B. Skin & Natural Shades', 'Mocha', 'موکا', 'Dark', '#8B6850'),
      entry('B', 'B. Skin & Natural Shades', 'Caramel', 'کیرامل', 'Basic', '#C68B59'),
      entry('B', 'B. Skin & Natural Shades', 'Taupe', 'ٹوپ', 'Basic', '#8B8589'),
    ],
  },
  {
    code: 'C',
    title: 'C. Pink & Red Shades',
    urduTitle: 'گلابی اور سرخ شیڈز',
    colors: [
      entry('C', 'C. Pink & Red Shades', 'Baby Pink', 'بیبی پنک', 'Light', '#F9A8D4'),
      entry('C', 'C. Pink & Red Shades', 'Light Pink', 'ہلکا گلابی', 'Light', '#FBCFE8'),
      entry('C', 'C. Pink & Red Shades', 'Dark Pink', 'گہرا گلابی', 'Dark', '#DB2777'),
      entry('C', 'C. Pink & Red Shades', 'Hot Pink', 'ہاٹ پنک', 'Special', '#FF1493'),
      entry('C', 'C. Pink & Red Shades', 'Rose Pink', 'گلاب پنک', 'Basic', '#F43F5E'),
      entry('C', 'C. Pink & Red Shades', 'Dusty Pink', 'ڈسٹی پنک', 'Light', '#D49BA7'),
      entry('C', 'C. Pink & Red Shades', 'Peach Pink', 'پیچ پنک', 'Light', '#FCA5A5'),
      entry('C', 'C. Pink & Red Shades', 'Salmon Pink', 'سالمن پنک', 'Light', '#FA8072'),
      entry('C', 'C. Pink & Red Shades', 'Blush Pink', 'بلش پنک', 'Pastel', '#F8BBD0'),
      entry('C', 'C. Pink & Red Shades', 'Fuchsia', 'فوشیا', 'Special', '#D946EF'),
      entry('C', 'C. Pink & Red Shades', 'Magenta', 'میجنٹا', 'Special', '#C026D3'),
      entry('C', 'C. Pink & Red Shades', 'Rani Pink', 'رانی پنک', 'Traditional', '#E11D48'),
      entry('C', 'C. Pink & Red Shades', 'Rose Red', 'گلاب سرخ', 'Basic', '#E11D48'),
      entry('C', 'C. Pink & Red Shades', 'Cherry Red', 'چیری سرخ', 'Dark', '#B91C1C'),
      entry('C', 'C. Pink & Red Shades', 'Blood Red', 'خونی سرخ', 'Dark', '#991B1B'),
      entry('C', 'C. Pink & Red Shades', 'Wine Red', 'وائن ریڈ', 'Dark', '#722F37'),
      entry('C', 'C. Pink & Red Shades', 'Burgundy', 'برگنڈی', 'Dark', '#800020'),
      entry('C', 'C. Pink & Red Shades', 'Ruby Red', 'یاقوتی سرخ', 'Dark', '#9B111E'),
      entry('C', 'C. Pink & Red Shades', 'Tomato Red', 'ٹماٹری سرخ', 'Basic', '#EF4444'),
      entry('C', 'C. Pink & Red Shades', 'Brick Red', 'اینٹ سرخ', 'Dark', '#CB4154'),
      entry('C', 'C. Pink & Red Shades', 'Rust Red', 'زنگ سرخ', 'Dark', '#B7410E'),
      entry('C', 'C. Pink & Red Shades', 'Coral', 'کورل / مونگا', 'Light', '#FF7F50'),
    ],
  },
  {
    code: 'D',
    title: 'D. Blue Shades',
    urduTitle: 'نیلے شیڈز',
    colors: [
      entry('D', 'D. Blue Shades', 'Royal Blue', 'رائل بلیو', 'Basic', '#1D4ED8'),
      entry('D', 'D. Blue Shades', 'Sky Blue', 'آسمانی نیلا', 'Light', '#38BDF8'),
      entry('D', 'D. Blue Shades', 'Baby Blue', 'بیبی بلیو', 'Light', '#BAE6FD'),
      entry('D', 'D. Blue Shades', 'Ice Blue', 'آئس بلیو', 'Light', '#E0F2FE'),
      entry('D', 'D. Blue Shades', 'Navy Blue', 'نیوی بلیو', 'Dark', '#172554'),
      entry('D', 'D. Blue Shades', 'Dark Navy', 'گہرا نیوی', 'Dark', '#0F172A'),
      entry('D', 'D. Blue Shades', 'Denim Blue', 'ڈینم بلیو', 'Basic', '#3B5998'),
      entry('D', 'D. Blue Shades', 'Jeans Blue', 'جینز بلیو', 'Basic', '#4A6FA5'),
      entry('D', 'D. Blue Shades', 'Turquoise Blue', 'فیروزی نیلا', 'Special', '#06B6D4'),
      entry('D', 'D. Blue Shades', 'Aqua Blue', 'ایکوا بلیو', 'Light', '#22D3EE'),
      entry('D', 'D. Blue Shades', 'Teal Blue', 'ٹیل بلیو', 'Dark', '#0F766E'),
      entry('D', 'D. Blue Shades', 'Steel Blue', 'اسٹیل بلیو', 'Basic', '#4682B4'),
      entry('D', 'D. Blue Shades', 'Peacock Blue', 'مور نیلا', 'Special', '#005F73'),
      entry('D', 'D. Blue Shades', 'Cobalt Blue', 'کوبالٹ بلیو', 'Dark', '#0047AB'),
      entry('D', 'D. Blue Shades', 'Sapphire Blue', 'نیلم نیلا', 'Dark', '#0F52BA'),
      entry('D', 'D. Blue Shades', 'Powder Blue', 'پاؤڈر بلیو', 'Pastel', '#B0E0E6'),
      entry('D', 'D. Blue Shades', 'Petrol Blue', 'پیٹرول بلیو', 'Dark', '#1B4965'),
    ],
  },
  {
    code: 'E',
    title: 'E. Green Shades',
    urduTitle: 'سبز شیڈز',
    colors: [
      entry('E', 'E. Green Shades', 'Light Green', 'ہلکا سبز', 'Light', '#86EFAC'),
      entry('E', 'E. Green Shades', 'Dark Green', 'گہرا سبز', 'Dark', '#14532D'),
      entry('E', 'E. Green Shades', 'Bottle Green', 'بوتل سبز', 'Dark', '#064E3B'),
      entry('E', 'E. Green Shades', 'Pista Green', 'پستہ سبز', 'Light', '#A3E635'),
      entry('E', 'E. Green Shades', 'Mint Green', 'پودینہ سبز', 'Light', '#6EE7B7'),
      entry('E', 'E. Green Shades', 'Sea Green', 'سمندری سبز', 'Light', '#2E8B57'),
      entry('E', 'E. Green Shades', 'Mehndi Green', 'مہندی سبز', 'Traditional', '#556B2F'),
      entry('E', 'E. Green Shades', 'Olive Green', 'زیتونی سبز', 'Dark', '#6B8E23'),
      entry('E', 'E. Green Shades', 'Parrot Green', 'طوطئی سبز', 'Special', '#65A30D'),
      entry('E', 'E. Green Shades', 'Emerald Green', 'زمرد سبز', 'Basic', '#10B981'),
      entry('E', 'E. Green Shades', 'Forest Green', 'جنگلی سبز', 'Dark', '#228B22'),
      entry('E', 'E. Green Shades', 'Army Green', 'آرمی گرین', 'Dark', '#4B5320'),
      entry('E', 'E. Green Shades', 'Sage Green', 'سیج گرین', 'Pastel', '#9CAF88'),
      entry('E', 'E. Green Shades', 'Moss Green', 'موس گرین', 'Dark', '#8A9A5B'),
      entry('E', 'E. Green Shades', 'Lime Green', 'لائم گرین', 'Light', '#84CC16'),
      entry('E', 'E. Green Shades', 'Neon Green', 'نیون گرین', 'Special', '#39FF14'),
      entry('E', 'E. Green Shades', 'Peacock Green', 'مور سبز', 'Special', '#00A86B'),
    ],
  },
  {
    code: 'F',
    title: 'F. Yellow & Orange Shades',
    urduTitle: 'پیلا اور نارنجی شیڈز',
    colors: [
      entry('F', 'F. Yellow & Orange Shades', 'Mustard', 'سرسوں / مسٹرڈ', 'Traditional', '#CA8A04'),
      entry('F', 'F. Yellow & Orange Shades', 'Light Yellow', 'ہلکا پیلا', 'Light', '#FEF08A'),
      entry('F', 'F. Yellow & Orange Shades', 'Dark Yellow', 'گہرا پیلا', 'Dark', '#CA8A04'),
      entry('F', 'F. Yellow & Orange Shades', 'Lemon Yellow', 'لیموں پیلا', 'Light', '#FDE047'),
      entry('F', 'F. Yellow & Orange Shades', 'Golden Yellow', 'سنہری پیلا', 'Special', '#F59E0B'),
      entry('F', 'F. Yellow & Orange Shades', 'Sunflower Yellow', 'سورج مکھی پیلا', 'Basic', '#FACC15'),
      entry('F', 'F. Yellow & Orange Shades', 'Saffron', 'زعفرانی', 'Traditional', '#F4C430'),
      entry('F', 'F. Yellow & Orange Shades', 'Haldi', 'ہلدی', 'Traditional', '#EAB308'),
      entry('F', 'F. Yellow & Orange Shades', 'Marigold', 'گیندا', 'Traditional', '#EA9E11'),
      entry('F', 'F. Yellow & Orange Shades', 'Orange', 'نارنجی', 'Basic', '#F97316'),
      entry('F', 'F. Yellow & Orange Shades', 'Light Orange', 'ہلکا نارنجی', 'Light', '#FDBA74'),
      entry('F', 'F. Yellow & Orange Shades', 'Dark Orange', 'گہرا نارنجی', 'Dark', '#EA580C'),
      entry('F', 'F. Yellow & Orange Shades', 'Burnt Orange', 'برنٹ اورنج', 'Dark', '#CC5500'),
      entry('F', 'F. Yellow & Orange Shades', 'Peach Orange', 'پیچ اورنج', 'Light', '#FF9966'),
      entry('F', 'F. Yellow & Orange Shades', 'Rust', 'زنگ / رسٹ', 'Dark', '#B7410E'),
      entry('F', 'F. Yellow & Orange Shades', 'Copper', 'تانبہ / کاپر', 'Metallic', '#B87333'),
    ],
  },
  {
    code: 'G',
    title: 'G. Purple & Violet Shades',
    urduTitle: 'جامنی اور بنفشی شیڈز',
    colors: [
      entry('G', 'G. Purple & Violet Shades', 'Light Purple', 'ہلکا جامنی', 'Light', '#D8B4FE'),
      entry('G', 'G. Purple & Violet Shades', 'Dark Purple', 'گہرا جامنی', 'Dark', '#581C87'),
      entry('G', 'G. Purple & Violet Shades', 'Lavender', 'لیونڈر', 'Light', '#E9D5FF'),
      entry('G', 'G. Purple & Violet Shades', 'Lilac', 'لائلک', 'Pastel', '#C8A2C8'),
      entry('G', 'G. Purple & Violet Shades', 'Mauve', 'موؤ', 'Light', '#E0B0FF'),
      entry('G', 'G. Purple & Violet Shades', 'Plum', 'آلوچہ / پلم', 'Dark', '#6B21A8'),
      entry('G', 'G. Purple & Violet Shades', 'Grape', 'انگوری جامنی', 'Dark', '#6F2DA8'),
      entry('G', 'G. Purple & Violet Shades', 'Orchid', 'آرکڈ', 'Special', '#DA70D6'),
      entry('G', 'G. Purple & Violet Shades', 'Amethyst', 'ایمیتھسٹ', 'Special', '#9966CC'),
      entry('G', 'G. Purple & Violet Shades', 'Eggplant', 'بینگنی', 'Dark', '#4C1D95'),
      entry('G', 'G. Purple & Violet Shades', 'Deep Violet', 'گہرا بنفشی', 'Dark', '#4C0080'),
    ],
  },
  {
    code: 'H',
    title: 'H. Brown & Earthy Shades',
    urduTitle: 'بھورا اور خاکی شیڈز',
    colors: [
      entry('H', 'H. Brown & Earthy Shades', 'Light Brown', 'ہلکا بھورا', 'Light', '#A67B5B'),
      entry('H', 'H. Brown & Earthy Shades', 'Dark Brown', 'گہرا بھورا', 'Dark', '#4A2C2A'),
      entry('H', 'H. Brown & Earthy Shades', 'Chocolate Brown', 'چاکلیٹ بھورا', 'Dark', '#3E2723'),
      entry('H', 'H. Brown & Earthy Shades', 'Coffee Brown', 'کافی بھورا', 'Dark', '#5C4033'),
      entry('H', 'H. Brown & Earthy Shades', 'Walnut', 'اخروٹ', 'Dark', '#5D432C'),
      entry('H', 'H. Brown & Earthy Shades', 'Chestnut', 'شاہ بلوط', 'Dark', '#954535'),
      entry('H', 'H. Brown & Earthy Shades', 'Caramel Brown', 'کیرامل بھورا', 'Basic', '#AF6E4D'),
      entry('H', 'H. Brown & Earthy Shades', 'Camel Brown', 'کیمل بھورا', 'Basic', '#C19A6B'),
      entry('H', 'H. Brown & Earthy Shades', 'Tobacco Brown', 'تمباکو بھورا', 'Dark', '#71583E'),
      entry('H', 'H. Brown & Earthy Shades', 'Rust Brown', 'رسٹ بھورا', 'Dark', '#8B3A2B'),
      entry('H', 'H. Brown & Earthy Shades', 'Copper Brown', 'کاپر بھورا', 'Metallic', '#9A5B40'),
      entry('H', 'H. Brown & Earthy Shades', 'Sand Brown', 'ریتلا بھورا', 'Light', '#C2A886'),
      entry('H', 'H. Brown & Earthy Shades', 'Khaki', 'خاکی', 'Basic', '#C3B091'),
      entry('H', 'H. Brown & Earthy Shades', 'Earth Brown', 'مٹیالا بھورا', 'Dark', '#6B4423'),
    ],
  },
  {
    code: 'I',
    title: 'I. Grey, White & Black Shades',
    urduTitle: 'گرے، سفید اور سیاہ شیڈز',
    colors: [
      entry('I', 'I. Grey, White & Black Shades', 'Light Grey', 'ہلکا گرے', 'Light', '#D1D5DB'),
      entry('I', 'I. Grey, White & Black Shades', 'Dark Grey', 'گہرا گرے', 'Dark', '#374151'),
      entry('I', 'I. Grey, White & Black Shades', 'Charcoal', 'چارکول', 'Dark', '#1F2937'),
      entry('I', 'I. Grey, White & Black Shades', 'Ash Grey', 'راکھ گرے', 'Light', '#B2BEB5'),
      entry('I', 'I. Grey, White & Black Shades', 'Smoke Grey', 'دھواں گرے', 'Basic', '#738276'),
      entry('I', 'I. Grey, White & Black Shades', 'Steel Grey', 'اسٹیل گرے', 'Basic', '#4B5563'),
      entry('I', 'I. Grey, White & Black Shades', 'Silver Grey', 'سلور گرے', 'Light', '#C0C5CE'),
      entry('I', 'I. Grey, White & Black Shades', 'Slate Grey', 'سلیٹ گرے', 'Dark', '#475569'),
      entry('I', 'I. Grey, White & Black Shades', 'Graphite', 'گریفائٹ', 'Dark', '#383E42'),
      entry('I', 'I. Grey, White & Black Shades', 'Pearl Grey', 'موتی گرے', 'Light', '#E5E7EB'),
      entry('I', 'I. Grey, White & Black Shades', 'Dove Grey', 'فاختہ گرے', 'Light', '#A9A9A9'),
      entry('I', 'I. Grey, White & Black Shades', 'Off White', 'آف وائٹ', 'Light', '#FAF9F6'),
      entry('I', 'I. Grey, White & Black Shades', 'Pure White', 'خالص سفید', 'Basic', '#FFFFFF'),
      entry('I', 'I. Grey, White & Black Shades', 'Ivory White', 'آئیوری سفید', 'Light', '#FFFFF0'),
      entry('I', 'I. Grey, White & Black Shades', 'Snow White', 'برفانی سفید', 'Light', '#FFFAFA'),
      entry('I', 'I. Grey, White & Black Shades', 'Jet Black', 'جیٹ بلیک', 'Dark', '#050505'),
      entry('I', 'I. Grey, White & Black Shades', 'Matte Black', 'میٹ بلیک', 'Dark', '#171717'),
      entry('I', 'I. Grey, White & Black Shades', 'Charcoal Black', 'چارکول بلیک', 'Dark', '#111827'),
    ],
  },
  {
    code: 'J',
    title: 'J. Gold, Silver & Metallic',
    urduTitle: 'گولڈ، سلور اور میٹالک رنگ',
    colors: [
      entry('J', 'J. Gold, Silver & Metallic', 'Golden', 'سنہری / گولڈن', 'Metallic', '#D4AF37'),
      entry('J', 'J. Gold, Silver & Metallic', 'Light Golden', 'ہلکا گولڈن', 'Metallic', '#F3E5AB'),
      entry('J', 'J. Gold, Silver & Metallic', 'Dark Golden', 'گہرا گولڈن', 'Metallic', '#996515'),
      entry('J', 'J. Gold, Silver & Metallic', 'Antique Gold', 'اینٹیک گولڈ', 'Metallic', '#C5A059'),
      entry('J', 'J. Gold, Silver & Metallic', 'Rose Gold', 'روز گولڈ', 'Metallic', '#B76E79'),
      entry('J', 'J. Gold, Silver & Metallic', 'Champagne Gold', 'شیمپین گولڈ', 'Metallic', '#F7E7CE'),
      entry('J', 'J. Gold, Silver & Metallic', 'Metallic Gold', 'میٹالک گولڈ', 'Metallic', '#D4AF37'),
      entry('J', 'J. Gold, Silver & Metallic', 'Silver', 'سلور / چاندی', 'Metallic', '#C0C0C0'),
      entry('J', 'J. Gold, Silver & Metallic', 'Light Silver', 'ہلکا سلور', 'Metallic', '#E5E7EB'),
      entry('J', 'J. Gold, Silver & Metallic', 'Dark Silver', 'گہرا سلور', 'Metallic', '#71706E'),
      entry('J', 'J. Gold, Silver & Metallic', 'Antique Silver', 'اینٹیک سلور', 'Metallic', '#848482'),
      entry('J', 'J. Gold, Silver & Metallic', 'Copper', 'تانبہ / کاپر', 'Metallic', '#B87333'),
      entry('J', 'J. Gold, Silver & Metallic', 'Bronze', 'کانسی / برونز', 'Metallic', '#CD7F32'),
      entry('J', 'J. Gold, Silver & Metallic', 'Metallic Grey', 'میٹالک گرے', 'Metallic', '#6D7278'),
    ],
  },
  {
    code: 'K',
    title: 'K. Pastel Colors',
    urduTitle: 'پیسٹل ہلکے رنگ',
    colors: [
      entry('K', 'K. Pastel Colors', 'Pastel Pink', 'پیسٹل پنک', 'Pastel', '#FFD1DC'),
      entry('K', 'K. Pastel Colors', 'Pastel Blue', 'پیسٹل بلیو', 'Pastel', '#AEC6CF'),
      entry('K', 'K. Pastel Colors', 'Pastel Green', 'پیسٹل گرین', 'Pastel', '#77DD77'),
      entry('K', 'K. Pastel Colors', 'Pastel Yellow', 'پیسٹل پیلا', 'Pastel', '#FDFD96'),
      entry('K', 'K. Pastel Colors', 'Pastel Purple', 'پیسٹل جامنی', 'Pastel', '#C3B1E1'),
      entry('K', 'K. Pastel Colors', 'Pastel Peach', 'پیسٹل پیچ', 'Pastel', '#FFE5B4'),
      entry('K', 'K. Pastel Colors', 'Pastel Lavender', 'پیسٹل لیونڈر', 'Pastel', '#E6E6FA'),
      entry('K', 'K. Pastel Colors', 'Pastel Mint', 'پیسٹل منٹ', 'Pastel', '#AAF0D1'),
      entry('K', 'K. Pastel Colors', 'Pastel Cream', 'پیسٹل کریم', 'Pastel', '#FFFDD0'),
      entry('K', 'K. Pastel Colors', 'Pastel Coral', 'پیسٹل کورل', 'Pastel', '#F88379'),
    ],
  },
  {
    code: 'L',
    title: 'L. Special Fancy & Traditional Colors',
    urduTitle: 'روایتی، فینسی اور پاکستانی رنگ',
    colors: [
      entry('L', 'L. Special Fancy & Traditional Colors', 'Mehndi', 'مہندی', 'Traditional', '#6B8E23'),
      entry('L', 'L. Special Fancy & Traditional Colors', 'Rani', 'رانی', 'Traditional', '#E11D48'),
      entry('L', 'L. Special Fancy & Traditional Colors', 'Ferozi', 'فیروزی', 'Traditional', '#06B6D4'),
      entry('L', 'L. Special Fancy & Traditional Colors', 'Firozi', 'فیروزی', 'Traditional', '#00B4D8'),
      entry('L', 'L. Special Fancy & Traditional Colors', 'Aasmani', 'آسمانی', 'Traditional', '#7DD3FC'),
      entry('L', 'L. Special Fancy & Traditional Colors', 'Jamuni', 'جامنی', 'Traditional', '#6D28D9'),
      entry('L', 'L. Special Fancy & Traditional Colors', 'Badami', 'بادامی', 'Traditional', '#D6B89C'),
      entry('L', 'L. Special Fancy & Traditional Colors', 'Zard', 'زرد', 'Traditional', '#FACC15'),
      entry('L', 'L. Special Fancy & Traditional Colors', 'Surmai', 'سرمئی', 'Traditional', '#475569'),
      entry('L', 'L. Special Fancy & Traditional Colors', 'Kacha Pista', 'کچا پستہ', 'Traditional', '#BEF264'),
      entry('L', 'L. Special Fancy & Traditional Colors', 'Pakka Pista', 'پکا پستہ', 'Traditional', '#84CC16'),
      entry('L', 'L. Special Fancy & Traditional Colors', 'Onion Pink', 'پیازی پنک', 'Traditional', '#D8839B'),
      entry('L', 'L. Special Fancy & Traditional Colors', 'Tea Pink', 'ٹی پنک', 'Traditional', '#E5989B'),
      entry('L', 'L. Special Fancy & Traditional Colors', 'Rose Gold', 'روز گولڈ', 'Metallic', '#B76E79'),
      entry('L', 'L. Special Fancy & Traditional Colors', 'Wine', 'وائن', 'Dark', '#722F37'),
      entry('L', 'L. Special Fancy & Traditional Colors', 'Maroon', 'میرون', 'Dark', '#800000'),
      entry('L', 'L. Special Fancy & Traditional Colors', 'Kashmiri Red', 'کشمیری سرخ', 'Traditional', '#B22222'),
      entry('L', 'L. Special Fancy & Traditional Colors', 'Peacock', 'مور پنکھی', 'Special', '#006D77'),
      entry('L', 'L. Special Fancy & Traditional Colors', 'Multi-color', 'ملٹی کلر / رنگ برنگا', 'Multi-Color', 'rainbow'),
      entry('L', 'L. Special Fancy & Traditional Colors', 'Rainbow', 'قوس قزح / رینبو', 'Multi-Color', 'rainbow'),
    ],
  },
] as const;

export const ALL_COLOR_ENTRIES: readonly ColorMasterEntry[] = (() => {
  const seen = new Set<string>();
  const out: ColorMasterEntry[] = [];
  for (const grp of COLOR_MASTER_GROUPS) {
    for (const item of grp.colors) {
      const k = item.name.toLowerCase();
      if (!seen.has(k)) {
        seen.add(k);
        out.push(item);
      }
    }
  }
  return out;
})();

export const DEFAULT_COLORS: readonly string[] = ALL_COLOR_ENTRIES.map((c) => c.name);

const COLOR_META_MAP = new Map<string, ColorMasterEntry>(
  ALL_COLOR_ENTRIES.map((c) => [c.name.toLowerCase(), c])
);

export function findBuiltInColorMeta(colorName?: string): ColorMasterEntry | undefined {
  const norm = String(colorName || '').trim().toLowerCase();
  if (!norm) return undefined;
  return COLOR_META_MAP.get(norm);
}

const CATEGORY_PRIORITY_COLORS: Array<{ match: RegExp; colors: string[] }> = [
  {
    match: /blouse/i,
    colors: [
      'Skin', 'Nude', 'Beige', 'Black', 'White', 'Red', 'Maroon', 'Golden', 'Silver',
      'Pink', 'Rani Pink', 'Navy Blue', 'Royal Blue', 'Green', 'Mehndi', 'Cream',
      'Grey', 'Peach', 'Wine', 'Champagne Gold', 'Rose Gold', 'Multi-color',
    ],
  },
  {
    match: /sock/i,
    colors: [
      'Black', 'White', 'Grey', 'Navy Blue', 'Skin', 'Brown', 'Red', 'Blue', 'Green',
      'Pink', 'Cream', 'Charcoal', 'Ash Grey', 'Beige', 'Multi-color',
    ],
  },
  {
    match: /banyan|vest|underwear|boxer|undergarment/i,
    colors: [
      'White', 'Pure White', 'Black', 'Skin', 'Grey', 'Light Grey', 'Charcoal',
      'Beige', 'Navy Blue', 'Off White', 'Cream',
    ],
  },
  {
    match: /shoe|khussa|slipper|footwear|sandal/i,
    colors: [
      'Black', 'Brown', 'Dark Brown', 'Tan', 'Camel', 'Beige', 'Golden', 'Silver',
      'Maroon', 'Red', 'White', 'Cream', 'Copper', 'Rose Gold', 'Multi-color',
    ],
  },
  {
    match: /shawl|chadar|chaddar|stole|dupatta/i,
    colors: [
      'Black', 'Maroon', 'Cream', 'Beige', 'Camel', 'Brown', 'Kashmiri Red', 'Mehndi',
      'Navy Blue', 'Bottle Green', 'Mustard', 'Rani Pink', 'Tea Pink', 'Off White',
      'Golden', 'Silver', 'Multi-color',
    ],
  },
  {
    match: /bedsheet|pillow|blanket|razai|khes|towel|linen|quilt/i,
    colors: [
      'White', 'Off White', 'Cream', 'Beige', 'Sky Blue', 'Baby Pink', 'Pastel Mint',
      'Navy Blue', 'Maroon', 'Wine', 'Chocolate Brown', 'Grey', 'Light Grey',
      'Teal Blue', 'Peach', 'Lavender', 'Multi-color',
    ],
  },
  {
    match: /lace|gota|patti|button|thread|tailoring|accessories/i,
    colors: [
      'Golden', 'Silver', 'Antique Gold', 'Rose Gold', 'Copper', 'Black', 'White',
      'Off White', 'Skin', 'Maroon', 'Red', 'Mehndi', 'Rani', 'Ferozi', 'Navy Blue',
      'Multi-color',
    ],
  },
];

export function getRecommendedColorsForCategory(
  categoryName: string,
  customColors: CatalogColorItem[] | string[] = [],
  disabledColorNames: Set<string> = new Set()
): Array<{ name: string; urduName: string; group: string; shadeTone: ColorShadeTone; hexCode: string; isPriority: boolean; isCustom: boolean }> {
  const catLower = String(categoryName || '').trim().toLowerCase();
  const priorityRule = CATEGORY_PRIORITY_COLORS.find((r) => r.match.test(catLower));
  const prioritySet = new Set((priorityRule?.colors || []).map((c) => c.toLowerCase()));

  const results: Array<{
    name: string;
    urduName: string;
    group: string;
    shadeTone: ColorShadeTone;
    hexCode: string;
    isPriority: boolean;
    isCustom: boolean;
  }> = [];
  const seen = new Set<string>();

  // 1. Active Custom Colors first so shopkeeper's custom shades are always immediately visible
  for (const c of customColors) {
    if (typeof c === 'string') {
      const clean = c.trim();
      const k = clean.toLowerCase();
      if (!clean || seen.has(k) || disabledColorNames.has(k)) continue;
      seen.add(k);
      const built = COLOR_META_MAP.get(k);
      results.push({
        name: clean,
        urduName: built?.urduName || '',
        group: built?.group || 'Custom Shop Shades',
        shadeTone: built?.shadeTone || 'Custom',
        hexCode: built?.hexCode || '#D4AF37',
        isPriority: true,
        isCustom: !built,
      });
    } else {
      if (c.disabled) continue;
      const clean = c.name.trim();
      const k = clean.toLowerCase();
      if (!clean || seen.has(k)) continue;
      seen.add(k);
      results.push({
        name: clean,
        urduName: c.urduName || '',
        group: c.group || 'Custom Shop Shades',
        shadeTone: c.shadeTone || 'Custom',
        hexCode: c.hexCode || '#D4AF37',
        isPriority: true,
        isCustom: c.isCustom !== false,
      });
    }
  }

  // 2. Category-recommended priority colors from Master List
  if (priorityRule) {
    for (const cName of priorityRule.colors) {
      const k = cName.toLowerCase();
      if (seen.has(k) || disabledColorNames.has(k)) continue;
      const meta = COLOR_META_MAP.get(k);
      if (meta) {
        seen.add(k);
        results.push({
          name: meta.name,
          urduName: meta.urduName,
          group: meta.group,
          shadeTone: meta.shadeTone,
          hexCode: meta.hexCode,
          isPriority: true,
          isCustom: false,
        });
      }
    }
  }

  // 3. Remaining colors from ALL 12 groups (every product has full access to all 190+ shades)
  for (const meta of ALL_COLOR_ENTRIES) {
    const k = meta.name.toLowerCase();
    if (seen.has(k) || disabledColorNames.has(k)) continue;
    seen.add(k);
    results.push({
      name: meta.name,
      urduName: meta.urduName,
      group: meta.group,
      shadeTone: meta.shadeTone,
      hexCode: meta.hexCode,
      isPriority: prioritySet.has(k),
      isCustom: false,
    });
  }

  return results;
}

export function formatProductColorSummary(
  primaryColor?: string,
  secondaryColors?: string[],
  shade?: string,
  pattern?: string
): string {
  const primary = String(primaryColor || '').trim();
  const extras = Array.isArray(secondaryColors)
    ? secondaryColors.map((s) => String(s || '').trim()).filter((s) => s && s.toLowerCase() !== primary.toLowerCase())
    : [];
  const allColors = primary ? [primary, ...extras] : extras;
  const colorBase = allColors.join(' + ');
  const shadePart = shade && shade !== 'Basic' && !colorBase.toLowerCase().includes(shade.toLowerCase()) ? ` [${shade}]` : '';
  const patternPart = pattern && pattern !== 'Single Color' ? ` (${pattern})` : '';
  return `${colorBase}${shadePart}${patternPart}`.trim();
}
