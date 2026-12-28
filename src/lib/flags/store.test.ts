import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { type MemoryFlagsApi, memoryFlagsApi } from './api';
import { FLAG_DEFAULTS } from './keys';
import { createFlagsStore, FLAGS_CACHE_KEY, FLAGS_CACHE_MAX_AGE_MS, FLAGS_REFRESH_MS } from './store';

const MIN = 60_000;

/** A fake browser: a visibility flag, a connection flag and a place to keep the stored answer. */
function setup(
  opts: {
    api?: MemoryFlagsApi;
    stored?: unknown;
    pinned?: Parameters<typeof createFlagsStore>[0] extends infer D ? (D extends { pinned?: infer P } ? P : never) : never;
  } = {},
) {
  const api = opts.api ?? memoryFlagsApi();
  const mem = new Map<string, string>();
  if (opts.stored !== undefined) mem.set(FLAGS_CACHE_KEY, typeof opts.stored === 'string' ? opts.stored : JSON.stringify(opts.stored));
  const storage = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v) };
  const env = { visible: true, offline: false };
  const listeners = new Set<(offline: boolean) => void>();
  const net = {
    hardOffline: () => env.offline,
    subscribe: (fn: (offline: boolean) => void) => {
      listeners.add(fn);
      return () => void listeners.delete(fn);
    },
  };
  const useFlags = createFlagsStore({
    api: async () => api,
    storage,
    pinned: opts.pinned ?? null,
    poll: { visible: () => env.visible, net, random: () => 0 },
  });
  const flip = async (visible: boolean) => {
    env.visible = visible;
    Object.defineProperty(document, 'visibilityState', { value: visible ? 'visible' : 'hidden', configurable: true });
    document.dispatchEvent(new Event('visibilitychange'));
    await vi.advanceTimersByTimeAsync(0);
  };
  return { api, mem, storage, env, listeners, useFlags, flip };
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-11-25T10:00:00Z'));
});
afterEach(() => {
  vi.useRealTimers();
  Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true });
});

describe('before any answer', () => {
  it('everything is on, nothing is "known", and nothing was asked just by creating the store', () => {
    const { useFlags, api } = setup();
    expect(useFlags.getState().flags).toEqual(FLAG_DEFAULTS);
    expect(useFlags.getState().known).toBe(false);
    expect(api.reads).toBe(0);
  });
});

describe('the first read', () => {
  it('asks once at start, applies the answer and stores it', async () => {
    const api = memoryFlagsApi({ party: false });
    const { useFlags, mem } = setup({ api });
    const stop = useFlags.getState().start();
    await vi.advanceTimersByTimeAsync(0);
    expect(api.reads).toBe(1);
    expect(useFlags.getState().flags.party).toBe(false);
    expect(useFlags.getState().known).toBe(true);
    const saved = JSON.parse(mem.get(FLAGS_CACHE_KEY) as string);
    expect(saved.flags.party).toBe(false);
    expect(saved.at).toBe(Date.now());
    stop();
  });

  it('fails open: an error changes nothing, says nothing, and does not throw', async () => {
    const api = memoryFlagsApi();
    api.failWith = new Error('offline');
    const { useFlags } = setup({ api });
    const stop = useFlags.getState().start();
    await vi.advanceTimersByTimeAsync(0);
    expect(api.reads).toBe(1);
    expect(useFlags.getState().flags).toEqual(FLAG_DEFAULTS);
    expect(useFlags.getState().known).toBe(false);
    stop();
  });

  it('an answer that is not an object is no answer: the last good one stays', async () => {
    const api = memoryFlagsApi({ gifs: false });
    const { useFlags } = setup({ api });
    await useFlags.getState().refresh(true);
    expect(useFlags.getState().flags.gifs).toBe(false);
    for (const junk of [null, 'ok', 12, [], [{ gifs: true }]]) {
      api.raw = junk;
      await useFlags.getState().refresh(true);
      expect(useFlags.getState().flags.gifs, String(junk)).toBe(false);
    }
  });

  it('hostile values inside an answer are read as enabled', async () => {
    const api = memoryFlagsApi();
    api.raw = { party: 'false', nowPlaying: 0, activity: null, gifs: false, extra: false };
    const { useFlags } = setup({ api });
    await useFlags.getState().refresh(true);
    expect(useFlags.getState().flags).toEqual({ ...FLAG_DEFAULTS, gifs: false });
  });

  it('a server that lacks the function (migration not applied) leaves everything on', async () => {
    const api = memoryFlagsApi();
    api.failWith = Object.assign(new Error('Could not find the function public.feature_flags'), { code: 'PGRST202' });
    const { useFlags } = setup({ api });
    await useFlags.getState().refresh(true);
    expect(useFlags.getState().flags).toEqual(FLAG_DEFAULTS);
  });
});

