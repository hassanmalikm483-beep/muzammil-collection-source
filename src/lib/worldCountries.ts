export interface WorldCountry {
  iso2: string;
  name: string;
  callingCode: string;
  dialDigits: string;
  flag: string;
  suggestedLanguages: string[];
  nationalMinLen: number;
  nationalMaxLen: number;
  policyAllowed: boolean;
  policyNote?: string;
  isTerritory?: boolean;
}

type RawCountryTuple = [
  iso2: string,
  name: string,
  callingCode: string,
  flag: string,
  suggestedLanguages: string[],
  nationalMinLen?: number,
  nationalMaxLen?: number,
  policyAllowed?: boolean,
  policyNote?: string,
  isTerritory?: boolean
];

const RAW_COUNTRIES: RawCountryTuple[] = [
  // Priority & Most Frequently Used Regions + Complete 195 Recognized Countries + Supported Territories
  ['PK', 'Pakistan', '+92', '🇵🇰', ['ur', 'en', 'pa', 'ps'], 10, 10],
  ['SA', 'Saudi Arabia', '+966', '🇸🇦', ['ar-SA', 'ar', 'en', 'ur'], 9, 9],
  ['AE', 'United Arab Emirates', '+971', '🇦🇪', ['ar', 'en', 'ur', 'hi'], 9, 9],
  ['QA', 'Qatar', '+974', '🇶🇦', ['ar', 'en', 'ur'], 8, 8],
  ['KW', 'Kuwait', '+965', '🇰🇼', ['ar', 'en', 'ur'], 8, 8],
  ['OM', 'Oman', '+968', '🇴🇲', ['ar', 'en', 'ur'], 8, 8],
  ['BH', 'Bahrain', '+973', '🇧🇭', ['ar', 'en', 'ur'], 8, 8],
  ['GB', 'United Kingdom', '+44', '🇬🇧', ['en', 'ur', 'pa', 'bn'], 9, 10],
  ['US', 'United States', '+1', '🇺🇸', ['en', 'es'], 10, 10],
  ['CA', 'Canada', '+1', '🇨🇦', ['en', 'fr', 'pa'], 10, 10],
  ['IN', 'India', '+91', '🇮🇳', ['hi', 'en', 'ur', 'pa', 'bn', 'ta', 'te'], 10, 10],
  ['AF', 'Afghanistan', '+93', '🇦🇫', ['ps', 'prs', 'fa', 'ur'], 9, 9],
  ['TR', 'Turkey', '+90', '🇹🇷', ['tr', 'en', 'ar', 'ku'], 10, 10],
  ['CN', 'China', '+86', '🇨🇳', ['zh-CN', 'en'], 10, 11],
  ['MY', 'Malaysia', '+60', '🇲🇾', ['ms', 'en', 'zh-CN', 'ta'], 9, 10],
  ['ID', 'Indonesia', '+62', '🇮🇩', ['id', 'en'], 9, 12],
  ['BD', 'Bangladesh', '+880', '🇧🇩', ['bn', 'en'], 10, 10],
  ['AU', 'Australia', '+61', '🇦🇺', ['en', 'zh-CN'], 9, 9],
  ['DE', 'Germany', '+49', '🇩🇪', ['de', 'en', 'tr'], 10, 11],
  ['FR', 'France', '+33', '🇫🇷', ['fr', 'en', 'ar'], 9, 9],
  ['IT', 'Italy', '+39', '🇮🇹', ['it', 'en'], 9, 11],
  ['ES', 'Spain', '+34', '🇪🇸', ['es', 'en'], 9, 9],

  // Alphabetical Remainder of All 195 Sovereign Countries
  ['AL', 'Albania', '+355', '🇦🇱', ['en', 'it'], 8, 9],
  ['DZ', 'Algeria', '+213', '🇩🇿', ['ar', 'fr', 'en'], 9, 9],
  ['AD', 'Andorra', '+376', '🇦🇩', ['es', 'fr', 'en'], 6, 9],
  ['AO', 'Angola', '+244', '🇦🇴', ['pt', 'en'], 9, 9],
  ['AG', 'Antigua and Barbuda', '+1', '🇦🇬', ['en'], 10, 10],
  ['AR', 'Argentina', '+54', '🇦🇷', ['es', 'en'], 10, 11],
  ['AM', 'Armenia', '+374', '🇦🇲', ['ru', 'en'], 8, 8],
  ['AT', 'Austria', '+43', '🇦🇹', ['de', 'en'], 9, 12],
  ['AZ', 'Azerbaijan', '+994', '🇦🇿', ['tr', 'ru', 'en'], 9, 9],
  ['BS', 'Bahamas', '+1', '🇧🇸', ['en'], 10, 10],
  ['BB', 'Barbados', '+1', '🇧🇧', ['en'], 10, 10],
  ['BY', 'Belarus', '+375', '🇧🇾', ['ru', 'en'], 9, 9],
  ['BE', 'Belgium', '+32', '🇧🇪', ['nl', 'fr', 'de', 'en'], 8, 9],
  ['BZ', 'Belize', '+501', '🇧🇿', ['en', 'es'], 7, 7],
  ['BJ', 'Benin', '+229', '🇧🇯', ['fr', 'en'], 8, 8],
  ['BT', 'Bhutan', '+975', '🇧🇹', ['en', 'ne'], 8, 8],
  ['BO', 'Bolivia', '+591', '🇧🇴', ['es', 'en'], 8, 8],
  ['BA', 'Bosnia and Herzegovina', '+387', '🇧🇦', ['en', 'de'], 8, 9],
  ['BW', 'Botswana', '+267', '🇧🇼', ['en'], 8, 8],
  ['BR', 'Brazil', '+55', '🇧🇷', ['pt', 'en'], 10, 11],
  ['BN', 'Brunei', '+673', '🇧🇳', ['ms', 'en', 'zh-CN'], 7, 7],
  ['BG', 'Bulgaria', '+359', '🇧🇬', ['en', 'ru'], 8, 9],
  ['BF', 'Burkina Faso', '+226', '🇧🇫', ['fr', 'en'], 8, 8],
  ['BI', 'Burundi', '+257', '🇧🇮', ['fr', 'sw', 'en'], 8, 8],
  ['CV', 'Cabo Verde', '+238', '🇨🇻', ['pt', 'en'], 7, 7],
  ['KH', 'Cambodia', '+855', '🇰🇭', ['en', 'th', 'vi'], 8, 9],
  ['CM', 'Cameroon', '+237', '🇨🇲', ['fr', 'en'], 9, 9],
  ['CF', 'Central African Republic', '+236', '🇨🇫', ['fr', 'en'], 8, 8],
  ['TD', 'Chad', '+235', '🇹🇩', ['fr', 'ar', 'en'], 8, 8],
  ['CL', 'Chile', '+56', '🇨🇱', ['es', 'en'], 9, 9],
  ['CO', 'Colombia', '+57', '🇨🇴', ['es', 'en'], 10, 10],
  ['KM', 'Comoros', '+269', '🇰🇲', ['ar', 'fr', 'en'], 7, 7],
  ['CG', 'Congo', '+242', '🇨🇬', ['fr', 'en'], 9, 9],
  ['CD', 'Congo (DRC)', '+243', '🇨🇩', ['fr', 'sw', 'en'], 9, 9],
  ['CR', 'Costa Rica', '+506', '🇨🇷', ['es', 'en'], 8, 8],
  ['CI', "Côte d'Ivoire", '+225', '🇨🇮', ['fr', 'en'], 8, 10],
  ['HR', 'Croatia', '+385', '🇭🇷', ['en', 'de', 'it'], 8, 9],
  ['CU', 'Cuba', '+53', '🇨🇺', ['es', 'en'], 8, 8],
  ['CY', 'Cyprus', '+357', '🇨🇾', ['el', 'tr', 'en'], 8, 8],
  ['CZ', 'Czechia', '+420', '🇨🇿', ['en', 'de'], 9, 9],
  ['DK', 'Denmark', '+45', '🇩🇰', ['da', 'en'], 8, 8],
  ['DJ', 'Djibouti', '+253', '🇩🇯', ['ar', 'fr', 'en'], 8, 8],
  ['DM', 'Dominica', '+1', '🇩🇲', ['en'], 10, 10],
  ['DO', 'Dominican Republic', '+1', '🇩🇴', ['es', 'en'], 10, 10],
  ['EC', 'Ecuador', '+593', '🇪🇨', ['es', 'en'], 9, 9],
  ['EG', 'Egypt', '+20', '🇪🇬', ['ar', 'en'], 10, 10],
  ['SV', 'El Salvador', '+503', '🇸🇻', ['es', 'en'], 8, 8],
  ['GQ', 'Equatorial Guinea', '+240', '🇬🇶', ['es', 'fr', 'pt'], 9, 9],
  ['ER', 'Eritrea', '+291', '🇪🇷', ['ar', 'en'], 7, 7],
  ['EE', 'Estonia', '+372', '🇪🇪', ['en', 'ru'], 7, 8],
  ['SZ', 'Eswatini', '+268', '🇸🇿', ['en'], 8, 8],
  ['ET', 'Ethiopia', '+251', '🇪🇹', ['en', 'ar'], 9, 9],
  ['FJ', 'Fiji', '+679', '🇫🇯', ['en', 'hi'], 7, 7],
  ['FI', 'Finland', '+358', '🇫🇮', ['fi', 'sv', 'en'], 8, 10],
  ['GA', 'Gabon', '+241', '🇬🇦', ['fr', 'en'], 7, 8],
  ['GM', 'Gambia', '+220', '🇬🇲', ['en'], 7, 7],
  ['GE', 'Georgia', '+995', '🇬🇪', ['en', 'ru'], 9, 9],
  ['GH', 'Ghana', '+233', '🇬🇭', ['en'], 9, 9],
  ['GR', 'Greece', '+30', '🇬🇷', ['el', 'en'], 10, 10],
  ['GD', 'Grenada', '+1', '🇬🇩', ['en'], 10, 10],
  ['GT', 'Guatemala', '+502', '🇬🇹', ['es', 'en'], 8, 8],
  ['GN', 'Guinea', '+224', '🇬🇳', ['fr', 'en'], 9, 9],
  ['GW', 'Guinea-Bissau', '+245', '🇬🇼', ['pt', 'en'], 7, 9],
  ['GY', 'Guyana', '+592', '🇬🇾', ['en'], 7, 7],
  ['HT', 'Haiti', '+509', '🇭🇹', ['fr', 'en'], 8, 8],
  ['HN', 'Honduras', '+504', '🇭🇳', ['es', 'en'], 8, 8],
  ['HU', 'Hungary', '+36', '🇭🇺', ['en', 'de'], 8, 9],
  ['IS', 'Iceland', '+354', '🇮🇸', ['en', 'da'], 7, 7],
  ['IR', 'Iran', '+98', '🇮🇷', ['fa', 'en', 'ku'], 10, 10],
  ['IQ', 'Iraq', '+964', '🇮🇶', ['ar', 'ku', 'en'], 10, 10],
  ['IE', 'Ireland', '+353', '🇮🇪', ['en'], 9, 9],
  ['JM', 'Jamaica', '+1', '🇯🇲', ['en'], 10, 10],
  ['JP', 'Japan', '+81', '🇯🇵', ['ja', 'en'], 9, 10],
  ['JO', 'Jordan', '+962', '🇯🇴', ['ar', 'en'], 9, 9],
  ['KZ', 'Kazakhstan', '+7', '🇰🇿', ['ru', 'en'], 10, 10],
  ['KE', 'Kenya', '+254', '🇰🇪', ['sw', 'en'], 9, 9],
  ['KI', 'Kiribati', '+686', '🇰🇮', ['en'], 5, 8],
  ['KP', 'North Korea', '+850', '🇰🇵', ['ko'], 8, 10, false, 'Service unavailable in this jurisdiction under commercial policy.'],
  ['KR', 'South Korea', '+82', '🇰🇷', ['ko', 'en'], 9, 10],
  ['KG', 'Kyrgyzstan', '+996', '🇰🇬', ['ru', 'en'], 9, 9],
  ['LA', 'Laos', '+856', '🇱🇦', ['th', 'en'], 8, 10],
  ['LV', 'Latvia', '+371', '🇱🇻', ['en', 'ru'], 8, 8],
  ['LB', 'Lebanon', '+961', '🇱🇧', ['ar', 'fr', 'en'], 7, 8],
  ['LS', 'Lesotho', '+266', '🇱🇸', ['en'], 8, 8],
  ['LR', 'Liberia', '+231', '🇱🇷', ['en'], 7, 9],
  ['LY', 'Libya', '+218', '🇱🇾', ['ar', 'en'], 9, 9],
  ['LI', 'Liechtenstein', '+423', '🇱🇮', ['de', 'en'], 7, 9],
  ['LT', 'Lithuania', '+370', '🇱🇹', ['en', 'pl'], 8, 8],
  ['LU', 'Luxembourg', '+352', '🇱🇺', ['fr', 'de', 'en'], 8, 9],
  ['MG', 'Madagascar', '+261', '🇲🇬', ['fr', 'en'], 9, 9],
  ['MW', 'Malawi', '+265', '🇲🇼', ['en'], 9, 9],
  ['MV', 'Maldives', '+960', '🇲🇻', ['en', 'ar'], 7, 7],
  ['ML', 'Mali', '+223', '🇲🇱', ['fr', 'en'], 8, 8],
  ['MT', 'Malta', '+356', '🇲🇹', ['en', 'it'], 8, 8],
  ['MH', 'Marshall Islands', '+692', '🇲🇭', ['en'], 7, 7],
  ['MR', 'Mauritania', '+222', '🇲🇷', ['ar', 'fr'], 8, 8],
  ['MU', 'Mauritius', '+230', '🇲🇺', ['en', 'fr', 'hi'], 7, 8],
  ['MX', 'Mexico', '+52', '🇲🇽', ['es', 'en'], 10, 10],
  ['FM', 'Micronesia', '+691', '🇫🇲', ['en'], 7, 7],
  ['MD', 'Moldova', '+373', '🇲🇩', ['ru', 'en'], 8, 8],
  ['MC', 'Monaco', '+377', '🇲🇨', ['fr', 'en', 'it'], 8, 9],
  ['MN', 'Mongolia', '+976', '🇲🇳', ['en', 'ru'], 8, 8],
  ['ME', 'Montenegro', '+382', '🇲🇪', ['en'], 8, 8],
  ['MA', 'Morocco', '+212', '🇲🇦', ['ar', 'fr', 'en'], 9, 9],
  ['MZ', 'Mozambique', '+258', '🇲🇿', ['pt', 'en'], 9, 9],
  ['MM', 'Myanmar', '+95', '🇲🇲', ['en', 'th'], 8, 10],
  ['NA', 'Namibia', '+264', '🇳🇦', ['en', 'de'], 8, 9],
  ['NR', 'Nauru', '+674', '🇳🇷', ['en'], 7, 7],
  ['NP', 'Nepal', '+977', '🇳🇵', ['ne', 'hi', 'en'], 10, 10],
  ['NL', 'Netherlands', '+31', '🇳🇱', ['nl', 'en'], 9, 9],
  ['NZ', 'New Zealand', '+64', '🇳🇿', ['en'], 8, 10],
  ['NI', 'Nicaragua', '+505', '🇳🇮', ['es', 'en'], 8, 8],
  ['NE', 'Niger', '+227', '🇳🇪', ['fr', 'en'], 8, 8],
  ['NG', 'Nigeria', '+234', '🇳🇬', ['en'], 10, 10],
  ['MK', 'North Macedonia', '+389', '🇲🇰', ['en'], 8, 8],
  ['NO', 'Norway', '+47', '🇳🇴', ['no', 'en'], 8, 8],
  ['PW', 'Palau', '+680', '🇵🇼', ['en'], 7, 7],
  ['PS', 'Palestine', '+970', '🇵🇸', ['ar', 'en'], 9, 9],
  ['PA', 'Panama', '+507', '🇵🇦', ['es', 'en'], 8, 8],
  ['PG', 'Papua New Guinea', '+675', '🇵🇬', ['en'], 7, 8],
  ['PY', 'Paraguay', '+595', '🇵🇾', ['es', 'en'], 9, 9],
  ['PE', 'Peru', '+51', '🇵🇪', ['es', 'en'], 9, 9],
  ['PH', 'Philippines', '+63', '🇵🇭', ['en', 'es'], 10, 10],
  ['PL', 'Poland', '+48', '🇵🇱', ['pl', 'en'], 9, 9],
  ['PT', 'Portugal', '+351', '🇵🇹', ['pt', 'en'], 9, 9],
  ['RO', 'Romania', '+40', '🇷🇴', ['en', 'fr'], 9, 9],
  ['RU', 'Russia', '+7', '🇷🇺', ['ru', 'en'], 10, 10],
  ['RW', 'Rwanda', '+250', '🇷🇼', ['sw', 'fr', 'en'], 9, 9],
  ['KN', 'Saint Kitts and Nevis', '+1', '🇰🇳', ['en'], 10, 10],
  ['LC', 'Saint Lucia', '+1', '🇱🇨', ['en'], 10, 10],
  ['VC', 'Saint Vincent and the Grenadines', '+1', '🇻🇨', ['en'], 10, 10],
  ['WS', 'Samoa', '+685', '🇼🇸', ['en'], 5, 7],
  ['SM', 'San Marino', '+378', '🇸🇲', ['it', 'en'], 8, 10],
  ['ST', 'São Tomé and Príncipe', '+239', '🇸🇹', ['pt', 'en'], 7, 7],
  ['SN', 'Senegal', '+221', '🇸🇳', ['fr', 'en'], 9, 9],
  ['RS', 'Serbia', '+381', '🇷🇸', ['en', 'de'], 8, 9],
  ['SC', 'Seychelles', '+248', '🇸🇨', ['en', 'fr'], 7, 7],
  ['SL', 'Sierra Leone', '+232', '🇸🇱', ['en'], 8, 8],
  ['SG', 'Singapore', '+65', '🇸🇬', ['en', 'zh-CN', 'ms', 'ta'], 8, 8],
  ['SK', 'Slovakia', '+421', '🇸🇰', ['en', 'de'], 9, 9],
  ['SI', 'Slovenia', '+386', '🇸🇮', ['en', 'it'], 8, 8],
  ['SB', 'Solomon Islands', '+677', '🇸🇧', ['en'], 5, 7],
  ['SO', 'Somalia', '+252', '🇸🇴', ['ar', 'en'], 8, 9],
  ['ZA', 'South Africa', '+27', '🇿🇦', ['en', 'nl'], 9, 9],
  ['SS', 'South Sudan', '+211', '🇸🇸', ['en', 'ar'], 9, 9],
  ['LK', 'Sri Lanka', '+94', '🇱🇰', ['si', 'ta', 'en'], 9, 9],
  ['SD', 'Sudan', '+249', '🇸🇩', ['ar', 'en'], 9, 9],
  ['SR', 'Suriname', '+597', '🇸🇷', ['nl', 'en'], 6, 7],
  ['SE', 'Sweden', '+46', '🇸🇪', ['sv', 'en'], 8, 10],
  ['CH', 'Switzerland', '+41', '🇨🇭', ['de', 'fr', 'it', 'en'], 9, 9],
  ['SY', 'Syria', '+963', '🇸🇾', ['ar', 'ku', 'en'], 9, 9],
  ['TJ', 'Tajikistan', '+992', '🇹🇯', ['fa', 'ru', 'en'], 9, 9],
  ['TZ', 'Tanzania', '+255', '🇹🇿', ['sw', 'en'], 9, 9],
  ['TH', 'Thailand', '+66', '🇹🇭', ['th', 'en'], 9, 9],
  ['TL', 'Timor-Leste', '+670', '🇹🇱', ['pt', 'id', 'en'], 7, 8],
  ['TG', 'Togo', '+228', '🇹🇬', ['fr', 'en'], 8, 8],
  ['TO', 'Tonga', '+676', '🇹🇴', ['en'], 5, 7],
  ['TT', 'Trinidad and Tobago', '+1', '🇹🇹', ['en'], 10, 10],
  ['TN', 'Tunisia', '+216', '🇹🇳', ['ar', 'fr', 'en'], 8, 8],
  ['TM', 'Turkmenistan', '+993', '🇹🇲', ['tr', 'ru', 'en'], 8, 8],
  ['TV', 'Tuvalu', '+688', '🇹🇻', ['en'], 5, 6],
  ['UG', 'Uganda', '+256', '🇺🇬', ['sw', 'en'], 9, 9],
  ['UA', 'Ukraine', '+380', '🇺🇦', ['uk', 'ru', 'en'], 9, 9],
  ['UY', 'Uruguay', '+598', '🇺🇾', ['es', 'en'], 8, 8],
  ['UZ', 'Uzbekistan', '+998', '🇺🇿', ['ru', 'tr', 'en'], 9, 9],
  ['VU', 'Vanuatu', '+678', '🇻🇺', ['en', 'fr'], 5, 7],
  ['VA', 'Vatican City', '+379', '🇻🇦', ['it', 'en'], 6, 10],
  ['VE', 'Venezuela', '+58', '🇻🇪', ['es', 'en'], 10, 10],
  ['VN', 'Vietnam', '+84', '🇻🇳', ['vi', 'en'], 9, 10],
  ['YE', 'Yemen', '+967', '🇾🇪', ['ar', 'en'], 9, 9],
  ['ZM', 'Zambia', '+260', '🇿🇲', ['en'], 9, 9],
  ['ZW', 'Zimbabwe', '+263', '🇿🇼', ['en'], 9, 9],

  // Supported Territories & Regions with Distinct International Dialing Codes
  ['TW', 'Taiwan', '+886', '🇹🇼', ['zh-TW', 'en'], 9, 9, true, undefined, true],
  ['HK', 'Hong Kong', '+852', '🇭🇰', ['zh-TW', 'zh-CN', 'en'], 8, 8, true, undefined, true],
  ['MO', 'Macau', '+853', '🇲🇴', ['zh-TW', 'pt', 'en'], 8, 8, true, undefined, true],
  ['XK', 'Kosovo', '+383', '🇽🇰', ['en', 'tr'], 8, 8, true, undefined, true],
  ['PR', 'Puerto Rico', '+1', '🇵🇷', ['es', 'en'], 10, 10, true, undefined, true],
  ['GL', 'Greenland', '+299', '🇬🇱', ['da', 'en'], 6, 6, true, undefined, true],
  ['FO', 'Faroe Islands', '+298', '🇫🇴', ['da', 'en'], 6, 6, true, undefined, true],
  ['GI', 'Gibraltar', '+350', '🇬🇮', ['en', 'es'], 8, 8, true, undefined, true],
  ['BM', 'Bermuda', '+1', '🇧🇲', ['en'], 10, 10, true, undefined, true],
  ['KY', 'Cayman Islands', '+1', '🇰🇾', ['en'], 10, 10, true, undefined, true],
  ['AW', 'Aruba', '+297', '🇦🇼', ['nl', 'es', 'en'], 7, 7, true, undefined, true],
  ['CW', 'Curaçao', '+599', '🇨🇼', ['nl', 'es', 'en'], 7, 8, true, undefined, true],
  ['PF', 'French Polynesia', '+689', '🇵🇫', ['fr', 'en'], 6, 8, true, undefined, true],
  ['NC', 'New Caledonia', '+687', '🇳🇨', ['fr', 'en'], 6, 6, true, undefined, true],
  ['GU', 'Guam', '+1', '🇬🇺', ['en'], 10, 10, true, undefined, true],
  ['VI', 'U.S. Virgin Islands', '+1', '🇻🇮', ['en'], 10, 10, true, undefined, true],
];

