import type { HostAPI, Quote } from '@wealthfolio/addon-sdk';
import { addDaysIso, writeDailyHistory } from '../src/lib/history';

let pass = 0;
const failures: string[] = [];
function assert(name: string, condition: boolean, detail = '') {
  if (condition) pass++;
  else failures.push(`${name}${detail ? `: ${detail}` : ''}`);
}

function makeApi(options: {
  existing?: Record<string, Quote[]>;
  failHistoryFor?: Set<string>;
}) {
  const updates: Quote[] = [];
  const history: Record<string, Quote[]> = {};
  for (const [assetId, quotes] of Object.entries(options.existing ?? {})) {
    history[assetId] = [...quotes];
  }
  let portfolioUpdated = 0;
  const api = {
    quotes: {
      getHistory: async (assetId: string) => {
        if (options.failHistoryFor?.has(assetId)) throw new Error('history unavailable');
        return [...(history[assetId] ?? [])];
      },
      update: async (assetId: string, quote: Quote) => {
        updates.push(quote);
        (history[assetId] ??= []).push(quote);
      },
    },
    portfolio: {
      update: async () => {
        portfolioUpdated++;
      },
    },
  } as unknown as HostAPI;
  return { api, updates, history, portfolioUpdates: () => portfolioUpdated };
}

async function run() {
  const { api, updates, portfolioUpdates } = makeApi({});

  const first = await writeDailyHistory(
    api,
    [
      {
        assetId: 'asset-1',
        symbol: 'EDO1034',
        startDate: '2026-12-10',
        valueAt: (iso) => (iso === '2026-12-12' ? null : 100 + Number(iso.slice(-2)) / 100),
      },
    ],
    '2026-12-14',
  );

  assert('writes one quote per day except skipped', first.written === 4, String(first.written));
  assert('skips unvaluable dates', first.skipped === 1, String(first.skipped));
  assert('no errors', first.errors.length === 0, first.errors.join('; '));
  assert('recalculates the portfolio once', portfolioUpdates() === 1, String(portfolioUpdates()));
  const dates = updates.map((quote) => quote.timestamp.slice(0, 10)).sort();
  assert(
    'daily timestamps',
    JSON.stringify(dates) ===
      JSON.stringify(['2026-12-10', '2026-12-11', '2026-12-13', '2026-12-14']),
    dates.join(','),
  );
  assert('manual source', updates.every((quote) => quote.dataSource === 'MANUAL'));
  assert('currency PLN', updates.every((quote) => quote.currency === 'PLN'));

  // A second run must leave every already populated day untouched, even with
  // existing quotes that were entered by hand.
  const before = updates.length;
  const rerun = await writeDailyHistory(
    api,
    [
      {
        assetId: 'asset-1',
        symbol: 'EDO1034',
        startDate: '2026-12-10',
        valueAt: () => 999,
      },
    ],
    '2026-12-14',
  );
  assert('second run fills only the previously missing day', rerun.written === 1, String(rerun.written));
  assert('second run skips all existing days', rerun.skipped === 4, String(rerun.skipped));
  assert('second run recalculates once for the new day', portfolioUpdates() === 2, String(portfolioUpdates()));
  assert('only one new quote added', updates.length === before + 1, String(updates.length - before));
  assert(
    'existing quotes were not overwritten',
    updates.slice(0, before).every((quote) => quote.close !== 999),
  );

  // Missing days after the last existing quote are still written.
  const extended = await writeDailyHistory(
    api,
    [
      {
        assetId: 'asset-1',
        symbol: 'EDO1034',
        startDate: '2026-12-14',
        valueAt: () => 101,
      },
    ],
    '2026-12-15',
    undefined,
    false,
  );
  assert('writes only the missing day', extended.written === 1, String(extended.written));
  assert('skips existing day in range', extended.skipped === 1, String(extended.skipped));
  assert('can skip portfolio recalculation', portfolioUpdates() === 2, String(portfolioUpdates()));

  // Quotes entered manually in Wealthfolio are preserved.
  const manual = makeApi({
    existing: {
      'asset-manual': [
        {
          id: 'manual',
          createdAt: '2026-12-10T09:00:00.000Z',
          timestamp: '2026-12-10T09:00:00.000Z',
          dataSource: 'MANUAL',
          assetId: 'asset-manual',
          open: 123,
          high: 123,
          low: 123,
          volume: 0,
          close: 123,
          adjclose: 123,
          currency: 'PLN',
        },
      ],
    },
  });
  const preserved = await writeDailyHistory(
    manual.api,
    [
      {
        assetId: 'asset-manual',
        symbol: 'EDO1034',
        startDate: '2026-12-10',
        valueAt: () => 100,
      },
    ],
    '2026-12-11',
    undefined,
    false,
  );
  assert('manual day is skipped', preserved.skipped === 1, String(preserved.skipped));
  assert('only the missing day is written', preserved.written === 1, String(preserved.written));
  assert(
    'manual quote remains untouched',
    manual.updates[0]?.timestamp.startsWith('2026-12-11') === true,
    manual.updates[0]?.timestamp,
  );

  // If existing quotes cannot be read, do not risk overwriting them.
  const failed = makeApi({ failHistoryFor: new Set(['asset-error']) });
  const noWrite = await writeDailyHistory(
    failed.api,
    [
      {
        assetId: 'asset-error',
        symbol: 'EDO1034',
        startDate: '2026-12-10',
        valueAt: () => 100,
      },
    ],
    '2026-12-14',
  );
  assert('history read error is reported', noWrite.errors.length === 1, noWrite.errors.join('; '));
  assert('history read error writes nothing', noWrite.written === 0, String(noWrite.written));
  assert('history read error adds no quotes', failed.updates.length === 0);
  assert('addDaysIso crosses months', addDaysIso('2026-01-31', 1) === '2026-02-01');

  console.log(`\n${pass} history checks, ${failures.length} failed`);
  for (const failure of failures) console.log(`  ✗ ${failure}`);
  if (failures.length) process.exitCode = 1;
}

await run();
