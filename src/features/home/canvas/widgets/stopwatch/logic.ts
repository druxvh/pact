import { formatClock } from '@/lib/format';

/**
 * Everything is kept as points in time, never as a count that something has to keep adding to: a tab that was hidden, reloaded or opened just now works out
 * the same reading as the one that started it.
 */
export type Watch = {
  /** When it was last started; null = not running. */
  since: number | null;
  /** ms gathered before that. */
  before: number;
  /** The reading at each lap, oldest first. */
  laps: number[];
};
export type Countdown = {
  /** ms chosen: what Reset goes back to. */
  total: number;
  /** The whole length of this run, with the minutes added on the way (what the bar measures against). */
  span: number;
  /** When it ends; null = not running. */
  ends: number | null;
  /** ms still to go while it is paused; null = not started. */
  left: number | null;
  /** The `ends` whose chime has sounded, so that one tab rings and the others don't. */
  rang: number;
};
export type Data = { mode: 'watch' | 'timer'; watch: Watch; timer: Countdown };

export const MAX_LAPS = 200;
export const MAX_TIMER = 24 * 3_600_000;
export const PRESETS = [1, 3, 5, 10, 25] as const;
const MIN = 60_000;

const rec = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const num = (v: unknown, lo: number, hi: number, or: number): number => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : or);
const stamp = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) && v > 0 && v < 8.64e15 ? v : null);

export function clean(raw: unknown): Data {
  const r = rec(raw);
  const w = rec(r.watch);
  const t = rec(r.timer);
  const total = Math.round(num(t.total, 1000, MAX_TIMER, 5 * MIN));
  const laps: number[] = [];
  for (const v of Array.isArray(w.laps) ? w.laps.slice(0, MAX_LAPS) : [])
    if (typeof v === 'number' && Number.isFinite(v) && v >= (laps.at(-1) ?? 0)) laps.push(v);
  return {
    mode: r.mode === 'timer' ? 'timer' : 'watch',
    watch: { since: stamp(w.since), before: num(w.before, 0, Number.MAX_SAFE_INTEGER, 0), laps },
    timer: {
      total,
      span: Math.round(num(t.span, 1000, 2 * MAX_TIMER, total)),
      ends: stamp(t.ends),
      left: typeof t.left === 'number' && Number.isFinite(t.left) && t.left > 0 ? Math.min(t.left, total + MAX_TIMER) : null,
      rang: num(t.rang, 0, 8.64e15, 0),
    },
  };
}

// ── stopwatch ────────────────────────────────────────────────────────────────

/** (a computer clock set back never makes it run backwards past what it had) */
export const elapsed = (w: Watch, now: number): number => w.before + (w.since === null ? 0 : Math.max(0, now - w.since));
export const startWatch = (w: Watch, now: number): Watch => (w.since === null ? { ...w, since: now } : w);
export const pauseWatch = (w: Watch, now: number): Watch => (w.since === null ? w : { ...w, since: null, before: elapsed(w, now) });
export const lap = (w: Watch, now: number): Watch => (w.since === null || w.laps.length >= MAX_LAPS ? w : { ...w, laps: [...w.laps, elapsed(w, now)] });
export const NEW_WATCH: Watch = { since: null, before: 0, laps: [] };

export type Lap = { n: number; time: number; total: number; mark: 'best' | 'worst' | null };
/** Newest first. The fastest and the slowest are marked once there are two different ones to compare. */
export function lapList(laps: readonly number[]): Lap[] {
  const times = laps.map((t, i) => t - (laps[i - 1] ?? 0));
  const best = Math.min(...times);
  const worst = Math.max(...times);
  const [bi, wi] = best < worst ? [times.indexOf(best), times.indexOf(worst)] : [-1, -1];
  return times.map<Lap>((time, i) => ({ n: i + 1, time, total: laps[i] ?? 0, mark: i === bi ? 'best' : i === wi ? 'worst' : null })).reverse();
}

/** 83_450 → ["01:23", "45"]. */
export function watchText(ms: number): [string, string] {
  const cs = Math.floor(Math.max(0, ms) / 10);
  return [formatClock(Math.floor(cs / 100)), String(cs % 100).padStart(2, '0')];
}