export const WORLD_COUNTRIES: WorldCountry[] = RAW_COUNTRIES.map(
  ([
    iso2,
    name,
    callingCode,
    flag,
    suggestedLanguages,
    nationalMinLen = 6,
    nationalMaxLen = 13,
    policyAllowed = true,
    policyNote,
    isTerritory = false,
  ]) => ({
    iso2,
    name,
    callingCode,
    dialDigits: callingCode.replace(/\D/g, ''),
    flag,
    suggestedLanguages,
    nationalMinLen,
    nationalMaxLen,
    policyAllowed,
    policyNote,
    isTerritory,
  })
);

export const SUPPORTED_COUNTRIES: WorldCountry[] = WORLD_COUNTRIES.filter(
  (c) => c.policyAllowed
);

export const DEFAULT_COUNTRY: WorldCountry = WORLD_COUNTRIES[0]; // Pakistan (+92)

export function getCountryByIso(iso2?: string | null): WorldCountry | undefined {
  if (!iso2) return undefined;
  const upper = iso2.trim().toUpperCase();
  return WORLD_COUNTRIES.find((c) => c.iso2 === upper);
}

export function getCountryByCallingCode(
  callingCodeOrNumber?: string | null,
  preferredIso?: string | null
): WorldCountry | undefined {
  if (preferredIso) {
    const byIso = getCountryByIso(preferredIso);
    if (byIso) return byIso;
  }
  const digits = (callingCodeOrNumber || '').replace(/\D/g, '');
  if (!digits) return undefined;

  // Match longest dial prefix first (e.g. +966 before +96x, +880 before +88x)
  const sorted = [...WORLD_COUNTRIES].sort(
    (a, b) => b.dialDigits.length - a.dialDigits.length
  );
  return sorted.find((c) => digits === c.dialDigits || digits.startsWith(c.dialDigits));
}

