import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { type Mounted, mount, run } from '@/test/render';
import { DAY_SQUARES, dayKey, dayState, formatLeft, msUntilMidnight, watchDay } from './dayClock';
import { useDayKey } from './useDayKey';

const at = (h: number, m = 0, s = 0) => new Date(2026, 10, 19, h, m, s);

describe('dayState', () => {
  it('starts the day at nothing gone, 24 hours left, square 0', () => {
    expect(dayState(at(0))).toEqual({ fraction: 0, percent: 0, minutesLeft: 1440, square: 0 });
  });

  it('noon is exactly half: 50 %, 12 hours left, the middle square', () => {
    const d = dayState(at(12));
    expect(d.fraction).toBeCloseTo(0.5, 10);
    expect(d.percent).toBe(50);
    expect(d.minutesLeft).toBe(720);
    expect(d.square).toBe(720);
  });

  it('one square per minute on an ordinary day', () => {
    for (const [h, m] of [
      [0, 1],
      [9, 41],
      [15, 13],
      [23, 59],
    ] as const) {
      expect(dayState(at(h, m)).square, `${h}:${m}`).toBe(h * 60 + m);
    }
  });

  it('counts the minutes left as a countdown does: rounded up, so the last minute still reads 1 until midnight', () => {
    expect(dayState(at(23, 59)).minutesLeft).toBe(1);
    expect(dayState(at(23, 59, 59)).minutesLeft).toBe(1);
    expect(dayState(at(15, 13, 30)).minutesLeft).toBe(1440 - (15 * 60 + 13));
    expect(dayState(at(15, 13, 0)).minutesLeft).toBe(1440 - (15 * 60 + 13));
  });

  it('rounds the percentage down, so it never claims more of the day than has gone', () => {
    expect(dayState(at(23, 59, 59)).percent).toBe(99);
    expect(dayState(at(14, 23, 59)).percent).toBe(59);
    expect(dayState(at(14, 24, 0)).percent).toBe(60);
  });

  it('never leaves its bounds: the last square is 1439, the fraction stays in 0 … 1', () => {
    const d = dayState(at(23, 59, 59));
    expect(d.square).toBe(DAY_SQUARES - 1);
    expect(d.fraction).toBeLessThan(1);
    for (let h = 0; h < 24; h++) {
      const x = dayState(at(h, 30));
      expect(x.fraction).toBeGreaterThanOrEqual(0);
      expect(x.fraction).toBeLessThanOrEqual(1);
    }
  });

  it('follows the real length of the day across a daylight-saving change (a 23-hour day squeezes its minutes)', () => {
    const previous = process.env.TZ;
    process.env.TZ = 'America/New_York';
    try {
      // 8 March 2026: the clocks jump from 02:00 to 03:00, so noon is 11 real hours into a 23-hour day
      const noon = new Date(2026, 2, 8, 12, 0, 0);
      const midnight = new Date(2026, 2, 8, 0, 0, 0);
      if (noon.getTime() - midnight.getTime() !== 11 * 3_600_000) return; // this platform has no tz data: nothing to assert
      const d = dayState(noon);
      expect(d.fraction).toBeCloseTo(11 / 23, 6);
      expect(d.minutesLeft).toBe(12 * 60);
      expect(d.percent).toBe(47);
    } finally {
      if (previous === undefined) delete process.env.TZ;
      else process.env.TZ = previous;
    }
  });
});

describe('formatLeft', () => {
  it('reads hours and minutes as plain text, minutes padded under an hour only when there are hours', () => {
    expect(formatLeft(527)).toBe('8H 47M');
    expect(formatLeft(605)).toBe('10H 05M');
    expect(formatLeft(60)).toBe('1H 00M');
    expect(formatLeft(47)).toBe('47M');
    expect(formatLeft(1)).toBe('1M');
    expect(formatLeft(0)).toBe('0M');
  });

  it('never goes negative or fractional', () => {
    expect(formatLeft(-5)).toBe('0M');
    expect(formatLeft(59.6)).toBe('1H 00M');
  });
});

describe('dayKey / msUntilMidnight', () => {
  it('names the local calendar day, zero-padded', () => {
    expect(dayKey(new Date(2026, 0, 5, 23, 59))).toBe('2026-01-05');
    expect(dayKey(new Date(2026, 11, 31, 0, 0))).toBe('2026-12-31');
  });
  it('counts to the next local midnight', () => {
    expect(msUntilMidnight(new Date(2026, 10, 19, 23, 59, 30))).toBe(30_000);
    expect(msUntilMidnight(new Date(2026, 10, 19, 12, 0, 0))).toBe(12 * 3_600_000);
    expect(msUntilMidnight(new Date(2026, 11, 31, 23, 0, 0))).toBe(3_600_000); // over a year end
  });
});