describe('the stored answer', () => {
  it('is used at once on the next start, before any request, and while offline', async () => {
    const api = memoryFlagsApi();
    api.failWith = new Error('offline');
    const { useFlags } = setup({ api, stored: { flags: { ...FLAG_DEFAULTS, party: false }, at: Date.now() - 2 * MIN, tried: Date.now() - 2 * MIN } });
    expect(useFlags.getState().flags.party).toBe(false);
    expect(useFlags.getState().known).toBe(true);
    const stop = useFlags.getState().start();
    await vi.advanceTimersByTimeAsync(0);
    expect(api.reads).toBe(0); // answered 2 minutes ago, by this tab or another
    stop();
  });

  it('an old one still holds when the server cannot be reached, until it is a week old', async () => {
    const api = memoryFlagsApi();
    api.failWith = new Error('down');
    const old = Date.now() - 3 * 24 * 3_600_000;
    const { useFlags } = setup({ api, stored: { flags: { ...FLAG_DEFAULTS, discover: false }, at: old, tried: old } });
    expect(useFlags.getState().flags.discover).toBe(false);
    await useFlags.getState().refresh();
    expect(api.reads).toBe(1);
    expect(useFlags.getState().flags.discover).toBe(false); // the failed read changed nothing
  });

  it('a week-old answer is not believed any more (a switch must not stay off for ever)', () => {
    const at = Date.now() - FLAGS_CACHE_MAX_AGE_MS - 1;
    const { useFlags } = setup({ stored: { flags: { ...FLAG_DEFAULTS, party: false }, at, tried: at } });
    expect(useFlags.getState().flags).toEqual(FLAG_DEFAULTS);
    expect(useFlags.getState().known).toBe(false);
  });

  it('hostile stored text is ignored: not JSON, wrong shapes, future dates, a huge string', () => {
    for (const stored of [
      '{nope',
      'null',
      '[]',
      '"x"',
      '{"flags":{"party":false}}',
      { flags: { party: false }, at: 'yesterday' },
      { flags: 'party:off', at: Date.now() },
      { flags: { party: false }, at: Date.now() + 3_600_000 },
      `{"flags":{"party":false},"at":${Date.now()},"pad":"${'x'.repeat(5000)}"}`,
    ]) {
      const { useFlags } = setup({ stored });
      expect(useFlags.getState().flags.party, JSON.stringify(stored).slice(0, 40)).toBe(true);
    }
  });

  it('a stored value with hostile flag values is read as enabled', () => {
    const { useFlags } = setup({ stored: { flags: { party: 'false', gifs: 0, discover: false }, at: Date.now(), tried: Date.now() } });
    expect(useFlags.getState().flags).toEqual({ ...FLAG_DEFAULTS, discover: false });
  });

  it('works with no storage at all (a page that may not touch localStorage)', async () => {
    const api = memoryFlagsApi({ party: false });
    const useFlags = createFlagsStore({
      api: async () => api,
      storage: null,
      poll: { visible: () => true, net: { hardOffline: () => false, subscribe: () => () => {} } },
    });
    await useFlags.getState().refresh();
    expect(useFlags.getState().flags.party).toBe(false);
  });
});

