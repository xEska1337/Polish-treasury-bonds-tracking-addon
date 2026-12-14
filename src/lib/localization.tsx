import {
  createContext,
  useContext,
  useMemo,
  type ReactNode,
} from 'react';
import {
  useAmountFormatting,
  useDateFormatting,
  useNumberFormatting,
} from '@wealthfolio/ui';
import {
  registerTranslations,
  type AddonContext,
} from '@wealthfolio/addon-sdk';
import type { BondSettings, LanguageMode } from './types';
import { parseDate } from './dates';
import { PL } from './translations';

interface HostTranslationRuntime {
  useAddonTranslation(): { t: (key: string, vars?: Record<string, unknown>) => string; language: string };
}

function useHostTranslation(): { t: (key: string, vars?: Record<string, unknown>) => string; language: string } {
  const runtime = (globalThis as { __wealthfolioAddonI18n?: HostTranslationRuntime })
    .__wealthfolioAddonI18n;
  if (runtime?.useAddonTranslation) {
    return runtime.useAddonTranslation();
  }
  return { t: (key, vars) => interpolate(key, vars as Record<string, string | number>), language: 'en' };
}

export function registerAddonTranslations(): void {
  const en = Object.fromEntries(Object.keys(PL).map((key) => [key, key]));
  registerTranslations({ en, pl: PL });
}

export interface I18n {
  lang: 'en' | 'pl';
  languageMode: LanguageMode;
  tr: (text: string, vars?: Record<string, string | number>) => string;
  money: (value: number | null | undefined) => string;
  percent: (value: number | null | undefined, digits?: number) => string;
  date: (iso: string | null | undefined) => string;
  quantity: (value: number | null | undefined) => string;
  signedMoney: (value: number | null | undefined) => string;
  signedPercent: (value: number | null | undefined) => string;
  relativeDays: (iso: string | null | undefined) => string;
  monthYear: (iso: string | null | undefined) => string;
}

export function interpolate(text: string, vars?: Record<string, string | number>): string {
  if (!vars) return text;
  return text.replace(/\{\{\s*(\w+)\s*\}\}/g, (match, name: string) =>
    vars[name] != null ? String(vars[name]) : match,
  );
}

const enAmount = new Intl.NumberFormat('en-GB', {
  style: 'currency',
  currency: 'PLN',
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});
const enPercent = new Intl.NumberFormat('en-GB', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});
const enQuantity = new Intl.NumberFormat('en-GB', { maximumFractionDigits: 0 });
const enDate = new Intl.DateTimeFormat('en-GB', {
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
});

const plAmount = new Intl.NumberFormat('pl-PL', {
  style: 'currency',
  currency: 'PLN',
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});
const plPercent = new Intl.NumberFormat('pl-PL', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});
const plQuantity = new Intl.NumberFormat('pl-PL', { maximumFractionDigits: 0 });
const plDate = new Intl.DateTimeFormat('pl-PL', {
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
});

export const DEFAULT_I18N: I18n = {
  lang: 'en',
  languageMode: 'auto',
  tr: (text, vars) => interpolate(text, vars),
  money: (value) => (value == null || !Number.isFinite(value) ? '—' : enAmount.format(value)),
  percent: (value) =>
    value == null || !Number.isFinite(value) ? '—' : `${enPercent.format(value * 100)}%`,
  date: (iso) => {
    const d = parseDate(iso);
    return d ? enDate.format(d) : '—';
  },
  quantity: (value) => (value == null || !Number.isFinite(value) ? '—' : enQuantity.format(value)),
  signedMoney: (value) => {
    if (value == null || !Number.isFinite(value)) return '—';
    const text = enAmount.format(value);
    return value > 0.004 ? `+${text}` : text;
  },
  signedPercent: (value) => {
    if (value == null || !Number.isFinite(value)) return '—';
    const text = `${enPercent.format(value * 100)}%`;
    return value > 0 ? `+${text}` : text;
  },
  relativeDays: (iso) => {
    const d = parseDate(iso);
    if (!d) return '—';
    const now = new Date();
    const diff = Math.round(
      (Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) -
        Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())) /
        86_400_000,
    );
    if (diff === 0) return 'today';
    if (diff === 1) return 'tomorrow';
    if (diff === -1) return 'yesterday';
    return diff > 0 ? `in ${diff} days` : `${Math.abs(diff)} days ago`;
  },
  monthYear: (iso) => {
    const d = parseDate(iso);
    return d ? new Intl.DateTimeFormat('en-GB', { month: 'long', year: 'numeric' }).format(d) : '—';
  },
};

