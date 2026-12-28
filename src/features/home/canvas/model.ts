/**
 * The free Home ("Custom" mode): items on a fine grid. Everything here is plain data and arithmetic — no React, no DOM — so the rules can be tested.
 *
 * The grid. Three window classes, each with its own number of columns, chosen so that a cell is about 28–30 px in all of them: a widget of 12 columns is
 * about as wide on a phone as on a desktop. A place is kept per class: "wide" always exists; "medium" and "small" are worked out from it (`derive`) until the
 * person arranges them by hand. Rows are not a fixed height: 30 of them fill the window (within limits), so what was put in the middle stays in the middle
 * on a taller or shorter screen; anything below row 30 scrolls.
 */
import { type ClockStyle, type HomeLayout, visibleWidgets } from '@/features/home/layout';

export const CLASSES = ['wide', 'medium', 'small'] as const;
export type SizeClass = (typeof CLASSES)[number];
export const COLS: Record<SizeClass, number> = { wide: 48, medium: 24, small: 12 };
export const CLASS_LABEL: Record<SizeClass, string> = { wide: 'Desktop', medium: 'Tablet', small: 'Phone' };
/** The narrowest canvas (px) that is still this class. */
const FROM: Record<SizeClass, number> = { wide: 900, medium: 520, small: 0 };
export const ROWS_PER_SCREEN = 30;
export const MAX_ROW = 400;
export const MAX_ITEMS = 60;

export const classFor = (width: number): SizeClass => (width >= FROM.wide ? 'wide' : width >= FROM.medium ? 'medium' : 'small');
export function rowHeight(cls: SizeClass, available: number): number {
  if (cls === 'small') return 28;
  return Math.min(44, Math.max(20, available / ROWS_PER_SCREEN));
}

export type Place = { x: number; y: number; w: number; h: number };
export type Places = Readonly<Record<string, Place>>;

export const FRAMES = ['card', 'glass', 'bare'] as const;
export type Frame = (typeof FRAMES)[number];
export type Json = string | number | boolean | null | Json[] | { [k: string]: Json };
export type Config = Record<string, Json>;

export type Item = {
  id: string;
  /** What it is: a key of the catalog. One this version doesn't know is kept, and drawn as "not available here". */
  type: string;
  frame: Frame;
  /** Show the title row of a card. */
  title: boolean;
  /** Content magnification, 0.7–1.8. */
  zoom: number;
  config: Config;
};

export type CanvasOptions = {
  /** Space between neighbours, px. */
  gap: number;
  /** Items may lie on top of each other (later ones above). Off: a moved item pushes the others down. */
  overlap: boolean;
  /** The dotted grid stays visible outside the editor too. */
  dots: boolean;
};
export const DEFAULT_OPTIONS: CanvasOptions = { gap: 12, overlap: false, dots: false };

export type Canvas = {
  /** In drawing order. */
  items: Item[];
  wide: Places;
  medium: Places | null;
  small: Places | null;
  options: CanvasOptions;
};

export type Limits = { minW: number; minH: number; maxW?: number; maxH?: number };
export type LimitsOf = (id: string) => Limits;
const NO_LIMITS: Limits = { minW: 2, minH: 1 };
export const anyLimits: LimitsOf = () => NO_LIMITS;

export const samePlaces = (a: Places, b: Places): boolean => {
  const ids = Object.keys(a);
  return ids.length === Object.keys(b).length && ids.every((id) => (['x', 'y', 'w', 'h'] as const).every((k) => a[id]?.[k] === b[id]?.[k]));
};

// ── places ───────────────────────────────────────────────────────────────────

/** Quarter cells are the finest step (Alt while dragging); whole cells otherwise. */
export const quarter = (n: number): number => Math.round(n * 4) / 4;

const EPS = 1e-6;
export const collides = (a: Place, b: Place): boolean => a.x < b.x + b.w - EPS && b.x < a.x + a.w - EPS && a.y < b.y + b.h - EPS && b.y < a.y + a.h - EPS;

/** Inside the grid and within the item's limits. */
export function bounded(p: Place, cols: number, lim: Limits = NO_LIMITS): Place {
  const w = Math.min(cols, Math.max(Math.min(lim.minW, cols), Math.min(p.w, lim.maxW ?? cols)));
  const h = Math.max(lim.minH, Math.min(p.h, lim.maxH ?? 120));
  return { x: Math.min(cols - w, Math.max(0, p.x)), y: Math.min(MAX_ROW, Math.max(0, p.y)), w, h };
}