// ── countdown ────────────────────────────────────────────────────────────────

export type Phase = 'ready' | 'running' | 'paused' | 'done';
export const phaseOf = (t: Countdown, now: number): Phase => (t.ends !== null ? (now >= t.ends ? 'done' : 'running') : t.left !== null ? 'paused' : 'ready');
export const remaining = (t: Countdown, now: number): number => (t.ends !== null ? Math.max(0, t.ends - now) : (t.left ?? t.total));
export function startTimer(t: Countdown, now: number): Countdown {
  const on = phaseOf(t, now) === 'paused';
  return { ...t, ends: now + (on ? remaining(t, now) : t.total), left: null, span: on ? t.span : t.total };
}
export const pauseTimer = (t: Countdown, now: number): Countdown => (phaseOf(t, now) === 'running' ? { ...t, left: remaining(t, now), ends: null } : t);
export const resetTimer = (t: Countdown): Countdown => ({ ...t, ends: null, left: null });
export const setLength = (t: Countdown, ms: number): Countdown => ({ ...resetTimer(t), total: Math.round(Math.min(MAX_TIMER, Math.max(1000, ms))) });
/** A minute more while it runs or waits; after the end, a fresh minute from now. */
export function addMinute(t: Countdown, now: number): Countdown {
  const phase = phaseOf(t, now);
  if (phase === 'done') return { ...t, ends: now + MIN, span: MIN };
  if (phase === 'ready') return setLength(t, t.total + MIN);
  return { ...t, span: t.span + MIN, ...(t.ends !== null ? { ends: t.ends + MIN } : { left: (t.left ?? 0) + MIN }) };
}
/** One preset up or down from the length now, for a box with no room for them all. */
export function stepPreset(total: number, by: 1 | -1): number {
  const all = by > 0 ? PRESETS : [...PRESETS].reverse();
  const next = all.find((m) => (by > 0 ? m * MIN > total : m * MIN < total));
  return next !== undefined ? next * MIN : by > 0 ? Math.min(MAX_TIMER, total + 5 * MIN) : total;
}
/** (rounded up, as a countdown is: 5:00 shows for its whole first second, 0:00 only at the end) */
export const timerText = (ms: number): string => formatClock(Math.ceil(ms / 1000));

/** Rung in time, or at most this late (a sleeping tab is woken about once a minute). Later than that it only says so. */
export const RING_WITHIN = 90_000;
export const shouldRing = (t: Countdown, now: number): boolean => t.ends !== null && now >= t.ends && t.rang !== t.ends && now - t.ends < RING_WITHIN;

/** "7" → 7 min, "7:30", "1:05:00", "90s", "1h 10m"; null for anything else, for nothing, and for more than a day. */
export function parseLength(raw: string): number | null {
  const text = raw.trim().toLowerCase().replace(/,/g, '.');
  let ms: number | null = null;
  if (/^\d{1,4}(\.\d+)?$/.test(text)) ms = Number(text) * MIN;
  else if (/^\d{0,4}(:\d{1,2}){1,2}$/.test(text)) ms = text.split(':').reduce((sum, part) => sum * 60 + Number(part), 0) * 1000;
  else {
    const m = /^(?:(\d+)\s*h[a-z]*)?\s*(?:(\d+)\s*m[a-z]*)?\s*(?:(\d+)\s*s[a-z]*)?$/.exec(text);
    if (m && (m[1] || m[2] || m[3])) ms = (Number(m[1] ?? 0) * 3600 + Number(m[2] ?? 0) * 60 + Number(m[3] ?? 0)) * 1000;
  }
  return ms !== null && ms >= 1000 && ms <= MAX_TIMER ? Math.round(ms) : null;
}

export const DEMO: Data = {
  mode: 'watch',
  watch: { since: null, before: 201_370, laps: [48_210, 94_020, 145_900, 192_480] },
  timer: { total: 5 * MIN, span: 5 * MIN, ends: null, left: null, rang: 0 },
};
