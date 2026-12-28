import { isDay } from '../habits/days';

/** Glasses by day. A day without any has no entry. */
export type Water = { days: Record<string, number> };
/** Nobody means to log more in a day than this; it stops a stuck key. */
export const MAX_GLASSES = 40;
const KEEP_DAYS = 90;

export function clean(raw: unknown): Water {
  const days = raw && typeof raw === 'object' && 'days' in raw ? raw.days : null;
  if (!days || typeof days !== 'object' || Array.isArray(days)) return { days: {} };
  const kept = Object.entries(days)
    .flatMap(
      ([day, n]): Array<[string, number]> =>
        isDay(day) && typeof n === 'number' && Number.isFinite(n) && n >= 1 ? [[day, Math.min(MAX_GLASSES, Math.floor(n))]] : [],
    )
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .slice(-KEEP_DAYS);
  return { days: Object.fromEntries(kept) };
}

export const glassesOn = (s: Water, day: string): number => s.days[day] ?? 0;

export function addGlasses(s: Water, day: string, by: number): Water {
  const n = Math.min(MAX_GLASSES, Math.max(0, glassesOn(s, day) + by));
  const { [day]: _, ...rest } = s.days;
  return clean({ days: n ? { ...rest, [day]: n } : rest });
}

/** How full the glass is, 0…1: a goal met is a full glass, and more than that does not spill. */
export const levelOf = (glasses: number, goal: number): number => Math.min(1, Math.max(0, glasses / Math.max(1, goal)));

export type GlassShape = { width: number; height: number; outline: string; inside: string; floor: number; rim: number };

/** A tumbler in a `width` × `height` box: walls that lean, a thick rounded bottom. `inside` is where water can be, from `floor` up to `rim`. */
export function glassShape(width: number, height: number): GlassShape {
  const lean = width * 0.1;
  const round = Math.min(width, height) * 0.14;
  const wall = Math.max(2, Math.min(4, width * 0.03));
  const base = Math.max(3, height * 0.05);
  const cup = (inset: number, bottom: number, r: number, open: boolean) => {
    const top = open ? 1 : 0;
    const slope = lean / height;
    const left = (y: number) => inset + slope * y;
    const right = (y: number) => width - inset - slope * y;
    const f = (n: number) => Math.round(n * 100) / 100;
    return (
      `M${f(left(top))} ${top}L${f(left(bottom - r))} ${f(bottom - r)}Q${f(left(bottom))} ${f(bottom)} ${f(left(bottom) + r)} ${f(bottom)}` +
      `L${f(right(bottom) - r)} ${f(bottom)}Q${f(right(bottom))} ${f(bottom)} ${f(right(bottom - r))} ${f(bottom - r)}L${f(right(top))} ${top}${open ? '' : 'Z'}`
    );
  };
  return {
    width,
    height,
    outline: cup(1, height - 1, round, true),
    inside: cup(wall + 1, height - 1 - base, Math.max(1, round - wall), false),
    floor: height - 1 - base,
    rim: height * 0.1,
  };
}

/** The gallery's sample week. */
export function demoWater(keys: readonly string[]): Water {
  const week = [6, 8, 5, 8, 9, 7, 5];
  return { days: Object.fromEntries(keys.map((k, i) => [k, week[i % 7] as number])) };
}
