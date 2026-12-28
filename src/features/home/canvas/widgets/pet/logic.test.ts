import { describe, expect, it } from 'vitest';
import {
  bondOf,
  clean,
  countOn,
  type Data,
  earn,
  feed,
  finishedDays,
  isNight,
  JAR_MAX,
  line,
  MOOD_LABEL,
  moodOf,
  nameOf,
  pat,
  pixelSize,
  poseOf,
} from './logic';
import { compose, H, HEART, KINDS, runs, TREAT, W } from './sprites';

const data = (over: Partial<Data> = {}): Data => ({ jar: 1, day: '2026-12-28', counted: 0, fondness: 0, ate: 0, ...over });
const times = (day: string, n: number) => Array.from({ length: n }, () => day);

describe('what is stored', () => {
  it('turns nothing and junk into a new friend with one treat', () => {
    for (const raw of [undefined, null, 3, 'x', [], { jar: 'many', day: 'today', counted: -4, fondness: Number.NaN, ate: Number.POSITIVE_INFINITY }])
      expect(clean(raw)).toEqual({ jar: 1, day: '', counted: 0, fondness: 0, ate: 0 });
    expect(clean({ jar: 9000, day: '2028-02-29', counted: 2.9 })).toMatchObject({ jar: JAR_MAX, day: '2028-02-29', counted: 2 });
  });
});

describe('treats', () => {
  it('counts focus sessions and finished tasks on their local day, and nothing else', () => {
    // written as local moments, so that the time zone of the machine does not matter
    const at = (h: number, m = 0) => new Date(2026, 11, 28, h, m).toISOString();
    const days = finishedDays(
      [
        { phase: 'focus', completedAt: at(0, 1) },
        { phase: 'short', completedAt: at(10) },
        { phase: 'focus', completedAt: 'never' },
      ],
      [
        { columnId: 'done', completedAt: at(23, 59) },
        { columnId: 'done', completedAt: null },
        { columnId: 'todo', completedAt: at(12) },
      ],
    );
    expect(days).toEqual(['2026-12-28', '2026-12-28']);
    expect(countOn(days, '2026-12-28')).toBe(2);
  });
  it('one each, once: counting again, un-ticking and ticking again earn nothing', () => {
    const one = earn(data(), times('2026-12-28', 2), '2026-12-28');
    expect(one).toMatchObject({ jar: 3, counted: 2 });
    expect(earn(one, times('2026-12-28', 2), '2026-12-28')).toBe(one);
    const undone = earn(one, times('2026-12-28', 1), '2026-12-28');
    expect(undone).toBe(one);
    expect(earn(undone, times('2026-12-28', 2), '2026-12-28')).toBe(one);
  });
  it('also for the evening it was not looked at, over a month and a leap day', () => {
    const d = earn(
      data({ day: '2028-02-28', counted: 1 }),
      [...times('2028-02-28', 2), ...times('2028-02-29', 3), ...times('2028-03-01', 1), '2028-01-01'],
      '2028-03-01',
    );
    expect(d).toMatchObject({ jar: 1 + 1 + 3 + 1, day: '2028-03-01', counted: 1 });
  });
  it('a first day counts what was finished today, not the whole past', () => {
    expect(earn(clean(null), [...times('2026-12-28', 2), ...times('2025-01-01', 50)], '2026-12-28')).toMatchObject({ jar: 3, counted: 2 });
  });
  it('a clock set back takes nothing away, and the jar has a rim', () => {
    const d = data({ counted: 3 });
    expect(earn(d, times('2026-12-27', 9), '2026-12-27')).toBe(d);
    expect(earn(data(), times('2026-12-28', 400), '2026-12-28').jar).toBe(JAR_MAX);
  });
  it('a day counted under a clock that was years ahead does not end the treats for years', () => {
    const d = earn(data({ day: '2031-01-01', counted: 2 }), times('2026-12-28', 3), '2026-12-28');
    expect(d).toMatchObject({ jar: 1, day: '2026-12-28', counted: 3 });
    expect(earn(d, times('2026-12-28', 4), '2026-12-28').jar).toBe(2);
    // a flight to the west is only a day, also over the end of a year
    const west = data({ day: '2027-01-01', counted: 2 });
    expect(earn(west, times('2026-12-31', 9), '2026-12-31')).toBe(west);
  });
  it('are eaten one at a time; an empty jar changes nothing', () => {
    expect(feed(data({ jar: 2 }), 99)).toMatchObject({ jar: 1, fondness: 3, ate: 99 });
    const empty = data({ jar: 0 });
    expect(feed(empty, 99)).toBe(empty);
    expect(pat(empty).fondness).toBe(1);
  });
});

