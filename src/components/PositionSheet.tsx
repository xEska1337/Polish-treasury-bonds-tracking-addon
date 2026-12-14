import type { PositionValuation, BondSettings } from '../lib/types';
import { PRODUCTS, IZ_INFO } from '../lib/products';
import { useI18n } from '../lib/localization';
import { daysBetween, parseDate } from '../lib/dates';
import { Badge, Button, KeyValue, Sheet } from './ui';

export function PositionSheet({
  valuation,
  settings,
  onClose,
  onSeries,
}: {
  valuation: PositionValuation;
  settings: BondSettings;
  onClose: () => void;
  onSeries: (code: string) => void;
}) {
  const {
    tr,
    money,
    percent,
    date,
    quantity: fmtQty,
    signedMoney,
    signedPercent,
    relativeDays,
  } = useI18n();
  const { position } = valuation;
  const isIz = position.type === 'IZ';
  const product = isIz ? null : PRODUCTS[position.type as keyof typeof PRODUCTS];
  const cost = valuation.costForPosition ?? 0;
  const gain = valuation.gainForPosition ?? 0;
  const perBond = (value: number) =>
    valuation.quantity > 0 ? value / valuation.quantity : 0;
  const earlyFeeTotal = valuation.lots.reduce((sum, lot) => sum + lot.fee * lot.quantity, 0);
  const earlyTaxTotal = Math.max(
    0,
    valuation.totalValue - earlyFeeTotal - valuation.netIfRedeemed,
  );
  const maturityTaxTotal = Math.max(0, valuation.grossAtMaturity - valuation.netAtMaturity);
  const periodStart = parseDate(valuation.currentPeriod.start);
  const valuationDate = parseDate(valuation.date);
  const elapsedDays = periodStart && valuationDate ? daysBetween(periodStart, valuationDate) : 0;

  return (
    <Sheet
      open
      title={
        <span className="wbo-sheet-title-row">
          <Badge type={position.type}>{position.symbol}</Badge>
          <span>{product?.label ?? IZ_INFO.label}</span>
        </span>
      }
      subtitle={`${position.accountName} · ${fmtQty(valuation.quantity)} ${tr('bonds')} · ${tr('valued')} ${date(valuation.date)}`}
      onClose={onClose}
    >
      <div className="wbo-sheet-content">
        <div className="wbo-stats wbo-stats-sheet">
          <div className="wbo-stat">
            <div className="wbo-stat-label">{tr('Value')}</div>
            <div className="wbo-stat-value">{money(valuation.totalValue)}</div>
            <div className="wbo-stat-sub">{money(valuation.value)} {tr('per bond')}</div>
          </div>
          <div className="wbo-stat">
            <div className="wbo-stat-label">{tr('Accrued interest')}</div>
            <div className="wbo-stat-value">{money(valuation.totalAccrued)}</div>
            <div className="wbo-stat-sub">
              {money(valuation.accrued)} {tr('per bond')} · {money(valuation.base)} ×{' '}
              {percent(valuation.currentRate)} × {elapsedDays}/{valuation.currentPeriod.days}{' '}
              {tr('days')}
            </div>
          </div>
          <div className="wbo-stat">
            <div className="wbo-stat-label">{tr('Cost')}</div>
            <div className="wbo-stat-value">{money(cost)}</div>
            <div className="wbo-stat-sub">
              {valuation.quantity > 0 ? `${money(cost / valuation.quantity)} ${tr('per bond')}` : '—'}
            </div>
          </div>
          <div className={`wbo-stat ${gain >= 0 ? 'is-gain' : 'is-loss'}`}>
            <div className="wbo-stat-label">{tr('Gain')}</div>
            <div className="wbo-stat-value">{signedMoney(gain)}</div>
            <div className="wbo-stat-sub">{cost > 0 ? signedPercent(gain / cost) : '—'}</div>
          </div>
        </div>

        <div className="wbo-kv-grid">
          <KeyValue
            items={[
              { label: tr('Current rate'), value: percent(valuation.currentRate) },
              { label: tr('Maturity'), value: `${date(valuation.maturity)} (${relativeDays(valuation.maturity)})` },
              {
                label: tr('Coupons paid'),
                value:
                  valuation.couponsPaid > 0
                    ? money(valuation.couponsPaid)
                    : tr('none (capitalised)'),
              },
              {
                label: tr('Next event'),
                value: valuation.nextEvent
                  ? `${date(valuation.nextEvent.date)} · ${money(valuation.nextEvent.amount * valuation.quantity)}`
                  : valuation.maturity
                    ? tr('redemption')
                    : '—',
              },
            ]}
          />
          <KeyValue
            items={[
              {
                label: isIz
                  ? tr('Sale on Catalyst (gross)')
                  : tr('Early redemption value today (net)'),
                value: isIz
                  ? money(valuation.netIfRedeemed)
                  : `${money(valuation.netIfRedeemed)} (${money(perBond(valuation.netIfRedeemed))} ${tr('per bond')})`,
              },
              {
                label: isIz ? tr('Indexed nominal (today)') : tr('Early redemption fee'),
                value: isIz
                  ? money(valuation.grossAtMaturity)
                  : `− ${money(earlyFeeTotal)} (${money(valuation.fee)} ${tr('per bond')})`,
              },
              {
                label: tr('19% tax on interest (est.)'),
                value: isIz
                  ? tr('depends on investor')
                  : `${money(maturityTaxTotal)} (${money(perBond(maturityTaxTotal))} ${tr('per bond')})`,
              },
              {
                label: isIz ? tr('Accrued interest') : tr('Value at maturity (gross)'),
                value: isIz
                  ? money(valuation.iz?.accrued ?? 0)
                  : `${money(valuation.grossAtMaturity)} (${money(perBond(valuation.grossAtMaturity))} ${tr('per bond')})`,
              },
              {
                label: isIz ? tr('Clean price') : tr('Value at maturity (net)'),
                value: isIz
                  ? `${valuation.iz?.cleanPrice.toFixed(2)}%`
                  : `${money(valuation.netAtMaturity)} (${money(perBond(valuation.netAtMaturity))} ${tr('per bond')})`,
              },
            ]}
          />
        </div>

        {isIz && valuation.iz ? (
          <div className="wbo-kv-grid">
            <KeyValue
              items={[
                { label: tr('Indexed nominal'), value: money(valuation.iz.nominal) },
                { label: tr('Indexation factor'), value: valuation.iz.si.toFixed(5) },
              ]}
            />
            <KeyValue
              items={[
                { label: tr('Clean price'), value: `${valuation.iz.cleanPrice.toFixed(2)}%` },
                {
                  label: tr('Indexation source'),
                  value:
                    valuation.iz.source === 'indexation-table'
                      ? tr('MF daily table')
                      : tr('offline calculation'),
                },
              ]}
            />
          </div>
        ) : null}

        <div className="wbo-kv-grid">
          <KeyValue
            items={[
              { label: tr('Average value per bond'), value: money(perBond(valuation.totalValue)) },
              { label: tr('Average cost per bond'), value: money(perBond(cost)) },
              { label: tr('Average gain per bond'), value: signedMoney(perBond(gain)) },
              { label: tr('Average accrued per bond'), value: money(perBond(valuation.totalAccrued)) },
            ]}
          />
        </div>

        {!isIz ? (
          <div className="wbo-note">
            <div className="wbo-note-title">{tr('Early redemption breakdown (per position)')}</div>
            <div className="wbo-breakdown">
              <span>{tr('Bond value today (gross)')}</span>
              <strong>{money(valuation.totalValue)}</strong>
              <span>{tr('− early redemption fee')}</span>
              <strong>− {money(earlyFeeTotal)}</strong>
              <span>{tr('− 19% tax on interest after the fee')}</span>
              <strong>− {money(earlyTaxTotal)}</strong>
              <span>{tr('= cash received')}</span>
              <strong>{money(valuation.netIfRedeemed)}</strong>
            </div>
            <p className="wbo-muted">
              {tr(
                'The early redemption fee ({{fee}} per bond) is a fee, not the price of the bond. The {{net}} above is what you receive.',
                { fee: money(valuation.fee), net: money(perBond(valuation.netIfRedeemed)) },
              )}
            </p>
          </div>
        ) : null}

        <div className="wbo-note">
          {tr(
            'Maturity values are projections: future interest periods use the inflation assumption from the Data tab. They are not a guaranteed amount.',
          )}
        </div>

        <div>
          <div className="wbo-card-head">
            <div>
              <div className="wbo-card-title">{tr('Lots / purchases')}</div>
              <div className="wbo-card-sub">
                {tr('Every lot keeps its own purchase date and therefore its own interest schedule.')}
              </div>
            </div>
          </div>
          <div className="wbo-table-wrap">
            <table className="wbo-table">
              <thead>
                <tr>
                  <th>{tr('Purchase date')}</th>
                  <th className="num">{tr('Quantity')}</th>
                  <th className="num">{tr('Cost')}</th>
                  <th className="num">{tr('Value')}</th>
                  <th className="num">{tr('Gain')}</th>
                </tr>
              </thead>
              <tbody>
                {valuation.lots.map((lot, index) => (
                  <tr key={`${lot.date}-${index}`}>
                    <td>{date(lot.purchaseDate || lot.date)}</td>
                    <td className="num">{fmtQty(lot.quantity)}</td>
                    <td className="num">{money(lot.cost)}</td>
                    <td className="num">{money(lot.totalValue)}</td>
                    <td className={`num ${lot.gain >= 0 ? 'wbo-gain' : 'wbo-loss'}`}>
                      {signedMoney(lot.gain)}
                      <span className="wbo-cell-sub">{signedPercent(lot.gainPct)}</span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="wbo-note">
          {tr(
            'Accrued interest = capitalised base ({{base}} per bond) × current rate {{rate}} × {{elapsed}}/{{days}} days = {{accrued}} per bond.',
            {
              base: money(valuation.base),
              rate: percent(valuation.currentRate),
              elapsed: elapsedDays,
              days: valuation.currentPeriod.days,
              accrued: money(valuation.accrued),
            },
          )}
        </div>

        <div className="wbo-note">
          {settings.netTax
            ? tr('Portfolio values are gross; 19% tax is withheld at redemption or early redemption.')
            : tr('The 19% tax on interest income is included in the redemption and early-redemption scenarios.')}
        </div>

        <div className="wbo-sheet-actions">
          <Button variant="primary" onClick={() => onSeries(position.seriesCode)}>
            {tr('Series details {{series}}', { series: position.seriesCode })}
          </Button>
        </div>
      </div>
    </Sheet>
  );
}
