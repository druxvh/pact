import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { BlocksApi } from './api';
import { MemoryBlocksServer } from './memoryApi';
import { type BlocksStore, createBlocksStore } from './store';
import { BlocksError, relationshipOf } from './types';

const ME = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const ALEX = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const MAYA = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const code = async (p: Promise<unknown>) => ((await p.then(() => null).catch((e) => e)) as { code?: string } | null)?.code ?? null;

let server: MemoryBlocksServer;
let api: BlocksApi;
let signedIn = true;
let store: BlocksStore;
let calls: { set: ReturnType<typeof vi.fn>; clear: ReturnType<typeof vi.fn>; list: ReturnType<typeof vi.fn> };

/** An API whose calls can be held until the test lets them go. */
function gated(inner: BlocksApi) {
  const gates: Array<() => void> = [];
  const hold = <T>(run: () => Promise<T>): Promise<T> => new Promise((res, rej) => gates.push(() => run().then(res, rej)));
  const wrapped: BlocksApi = {
    me: inner.me,
    list: (...a) => inner.list(...a),
    set: (...a) => hold(() => inner.set(...a)),
    clear: (...a) => hold(() => inner.clear(...a)),
  };
  return { wrapped, release: () => gates.shift()?.(), pending: () => gates.length };
}

beforeEach(() => {
  server = new MemoryBlocksServer();
  const raw = server.api(ME);
  calls = { set: vi.fn(raw.set), clear: vi.fn(raw.clear), list: vi.fn(raw.list) };
  api = {
    me: ME,
    set: calls.set as unknown as BlocksApi['set'],
    clear: calls.clear as unknown as BlocksApi['clear'],
    list: calls.list as unknown as BlocksApi['list'],
  };
  signedIn = true;
  store = createBlocksStore(() => (signedIn ? api : null));
});
afterEach(() => store.getState().reset());

const kindOf = (id: string) => relationshipOf(store.getState().entries[id]?.kind);