describe('how it is', () => {
  const at = (over: Partial<Parameters<typeof moodOf>[0]>) => moodOf({ hour: 12, focusing: false, done: 0, ate: 0, now: 1e12, ...over });
  it('is never worse than content', () => {
    expect(at({})).toBe('content');
    expect(at({ done: 1 })).toBe('happy');
    expect(at({ done: 7 })).toBe('thrilled');
    expect(at({ ate: 1e12 - 1000 })).toBe('happy');
    expect(at({ ate: 1e12 + 1000 })).toBe('content'); // the clock was set back: no eternal treat
    expect(Object.keys(MOOD_LABEL).sort()).toEqual(['content', 'focused', 'happy', 'sleepy', 'thrilled']);
  });
  it('sleeps from ten to six, unless you are working late', () => {
    expect([21, 22, 23, 0, 5, 6].map(isNight)).toEqual([false, true, true, true, true, false]);
    expect(at({ hour: 23, done: 9 })).toBe('sleepy');
    expect(at({ hour: 23, focusing: true })).toBe('focused');
    expect(poseOf('sleepy', null)).toBe('sleep');
    expect(poseOf('sleepy', 'pat')).toBe('happy');
  });
  it('grows closer and has something to say about everything', () => {
    expect([0, 14, 15, 60, 5000].map(bondOf)).toEqual(['New friend', 'New friend', 'Good friend', 'Close friend', 'Best friend']);
    for (const kind of KINDS)
      for (const about of ['sleepy', 'focused', 'content', 'happy', 'thrilled', 'pat', 'eat', 'treat', 'empty'] as const)
        for (const n of [0, 1, 7.9, -3, 1e6]) expect(line(kind, about, n)).toMatch(/\S/);
    expect(nameOf('  ', 'dog')).toBe('Biscuit');
    expect(nameOf(' Rex ', 'dog')).toBe('Rex');
  });
});

describe('sprites', () => {
  it('are whole grids of known inks in every pose', () => {
    for (const kind of KINDS)
      for (const pose of ['idle', 'happy', 'sleep', 'eat', 'focus'] as const)
        for (const look of [-1, 0, 1] as const)
          for (const wag of [0, 1, 2] as const)
            for (const blink of [false, true]) {
              const g = compose(kind, { look, wag, blink, pose, chew: blink });
              expect(g).toHaveLength(H);
              for (const row of g) expect(row).toMatch(new RegExp(`^[.kbswpe]{${W}}$`));
            }
    for (const g of [HEART, TREAT]) expect(new Set(g.map((r) => r.length)).size).toBe(1);
  });
  it('look, blink and wag make a difference', () => {
    const f = { look: 0, wag: 0, blink: false, pose: 'idle' } as const;
    const base = compose('cat', f).join();
    for (const over of [{ look: 1 }, { wag: 1 }, { blink: true }, { pose: 'focus' }] as const) expect(compose('cat', { ...f, ...over }).join()).not.toBe(base);
  });
  it('neighbours become one rectangle and nothing is lost', () => {
    expect(runs(['kkb.', '.bbk'])).toEqual([
      { x: 0, y: 0, w: 2, ink: 'k' },
      { x: 2, y: 0, w: 1, ink: 'b' },
      { x: 1, y: 1, w: 2, ink: 'b' },
      { x: 3, y: 1, w: 1, ink: 'k' },
    ]);
  });
  it('a pixel is a whole number of pixels', () => {
    expect(pixelSize(102, 97, 20, 17)).toBe(5);
    expect(pixelSize(5, 5, 20, 17)).toBe(1);
  });
});
