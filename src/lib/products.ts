import type { BondType } from './types';
import { RETAIL_TYPES } from './types';
import { parseDate } from './dates';

export interface ProductInfo {
  code: BondType;
  label: string;
  short: string;
  termYears: number;
  termMonths: number;
  periodMonths: number;
  capitalization: 'annual' | 'none';
  couponTiming: 'monthly' | 'annual' | 'atMaturity';
  inflationIndexed: boolean;
  nbpIndexed: boolean;
  slug: string;
  color: string;
  description: string;
}

export const PRODUCTS: Record<Exclude<BondType, 'IZ'>, ProductInfo> = {
  OTS: {
    code: 'OTS',
    label: '3-month bonds OTS',
    short: 'OTS',
    termYears: 0.25,
    termMonths: 3,
    periodMonths: 3,
    capitalization: 'none',
    couponTiming: 'atMaturity',
    inflationIndexed: false,
    nbpIndexed: false,
    slug: 'obligacje-3-miesieczne-ots',
    color: '#64748b',
    description: 'Fixed rate, 3 months, interest paid at redemption.',
  },
  ROR: {
    code: 'ROR',
    label: '1-year bonds ROR',
    short: 'ROR',
    termYears: 1,
    termMonths: 12,
    periodMonths: 1,
    capitalization: 'none',
    couponTiming: 'monthly',
    inflationIndexed: false,
    nbpIndexed: true,
    slug: 'obligacje-1-roczne-ror',
    color: '#0ea5e9',
    description: 'Floating rate (NBP reference rate + margin), monthly coupons.',
  },
  DOR: {
    code: 'DOR',
    label: '2-year bonds DOR',
    short: 'DOR',
    termYears: 2,
    termMonths: 24,
    periodMonths: 1,
    capitalization: 'none',
    couponTiming: 'monthly',
    inflationIndexed: false,
    nbpIndexed: true,
    slug: 'obligacje-2-letnie-dor',
    color: '#22d3ee',
    description: 'Floating rate (NBP reference rate + margin), 24 monthly periods.',
  },
  TOS: {
    code: 'TOS',
    label: '3-year bonds TOS',
    short: 'TOS',
    termYears: 3,
    termMonths: 36,
    periodMonths: 12,
    capitalization: 'annual',
    couponTiming: 'atMaturity',
    inflationIndexed: false,
    nbpIndexed: false,
    slug: 'obligacje-3-letnie-tos',
    color: '#a855f7',
    description: 'Fixed rate, annual capitalisation, paid at redemption.',
  },
  COI: {
    code: 'COI',
    label: '4-year bonds COI',
    short: 'COI',
    termYears: 4,
    termMonths: 48,
    periodMonths: 12,
    capitalization: 'none',
    couponTiming: 'annual',
    inflationIndexed: true,
    nbpIndexed: false,
    slug: 'obligacje-4-letnie-coi',
    color: '#f59e0b',
    description: 'Inflation-indexed (CPI + margin), annual coupons.',
  },
  EDO: {
    code: 'EDO',
    label: '10-year bonds EDO',
    short: 'EDO',
    termYears: 10,
    termMonths: 120,
    periodMonths: 12,
    capitalization: 'annual',
    couponTiming: 'atMaturity',
    inflationIndexed: true,
    nbpIndexed: false,
    slug: 'obligacje-10-letnie-edo',
    color: '#ef4444',
    description: 'Pension bonds, inflation-indexed, annual capitalisation, paid at redemption.',
  },
  ROS: {
    code: 'ROS',
    label: '6-year family bonds ROS',
    short: 'ROS',
    termYears: 6,
    termMonths: 72,
    periodMonths: 12,
    capitalization: 'annual',
    couponTiming: 'atMaturity',
    inflationIndexed: true,
    nbpIndexed: false,
    slug: 'obligacje-6-letnie-ros',
    color: '#10b981',
    description: 'Family bonds, inflation-indexed, annual capitalisation.',
  },
  ROD: {
    code: 'ROD',
    label: '12-year family bonds ROD',
    short: 'ROD',
    termYears: 12,
    termMonths: 144,
    periodMonths: 12,
    capitalization: 'annual',
    couponTiming: 'atMaturity',
    inflationIndexed: true,
    nbpIndexed: false,
    slug: 'obligacje-12-letnie-rod',
    color: '#14b8a6',
    description: '12-year family bonds, inflation-indexed, annual capitalisation.',
  },
};

export const IZ_INFO = {
  label: 'Wholesale bonds IZ',
  short: 'IZ',
  description:
    'Wholesale inflation-indexed treasury bonds listed on Catalyst. Nominal value 1000 PLN.',
  color: '#6366f1',
} as const;

export function isRetailType(type: BondType): type is Exclude<BondType, 'IZ'> {
  return type !== 'IZ';
}

export function earlyRedemptionFee(type: BondType, purchaseDate: string | Date | null): number {
  const d = parseDate(purchaseDate);
  const beforeSep2024 = !d || d.getTime() < new Date(2024, 8, 1).getTime();
  switch (type) {
    case 'OTS':
      return 0;
    case 'ROR':
      return 0.5;
    case 'DOR':
      return 0.7;
    case 'TOS':
      return beforeSep2024 ? 0.7 : 1.0;
    case 'COI':
      return beforeSep2024 ? 0.7 : 2.0;
    case 'EDO':
      return beforeSep2024 ? 2.0 : 3.0;
    case 'ROS':
      return beforeSep2024 ? 0.7 : 2.0;
    case 'ROD':
      return beforeSep2024 ? 2.0 : 3.0;
    case 'IZ':
      return 0;
  }
}

export const INTEREST_TAX = 0.19;

export function seriesCodeFromSymbol(symbol: string): string | null {
  const raw = String(symbol ?? '')
    .trim()
    .toUpperCase()
    .replace(/\s+/g, '');
  if (!raw) return null;

  const iz = raw.match(/^IZ[-_.]?(\d{2})(\d{2})(?:\D.*)?$/);
  if (iz) return `IZ${iz[1]}${iz[2]}`;

  const retail = raw.match(/^(OTS|ROR|DOR|TOS|COI|EDO|ROS|ROD)[-_.]?(\d{2})(\d{2})(\d{2})?$/);
  if (!retail) return null;
  const type = retail[1];
  const a = retail[2];
  const b = retail[3];
  if (retail[4]) {
    return `${type}${b}${retail[4]}`;
  }
  return `${type}${a}${b}`;
}

export function typeFromSymbol(symbol: string): BondType | null {
  const code = seriesCodeFromSymbol(symbol);
  if (!code) return null;
  if (code.startsWith('IZ')) return 'IZ';
  const type = code.slice(0, 3) as BondType;
  return (RETAIL_TYPES as string[]).includes(type) ? type : null;
}

export function seriesMonthYear(code: string): { month: number; year: number } | null {
  const m = code.match(/^[A-Z]{3}(\d{2})(\d{2})$/);
  if (!m) return null;
  return { month: Number(m[1]), year: 2000 + Number(m[2]) };
}

export function seriesSortKey(code: string): string {
  const type = code.slice(0, 3);
  const my = seriesMonthYear(code);
  if (!my) return code;
  return `${type}-${my.year}-${String(my.month).padStart(2, '0')}`;
}

export function productFor(type: BondType): ProductInfo | null {
  return type === 'IZ' ? null : PRODUCTS[type];
}
