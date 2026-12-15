/**
 * Is there a network right now? One answer for the whole app, so nothing has to guess and nothing has to hammer a connection that isn't there.
 *
 * Two signals feed it:
 *   • HARD — `navigator.onLine === false` (airplane mode, Wi-Fi off) and the browser's `online` / `offline` events. Reliable in the "offline"
 *     direction; it says nothing about a Wi-Fi network that has no internet behind it.
 *   • SOFT — the backend didn't answer. Every request the Supabase client makes goes through `withConnectivity` below; `SOFT_AFTER`
 *     requests in a row that failed at the network level (no response of any kind) with no answer in between mean "unreachable", even
 *     though `navigator.onLine` is still true (captive portal, router without upstream, DNS down).
 *
 * While offline the client's requests fail at once with the same `TypeError: Failed to fetch` the browser would have produced — no request
 * leaves the machine, so polling loops, background refreshes and "load" calls cost nothing and every caller's existing offline handling
 * (they all have some) runs immediately instead of after a timeout. A PROBE — one real request — is let through now and then (soft: after
 * 3 s, doubling to 1 min; hard: after 5 s, doubling to 5 min — only a safety net for a browser that wrongly reports "offline"). Any answer
 * at all, even a 401 or a 500, proves the server is reachable and ends the offline state. The `online` event ends it at once.
 *
 * Nothing here knows about Supabase, React or the page: the environment (clock, `navigator.onLine`, events) is injected so the state
 * machine is tested without a browser.
 */

export type Gate = 'go' | 'probe' | 'block';

export type ConnectivityEnv = {
  /** `navigator.onLine`. */
  onLine(): boolean;
  now(): number;
  /** Follow the browser's connection and tab signals. Returns the remover. */
  listen(handlers: { online(): void; offline(): void; visible(): void }): () => void;
};

/** Consecutive network-level failures (with no answer between them) that make the server count as unreachable. */
export const SOFT_AFTER = 3;
export const SOFT_PROBE_FIRST_MS = 3_000;
export const SOFT_PROBE_MAX_MS = 60_000;
export const HARD_PROBE_FIRST_MS = 5_000;
export const HARD_PROBE_MAX_MS = 5 * 60_000;
/** A probe that has neither answered nor failed after this long is forgotten (a request that hangs). */
const PROBE_STALE_MS = 20_000;

export type Connectivity = {
  /** True when the browser says it is offline, or the backend can't be reached. */
  offline(): boolean;
  /** The browser itself says it is offline (and no answer has proved otherwise). */
  hardOffline(): boolean;
  /** May a request leave now? `probe` = yes, as the single test request of an offline period; `block` = fail it without sending. */
  gate(): Gate;
  /** A response came back (any status): the server is reachable. */
  answered(): void;
  /** A request failed at the network level (no response). */
  unreachable(): void;
  /** The server is known to be unreachable (a test request just failed): offline now, without waiting for `SOFT_AFTER` failures. */
  markUnreachable(): void;
  /** Called when `offline()` changes, with the new value. Returns the remover. */
  subscribe(fn: (offline: boolean) => void): () => void;
  /** Called each time the connection comes back (offline → online). Returns the remover. */
  onBackOnline(fn: () => void): () => void;
  /** Counts the times the connection came back — a key for things that gave up while it was gone and should try again. */
  epoch(): number;
  /** Forget everything (tests). */
  reset(): void;
};

