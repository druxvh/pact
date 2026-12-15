import { describe, expect, it, vi } from 'vitest';
import {
  type ConnectivityEnv,
  createConnectivity,
  HARD_PROBE_FIRST_MS,
  isNetworkFailure,
  SOFT_AFTER,
  SOFT_PROBE_FIRST_MS,
  SOFT_PROBE_MAX_MS,
  withConnectivity,
} from './offline';

type Handlers = Parameters<ConnectivityEnv['listen']>[0];

/** A browser whose connection, clock and tab the test controls. */
function fakeEnv(onLine = true) {
  const state = { onLine, t: 1_000_000 };
  let handlers: Handlers | null = null;
  const api: ConnectivityEnv = {
    onLine: () => state.onLine,
    now: () => state.t,
    listen(h) {
      handlers = h;
      return () => {
        handlers = null;
      };
    },
  };
  return {
    api,
    online() {
      state.onLine = true;
      handlers?.online();
    },
    offline() {
      state.onLine = false;
      handlers?.offline();
    },
    show() {
      handlers?.visible();
    },
    advance(ms: number) {
      state.t += ms;
    },
  };
}

const fail = (c: ReturnType<typeof createConnectivity>, n = SOFT_AFTER) => {
  for (let i = 0; i < n; i++) c.unreachable();
};

describe('the connectivity state', () => {
  it('is online, lets every request go, and tells nobody anything', () => {
    const env = fakeEnv();
    const c = createConnectivity(env.api);
    const seen = vi.fn();
    c.subscribe(seen);
    expect(c.offline()).toBe(false);
    expect(c.gate()).toBe('go');
    expect(seen).not.toHaveBeenCalled();
  });

  it('starts offline when the browser says so', () => {
    const c = createConnectivity(fakeEnv(false).api);
    expect(c.offline()).toBe(true);
    expect(c.hardOffline()).toBe(true);
  });

  describe('the browser goes offline and comes back', () => {
    it('blocks requests at once, and tells subscribers once each way', () => {
      const env = fakeEnv();
      const c = createConnectivity(env.api);
      const seen = vi.fn();
      const back = vi.fn();
      c.subscribe(seen);
      c.onBackOnline(back);
      env.offline();
      expect(c.offline()).toBe(true);
      expect(c.gate()).toBe('block');
      expect(seen).toHaveBeenLastCalledWith(true);
      expect(back).not.toHaveBeenCalled();
      env.offline(); // a repeated event says nothing new
      expect(seen).toHaveBeenCalledTimes(1);
      env.online();
      expect(c.offline()).toBe(false);
      expect(c.gate()).toBe('go');
      expect(seen).toHaveBeenLastCalledWith(false);
      expect(back).toHaveBeenCalledTimes(1);
    });

    it('counts the times the connection came back (a key for "try again")', () => {
      const env = fakeEnv();
      const c = createConnectivity(env.api);
      expect(c.epoch()).toBe(0);
      env.offline();
      expect(c.epoch()).toBe(0);
      env.online();
      expect(c.epoch()).toBe(1);
      env.offline();
      env.online();
      expect(c.epoch()).toBe(2);
    });

    it('lets one test request through now and then in case the browser is wrong — and only one at a time', () => {
      const env = fakeEnv();
      const c = createConnectivity(env.api);
      env.offline();
      env.advance(HARD_PROBE_FIRST_MS - 1);
      expect(c.gate()).toBe('block');
      env.advance(1);
      expect(c.gate()).toBe('probe');
      expect(c.gate()).toBe('block'); // the probe is in flight
      c.unreachable(); // it failed: the next one is later
      env.advance(HARD_PROBE_FIRST_MS);
      expect(c.gate()).toBe('block');
      env.advance(HARD_PROBE_FIRST_MS);
      expect(c.gate()).toBe('probe');
    });

    it('believes an answer over the browser: a response while "offline" ends it, until the next offline event', () => {
      const env = fakeEnv();
      const c = createConnectivity(env.api);
      env.offline();
      env.advance(HARD_PROBE_FIRST_MS);
      expect(c.gate()).toBe('probe');
      c.answered();
      expect(c.offline()).toBe(false);
      expect(c.gate()).toBe('go');
      env.offline(); // the browser reports it again: believed again
      expect(c.offline()).toBe(true);
    });
  });

  describe('the server cannot be reached while the browser says online', () => {
    it(`needs ${SOFT_AFTER} failures in a row, and any answer in between starts the count again`, () => {
      const env = fakeEnv();
      const c = createConnectivity(env.api);
      fail(c, SOFT_AFTER - 1);
      expect(c.offline()).toBe(false);
      c.answered();
      fail(c, SOFT_AFTER - 1);
      expect(c.offline()).toBe(false);
      c.unreachable();
      expect(c.offline()).toBe(true);
      expect(c.hardOffline()).toBe(false);
    });

    it('probes after a pause that doubles up to a minute, and one answer ends it', () => {
      const env = fakeEnv();
      const c = createConnectivity(env.api);
      const back = vi.fn();
      c.onBackOnline(back);
      fail(c);
      expect(c.gate()).toBe('block');
      env.advance(SOFT_PROBE_FIRST_MS);
      expect(c.gate()).toBe('probe');
      c.unreachable();
      env.advance(SOFT_PROBE_FIRST_MS * 2 - 1);
      expect(c.gate()).toBe('block');
      env.advance(1);
      expect(c.gate()).toBe('probe');
      for (let i = 0; i < 10; i++) {
        c.unreachable();
        env.advance(SOFT_PROBE_MAX_MS);
        expect(c.gate()).toBe('probe');
      }
      c.answered();
      expect(c.offline()).toBe(false);
      expect(back).toHaveBeenCalledTimes(1);
      expect(c.gate()).toBe('go');
    });

    it('the `online` event ends it at once', () => {
      const env = fakeEnv();
      const c = createConnectivity(env.api);
      fail(c);
      expect(c.offline()).toBe(true);
      env.online();
      expect(c.offline()).toBe(false);
    });

    it('a test request that hangs does not block the next one forever', () => {
      const env = fakeEnv();
      const c = createConnectivity(env.api);
      fail(c);
      env.advance(SOFT_PROBE_FIRST_MS);
      expect(c.gate()).toBe('probe');
      env.advance(19_000);
      expect(c.gate()).toBe('block');
      env.advance(2_000);
      expect(c.gate()).toBe('probe');
    });

    it('the page being shown again lets the next request be the test, instead of waiting out the back-off', () => {
      const env = fakeEnv();
      const c = createConnectivity(env.api);
      fail(c);
      expect(c.gate()).toBe('block');
      env.show();
      expect(c.gate()).toBe('probe');
    });

    it('markUnreachable (a test just failed) is enough on its own', () => {
      const c = createConnectivity(fakeEnv().api);
      c.markUnreachable();
      expect(c.offline()).toBe(true);
    });
  });

  it('a subscriber that throws does not stop the others', () => {
    const env = fakeEnv();
    const c = createConnectivity(env.api);
    const ok = vi.fn();
    c.subscribe(() => {
      throw new Error('boom');
    });
    c.subscribe(ok);
    env.offline();
    expect(ok).toHaveBeenCalledWith(true);
  });
});

