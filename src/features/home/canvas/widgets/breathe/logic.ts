import { isDay } from '../habits/days';

export type PatternId = 'box' | 'calm' | 'even' | 'long';
export type PhaseKind = 'in' | 'hold' | 'out' | 'rest';
export type Phase = { kind: PhaseKind; seconds: number };
export const PATTERNS: Record<PatternId, { name: string; count: string; phases: readonly Phase[] }> = {
  box: {
    name: 'Box',
    count: '4-4-4-4',
    phases: [
      { kind: 'in', seconds: 4 },
      { kind: 'hold', seconds: 4 },
      { kind: 'out', seconds: 4 },
      { kind: 'rest', seconds: 4 },
    ],
  },
  calm: {
    name: 'Calm',
    count: '4-7-8',
    phases: [
      { kind: 'in', seconds: 4 },
      { kind: 'hold', seconds: 7 },
      { kind: 'out', seconds: 8 },
    ],
  },
  even: {
    name: 'Even',
    count: '5-5',
    phases: [
      { kind: 'in', seconds: 5 },
      { kind: 'out', seconds: 5 },
    ],
  },
  long: {
    name: 'Long out-breath',
    count: '4-6',
    phases: [
      { kind: 'in', seconds: 4 },
      { kind: 'out', seconds: 6 },
    ],
  },
};
export const PATTERN_IDS = Object.keys(PATTERNS) as PatternId[];
export const WORDS: Record<PhaseKind, string> = { in: 'Breathe in', hold: 'Hold', out: 'Breathe out', rest: 'Hold' };
export const LENGTHS = ['1', '2', '3', '5'] as const;

export const cycleOf = (p: PatternId): number => PATTERNS[p].phases.reduce((s, x) => s + x.seconds, 0);
/** Seconds of a session: whole breaths only, as near to the minutes asked for as they come, so it never ends in the middle of one. */
export const sessionSeconds = (p: PatternId, minutes: number): number => Math.max(1, Math.round((minutes * 60) / cycleOf(p))) * cycleOf(p);

const ease = (x: number): number => 0.5 - Math.cos(Math.PI * x) / 2;

export type Moment = {
  /** Counts up through the whole session, so a new phase is a new number. */
  step: number;
  kind: PhaseKind;
  seconds: number;
  /** Whole seconds still to go in this phase. */
  left: number;
  /** How far through the phase, 0…1. */
  into: number;
  /** How full the lungs are, 0…1. */
  air: number;
};
/** Where `t` seconds into a session is. */
export function momentAt(p: PatternId, t: number): Moment {
  const { phases } = PATTERNS[p];
  const cycle = cycleOf(p);
  const at = Math.max(0, t);
  const round = Math.floor(at / cycle);
  let rest = at - round * cycle;
  let i = 0;
  while (i < phases.length - 1 && rest >= (phases[i] as Phase).seconds) rest -= (phases[i++] as Phase).seconds;
  const { kind, seconds } = phases[i] as Phase;
  const into = Math.min(1, rest / seconds);
  const air = kind === 'in' ? ease(into) : kind === 'out' ? 1 - ease(into) : kind === 'hold' ? 1 : 0;
  return { step: round * phases.length + i, kind, seconds, left: Math.max(1, Math.ceil(seconds - rest)), into, air };
}

/** A soft closed shape round (0, 0): a circle whose edge swells and dips slowly with `t`. */
export function blobPath(radius: number, t: number, seed: number, wobble = 0.06): string {
  const N = 9;
  const pts = Array.from({ length: N }, (_, i) => {
    const a = (i / N) * Math.PI * 2;
    const r = radius * (1 + wobble * (0.6 * Math.sin(2 * a + t * 0.5 + seed) + 0.4 * Math.sin(3 * a - t * 0.37 + seed * 2.1)));
    return [Math.cos(a) * r, Math.sin(a) * r] as const;
  });
  const at = (i: number) => pts[(i + N) % N] as readonly [number, number];
  const f = (n: number) => n.toFixed(2);
  let d = `M${f(at(0)[0])} ${f(at(0)[1])}`;
  // Catmull–Rom through the points, as Béziers
  for (let i = 0; i < N; i++) {
    const [a, b, c, e] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
    d += `C${f(b[0] + (c[0] - a[0]) / 6)} ${f(b[1] + (c[1] - a[1]) / 6)} ${f(c[0] - (e[0] - b[0]) / 6)} ${f(c[1] - (e[1] - b[1]) / 6)} ${f(c[0])} ${f(c[1])}`;
  }
  return `${d}Z`;
}

/** Seconds breathed, by day. */
export type Breathed = { days: Record<string, number> };
const KEEP_DAYS = 60;
export function clean(raw: unknown): Breathed {
  const days = raw && typeof raw === 'object' && 'days' in raw ? raw.days : null;
  if (!days || typeof days !== 'object' || Array.isArray(days)) return { days: {} };
  const kept = Object.entries(days)
    .flatMap(
      ([day, n]): Array<[string, number]> =>
        isDay(day) && typeof n === 'number' && Number.isFinite(n) && n >= 1 ? [[day, Math.min(86_400, Math.floor(n))]] : [],
    )
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .slice(-KEEP_DAYS);
  return { days: Object.fromEntries(kept) };
}
export const credit = (s: Breathed, day: string, seconds: number): Breathed =>
  seconds >= 1 ? clean({ days: { ...s.days, [day]: (s.days[day] ?? 0) + Math.round(seconds) } }) : s;

/** `3 min today`; nothing under half a minute. */
export const todayWords = (seconds: number): string => (seconds < 30 ? '' : `${Math.max(1, Math.round(seconds / 60))} min today`);
