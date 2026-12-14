import type { BondType, CatalystQuote, IzIndexationTable, LiveOffer } from './types';
import { RETAIL_TYPES } from './types';
import { PRODUCTS } from './products';
import { DEFAULT_SETTINGS } from './types';

export const OFFER_BASE = 'https://www.obligacjeskarbowe.pl/oferta/';
export const IZ_TABLE_URL = 'https://www.gov.pl/web/finanse/wspolczynniki-indeksacji2';
export const CATALYST_QUOTES_URL =
  'https://gpwcatalyst.pl/notowania-obligacji-obligacje-skarbowe';

export const STORAGE_KEYS = {
  settings: 'settings.v1',
  offers: 'live.offers.v1',
  iz: 'live.iz.v1',
  catalyst: 'live.catalyst.v1',
  feed: 'catalog.feed.v1',
  lastQuotePush: 'quotes.last-push.v1',
  historyMarkers: 'quotes.history-markers.v1',
} as const;

export interface NetworkLike {
  request(request: {
    url: string;
    method?: 'GET';
    headers?: Record<string, string>;
    timeoutSecs?: number;
  }): Promise<{ status: number; body: string; headers?: Record<string, string> }>;
}

export interface StorageLike {
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<void>;
}

export interface LoggerLike {
  info(message: string): void;
  warn(message: string): void;
  error(message: string): void;
}

const ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  oacute: 'ó',
  ouml: 'ö',
  aacute: 'á',
  eacute: 'é',
  ndash: '–',
  mdash: '—',
  hellip: '…',
  zł: 'zł',
};

export function decodeEntities(text: string): string {
  return text
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(Number(dec)))
    .replace(/&([a-z]+);/gi, (match, name) => ENTITIES[name.toLowerCase()] ?? match);
}

export function htmlToLines(html: string): string[] {
  const stripped = html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|tr|h[1-6]|section|table)>/gi, '\n')
    .replace(/<[^>]+>/g, '\n');
  return decodeEntities(stripped)
    .replace(/\u00a0/g, ' ')
    .split('\n')
    .map((line) => line.replace(/\s+/g, ' ').trim())
    .filter(Boolean);
}

function field(text: string, label: string): string | null {
  const escaped = label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = text.match(new RegExp(`${escaped}:?\\s*\\|\\s*([^|]+)`, 'i'));
  return match ? match[1].trim() : null;
}

function parseNumber(text: string | null): number | null {
  if (!text) return null;
  const match = text.replace(/\s/g, '').replace(',', '.').match(/-?\d+(?:\.\d+)?/);
  if (!match) return null;
  const value = Number(match[0]);
  return Number.isFinite(value) ? value : null;
}

function parsePercent(text: string | null): number | null {
  const value = parseNumber(text);
  return value == null ? null : value / 100;
}

function parseDateRange(text: string | null): [string | null, string | null] {
  if (!text) return [null, null];
  const m = text.match(/(\d{2})\.(\d{2})\.(\d{4})\s*[-–]\s*(\d{2})\.(\d{2})\.(\d{4})/);
  if (!m) return [null, null];
  return [`${m[3]}-${m[2]}-${m[1]}`, `${m[6]}-${m[5]}-${m[4]}`];
}

const PAGE_FOR_TYPE: Record<Exclude<BondType, 'IZ'>, string> = {
  OTS: PRODUCTS.OTS.slug,
  ROR: PRODUCTS.ROR.slug,
  DOR: PRODUCTS.DOR.slug,
  TOS: PRODUCTS.TOS.slug,
  COI: PRODUCTS.COI.slug,
  EDO: PRODUCTS.EDO.slug,
  ROS: PRODUCTS.ROS.slug,
  ROD: PRODUCTS.ROD.slug,
};

