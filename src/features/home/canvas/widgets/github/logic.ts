import { dayKey } from '@/lib/dayClock';
import { type Ask, RemoteError } from '../../remote';
import { count, isRec, pictureLink, shorten, str } from '../hackernews/link';

const KINDS = ['push', 'pr', 'merge', 'issue', 'review', 'comment', 'star', 'fork', 'create', 'release', 'delete', 'other'] as const;
export type Kind = (typeof KINDS)[number];
export type Act = {
  kind: Kind;
  /** "Pushed to", "Opened #12 in": what comes before the repository's name. */
  verb: string;
  repo: string;
  url: string;
  /** How many of the same in a row this stands for. */
  n: number;
  at: number;
};
export type Repo = { name: string; about: string; stars: number; lang: string; at: number };
export type Profile = {
  login: string;
  name: string;
  avatar: string | null;
  followers: number;
  repoCount: number;
  repos: Repo[];
  acts: Act[];
  /** When each public event happened (ms), newest first; the last hundred at most. */
  times: number[];
  /** There were more events than GitHub tells at once. */
  more: boolean;
};

const API = 'https://api.github.com';
const SITE = 'https://github.com';
/** (Accounts a company manages end in `_` and its short name.) */
const NAME = /^(?=.{1,39}$)[A-Za-z0-9](?:[A-Za-z0-9]|-(?=[A-Za-z0-9]))*(?:_[A-Za-z0-9]+)?$/;
const REPO = /^[\w.-]{1,100}\/[\w.-]{1,100}$/;
const MAX_ACTS = 30;
const MAX_REPOS = 20;

