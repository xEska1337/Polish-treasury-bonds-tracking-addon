import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { AddonContext } from '@wealthfolio/addon-sdk';
import type {
  BondPosition,
  BondSettings,
  CatalystQuote,
  IzIndexationTable,
  LiveOffer,
  PositionValuation,
} from './lib/types';
import { DEFAULT_SETTINGS } from './lib/types';
import {
  fetchCatalystQuotes,
  fetchOffers,
  fetchIzTable,
  loadJson,
  saveJson,
  settingsWithDefaults,
  STORAGE_KEYS,
} from './lib/live';
import { effectiveFeedUrl, fetchArchiveFeed, type FeedCache } from './lib/feed';
import { CATALOG, resolveRecord, setRemoteArchive } from './lib/catalog';
import { valuePosition } from './lib/engine';
import { demoPositions, scanBondPositions, syncQuotes } from './lib/portfolio';
import { addDaysIso, writeDailyHistory } from './lib/history';
import { toIso, today } from './lib/dates';
import type { AddonData, IzPriceSource, TabId } from './lib/app-context';
import { Button, ExternalLink, Spinner, Tabs } from './components/ui';
import { AUTHOR, REPO_URL, VERSION } from './lib/project';
import { LocalizationProvider, useI18n } from './lib/localization';
import { SeriesSheet } from './components/SeriesSheet';
import { PositionSheet } from './components/PositionSheet';
import { PortfolioPage } from './pages/PortfolioPage';
import { OfferPage } from './pages/OfferPage';
import { DataPage } from './pages/DataPage';
import { CalculatorPage } from './pages/CalculatorPage';

type SheetState =
  | { kind: 'series'; code: string }
  | { kind: 'position'; valuation: PositionValuation }
  | null;

const STALE_MS = 12 * 60 * 60 * 1000;
const FEED_STALE_MS = 7 * 24 * 60 * 60 * 1000;
const QUOTE_PUSH_MIN_MS = 12 * 60 * 60 * 1000;

