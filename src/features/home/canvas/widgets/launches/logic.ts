import type { Ask } from '../../remote';

/** What Launch Library calls the state of a launch, in the five words that matter here. */
export type State = 'go' | 'unsure' | 'hold' | 'flying' | 'done';
export type Launch = {
  id: string;
  /** ms */
  t: number;
  /** How sure that moment is: `exact` to the minute, `hour`, `day`, or only `month` and vaguer. */
  sure: 'exact' | 'hour' | 'day' | 'month';
  state: State;
  mission: string;
  rocket: string;
  provider: string;
  pad: string;
  site: string;
  orbit: string;
  about: string;
  link: { url: string; watch: boolean } | null;
};

const HOUR = 3_600_000;
const text = (v: unknown, max = 120): string => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');
/** Cut at a word, and saying so. */
function shorten(v: unknown, max: number): string {
  const all = text(v, max + 1);
  if (all.length <= max) return all;
  const cut = all.slice(0, max - 1);
  const word = cut.lastIndexOf(' ');
  return `${word > max / 2 ? cut.slice(0, word) : cut.replace(/[\uD800-\uDBFF]$/, '')}…`;
}
type Rec = Record<string, unknown>;
const rec = (v: unknown): Rec => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Rec) : {});

/** Only a plain web address may become a link. */
export function webLink(v: unknown): string | null {
  try {
    const u = new URL(String(v));
    return (u.protocol === 'https:' || u.protocol === 'http:') && String(v).length < 500 ? u.href : null;
  } catch {
    return null;
  }
}
function best(list: unknown): string | null {
  if (!Array.isArray(list)) return null;
  // the official ones first; "priority" counts the other way round for re-streams
  const official = (x: Rec) => (/^official/i.test(text(rec(x.type).name)) ? 0 : 1);
  const sorted = list.map(rec).sort((a, b) => official(a) - official(b));
  for (const x of sorted) {
    const url = webLink(x.url);
    if (url && !url.endsWith('.pdf')) return url;
  }
  return null;
}

const STATES: Record<number, State> = { 1: 'go', 2: 'unsure', 3: 'done', 4: 'done', 5: 'hold', 6: 'flying', 7: 'done', 8: 'unsure', 9: 'done' };

export function toLaunch(raw: unknown): Launch | null {
  const r = rec(raw);
  const t = Date.parse(text(r.net));
  const id = text(r.id);
  const [vehicle, title] = text(r.name, 200).split(' | ');
  if (!id || !Number.isFinite(t) || !vehicle) return null;
  const precision = Number(rec(r.net_precision).id);
  const provider = rec(r.launch_service_provider);
  const long = text(provider.name);
  const pad = rec(r.pad);
  const mission = rec(r.mission);
  const watch = best(r.vid_urls);
  const page = best(r.info_urls);
  return {
    id,
    t,
    // 0 second, 1 minute, 2 hour, 3 and 4 half a day, 5 day, then week, month, quarter…
    sure: precision <= 1 ? 'exact' : precision === 2 ? 'hour' : precision <= 5 ? 'day' : 'month',
    state: STATES[Number(rec(r.status).id)] ?? 'unsure',
    mission: text(mission.name) || title || vehicle,
    rocket: text(rec(rec(r.rocket).configuration).name) || vehicle,
    // "China Aerospace Science and Technology Corporation" has a short name for a reason
    provider: long.length > 24 ? text(provider.abbrev) || long : long,
    pad: text(pad.name),
    site: text(rec(pad.location).name),
    orbit: text(rec(mission.orbit).name),
    about: shorten(mission.description, 400),
    link: watch ? { url: watch, watch: true } : page ? { url: page, watch: false } : null,
  };
}

/** One request brings the next six with their webcasts; "detailed" is the only mode that lists those. */
export const URL_NEXT = 'https://ll.thespacedevs.com/2.3.0/launches/upcoming/?limit=6&mode=detailed&hide_recent_previous=true';
export async function loadLaunches(ask: Ask): Promise<Launch[]> {
  const r = await ask<{ results?: unknown }>(URL_NEXT);
  if (!Array.isArray(r?.results)) return null as never; // refused by `isLaunches`
  return r.results.flatMap((x) => toLaunch(x) ?? []).sort((a, b) => a.t - b.t);
}
const STRINGS = ['id', 'sure', 'state', 'mission', 'rocket', 'provider', 'pad', 'site', 'orbit', 'about'] as const;
export const isLaunches = (v: unknown): v is Launch[] =>
  Array.isArray(v) &&
  v.length <= 20 &&
  v.every(
    (x: Launch | null) => x && Number.isFinite(x.t) && STRINGS.every((k) => typeof x[k] === 'string') && (x.link === null || webLink(x.link?.url) !== null),
  );

/** What is still worth showing: not flown, and a launch stays for two hours after its moment ("lift-off"). */
export const ahead = (list: readonly Launch[], now: number): Launch[] =>
  list.filter((l) => l.state !== 'done' && l.t > now - (l.sure === 'exact' ? 2 : 24) * HOUR);

export type Count = { sign: '-' | '+'; d: number; h: number; m: number; s: number };
/** T−: rounds up, so the last second is 1 and lift-off is 0. */
export function countTo(t: number, now: number): Count {
  const left = t - now;
  const s = left > 0 ? Math.ceil(left / 1000) : Math.floor(Math.abs(left) / 1000);
  return { sign: left > 0 ? '-' : '+', d: Math.floor(s / 86_400), h: Math.floor(s / 3600) % 24, m: Math.floor(s / 60) % 60, s: s % 60 };
}
/** "2 days, 4 hours": for a screen reader, which shouldn't hear seconds. */
export function spoken(c: Count): string {
  const part = (n: number, w: string) => (n ? `${n} ${w}${n === 1 ? '' : 's'}` : '');
  const words = (c.d ? [part(c.d, 'day'), part(c.h, 'hour')] : [part(c.h, 'hour'), part(c.m, 'minute')]).filter(Boolean).join(', ') || 'less than a minute';
  return c.sign === '-' ? `in ${words}` : `${words} ago`;
}

