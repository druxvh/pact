import { describe, expect, it, vi } from 'vitest';
import { AUTH_MAX_MS, authDelay, createBreaker, isAuthRefusal, isSchemaMissing, MISSING_KEY, MISSING_MS } from './breaker';

const URL_BASE = 'https://x.supabase.co/rest/v1';
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const memory = () => {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), raw: m };
};
const withAuth = (token: string, extra: RequestInit = {}): RequestInit => ({ ...extra, headers: { Authorization: `Bearer ${token}`, apikey: 'k' } });

function setup(handler: (url: string, init?: RequestInit) => Response | Promise<Response>) {
  let t = 1_000_000;
  const calls: string[] = [];
  const upstream = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    calls.push(`${init?.method ?? 'GET'} ${String(input)}`);
    return handler(String(input), init);
  });
  const store = memory();
  const b = createBreaker({ fetch: upstream as unknown as typeof fetch, now: () => t, random: () => 0.5, store });
  return {
    b,
    upstream,
    calls,
    store,
    advance: (ms: number) => {
      t += ms;
    },
  };
}

describe('classification', () => {
  it('knows a missing table / column / function from its code or its words', () => {
    expect(isSchemaMissing(404, { code: 'PGRST205' })).toBe(true);
    expect(isSchemaMissing(404, { code: 'PGRST202', message: 'Could not find the function public.unread_counts' })).toBe(true);
    expect(isSchemaMissing(400, { code: '42703', message: 'column profiles.links does not exist' })).toBe(true);
    expect(isSchemaMissing(400, { code: '22P02', message: 'invalid input syntax for type uuid' })).toBe(false);
    expect(isSchemaMissing(500, { code: '42P01' })).toBe(false);
  });
  it('holds back a whole-endpoint refusal but not a rule about one write', () => {
    expect(isAuthRefusal(401, { code: 'PGRST301', message: 'JWT expired' })).toBe(true);
    expect(isAuthRefusal(401, { code: '42501', message: 'permission denied for function unread_counts' })).toBe(true);
    expect(isAuthRefusal(403, { code: '42501', message: 'permission denied for table community_members' })).toBe(true);
    expect(isAuthRefusal(403, { code: '42501', message: 'new row violates row-level security policy for table "messages"' })).toBe(false);
    expect(isAuthRefusal(400, { code: 'PGRST301' })).toBe(false);
  });
  it('doubles the wait to a ceiling', () => {
    expect([1, 2, 3, 4].map(authDelay)).toEqual([10_000, 20_000, 40_000, 80_000]);
    expect(authDelay(50)).toBe(AUTH_MAX_MS);
  });
});

