import { describe, expect, it } from 'vitest';
import {
  COMET_LENGTH,
  clockRoom,
  cometLevel,
  cometLevels,
  cometLook,
  DOT_RADIUS,
  dialAngles,
  FACE_RADIUS,
  FIELD,
  FIELD_REACH,
  fieldLevels,
  fieldLook,
  HOUR_HAND,
  handLevel,
  MINUTE_HAND,
  QUIET_INK,
  RING,
  RING_COUNT,
  RING_RADIUS,
  readoutFor,
  VIEW_HALF,
} from './dotClock';

const must = <T>(v: T | undefined): T => {
  if (v === undefined) throw new Error('expected a value');
  return v;
};
const at = (h: number, m = 0, s = 0, ms = 0) => new Date(2026, 10, 19, h, m, s, ms);
const near = (a: number, b: number, eps = 1e-9) => Math.abs(a - b) <= eps;

/** The cells of the field that a hand lights to at least `min`, as "col,row" strings. */
const lit = (angle: number, hand: typeof MINUTE_HAND, min = 0.5) =>
  FIELD.filter((d) => handLevel(d.col, d.row, angle, hand) >= min)
    .map((d) => d.id)
    .sort();

describe('the field', () => {
  it('is a round matrix of 489 dots (25 across), the middle one included', () => {
    expect(FIELD).toHaveLength(489);
    expect(FIELD.some((d) => d.col === 0 && d.row === 0)).toBe(true);
    expect(Math.max(...FIELD.map((d) => d.col))).toBe(12);
    expect(Math.min(...FIELD.map((d) => d.row))).toBe(-12);
  });

  it('has no dot outside its reach, and every cell inside it', () => {
    for (const d of FIELD) expect(Math.hypot(d.col, d.row)).toBeLessThanOrEqual(FIELD_REACH);
    const ids = new Set(FIELD.map((d) => d.id));
    expect(ids.size).toBe(FIELD.length);
    for (let row = -13; row <= 13; row++) {
      for (let col = -13; col <= 13; col++) expect(ids.has(`${col},${row}`), `${col},${row}`).toBe(Math.hypot(col, row) <= FIELD_REACH);
    }
  });

  it('is symmetric: mirrored, flipped and turned a quarter it is the same set of dots', () => {
    const ids = new Set(FIELD.map((d) => d.id));
    for (const d of FIELD) {
      expect(ids.has(`${-d.col},${d.row}`)).toBe(true);
      expect(ids.has(`${d.col},${-d.row}`)).toBe(true);
      expect(ids.has(`${-d.row},${d.col}`)).toBe(true);
    }
  });

  it('is listed row by row, top to bottom and left to right', () => {
    const keys = FIELD.map((d) => d.row * 100 + d.col);
    expect(keys).toEqual([...keys].sort((a, b) => a - b));
  });

  it('sits well inside the ring, which sits inside the face, which fits the view', () => {
    const farthest = Math.max(...FIELD.map((d) => Math.hypot(d.col, d.row)));
    expect(RING_RADIUS - farthest).toBeGreaterThan(1.5); // a clear band between screen and minute track
    expect(RING_RADIUS + DOT_RADIUS.twelve).toBeLessThan(FACE_RADIUS);
    expect(FACE_RADIUS).toBeLessThan(VIEW_HALF);
    // the hands never reach past the field
    expect(MINUTE_HAND.length + MINUTE_HAND.feather).toBeLessThan(FIELD_REACH);
  });
});