describe('how often it asks', () => {
  it('at most once per 10 minutes while the page is visible, however long it stays open', async () => {
    const { useFlags, api } = setup();
    const stop = useFlags.getState().start();
    await vi.advanceTimersByTimeAsync(0);
    expect(api.reads).toBe(1);
    await vi.advanceTimersByTimeAsync(9 * MIN);
    expect(api.reads).toBe(1);
    await vi.advanceTimersByTimeAsync(2 * MIN); // past 10 minutes
    expect(api.reads).toBe(2);
    await vi.advanceTimersByTimeAsync(3 * FLAGS_REFRESH_MS);
    expect(api.reads).toBe(2 + 3);
    stop();
  });

  it('never asks while the page is hidden — and asks once when it comes back after 10 minutes', async () => {
    const { useFlags, api, flip } = setup();
    const stop = useFlags.getState().start();
    await vi.advanceTimersByTimeAsync(0);
    expect(api.reads).toBe(1);
    await flip(false);
    await vi.advanceTimersByTimeAsync(60 * MIN);
    expect(api.reads).toBe(1);
    await flip(true);
    expect(api.reads).toBe(2);
    await vi.advanceTimersByTimeAsync(5 * MIN);
    expect(api.reads).toBe(2);
    stop();
  });

  it('coming back to the page within 10 minutes costs no request', async () => {
    const { useFlags, api, flip } = setup();
    const stop = useFlags.getState().start();
    await vi.advanceTimersByTimeAsync(0);
    await flip(false);
    await vi.advanceTimersByTimeAsync(3 * MIN);
    await flip(true);
    expect(api.reads).toBe(1);
    stop();
  });

  it('a tab opened in the background asks nothing until it is shown (it uses the stored answer)', async () => {
    const { useFlags, api, flip } = setup();
    await flip(false);
    const stop = useFlags.getState().start();
    await vi.advanceTimersByTimeAsync(30 * MIN);
    expect(api.reads).toBe(0);
    await flip(true);
    expect(api.reads).toBe(1); // nothing stored yet: the first time it is visible it asks
    stop();
  });

  it('does not run while the browser is offline, and catches up once when the connection is back', async () => {
    const { useFlags, api, env, listeners } = setup();
    env.offline = true;
    const stop = useFlags.getState().start();
    await vi.advanceTimersByTimeAsync(30 * MIN);
    expect(api.reads).toBe(0);
    env.offline = false;
    for (const l of listeners) l(false);
    await vi.advanceTimersByTimeAsync(2_000);
    expect(api.reads).toBe(1);
    stop();
  });

  it('two tabs share the budget: a request another tab made a moment ago is not repeated', async () => {
    const a = setup();
    const b = setup({ api: memoryFlagsApi() });
    // same storage for both "tabs"
    const shared = new Map<string, string>();
    const storage = { getItem: (k: string) => shared.get(k) ?? null, setItem: (k: string, v: string) => void shared.set(k, v) };
    const mk = (api: MemoryFlagsApi) =>
      createFlagsStore({ api: async () => api, storage, poll: { visible: () => true, net: { hardOffline: () => false, subscribe: () => () => {} } } });
    const tabA = mk(a.api);
    const tabB = mk(b.api);
    await tabA.getState().refresh();
    await tabB.getState().refresh();
    expect(a.api.reads + b.api.reads).toBe(1);
    await vi.advanceTimersByTimeAsync(FLAGS_REFRESH_MS + 1);
    await tabB.getState().refresh();
    expect(a.api.reads + b.api.reads).toBe(2);
  });

  it('a failed attempt counts too: a server that keeps failing is asked once per 10 minutes, not on every focus', async () => {
    const api = memoryFlagsApi();
    api.failWith = new Error('503');
    const { useFlags } = setup({ api });
    for (let i = 0; i < 5; i++) await useFlags.getState().refresh();
    expect(api.reads).toBe(1);
    await vi.advanceTimersByTimeAsync(FLAGS_REFRESH_MS + 1);
    await useFlags.getState().refresh();
    expect(api.reads).toBe(2);
  });

  it('requests never overlap', async () => {
    let release: (v: unknown) => void = () => {};
    const slow = {
      reads: 0,
      read() {
        slow.reads++;
        return new Promise<unknown>((r) => {
          release = r;
        });
      },
    };
    const useFlags = createFlagsStore({ api: async () => slow, storage: null });
    const first = useFlags.getState().refresh(true);
    await vi.advanceTimersByTimeAsync(0);
    const second = useFlags.getState().refresh(true);
    await vi.advanceTimersByTimeAsync(0);
    expect(slow.reads).toBe(1);
    release({ gifs: false });
    await Promise.all([first, second]);
    expect(useFlags.getState().flags.gifs).toBe(false);
  });

  it('stopping removes the timer: nothing is asked afterwards', async () => {
    const { useFlags, api } = setup();
    const stop = useFlags.getState().start();
    await vi.advanceTimersByTimeAsync(0);
    stop();
    await vi.advanceTimersByTimeAsync(60 * MIN);
    expect(api.reads).toBe(1);
  });
});

