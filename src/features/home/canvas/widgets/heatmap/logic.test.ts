import { afterEach, describe, expect, it } from 'vitest';
import { addDays, byWeekday, columns, type Day, dateOf, daysFrom, demoDays, firstWeekday, layout, levelsFor, monthMarks, step, streaks, totals } from './logic';

const TZ = process.env.TZ;
afterEach(() => {
  if (TZ === undefined) delete process.env.TZ;
  else process.env.TZ = TZ;
});
const focus = (d: Date, minutes = 25) => ({ phase: 'focus', minutes, completedAt: d.toISOString() });
const map = (o: Record<string, Partial<Day>>) => new Map(Object.entries(o).map(([k, d]) => [k, { minutes: 0, tasks: 0, ...d }]));

describe('daysFrom', () => {
  it('files things under the local day, on both sides of midnight', () => {
    const days = daysFrom(
      [focus(new Date(2026, 1, 28, 23, 59)), focus(new Date(2026, 2, 1, 0, 0), 50)],
      [{ completedAt: new Date(2026, 2, 1, 9).toISOString() }],
    );
    expect(days.get('2026-02-28')).toEqual({ minutes: 25, tasks: 0 });
    expect(days.get('2026-03-01')).toEqual({ minutes: 50, tasks: 1 });
  });
  it('leaves out breaks, unfinished tasks and junk', () => {
    const junk = [
      { phase: 'short', minutes: 5, completedAt: new Date().toISOString() },
      { phase: 'focus', minutes: 'x' },
      { ...focus(new Date()), completedAt: 'soon' },
    ];
    expect(daysFrom(junk, [{ completedAt: null }, { completedAt: '' }, {}]).size).toBe(0);
  });
});

describe('days', () => {
  it('crosses month ends, leap days and years', () => {
    expect(addDays('2028-02-28', 1)).toBe('2028-02-29');
    expect(addDays('2026-02-28', 1)).toBe('2026-03-01');
    expect(addDays('2027-01-01', -1)).toBe('2026-12-31');
  });
  it.each(['America/New_York', 'Europe/Berlin', 'America/Santiago', 'Asia/Kolkata'])('never skips or repeats a day in %s', (tz) => {
    process.env.TZ = tz;
    const keys = Array.from({ length: 400 }, (_, i) => addDays('2026-01-01', i));
    expect(new Set(keys).size).toBe(400);
    expect(keys.at(-1)).toBe('2027-02-04');
  });
});

describe('levelsFor', () => {
  it('has four steps by quantiles, the best day the strongest', () => {
    const level = levelsFor([0, ...Array.from({ length: 100 }, (_, i) => i + 1)]);
    expect([0, 1, 30, 60, 90, 100].map(level)).toEqual([0, 1, 2, 3, 4, 4]);
  });
  it('is not washed out by one marathon day', () => {
    const level = levelsFor([25, 50, 75, 100, 125, 5000]);
    expect(level(125)).toBeGreaterThanOrEqual(3);
  });
  it('gives a few different values a step each', () => {
    expect([25].map(levelsFor([25, 25]))).toEqual([4]);
    expect([0, 25, 50].map(levelsFor([25, 50]))).toEqual([0, 3, 4]);
    expect(levelsFor([])(0)).toBe(0);
  });
});

describe('the map', () => {
  it('ends with today and leaves the future blank', () => {
    const cols = columns('2026-12-28', 3, 1); // a Monday, weeks from Monday
    expect(cols.at(-1)).toEqual(['2026-12-28', null, null, null, null, null, null]);
    expect(cols[0]?.[0]).toBe('2026-12-14');
    expect(columns('2026-12-28', 1, 0)[0]?.slice(0, 3)).toEqual(['2026-12-27', '2026-12-28', null]);
    for (const c of cols) if (c[0]) expect(dateOf(c[0]).getDay()).toBe(1);
  });
  it('labels months without running into each other', () => {
    const marks = monthMarks(columns('2026-12-28', 20, 1), 3);
    expect(marks.length).toBeGreaterThan(2);
    marks.slice(1).forEach((m, i) => {
      expect(m.col - (marks[i]?.col ?? 0)).toBeGreaterThanOrEqual(3);
    });
  });
  it('walks with the arrows, never off the map or into tomorrow', () => {
    const go = (k: string, m: string) => step(k, m, '2026-12-01', '2026-12-28');
    expect(go('2026-12-20', 'ArrowLeft')).toBe('2026-12-13');
    expect(go('2026-12-25', 'ArrowRight')).toBe('2026-12-28');
    expect(go('2026-12-03', 'ArrowLeft')).toBe('2026-12-03');
    expect(go('2026-12-03', 'Home')).toBe('2026-12-01');
    expect(go('2026-12-03', 'toString')).toBeNull();
  });
  it('fits every box', () => {
    for (let w = 160; w < 1500; w += 37)
      for (let h = 85; h < 900; h += 31) {
        const { pitch, weeks, labels, months } = layout(w, h, 22);
        expect(weeks * pitch + labels).toBeLessThanOrEqual(w);
        expect(pitch * 7 + months + 22).toBeLessThanOrEqual(h);
      }
  });
  it('knows where the week starts', () => {
    expect(firstWeekday('de-DE')).toBe(1);
    expect(firstWeekday('en-US')).toBe(0);
    expect(firstWeekday('not a locale')).toBe(1);
  });
});

describe('numbers', () => {
  const days = map({ '2026-12-23': { tasks: 1 }, '2026-12-24': { minutes: 25 }, '2026-12-26': { minutes: 50 }, '2026-12-27': { minutes: 25, tasks: 2 } });
  it('counts a streak up to yesterday while today is young', () => {
    expect(streaks(days, 'both', '2026-12-28')).toEqual({ now: 2, best: 2 });
    expect(streaks(days, 'tasks', '2026-12-28')).toEqual({ now: 1, best: 1 });
    expect(streaks(days, 'both', '2026-12-30').now).toBe(0);
    expect(streaks(new Map(), 'both', '2026-12-28')).toEqual({ now: 0, best: 0 });
  });
  it('adds up only what is shown', () => {
    expect(totals(days, ['2026-12-26', '2026-12-27', null, '2026-12-28'])).toEqual({ minutes: 75, tasks: 2, active: 2 });
    expect(byWeekday(days, ['2026-12-27', '2026-12-20'], 'focus')[0]).toBe(12.5);
  });
  it('counts as active only the days the map lights up', () => {
    expect(totals(days, days.keys(), 'focus').active).toBe(3);
    expect(totals(days, days.keys(), 'tasks').active).toBe(2);
    expect(totals(days, days.keys()).active).toBe(4);
  });
  it('has the same sample every time', () => {
    expect([...demoDays('2026-12-28')]).toEqual([...demoDays('2026-12-28')]);
  });
});
