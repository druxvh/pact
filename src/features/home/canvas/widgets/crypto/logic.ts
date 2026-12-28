import type { Json } from '../../model';
import { decimalsFor } from '../currency/number';

export type Coin = { id: string; s: string; n: string };
export const MAX_COINS = 12;
export const POPULAR: readonly Coin[] = [
  { id: 'bitcoin', s: 'BTC', n: 'Bitcoin' },
  { id: 'ethereum', s: 'ETH', n: 'Ethereum' },
  { id: 'solana', s: 'SOL', n: 'Solana' },
  { id: 'ripple', s: 'XRP', n: 'XRP' },
  { id: 'cardano', s: 'ADA', n: 'Cardano' },
  { id: 'dogecoin', s: 'DOGE', n: 'Dogecoin' },
  { id: 'chainlink', s: 'LINK', n: 'Chainlink' },
  { id: 'litecoin', s: 'LTC', n: 'Litecoin' },
];

/** CoinGecko's own ids: they go into addresses, so nothing else may. */
const COIN_ID = /^[a-z0-9][a-z0-9._-]{0,79}$/i;
const word = (v: unknown, max: number): string => (typeof v === 'string' ? v.trim().slice(0, max) : '');

export function cleanCoin(v: unknown): Coin | null {
  const { id, s, n } = (typeof v === 'string' ? { id: v } : v && typeof v === 'object' ? v : {}) as { id?: unknown; s?: unknown; n?: unknown };
  if (typeof id !== 'string' || !COIN_ID.test(id)) return null;
  const known = POPULAR.find((c) => c.id === id);
  const symbol = word(s, 12).toUpperCase();
  return { id, s: symbol || known?.s || id.slice(0, 5).toUpperCase(), n: word(n, 40) || known?.n || id };
}
export function parseCoins(v: Json | undefined): Json | undefined {
  if (!Array.isArray(v)) return undefined;
  const seen = new Set<string>();
  const out: Coin[] = [];
  for (const x of v) {
    const c = cleanCoin(x);
    if (!c || seen.has(c.id)) continue;
    seen.add(c.id);
    out.push(c);
  }
  return out.slice(0, MAX_COINS);
}

export type Price = {
  id: string;
  price: number;
  /** Change in percent; null where CoinGecko doesn't know. */
  d1: number | null;
  d7: number | null;
  /** The last week, oldest first, about every three hours. */
  week: number[];
};
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
/** Enough figures to draw and to read, without storing seventeen of them 168 times. */
const short = (n: number) => Number(n.toPrecision(6));

export function readMarkets(raw: unknown): Price[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((x): Price[] => {
    const price = num(x?.current_price);
    if (typeof x?.id !== 'string' || price === null) return [];
    const week: number[] = (Array.isArray(x.sparkline_in_7d?.price) ? x.sparkline_in_7d.price : []).filter((n: unknown) => num(n) !== null);
    const every = Math.max(1, Math.round(week.length / 56));
    // the last value always stays: it is "now"
    const thin = week.filter((_, i) => (week.length - 1 - i) % every === 0).map(short);
    return [
      {
        id: x.id,
        price,
        d1: num(x.price_change_percentage_24h_in_currency) ?? num(x.price_change_percentage_24h),
        d7: num(x.price_change_percentage_7d_in_currency),
        week: thin,
      },
    ];
  });
}
export const isPrices = (v: unknown): v is Price[] =>
  Array.isArray(v) &&
  v.every(
    (p) =>
      typeof p?.id === 'string' &&
      num(p.price) !== null &&
      (p.d1 === null || num(p.d1) !== null) &&
      (p.d7 === null || num(p.d7) !== null) &&
      Array.isArray(p.week) &&
      p.week.every((n: unknown) => num(n) !== null),
  );

export type Found = Coin[];
export const isFound = (v: unknown): v is Found =>
  Array.isArray(v) && v.every((c) => typeof c?.id === 'string' && typeof c.s === 'string' && typeof c.n === 'string');
export function readSearch(raw: unknown): Found {
  const list = (raw as { coins?: unknown } | null)?.coins;
  if (!Array.isArray(list)) return [];
  return list.flatMap((c) => cleanCoin({ id: c?.id, s: c?.symbol, n: c?.name }) ?? []).slice(0, 8);
}

const API = 'https://api.coingecko.com/api/v3';
/** Sorted, so two widgets with the same coins in another order share one answer. */
export const sortedIds = (coins: readonly Coin[]): string =>
  coins
    .map((c) => c.id)
    .sort()
    .join(',');
export const marketsUrl = (coins: readonly Coin[], currency: string): string =>
  `${API}/coins/markets?vs_currency=${currency}&ids=${encodeURIComponent(sortedIds(coins))}&sparkline=true&price_change_percentage=24h,7d`;
export const searchUrl = (q: string): string => `${API}/search?query=${encodeURIComponent(q)}`;
/** What is searched for: one spelling per question, nothing for a single letter. */
export const question = (text: string): string | null => {
  const q = text.trim().replace(/\s+/g, ' ').toLowerCase().slice(0, 40);
  return q.length >= 2 ? q : null;
};

export function priceText(n: number, currency: string, locale?: string, tight = false): string {
  const abs = Math.abs(n);
  const base = { style: 'currency', currency: currency.toUpperCase(), currencyDisplay: 'narrowSymbol' } as const;
  if (abs > 0 && abs < 1) return new Intl.NumberFormat(locale, { ...base, maximumFractionDigits: decimalsFor(abs, 4) }).format(n);
  const digits = abs >= 1e5 || (tight && abs >= 1000) ? 0 : 2;
  return new Intl.NumberFormat(locale, { ...base, minimumFractionDigits: digits, maximumFractionDigits: digits }).format(n);
}

/** When point `i` of a week of `n` points was, counted back from when the answer came. */
export const timeOf = (i: number, n: number, at: number): number => at - ((n - 1 - i) / Math.max(1, n - 1)) * 7 * 86_400_000;

export type Way = 'up' | 'down' | 'flat';
/** By what is written: −0.004 % reads as 0.00 %, and that is neither up nor down. */
export const wayOf = (n: number | null): Way => (n === null || Math.abs(n) < 0.005 ? 'flat' : n > 0 ? 'up' : 'down');
