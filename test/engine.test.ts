import { readFileSync } from 'node:fs';
import { valueRetail, valueIzPosition, round2 } from '../src/lib/engine';
import { seriesCodeFromSymbol, earlyRedemptionFee } from '../src/lib/products';
import { parseDate, addYears, daysBetween } from '../src/lib/dates';
import { valueIz, indexationFactor } from '../src/lib/iz';
import { parseOfferHtml, parseIndexationHtml, parseCatalystQuotes } from '../src/lib/live';
import {
  resolveRecord,
  searchSeriesCodes,
  latestSeriesCode,
  setRemoteArchive,
  effectiveGeneratedAt,
  effectiveSeriesCount,
  allSeriesCodes,
} from '../src/lib/catalog';
import { parseArchiveFeed } from '../src/lib/feed';
import { valuePath } from '../src/lib/engine';
import type { LiveOffer } from '../src/lib/types';
import type { BondSettings, IzIndexationTable, SeriesRecord } from '../src/lib/types';
import { DEFAULT_SETTINGS } from '../src/lib/types';

const settings: BondSettings = { ...DEFAULT_SETTINGS, inflation: 0.03, nbp: 0.0375 };

let pass = 0;
const failures: string[] = [];

function check(name: string, actual: unknown, expected: unknown, tolerance = 0.011) {
  const a = typeof actual === 'number' ? actual : NaN;
  const e = typeof expected === 'number' ? expected : NaN;
  const ok = Number.isFinite(a) && Math.abs(a - e) <= tolerance;
  if (ok) pass++;
  else failures.push(`${name}: expected ${expected}, got ${actual}`);
}

function assert(name: string, condition: boolean, detail = '') {
  if (condition) pass++;
  else failures.push(`${name}${detail ? `: ${detail}` : ''}`);
}

const EDO1236: SeriesRecord = { t: 'EDO', s: '2026-12-01', e: '2026-12-31', ip: 100, cp: 99.9, r: [0.0535], m: 0.02 };
const EDO0935: SeriesRecord = { t: 'EDO', s: '2025-09-01', e: '2025-09-30', ip: 100, cp: 99.9, r: [0.06, 0.05], m: 0.02 };
const EDO0524: SeriesRecord = { t: 'EDO', s: '2014-05-01', e: '2014-05-31', ip: 100, r: [0.04, 0.015], m: 0.02 };
const COI1130: SeriesRecord = { t: 'COI', s: '2026-11-01', e: '2026-11-30', ip: 100, cp: 99.9, r: [0.0475], m: 0.015 };
const TOS0929: SeriesRecord = { t: 'TOS', s: '2026-09-01', e: '2026-09-30', ip: 100, cp: 99.9, r: [0.044] };
const ROR1227: SeriesRecord = { t: 'ROR', s: '2026-12-01', e: '2026-12-31', ip: 100, cp: 99.9, r: [0.04], m: 0 };
const OTS0327: SeriesRecord = { t: 'OTS', s: '2026-12-01', e: '2026-12-31', ip: 100, cp: 100, r: [0.02] };

// 1. EDO bought at the start of the December issue.
const edoNew = valueRetail('EDO1236', EDO1236, '2026-12-01', '2026-12-14', 10, settings)!;
check('EDO1236 value per bond', edoNew.value, 100.19);
check('EDO1236 accrued interest per bond', edoNew.accrued, 0.19);
check('EDO1236 current rate', edoNew.currentRate, 0.0535);
check('EDO1236 position value', edoNew.totalValue, 1001.9);
assert('EDO1236 maturity', edoNew.maturity === '2036-12-01', edoNew.maturity);

// 2. EDO bought in September 2025, second (5%) period.
const edoSecond = valueRetail('EDO0935', EDO0935, '2025-09-01', '2026-12-14', 1, settings)!;
check('EDO0935 capitalised base', edoSecond.base, 106);
check('EDO0935 accrued interest', edoSecond.accrued, 1.51);
check('EDO0935 value', edoSecond.value, 107.51);
check('EDO0935 current rate', edoSecond.currentRate, 0.05);

// 3. EDO early redemption example from the MF page (101.75 zł).
const edoEarly = valueRetail('EDO0524', EDO0524, '2014-05-10', '2015-06-16', 1, settings)!;
check('EDO0524 total interest', edoEarly.interestToDate, 4.16);
check('EDO0524 early redemption net', edoEarly.netIfRedeemed, 101.75, 0.02);

