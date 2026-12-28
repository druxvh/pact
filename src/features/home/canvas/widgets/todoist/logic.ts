import { dayKey } from '@/lib/dayClock';
import { type Ask, RemoteError } from '../../remote';
import { isRec, str } from '../hackernews/link';

/** Todoist's API v1, by its documentation (developer.todoist.com/api/v1). */
export type Task = {
  id: string;
  text: string;
  project: string;
  /** As people know it: 1 is the most urgent, 4 is none. (The API counts the other way round.) */
  p: 1 | 2 | 3 | 4;
  /** `2026-02-12`, `2026-02-12T09:00:00` (wherever one is) or `…Z` (one moment for everyone). */
  due: string | null;
  repeats: boolean;
  /** Todoist shows "* text" as a heading that can't be ticked. */
  fixed: boolean;
};
/** As many tasks as are kept. */
export const KEEP = 200;
export type Tasks = { list: Task[]; more: boolean };
export type Projects = Record<string, { name: string; colour: string }>;
export type Show = 'today' | 'all';

const API = 'https://api.todoist.com/api/v1';
const PAGE = 200;
const ID = /^[A-Za-z0-9_-]{1,40}$/;
const DUE = /^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z?)?$/;
const isDue = (v: unknown): v is string => typeof v === 'string' && DUE.test(v) && !Number.isNaN(whenOf(v).getTime());

export const taskUrl = (id: string): string => `https://app.todoist.com/app/task/${encodeURIComponent(id)}`;
const auth = (key: string) => ({ Authorization: `Bearer ${key}` });