describe('a change on the server', () => {
  it('is picked up by the next read, and a switch coming back on is applied too', async () => {
    const api = memoryFlagsApi({ party: false });
    const { useFlags } = setup({ api });
    await useFlags.getState().refresh(true);
    expect(useFlags.getState().flags.party).toBe(false);
    api.set('party', true);
    await useFlags.getState().refresh(true);
    expect(useFlags.getState().flags.party).toBe(true);
  });

  it('keeps the same object when nothing changed, so nothing re-renders for a repeat answer', async () => {
    const { useFlags } = setup();
    await useFlags.getState().refresh(true);
    const before = useFlags.getState().flags;
    await useFlags.getState().refresh(true);
    expect(useFlags.getState().flags).toBe(before);
  });

  it('another tab’s stored answer is taken without asking', async () => {
    const { useFlags, api, mem } = setup();
    const stop = useFlags.getState().start();
    await vi.advanceTimersByTimeAsync(0);
    mem.set(FLAGS_CACHE_KEY, JSON.stringify({ flags: { ...FLAG_DEFAULTS, communities: false }, at: Date.now(), tried: Date.now() }));
    window.dispatchEvent(Object.assign(new Event('storage'), { key: FLAGS_CACHE_KEY, storageArea: window.localStorage }));
    expect(useFlags.getState().flags.communities).toBe(false);
    expect(api.reads).toBe(1);
    stop();
  });

  it('apply() (the owner’s own change) is stored like a server answer', () => {
    const { useFlags, mem } = setup();
    useFlags.getState().apply({ gifs: false });
    expect(useFlags.getState().flags.gifs).toBe(false);
    expect(JSON.parse(mem.get(FLAGS_CACHE_KEY) as string).flags.gifs).toBe(false);
    useFlags.getState().apply('junk');
    expect(useFlags.getState().flags.gifs).toBe(false);
  });
});

describe('pinned (the dev harness)', () => {
  it('uses exactly what was pinned, asks for nothing and stores nothing', async () => {
    const api = memoryFlagsApi();
    const { useFlags, mem } = setup({ api, pinned: { party: false, gifs: false } });
    expect(useFlags.getState().flags).toEqual({ ...FLAG_DEFAULTS, party: false, gifs: false });
    const stop = useFlags.getState().start();
    await useFlags.getState().refresh(true);
    useFlags.getState().apply({ party: true });
    await vi.advanceTimersByTimeAsync(30 * MIN);
    expect(api.reads).toBe(0);
    expect(mem.size).toBe(0);
    expect(useFlags.getState().flags.party).toBe(false);
    stop();
  });
});

describe('the owner flips a switch while a read is under way', () => {
  it('the older answer, arriving later, does not undo it', async () => {
    const api = memoryFlagsApi();
    let arrive = () => {};
    const read = api.read;
    api.read = async () => {
      const answer = await read();
      await new Promise<void>((r) => {
        arrive = r;
      });
      return answer;
    };
    const { useFlags, mem } = setup({ api });
    const pending = useFlags.getState().refresh(true);
    await vi.advanceTimersByTimeAsync(0);
    useFlags.getState().apply({ ...FLAG_DEFAULTS, party: false });
    arrive();
    await pending;
    expect(useFlags.getState().flags.party).toBe(false);
    expect(JSON.parse(mem.get(FLAGS_CACHE_KEY) as string).flags.party).toBe(false);
  });
});
