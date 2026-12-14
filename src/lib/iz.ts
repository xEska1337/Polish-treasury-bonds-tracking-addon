import izData from './data/iz.json';
import type { BondSettings, IzDay, IzIndexationTable, IzSeriesParams } from './types';
import {
  addYears,
  daysBetween,
  daysInMonth,
  toIso,
  parseDate,
} from './dates';

export const IZ_NOMINAL = 1000;

export const IZ_SERIES: Record<string, IzSeriesParams> = izData.series;
export const IZ_INDICATORS: Record<string, number> = izData.indicators;

export function isIzSeries(code: string): boolean {
  return /^IZ\d{4}$/i.test(code);
}

export function izParams(code: string): IzSeriesParams | null {
  return IZ_SERIES[code.toUpperCase()] ?? null;
}

function monthKey(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
}

function shiftMonth(key: string, delta: number): string {
  const year = Number(key.slice(0, 4));
  const month = Number(key.slice(5, 7));
  const d = new Date(year, month - 1 + delta, 1);
  return monthKey(d);
}

function round(value: number, digits: number): number {
  const m = 10 ** digits;
  return Math.round(value * m) / m;
}

export function indicatorFor(key: string, inflation: number): number | null {
  const direct = IZ_INDICATORS[key];
  if (direct != null) return direct;

  const keys = Object.keys(IZ_INDICATORS).sort();
  if (!keys.length) return null;
  const last = keys[keys.length - 1];
  if (key <= last) {
    let value = IZ_INDICATORS[last];
    let cursor = last;
    while (cursor > key) {
      cursor = shiftMonth(cursor, -1);
      value = value / (1 + inflation / 12);
    }
    return value;
  }

  let value = IZ_INDICATORS[last];
  let cursor = last;
  while (cursor < key) {
    cursor = shiftMonth(cursor, 1);
    value = value * (1 + inflation / 12);
  }
  return value;
}

export function indexationFactor(
  code: string,
  date: Date,
  inflation: number,
): number | null {
  const params = izParams(code);
  if (!params) return null;
  const key = monthKey(date);
  const w3 = indicatorFor(shiftMonth(key, -3), inflation);
  const w2 = indicatorFor(shiftMonth(key, -2), inflation);
  if (w3 == null || w2 == null) return null;
  const dim = daysInMonth(date);
  return round((w3 + ((date.getDate() - 1) / dim) * (w2 - w3)) / params.wb, 5);
}

export function accruedIz(code: string, date: Date, inflation: number): number | null {
  const params = izParams(code);
  if (!params) return null;
  const start = parseDate(params.pierwszyOkres);
  const redemption = parseDate(params.wykup);
  if (!start || !redemption || date < start || date >= redemption) return 0;

  let periodStart = start;
  for (let i = 0; i < 60; i++) {
    const periodEnd = addYears(periodStart, 1);
    if (date < periodEnd) {
      const si = indexationFactor(code, date, inflation);
      if (si == null) return null;
      const elapsed = daysBetween(periodStart, date);
      const total = daysBetween(periodStart, periodEnd);
      if (elapsed <= 0 || total <= 0) return 0;
      return round(IZ_NOMINAL * si * params.oprocentowanie * (elapsed / total), 2);
    }
    periodStart = periodEnd;
  }
  return 0;
}

function nearestDay(
  table: IzIndexationTable | null,
  code: string,
  date: Date,
): { day: IzDay; date: string } | null {
  if (!table) return null;
  const codeKey = code.toUpperCase();
  const target = toIso(date);
  if (table.days[target]?.[codeKey]) return { day: table.days[target][codeKey], date: target };

  const dates = Object.keys(table.days).sort();
  for (let i = dates.length - 1; i >= 0; i--) {
    const d = dates[i];
    if (d <= target && table.days[d]?.[codeKey]) return { day: table.days[d][codeKey], date: d };
  }
  return null;
}

export interface IzValuation {
  si: number;
  nominal: number;
  accrued: number;
  cleanPrice: number;
  dirtyValue: number;
  currentRate: number;
  inflation: number | null;
  source: 'indexation-table' | 'computed';
  dateUsed: string;
  maturity: string | null;
  couponRate: number;
}

export function valueIz(
  code: string,
  date: Date,
  settings: BondSettings,
  table: IzIndexationTable | null,
): IzValuation | null {
  const c = code.toUpperCase();
  const params = izParams(c);
  const cleanPrice = Number(settings.izPrices[c] ?? 100);

  const fromTable = nearestDay(table, c, date);
  if (!params && !fromTable) return null;

  let si: number;
  let accrued: number;
  let source: IzValuation['source'];
  let dateUsed: string;

  if (fromTable) {
    si = fromTable.day.si;
    accrued = fromTable.day.accrued;
    source = 'indexation-table';
    dateUsed = fromTable.date;
  } else {
    if (!params) return null;
    const computedSi = indexationFactor(c, date, settings.inflation);
    const computedAccrued = accruedIz(c, date, settings.inflation);
    if (computedSi == null || computedAccrued == null) return null;
    si = computedSi;
    accrued = computedAccrued;
    source = 'computed';
    dateUsed = toIso(date);
  }

  const nominal = round(IZ_NOMINAL * si, 2);
  const dirtyValue = round((cleanPrice / 100) * nominal + accrued, 2);
  const coupon = params?.oprocentowanie ?? 0;
  const currentRate = coupon + (impliedInflation(settings.inflation) ?? 0);

  return {
    si,
    nominal,
    accrued,
    cleanPrice,
    dirtyValue,
    currentRate,
    inflation: impliedInflation(settings.inflation),
    source,
    dateUsed,
    maturity: params?.wykup ?? null,
    couponRate: coupon,
  };
}

export function impliedInflation(fallback: number): number | null {
  const keys = Object.keys(IZ_INDICATORS).sort();
  if (keys.length < 13) return fallback;
  const last = keys[keys.length - 1];
  const yearAgo = shiftMonth(last, -12);
  const a = IZ_INDICATORS[yearAgo];
  const b = IZ_INDICATORS[last];
  if (!a || !b) return fallback;
  return round(b / a - 1, 4);
}

export function izCurrentCoupon(code: string): number | null {
  return izParams(code)?.oprocentowanie ?? null;
}
