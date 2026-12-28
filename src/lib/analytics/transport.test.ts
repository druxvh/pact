import { describe, expect, it, vi } from 'vitest';
import { AUTH_STORAGE_KEY } from '@/lib/supabase/client';
import type { WireEvent } from './queue';
import { AUTH_KEY, classify, createTransport, readStoredToken } from './transport';

const EVENT: WireEvent = {
  install_id: '11111111-1111-4111-8111-111111111111',
  session_id: '22222222-2222-4222-8222-222222222222',
  name: 'app_open',
  props: {},
  n: 1,
  app_version: '0.1.0',
  platform: 'chrome',
  lang: 'en',
  tz: 'UTC',
};
const URL_ = 'https://proj.supabase.co';
const KEY = 'sb_publishable_test';
const NOW = 1_700_000_000_000;

const session = (access: string, expiresInS: number) => JSON.stringify({ access_token: access, expires_at: NOW / 1000 + expiresInS, user: { id: 'u' } });
const res = (status: number, body?: unknown) => new Response(body === undefined ? null : JSON.stringify(body), { status });

const auth = (c: { init: RequestInit } | undefined): string => ((c?.init.headers ?? {}) as Record<string, string>).Authorization ?? '';

function setup(opts: { stored?: string | null; session?: { access_token?: string } | null; responses?: Array<Response | Error>; config?: boolean } = {}) {
  const calls: Array<{ url: string; init: RequestInit }> = [];
  const queue = [...(opts.responses ?? [res(200, 1)])];
  const fakeFetch = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(url), init: init ?? {} });
    const next = queue.shift() ?? res(200, 1);
    if (next instanceof Error) throw next;
    return next;
  }) as unknown as typeof fetch;
  const getSession = vi.fn(async () => opts.session ?? null);
  const load = vi.fn(async () => (opts.config === false ? null : { url: URL_, key: KEY, getSession }));
  const t = createTransport({ load, read: () => opts.stored ?? null, now: () => NOW, fetch: fakeFetch });
  return { t, calls, load, getSession };
}

describe('classify', () => {
  it('maps the server’s answer to what the queue should do', () => {
    expect([200, 201, 204].map((s) => classify(s, null))).toEqual(['ok', 'ok', 'ok']);
    expect(classify(404, null)).toBe('unavailable');
    expect(classify(400, { code: 'PGRST202' })).toBe('unavailable');
    expect(classify(404, { code: '42883' })).toBe('unavailable');
    expect(classify(400, { message: 'Could not find the function public.track_events(p_events) in the schema cache' })).toBe('unavailable');
    expect([408, 425, 429, 500, 502, 503, 0].map((s) => classify(s, null))).toEqual(Array(7).fill('retry'));
    expect([400, 401, 403, 413, 422].map((s) => classify(s, null))).toEqual(Array(5).fill('drop'));
  });
});

describe('the stored token', () => {
  it('is used while it is good for more than 15 more seconds', () => {
    expect(readStoredToken(() => session('abc', 3600), NOW)).toBe('abc');
    expect(readStoredToken(() => session('abc', 10), NOW)).toBeNull();
    expect(readStoredToken(() => session('abc', -5), NOW)).toBeNull();
  });
  it('is never trusted blindly: broken JSON, wrong types, nothing, or an absurd size give null', () => {
    for (const raw of [null, '', '{', 'null', '[]', JSON.stringify({ access_token: 5 }), JSON.stringify({ access_token: '' }), 'x'.repeat(300_000)])
      expect(readStoredToken(() => raw, NOW)).toBeNull();
    expect(readStoredToken(() => JSON.stringify({ access_token: 'abc' }), NOW)).toBe('abc'); // no expiry recorded: left to the server to judge
    expect(
      readStoredToken(() => {
        throw new Error('no storage');
      }, NOW),
    ).toBeNull();
  });
  it('is read from the key supabase-js really stores the session under', () => {
    expect(AUTH_KEY).toBe(AUTH_STORAGE_KEY);
  });
});

