import { dayKey } from '@/lib/dayClock';
import type { Kind, Pose } from './sprites';

export type Data = {
  /** Treats in the jar. They never go off. */
  jar: number;
  /** The last day that was counted, and how many finished things of that day have already become treats. */
  day: string;
  counted: number;
  /** Pats and treats, all time. It only ever grows. */
  fondness: number;
  /** When it last ate (ms). */
  ate: number;
};
export const JAR_MAX = 30;

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const int = (v: unknown, hi: number, or = 0) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(0, Math.floor(v))) : or);
export function clean(raw: unknown): Data {
  const r = (raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {}) as Record<string, unknown>;
  return {
    jar: int(r.jar, JAR_MAX, 1), // one to begin with, so that there is something to give
    day: typeof r.day === 'string' && DAY.test(r.day) ? r.day : '',
    counted: int(r.counted, 100_000),
    fondness: int(r.fondness, 1_000_000),
    ate: int(r.ate, Number.MAX_SAFE_INTEGER),
  };
}
export const DEMO: Data = { jar: 3, day: '', counted: 0, fondness: 40, ate: 0 };

/** The local day of every finished focus session and task. */
export function finishedDays(
  sessions: ReadonlyArray<{ phase: string; completedAt: string }>,
  tasks: ReadonlyArray<{ columnId: string; completedAt: string | null }>,
): string[] {
  const days: string[] = [];
  const add = (iso: string | null) => {
    const d = iso ? new Date(iso) : null;
    if (d && !Number.isNaN(d.getTime())) days.push(dayKey(d));
  };
  for (const s of sessions) if (s.phase === 'focus') add(s.completedAt);
  for (const t of tasks) if (t.columnId === 'done') add(t.completedAt);
  return days;
}
export const countOn = (days: readonly string[], day: string): number => days.filter((d) => d === day).length;

/**
 * One treat for each thing finished since it was last counted, also on days pact was not looked at. Counting twice changes nothing; un-ticking and ticking a
 * task again earns nothing; and a clock set back never takes anything away.
 */
export function earn(d: Data, days: readonly string[], today: string): Data {
  const now = countOn(days, today);
  if (!d.day) return { ...d, day: today, counted: now, jar: Math.min(JAR_MAX, d.jar + now) };
  if (today < d.day) {
    // a day back is a flight to the west; more than that and the clock was wrong when that day was written: count on from today
    const [y, m, n] = today.split('-').map(Number) as [number, number, number];
    return d.day > dayKey(new Date(y, m - 1, n + 1)) ? { ...d, day: today, counted: now } : d;
  }
  if (today === d.day) return now > d.counted ? { ...d, counted: now, jar: Math.min(JAR_MAX, d.jar + now - d.counted) } : d;
  const late = Math.max(0, countOn(days, d.day) - d.counted);
  const between = days.filter((x) => x > d.day && x < today).length;
  return { ...d, day: today, counted: now, jar: Math.min(JAR_MAX, d.jar + late + between + now) };
}
export const feed = (d: Data, at: number): Data => (d.jar > 0 ? { ...d, jar: d.jar - 1, fondness: d.fondness + 3, ate: at } : d);
export const pat = (d: Data): Data => ({ ...d, fondness: d.fondness + 1 });

export const isNight = (hour: number): boolean => hour >= 22 || hour < 6;

export type Mood = 'sleepy' | 'focused' | 'content' | 'happy' | 'thrilled';
export const MOOD_LABEL: Record<Mood, string> = {
  sleepy: 'Dozing',
  focused: 'Focusing with you',
  content: 'Content',
  happy: 'Happy',
  thrilled: 'Over the moon',
};
/** Never worse than content: nothing done is not a reason to be sad. */
export function moodOf({ hour, focusing, done, ate, now }: { hour: number; focusing: boolean; done: number; ate: number; now: number }): Mood {
  if (focusing) return 'focused';
  if (isNight(hour)) return 'sleepy';
  if (done >= 4) return 'thrilled';
  return done > 0 || (now >= ate && now - ate < 2 * 3_600_000) ? 'happy' : 'content';
}

const BONDS = [
  [0, 'New friend'],
  [15, 'Good friend'],
  [60, 'Close friend'],
  [200, 'Best friend'],
] as const;
export const bondOf = (fondness: number): string => (BONDS.findLast(([from]) => fondness >= from) ?? BONDS[0])[1];

export const NAMES: Record<Kind, string> = { cat: 'Mochi', dog: 'Biscuit', blob: 'Plop' };
export const nameOf = (name: string, kind: Kind): string => name.trim() || NAMES[kind];

const VOICE: Record<Kind, { pat: readonly string[]; eat: readonly string[] }> = {
  cat: { pat: ['Prrr', 'Mrrp', 'Behind the ear, please', 'Purr'], eat: ['Mew. Thank you', 'Crunch', 'Mrrow'] },
  dog: { pat: ['Woof', 'Again, again', 'You are my person', 'Wag, wag'], eat: ['Best day ever', 'Crunch, crunch', 'Woof. Thank you'] },
  blob: { pat: ['Blorp', 'Hee hee', 'Squish', 'Boing'], eat: ['Gloop', 'Yum', 'Blorp. Thank you'] },
};
const SAYS: Record<Mood, readonly string[]> = {
  sleepy: ['Zzz'],
  focused: ['Shh. We are thinking', 'One thing at a time'],
  content: ['Hello, you', 'Nice to see you', 'I found a sunbeam', 'What are we making today', 'No hurry'],
  happy: ['You did a thing', 'That was good', 'I saw that. Well done'],
  thrilled: ['Look at you go', 'What a day', 'Time for a stretch, maybe'],
};
/** Something to say; `n` picks the line, so tests and still pictures are certain. */
export function line(kind: Kind, about: Mood | 'pat' | 'eat' | 'treat' | 'empty', n: number): string {
  const from =
    about === 'pat' || about === 'eat'
      ? VOICE[kind][about]
      : about === 'treat'
        ? ['You earned me a treat']
        : about === 'empty'
          ? ['Finish something small and we both get a treat']
          : SAYS[about];
  return from[Math.abs(Math.floor(n)) % from.length] as string;
}

export function poseOf(mood: Mood, act: 'pat' | 'eat' | null): Pose {
  if (act === 'eat') return 'eat';
  if (act === 'pat') return 'happy';
  return mood === 'sleepy' ? 'sleep' : mood === 'focused' ? 'focus' : 'idle';
}

/** Whole screen pixels per sprite pixel: what keeps it crisp. */
export const pixelSize = (w: number, h: number, cols: number, rows: number): number => Math.max(1, Math.floor(Math.min(w / cols, h / rows)));
