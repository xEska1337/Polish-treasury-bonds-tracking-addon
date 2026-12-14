import { useMemo } from 'react';
import type {
  IzIndexationTable,
  LiveOffer,
  SeriesRecord,
  BondSettings,
  CatalystQuote,
} from '../lib/types';
import { resolveRecord, publishedRates } from '../lib/catalog';
import { valueRetail, valuePath } from '../lib/engine';
import { PRODUCTS, earlyRedemptionFee, seriesMonthYear } from '../lib/products';
import { addYears, toIso, today } from '../lib/dates';
import { valueIz, izParams } from '../lib/iz';
import type { IzPriceSource } from '../lib/app-context';
import { useI18n } from '../lib/localization';
import { Badge, Button, Card, ExternalLink, KeyValue, LineChart, RateSchedule, Sheet } from './ui';

interface Props {
  code: string;
  settings: BondSettings;
  offers: Record<string, LiveOffer>;
  izTable: IzIndexationTable | null;
  catalyst: Record<string, CatalystQuote>;
  izPriceSources: Record<string, IzPriceSource>;
  onClose: () => void;
  onCalculator: (code: string) => void;
}

function seriesMaturity(record: SeriesRecord, code: string): string | null {
  const my = seriesMonthYear(code);
  const type = record.t;
  if (type === 'IZ') return izParams(code)?.wykup ?? null;
  if (!my) return null;
  const start = new Date(my.year, my.month - 1, 1);
  const product = PRODUCTS[type];
  return toIso(addYears(start, product.termYears));
}

