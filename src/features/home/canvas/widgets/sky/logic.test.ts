import { describe, expect, it } from 'vitest';
import { gained, litPath, litShare, moonAngle, nextPhase, nextSun, phaseName, southern, sunDay, sunHeight } from './logic';
import { skyPlan } from './plan';

const HOUR = 3_600_000;
const at = (s: string) => Date.parse(s);
const near = (t: number | null, s: string, minutes: number) => {
  expect(t).not.toBeNull();
  expect(Math.abs((t as number) - at(s)) / 60_000, `${new Date(t as number).toISOString()} vs ${s}`).toBeLessThanOrEqual(minutes);
};

describe('the moon against published phases', () => {
  // USNO / almanac times, UTC
  it.each([
    ['2024-01-01T00:00:00Z', 0, '2024-01-11T11:57:00Z'],
    ['2024-01-01T00:00:00Z', 180, '2024-01-25T17:54:00Z'],
    ['2024-04-01T00:00:00Z', 0, '2024-04-08T18:21:00Z'],
    ['2000-01-01T00:00:00Z', 0, '2000-01-06T18:14:00Z'],
    ['2025-03-01T00:00:00Z', 180, '2025-03-14T06:55:00Z'],
    ['2024-02-28T00:00:00Z', 270, '2024-03-03T15:23:00Z'],
  ])('after %s, angle %i is at %s', (from, angle, when) => near(nextPhase(at(from), angle), when, 60));

  it('the next phase is always ahead, and less than a month away', () => {
    for (let i = 0; i < 400; i++) {
      const t = at('2026-01-01T00:00:00Z') + i * 7.3 * HOUR;
      for (const angle of [0, 180]) {
        const n = nextPhase(t, angle);
        expect(n).toBeGreaterThan(t);
        expect(n - t).toBeLessThan(30 * 24 * HOUR);
      }
    }
  });
  it('names the phases', () => {
    expect([0, 355, 45, 88, 130, 180, 175, 230, 270, 320].map(phaseName)).toEqual([
      'New moon',
      'New moon',
      'Waxing crescent',
      'First quarter',
      'Waxing gibbous',
      'Full moon',
      'Full moon',
      'Waning gibbous',
      'Last quarter',
      'Waning crescent',
    ]);
    expect(phaseName(359.9)).toBe('New moon');
    expect(phaseName(moonAngle(at('2024-01-25T17:54:00Z')))).toBe('Full moon');
  });
  it('the lit part is the share of the disc it says it is, on the right side', () => {
    // area of the path: half a disc, plus or minus half an ellipse
    for (const angle of [10, 60, 90, 120, 170, 190, 240, 300, 350]) {
      const m = /^M0 -40A40 40 0 0 ([01]) 0 40A([\d.]+) 40 0 0 ([01]) 0 -40Z$/.exec(litPath(angle, 40));
      expect(m, litPath(angle, 40)).not.toBeNull();
      const [, outer, rx, inner] = m as RegExpExecArray;
      expect(outer).toBe(angle < 180 ? '1' : '0');
      // going back round the same way adds the ellipse, the other way cuts it out
      const share = 0.5 + ((outer === inner ? 1 : -1) * Number(rx)) / 80;
      expect(share).toBeCloseTo(litShare(angle), 2);
    }
  });
  it('knows which way up the moon is', () => {
    expect(southern({ lat: -33.9 }, 'Europe/Paris')).toBe(true);
    expect(southern({ lat: 51 }, 'Australia/Sydney')).toBe(false);
    expect(southern(null, 'Australia/Sydney')).toBe(true);
    expect(southern(null, 'America/Argentina/Ushuaia')).toBe(true);
    expect(southern(null, 'Europe/Lisbon')).toBe(false);
  });
});

