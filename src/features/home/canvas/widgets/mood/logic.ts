import { dayNum, isDay, keyOf, monthOf, weekdayOf } from '../habits/days';

/** 1 = rough … 5 = great. */
export type MoodId = 1 | 2 | 3 | 4 | 5;
/** Best first, as they are offered. */
export const MOODS: readonly MoodId[] = [5, 4, 3, 2, 1];
export const MOOD_NAME: Record<MoodId, string> = { 5: 'Great', 4: 'Good', 3: 'Okay', 2: 'Low', 1: 'Rough' };
export const MAX_NOTE = 120;
/** A little over two years. */
const KEEP_DAYS = 760;
/** Of the 200 kB a widget may keep: past this the oldest days go, rather than nothing being saved at all. */
const MAX_CHARS = 180_000;

export type Entry = { mood: MoodId; note: string };
export type Moods = { days: Record<string, Entry> };

const isMood = (v: unknown): v is MoodId => typeof v === 'number' && Number.isInteger(v) && v >= 1 && v <= 5;
/** One line. (Not trimmed: it is cleaned while it is being typed.) */
const oneLine = (v: unknown): string => (typeof v === 'string' ? v.replace(/[\r\n\t]+/g, ' ').slice(0, MAX_NOTE) : '');

export function clean(raw: unknown): Moods {
  const days = raw && typeof raw === 'object' && 'days' in raw ? raw.days : null;
  if (!days || typeof days !== 'object' || Array.isArray(days)) return { days: {} };
  const kept = Object.entries(days)
    .flatMap(
      ([day, e]): Array<[string, Entry]> =>
        isDay(day) && e && typeof e === 'object' && isMood((e as Entry).mood) ? [[day, { mood: (e as Entry).mood, note: oneLine((e as Entry).note) }]] : [],
    )
    .sort(([a], [b]) => (a < b ? 1 : -1))
    .slice(0, KEEP_DAYS);
  let chars = 0;
  const fit = kept.filter(([, e]) => {
    chars += JSON.stringify(e).length + 14;
    return chars <= MAX_CHARS;
  });
  return { days: Object.fromEntries(fit.reverse()) };
}

export const setMood = (s: Moods, day: string, mood: MoodId): Moods => clean({ days: { ...s.days, [day]: { mood, note: s.days[day]?.note ?? '' } } });
export const setNote = (s: Moods, day: string, note: string): Moods => {
  const e = s.days[day];
  return e ? clean({ days: { ...s.days, [day]: { ...e, note } } }) : s;
};
export const clearDay = (s: Moods, day: string): Moods => ({ days: Object.fromEntries(Object.entries(s.days).filter(([d]) => d !== day)) });

export type Summary = { total: number; counts: Record<MoodId, number>; most: MoodId | null };
/** A month (`YYYY-MM`) counted. Of moods that are level, the one had last is the one named. */
export function summary(s: Moods, month: string): Summary {
  const counts: Summary['counts'] = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
  const last: Partial<Record<MoodId, string>> = {};
  let total = 0;
  for (const [day, { mood }] of Object.entries(s.days)) {
    if (!day.startsWith(month)) continue;
    total++;
    counts[mood]++;
    if (day > (last[mood] ?? '')) last[mood] = day;
  }
  const most = total ? MOODS.reduce((a, b) => (counts[b] > counts[a] || (counts[b] === counts[a] && (last[b] ?? '') > (last[a] ?? '')) ? b : a)) : null;
  return { total, counts, most };
}

/** The month `today` is in, as weeks of day numbers; null outside it. */
export function monthGrid(today: number, weekStart: number): Array<Array<number | null>> {
  const month = monthOf(today);
  const first = dayNum(`${month}-01`);
  const out: Array<Array<number | null>> = [];
  for (let n = first - ((weekdayOf(first) - weekStart + 7) % 7); n < first || monthOf(n) === month; n += 7)
    out.push(Array.from({ length: 7 }, (_, i) => (monthOf(n + i) === month ? n + i : null)));
  return out;
}

const DEMO_NOTES = ['Long walk by the river', 'Finished the big thing', 'Dinner with old friends', 'Slept badly'];
/** The gallery's sample: moods that drift rather than jump. */
export function demoMoods(today: string): Moods {
  const t = dayNum(today);
  const days: Moods['days'] = {};
  for (let n = t - 380; n <= t; n++) {
    const dice = (Math.imul(n ^ 0x3c6f, 2_654_435_761) >>> 0) / 2 ** 32;
    if (n < t && dice > 0.94) continue;
    const back = t - n;
    const drift = 3.4 + 0.9 * Math.cos(back / 24) + 0.5 * Math.sin(back / 5.3) + (weekdayOf(n) % 6 === 0 ? 0.4 : 0);
    const mood = Math.min(5, Math.max(1, Math.round(drift + (dice - 0.47) * 2.2))) as MoodId;
    days[keyOf(n)] = { mood, note: n % 9 === 0 ? (DEMO_NOTES[n % 4] as string) : '' };
  }
  days[today] = { mood: 4, note: 'Finished the big thing' };
  return { days };
}