export function AddonApp({ ctx }: { ctx: AddonContext }) {
  const [tab, setTab] = useState<TabId>('portfolio');
  const [booting, setBooting] = useState(true);
  const [settings, setSettings] = useState<BondSettings>(DEFAULT_SETTINGS);
  const [offers, setOffers] = useState<Record<string, LiveOffer>>({});
  const [offersAt, setOffersAt] = useState<string | null>(null);
  const [izTable, setIzTable] = useState<IzIndexationTable | null>(null);
  const [izAt, setIzAt] = useState<string | null>(null);
  const [catalyst, setCatalyst] = useState<Record<string, CatalystQuote>>({});
  const [catalystAt, setCatalystAt] = useState<string | null>(null);
  const [liveErrors, setLiveErrors] = useState<AddonData['liveErrors']>([]);
  const [catalystError, setCatalystError] = useState<string | null>(null);
  const [feed, setFeed] = useState<FeedCache | null>(null);
  const [feedError, setFeedError] = useState<string | null>(null);
  const [lastQuotePushAt, setLastQuotePushAt] = useState<string | null>(null);
  const pushingQuotesRef = useRef(false);
  const autoBackfillStartedRef = useRef(false);
  const historyMarkersRef = useRef<Record<string, string>>({});
  const [positions, setPositions] = useState<BondPosition[]>([]);
  const [scanErrors, setScanErrors] = useState<string[]>([]);
  const [accountsScanned, setAccountsScanned] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const [asOf, setAsOf] = useState(() => toIso(today()));
  const [calcSeed, setCalcSeed] = useState<string | undefined>(undefined);
  const [calcKey, setCalcKey] = useState(0);
  const [sheet, setSheet] = useState<SheetState>(null);
  const refreshingRef = useRef(false);
  const settingsRef = useRef<BondSettings>(settings);
  settingsRef.current = settings;

  const storage = ctx.api.storage;

  const rescan = useCallback(async () => {
    try {
      const result = await scanBondPositions(ctx.api);
      setPositions(result.positions);
      setScanErrors(result.errors);
      setAccountsScanned(result.accountsScanned);
      setAsOf(toIso(today()));
    } catch (error) {
      setScanErrors([String(error)]);
      ctx.api.toast.error('Could not read the portfolio.');
    }
  }, [ctx]);

  const refreshLive = useCallback(
    async (showToast = false) => {
      if (refreshingRef.current) return;
      refreshingRef.current = true;
      setRefreshing(true);
      const errors: AddonData['liveErrors'] = [];
      const feedUrl = effectiveFeedUrl(settingsRef.current.dataFeedUrl);
      const results = await Promise.allSettled([
        fetchOffers(ctx.api.network, ctx.api.logger),
        fetchIzTable(ctx.api.network),
        settingsRef.current.catalystPrices !== false
          ? fetchCatalystQuotes(ctx.api.network)
          : Promise.resolve(null),
        feedUrl ? fetchArchiveFeed(ctx.api.network, feedUrl) : Promise.resolve(null),
      ]);

      const offersResult = results[0];
      if (offersResult.status === 'fulfilled') {
        setOffers(offersResult.value.offers);
        setOffersAt(offersResult.value.fetchedAt);
        for (const message of offersResult.value.errors) errors.push({ source: 'offer', message });
        void saveJson(storage, STORAGE_KEYS.offers, {
          fetchedAt: offersResult.value.fetchedAt,
          offers: offersResult.value.offers,
        });
        ctx.api.logger.info(
          `Offer refreshed: ${Object.keys(offersResult.value.offers).length} series, ${offersResult.value.errors.length} errors.`,
        );
      } else {
        errors.push({
          source: 'offer',
          message:
            offersResult.reason instanceof Error
              ? offersResult.reason.message
              : String(offersResult.reason),
        });
      }

      const izResult = results[1];
      if (izResult.status === 'fulfilled') {
        setIzTable(izResult.value);
        setIzAt(izResult.value.fetchedAt);
        void saveJson(storage, STORAGE_KEYS.iz, izResult.value);
      } else {
        errors.push({
          source: 'iz',
          message: izResult.reason instanceof Error ? izResult.reason.message : String(izResult.reason),
        });
      }

      const catalystResult = results[2];
      if (catalystResult.status === 'fulfilled' && catalystResult.value) {
        setCatalyst(catalystResult.value.prices);
        setCatalystAt(catalystResult.value.fetchedAt);
        setCatalystError(null);
        void saveJson(storage, STORAGE_KEYS.catalyst, {
          fetchedAt: catalystResult.value.fetchedAt,
          prices: catalystResult.value.prices,
        });
      } else if (catalystResult.status === 'rejected') {
        setCatalystError(
          catalystResult.reason instanceof Error
            ? catalystResult.reason.message
            : String(catalystResult.reason),
        );
      } else {
        setCatalystError(null);
      }

      const feedResult = results[3];
      if (feedResult.status === 'fulfilled' && feedResult.value && feedUrl) {
        const archive = feedResult.value;
        const series: FeedCache['series'] = { ...archive.series };
        const cache: FeedCache = {
          url: feedUrl,
          fetchedAt: new Date().toISOString(),
          generatedAt: archive.generatedAt,
          series,
        };
        setRemoteArchive(series, archive.generatedAt);
        setFeed(cache);
        setFeedError(null);
        void saveJson(storage, STORAGE_KEYS.feed, cache);
      } else if (!feedUrl) {
        setFeedError(null);
      } else if (feedResult.status === 'rejected') {
        const message =
          feedResult.reason instanceof Error ? feedResult.reason.message : String(feedResult.reason);
        setFeedError(message);
        errors.push({ source: 'feed', message });
      }

      setLiveErrors(errors);
      refreshingRef.current = false;
      setRefreshing(false);

      if (showToast) {
        const requiredOk =
          results[0].status === 'fulfilled' && results[1].status === 'fulfilled';
        if (requiredOk && errors.length === 0) {
          ctx.api.toast.success('Source data refreshed.');
        } else {
          ctx.api.toast.warning('Some data could not be refreshed — see the Data tab for details.');
        }
      }
    },
    [ctx, storage],
  );

  useEffect(() => {
    let alive = true;
    (async () => {
      const [rawSettings, cachedOffers, cachedIz, cachedCatalyst, cachedFeed, cachedLastPush, cachedMarkers] =
        await Promise.all([
        storage.get(STORAGE_KEYS.settings).catch(() => null),
        loadJson<{ fetchedAt: string; offers: Record<string, LiveOffer> }>(
          storage,
          STORAGE_KEYS.offers,
        ),
        loadJson<IzIndexationTable>(storage, STORAGE_KEYS.iz),
        loadJson<{ fetchedAt: string; prices: Record<string, CatalystQuote> }>(
          storage,
          STORAGE_KEYS.catalyst,
        ),
        loadJson<FeedCache>(storage, STORAGE_KEYS.feed),
        storage.get(STORAGE_KEYS.lastQuotePush).catch(() => null),
        loadJson<Record<string, string>>(storage, STORAGE_KEYS.historyMarkers),
      ]);
      if (!alive) return;

      let loadedSettings: BondSettings = { ...DEFAULT_SETTINGS };
      if (rawSettings) {
        try {
          loadedSettings = settingsWithDefaults(JSON.parse(rawSettings));
        } catch {
          loadedSettings = { ...DEFAULT_SETTINGS };
        }
      }
      setSettings(loadedSettings);
      settingsRef.current = loadedSettings;
      if (cachedOffers?.offers) {
        setOffers(cachedOffers.offers);
        setOffersAt(cachedOffers.fetchedAt);
      }
      if (cachedIz?.days) {
        setIzTable(cachedIz);
        setIzAt(cachedIz.fetchedAt);
      }
      if (cachedCatalyst?.prices) {
        setCatalyst(cachedCatalyst.prices);
        setCatalystAt(cachedCatalyst.fetchedAt);
      }
      const configuredFeedUrl = effectiveFeedUrl(loadedSettings.dataFeedUrl);
      if (
        cachedFeed?.series &&
        (!cachedFeed.url || !configuredFeedUrl || cachedFeed.url === configuredFeedUrl)
      ) {
        setFeed(cachedFeed);
        setRemoteArchive(cachedFeed.series, cachedFeed.generatedAt);
      }

      await rescan();
      if (!alive) return;
      setBooting(false);

      const stale =
        !cachedOffers?.fetchedAt || Date.now() - Date.parse(cachedOffers.fetchedAt) > STALE_MS;
      const feedStale =
        effectiveFeedUrl(loadedSettings.dataFeedUrl) !== '' &&
        (!cachedFeed?.fetchedAt || Date.now() - Date.parse(cachedFeed.fetchedAt) > FEED_STALE_MS);
      if (stale || !cachedIz || !cachedCatalyst || feedStale) void refreshLive(false);
    })();
    return () => {
      alive = false;
    };
  }, []);

  const updateSettings = useCallback(
    (patch: Partial<BondSettings>) => {
      setSettings((current) => {
        const next: BondSettings = {
          ...current,
          ...patch,
          izPrices: { ...current.izPrices, ...(patch.izPrices ?? {}) },
        };
        void saveJson(storage, STORAGE_KEYS.settings, next);
        return next;
      });
    },
    [storage],
  );

  const effectiveSettings = useMemo<BondSettings>(() => {
    const izPrices: Record<string, number | null> = {};
    for (const [code, quote] of Object.entries(catalyst)) izPrices[code] = quote.price;
    for (const [code, price] of Object.entries(settings.izPrices)) {
      if (price != null) izPrices[code] = price;
    }
    return { ...settings, izPrices };
  }, [settings, catalyst]);

  const izPriceSources = useMemo(() => {
    const sources: Record<string, IzPriceSource> = {};
    for (const code of new Set([...Object.keys(catalyst), ...Object.keys(settings.izPrices)])) {
      const manual = settings.izPrices[code];
      sources[code] = manual != null ? 'manual' : catalyst[code] ? 'catalyst' : 'par';
    }
    return sources;
  }, [settings, catalyst]);

  const demo = useMemo(() => demoPositions(), []);
  const isDemo = positions.length === 0 && settings.demoMode;
  const sourcePositions = positions.length ? positions : isDemo ? demo : [];

  const valuations = useMemo(() => {
    const list: PositionValuation[] = [];
    for (const position of sourcePositions) {
      const record = position.type === 'IZ' ? null : resolveRecord(position.seriesCode, offers);
      const valuation = valuePosition({
        position,
        record,
        asOf,
        settings: effectiveSettings,
        izTable,
      });
      if (valuation) list.push(valuation);
    }
    return list.sort((a, b) => b.totalValue - a.totalValue);
  }, [sourcePositions, offers, asOf, effectiveSettings, izTable, feed]);

  const valuationsRef = useRef<PositionValuation[]>(valuations);
  valuationsRef.current = valuations;

  const pushValuations = useCallback(async () => {
    if (pushingQuotesRef.current) return { written: 0, errors: [] };
    pushingQuotesRef.current = true;
    try {
      const result = await syncQuotes(ctx.api, valuationsRef.current);
      if (result.written > 0) {
        const timestamp = new Date().toISOString();
        setLastQuotePushAt(timestamp);
        void storage.set(STORAGE_KEYS.lastQuotePush, timestamp).catch(() => undefined);
        ctx.api.logger.info(`Wrote valuations for ${result.written} bonds to Wealthfolio.`);
      }
      return result;
    } finally {
      pushingQuotesRef.current = false;
    }
  }, [ctx, storage]);

  const backfillHistory = useCallback(
    async (onProgress?: (done: number, total: number, symbol: string) => void) => {
      const todayIso = toIso(today());
      const markers = { ...historyMarkersRef.current };
      const totals = { written: 0, skipped: 0, errors: [] as string[] };

      for (const position of positions) {
        if (!position.assetId || !position.lots.length) continue;
        const earliest = [...position.lots].map((lot) => lot.date).sort()[0];
        const previous = markers[position.assetId];
        const startDate = previous ? addDaysIso(previous, 1) : earliest;
        if (startDate > todayIso) continue;

        const record =
          position.type === 'IZ' ? null : resolveRecord(position.seriesCode, offers);
        const result = await writeDailyHistory(
          ctx.api,
          [
            {
              assetId: position.assetId,
              symbol: position.symbol,
              startDate,
              valueAt: (iso) => {
                const activeLots = position.lots.filter((lot) => lot.date <= iso);
                if (!activeLots.length) return null;
                const quantity = activeLots.reduce((sum, lot) => sum + lot.quantity, 0);
                if (quantity <= 0) return null;
                const historicalPosition = {
                  ...position,
                  lots: activeLots,
                  quantity,
                  cost: activeLots.reduce(
                    (sum, lot) => sum + (lot.cost ?? lot.quantity * 100),
                    0,
                  ),
                };
                const valuation = valuePosition({
                  position: historicalPosition,
                  record,
                  asOf: iso,
                  settings: effectiveSettings,
                  izTable,
                });
                return valuation && valuation.quantity > 0
                  ? valuation.totalValue / valuation.quantity
                  : null;
              },
            },
          ],
          todayIso,
          onProgress,
          false,
        );

        totals.written += result.written;
        totals.skipped += result.skipped;
        totals.errors.push(...result.errors);
        if (!result.errors.length) {
          markers[position.assetId] = todayIso;
          historyMarkersRef.current = markers;
          void saveJson(storage, STORAGE_KEYS.historyMarkers, markers);
        }
      }

      if (totals.written > 0 || totals.skipped > 0) {
        try {
          await ctx.api.portfolio.update();
        } catch (error) {
          totals.errors.push(
            `Portfolio recalculation: ${error instanceof Error ? error.message : String(error)}`,
          );
        }
      }
      return totals;
    },
    [ctx, positions, offers, effectiveSettings, izTable, storage],
  );

  useEffect(() => {
    if (!settings.autoBackfillHistory) autoBackfillStartedRef.current = false;
  }, [settings.autoBackfillHistory]);

  useEffect(() => {
    if (booting || !settings.autoBackfillHistory || isDemo || !positions.length) return;
    if (autoBackfillStartedRef.current) return;
    autoBackfillStartedRef.current = true;
    let cancelled = false;
    void backfillHistory()
      .then((result) => {
        if (cancelled) return;
        if (result.errors.length) {
          ctx.api.logger.warn(`Automatic history backfill: ${result.errors.join('; ')}`);
        } else {
          ctx.api.logger.info(
            `Automatic history backfill: ${result.written} written, ${result.skipped} skipped.`,
          );
        }
      })
      .catch((error) => {
        if (!cancelled) {
          ctx.api.logger.warn(
            `Automatic history backfill: ${error instanceof Error ? error.message : String(error)}`,
          );
        }
      });
    return () => {
      cancelled = true;
    };
  }, [booting, settings.autoBackfillHistory, isDemo, positions, backfillHistory, ctx]);

  useEffect(() => {
    if (booting || !settings.autoPushQuotes || isDemo || !valuations.length) return;
    if (
      lastQuotePushAt &&
      Date.now() - Date.parse(lastQuotePushAt) < QUOTE_PUSH_MIN_MS
    ) {
      return;
    }
    let cancelled = false;
    void pushValuations().then((result) => {
      if (!cancelled && result.errors.length) {
        ctx.api.logger.warn(`Automatic valuation push: ${result.errors.join('; ')}`);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [booting, settings.autoPushQuotes, isDemo, valuations, lastQuotePushAt, pushValuations, ctx]);

  const data: AddonData = {
    ctx,
    settings,
    effectiveSettings,
    updateSettings,
    offers,
    offersAt,
    izTable,
    izAt,
    catalyst,
    catalystAt,
    izPriceSources,
    feedUrl: effectiveFeedUrl(settings.dataFeedUrl),
    feed: feed
      ? {
          fetchedAt: feed.fetchedAt,
          generatedAt: feed.generatedAt,
          added: Object.keys(feed.series).filter((code) => !(code in CATALOG.series)).length,
        }
      : null,
    feedError,
    positions,
    valuations,
    scanErrors,
    liveErrors,
    catalystError,
    accountsScanned,
    refreshing,
    refreshLive,
    rescan,
    pushValuations,
    lastQuotePushAt,
    backfillHistory,
    isDemo,
    openSeries: (code) => setSheet({ kind: 'series', code }),
    openPosition: (valuation) => setSheet({ kind: 'position', valuation }),
    openCalculator: (code) => {
      setCalcSeed(code);
      setCalcKey((key) => key + 1);
      setTab('calculator');
      setSheet(null);
    },
  };

  return (
    <LocalizationProvider settings={settings}>
      <AddonContent
        data={data}
        tab={tab}
        setTab={setTab}
        booting={booting}
        sheet={sheet}
        setSheet={setSheet}
        settings={settings}
        offers={offers}
        izTable={izTable}
        catalyst={catalyst}
        izPriceSources={izPriceSources}
        refreshing={refreshing}
        liveErrors={liveErrors}
        refreshLive={refreshLive}
        calcKey={calcKey}
        calcSeed={calcSeed}
      />
    </LocalizationProvider>
  );
}

function AddonContent({
  data,
  tab,
  setTab,
  booting,
  sheet,
  setSheet,
  settings,
  offers,
  izTable,
  catalyst,
  izPriceSources,
  refreshing,
  liveErrors,
  refreshLive,
  calcKey,
  calcSeed,
}: {
  data: AddonData;
  tab: TabId;
  setTab: (tab: TabId) => void;
  booting: boolean;
  sheet: SheetState;
  setSheet: (state: SheetState) => void;
  settings: BondSettings;
  offers: Record<string, LiveOffer>;
  izTable: IzIndexationTable | null;
  catalyst: Record<string, CatalystQuote>;
  izPriceSources: Record<string, IzPriceSource>;
  refreshing: boolean;
  liveErrors: AddonData['liveErrors'];
  refreshLive: (showToast?: boolean) => Promise<void>;
  calcKey: number;
  calcSeed?: string;
}) {
  const { tr, date, lang } = useI18n();
  const lastUpdateLabel = data.offersAt
    ? tr('Data from {{date}}', { date: date(data.offersAt.slice(0, 10)) })
    : tr('Bundled data');

  return (
    <div className="wbo-root" lang={lang}>
      <header className="wbo-header">
        <div className="wbo-brand">
          <div className="wbo-logo" aria-hidden>
            <svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" strokeWidth="1.7">
              <path d="M3 9.5 12 4l9 5.5" />
              <path d="M5 9.5V20h14V9.5" />
              <path d="M9 20v-6h6v6" />
            </svg>
          </div>
          <div>
            <h1>{tr('Polish Treasury Bonds')}</h1>
            <p>{tr('Retail (EDO, COI, ROS, ROD, TOS, ROR, DOR, OTS) and wholesale IZ bonds')}</p>
          </div>
        </div>
        <div className="wbo-header-actions">
          <span className={`wbo-freshness ${liveErrors.length ? 'is-warn' : ''}`} title={lastUpdateLabel}>
            <span className="wbo-freshness-dot" />
            {lastUpdateLabel}
          </span>
          <Button variant="secondary" size="sm" onClick={() => void refreshLive(true)} disabled={refreshing}>
            {refreshing ? tr('Refreshing…') : tr('Refresh data')}
          </Button>
        </div>
      </header>

      <Tabs
        value={tab}
        onChange={setTab}
        items={[
          { id: 'portfolio', label: tr('Portfolio'), count: data.valuations.length || undefined },
          { id: 'offer', label: tr('Offer') },
          { id: 'calculator', label: tr('Calculator') },
          { id: 'data', label: tr('Data') },
        ]}
      />

      {booting ? (
        <div className="wbo-boot">
          <Spinner label={tr('Loading portfolio and MF data…')} />
        </div>
      ) : (
        <>
          {liveErrors.length && tab !== 'data' ? (
            <div className="wbo-banner is-warn">
              <div>
                {tr(
                  'Some online sources could not be refreshed. Valuations use the bundled data and the last cached snapshot.',
                )}
              </div>
              <Button size="sm" variant="ghost" onClick={() => setTab('data')}>
                {tr('Details')}
              </Button>
            </div>
          ) : null}

          {tab === 'portfolio' ? <PortfolioPage data={data} /> : null}
          {tab === 'offer' ? <OfferPage data={data} /> : null}
          {tab === 'calculator' ? (
            <CalculatorPage key={calcKey} data={data} initialSeries={calcSeed} />
          ) : null}
          {tab === 'data' ? <DataPage data={data} /> : null}
        </>
      )}

      <footer className="wbo-footer">
        <span>{tr('Created by {{author}}', { author: AUTHOR })}</span>
        <span className="wbo-footer-sep" aria-hidden>
          ·
        </span>
        <ExternalLink href={REPO_URL} label={tr('GitHub repository')} />
        <span className="wbo-footer-version">
          {tr('Version {{version}}', { version: VERSION })}
        </span>
      </footer>

      {sheet?.kind === 'series' ? (
        <SeriesSheet
          code={sheet.code}
          settings={settings}
          offers={offers}
          izTable={izTable}
          catalyst={catalyst}
          izPriceSources={izPriceSources}
          onClose={() => setSheet(null)}
          onCalculator={(code) => data.openCalculator(code)}
        />
      ) : null}

      {sheet?.kind === 'position' ? (
        <PositionSheet
          valuation={sheet.valuation}
          settings={settings}
          onClose={() => setSheet(null)}
          onSeries={(code) => setSheet({ kind: 'series', code })}
        />
      ) : null}
    </div>
  );
}