const byPosition = (a: readonly [string, Place], b: readonly [string, Place]) => a[1].y - b[1].y || a[1].x - b[1].x || (a[0] < b[0] ? -1 : 1);

/**
 * Puts one item at `to` and returns everybody's places. Unless items may overlap, whatever is in the way moves down just far enough, and so does whatever
 * *that* then hits. Always worked out from the places before the drag began, so dragging away again puts everything back.
 */
export function moveTo(places: Places, id: string, to: Place, overlap: boolean): Places {
  const out: Record<string, Place> = { ...places, [id]: to };
  if (overlap) return out;
  const settled: Place[] = [to];
  const rest = Object.entries(places)
    .filter(([k]) => k !== id)
    .sort(byPosition);
  for (const [k, p] of rest) {
    let q = p;
    for (let hit = settled.find((s) => collides(s, q)); hit; hit = settled.find((s) => collides(s, q))) q = { ...q, y: hit.y + hit.h };
    settled.push(q);
    out[k] = q;
  }
  return out;
}

/** The first free spot for a w × h item, reading order. Always finds one: below everything, if need be. */
export function findSpace(places: Places, w: number, h: number, cols: number): Place {
  const all = Object.values(places);
  const width = Math.min(w, cols);
  const bottom = Math.ceil(all.reduce((m, p) => Math.max(m, p.y + p.h), 0));
  for (let y = 0; y < bottom; y++)
    for (let x = 0; x + width <= cols; x++) {
      const p = { x, y, w: width, h };
      if (!all.some((o) => collides(o, p))) return p;
    }
  return { x: 0, y: bottom, w: width, h };
}

/** Closes the vertical gaps: every item goes up as far as it can without passing another. */
export function tidy(places: Places): Places {
  const done: Array<[string, Place]> = [];
  for (const [id, p] of Object.entries(places).sort(byPosition)) {
    let top = 0;
    for (const [, o] of done) if (o.x < p.x + p.w - EPS && p.x < o.x + o.w - EPS) top = Math.max(top, o.y + o.h);
    done.push([id, { ...p, y: top }]);
  }
  return Object.fromEntries(done);
}

export const bottomOf = (places: Places): number => Object.values(places).reduce((m, p) => Math.max(m, p.y + p.h), 0);

/**
 * The same items on a narrower grid. Items that stood side by side stay together when they fit, in reading order, and a row that has room left is shared out
 * among its items — so a phone gets full-width cards rather than a ragged column.
 */
export function derive(wide: Places, to: SizeClass, limits: LimitsOf = anyLimits): Places {
  if (to === 'wide') return wide;
  const cols = COLS[to];
  const out: Record<string, Place> = {};
  const rows: Array<Array<[string, Place]>> = [];
  let line: Array<[string, Place]> = [];
  let used = 0;
  let band = Number.NEGATIVE_INFINITY; // how far down the items of this line reached on the wide grid
  for (const [id, p] of Object.entries(wide).sort(byPosition)) {
    const lim = limits(id);
    const w = Math.min(cols, Math.max(Math.ceil(lim.minW), Math.round(p.w)));
    if (line.length && (used + w > cols || p.y >= band - EPS)) {
      rows.push(line);
      line = [];
      used = 0;
      band = Number.NEGATIVE_INFINITY;
    }
    line.push([id, { x: used, y: 0, w, h: Math.max(lim.minH, Math.round(p.h)) }]);
    used += w;
    band = Math.max(band, p.y + p.h);
  }
  if (line.length) rows.push(line);
  let y = to === 'small' ? 1 : 2;
  for (const r of rows) {
    const total = r.reduce((s, [, p]) => s + p.w, 0);
    let x = 0;
    const tall = Math.max(...r.map(([, p]) => p.h));
    r.forEach(([id, p], i) => {
      const lim = limits(id);
      const share = i === r.length - 1 ? cols - x : Math.round((p.w / total) * cols);
      const w = Math.min(share, lim.maxW ?? cols);
      // a lone item narrower than the row stands in the middle
      out[id] = { x: r.length === 1 ? Math.floor((cols - w) / 2) : x, y, w, h: p.h };
      x += share;
    });
    y += tall;
  }
  return out;
}

export const placesFor = (c: Pick<Canvas, 'wide' | 'medium' | 'small'>, cls: SizeClass, limits: LimitsOf = anyLimits): Places =>
  cls === 'wide' ? c.wide : (c[cls] ?? derive(c.wide, cls, limits));

// ── reading what was stored ──────────────────────────────────────────────────