// 4. COI: annual coupon, no capitalization.
const coi = valueRetail('COI1130', COI1130, '2026-11-01', '2026-12-14', 25, settings)!;
check('COI1130 accrued interest', coi.accrued, 0.56);
check('COI1130 wartosc', coi.value, 100.56);
check('COI1130 position value', coi.totalValue, 2514);

// 5. TOS: fixed rate, annual capitalization, 3 years.
const tos = valueRetail('TOS0929', TOS0929, '2026-09-01', '2026-12-14', 1, settings)!;
check('TOS0929 accrued interest', tos.accrued, 1.25);
check('TOS0929 redemption value', tos.grossAtMaturity, 113.79);

// 6. ROR: monthly coupon, accrued within the first month.
const ror = valueRetail('ROR1227', ROR1227, '2026-12-01', '2026-12-14', 1, settings)!;
check('ROR1227 accrued interest', ror.accrued, 0.14);
check('ROR1227 monthly coupon', round2((100 * 0.04) / 12), 0.33);
check('ROR1227 current rate', ror.currentRate, 0.04);

// 7. OTS: single 3-month period, ACT/365.
const ots = valueRetail('OTS0327', OTS0327, '2026-12-01', '2026-12-14', 1, settings)!;
check('OTS0327 accrued interest', ots.accrued, 0.07);
check('OTS0327 redemption', ots.grossAtMaturity, 100.49);
check('OTS0327 no fee', ots.fee, 0);

// 8. Maturity clamping and future purchase date.
const afterMaturity = valueRetail('EDO1236', EDO1236, '2026-12-01', '2040-01-01', 1, settings)!;
check('EDO1236 after maturity = redemption value', afterMaturity.value, afterMaturity.grossAtMaturity);

// 9. Symbol parsing.
const cases: Array<[string, string | null]> = [
  ['EDO1236', 'EDO1236'],
  ['edo-1236', 'EDO1236'],
  ['EDO-140335', 'EDO0335'],
  ['COI 1130', 'COI1130'],
  ['IZ0831', 'IZ0831'],
  ['IZ-0836', 'IZ0836'],
  ['PKN', null],
];
for (const [input, expected] of cases) {
  assert(`symbol ${input}`, seriesCodeFromSymbol(input) === expected, String(seriesCodeFromSymbol(input)));
}

// 10. Early redemption fees depend on the purchase date.
assert('EDO fee before 09.2024', earlyRedemptionFee('EDO', '2024-08-31') === 2);
assert('EDO fee from 09.2024', earlyRedemptionFee('EDO', '2024-09-01') === 3);
assert('COI fee', earlyRedemptionFee('COI', '2025-01-01') === 2);
assert('TOS fee', earlyRedemptionFee('TOS', '2025-01-01') === 1);

// 11. IZ from the published daily table.
const table: IzIndexationTable = {
  fetchedAt: '2026-12-14T10:00:00Z',
  source: 'test',
  days: {
    '2026-12-14': {
      IZ0831: { si: 1.08573, accrued: 5.65 },
      IZ0836: { si: 1.11508, accrued: 6.51 },
    },
  },
};
const iz = valueIzPosition('IZ0831', '2026-12-14', 10, settings, table)!;
check('IZ0831 nominal', iz.iz!.nominal, 1085.73);
check('IZ0831 value per bond', iz.value, 1091.38);
check('IZ0831 position value', iz.totalValue, 10913.8);
assert('IZ0831 source', iz.iz!.source === 'indexation-table');

// 12. IZ computed offline (no table) gives a plausible indexation factor.
const si = indexationFactor('IZ0831', parseDate('2026-12-14')!, 0.03)!;
assert('IZ0831 indexation factor offline', si > 1.05 && si < 1.12, String(si));
const izComputed = valueIz('IZ0831', parseDate('2026-12-14')!, settings, null)!;
assert('IZ0831 valuation offline', izComputed.dirtyValue > 1050 && izComputed.dirtyValue < 1150, String(izComputed.dirtyValue));

// 13. Date helpers.
assert('addYears 29 Feb', addYears(new Date(2024, 1, 29), 1).getDate() === 28);
assert('daysBetween', daysBetween(new Date(2026, 0, 1), new Date(2026, 0, 31)) === 30);

// 14. 10-year projection compounds the current period rate (inflation assumption).
const projected = valueRetail('EDO1236', EDO1236, '2026-12-01', '2026-12-14', 1, settings)!;
const expectedProjection = 100 * Math.pow(1 + 0.0535, 1) * Math.pow(1 + 0.02 + 0.03, 9);
check('EDO1236 redemption projection', projected.grossAtMaturity, expectedProjection, 0.5);