describe('the ring', () => {
  it('has 60 dots on one circle, clockwise from the top', () => {
    expect(RING).toHaveLength(RING_COUNT);
    RING.forEach((d, i) => {
      expect(d.i).toBe(i);
      expect(Math.hypot(d.x, d.y)).toBeCloseTo(RING_RADIUS, 3);
      // the angle of dot i clockwise from 12 is i × 6°
      const deg = ((Math.atan2(d.x, -d.y) * 180) / Math.PI + 360) % 360;
      expect(deg).toBeCloseTo(i * 6, 2);
    });
  });

  it('puts 12, 3, 6 and 9 exactly on the axes (no -0, no rounding drift)', () => {
    expect([RING[0], RING[15], RING[30], RING[45]].map((d) => [d?.x, d?.y])).toEqual([
      [0, -RING_RADIUS],
      [RING_RADIUS, 0],
      [0, RING_RADIUS],
      [-RING_RADIUS, 0],
    ]);
    for (const d of RING) {
      expect(Object.is(d.x, -0)).toBe(false);
      expect(Object.is(d.y, -0)).toBe(false);
    }
  });

  it('marks the twelve hours, four of them quarters', () => {
    expect(RING.filter((d) => d.hour).map((d) => d.i)).toEqual([0, 5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 55]);
    expect(RING.filter((d) => d.quarter).map((d) => d.i)).toEqual([0, 15, 30, 45]);
  });

  it('keeps its dots evenly spaced', () => {
    const gaps = RING.map((d, i) => Math.hypot(d.x - must(RING[(i + 1) % RING_COUNT]).x, d.y - must(RING[(i + 1) % RING_COUNT]).y));
    for (const g of gaps) expect(g).toBeCloseTo(must(gaps[0]), 3);
  });

  it('draws the bigger dots for the more important marks', () => {
    expect(DOT_RADIUS.ring).toBeLessThan(DOT_RADIUS.hour);
    expect(DOT_RADIUS.hour).toBeLessThan(DOT_RADIUS.quarter);
    expect(DOT_RADIUS.quarter).toBeLessThan(DOT_RADIUS.twelve);
    // the red seconds dot is big enough to cover any marker it lands on
    expect(DOT_RADIUS.head).toBeGreaterThanOrEqual(DOT_RADIUS.twelve);
  });
});

describe('dialAngles', () => {
  it('points the hands for round times', () => {
    expect(dialAngles(at(12, 0), true)).toEqual({ hour: 0, minute: 0, second: 0 });
    expect(dialAngles(at(3, 0), true)).toEqual({ hour: 90, minute: 0, second: 0 });
    expect(dialAngles(at(6, 30), true)).toEqual({ hour: 195, minute: 180, second: 0 });
    expect(dialAngles(at(9, 15), true)).toEqual({ hour: 277.5, minute: 90, second: 0 });
  });

  it('is a 12-hour dial: 15:00 looks like 03:00, midnight like noon', () => {
    for (let h = 0; h < 12; h++) expect(dialAngles(at(h + 12, 25, 10), true)).toEqual(dialAngles(at(h, 25, 10), true));
    expect(dialAngles(at(0, 0), true)).toEqual(dialAngles(at(12, 0), true));
  });

  it('creeps with the seconds and milliseconds when they are shown', () => {
    const a = dialAngles(at(10, 10, 30), true);
    expect(a.second).toBe(180);
    expect(a.minute).toBeCloseTo(63, 9); // 10.5 min × 6°
    expect(a.hour).toBeCloseTo(305.25, 9); // 10 h 10.5 min
    // a tenth of a degree a second for the minute hand, a 120th for the hour hand
    expect(dialAngles(at(10, 10, 31), true).minute - dialAngles(at(10, 10, 30), true).minute).toBeCloseTo(0.1, 9);
    expect(dialAngles(at(10, 10, 30, 500), true).second).toBeCloseTo(183, 9);
  });

  it('sits on the whole minute when seconds are not shown, however stale the clock is', () => {
    const quiet = dialAngles(at(10, 10, 45, 500), false);
    expect(quiet).toEqual({ hour: 305, minute: 60, second: 0 });
    expect(quiet).toEqual(dialAngles(at(10, 10, 0), false));
  });

  it('moves the hour hand half a degree a minute and the minute hand six', () => {
    expect(dialAngles(at(10, 1), false).hour - dialAngles(at(10, 0), false).hour).toBeCloseTo(0.5, 9);
    expect(dialAngles(at(10, 1), false).minute - dialAngles(at(10, 0), false).minute).toBeCloseTo(6, 9);
  });

  it('stays within [0, 360) for every minute of the day, and never jumps backwards within an hour', () => {
    let prevHour = -1;
    for (let m = 0; m < 24 * 60; m++) {
      const a = dialAngles(at(Math.floor(m / 60), m % 60, 59, 999), true);
      for (const v of [a.hour, a.minute, a.second]) {
        expect(v).toBeGreaterThanOrEqual(0);
        expect(v).toBeLessThan(360);
      }
      if (m % 720 !== 0) expect(a.hour).toBeGreaterThan(prevHour);
      prevHour = a.hour;
    }
  });
});

