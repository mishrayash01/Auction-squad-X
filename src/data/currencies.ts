import { CurrencyConfig } from '../types';

export interface WorldCurrency {
  code: string;
  name: string;
  symbol: string;
  decimals: number;
}

export const WORLD_CURRENCIES: WorldCurrency[] = [
  { code: 'USD', name: 'US Dollar', symbol: '$', decimals: 0 },
  { code: 'INR', name: 'Indian Rupee', symbol: '₹', decimals: 0 },
  { code: 'EUR', name: 'Euro', symbol: '€', decimals: 0 },
  { code: 'GBP', name: 'British Pound', symbol: '£', decimals: 0 },
  { code: 'AED', name: 'UAE Dirham', symbol: 'AED ', decimals: 0 },
  { code: 'SAR', name: 'Saudi Riyal', symbol: 'SAR ', decimals: 0 },
  { code: 'AUD', name: 'Australian Dollar', symbol: 'A$', decimals: 0 },
  { code: 'CAD', name: 'Canadian Dollar', symbol: 'C$', decimals: 0 },
  { code: 'NZD', name: 'New Zealand Dollar', symbol: 'NZ$', decimals: 0 },
  { code: 'SGD', name: 'Singapore Dollar', symbol: 'S$', decimals: 0 },
  { code: 'HKD', name: 'Hong Kong Dollar', symbol: 'HK$', decimals: 0 },
  { code: 'JPY', name: 'Japanese Yen', symbol: '¥', decimals: 0 },
  { code: 'CNY', name: 'Chinese Yuan', symbol: '¥', decimals: 0 },
  { code: 'KRW', name: 'South Korean Won', symbol: '₩', decimals: 0 },
  { code: 'CHF', name: 'Swiss Franc', symbol: 'CHF ', decimals: 0 },
  { code: 'ZAR', name: 'South African Rand', symbol: 'R', decimals: 0 },
  { code: 'PKR', name: 'Pakistani Rupee', symbol: '₨', decimals: 0 },
  { code: 'BDT', name: 'Bangladeshi Taka', symbol: '৳', decimals: 0 },
  { code: 'LKR', name: 'Sri Lankan Rupee', symbol: 'Rs ', decimals: 0 },
  { code: 'NPR', name: 'Nepalese Rupee', symbol: '₨', decimals: 0 },
  { code: 'AFN', name: 'Afghan Afghani', symbol: '؋', decimals: 0 },
  { code: 'BRL', name: 'Brazilian Real', symbol: 'R$', decimals: 0 },
  { code: 'MXN', name: 'Mexican Peso', symbol: 'MX$', decimals: 0 },
  { code: 'ARS', name: 'Argentine Peso', symbol: 'ARS ', decimals: 0 },
  { code: 'CLP', name: 'Chilean Peso', symbol: 'CLP ', decimals: 0 },
  { code: 'COP', name: 'Colombian Peso', symbol: 'COP ', decimals: 0 },
  { code: 'PEN', name: 'Peruvian Sol', symbol: 'S/ ', decimals: 0 },
  { code: 'UYU', name: 'Uruguayan Peso', symbol: '$U ', decimals: 0 },
  { code: 'PYG', name: 'Paraguayan Guarani', symbol: '₲', decimals: 0 },
  { code: 'BOB', name: 'Bolivian Boliviano', symbol: 'Bs ', decimals: 0 },
  { code: 'VES', name: 'Venezuelan Bolívar', symbol: 'Bs.S ', decimals: 0 },
  { code: 'CRC', name: 'Costa Rican Colón', symbol: '₡', decimals: 0 },
  { code: 'DOP', name: 'Dominican Peso', symbol: 'RD$', decimals: 0 },
  { code: 'GTQ', name: 'Guatemalan Quetzal', symbol: 'Q', decimals: 0 },
  { code: 'HNL', name: 'Honduran Lempira', symbol: 'L', decimals: 0 },
  { code: 'JMD', name: 'Jamaican Dollar', symbol: 'J$', decimals: 0 },
  { code: 'TTD', name: 'Trinidad & Tobago Dollar', symbol: 'TT$', decimals: 0 },
  { code: 'BBD', name: 'Barbadian Dollar', symbol: 'Bds$', decimals: 0 },
  { code: 'BSD', name: 'Bahamian Dollar', symbol: 'B$', decimals: 0 },
  { code: 'XCD', name: 'East Caribbean Dollar', symbol: 'EC$', decimals: 0 },
  { code: 'BZD', name: 'Belize Dollar', symbol: 'BZ$', decimals: 0 },
  { code: 'GYD', name: 'Guyanese Dollar', symbol: 'G$', decimals: 0 },
  { code: 'PAB', name: 'Panamanian Balboa', symbol: 'B/.', decimals: 0 },
  { code: 'NIO', name: 'Nicaraguan Córdoba', symbol: 'C$', decimals: 0 },
  { code: 'HTG', name: 'Haitian Gourde', symbol: 'G ', decimals: 0 },
  { code: 'NGN', name: 'Nigerian Naira', symbol: '₦', decimals: 0 },
  { code: 'KES', name: 'Kenyan Shilling', symbol: 'KSh ', decimals: 0 },
  { code: 'GHS', name: 'Ghanaian Cedi', symbol: '₵', decimals: 0 },
  { code: 'EGP', name: 'Egyptian Pound', symbol: 'E£', decimals: 0 },
  { code: 'MAD', name: 'Moroccan Dirham', symbol: 'MAD ', decimals: 0 },
  { code: 'DZD', name: 'Algerian Dinar', symbol: 'DZD ', decimals: 0 },
  { code: 'TND', name: 'Tunisian Dinar', symbol: 'TND ', decimals: 0 },
  { code: 'LYD', name: 'Libyan Dinar', symbol: 'LD ', decimals: 0 },
  { code: 'TZS', name: 'Tanzanian Shilling', symbol: 'TSh ', decimals: 0 },
  { code: 'UGX', name: 'Ugandan Shilling', symbol: 'USh ', decimals: 0 },
  { code: 'RWF', name: 'Rwandan Franc', symbol: 'RF ', decimals: 0 },
  { code: 'ETB', name: 'Ethiopian Birr', symbol: 'Br ', decimals: 0 },
  { code: 'ZMW', name: 'Zambian Kwacha', symbol: 'ZK ', decimals: 0 },
  { code: 'ZWL', name: 'Zimbabwean Dollar', symbol: 'Z$', decimals: 0 },
  { code: 'BWP', name: 'Botswana Pula', symbol: 'P', decimals: 0 },
  { code: 'NAD', name: 'Namibian Dollar', symbol: 'N$', decimals: 0 },
  { code: 'MUR', name: 'Mauritian Rupee', symbol: '₨', decimals: 0 },
  { code: 'SCR', name: 'Seychellois Rupee', symbol: '₨', decimals: 0 },
  { code: 'AOA', name: 'Angolan Kwanza', symbol: 'Kz ', decimals: 0 },
  { code: 'MZN', name: 'Mozambican Metical', symbol: 'MT ', decimals: 0 },
  { code: 'MWK', name: 'Malawian Kwacha', symbol: 'MK ', decimals: 0 },
  { code: 'XOF', name: 'West African CFA Franc', symbol: 'CFA ', decimals: 0 },
  { code: 'XAF', name: 'Central African CFA Franc', symbol: 'FCFA ', decimals: 0 },
  { code: 'SLL', name: 'Sierra Leonean Leone', symbol: 'Le ', decimals: 0 },
  { code: 'GMD', name: 'Gambian Dalasi', symbol: 'D', decimals: 0 },
  { code: 'CVE', name: 'Cape Verdean Escudo', symbol: 'Esc ', decimals: 0 },
  { code: 'SDG', name: 'Sudanese Pound', symbol: 'SDG ', decimals: 0 },
  { code: 'SOS', name: 'Somali Shilling', symbol: 'Sh ', decimals: 0 },
  { code: 'SZL', name: 'Swazi Lilangeni', symbol: 'E', decimals: 0 },
  { code: 'LSL', name: 'Lesotho Loti', symbol: 'L', decimals: 0 },
  { code: 'MGA', name: 'Malagasy Ariary', symbol: 'Ar ', decimals: 0 },
  { code: 'QAR', name: 'Qatari Riyal', symbol: 'QAR ', decimals: 0 },
  { code: 'KWD', name: 'Kuwaiti Dinar', symbol: 'KD ', decimals: 0 },
  { code: 'BHD', name: 'Bahraini Dinar', symbol: 'BD ', decimals: 0 },
  { code: 'OMR', name: 'Omani Rial', symbol: 'OMR ', decimals: 0 },
  { code: 'JOD', name: 'Jordanian Dinar', symbol: 'JD ', decimals: 0 },
  { code: 'ILS', name: 'Israeli New Shekel', symbol: '₪', decimals: 0 },
  { code: 'IQD', name: 'Iraqi Dinar', symbol: 'IQD ', decimals: 0 },
  { code: 'IRR', name: 'Iranian Rial', symbol: 'IRR ', decimals: 0 },
  { code: 'LBP', name: 'Lebanese Pound', symbol: 'L£', decimals: 0 },
  { code: 'YER', name: 'Yemeni Rial', symbol: 'YER ', decimals: 0 },
  { code: 'TRY', name: 'Turkish Lira', symbol: '₺', decimals: 0 },
  { code: 'IDR', name: 'Indonesian Rupiah', symbol: 'Rp ', decimals: 0 },
  { code: 'MYR', name: 'Malaysian Ringgit', symbol: 'RM ', decimals: 0 },
  { code: 'PHP', name: 'Philippine Peso', symbol: '₱', decimals: 0 },
  { code: 'THB', name: 'Thai Baht', symbol: '฿', decimals: 0 },
  { code: 'VND', name: 'Vietnamese Dong', symbol: '₫', decimals: 0 },
  { code: 'TWD', name: 'New Taiwan Dollar', symbol: 'NT$', decimals: 0 },
  { code: 'MMK', name: 'Myanmar Kyat', symbol: 'K', decimals: 0 },
  { code: 'KHR', name: 'Cambodian Riel', symbol: '៛', decimals: 0 },
  { code: 'LAK', name: 'Lao Kip', symbol: '₭', decimals: 0 },
  { code: 'BND', name: 'Brunei Dollar', symbol: 'B$', decimals: 0 },
  { code: 'MOP', name: 'Macanese Pataca', symbol: 'MOP$', decimals: 0 },
  { code: 'MVR', name: 'Maldivian Rufiyaa', symbol: 'Rf ', decimals: 0 },
  { code: 'BTN', name: 'Bhutanese Ngultrum', symbol: 'Nu. ', decimals: 0 },
  { code: 'MNT', name: 'Mongolian Tugrik', symbol: '₮', decimals: 0 },
  { code: 'KZT', name: 'Kazakhstani Tenge', symbol: '₸', decimals: 0 },
  { code: 'UZS', name: 'Uzbekistani Som', symbol: 'UZS ', decimals: 0 },
  { code: 'KGS', name: 'Kyrgystani Som', symbol: 'KGS ', decimals: 0 },
  { code: 'TJS', name: 'Tajikistani Somoni', symbol: 'SM ', decimals: 0 },
  { code: 'TMT', name: 'Turkmenistani Manat', symbol: 'TMT ', decimals: 0 },
  { code: 'AZN', name: 'Azerbaijani Manat', symbol: '₼', decimals: 0 },
  { code: 'GEL', name: 'Georgian Lari', symbol: '₾', decimals: 0 },
  { code: 'AMD', name: 'Armenian Dram', symbol: '֏', decimals: 0 },
  { code: 'SEK', name: 'Swedish Krona', symbol: 'kr ', decimals: 0 },
  { code: 'NOK', name: 'Norwegian Krone', symbol: 'kr ', decimals: 0 },
  { code: 'DKK', name: 'Danish Krone', symbol: 'kr ', decimals: 0 },
  { code: 'ISK', name: 'Icelandic Króna', symbol: 'kr ', decimals: 0 },
  { code: 'PLN', name: 'Polish Zloty', symbol: 'zł ', decimals: 0 },
  { code: 'CZK', name: 'Czech Koruna', symbol: 'Kč ', decimals: 0 },
  { code: 'HUF', name: 'Hungarian Forint', symbol: 'Ft ', decimals: 0 },
  { code: 'RON', name: 'Romanian Leu', symbol: 'lei ', decimals: 0 },
  { code: 'BGN', name: 'Bulgarian Lev', symbol: 'лв ', decimals: 0 },
  { code: 'RSD', name: 'Serbian Dinar', symbol: 'RSD ', decimals: 0 },
  { code: 'UAH', name: 'Ukrainian Hryvnia', symbol: '₴', decimals: 0 },
  { code: 'RUB', name: 'Russian Ruble', symbol: '₽', decimals: 0 },
  { code: 'BYN', name: 'Belarusian Ruble', symbol: 'Br ', decimals: 0 },
  { code: 'MDL', name: 'Moldovan Leu', symbol: 'L ', decimals: 0 },
  { code: 'ALL', name: 'Albanian Lek', symbol: 'L ', decimals: 0 },
  { code: 'BAM', name: 'Bosnia-Herzegovina Mark', symbol: 'KM ', decimals: 0 },
  { code: 'MKD', name: 'Macedonian Denar', symbol: 'ден ', decimals: 0 },
  { code: 'FJD', name: 'Fijian Dollar', symbol: 'FJ$', decimals: 0 },
  { code: 'PGK', name: 'Papua New Guinean Kina', symbol: 'K ', decimals: 0 },
  { code: 'WST', name: 'Samoan Tala', symbol: 'WS$', decimals: 0 },
  { code: 'TOP', name: 'Tongan Paʻanga', symbol: 'T$', decimals: 0 },
  { code: 'SBD', name: 'Solomon Islands Dollar', symbol: 'SI$', decimals: 0 },
  { code: 'VUV', name: 'Vanuatu Vatu', symbol: 'VT ', decimals: 0 },
  { code: 'XPF', name: 'CFP Franc', symbol: '₣', decimals: 0 },
  { code: 'BMD', name: 'Bermudian Dollar', symbol: 'BD$', decimals: 0 },
  { code: 'KYD', name: 'Cayman Islands Dollar', symbol: 'CI$', decimals: 0 },
  { code: 'AWG', name: 'Aruban Florin', symbol: 'ƒ', decimals: 0 },
  { code: 'ANG', name: 'Netherlands Antillean Guilder', symbol: 'ƒ', decimals: 0 },
  { code: 'SRD', name: 'Surinamese Dollar', symbol: 'SR$', decimals: 0 },
  { code: 'GIP', name: 'Gibraltar Pound', symbol: '£', decimals: 0 },
  { code: 'FKP', name: 'Falkland Islands Pound', symbol: '£', decimals: 0 },
  { code: 'SHP', name: 'Saint Helena Pound', symbol: '£', decimals: 0 },
];

