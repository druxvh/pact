import { dayKey } from '@/lib/dayClock';

export type What = 'both' | 'focus' | 'tasks';
export type Day = { minutes: number; tasks: number };
export type Days = ReadonlyMap<string, Day>;

const NONE: Day = { minutes: 0, tasks: 0 };
/** One ordinary focus session weighs as much as one finished task when both are counted. */
const SESSION = 25;

/** Local midday of a key: arithmetic on it never lands on a missing or doubled hour (some places change the clock at midnight). */
export function dateOf(key: string): Date {
  const [y = 1970, m = 1, d = 1] = key.split('-').map(Number);
  return new Date(y, m - 1, d, 12);
}
export function addDays(key: string, n: number): string {
  const d = dateOf(key);
  return dayKey(new Date(d.getFullYear(), d.getMonth(), d.getDate() + n, 12));
}

type Session = { phase?: unknown; minutes?: unknown; completedAt?: unknown };
type Task = { completedAt?: unknown };

function keyOf(stamp: unknown): string | null {
  if (typeof stamp !== 'string' || !stamp) return null;
  const d = new Date(stamp);
  return Number.isNaN(d.getTime()) ? null : dayKey(d);
}

/** Focus minutes and finished tasks by local day. Whatever has no usable date is left out. */
export function daysFrom(sessions: readonly Session[], tasks: readonly Task[]): Days {
  const out = new Map<string, Day>();
  const add = (key: string | null, minutes: number, n: number) => {
    if (!key) return;
    const d = out.get(key) ?? NONE;
    out.set(key, { minutes: d.minutes + minutes, tasks: d.tasks + n });
  };
  for (const s of sessions) if (s?.phase === 'focus' && typeof s.minutes === 'number' && s.minutes > 0) add(keyOf(s.completedAt), s.minutes, 0);
  for (const t of tasks) add(keyOf(t?.completedAt), 0, 1);
  return out;
}

export function scoreOf(d: Day | undefined, what: What): number {
  if (!d) return 0;
  return (what === 'tasks' ? 0 : d.minutes) + (what === 'focus' ? 0 : d.tasks * (what === 'tasks' ? 1 : SESSION));
}

export type Level = 0 | 1 | 2 | 3 | 4;
/**
 * Four steps by quantiles of the days that have something, so one marathon day doesn't leave the rest pale. With only a few different values there are no
 * quantiles to speak of: those get a step each, the best one the strongest.
 */
export function levelsFor(scores: readonly number[]): (score: number) => Level {
  const sorted = scores.filter((s) => s > 0).sort((a, b) => a - b);
  const distinct = [...new Set(sorted)];
  const max = distinct.at(-1) ?? 0;
  if (distinct.length <= 4) return (s) => (s <= 0 ? 0 : (Math.max(1, 4 - distinct.filter((d) => d > s).length) as Level));
  const cuts = [0.25, 0.5, 0.75].map((q) => sorted[Math.floor(q * (sorted.length - 1))] ?? 0);
  return (s) => (s <= 0 ? 0 : s >= max ? 4 : ((1 + cuts.filter((c) => s > c).length) as Level));
}

/** Sunday = 0. What the browser's language says, Monday where it doesn't say. */
export function firstWeekday(locale = navigator.language): number {
  try {
    const l = new Intl.Locale(locale) as Intl.Locale & { getWeekInfo?: () => { firstDay: number }; weekInfo?: { firstDay: number } };
    const day = (l.getWeekInfo?.() ?? l.weekInfo)?.firstDay;
    return typeof day === 'number' ? day % 7 : 1;
  } catch {
    return 1;
  }
}

/** `weeks` columns of seven days, the last one holding today; days still to come are null. */
export function columns(today: string, weeks: number, first: number): Array<Array<string | null>> {
  const back = (dateOf(today).getDay() - first + 7) % 7;
  const start = addDays(today, -back - (weeks - 1) * 7);
  return Array.from({ length: weeks }, (_, w) =>
    Array.from({ length: 7 }, (_, d) => {
      const key = addDays(start, w * 7 + d);
      return key > today ? null : key;
    }),
  );
}

