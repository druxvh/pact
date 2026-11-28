import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setActivityApiForTesting, useActivityBackground, useActivityStore } from '@/features/activity/hooks';
import { MemoryActivityServer } from '@/features/activity/memoryApi';
import { useAuthStore } from '@/store/useAuthStore';
import { setBlocksApiForTesting, useBlocksStore } from './hooks';
import { MemoryBlocksServer } from './memoryApi';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const A = '8c2f7b8e-1d2a-4c3b-9a41-5d6e7f8091a2';
const B = '9d3f8c9f-2e3b-4d4c-8b52-6e7f809102b3';
const X = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const Y = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const user = (id: string) => ({ id, email: null, provider: 'github', name: null });
const signIn = (id: string) => useAuthStore.setState({ status: 'signedIn', user: user(id) });
const signOut = () => useAuthStore.setState({ status: 'guest', user: null });
const tick = async () => act(async () => void (await vi.advanceTimersByTimeAsync(20)));

let activity: MemoryActivityServer;
let blocks: MemoryBlocksServer;
let host: HTMLDivElement;
let root: Root;
const Probe = () => {
  useActivityBackground();
  return null;
};

beforeEach(() => {
  vi.useFakeTimers();
  activity = new MemoryActivityServer();
  blocks = new MemoryBlocksServer();
  signOut();
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  setActivityApiForTesting(null);
  setBlocksApiForTesting(null);
  vi.useRealTimers();
});

describe('the mute / block list in the app shell, across sign-in, sign-out and another account', () => {
  it('is read when someone signs in, forgotten when they sign out, and never carried to the next account', async () => {
    blocks.seed(A, X, 'mute', 'X');
    blocks.seed(B, Y, 'block', 'Y');
    setActivityApiForTesting(activity.api(A));
    setBlocksApiForTesting(blocks.api(A));
    await act(async () => root.render(createElement(Probe)));
    expect(useBlocksStore.getState().status).toBe('idle'); // nobody yet

    await act(async () => signIn(A));
    await tick();
    expect([...useBlocksStore.getState().hidden]).toEqual([X]);

    await act(async () => signOut());
    await tick();
    expect(useBlocksStore.getState().entries).toEqual({});
    expect(useBlocksStore.getState().hidden.size).toBe(0);

    setActivityApiForTesting(activity.api(B));
    setBlocksApiForTesting(blocks.api(B));
    await act(async () => signIn(B));
    await tick();
    expect([...useBlocksStore.getState().hidden]).toEqual([Y]);
    expect(useBlocksStore.getState().entries[X]).toBeUndefined();
  });

  it('leaving the shell forgets the list too', async () => {
    blocks.seed(A, X, 'mute', 'X');
    setActivityApiForTesting(activity.api(A));
    setBlocksApiForTesting(blocks.api(A));
    await act(async () => signIn(A));
    await act(async () => root.render(createElement(Probe)));
    await tick();
    expect(useBlocksStore.getState().hidden.size).toBe(1);
    await act(async () => root.render(null));
    await tick();
    expect(useBlocksStore.getState().hidden.size).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('what the activity store already holds about someone on the list goes as soon as the list is read, and returns when they are taken off', async () => {
    activity.seedNote(X, 'x note', null, 0, 'everyone');
    activity.seedNote(Y, 'y note', null, 0, 'everyone');
    blocks.seed(A, X, 'mute', 'X');
    setActivityApiForTesting(activity.api(A));
    setBlocksApiForTesting(blocks.api(A));
    await act(async () => signIn(A));
    await act(async () => root.render(createElement(Probe)));
    await tick();
    await act(async () => useActivityStore.getState().refreshFeed());
    expect(useActivityStore.getState().feed.map((i) => i.ref.ownerId)).toEqual([Y]);

    await act(async () => void (await useBlocksStore.getState().clear(X)));
    await tick();
    expect(
      useActivityStore
        .getState()
        .feed.map((i) => i.ref.ownerId)
        .sort(),
    ).toEqual([X, Y].sort());

    await act(async () => void (await useBlocksStore.getState().set(X, 'block', 'X')));
    expect(useActivityStore.getState().feed.map((i) => i.ref.ownerId)).toEqual([Y]);
  });

  it('a server without mute and block leaves the app as it was: the list is "unavailable" and nothing else changes', async () => {
    blocks.available = false;
    activity.seedNote(X, 'x note', null, 0, 'everyone');
    setActivityApiForTesting(activity.api(A));
    setBlocksApiForTesting(blocks.api(A));
    await act(async () => signIn(A));
    await act(async () => root.render(createElement(Probe)));
    await tick();
    expect(useBlocksStore.getState().status).toBe('unavailable');
    await act(async () => useActivityStore.getState().refreshFeed());
    expect(useActivityStore.getState().feed.map((i) => i.ref.ownerId)).toEqual([X]);
  });
});
