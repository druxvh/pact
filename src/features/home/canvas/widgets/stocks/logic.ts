import type { Json } from '../../model';

export type Share = { id: string; n: string };
export const MAX_SHARES = 10;
export const POPULAR: readonly Share[] = [
  { id: 'AAPL', n: 'Apple' },
  { id: 'MSFT', n: 'Microsoft' },
  { id: 'NVDA', n: 'NVIDIA' },
  { id: 'TSLA', n: 'Tesla' },
  { id: 'GOOGL', n: 'Alphabet' },
  { id: 'AMZN', n: 'Amazon' },
  { id: 'META', n: 'Meta' },
  { id: 'SPY', n: 'S&P 500 fund' },
];
const SYMBOL = /^[A-Z][A-Z0-9.-]{0,11}$/;

/** "APPLE INC" → "Apple Inc": Finnhub shouts. Short words that are initials stay as they are. */
export const calm = (name: string): string =>
  /[a-z]/.test(name) ? name : name.replace(/[A-Z]{4,}|(?<= )(?:INC|LTD|THE|AND|CO)\b/g, (x) => x[0] + x.slice(1).toLowerCase());

export function cleanShare(v: unknown): Share | null {
  const { id, n } = (typeof v === 'string' ? { id: v } : v && typeof v === 'object' ? v : {}) as { id?: unknown; n?: unknown };
  if (typeof id !== 'string') return null;
  const symbol = id.trim().toUpperCase();
  if (!SYMBOL.test(symbol)) return null;
  return { id: symbol, n: (typeof n === 'string' && n.trim().slice(0, 60)) || POPULAR.find((p) => p.id === symbol)?.n || '' };
}
export function parseShares(v: Json | undefined): Json | undefined {
  if (!Array.isArray(v)) return undefined;
  const seen = new Set<string>();
  return v
    .flatMap((x) => {
      const s = cleanShare(x);
      if (!s || seen.has(s.id)) return [];
      seen.add(s.id);
      return [s];
    })
    .slice(0, MAX_SHARES);
}

/** `t`: when the last trade was, ms. */
export type Quote = { id: string; price: number; diff: number; pct: number; low: number; high: number; prev: number; t: number };
const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/** Finnhub's `/quote` ({ c, d, dp, h, l, o, pc, t }). A symbol it doesn't know comes back as zeros, not as an error. */
export function readQuote(id: string, raw: unknown): Quote | null {
  const q = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  if (!num(q.c) || q.c <= 0) return null;
  const prev = num(q.pc) && q.pc > 0 ? q.pc : q.c;
  // before the first trade of the day high and low are 0
  const low = num(q.l) && q.l > 0 ? Math.min(q.l, q.c) : q.c;
  const high = num(q.h) && q.h > 0 ? Math.max(q.h, q.c) : q.c;
  return {
    id,
    price: q.c,
    diff: num(q.d) ? q.d : q.c - prev,
    pct: num(q.dp) ? q.dp : (q.c / prev - 1) * 100,
    low,
    high,
    prev,
    t: num(q.t) ? q.t * 1000 : 0,
  };
}
export const isQuotes = (v: unknown): v is Quote[] =>
  Array.isArray(v) && v.every((q) => typeof q?.id === 'string' && [q.price, q.diff, q.pct, q.low, q.high, q.prev, q.t].every(num));

export const isShares = (v: unknown): v is Share[] => Array.isArray(v) && v.every((s) => typeof s?.id === 'string' && typeof s.n === 'string');
export function readSearch(raw: unknown): Share[] {
  const list = (raw as { result?: unknown } | null)?.result;
  if (!Array.isArray(list)) return [];
  return list.flatMap((r) => cleanShare({ id: r?.symbol, n: typeof r?.description === 'string' ? calm(r.description) : '' }) ?? []).slice(0, 8);
}

const API = 'https://finnhub.io/api/v1';
/**
 * The key travels as Finnhub's `token` parameter. They also take it as a header, but their answer to a browser's preflight doesn't allow that header, so
 * from a web page (which an extension's new tab is, without asking for more permissions) such a request never leaves.
 */
const signed = (path: string, key: string) => `${API}${path}&token=${encodeURIComponent(key)}`;
export const quoteUrl = (symbol: string, key: string): string => signed(`/quote?symbol=${encodeURIComponent(symbol)}`, key);
export const searchUrl = (q: string, key: string): string => signed(`/search?q=${encodeURIComponent(q)}&exchange=US`, key);

const NY = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', weekday: 'short', hour: 'numeric', minute: 'numeric', hourCycle: 'h23' });
/** Regular hours in New York, 9:30 to 16:00 on weekdays. Holidays aren't known here: `isOpen` finds them out from the prices. */
export function tradingHours(now: number): boolean {
  const p = Object.fromEntries(NY.formatToParts(now).map((x) => [x.type, x.value]));
  if (p.weekday === 'Sat' || p.weekday === 'Sun') return false;
  const m = Number(p.hour) * 60 + Number(p.minute);
  return m >= 570 && m < 960;
}
/** Open now: the hour is right and something has been traded lately (on a holiday nothing has). */
export const isOpen = (now: number, quotes: readonly Quote[]): boolean => tradingHours(now) && quotes.some((q) => now - q.t < 45 * 60_000);

export const usd = (n: number, locale?: string): string =>
  new Intl.NumberFormat(locale, {
    style: 'currency',
    currency: 'USD',
    currencyDisplay: 'narrowSymbol',
    maximumFractionDigits: Math.abs(n) < 1 && n !== 0 ? 4 : 2,
  }).format(n);
/** Where a price stands between the day's low and high, 0–1; the middle when there is no range yet. */
export const within = (q: Pick<Quote, 'low' | 'high'>, v: number): number => (q.high > q.low ? Math.min(1, Math.max(0, (v - q.low) / (q.high - q.low))) : 0.5);