describe('what a hand lights', () => {
  it('lights a straight line of dots up from the middle for a hand at 12 (and nothing beside it)', () => {
    const cells = lit(0, MINUTE_HAND, 0.99);
    // rows -10 … 1 down the middle column: the hand, and its short tail behind the hub
    expect(cells).toEqual(Array.from({ length: 12 }, (_, i) => `0,${i - 10}`).sort());
    for (const row of [-9, -5, -2, 0]) {
      expect(handLevel(1, row, 0, MINUTE_HAND)).toBe(0);
      expect(handLevel(-1, row, 0, MINUTE_HAND)).toBe(0);
    }
  });

  it('points to 3, 6 and 9 the same way', () => {
    expect(lit(90, MINUTE_HAND, 0.99)).toEqual(Array.from({ length: 12 }, (_, i) => `${i - 1},0`).sort());
    expect(lit(180, MINUTE_HAND, 0.99)).toEqual(Array.from({ length: 12 }, (_, i) => `0,${i - 1}`).sort());
    expect(lit(270, MINUTE_HAND, 0.99)).toEqual(Array.from({ length: 12 }, (_, i) => `${i - 10},0`).sort());
  });

  it('runs a diagonal for a hand at 45°', () => {
    const cells = lit(45, MINUTE_HAND, 0.99);
    for (let k = 1; k <= 7; k++) expect(cells).toContain(`${k},${-k}`);
    expect(cells).not.toContain('8,-8'); // beyond the tip (10.6 pitches = 7.5 along each axis, dots fade from there)
    expect(cells).not.toContain('-3,3'); // the tail is only 1.3 long
  });

  it('is turned by the same angle the hand is: a quarter turn of the hand turns the lit dots a quarter', () => {
    for (const hand of [HOUR_HAND, MINUTE_HAND]) {
      for (const angle of [0, 7, 31.5, 60, 100, 137]) {
        for (const d of FIELD) {
          // clockwise a quarter on a y-down grid: (col,row) → (-row,col)
          expect(handLevel(-d.row, d.col, angle + 90, hand)).toBeCloseTo(handLevel(d.col, d.row, angle, hand), 9);
        }
      }
    }
  });

  it('is mirrored by the mirrored angle', () => {
    for (const angle of [10, 33, 90, 120, 200]) {
      for (const d of FIELD) expect(handLevel(-d.col, d.row, -angle, MINUTE_HAND)).toBeCloseTo(handLevel(d.col, d.row, angle, MINUTE_HAND), 9);
    }
  });

  it('makes the hour hand short and soft and the minute hand long and fine', () => {
    expect(HOUR_HAND.length).toBeLessThan(MINUTE_HAND.length);
    // at 12 the minute hand reaches rows -10 and beyond, the hour hand stops near -6
    expect(handLevel(0, -9, 0, MINUTE_HAND)).toBe(1);
    expect(handLevel(0, -9, 0, HOUR_HAND)).toBe(0);
    expect(handLevel(0, -6, 0, HOUR_HAND)).toBe(1);
    // the hour hand glows into the dots beside it, the minute hand does not
    expect(handLevel(1, -3, 0, HOUR_HAND)).toBeGreaterThan(0.2);
    expect(handLevel(1, -3, 0, MINUTE_HAND)).toBe(0);
    // and it is drawn with bigger dots
    expect(DOT_RADIUS.hourHand).toBeGreaterThan(DOT_RADIUS.minuteHand);
  });

  it('always lights the hub, whatever the time', () => {
    for (let m = 0; m < 720; m += 7) {
      const [hub] = fieldLevels(dialAngles(at(Math.floor(m / 60), m % 60), false)).filter((_, n) => must(FIELD[n]).id === '0,0');
      expect(hub).toEqual({ hour: 1, minute: 1 });
    }
  });

  it('keeps every glow between 0 and 1, in steps of 5 %', () => {
    for (const [h, m, s] of [
      [10, 10, 25],
      [3, 0, 0],
      [7, 42, 59],
      [12, 0, 0],
    ] as const) {
      for (const level of fieldLevels(dialAngles(at(h, m, s), true))) {
        for (const v of [level.hour, level.minute]) {
          expect(v).toBeGreaterThanOrEqual(0);
          expect(v).toBeLessThanOrEqual(1);
          expect(near(v * 20, Math.round(v * 20))).toBe(true);
        }
      }
    }
  });

  it('draws a continuous line: every dot a minute hand lights fully sits within a hair of the line, and every dot on the line is lit', () => {
    const wrong: string[] = [];
    for (let minute = 0; minute < 60; minute++) {
      const angle = minute * 6;
      const ux = Math.sin((angle * Math.PI) / 180);
      const uy = -Math.cos((angle * Math.PI) / 180);
      for (const d of FIELD) {
        const along = Math.min(Math.max(d.col * ux + d.row * uy, -MINUTE_HAND.tail), MINUTE_HAND.length);
        const dist = Math.hypot(d.col - ux * along, d.row - uy * along);
        const level = handLevel(d.col, d.row, angle, MINUTE_HAND);
        if (level === 1 && dist > MINUTE_HAND.core + 1e-9) wrong.push(`${minute}: ${d.id} lit but ${dist.toFixed(2)} away`);
        if (dist <= MINUTE_HAND.core && level !== 1) wrong.push(`${minute}: ${d.id} on the line but ${level}`);
        if (dist >= MINUTE_HAND.core + MINUTE_HAND.feather && level !== 0) wrong.push(`${minute}: ${d.id} far away but ${level}`);
      }
    }
    expect(wrong).toEqual([]);
  });

  it('keeps the minute hand drawn the same length all round (its tip is the farthest dot it lights at least half)', () => {
    for (let minute = 0; minute < 60; minute++) {
      const tip = Math.max(...FIELD.filter((d) => handLevel(d.col, d.row, minute * 6, MINUTE_HAND) >= 0.5).map((d) => Math.hypot(d.col, d.row)));
      expect(tip).toBeGreaterThan(MINUTE_HAND.length - 1);
      expect(tip).toBeLessThan(MINUTE_HAND.length + 1);
    }
  });

  it('lights the dots for 3:00 as an L: the hour hand to the right, the minute hand up', () => {
    const levels = fieldLevels(dialAngles(at(3, 0), false));
    const cell = (col: number, row: number) => must(levels[FIELD.findIndex((d) => d.col === col && d.row === row)]);
    for (let k = 1; k <= 6; k++) expect(cell(k, 0).hour).toBe(1);
    for (let k = 1; k <= 10; k++) expect(cell(0, -k).minute).toBe(1);
    // nothing on the left or the bottom half beyond the tails
    expect(cell(-6, 0)).toEqual({ hour: 0, minute: 0 });
    expect(cell(0, 8)).toEqual({ hour: 0, minute: 0 });
    expect(cell(8, 8)).toEqual({ hour: 0, minute: 0 });
  });

  it('describes how a dot looks: unlit is small and faint, each hand grows its dots to its own size', () => {
    expect(fieldLook({ hour: 0, minute: 0 })).toEqual({ scale: 1, ink: QUIET_INK });
    expect(fieldLook({ hour: 0, minute: 1 })).toEqual({ scale: DOT_RADIUS.minuteHand / DOT_RADIUS.quiet, ink: 1 });
    expect(fieldLook({ hour: 1, minute: 0 })).toEqual({ scale: DOT_RADIUS.hourHand / DOT_RADIUS.quiet, ink: 1 });
    // where hands cross the bigger wins; it is never doubled
    expect(fieldLook({ hour: 1, minute: 1 })).toEqual({ scale: DOT_RADIUS.hourHand / DOT_RADIUS.quiet, ink: 1 });
    // more glow is never smaller or fainter
    let prev = fieldLook({ hour: 0, minute: 0 });
    for (let i = 1; i <= 20; i++) {
      const next = fieldLook({ hour: i / 20, minute: i / 20 });
      expect(next.scale).toBeGreaterThanOrEqual(prev.scale);
      expect(next.ink).toBeGreaterThanOrEqual(prev.ink);
      prev = next;
    }
  });
});