describe('auth refusals', () => {
  it('answers the same request with the same token from memory, with the same status and body, and backs off exponentially', async () => {
    const { b, upstream, advance } = setup(() => json(401, { code: 'PGRST301', message: 'JWT expired' }));
    const ask = () => b.fetch(`${URL_BASE}/rpc/unread_counts`, withAuth('tokenA', { method: 'POST', body: '{}' }));

    const first = await ask();
    expect(first.status).toBe(401);
    expect(upstream).toHaveBeenCalledTimes(1);

    for (let i = 0; i < 20; i++) {
      const held = await ask();
      expect(held.status).toBe(401);
      expect(await held.json()).toMatchObject({ code: 'PGRST301', message: 'JWT expired' });
    }
    expect(upstream).toHaveBeenCalledTimes(1); // twenty more asks, no more requests

    advance(10_001); // 10 s (jitter 0.5 → exactly 10 s)
    await ask();
    expect(upstream).toHaveBeenCalledTimes(2);
    advance(15_000); // the second wait is 20 s: still held
    await ask();
    expect(upstream).toHaveBeenCalledTimes(2);
    advance(5_100);
    await ask();
    expect(upstream).toHaveBeenCalledTimes(3);
  });

  it('a refreshed (different) token goes straight through', async () => {
    const { b, upstream } = setup((_u, init) => {
      const token = ((init?.headers ?? {}) as Record<string, string>).Authorization ?? '';
      return token.endsWith('fresh') ? json(200, [{ ok: 1 }]) : json(401, { code: 'PGRST301', message: 'JWT expired' });
    });
    expect((await b.fetch(`${URL_BASE}/community_members?select=role`, withAuth('stale'))).status).toBe(401);
    expect((await b.fetch(`${URL_BASE}/community_members?select=role`, withAuth('stale'))).status).toBe(401);
    expect(upstream).toHaveBeenCalledTimes(1);
    expect((await b.fetch(`${URL_BASE}/community_members?select=role`, withAuth('fresh'))).status).toBe(200);
    expect(upstream).toHaveBeenCalledTimes(2);
  });

  it('a guest (anon key) refused by an endpoint is held back too, so a signed-out client cannot loop on it', async () => {
    const { b, upstream } = setup(() => json(401, { code: '42501', message: 'permission denied for function unread_counts' }));
    for (let i = 0; i < 50; i++) await b.fetch(`${URL_BASE}/rpc/unread_counts`, withAuth('anonkey', { method: 'POST' }));
    expect(upstream).toHaveBeenCalledTimes(1);
  });

  it('a success clears the memory', async () => {
    let ok = false;
    const { b, upstream, advance } = setup(() => (ok ? json(200, []) : json(401, { message: 'JWT expired', code: 'PGRST301' })));
    await b.fetch(`${URL_BASE}/profiles?select=id`, withAuth('t'));
    ok = true;
    advance(11_000);
    expect((await b.fetch(`${URL_BASE}/profiles?select=id`, withAuth('t'))).status).toBe(200);
    ok = false;
    await b.fetch(`${URL_BASE}/profiles?select=id`, withAuth('t')); // refused again: starts over at 10 s, not 20
    advance(10_001);
    await b.fetch(`${URL_BASE}/profiles?select=id`, withAuth('t'));
    expect(upstream).toHaveBeenCalledTimes(4);
  });

  it('an empty-bodied 401 (the gateway) is a refusal as well', async () => {
    const { b, upstream } = setup(() => new Response('', { status: 401 }));
    await b.fetch(`${URL_BASE}/profiles?select=id`, withAuth('t'));
    await b.fetch(`${URL_BASE}/profiles?select=id`, withAuth('t'));
    expect(upstream).toHaveBeenCalledTimes(1);
  });

  it('never holds back writes to tables, nor auth / storage / functions requests', async () => {
    const { b, upstream } = setup(() => json(401, { code: 'PGRST301', message: 'JWT expired' }));
    await b.fetch(`${URL_BASE}/messages`, withAuth('t', { method: 'POST', body: '{}' }));
    await b.fetch(`${URL_BASE}/messages`, withAuth('t', { method: 'POST', body: '{}' }));
    await b.fetch(`${URL_BASE}/profiles?id=eq.1`, withAuth('t', { method: 'PATCH', body: '{}' }));
    await b.fetch(`${URL_BASE}/profiles?id=eq.1`, withAuth('t', { method: 'PATCH', body: '{}' }));
    await b.fetch('https://x.supabase.co/functions/v1/gif-search', withAuth('t', { method: 'POST' }));
    await b.fetch('https://x.supabase.co/functions/v1/gif-search', withAuth('t', { method: 'POST' }));
    await b.fetch('https://x.supabase.co/auth/v1/token?grant_type=refresh_token', withAuth('t', { method: 'POST' }));
    await b.fetch('https://x.supabase.co/auth/v1/token?grant_type=refresh_token', withAuth('t', { method: 'POST' }));
    expect(upstream).toHaveBeenCalledTimes(8);
  });

  it('a dropped connection is not remembered', async () => {
    let down = true;
    const { b, upstream } = setup(() => {
      if (down) throw new TypeError('Failed to fetch');
      return json(200, []);
    });
    await expect(b.fetch(`${URL_BASE}/profiles?select=id`, withAuth('t'))).rejects.toThrow('Failed to fetch');
    down = false;
    expect((await b.fetch(`${URL_BASE}/profiles?select=id`, withAuth('t'))).status).toBe(200);
    expect(upstream).toHaveBeenCalledTimes(2);
  });

  it('works with a Headers object (what supabase-js passes)', async () => {
    const { b, upstream } = setup(() => json(401, { code: 'PGRST301', message: 'JWT expired' }));
    const headers = new Headers({ Authorization: 'Bearer abc', apikey: 'k' });
    await b.fetch(`${URL_BASE}/profiles?select=id`, { headers });
    await b.fetch(`${URL_BASE}/profiles?select=id`, { headers });
    expect(upstream).toHaveBeenCalledTimes(1);
  });
});

