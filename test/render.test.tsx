import { renderToString } from 'react-dom/server';
import type { AddonContext } from '@wealthfolio/addon-sdk';
import { PortfolioPage } from '../src/pages/PortfolioPage';
import { OfferPage } from '../src/pages/OfferPage';
import { DataPage } from '../src/pages/DataPage';
import { CalculatorPage } from '../src/pages/CalculatorPage';
import { AddonApp } from '../src/AddonApp';
import { SeriesSheet } from '../src/components/SeriesSheet';
import { PositionSheet } from '../src/components/PositionSheet';
import { demoPositions } from '../src/lib/portfolio';
import { valuePosition } from '../src/lib/engine';
import { resolveRecord } from '../src/lib/catalog';
import { DEFAULT_SETTINGS } from '../src/lib/types';
import type { AddonData } from '../src/lib/app-context';
import { LocalizationProvider } from '../src/lib/localization';

const noop = () => undefined;
const asyncNoop = async () => undefined;

const ctx = {
  api: {
    query: { getClient: () => ({}) },
    storage: { get: async () => null, set: asyncNoop, delete: asyncNoop },
    toast: { success: noop, error: noop, warning: noop, info: noop },
    logger: { info: noop, warn: noop, error: noop, debug: noop, trace: noop },
    accounts: { getAll: async () => [] },
    portfolio: { getHoldings: async () => [], update: asyncNoop },
    quotes: { update: asyncNoop },
    network: { request: async () => ({ status: 200, body: '' }) },
  },
} as unknown as AddonContext;

const settings = { ...DEFAULT_SETTINGS, demoMode: true, inflation: 0.03 };
const positions = demoPositions();
const valuations = positions
  .map((position) =>
    valuePosition({
      position,
      record: position.type === 'IZ' ? null : resolveRecord(position.seriesCode, {}),
      asOf: '2026-12-14',
      settings,
      izTable: null,
    }),
  )
  .filter((value): value is NonNullable<typeof value> => value !== null);

const data: AddonData = {
  ctx,
  settings,
  effectiveSettings: settings,
  updateSettings: noop,
  offers: {},
  offersAt: '2026-12-14T10:00:00.000Z',
  izTable: null,
  izAt: null,
  catalyst: {},
  catalystAt: null,
  izPriceSources: {},
  feedUrl: 'https://raw.githubusercontent.com/example/repo/main/src/lib/data/retail-series.json',
  feed: null,
  feedError: null,
  catalystError: null,
  positions,
  valuations,
  scanErrors: [],
  liveErrors: [],
  accountsScanned: 1,
  refreshing: false,
  refreshLive: async () => undefined,
  rescan: async () => undefined,
  openSeries: noop,
  openCalculator: noop,
  openPosition: noop,
  isDemo: true,
};

let pass = 0;
const failures: string[] = [];

function render(name: string, element: React.ReactElement, expected: string[]) {
  try {
    const html = renderToString(element);
    for (const text of expected) {
      if (html.includes(text)) pass++;
      else failures.push(`${name}: brak tekstu "${text}"`);
    }
    if (html.length < 200) failures.push(`${name}: podejrzanie krótki HTML (${html.length})`);
  } catch (error) {
    failures.push(`${name}: wyjątek ${String(error)}`);
  }
}

render('PortfolioPage', <PortfolioPage data={data} />, [
  'Bond value',
  'EDO1236',
  'IZ0831',
  'Accrued interest',
  'Write valuations to Wealthfolio',
  'Automatic updates are off',
  'Backfill daily valuation history',
  'Automatic history backfill is off',
  'Wealthfolio builds the price chart from quotes',
]);

render('AddonApp shell', <AddonApp ctx={ctx} />, [
  'Polish Treasury Bonds',
  'Szymon Kaczmarek',
  'GitHub repository',
  'Version 1.0.13',
]);


render(
  'PortfolioPage empty guide',
  <PortfolioPage data={{ ...data, valuations: [], positions: [] }} />,
  ['How to add a bond', '1. Create an investment account', 'Settings → Accounts', 'Type Bond'],
);

render('OfferPage', <OfferPage data={data} />, [
  'Current offer',
  '10-year bonds EDO',
  'EDO1236',
  'Series issues',
]);

render(
  'SeriesSheet IZ',
  <SeriesSheet
    code="IZ0831"
    settings={settings}
    offers={{}}
    izTable={null}
    catalyst={{}}
    izPriceSources={{}}
    onClose={noop}
  />,
  ['IZ0831', 'Indexed nominal', 'Indexation factor'],
);

render(
  'SeriesSheet IZ only from table',
  <SeriesSheet
    code="IZ1029"
    settings={settings}
    offers={{}}
    izTable={{
      fetchedAt: '2026-12-14T10:00:00Z',
      source: 'test',
      days: { '2026-12-14': { IZ1029: { si: 1.021, accrued: 1.24 } } },
    }}
    catalyst={{}}
    izPriceSources={{}}
    onClose={noop}
  />,
  ['IZ1029', 'No issue parameters', 'Indexed nominal'],
);

