import { describe, expect, it } from 'vitest';
import {
  axisTicks,
  compact,
  delta,
  distribution,
  full,
  groupBy,
  isEmptyOverview,
  longDate,
  niceMax,
  overallRetention,
  pct,
  percent,
  shortDate,
  stickiness,
  weeklyCohorts,
  weekStart,
} from './derive';
import type { BreakdownRow, CohortRow, DayRow } from './types';

describe('number formats', () => {
  it('shows whole numbers in full under 10,000 and compacts above', () => {
    expect([0, 7, 1284, 9999].map(compact)).toEqual(['0', '7', '1,284', '9,999']);
    expect([10_000, 12_900, 123_456, 999_499, 999_999].map(compact)).toEqual(['10K', '12.9K', '123K', '999K', '1M']);
    expect([1_000_000, 4_200_000, 250_000_000, 3_000_000_000].map(compact)).toEqual(['1M', '4.2M', '250M', '3B']);
    expect(compact(Number.NaN)).toBe('—');
    expect(full(1234567.6)).toBe('1,234,568');
    expect(full(Number.NaN)).toBe('0');
  });
  it('formats percentages and shares', () => {
    expect(pct(33.333)).toBe('33%');
    expect(pct(33.333, 1)).toBe('33.3%');
    expect(pct(null)).toBe('—');
    expect(percent(1, 4)).toBe(25);
    expect(percent(1, 0)).toBeNull();
    expect(stickiness(10, 40)).toBe(25);
  });
});

describe('axes', () => {
  it('tops an axis at a nice number, never below 4, and puts three whole gridlines on it', () => {
    expect([0, 1, 3, 4].map(niceMax)).toEqual([4, 4, 4, 4]);
    expect([5, 9, 11, 23, 47, 99, 101, 640, 1234].map(niceMax)).toEqual([5, 10, 12, 25, 50, 100, 120, 800, 1500]);
    for (const max of [0, 3, 17, 88, 190, 7600]) expect(niceMax(max)).toBeGreaterThanOrEqual(max);
    expect(axisTicks(50)).toEqual([0, 25, 50]);
    expect(axisTicks(5)).toEqual([0, 3, 5]);
    expect(axisTicks(7)).toEqual([0, 4, 7]);
    expect(niceMax(Number.NaN)).toBe(4);
  });
});

describe('dates (UTC)', () => {
  it('shortens them without the time zone shifting the day', () => {
    expect(shortDate('2026-11-17')).toBe('17 Nov');
    expect(longDate('2026-11-17')).toBe('Tue 17 Nov');
    expect(shortDate('garbage')).toBe('garbage');
  });
  it('finds the Monday of a week, across month and year ends', () => {
    expect(weekStart('2026-11-19')).toBe('2026-11-16');
    expect(weekStart('2026-11-16')).toBe('2026-11-16');
    expect(weekStart('2026-11-22')).toBe('2026-11-16');
    expect(weekStart('2026-01-01')).toBe('2025-12-29');
    expect(weekStart('nope')).toBe('nope');
  });
  it('computes a change and, with something before, its percentage', () => {
    expect(delta(12, 10)).toEqual({ abs: 2, pct: 20 });
    expect(delta(3, 0)).toEqual({ abs: 3, pct: null });
  });
});

const cohort = (day: string, size: number, d1: number | null, d7: number | null, d30: number | null): CohortRow => ({ day, size, d1, d7, d30 });

describe('retention', () => {
  it('adds up only the cohorts old enough to know — a cohort with no number yet is left out of both sides', () => {
    const rows = [
      cohort('2026-10-01', 10, 4, 3, 2),
      cohort('2026-10-20', 10, 5, 2, null),
      cohort('2026-11-15', 10, 3, null, null),
      cohort('2026-11-19', 5, null, null, null),
    ];
    const r = overallRetention(rows);
    expect(r.d1).toEqual({ got: 12, of: 30, pct: 40 });
    expect(r.d7).toEqual({ got: 5, of: 20, pct: 25 });
    expect(r.d30).toEqual({ got: 2, of: 10, pct: 20 });
    expect(overallRetention([cohort('2026-11-19', 5, null, null, null)]).d1.pct).toBeNull();
    expect(overallRetention([]).d7).toEqual({ got: 0, of: 0, pct: null });
  });
  it('groups cohorts by week, newest week first', () => {
    const rows = [
      cohort('2026-11-16', 4, 2, null, null),
      cohort('2026-11-18', 6, 3, null, null),
      cohort('2026-11-09', 10, 5, 2, null),
      cohort('2026-11-12', 10, 5, 3, null),
    ];
    const weeks = weeklyCohorts(rows);
    expect(weeks.map((w) => [w.week, w.size])).toEqual([
      ['2026-11-16', 10],
      ['2026-11-09', 20],
    ]);
    expect(weeks[0]?.d1).toEqual({ got: 5, of: 10, pct: 50 });
    expect(weeks[0]?.d7.pct).toBeNull();
    expect(weeks[1]?.d7).toEqual({ got: 5, of: 20, pct: 25 });
  });
});

describe('grouping and distributions', () => {
  it('keeps the owner’s order of groups, skips empty ones, keeps each group’s order', () => {
    const rows = [{ name: 'a1' }, { name: 'b1' }, { name: 'a2' }];
    const g = groupBy(rows, (n) => (n.startsWith('a') ? 'A' : 'B'), ['B', 'C', 'A']);
    expect(g.map((x) => [x.group, x.rows.map((r) => r.name)])).toEqual([
      ['B', ['b1']],
      ['A', ['a1', 'a2']],
    ]);
  });
  it('ranks one event’s values with their share of its total', () => {
    const rows: BreakdownRow[] = [
      { name: 'tool_used', key: 'qr', events: 30, users: 3, installs: 3, days: [] },
      { name: 'tool_used', key: 'calc', events: 70, users: 5, installs: 5, days: [] },
      { name: 'style_changed', key: 'dusk', events: 9, users: 1, installs: 1, days: [] },
    ];
    expect(distribution(rows, 'tool_used')).toEqual([
      { key: 'calc', events: 70, users: 5, share: 70 },
      { key: 'qr', events: 30, users: 3, share: 30 },
    ]);
    expect(distribution(rows, 'nothing')).toEqual([]);
  });
});

describe('empty', () => {
  const day = (n: Partial<DayRow>): DayRow => ({
    day: '2026-11-19',
    dau: 0,
    wau: 0,
    mau: 0,
    installs: 0,
    accounts: 0,
    guests: 0,
    sessions: 0,
    events: 0,
    newInstalls: 0,
    newAccounts: 0,
    ...n,
  });
  it('is nothing counted at all — not a quiet day', () => {
    const base = { totals: { storedEvents: 0, accounts: 0, installsEver: 0 }, series: [day({})] };
    expect(isEmptyOverview(base)).toBe(true);
    expect(isEmptyOverview({ ...base, totals: { ...base.totals, storedEvents: 5 } })).toBe(false);
    expect(isEmptyOverview({ ...base, series: [day({ dau: 1 })] })).toBe(false);
    expect(isEmptyOverview({ ...base, totals: { ...base.totals, accounts: 12 } })).toBe(true); // accounts exist, nothing was counted yet
  });
});
