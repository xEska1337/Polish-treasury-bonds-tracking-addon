import type { HostAPI, Quote } from '@wealthfolio/addon-sdk';

export interface HistoryJob {
  assetId: string;
  symbol: string;
  startDate: string;
  valueAt: (isoDate: string) => number | null;
}

export interface HistoryResult {
  written: number;
  skipped: number;
  errors: string[];
}

const MAX_POINTS_PER_ASSET = 2000;
const CONCURRENCY = 8;

export function addDaysIso(iso: string, days: number): string {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function daysBetween(startIso: string, endIso: string): number {
  const start = Date.parse(`${startIso}T12:00:00Z`);
  const end = Date.parse(`${endIso}T12:00:00Z`);
  return Math.max(0, Math.round((end - start) / 86_400_000));
}

export async function writeDailyHistory(
  api: HostAPI,
  jobs: HistoryJob[],
  todayIso: string,
  onProgress?: (done: number, total: number, symbol: string) => void,
  recalculate = true,
): Promise<HistoryResult> {
  const result: HistoryResult = { written: 0, skipped: 0, errors: [] };

  for (const job of jobs) {
    if (!job.assetId) continue;
    const span = daysBetween(job.startDate, todayIso);
    if (span < 0) continue;
    const step = Math.max(1, Math.ceil(span / MAX_POINTS_PER_ASSET));
    const dates: string[] = [];
    for (let offset = 0; offset <= span; offset += step) {
      dates.push(addDaysIso(job.startDate, offset));
    }

    for (let i = 0; i < dates.length; i += CONCURRENCY) {
      const batch = dates.slice(i, i + CONCURRENCY);
      await Promise.all(
        batch.map(async (iso) => {
          const value = job.valueAt(iso);
          if (value == null || !Number.isFinite(value) || value <= 0) {
            result.skipped++;
            return;
          }
          const timestamp = `${iso}T12:00:00.000Z`;
          const randomId =
            typeof crypto !== 'undefined' && 'randomUUID' in crypto
              ? crypto.randomUUID()
              : `${job.assetId}-${iso}-${Math.random().toString(36).slice(2)}`;
          const quote: Quote = {
            id: randomId,
            createdAt: timestamp,
            dataSource: 'MANUAL',
            timestamp,
            assetId: job.assetId,
            open: value,
            high: value,
            low: value,
            volume: 0,
            close: value,
            adjclose: value,
            currency: 'PLN',
          };
          try {
            await api.quotes.update(job.assetId, quote);
            result.written++;
          } catch (error) {
            result.errors.push(
              `${job.symbol} ${iso}: ${error instanceof Error ? error.message : String(error)}`,
            );
          }
        }),
      );
      onProgress?.(Math.min(i + CONCURRENCY, dates.length), dates.length, job.symbol);
    }
  }

  if (recalculate && (result.written > 0 || result.skipped > 0)) {
    try {
      await api.portfolio.update();
    } catch (error) {
      result.errors.push(
        `Portfolio recalculation: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  return result;
}
