import type {
  BondSettings,
  BondType,
  IzIndexationTable,
  LotInput,
  LotValuation,
  PeriodInfo,
  PositionValuation,
  BondPosition,
  SeriesRecord,
} from './types';
import { PRODUCTS, earlyRedemptionFee, seriesCodeFromSymbol, INTEREST_TAX } from './products';
import type { ProductInfo } from './products';
import {
  addMonths,
  addYears,
  daysBetween,
  parseDate,
  toIso,
} from './dates';
import { valueIz } from './iz';

export function round2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function round4(value: number): number {
  return Math.round((value + Number.EPSILON) * 10000) / 10000;
}

interface PeriodRate {
  rate: number;
  estimated: boolean;
}

export function rateForPeriod(
  record: SeriesRecord,
  info: ProductInfo,
  index: number,
  settings: BondSettings,
): PeriodRate {
  const published = record.r?.[index];
  if (published != null && Number.isFinite(published)) {
    return { rate: published, estimated: false };
  }

  if (info.inflationIndexed && record.m != null) {
    return { rate: round4(record.m + settings.inflation), estimated: true };
  }
  if (info.nbpIndexed) {
    return { rate: round4(settings.nbp + (record.m ?? 0)), estimated: true };
  }

  const known = [...(record.r ?? [])].reverse().find((r) => r != null);
  const fixed = !info.inflationIndexed && !info.nbpIndexed;
  return { rate: known ?? 0, estimated: !fixed };
}

function periodBoundaries(info: ProductInfo, purchase: Date): Date[] {
  if (info.termMonths === 3) return [purchase, addMonths(purchase, 3)];
  if (info.periodMonths === 1) {
    const out: Date[] = [];
    for (let i = 0; i <= info.termMonths; i++) out.push(addMonths(purchase, i));
    return out;
  }
  const out: Date[] = [];
  for (let i = 0; i <= info.termYears; i++) out.push(addYears(purchase, i));
  return out;
}

export interface RetailValuation extends LotValuation {
  seriesCode: string;
  type: BondType;
  schedule: PeriodInfo[];
}

export function valueRetail(
  seriesCode: string,
  record: SeriesRecord,
  purchaseDateInput: string | Date,
  asOfInput: string | Date,
  quantity: number,
  settings: BondSettings,
): RetailValuation | null {
  const type = record.t;
  if (type === 'IZ') return null;
  const product = PRODUCTS[type];
  const purchase = parseDate(purchaseDateInput);
  const asOf = parseDate(asOfInput);
  if (!purchase || !asOf || !product) return null;

  const boundaries = periodBoundaries(product, purchase);
  const maturity = boundaries[boundaries.length - 1];
  const periodCount = boundaries.length - 1;
  const qty = Number.isFinite(quantity) ? quantity : 0;

  const schedule: PeriodInfo[] = [];
  for (let i = 0; i < periodCount; i++) {
    const { rate, estimated } = rateForPeriod(record, product, i, settings);
    schedule.push({
      index: i,
      start: toIso(boundaries[i]),
      end: toIso(boundaries[i + 1]),
      rate,
      estimated,
      days: daysBetween(boundaries[i], boundaries[i + 1]),
    });
  }

  let current = 0;
  let elapsed = 0;
  let periodDays = schedule[0]?.days ?? 1;
  const matured = asOf.getTime() >= maturity.getTime();

  if (asOf.getTime() < purchase.getTime()) {
    current = 0;
    elapsed = 0;
    periodDays = schedule[0]?.days ?? 1;
  } else if (matured) {
    current = periodCount - 1;
    elapsed = schedule[current].days;
    periodDays = schedule[current].days;
  } else {
    for (let i = 0; i < periodCount; i++) {
      if (boundaries[i].getTime() <= asOf.getTime()) current = i;
      else break;
    }
    elapsed = daysBetween(boundaries[current], asOf);
    periodDays = Math.max(1, daysBetween(boundaries[current], boundaries[current + 1]));
  }

  const currentRate = schedule[current]?.rate ?? 0;
  const ratio = periodDays > 0 ? Math.min(1, Math.max(0, elapsed / periodDays)) : 0;

  let base = 100;
  let couponsPaid = 0;
  let grossAtMaturity = 100;

  if (product.capitalization === 'annual' && product.couponTiming === 'atMaturity') {
    for (let i = 0; i < current; i++) base *= 1 + schedule[i].rate;
    if (matured) base *= 1 + schedule[periodCount - 1].rate;
    for (let i = 0; i < periodCount; i++) grossAtMaturity *= 1 + schedule[i].rate;
  } else if (product.couponTiming === 'monthly') {
    for (let i = 0; i < current; i++) couponsPaid += round2((100 * schedule[i].rate) / 12);
    grossAtMaturity =
      100 + schedule.reduce((sum, p) => sum + round2((100 * p.rate) / 12), 0);
  } else if (product.termMonths === 3) {
    grossAtMaturity = 100 + (100 * schedule[0].rate * schedule[0].days) / 365;
  } else {
    for (let i = 0; i < current; i++) couponsPaid += round2(100 * schedule[i].rate);
    grossAtMaturity = 100 + schedule.reduce((sum, p) => sum + round2(100 * p.rate), 0);
  }

  let accruedUsd = 0;
  if (matured) accruedUsd = 0;
  else if (product.termMonths === 3) {
    accruedUsd = (100 * currentRate * Math.min(elapsed, schedule[0].days)) / 365;
  } else if (product.couponTiming === 'monthly') {
    accruedUsd = ((100 * currentRate) / 12) * ratio;
  } else if (product.capitalization === 'annual') {
    accruedUsd = base * currentRate * ratio;
  } else {
    accruedUsd = 100 * currentRate * ratio;
  }

  const accrued = round2(accruedUsd);
  const value = round2(matured ? (product.capitalization === 'annual' ? base : product.termMonths === 3 ? grossAtMaturity : 100) : base + accrued);
  const interestToDate = round2(matured ? grossAtMaturity - 100 : base - 100 + accrued + couponsPaid);

  const fee = earlyRedemptionFee(type, purchase);
  const interest = Math.max(0, base - 100 + accrued);
  const effectiveFee = current === 0 ? Math.min(fee, interest) : fee;
  const earlyTax = INTEREST_TAX * Math.max(0, interest - effectiveFee);
  let netIfRedeemed = round2(base + accrued - effectiveFee - earlyTax);
  if (matured) {
    netIfRedeemed = round2(grossAtMaturity - INTEREST_TAX * Math.max(0, grossAtMaturity - 100));
  }
  if (type === 'OTS' && !matured) {
    netIfRedeemed = 100;
  }

  const grossMaturity = round2(grossAtMaturity);
  const netAtMaturity = round2(grossMaturity - INTEREST_TAX * Math.max(0, grossMaturity - 100));

  return {
    seriesCode,
    type,
    date: toIso(asOf),
    purchaseDate: toIso(purchase),
    quantity: qty,
    base: round2(matured ? (product.capitalization === 'annual' ? base : 100) : base),
    accrued,
    value,
    couponsPaid: round2(couponsPaid),
    interestToDate,
    currentRate,
    currentPeriod: schedule[current],
    maturity: toIso(maturity),
    grossAtMaturity: grossMaturity,
    netAtMaturity,
    netIfRedeemed,
    fee,
    totalValue: round2(value * qty),
    totalAccrued: round2(accrued * qty),
    schedule,
  };
}