/** Tasks may hold a little Markdown; here they are plain words. */
export const plain = (text: string): string =>
  text
    .replace(/!?\[([^\]]*)\]\([^)\s]*\)/g, '$1')
    .replace(/(\*\*|__|~~|`)(.+?)\1/g, '$2')
    .replace(/(^|\s)[*_](\S(?:.*?\S)?)[*_](?=\s|$)/g, '$1$2')
    .trim();

export function readTask(raw: unknown): Task | null {
  if (!isRec(raw) || typeof raw.id !== 'string' || !ID.test(raw.id) || raw.checked === true || raw.is_deleted === true) return null;
  const content = str(raw.content, 500);
  const fixed = content.startsWith('* ');
  const text = plain(fixed ? content.slice(2) : content).slice(0, 300);
  if (!text) return null;
  const due = isRec(raw.due) ? raw.due : null;
  const p = raw.priority;
  return {
    id: raw.id,
    text,
    project: typeof raw.project_id === 'string' && ID.test(raw.project_id) ? raw.project_id : '',
    p: p === 4 ? 1 : p === 3 ? 2 : p === 2 ? 3 : 4,
    due: isDue(due?.date) ? due.date : null,
    repeats: due?.is_recurring === true,
    fixed,
  };
}

/** One page after another, by the cursor each one ends with; `pages` is where patience ends. */
async function pages(ask: Ask, url: string, key: string, most: number): Promise<{ rows: unknown[]; more: boolean }> {
  const rows: unknown[] = [];
  let cursor: string | null = null;
  for (let i = 0; i < most; i++) {
    const page: unknown = await ask(`${url}${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`, { headers: auth(key) });
    if (!isRec(page) || !Array.isArray(page.results)) throw new RemoteError('failed');
    rows.push(...page.results);
    cursor = typeof page.next_cursor === 'string' && page.next_cursor ? page.next_cursor : null;
    if (!cursor) break;
  }
  return { rows, more: cursor !== null };
}

export async function loadTasks(ask: Ask, key: string, show: Show): Promise<Tasks> {
  const url = show === 'today' ? `${API}/tasks/filter?query=${encodeURIComponent('today | overdue')}&lang=en&limit=${PAGE}` : `${API}/tasks?limit=${PAGE}`;
  const { rows, more } = await pages(ask, url, key, 3);
  const byId = new Map(
    rows.flatMap((r) => {
      const t = readTask(r);
      return t ? [[t.id, t] as const] : [];
    }),
  );
  const list = sortTasks([...byId.values()]);
  return { list: list.slice(0, KEEP), more: more || list.length > KEEP };
}
export async function loadProjects(ask: Ask, key: string): Promise<Projects> {
  const { rows } = await pages(ask, `${API}/projects?limit=${PAGE}`, key, 3);
  const out: Projects = {};
  for (const r of rows) {
    if (!isRec(r) || typeof r.id !== 'string' || !ID.test(r.id)) continue;
    out[r.id] = { name: str(r.name, 60), colour: str(r.color, 30) };
  }
  return out;
}

const isTask = (t: unknown): t is Task =>
  isRec(t) &&
  typeof t.id === 'string' &&
  ID.test(t.id) &&
  typeof t.text === 'string' &&
  typeof t.project === 'string' &&
  [1, 2, 3, 4].includes(t.p as number) &&
  (t.due === null || isDue(t.due)) &&
  typeof t.repeats === 'boolean' &&
  typeof t.fixed === 'boolean';
export const isTasks = (v: unknown): v is Tasks =>
  isRec(v) && typeof v.more === 'boolean' && Array.isArray(v.list) && v.list.length <= KEEP && v.list.every(isTask);
export const isProjects = (v: unknown): v is Projects =>
  isRec(v) && Object.values(v).every((p) => isRec(p) && typeof p.name === 'string' && typeof p.colour === 'string');

// ── writing ──────────────────────────────────────────────────────────────────

/**
 * Sends one change, once. An answer that can't be read after Todoist has said yes still means yes (closing a task answers with nothing at all); every
 * other trouble is thrown, and nobody here sends it again: Todoist has no way to tell a repeated request from a second wish.
 */
export async function send(ask: Ask, key: string, path: string, body?: Record<string, unknown>): Promise<unknown> {
  if (navigator.onLine === false) throw new RemoteError('offline');
  try {
    return await ask<unknown>(`${API}${path}`, {
      method: 'POST',
      headers: { ...auth(key), ...(body ? { 'Content-Type': 'application/json' } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
  } catch (e) {
    // the connection went after the change had left: it may have arrived
    if (e instanceof RemoteError) throw e.problem === 'offline' ? new RemoteError('failed') : e;
    return undefined;
  }
}
export const closeTask = (ask: Ask, key: string, id: string) => send(ask, key, `/tasks/${encodeURIComponent(id)}/close`);
export const reopenTask = (ask: Ask, key: string, id: string) => send(ask, key, `/tasks/${encodeURIComponent(id)}/reopen`);
/** Was a repeating task given another date since the list was read (done on the phone, in another tab)? Closing it again would skip that date. */
export async function movedOn(ask: Ask, key: string, t: Task): Promise<boolean> {
  const now = readTask(await ask<unknown>(`${API}/tasks/${encodeURIComponent(t.id)}`, { headers: auth(key) }));
  return now !== null && now.due !== t.due;
}
/** Todoist reads the date, the #project, the @label and p1 … p4 out of the words itself. */
export const quickAdd = async (ask: Ask, key: string, text: string): Promise<Task | null> => readTask(await send(ask, key, '/tasks/quick', { text }));

/** Nothing reached Todoist, or it said no: safe to try again. Otherwise nobody knows whether it was done. */
export const surelyNot = (e: unknown): boolean => e instanceof RemoteError && e.problem !== 'failed';

// ── days ─────────────────────────────────────────────────────────────────────

export function whenOf(due: string): Date {
  if (due.length === 10) {
    const [y, m, d] = due.split('-').map(Number) as [number, number, number];
    return new Date(y, m - 1, d);
  }
  return new Date(due); // without a Z this is local time, as Todoist means it
}
export const dueDay = (due: string): string => dayKey(whenOf(due));

/** The one that comes first is first: by day, then the timed ones, then by priority. */
export function sortTasks(list: Task[]): Task[] {
  const rank = (t: Task) => (t.due ? dueDay(t.due) : '9999-99-99');
  const time = (t: Task) => (t.due && t.due.length > 10 ? whenOf(t.due).getTime() : Number.POSITIVE_INFINITY);
  const by = (a: number, b: number) => (a === b ? 0 : a < b ? -1 : 1);
  return list
    .map((t, i) => ({ t, i, day: rank(t), time: time(t) }))
    .sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : 0) || by(a.time, b.time) || a.t.p - b.t.p || a.i - b.i)
    .map((x) => x.t);
}

export type Group = { key: string; label: string; late: boolean; tasks: Task[] };
const DAY = 86_400_000;
/** Whole days between two day keys (UTC noon to noon, so a change of the clocks can't bend it). */
export const daysBetween = (from: string, to: string): number => Math.round((Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / DAY);

export function groupTasks(list: Task[], today: string, locale?: string): Group[] {
  const groups = new Map<string, Group>();
  for (const t of sortTasks(list)) {
    const day = t.due && dueDay(t.due);
    const n = day ? daysBetween(today, day) : null;
    const [key, label] =
      day === null || n === null
        ? ['none', 'No date']
        : n < 0
          ? ['late', 'Overdue']
          : n === 0
            ? ['today', 'Today']
            : n === 1
              ? ['tomorrow', 'Tomorrow']
              : n < 7
                ? [day, new Intl.DateTimeFormat(locale, { weekday: 'long' }).format(whenOf(day))]
                : ['later', 'Later'];
    let g = groups.get(key);
    if (!g) {
      g = { key, label, late: key === 'late', tasks: [] };
      groups.set(key, g);
    }
    g.tasks.push(t);
  }
  return [...groups.values()];
}
/** What the group's heading leaves open: the hour, or for late and faraway ones the day. */
export function dueText(t: Task, group: string, today: string, time: (ms: number) => string, locale?: string): string {
  if (!t.due) return '';
  const at = whenOf(t.due);
  if (group === 'late') {
    const n = -daysBetween(today, dueDay(t.due));
    return n === 1 ? 'Yesterday' : n < 7 ? `${n} days ago` : new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short' }).format(at);
  }
  if (group === 'later') return new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short' }).format(at);
  return t.due.length > 10 ? time(at.getTime()) : '';
}

/** Does a task just added belong in this view? */
export const belongs = (t: Task, show: Show, today: string): boolean => show === 'all' || (t.due !== null && dueDay(t.due) <= today);
/** A repeating task comes back with the same id and its next date, so a tick is remembered for the one date only. */
export const tickKey = (t: Task): string => `${t.id}@${t.due ?? ''}`;

/** Todoist's palette, by its own names. A name it adds later is shown in its default, charcoal, as the documentation asks. */
const COLOURS: Record<string, string> = {
  berry_red: '#b8255f',
  light_blue: '#6988a4',
  red: '#dc4c3e',
  blue: '#4180ff',
  orange: '#c77100',
  grape: '#692ec2',
  yellow: '#b29104',
  violet: '#ca3fee',
  olive_green: '#949c31',
  lavender: '#a4698c',
  lime_green: '#65a33a',
  magenta: '#e05095',
  green: '#369307',
  salmon: '#c9766f',
  mint_green: '#42a393',
  charcoal: '#808080',
  teal: '#148fad',
  grey: '#999999',
  sky_blue: '#319dc0',
  taupe: '#8f7a69',
};
export const colourOf = (name: string): string => (Object.hasOwn(COLOURS, name) ? COLOURS[name] : undefined) ?? '#808080';

// ── fitting ──────────────────────────────────────────────────────────────────

export type Plan = {
  heads: boolean;
  /** Two tasks side by side, in a low and wide box. */
  pair: boolean;
  rowH: number;
  /** The day and the project go under the words instead of beside them. */
  under: boolean;
  /** The project's name stands beside its dot. */
  named: boolean;
  size: number;
};
export const NEW_H = 34;
export const HEAD_H = 22;
/** Few tasks in a big box get airy rows; many get tight ones and the list scrolls. */
export function planFor(w: number, h: number, tasks: number, groups: number): Plan {
  const heads = h >= 170;
  const pair = !heads && w >= 520 && tasks > 2;
  const room = h - NEW_H - (heads ? groups * HEAD_H : 0);
  const each = room / Math.max(1, pair ? Math.ceil(tasks / 2) : tasks);
  const under = w < 250 && each >= 40;
  const rowH = Math.round(Math.min(w >= 400 || under ? 44 : 36, Math.max(pair ? 24 : 28, each)));
  return { heads, pair, rowH, under, named: under || (w >= 340 && !pair), size: rowH >= 38 && w >= 400 ? 15 : 13 };
}

// ── the gallery ──────────────────────────────────────────────────────────────

export const DEMO_PROJECTS: Projects = {
  home: { name: 'Home', colour: 'green' },
  work: { name: 'Work', colour: 'blue' },
  me: { name: 'Me', colour: 'grape' },
};
export function demoTasks(now: Date): Tasks {
  const day = (n: number, at = '') => dayKey(new Date(now.getFullYear(), now.getMonth(), now.getDate() + n)) + at;
  const t = (id: string, text: string, project: string, p: Task['p'], due: string | null, repeats = false): Task => ({
    id,
    text,
    project,
    p,
    due,
    repeats,
    fixed: false,
  });
  return {
    more: false,
    list: [
      t('a', 'Send the invoice to Marta', 'work', 1, day(-1)),
      t('b', 'Call the dentist', 'me', 4, day(0, 'T09:30:00')),
      t('c', 'Review the launch plan', 'work', 2, day(0, 'T14:00:00')),
      t('d', 'Water the plants', 'home', 4, day(0), true),
      t('e', 'Book train tickets', 'me', 3, day(0)),
      t('f', 'Buy oat milk and bread', 'home', 4, day(0)),
    ],
  };
}