describe('a missing migration', () => {
  it('is asked about once, kept for every tab and the next page, and tried again after a while', async () => {
    const { b, upstream, store, advance } = setup(() =>
      json(404, { code: 'PGRST205', message: "Could not find the table 'public.status_notes' in the schema cache" }),
    );
    const ask = (token = 't') => b.fetch(`${URL_BASE}/status_notes?select=*&user_id=eq.1`, withAuth(token));
    expect((await ask()).status).toBe(404);
    for (let i = 0; i < 30; i++) expect((await ask('another-token')).status).toBe(404);
    expect(upstream).toHaveBeenCalledTimes(1);
    expect(store.raw.get(MISSING_KEY)).toContain('status_notes');

    // "another page load": a new breaker over the same storage
    const second = createBreaker({ fetch: upstream as unknown as typeof fetch, now: () => 1_000_000 + 5_000, random: () => 0.5, store });
    await second.fetch(`${URL_BASE}/status_notes?select=*&user_id=eq.1`, withAuth('t'));
    expect(upstream).toHaveBeenCalledTimes(1);

    advance(MISSING_MS + 1000);
    await ask();
    expect(upstream).toHaveBeenCalledTimes(2);
  });

  it("keeps a caller's own column fallback working: a different select list is a different question", async () => {
    const { b, calls } = setup((url) =>
      url.includes('links') ? json(400, { code: '42703', message: 'column profiles.links does not exist' }) : json(200, [{ id: '1' }]),
    );
    const full = `${URL_BASE}/profiles?select=${encodeURIComponent('id,links')}&id=eq.1`;
    const base = `${URL_BASE}/profiles?select=id&id=eq.1`;
    expect((await b.fetch(full, withAuth('t'))).status).toBe(400);
    expect((await b.fetch(full, withAuth('t'))).status).toBe(400); // held, same body
    expect((await b.fetch(base, withAuth('t'))).status).toBe(200);
    expect(calls.filter((c) => c.includes('links'))).toHaveLength(1);
  });

  it('does not mistake bad input for a missing migration', async () => {
    const { b, upstream } = setup(() => json(400, { code: '22P02', message: 'invalid input syntax for type uuid: "alex"' }));
    await b.fetch(`${URL_BASE}/profiles?select=id&id=in.(alex)`, withAuth('t'));
    await b.fetch(`${URL_BASE}/profiles?select=id&id=in.(alex)`, withAuth('t'));
    expect(upstream).toHaveBeenCalledTimes(2);
  });

  it('ignores a corrupted store', async () => {
    const store = memory();
    store.setItem(MISSING_KEY, '{not json');
    const upstream = vi.fn(async () => json(200, []));
    const b = createBreaker({ fetch: upstream as unknown as typeof fetch, store });
    expect((await b.fetch(`${URL_BASE}/profiles?select=id`, withAuth('t'))).status).toBe(200);
  });

  it('reset() forgets everything', async () => {
    const { b, upstream } = setup(() => json(404, { code: 'PGRST205', message: 'x' }));
    await b.fetch(`${URL_BASE}/status_notes?select=*`, withAuth('t'));
    b.reset();
    await b.fetch(`${URL_BASE}/status_notes?select=*`, withAuth('t'));
    expect(upstream).toHaveBeenCalledTimes(2);
  });
});

describe('a remembered "not in the database" from a clock that was ahead', () => {
  it('is not believed for longer than it could have been set for', async () => {
    const s = setup(() => json(200, []));
    s.store.setItem(
      MISSING_KEY,
      JSON.stringify({ 'GET /rest/v1/things?select=': { status: 404, body: { code: 'PGRST205' }, until: 1_000_000 + 365 * 86_400_000 } }),
    );
    expect((await s.b.fetch(`${URL_BASE}/things`, withAuth('t'))).status).toBe(200);
  });
});
