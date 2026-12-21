import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ActivityApi } from './api';
import { MemoryActivityServer } from './memoryApi';
import { type ActivityStore, createActivityStore } from './store';
import { ActivityError, type SubjectRef } from './types';

/**
 * What gave up while the connection was gone is read again when it is back — the inbox, the feed and my own note — and only what
 * gave up: whatever loaded is not asked twice. Before this, a page opened offline showed an empty inbox until the next stream
 * reconnect (or two minutes in the background) and "no note" for a note that was there.
 */
const uid = () => crypto.randomUUID();
const settle = async (ms = 100) => {
  await vi.advanceTimersByTimeAsync(ms);
};
const noteRef = (ownerId: string, key: string): SubjectRef => ({ ownerId, kind: 'note', key });
const READS = ['messages', 'feed', 'getMyNote', 'getNotesVisibility'] as const;

let server: MemoryActivityServer;
let me: string;
let down: boolean;
let calls: Record<string, number>;
let backOnline: Array<() => void>;
let store: ActivityStore;

const flaky = (inner: ActivityApi): ActivityApi =>
  new Proxy(inner, {
    get(target, prop, receiver) {
      const value = Reflect.get(target, prop, receiver);
      if (typeof prop !== 'string' || typeof value !== 'function' || !(READS as readonly string[]).includes(prop)) return value;
      return async (...args: unknown[]) => {
        calls[prop] = (calls[prop] ?? 0) + 1;
        if (down) throw new ActivityError('network');
        return (value as (...a: unknown[]) => unknown).apply(target, args);
      };
    },
  });

/** The connection comes back. */
const reconnect = async () => {
  down = false;
  for (const fn of [...backOnline]) fn();
  await settle(100);
};

beforeEach(() => {
  vi.useFakeTimers();
  server = new MemoryActivityServer();
  me = uid();
  down = false;
  calls = {};
  backOnline = [];
  const api = flaky(server.api(me));
  store = createActivityStore(() => api, {
    names: async () => 'Maya',
    peers: async () => [],
    net: {
      onBackOnline(fn) {
        backOnline.push(fn);
        return () => {
          backOnline = backOnline.filter((f) => f !== fn);
        };
      },
    },
  });
});
afterEach(() => {
  store.getState().reset();
  vi.useRealTimers();
});

describe('when the connection comes back', () => {
  it('reads the inbox again if it could not be read', async () => {
    const note = await server.api(me).postNote({ text: 'hi', track: null });
    await server.api(uid()).like(noteRef(me, note.id), { kind: 'note', text: 'hi' });
    down = true;
    await store.getState().start();
    expect(store.getState().messagesStatus).toBe('error');
    expect(store.getState().messages).toEqual([]);

    await reconnect();
    expect(store.getState().messagesStatus).toBe('ready');
    expect(store.getState().messages).toHaveLength(1);
  });

  it('reads the feed again if it could not be read', async () => {
    const other = uid();
    server.seedNote(other, 'hello', null, 0, 'everyone');
    await store.getState().start();
    down = true;
    await store.getState().refreshFeed();
    expect(store.getState().feedStatus).toBe('error');

    await reconnect();
    expect(store.getState().feedStatus).toBe('ready');
    expect(store.getState().feed.length).toBeGreaterThan(0);
  });

  it('reads my own note again if it could not be read — it is not "no note"', async () => {
    await server.api(me).postNote({ text: 'still here', track: null });
    down = true;
    await store.getState().start();
    expect(store.getState().mine.note).toBeNull();

    await reconnect();
    expect(store.getState().mine.note?.text).toBe('still here');
  });

  it('asks for nothing that loaded: a reconnect after a good start costs no request', async () => {
    await store.getState().start();
    await store.getState().refreshFeed();
    const before = { ...calls };
    await reconnect();
    expect(calls).toEqual(before);
  });

  it('is signed out: nothing is read, and no listener is left on the connection', async () => {
    down = true;
    await store.getState().start();
    expect(backOnline).toHaveLength(1);
    store.getState().reset();
    expect(backOnline).toHaveLength(0);
    const before = { ...calls };
    await reconnect();
    expect(calls).toEqual(before);
  });

  it('one listener however many times it is started', async () => {
    await store.getState().start();
    await store.getState().start();
    expect(backOnline).toHaveLength(1);
  });
});
