/**
 * What is switched on, for the whole page. The rules, in order of importance:
 *
 *   1. FAIL OPEN. Until the server has said "off" for a feature, it is on: no answer yet, a failed request, an unreadable answer, a missing key and a
 *      server that lacks the function all mean "on". Nothing is ever shown as "disabled" before the first answer, and nothing waits for it.
 *   2. CHEAP. One read when the new-tab page starts, then at most one every 10 minutes while the page is visible (`visiblePoll`: nothing runs while it is
 *      hidden or the browser is offline). The time of the last attempt is kept in localStorage, so every tab and every new tab together make at most one
 *      request per 10 minutes. No Realtime channel, no per-feature requests.
 *   3. LAST KNOWN ANSWER. The last good answer is kept in localStorage (`pact-flags`) and used at once on the next start — and while offline. An
 *      answer older than a week is ignored (a switch that was off must not stay off for ever on a browser that cannot reach the server).
 *   4. SILENT. A failure shows nothing and toasts nothing; the next tick tries again (the request breaker slows down a server that keeps refusing).
 *
 * The toolbar popup is an extension page like the new tab: it reads the stored answer and never asks the server (it has no client of its own).
 */
import { create } from 'zustand';
import { type VisiblePollOptions, visiblePoll } from '@/lib/visiblePoll';
import { type FlagsApi, getFlagsApi } from './api';
import { FLAG_DEFAULTS, FLAGS_CACHE_MAX_AGE_MS, type FlagKey, type Flags } from './keys';
import { flagsEqual, isFlagsPayload, parseFlags, parseFlagsQuery } from './parse';

/** localStorage key of the last good answer. Not personal data: kept when another account signs in, not in backups (see storageLifecycle.test.ts). */
export const FLAGS_CACHE_KEY = 'pact-flags';
/** At most one request per this long, across all tabs. */
export const FLAGS_REFRESH_MS = 10 * 60_000;
/** The poll ticks a little after the refresh interval, so a tick is never skipped for being a few milliseconds early. */
const POLL_MS = FLAGS_REFRESH_MS + 5_000;

export { FLAGS_CACHE_MAX_AGE_MS };

type KV = { getItem(key: string): string | null; setItem(key: string, value: string): void };
type Cached = { flags: Flags | null /** when the last good answer arrived */; at: number /** when a request was last started, good or not */; tried: number };

export type FlagsDeps = {
  api?: () => Promise<FlagsApi>;
  /** Where the last answer is kept. Default: localStorage (when there is one). */
  storage?: KV | null;
  now?: () => number;
  poll?: VisiblePollOptions;
  /** Dev builds only: flags pinned from the address bar. They win over everything and nothing is requested or stored. */
  pinned?: Partial<Flags> | null;
};

export type FlagsState = {
  flags: Flags;
  /** An answer (from the server or from what was stored) has been applied. */
  known: boolean;
  /** When that answer came from the server (0 = none). A stored answer keeps its own time, so a copy never makes an old answer look new. */
  at: number;
  /** Ask the server, unless someone (this tab or another) asked within the last 10 minutes. `force` always asks. Never throws. */
  refresh(force?: boolean): Promise<void>;
  /** Start reading: now, and every 10 minutes while the page is visible. Returns the stop function. */
  start(): () => void;
  /** Take an answer the owner just caused (the admin panel): applied and stored like one from the server. */
  apply(raw: unknown): void;
};

function defaultStorage(): KV | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