describe('the seconds comet', () => {
  const glowing = (position: number) =>
    cometLevels(position)
      .map((level, i) => [i, level] as const)
      .filter(([, level]) => level > 0);

  it('at a whole second is one dot at full strength and a short fading trail behind it', () => {
    expect(glowing(17)).toEqual([
      [14, 0.25],
      [15, 0.5],
      [16, 0.75],
      [17, 1],
    ]);
    expect(COMET_LENGTH).toBe(4);
  });

  it('starts at the top: second 0 is the 12 dot, with its trail running back past 59', () => {
    expect(glowing(0)).toEqual([
      [0, 1],
      [57, 0.25],
      [58, 0.5],
      [59, 0.75],
    ]);
    expect(glowing(59).at(-1)).toEqual([59, 1]);
  });

  it('has the head on the dot for every second of the minute', () => {
    for (let s = 0; s < 60; s++) {
      const levels = cometLevels(s);
      expect(levels[s]).toBe(1);
      expect(levels.filter((v) => v === 1)).toHaveLength(1);
      expect(levels.filter((v) => v > 0)).toHaveLength(COMET_LENGTH);
    }
  });

  it('has nothing ahead of the head and nothing but the trail behind it', () => {
    expect(cometLevel(17, 18)).toBe(0);
    expect(cometLevel(17, 30)).toBe(0);
    expect(cometLevel(17, 13)).toBe(0); // one past the end of the trail
    expect(cometLevel(0, 56)).toBe(0); // the same, across the top
  });

  it('draws the head full size and strength, the trail smaller and fainter, and a dark dot not at all', () => {
    expect(cometLook(1)).toEqual({ scale: 1, ink: 1 });
    expect(cometLook(0)).toEqual({ scale: 0, ink: 0 });
    let prev = cometLook(0.25);
    for (const level of [0.5, 0.75, 1]) {
      const next = cometLook(level);
      expect(next.scale).toBeGreaterThan(prev.scale);
      expect(next.ink).toBeGreaterThan(prev.ink);
      prev = next;
    }
    expect(cometLook(0.25).scale).toBeGreaterThan(0.4); // the end of the trail is still a dot you can see
    expect(cometLook(0.25).ink).toBeGreaterThan(0.4);
  });

  it('only ever shows whole steps: off, or one of the four brightnesses', () => {
    const seen = new Set<number>();
    for (let s = 0; s < 60; s++) for (const v of cometLevels(s)) seen.add(v);
    expect([...seen].sort()).toEqual([0, 0.25, 0.5, 0.75, 1]);
  });
});

