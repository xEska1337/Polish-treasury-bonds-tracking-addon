import { useMemo, useState } from 'react';
import type { AddonData } from '../lib/app-context';
import type { BondType } from '../lib/types';
import { RETAIL_TYPES } from '../lib/types';
import { latestSeriesCode, resolveRecord, seriesViews } from '../lib/catalog';
import { PRODUCTS, typeFromSymbol, earlyRedemptionFee } from '../lib/products';
import { valueIzPosition, valuePath, valueRetail } from '../lib/engine';
import { IZ_SERIES } from '../lib/iz';
import { toIso, today } from '../lib/dates';
import { useI18n } from '../lib/localization';
import { isValidDecimalDraft, parseDecimal } from '../lib/numbers';
import { Button, Card, Field, LineChart, RateSchedule, Stat } from '../components/ui';

interface FormState {
  type: BondType;
  code: string;
  purchase: string;
  quantity: string;
  price: string;
  asOf: string;
  izPrice: string;
  izPurchasePrice: string;
}

function initialForm(initialSeries: string | undefined, data: AddonData): FormState {
  const type = (initialSeries ? typeFromSymbol(initialSeries) : null) ?? 'EDO';
  const code = initialSeries ?? latestSeriesCode(type, data.offers) ?? 'EDO1236';
  const record = type === 'IZ' ? null : resolveRecord(code, data.offers);
  const autoIzPrice = type === 'IZ' ? (data.effectiveSettings.izPrices[code] ?? 100) : undefined;
  return {
    type,
    code,
    purchase: record?.s ?? toIso(today()),
    quantity: '10',
    price: String(record?.ip ?? (type === 'IZ' ? 1000 : 100)),
    asOf: toIso(today()),
    izPrice: String(autoIzPrice ?? 100),
    izPurchasePrice: String(autoIzPrice ?? 100),
  };
}

