import type { Task } from '@/features/kanban/store';

/** Days are `YYYY-MM-DD` keys counted in UTC, where every day has 24 hours: no clock change can skip or repeat one. */
const DAY = 86_400_000;
const pad = (n: number, len = 2) => String(n).padStart(len, '0');

export const toUtc = (key: string): Date => new Date(`${key}T00:00:00Z`);
const fromUtc = (d: Date): string => `${pad(d.getUTCFullYear(), 4)}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
export const addDays = (key: string, n: number): string => fromUtc(new Date(toUtc(key).getTime() + n * DAY));
export const monthOf = (key: string): string => key.slice(0, 7);
/** 0 = Sunday. */
export const weekday = (key: string): number => toUtc(key).getUTCDay();
export const daysBetween = (a: string, b: string): number => Math.round((toUtc(b).getTime() - toUtc(a).getTime()) / DAY);

/** The same day `n` months on, or the last day of a shorter month (31 January → 28 February). */
export function addMonths(key: string, n: number): string {
  const d = toUtc(key);
  const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + n + 1, 0));
  return `${pad(last.getUTCFullYear(), 4)}-${pad(last.getUTCMonth() + 1)}-${pad(Math.min(d.getUTCDate(), last.getUTCDate()))}`;
}

export const weekStart = (key: string, start: number): string => addDays(key, -((weekday(key) - start + 7) % 7));
export const weekOf = (key: string, start: number): string[] => Array.from({ length: 7 }, (_, i) => addDays(weekStart(key, start), i));

/** Six weeks round the month of `key`, always six, so the grid never changes its height from month to month. */
export function monthGrid(key: string, start: number): string[][] {
  const first = weekStart(`${monthOf(key)}-01`, start);
  return Array.from({ length: 6 }, (_, r) => Array.from({ length: 7 }, (_, c) => addDays(first, r * 7 + c)));
}

/** ISO 8601: week 1 holds the year's first Thursday. */
export function isoWeek(key: string): number {
  const thursday = addDays(weekStart(key, 1), 3);
  return 1 + Math.floor(daysBetween(`${thursday.slice(0, 4)}-01-01`, thursday) / 7);
}
/** The number of a row of the grid, whichever day it starts on: the week its Thursday is in. */
export const rowWeek = (row: readonly string[]): number => isoWeek(row.find((d) => weekday(d) === 4) ?? row[0] ?? '1970-01-01');

const RANK = { high: 0, medium: 1, low: 2, none: 3 };
/** Unfinished tasks by the day they are due, most important first. */
export function dueByDay(tasks: readonly Task[]): Map<string, Task[]> {
  const out = new Map<string, Task[]>();
  for (const t of tasks) {
    if (!t.due || t.columnId === 'done') continue;
    const day = out.get(t.due);
    if (day) day.push(t);
    else out.set(t.due, [t]);
  }
  for (const day of out.values()) day.sort((a, b) => RANK[a.priority] - RANK[b.priority] || a.order - b.order);
  return out;
}

/** The next `limit` tasks: today and on, then what is overdue, the most recent first. */
export const upcoming = (due: ReadonlyMap<string, Task[]>, today: string, limit: number): Task[] => {
  const days = [...due.keys()].sort();
  const ahead = days.filter((d) => d >= today);
  const late = days.filter((d) => d < today).reverse();
  return [...ahead, ...late].flatMap((d) => due.get(d) ?? []).slice(0, Math.max(0, limit));
};

/** Where an arrow (or Home, End, Page Up, Page Down) leads from a day; null for any other key. */
export function keyTo(key: string, from: string, start: number): string | null {
  switch (key) {
    case 'ArrowLeft':
      return addDays(from, -1);
    case 'ArrowRight':
      return addDays(from, 1);
    case 'ArrowUp':
      return addDays(from, -7);
    case 'ArrowDown':
      return addDays(from, 7);
    case 'Home':
      return weekStart(from, start);
    case 'End':
      return addDays(weekStart(from, start), 6);
    case 'PageUp':
      return addMonths(from, -1);
    case 'PageDown':
      return addMonths(from, 1);
    default:
      return null;
  }
}

/** "Today", "Tomorrow", "In 5 days", "3 days ago". */
export function distance(today: string, key: string): string {
  const n = daysBetween(today, key);
  if (n === 0) return 'Today';
  if (n === 1) return 'Tomorrow';
  if (n === -1) return 'Yesterday';
  return n > 0 ? `In ${n} days` : `${-n} days ago`;
}