export const CUSTOM_CURRENCY_PRESETS: CurrencyConfig[] = [
  { mode: 'custom', code: 'CREDITS', name: 'Credits', symbol: 'CR', position: 'suffix', decimals: 0, compact: false },
  { mode: 'custom', code: 'PTS', name: 'League Points', symbol: 'PTS', position: 'suffix', decimals: 0, compact: false },
  { mode: 'custom', code: 'COINS', name: 'Gold Coins', symbol: 'GC', position: 'suffix', decimals: 0, compact: false },
  { mode: 'custom', code: 'STARS', name: 'Star Tokens', symbol: '★', position: 'prefix', decimals: 0, compact: false },
];

function formatCompact(value: number): string {
  const abs = Math.abs(value);
  if (abs >= 1_000_000_000) {
    return `${(value / 1_000_000_000).toFixed(abs % 1_000_000_000 === 0 ? 0 : 2)}B`;
  }
  if (abs >= 1_000_000) {
    return `${(value / 1_000_000).toFixed(abs % 1_000_000 === 0 ? 0 : 2)}M`;
  }
  if (abs >= 10_000) {
    return `${(value / 1_000).toFixed(abs % 1_000 === 0 ? 0 : 1)}K`;
  }
  return value.toLocaleString('en-US');
}

export function formatMoney(amount: number, currency: CurrencyConfig): string {
  const safeAmount = Number.isFinite(amount) ? amount : 0;
  let numStr: string;
  if (currency.compact) {
    numStr = formatCompact(safeAmount);
  } else {
    numStr = safeAmount.toLocaleString('en-US', {
      minimumFractionDigits: currency.decimals,
      maximumFractionDigits: currency.decimals,
    });
  }

  const symbol = currency.symbol || '';
  if (currency.position === 'suffix') {
    return symbol ? `${numStr} ${symbol.trim()}` : numStr;
  }
  return `${symbol}${numStr}`;
}
