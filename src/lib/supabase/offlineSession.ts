/**
 * Keeps an expired sign-in from stalling the app when there is no network.
 *
 * supabase-js refreshes an access token (they last an hour) before it hands the session out. With no connection that refresh retries with
 * a growing back-off for about 25 seconds while holding the client's internal lock — and every request the app makes (profile, notes,
 * unread counts, Discover…) waits behind it, then goes out with the anonymous key. A person who opens a new tab on a plane saw sections
 * "loading" for half a minute, and the sign-out button didn't answer. It also made coming back online slow: a failed refresh is
 * remembered for a minute.
 *
 * This is the client's `auth.storage`. It reads the session from localStorage as usual, except that when the access token is due a refresh
 * and the server can't be reached it reports the same session with a later `expires_at`. The client then neither tries to refresh nor
 * holds the lock; requests fail at once at the connectivity gate (lib/offline) instead. The stored value is never changed, so the moment
 * the connection is back the real expiry is seen and the token is refreshed normally. Writes go straight through.
 *
 * "Can't be reached": the connectivity state says so, or — the first time a token needs refreshing in this page, when nothing has been
 * tried yet — one tiny `no-cors` request to the project says so (a Wi-Fi network without internet leaves `navigator.onLine` true).
 */
import type { Connectivity } from '@/lib/offline';

/** What this wraps: `localStorage`. */
export type StorageLike = {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
};
/** What the client's `auth.storage` option accepts (a value or a promise of one). */
export type AuthStorage = {
  getItem(key: string): string | null | Promise<string | null>;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
};

/** supabase-js treats a session as due for a refresh this long before the access token really expires (3 ticks of 30 s). */
export const REFRESH_MARGIN_MS = 90_000;
/** How far ahead an offline session is reported to expire — re-computed on every read, so it never runs out while offline. */
export const OFFLINE_LEASE_S = 10 * 60;
/** How long the one reachability test may take before the server counts as unreachable. */
export const PROBE_TIMEOUT_MS = 3_000;
/** The answer of a reachability test is reused for this long. */
const PROBE_REUSE_MS = 10_000;

type Parsed = { expires_at: number; refresh_token: string } & Record<string, unknown>;

function parse(raw: string): Parsed | null {
  try {
    const v = JSON.parse(raw) as unknown;
    if (!v || typeof v !== 'object') return null;
    const s = v as Record<string, unknown>;
    if (typeof s.expires_at !== 'number' || !Number.isFinite(s.expires_at) || typeof s.refresh_token !== 'string' || !s.refresh_token) return null;
    return s as Parsed;
  } catch {
    return null;
  }
}

/** Does this stored session (JSON) have an access token that supabase-js would try to refresh now? */
export function dueForRefresh(raw: string, nowMs: number): boolean {
  const s = parse(raw);
  return s !== null && s.expires_at * 1000 - nowMs < REFRESH_MARGIN_MS;
}

/** The stored session with `expires_at` moved ahead — or the same text when it doesn't need it (or isn't a session we understand). */
export function withOfflineLease(raw: string, nowMs: number): string {
  const s = parse(raw);
  if (!s || s.expires_at * 1000 - nowMs >= REFRESH_MARGIN_MS) return raw;
  return JSON.stringify({ ...s, expires_at: Math.floor(nowMs / 1000) + OFFLINE_LEASE_S });
}

export type OfflineSessionDeps = {
  base: StorageLike;
  /** The key the session lives under (`pact-auth`); every other key passes through untouched. */
  key: string;
  connectivity: Connectivity;
  /** Where to send the one reachability test (any response at all counts), or null to skip the test. */
  probeUrl: string | null;
  fetch?: typeof fetch;
  now?: () => number;
};

export function createOfflineSessionStorage(deps: OfflineSessionDeps): AuthStorage {
  const { base, key, connectivity: c } = deps;
  const now = deps.now ?? Date.now;
  const doFetch = deps.fetch ?? ((input, init) => fetch(input, init));
  let probe: Promise<void> | null = null;
  let probedAt = 0;

  /** Settle whether the server can be reached; afterwards `c.offline()` is the answer. */
  const test = (): Promise<void> => {
    if (probe && now() - probedAt < PROBE_REUSE_MS) return probe;
    probedAt = now();
    probe = (async () => {
      if (!deps.probeUrl) return;
      const ctl = new AbortController();
      const timer = setTimeout(() => ctl.abort(), PROBE_TIMEOUT_MS);
      try {
        // `no-cors`: we only care that SOMETHING answered, not what — and the answer needs no CORS headers to count
        await doFetch(deps.probeUrl, { mode: 'no-cors', cache: 'no-store', credentials: 'omit', signal: ctl.signal });
        c.answered();
      } catch {
        c.markUnreachable();
      } finally {
        clearTimeout(timer);
      }
    })();
    return probe;
  };

  return {
    getItem(k) {
      const raw = base.getItem(k);
      if (k !== key || raw === null || !dueForRefresh(raw, now())) return raw;
      if (c.offline()) return withOfflineLease(raw, now());
      // due a refresh and nothing known yet about the connection: find out first (a few ms online, instant when DNS is down)
      return test().then(() => {
        const fresh = base.getItem(k);
        return fresh !== null && c.offline() ? withOfflineLease(fresh, now()) : fresh;
      });
    },
    setItem: (k, v) => base.setItem(k, v),
    removeItem: (k) => base.removeItem(k),
  };
}