// 15. Live offer parser against fixtures taken from obligacjeskarbowe.pl.
const offersFixture = JSON.parse(readFileSync('test/fixtures/offers.json', 'utf8')) as Record<string, string>;
const expected: Record<string, { series: string; rate: number; margin: number | null; cp: number | null }> = {
  OTS: { series: 'OTS0327', rate: 0.02, margin: null, cp: 100 },
  ROR: { series: 'ROR1227', rate: 0.04, margin: 0, cp: 99.9 },
  DOR: { series: 'DOR1228', rate: 0.0415, margin: null, cp: 99.9 },
  TOS: { series: 'TOS1229', rate: 0.044, margin: null, cp: 99.9 },
  COI: { series: 'COI1230', rate: 0.0475, margin: 0.015, cp: 99.9 },
  EDO: { series: 'EDO1236', rate: 0.0535, margin: 0.02, cp: 99.9 },
  ROS: { series: 'ROS1232', rate: 0.05, margin: 0.02, cp: null },
  ROD: { series: 'ROD1238', rate: 0.056, margin: 0.025, cp: null },
};
for (const [type, want] of Object.entries(expected)) {
  const html = offersFixture[type];
  assert(`fixture ${type}`, Boolean(html), 'missing file');
  if (!html) continue;
  const offer = parseOfferHtml(html, type as never, 'https://example.test', '2026-12-14T00:00:00Z');
  assert(`offer ${type} series`, offer.series === want.series, offer.series);
  check(`offer ${type} rate`, offer.firstRate, want.rate, 0.0001);
  if (want.margin == null) assert(`offer ${type} margin`, offer.margin == null, String(offer.margin));
  else check(`offer ${type} margin`, offer.margin, want.margin, 0.0001);
  if (want.cp == null) assert(`offer ${type} exchange price`, offer.exchangePrice == null, String(offer.exchangePrice));
  else check(`offer ${type} exchange price`, offer.exchangePrice, want.cp, 0.001);
  const saleEnd = type === 'TOS' ? '2026-12-30' : '2026-12-31';
  assert(`offer ${type} sale`, offer.saleStart === '2026-12-01' && offer.saleEnd === saleEnd, `${offer.saleStart}..${offer.saleEnd}`);
  assert(`offer ${type} no error`, !offer.error, offer.error);
}

// 16. IZ indexation table parser.
const izHtml = readFileSync('test/fixtures/iz-table.html', 'utf8');
const izTable = parseIndexationHtml(izHtml, '2026-12-14T00:00:00Z');
check('IZ table 01.12 IZ0831 SI', izTable.days['2026-12-01']?.IZ0831?.si, 1.08639, 0.000001);
check('IZ table 01.12 IZ0831 interest', izTable.days['2026-12-01']?.IZ0831?.accrued, 5.1, 0.001);
check('IZ table 02.12 IZ0836 indexation factor', izTable.days['2026-12-02']?.IZ0836?.si, 1.1156, 0.000001);


// 17. Catalyst quotes: last transaction price per IZ series.
const catalystHtml = readFileSync('test/fixtures/catalyst.html', 'utf8');
const catalyst = parseCatalystQuotes(catalystHtml, '2026-12-14T00:00:00Z');
check('Catalyst IZ0831 clean price', catalyst.prices.IZ0831?.price, 95.77, 0.001);
check('Catalyst IZ0836 clean price', catalyst.prices.IZ0836?.price, 87.59, 0.001);
assert('Catalyst prefers GPW market', catalyst.prices.IZ0831?.market === 'GPW RR', String(catalyst.prices.IZ0831?.market));
assert('Catalyst last trade time', catalyst.prices.IZ0831?.time === '13:43:40', String(catalyst.prices.IZ0831?.time));

// 18. An IZ series known only from the daily table (new issue, no bundled params).
const newIzTable: IzIndexationTable = {
  fetchedAt: '2026-12-14T10:00:00Z',
  source: 'test',
  days: { '2026-12-14': { IZ1029: { si: 1.021, accrued: 1.24 } } },
};
const newIz = valueIzPosition('IZ1029', '2026-12-14', 5, settings, newIzTable)!;
check('IZ1029 nominal from table', newIz.iz!.nominal, 1021);
check('IZ1029 value', newIz.value, 1022.24);
assert('IZ1029 no params without table', valueIz('IZ1029', parseDate('2026-12-14')!, settings, null) === null);


