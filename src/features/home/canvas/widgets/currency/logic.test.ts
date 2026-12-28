import { describe, expect, it } from 'vitest';
import {
  amountOf,
  change,
  cleanSaved,
  historyUrl,
  isHistory,
  isRates,
  layout,
  money,
  monthAgo,
  parseCode,
  parseTargets,
  percent,
  readHistory,
  shortDay,
  turn,
} from './logic';

describe('what is saved', () => {
  it('accepts anything', () => {
    for (const raw of [null, 3, [], { amount: 5 }]) expect(cleanSaved(raw)).toEqual({ amount: '100' });
    expect(cleanSaved({ amount: 'x'.repeat(99) }).amount).toHaveLength(40);
  });
  it('keeps up to eight different codes', () => {
    expect(parseTargets(['EUR', 'EUR', 'eur', 3, 'GBP'])).toEqual(['EUR', 'GBP']);
    expect(parseTargets('EUR')).toBeUndefined();
    expect(parseTargets(['AUD', 'BRL', 'CAD', 'CHF', 'CNY', 'CZK', 'DKK', 'EUR', 'GBP'])).toHaveLength(8);
    expect(parseCode('../x')).toBeUndefined();
  });
});

describe('amounts', () => {
  it('reads numbers and small sums', () => {
    expect(amountOf('', '.')).toBe(0);
    expect(amountOf('1,250.5', '.')).toBe(1250.5);
    expect(amountOf('1.250,5', ',')).toBe(1250.5);
    expect(amountOf('3*49', '.')).toBe(147);
    expect(amountOf('2,5*2', ',')).toBe(5);
    expect(amountOf('1,000*2', '.')).toBe(2000);
    expect(amountOf('1.000*2', ',')).toBe(2000);
    expect(amountOf('1.234,5*2', ',')).toBe(2469);
    expect(amountOf('1 000*2', ',')).toBe(2000);
    expect(amountOf('1,5*2', '.')).toBe(3);
    expect(amountOf('max(1,2)', '.')).toBe(2);
    expect(amountOf('1.5e3', '.')).toBe(1500);
  });
  it('is null for what isn’t an amount', () => {
    for (const s of ['abc', '5/0', '1e400', '9'.repeat(30)]) expect(amountOf(s, '.')).toBeNull();
  });
  it('writes money sensibly at every size', () => {
    expect(money(93.502, 'EUR', 'en-US')).toBe('€93.50');
    expect(money(16195.4, 'JPY', 'en-US')).toBe('¥16,195');
    expect(money(0.0000543, 'USD', 'en-US')).toBe('$0.0000543');
    expect(money(0, 'USD', 'en-US')).toBe('$0.00');
    expect(money(0.5, 'EUR', 'en-US')).toBe('€0.50');
    expect(money(0.00635, 'USD', 'en-US')).toBe('$0.00635');
    expect(money(0.5, 'JPY', 'en-US')).toBe('¥0.5');
    expect(money(12_345_678.9, 'USD', 'en-US')).toBe('$12,345,679');
    expect(money(5, 'nope', 'en-US')).toBe('5 nope');
  });
  it('always signs a change', () => {
    expect([percent(1.236, 'en-US'), percent(-0.3, 'en-US'), percent(-0.001, 'en-US')]).toEqual(['+1.24%', '−0.30%', '0.00%']);
    expect([percent(0.015, 'en-US'), percent(-0.015, 'en-US'), percent(-0.005, 'en-US')]).toEqual(['+0.02%', '−0.02%', '−0.01%']);
    expect(change(0, 5)).toBe(0);
  });
});

describe('answers', () => {
  it('checks the shape', () => {
    expect(isRates({ date: '2026-12-24', rates: { EUR: 0.9 } })).toBe(true);
    for (const v of [null, {}, { date: 'x', rates: { EUR: 1 } }, { date: '2026-12-24', rates: {} }, { date: '2026-12-24', rates: { EUR: '1' } }])
      expect(isRates(v)).toBe(false);
  });
  it('sorts the history and skips holes', () => {
    const h = readHistory({ rates: { '2026-12-02': { EUR: 2 }, '2026-12-01': { EUR: 1 }, '2026-12-03': {} } }, 'EUR');
    expect(h).toEqual([
      { day: '2026-12-01', rate: 1 },
      { day: '2026-12-02', rate: 2 },
    ]);
    expect(isHistory(h)).toBe(true);
    expect(isHistory(readHistory(null, 'EUR'))).toBe(false);
  });
  it('asks for thirty local days', () => {
    expect(monthAgo(new Date(2026, 2, 1, 0, 5))).toBe('2026-01-30');
    expect(monthAgo(new Date(2028, 2, 1, 23, 59))).toBe('2028-01-31');
    expect(historyUrl('USD', 'EUR', new Date(2026, 11, 28))).toBe('https://api.frankfurter.dev/v1/2026-11-28..?base=USD&symbols=EUR');
    expect(shortDay('2026-12-24', 'en-GB')).toBe('24 Dec');
  });
});

describe('turning round', () => {
  it('trades places', () => {
    expect(turn('USD', ['EUR', 'GBP'], 'GBP')).toEqual({ from: 'GBP', to: ['EUR', 'USD'] });
    expect(turn('USD', ['EUR'], 'JPY')).toEqual({ from: 'JPY', to: ['EUR'] });
  });
  it('never lists one twice', () => {
    expect(turn('USD', ['USD', 'EUR'], 'EUR').to).toEqual(['USD']);
  });
});

it('keeps a whole line in sight where magnifying leaves no room', () => {
  const l = layout(103, 55, 3);
  expect(Math.min(l.row, l.list)).toBeGreaterThanOrEqual(28);
});

it('fits every box with whole lines', () => {
  for (let w = 156; w < 1300; w += 43)
    for (let h = 92; h < 800; h += 29)
      for (const n of [1, 3, 8]) {
        const l = layout(w, h, n);
        expect(l.row).toBeGreaterThanOrEqual(24);
        expect(l.head + 4 + l.list + (l.chart?.where === 'below' ? l.chart.h + 10 : 0) + l.foot).toBeLessThanOrEqual(h + 0.01);
      }
});
