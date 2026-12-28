/**
 * How a widget gets something from the internet.
 *
 * A new tab opens a hundred times a day, so the answer is kept on the device and only asked for again when it is older than `ttl` — in whichever tab notices
 * first; a widget that is on the canvas twice, or in three open tabs, costs one request. Nothing is asked while the page is hidden or offline, or before a
 * service that said "slow down" may be asked again. Requests carry no cookies and no referrer.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { type DataCategory, hasDataConsent } from '@/lib/dataConsent';
import { visiblePoll } from '@/lib/visiblePoll';
import { useWidgetPlace } from './frame';

export type RemoteProblem = 'offline' | 'refused' | 'forbidden' | 'limited' | 'missing' | 'consent' | 'failed';
export class RemoteError extends Error {
  constructor(
    readonly problem: RemoteProblem,
    /** Not before this many ms from now. */
    readonly wait = 0,
  ) {
    super(problem);
  }
}

export type Ask = <T>(url: string, init?: { headers?: Record<string, string>; method?: 'GET' | 'POST'; body?: string }) => Promise<T>;

const TIMEOUT = 12_000;
const LIMITED_WAIT = 60_000;
/** After a failure: a minute, then twice as long each time, up to this. */
const MAX_WAIT = 30 * 60_000;

export function problemOf(status: number): RemoteProblem {
  if (status === 401) return 'refused';
  if (status === 403) return 'forbidden'; // recognised, but not for this: usually more than a free plan covers
  if (status === 404 || status === 422) return 'missing';
  return status === 429 ? 'limited' : 'failed';
}

function retryAfter(r: Response): number {
  const reset = Number(r.headers.get('x-ratelimit-reset')) * 1000 - Date.now(); // GitHub: a moment in seconds
  const s = Number(r.headers.get('retry-after')) || (reset > 0 ? reset / 1000 : 0);
  return Number.isFinite(s) && s > 0 ? Math.min(s * 1000, 6 * 3_600_000) : LIMITED_WAIT;
}

export const askWith =
  (signal: AbortSignal, doFetch: typeof fetch = fetch): Ask =>
  async (url, init) => {
    let r: Response;
    try {
      r = await doFetch(url, { ...init, credentials: 'omit', referrerPolicy: 'no-referrer', signal: AbortSignal.any([signal, AbortSignal.timeout(TIMEOUT)]) });
    } catch (e) {
      if (signal.aborted) throw e;
      throw new RemoteError(navigator.onLine === false ? 'offline' : 'failed');
    }
    // GitHub says "limit reached" with a 403
    if (r.status === 403 && r.headers.get('x-ratelimit-remaining') === '0') throw new RemoteError('limited', retryAfter(r));
    if (!r.ok) throw new RemoteError(problemOf(r.status), r.status === 429 ? retryAfter(r) : 0);
    if (r.status === 204) return undefined as never;
    const text = await r.text();
    if (!text) return undefined as never; // (Todoist answers a write with nothing)
    try {
      return JSON.parse(text) as never;
    } catch {
      throw new RemoteError('failed');
    }
  };

// ── the cache ────────────────────────────────────────────────────────────────

const CACHE_KEY = 'pact-widget-cache';
const MAX_ENTRIES = 40;
const MAX_CHARS = 400_000;
type Entry = { at: number; v: unknown };

function readAll(): Record<string, Entry> {
  try {
    const v = JSON.parse(localStorage.getItem(CACHE_KEY) ?? '{}') as unknown;
    if (!v || typeof v !== 'object' || Array.isArray(v)) return {};
    return Object.fromEntries(Object.entries(v as Record<string, Entry | null>).filter((e): e is [string, Entry] => typeof e[1]?.at === 'number'));
  } catch {
    return {};
  }
}
/** Answers the disk had no room for: without them every look at the cache would find nothing and ask the service again, at once and for ever. */
const unsaved = new Map<string, Entry>();
function readCache<T>(key: string, check: (v: unknown) => v is T): { at: number; v: T } | null {
  const [mine, disk] = [unsaved.get(key), readAll()[key]];
  const e = mine && !(disk && disk.at > mine.at) ? mine : disk;
  return e && e.at <= Date.now() + 60_000 && check(e.v) ? { at: e.at, v: e.v } : null;
}
export function writeCache(key: string, v: unknown, at = Date.now()): void {
  const kept: Array<[string, Entry]> = Object.entries(readAll()).filter(([k]) => k !== key);
  kept.push([key, { at, v }]);
  kept.sort((a, b) => b[1].at - a[1].at);
  let chars = 0;
  const out = kept.slice(0, MAX_ENTRIES).filter(([k, e]) => {
    const size = k.length + JSON.stringify(e).length;
    if (chars + size > MAX_CHARS) return false;
    chars += size;
    return true;
  });
  unsaved.set(key, { at, v });
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify(Object.fromEntries(out)));
    if (out.some(([k]) => k === key)) unsaved.delete(key);
  } catch {
    /* full: kept for as long as the page is open */
  }
}

