import { describe, expect, it } from 'vitest';
import { isPrices, MAX_COINS, marketsUrl, parseCoins, priceText, question, readMarkets, readSearch, timeOf, wayOf } from './logic';
import { moved } from './PickList';
import { linePath } from './Sparkline';
import { arrange } from './tiles';

const RAW = {
  id: 'bitcoin',
  current_price: 47845,
  price_change_percentage_24h: -3.5,
  price_change_percentage_24h_in_currency: -3.4,
  price_change_percentage_7d_in_currency: 5.7,
  sparkline_in_7d: { price: Array.from({ length: 168 }, (_, i) => 45000 + i + 0.123456789) },
};

describe('coins', () => {
  it('cleans the list, and still reads plain ids', () => {
    expect(parseCoins(['bitcoin', 'bitcoin', '../evil', 5, { id: 'monero', s: 'xmr', n: 'Monero' }])).toEqual([
      { id: 'bitcoin', s: 'BTC', n: 'Bitcoin' },
      { id: 'monero', s: 'XMR', n: 'Monero' },
    ]);
    expect(parseCoins('bitcoin')).toBeUndefined();
    expect(parseCoins(Array.from({ length: 40 }, (_, i) => `coin${i}`))).toHaveLength(MAX_COINS);
  });
  it('asks once for all, in an order that doesn’t depend on theirs', () => {
    const [a, b] = [
      { id: 'solana', s: '', n: '' },
      { id: 'bitcoin', s: '', n: '' },
    ];
    expect(marketsUrl([a, b], 'usd')).toBe(marketsUrl([b, a], 'usd'));
    expect(marketsUrl([a, b], 'usd')).toContain('ids=bitcoin%2Csolana&');
  });
});

describe('answers', () => {
  it('keeps what is shown, thinned out, with the last value', () => {
    const [p] = readMarkets([RAW]);
    expect(p).toMatchObject({ id: 'bitcoin', price: 47845, d1: -3.4, d7: 5.7 });
    expect(p?.week).toHaveLength(56);
    expect(p?.week.at(-1)).toBe(45167.1);
    expect(isPrices([p])).toBe(true);
  });
  it('lives with gaps and junk', () => {
    expect(readMarkets([{ id: 'x', current_price: 1 }])).toEqual([{ id: 'x', price: 1, d1: null, d7: null, week: [] }]);
    expect(readMarkets([null, { id: 'x', current_price: null }])).toEqual([]);
    expect(readMarkets({ error: 1 })).toEqual([]);
    expect(isPrices([{ id: 'x' }])).toBe(false);
    expect(readSearch({ coins: [{ id: 'solana', symbol: 'sol', name: 'Solana' }, { id: '<b>' }, null] })).toEqual([{ id: 'solana', s: 'SOL', n: 'Solana' }]);
  });
  it('searches for one spelling', () => {
    expect(question('  Mon  ero ')).toBe('mon ero');
    expect(question('m')).toBeNull();
  });
});

it('writes prices at every size', () => {
  expect(priceText(47845, 'usd', 'en-US')).toBe('$47,845.00');
  expect(priceText(47845, 'usd', 'en-US', true)).toBe('$47,845');
  expect(priceText(0.00001234, 'usd', 'en-US')).toBe('$0.00001234');
  expect(priceText(0, 'eur', 'en-US')).toBe('€0.00');
  expect(priceText(0.5, 'usd', 'en-US')).toBe('$0.50');
});
it('calls a change by what is written', () => {
  expect([0.004, -0.004, null, 0.01, -2].map(wayOf)).toEqual(['flat', 'flat', 'flat', 'up', 'down']);
});
it('dates the points back from the answer', () => {
  expect(timeOf(56, 57, 1000)).toBe(1000);
  expect(timeOf(0, 57, 7 * 86_400_000)).toBe(0);
});
it('moves within the list only', () => {
  expect(moved(['a', 'b', 'c'], 0, 1)).toEqual(['b', 'a', 'c']);
  expect(moved(['a', 'b'], 1, 9)).toEqual(['a', 'b']);
  expect(moved(['a'], 5, 0)).toEqual(['a']);
});
it('draws a flat series through the middle and keeps peaks inside', () => {
  expect(linePath([5, 5], 100, 40).points).toEqual([
    [0, 20],
    [100, 20],
  ]);
  for (const [, y] of linePath([1, 9, 4], 100, 40).points) expect(y).toBeGreaterThanOrEqual(2);
});
it('shares out any box without overflowing unless it scrolls', () => {
  for (let w = 156; w < 1300; w += 47)
    for (let h = 50; h < 800; h += 33)
      for (const n of [1, 2, 3, 5, 12]) {
        const t = arrange(n, w, h);
        const rows = Math.ceil(n / t.cols);
        expect(t.w * t.cols + t.gap * (t.cols - 1)).toBeLessThanOrEqual(w + 0.01);
        expect(t.h).toBeGreaterThanOrEqual(29);
        if (!t.scrolls) expect(t.h * rows + (t.kind === 'card' ? t.gap * (rows - 1) : 0)).toBeLessThanOrEqual(h + 0.01);
      }
});