export function detectCountryFromE164(
  e164OrDigits?: string | null,
  preferredIso?: string | null
): WorldCountry {
  if (preferredIso) {
    const exact = getCountryByIso(preferredIso);
    if (exact) return exact;
  }
  const clean = (e164OrDigits || '').trim();
  const digits = clean.replace(/\D/g, '');
  if (digits) {
    const sorted = [...WORLD_COUNTRIES].sort(
      (a, b) => b.dialDigits.length - a.dialDigits.length
    );
    const matched = sorted.find((c) => digits.startsWith(c.dialDigits));
    if (matched) return matched;
  }
  return DEFAULT_COUNTRY;
}

export function searchWorldCountries(
  query: string,
  includeRestricted = true
): WorldCountry[] {
  const q = query.trim().toLowerCase();
  const base = includeRestricted ? WORLD_COUNTRIES : SUPPORTED_COUNTRIES;
  if (!q) return base;
  const qDigits = q.replace(/[^\d]/g, '');

  return base
    .filter((c) => {
      if (c.name.toLowerCase().includes(q)) return true;
      if (c.iso2.toLowerCase() === q || c.iso2.toLowerCase().includes(q)) return true;
      if (c.callingCode.toLowerCase().includes(q)) return true;
      if (qDigits && c.dialDigits.startsWith(qDigits)) return true;
      return false;
    })
    .sort((a, b) => {
      const aExact =
        a.name.toLowerCase().startsWith(q) ||
        a.iso2.toLowerCase() === q ||
        a.callingCode === q ||
        (qDigits.length > 0 && a.dialDigits === qDigits);
      const bExact =
        b.name.toLowerCase().startsWith(q) ||
        b.iso2.toLowerCase() === q ||
        b.callingCode === q ||
        (qDigits.length > 0 && b.dialDigits === qDigits);
      if (aExact !== bExact) return aExact ? -1 : 1;
      return 0;
    });
}

