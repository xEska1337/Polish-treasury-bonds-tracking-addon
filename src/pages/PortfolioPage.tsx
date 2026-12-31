import { useState } from 'react';
import type { AddonData } from '../lib/app-context';
import { PRODUCTS, IZ_INFO } from '../lib/products';
import { toIso, today } from '../lib/dates';
import { useI18n } from '../lib/localization';
import { Button, Card, EmptyState, Stat, TypeDot } from '../components/ui';
import { HowToAddBond } from '../components/HowToAddBond';

export function PortfolioPage({ data }: { data: AddonData }) {
  const { valuations, settings, updateSettings, isDemo } = data;
  const { tr, money, percent, quantity: fmtQty, date, signedMoney, signedPercent, relativeDays } =
    useI18n();

  const knownKeys = new Set(valuations.map((valuation) => valuation.position.key));
  const unknownPositions = data.positions.filter((position) => !knownKeys.has(position.key));

  const [pushing, setPushing] = useState(false);
  const [backfilling, setBackfilling] = useState(false);
  const [historyProgress, setHistoryProgress] = useState<{
    done: number;
    total: number;
    symbol: string;
  } | null>(null);

  const totals = valuations.reduce(
    (acc, v) => {
      acc.value += v.totalValue;
      acc.accrued += v.totalAccrued;
      acc.cost += v.costForPosition ?? 0;
      acc.gain += v.gainForPosition ?? 0;
      acc.coupons += v.couponsPaid;
      acc.rateWeight += v.currentRate * v.totalValue;
      return acc;
    },
    { value: 0, accrued: 0, cost: 0, gain: 0, coupons: 0, rateWeight: 0 },
  );

  const weightedRate = totals.value > 0 ? totals.rateWeight / totals.value : 0;

  const nextEvents = valuations
    .filter((v) => v.nextEvent)
    .map((v) => ({
      ...v.nextEvent!,
      total: (v.nextEvent!.amount ?? 0) * v.quantity,
      symbol: v.position.symbol,
    }))
    .sort((a, b) => a.date.localeCompare(b.date));
  const next = nextEvents[0];

  const pushValuations = async () => {
    if (!valuations.length || pushing) return;
    setPushing(true);
    try {
      const result = await data.pushValuations();
      if (result.written) {
        data.ctx.api.toast.success(
          tr('Manual quotes written: {{count}}', { count: result.written }),
        );
      }
      for (const error of result.errors) data.ctx.api.toast.error(error);
    } catch (error) {
      data.ctx.api.toast.error(`${tr('Could not write valuations')}: ${String(error)}`);
    } finally {
      setPushing(false);
    }
  };

  const backfillHistory = async () => {
    if (!valuations.length || backfilling) return;
    setBackfilling(true);
    setHistoryProgress(null);
    try {
      const result = await data.backfillHistory((done, total, symbol) =>
        setHistoryProgress({ done, total, symbol }),
      );
      if (result.written) {
        data.ctx.api.toast.success(
          tr('History quotes written: {{count}}', { count: result.written }),
        );
      } else if (!result.errors.length) {
        data.ctx.api.toast.info(tr('Daily history is already up to date.'));
      }
      for (const error of result.errors) data.ctx.api.toast.error(error);
    } catch (error) {
      data.ctx.api.toast.error(`${tr('Could not write history')}: ${String(error)}`);
    } finally {
      setBackfilling(false);
      setHistoryProgress(null);
    }
  };

  if (!valuations.length) {
    return (
      <div className="wbo-page">
        <EmptyState
          title={tr('No bonds found in your portfolio')}
          action={
            <Button variant="primary" onClick={() => updateSettings({ demoMode: true })}>
              {tr('Show demo portfolio')}
            </Button>
          }
        >
          <HowToAddBond compact />
          <p className="wbo-muted">
            {tr(
              'If bonds are already recorded, check the Data tab — the sources may need refreshing, or the required permissions may not be granted.',
            )}
          </p>
          {data.scanErrors.length ? (
            <ul className="wbo-errors">
              {data.scanErrors.map((error) => (
                <li key={error}>{error}</li>
              ))}
            </ul>
          ) : null}
        </EmptyState>
      </div>
    );
  }

  return (
    <div className="wbo-page">
      {unknownPositions.length ? (
        <div className="wbo-banner is-warn">
          <div>
            {tr('Could not value positions ({{count}}): {{symbols}}. Check that the series exists (e.g. EDO1236) and refresh the source data.', {
              count: unknownPositions.length,
              symbols: unknownPositions.map((position) => position.symbol).join(', '),
            })}
          </div>
          <Button size="sm" variant="ghost" onClick={() => void data.refreshLive(true)}>
            {tr('Refresh data')}
          </Button>
        </div>
      ) : null}

      {isDemo ? (
        <div className="wbo-banner">
          <div>
            <strong>{tr('Demo portfolio.')}</strong>{' '}
            {tr('These are sample positions — they do not come from your Wealthfolio account.')}
          </div>
          <Button size="sm" variant="ghost" onClick={() => updateSettings({ demoMode: false })}>
            {tr('Hide demo')}
          </Button>
        </div>
      ) : null}

      <div className="wbo-stats">
        <Stat
          label={tr('Bond value')}
          value={money(totals.value)}
          sub={tr('Positions: {{count}} · cost {{cost}}', {
            count: valuations.length,
            cost: money(totals.cost),
          })}
        />
        <Stat
          label={tr('Accrued interest')}
          value={money(totals.accrued)}
          sub={
            totals.coupons > 0
              ? tr('coupons paid: {{amount}}', { amount: money(totals.coupons) })
              : tr('capitalised into value')
          }
        />
        <Stat
          label={tr('Total gain')}
          value={signedMoney(totals.gain)}
          tone={totals.gain >= 0 ? 'gain' : 'loss'}
          sub={totals.cost > 0 ? signedPercent(totals.gain / totals.cost) : undefined}
        />
        <Stat label={tr('Average rate')} value={percent(weightedRate)} sub={tr('annual, current period')} />
        <Stat
          label={tr('Next event')}
          value={next ? date(next.date) : '—'}
          sub={
            next
              ? `${next.label} · ${money(next.total)} · ${next.symbol} (${relativeDays(next.date)})`
              : tr('no scheduled events')
          }
        />
      </div>

      <Card className="wbo-list-card">
        <div className="wbo-card-head">
          <div>
            <div className="wbo-card-title">{tr('Positions')}</div>
            <div className="wbo-card-sub">
              {tr('Valued on {{date}}. Click a row to see the series and lot details.', {
                date: date(toIso(today())),
              })}
            </div>
          </div>
          <Button size="sm" variant="secondary" onClick={() => void data.rescan()}>
            {tr('Refresh portfolio')}
          </Button>
        </div>

        <div className="wbo-table-wrap">
          <table className="wbo-table wbo-positions">
            <thead>
              <tr>
                <th>{tr('Series')}</th>
                <th>{tr('Account')}</th>
                <th className="num">{tr('Quantity')}</th>
                <th>{tr('Purchased')}</th>
                <th>{tr('Maturity')}</th>
                <th className="num">{tr('Rate')}</th>
                <th className="num">{tr('Accrued')}</th>
                <th className="num">{tr('Value')}</th>
                <th className="num">{tr('Gain')}</th>
              </tr>
            </thead>
            <tbody>
              {valuations.map((valuation) => {
                const product =
                  valuation.position.type === 'IZ' ? null : PRODUCTS[valuation.position.type];
                const gain = valuation.gainForPosition ?? 0;
                const cost = valuation.costForPosition ?? 0;
                return (
                  <tr
                    key={valuation.position.key}
                    className="wbo-row-click"
                    onClick={() => data.openPosition(valuation)}
                  >
                    <td>
                      <div className="wbo-symbol">
                        <TypeDot type={valuation.position.type} />
                        <div>
                          <strong>{valuation.position.symbol}</strong>
                          <span className="wbo-muted">
                            {product?.short ?? IZ_INFO.short} · {tr(product?.label ?? IZ_INFO.label)}
                          </span>
                        </div>
                      </div>
                    </td>
                    <td className="wbo-muted">{valuation.position.accountName}</td>
                    <td className="num">{fmtQty(valuation.quantity)}</td>
                    <td>
                      {valuation.position.lots.length === 1
                        ? date(valuation.position.lots[0].date)
                        : tr('Lots: {{count}}', { count: valuation.position.lots.length })}
                    </td>
                    <td>
                      {date(valuation.maturity)}
                      <span className="wbo-muted wbo-cell-sub">
                        {relativeDays(valuation.maturity)}
                      </span>
                    </td>
                    <td className="num">{percent(valuation.currentRate)}</td>
                    <td className="num">{money(valuation.totalAccrued)}</td>
                    <td className="num">{money(valuation.totalValue)}</td>
                    <td className={`num ${gain >= 0 ? 'wbo-gain' : 'wbo-loss'}`}>
                      {signedMoney(gain)}
                      <span className="wbo-cell-sub">
                        {cost > 0 ? signedPercent(gain / cost) : ''}
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Card>

      <Card>
        <div className="wbo-card-head">
          <div>
            <div className="wbo-card-title">{tr('Wealthfolio valuation')}</div>
            <div className="wbo-card-sub">
              {tr(
                "The figures above are calculated by this addon. Wealthfolio's own dashboard and net-worth totals include them only after the computed value is written as a manual quote for each bond asset.",
              )}
            </div>
          </div>
          <Button
            variant="primary"
            size="sm"
            onClick={() => void pushValuations()}
            disabled={pushing || !valuations.length}
          >
            {pushing ? tr('Writing…') : tr('Write valuations to Wealthfolio')}
          </Button>
        </div>
        <p className="wbo-muted">
          {tr(
            'Wealthfolio builds the price chart from quotes. With a single quote it is just one point; backfill writes one manual quote per day from each purchase date to today, so the curve follows daily bond accrual.',
          )}
        </p>
        <div className="wbo-form-actions">
          <Button variant="secondary" size="sm" onClick={() => void backfillHistory()} disabled={backfilling}>
            {backfilling
              ? historyProgress
                ? tr('Writing history: {{done}}/{{total}} ({{symbol}})', historyProgress)
                : tr('Writing history…')
              : tr('Backfill daily valuation history')}
          </Button>
        </div>
        <p className="wbo-muted">
          {tr(
            'Existing days are skipped, so it is safe to run again. Up to 2000 points per bond; if a holding is longer, older points are sampled.',
          )}
        </p>
        <p className="wbo-warning">
          {tr(
            'Manual quotes replace provider prices for these assets. The operation is reversible only by syncing market data again in Wealthfolio.',
          )}
        </p>
        <p className="wbo-muted">
          {settings.autoPushQuotes
            ? tr(
                'Automatic updates are on: valuations are written when you open the addon or refresh data, at most once every 12 hours.',
              )
            : tr(
                'Automatic updates are off — use the button, or enable them in Data → Wealthfolio integration.',
              )}
        </p>
        <p className="wbo-muted">
          {settings.autoBackfillHistory
            ? tr(
                'Automatic history backfill is on: missing days are written when you open the addon.',
              )
            : tr(
                'Automatic history backfill is off — use the button, or enable it in Data → Wealthfolio integration.',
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
      </Card>

      <div className="wbo-split">
        <Card className="wbo-mini-card">
          <div className="wbo-card-title">{tr('Portfolio mix')}</div>
          <Allocation valuations={valuations} />
        </Card>
        <Card className="wbo-mini-card">
          <div className="wbo-card-title">{tr('Scheduled cash flows')}</div>
          {nextEvents.length ? (
            <ul className="wbo-events">
              {nextEvents.slice(0, 5).map((event, index) => (
                <li key={`${event.symbol}-${event.date}-${index}`}>
                  <div>
                    <strong>{date(event.date)}</strong>
                    <span className="wbo-muted">
                      {event.symbol} · {event.label}
                    </span>
                  </div>
                  <div className="wbo-right">
                    <strong>{money(event.total)}</strong>
                    <span className="wbo-muted">{relativeDays(event.date)}</span>
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <p className="wbo-muted">{tr('No scheduled coupons — bonds capitalise interest.')}</p>
          )}
        </Card>
      </div>

      <p className="wbo-disclaimer">
        {tr(
          'Valuations are informational: they use the interest rates published by the Ministry of Finance and assumptions about future inflation ({{inflation}}) and the NBP reference rate ({{nbp}}). This is not investment advice.',
          {
            inflation: percent(settings.inflation),
            nbp: percent(settings.nbp),
          },
        )}
      </p>
    </div>
  );
}

function Allocation({ valuations }: { valuations: AddonData['valuations'] }) {
  const { money, percent } = useI18n();
  const byType = new Map<string, number>();
  let total = 0;
  for (const valuation of valuations) {
    byType.set(
      valuation.position.type,
      (byType.get(valuation.position.type) ?? 0) + valuation.totalValue,
    );
    total += valuation.totalValue;
  }
  const rows = [...byType.entries()].sort((a, b) => b[1] - a[1]);
  return (
    <div className="wbo-allocation">
      <div className="wbo-allocation-bar">
        {rows.map(([type, value]) => (
          <span
            key={type}
            style={{
              width: `${total > 0 ? (value / total) * 100 : 0}%`,
              background:
                type === 'IZ' ? IZ_INFO.color : PRODUCTS[type as keyof typeof PRODUCTS]?.color,
            }}
            title={`${type}: ${money(value)}`}
          />
        ))}
      </div>
      <ul className="wbo-legend">
        {rows.map(([type, value]) => (
          <li key={type}>
            <span
              className="wbo-legend-dot"
              style={{
                background:
                  type === 'IZ' ? IZ_INFO.color : PRODUCTS[type as keyof typeof PRODUCTS]?.color,
              }}
            />
            <span>{type}</span>
            <span className="wbo-muted">{percent(total > 0 ? value / total : 0)}</span>
            <span className="num">{money(value)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