const I18nContext = createContext<I18n>(DEFAULT_I18N);

export function useI18n(): I18n {
  return useContext(I18nContext);
}

function resolveLang(mode: LanguageMode, hostLanguage: string | undefined): 'en' | 'pl' {
  if (mode === 'pl') return 'pl';
  if (mode === 'en') return 'en';
  return hostLanguage?.toLowerCase().startsWith('pl') ? 'pl' : 'en';
}

export function LocalizationProvider({
  settings,
  children,
}: {
  settings: BondSettings;
  children: ReactNode;
}) {
  const amount = useAmountFormatting();
  const numbers = useNumberFormatting();
  const dates = useDateFormatting();
  const host = useHostTranslation();

  const mode: LanguageMode = settings.language ?? 'auto';
  const lang = resolveLang(mode, host.language);
  const usePolish = lang === 'pl';

  const value = useMemo<I18n>(() => {
    const tr = (text: string, vars?: Record<string, string | number>): string => {
      if (usePolish) {
        const translated = PL[text];
        return interpolate(translated ?? text, vars);
      }
      if (mode === 'auto' && typeof host.t === 'function') {
        const translated = host.t(text, vars);
        return translated ?? interpolate(text, vars);
      }
      return interpolate(text, vars);
    };

    const money = (input: number | null | undefined): string => {
      if (input == null || !Number.isFinite(input)) return '—';
      return usePolish ? plAmount.format(input) : amount.formatAmount(input, 'PLN');
    };
    const percent = (input: number | null | undefined, digits = 2): string => {
      if (input == null || !Number.isFinite(input)) return '—';
      return usePolish
        ? `${plPercent.format(input * 100)}%`
        : numbers.formatPercent(input, { digits });
    };
    const date = (iso: string | null | undefined): string => {
      if (!iso) return '—';
      if (usePolish) {
        const parsed = parseDate(iso);
        return parsed ? plDate.format(parsed) : '—';
      }
      return dates.formatDate(iso, { day: '2-digit', month: '2-digit', year: 'numeric' });
    };
    const quantity = (input: number | null | undefined): string => {
      if (input == null || !Number.isFinite(input)) return '—';
      return usePolish ? plQuantity.format(input) : numbers.formatQuantity(input);
    };
    const signedMoney = (input: number | null | undefined): string => {
      if (input == null || !Number.isFinite(input)) return '—';
      const text = money(Math.abs(input));
      return input > 0.004 ? `+${text}` : input < -0.004 ? `-${text}` : text;
    };
    const signedPercent = (input: number | null | undefined): string => {
      if (input == null || !Number.isFinite(input)) return '—';
      const text = percent(Math.abs(input));
      return input > 0 ? `+${text}` : input < 0 ? `-${text}` : text;
    };
    const monthYear = (iso: string | null | undefined): string => {
      if (!iso) return '—';
      if (usePolish) {
        const parsed = parseDate(iso);
        return parsed
          ? new Intl.DateTimeFormat('pl-PL', { month: 'long', year: 'numeric' }).format(parsed)
          : '—';
      }
      return dates.formatDate(iso, { month: 'long', year: 'numeric' });
    };
    const relativeDays = (iso: string | null | undefined): string => {
      const parsed = parseDate(iso);
      if (!parsed) return '—';
      const now = new Date();
      const diff = Math.round(
        (Date.UTC(parsed.getFullYear(), parsed.getMonth(), parsed.getDate()) -
          Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())) /
          86_400_000,
      );
      if (diff === 0) return tr('today');
      if (diff === 1) return tr('tomorrow');
      if (diff === -1) return tr('yesterday');
      return diff > 0 ? tr('in {{count}} days', { count: diff }) : tr('{{count}} days ago', { count: Math.abs(diff) });
    };

    return {
      lang,
      languageMode: mode,
      tr,
      money,
      percent,
      date,
      quantity,
      signedMoney,
      signedPercent,
      relativeDays,
      monthYear,
    };
  }, [amount, dates, host, lang, mode, numbers, usePolish]);

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export type { AddonContext };