describe('withConnectivity (the client fetch)', () => {
  const ok = (headers?: Record<string, string>) => new Response('{}', { status: 200, headers });

  it('passes requests through while online, and an answer of any status keeps it online', async () => {
    const c = createConnectivity(fakeEnv().api);
    const inner = vi.fn(async () => new Response('', { status: 503 }));
    const f = withConnectivity(inner as unknown as typeof fetch, c);
    fail(c, SOFT_AFTER - 1);
    expect((await f('https://x.test/a')).status).toBe(503);
    expect(inner).toHaveBeenCalledTimes(1);
    fail(c, SOFT_AFTER - 1);
    expect(c.offline()).toBe(false); // the 503 was an answer: the count had started again
  });

  it('while offline fails at once with the browser’s own error, and never sends anything', async () => {
    const env = fakeEnv();
    const c = createConnectivity(env.api);
    env.offline();
    const inner = vi.fn(async () => ok());
    const f = withConnectivity(inner as unknown as typeof fetch, c);
    const err = await f('https://x.test/a').catch((e) => e);
    expect(err).toBeInstanceOf(TypeError);
    expect((err as Error).message).toBe('Failed to fetch');
    expect(inner).not.toHaveBeenCalled();
  });

  it('turns network failures into the offline state, and a probe that gets an answer ends it', async () => {
    const env = fakeEnv();
    const c = createConnectivity(env.api);
    let up = false;
    const inner = vi.fn(async () => {
      if (!up) throw new TypeError('Failed to fetch');
      return ok();
    });
    const f = withConnectivity(inner as unknown as typeof fetch, c);
    for (let i = 0; i < SOFT_AFTER; i++) await f('https://x.test/a').catch(() => {});
    expect(c.offline()).toBe(true);
    expect(inner).toHaveBeenCalledTimes(SOFT_AFTER);
    await f('https://x.test/a').catch(() => {}); // blocked: not sent
    expect(inner).toHaveBeenCalledTimes(SOFT_AFTER);
    up = true;
    env.advance(SOFT_PROBE_FIRST_MS);
    await f('https://x.test/a'); // the probe
    expect(inner).toHaveBeenCalledTimes(SOFT_AFTER + 1);
    expect(c.offline()).toBe(false);
  });

  it('an aborted request is not a sign of anything', async () => {
    const c = createConnectivity(fakeEnv().api);
    const f = withConnectivity(
      (async () => {
        throw new DOMException('aborted', 'AbortError');
      }) as unknown as typeof fetch,
      c,
    );
    for (let i = 0; i < SOFT_AFTER + 2; i++) await f('https://x.test/a').catch(() => {});
    expect(c.offline()).toBe(false);
  });

  it('an answer replayed from the client’s own memory proves nothing about the connection', async () => {
    const env = fakeEnv();
    const c = createConnectivity(env.api);
    c.markUnreachable();
    env.advance(SOFT_PROBE_FIRST_MS);
    const f = withConnectivity((async () => ok({ 'x-pact-held': '1' })) as unknown as typeof fetch, c);
    await f('https://x.test/a'); // let through as the probe, but it never touched the network
    expect(c.offline()).toBe(true);
  });
});

describe('isNetworkFailure', () => {
  it('recognises the browser’s failed fetch, and nothing else', () => {
    expect(isNetworkFailure(new TypeError('Failed to fetch'))).toBe(true);
    expect(isNetworkFailure(new TypeError('Load failed'))).toBe(true);
    expect(isNetworkFailure(new DOMException('x', 'AbortError'))).toBe(false);
    expect(isNetworkFailure(new Error('nope'))).toBe(false);
    expect(isNetworkFailure(null)).toBe(false);
  });
});
