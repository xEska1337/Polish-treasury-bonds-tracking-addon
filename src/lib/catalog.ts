import rawCatalog from './data/retail-series.json';
import type { BondType, LiveOffer, SeriesCatalog, SeriesRecord, SeriesView } from './types';
import { PRODUCTS, seriesSortKey } from './products';

export const CATALOG = rawCatalog as unknown as SeriesCatalog;


let remoteSeries: Record<string, SeriesRecord> = {};
let remoteGeneratedAt: string | null = null;

export function setRemoteArchive(
  series: Record<string, SeriesRecord> | null,
  generatedAt: string | null,
): void {
  remoteSeries = series ?? {};
  remoteGeneratedAt = generatedAt;
}

export function remoteSeriesCount(): number {
  return Object.keys(remoteSeries).length;
}

export function effectiveGeneratedAt(): string {
  if (!remoteGeneratedAt) return CATALOG.meta.generatedAt;
  return Date.parse(remoteGeneratedAt) > Date.parse(CATALOG.meta.generatedAt)
    ? remoteGeneratedAt
    : CATALOG.meta.generatedAt;
}

export function effectiveSeriesCount(): number {
  return new Set([...Object.keys(CATALOG.series), ...Object.keys(remoteSeries)]).size;
}

export function baseRecord(code: string): SeriesRecord | null {
  const c = code.toUpperCase();
  return remoteSeries[c] ?? CATALOG.series[c] ?? null;
}

export function resolveRecord(
  code: string,
  offers: Record<string, LiveOffer> | null | undefined,
): SeriesRecord | null {
  const c = code.toUpperCase();
  const base = remoteSeries[c] ?? CATALOG.series[c] ?? null;
  const live = offers?.[c] ?? null;
  if (!base && !live) return null;

  const type = (live?.type ?? base?.t ?? c.slice(0, 3)) as BondType;
  if (!base) {
    return {
      t: type,
      isin: undefined,
      s: live?.saleStart ?? undefined,
      e: live?.saleEnd ?? undefined,
      ip: 100,
      cp: live?.exchangePrice ?? undefined,
      r: [live?.firstRate ?? null],
      m: live?.margin ?? undefined,
    };
  }

  const r = [...base.r];
  if (live?.firstRate != null) r[0] = live.firstRate;

  return {
    ...base,
    t: type,
    s: live?.saleStart ?? base.s,
    e: live?.saleEnd ?? base.e,
    cp: live?.exchangePrice ?? base.cp,
    r,
    m: live?.margin ?? base.m,
  };
}

export function allSeriesCodes(
  offers: Record<string, LiveOffer> | null | undefined,
  type?: BondType,
): string[] {
  const codes = new Set<string>([...Object.keys(CATALOG.series), ...Object.keys(remoteSeries)]);
  if (offers) {
    for (const [code, offer] of Object.entries(offers)) {
      if (!offer.error) codes.add(code);
    }
  }
  return [...codes]
    .filter((code) => (type ? code.startsWith(type) : true))
    .sort((a, b) => seriesSortKey(b).localeCompare(seriesSortKey(a)));
}

export function searchSeriesCodes(
  offers: Record<string, LiveOffer> | null | undefined,
  type: BondType | undefined,
  query: string,
  limit = 300,
): string[] {
  const q = query.trim().toUpperCase();
  return allSeriesCodes(offers, type)
    .filter((code) => (q ? code.includes(q) : true))
    .slice(0, limit);
}

export function seriesViews(
  offers: Record<string, LiveOffer> | null | undefined,
  type?: BondType,
  limit = 40,
): SeriesView[] {
  return allSeriesCodes(offers, type)
    .slice(0, limit)
    .map((code) => {
      const record = resolveRecord(code, offers);
      if (!record) return null;
      return {
        code,
        record,
        previewOnly: Boolean(offers?.[code] && !CATALOG.series[code]),
      } satisfies SeriesView;
    })
    .filter((v): v is SeriesView => v !== null);
}

export function latestSeriesCode(
  type: BondType,
  offers: Record<string, LiveOffer> | null | undefined,
): string | null {
  if (offers) {
    const live = Object.values(offers)
      .filter((o) => o.type === type && !o.error && o.series)
      .sort((a, b) => (a.saleEnd ?? '').localeCompare(b.saleEnd ?? ''))
      .reverse();
    if (live.length) return live[0].series;
  }
  const codes = allSeriesCodes(null, type);
  return codes[0] ?? null;
}

export function datasetAgeDays(): number {
  const generated = Date.parse(effectiveGeneratedAt());
  if (!Number.isFinite(generated)) return 0;
  return Math.max(0, Math.floor((Date.now() - generated) / 86_400_000));
}

export function isDatasetStale(thresholdDays = 90): boolean {
  return datasetAgeDays() > thresholdDays;
}

export function seriesTermYears(type: BondType): number {
  if (type === 'IZ') return 0;
  return PRODUCTS[type].termYears;
}

export function publishedRates(record: SeriesRecord): Array<number | null> {
  const expected = Math.round((record.t === 'IZ' ? 0 : PRODUCTS[record.t].termMonths) /
    (record.t === 'OTS' ? 3 : record.t === 'ROR' || record.t === 'DOR' ? 1 : 12));
  const rates = [...record.r];
  while (rates.length < expected) rates.push(null);
  return rates;
}