export function SeriesSheet({
  code,
  settings,
  offers,
  izTable,
  catalyst,
  izPriceSources,
  onClose,
  onCalculator,
}: Props) {
  const { tr, money, percent, date } = useI18n();
  const isIz = code.startsWith('IZ');
  const izParameters = isIz ? izParams(code) : null;

  const tableDates = useMemo(() => {
    if (!isIz || !izTable) return [];
    return Object.keys(izTable.days)
      .filter((key) => izTable.days[key]?.[code])
      .sort();
  }, [isIz, izTable, code]);

  const iz = isIz ? valueIz(code, today(), settings, izTable) : null;

  const record: SeriesRecord | null = useMemo(() => {
    const fromCatalog = resolveRecord(code, offers);
    if (fromCatalog) return fromCatalog;
    if (!isIz) return null;
    if (izParameters) {
      return {
        t: 'IZ',
        s: izParameters.pierwszyOkres,
        e: izParameters.wykup,
        ip: 1000,
        r: [izParameters.oprocentowanie],
      };
    }
    if (tableDates.length) {
      return { t: 'IZ', s: tableDates[0], ip: 1000, r: [] };
    }
    return null;
  }, [code, offers, isIz, izParameters, tableDates]);

  const reference = record?.s ?? toIso(today());

  const retail = useMemo(() => {
    if (!record || isIz) return null;
    return valueRetail(code, record, reference, today(), 1, settings);
  }, [code, record, isIz, reference, settings]);

  const chart = useMemo(() => {
    if (!record) return [];
    const start = isIz ? izParameters?.pierwszyOkres ?? reference : reference;
    const end = retail?.maturity ?? seriesMaturity(record, code) ?? toIso(addYears(today(), 1));
    return valuePath(code, record, record.t, start, start, end, settings, izTable, 70);
  }, [code, record, reference, retail?.maturity, settings, izTable, isIz, izParameters]);

  const maturity = retail?.maturity ?? (record ? seriesMaturity(record, code) : null) ?? '—';
  const product = record && record.t !== 'IZ' ? PRODUCTS[record.t] : null;
  const published = record ? publishedRates(record) : [];
  const lastPublished = [...published].reverse().find((rate) => rate != null) ?? null;
  const isOnlyFromTable = isIz && !izParameters && tableDates.length > 0;

  const quote = isIz ? catalyst[code] : undefined;
  const priceSource = isIz ? (izPriceSources[code] ?? 'par') : undefined;

  const firstItems = isIz
    ? [
        { label: tr('Fixed coupon'), value: percent(iz?.couponRate) },
        { label: tr('Effective rate'), value: percent(iz?.currentRate) },
        { label: tr('Term'), value: tr('until redemption') },
        { label: tr('Capitalisation'), value: tr('indexed nominal') },
        { label: tr('Interest payment'), value: tr('at redemption') },
        { label: tr('Series maturity'), value: iz?.maturity ? date(iz.maturity) : '—' },
      ]
    : [
        { label: tr('Period 1 rate'), value: percent(published[0]) },
        {
          label: tr('Margin (periods 2+)'),
          value:
            record?.m != null
              ? percent(record.m)
              : product?.nbpIndexed
                ? tr('NBP reference rate')
                : tr('fixed'),
        },
        {
          label: tr('Term'),
          value: product
            ? product.termYears === 1
              ? tr('1 year')
              : tr('{{count}} years', { count: product.termYears })
            : '—',
        },
        {
          label: tr('Capitalisation'),
          value: product?.capitalization === 'annual' ? tr('annual') : tr('none'),
        },
        { label: tr('Interest payment'), value: couponLabel(product?.couponTiming, tr) },
        { label: tr('Series maturity'), value: date(maturity) },
      ];

  const priceSourceLabel =
    priceSource === 'manual'
      ? tr('manual override')
      : priceSource === 'catalyst'
        ? tr('Catalyst ({{market}}, {{time}})', {
            market: quote?.market ?? 'GPW RR',
            time: quote?.time ?? '—',
          })
        : tr('par (100%)');

  const secondItems = isIz
    ? [
        { label: tr('Indexation factor'), value: iz ? iz.si.toFixed(5) : '—' },
        { label: tr('Indexed nominal'), value: money(iz?.nominal ?? null) },
        { label: tr('Clean price'), value: iz ? `${iz.cleanPrice.toFixed(2)}%` : '—' },
        { label: tr('Price source'), value: priceSourceLabel },
        { label: tr('Accrued interest'), value: money(iz?.accrued ?? null) },
        {
          label: tr('Indexation source'),
          value:
            iz?.source === 'indexation-table'
              ? tr('MF daily table')
              : iz
                ? tr('offline calculation')
                : '—',
        },
      ]
    : [
        { label: tr('Sale from'), value: date(record?.s) },
        { label: tr('Sale to'), value: date(record?.e) },
        {
          label: tr('Issue price'),
          value: record?.ip != null ? `${record.ip.toFixed(2)} PLN` : '—',
        },
        {
          label: tr('Exchange price'),
          value: record?.cp != null ? `${record.cp.toFixed(2)} PLN` : tr('none'),
        },
        { label: tr('Last published rate'), value: percent(lastPublished) },
        {
          label: tr('Early redemption fee'),
          value: money(earlyRedemptionFee(record?.t ?? 'EDO', record?.s ?? null)),
        },
      ];

  return (
    <Sheet
      open
      title={
        <span className="wbo-sheet-title-row">
          <Badge type={record?.t ?? (isIz ? 'IZ' : undefined)}>{code}</Badge>
          <span>{isIz ? tr('Wholesale inflation-indexed bonds') : tr(product?.label ?? '')}</span>
        </span>
      }
      subtitle={
        isIz
          ? tr('IZ series · nominal 1000 PLN · Catalyst')
          : tr('Issue series {{month}}/{{year}} · {{term}} years', {
              month: code.slice(3, 5),
              year: code.slice(5, 7),
              term: product?.termYears ?? '—',
            })
      }
      onClose={onClose}
    >
      {!record ? (
        <p className="wbo-muted">
          {tr('No data for series {{series}}. Refresh the source data in the Data tab.', {
            series: code,
          })}
        </p>
      ) : (
        <div className="wbo-sheet-content">
          <div className="wbo-kv-grid">
            <KeyValue items={firstItems} />
            <KeyValue items={secondItems} />
          </div>

          {isOnlyFromTable ? (
            <Card className="wbo-note">
              <div className="wbo-note-title">{tr('No issue parameters')}</div>
              <p>
                {tr(
                  'This IZ series has no bundled issue parameters (coupon and redemption date), but it is present in the MF daily table — the current valuation uses the published indexation factor and accrued interest.',
                )}
              </p>
            </Card>
          ) : null}

          {isIz && iz && !isOnlyFromTable ? (
            <Card className="wbo-note">
              <div className="wbo-note-title">{tr('IZ valuation')}</div>
              <p>
                {tr(
                  'Value per bond = clean price (% of nominal) × {{nominal}} + {{accrued}} accrued interest.',
                  { nominal: money(iz.nominal), accrued: money(iz.accrued) },
                )}{' '}
                {tr('Clean price used:')} <strong>{iz.cleanPrice.toFixed(2)}%</strong>.{' '}
                {tr(
                  'Prices come from the last Catalyst transaction; a manual override can be set in the Data tab.',
                )}
              </p>
            </Card>
          ) : null}

          {chart.length > 1 ? (
            <Card className="wbo-chart-card">
              <div className="wbo-card-head">
                <div>
                  <div className="wbo-card-title">
                    {isIz
                      ? tr('Value of 1000 PLN nominal')
                      : tr('Value of 100 PLN from purchase to maturity')}
                  </div>
                  <div className="wbo-card-sub">
                    {isIz
                      ? tr('Valued at indexed nominal; future inflation is not included.')
                      : tr('Projection at {{inflation}} inflation and {{nbp}} NBP rate.', {
                          inflation: percent(settings.inflation),
                          nbp: percent(settings.nbp),
                        })}
                  </div>
                </div>
              </div>
              <LineChart
                points={chart}
                color={isIz ? '#6366f1' : product?.color}
                formatValue={(value) => value.toFixed(1)}
              />
            </Card>
          ) : null}

          {retail ? (
            <>
              <div className="wbo-card-head">
                <div className="wbo-card-title">{tr('Interest schedule')}</div>
                <div className="wbo-card-sub">
                  {tr(
                    'Rates published by MF; "est." marks a period that has not started yet.',
                  )}
                </div>
              </div>
              <RateSchedule schedule={retail.schedule} limit={retail.schedule.length} />
              <div className="wbo-sheet-actions">
                <Button variant="primary" onClick={() => onCalculator(code)}>
                  {tr('Open in calculator')}
                </Button>
                <ExternalLink
                  href={`https://www.obligacjeskarbowe.pl/oferta/${product?.slug}`}
                  label={tr('Product page')}
                />
              </div>
            </>
          ) : (
            <div className="wbo-sheet-actions">
              <Button variant="primary" onClick={() => onCalculator(code)}>
                {tr('Open in calculator')}
              </Button>
              <ExternalLink
                href="https://www.gov.pl/web/finanse/wspolczynniki-indeksacji2"
                label={tr('MF indexation table')}
              />
            </div>
          )}
        </div>
      )}
    </Sheet>
  );
}

function couponLabel(
  timing: 'monthly' | 'annual' | 'atMaturity' | undefined,
  tr: (text: string) => string,
): string {
  if (timing === 'monthly') return tr('monthly');
  if (timing === 'annual') return tr('annual');
  if (timing === 'atMaturity') return tr('at redemption');
  return '—';
}
