/**
 * The arithmetic behind the dashboard, kept out of the components so each rule is a tested function: number formats, axis ticks, deltas,
 * weekly retention cohorts, grouping features, ranking a value's share. Dates are `YYYY-MM-DD` strings in UTC, like the server's days.
 */
import type { BreakdownRow, CohortRow, DayRow } from './types';

const NUMBER = new Intl.NumberFormat('en');

/** 1,284 in full up to 9,999; then 12.9K, 4.2M. */
export function compact(n: number): string {
  if (!Number.isFinite(n)) return '—';
  const a = Math.abs(n);
  if (a < 10_000) return NUMBER.format(Math.round(n));
  if (Math.round(a / 1000) < 1000) return `${trim(n / 1000)}K`; // (999,999 is 1M, not "1000K")
  if (Math.round(a / 1_000_000) < 1000) return `${trim(n / 1_000_000)}M`;
  return `${trim(n / 1_000_000_000)}B`;
}
const trim = (v: number) => (Math.abs(v) >= 100 ? v.toFixed(0) : v.toFixed(1)).replace(/\.0$/, '');
export const full = (n: number): string => NUMBER.format(Math.round(Number.isFinite(n) ? n : 0));

/** The top of an axis: the smallest "nice" number (1, 2, 2.5, 3, 4, 5, 6, 8, 10 × a power of ten) at or above `max` (at least 4, so a tiny chart doesn't zoom in on noise). */
export function niceMax(max: number): number {
  const m = Math.max(4, Number.isFinite(max) ? max : 0);
  const pow = 10 ** Math.floor(Math.log10(m));
  for (const step of [1, 1.2, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10]) if (step * pow >= m) return step * pow;
  return 10 * pow;
}

/** Three gridlines: 0, half, top — each a whole number. */
export const axisTicks = (top: number): number[] => [0, Math.round(top / 2), top];

export const percent = (part: number, whole: number): number | null => (whole > 0 ? (part / whole) * 100 : null);
export const pct = (v: number | null, digits = 0): string => (v === null ? '—' : `${v.toFixed(digits)}%`);

const UTC = (iso: string): Date => new Date(`${iso}T00:00:00Z`);
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/** `2026-11-17` → `17 Nov`. */
export function shortDate(iso: string): string {
  const d = UTC(iso);
  return Number.isNaN(d.getTime()) ? iso : `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`;
}
/** `2026-11-17` → `Tue 17 Nov`. */
export function longDate(iso: string): string {
  const d = UTC(iso);
  return Number.isNaN(d.getTime()) ? iso : `${WEEKDAYS[d.getUTCDay()]} ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`;
}

/** The Monday of `iso`'s week (UTC). */
export function weekStart(iso: string): string {
  const d = UTC(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const back = (d.getUTCDay() + 6) % 7;
  d.setUTCDate(d.getUTCDate() - back);
  return d.toISOString().slice(0, 10);
}

/** Change from `prev` to `cur`: the difference and, when there was something before, the percentage. */
export function delta(cur: number, prev: number): { abs: number; pct: number | null } {
  return { abs: cur - prev, pct: prev > 0 ? ((cur - prev) / prev) * 100 : null };
}

// ── retention ────────────────────────────────────────────────────────────────

/** A retention rate with its working: `got` of `of` installs came back; `pct` is null until some cohort is old enough to know. */
export type Rate = { got: number; of: number; pct: number | null };
const rate = (got: number, of: number): Rate => ({ got, of, pct: percent(got, of) });

type RetentionKey = 'd1' | 'd7' | 'd30';
const KEYS: RetentionKey[] = ['d1', 'd7', 'd30'];

/** All cohorts together: for each of D1 / D7 / D30 only the cohorts old enough to know count (a cohort with no number yet is left out of both sides). */
export function overallRetention(rows: readonly CohortRow[]): Record<RetentionKey, Rate> {
  const out = { d1: rate(0, 0), d7: rate(0, 0), d30: rate(0, 0) };
  for (const k of KEYS) {
    let got = 0;
    let of = 0;
    for (const r of rows) {
      const v = r[k];
      if (v === null) continue;
      got += v;
      of += r.size;
    }
    out[k] = rate(got, of);
  }
  return out;
}

export type WeekCohort = { week: string; size: number } & Record<RetentionKey, Rate>;

/** Cohorts by week (Monday-first, newest first): a day's cohort of three installs says little; a week's says something. */
export function weeklyCohorts(rows: readonly CohortRow[]): WeekCohort[] {
  const weeks = new Map<string, CohortRow[]>();
  for (const r of rows) {
    if (!r.day) continue;
    const w = weekStart(r.day);
    weeks.set(w, [...(weeks.get(w) ?? []), r]);
  }
  return [...weeks.entries()]
    .sort((a, b) => b[0].localeCompare(a[0]))
    .map(([week, list]) => ({ week, size: list.reduce((n, r) => n + r.size, 0), ...overallRetention(list) }));
}

// ── features ─────────────────────────────────────────────────────────────────

/** Events grouped the way the owner thinks about them (busiest first inside a group); groups with nothing in them are left out. */
export function groupBy<T extends { name: string }>(
  rows: readonly T[],
  groupOf: (name: string) => string,
  order: readonly string[],
): Array<{ group: string; rows: T[] }> {
  const by = new Map<string, T[]>();
  for (const r of rows) by.set(groupOf(r.name), [...(by.get(groupOf(r.name)) ?? []), r]);
  return order.filter((g) => by.has(g)).map((g) => ({ group: g, rows: by.get(g) as T[] }));
}

export type Share = { key: string; events: number; users: number; share: number };

/** One event's values, biggest first, each with its share of the event's total. */
export function distribution(breakdown: readonly BreakdownRow[], name: string): Share[] {
  const rows = breakdown.filter((b) => b.name === name);
  const total = rows.reduce((n, r) => n + r.events, 0);
  return rows
    .map((r) => ({ key: r.key, events: r.events, users: r.users, share: total > 0 ? (r.events / total) * 100 : 0 }))
    .sort((a, b) => b.events - a.events || a.key.localeCompare(b.key));
}

/** The latest value of a series and the one before it (for a "vs yesterday" delta). Today is partial, so the comparison is made with the day before the last complete one only when asked. */
export function lastTwo(series: readonly DayRow[], pick: (d: DayRow) => number): { cur: number; prev: number } {
  const cur = series.at(-1);
  const prev = series.at(-2);
  return { cur: cur ? pick(cur) : 0, prev: prev ? pick(prev) : 0 };
}

export const stickiness = (dau: number, mau: number): number | null => percent(dau, mau);

/** Does this overview hold any activity at all? (A brand-new project, or one where the SQL isn't applied yet, shows nothing.) */
export const isEmptyOverview = (o: { totals: { storedEvents: number; accounts: number; installsEver: number }; series: readonly DayRow[] }): boolean =>
  o.totals.storedEvents === 0 && o.totals.installsEver === 0 && o.series.every((d) => d.events === 0 && d.dau === 0);