export function valueIzPosition(
  code: string,
  asOf: string | Date,
  quantity: number,
  settings: BondSettings,
  table: IzIndexationTable | null,
): RetailValuation | null {
  const date = parseDate(asOf);
  if (!date) return null;
  const v = valueIz(code, date, settings, table);
  if (!v) return null;

  const maturity = v.maturity ? parseDate(v.maturity) : null;
  const grossAtMaturity = round2(v.nominal);
  return {
    seriesCode: code.toUpperCase(),
    type: 'IZ',
    date: toIso(date),
    purchaseDate: '',
    quantity,
    base: round2(v.nominal),
    accrued: v.accrued,
    value: v.dirtyValue,
    couponsPaid: 0,
    interestToDate: v.accrued,
    currentRate: v.currentRate,
    currentPeriod: {
      index: 0,
      start: v.dateUsed,
      end: v.dateUsed,
      rate: v.currentRate,
      estimated: v.source === 'computed',
      days: 1,
    },
    maturity: v.maturity ?? '',
    grossAtMaturity,
    netAtMaturity: grossAtMaturity,
    netIfRedeemed: v.dirtyValue,
    fee: 0,
    totalValue: round2(v.dirtyValue * quantity),
    totalAccrued: round2(v.accrued * quantity),
    schedule: [],
    iz: {
      nominal: v.nominal,
      cleanPrice: v.cleanPrice,
      accrued: v.accrued,
      si: v.si,
      source: v.source,
    },
  };
}

export interface PositionValuationInput {
  position: BondPosition;
  record: SeriesRecord | null;
  asOf: string | Date;
  settings: BondSettings;
  izTable: IzIndexationTable | null;
}

