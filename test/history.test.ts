import type { HostAPI, Quote } from '@wealthfolio/addon-sdk';
import { addDaysIso, writeDailyHistory } from '../src/lib/history';

let pass = 0;
const failures: string[] = [];
function assert(name: string, condition: boolean, detail = '') {
  if (condition) pass++;
  else failures.push(`${name}${detail ? `: ${detail}` : ''}`);
}

async function run() {
  const updates: Quote[] = [];
  let portfolioUpdated = 0;
  const api = {
    quotes: {
      update: async (_assetId: string, quote: Quote) => {
        updates.push(quote);
      },
    },
    portfolio: {
      update: async () => {
        portfolioUpdated++;
      },
    },
  } as unknown as HostAPI;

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
  assert('recalculates the portfolio once', portfolioUpdated === 1, String(portfolioUpdated));
  const dates = updates.map((quote) => quote.timestamp.slice(0, 10)).sort();
  assert(
    'daily timestamps',
    JSON.stringify(dates) ===
      JSON.stringify(['2026-12-10', '2026-12-11', '2026-12-13', '2026-12-14']),
    dates.join(','),
  );
  assert('manual source', updates.every((quote) => quote.dataSource === 'MANUAL'));
  assert('currency PLN', updates.every((quote) => quote.currency === 'PLN'));

  updates.length = 0;
  portfolioUpdated = 0;
  const resumed = await writeDailyHistory(
    api,
    [
      {
        assetId: 'asset-1',
        symbol: 'EDO1034',
        startDate: '2026-12-13',
        valueAt: () => 101,
      },
    ],
    '2026-12-14',
    undefined,
    false,
  );
  assert('resumes from a saved date', resumed.written === 2, String(resumed.written));
  assert('can skip portfolio recalculation', portfolioUpdated === 0, String(portfolioUpdated));
  assert('addDaysIso crosses months', addDaysIso('2026-01-31', 1) === '2026-02-01');

  console.log(`\n${pass} history checks, ${failures.length} failed`);
  for (const failure of failures) console.log(`  ✗ ${failure}`);
  if (failures.length) process.exitCode = 1;
}

await run();