export function parseOfferHtml(
  html: string,
  type: BondType,
  sourceUrl: string,
  fetchedAt: string,
): LiveOffer {
  const lines = htmlToLines(html);
  const end = lines.findIndex((line) => /^Charakterystyka obligacji$/i.test(line));
  const text = (end > 0 ? lines.slice(0, end) : lines).join(' | ');

  const series = text.match(/Seria\s*\|\s*([A-Z]{3}\d{4})/)?.[1] ?? null;
  const rateText = field(text, 'Oprocentowanie') ?? '';
  const rateBlock = lines.slice(0, 12).join(' | ');
  const firstMatch = rateText.match(/(\d+(?:[.,]\d+)?)\s*%/);
  const firstRate = firstMatch ? parsePercent(firstMatch[1]) : null;

  let margin: number | null = null;
  const marginMatch =
    text.match(/mar[zż]a\s*(\d+(?:[.,]\d+)?)\s*%/i) ??
    rateText.match(/mar[zż]a\s*(\d+(?:[.,]\d+)?)\s*%/i) ??
    rateBlock.match(/mar[zż]a\s*(\d+(?:[.,]\d+)?)\s*%/i);
  if (marginMatch) margin = parsePercent(marginMatch[1]);
  const nbpMatch =
    text.match(/NBP\s*\+\s*(\d+(?:[.,]\d+)?)\s*%/i) ??
    rateBlock.match(/NBP\s*\+\s*(\d+(?:[.,]\d+)?)\s*%/i);
  if (nbpMatch) margin = parsePercent(nbpMatch[1]);

  const [saleStart, saleEnd] = parseDateRange(field(text, 'Sprzedaż'));
  const [periodStart, periodEnd] = parseDateRange(field(text, 'Okres oprocentowania'));

  const exchangePrice = parseNumber(field(text, 'Cena zamiany jednej obligacji'));
  const issuePrice = parseNumber(field(text, 'Cena sprzedaży jednej obligacji'));

  const offer: LiveOffer = {
    series: series ?? '',
    type,
    firstRate,
    margin,
    exchangePrice,
    saleStart,
    saleEnd,
    periodStart,
    periodEnd,
    fetchedAt,
    sourceUrl,
  };
  if (!series) offer.error = 'Could not read the series code from the offer page.';
  else if (firstRate == null) offer.error = 'Could not read the interest rate from the offer page.';
  else if (saleStart == null) offer.error = 'Could not read the sale window from the offer page.';
  else if (issuePrice == null) offer.error = 'Could not read the issue price from the offer page.';
  return offer;
}

export interface OffersResult {
  fetchedAt: string;
  offers: Record<string, LiveOffer>;
  errors: string[];
}

export async function fetchOffers(
  network: NetworkLike,
  logger?: LoggerLike,
): Promise<OffersResult> {
  const fetchedAt = new Date().toISOString();
  const offers: Record<string, LiveOffer> = {};
  const errors: string[] = [];

  await Promise.all(
    RETAIL_TYPES.filter((type): type is Exclude<BondType, 'IZ'> => type !== 'IZ').map(
      async (type) => {
        const url = `${OFFER_BASE}${PAGE_FOR_TYPE[type]}`;
        try {
          const response = await network.request({
            url,
            method: 'GET',
            headers: { Accept: 'text/html,application/xhtml+xml' },
            timeoutSecs: 25,
          });
          if (response.status !== 200) throw new Error(`HTTP ${response.status}`);
          const offer = parseOfferHtml(response.body, type, url, fetchedAt);
          offers[offer.series || `${type}-error`] = offer;
          if (offer.error) errors.push(`${type}: ${offer.error}`);
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          errors.push(`${type}: ${message}`);
          logger?.warn(`Could not fetch the ${type} offer: ${message}`);
        }
      },
    ),
  );

  return { fetchedAt, offers, errors };
}