export interface FormattedInternationalWhatsApp {
  valid: boolean;
  e164: string;
  waDigits: string;
  countryCode: string;
  countryIso: string;
  countryName: string;
  countryFlag: string;
  localDisplay: string;
  error?: string;
}

export function isExcludedCountryOrCode(
  countryOrIsoOrCode?: WorldCountry | string | null,
  rawNumber?: string | null
): boolean {
  if (typeof countryOrIsoOrCode === 'string') {
    const clean = countryOrIsoOrCode.trim().toUpperCase();
    const digits = clean.replace(/\D/g, '');
    if (clean === 'IL' || clean === 'ISRAEL' || digits === '972' || digits === '00972') {
      return true;
    }
  } else if (countryOrIsoOrCode && typeof countryOrIsoOrCode === 'object') {
    if (
      countryOrIsoOrCode.iso2?.toUpperCase() === 'IL' ||
      countryOrIsoOrCode.dialDigits === '972'
    ) {
      return true;
    }
  }
  if (rawNumber) {
    const trimmed = rawNumber.trim();
    const numDigits = trimmed.replace(/\D/g, '');
    if (trimmed.startsWith('+972') || numDigits.startsWith('00972')) {
      return true;
    }
  }
  return false;
}

/**
 * Formats an international WhatsApp number cleanly with the chosen country,
 * automatically stripping duplicate country calling codes (e.g. "+92 0300..." -> "+92300..."),
 * leading "00" international prefixes, or trunk "0" prefixes, and validates length & policy.
 */
