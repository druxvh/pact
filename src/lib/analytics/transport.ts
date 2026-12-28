/**
 * Sending a batch: one POST to the project's own REST endpoint for `public.track_events` — the same URL, key and sign-in the rest of
 * the app uses (see lib/supabase/client.ts). A signed-in person's request carries their access token, so the database can attach their
 * account id to the events (it takes it from the token, never from what we send); otherwise the publishable key is used, as
 * supabase-js does for a guest.
 *
 * Requests are `keepalive` so a tab that closes right after still delivers. The Supabase client module is loaded on first use (not
 * with the page), so the capture popup — which only counts the odd event — doesn't carry the whole client.
 */
import type { SendResult, WireEvent } from './queue';

/** Where supabase-js keeps the session (`AUTH_STORAGE_KEY` in lib/supabase/client.ts — a test keeps them equal; importing that module here would load the whole client with the page). */
export const AUTH_KEY = 'pact-auth';

export type Config = { url: string; key: string; getSession: () => Promise<{ access_token?: string } | null> };

/** The access token in the stored session, if it is still good for another 15 seconds — readable without waiting (a closing page can't wait). */
export function readStoredToken(read: () => string | null, now: number): string | null {
  try {
    const raw = read();
    if (!raw || raw.length > 200_000) return null;
    const s = JSON.parse(raw) as { access_token?: unknown; expires_at?: unknown };
    if (typeof s.access_token !== 'string' || !s.access_token) return null;
    if (typeof s.expires_at === 'number' && s.expires_at * 1000 < now + 15_000) return null;
    return s.access_token;
  } catch {
    return null;
  }
}

/** What the server's answer means for the queue. */
export function classify(status: number, body: { code?: unknown; message?: unknown } | null): SendResult {
  if (status >= 200 && status < 300) return 'ok';
  const code = typeof body?.code === 'string' ? body.code : '';
  const message = typeof body?.message === 'string' ? body.message : '';
  // the function isn't in this project (yet): PostgREST says 404 / PGRST202, Postgres 42883
  if (status === 404 || code === 'PGRST202' || code === '42883' || /could not find the function/i.test(message)) return 'unavailable';
  if (status === 408 || status === 425 || status === 429 || status >= 500 || status === 0) return 'retry';
  return 'drop';
}

export type Transport = {
  /** Can a request start in this very turn? (The client module is loaded and nothing has to be asked first: a closing page can't wait.) */
  ready(): boolean;
  /** Load it ahead of time, so `ready()` is true by the time the page closes. */
  warm(): Promise<void>;
  send(events: WireEvent[]): Promise<SendResult>;
};

export type TransportDeps = {
  load: () => Promise<Config | null>;
  read: () => string | null;
  now: () => number;
  fetch?: typeof fetch;
};

export function createTransport(deps: TransportDeps): Transport {
  let config: Config | null = null;
  let loading: Promise<void> | null = null;

  const warm = (): Promise<void> => {
    loading ??= deps
      .load()
      .then((c) => {
        config = c;
      })
      .catch(() => {});
    return loading;
  };

  const post = async (cfg: Config, token: string | null, events: WireEvent[]): Promise<Response> => {
    const doFetch = deps.fetch ?? fetch;
    return doFetch(`${cfg.url}/rest/v1/rpc/track_events`, {
      method: 'POST',
      keepalive: true,
      headers: { apikey: cfg.key, Authorization: `Bearer ${token ?? cfg.key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ p_events: events }),
    });
  };

  return {
    // (a stored sign-in whose token has run out has to be refreshed first: a closing page keeps its events for the next one instead)
    ready: () => config !== null && (deps.read() === null || readStoredToken(deps.read, deps.now()) !== null),
    warm,
    async send(events) {
      try {
        if (!config) await warm();
        const cfg = config;
        if (!cfg) return 'unavailable';
        // A signed-in person: the token stored with the session if it is still good; if it isn't, ask the client (it refreshes it).
        // Nobody signed in: nothing to ask — the request starts at once, which is what lets a closing tab deliver.
        let token = readStoredToken(deps.read, deps.now());
        if (!token && deps.read() !== null) {
          let timer: ReturnType<typeof setTimeout> | undefined;
          try {
            const session = await Promise.race([cfg.getSession(), new Promise<null>((resolve) => (timer = setTimeout(() => resolve(null), 2500)))]);
            token = session?.access_token ?? null;
          } catch {
            token = null;
          } finally {
            clearTimeout(timer);
          }
        }
        let res = await post(cfg, token, events);
        // an expired or revoked token: count it as a guest rather than not at all (the install id still ties the days together)
        if ((res.status === 401 || res.status === 403) && token) res = await post(cfg, null, events);
        let body: { code?: unknown; message?: unknown } | null = null;
        if (!res.ok) body = (await res.json().catch(() => null)) as typeof body;
        return classify(res.status, body);
      } catch {
        return 'retry'; // no network, or the browser refused
      }
    },
  };
}

/** The real transport: the project's URL and key, and the stored session. */
export const realTransport = (): Transport =>
  createTransport({
    load: async () => {
      const { SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, supabase } = await import('@/lib/supabase/client');
      if (!SUPABASE_URL || !SUPABASE_PUBLISHABLE_KEY) return null;
      return {
        url: SUPABASE_URL,
        key: SUPABASE_PUBLISHABLE_KEY,
        getSession: async () => (supabase ? (await supabase.auth.getSession()).data.session : null),
      };
    },
    read: () => {
      try {
        return localStorage.getItem(AUTH_KEY);
      } catch {
        return null;
      }
    },
    now: Date.now,
  });
