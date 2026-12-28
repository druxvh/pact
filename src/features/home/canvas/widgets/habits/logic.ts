import { dayKey } from '@/lib/dayClock';
import { uid } from '@/lib/format';
import { dayNum, isDay, keyOf, weekdayOf } from './days';

export const MAX_HABITS = 12;
export const MAX_NAME = 40;
/** Ticks kept one by one: more than a year of a daily habit. Older ones live on in `base`, as the streak they made. */
export const MAX_MARKS = 400;
export const EVERY_DAY = 127;

export const ICON_IDS = [
  'star',
  'book',
  'gym',
  'walk',
  'bike',
  'drop',
  'food',
  'sleep',
  'sun',
  'mind',
  'leaf',
  'heart',
  'write',
  'music',
  'speak',
  'code',
  'tidy',
  'call',
] as const;
export type IconId = (typeof ICON_IDS)[number];

export type Habit = {
  id: string;
  name: string;
  icon: IconId;
  /** Which weekdays, from which day on (bit 0 = Sunday), oldest first: changing the days today must not undo last month's streak. */
  plan: Array<{ from: string; days: number }>;
  /** The ticked days, oldest first. */
  marks: string[];
  /** What the ticks before `day` came to, once they were let go. */
  base: { day: string; run: number; best: number } | null;
};
export type Habits = { habits: Habit[] };

const isRec = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const count = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? Math.min(99_999, Math.max(0, Math.floor(v))) : 0);
const isMask = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 1 && v <= EVERY_DAY;

function cleanHabit(v: unknown): Habit | null {
  if (!isRec(v) || typeof v.id !== 'string' || !/^[A-Za-z0-9_-]{1,40}$/.test(v.id) || typeof v.name !== 'string') return null;
  const name = v.name.replace(/\s+/g, ' ').trim().slice(0, MAX_NAME);
  if (!name) return null;
  const marks = [...new Set((Array.isArray(v.marks) ? v.marks : []).filter(isDay))].sort().slice(-MAX_MARKS);
  const plan = (Array.isArray(v.plan) ? v.plan : [])
    .flatMap((p) => (isRec(p) && isDay(p.from) && isMask(p.days) ? [{ from: p.from, days: p.days }] : []))
    .sort((a, b) => (a.from < b.from ? -1 : 1))
    .slice(-20);
  const base = isRec(v.base) && isDay(v.base.day) ? { day: v.base.day, run: count(v.base.run), best: Math.max(count(v.base.run), count(v.base.best)) } : null;
  return {
    id: v.id,
    name,
    icon: ICON_IDS.includes(v.icon as IconId) ? (v.icon as IconId) : 'star',
    plan: plan.length ? plan : [{ from: marks[0] ?? '2000-01-01', days: EVERY_DAY }],
    marks,
    base,
  };
}

export function clean(raw: unknown): Habits {
  const list = isRec(raw) && Array.isArray(raw.habits) ? raw.habits : [];
  const seen = new Set<string>();
  const habits: Habit[] = [];
  for (const v of list) {
    const h = cleanHabit(v);
    if (!h || seen.has(h.id) || habits.length === MAX_HABITS) continue;
    seen.add(h.id);
    habits.push(h);
  }
  return { habits };
}

// ── days ─────────────────────────────────────────────────────────────────────

export const daysNow = (h: Habit): number => h.plan[h.plan.length - 1]?.days ?? EVERY_DAY;

/** Is the habit meant for this day, by the plan of that time? */
export function dueOn(h: Habit, n: number): boolean {
  const key = keyOf(n);
  let days = h.plan[0]?.days ?? EVERY_DAY;
  for (const p of h.plan) if (p.from <= key) days = p.days;
  return (days & (1 << weekdayOf(n))) !== 0;
}

function walk(h: Habit, marks: ReadonlySet<string>, from: number, to: number, start: { run: number; best: number }): { run: number; best: number } {
  let { run, best } = start;
  for (let n = from; n <= to; n++) {
    if (marks.has(keyOf(n))) best = Math.max(best, ++run);
    else if (dueOn(h, n)) run = 0;
  }
  return { run, best };
}

