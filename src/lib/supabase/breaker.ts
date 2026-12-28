/**
 * The one place that stops pact from hammering a backend that has already said no.
 *
 * Almost every background loop in the app (unread counts, profile lookups, Activity polls, Now playing, notes sync…) goes through
 * the one Supabase client, and when the answer is a refusal that repeating cannot fix — the session was rejected (401/403), or the
 * migration for a table / function / column is not applied (404, or 400 "column does not exist") — each of them used to ask again on
 * its own rhythm, per tab. A project with a missing migration or a client with a dead session turned into thousands of requests.
 *
 * This wraps `fetch` for the client (see client.ts) and, for READS (GET/HEAD) and RPC calls to `/rest/v1/`:
 *
 *   • auth refusals (401/403 from PostgREST) are remembered per (access token, endpoint). The same request, with the same token, is
 *     answered from memory — with the very same status and body, so every caller's own error handling works unchanged — for 10 s,
 *     then 20 s, 40 s … at most 5 minutes (±20 % jitter, so open tabs don't retry in step). A refreshed or new token is a different
 *     key, so signing in or a token refresh resumes at once, and a success clears the memory.
 *   • "this isn't in the database" (PGRST202/204/205, 42P01/42703/42883, or the same said in words) is remembered per endpoint (and per
 *     `select=` list, so a caller's own column fallback still gets through) for about a minute, and it is kept in localStorage: every open
 *     tab and the next page load share it instead of asking again. After that one request tries again. It is short on purpose: the usual
 *     reason for "not in the database" is a migration that has not been pasted yet, and the person who then pastes it must see the
 *     feature work within a minute — not after a quarter of an hour of the app insisting it is unavailable.
 *
 * Writes to tables (POST/PATCH/DELETE) are never held back: they are things a person just did, and their errors are about the data.
 * Network failures (no answer at all) are not remembered either — the callers' own offline handling covers them.
 */

export type KV = { getItem(key: string): string | null; setItem(key: string, value: string): void };

export type BreakerDeps = {
  fetch: typeof fetch;
  now?: () => number;
  /** 0 ≤ r < 1; used only to spread retries out. */
  random?: () => number;
  /** Where "this isn't in the database" is kept between pages. Default: localStorage (when there is one). */
  store?: KV | null;
};

export const MISSING_KEY = 'pact-api-missing';
/** How long "not in the database" is believed (±20 %). A request storm becomes one question a minute per endpoint, for all tabs together. */
export const MISSING_MS = 60_000;
export const AUTH_BASE_MS = 10_000;
export const AUTH_MAX_MS = 5 * 60_000;
const MAX_REMEMBERED = 100;
const MAX_STORED = 30;

type Failure = { status: number; body: { code?: string; message?: string; details?: string | null; hint?: string | null } };
type AuthEntry = Failure & { n: number; until: number };
type MissingEntry = Failure & { until: number };

const SCHEMA_CODES = new Set(['42P01', '42703', '42883', 'PGRST202', 'PGRST204', 'PGRST205']);
const AUTH_CODES = new Set(['PGRST301', 'PGRST302', 'PGRST303']);

/** A missing table / column / function, by code or by what the message says. */
export function isSchemaMissing(status: number, body: { code?: unknown; message?: unknown } | null): boolean {
  if (status !== 400 && status !== 404) return false;
  const code = typeof body?.code === 'string' ? body.code : '';
  const message = typeof body?.message === 'string' ? body.message : '';
  return SCHEMA_CODES.has(code) || /does not exist|schema cache|could not find the (table|function|.* column)/i.test(message);
}

/** The server refusing who is asking (a bad / expired token, or no permission for this endpoint at all). */
export function isAuthRefusal(status: number, body: { code?: unknown; message?: unknown } | null): boolean {
  if (status !== 401 && status !== 403) return false;
  const code = typeof body?.code === 'string' ? body.code : '';
  const message = typeof body?.message === 'string' ? body.message : '';
  // A 403 that says "this row violates a policy" is a rule about THAT write, not about the endpoint: only whole-endpoint refusals are held back.
  return status === 401 || AUTH_CODES.has(code) || /\bjwt\b|permission denied (for|to)/i.test(message);
}

/** How long to wait after the `n`-th refusal in a row (before jitter). */
export const authDelay = (n: number): number => Math.min(AUTH_MAX_MS, AUTH_BASE_MS * 2 ** Math.max(0, n - 1));

const jitter = (ms: number, random: () => number) => Math.round(ms * (0.8 + random() * 0.4));

function headerOf(input: RequestInfo | URL, init: RequestInit | undefined, name: string): string | null {
  const h = init?.headers;
  if (h) {
    if (typeof Headers !== 'undefined' && h instanceof Headers) return h.get(name);
    if (Array.isArray(h)) return h.find(([k]) => k.toLowerCase() === name.toLowerCase())?.[1] ?? null;
    const hit = Object.entries(h as Record<string, string>).find(([k]) => k.toLowerCase() === name.toLowerCase());
    if (hit) return hit[1];
  }
  if (typeof Request !== 'undefined' && input instanceof Request) return input.headers.get(name);
  return null;
}

function parseUrl(input: RequestInfo | URL): URL | null {
  try {
    if (typeof input === 'string') return new URL(input);
    if (input instanceof URL) return input;
    if (typeof Request !== 'undefined' && input instanceof Request) return new URL(input.url);
  } catch {
    /* not a URL we understand: let it through */
  }
  return null;
}