export const STATE_TEXT: Record<State, string> = { go: 'Go for launch', unsure: 'To be confirmed', hold: 'On hold', flying: 'In flight', done: 'Flown' };
/** After its moment has passed nobody has told us yet how it went. */
export const stateText = (l: Launch, now: number): string =>
  l.t <= now && l.sure === 'exact' && l.state === 'go' ? 'Lift-off time reached' : STATE_TEXT[l.state];

export type Shape = 'slim' | 'boosters' | 'stout';
/** Which silhouette comes closest. */
export const shapeOf = (rocket: string): Shape =>
  /starship|new glenn|nova/i.test(rocket)
    ? 'stout'
    : /heavy|ariane|atlas v (?!n?.0)|vulcan|sls|\bh3-?[23]|soyuz|pslv|lvm|gslv|angara.?a5|long march (2f|3b|3c|5|6[ac]|7|8)|delta iv/i.test(rocket)
      ? 'boosters'
      : 'slim';

// ── what fits ────────────────────────────────────────────────────────────────

export type LaunchPlan = {
  /** Width of the drawing; 0 = none. */
  rocketW: number;
  rocketH: number;
  /** Font size of the countdown. */
  digits: number;
  lines: 1 | 2 | 3;
  /** Lines of the mission's description. */
  about: number;
  foot: boolean;
  /** Following launches; their place (under, or in a column of their own). */
  more: number;
  rowH: number;
  side: boolean;
  mainW: number;
};
export const ROW_H = 38;
export const FOOT_H = 26;
export const MISSION_H = 22;
export const LINE_H = 18;
const GAP = 10;

export function launchPlan(w: number, h: number, count: number): LaunchPlan {
  const side = w >= 520 && count > 1;
  const listW = side ? Math.min(320, Math.round(w * 0.42)) : 0;
  const mainW = side ? w - listW - 28 : w;
  let more = side ? Math.min(count - 1, Math.floor(h / ROW_H)) : 0;
  let left = h;
  if (!side && h >= 250) {
    more = Math.min(count - 1, Math.floor((h - 150 - GAP) / ROW_H));
    if (more > 0) left -= more * ROW_H + GAP;
  }
  const rocketW = mainW >= 230 && left >= 80 ? Math.round(Math.min(110, mainW * 0.24, left * 0.55)) : 0;
  const room = mainW - (rocketW ? rocketW + 16 : 0);
  // "00:00:00" is about 4.6 digits' heights wide in the widest of the styles' faces (Dot Matrix), and has its captions under it
  const digits = Math.round(Math.max(20, Math.min(64, room / 5.4, (left - MISSION_H - 14) * 0.5)));
  let rest = left - MISSION_H - digits - 14;
  const take = (n: number) => {
    if (rest < n) return false;
    rest -= n;
    return true;
  };
  let lines: 1 | 2 | 3 = 1;
  if (take(LINE_H)) lines = 2;
  const foot = take(FOOT_H + 6);
  if (lines === 2 && take(LINE_H)) lines = 3;
  const about = rest >= LINE_H * 2 + GAP ? Math.min(5, Math.floor((rest - GAP) / LINE_H)) : 0;
  return {
    rocketW,
    rocketH: rocketW ? left : 0,
    digits,
    lines,
    about,
    foot,
    more: Math.max(0, more),
    rowH: side && more > 0 ? Math.min(56, Math.floor(h / more)) : ROW_H,
    side,
    mainW,
  };
}

// ── the gallery ──────────────────────────────────────────────────────────────

export function demoLaunches(now: number): Launch[] {
  const make = (
    id: number,
    hours: number,
    mission: string,
    rocket: string,
    provider: string,
    pad: string,
    site: string,
    state: State,
    sure: Launch['sure'],
    about: string,
  ): Launch => ({
    id: String(id),
    t: Math.floor(now / 60_000) * 60_000 + hours * HOUR + 36 * 60_000 + 8000,
    sure,
    state,
    mission,
    rocket,
    provider,
    pad,
    site,
    orbit: 'Low Earth Orbit',
    about,
    link: null,
  });
  return [
    make(
      1,
      2,
      'Dawn Relay 4',
      'Falcon 9',
      'SpaceX',
      'Launch Complex 39A',
      'Kennedy Space Center, FL, USA',
      'go',
      'exact',
      'Four small satellites that will pass on messages between ships far from any coast.',
    ),
    make(
      2,
      29,
      'Night Owl',
      'Electron',
      'Rocket Lab',
      'Launch Complex 1B',
      'Māhia Peninsula, New Zealand',
      'go',
      'exact',
      'An infrared camera that maps the heat of cities after dark.',
    ),
    make(
      3,
      76,
      'Meridian 2',
      'Ariane 62',
      'Arianespace',
      'Ariane Launch Area 4',
      'Guiana Space Centre, French Guiana',
      'unsure',
      'hour',
      'A navigation satellite.',
    ),
    make(4, 150, 'Kite 7', 'H3-30', 'MHI', 'Yoshinobu LP-2', 'Tanegashima, Japan', 'unsure', 'day', 'An observation satellite.'),
    make(5, 400, 'Lantern', 'Vulcan', 'ULA', 'Space Launch Complex 41', 'Cape Canaveral, FL, USA', 'unsure', 'month', 'A laboratory for materials.'),
  ];
}