/** What people type or paste for a username: with an @, or the whole address of the page. null = GitHub has no such names, so it isn't asked. */
export function cleanUser(text: string): string | null {
  const name = text
    .trim()
    .replace(/^(?:https?:\/\/)?(?:www\.)?github\.com\//i, '')
    .replace(/^@/, '')
    .replace(/[/?#].*$/, '');
  return NAME.test(name) ? name : null;
}
export const userUrl = (login: string): string => `${SITE}/${login}`;
export const repoUrl = (login: string, name: string): string => `${SITE}/${login}/${name}`;

// ── reading ──────────────────────────────────────────────────────────────────

function sayAct(type: string, payload: Record<string, unknown>, repo: string): { kind: Kind; verb: string; path: string } | null {
  const action = str(payload.action, 30);
  const numberOf = (v: unknown) => (isRec(v) ? count(v.number) : 0);
  switch (type) {
    case 'PushEvent':
      return { kind: 'push', verb: 'Pushed to', path: '' };
    case 'PullRequestEvent': {
      const n = count(payload.number) || numberOf(payload.pull_request);
      const merged = action === 'merged' || (isRec(payload.pull_request) && payload.pull_request.merged === true);
      const verb = merged ? 'Merged' : action === 'opened' ? 'Opened' : action === 'reopened' ? 'Reopened' : action === 'closed' ? 'Closed' : 'Updated';
      return { kind: merged ? 'merge' : 'pr', verb: `${verb} ${n ? `#${n}` : 'a pull request'} in`, path: n ? `/pull/${n}` : '/pulls' };
    }
    case 'PullRequestReviewEvent':
    case 'PullRequestReviewCommentEvent': {
      const n = numberOf(payload.pull_request);
      return { kind: 'review', verb: `Reviewed ${n ? `#${n}` : 'a pull request'} in`, path: n ? `/pull/${n}` : '/pulls' };
    }
    case 'IssuesEvent': {
      const n = numberOf(payload.issue);
      const verb = action === 'opened' ? 'Opened' : action === 'closed' ? 'Closed' : action === 'reopened' ? 'Reopened' : 'Updated';
      return { kind: 'issue', verb: `${verb} ${n ? `#${n}` : 'an issue'} in`, path: n ? `/issues/${n}` : '/issues' };
    }
    case 'IssueCommentEvent': {
      const n = numberOf(payload.issue);
      return { kind: 'comment', verb: `Commented on ${n ? `#${n}` : 'an issue'} in`, path: n ? `/issues/${n}` : '/issues' };
    }
    case 'CommitCommentEvent':
      return { kind: 'comment', verb: 'Commented on a commit in', path: '' };
    case 'WatchEvent':
      return { kind: 'star', verb: 'Starred', path: '' };
    case 'ForkEvent':
      return { kind: 'fork', verb: 'Forked', path: '' };
    case 'ReleaseEvent': {
      const tag = isRec(payload.release) ? str(payload.release.tag_name, 250) : '';
      return { kind: 'release', verb: `Released ${shorten(tag, 40) || 'a version'} of`, path: tag ? `/releases/tag/${encodeURIComponent(tag)}` : '/releases' };
    }
    case 'CreateEvent':
      return payload.ref_type === 'repository'
        ? { kind: 'create', verb: 'Created', path: '' }
        : { kind: 'create', verb: payload.ref_type === 'tag' ? 'Tagged' : 'New branch in', path: '' };
    case 'DeleteEvent':
      return { kind: 'delete', verb: payload.ref_type === 'tag' ? 'Deleted a tag in' : 'Deleted a branch in', path: '' };
    case 'PublicEvent':
      return { kind: 'create', verb: 'Made public:', path: '' };
    case 'GollumEvent':
      return { kind: 'other', verb: 'Edited the wiki of', path: '/wiki' };
    case 'MemberEvent':
      return { kind: 'other', verb: 'Changed the people of', path: '' };
    default:
      return repo ? { kind: 'other', verb: 'Worked on', path: '' } : null;
  }
}

/** The events in words, with a run of the same thing told once. */
export function readEvents(raw: unknown): { acts: Act[]; times: number[] } {
  const acts: Act[] = [];
  const times: number[] = [];
  for (const e of Array.isArray(raw) ? raw.slice(0, 100) : []) {
    if (!isRec(e)) continue;
    const at = Date.parse(str(e.created_at, 40));
    const repo = isRec(e.repo) ? str(e.repo.name, 201) : '';
    if (!Number.isFinite(at) || !REPO.test(repo)) continue;
    times.push(at);
    const said = sayAct(str(e.type, 60), isRec(e.payload) ? e.payload : {}, repo);
    if (!said) continue;
    const last = acts.at(-1);
    if (last && last.verb === said.verb && last.repo === repo) last.n++;
    else if (acts.length < MAX_ACTS) acts.push({ kind: said.kind, verb: said.verb, repo, url: `${SITE}/${repo}${said.path}`, n: 1, at });
  }
  return { acts, times };
}

/** The person's own repositories, the latest push first; copies of other people's only when there is nothing else. */
export function readRepos(raw: unknown): Repo[] {
  const all = (Array.isArray(raw) ? raw : []).filter(isRec).filter((r) => r.private !== true && /^[\w.-]{1,100}$/.test(str(r.name, 101)));
  const own = all.filter((r) => r.fork !== true);
  return (own.length ? own : all).slice(0, MAX_REPOS).map((r) => ({
    name: str(r.name, 100),
    about: str(r.description, 140),
    stars: count(r.stargazers_count),
    lang: str(r.language, 40),
    at: Date.parse(str(r.pushed_at, 40)) || 0,
  }));
}

/** Three questions: who, what they have, what they did. Without a key GitHub answers sixty an hour. */
export async function loadProfile(ask: Ask, user: string | null, key: string | null): Promise<Profile> {
  const init = { headers: { Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', ...(key ? { Authorization: `Bearer ${key}` } : {}) } };
  const who = await ask<unknown>(user ? `${API}/users/${user}` : `${API}/user`, init);
  const login = isRec(who) ? cleanUser(str(who.login, 60)) : null;
  if (!isRec(who) || !login) throw new RemoteError('failed');
  const [repos, events] = await Promise.all([
    ask<unknown>(`${API}/users/${login}/repos?sort=pushed&per_page=50`, init),
    ask<unknown>(`${API}/users/${login}/events/public?per_page=100`, init),
  ]);
  return {
    login,
    name: str(who.name, 80) || login,
    avatar: pictureLink(who.avatar_url, ['.githubusercontent.com']),
    followers: count(who.followers),
    repoCount: count(who.public_repos),
    repos: readRepos(repos),
    ...readEvents(events),
    more: Array.isArray(events) && events.length >= 100,
  };
}

const nums = (r: Record<string, unknown>, keys: string[]) => keys.every((k) => typeof r[k] === 'number' && Number.isFinite(r[k]));
const strs = (r: Record<string, unknown>, keys: string[]) => keys.every((k) => typeof r[k] === 'string');
export const isProfile = (v: unknown): v is Profile =>
  isRec(v) &&
  strs(v, ['login', 'name']) &&
  cleanUser(v.login as string) === v.login &&
  (v.avatar === null || pictureLink(v.avatar, ['.githubusercontent.com']) !== null) &&
  nums(v, ['followers', 'repoCount']) &&
  typeof v.more === 'boolean' &&
  Array.isArray(v.repos) &&
  v.repos.every((r) => isRec(r) && strs(r, ['name', 'about', 'lang']) && nums(r, ['stars', 'at'])) &&
  Array.isArray(v.acts) &&
  v.acts.every(
    (a) => isRec(a) && strs(a, ['verb', 'repo', 'url']) && KINDS.includes(a.kind as Kind) && (a.url as string).startsWith(`${SITE}/`) && nums(a, ['n', 'at']),
  ) &&
  Array.isArray(v.times) &&
  v.times.every((t) => typeof t === 'number' && Number.isFinite(t));

// ── the busy days ────────────────────────────────────────────────────────────

export type DayBar = { key: string; n: number; date: Date };
/**
 * Events per local day, today last. When GitHub held some back, days older than the oldest one it told are not drawn: they would look idle
 * without having been.
 */
export function busyDays(p: Pick<Profile, 'times' | 'more'>, days: number, now: Date): DayBar[] {
  const per = new Map<string, number>();
  for (const t of p.times) {
    const k = dayKey(new Date(t));
    per.set(k, (per.get(k) ?? 0) + 1);
  }
  const oldest = p.more && p.times.length ? dayKey(new Date(Math.min(...p.times))) : '';
  const out: DayBar[] = [];
  for (let i = days - 1; i >= 0; i--) {
    // noon, so that no change of the clocks can move it into another day
    const date = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i, 12);
    const key = dayKey(date);
    if (key >= oldest) out.push({ key, n: per.get(key) ?? 0, date });
  }
  return out;
}

/** GitHub's own colours for the languages one meets most. The name always stands beside it. */
const COLOURS: Record<string, string> = {
  JavaScript: '#f1e05a',
  TypeScript: '#3178c6',
  Python: '#3572a5',
  Java: '#b07219',
  Go: '#00add8',
  Rust: '#dea584',
  C: '#8a8a8a',
  'C++': '#f34b7d',
  'C#': '#178600',
  Ruby: '#a3282b',
  PHP: '#6a75ad',
  Swift: '#f05138',
  Kotlin: '#a97bff',
  Dart: '#00b4ab',
  Shell: '#6fbf3f',
  HTML: '#e34c26',
  CSS: '#8155c6',
  Vue: '#41b883',
  Svelte: '#ff3e00',
  Lua: '#4a5fd0',
  Zig: '#ec915c',
  Elixir: '#8a6aa3',
  Haskell: '#7a6fb0',
  'Jupyter Notebook': '#da5b0b',
};
export const langColour = (lang: string): string => COLOURS[lang] ?? 'var(--subtle-foreground)';

// ── fitting ──────────────────────────────────────────────────────────────────

export type Plan = {
  avatar: number;
  /** Bars beside the name, or a chart of its own under it (its height). */
  spark: number;
  chart: number;
  days: number;
  cols: 1 | 2;
  colW: number;
  rows: number;
  rowH: number;
  /** Two-line rows. */
  tall: boolean;
  heads: boolean;
};
const GAP = 28;
export function planFor(w: number, h: number): Plan {
  const roomy = w >= 300 && h >= 230;
  const avatar = roomy ? 48 : h >= 150 && w >= 260 ? 38 : 30;
  const cols = w >= 540 ? 2 : 1;
  const colW = cols === 2 ? (w - GAP) / 2 : w;
  const chart = h >= 260 ? Math.round(Math.min(150, h * 0.24)) : 0;
  const spark = !chart && w >= 280 ? Math.min(120, w * 0.32) : 0;
  const heads = h >= 230;
  const left = h - avatar - 10 - (chart ? chart + 14 : 0) - (heads ? 26 : 0);
  const tall = colW < 230 || left / 38 >= 5;
  const base = tall ? 38 : 28;
  const rows = Math.max(1, Math.min(12, Math.floor(left / base)));
  return { avatar, spark, chart, days: chart ? (w >= 420 ? 30 : 21) : 14, cols, colW, rows, rowH: Math.min(base * 1.35, left / rows), tall, heads };
}

// ── the gallery ──────────────────────────────────────────────────────────────

export function demoProfile(now: number): Profile {
  const H = 3_600_000;
  const act = (kind: Kind, verb: string, repo: string, hours: number, n = 1): Act => ({ kind, verb, repo, n, url: `${SITE}/${repo}`, at: now - hours * H });
  const repo = (name: string, about: string, stars: number, lang: string, hours: number): Repo => ({ name, about, stars, lang, at: now - hours * H });
  const perDay = [5, 3, 0, 1, 6, 9, 4, 2, 7, 0, 0, 3, 5, 8, 2, 1, 0, 4, 6, 3, 5, 2, 0, 1, 4, 7, 3, 2, 5, 1];
  return {
    login: 'ada-codes',
    name: 'Ada Marlow',
    avatar: null,
    followers: 1284,
    repoCount: 42,
    more: false,
    times: perDay.flatMap((n, d) => Array.from({ length: n }, () => now - d * 24 * H)),
    acts: [
      act('push', 'Pushed to', 'ada-codes/lighthouse', 1, 3),
      act('merge', 'Merged #218 in', 'ada-codes/tidepool', 4),
      act('review', 'Reviewed #97 in', 'open-atlas/maps', 7),
      act('release', 'Released v2.4 of', 'ada-codes/lighthouse', 22),
      act('star', 'Starred', 'someone/tiny-synth', 27),
      act('pr', 'Opened #98 in', 'open-atlas/maps', 31),
      act('comment', 'Commented on #61 in', 'ada-codes/tidepool', 50),
      act('push', 'Pushed to', 'ada-codes/dotfiles', 74, 2),
      act('issue', 'Closed #44 in', 'ada-codes/lighthouse', 97),
      act('fork', 'Forked', 'open-atlas/tiles', 120),
      act('create', 'Created', 'ada-codes/paper-clock', 145),
      act('push', 'Pushed to', 'ada-codes/paper-clock', 146),
    ],
    repos: [
      repo('lighthouse', 'A small, calm server for home automation', 3120, 'Rust', 1),
      repo('tidepool', 'Tide tables as a library', 864, 'TypeScript', 4),
      repo('dotfiles', 'How I like my terminal', 57, 'Shell', 74),
      repo('paper-clock', 'A clock for e-ink displays', 412, 'Python', 145),
      repo('sundial', 'Where the sun is, in 2 kB', 1290, 'JavaScript', 300),
      repo('field-notes', 'Notes that work offline', 233, 'Go', 410),
      repo('birdsong', 'Tells birds apart by their song', 698, 'Python', 700),
      repo('knots', 'Every knot, drawn', 148, 'Swift', 900),
      repo('loom', 'Patterns for weaving', 76, 'Kotlin', 1100),
      repo('almanac', 'Sowing dates for small gardens', 39, 'TypeScript', 1400),
      repo('ferry', 'Copies folders between machines', 510, 'Go', 1600),
      repo('origami', 'Folds sheets of CSS', 88, 'CSS', 2000),
    ],
  };
}
