import type { Ask } from '../../remote';
import { count, isRec, str, webLink } from './link';

export type Story = {
  id: number;
  title: string;
  /** Where it leads; null for a question or a discussion, which lives on Hacker News itself. */
  url: string | null;
  points: number;
  comments: number;
  /** ms */
  at: number;
};
export const LISTS = ['top', 'new', 'best', 'ask', 'show'] as const;
export type List = (typeof LISTS)[number];
export const MAX = 20;

const API = 'https://hacker-news.firebaseio.com/v0';
const SITE = 'https://news.ycombinator.com';
export const talkUrl = (id: number): string => `${SITE}/item?id=${id}`;
export const listUrl = (list: List): string => `${SITE}/${{ top: 'news', new: 'newest', best: 'best', ask: 'ask', show: 'show' }[list]}`;

/** Asked in steps, so that a drag of the widget's edge doesn't ask for 7, 8 and 9 stories. */
export const batchFor = (fit: number): number => (fit <= 5 ? 5 : fit <= 10 ? 10 : MAX);

export function readStory(raw: unknown): Story | null {
  if (!isRec(raw) || raw.deleted === true || raw.dead === true) return null;
  const title = str(raw.title, 200);
  if (!Number.isSafeInteger(raw.id) || (raw.id as number) <= 0 || !title) return null;
  return { id: raw.id as number, title, url: webLink(raw.url), points: count(raw.score), comments: count(raw.descendants), at: count(raw.time) * 1000 };
}
export const isStories = (v: unknown): v is Story[] =>
  Array.isArray(v) &&
  v.length <= MAX &&
  v.every(
    (s) =>
      isRec(s) &&
      Number.isSafeInteger(s.id) &&
      typeof s.title === 'string' &&
      (s.url === null || webLink(s.url) !== null) &&
      [s.points, s.comments, s.at].every((n) => typeof n === 'number' && Number.isFinite(n)),
  );

/** The list, then its first `n` stories, four at a time. A story or two that can't be had are left out; most of them missing is a failure (the answer is kept for a while). */
export async function loadStories(ask: Ask, list: List, n: number): Promise<Story[]> {
  const raw = await ask<unknown>(`${API}/${list}stories.json`);
  const ids = (Array.isArray(raw) ? raw : []).filter((i): i is number => Number.isSafeInteger(i) && i > 0).slice(0, n);
  const out: Array<Story | null> = ids.map(() => null);
  let next = 0;
  let trouble: unknown = null;
  let lost = 0;
  const lane = async () => {
    while (next < ids.length) {
      const i = next++;
      try {
        out[i] = readStory(await ask<unknown>(`${API}/item/${ids[i]}.json`));
      } catch (e) {
        trouble = e;
        lost++;
      }
    }
  };
  await Promise.all([lane(), lane(), lane(), lane()]);
  const got = out.filter((s): s is Story => s !== null);
  if (trouble && (!got.length || lost > ids.length / 2)) throw trouble;
  return got;
}

/** Hosts where the first part of the path says who it is. */
const SHARED = new Set(['github.com', 'gitlab.com', 'codeberg.org', 'medium.com', 'x.com', 'twitter.com', 'bsky.app']);
export function siteOf(url: string | null): string {
  if (!url) return 'news.ycombinator.com';
  const u = new URL(url);
  const host = u.hostname.replace(/^www\./, '');
  const first = u.pathname.split('/')[1];
  return SHARED.has(host) && first && first.length < 24 ? `${host}/${first}` : host;
}

// ── what was read ────────────────────────────────────────────────────────────

const MAX_READ = 300;
export type Read = { read: number[] };
export const cleanRead = (raw: unknown): Read => ({
  read: isRec(raw) && Array.isArray(raw.read) ? [...new Set(raw.read.filter((n): n is number => Number.isSafeInteger(n) && n > 0))].slice(-MAX_READ) : [],
});
/** Newest last, so the oldest fall off. */
export const markRead = (d: Read, id: number): Read => ({ read: [...d.read.filter((x) => x !== id), id].slice(-MAX_READ) });

// ── fitting ──────────────────────────────────────────────────────────────────

