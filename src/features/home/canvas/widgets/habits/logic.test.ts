import { describe, expect, it } from 'vitest';
import { dayNum, isDay, keyOf, localWeekStart, weekdayOf } from './days';
import {
  add,
  clean,
  daysNow,
  demoHabits,
  dueOn,
  EVERY_DAY,
  guessIcon,
  type Habit,
  MAX_HABITS,
  MAX_MARKS,
  move,
  rate,
  remove,
  rename,
  restore,
  setDays,
  shareOf,
  streaks,
  tiles,
  toggle,
} from './logic';
import { gridStart, weekGridSize } from './WeekGrid';

const habit = (over: Partial<Habit> = {}): Habit => ({
  id: 'a',
  name: 'Read',
  icon: 'book',
  plan: [{ from: '2026-01-01', days: EVERY_DAY }],
  marks: [],
  base: null,
  ...over,
});
const run = (from: string, count: number, step = 1): string[] => Array.from({ length: count }, (_, i) => keyOf(dayNum(from) + i * step));
const WEEKDAYS = 0b0111110;

describe('days', () => {
  it('steps over month ends, leap days and daylight-saving changes one day at a time', () => {
    expect(keyOf(dayNum('2024-02-28') + 1)).toBe('2024-02-29');
    expect(keyOf(dayNum('2026-02-28') + 1)).toBe('2026-03-01');
    expect(keyOf(dayNum('2026-12-31') + 1)).toBe('2027-01-01');
    // clocks change in Europe and in America on these
    for (const d of ['2026-03-28', '2026-10-24', '2026-03-07', '2026-10-31']) expect(dayNum(keyOf(dayNum(d) + 2)) - dayNum(d)).toBe(2);
    expect(weekdayOf(dayNum('2026-12-28'))).toBe(1);
    expect(weekdayOf(dayNum('2024-02-29'))).toBe(4);
  });
  it('knows a real day from junk', () => {
    expect(isDay('2024-02-29')).toBe(true);
    for (const v of ['2026-02-29', '2026-13-01', '0001-01-01', '2026-1-1', '', null, 5, {}]) expect(isDay(v), String(v)).toBe(false);
  });
  it('starts the week where the language does, and on Monday when it cannot tell', () => {
    expect([0, 1]).toContain(localWeekStart('en-US'));
    expect(localWeekStart('not a language!')).toBe(1);
  });
});

describe('streaks', () => {
  const today = dayNum('2026-03-10');
  it('today counts once it is ticked and breaks nothing before that', () => {
    const h = habit({ marks: run('2026-03-07', 3) });
    expect(streaks(h, today)).toEqual({ now: 3, best: 3 });
    expect(streaks({ ...h, marks: run('2026-03-07', 4) }, today)).toEqual({ now: 4, best: 4 });
    expect(streaks({ ...h, marks: run('2026-03-06', 3) }, today)).toEqual({ now: 0, best: 3 });
    expect(streaks(habit(), today)).toEqual({ now: 0, best: 0 });
  });
  it('skips the weekdays the habit is not for', () => {
    // Friday 6, Monday 9 March 2026; the weekend between is no gap
    const h = habit({ plan: [{ from: '2026-01-01', days: WEEKDAYS }], marks: ['2026-03-05', '2026-03-06', '2026-03-09'] });
    expect(streaks(h, today).now).toBe(3);
    expect(streaks({ ...h, plan: [{ from: '2026-01-01', days: EVERY_DAY }] }, today).now).toBe(1);
  });
  it('keeps the best when a later one is shorter, and ignores days that have not come yet', () => {
    const h = habit({ marks: [...run('2026-02-01', 9), ...run('2026-03-08', 2), '2026-03-20'] });
    expect(streaks(h, today)).toEqual({ now: 2, best: 9 });
  });
  it('a change of weekdays only counts from the day it is made', () => {
    let s = { habits: [habit({ plan: [{ from: '2026-01-01', days: WEEKDAYS }], marks: run('2026-03-02', 5) })] };
    s = setDays(s, 'a', EVERY_DAY, '2026-03-09');
    expect(daysNow(s.habits[0] as Habit)).toBe(EVERY_DAY);
    expect(dueOn(s.habits[0] as Habit, dayNum('2026-03-07'))).toBe(false);
    expect(streaks(s.habits[0] as Habit, dayNum('2026-03-09')).now).toBe(5);
    // changed back the same day: as if nothing happened
    expect(setDays(s, 'a', WEEKDAYS, '2026-03-09').habits[0]?.plan).toHaveLength(1);
    // never none at all
    expect(setDays(s, 'a', 0, '2026-03-09')).toEqual(s);
  });
  it('old ticks are let go but their streak is carried', () => {
    const marks = run('2025-01-01', MAX_MARKS);
    const next = keyOf(dayNum('2025-01-01') + MAX_MARKS);
    const h = toggle({ habits: [habit({ plan: [{ from: '2025-01-01', days: EVERY_DAY }], marks })] }, 'a', next).habits[0] as Habit;
    expect(h.marks).toHaveLength(MAX_MARKS);
    expect(h.base).toEqual({ day: '2025-01-02', run: 1, best: 1 });
    expect(streaks(h, dayNum(next))).toEqual({ now: MAX_MARKS + 1, best: MAX_MARKS + 1 });
    // a day from before that can no longer be ticked
    expect(toggle({ habits: [h] }, 'a', '2024-12-31').habits[0]).toEqual(h);
  });
});

