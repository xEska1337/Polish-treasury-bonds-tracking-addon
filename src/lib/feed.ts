import defaultFeed from './data/feed.json';
import type { SeriesCatalog, SeriesRecord } from './types';
import type { NetworkLike } from './live';

export const DEFAULT_FEED_URL: string = (defaultFeed as { url?: string }).url ?? '';

export function effectiveFeedUrl(settingsUrl?: string | null): string {
  const url = (settingsUrl ?? '').trim() || DEFAULT_FEED_URL.trim();
  return url;
}

export interface ArchiveFeed {
  generatedAt: string;
  series: Record<string, SeriesRecord>;
}

export function parseArchiveFeed(raw: string): ArchiveFeed {
  const parsed = JSON.parse(raw) as Partial<SeriesCatalog>;
  if (!parsed || typeof parsed !== 'object' || !parsed.series || typeof parsed.series !== 'object') {
    throw new Error('Feed does not contain a series map.');
  }
  const generatedAt =
    (parsed.meta && typeof parsed.meta.generatedAt === 'string' && parsed.meta.generatedAt) ||
    new Date().toISOString();

  const series: Record<string, SeriesRecord> = {};
  for (const [code, record] of Object.entries(parsed.series)) {
    if (!/^[A-Z]{3}\d{4}$/.test(code)) continue;
    if (!record || typeof record !== 'object' || typeof record.t !== 'string') continue;
    if (!Array.isArray(record.r) || record.r.length === 0) continue;
    series[code] = record;
  }
  if (!Object.keys(series).length) throw new Error('Feed contains no valid series.');
  return { generatedAt, series };
}

export async function fetchArchiveFeed(
  network: NetworkLike,
  url: string,
): Promise<ArchiveFeed> {
  const response = await network.request({
    url,
    method: 'GET',
    headers: { Accept: 'application/json,text/plain' },
    timeoutSecs: 30,
  });
  if (response.status !== 200) throw new Error(`HTTP ${response.status}`);
  return parseArchiveFeed(response.body);
}

export interface FeedCache {
  url: string;
  fetchedAt: string;
  generatedAt: string;
  series: Record<string, SeriesRecord>;
}