export type Plan = {
  cols: 1 | 2;
  colW: number;
  /** Rows in each column. */
  rows: [number, number];
  rowH: number;
  /** Lines a title may take. */
  lines: 1 | 2;
  /** The column of points, with its arrow. */
  points: boolean;
  /** Height of the first story when it leads the page; 0 = it is a row like the others. */
  lead: number;
  fit: number;
};
export const GAP = 32;
export function planFor(w: number, h: number): Plan {
  const cols = w >= 560 ? 2 : 1;
  const colW = cols === 2 ? (w - GAP) / 2 : w;
  const points = colW >= 250;
  const min = colW >= 390 ? 42 : 54;
  const lead = colW >= 250 && h >= (cols === 2 ? 260 : 420) ? Math.round(Math.min(230, h * 0.38)) : 0;
  const room = h - lead;
  const most = lead ? MAX - 1 : MAX;
  // the second column is a full one; under the lead there are fewer
  let rowsRight = Math.max(1, Math.floor(h / min));
  if (cols === 1) {
    const rows = Math.min(most, Math.max(1, Math.floor(room / min)));
    const rowH = Math.min(min * 1.7, room / rows);
    return { cols, colW, rows: [rows, 0], rowH, lines: rowH >= 54 ? 2 : 1, points, lead, fit: rows + (lead ? 1 : 0) };
  }
  let left = lead ? Math.max(1, Math.floor(rowsRight * (room / h))) : rowsRight;
  while (left + rowsRight > most) {
    rowsRight--;
    left = lead ? Math.max(1, Math.floor(rowsRight * (room / h))) : rowsRight;
  }
  const rowH = Math.min(min * 1.7, h / rowsRight);
  return {
    cols,
    colW,
    rows: [left, rowsRight],
    rowH,
    lines: rowH >= 54 ? 2 : 1,
    points,
    lead: lead && h - left * rowH,
    fit: left + rowsRight + (lead ? 1 : 0),
  };
}

// ── the gallery ──────────────────────────────────────────────────────────────

const DEMO: ReadonlyArray<[title: string, site: string | null, points: number, comments: number, hours: number]> = [
  ['A tiny spreadsheet that fits in one kilobyte', 'https://small.example', 612, 148, 3],
  ['Why bridges hum when the wind is right', 'https://structures.example', 387, 92, 5],
  ['Show HN: I rebuilt my first computer from memory', 'https://github.com/someone/first', 274, 61, 2],
  ['The library that lends out telescopes', 'https://nightsky.example', 231, 47, 7],
  ['Ask HN: What did you automate and then regret?', null, 198, 326, 6],
  ['Sorting a million numbers on a pocket calculator', 'https://numbers.example', 176, 38, 4],
  ['How maps lie, politely', 'https://atlas.example', 164, 55, 9],
  ['Writing a compiler on a long train ride', 'https://notes.example', 152, 29, 8],
  ['The quiet return of the public payphone', 'https://city.example', 139, 84, 11],
  ['What a whale fall leaves behind', 'https://ocean.example', 121, 17, 10],
  ['Fonts designed to be read at 100 km/h', 'https://signs.example', 118, 43, 12],
  ['A clock that only shows the interesting minutes', 'https://clocks.example', 104, 22, 5],
  ['Notes on running a server from a bicycle', 'https://pedal.example', 97, 35, 13],
  ['The mathematics of a good queue', 'https://waiting.example', 91, 19, 14],
  ['Repairing a synthesizer with a pencil', 'https://repair.example', 86, 12, 9],
  ['Why old paper smells like vanilla', 'https://books.example', 79, 31, 15],
  ['Teaching a drone to land on a leaf', 'https://robots.example', 73, 14, 16],
  ['Ask HN: Best technical book you reread?', null, 68, 157, 12],
  ['The island with its own time zone', 'https://islands.example', 61, 26, 18],
  ['Plain text calendars, thirty years on', 'https://plain.example', 57, 20, 17],
];
export const demoStories = (now: number): Story[] =>
  DEMO.map(([title, url, points, comments, hours], i) => ({ id: i + 1, title, url, points, comments, at: now - hours * 3_600_000 }));
