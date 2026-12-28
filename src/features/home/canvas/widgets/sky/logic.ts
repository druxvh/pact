/**
 * Sun and moon, worked out on the device. Moon: the main terms of Meeus' "Astronomical Algorithms" (ch. 47), good to a small fraction of a degree, so phases
 * fall within the hour. Sun: the equations of NOAA's solar calculator, within a minute or so outside the polar circles.
 */
import { zonedDay } from '../weather/zone';

const DAY = 86_400_000;
const RAD = Math.PI / 180;
const sin = (d: number) => Math.sin(d * RAD);
const cos = (d: number) => Math.cos(d * RAD);
const turn = (d: number) => ((d % 360) + 360) % 360;
/** −180 … 180 */
const half = (d: number) => turn(d + 180) - 180;
/** Julian centuries since 2000. */
const century = (t: number) => (t / DAY + 2440587.5 - 2451545) / 36525;

function sunLongitude(T: number): number {
  const M = 357.52911 + 35999.05029 * T;
  return 280.46646 + 36000.76983 * T + (1.914602 - 0.004817 * T) * sin(M) + 0.019993 * sin(2 * M) + 0.000289 * sin(3 * M) - 0.00569;
}
function moonLongitude(T: number): number {
  const D = 297.8501921 + 445267.1114034 * T;
  const M = 357.5291092 + 35999.0502909 * T;
  const N = 134.9633964 + 477198.8675055 * T;
  const F = 93.272095 + 483202.0175233 * T;
  return (
    218.3164477 +
    481267.88123421 * T +
    6.288774 * sin(N) +
    1.274027 * sin(2 * D - N) +
    0.658314 * sin(2 * D) +
    0.213618 * sin(2 * N) -
    0.185116 * sin(M) -
    0.114332 * sin(2 * F) +
    0.058793 * sin(2 * D - 2 * N) +
    0.057066 * sin(2 * D - M - N) +
    0.053322 * sin(2 * D + N) +
    0.045758 * sin(2 * D - M) -
    0.040923 * sin(M - N) -
    0.03472 * sin(D) -
    0.030383 * sin(M + N) +
    0.015327 * sin(2 * D - 2 * F) -
    0.012528 * sin(N + 2 * F) +
    0.01098 * sin(N - 2 * F)
  );
}

// ── moon ─────────────────────────────────────────────────────────────────────

/** How far the moon is ahead of the sun, 0 … 360: 0 new, 90 first quarter, 180 full. */
export const moonAngle = (t: number): number => {
  const T = century(t);
  return turn(moonLongitude(T) - sunLongitude(T));
};
export const litShare = (angle: number): number => (1 - cos(angle)) / 2;

const NAMES = ['New moon', 'Waxing crescent', 'First quarter', 'Waxing gibbous', 'Full moon', 'Waning gibbous', 'Last quarter', 'Waning crescent'] as const;
/** The four phases are moments; they keep their name for the half day either side (6.1°), as almanacs print them. */
export function phaseName(angle: number): (typeof NAMES)[number] {
  const a = turn(angle);
  const quarter = Math.round(a / 90);
  if (Math.abs(a - quarter * 90) <= 6.1) return NAMES[((quarter % 4) * 2) as 0];
  return NAMES[(Math.floor(a / 90) * 2 + 1) as 0];
}

const PER_DAY = 12.190749;
/** The first moment after `from` when the moon is at `angle` (0 new, 180 full). */
export function nextPhase(from: number, angle: number): number {
  const settle = (guess: number) => {
    let t = guess;
    for (let i = 0; i < 8; i++) t += (half(angle - moonAngle(t)) / PER_DAY) * DAY;
    return t;
  };
  const t = settle(from + (turn(angle - moonAngle(from)) / PER_DAY) * DAY);
  return t > from ? t : settle(t + 29.530589 * DAY);
}

/** The lit part of a disc of radius `r` round 0,0, as seen from the north: growing light comes from the right. Upside down in the south, see `Moon`. */
export function litPath(angle: number, r: number): string {
  const a = turn(angle);
  const c = cos(a);
  const waxing = a < 180;
  const n = (v: number) => String(Math.round(v * 100) / 100);
  // the outer edge from top to bottom, and back up along the shadow's edge: half an ellipse, bulging into the light or out of it
  const outer = waxing ? 1 : 0;
  const inner = c > 0 === waxing ? 0 : 1;
  return `M0 ${n(-r)}A${n(r)} ${n(r)} 0 0 ${outer} 0 ${n(r)}A${n(Math.abs(c) * r)} ${n(r)} 0 0 ${inner} 0 ${n(-r)}Z`;
}

/** Without a place the time zone of this device says which way up the moon is; the zones south of the equator, roughly. */
const SOUTH =
  /^(Australia|Antarctica)\/|^(Pacific\/(Auckland|Chatham|Fiji|Tongatapu|Apia|Noumea|Port_Moresby|Efate|Guadalcanal|Tahiti|Rarotonga)|America\/(Argentina\/.+|Buenos_Aires|Sao_Paulo|Santiago|Montevideo|Asuncion|La_Paz|Lima|Bahia|Recife|Fortaleza|Cuiaba|Campo_Grande|Punta_Arenas)|Africa\/(Johannesburg|Harare|Maputo|Windhoek|Gaborone|Lusaka|Luanda|Maseru|Mbabane|Blantyre|Lubumbashi|Dar_es_Salaam|Nairobi)|Asia\/(Jakarta|Makassar|Jayapura|Dili)|Indian\/(Antananarivo|Mauritius|Reunion))$/;
