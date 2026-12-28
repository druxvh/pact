/** The arithmetic behind the classic widgets on the custom Home, where a box can have any size: what fits, and what each history shows. */
import { addDays, type FocusEntry } from '@/features/home/widgets/mainFocus';

export const clamp = (min: number, n: number, max: number): number => Math.max(min, Math.min(max, n));

const noon = (day: string): Date => {
  const [y = 1970, m = 1, d = 1] = day.split('-').map(Number);
  const at = new Date(2000, 0, 1, 12);
  at.setFullYear(y, m - 1, d); // (the constructor would read a year below 100 as 19xx)
  return at;
};

// ── main focus ───────────────────────────────────────────────────────────────

export type FocusDay = { day: string; letter: string; state: 'done' | 'open' | 'none'; text: string };
/** The last `n` days, oldest first, ending with `today`. */
export function focusDays(entries: readonly FocusEntry[], today: string, n: number): FocusDay[] {
  const by = new Map(entries.map((e) => [e.day, e]));
  return Array.from({ length: n }, (_, i) => {
    const day = addDays(today, i - n + 1);
    const e = by.get(day);
    return { day, letter: weekdayLetter(day), state: e ? (e.doneAt ? 'done' : 'open') : 'none', text: e?.text ?? '' };
  });
}
export const weekdayLetter = (day: string): string => noon(day).toLocaleDateString(undefined, { weekday: 'narrow' });

// ── today ────────────────────────────────────────────────────────────────────

/** How many rows fit under each other, and how tall each may be: rows breathe when there are few of them. */
export function rowsFor(room: number, count: number, columns: number, min = 28, max = 38): { rows: number; height: number } {
  const fit = Math.max(0, Math.floor(room / min));
  const rows = Math.min(fit, Math.ceil(count / Math.max(1, columns)));
  return { rows, height: rows ? clamp(min, Math.floor(room / rows), max) : min };
}

// ── focus ────────────────────────────────────────────────────────────────────

/** "1h 25m" in pieces, so the units can be set smaller than the digits. */
export function minuteParts(total: number): Array<[number, 'h' | 'm']> {
  const m = Math.max(0, Math.round(total));
  if (m < 60) return [[m, 'm']];
  return m % 60
    ? [
        [Math.floor(m / 60), 'h'],
        [m % 60, 'm'],
      ]
    : [[m / 60, 'h']];
}

// ── countdown ────────────────────────────────────────────────────────────────

/** "3 weeks, 4 days" for 25: said only when it is easier to grasp than the number (from two weeks to a year). */
export function inWeeks(days: number): string | null {
  const n = Math.abs(days);
  if (n < 14 || n > 366) return null;
  const [weeks, rest] = [Math.floor(n / 7), n % 7];
  return `${weeks} weeks${rest ? ` and ${rest} ${rest === 1 ? 'day' : 'days'}` : ''}`;
}

export type Dots = { cols: number; pitch: number };
/** The largest square pitch at which `n` dots fit in w × h, or null when they would be too small to count for anything. */
export function dotGrid(n: number, w: number, h: number, max = 22, min = 7): Dots | null {
  if (n < 1 || w <= 0 || h <= 0) return null;
  for (let pitch = max; pitch >= min; pitch--) {
    const cols = Math.floor(w / pitch);
    if (cols > 0 && Math.ceil(n / cols) * pitch <= h) return { cols, pitch };
  }
  return null;
}

/** "Fri, 25 Dec" this year, with the year otherwise. */
export function longDate(day: string, today: string): string {
  const sameYear = day.slice(0, 4) === today.slice(0, 4);
  return noon(day).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short', ...(sameYear ? null : { year: 'numeric' }) });
}

// ── now playing ──────────────────────────────────────────────────────────────

export type PlayerLayout = {
  /** The cover beside the words, or above them. */
  row: boolean;
  art: number;
  /** How far the record looks out from behind the cover. */
  peek: number;
  title: number;
  /** Room for the line that says who sees it. */
  sharing: boolean;
  /** The line "Playing · Spotify". */
  status: boolean;
};
export function playerLayout(w: number, h: number): PlayerLayout {
  if (w < h * 1.25) {
    const sharing = h >= 230;
    const status = h >= 118;
    const words = sharing ? 126 : status ? 78 : 57;
    const room = Math.min(h - words, 420);
    const art = Math.floor(Math.max(status ? 40 : 20, Math.min(room, w / 1.24)));
    return { row: false, art, peek: Math.round(art * 0.24), title: clamp(15, Math.round(w / 15), 26), sharing, status };
  }
  const sharing = h >= 118 && w >= 230;
  // the words keep at least 130px (100 in the smallest box); a record only where it isn't bought with their room
  const most = Math.max(36, w - (w < 200 ? 100 : 142));
  let art = Math.floor(Math.min(h, 460, w * 0.46, most));
  const peek = art >= 60 && w >= 300 ? Math.round(art * 0.3) : 0;
  if (art + peek > most) art = Math.floor(most / 1.3);
  // as large as a title of fifteen letters may be and still stand on one line
  const words = w - art - Math.round(peek ? art * 0.3 : 0) - 16;
  return { row: true, art, peek: peek && Math.round(art * 0.3), title: clamp(13, Math.round(Math.min(words / 8.2, h / 5)), 44), sharing, status: h >= 56 };
}
