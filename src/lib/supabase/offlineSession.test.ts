import { describe, expect, it, vi } from 'vitest';
import { type Connectivity, createConnectivity } from '@/lib/offline';
import { createOfflineSessionStorage, dueForRefresh, OFFLINE_LEASE_S, PROBE_TIMEOUT_MS, REFRESH_MARGIN_MS, withOfflineLease } from './offlineSession';

const NOW = 1_800_000_000_000;
const session = (expiresInMs: number, extra: Record<string, unknown> = {}) =>
  JSON.stringify({
    access_token: 'a',
    refresh_token: 'r',
    token_type: 'bearer',
    expires_at: Math.floor((NOW + expiresInMs) / 1000),
    user: { id: 'u1' },
    ...extra,
  });
const KEY = 'pact-auth';

function fakeBase(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  return {
    data,
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
    removeItem: (k: string) => void data.delete(k),
  };
}

function connectivityFor(onLine: boolean) {
  const env = { onLine, t: NOW };
  const c = createConnectivity({ onLine: () => env.onLine, now: () => env.t, listen: () => () => {} });
  return { c, env };
}

describe('an access token that is due a refresh', () => {
  it('is one that expires within the margin supabase-js uses (or already has)', () => {
    expect(dueForRefresh(session(-3_600_000), NOW)).toBe(true);
    expect(dueForRefresh(session(REFRESH_MARGIN_MS - 5_000), NOW)).toBe(true);
    expect(dueForRefresh(session(REFRESH_MARGIN_MS + 5_000), NOW)).toBe(false);
  });

  it('is never something that is not a session', () => {
    expect(dueForRefresh('not json', NOW)).toBe(false);
    expect(dueForRefresh('{}', NOW)).toBe(false);
    expect(dueForRefresh(JSON.stringify({ expires_at: 1 }), NOW)).toBe(false); // no refresh token to refresh with
    expect(dueForRefresh('null', NOW)).toBe(false);
  });
});

describe('withOfflineLease', () => {
  it('moves the expiry ahead, and changes nothing else', () => {
    const out = JSON.parse(withOfflineLease(session(-3_600_000, { provider_token: 'p' }), NOW));
    expect(out.expires_at).toBe(Math.floor(NOW / 1000) + OFFLINE_LEASE_S);
    expect(out).toMatchObject({ access_token: 'a', refresh_token: 'r', user: { id: 'u1' }, provider_token: 'p' });
  });

  it('leaves a token that is not due, or anything it does not understand, exactly as it was', () => {
    const fresh = session(3_600_000);
    expect(withOfflineLease(fresh, NOW)).toBe(fresh);
    expect(withOfflineLease('garbage', NOW)).toBe('garbage');
  });
});

describe('the client’s session storage', () => {
  const make = (c: Connectivity, base: ReturnType<typeof fakeBase>, fetchImpl?: typeof fetch) =>
    createOfflineSessionStorage({ base, key: KEY, connectivity: c, probeUrl: 'https://p.test/auth/v1/health', fetch: fetchImpl, now: () => NOW });

  it('hands out the stored session unchanged while it is fresh — no test request, online or not', async () => {
    const { c } = connectivityFor(true);
    const probe = vi.fn();
    const base = fakeBase({ [KEY]: session(3_600_000) });
    const s = make(c, base, probe as unknown as typeof fetch);
    expect(await s.getItem(KEY)).toBe(base.data.get(KEY));
    expect(probe).not.toHaveBeenCalled();
  });

  it('offline, an expired session comes back with a later expiry (so nothing tries to refresh it) — and the stored value is untouched', () => {
    const { c } = connectivityFor(false);
    const stored = session(-3_600_000);
    const base = fakeBase({ [KEY]: stored });
    const out = JSON.parse(make(c, base).getItem(KEY) as string);
    expect(out.expires_at * 1000).toBeGreaterThan(NOW);
    expect(base.data.get(KEY)).toBe(stored);
  });

  it('online again, the real expiry shows and the token is refreshed normally', async () => {
    const { c, env } = connectivityFor(false);
    const stored = session(-3_600_000);
    const base = fakeBase({ [KEY]: stored });
    const s = make(c, base, (async () => new Response('')) as unknown as typeof fetch);
    expect(JSON.parse(s.getItem(KEY) as string).expires_at).not.toBe(JSON.parse(stored).expires_at);
    env.onLine = true;
    c.answered(); // (the page's `online` event)
    expect(await s.getItem(KEY)).toBe(stored);
  });

  it('first time a token needs refreshing, it finds out whether the server answers; unreachable → the lease, and the app knows it is offline', async () => {
    const { c } = connectivityFor(true);
    const stored = session(-3_600_000);
    const base = fakeBase({ [KEY]: stored });
    const probe = vi.fn(async () => {
      throw new TypeError('Failed to fetch');
    });
    const s = make(c, base, probe as unknown as typeof fetch);
    const out = JSON.parse((await s.getItem(KEY)) as string);
    expect(out.expires_at * 1000).toBeGreaterThan(NOW);
    expect(c.offline()).toBe(true);
    expect(probe).toHaveBeenCalledTimes(1);
    expect(probe.mock.calls[0]).toEqual(['https://p.test/auth/v1/health', expect.objectContaining({ mode: 'no-cors', credentials: 'omit' })]);
  });

  it('reachable → the stored session as it is, so the refresh goes ahead; and concurrent reads share one test request', async () => {
    const { c } = connectivityFor(true);
    const stored = session(-3_600_000);
    const base = fakeBase({ [KEY]: stored });
    const probe = vi.fn(async () => new Response(''));
    const s = make(c, base, probe as unknown as typeof fetch);
    const [a, b] = await Promise.all([s.getItem(KEY), s.getItem(KEY)]);
    expect(a).toBe(stored);
    expect(b).toBe(stored);
    expect(probe).toHaveBeenCalledTimes(1);
    expect(c.offline()).toBe(false);
  });

  it('a test request that hangs counts as unreachable after the timeout', async () => {
    vi.useFakeTimers();
    try {
      const { c } = connectivityFor(true);
      const base = fakeBase({ [KEY]: session(-3_600_000) });
      const hang = ((_url: string, init?: RequestInit) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
        })) as unknown as typeof fetch;
      const s = make(c, base, hang);
      const pending = Promise.resolve(s.getItem(KEY));
      await vi.advanceTimersByTimeAsync(PROBE_TIMEOUT_MS + 10);
      const out = JSON.parse((await pending) as string);
      expect(out.expires_at * 1000).toBeGreaterThan(NOW);
      expect(c.offline()).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it('every other key, and writes, pass straight through', () => {
    const { c } = connectivityFor(false);
    const base = fakeBase({ other: session(-3_600_000), [`${KEY}-code-verifier`]: 'abc' });
    const s = make(c, base);
    expect(s.getItem('other')).toBe(base.data.get('other'));
    expect(s.getItem(`${KEY}-code-verifier`)).toBe('abc');
    s.setItem(KEY, 'x');
    expect(base.data.get(KEY)).toBe('x');
    s.removeItem(KEY);
    expect(base.data.has(KEY)).toBe(false);
    expect(s.getItem(KEY)).toBeNull();
  });
});