describe('the request', () => {
  it('is a keepalive POST of { p_events } to the project’s track_events, with the public key', async () => {
    const s = setup();
    await s.t.send([EVENT]);
    expect(s.calls).toHaveLength(1);
    const { url, init } = s.calls[0] as (typeof s.calls)[number];
    expect(url).toBe(`${URL_}/rest/v1/rpc/track_events`);
    expect(init.method).toBe('POST');
    expect(init.keepalive).toBe(true);
    expect(init.headers).toMatchObject({ apikey: KEY, Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json' });
    expect(JSON.parse(String(init.body))).toEqual({ p_events: [EVENT] });
  });

  it('carries a signed-in person’s access token, so the database can attach the account', async () => {
    const s = setup({ stored: session('user-token', 3600) });
    await s.t.send([EVENT]);
    expect(auth(s.calls[0])).toBe('Bearer user-token');
    expect(s.getSession).not.toHaveBeenCalled();
  });

  it('asks the client for a fresh token when the stored one has expired (it refreshes it)', async () => {
    const s = setup({ stored: session('old', -100), session: { access_token: 'fresh' } });
    await s.t.send([EVENT]);
    expect(auth(s.calls[0])).toBe('Bearer fresh');
  });

  it('sends as a guest when there is no session', async () => {
    const s = setup({ stored: null, session: null });
    await s.t.send([EVENT]);
    expect(auth(s.calls[0])).toBe(`Bearer ${KEY}`);
  });

  it('starts at once for a guest: a closing page can’t wait to be told there is no session', async () => {
    const s = setup({ stored: null });
    await s.t.warm();
    expect(s.t.ready()).toBe(true);
    void s.t.send([EVENT]);
    expect(s.calls).toHaveLength(1); // in this very turn
    expect(s.getSession).not.toHaveBeenCalled();
  });

  it('is not “ready” (to send without waiting) while the stored sign-in has to be refreshed first', async () => {
    const s = setup({ stored: session('old', -100) });
    await s.t.warm();
    expect(s.t.ready()).toBe(false);
    const ok = setup({ stored: session('good', 3600) });
    await ok.t.warm();
    expect(ok.t.ready()).toBe(true);
  });

  it('retries once as a guest when the token is refused (counted as a guest rather than not at all)', async () => {
    const s = setup({ stored: session('revoked', 3600), responses: [res(401, { message: 'JWT expired' }), res(200, 1)] });
    expect(await s.t.send([EVENT])).toBe('ok');
    expect(s.calls).toHaveLength(2);
    expect(auth(s.calls[1])).toBe(`Bearer ${KEY}`);
  });

  it('puts nothing but the events in the body: no cookies, no referrer data, no extra fields', async () => {
    const s = setup();
    await s.t.send([EVENT]);
    expect(Object.keys(JSON.parse(String(s.calls[0]?.init.body)))).toEqual(['p_events']);
    expect(s.calls[0]?.init.credentials).toBeUndefined();
  });
});

describe('what it answers', () => {
  it('ok on 2xx; retry on a dropped connection or a server error; unavailable when the function is missing; drop on a refusal', async () => {
    expect(await setup({ responses: [res(200, 3)] }).t.send([EVENT])).toBe('ok');
    expect(await setup({ responses: [new TypeError('Failed to fetch')] }).t.send([EVENT])).toBe('retry');
    expect(await setup({ responses: [res(503)] }).t.send([EVENT])).toBe('retry');
    expect(await setup({ responses: [res(429)] }).t.send([EVENT])).toBe('retry');
    expect(await setup({ responses: [res(404, { code: 'PGRST202' })] }).t.send([EVENT])).toBe('unavailable');
    expect(await setup({ responses: [res(400, { code: '22023' })] }).t.send([EVENT])).toBe('drop');
  });

  it('is "unavailable" when the build has no backend configured', async () => {
    expect(await setup({ config: false }).t.send([EVENT])).toBe('unavailable');
  });
});

describe('loading the client', () => {
  it('only when first needed (or warmed), once; ready() says whether a closing page can send', async () => {
    const s = setup();
    expect(s.t.ready()).toBe(false);
    expect(s.load).not.toHaveBeenCalled();
    await s.t.warm();
    await s.t.warm();
    expect(s.t.ready()).toBe(true);
    await s.t.send([EVENT]);
    expect(s.load).toHaveBeenCalledTimes(1);
  });

  it('a load that fails is not a crash: sending answers unavailable', async () => {
    const t = createTransport({
      load: async () => {
        throw new Error('chunk');
      },
      read: () => null,
      now: () => NOW,
    });
    expect(await t.send([EVENT])).toBe('unavailable');
  });
});