const isRec = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const numIn = (v: unknown, lo: number, hi: number, or: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : or);
const ID = /^[A-Za-z0-9_-]{1,40}$/;
const RESERVED = new Set(['__proto__', 'constructor', 'prototype']);

/** Plain JSON of bounded depth and size, or undefined. */
export function cleanJson(v: unknown, depth = 6): Json | undefined {
  if (v === null || typeof v === 'boolean') return v;
  if (typeof v === 'number') return Number.isFinite(v) ? v : undefined;
  if (typeof v === 'string') return v.slice(0, 20_000);
  if (depth <= 0) return undefined;
  if (Array.isArray(v)) return v.slice(0, 2000).flatMap((x) => cleanJson(x, depth - 1) ?? []);
  if (!isRec(v)) return undefined;
  const out: { [k: string]: Json } = {};
  for (const [k, x] of Object.entries(v).slice(0, 2000)) {
    const c = RESERVED.has(k) ? undefined : cleanJson(x, depth - 1);
    if (c !== undefined) out[k] = c;
  }
  return out;
}

export function cleanItem(raw: unknown): Item | null {
  if (!isRec(raw) || typeof raw.id !== 'string' || !ID.test(raw.id) || RESERVED.has(raw.id)) return null;
  if (typeof raw.type !== 'string' || !ID.test(raw.type)) return null;
  const config = cleanJson(raw.config);
  return {
    id: raw.id,
    type: raw.type,
    frame: (FRAMES as readonly unknown[]).includes(raw.frame) ? (raw.frame as Frame) : 'card',
    title: raw.title !== false,
    zoom: numIn(raw.zoom, 0.7, 1.8, 1),
    config: isRec(config) ? (config as Config) : {},
  };
}

function cleanPlaces(raw: unknown, ids: readonly string[], cols: number): { places: Places; missing: string[] } {
  const src = isRec(raw) ? raw : {};
  const places: Record<string, Place> = {};
  const missing: string[] = [];
  for (const id of ids) {
    const p = Object.hasOwn(src, id) ? src[id] : undefined;
    if (!isRec(p) || ![p.x, p.y, p.w, p.h].every((n) => typeof n === 'number' && Number.isFinite(n))) missing.push(id);
    else places[id] = bounded({ x: quarter(p.x as number), y: quarter(p.y as number), w: quarter(p.w as number), h: quarter(p.h as number) }, cols);
  }
  return { places, missing };
}

export function cleanOptions(raw: unknown): CanvasOptions {
  const r = isRec(raw) ? raw : {};
  return { gap: Math.round(numIn(r.gap, 0, 32, DEFAULT_OPTIONS.gap)), overlap: r.overlap === true, dots: r.dots === true };
}

/** Anything from storage, a backup or an older version → a canvas where every item has a place and every place an item. */
export function cleanCanvas(raw: unknown): Canvas {
  const r = isRec(raw) ? raw : {};
  const seen = new Set<string>();
  const items = (Array.isArray(r.items) ? r.items : [])
    .flatMap((i) => cleanItem(i) ?? [])
    .filter((i) => !seen.has(i.id) && seen.add(i.id))
    .slice(0, MAX_ITEMS);
  const ids = items.map((i) => i.id);
  const settle = (cls: SizeClass, src: unknown): Places => {
    const { places, missing } = cleanPlaces(src, ids, COLS[cls]);
    const all: Record<string, Place> = { ...places };
    for (const id of missing) all[id] = findSpace(all, 12, 7, COLS[cls]);
    return all;
  };
  return {
    items,
    wide: settle('wide', r.wide),
    medium: isRec(r.medium) ? settle('medium', r.medium) : null,
    small: isRec(r.small) ? settle('small', r.small) : null,
    options: cleanOptions(r.options),
  };
}

// ── starting points ──────────────────────────────────────────────────────────

export type Seed = Place & { type: string; frame?: Frame; title?: boolean; zoom?: number; config?: Config };

export function fromSeeds(seeds: readonly Seed[], newId: () => string, options: CanvasOptions = DEFAULT_OPTIONS): Canvas {
  const wide: Record<string, Place> = {};
  const items = seeds.map(({ type, frame = 'card', title = true, zoom = 1, config = {}, x, y, w, h }) => {
    const id = newId();
    wide[id] = { x, y, w, h };
    return { id, type, frame, title, zoom, config };
  });
  return { items, wide, medium: null, small: null, options };
}