export function createConnectivity(env: ConnectivityEnv): Connectivity {
  /** The browser said "offline", but a response arrived anyway: believe the response (until the next `offline` event). */
  let forcedOnline = false;
  let soft = false;
  let failures = 0;
  let probing = false;
  let probeStartedAt = 0;
  let probeAttempts = 0;
  let probeAt = 0;
  let epoch = 0;
  let last = false;
  const listeners = new Set<(offline: boolean) => void>();
  const backListeners = new Set<() => void>();

  const hard = () => !forcedOnline && !env.onLine();
  const offline = () => hard() || soft;

  const delay = (attempts: number) => {
    const [first, max] = hard() ? [HARD_PROBE_FIRST_MS, HARD_PROBE_MAX_MS] : [SOFT_PROBE_FIRST_MS, SOFT_PROBE_MAX_MS];
    return Math.min(max, first * 2 ** Math.min(attempts, 12));
  };
  const scheduleProbe = () => {
    probing = false;
    probeAttempts = 0;
    probeAt = env.now() + delay(0);
  };

  /** Tell the subscribers if `offline()` changed. */
  const settle = () => {
    const now = offline();
    if (now === last) return;
    last = now;
    if (!now) epoch++;
    for (const fn of [...listeners]) {
      try {
        fn(now);
      } catch {
        /* one subscriber's mistake must not stop the others */
      }
    }
    if (!now) {
      for (const fn of [...backListeners]) {
        try {
          fn();
        } catch {
          /* as above */
        }
      }
    }
  };

  last = offline();
  if (last) scheduleProbe();

  env.listen({
    online() {
      forcedOnline = false;
      soft = false;
      failures = 0;
      probing = false;
      probeAttempts = 0;
      settle();
    },
    offline() {
      forcedOnline = false;
      if (!soft) scheduleProbe();
      settle();
    },
    visible() {
      // someone is looking at the page again: let the next request be the test, instead of waiting out the back-off
      if (soft && !probing) probeAt = Math.min(probeAt, env.now());
    },
  });

  return {
    offline,
    hardOffline: hard,
    gate() {
      if (!offline()) return 'go';
      const t = env.now();
      if (probing && t - probeStartedAt < PROBE_STALE_MS) return 'block';
      if (t >= probeAt) {
        probing = true;
        probeStartedAt = t;
        return 'probe';
      }
      return 'block';
    },
    answered() {
      failures = 0;
      probing = false;
      probeAttempts = 0;
      if (!env.onLine()) forcedOnline = true;
      soft = false;
      settle();
    },
    unreachable() {
      failures++;
      if (probing) {
        probing = false;
        probeAttempts++;
        probeAt = env.now() + delay(probeAttempts);
      }
      if (!soft && failures >= SOFT_AFTER) {
        soft = true;
        scheduleProbe();
      }
      settle();
    },
    markUnreachable() {
      failures = SOFT_AFTER;
      if (!soft) {
        soft = true;
        scheduleProbe();
      }
      settle();
    },
    subscribe(fn) {
      listeners.add(fn);
      return () => void listeners.delete(fn);
    },
    onBackOnline(fn) {
      backListeners.add(fn);
      return () => void backListeners.delete(fn);
    },
    epoch: () => epoch,
    reset() {
      forcedOnline = false;
      soft = false;
      failures = 0;
      probing = false;
      probeAttempts = 0;
      probeAt = 0;
      last = offline();
    },
  };
}

const browserEnv: ConnectivityEnv = {
  onLine: () => typeof navigator === 'undefined' || navigator.onLine !== false,
  now: () => Date.now(),
  listen({ online, offline, visible }) {
    if (typeof window === 'undefined') return () => {};
    const onVisibility = () => {
      if (document.visibilityState === 'visible') visible();
    };
    // capture phase: this runs before any other `online` listener on the window, so by the time they ask for something the gate is already open
    window.addEventListener('online', online, true);
    window.addEventListener('offline', offline, true);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('online', online, true);
      window.removeEventListener('offline', offline, true);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  },
};

/** The app's one connectivity state. */
export const connectivity: Connectivity = createConnectivity(browserEnv);

export const isOffline = (): boolean => connectivity.offline();

/** A request that never got an answer: the browser's own network failure is a `TypeError` ("Failed to fetch", "Load failed", "NetworkError…"). */
export const isNetworkFailure = (e: unknown): boolean =>
  e instanceof TypeError || (typeof e === 'object' && e !== null && (e as { name?: unknown }).name === 'TypeError');

/** What the client's `fetch` says about answers it replays from memory (see supabase/breaker.ts): it never touched the network. */
const HELD_HEADER = 'x-pact-held';

/**
 * Wrap a `fetch` so it follows the connectivity state: while offline the request is failed at once, without being sent (one in a
 * while a probe goes through); every real answer or network failure is reported back.
 */
export function withConnectivity(inner: typeof fetch, c: Connectivity = connectivity): typeof fetch {
  return async (input, init) => {
    if (c.gate() === 'block') throw new TypeError('Failed to fetch');
    let res: Response;
    try {
      res = await inner(input, init);
    } catch (err) {
      if (isNetworkFailure(err)) c.unreachable();
      throw err;
    }
    if (res.headers.get(HELD_HEADER) !== '1') c.answered();
    return res;
  };
}