/** The run up to today and the longest ever. A weekday the habit is not for neither breaks nor lengthens it; today counts once it is ticked. */
export function streaks(h: Habit, today: number): { now: number; best: number } {
  const start = h.base ?? { run: 0, best: 0 };
  const from = h.base ? dayNum(h.base.day) : h.marks[0] ? dayNum(h.marks[0]) : today;
  const marks = new Set(h.marks);
  const before = walk(h, marks, from, today - 1, start);
  const now = before.run + (marks.has(keyOf(today)) ? 1 : 0);
  return { now, best: Math.max(before.best, now) };
}

/** How many of the last `span` days it was meant for were done (today only counts when it is). */
export function rate(h: Habit, today: number, span = 30): { done: number; due: number } {
  const marks = new Set(h.marks);
  const first = h.marks[0] ? dayNum(h.marks[0]) : today;
  let done = 0;
  let due = 0;
  for (let n = Math.max(first, today - span + 1); n <= today; n++) {
    const ticked = marks.has(keyOf(n));
    if (ticked) done++;
    if (ticked || (n < today && dueOn(h, n))) due++;
  }
  return { done, due };
}

/** For each day, how much of what was due got done (0…1); null when nothing was. */
export function shareOf(habits: readonly Habit[]): (n: number) => number | null {
  const all = habits.map((h) => ({ h, marks: new Set(h.marks), first: h.marks[0] ?? '9' }));
  return (n) => {
    const key = keyOf(n);
    let done = 0;
    let due = 0;
    for (const { h, marks, first } of all) {
      if (marks.has(key)) {
        done++;
        due++;
      } else if (first <= key && dueOn(h, n)) due++;
    }
    return due ? done / due : null;
  };
}

// ── edits ────────────────────────────────────────────────────────────────────

const edit = (s: Habits, id: string, f: (h: Habit) => Habit): Habits => ({ habits: s.habits.map((h) => (h.id === id ? f(h) : h)) });

/** Lets go of the oldest ticks beyond what is kept, carrying their streak. */
function fold(h: Habit): Habit {
  const cut = h.marks[h.marks.length - MAX_MARKS];
  if (h.marks.length <= MAX_MARKS || !cut) return h;
  const from = dayNum(h.base?.day ?? (h.marks[0] as string));
  const { run, best } = walk(h, new Set(h.marks), from, dayNum(cut) - 1, h.base ?? { run: 0, best: 0 });
  return { ...h, marks: h.marks.slice(-MAX_MARKS), base: { day: cut, run, best } };
}

export const toggle = (s: Habits, id: string, day: string): Habits =>
  edit(s, id, (h) => {
    if (h.marks.includes(day)) return { ...h, marks: h.marks.filter((d) => d !== day) };
    if (h.base && day < h.base.day) return h;
    return fold({ ...h, marks: [...h.marks, day].sort() });
  });

export function add(s: Habits, name: string, icon: IconId = 'star', today = dayKey(), id = uid('h')): Habits {
  const n = name.replace(/\s+/g, ' ').trim().slice(0, MAX_NAME);
  if (!n || s.habits.length >= MAX_HABITS) return s;
  return { habits: [...s.habits, { id, name: n, icon, plan: [{ from: today, days: EVERY_DAY }], marks: [], base: null }] };
}
export const rename = (s: Habits, id: string, name: string): Habits => edit(s, id, (h) => ({ ...h, name: name.trim().slice(0, MAX_NAME) || h.name }));
export const setIcon = (s: Habits, id: string, icon: IconId): Habits => edit(s, id, (h) => ({ ...h, icon }));
/** The weekdays from today on. At least one stays. */
export const setDays = (s: Habits, id: string, days: number, today = dayKey()): Habits =>
  edit(s, id, (h) => {
    if (!isMask(days)) return h;
    if (!h.marks.length) return { ...h, plan: [{ from: today, days }] };
    const past = h.plan.filter((p) => p.from < today);
    if (!past.length) return { ...h, plan: [{ from: today, days }] };
    return { ...h, plan: past[past.length - 1]?.days === days ? past : [...past, { from: today, days }].slice(-20) };
  });
export const remove = (s: Habits, id: string): Habits => ({ habits: s.habits.filter((h) => h.id !== id) });
/** Undo of a delete: back where it was, unless it is there already or the list has filled up. */
export function restore(s: Habits, h: Habit, at: number): Habits {
  if (s.habits.length >= MAX_HABITS || s.habits.some((x) => x.id === h.id)) return s;
  return { habits: [...s.habits.slice(0, at), h, ...s.habits.slice(at)] };
}
export function move(s: Habits, id: string, by: -1 | 1): Habits {
  const i = s.habits.findIndex((h) => h.id === id);
  const j = i + by;
  const [a, b] = [s.habits[i], s.habits[j]];
  if (!a || !b) return s;
  return { habits: s.habits.map((h, k) => (k === i ? b : k === j ? a : h)) };
}

