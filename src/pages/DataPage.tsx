import {
  datasetAgeDays,
  effectiveGeneratedAt,
  effectiveSeriesCount,
  isDatasetStale,
} from '../lib/catalog';
import type { AddonData } from '../lib/app-context';
import type { LanguageMode } from '../lib/types';
import { IZ_SERIES, IZ_INDICATORS } from '../lib/iz';
import { CATALYST_QUOTES_URL, IZ_TABLE_URL, OFFER_BASE } from '../lib/live';
import { useI18n } from '../lib/localization';
import { Button, Card, DraftNumberInput, ExternalLink, Field, Toggle } from '../components/ui';
import { HowToAddBond } from '../components/HowToAddBond';
import { AUTHOR, REPO_URL, VERSION } from '../lib/project';

export function DataPage({ data }: { data: AddonData }) {
  const { settings, updateSettings } = data;
  const { tr, money, percent, date, quantity } = useI18n();

  const offersCount = Object.values(data.offers).filter((offer) => !offer.error).length;
  const izDates = data.izTable ? Object.keys(data.izTable.days).sort() : [];
  const izSeries = data.izTable
    ? [...new Set(Object.values(data.izTable.days).flatMap((day) => Object.keys(day)))].sort()
    : [];
  const izCodes = [
    ...new Set([...Object.keys(IZ_SERIES), ...izSeries, ...Object.keys(data.catalyst)]),
  ].sort();
  const catalystCount = Object.keys(data.catalyst).length;
  const stale = isDatasetStale();

  return (
    <div className="wbo-page">
      <div className="wbo-section-head">
        <div>
          <h2>{tr('Data & settings')}</h2>
          <p className="wbo-muted">
            {tr(
              'The addon uses the current bond offer (obligacjeskarbowe.pl), the daily IZ indexation table and Catalyst quotes (gov.pl / gpwcatalyst.pl). The historical series archive is bundled at build time from the Ministry of Finance XLS file.',
            )}
          </p>
        </div>
      </div>

      <div className="wbo-split">
        <Card>
          <div className="wbo-card-head">
            <div>
              <div className="wbo-card-title">{tr('Online sources')}</div>
              <div className="wbo-card-sub">
                {tr('Last fetch: {{date}}', {
                  date: data.offersAt ? date(data.offersAt.slice(0, 10)) : tr('not fetched yet'),
                })}
              </div>
            </div>
            <Button
              variant="primary"
              size="sm"
              onClick={() => void data.refreshLive(true)}
              disabled={data.refreshing}
            >
              {data.refreshing ? tr('Fetching…') : tr('Refresh data')}
            </Button>
          </div>
          <ul className="wbo-sources">
            <li>
              <div>
                <strong>{tr('Retail offer')}</strong>
                <span className="wbo-muted">
                  {offersCount
                    ? tr('Series on sale: {{count}}', { count: offersCount })
                    : tr('no data fetched')}
                </span>
              </div>
              <Status ok={offersCount > 0} label={offersCount > 0 ? tr('OK') : tr('none')} />
            </li>
            <li>
              <div>
                <strong>{tr('IZ indexation table')}</strong>
                <span className="wbo-muted">
                  {izDates.length
                    ? `${izDates[0]} – ${izDates[izDates.length - 1]} · ${izSeries.join(', ')}`
                    : tr('no data fetched')}
                </span>
              </div>
              <Status ok={izDates.length > 0} label={izDates.length > 0 ? tr('OK') : tr('none')} />
            </li>
            <li>
              <div>
                <strong>{tr('Catalyst IZ quotes')}</strong>
                <span className="wbo-muted">
                  {!settings.catalystPrices
                    ? tr('automatic prices disabled')
                    : catalystCount
                      ? tr('Quoted bonds: {{count}} · fetched {{date}}', {
                          count: catalystCount,
                          date: data.catalystAt ? date(data.catalystAt.slice(0, 10)) : '—',
                        })
                      : tr('no quotes fetched')}
                </span>
                {settings.catalystPrices && data.catalystError ? (
                  <span className="wbo-muted wbo-cell-sub">
                    {tr(
                      'Catalyst could not be reached from this Wealthfolio host. IZ valuations fall back to par or the manual price.',
                    )}{' '}
                    {tr(data.catalystError)}
                    {data.catalystError === 'Check your input and try again.'
                      ? ` ${tr(
                          'This usually means the host has not approved gpwcatalyst.pl, or the Wealthfolio server cannot resolve it. Reinstall/update the addon and approve the host, check the server network, or turn off automatic Catalyst prices.',
                        )}`
                      : ''}
                  </span>
                ) : null}
              </div>
              <Status
                ok={!settings.catalystPrices || (catalystCount > 0 && !data.catalystError)}
                label={
                  !settings.catalystPrices
                    ? tr('off')
                    : data.catalystError
                      ? tr('error')
                      : catalystCount > 0
                        ? tr('OK')
                        : tr('none')
                }
              />
            </li>
            <li>
              <div>
                <strong>{tr('Series archive feed')}</strong>
                <span className="wbo-muted">
                  {data.feed
                    ? tr('+{{count}} series · generated {{date}}', {
                        count: data.feed.added,
                        date: date(data.feed.generatedAt.slice(0, 10)),
                      })
                    : data.feedUrl
                      ? tr('not fetched yet')
                      : tr('not configured')}
                </span>
                {data.feedError ? (
                  <span className="wbo-muted wbo-cell-sub">{data.feedError}</span>
                ) : null}
              </div>
              <Status
                ok={Boolean(data.feed) || !data.feedUrl}
                label={data.feed ? tr('OK') : data.feedUrl ? tr('none') : tr('off')}
              />
            </li>
            <li>
              <div>
                <strong>{tr('Bundled series archive')}</strong>
                <span className="wbo-muted">
                  {tr('Series: {{count}} · MF data generated {{date}} ({{days}} days ago)', {
                    count: quantity(effectiveSeriesCount()),
                    date: date(effectiveGeneratedAt().slice(0, 10)),
                    days: datasetAgeDays(),
                  })}
                </span>
              </div>
              <Status ok={!stale} label={stale ? tr('stale') : tr('OK')} />
            </li>
          </ul>

          {stale ? (
            <div className="wbo-errors">
              <strong>{tr('Bundled archive is older than 90 days')}</strong>
              <p>
                {tr(
                  'Series issued after {{date}} are missing from the archive (the current offer is still fetched live). Rebuild the addon with fresh data: npm run data && npm run bundle.',
                  { date: date(effectiveGeneratedAt().slice(0, 10)) },
                )}
              </p>
            </div>
          ) : null}

          {data.liveErrors.length ? (
            <div className="wbo-errors">
              <strong>{tr('Last fetch errors')}</strong>
              <ul>
                {data.liveErrors.map((error) => (
                  <li key={`${error.source}-${error.message}`}>
                    <strong>{sourceLabel(error.source, tr)}</strong> {tr(error.message)}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          <div className="wbo-links">
            <ExternalLink href={OFFER_BASE} label="obligacjeskarbowe.pl" />
            <ExternalLink href={IZ_TABLE_URL} label={tr('MF indexation factors')} />
            <ExternalLink href={CATALYST_QUOTES_URL} label={tr('Catalyst bond quotes')} />
          </div>
        </Card>

        <Card>
          <div className="wbo-card-title">{tr('Valuation assumptions')}</div>
          <p className="wbo-muted">
            {tr(
              'Future interest periods are not known yet. For inflation-indexed bonds the model uses the margin plus the inflation assumption; for ROR/DOR it uses the NBP reference rate and margin.',
            )}
          </p>
          <div className="wbo-form-row">
            <Field label={tr('Annual inflation (%)')}>
              <DraftNumberInput
                value={settings.inflation * 100}
                step="0.1"
                min={0}
                max={30}
                suffix="%"
                onCommit={(value) => updateSettings({ inflation: value / 100 })}
              />
            </Field>
            <Field label={tr('NBP reference rate (%)')}>
              <DraftNumberInput
                value={settings.nbp * 100}
                step="0.05"
                min={0}
                max={30}
                suffix="%"
                onCommit={(value) => updateSettings({ nbp: value / 100 })}
              />
            </Field>
          </div>
          <Toggle
            checked={settings.demoMode}
            onChange={(value) => updateSettings({ demoMode: value })}
            label={tr('Show demo portfolio when no bonds are found')}
          />
          <Toggle
            checked={settings.catalystPrices}
            onChange={(value) => updateSettings({ catalystPrices: value })}
            label={tr('Fetch IZ prices from Catalyst automatically')}
          />

          <div className="wbo-card-title wbo-mt">{tr('Series archive feed')}</div>
          <p className="wbo-muted">
            {tr(
              'Optional JSON feed with the current MF archive. When set, installed addons add series issued after the build without being rebuilt. Leave empty to use only the bundled archive.',
            )}
          </p>
          <Field label={tr('Feed URL')}>
            <input
              className="wbo-input"
              placeholder="https://raw.githubusercontent.com/owner/repo/main/data/retail-series.json"
              value={settings.dataFeedUrl ?? ''}
              onChange={(event) =>
                updateSettings({ dataFeedUrl: event.target.value.trim() || undefined })
              }
            />
          </Field>
          {data.feedUrl ? (
            <p className="wbo-muted">
              {tr('Feed: {{url}}', { url: data.feedUrl })}
            </p>
          ) : null}

          <div className="wbo-card-title wbo-mt">{tr('Language')}</div>
          <p className="wbo-muted">
            {tr(
              "Wealthfolio's language setting controls the interface, but it does not support Polish. Pick a language here to override it; formatting follows the host unless Polish is selected.",
            )}
          </p>
          <Field label={tr('Interface language')}>
            <select
              className="wbo-input"
              value={settings.language}
              onChange={(event) =>
                updateSettings({ language: event.target.value as LanguageMode })
              }
            >
              <option value="auto">{tr('Follow Wealthfolio')}</option>
              <option value="en">English</option>
              <option value="pl">Polski</option>
            </select>
          </Field>
        </Card>
      </div>

      <Card>
        <div className="wbo-card-head">
          <div>
            <div className="wbo-card-title">{tr('IZ clean prices')}</div>
            <div className="wbo-card-sub">
              {tr(
                'By default the last Catalyst transaction price is used (quoted in % of nominal). A manual value overrides Catalyst; “auto” removes the override.',
              )}
            </div>
          </div>
        </div>
        <div className="wbo-iz-prices">
          {izCodes.map((code) => {
            const params = IZ_SERIES[code];
            const auto = data.catalyst[code];
            const manual = settings.izPrices[code];
            const source =
              data.izPriceSources[code] ?? (manual != null ? 'manual' : auto ? 'catalyst' : 'par');
            return (
              <div className="wbo-iz-row" key={code}>
                <div>
                  <strong>{code}</strong>
                  <span className="wbo-muted">
                    {params
                      ? tr('coupon {{coupon}} · maturity {{maturity}}', {
                          coupon: percent(params.oprocentowanie),
                          maturity: date(params.wykup),
                        })
                      : tr('series from the MF table — no bundled issue parameters')}
                  </span>
                  <span className="wbo-muted wbo-cell-sub">
                    {auto
                      ? tr('Catalyst: {{price}} ({{market}}, {{time}})', {
                          price: `${auto.price.toFixed(2)}%`,
                          market: auto.market,
                          time: auto.time ?? '—',
                        })
                      : tr('no Catalyst trade')}
                  </span>
                </div>
                <div className="wbo-iz-quote">
                  <span className={`wbo-status ${source === 'manual' ? 'is-warn' : 'is-ok'}`}>
                    {source === 'manual'
                      ? tr('manual')
                      : source === 'catalyst'
                        ? tr('Catalyst')
                        : tr('par')}
                  </span>
                  <DraftNumberInput
                    className="wbo-input-sm-wrap"
                    value={manual ?? auto?.price ?? 100}
                    step="0.01"
                    min={0}
                    max={500}
                    suffix="%"
                    onCommit={(value) =>
                      updateSettings({ izPrices: { ...settings.izPrices, [code]: value } })
                    }
                  />
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() =>
                      updateSettings({ izPrices: { ...settings.izPrices, [code]: null } })
                    }
                    disabled={manual == null}
                  >
                    {tr('auto')}
                  </Button>
                </div>
              </div>
            );
          })}
        </div>
        <p className="wbo-muted">
          {tr('Indexation: the latest bundled monthly index is {{date}}. The daily MF table is used whenever it covers the valuation date. IZ prices refresh with the other online sources.', {
            date: date(Object.keys(IZ_INDICATORS).sort().slice(-1)[0] + '-01'),
          })}
        </p>
      </Card>

      <div className="wbo-split">
        <Card>
          <div className="wbo-card-title">{tr('Wealthfolio integration')}</div>
          <p className="wbo-muted">
            {tr(
              "Addon valuations are not part of Wealthfolio's own totals until they are written as manual quotes. Use Write valuations to Wealthfolio on the Portfolio tab to push the current dirty value of every bond and recalculate the portfolio.",
            )}
          </p>
          <p className="wbo-muted">
            {tr(
              'Use Backfill daily valuation history on the Portfolio tab to create the daily quote series for Wealthfolio charts.',
            )}
          </p>
          <Toggle
            checked={settings.autoPushQuotes}
            onChange={(value) => updateSettings({ autoPushQuotes: value })}
            label={tr('Update Wealthfolio automatically while the addon is open')}
          />
          <p className="wbo-muted">
            {tr(
              'At most once every 12 hours. Wealthfolio does not run add-ons in the background, so this only happens when you open the addon; otherwise use the button on the Portfolio tab.',
            )}
          </p>
          <Toggle
            checked={settings.autoBackfillHistory}
            onChange={(value) => updateSettings({ autoBackfillHistory: value })}
            label={tr('Backfill daily valuation history automatically when the addon opens')}
          />
          <p className="wbo-muted">
            {tr(
              'Missing days are added when you open the addon; existing days are always skipped. Works only while the addon is open.',
            )}
          </p>
          {data.lastQuotePushAt ? (
            <p className="wbo-muted">
              {tr('Last written {{date}} at {{time}} UTC.', {
                date: date(data.lastQuotePushAt.slice(0, 10)),
                time: data.lastQuotePushAt.slice(11, 16),
              })}
            </p>
          ) : null}
          <p className="wbo-warning">
            {tr(
              'Manual quotes replace provider prices for those assets. They can be overwritten by a later market sync in Wealthfolio.',
            )}
          </p>
        </Card>

        <Card>
          <div className="wbo-card-title">{tr('Diagnostics')}</div>
          <ul className="wbo-sources">
            <li>
              <div>
                <strong>{tr('Accounts scanned')}</strong>
                <span className="wbo-muted">{data.accountsScanned}</span>
              </div>
            </li>
            <li>
              <div>
                <strong>{tr('Bond positions')}</strong>
                <span className="wbo-muted">{data.valuations.length}</span>
              </div>
            </li>
            <li>
              <div>
                <strong>{tr('Demo mode')}</strong>
                <span className="wbo-muted">{data.isDemo ? tr('on') : tr('off')}</span>
              </div>
            </li>
          </ul>
          {data.scanErrors.length ? (
            <div className="wbo-errors">
              <strong>{tr('Portfolio read errors')}</strong>
              <ul>
                {data.scanErrors.map((error) => (
                  <li key={error}>{error}</li>
                ))}
              </ul>
            </div>
          ) : (
            <p className="wbo-muted">{tr('No portfolio read errors.')}</p>
          )}
        </Card>

        <Card>
          <div className="wbo-card-title">{tr('Project')}</div>
          <p>{tr('Created by {{author}}', { author: AUTHOR })}</p>
          <p className="wbo-muted">{tr('Source code, releases and issue tracker:')}</p>
          <ExternalLink href={REPO_URL} label={tr('GitHub repository')} />
          <code className="wbo-repo-url">{REPO_URL}</code>
          <p className="wbo-muted">{tr('Version {{version}}', { version: VERSION })}</p>
        </Card>
      </div>

      <HowToAddBond />

      <p className="wbo-disclaimer">
        {tr(
          'This addon is not affiliated with the Ministry of Finance. Data is informational and valuations are estimates based on public interest rules. Total value of positions: {{total}}.',
          { total: money(data.valuations.reduce((sum, v) => sum + v.totalValue, 0)) },
        )}
      </p>
    </div>
  );
}

function sourceLabel(
  source: 'offer' | 'iz' | 'feed',
  tr: (text: string) => string,
): string {
  if (source === 'offer') return tr('Offer');
  if (source === 'iz') return tr('IZ indexation table');
  return tr('Series archive feed');
}

function Status({ ok, label }: { ok: boolean; label: string }) {
  return <span className={`wbo-status ${ok ? 'is-ok' : 'is-warn'}`}>{label}</span>;
}
