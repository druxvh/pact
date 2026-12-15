import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { browser } from 'wxt/browser';
import { TooltipProvider } from '@/components/ui';
import { useAuthStore } from '@/store/useAuthStore';
import { useNavStore } from '@/store/useNavStore';
import { useUiStore } from '@/store/useUiStore';
import { useUserStore } from '@/store/useUserStore';
import { PartyView } from './PartyView';
import { usePartyStore } from './store';
import { type AppStatus, VIBEPARTY_HANDOFF_KEY } from './vibeparty/protocol';

// The page's entrance animations aren't under test, and happy-dom reports every animation cancelled by an unmount as an unhandled rejection —
// so `motion` becomes plain elements here.
vi.mock('motion/react', async () => {
  const React = await import('react');
  const props = new Set(['variants', 'initial', 'animate', 'exit', 'transition', 'layout', 'whileHover', 'whileTap', 'whileFocus']);
  const make = (tag: string) =>
    React.forwardRef<unknown, Record<string, unknown>>((p, ref) =>
      React.createElement(tag, { ...Object.fromEntries(Object.entries(p).filter(([k]) => !props.has(k))), ref }),
    );
  return {
    motion: new Proxy({}, { get: (_t, tag: string) => make(tag) }),
    AnimatePresence: ({ children }: { children?: unknown }) => children,
    MotionConfig: ({ children }: { children?: unknown }) => children,
  };
});

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const UID = '8c2f7b8e-1d2a-4c3b-9a41-5d6e7f8091a2';
const ROOM = 'amber-lofi-k7q2x9dm';
const status = (over: Partial<AppStatus> = {}): AppStatus => ({
  hostRunning: true,
  idle: false,
  online: true,
  rooms: [
    {
      room: ROOM,
      peers: 3,
      members: [
        { id: 'a', name: 'Alex Rivera', username: 'alex' },
        { id: 'b', name: 'Sam Okafor', username: 'sam' },
        { id: 'c', name: 'Riley Chen' },
      ],
      tabs: [4],
      queue: 1,
      playing: true,
      mode: 'live',
    },
  ],
  ...over,
});

let host: HTMLDivElement;
let root: Root;
let sent: Array<{ type: string; [k: string]: unknown }>;
let reply: (m: { type: string }) => unknown;
const tick = (ms = 0) => act(async () => void (await new Promise((r) => setTimeout(r, ms))));
const mount = async () => {
  await act(async () => root.render(createElement(TooltipProvider, null, createElement(PartyView))));
  await tick(20);
};
const text = () => host.textContent ?? '';
const button = (label: string) => [...host.querySelectorAll('button')].find((b) => b.textContent?.trim().includes(label)) as HTMLButtonElement | undefined;
const setProfile = (displayName: string, username: string) => useUserStore.setState((s) => ({ currentUser: { ...s.currentUser, displayName, username } }));

beforeEach(async () => {
  localStorage.clear();
  await browser.storage.local.clear();
  sent = [];
  reply = (m) => (m.type === 'vibeparty:app-status' ? status() : { ok: true, reusedTab: true });
  vi.spyOn(browser.runtime, 'sendMessage').mockImplementation((async (m: { type: string }) => {
    sent.push(m);
    return reply(m);
  }) as never);
  useAuthStore.setState({ status: 'signedIn', user: { id: UID, email: 'a@b.c', provider: 'github', name: 'Provider' } });
  setProfile('Alex Rivera', 'alex');
  useUiStore.setState({ partyRoom: null, signInOpen: false });
  usePartyStore.setState({ recent: [] });
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.restoreAllMocks();
});