// 18. Early redemption fees: first period limited to accrued interest, later full.
const rorMonth2 = valueRetail('ROR1227', ROR1227, '2026-11-01', '2026-12-14', 1, settings)!;
assert('ROR second period: full fee', rorMonth2.fee === 0.5);
check('ROR after fee may fall below par', rorMonth2.netIfRedeemed, 99.63, 0.05);
const otsEarly = valueRetail('OTS0327', OTS0327, '2026-12-01', '2026-12-14', 1, settings)!;
check('OTS early redemption = 100', otsEarly.netIfRedeemed, 100);


// 19. Catalogue: live offer for a brand-new series and latest-series lookup.
const liveOffers: Record<string, LiveOffer> = {
  EDO0137: {
    series: 'EDO0137',
    type: 'EDO',
    firstRate: 0.05,
    margin: 0.02,
    exchangePrice: 99.9,
    saleStart: '2027-01-01',
    saleEnd: '2027-01-31',
    periodStart: '2027-01-01',
    periodEnd: '2028-01-01',
    fetchedAt: '2026-12-14T00:00:00Z',
    sourceUrl: 'test',
  },
};
const merged = resolveRecord('EDO0137', liveOffers)!;
check('new offer series: period 1 rate', merged.r[0], 0.05);
check('new offer series: margin', merged.m!, 0.02);
assert('new offer series: type', merged.t === 'EDO');
assert('latestSeriesCode picks the newest', latestSeriesCode('EDO', liveOffers) === 'EDO0137');
const liveMerged = resolveRecord('EDO1236', {
  ...liveOffers,
  EDO1236: { ...liveOffers.EDO0137, series: 'EDO1236' },
})!;
check('offer overrides series rate', liveMerged.r[0], 0.05);
assert('value path points', valuePath('EDO1236', EDO1236, 'EDO', '2026-12-01', '2026-12-01', '2036-12-01', settings, null, 24).length === 25);


// 20. Online series-archive feed merges new series and refreshes bundled series.
const bundledCount = effectiveSeriesCount();
setRemoteArchive(
  {
    EDO9939: { t: 'EDO', r: [0.055], m: 0.02, s: '2029-09-01', e: '2029-09-30' },
    EDO1236: { ...EDO1236, r: [0.077] },
  },
  '2029-09-15T00:00:00.000Z',
);
const remote = resolveRecord('EDO9939', {})!;
check('feed series rate', remote.r[0], 0.055);
assert('feed series in list', allSeriesCodes(null, 'EDO').includes('EDO9939'));
assert('feed generation date', effectiveGeneratedAt() === '2029-09-15T00:00:00.000Z');
const refreshedBundled = resolveRecord('EDO1236', {})!;
check('feed overrides bundled series rate', refreshedBundled.r[0], 0.077);
assert(
  'feed does not double count bundled series',
  effectiveSeriesCount() === bundledCount + 1,
  String(effectiveSeriesCount()),
);
const parsedFeed = parseArchiveFeed(
  JSON.stringify({
    meta: { generatedAt: '2029-09-15T00:00:00.000Z' },
    series: { EDO9939: { t: 'EDO', r: [0.055], m: 0.02 } },
  }),
);
assert('feed parser generatedAt', parsedFeed.generatedAt === '2029-09-15T00:00:00.000Z');
assert('feed parser series', Boolean(parsedFeed.series.EDO9939));
let rejected = false;
try {
  parseArchiveFeed('{"meta":{}}');
} catch {
  rejected = true;
}
assert('feed parser rejects invalid feed', rejected);
setRemoteArchive(null, null);


// 21. Search runs over every series before the display limit.
assert(
  'search finds an old series with All types',
  searchSeriesCodes({}, undefined, 'EDO1236').includes('EDO1236'),
  String(searchSeriesCodes({}, undefined, 'EDO1236').slice(0, 3)),
);
assert(
  'search is case-insensitive',
  searchSeriesCodes({}, undefined, 'edo1236').includes('EDO1236'),
);
assert(
  'search with no matches returns empty',
  searchSeriesCodes({}, undefined, 'ZZZ').length === 0,
);

console.log(`\n${pass} assertions passed, ${failures.length} failed`);
for (const failure of failures) console.log(`  ✗ ${failure}`);
if (failures.length) process.exitCode = 1;
