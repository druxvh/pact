/**
 * The geometry of the Dot Matrix style's wall clock — plain maths, no React, so it can be tested and drawn by anything.
 *
 * Everything sits on one lattice measured in "pitches" (one unit = the gap between two neighbouring dots; (0,0) is the middle, +x to the
 * right, +y downwards, angles in degrees clockwise from 12 o'clock):
 *   - the FIELD is the dial's screen: every integer cell within 12.5 pitches of the middle — 489 dots, a round matrix like the one on the
 *     back of a phone. A hand is not a line over the dots but *dots turned on*: each dot a hand passes near lights up in proportion to how
 *     near, so it reads as an anti-aliased line at any angle and slides smoothly from one position to the next;
 *   - the RING is the minute track round the field: 60 dots, a bigger one at every hour and the four quarters biggest of all. Seconds are a
 *     red dot ticking along it with a short trail behind.
 * Drawing (colours, sizes in pixels, transitions) is DotWallClock's job; this file only decides *what is lit*.
 */

/** Every integer cell at most this far from the middle is a dot of the field. */
export const FIELD_REACH = 12.5;
/** The minute track, in pitches from the middle. The field's farthest dot is 12 out, so there is a clear band between the two. */
export const RING_RADIUS = 14.1;
/** The dial's flat face, a little beyond the ring. */
export const FACE_RADIUS = 15.7;
/** Half the side of the SVG's viewBox: the face plus a hair for its outline. */
export const VIEW_HALF = 16;

/** One dot per second (and per minute) round the minute track. */
export const RING_COUNT = 60;
/** Dots behind the red head that still glow (the head itself is the first). */
export const COMET_LENGTH = 4;

/**
 * Radii in pitches. Field: an unlit dot, the brightest dot of each hand (the hour hand's are the heavier), the hub. Ring: a minute dot, an
 * hour dot, a quarter dot, the 12 o'clock one. `head` is the red seconds dot, a hair bigger than the biggest ring dot so it covers one.
 */
export const DOT_RADIUS = {
  quiet: 0.2,
  minuteHand: 0.44,
  hourHand: 0.54,
  hub: 0.58,
  ring: 0.18,
  hour: 0.4,
  quarter: 0.5,
  twelve: 0.58,
  head: 0.62,
} as const;

/** How strong an unlit dot is, as a fraction of full ink (the lit ones climb to 1). */
export const QUIET_INK = 0.22;

export type FieldDot = { id: string; col: number; row: number };
export type RingDot = { i: number; x: number; y: number; hour: boolean; quarter: boolean };

/** A hand: how far it reaches, a short `tail` behind the hub, and how fast the glow falls off beside it (full within `core` pitches of the line, gone `feather` beyond that). */
export type Hand = { length: number; tail: number; core: number; feather: number };

/** The hour hand is short, with bigger dots and a softer edge (two to three dots wide); the minute hand long and fine (one dot, a little more on a slant). */
export const HOUR_HAND: Hand = { length: 6.5, tail: 1.3, core: 0.5, feather: 0.7 };
export const MINUTE_HAND: Hand = { length: 10.6, tail: 1.3, core: 0.25, feather: 0.5 };

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));
/** Positive modulo (JS keeps the sign of the dividend). */
const mod = (n: number, m: number) => ((n % m) + m) % m;
/** Four decimals is far below a pixel; the `+ 0` turns -0 into 0 so cardinal positions compare exactly. */
const tidy = (n: number) => Math.round(n * 1e4) / 1e4 + 0;
const rad = (deg: number) => (deg * Math.PI) / 180;

/** Row-major (top to bottom, left to right), the middle dot included. */
export const FIELD: readonly FieldDot[] = (() => {
  const reach = Math.floor(FIELD_REACH);
  const dots: FieldDot[] = [];
  for (let row = -reach; row <= reach; row++) {
    for (let col = -reach; col <= reach; col++) {
      if (col * col + row * row <= FIELD_REACH * FIELD_REACH) dots.push({ id: `${col},${row}`, col, row });
    }
  }
  return dots;
})();

/** Clockwise from 12: dot 0 is at the top, 15 at 3 o'clock, 30 at 6, 45 at 9. */
export const RING: readonly RingDot[] = Array.from({ length: RING_COUNT }, (_, i) => {
  const a = rad((360 / RING_COUNT) * i);
  return { i, x: tidy(RING_RADIUS * Math.sin(a)), y: tidy(-RING_RADIUS * Math.cos(a)), hour: i % 5 === 0, quarter: i % 15 === 0 };
});

export type Angles = { hour: number; minute: number; second: number };

/**
 * Where the hands point (degrees clockwise from 12). `precise` lets the hands creep with the seconds (and milliseconds); without it they
 * sit on the whole minute, which is what a dial that does not show seconds should do (its clock only ticks once a minute, so a stray
 * "37 seconds" from a tab restored mid-minute must not leave the minute hand between two marks). A 12-hour dial: 15:00 looks like 03:00.
 */
