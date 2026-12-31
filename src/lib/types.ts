export type BondType = 'OTS' | 'ROR' | 'DOR' | 'TOS' | 'COI' | 'EDO' | 'ROS' | 'ROD' | 'IZ';

export const RETAIL_TYPES: BondType[] = ['OTS', 'ROR', 'DOR', 'TOS', 'COI', 'EDO', 'ROS', 'ROD'];

export interface SeriesRecord {
  t: BondType;
  isin?: string;
  s?: string;
  e?: string;
  ip?: number;
  cp?: number;
  r: (number | null)[];
  m?: number;
}

export interface SeriesCatalog {
  meta: {
    generatedAt: string;
    source: string;
    page: string;
    note: string;
  };
  series: Record<string, SeriesRecord>;
}

export interface IzSeriesParams {
  wb: number;
  oprocentowanie: number;
  pierwszyOkres: string;
  wykup: string;
}

export interface IzDay {
  si: number;
  accrued: number;
}

export interface CatalystQuote {
  price: number;
  market: 'GPW RR' | 'BS RR';
  time: string | null;
}

export interface IzIndexationTable {
  fetchedAt: string;
  source: string;
  days: Record<string, Record<string, IzDay>>;
}

export type LanguageMode = 'auto' | 'en' | 'pl';

export interface BondSettings {
  language: LanguageMode;
  inflation: number;
  nbp: number;
  catalystPrices: boolean;
  autoPushQuotes: boolean;
  autoBackfillHistory: boolean;
  netTax: boolean;
  izPrices: Record<string, number | null>;
  dataFeedUrl?: string;
  demoMode: boolean;
  quoteSync: boolean;
}

export const DEFAULT_SETTINGS: BondSettings = {
  language: 'auto',
  inflation: 0.03,
  nbp: 0.0375,
  catalystPrices: true,
  autoPushQuotes: false,
  autoBackfillHistory: false,
  netTax: false,
  izPrices: {},
  demoMode: false,
  quoteSync: false,
};

export interface LotInput {
  date: string;
  quantity: number;
  cost?: number;
}

export interface BondPosition {
  key: string;
  accountId: string;
  accountName: string;
  assetId: string;
  symbol: string;
  type: BondType;
  currency: string;
  lots: LotInput[];
  quantity: number;
  cost: number;
  seriesCode: string;
}

export interface PeriodInfo {
  index: number;
  start: string;
  end: string;
  rate: number;
  estimated: boolean;
  days: number;
}

export interface LotValuation {
  date: string;
  purchaseDate: string;
  quantity: number;
  type: BondType;
  seriesCode: string;
  base: number;
  accrued: number;
  value: number;
  couponsPaid: number;
  interestToDate: number;
  currentRate: number;
  currentPeriod: PeriodInfo;
  maturity: string;
  grossAtMaturity: number;
  netAtMaturity: number;
  netIfRedeemed: number;
  fee: number;
  totalValue: number;
  totalAccrued: number;
  iz?: {
    nominal: number;
    cleanPrice: number;
    accrued: number;
    si: number;
    source: 'indexation-table' | 'computed' | 'catalyst';
  };
}

export interface PositionValuation extends LotValuation {
  position: BondPosition;
  currentRateWeighted: number;
  costForPosition?: number;
  gainForPosition?: number;
  nextEvent?: { date: string; label: string; amount: number };
  lots: Array<LotValuation & { cost: number; gain: number; gainPct: number }>;
}

export interface SeriesView {
  code: string;
  record: SeriesRecord;
  previewOnly: boolean;
}

export interface LiveOffer {
  series: string;
  type: BondType;
  firstRate: number | null;
  margin: number | null;
  exchangePrice: number | null;
  saleStart: string | null;
  saleEnd: string | null;
  periodStart: string | null;
  periodEnd: string | null;
  fetchedAt: string;
  sourceUrl: string;
  error?: string;
}

export interface LiveStatus {
  offersFetchedAt: string | null;
  izFetchedAt: string | null;
  offers: Record<string, LiveOffer>;
  izTable: IzIndexationTable | null;
  errors: string[];
}
