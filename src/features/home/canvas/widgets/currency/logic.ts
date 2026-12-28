import { evaluate } from '@/features/tools/lib/calc';
import { dayKey } from '@/lib/dayClock';
import type { Json } from '../../model';
import { decimalMark, decimalsFor, plainNumber, plainSum } from './number';

/** Everything the European Central Bank publishes a rate for (api.frankfurter.dev/v1/currencies, December 2026). */
export const CURRENCIES = 'AUD BRL CAD CHF CNY CZK DKK EUR GBP HKD HUF IDR ILS INR ISK JPY KRW MXN MYR NOK NZD PHP PLN RON SEK SGD THB TRY USD ZAR'.split(' ');
export const MAX_TARGETS = 8;

const isCode = (v: unknown): v is string => typeof v === 'string' && /^[A-Z]{3}$/.test(v);
export const parseCode = (v: Json | undefined): Json | undefined => (isCode(v) ? v : undefined);
export const parseTargets = (v: Json | undefined): Json | undefined => (Array.isArray(v) ? [...new Set(v.filter(isCode))].slice(0, MAX_TARGETS) : undefined);

export type Saved = { amount: string };
export function cleanSaved(raw: unknown): Saved {
  const a = raw && typeof raw === 'object' ? (raw as { amount?: unknown }).amount : undefined;
  return { amount: typeof a === 'string' ? a.slice(0, 40) : '100' };
}

/** The amount typed: a number in the reader's convention, or a small sum ("3*49"). null while it is neither. */
export function amountOf(text: string, decimal = decimalMark()): number | null {
  if (!text.trim()) return 0;
  const plain = plainNumber(text, decimal);
  const n =
    plain !== null
      ? Number(plain)
      : (() => {
          // (in "max(1,2)" the comma is not part of a number)
          const r = evaluate(decimal === '.' && /[a-z]\s*\(/i.test(text) ? text : plainSum(text, decimal));
          return r.ok ? r.value : Number.NaN;
        })();
  return Number.isFinite(n) && Math.abs(n) < 1e15 ? n : null;
}

export type Rates = { date: string; rates: Record<string, number> };
export const isRates = (v: unknown): v is Rates => {
  const r = v as Rates | null;
  return (
    !!r &&
    typeof r === 'object' &&
    /^\d{4}-\d{2}-\d{2}$/.test(String(r.date)) &&
    !!r.rates &&
    typeof r.rates === 'object' &&
    Object.values(r.rates).length > 0 &&
    Object.values(r.rates).every((n) => typeof n === 'number' && n > 0)
  );
};
/** Oldest first. */
export type History = Array<{ day: string; rate: number }>;
export const isHistory = (v: unknown): v is History =>
  Array.isArray(v) && v.length > 1 && v.every((p) => typeof p?.day === 'string' && typeof p.rate === 'number' && p.rate > 0);

export function readHistory(raw: unknown, to: string): History {
  const rates = (raw as { rates?: Record<string, Record<string, number>> } | null)?.rates;
  if (!rates || typeof rates !== 'object') return [];
  return Object.entries(rates)
    .flatMap(([day, r]) => (typeof r?.[to] === 'number' ? [{ day, rate: r[to] }] : []))
    .sort((a, b) => (a.day < b.day ? -1 : 1));
}
export const monthAgo = (now: Date): string => dayKey(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 30));

export const latestUrl = (from: string): string => `https://api.frankfurter.dev/v1/latest?base=${from}`;
export const historyUrl = (from: string, to: string, now: Date): string => `https://api.frankfurter.dev/v1/${monthAgo(now)}..?base=${from}&symbols=${to}`;

/** Money as people write it; a price far below one keeps enough figures to mean something. */
export function money(value: number, code: string, locale?: string): string {
  const abs = Math.abs(value);
  const small = abs > 0 && abs < 1;
  const base = { style: 'currency', currency: code, currencyDisplay: 'narrowSymbol' } as const;
  try {
    if (small) return new Intl.NumberFormat(locale, { ...base, maximumFractionDigits: decimalsFor(abs, 3) }).format(value);
    if (abs >= 1e9) return new Intl.NumberFormat(locale, { ...base, notation: 'compact', maximumFractionDigits: 2 }).format(value);
    if (abs >= 1e6) return new Intl.NumberFormat(locale, { ...base, maximumFractionDigits: 0, minimumFractionDigits: 0 }).format(value);
    return new Intl.NumberFormat(locale, base).format(value);
  } catch {
    return `${value.toLocaleString(locale, { maximumFractionDigits: 2 })} ${code}`;
  }
}
export const rateText = (rate: number, locale?: string): string => rate.toLocaleString(locale, { maximumSignificantDigits: 5 });
export function currencyName(code: string, locale?: string): string {
  try {
    return new Intl.DisplayNames(locale, { type: 'currency' }).of(code) ?? code;
  } catch {
    return code;
  }
}
/** "2026-12-24" → "24 Dec": read as a calendar day, whatever the time zone. */
export function shortDay(day: string, locale?: string): string {
  const [y = 1970, m = 1, d = 1] = day.split('-').map(Number);
  return new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short' }).format(new Date(y, m - 1, d, 12));
}
/** Percent from the first to the last value. */
export const change = (first: number, last: number): number => (first > 0 ? (last / first - 1) * 100 : 0);
/** "+1.24%", "−0.30%": always with its sign. */
export function percent(n: number, locale?: string): string {
  const r = Math.round(Math.abs(n) * 100) / 100;
  const s = r.toLocaleString(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return `${r === 0 ? '' : n > 0 ? '+' : '−'}${s}%`;
}

/** Choosing one of the targets as the new "from": the two change places. */
export function turn(from: string, to: readonly string[], next: string): { from: string; to: string[] } {
  return to.includes(next) ? { from: next, to: [...new Set(to.map((c) => (c === next ? from : c)))] } : { from: next, to: to.filter((c) => c !== next) };
}

export type Layout = {
  /** The amount row, one line of the list, the whole list and the last line, px. */
  head: number;
  row: number;
  list: number;
  foot: number;
  cols: number;
  /** Width of the amount and the list. */
  w: number;
  chart: { where: 'below' | 'beside'; w: number; h: number } | null;
};
export function layout(width: number, h: number, n: number): Layout {
  const foot = 18;
  const head = h < 110 ? 32 : h > 560 ? 80 : h > 300 ? 52 : 38;
  // (magnified in a small box there may be no room: then one line stays whole and the widget scrolls)
  const room = Math.max(28, h - foot - head - 4);
  const count = Math.max(1, n);
  const beside = width >= 480 && h >= 140;
  const w = beside ? Math.round(width * 0.5) - 12 : width;
  // a short, wide box: the lines stand next to each other
  const cols = room / count >= 28 ? 1 : Math.max(1, Math.min(count, Math.floor((w + 24) / 164)));
  const lines = Math.ceil(count / cols);
  const spare = room - lines * 32;
  const below = !beside && spare >= 62 ? Math.min(220, Math.max(56, Math.round(spare * 0.62))) : 0;
  const left = room - (below ? below + 10 : 0);
  // whole lines, never half of one
  const row = left / lines >= 26 ? Math.min(104, left / lines) : left / Math.max(1, Math.floor(left / 28));
  return {
    head,
    row,
    list: Math.min(left, row * lines),
    foot,
    cols,
    w,
    chart: beside ? { where: 'beside', w: width - w - 24, h: h - 2 } : below ? { where: 'below', w, h: below } : null,
  };
}
