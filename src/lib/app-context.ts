import type { AddonContext } from '@wealthfolio/addon-sdk';
import type { HistoryResult } from './history';
import type {
  BondPosition,
  BondSettings,
  CatalystQuote,
  IzIndexationTable,
  LiveOffer,
  PositionValuation,
} from './types';

export type IzPriceSource = 'manual' | 'catalyst' | 'par';

export interface AddonData {
  ctx: AddonContext;
  settings: BondSettings;
  effectiveSettings: BondSettings;
  updateSettings: (patch: Partial<BondSettings>) => void;
  offers: Record<string, LiveOffer>;
  offersAt: string | null;
  izTable: IzIndexationTable | null;
  izAt: string | null;
  catalyst: Record<string, CatalystQuote>;
  catalystAt: string | null;
  izPriceSources: Record<string, IzPriceSource>;
  feedUrl: string;
  feed: { fetchedAt: string; generatedAt: string; added: number } | null;
  feedError: string | null;
  positions: BondPosition[];
  valuations: PositionValuation[];
  scanErrors: string[];
  liveErrors: Array<{ source: 'offer' | 'iz' | 'feed'; message: string }>;
  catalystError: string | null;
  accountsScanned: number;
  refreshing: boolean;
  refreshLive: (showToast?: boolean) => Promise<void>;
  pushValuations: () => Promise<{ written: number; errors: string[] }>;
  lastQuotePushAt: string | null;
  backfillHistory: (onProgress?: (done: number, total: number, symbol: string) => void) => Promise<HistoryResult>;
  rescan: () => Promise<void>;
  openSeries: (code: string) => void;
  openPosition: (valuation: PositionValuation) => void;
  openCalculator: (code?: string) => void;
  isDemo: boolean;
}

export type TabId = 'portfolio' | 'offer' | 'calculator' | 'data';