export const southern = (place: { lat: number } | null, zone: string): boolean => (place ? place.lat < 0 : SOUTH.test(zone));

// ── sun ──────────────────────────────────────────────────────────────────────

/** How high the sun stands, in degrees (without the bending of its light near the horizon, which HORIZON allows for). */
export function sunHeight(t: number, lat: number, lon: number): number {
  const T = century(t);
  const L = turn(280.46646 + 36000.76983 * T);
  const M = 357.52911 + 35999.05029 * T;
  const e = 0.016708634 - 0.000042037 * T;
  const omega = 125.04 - 1934.136 * T;
  const lambda = sunLongitude(T) - 0.00478 * sin(omega);
  const tilt = 23.439291 - 0.0130042 * T + 0.00256 * cos(omega);
  const decl = Math.asin(sin(tilt) * sin(lambda)) / RAD;
  const y = Math.tan((tilt / 2) * RAD) ** 2;
  /** Minutes the sundial is ahead of the clock. */
  const equation = (4 / RAD) * (y * sin(2 * L) - 2 * e * sin(M) + 4 * e * y * sin(M) * cos(2 * L) - 0.5 * y * y * sin(4 * L) - 1.25 * e * e * sin(2 * M));
  const minutes = (((t % DAY) + DAY) % DAY) / 60_000;
  const angle = (minutes + equation + 4 * lon) / 4 - 180;
  return Math.asin(Math.max(-1, Math.min(1, sin(lat) * sin(decl) + cos(lat) * cos(decl) * cos(angle)))) / RAD;
}
/** Sunrise and sunset: the upper edge on the horizon, with the usual refraction. */
export const HORIZON = -0.833;

export type SunDay = {
  /** The place's calendar day, ms. */
  start: number;
  end: number;
  /** Height through the day, evenly spaced from start to end. */
  heights: number[];
  rise: number | null;
  set: number | null;
  /** The highest point. */
  noon: number;
  /** Time above the horizon, ms. */
  light: number;
  kind: 'normal' | 'polar day' | 'polar night';
};
const STEPS = 96;

/** Moments when the sun crosses the horizon between two times. */
function crossings(from: number, to: number, lat: number, lon: number): Array<{ t: number; up: boolean }> {
  const f = (t: number) => sunHeight(t, lat, lon) - HORIZON;
  const step = (to - from) / (STEPS * 2);
  const out: Array<{ t: number; up: boolean }> = [];
  let before = f(from);
  for (let i = 1; i <= STEPS * 2; i++) {
    const end = from + i * step;
    const now = f(end);
    if (before > 0 !== now > 0) {
      let [a, b] = [end - step, end];
      while (b - a > 1000) {
        const mid = (a + b) / 2;
        if (f(mid) > 0 === before > 0) a = mid;
        else b = mid;
      }
      out.push({ t: b, up: now > 0 });
    }
    before = now;
  }
  return out;
}

export function sunDay(now: number, place: { lat: number; lon: number; tz: string }): SunDay {
  const { lat, lon, tz } = place;
  const { start, end } = zonedDay(now, tz);
  const heights = Array.from({ length: STEPS + 1 }, (_, i) => sunHeight(start + ((end - start) * i) / STEPS, lat, lon));
  const hits = crossings(start, end, lat, lon);
  let light = 0;
  let from = start;
  let up = sunHeight(start, lat, lon) > HORIZON;
  for (const hit of [...hits, { t: end, up: false }]) {
    if (up) light += hit.t - from;
    from = hit.t;
    up = hit.up;
  }
  const rise = hits.find((x) => x.up)?.t ?? null;
  const set = (hits.find((x) => !x.up && (rise === null || x.t > rise)) ?? hits.find((x) => !x.up))?.t ?? null;
  const peak = heights.indexOf(Math.max(...heights));
  let noon = start + ((end - start) * peak) / STEPS;
  // the top of the curve between its neighbours
  const [a, b, c] = [heights[peak - 1], heights[peak] as number, heights[peak + 1]];
  if (a !== undefined && c !== undefined && a - 2 * b + c !== 0) noon += (((a - c) / 2 / (a - 2 * b + c)) * (end - start)) / STEPS;
  return { start, end, heights, rise, set, noon, light, kind: hits.length ? 'normal' : Math.max(...heights) > HORIZON ? 'polar day' : 'polar night' };
}
/** How much longer today is than yesterday, ms. */
export const gained = (today: SunDay, place: { lat: number; lon: number; tz: string }): number => today.light - sunDay(today.start - DAY / 2, place).light;

/** What the sun does next, today or in the first hours of tomorrow. null inside the polar circles, on days without either. */
export function nextSun(now: number, place: { lat: number; lon: number }): { t: number; up: boolean } | null {
  return crossings(now, now + DAY, place.lat, place.lon)[0] ?? null;
}