export function valuePosition(input: PositionValuationInput): PositionValuation | null {
  const { position, record, asOf, settings, izTable } = input;
  const type = position.type;

  const lots: Array<LotValuation & { cost: number; gain: number; gainPct: number }> = [];
  let quantity = 0;
  let cost = 0;
  let totalValue = 0;
  let totalAccrued = 0;
  let totalCoupons = 0;
  let totalInterest = 0;
  let grossAtMaturity = 0;
  let netAtMaturity = 0;
  let netIfRedeemed = 0;
  let weightRate = 0;
  let weightValue = 0;

  for (const lot of position.lots) {
    if (!lot.quantity) continue;
    let lotValuation: RetailValuation | null = null;

    if (type === 'IZ') {
      lotValuation = valueIzPosition(position.seriesCode, asOf, lot.quantity, settings, izTable);
    } else if (record) {
      lotValuation = valueRetail(
        position.seriesCode,
        record,
        lot.date,
        asOf,
        lot.quantity,
        settings,
      );
    }
    if (!lotValuation) continue;

    const lotCost = lot.cost ?? lot.quantity * 100;
    const gain = round2(lotValuation.totalValue + lotValuation.couponsPaid * lot.quantity - lotCost);
    const gainPct = lotCost > 0 ? gain / lotCost : 0;

    lots.push({
      ...lotValuation,
      purchaseDate: lot.date,
      cost: lotCost,
      gain,
      gainPct,
    });

    quantity += lot.quantity;
    cost += lotCost;
    totalValue += lotValuation.totalValue;
    totalAccrued += lotValuation.totalAccrued;
    totalCoupons += lotValuation.couponsPaid * lot.quantity;
    totalInterest += lotValuation.interestToDate * lot.quantity;
    grossAtMaturity += lotValuation.grossAtMaturity * lot.quantity;
    netAtMaturity += lotValuation.netAtMaturity * lot.quantity;
    netIfRedeemed += lotValuation.netIfRedeemed * lot.quantity;
    weightRate += lotValuation.currentRate * lotValuation.totalValue;
    weightValue += lotValuation.totalValue;
  }

  if (!lots.length) return null;

  const first = lots[0];
  const weightedRate = weightValue > 0 ? weightRate / weightValue : first.currentRate;
  const nextEvent = nextEventFor(first, asOf);

  return {
    ...first,
    position,
    quantity,
    totalValue: round2(totalValue),
    totalAccrued: round2(totalAccrued),
    base: first.base,
    currentRate: weightedRate,
    currentRateWeighted: weightedRate,
    couponsPaid: round2(totalCoupons),
    interestToDate: round2(totalInterest),
    grossAtMaturity: round2(grossAtMaturity),
    netAtMaturity: round2(netAtMaturity),
    netIfRedeemed: round2(netIfRedeemed),
    costForPosition: round2(cost),
    gainForPosition: round2(totalValue + totalCoupons - cost),
    lots,
    nextEvent,
  } as PositionValuation;
}

function nextEventFor(lot: LotValuation, asOfInput: string | Date): PositionValuation['nextEvent'] {
  const asOf = parseDate(asOfInput);
  if (!asOf) return undefined;
  const maturity = parseDate(lot.maturity);
  if (!maturity || asOf.getTime() >= maturity.getTime()) return undefined;

  const periodEnd = parseDate(lot.currentPeriod.end);
  if (lot.type === 'IZ') {
    return undefined;
  }
  if (lot.type === 'ROR' || lot.type === 'DOR') {
    return {
      date: lot.currentPeriod.end,
      label: 'monthly coupon',
      amount: round2((100 * lot.currentPeriod.rate) / 12),
    };
  }
  if (lot.type === 'COI') {
    return { date: lot.currentPeriod.end, label: 'annual coupon', amount: round2(100 * lot.currentPeriod.rate) };
  }
  if (periodEnd && lot.type === 'OTS') {
    return { date: lot.maturity, label: 'redemption + interest', amount: lot.grossAtMaturity };
  }
  return { date: lot.maturity, label: 'bond redemption', amount: lot.grossAtMaturity };
}

export function valuePath(
  seriesCode: string,
  record: SeriesRecord | null,
  type: BondType,
  purchaseDate: string | Date,
  from: string | Date,
  to: string | Date,
  settings: BondSettings,
  izTable: IzIndexationTable | null,
  steps = 60,
): Array<{ date: string; value: number }> {
  const start = parseDate(from);
  const end = parseDate(to);
  if (!start || !end || end.getTime() <= start.getTime()) return [];
  const points: Array<{ date: string; value: number }> = [];
  const totalDays = daysBetween(start, end);
  for (let i = 0; i <= steps; i++) {
    const date = new Date(start.getTime() + Math.round((totalDays * i) / steps) * 86_400_000);
    let value = 0;
    if (type === 'IZ') {
      const v = valueIzPosition(seriesCode, date, 1, settings, izTable);
      value = v?.value ?? 0;
    } else if (record) {
      const v = valueRetail(seriesCode, record, purchaseDate, date, 1, settings);
      value = v?.value ?? 0;
    }
    points.push({ date: toIso(date), value });
  }
  return points;
}

export function lotFromHolding(
  date: string | Date | null | undefined,
  quantity: number,
  cost?: number,
): LotInput | null {
  const d = parseDate(date);
  if (!d || !(quantity > 0)) return null;
  return { date: toIso(d), quantity, cost };
}

export { seriesCodeFromSymbol };