export function dialAngles(date: Date, precise: boolean): Angles {
  const seconds = precise ? date.getSeconds() + date.getMilliseconds() / 1000 : 0;
  const minutes = date.getMinutes() + seconds / 60;
  return { hour: ((date.getHours() % 12) + minutes / 60) * 30, minute: minutes * 6, second: seconds * 6 };
}

/** How far a field dot at (col,row) is from the nearest point of a hand pointing at `angle` — the hand is a segment from just behind the hub to its tip. */
function distanceToHand(col: number, row: number, angle: number, hand: Hand): number {
  const ux = Math.sin(rad(angle));
  const uy = -Math.cos(rad(angle));
  const along = clamp(col * ux + row * uy, -hand.tail, hand.length);
  return Math.hypot(col - ux * along, row - uy * along);
}

/** 0 (dark) … 1 (fully lit): how strongly a hand at `angle` lights the dot at (col,row). */
export function handLevel(col: number, row: number, angle: number, hand: Hand): number {
  return clamp(1 - (distanceToHand(col, row, angle, hand) - hand.core) / hand.feather, 0, 1);
}

/** What each hand does to one field dot. */
export type FieldLevel = { hour: number; minute: number };

/** Glow comes in steps of 5 %: far finer than the eye can tell on a dot, but a hand creeping with the seconds then changes a handful of dots a second, not every dot beside it. */
const STEPS = 20;
const snap = (level: number) => Math.round(level * STEPS) / STEPS;

/** The glow of every field dot (aligned with `FIELD`) for hands at `angles`. */
export function fieldLevels(angles: Angles): FieldLevel[] {
  return FIELD.map((d) => ({
    hour: snap(handLevel(d.col, d.row, angles.hour, HOUR_HAND)),
    minute: snap(handLevel(d.col, d.row, angles.minute, MINUTE_HAND)),
  }));
}

/** How a field dot is drawn: `scale` of its unlit size (1 = unlit) and `ink` strength (QUIET_INK … 1). Each hand grows the dots it lights towards its own size; the bigger wins. */
export function fieldLook(level: FieldLevel): { scale: number; ink: number } {
  const hour = 1 + (DOT_RADIUS.hourHand / DOT_RADIUS.quiet - 1) * level.hour;
  const minute = 1 + (DOT_RADIUS.minuteHand / DOT_RADIUS.quiet - 1) * level.minute;
  return { scale: Math.max(hour, minute), ink: QUIET_INK + (1 - QUIET_INK) * Math.max(level.hour, level.minute) };
}

/**
 * The red seconds head and its trail, per ring dot, for the second of the minute it is (0–59; the head sits on dot `second`): 1 on the head,
 * falling in even steps to 0 `COMET_LENGTH` dots behind it, and 0 ahead of it. The trail is what shows which way it is going — and makes it a
 * little comet rather than a blink.
 */
export function cometLevel(second: number, i: number): number {
  const passed = mod(second - i, RING_COUNT);
  return passed < COMET_LENGTH ? 1 - passed / COMET_LENGTH : 0;
}

export const cometLevels = (second: number): number[] => RING.map((d) => cometLevel(second, d.i));

/** How a comet dot is drawn: the head is full size and strength, the trail shrinks and fades with it, a dot with no glow is not there at all (scale 0). */
export function cometLook(level: number): { scale: number; ink: number } {
  return level > 0 ? { scale: 0.45 + 0.55 * level, ink: 0.3 + 0.7 * level } : { scale: 0, ink: 0 };
}

/**
 * How much room Home leaves the dial: `roomy` when nothing but the clock (and at most one widget) is on the page — the Zen look, where the
 * dial is the thing to look at — `tight` when widgets share the page with search or shortcuts (Dashboard: everything should fit at a glance),
 * `normal` otherwise. It picks the dial's size range; it never changes what is drawn.
 */
export type ClockRoom = 'roomy' | 'normal' | 'tight';

export function clockRoom(page: { widgets: number; search: boolean; shortcuts: boolean }): ClockRoom {
  if (!page.search && !page.shortcuts && page.widgets <= 1) return 'roomy';
  return page.widgets > 0 && (page.search || page.shortcuts) ? 'tight' : 'normal';
}

export type Readout = { hours: string; minutes: string; seconds: string; period: 'AM' | 'PM' | null };

const two = (n: number) => String(n).padStart(2, '0');

/**
 * The digits under the dial: always two of each (so the line keeps its width from 09:59 to 10:00), Latin numerals whatever the locale (the
 * dot-matrix face has no others). 12-hour: 12 AM … 11 PM with the period; 24-hour: 00 … 23 with none.
 */
export function readoutFor(date: Date, hour12: boolean): Readout {
  const h = date.getHours();
  return {
    hours: two(hour12 ? h % 12 || 12 : h),
    minutes: two(date.getMinutes()),
    seconds: two(date.getSeconds()),
    period: hour12 ? (h < 12 ? 'AM' : 'PM') : null,
  };
}
