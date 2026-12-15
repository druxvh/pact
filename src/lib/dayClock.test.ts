import { describe, expect, it } from 'vitest';
import { DAY_SQUARES, dayState, formatLeft } from './dayClock';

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
