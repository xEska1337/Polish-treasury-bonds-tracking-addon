import { useMemo, useState } from 'react';
import type { AddonData } from '../lib/app-context';
import type { BondType } from '../lib/types';
import { RETAIL_TYPES } from '../lib/types';
import {
  datasetAgeDays,
  effectiveGeneratedAt,
  isDatasetStale,
  latestSeriesCode,
  resolveRecord,
  searchSeriesCodes,
} from '../lib/catalog';
import { PRODUCTS, earlyRedemptionFee, seriesMonthYear } from '../lib/products';
import { addYears, toIso } from '../lib/dates';
import { useI18n } from '../lib/localization';
import { Badge, Button, Card, TypeDot } from '../components/ui';

function maturityOf(code: string, type: BondType): string | null {
  if (type === 'IZ') return null;
  const my = seriesMonthYear(code);
  if (!my) return null;
  return toIso(addYears(new Date(my.year, my.month - 1, 1), PRODUCTS[type].termYears));
}

export function OfferPage({ data }: { data: AddonData }) {
  const { offers } = data;
  const { tr, money, percent, date, quantity: fmtQty, monthYear } = useI18n();
  const [typeFilter, setTypeFilter] = useState<BondType | 'all'>('all');
  const [search, setSearch] = useState('');

  const current = RETAIL_TYPES.map((type) => {
    const code = latestSeriesCode(type, offers);
    const record = code ? resolveRecord(code, offers) : null;
    return { type, code, record };
  });

  const monthLabel = useMemo(() => {
    const starts = Object.values(offers)
      .map((offer) => offer.saleStart)
      .filter((value): value is string => Boolean(value))
      .sort();
    if (!starts.length) return null;
    return monthYear(starts[starts.length - 1]);
  }, [offers, monthYear]);

  const archive = useMemo(() => {
    const type = typeFilter === 'all' ? undefined : typeFilter;
    return searchSeriesCodes(offers, type, search, 300)
      .map((code) => {
        const record = resolveRecord(code, offers);
        return record ? { code, record } : null;
      })
      .filter(
        (view): view is { code: string; record: NonNullable<ReturnType<typeof resolveRecord>> } =>
          view !== null,
      );
  }, [offers, typeFilter, search]);

  const stale = isDatasetStale();

  return (
    <div className="wbo-page">
      <div className="wbo-section-head">
        <div>
          <h2>{monthLabel ? tr('Current offer — {{month}}', { month: monthLabel }) : tr('Current offer')}</h2>
          <p className="wbo-muted">
            {tr(
              'First-period rates and margins come from the Ministry of Finance pages (obligacjeskarbowe.pl). New monthly series appear here automatically after a data refresh.',
            )}
          </p>
        </div>
        <Button
          variant="secondary"
          size="sm"
          onClick={() => void data.refreshLive(true)}
          disabled={data.refreshing}
        >
          {data.refreshing ? tr('Refreshing…') : tr('Refresh offer')}
        </Button>
      </div>

      {stale ? (
        <div className="wbo-banner is-warn">
          <div>
            {tr(
              'The bundled series archive was generated on {{date}} ({{days}} days ago). Series issued after that date are not in the archive until the addon is rebuilt with fresh MF data (npm run data). The current offer is always fetched live.',
              {
                date: date(effectiveGeneratedAt().slice(0, 10)),
                days: datasetAgeDays(),
              },
            )}
          </div>
        </div>
      ) : null}

      <div className="wbo-products">
        {current.map(({ type, code, record }) => {
          const product = PRODUCTS[type as keyof typeof PRODUCTS];
          if (!record || !code) {
            return (
              <Card key={type} className="wbo-product is-missing">
                <div className="wbo-product-head">
                  <Badge type={type} />
                  <span className="wbo-muted">{tr('no data')}</span>
                </div>
                <div className="wbo-product-name">{tr(product.label)}</div>
              </Card>
            );
          }
          return (
            <Card key={type} className="wbo-product">
              <div className="wbo-product-head">
                <Badge type={type} />
                <span className="wbo-muted">
                  {product.termYears >= 1
                    ? product.termYears === 1 ? tr('1 year') : tr('{{count}} years', { count: product.termYears })
                    : tr('3 months')}
                </span>
              </div>
              <div className="wbo-product-name">{tr(product.label)}</div>
              <div className="wbo-product-rate">
                {percent(record.r[0])}
                <span>{tr('in period 1')}</span>
              </div>
              <div className="wbo-product-meta">
                {record.m != null && product.inflationIndexed ? (
                  <span>{tr('margin {{margin}} + inflation', { margin: percent(record.m) })}</span>
                ) : record.m != null && product.nbpIndexed ? (
                  <span>{tr('NBP rate + {{margin}}', { margin: percent(record.m) })}</span>
                ) : (
                  <span>{tr('fixed interest rate')}</span>
                )}
                <span>
                  {product.capitalization === 'annual'
                    ? tr('annual capitalisation')
                    : tr('no capitalisation')}
                </span>
                <span>
                  {tr('payout: {{timing}}', { timing: labelTiming(product.couponTiming, tr) })}
                </span>
              </div>
              <div className="wbo-product-window">
                <span className="wbo-muted">{tr('Series')}</span> <strong>{code}</strong>
                <span className="wbo-muted">{tr('sale window')}</span>
                <span>
                  {date(record.s)} – {date(record.e)}
                </span>
              </div>
              <div className="wbo-product-foot">
                <span className="wbo-muted">
                  {tr('early redemption fee {{fee}}', {
                    fee: money(earlyRedemptionFee(type, record.s ?? null)),
                  })}
                </span>
                <Button size="sm" variant="ghost" onClick={() => data.openSeries(code)}>
                  {tr('Details')} →
                </Button>
              </div>
            </Card>
          );
        })}
      </div>

      <Card>
        <div className="wbo-card-head">
          <div>
            <div className="wbo-card-title">{tr('Series issues')}</div>
            <div className="wbo-card-sub">
              {tr('Current and archived retail series. Pick a series to see its schedule and valuation.')}
            </div>
          </div>
          <div className="wbo-filters">
            <select
              className="wbo-input"
              value={typeFilter}
              onChange={(event) => setTypeFilter(event.target.value as BondType | 'all')}
            >
              <option value="all">{tr('All types')}</option>
              {RETAIL_TYPES.map((type) => (
                <option key={type} value={type}>
                  {type} — {tr(PRODUCTS[type as keyof typeof PRODUCTS].label)}
                </option>
              ))}
            </select>
            <input
              className="wbo-input"
              placeholder={tr('Search series, e.g. EDO1236')}
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
          </div>
        </div>

        <div className="wbo-table-wrap wbo-table-scroll">
          <table className="wbo-table">
            <thead>
              <tr>
                <th>{tr('Series')}</th>
                <th>{tr('Type')}</th>
                <th className="num">{tr('Period 1')}</th>
                <th className="num">{tr('Margin')}</th>
                <th>{tr('Sale window')}</th>
                <th>{tr('Maturity')}</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {archive.map((view) => (
                <tr key={view.code} className="wbo-row-click" onClick={() => data.openSeries(view.code)}>
                  <td>
                    <div className="wbo-symbol">
                      <TypeDot type={view.record.t} />
                      <strong>{view.code}</strong>
                    </div>
                  </td>
                  <td>{PRODUCTS[view.record.t as keyof typeof PRODUCTS]?.short ?? view.record.t}</td>
                  <td className="num">{percent(view.record.r[0])}</td>
                  <td className="num">{view.record.m != null ? percent(view.record.m) : '—'}</td>
                  <td className="wbo-nowrap">
                    {date(view.record.s)} – {date(view.record.e)}
                  </td>
                  <td>{date(maturityOf(view.code, view.record.t))}</td>
                  <td className="num">
                    <Button size="sm" variant="ghost" onClick={() => data.openCalculator(view.code)}>
                      {tr('Calculator')}
                    </Button>
                  </td>
                </tr>
              ))}
              {!archive.length ? (
                <tr>
                  <td colSpan={7} className="wbo-muted">
                    {tr('No series match the filter.')}
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>
        <div className="wbo-table-foot wbo-muted">
          {tr('Series: {{count}} · MF archive generated {{date}}', {
            count: fmtQty(archive.length),
            date: date(effectiveGeneratedAt().slice(0, 10)),
          })}
        </div>
      </Card>

      <p className="wbo-disclaimer">
        {tr(
          'Margins apply to periods after the first. For inflation-indexed bonds the Ministry of Finance sets the rate from the CPI index; future periods use the inflation assumption from the Data tab.',
        )}
      </p>
    </div>
  );
}

function labelTiming(
  timing: 'monthly' | 'annual' | 'atMaturity',
  tr: (text: string) => string,
): string {
  if (timing === 'monthly') return tr('monthly');
  if (timing === 'annual') return tr('annual');
  return tr('at redemption');
}
