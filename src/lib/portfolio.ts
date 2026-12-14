import type { Account, Holding, HostAPI, Quote } from '@wealthfolio/addon-sdk';
import type { BondPosition, LotInput, PositionValuation } from './types';
import { seriesCodeFromSymbol, typeFromSymbol } from './products';
import { parseDate, toIso, today } from './dates';

export interface ScanResult {
  positions: BondPosition[];
  errors: string[];
  accountsScanned: number;
  accountsWithBonds: number;
}

function lotsFromHolding(holding: Holding): LotInput[] {
  const lots: LotInput[] = [];
  for (const lot of holding.lots ?? []) {
    const date = parseDate(lot.acquisitionDate);
    if (!date || !(lot.quantity > 0)) continue;
    const cost =
      Number.isFinite(lot.costBasis) && lot.costBasis > 0
        ? lot.costBasis
        : Number.isFinite(lot.acquisitionPrice)
          ? lot.acquisitionPrice * lot.quantity
          : undefined;
    lots.push({ date: toIso(date), quantity: lot.quantity, cost });
  }
  if (lots.length) return lots;

  const date = parseDate(holding.openDate ?? null) ?? parseDate(holding.asOfDate) ?? today();
  const cost = holding.costBasis?.local ?? undefined;
  return [{ date: toIso(date), quantity: holding.quantity, cost }];
}

export async function scanBondPositions(api: HostAPI): Promise<ScanResult> {
  const errors: string[] = [];
  let accounts: Account[] = [];
  try {
    accounts = await api.accounts.getAll();
  } catch (error) {
    errors.push(`Accounts: ${error instanceof Error ? error.message : String(error)}`);
    return { positions: [], errors, accountsScanned: 0, accountsWithBonds: 0 };
  }

  const positions: BondPosition[] = [];
  let accountsScanned = 0;
  let accountsWithBonds = 0;

  for (const account of accounts) {
    if (account.isArchived || account.isActive === false) continue;
    accountsScanned++;
    let holdings: Holding[] = [];
    try {
      holdings = await api.portfolio.getHoldings(account.id);
    } catch (error) {
      errors.push(
        `${account.name}: ${error instanceof Error ? error.message : String(error)}`,
      );
      continue;
    }

    let found = 0;
    for (const holding of holdings) {
      const symbol = holding.instrument?.symbol ?? '';
      const type = typeFromSymbol(symbol);
      const code = seriesCodeFromSymbol(symbol);
      if (!type || !code) continue;
      if (!(holding.quantity > 0)) continue;
      if (holding.holdingType && holding.holdingType !== 'security') continue;

      const lots = lotsFromHolding(holding);
      const cost = lots.reduce((sum, lot) => sum + (lot.cost ?? lot.quantity * 100), 0);
      positions.push({
        key: `${account.id}:${account.name}:${code}`,
        accountId: account.id,
        accountName: account.name,
        assetId: holding.instrument?.id ?? '',
        symbol,
        type,
        currency: holding.localCurrency || 'PLN',
        lots,
        quantity: holding.quantity,
        cost,
        seriesCode: code,
      });
      found++;
    }
    if (found) accountsWithBonds++;
  }

  return { positions, errors, accountsScanned, accountsWithBonds };
}

export function demoPositions(): BondPosition[] {
  const make = (
    code: string,
    type: BondPosition['type'],
    quantity: number,
    date: string,
    price: number,
    accountId = 'demo',
  ): BondPosition => ({
    key: `${accountId}:demo:${code}`,
    accountId,
    accountName: 'Demo portfolio',
    assetId: '',
    symbol: code,
    type,
    currency: 'PLN',
    lots: [{ date, quantity, cost: quantity * price }],
    quantity,
    cost: quantity * price,
    seriesCode: code,
  });

  return [
    make('EDO1236', 'EDO', 10, '2026-12-02', 100),
    make('COI1130', 'COI', 25, '2026-11-05', 100),
    make('TOS0929', 'TOS', 5, '2026-09-10', 100),
    make('EDO0935', 'EDO', 20, '2025-09-15', 100),
    make('ROR1227', 'ROR', 30, '2026-12-03', 100),
    make('IZ0831', 'IZ', 20, '2025-03-01', 1000),
  ];
}

export interface QuoteSyncResult {
  written: number;
  errors: string[];
}

function quoteId(assetId: string, timestamp: string): string {
  const random =
    typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? crypto.randomUUID()
      : `${assetId}-${timestamp}`;
  return `${assetId}:${random}`;
}

export async function syncQuotes(
  api: HostAPI,
  valuations: PositionValuation[],
): Promise<QuoteSyncResult> {
  const errors: string[] = [];
  let written = 0;
  const timestamp = new Date().toISOString();

  for (const valuation of valuations) {
    const assetId = valuation.position.assetId;
    if (!assetId) continue;
    const price = valuation.value;
    if (!Number.isFinite(price) || price <= 0) continue;
    const quote: Quote = {
      id: quoteId(assetId, timestamp),
      createdAt: timestamp,
      dataSource: 'MANUAL',
      timestamp,
      assetId,
      open: price,
      high: price,
      low: price,
      volume: 0,
      close: price,
      adjclose: price,
      currency: valuation.position.currency || 'PLN',
    };
    try {
      await api.quotes.update(assetId, quote);
      written++;
    } catch (error) {
      errors.push(
        `${valuation.position.symbol}: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  if (written > 0) {
    try {
      await api.portfolio.update();
    } catch (error) {
      errors.push(
        `Przeliczenie portfela: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  return { written, errors };
}