describe('readoutFor', () => {
  it('shows 24-hour digits, two of each', () => {
    expect(readoutFor(at(0, 5, 9), false)).toEqual({ hours: '00', minutes: '05', seconds: '09', period: null });
    expect(readoutFor(at(13, 7, 9), false)).toEqual({ hours: '13', minutes: '07', seconds: '09', period: null });
    expect(readoutFor(at(23, 59, 59), false)).toEqual({ hours: '23', minutes: '59', seconds: '59', period: null });
  });

  it('shows 12-hour digits with the period: 12 AM … 11 PM', () => {
    expect(readoutFor(at(0, 5), true)).toMatchObject({ hours: '12', minutes: '05', period: 'AM' });
    expect(readoutFor(at(9, 59), true)).toMatchObject({ hours: '09', period: 'AM' });
    expect(readoutFor(at(11, 59), true)).toMatchObject({ hours: '11', period: 'AM' });
    expect(readoutFor(at(12, 0), true)).toMatchObject({ hours: '12', period: 'PM' });
    expect(readoutFor(at(13, 7, 9), true)).toEqual({ hours: '01', minutes: '07', seconds: '09', period: 'PM' });
    expect(readoutFor(at(23, 0), true)).toMatchObject({ hours: '11', period: 'PM' });
  });

  it('keeps the same width all day: every field is exactly two Latin digits', () => {
    for (const h12 of [false, true]) {
      for (let m = 0; m < 24 * 60; m += 13) {
        const r = readoutFor(at(Math.floor(m / 60), m % 60, m % 60), h12);
        for (const part of [r.hours, r.minutes, r.seconds]) expect(part).toMatch(/^[0-9]{2}$/);
      }
    }
  });
});

describe('clockRoom', () => {
  it('gives the clock the most room when it is nearly all there is (Zen), the least when widgets share the page (Dashboard)', () => {
    expect(clockRoom({ widgets: 1, search: false, shortcuts: false })).toBe('roomy'); // Zen
    expect(clockRoom({ widgets: 0, search: false, shortcuts: false })).toBe('roomy');
    expect(clockRoom({ widgets: 5, search: true, shortcuts: true })).toBe('tight'); // Dashboard
    expect(clockRoom({ widgets: 1, search: true, shortcuts: false })).toBe('tight');
    expect(clockRoom({ widgets: 0, search: true, shortcuts: true })).toBe('normal'); // Classic
    expect(clockRoom({ widgets: 0, search: true, shortcuts: false })).toBe('normal');
    expect(clockRoom({ widgets: 4, search: false, shortcuts: false })).toBe('normal');
  });
});