const cleanBody = (b: unknown): Failure['body'] => {
  const o = (typeof b === 'object' && b !== null ? b : {}) as Record<string, unknown>;
  const pick = (v: unknown, max: number) => (typeof v === 'string' ? v.slice(0, max) : undefined);
  return { code: pick(o.code, 20), message: pick(o.message, 300), details: pick(o.details, 300) ?? null, hint: pick(o.hint, 300) ?? null };
};

const replay = (f: Failure): Response =>
  new Response(JSON.stringify(f.body), { status: f.status, headers: { 'content-type': 'application/json', 'x-pact-held': '1' } });

function defaultStore(): KV | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

export type Breaker = {
  fetch: typeof fetch;
  /** Forget everything held back (tests; sign-out). */
  reset(): void;
};

export function createBreaker(deps: BreakerDeps): Breaker {
  const now = deps.now ?? Date.now;
  const random = deps.random ?? Math.random;
  const store = deps.store === undefined ? defaultStore() : deps.store;
  const auth = new Map<string, AuthEntry>();
  let rawSeen: string | null = null;
  let missingSeen: Record<string, MissingEntry> = {};

  const readMissing = (): Record<string, MissingEntry> => {
    try {
      const raw = store?.getItem(MISSING_KEY) ?? null;
      if (raw === rawSeen) return missingSeen;
      rawSeen = raw;
      const out: Record<string, MissingEntry> = {};
      const parsed = raw && raw.length < 100_000 ? (JSON.parse(raw) as unknown) : null;
      if (parsed && typeof parsed === 'object') {
        // (never believed longer than it could have been set for: a clock that was ahead when it was written would hold it for months)
        for (const [k, v] of Object.entries(parsed as Record<string, unknown>).slice(0, MAX_STORED)) {
          const e = v as Partial<MissingEntry> | null;
          if (e && typeof e.until === 'number' && typeof e.status === 'number' && e.until > now() && e.until - now() <= MISSING_MS * 1.2)
            out[k] = { until: e.until, status: e.status, body: cleanBody(e.body) };
        }
      }
      missingSeen = out;
    } catch {
      missingSeen = {};
    }
    return missingSeen;
  };
  const writeMissing = (next: Record<string, MissingEntry>) => {
    const t = now();
    const live = Object.entries(next)
      .filter(([, e]) => e.until > t)
      .sort((a, b) => b[1].until - a[1].until)
      .slice(0, MAX_STORED);
    missingSeen = Object.fromEntries(live);
    try {
      rawSeen = JSON.stringify(missingSeen);
      store?.setItem(MISSING_KEY, rawSeen);
    } catch {
      rawSeen = null; // storage blocked or full: this page still remembers
    }
  };

  const guardedFetch: typeof fetch = async (input, init) => {
    const url = parseUrl(input);
    const method = (init?.method ?? (typeof Request !== 'undefined' && input instanceof Request ? input.method : 'GET')).toUpperCase();
    const isRpc = url?.pathname.startsWith('/rest/v1/rpc/') === true;
    const watched = url?.pathname.startsWith('/rest/v1/') && (method === 'GET' || method === 'HEAD' || (isRpc && method === 'POST'));
    if (!watched || !url) return deps.fetch(input, init);

    const read = method === 'GET' || method === 'HEAD';
    const endpoint = `${method} ${url.pathname}${read ? `?select=${url.searchParams.get('select') ?? ''}` : ''}`;
    const bearer = (headerOf(input, init, 'authorization') ?? '').replace(/^Bearer\s+/i, '');
    const who = bearer.slice(-24); // enough to tell one token from the next; never stored
    const authKey = `${who}|${endpoint}`;
    const t = now();

    const heldAuth = auth.get(authKey);
    if (heldAuth && t < heldAuth.until) return replay(heldAuth);
    const heldMissing = readMissing()[endpoint];
    if (heldMissing && t < heldMissing.until) return replay(heldMissing);

    const res = await deps.fetch(input, init);
    if (res.ok) {
      if (heldAuth) auth.delete(authKey);
      return res;
    }
    if (res.status !== 400 && res.status !== 401 && res.status !== 403 && res.status !== 404) return res;

    let body: Failure['body'];
    try {
      body = cleanBody(await res.clone().json());
    } catch {
      body = {}; // an answer with no readable body (a gateway's bare 401) is still a refusal
    }
    const at = now();
    if (isAuthRefusal(res.status, body)) {
      const n = (heldAuth?.n ?? 0) + 1;
      auth.set(authKey, { n, status: res.status, body, until: at + jitter(authDelay(n), random) });
      if (auth.size > MAX_REMEMBERED) for (const [k, e] of auth) if (e.until <= at) auth.delete(k);
      if (auth.size > MAX_REMEMBERED) auth.delete(auth.keys().next().value as string);
    } else if (isSchemaMissing(res.status, body)) {
      writeMissing({ ...readMissing(), [endpoint]: { status: res.status, body, until: at + jitter(MISSING_MS, random) } });
    }
    return res;
  };

  return {
    fetch: guardedFetch,
    reset() {
      auth.clear();
      try {
        store?.setItem(MISSING_KEY, '{}');
      } catch {
        /* ignore */
      }
      rawSeen = null;
      missingSeen = {};
    },
  };
}
