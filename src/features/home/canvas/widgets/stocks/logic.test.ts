import { describe, expect, it } from 'vitest';
import { calm, isOpen, isQuotes, MAX_SHARES, parseShares, quoteUrl, readQuote, readSearch, tradingHours, within } from './logic';

const at = (iso: string) => Date.parse(iso);

describe('New York hours', () => {
  it('opens at 9:30 and closes at 16:00, in winter and in summer', () => {
    expect(tradingHours(at('2026-12-28T14:29:59Z'))).toBe(false);
    expect(tradingHours(at('2026-12-28T14:30:00Z'))).toBe(true);
    expect(tradingHours(at('2026-12-28T20:59:00Z'))).toBe(true);
    expect(tradingHours(at('2026-12-28T21:00:00Z'))).toBe(false);
    expect(tradingHours(at('2026-07-01T13:30:00Z'))).toBe(true);
    expect(tradingHours(at('2026-07-01T20:00:00Z'))).toBe(false);
  });
  it('follows the clock change', () => {
    expect(tradingHours(at('2026-03-06T13:45:00Z'))).toBe(false);
    expect(tradingHours(at('2026-03-09T13:45:00Z'))).toBe(true);
  });
  it('rests at the weekend and at midnight', () => {
    expect(tradingHours(at('2026-12-26T16:00:00Z'))).toBe(false);
    expect(tradingHours(at('2026-12-28T05:00:00Z'))).toBe(false);
  });
  it('knows a holiday by the silence', () => {
    const now = at('2026-12-25T16:00:00Z');
    const q = readQuote('A', { c: 1, t: at('2026-12-24T18:00:00Z') / 1000 });
    expect(isOpen(now, q ? [q] : [])).toBe(false);
    expect(isOpen(now, q ? [{ ...q, t: now - 60_000 }] : [])).toBe(true);
  });
});

describe('quotes', () => {
  it('reads Finnhub’s documented answer', () => {
    const q = readQuote('AAPL', { c: 261.74, d: 1.29, dp: 0.4953, h: 263.31, l: 260.68, o: 261.07, pc: 260.45, t: 1582641000 });
    expect(q).toEqual({ id: 'AAPL', price: 261.74, diff: 1.29, pct: 0.4953, low: 260.68, high: 263.31, prev: 260.45, t: 1582641000000 });
    expect(isQuotes([q])).toBe(true);
  });
  it('has none for an unknown symbol, and copes before the first trade', () => {
    expect(readQuote('XX', { c: 0, d: null, dp: null, h: 0, l: 0, o: 0, pc: 0, t: 0 })).toBeNull();
    expect(readQuote('XX', null)).toBeNull();
    expect(readQuote('A', { c: 10, h: 0, l: 0, pc: 8 })).toMatchObject({ low: 10, high: 10, diff: 2, pct: 25 });
  });
  it('stays on the bar', () => {
    expect(within({ low: 1, high: 3 }, 2)).toBe(0.5);
    expect(within({ low: 1, high: 3 }, 0)).toBe(0);
    expect(within({ low: 2, high: 2 }, 2)).toBe(0.5);
  });
});

it('cleans symbols', () => {
  expect(parseShares(['aapl', 'AAPL', 'BRK.B', 'x y', 7, { id: 'IBM', n: 'IBM' }])).toEqual([
    { id: 'AAPL', n: 'Apple' },
    { id: 'BRK.B', n: '' },
    { id: 'IBM', n: 'IBM' },
  ]);
  expect(parseShares(Array.from({ length: 30 }, (_, i) => `A${i}`))).toHaveLength(MAX_SHARES);
  expect(parseShares({})).toBeUndefined();
});
it('reads a search', () => {
  expect(readSearch({ count: 1, result: [{ description: 'APPLE INC', displaySymbol: 'AAPL', symbol: 'AAPL', type: 'Common Stock' }] })).toEqual([
    { id: 'AAPL', n: 'Apple Inc' },
  ]);
  expect(readSearch({})).toEqual([]);
  expect(calm('IBM')).toBe('IBM');
});
it('escapes what goes into the address', () => {
  expect(quoteUrl('A&B', 'k y')).toBe('https://finnhub.io/api/v1/quote?symbol=A%26B&token=k%20y');
});