/** Where a month begins, for the labels above the map; a label that would run into the next one is left out. */
export function monthMarks(cols: ReadonlyArray<ReadonlyArray<string | null>>, room: number): Array<{ col: number; key: string }> {
  const marks: Array<{ col: number; key: string }> = [];
  let last = '';
  cols.forEach((c, col) => {
    const key = c[0];
    if (!key) return;
    const month = key.slice(0, 7);
    if (month !== last) marks.push({ col, key });
    last = month;
  });
  return marks.filter((m, i) => (marks[i + 1]?.col ?? cols.length) - m.col >= room);
}

/** Days in a row up to today (or yesterday: today isn't over), and the longest run there has been. */
export function streaks(days: Days, what: What, today: string): { now: number; best: number } {
  const on = (k: string) => scoreOf(days.get(k), what) > 0;
  let now = 0;
  for (let k = on(today) ? today : addDays(today, -1); on(k); k = addDays(k, -1)) now++;
  let best = 0;
  for (const k of days.keys()) {
    if (!on(k) || on(addDays(k, -1))) continue;
    let run = 1;
    while (on(addDays(k, run))) run++;
    best = Math.max(best, run);
  }
  return { now, best };
}

/** `active`: the days that count for `what`, the ones the map lights up. */
export function totals(days: Days, keys: Iterable<string | null>, what: What = 'both'): Day & { active: number } {
  const sum = { minutes: 0, tasks: 0, active: 0 };
  for (const k of keys) {
    const d = k ? days.get(k) : undefined;
    if (!d) continue;
    sum.minutes += d.minutes;
    sum.tasks += d.tasks;
    if (scoreOf(d, what) > 0) sum.active++;
  }
  return sum;
}

/** Average score per weekday (Sunday = 0) over the days shown. */
export function byWeekday(days: Days, keys: Iterable<string | null>, what: What): number[] {
  const sum = Array.from({ length: 7 }, () => ({ s: 0, n: 0 }));
  for (const k of keys) {
    const slot = k ? sum[dateOf(k).getDay()] : undefined;
    if (!k || !slot) continue;
    slot.s += scoreOf(days.get(k), what);
    slot.n++;
  }
  return sum.map(({ s, n }) => (n ? s / n : 0));
}

export type Move = 'ArrowLeft' | 'ArrowRight' | 'ArrowUp' | 'ArrowDown' | 'Home' | 'End';
/** Where an arrow key leads: a day down or up, a week left or right, never off the map or into the future. */
export function step(key: string, move: string, from: string, today: string): string | null {
  const to: Record<Move, string> = {
    ArrowUp: addDays(key, -1),
    ArrowDown: addDays(key, 1),
    ArrowLeft: addDays(key, -7),
    ArrowRight: addDays(key, 7),
    Home: from,
    End: today,
  };
  const next = Object.hasOwn(to, move) ? to[move as Move] : undefined;
  if (next === undefined) return null;
  return next < from ? key : next > today ? today : next;
}

export type MapLayout = { pitch: number; weeks: number; labels: number; months: number; spare: number };
/** The largest squares that still leave a readable stretch of weeks, for a body of w × h with `foot` px kept for the line below. */
export function layout(w: number, h: number, foot: number): MapLayout {
  const months = h >= 125 ? 18 : 0;
  const labels = w >= 300 ? 32 : 0;
  const byHeight = Math.floor((h - months - foot) / 7);
  const byWidth = Math.floor((w - labels) / 12);
  const pitch = Math.max(9, Math.min(byHeight, byWidth, 44));
  const weeks = Math.max(4, Math.min(53, Math.floor((w - labels) / pitch)));
  return { pitch, weeks, labels, months, spare: Math.max(0, h - months - foot - pitch * 7) };
}

/** Sample content for the gallery: a believable year that is the same every time for the same day. */
export function demoDays(today: string): Days {
  const out = new Map<string, Day>();
  for (let i = 0; i < 380; i++) {
    const key = addDays(today, -i);
    const n = Math.abs(Math.sin(i * 12.9898) * 43758.5453) % 1;
    const weekend = [0, 6].includes(dateOf(key).getDay());
    if (i > 5 && n < (weekend ? 0.62 : 0.2)) continue;
    const m = Math.abs(Math.sin(i * 78.233) * 12543.123) % 1;
    out.set(key, { minutes: Math.round((n * 5 * (1.1 - i / 700)) | 0) * 25, tasks: Math.round(m * (weekend ? 2 : 5)) });
  }
  for (const [k, d] of out) if (!d.minutes && !d.tasks) out.set(k, { minutes: 25, tasks: 1 });
  return out;
}