export function CalculatorPage({
  data,
  initialSeries,
}: {
  data: AddonData;
  initialSeries?: string;
}) {
  const { tr, money, percent, date, quantity: fmtQty, signedMoney, signedPercent } = useI18n();
  const [form, setForm] = useState<FormState>(() => initialForm(initialSeries, data));

  const type = form.type;
  const isIz = type === 'IZ';
  const codes = useMemo(() => {
    if (isIz) return Object.keys(IZ_SERIES);
    return seriesViews(data.offers, type, 200).map((view) => view.code);
  }, [data.offers, type, isIz]);

  const record = isIz ? null : resolveRecord(form.code, data.offers);
  const quantity = Math.max(0, parseDecimal(form.quantity));
  const price = Math.max(0, parseDecimal(form.price));
  const asOf = form.asOf || toIso(today());

  const valuation = useMemo(() => {
    if (!quantity) return null;
    if (isIz) {
      const settings = {
        ...data.effectiveSettings,
        izPrices: {
          ...data.effectiveSettings.izPrices,
          [form.code]: parseDecimal(form.izPrice) || 100,
        },
      };
      return valueIzPosition(form.code, asOf, quantity, settings, data.izTable);
    }
    if (!record) return null;
    return valueRetail(form.code, record, form.purchase, asOf, quantity, data.effectiveSettings);
  }, [
    isIz,
    form.code,
    form.purchase,
    form.izPrice,
    asOf,
    quantity,
    record,
    data.effectiveSettings,
    data.izTable,
  ]);

  const chart = useMemo(() => {
    if (isIz || !record || !valuation) return [];
    const start = form.purchase;
    return valuePath(
      form.code,
      record,
      record.t,
      start,
      start,
      valuation.maturity,
      data.effectiveSettings,
      data.izTable,
      80,
    );
  }, [form.code, form.purchase, record, valuation, isIz, data.effectiveSettings, data.izTable]);


  const izPurchaseValuation = useMemo(() => {
    if (!isIz || !quantity) return null;
    const settings = {
      ...data.effectiveSettings,
      izPrices: {
        ...data.effectiveSettings.izPrices,
        [form.code]: parseDecimal(form.izPurchasePrice) || 100,
      },
    };
    return valueIzPosition(form.code, form.purchase, quantity, settings, data.izTable);
  }, [isIz, quantity, form.code, form.izPurchasePrice, form.purchase, data.effectiveSettings, data.izTable]);

  const cost = isIz ? izPurchaseValuation?.totalValue ?? 0 : quantity * price;
  const gain = valuation ? valuation.totalValue + valuation.couponsPaid * quantity - cost : 0;
  const catalystQuote = isIz ? data.catalyst[form.code] : undefined;

  const changeType = (next: BondType) => {
    const nextCode =
      next === 'IZ' ? Object.keys(IZ_SERIES)[0] : (latestSeriesCode(next, data.offers) ?? '');
    const nextRecord = next === 'IZ' ? null : resolveRecord(nextCode, data.offers);
    setForm({
      type: next,
      code: nextCode,
      purchase: nextRecord?.s ?? toIso(today()),
      quantity: form.quantity,
      price: String(nextRecord?.ip ?? (next === 'IZ' ? 1000 : 100)),
      asOf: form.asOf,
      izPrice: String(data.effectiveSettings.izPrices[nextCode] ?? 100),
      izPurchasePrice: String(data.effectiveSettings.izPrices[nextCode] ?? 100),
    });
  };

  const changeCode = (nextCode: string) => {
    const nextRecord = isIz ? null : resolveRecord(nextCode, data.offers);
    setForm((current) => ({
      ...current,
      code: nextCode,
      purchase: nextRecord?.s ?? current.purchase,
      price: String(nextRecord?.ip ?? current.price),
      izPrice: String(data.effectiveSettings.izPrices[nextCode] ?? current.izPrice),
      izPurchasePrice: String(data.effectiveSettings.izPrices[nextCode] ?? current.izPurchasePrice),
    }));
  };

  return (
    <div className="wbo-page">
      <div className="wbo-section-head">
        <div>
          <h2>{tr('Bond calculator')}</h2>
          <p className="wbo-muted">
            {tr(
              'Fill the fields below; every field has a short explanation. Results update as you change them.',
            )}
          </p>
        </div>
      </div>

      <div className="wbo-calculator">
        <Card className="wbo-calc-form">
          <div className="wbo-card-title">{tr('Parameters')}</div>

          <Field
            label={tr('Bond type')}
            hint={tr(
              'Retail products (OTS, ROR, DOR, TOS, COI, EDO, ROS, ROD) or wholesale IZ. Changing it resets the series and price.',
            )}
          >
            <select
              className="wbo-input"
              value={type}
              onChange={(event) => changeType(event.target.value as BondType)}
            >
              {RETAIL_TYPES.map((retailType) => (
                <option key={retailType} value={retailType}>
                  {tr(PRODUCTS[retailType as keyof typeof PRODUCTS].label)}
                </option>
              ))}
              <option value="IZ">{tr('Wholesale bonds IZ')}</option>
            </select>
          </Field>

          <Field
            label={tr('Series')}
            hint={tr(
              'Series code from the bond or issue letter, e.g. EDO0536. It determines the rate schedule and maturity.',
            )}
          >
            <select
              className="wbo-input"
              value={form.code}
              onChange={(event) => changeCode(event.target.value)}
            >
              {codes.map((code) => (
                <option key={code} value={code}>
                  {code}
                </option>
              ))}
            </select>
          </Field>

          <div className="wbo-form-row">
            <Field
              label={tr('Purchase date')}
              hint={`${tr(
                'Actual purchase or transfer-in date. For retail bonds the interest periods are counted from this day.',
              )} ${tr('Selected: {{date}}', { date: form.purchase })}`}
            >
              <input
                type="date"
                className="wbo-input"
                value={form.purchase}
                onChange={(event) => setForm({ ...form, purchase: event.target.value })}
              />
            </Field>
            <Field
              label={tr('Number of bonds')}
              hint={tr(
                'Quantity in bonds, not PLN. Nominal is 100 PLN for retail bonds and 1000 PLN for IZ.',
              )}
            >
              <input
                type="text"
                inputMode="decimal"
                className="wbo-input"
                value={form.quantity}
                onChange={(event) => {
                  if (isValidDecimalDraft(event.target.value)) {
                    setForm({ ...form, quantity: event.target.value });
                  }
                }}
              />
            </Field>
          </div>

          {isIz ? (
            <div className="wbo-form-row">
              <Field
                label={tr('Purchase clean price (% of nominal)')}
                hint={tr(
                  'Clean price you paid at purchase, in % of nominal (e.g. 87.58). Cost = this price × indexed nominal at the purchase date + accrued interest at purchase.',
                )}
              >
                <input
                  type="text"
                  inputMode="decimal"
                  className="wbo-input"
                  value={form.izPurchasePrice}
                  onChange={(event) => {
                    if (isValidDecimalDraft(event.target.value)) {
                      setForm({ ...form, izPurchasePrice: event.target.value });
                    }
                  }}
                />
              </Field>
              <Field
                label={tr('Valuation date')}
                hint={`${tr(
                  'Date to value on. Keep today for the current value, or pick a past date to see the historical value.',
                )} ${tr('Selected: {{date}}', { date: form.asOf })}`}
              >
                <input
                  type="date"
                  className="wbo-input"
                  value={form.asOf}
                  onChange={(event) => setForm({ ...form, asOf: event.target.value })}
                />
              </Field>
            </div>
          ) : (
            <div className="wbo-form-row">
              <Field
                label={tr('Purchase price (PLN per 100 PLN)')}
                hint={tr(
                  'Price paid per bond: usually 100 PLN, or 99.90 PLN for bonds bought with the exchange price.',
                )}
              >
                <input
                  type="text"
                  inputMode="decimal"
                  className="wbo-input"
                  value={form.price}
                  onChange={(event) => {
                    if (isValidDecimalDraft(event.target.value)) {
                      setForm({ ...form, price: event.target.value });
                    }
                  }}
                />
              </Field>
              <Field
                label={tr('Valuation date')}
                hint={`${tr(
                  'Date to value on. Keep today for the current value, or pick a past date to see the historical value.',
                )} ${tr('Selected: {{date}}', { date: form.asOf })}`}
              >
                <input
                  type="date"
                  className="wbo-input"
                  value={form.asOf}
                  onChange={(event) => setForm({ ...form, asOf: event.target.value })}
                />
              </Field>
            </div>
          )}

          {isIz ? (
            <Field
              label={tr('Current clean price (% of nominal)')}
              hint={
                catalystQuote
                  ? tr('Catalyst last trade: {{price}} ({{market}}, {{time}}). This field is your current market price; edit it to test scenarios.', {
                      price: `${catalystQuote.price.toFixed(2)}%`,
                      market: catalystQuote.market,
                      time: catalystQuote.time ?? '—',
                    })
                  : tr(
                      'No Catalyst trade found; the field value (100% by default) is used. Enter a clean price in % of nominal for the current valuation.',
                    )
              }
            >
              <input
                type="text"
                inputMode="decimal"
                className="wbo-input"
                value={form.izPrice}
                onChange={(event) => {
                  if (isValidDecimalDraft(event.target.value)) {
                    setForm({ ...form, izPrice: event.target.value });
                  }
                }}
              />
            </Field>
          ) : null}

          <div className="wbo-calc-buttons">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setForm({ ...form, asOf: toIso(today()) })}
            >
              {tr('Value today')}
            </Button>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                if (record?.s) setForm({ ...form, purchase: record.s });
              }}
              disabled={!record?.s}
            >
              {tr('First sale day')}
            </Button>
          </div>
          <p className="wbo-field-hint">
            {tr(
              '"Value today" only updates the valuation date. "First sale day" sets the purchase date to the first day of the series sale window.',
            )}
          </p>
        </Card>

        <div className="wbo-calc-results">
          {!valuation ? (
            <Card>
              <p className="wbo-muted">
                {quantity
                  ? tr('No data for this series — refresh the source data.')
                  : tr('Enter the number of bonds.')}
              </p>
            </Card>
          ) : (
            <>
              <div className="wbo-stats wbo-stats-calc">
                <Stat
                  label={tr('Position value')}
                  value={money(valuation.totalValue)}
                  sub={tr('Bonds: {{count}} · {{price}} each', {
                    count: fmtQty(quantity),
                    price: money(valuation.value),
                  })}
                />
                <Stat
                  label={tr('Accrued interest')}
                  value={money(valuation.totalAccrued)}
                  sub={tr('in the current period')}
                />
                <Stat
                  label={tr('Gain / loss')}
                  value={signedMoney(gain)}
                  tone={gain >= 0 ? 'gain' : 'loss'}
                  sub={
                    cost > 0
                      ? tr('{{percent}} on cost {{cost}}', {
                          percent: signedPercent(gain / cost),
                          cost: money(cost),
                        })
                      : undefined
                  }
                />
                <Stat
                  label={tr('Interest rate')}
                  value={percent(valuation.currentRate)}
                  sub={
                    valuation.currentPeriod.estimated ? tr('estimated period') : tr('current period')
                  }
                />
              </div>

              <Card>
                <div className="wbo-card-head">
                  <div>
                    <div className="wbo-card-title">{tr('Scenarios')}</div>
                    <div className="wbo-card-sub">
                      {date(valuation.maturity)} · {isIz ? tr('IZ redemption') : tr('bond redemption')}
                    </div>
                  </div>
                </div>
                <div className="wbo-scenarios">
                  <div className="wbo-scenario">
                    <span>{tr('Value today (gross)')}</span>
                    <strong>{money(valuation.totalValue)}</strong>
                  </div>
                  {isIz ? (
                    <div className="wbo-scenario">
                      <span>{tr('Purchase cost (dirty)')}</span>
                      <strong>{money(cost)}</strong>
                      <small>{tr('price × indexed nominal + accrued at purchase')}</small>
                    </div>
                  ) : null}
                  <div className="wbo-scenario">
                    <span>
                      {isIz ? tr('Sale on Catalyst (gross)') : tr('Early redemption today (net)')}
                    </span>
                    <strong>{money(valuation.netIfRedeemed * quantity)}</strong>
                    <small>
                      {isIz
                        ? tr('clean price + accrued interest')
                        : tr('fee {{fee}}/bond · 19% tax', { fee: money(valuation.fee) })}
                    </small>
                  </div>
                  <div className="wbo-scenario">
                    <span>
                      {isIz ? tr('Indexed nominal (today)') : tr('Redemption in term (gross)')}
                    </span>
                    <strong>{money(valuation.grossAtMaturity * quantity)}</strong>
                    <small>
                      {isIz
                        ? tr('indexation factor {{si}}', {
                            si: valuation.iz?.si.toFixed(5) ?? '—',
                          })
                        : tr('interest {{amount}}', {
                            amount: money((valuation.grossAtMaturity - 100) * quantity),
                          })}
                    </small>
                  </div>
                  <div className="wbo-scenario">
                    <span>{isIz ? tr('Accrued interest') : tr('Redemption in term (net)')}</span>
                    <strong>
                      {money(
                        (isIz ? (valuation.iz?.accrued ?? 0) : valuation.netAtMaturity) * quantity,
                      )}
                    </strong>
                    <small>
                      {isIz
                        ? tr('from the MF table; tax depends on investor')
                        : tr('after 19% tax')}
                    </small>
                  </div>
                  {valuation.couponsPaid > 0 ? (
                    <div className="wbo-scenario">
                      <span>{tr('Coupons paid so far')}</span>
                      <strong>{money(valuation.couponsPaid * quantity)}</strong>
                      <small>{tr('cash received')}</small>
                    </div>
                  ) : null}
                  <div className="wbo-scenario">
                    <span>{tr('Interest to date')}</span>
                    <strong>{money(valuation.interestToDate * quantity)}</strong>
                    <small>{tr('accrued + paid + capitalised')}</small>
                  </div>
                </div>
              </Card>

              {chart.length > 1 ? (
                <Card>
                  <div className="wbo-card-head">
                    <div>
                      <div className="wbo-card-title">{tr('Value of one bond over time')}</div>
                      <div className="wbo-card-sub">
                        {tr('From purchase to maturity; future periods at {{inflation}} inflation.', {
                          inflation: percent(data.settings.inflation),
                        })}
                      </div>
                    </div>
                  </div>
                  <LineChart
                    points={chart}
                    color={isIz ? '#6366f1' : PRODUCTS[type as keyof typeof PRODUCTS]?.color}
                    formatValue={(value) => value.toFixed(1)}
                  />
                </Card>
              ) : null}

              {!isIz && record ? (
                <Card>
                  <div className="wbo-card-head">
                    <div>
                      <div className="wbo-card-title">{tr('Interest schedule')}</div>
                      <div className="wbo-card-sub">
                        {tr('Rates from the MF file; "est." marks a future period.')}
                      </div>
                    </div>
                  </div>
                  <RateSchedule schedule={valuation.schedule} />
                </Card>
              ) : null}

              {isIz && valuation.iz ? (
                <Card>
                  <div className="wbo-card-title">{tr('IZ details')}</div>
                  <div className="wbo-scenarios">
                    <div className="wbo-scenario">
                      <span>{tr('Indexed nominal')}</span>
                      <strong>{money(valuation.iz.nominal)}</strong>
                      <small>{tr('factor {{si}}', { si: valuation.iz.si.toFixed(5) })}</small>
                    </div>
                    <div className="wbo-scenario">
                      <span>{tr('Clean price')}</span>
                      <strong>{valuation.iz.cleanPrice.toFixed(2)}%</strong>
                      <small>{tr('your input')}</small>
                    </div>
                    <div className="wbo-scenario">
                      <span>{tr('Accrued interest')}</span>
                      <strong>{money(valuation.iz.accrued)}</strong>
                    </div>
                    <div className="wbo-scenario">
                      <span>{tr('Indexation source')}</span>
                      <strong>
                        {valuation.iz.source === 'indexation-table'
                          ? tr('MF table')
                          : tr('calculation')}
                      </strong>
                    </div>
                  </div>
                </Card>
              ) : null}
            </>
          )}
        </div>
      </div>

      {!isIz && record ? (
        <p className="wbo-disclaimer">
          {tr(
            'Early redemption fee for this series: {{fee}} per bond. Interest compounds only in series with annual capitalisation (TOS, EDO, ROS, ROD). Net values apply 19% tax to interest income.',
            { fee: money(earlyRedemptionFee(type, form.purchase)) },
          )}
        </p>
      ) : null}
    </div>
  );
}