/** The simple Home as canvas items, looking as it did — what "Custom" starts from the first time. */
export function seedsFromSimple(layout: HomeLayout, greeting: boolean, signedIn: boolean): Seed[] {
  const out: Seed[] = [];
  const widgets = visibleWidgets(layout.widgets, signedIn);
  let y = widgets.length > 3 ? 1 : 4;
  const clock: ClockStyle = layout.clockStyle;
  if (clock !== 'none' || layout.showDate || greeting) {
    const h = clock === 'analog' ? 9 : clock === 'none' ? 2 : clock === 'compact' ? 4 : 6;
    out.push({ type: 'clock', frame: 'bare', x: 12, y, w: 24, h, config: { face: clock, seconds: layout.showSeconds, date: layout.showDate, greeting } });
    y += h + 1;
  }
  if (layout.showSearch) {
    out.push({ type: 'search', frame: 'bare', x: 12, y, w: 24, h: 2 });
    y += 3;
  }
  if (layout.showShortcuts) {
    out.push({ type: 'shortcuts', frame: 'bare', x: 10, y, w: 28, h: 7 });
    y += 8;
  }
  const per = widgets.length === 1 ? 1 : widgets.length === 2 || widgets.length === 4 ? 2 : 3;
  const left = (48 - per * 12) / 2;
  widgets.forEach((type, i) => {
    out.push({ type, x: left + (i % per) * 12, y: y + Math.floor(i / per) * 8, w: 12, h: 8 });
  });
  return out;
}

// ── dragging ─────────────────────────────────────────────────────────────────

export const HANDLES = ['n', 'ne', 'e', 'se', 's', 'sw', 'w', 'nw'] as const;
export type Handle = (typeof HANDLES)[number];

const snapTo = (n: number, step: number) => Math.round(n / step) * step;

/** A move by (dx, dy) cells, on whole cells (or quarters), sticking to the exact centre of the page when it comes near it. */
export function dragMove(start: Place, dx: number, dy: number, step: number, cols: number, lim: Limits): Place {
  const x = start.x + dx;
  const centred = (cols - start.w) / 2; // (between two cells for an odd width: near it, and still leaving the cells on either side in reach)
  return bounded({ ...start, x: Math.abs(x - centred) < step * 0.3 ? centred : snapTo(x, step), y: snapTo(start.y + dy, step) }, cols, lim);
}

/** Pulls one edge or corner by (dx, dy) cells; the opposite one stays where it is. */
export function dragResize(start: Place, handle: Handle, dx: number, dy: number, step: number, cols: number, lim: Limits): Place {
  let { x, y, w, h } = start;
  const minW = Math.min(lim.minW, cols);
  const maxW = lim.maxW ?? cols;
  const maxH = lim.maxH ?? 120;
  const clamp = (n: number, lo: number, hi: number) => Math.min(Math.max(lo, hi), Math.max(lo, n));
  if (handle.includes('e')) w = clamp(snapTo(start.x + start.w + dx, step) - start.x, minW, Math.min(maxW, cols - start.x));
  if (handle.includes('w')) {
    const right = start.x + start.w;
    x = clamp(snapTo(start.x + dx, step), Math.max(0, right - maxW), right - minW);
    w = right - x;
  }
  if (handle.includes('s')) h = clamp(snapTo(start.y + start.h + dy, step) - start.y, lim.minH, maxH);
  if (handle.includes('n')) {
    const bottom = start.y + start.h;
    y = clamp(snapTo(start.y + dy, step), Math.max(0, bottom - maxH), bottom - lim.minH);
    h = bottom - y;
  }
  return { x, y, w, h };
}

export type Guide = { axis: 'x' | 'y'; at: number; centre?: boolean };
/** Lines to draw while moving `p`: the middle of the page, and edges or middles it shares with another item. */
export function guidesFor(p: Place, others: readonly Place[], cols: number): Guide[] {
  const near = (a: number, b: number) => Math.abs(a - b) < 0.01;
  const out: Guide[] = [];
  const add = (g: Guide) => {
    if (!out.some((o) => o.axis === g.axis && near(o.at, g.at))) out.push(g);
  };
  if (near(p.x + p.w / 2, cols / 2)) add({ axis: 'x', at: cols / 2, centre: true });
  const xs = (o: Place) => [o.x, o.x + o.w / 2, o.x + o.w];
  const ys = (o: Place) => [o.y, o.y + o.h / 2, o.y + o.h];
  for (const o of others) {
    for (const [i, v] of xs(o).entries()) if (near(v, xs(p)[i] as number)) add({ axis: 'x', at: v });
    for (const [i, v] of ys(o).entries()) if (near(v, ys(p)[i] as number)) add({ axis: 'y', at: v });
  }
  return out.slice(0, 6);
}
