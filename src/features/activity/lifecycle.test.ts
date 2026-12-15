import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useAuthStore } from '@/store/useAuthStore';
import { setActivityApiForTesting, useActivityBackground, useActivityStore } from './hooks';
import { MemoryActivityServer } from './memoryApi';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const A = '8c2f7b8e-1d2a-4c3b-9a41-5d6e7f8091a2';
const B = '9d3f8c9f-2e3b-4d4c-8b52-6e7f809102b3';
const user = (id: string) => ({ id, email: null, provider: 'github', name: null });
const signIn = (id: string) => useAuthStore.setState({ status: 'signedIn', user: user(id) });
const signOut = () => useAuthStore.setState({ status: 'guest', user: null });

let server: MemoryActivityServer;
let host: HTMLDivElement;
let root: Root;
const Probe = () => {
  useActivityBackground();
  return null;
};

/** Every document / window listener ever added and not yet removed. */
const live = new Map<string, number>();
const spies: Array<ReturnType<typeof vi.spyOn>> = [];
function trackListeners() {
  for (const target of [document, window] as Array<EventTarget>) {
    const add = target.addEventListener.bind(target);
    const remove = target.removeEventListener.bind(target);
    const label = target === document ? 'document' : 'window';
    spies.push(
      vi.spyOn(target, 'addEventListener').mockImplementation(((type: string, l: EventListenerOrEventListenerObject, o?: boolean | AddEventListenerOptions) => {
        live.set(`${label}:${type}`, (live.get(`${label}:${type}`) ?? 0) + 1);
        add(type, l, o);
      }) as typeof target.addEventListener),
      vi.spyOn(target, 'removeEventListener').mockImplementation(((
        type: string,
        l: EventListenerOrEventListenerObject,
        o?: boolean | AddEventListenerOptions,
      ) => {
        live.set(`${label}:${type}`, (live.get(`${label}:${type}`) ?? 0) - 1);
        remove(type, l, o);
      }) as typeof target.removeEventListener),
    );
  }
}
const liveCount = (prefix: string) => [...live].filter(([k]) => k.endsWith(prefix)).reduce((n, [, v]) => n + v, 0);

beforeEach(() => {
  vi.useFakeTimers();
  live.clear();
  server = new MemoryActivityServer();
  setActivityApiForTesting(null);
  signOut();
  trackListeners();
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  for (const s of spies.splice(0)) s.mockRestore();
  setActivityApiForTesting(null);
  vi.useRealTimers();
});

describe('Activity in the app shell, across sign-in and sign-out', () => {
  it('holds one inbox stream, one poll pair and one set of listeners while signed in — however many times it signed in and out', async () => {
    let current = A;
    setActivityApiForTesting(server.api(current));
    await act(async () => root.render(createElement(Probe)));

    for (let i = 0; i < 6; i++) {
      current = i % 2 === 0 ? A : B;
      setActivityApiForTesting(server.api(current));
      await act(async () => signIn(current));
      await act(async () => void (await vi.advanceTimersByTimeAsync(10)));
      expect(server.subs.size).toBe(1);
      expect(vi.getTimerCount()).toBeLessThan(8);
      await act(async () => signOut());
      await act(async () => void (await vi.advanceTimersByTimeAsync(10)));
      expect(server.subs.size).toBe(0);
    }
    expect(liveCount('visibilitychange')).toBeLessThanOrEqual(2); // (the polls' own, while signed in)
    expect(vi.getTimerCount()).toBe(0);
  });

  it('unmounting the shell closes the stream and stops every timer', async () => {
    setActivityApiForTesting(server.api(A));
    await act(async () => signIn(A));
    await act(async () => root.render(createElement(Probe)));
    await act(async () => void (await vi.advanceTimersByTimeAsync(10)));
    expect(server.subs.size).toBe(1);
    expect(vi.getTimerCount()).toBeGreaterThan(0);
    await act(async () => root.render(null));
    await act(async () => void (await vi.advanceTimersByTimeAsync(10)));
    expect(server.subs.size).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
    expect(liveCount('visibilitychange')).toBe(0);
    expect(liveCount('focus')).toBe(0);
    expect(useActivityStore.getState().feed).toEqual([]);
  });
});