/** Not to be asked again before this moment and why (per key), and requests under way. Shared by every widget on the page. */
const notBefore = new Map<string, { until: number; problem: RemoteProblem }>();
const blocked = (key: string) => {
  const b = notBefore.get(key);
  return b && Date.now() < b.until ? b : null;
};
const failures = new Map<string, number>();
const running = new Map<string, Promise<unknown>>();
const listeners = new Set<(key: string) => void>();
/** Something changed that may cure a refusal (a key was attached, consent was given): forget the waiting times and let every widget ask again now. */
export function retryAll(): void {
  notBefore.clear();
  failures.clear();
  for (const l of listeners) l('*');
}
/** Tests. */
export function resetRemote(): void {
  notBefore.clear();
  failures.clear();
  running.clear();
  unsaved.clear();
}

export type RemoteSpec<T> = {
  /** Identifies the answer: everything that changes it (place, unit, list) — never a secret. null = nothing to ask yet. */
  key: string | null;
  /** How long an answer is good for, ms. */
  ttl: number;
  load: (ask: Ask) => Promise<T>;
  /** Is this a usable answer? Guards what comes out of the cache (an older version of pact may have put it there) and off the network. Module-level function. */
  check: (v: unknown) => v is T;
  /** Shown in the gallery. */
  demo: T;
  /** Firefox: the kinds of data this sends, which the person must have allowed (RemoteView asks). */
  consent?: readonly DataCategory[];
};
export type Remote<T> = {
  data: T | null;
  /** When the data was fetched (ms). */
  at: number | null;
  problem: RemoteProblem | null;
  loading: boolean;
  refresh: () => void;
};

export function useRemote<T>(spec: RemoteSpec<T>): Remote<T> {
  const { preview } = useWidgetPlace();
  const { key, ttl } = spec;
  const latest = useRef(spec);
  latest.current = spec;
  const [state, setState] = useState<{ key: string | null; data: T | null; at: number | null; problem: RemoteProblem | null; loading: boolean }>(() => {
    const hit = key && !preview ? readCache(key, spec.check) : null;
    return { key, data: hit?.v ?? null, at: hit?.at ?? null, problem: null, loading: key !== null && !hit };
  });

  const run = useCallback(
    async (force: boolean) => {
      if (!key || preview) return;
      const { load, check, consent } = latest.current;
      const show = () => {
        const hit = readCache(key, check);
        if (hit) setState({ key, data: hit.v, at: hit.at, problem: null, loading: false });
        return hit;
      };
      const hit = show();
      if (!force && hit && Date.now() - hit.at < ttl) return;
      const wait = blocked(key);
      if (wait) return setState({ key, data: hit?.v ?? null, at: hit?.at ?? null, problem: wait.problem, loading: false });
      setState((s) => (s.key === key ? { ...s, loading: true } : { key, data: hit?.v ?? null, at: hit?.at ?? null, problem: null, loading: true }));
      try {
        // asked for by hand (or after a change was sent): an answer already on its way may be from before it
        if (force) await running.get(key)?.catch(() => {});
        let job = running.get(key) as Promise<T> | undefined;
        if (!job) {
          job = (async () => {
            if (consent?.length && !(await hasDataConsent(consent))) throw new RemoteError('consent');
            const v = await load(askWith(new AbortController().signal));
            if (!check(v)) throw new RemoteError('failed');
            writeCache(key, v);
            return v;
          })();
          running.set(key, job);
          void job.catch(() => {}).finally(() => running.delete(key));
        }
        const v = await job;
        failures.delete(key);
        // (the settings may have changed while it was on its way)
        setState((s) => (s.key === key ? { key, data: v, at: Date.now(), problem: null, loading: false } : s));
        for (const l of listeners) l(key);
      } catch (e) {
        const problem = e instanceof RemoteError ? e.problem : 'failed';
        // A service in trouble is left alone for longer each time; "offline" is retried as soon as the connection is back (visiblePoll does that).
        // (Several widgets may have waited for the same failed request: it counts once.)
        if (problem !== 'offline' && !blocked(key)) {
          const n = failures.get(key) ?? 0;
          failures.set(key, n + 1);
          const pause = Math.max(e instanceof RemoteError ? e.wait : 0, Math.min(MAX_WAIT, 60_000 * 2 ** n));
          notBefore.set(key, { until: Date.now() + pause, problem });
        }
        setState((s) => (s.key === key ? { ...s, problem, loading: false } : s));
      }
    },
    [key, ttl, preview],
  );

  useEffect(() => {
    if (!key || preview) return;
    void run(false);
    const heard = (k: string) => {
      if (k === key || k === '*') void run(false);
    };
    listeners.add(heard);
    // looks once a minute whether the answer is old, or whether a failed one may be tried again: cheap, and asks nobody until one of them is so
    const stop = visiblePoll(() => run(false), 60_000, { resumeAfterMs: 30_000 });
    return () => {
      listeners.delete(heard);
      stop();
    };
  }, [run, key, preview]);

  const refresh = useCallback(() => void run(true), [run]);
  if (preview) return { data: spec.demo, at: Date.now(), problem: null, loading: false, refresh };
  // the settings changed and the effect hasn't run yet: never show the old place's answer under the new place's name
  if (state.key !== key) return { data: null, at: null, problem: null, loading: key !== null, refresh };
  return { data: state.data, at: state.at, problem: state.problem, loading: state.loading, refresh };
}