describe('VibeParty in the app: you are your account', () => {
  it('shows who you will appear as — display name and @username — and has no "name in the party" field', async () => {
    await mount();
    expect(text()).toContain('Alex Rivera');
    expect(text()).toContain('@alex');
    expect(text()).toContain('how friends see you in a party');
    expect(host.querySelector('#party-name')).toBeNull();
    expect(text()).not.toContain('Your name in the party');
    expect(host.querySelector('input[autocomplete="nickname"]')).toBeNull();
  });

  it('"Edit profile" goes to Settings', async () => {
    useNavStore.setState({ section: 'party', sub: null });
    await mount();
    await act(async () => button('Edit profile')?.click());
    expect(useNavStore.getState().section).toBe('settings');
  });

  it('a profile nobody has filled in says so — with the way to do it — instead of inventing a name', async () => {
    setProfile('You', 'you');
    await mount();
    expect(text()).toMatch(/Add your name and @username/);
    expect(button('Open profile')).toBeDefined();
    expect(text()).not.toContain('how friends see you in a party');
  });

  it('signed out (it is behind the sign-in gate, so only if the state is odd): asks to sign in, and starting asks too', async () => {
    useAuthStore.setState({ status: 'guest', user: null });
    await mount();
    expect(text()).toMatch(/Sign in to start or join a party/);
    await act(async () => button('Open YouTube & join')?.click());
    await tick();
    expect(sent.find((m) => m.type === 'vibeparty:open')).toBeUndefined(); // nothing was sent
    await act(async () => button('Sign in')?.click());
    expect(useUiStore.getState().signInOpen).toBe(true);
  });
});

describe('"Open YouTube & join"', () => {
  it('asks the background to join the code — as a join, with no name', async () => {
    await mount();
    await act(async () => button('Open YouTube & join')?.click());
    await tick();
    const open = sent.find((m) => m.type === 'vibeparty:open');
    expect(open).toMatchObject({ type: 'vibeparty:open', intent: 'join' });
    expect(open).not.toHaveProperty('name');
    expect(open).not.toHaveProperty('tabId');
    expect(usePartyStore.getState().recent).toHaveLength(1);
  });

  it('when the account is refused, it offers sign-in (and does not remember the room)', async () => {
    reply = (m) => (m.type === 'vibeparty:app-status' ? status() : { ok: false, reason: 'signed-out', error: 'Sign in to pact to start or join a party.' });
    await mount();
    await act(async () => button('Open YouTube & join')?.click());
    await tick();
    expect(usePartyStore.getState().recent).toEqual([]);
  });
});

describe('Happening now', () => {
  it('lists each room with who is in it — by display name — and how many are watching', async () => {
    await mount();
    expect(text()).toContain('Happening now');
    expect(text()).toContain(`#${ROOM}`);
    expect(text()).toContain('Alex Rivera, Sam Okafor and Riley Chen');
    expect(text()).toContain('3 watching');
    expect(text()).toContain('Live');
    // everyone has an avatar (their initials until a picture loads)
    expect(text()).toContain('AR');
    expect(text()).toContain('SO');
    expect(text()).toContain('RC');
  });

  it('"Go to tab" asks for that room', async () => {
    await mount();
    await act(async () => button('Go to tab')?.click());
    await tick();
    expect(sent.find((m) => m.type === 'vibeparty:open')).toMatchObject({ room: ROOM });
  });

  it('is absent when nothing is happening', async () => {
    reply = () => status({ rooms: [] });
    await mount();
    expect(text()).not.toContain('Happening now');
  });
});

describe('a room code sent over from the YouTube panel', () => {
  it('fills in the room code, once, and uses up the hand-over', async () => {
    await browser.storage.local.set({ [VIBEPARTY_HANDOFF_KEY]: { room: 'friday-vibes-q7w8e9r2', at: Date.now() } });
    await mount();
    await tick(20);
    expect((host.querySelector('#party-code') as HTMLInputElement).value).toBe('friday-vibes-q7w8e9r2');
    expect((await browser.storage.local.get(VIBEPARTY_HANDOFF_KEY))[VIBEPARTY_HANDOFF_KEY]).toBeUndefined();
    // (it is not added to "Recent rooms": that list is for rooms opened from this page, and the usage counter reads it)
    expect(usePartyStore.getState().recent).toEqual([]);
  });

  it('ignores a stale or malformed one', async () => {
    await browser.storage.local.set({ [VIBEPARTY_HANDOFF_KEY]: { room: 'friday-vibes-q7w8e9r2', at: Date.now() - 10 * 60_000 } });
    await mount();
    expect((host.querySelector('#party-code') as HTMLInputElement).value).not.toBe('friday-vibes-q7w8e9r2');
  });
});
