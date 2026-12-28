import { describe, expect, it } from 'vitest';
import { dotAt, dotGrid, percent, progressOf } from './logic';

const at = (y: number, m: number, d: number, h = 0, min = 0) => new Date(y, m, d, h, min).getTime();

describe('progressOf', () => {
  it('counts the days of ordinary and leap years', () => {
    expect(progressOf('year', at(2026, 11, 28))).toMatchObject({ units: 365, index: 361, left: '3 days left' });
    expect(progressOf('year', at(2028, 11, 31))).toMatchObject({ units: 366, index: 365, left: 'Last day' });
    expect(progressOf('year', at(2027, 0, 1))).toMatchObject({ fraction: 0, index: 0 });
    expect(progressOf('year', at(2026, 6, 15)).index).toBe(195);
  });
  it('knows month lengths', () => {
    expect([1, 3, 11].map((m) => progressOf('month', at(2026, m, 5)).units)).toEqual([28, 30, 31]);
    expect(progressOf('month', at(2028, 1, 29)).left).toBe('Last day');
    expect(progressOf('month', at(2026, 3, 29)).left).toBe('1 day left');
  });
  it('starts the week where asked', () => {
    expect(progressOf('week', at(2026, 11, 27)).index).toBe(6);
    expect(progressOf('week', at(2026, 11, 27), false).index).toBe(0);
    expect(
      progressOf('week', at(2027, 0, 1))
        .unitStart(0)
        .getDate(),
    ).toBe(28);
  });
  it('splits a day into hours', () => {
    const p = progressOf('day', at(2026, 0, 15, 13, 30));
    expect(p).toMatchObject({ units: 24, index: 13, left: '10h 30m left' });
    expect(p.within).toBeCloseTo(0.5);
  });
});

it('percent is rounded down', () => {
  expect([percent(0.99999), percent(0.99999, 1), percent(0), percent(0.29), percent(1)]).toEqual(['99', '99.9', '0', '29', '100']);
});

describe('dotGrid', () => {
  it('fits any box, with room for every dot', () => {
    for (const n of [7, 24, 28, 31, 365, 366])
      for (const [w, h] of [
        [340, 90],
        [120, 300],
        [650, 200],
        [100, 40],
      ] as const) {
        const g = dotGrid(n, w, h);
        expect(g.cols * g.rows).toBeGreaterThanOrEqual(n);
        expect((g.cols - 1) * g.dx + g.dot).toBeLessThanOrEqual(w + 0.01);
        expect((g.rows - 1) * g.dy + g.dot).toBeLessThanOrEqual(h + 0.01);
        if (g.cols > 1) expect(g.dx).toBeGreaterThanOrEqual(g.dot);
        const i = n - 1;
        expect(dotAt(g, n, (i % g.cols) * g.dx + g.dot / 2, Math.floor(i / g.cols) * g.dy + g.dot / 2)).toBe(i);
      }
    expect(dotAt(dotGrid(7, 300, 40), 7, -400, 0)).toBeNull();
  });
});