/** An icon that fits a name, so that most people never open the picker. */
const HINTS: ReadonlyArray<[RegExp, IconId]> = [
  [/\b(?:read|book|page)/i, 'book'],
  [/\b(?:gym|workout|lift|exercise|train|push)/i, 'gym'],
  [/\b(?:walk|run|steps|jog)/i, 'walk'],
  [/\b(?:bike|cycl)/i, 'bike'],
  [/\b(?:water|drink|hydrat)/i, 'drop'],
  [/\b(?:eat|fruit|veg|cook|food|sugar)/i, 'food'],
  [/\b(?:sleep|bed|night)/i, 'sleep'],
  [/\b(?:wake|morning|early|sun)/i, 'sun'],
  [/\b(?:meditat|focus|mind|study|learn)/i, 'mind'],
  [/\b(?:stretch|yoga|garden|outside|plant)/i, 'leaf'],
  [/\b(?:write|journal|draw|diary)/i, 'write'],
  [/\b(?:guitar|piano|music|sing|practi[cs]e)/i, 'music'],
  [/\b(?:spanish|french|german|english|language|duolingo|hindi|japanese)/i, 'speak'],
  [/\b(?:code|program|commit)/i, 'code'],
  [/\b(?:clean|tidy|dish|laundry)/i, 'tidy'],
  [/\b(?:call|phone|family|mum|mom|dad)/i, 'call'],
  [/\b(?:thank|grat|kind|love|vitamin|health)/i, 'heart'],
];
export const guessIcon = (name: string): IconId => HINTS.find(([re]) => re.test(name))?.[1] ?? 'star';

/** How `n` buttons fit a small box best: the size of one and how many in a row. */
export function tiles(n: number, w: number, h: number, gap = 6, max = 56): { size: number; cols: number } {
  let best = { size: 0, cols: 1 };
  for (let cols = 1; cols <= Math.max(1, n); cols++) {
    const rows = Math.ceil(n / cols);
    const size = Math.floor(Math.min((w - gap * (cols - 1)) / cols, (h - gap * (rows - 1)) / rows));
    // more rows only for buttons that are clearly larger; `<=` keeps the widest row among equals
    if (size >= best.size * (cols > best.cols ? 0.87 : 1)) best = { size, cols };
  }
  // never below a comfortable target: the box scrolls instead
  const size = Math.min(max, Math.max(26, best.size));
  return { size, cols: best.size >= 26 ? best.cols : Math.max(1, Math.floor((w + gap) / (size + gap))) };
}

/** The gallery's sample: a year that starts patchy and gets better, with a week away in it. */
export function demoHabits(today: string): Habits {
  const t = dayNum(today);
  const from = t - 380;
  const make = (id: string, name: string, icon: IconId, days: number, care: number, streak: number, doneToday: boolean): Habit => {
    const h: Habit = { id, name, icon, plan: [{ from: keyOf(from), days }], marks: [], base: null };
    const salt = id.charCodeAt(1) * 31;
    for (let n = from; n < t; n++) {
      const back = t - n;
      const dice = (Math.imul((n + salt) ^ 0x5bd1, 2_654_435_761) >>> 0) % 100;
      const kept = back <= streak ? true : back === streak + 1 || (back > 131 && back < 139) ? false : dice < care * (0.55 + (0.45 * (n - from)) / 380);
      if (kept && dueOn(h, n)) h.marks.push(keyOf(n));
    }
    if (doneToday) h.marks.push(today);
    return h;
  };
  return {
    habits: [
      make('d1', 'Read', 'book', EVERY_DAY, 92, 23, true),
      make('d2', 'Walk outside', 'walk', EVERY_DAY, 80, 4, true),
      make('d3', 'Gym', 'gym', 0b0101010, 85, 32, false),
      make('d4', 'Stretch', 'leaf', EVERY_DAY, 60, 2, true),
      make('d5', 'Early night', 'sleep', EVERY_DAY, 74, 11, false),
    ],
  };
}