export function formatInternationalWhatsAppWithCountry(
  rawInput: string,
  countryOrIsoOrCode?: WorldCountry | string
): FormattedInternationalWhatsApp {
  if (isExcludedCountryOrCode(countryOrIsoOrCode, rawInput)) {
    return {
      valid: false,
      e164: '',
      waDigits: '',
      countryCode: '',
      countryIso: '',
      countryName: '',
      countryFlag: '',
      localDisplay: (rawInput || '').trim(),
      error: 'Selected country or calling code (+972) is not supported in this application.',
    };
  }

  let country: WorldCountry = DEFAULT_COUNTRY;
  if (typeof countryOrIsoOrCode === 'string') {
    country =
      getCountryByIso(countryOrIsoOrCode) ||
      getCountryByCallingCode(countryOrIsoOrCode) ||
      DEFAULT_COUNTRY;
  } else if (countryOrIsoOrCode && typeof countryOrIsoOrCode === 'object') {
    country = countryOrIsoOrCode;
  }

  if (!country.policyAllowed) {
    return {
      valid: false,
      e164: '',
      waDigits: '',
      countryCode: country.callingCode,
      countryIso: country.iso2,
      countryName: country.name,
      countryFlag: country.flag,
      localDisplay: rawInput.trim(),
      error:
        country.policyNote ||
        `Service is currently unavailable in ${country.name} under commercial policy.`,
    };
  }

  let digits = (rawInput || '').replace(/\D/g, '');
  if (!digits) {
    return {
      valid: false,
      e164: '',
      waDigits: '',
      countryCode: country.callingCode,
      countryIso: country.iso2,
      countryName: country.name,
      countryFlag: country.flag,
      localDisplay: '',
      error: 'Please enter the shop owner WhatsApp number.',
    };
  }

  // Strip international "00" dialing prefix if typed
  if (digits.startsWith('00')) {
    digits = digits.slice(2);
  }

  const ccDigits = country.dialDigits;
  // Prevent duplicate country code even if typed once or twice (e.g. +92 +92 300...)
  while (digits.startsWith(ccDigits) && digits.length > ccDigits.length + 4) {
    digits = digits.slice(ccDigits.length);
  }

  // Strip trunk leading '0' for domestic formats (except Italy/Vatican where landlines may start with 0, though WhatsApp mobile in Italy starts with 3)
  if (digits.startsWith('0') && digits.length >= 6) {
    digits = digits.replace(/^0+/, '');
  }

  // Check once more if removing leading 0 exposed another copy of calling code
  if (digits.startsWith(ccDigits) && digits.length > ccDigits.length + 5) {
    digits = digits.slice(ccDigits.length);
    if (digits.startsWith('0')) {
      digits = digits.replace(/^0+/, '');
    }
  }

  if (digits.length < country.nationalMinLen || digits.length > country.nationalMaxLen) {
    const rangeText =
      country.nationalMinLen === country.nationalMaxLen
        ? `${country.nationalMinLen}`
        : `${country.nationalMinLen}-${country.nationalMaxLen}`;
    return {
      valid: false,
      e164: `${country.callingCode}${digits}`,
      waDigits: `${ccDigits}${digits}`,
      countryCode: country.callingCode,
      countryIso: country.iso2,
      countryName: country.name,
      countryFlag: country.flag,
      localDisplay: digits,
      error: `Enter a valid ${country.name} (${country.callingCode}) WhatsApp number (${rangeText} digits after country code).`,
    };
  }

  const waDigits = `${ccDigits}${digits}`;
  return {
    valid: true,
    e164: `+${waDigits}`,
    waDigits,
    countryCode: country.callingCode,
    countryIso: country.iso2,
    countryName: country.name,
    countryFlag: country.flag,
    localDisplay: digits,
  };
}