render(
  'SeriesSheet IZ with Catalyst price',
  <SeriesSheet
    code="IZ0831"
    settings={{ ...settings, izPrices: { IZ0831: 95.77 } }}
    offers={{}}
    izTable={null}
    catalyst={{ IZ0831: { price: 95.77, market: 'GPW RR', time: '13:43:40' } }}
    izPriceSources={{ IZ0831: 'catalyst' }}
    onClose={noop}
  />,
  ['95.77%', 'Catalyst (GPW RR, 13:43:40)'],
);

const edoPosition = {
  key: 'demo:EDO1034',
  accountId: 'demo',
  accountName: 'Demo portfolio',
  assetId: '',
  symbol: 'EDO1034',
  type: 'EDO' as const,
  currency: 'PLN',
  lots: [{ date: '2024-10-28', quantity: 20, cost: 2000 }],
  quantity: 20,
  cost: 2000,
  seriesCode: 'EDO1034',
};
const edoValuation = valuePosition({
  position: edoPosition,
  record: resolveRecord('EDO1034', {}),
  asOf: '2026-12-14',
  settings,
  izTable: null,
})!;
{
  const polishSheet = renderToString(
    <LocalizationProvider settings={{ ...settings, language: 'pl' }}>
      <PositionSheet valuation={edoValuation} settings={settings} onClose={noop} onSeries={noop} />
    </LocalizationProvider>,
  );
  if (!polishSheet.includes('za obligację')) failures.push('PositionSheet Polish: brak "za obligację"');
  else pass++;
  if (polishSheet.includes('$')) failures.push('PositionSheet Polish: nieoczekiwany znak "$"');
  else pass++;
}

render(
  'PositionSheet EDO1034 totals',
  <PositionSheet valuation={edoValuation} settings={settings} onClose={noop} onSeries={noop} />,
  [
    '2,154.80',
    '3,315.40',
    '250.00',
    '3,065.40',
    '112.55',
    'Average value per bond',
    '28/10/2024',
    '111.77',
    '47/365',
    'Early redemption breakdown (per position)',
    'Early redemption fee',
    '= cash received',
    '− 19% tax on interest after the fee',
  ],
);

const [first] = valuations;
if (first) {
  render(
    'PositionSheet',
    <PositionSheet valuation={first} settings={settings} onClose={noop} onSeries={noop} />,
    ['Lots / purchases', 'Value', first.position.symbol],
  );
}

render(
  'PortfolioPage Polish',
  <LocalizationProvider settings={{ ...settings, language: 'pl' }}>
    <PortfolioPage data={data} />
  </LocalizationProvider>,
  ['Wartość obligacji', 'Odsetki narosłe', 'Zysk łącznie', 'Pozycje', 'zł'],
);

render('CalculatorPage', <CalculatorPage data={data} initialSeries="EDO1236" />, [
  'Bond calculator',
  'Parameters',
  'Position value',
  'Quantity in bonds, not PLN',
  'Scenarios',
]);

render('CalculatorPage IZ', <CalculatorPage data={data} initialSeries="IZ0836" />, [
  'Purchase clean price (% of nominal)',
  'Current clean price (% of nominal)',
  'Purchase cost (dirty)',
  'your input',
]);

render(
  'CalculatorPage Polish',
  <LocalizationProvider settings={{ ...settings, language: 'pl' }}>
    <CalculatorPage data={data} initialSeries="EDO1236" />
  </LocalizationProvider>,
  ['Kalkulator obligacji', 'Parametry', 'Liczba obligacji, nie zł', 'Wartość pozycji'],
);

render('DataPage', <DataPage data={data} />, [
  'Data &amp; settings',
  'Online sources',
  'IZ clean prices',
  'IZ0831',
  'Szymon Kaczmarek',
  'GitHub repository',
  'Version 1.0.13',
  'Update Wealthfolio automatically while the addon is open',
  'Backfill daily valuation history automatically when the addon opens',
]);

render(
  'DataPage Catalyst error',
  <DataPage data={{ ...data, catalystError: 'Check your input and try again.' }} />,
  ['Catalyst could not be reached', 'Check your input and try again', 'This usually means'],
);

render(
  'DataPage Polish',
  <LocalizationProvider settings={{ ...settings, language: 'pl' }}>
    <DataPage data={data} />
  </LocalizationProvider>,
  [
    'Dane i ustawienia',
    'Źródła online',
    'Wyceny IZ',
    'Język interfejsu',
    'Feed archiwum serii',
    'Projekt',
    'Repozytorium GitHub',
    'Autor: Szymon Kaczmarek',
    'Aktualizuj Wealthfolio automatycznie, gdy addon jest otwarty',
    'Automatycznie uzupełniaj dzienną historię wycen przy otwarciu addonu',
  ],
);

console.log(`\n${pass} render checks, ${failures.length} failed`);
for (const failure of failures) console.log(`  ✗ ${failure}`);
if (failures.length) process.exitCode = 1;
