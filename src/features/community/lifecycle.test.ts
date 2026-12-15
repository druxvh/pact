import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useAuthStore } from '@/store/useAuthStore';
import { MemoryServer } from './memoryApi';
import { setCommunityApiForTesting, useCommunityBackground, useCommunityStore } from './useCommunityStore';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const A = '8c2f7b8e-1d2a-4c3b-9a41-5d6e7f8091a2';
const B = '9d3f8c9f-2e3b-4d4c-8b52-6e7f809102b3';
const user = (id: string) => ({ id, email: null, provider: 'github', name: null });
const signIn = (id: string) => useAuthStore.setState({ status: 'signedIn', user: user(id) });
const signOut = () => useAuthStore.setState({ status: 'guest', user: null });
const tick = () => act(async () => void (await vi.advanceTimersByTimeAsync(10)));

let server: MemoryServer;
let host: HTMLDivElement;
let root: Root;
const Probe = () => {
  useCommunityBackground();
  return null;
};

let online = 0;
let addSpy: ReturnType<typeof vi.spyOn>;
let removeSpy: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  vi.useFakeTimers();
  server = new MemoryServer();
  online = 0;
  const add = window.addEventListener.bind(window);
  const remove = window.removeEventListener.bind(window);
  addSpy = vi.spyOn(window, 'addEventListener').mockImplementation(((
    t: string,
    l: EventListenerOrEventListenerObject,
    o?: boolean | AddEventListenerOptions,
  ) => {
    if (t === 'online') online++;
    add(t, l, o);
  }) as typeof window.addEventListener);
  removeSpy = vi.spyOn(window, 'removeEventListener').mockImplementation(((
    t: string,
    l: EventListenerOrEventListenerObject,
    o?: boolean | AddEventListenerOptions,
  ) => {
    if (t === 'online') online--;
    remove(t, l, o);
  }) as typeof window.removeEventListener);
  signOut();
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  addSpy.mockRestore();
  removeSpy.mockRestore();
  setCommunityApiForTesting(null);
  useCommunityStore.getState().reset();
  vi.useRealTimers();
});

describe('Communities in the app shell, across sign-in and sign-out', () => {
  it('keeps one unread stream and one "online" listener while signed in, and none after signing out — over many cycles', async () => {
    await act(async () => root.render(createElement(Probe)));
    for (let i = 0; i < 6; i++) {
      const id = i % 2 === 0 ? A : B;
      setCommunityApiForTesting(server.api(id));
      await act(async () => signIn(id));
      await tick();
      expect(server.activitySubs.size).toBe(1);
      expect(online).toBe(1);
      await act(async () => signOut());
      await tick();
      expect(server.activitySubs.size).toBe(0);
      expect(online).toBe(0);
    }
    expect(vi.getTimerCount()).toBe(0);
  });
});