describe('the sun', () => {
  const place = (lat: number, lon: number, tz: string) => ({ lat, lon, tz });
  it('sunrise and sunset agree with published times', () => {
    const london = sunDay(at('2024-06-20T12:00:00Z'), place(51.5074, -0.1278, 'Europe/London'));
    near(london.rise, '2024-06-20T03:43:00Z', 2);
    near(london.set, '2024-06-20T20:21:00Z', 2);
    expect(london.light / HOUR).toBeCloseTo(16.64, 1);
    const york = sunDay(at('2024-12-21T17:00:00Z'), place(40.7128, -74.006, 'America/New_York'));
    near(york.rise, '2024-12-21T12:17:00Z', 2);
    near(york.set, '2024-12-21T21:32:00Z', 2);
    const sydney = sunDay(at('2024-12-21T01:00:00Z'), place(-33.8688, 151.2093, 'Australia/Sydney'));
    near(sydney.rise, '2024-12-20T18:41:00Z', 2);
    near(sydney.set, '2024-12-21T09:05:00Z', 2);
  });
  it('is overhead on the equator at the equinox and highest at solar noon', () => {
    expect(sunHeight(at('2024-03-20T12:07:30Z'), 0, 0)).toBeGreaterThan(89);
    const d = sunDay(at('2024-06-20T12:00:00Z'), place(51.5, 0, 'Europe/London'));
    near(d.noon, '2024-06-20T12:01:40Z', 2);
  });
  it('polar day, polar night, and the days the sun comes back', () => {
    const tromso = place(69.65, 18.96, 'Europe/Oslo');
    const june = sunDay(at('2024-06-21T10:00:00Z'), tromso);
    expect(june.kind).toBe('polar day');
    expect([june.rise, june.set]).toEqual([null, null]);
    expect(june.light).toBe(24 * HOUR);
    expect(nextSun(at('2024-06-21T10:00:00Z'), tromso)).toBeNull();
    const december = sunDay(at('2024-12-21T10:00:00Z'), tromso);
    expect(december.kind).toBe('polar night');
    expect(december.light).toBe(0);
    for (const lat of [90, -90]) expect(sunDay(at('2024-06-21T10:00:00Z'), place(lat, 0, 'UTC')).kind).toBe(lat > 0 ? 'polar day' : 'polar night');
  });
  it('days of 23 and 25 hours, and a leap day', () => {
    const berlin = place(52.52, 13.4, 'Europe/Berlin');
    const spring = sunDay(at('2024-03-31T10:00:00Z'), berlin);
    expect(spring.end - spring.start).toBe(23 * HOUR);
    const autumn = sunDay(at('2024-10-27T10:00:00Z'), berlin);
    expect(autumn.end - autumn.start).toBe(25 * HOUR);
    // days get longer in spring and shorter in autumn, whatever the clocks do
    expect(gained(spring, berlin) / 60_000).toBeGreaterThan(3);
    expect(gained(spring, berlin) / 60_000).toBeLessThan(5);
    expect(gained(autumn, berlin)).toBeLessThan(0);
    const leap = sunDay(at('2024-02-29T10:00:00Z'), berlin);
    expect(new Date(leap.start).toISOString()).toBe('2024-02-28T23:00:00.000Z');
  });
  it('the next event is tomorrow’s sunrise after sunset', () => {
    const next = nextSun(at('2024-06-20T22:00:00Z'), place(51.5074, -0.1278, 'Europe/London'));
    expect(next?.up).toBe(true);
    near(next?.t ?? null, '2024-06-21T03:43:00Z', 2);
  });
});

it('the plan never hands out more than the box', () => {
  for (let w = 126; w < 1400; w += 23)
    for (let h = 64; h < 800; h += 17)
      for (const place of [true, false]) {
        const p = skyPlan(w, h, place);
        const name = `${w}×${h} ${place} ${JSON.stringify(p)}`;
        const own = (p.tall ? p.moon + 12 + 72 : p.moon) + (p.nights && !p.beside ? 38 : 0) + (p.invite ? 36 : 0);
        expect(own + (p.shape === 'stack' ? 42 + 12 + p.arcH + (p.moon ? 12 : 0) : 0), name).toBeLessThanOrEqual(h);
        expect(p.moon, name).toBeGreaterThanOrEqual(p.shape === 'stack' ? 0 : 40);
        if (p.arcW) expect(p.arcH, name).toBeGreaterThanOrEqual(55);
      }
});