const setVisibility = (state: 'visible' | 'hidden') => {
  Object.defineProperty(document, 'visibilityState', { configurable: true, value: state });
  document.dispatchEvent(new Event('visibilitychange'));
};

describe('watchDay', () => {
  afterEach(() => {
    setVisibility('visible');
    vi.useRealTimers();
  });

  it('calls back at the next local midnight, and again the night after — and not before', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 10, 19, 23, 58, 0));
    const seen: string[] = [];
    const stop = watchDay((d) => seen.push(d));
    vi.advanceTimersByTime(60_000);
    expect(seen).toEqual([]); // 23:59 — still the 19th
    vi.advanceTimersByTime(60_000 + 600);
    expect(seen).toEqual(['2026-11-20']);
    vi.advanceTimersByTime(24 * 3_600_000);
    expect(seen).toEqual(['2026-11-20', '2026-11-21']);
    stop();
    expect(vi.getTimerCount()).toBe(0);
    vi.advanceTimersByTime(48 * 3_600_000);
    expect(seen).toHaveLength(2);
  });

  it('catches up when the page comes back from a sleep that skipped midnight (no timer ran)', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 10, 19, 22, 0, 0));
    const seen: string[] = [];
    const stop = watchDay((d) => seen.push(d));
    setVisibility('hidden');
    vi.setSystemTime(new Date(2026, 10, 20, 7, 30, 0)); // the clock jumped; the timer has not fired
    expect(seen).toEqual([]);
    setVisibility('visible');
    expect(seen).toEqual(['2026-11-20']);
    // …and it is aimed at the *next* midnight now, not the old one
    vi.advanceTimersByTime(16.5 * 3_600_000 + 600); // 07:30 → midnight
    expect(seen).toEqual(['2026-11-20', '2026-11-21']);
    stop();
  });

  it('also looks again when the window gets focus or the page is restored, and says nothing when the day has not changed', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 10, 19, 10, 0, 0));
    const seen: string[] = [];
    const stop = watchDay((d) => seen.push(d));
    window.dispatchEvent(new Event('focus'));
    window.dispatchEvent(new Event('pageshow'));
    expect(seen).toEqual([]);
    vi.setSystemTime(new Date(2026, 10, 20, 0, 0, 5));
    window.dispatchEvent(new Event('focus'));
    expect(seen).toEqual(['2026-11-20']);
    window.dispatchEvent(new Event('pageshow')); // already told
    expect(seen).toEqual(['2026-11-20']);
    stop();
  });

  it('leaves no timer or listener behind once stopped', () => {
    vi.useFakeTimers();
    const remove = vi.spyOn(document, 'removeEventListener');
    const stop = watchDay(() => {});
    expect(vi.getTimerCount()).toBe(1);
    stop();
    expect(vi.getTimerCount()).toBe(0);
    expect(remove.mock.calls.some(([type]) => type === 'visibilitychange')).toBe(true);
  });
});

/** A widget the way Home has them: it reads the clock while rendering and only *re-renders* because of the hook. */
function Today() {
  useDayKey();
  return createElement('p', null, dayKey(new Date()));
}

describe('useDayKey', () => {
  let view: Mounted | null = null;
  afterEach(async () => {
    await view?.unmount();
    view = null;
    vi.useRealTimers();
  });

  it('re-renders a component when midnight passes under an open tab', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 10, 19, 23, 59, 0));
    view = await mount(createElement(Today));
    expect(view.container.textContent).toBe('2026-11-19');
    await run(() => void vi.advanceTimersByTime(61_000));
    expect(view.container.textContent).toBe('2026-11-20');
  });

  it('and when the page is shown again after the laptop slept through midnight', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 10, 19, 21, 0, 0));
    view = await mount(createElement(Today));
    vi.setSystemTime(new Date(2026, 10, 20, 8, 0, 0)); // no timer fired
    expect(view.container.textContent).toBe('2026-11-19');
    await run(() => void window.dispatchEvent(new Event('focus')));
    expect(view.container.textContent).toBe('2026-11-20');
  });
});