describe('reading the list', () => {
  it('starts empty and idle, reads once, and holds everyone on the list in `hidden`', async () => {
    server.seed(ME, ALEX, 'mute', 'Alex');
    server.seed(ME, MAYA, 'block', 'Maya');
    expect(store.getState().status).toBe('idle');
    expect(store.getState().hidden.size).toBe(0);
    await Promise.all([store.getState().load(), store.getState().load()]);
    expect(calls.list).toHaveBeenCalledTimes(1);
    expect(store.getState().status).toBe('ready');
    expect([...store.getState().hidden].sort()).toEqual([ALEX, MAYA]);
    expect(kindOf(ALEX)).toBe('muted');
    expect(kindOf(MAYA)).toBe('blocked');
  });

  it('`hidden` keeps its identity until the list changes (it is selected from React)', async () => {
    await store.getState().load();
    const empty = store.getState().hidden;
    await store.getState().ensure();
    expect(store.getState().hidden).toBe(empty);
    await store.getState().set(ALEX, 'mute', 'Alex');
    const one = store.getState().hidden;
    expect(one).not.toBe(empty);
    expect(one.has(ALEX)).toBe(true);
  });

  it('a guest has no list and asks for nothing', async () => {
    signedIn = false;
    await store.getState().load();
    await store.getState().ensure();
    expect(calls.list).not.toHaveBeenCalled();
    expect(await code(store.getState().set(ALEX, 'mute'))).toBe('not_signed_in');
  });

  it('a server without the update is "unavailable" and is not asked again; a failed read is retried only after a while', async () => {
    vi.useFakeTimers();
    try {
      server.available = false;
      await store.getState().ensure();
      expect(store.getState().status).toBe('unavailable');
      await store.getState().ensure();
      expect(calls.list).toHaveBeenCalledTimes(1);
      store.getState().reset();

      calls.list.mockRejectedValueOnce(new BlocksError('network'));
      server.available = true;
      await store.getState().ensure();
      expect(store.getState().status).toBe('error');
      await store.getState().ensure(); // too soon
      expect(calls.list).toHaveBeenCalledTimes(2);
      vi.advanceTimersByTime(31_000);
      await store.getState().ensure();
      expect(store.getState().status).toBe('ready');
      expect(calls.list).toHaveBeenCalledTimes(3);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('changing it', () => {
  it('is optimistic: the list changes before the server answers, and stays when it agrees', async () => {
    await store.getState().load();
    const g = gated(api);
    store = createBlocksStore(() => g.wrapped);
    const p = store.getState().set(ALEX, 'mute', 'Alex');
    expect(kindOf(ALEX)).toBe('muted'); // at once
    expect(store.getState().entries[ALEX]?.label).toBe('Alex');
    await vi.waitFor(() => expect(g.pending()).toBe(1));
    expect(kindOf(ALEX)).toBe('muted'); // still there while the request is out
    g.release();
    await p;
    expect(kindOf(ALEX)).toBe('muted');
    expect((await server.api(ME).list()).map((e) => e.userId)).toEqual([ALEX]);
  });

  it('unmute is optimistic too, and block replaces mute without adding a second entry', async () => {
    server.seed(ME, ALEX, 'mute', 'Alex');
    await store.getState().load();
    await store.getState().set(ALEX, 'block');
    expect(kindOf(ALEX)).toBe('blocked');
    expect(store.getState().entries[ALEX]?.label).toBe('Alex'); // the name is kept
    expect(Object.keys(store.getState().entries)).toEqual([ALEX]);
    await store.getState().clear(ALEX);
    expect(kindOf(ALEX)).toBe('none');
    expect(store.getState().hidden.size).toBe(0);
  });

  it('a refusal puts back exactly what the server last confirmed, and rejects with the reason', async () => {
    server.seed(ME, ALEX, 'mute', 'Alex');
    await store.getState().load();
    server.failNext = new BlocksError('rate_limited');
    expect(await code(store.getState().set(ALEX, 'block'))).toBe('rate_limited');
    expect(kindOf(ALEX)).toBe('muted'); // back to the mute the server has
    server.failNext = new BlocksError('network');
    expect(await code(store.getState().clear(ALEX))).toBe('network');
    expect(kindOf(ALEX)).toBe('muted');
    server.failNext = new BlocksError('limit');
    expect(await code(store.getState().set(MAYA, 'mute', 'Maya'))).toBe('limit');
    expect(kindOf(MAYA)).toBe('none'); // never made it onto the list
  });

  it('refuses before asking: myself, or someone who is not an account (a simulated friend)', async () => {
    expect(await code(store.getState().set(ME, 'mute'))).toBe('invalid');
    expect(await code(store.getState().set('alex', 'mute'))).toBe('invalid');
    expect(await code(store.getState().clear('alex'))).toBe('invalid');
    expect(calls.set).not.toHaveBeenCalled();
    expect(store.getState().hidden.size).toBe(0);
  });

  it('quick taps on one person are sent one after another, in order, and the last wish wins', async () => {
    await store.getState().load();
    const g = gated(api);
    store = createBlocksStore(() => g.wrapped);
    const a = store.getState().set(ALEX, 'mute', 'Alex');
    const b = store.getState().clear(ALEX);
    const c = store.getState().set(ALEX, 'block', 'Alex');
    expect(kindOf(ALEX)).toBe('blocked');
    await vi.waitFor(() => expect(g.pending()).toBe(1)); // only the first is out; the others wait their turn
    g.release();
    await a;
    await vi.waitFor(() => expect(g.pending()).toBe(1));
    g.release();
    await b;
    await vi.waitFor(() => expect(g.pending()).toBe(1));
    g.release();
    await c;
    expect(kindOf(ALEX)).toBe('blocked');
    expect((await server.api(ME).list()).map((e) => e.kind)).toEqual(['block']);
  });

  it('an earlier change that fails does not undo a later one that was already shown', async () => {
    await store.getState().load();
    const g = gated(api);
    store = createBlocksStore(() => g.wrapped);
    const first = store.getState().set(ALEX, 'mute', 'Alex');
    const second = store.getState().set(ALEX, 'block', 'Alex');
    server.failNext = new BlocksError('network'); // the first request fails…
    await vi.waitFor(() => expect(g.pending()).toBe(1));
    g.release();
    expect(await code(first)).toBe('network');
    expect(kindOf(ALEX)).toBe('blocked'); // …but the person's latest wish is still what is shown,
    await vi.waitFor(() => expect(g.pending()).toBe(1));
    g.release();
    await second; // …and it goes through
    expect(kindOf(ALEX)).toBe('blocked');
    expect((await server.api(ME).list()).map((e) => e.kind)).toEqual(['block']);
  });

  it('a read that finishes while a change is in flight does not undo the change', async () => {
    await store.getState().load();
    const g = gated(api);
    store = createBlocksStore(() => g.wrapped);
    const p = store.getState().set(ALEX, 'mute', 'Alex');
    await vi.waitFor(() => expect(g.pending()).toBe(1));
    await store.getState().load(); // the server doesn't know yet
    expect(kindOf(ALEX)).toBe('muted');
    g.release();
    await p;
    await store.getState().load();
    expect(kindOf(ALEX)).toBe('muted');
  });
});

describe('`settled`', () => {
  it('moves when the server has confirmed a change, or a refusal has put it back — and only then', async () => {
    await store.getState().load();
    expect(store.getState().settled).toBe(0);
    const g = gated(api);
    store = createBlocksStore(() => g.wrapped);
    const p = store.getState().set(ALEX, 'mute', 'Alex');
    await vi.waitFor(() => expect(g.pending()).toBe(1));
    expect(store.getState().settled).toBe(0); // shown at once, not yet confirmed
    g.release();
    await p;
    expect(store.getState().settled).toBe(1);
    server.failNext = new BlocksError('network');
    const failing = store.getState().clear(ALEX);
    await vi.waitFor(() => expect(g.pending()).toBe(1));
    g.release();
    expect(await code(failing)).toBe('network');
    expect(store.getState().settled).toBe(2); // put back
    store.getState().reset();
    expect(store.getState().settled).toBe(0);
  });
});

describe('another account', () => {
  it('sign-out forgets the list, and an answer that was still on its way is thrown away', async () => {
    server.seed(ME, ALEX, 'mute', 'Alex');
    const late = store.getState().load();
    store.getState().reset(); // signed out before the answer came
    await late;
    expect(store.getState().entries).toEqual({});
    expect(store.getState().status).toBe('idle');
    await store.getState().load();
    expect(kindOf(ALEX)).toBe('muted');
    store.getState().reset();
    expect(store.getState().entries).toEqual({});
    expect(store.getState().hidden.size).toBe(0);
  });

  it('a change still being sent when the account changes does not land in the next account’s list', async () => {
    await store.getState().load();
    const g = gated(api);
    store = createBlocksStore(() => g.wrapped);
    const p = store.getState().set(ALEX, 'mute', 'Alex');
    await vi.waitFor(() => expect(g.pending()).toBe(1));
    store.getState().reset();
    server.failNext = new BlocksError('network');
    g.release();
    await code(p);
    expect(store.getState().entries).toEqual({});
  });
});

describe('answers that come late', () => {
  it('a list asked for before a change was confirmed does not undo it', async () => {
    server.seed(ME, MAYA, 'mute', 'Maya');
    let answer = () => {};
    calls.list.mockImplementationOnce(async () => {
      const before = [...(server.lists.get(ME)?.values() ?? [])];
      await new Promise<void>((r) => {
        answer = r;
      });
      return before;
    });
    const loading = store.getState().load();
    await store.getState().set(ALEX, 'block', 'Alex');
    await store.getState().clear(MAYA);
    answer();
    await loading;
    expect(kindOf(ALEX)).toBe('blocked');
    expect([...store.getState().hidden]).toEqual([ALEX]);
  });

  it('a change still waiting its turn when the account changes is never sent (it would land on the next account’s list)', async () => {
    const g = gated(api);
    const gatedStore = createBlocksStore(() => g.wrapped);
    const first = gatedStore.getState().set(ALEX, 'mute', 'Alex');
    const second = gatedStore.getState().set(ALEX, 'block', 'Alex');
    await Promise.resolve();
    await Promise.resolve();
    gatedStore.getState().reset();
    g.release();
    await first;
    await new Promise((r) => setTimeout(r, 0));
    expect(g.pending()).toBe(0);
    await second;
  });
});
