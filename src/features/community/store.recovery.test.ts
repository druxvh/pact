import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CommunityApi } from './api';
import { MemoryServer } from './memoryApi';
import { createCommunityStore } from './store';
import { CommunityError, type CommunityEvent } from './types';

const flush = () => new Promise((r) => setTimeout(r, 0));

/** The app's connectivity, as the store sees it: the test says when the connection comes back. */
function fakeNet() {
  const fns = new Set<() => void>();
  return {
    onBackOnline(fn: () => void) {
      fns.add(fn);
      return () => void fns.delete(fn);
    },
    back: () => [...fns].forEach((fn) => void fn()),
    get listeners() {
      return fns.size;
    },
  };
}

const READS = new Set(['listCommunities', 'listChannels', 'listMembers', 'listMessages']);

/**
 * An API whose reads fail while `down` (as they do with no connection), can be replaced one by one, and counts calls. `stream` is the
 * callback the store gave to `subscribe` — the test decides when (and whether) the live stream says anything.
 */
function flaky(api: CommunityApi) {
  const control = {
    down: false,
    calls: {} as Record<string, number>,
    override: {} as Record<string, (...args: never[]) => unknown>,
    stream: null as ((e: CommunityEvent) => void) | null,
    /** When set, `subscribe` registers nothing on the server: the live stream never delivers (it is "not open yet", or was closed). */
    deaf: false,
  };
  const proxy = new Proxy(api, {
    get(target, prop) {
      const value = Reflect.get(target, prop);
      if (typeof prop !== 'string' || typeof value !== 'function') return value;
      return (...args: unknown[]) => {
        control.calls[prop] = (control.calls[prop] ?? 0) + 1;
        if (prop === 'subscribe') {
          control.stream = args[1] as (e: CommunityEvent) => void;
          if (control.deaf) return () => {};
        }
        const custom = control.override[prop];
        if (custom) return (custom as (...a: unknown[]) => unknown)(...args);
        if (control.down && READS.has(prop)) return Promise.reject(new CommunityError('network'));
        return (value as (...a: unknown[]) => unknown).apply(target, args);
      };
    },
  });
  return { api: proxy, ...control, control };
}

let server: MemoryServer;
let alice: string;
let bob: string;
let cid: string;
let general: string;

beforeEach(async () => {
  localStorage.clear();
  server = new MemoryServer();
  alice = server.addUser('alice', 'Alice A');
  bob = server.addUser('bob', 'Bob B');
  cid = await server.api(alice).createCommunity({ name: 'Pact Club', description: '', hue: 200 });
  const inv = await server.api(alice).createInvite(cid, { maxUses: null, expiresInHours: null });
  await server.api(bob).joinCommunity(inv.code);
  general = server.channels.find((c) => c.communityId === cid)?.id as string;
});

afterEach(() => {
  vi.useRealTimers();
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' });
});

const setVisibility = (v: 'visible' | 'hidden') => {
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => v });
  document.dispatchEvent(new Event('visibilitychange'));
};

const ids = (store: ReturnType<typeof createCommunityStore>) => (store.getState().messages[general] ?? []).map((m) => m.body);