it('the rate leaves out today until it is done, and days before the first tick', () => {
  const h = habit({ marks: ['2026-03-07', '2026-03-09'] });
  expect(rate(h, dayNum('2026-03-10'))).toEqual({ done: 2, due: 3 });
  expect(rate(habit(), dayNum('2026-03-10'))).toEqual({ done: 0, due: 0 });
});
it('the share of a day is what was done of what was due', () => {
  const share = shareOf([habit({ marks: ['2026-03-09', '2026-03-10'] }), habit({ id: 'b', marks: ['2026-03-09'] })]);
  expect(share(dayNum('2026-03-09'))).toBe(1);
  expect(share(dayNum('2026-03-10'))).toBe(0.5);
  expect(share(dayNum('2026-03-08'))).toBeNull();
});

describe('the list', () => {
  it('adds with a tidy name up to the limit', () => {
    let s = add({ habits: [] }, '  Read   more ', 'book', '2026-03-10', 'x');
    expect(s.habits[0]).toMatchObject({ id: 'x', name: 'Read more' });
    expect(add(s, '   ')).toBe(s);
    for (let i = 0; i < 20; i++) s = add(s, `h${i}`, 'star', '2026-03-10', `h${i}`);
    expect(s.habits).toHaveLength(MAX_HABITS);
  });
  it('renames, moves, deletes and puts back', () => {
    const s = { habits: [habit(), habit({ id: 'b' }), habit({ id: 'c' })] };
    expect(rename(s, 'a', ' ').habits[0]?.name).toBe('Read');
    expect(move(s, 'a', -1)).toBe(s);
    expect(move(s, 'a', 1).habits.map((h) => h.id)).toEqual(['b', 'a', 'c']);
    const gone = remove(s, 'b');
    const back = restore(gone, s.habits[1] as Habit, 1);
    expect(back).toEqual(s);
    expect(restore(back, s.habits[1] as Habit, 1)).toBe(back);
  });
  it('ticks and unticks', () => {
    const on = toggle({ habits: [habit({ marks: ['2026-03-10'] })] }, 'a', '2026-03-08');
    expect(on.habits[0]?.marks).toEqual(['2026-03-08', '2026-03-10']);
    expect(toggle(on, 'a', '2026-03-10').habits[0]?.marks).toEqual(['2026-03-08']);
  });
});

describe('what was stored', () => {
  it('junk becomes an empty list', () => {
    for (const v of [
      undefined,
      null,
      3,
      'x',
      [],
      {},
      { habits: 'no' },
      { habits: [null, 1, {}, { id: 'a' }, { id: '<b>', name: 'x' }, { id: 'a', name: '  ' }] },
    ])
      expect(clean(v)).toEqual({ habits: [] });
  });
  it('a damaged habit is repaired and bounded, a doubled one dropped', () => {
    const raw = {
      id: 'a',
      name: 'n'.repeat(500),
      icon: 'nope',
      plan: [{ from: 'x', days: 900 }],
      marks: ['2026-03-02', '2026-03-01', '2026-03-01', 'x', 7],
      base: { day: 'x' },
    };
    const { habits } = clean({ habits: [raw, raw] });
    expect(habits).toHaveLength(1);
    expect(habits[0]).toMatchObject({ icon: 'star', marks: ['2026-03-01', '2026-03-02'], plan: [{ days: EVERY_DAY }], base: null });
    expect(habits[0]?.name).toHaveLength(40);
  });
  it('a full widget fits in what one may keep, and comes back the same', () => {
    const full = { habits: Array.from({ length: MAX_HABITS }, (_, i) => habit({ id: `h${i}`, name: 'n'.repeat(40), marks: run('2025-01-01', MAX_MARKS) })) };
    expect(JSON.stringify(full).length).toBeLessThan(200_000);
    expect(clean(JSON.parse(JSON.stringify(full)))).toEqual(full);
  });
  it('the sample is valid', () => {
    const d = demoHabits('2028-02-29');
    expect(clean(d)).toEqual(d);
  });
});

it('guesses an icon from the name', () => {
  expect(guessIcon('Read ten pages')).toBe('book');
  expect(guessIcon('Zzz')).toBe('star');
  // a hint is the beginning of a word, not any letters inside one
  for (const name of ['Breathe', 'Create something', 'Bake bread', 'Eat brunch slowly'])
    expect(guessIcon(name), name).toBe(name.startsWith('Eat') ? 'food' : 'star');
});
it('tiles fit their box, and scroll rather than shrink out of reach', () => {
  for (const n of [1, 5, 12])
    for (const [w, h] of [
      [212, 70],
      [400, 100],
    ] as const) {
      const { size, cols } = tiles(n, w, h);
      expect(size * cols + 6 * (cols - 1)).toBeLessThanOrEqual(w);
      expect(size * Math.ceil(n / cols) + 6 * (Math.ceil(n / cols) - 1)).toBeLessThanOrEqual(h);
    }
  expect(tiles(12, 100, 20).size).toBe(26);
});
it('the week grid never exceeds its width and ends in this week', () => {
  for (const w of [100, 206, 420, 654, 1200]) {
    const { cell, weeks } = weekGridSize(w);
    expect(weeks * (cell + 2) - 2).toBeLessThanOrEqual(w);
    expect(weeks).toBeLessThanOrEqual(53);
  }
  const today = dayNum('2026-12-28');
  expect(gridStart(today, 1, 1)).toBe(today);
  expect(gridStart(today, 1, 0)).toBe(today - 1);
  expect(gridStart(today, 2, 2)).toBe(today - 6 - 7);
});