export function createFlagsStore(deps: FlagsDeps = {}) {
  const now = deps.now ?? Date.now;
  const store = deps.pinned ? null : deps.storage === undefined ? defaultStorage() : deps.storage;
  const loadApi = deps.api ?? getFlagsApi;

  const readCache = (): Cached | null => {
    try {
      const raw = store?.getItem(FLAGS_CACHE_KEY);
      if (!raw || raw.length > 4_000) return null;
      const v = JSON.parse(raw) as Partial<Cached> | null;
      if (!v || typeof v !== 'object') return null;
      const t = now();
      const time = (n: unknown) => (typeof n === 'number' && Number.isFinite(n) && n > 0 && n <= t + 60_000 ? n : 0);
      const at = time(v.at);
      return { flags: at && isFlagsPayload(v.flags) ? parseFlags(v.flags) : null, at, tried: time(v.tried) };
    } catch {
      return null;
    }
  };
  const writeCache = (c: Cached) => {
    try {
      store?.setItem(FLAGS_CACHE_KEY, JSON.stringify(c));
    } catch {
      /* storage blocked or full: this page still has the answer */
    }
  };

  const fromCache = (): Flags | null => {
    const c = readCache();
    return c?.flags && now() - c.at < FLAGS_CACHE_MAX_AGE_MS ? c.flags : null;
  };

  const pinned: Flags | null = deps.pinned ? { ...FLAG_DEFAULTS, ...deps.pinned } : null;
  const restored = pinned ?? fromCache();

  let inflight: Promise<void> | null = null;
  /** Counts what the owner set from this page: a read that was asked before it is older, however late it arrives. */
  let applied = 0;

  const useFlags = create<FlagsState>()((set, get) => {
    const adopt = (flags: Flags, at: number) => {
      // (the same answer keeps the same object, so nothing that reads one switch re-renders)
      set({ flags: flagsEqual(get().flags, flags) ? get().flags : flags, known: true, at });
    };
    return {
      flags: restored ?? { ...FLAG_DEFAULTS },
      known: restored !== null,
      at: pinned ? now() : (readCache()?.at ?? 0),

      async refresh(force = false) {
        if (pinned) return;
        if (inflight) return inflight;
        const t = now();
        const c = readCache();
        const last = Math.max(c?.at ?? 0, c?.tried ?? 0);
        if (!force && last > 0 && t - last < FLAGS_REFRESH_MS) return;
        // marked before the request goes out, so a second tab that starts right now sees it and stays quiet
        writeCache({ flags: c?.flags ?? null, at: c?.at ?? 0, tried: t });
        const asked = applied;
        inflight = (async () => {
          try {
            const raw = await (await loadApi()).read();
            if (!isFlagsPayload(raw) || asked !== applied) return; // not an answer: whatever was known stays
            const flags = parseFlags(raw);
            const at = now();
            writeCache({ flags, at, tried: at });
            adopt(flags, at);
          } catch {
            /* offline, refused, no such function yet: the last known answer stays; the next tick tries again */
          }
        })().finally(() => {
          inflight = null;
        });
        return inflight;
      },

      apply(raw) {
        if (pinned || !isFlagsPayload(raw)) return;
        applied++;
        const flags = parseFlags(raw);
        const at = now();
        writeCache({ flags, at, tried: at });
        adopt(flags, at);
      },

      start() {
        if (pinned) return () => {};
        // another tab has just read it: take its answer without asking
        const onStorage = (e: StorageEvent) => {
          if (e.key !== FLAGS_CACHE_KEY || e.storageArea !== window.localStorage) return;
          const c = readCache();
          if (c?.flags && now() - c.at < FLAGS_CACHE_MAX_AGE_MS) adopt(c.flags, c.at);
        };
        if (typeof window !== 'undefined') window.addEventListener('storage', onStorage);
        // `resumeAfterMs: 0`: coming back to the page checks at once — which costs a look at localStorage unless 10 minutes have really passed
        const stop = visiblePoll(() => get().refresh(), POLL_MS, { immediate: true, resumeAfterMs: 0, ...deps.poll });
        return () => {
          stop();
          if (typeof window !== 'undefined') window.removeEventListener('storage', onStorage);
        };
      },
    };
  });
  return useFlags;
}

/**
 * Dev builds only: `?flags=party:off,gifs:off` on the page pins those switches so the disabled states can be looked at. `import.meta.env.DEV` is a
 * literal `false` in a production build, so this whole branch — including its message — is removed from it. (A page address must never be able to
 * switch a feature off, or on, for real.)
 */
export function devPinnedFlags(search: string, dev: boolean): Partial<Flags> | null {
  if (!dev) return null;
  const pinned = parseFlagsQuery(search);
  return Object.keys(pinned).length > 0 ? pinned : null;
}

const pinnedFromAddress = (): Partial<Flags> | null => {
  if (import.meta.env.DEV) {
    const pinned = devPinnedFlags(typeof location === 'undefined' ? '' : location.search, true);
    if (pinned) console.info('[flags] pinned by ?flags= (development build only)', pinned);
    return pinned;
  }
  return null;
};

export const useFlagsStore = createFlagsStore({ pinned: pinnedFromAddress() });

/** Is this feature on? On until the server has said otherwise — never "off" before the first answer. */
export const useFlag = (key: FlagKey): boolean => useFlagsStore((s) => s.flags[key]);
/** The same, outside React (hotkeys, store actions, the toolbar popup). */
export const flagOn = (key: FlagKey): boolean => useFlagsStore.getState().flags[key];
/** Start reading the flags (the new-tab page, once). */
export const startFlags = (): (() => void) => useFlagsStore.getState().start();