describe('a load that failed is shown, and tried again when the connection or the tab comes back', () => {
  it('a communities list that could not be read is a failure with words — and loads by itself when the connection is back', async () => {
    const f = flaky(server.api(alice));
    f.control.down = true;
    const net = fakeNet();
    const store = createCommunityStore(() => f.api, { net });
    await expect(store.getState().init()).rejects.toBeInstanceOf(CommunityError);
    expect(store.getState()).toMatchObject({
      ready: false,
      communities: [],
      loadFailure: { scope: 'communities', message: 'Can’t reach the server. Check your connection.' },
    });

    f.control.down = false;
    net.back();
    await flush();
    expect(store.getState()).toMatchObject({ ready: true, loadFailure: null, error: null, activeId: cid, activeChannelId: general });
    expect(store.getState().communities.map((c) => c.name)).toEqual(['Pact Club']);
    store.getState().dispose();
  });

  it('a community whose channels could not be read: a failure (not a thrown error), then it opens when the connection is back', async () => {
    const f = flaky(server.api(alice));
    const net = fakeNet();
    const store = createCommunityStore(() => f.api, { net });
    f.control.override.listChannels = () => Promise.reject(new CommunityError('network'));
    await store.getState().init(); // the list of communities loads; the community's channels do not
    expect(store.getState()).toMatchObject({ ready: true, activeId: cid, activeChannelId: null, loadFailure: { scope: 'community' } });
    expect(store.getState().channels[cid]).toBeUndefined();
    await expect(store.getState().select(cid)).resolves.toBeUndefined(); // picking it again fails the same way, without throwing

    delete f.control.override.listChannels;
    net.back();
    await flush();
    expect(store.getState()).toMatchObject({ loadFailure: null, activeChannelId: general });
    expect(store.getState().channels[cid]?.map((c) => c.name)).toEqual(['general']);
    store.getState().dispose();
  });

  it('a channel whose messages could not be read never leaves a skeleton: loadFailure says so, Retry (or the connection) loads it', async () => {
    const f = flaky(server.api(alice));
    const net = fakeNet();
    const store = createCommunityStore(() => f.api, { net });
    f.control.override.listMessages = () => Promise.reject(new CommunityError('network'));
    await store.getState().init(); // init itself succeeds: the communities and channels are there, only the messages are not
    expect(store.getState().messages[general]).toBeUndefined();
    expect(store.getState().loadFailure).toMatchObject({ scope: 'channel', message: 'Can’t reach the server. Check your connection.' });

    // still down: a manual retry fails again, without throwing
    await expect(store.getState().retryLoad()).resolves.toBeUndefined();
    expect(store.getState().loadFailure?.scope).toBe('channel');

    await server.api(bob).sendMessage({ communityId: cid, channelId: general, body: 'hello', attachments: [], replyTo: null });
    delete f.control.override.listMessages;
    await store.getState().retryLoad();
    expect(store.getState().loadFailure).toBeNull();
    expect(ids(store)).toEqual(['hello']);
    store.getState().dispose();
  });

  it('one failure does not hide another: switching to a channel that loads clears the failure of the one that did not', async () => {
    await server.api(alice).createChannel(cid, 'random', '');
    const random = server.channels.find((c) => c.communityId === cid && c.name === 'random')?.id as string;
    const f = flaky(server.api(alice));
    const store = createCommunityStore(() => f.api, { net: fakeNet() });
    await store.getState().init();
    f.control.override.listMessages = (...a: unknown[]) =>
      (a[0] as string) === random ? Promise.reject(new CommunityError('network')) : server.api(alice).listMessages(...(a as [string, { limit: number }]));
    await store.getState().selectChannel(random);
    expect(store.getState().loadFailure?.scope).toBe('channel');
    await store.getState().selectChannel(general);
    expect(store.getState().loadFailure).toBeNull();
    store.getState().dispose();
  });

  it('coming back to the tab retries a failed load once, after a short pause — and not again within a few seconds', async () => {
    vi.useFakeTimers();
    const f = flaky(server.api(alice));
    const store = createCommunityStore(() => f.api, { net: fakeNet() });
    f.control.override.listMessages = () => Promise.reject(new CommunityError('network'));
    await store.getState().init();
    expect(f.control.calls.listMessages).toBe(1);

    setVisibility('hidden');
    setVisibility('visible');
    setVisibility('hidden');
    setVisibility('visible'); // a flick between tabs: one retry, not one per flick
    expect(f.control.calls.listMessages).toBe(1);
    await vi.advanceTimersByTimeAsync(600);
    expect(f.control.calls.listMessages).toBe(2);

    setVisibility('hidden');
    setVisibility('visible');
    await vi.advanceTimersByTimeAsync(600);
    expect(f.control.calls.listMessages).toBe(2); // too soon after the last try
    await vi.advanceTimersByTimeAsync(5_000);
    expect(f.control.calls.listMessages).toBe(3);

    delete f.control.override.listMessages;
    setVisibility('hidden');
    setVisibility('visible');
    await vi.advanceTimersByTimeAsync(6_000);
    expect(store.getState().loadFailure).toBeNull();
    const callsAfter = f.control.calls.listMessages;
    setVisibility('hidden');
    setVisibility('visible');
    await vi.advanceTimersByTimeAsync(10_000);
    expect(f.control.calls.listMessages).toBe(callsAfter); // healthy: nothing to retry
    store.getState().dispose();
  });

  it('a tab that comes back while nothing failed — or after the view was closed — retries nothing', async () => {
    vi.useFakeTimers();
    const f = flaky(server.api(alice));
    const net = fakeNet();
    const store = createCommunityStore(() => f.api, { net });
    await store.getState().init();
    const before = { ...f.control.calls };
    net.back();
    setVisibility('hidden');
    setVisibility('visible');
    await vi.advanceTimersByTimeAsync(10_000);
    expect(f.control.calls).toEqual(before);

    f.control.override.listMessages = () => Promise.reject(new CommunityError('network'));
    await store.getState().selectChannel(general);
    expect(store.getState().loadFailure).not.toBeNull();
    store.getState().dispose(); // the Communities view closed
    expect(net.listeners).toBe(0);
    const calls = f.control.calls.listMessages;
    net.back();
    setVisibility('hidden');
    setVisibility('visible');
    await vi.advanceTimersByTimeAsync(10_000);
    expect(f.control.calls.listMessages).toBe(calls);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('a request that never answers becomes a failure after a while instead of a skeleton for ever', async () => {
    vi.useFakeTimers();
    const f = flaky(server.api(alice));
    const store = createCommunityStore(() => f.api, { net: fakeNet() });
    f.control.override.listMessages = () => new Promise(() => {});
    const loading = store.getState().init();
    await vi.advanceTimersByTimeAsync(19_000);
    expect(store.getState().loadFailure).toBeNull();
    await vi.advanceTimersByTimeAsync(2_000);
    await loading;
    expect(store.getState().loadFailure).toMatchObject({ scope: 'channel', message: 'Can’t reach the server. Check your connection.' });
    store.getState().dispose();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('retryLoad with nothing failed does nothing', async () => {
    const f = flaky(server.api(alice));
    const store = createCommunityStore(() => f.api, { net: fakeNet() });
    await store.getState().init();
    const before = { ...f.control.calls };
    await store.getState().retryLoad();
    expect(f.control.calls).toEqual(before);
    store.getState().dispose();
  });
});

describe('no hole in the history after the stream was closed', () => {
  const post = (body: string) => server.api(bob).sendMessage({ communityId: cid, channelId: general, body, attachments: [], replyTo: null });
  /** The open channel for alice, with the live stream muted: what others write now reaches the server but not the store. */
  const openDeaf = async () => {
    const f = flaky(server.api(alice));
    f.control.deaf = true;
    const store = createCommunityStore(() => f.api, { net: fakeNet() });
    await store.getState().init();
    return { f, store };
  };

  it('messages written while the stream was closed appear when it says "resync" — in order, once each', async () => {
    await post('one');
    const { f, store } = await openDeaf();
    await post('two');
    await post('three');
    expect(ids(store)).toEqual(['one']);
    f.control.stream?.({ type: 'resync' });
    await flush();
    await flush();
    expect(ids(store)).toEqual(['one', 'two', 'three']);
    f.control.stream?.({ type: 'resync' });
    await flush();
    expect(ids(store)).toEqual(['one', 'two', 'three']);
    store.getState().dispose();
  });

  it('a busy channel: more than one page arrived meanwhile and the list still has no hole', async () => {
    await post('m0');
    const { f, store } = await openDeaf();
    for (let i = 1; i <= 120; i++) await post(`m${i}`);
    const before = f.control.calls.listMessages ?? 0;
    f.control.stream?.({ type: 'resync' });
    await flush();
    await flush();
    await flush();
    await flush();
    expect(ids(store)).toEqual(Array.from({ length: 121 }, (_, i) => `m${i}`));
    expect((f.control.calls.listMessages ?? 0) - before).toBe(3); // 50 + 50 + the rest, until it met the message we already had
    store.getState().dispose();
  });

  it('too long an absence: the list starts again from the newest messages (with "load older"), rather than a hole in the middle', async () => {
    await post('old');
    const { f, store } = await openDeaf();
    for (let i = 1; i <= 260; i++) await post(`m${i}`);
    f.control.stream?.({ type: 'resync' });
    for (let i = 0; i < 6; i++) await flush();
    const list = ids(store);
    expect(list).toHaveLength(200);
    expect(list.at(-1)).toBe('m260');
    expect(list[0]).toBe('m61');
    expect(list).toEqual(Array.from({ length: 200 }, (_, i) => `m${61 + i}`)); // contiguous
    expect(store.getState().hasMore[general]).toBe(true);
    await store.getState().loadOlder();
    expect(ids(store).slice(0, 3)).toEqual(['m11', 'm12', 'm13']);
    store.getState().dispose();
  });

  it('edits and deletions that happened meanwhile are picked up too', async () => {
    const first = await post('before');
    const { f, store } = await openDeaf();
    await server.api(bob).editMessage(first.id, 'after');
    f.control.stream?.({ type: 'resync' });
    await flush();
    await flush();
    expect(ids(store)).toEqual(['after']);
    store.getState().dispose();
  });

  it('the burst of signals a stream gives when it opens (one per kind of change) is answered by one read, not five', async () => {
    await post('one');
    const { f, store } = await openDeaf();
    const before = f.control.calls.listMessages ?? 0;
    for (let i = 0; i < 5; i++) f.control.stream?.({ type: 'resync' });
    await flush();
    await flush();
    expect((f.control.calls.listMessages ?? 0) - before).toBe(1);
    store.getState().dispose();
  });

  it('a message written between the first read and the stream opening is not lost', async () => {
    await post('first');
    const f = flaky(server.api(alice));
    f.control.deaf = true; // the stream is not open when the channel is read…
    const real = server.api(alice);
    let late = false;
    f.control.override.listMessages = async (...a: unknown[]) => {
      const page = await real.listMessages(...(a as [string, { limit: number }]));
      if (!late) {
        late = true;
        await post('written while it loaded'); // …a message lands right after the read…
        f.control.stream?.({ type: 'resync' }); // …and then the stream opens (what `onOpen` says)
      }
      return page;
    };
    const store = createCommunityStore(() => f.api, { net: fakeNet() });
    await store.getState().init();
    await flush();
    await flush();
    expect(ids(store)).toEqual(['first', 'written while it loaded']);
    store.getState().dispose();
  });
});
