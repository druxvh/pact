/**
 * The event catalog: the ONLY things pact's own usage counter can record.
 *
 * An event is a name and, for a few, one or two short values ("which section", "which style"). Nothing a person wrote, searched,
 * opened or named ever goes in — a value is either one of a fixed list below, or (where the list lives in a registry that grows —
 * sections, tools, styles, effects, home layouts, omnibox groups) a lowercase slug, which the caller takes from that registry, so a
 * style or tool added later is counted without touching this file. Everything else is dropped before it is queued.
 *
 * `supabase/migrations/20261122000000_metrics.sql` keeps the same names and keys in `private.metrics_catalog()` and re-checks every
 * value (short, [A-Za-z0-9_.:-] only) before it stores anything; `events.test.ts` and `supabase/tests/metrics.mjs` compare the two.
 * A new event is: one line here, one line there, a label in `src/features/admin/labels.ts`.
 *
 * This file imports nothing, so it can be used from anywhere (the service worker, the capture popup, a Node test).
 */

/** A value from a registry (a section id, a tool id, a style id…): lowercase letters, digits, `_` and `-`. */
export const SLUG_RE = /^[a-z0-9][a-z0-9_-]{0,31}$/;
/** An error class name: `TypeError`, `ChunkLoadError`. */
export const IDENT_RE = /^[A-Za-z][A-Za-z0-9_]{0,29}$/;
/** The base name of a script file, never a path or a URL: `NotesView-3f9a2b.js`. */
export const FILE_RE = /^[A-Za-z0-9_.-]{1,40}$/;

export type PropSpec =
  | { readonly kind: 'oneOf'; readonly values: readonly string[] }
  | { readonly kind: 'slug' }
  | { readonly kind: 'ident' }
  | { readonly kind: 'file' };

const oneOf = <const V extends readonly string[]>(...values: V) => ({ kind: 'oneOf', values }) as const;
const slug = { kind: 'slug' } as const;
const ident = { kind: 'ident' } as const;
const file = { kind: 'file' } as const;

export const FOCUS_BUCKETS = ['under_15', '15_24', '25_34', '35_59', '60_plus'] as const;

export const EVENT_CATALOG = {
  // ── the app itself
  app_open: {},
  section_view: { section: slug },
  sign_in: { provider: oneOf('github', 'google', 'email', 'other') },
  sign_out: {},
  onboarding_done: {},
  tour_done: {},
  tour_skipped: {},
  // ── the search box
  omnibox_open: {},
  omnibox_action: { kind: slug },
  // ── notes, tasks, focus, tools, capture
  note_created: {},
  task_created: {},
  task_done: {},
  focus_started: {},
  focus_completed: { minutes_bucket: oneOf(...FOCUS_BUCKETS) },
  tool_used: { tool: slug },
  quick_capture_saved: { kind: oneOf('note', 'task', 'draft') },
  shortcut_added: {},
  // ── look and feel
  style_changed: { style: slug },
  theme_changed: { mode: oneOf('light', 'dark', 'system') },
  effect_changed: { effect: slug },
  roundness_changed: { radius: slug },
  wallpaper_changed: { kind: oneOf('none', 'solid', 'gradient', 'mesh', 'image', 'video') },
  home_layout_changed: { preset: slug },
  // ── people
  nowplaying_enabled: {},
  nowplaying_shared: { audience: oneOf('communities', 'everyone') },
  note_posted: {},
  heart_sent: { kind: oneOf('note', 'listening') },
  comment_sent: {},
  reply_sent: {},
  community_joined: {},
  community_created: {},
  message_sent: { surface: oneOf('community', 'chat') },
  vibeparty_created: {},
  vibeparty_joined: {},
  // ── reading, camera
  discover_opened: {},
  article_opened: {},
  camera_opened: {},
  // ── trouble (an error class and the file it came from — never the message or the stack)
  client_error: { kind: ident, where: file },
  // ── the extension itself (from the service worker's install / update hook)
  ext_install: {},
  ext_update: {},
} as const satisfies Record<string, Record<string, PropSpec>>;

export type EventName = keyof typeof EVENT_CATALOG;

type ValueOf<S> = S extends { readonly kind: 'oneOf'; readonly values: readonly (infer V)[] } ? V : string;
/** The props an event takes, typed from the catalog (a fixed list becomes a union of literals, a slug a string). */
export type EventProps<N extends EventName> = { -readonly [K in keyof (typeof EVENT_CATALOG)[N]]: ValueOf<(typeof EVENT_CATALOG)[N][K]> };

export const EVENT_NAMES = Object.keys(EVENT_CATALOG) as EventName[];

export const isEventName = (v: unknown): v is EventName => typeof v === 'string' && Object.hasOwn(EVENT_CATALOG, v);

/** The props keys an event may carry, in catalog order. */
export const propKeys = (name: EventName): string[] => Object.keys(EVENT_CATALOG[name]);

function valueOk(spec: PropSpec, value: unknown): value is string {
  if (typeof value !== 'string') return false;
  switch (spec.kind) {
    case 'oneOf':
      return spec.values.includes(value);
    case 'slug':
      return SLUG_RE.test(value);
    case 'ident':
      return IDENT_RE.test(value);
    case 'file':
      return FILE_RE.test(value);
  }
}

export type CleanEvent = { name: EventName; props: Record<string, string> };

/**
 * An event as it may be queued, or `null` if it is not one: an unknown name, a missing or invalid value, anything outside the lists.
 * Extra keys are dropped; the result has exactly the catalog's keys.
 */
export function cleanEvent(name: unknown, props?: Record<string, unknown> | null): CleanEvent | null {
  if (!isEventName(name)) return null;
  const spec = EVENT_CATALOG[name] as Record<string, PropSpec>;
  const out: Record<string, string> = {};
  for (const key of Object.keys(spec)) {
    const value = props?.[key];
    if (!valueOk(spec[key] as PropSpec, value)) return null;
    out[key] = value;
  }
  return { name, props: out };
}

/** A focus session's length as the bucket it is counted in. */
export function focusBucket(minutes: number): (typeof FOCUS_BUCKETS)[number] {
  if (!(minutes >= 15)) return 'under_15';
  if (minutes < 25) return '15_24';
  if (minutes < 35) return '25_34';
  if (minutes < 60) return '35_59';
  return '60_plus';
}

/** How the app says what it is running in. `chrome` stands for every Chromium browser (Edge, Brave, Opera…). */
export const PLATFORMS = ['chrome', 'firefox', 'other'] as const;
export type Platform = (typeof PLATFORMS)[number];