export function parseIndexationHtml(html: string, fetchedAt: string): IzIndexationTable {
  const tables = [...html.matchAll(/<table[\s\S]*?<\/table>/gi)].map((m) => m[0]);
  const days: IzIndexationTable['days'] = {};
  const seriesSet = new Set<string>();

  for (const table of tables) {
    const headerText = decodeEntities(table.match(/<thead[\s\S]*?<\/thead>/i)?.[0] ?? table);
    for (const code of headerText.match(/IZ\d{4}/g) ?? []) seriesSet.add(code);
    for (const code of table.match(/IZ\d{4}/g) ?? []) seriesSet.add(code);
  }
  const series = [...seriesSet].sort();

  for (const table of tables) {
    if (!series.length) continue;
    const rows = [...table.matchAll(/<tr[\s\S]*?<\/tr>/gi)].map((m) => m[0]);
    for (const row of rows) {
      const cells = [...row.matchAll(/<t[hd][\s\S]*?<\/t[hd]>/gi)].map((m) =>
        decodeEntities(m[0].replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim(),
      );
      if (!cells.length) continue;

      for (let i = 0; i < cells.length; i++) {
        const dateMatch = cells[i].match(/^(\d{2})\.(\d{2})\.(\d{4})$/);
        if (!dateMatch) continue;
        const iso = `${dateMatch[3]}-${dateMatch[2]}-${dateMatch[1]}`;
        let cursor = i + 1;
        for (const code of series) {
          const si = parseNumber(cells[cursor]);
          const accrued = parseNumber(cells[cursor + 1]);
          cursor += 2;
          if (si == null || accrued == null) continue;
          const entry = (days[iso] ??= {});
          entry[code] = { si, accrued };
          i = cursor - 1;
        }
      }
    }
  }

  return {
    fetchedAt,
    source: IZ_TABLE_URL,
    days,
  };
}

export async function fetchIzTable(network: NetworkLike): Promise<IzIndexationTable> {
  const response = await network.request({
    url: IZ_TABLE_URL,
    method: 'GET',
    headers: { Accept: 'text/html,application/xhtml+xml' },
    timeoutSecs: 25,
  });
  if (response.status !== 200) throw new Error(`HTTP ${response.status}`);
  return parseIndexationHtml(response.body, new Date().toISOString());
}

export interface CatalystResult {
  fetchedAt: string;
  prices: Record<string, CatalystQuote>;
}

export function parseCatalystQuotes(html: string, fetchedAt: string): CatalystResult {
  const prices: Record<string, CatalystQuote> = {};
  const rows = [...html.matchAll(/<tr[\s\S]*?<\/tr>/gi)].map((m) => m[0]);

  for (const row of rows) {
    const cells = [...row.matchAll(/<td[\s\S]*?<\/td>/gi)].map((m) =>
      decodeEntities(m[0].replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim(),
    );
    if (cells.length < 12) continue;

    const marketIndex = cells.findIndex((cell) => /^(GPW|BS)\s*RR$/i.test(cell));
    if (marketIndex < 1) continue;

    const seriesCode = cells[marketIndex - 1]?.match(/^([A-Z]{2,4}\d{4})$/)?.[1];
    if (!seriesCode) continue;

    const timeIndex = cells.findIndex(
      (cell, index) => index > marketIndex && /^\d{2}:\d{2}:\d{2}$/.test(cell),
    );
    if (timeIndex < 0 || timeIndex + 2 >= cells.length) continue;

    const price = parseNumber(cells[timeIndex + 2]);
    if (price == null || price <= 0 || price > 500) continue;

    const market = /^GPW/i.test(cells[marketIndex]) ? 'GPW RR' : 'BS RR';
    const existing = prices[seriesCode];
    if (existing && existing.market === 'GPW RR' && market === 'BS RR') continue;
    prices[seriesCode] = { price, market, time: cells[timeIndex] };
  }

  return { fetchedAt, prices };
}

export async function fetchCatalystQuotes(network: NetworkLike): Promise<CatalystResult> {
  const response = await network.request({
    url: CATALYST_QUOTES_URL,
    method: 'GET',
    headers: { Accept: 'text/html,application/xhtml+xml' },
    timeoutSecs: 25,
  });
  if (response.status !== 200) throw new Error(`HTTP ${response.status}`);
  return parseCatalystQuotes(response.body, new Date().toISOString());
}

export async function loadJson<T>(storage: StorageLike, key: string): Promise<T | null> {
  try {
    const raw = await storage.get(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

export async function saveJson(storage: StorageLike, key: string, value: unknown): Promise<void> {
  try {
    await storage.set(key, JSON.stringify(value));
  } catch {

  }
}

export function settingsWithDefaults(raw: unknown): typeof DEFAULT_SETTINGS {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_SETTINGS };
  const value = raw as Partial<typeof DEFAULT_SETTINGS>;
  return {
    ...DEFAULT_SETTINGS,
    ...value,
    izPrices: { ...DEFAULT_SETTINGS.izPrices, ...(value.izPrices ?? {}) },
  };
}
