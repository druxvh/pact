/**
 * Every entry point of a switched feature, rendered for real (happy-dom): with its switch ON it is there as ever, with it OFF it says so in place
 * (never a broken screen) and starts nothing. The flags store is the real one; a test only sets what the server would have said.
 */
import { act, createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Onboarding } from '@/app/Onboarding';
import { SignInCard } from '@/app/SignIn';
import { TooltipProvider } from '@/components/ui';
import { ActivitySettings } from '@/features/activity/ActivitySettings';
import { setActivityApiForTesting, useActivityBackground, useActivityStore } from '@/features/activity/hooks';
import { MemoryActivityServer } from '@/features/activity/memoryApi';
import { PersonActivity } from '@/features/activity/PersonActivity';
import { ChatView } from '@/features/chat/ChatView';
import { ComposerFrame } from '@/features/chat/ComposerFrame';
import { MessageBubble } from '@/features/chat/MessageBubble';
import type { Message } from '@/features/chat/types';
import { Composer as CommunityComposer } from '@/features/community/Composer';
import { MemoryServer } from '@/features/community/memoryApi';
import { setCommunityApiForTesting, useCommunityBackground, useCommunityStore } from '@/features/community/useCommunityStore';
import { setDiscoverApi } from '@/features/discover/api';
import { DiscoverView } from '@/features/discover/DiscoverView';
import { memoryDiscoverApi } from '@/features/discover/memoryApi';
import { useHomeLayoutStore } from '@/features/home/layout';
import { useVisibleWidgets } from '@/features/home/widgets/HomeWidgets';
import { setNowPlayingApiForTesting, useListening, useNowPlayingStore } from '@/features/nowplaying/hooks';
import { useLocalNow, useLocalNowStore } from '@/features/nowplaying/localNow';
import { MemoryNowPlayingServer } from '@/features/nowplaying/memoryApi';
import { NowPlayingSettings } from '@/features/nowplaying/NowPlayingSettings';
import { PersonAvatar } from '@/features/nowplaying/PersonAvatar';
import { useNowPlayingPrefs } from '@/features/nowplaying/prefs';
import { effectiveConfig } from '@/features/nowplaying/sync';
import { PartyView } from '@/features/party/PartyView';
import { PartyPopupCard } from '@/features/party/PopupCard';
import { generateRoomCode } from '@/features/party/roomCode';
import { useProfileSync } from '@/lib/supabase/profile';
import { useAuthStore } from '@/store/useAuthStore';
import { useNavStore } from '@/store/useNavStore';
import { ME_ID, useUserStore } from '@/store/useUserStore';
import { type Mounted, mount, run } from '@/test/render';
import { FLAG_DEFAULTS, FLAG_INFO, type FlagKey } from './keys';
import { useFlagsStore } from './store';

vi.mock('@/lib/supabase/client', async (orig) => ({ ...(await orig<typeof import('@/lib/supabase/client')>()), isBackendConfigured: true }));

// small stand-ins that call the hooks under test (components can't be defined inside a test)
const OTHER = '22222222-2222-4222-8222-222222222222';
function CommunityProbe() {
  useCommunityBackground();
  return null;
}
function ActivityProbe() {
  useActivityBackground();
  return null;
}
function ListeningProbe() {
  return createElement('span', { 'data-t': '' }, useListening(OTHER)?.title ?? 'nobody');
}
function LocalNowProbe() {
  return createElement('span', { 'data-t': '' }, useLocalNow() ? 'playing' : 'nothing');
}
function WidgetsProbe() {
  return createElement('span', { 'data-w': '' }, useVisibleWidgets().join(','));
}

let m: Mounted | null = null;
const show = async (node: Parameters<typeof mount>[0]) => {
  m = await mount(createElement(TooltipProvider, null, node));
  return m.container;
};
const off = (...keys: FlagKey[]) => useFlagsStore.setState({ flags: { ...FLAG_DEFAULTS, ...Object.fromEntries(keys.map((k) => [k, false])) } });
const tick = (ms = 0) => act(async () => void (await new Promise((r) => setTimeout(r, ms))));

beforeEach(() => {
  localStorage.clear();
  useFlagsStore.setState({ flags: { ...FLAG_DEFAULTS } });
  useAuthStore.setState({ status: 'signedIn', user: { id: ME_ID, email: 'me@x.test', provider: 'github', name: 'Me' } });
});
afterEach(async () => {
  await m?.unmount();
  m = null;
  document.body.innerHTML = '';
  useFlagsStore.setState({ flags: { ...FLAG_DEFAULTS } });
  useAuthStore.setState({ status: 'guest', user: null });
  setNowPlayingApiForTesting(null);
  setActivityApiForTesting(null);
  setCommunityApiForTesting(null);
  setDiscoverApi(null);
  useNowPlayingStore.getState().reset();
  vi.useRealTimers();
});

describe('party', () => {
  it('the VibeParty page says it is off, in place, and offers none of its controls', async () => {
    off('party');
    const c = await show(createElement(PartyView));
    expect(c.textContent).toContain('VibeParty');
    expect(c.textContent).toContain(FLAG_INFO.party.off);
    expect(c.querySelector('input')).toBeNull();
    expect(c.querySelector('button')).toBeNull();
  });

  it('the toolbar popup’s section says so in one line (and, on, still offers its normal hint)', async () => {
    off('party');
    const c = await show(createElement(PartyPopupCard, { init: { kind: 'hint' } }));
    expect(c.textContent).toContain(FLAG_INFO.party.off);
    expect(c.textContent).not.toContain('Open a YouTube video');
    await m?.unmount();
    useFlagsStore.setState({ flags: { ...FLAG_DEFAULTS } });
    const on = await show(createElement(PartyPopupCard, { init: { kind: 'hint' } }));
    expect(on.textContent).toContain('Open a YouTube video');
    expect(on.textContent).not.toContain(FLAG_INFO.party.off);
  });

  it('chat’s "Join the party" button is replaced by the message', async () => {
    const code = generateRoomCode();
    const message: Message = {
      id: 'm1',
      conversationId: 'c1',
      senderId: 'alex',
      body: `🍿 Join my VibeParty — room code: ${code}`,
      createdAt: new Date().toISOString(),
    };
    const person = { id: 'alex', displayName: 'Alex Rivera', username: 'alex', designation: '', isOnline: true };
    const bubble = () =>
      createElement(MessageBubble, {
        message,
        sender: person,
        position: 'single',
        showName: false,
        onReply() {},
        onReact() {},
        onDelete() {},
        onJump() {},
        onJoinParty() {},
      });
    const on = await show(bubble());
    expect(on.textContent).toContain('Join the party');
    await m?.unmount();
    off('party');
    const gone = await show(bubble());
    expect(gone.textContent).not.toContain('Join the party');
    expect(gone.textContent).toContain(FLAG_INFO.party.off);
  });
});

describe('gifs', () => {
  const frame = () =>
    createElement(ComposerFrame, {
      value: '',
      onValueChange() {},
      onSend() {},
      canSend: false,
      textareaRef: { current: null },
      limit: 100,
      warnWithin: 10,
      hint: 'hint',
      onGif() {},
    });

  it('the direct-message composer keeps its working button when on, and shows an inert, self-explaining one when off', async () => {
    const on = await show(frame());
    expect(on.querySelector('[aria-label="Add a GIF"]')).not.toBeNull();
    await m?.unmount();
    off('gifs');
    const c = await show(frame());
    expect(c.querySelector('[aria-label="Add a GIF"]')).toBeNull();
    const button = c.querySelector(`[aria-label="${FLAG_INFO.gifs.off}"]`) as HTMLButtonElement;
    expect(button).not.toBeNull();
    expect(button.getAttribute('aria-disabled')).toBe('true');
    expect(button.disabled).toBe(false); // not natively disabled: a disabled button shows no tooltip
    await run(() => void button.click());
    expect(document.body.querySelector('[data-gif-picker], [role="dialog"]')).toBeNull();
  });

  describe('in Communities', () => {
    let server: MemoryServer;
    let cid: string;
    const channel = () =>
      useCommunityStore.getState().channels[cid]?.[0] as NonNullable<ReturnType<typeof useCommunityStore.getState>['channels'][string]>[number];
    beforeEach(async () => {
      server = new MemoryServer();
      const alice = server.addUser('alice', 'Alice A');
      cid = await server.api(alice).createCommunity({ name: 'Pact Club', description: '', hue: 200 });
      setCommunityApiForTesting(server.api(alice));
      useCommunityStore.getState().reset();
      await act(async () => {
        await useCommunityStore.getState().init();
      });
    });
    afterEach(() => useCommunityStore.getState().reset());

    it('the composer has its GIF button when on and the inert one when off', async () => {
      const node = () => createElement(CommunityComposer, { communityId: cid, channel: channel(), role: 'member' });
      const on = await show(node());
      expect(on.querySelector('[aria-label="Add a GIF"]')).not.toBeNull();
      await m?.unmount();
      off('gifs');
      const c = await show(node());
      expect(c.querySelector('[aria-label="Add a GIF"]')).toBeNull();
      expect(c.querySelector(`[aria-label="${FLAG_INFO.gifs.off}"]`)?.getAttribute('aria-disabled')).toBe('true');
    });
  });
});

describe('communities', () => {
  it('Chat → Communities shows the message instead of the tab, and nothing of the tab is mounted', async () => {
    useNavStore.setState({ section: 'chat', sub: null });
    localStorage.removeItem('pact-chat-tab');
    off('communities');
    const c = await show(createElement(ChatView));
    expect(c.textContent).toContain(FLAG_INFO.communities.off);
    expect(c.querySelector('[data-communities], [aria-label="Channels"]')).toBeNull();
    // an invite or notification deep link lands on the same message
    useNavStore.setState({ section: 'chat', sub: 'join:ABCDEFGH' });
    await tick();
    expect(c.textContent).toContain(FLAG_INFO.communities.off);
    expect(c.querySelector('[role="tab"][aria-selected="true"]')?.textContent).toContain('Communities');
  });

  it('the live connection is not started while it is off, and starts when it is on', async () => {
    const start = vi.fn(async () => {});
    const real = useCommunityStore.getState().startActivity;
    useCommunityStore.setState({ startActivity: start });
    off('communities');
    await show(createElement(CommunityProbe));
    expect(start).not.toHaveBeenCalled();
    await act(async () => useFlagsStore.setState({ flags: { ...FLAG_DEFAULTS } }));
    expect(start).toHaveBeenCalledTimes(1);
    await act(async () => off('communities'));
    useCommunityStore.setState({ startActivity: real });
  });
});

describe('discover', () => {
  it('the page says it is off and asks for no feed', async () => {
    const api = memoryDiscoverApi({ mode: 'ok' });
    const fetchFeeds = vi.spyOn(api, 'fetchFeeds');
    setDiscoverApi(api);
    off('discover');
    const c = await show(createElement(DiscoverView));
    expect(c.textContent).toContain('Discover');
    expect(c.textContent).toContain(FLAG_INFO.discover.off);
    expect(c.querySelector('input')).toBeNull();
    await tick(50);
    expect(fetchFeeds).not.toHaveBeenCalled();
  });
});

describe('nowPlaying', () => {
  const prefs = { detect: true, share: 'communities' as const, paused: false };

  it('tells the service worker to stop: nothing detected, nothing published — and the person’s own choices are untouched', () => {
    expect(effectiveConfig(prefs, true, true)).toEqual({ detect: true, share: 'communities', paused: false });
    expect(effectiveConfig(prefs, true, false)).toEqual({ detect: false, share: 'off', paused: false });
    expect(effectiveConfig(prefs, true)).toEqual({ detect: true, share: 'communities', paused: false });
  });

  it('nobody is shown listening, and nobody is looked up, while it is off', async () => {
    vi.useFakeTimers();
    const server = new MemoryNowPlayingServer();
    setNowPlayingApiForTesting(server.api(ME_ID));
    server.set(OTHER, { title: 'Night Drive', artist: 'The Tests', album: '', artworkUrl: null, trackUrl: null, source: 'spotify' });
    const badge = () => createElement(PersonAvatar, { userId: OTHER, name: 'Other' });

    off('nowPlaying');
    const c = await show(createElement('div', null, createElement(ListeningProbe), badge()));
    await run(async () => void (await vi.advanceTimersByTimeAsync(600)));
    expect(c.querySelector('[data-t]')?.textContent).toBe('nobody');
    expect(c.querySelector('[aria-label="Listening to music"]')).toBeNull();

    await run(() => useFlagsStore.setState({ flags: { ...FLAG_DEFAULTS } }));
    await run(async () => void (await vi.advanceTimersByTimeAsync(600)));
    expect(c.querySelector('[data-t]')?.textContent).toBe('Night Drive');
    expect(c.querySelector('[aria-label="Listening to music"]')).not.toBeNull();
  });

  it('my own track is "nothing playing" and the Home widget is gone while it is off', async () => {
    useLocalNowStore.setState({
      now: { playing: true, shared: false, track: { title: 'X', artist: 'Y', album: '', artworkUrl: null, trackUrl: null, source: 'spotify' } },
      at: Date.now(),
    });
    useHomeLayoutStore.getState().applyPreset('dashboard');
    const c = await show(createElement('div', null, createElement(LocalNowProbe), createElement(WidgetsProbe)));
    expect(c.querySelector('[data-t]')?.textContent).toBe('playing');
    expect(c.querySelector('[data-w]')?.textContent).toContain('nowPlaying');
    await run(() => off('nowPlaying'));
    expect(c.querySelector('[data-t]')?.textContent).toBe('nothing');
    expect(c.querySelector('[data-w]')?.textContent).not.toContain('nowPlaying');
    useLocalNowStore.setState({ now: null, at: 0 });
  });

  it('Settings shows one row with the message instead of the three controls, and keeps the person’s choices', async () => {
    useNowPlayingPrefs.setState({ detect: true, share: 'everyone', paused: false });
    const on = await show(createElement(NowPlayingSettings));
    expect(on.textContent).toContain('Detect music in this browser');
    await m?.unmount();
    off('nowPlaying');
    const c = await show(createElement(NowPlayingSettings));
    expect(c.textContent).toContain(FLAG_INFO.nowPlaying.off);
    expect(c.textContent).not.toContain('Detect music in this browser');
    expect(c.querySelector('[role="switch"]')).toBeNull();
    expect(useNowPlayingPrefs.getState().share).toBe('everyone');
  });
});

describe('activity', () => {
  it('Settings shows one row with the message (muting and blocking stay) and loads nothing', async () => {
    const server = new MemoryActivityServer();
    setActivityApiForTesting(server.api(ME_ID));
    const loadMine = vi.spyOn(useActivityStore.getState(), 'loadMine');
    off('activity');
    const c = await show(createElement(ActivitySettings));
    expect(c.textContent).toContain(FLAG_INFO.activity.off);
    expect(c.textContent).not.toContain('Who can see my notes');
    expect(c.textContent).toMatch(/blocked|muted/i);
    expect(loadMine).not.toHaveBeenCalled();
  });

  it('a profile card has no note, no "Add a note", while it is off (and has them when on)', async () => {
    const server = new MemoryActivityServer();
    setActivityApiForTesting(server.api(ME_ID));
    const on = await show(createElement(PersonActivity, { userId: ME_ID, name: 'Me', listening: null }));
    await tick(20);
    expect(on.textContent).toContain('Add a note');
    await m?.unmount();
    off('activity');
    const c = await show(createElement(PersonActivity, { userId: ME_ID, name: 'Me', listening: null }));
    await tick(20);
    expect(c.textContent).not.toContain('Add a note');
  });

  it('the inbox stream and polls are not started while it is off, and are when it is on', async () => {
    const start = vi.fn(async () => {});
    const real = useActivityStore.getState().start;
    useActivityStore.setState({ start });
    off('activity');
    await show(createElement(ActivityProbe));
    expect(start).not.toHaveBeenCalled();
    await act(async () => useFlagsStore.setState({ flags: { ...FLAG_DEFAULTS } }));
    expect(start).toHaveBeenCalledTimes(1);
    useActivityStore.setState({ start: real });
  });
});

describe('signUps', () => {
  it('the sign-in card shows the notice and still lets an existing account sign in', async () => {
    useAuthStore.setState({ status: 'guest', user: null });
    off('signUps');
    const c = await show(createElement(SignInCard));
    expect(c.textContent).toContain(FLAG_INFO.signUps.off);
    const buttons = [...c.querySelectorAll('button')].map((b) => b.textContent);
    expect(buttons.some((t) => /Continue with GitHub/.test(t ?? ''))).toBe(true);
    expect(buttons.some((t) => /Continue with Google/.test(t ?? ''))).toBe(true);
    expect(c.querySelector('button[disabled]')).toBeNull();
    await m?.unmount();
    useFlagsStore.setState({ flags: { ...FLAG_DEFAULTS } });
    const on = await show(createElement(SignInCard));
    expect(on.textContent).not.toContain('New sign-ups are paused');
  });

  it('the welcome form shows the same notice, and still lets the person finish', async () => {
    useUserStore.setState({ onboarded: false });
    useProfileSync.setState({ ready: true });
    off('signUps');
    await show(createElement(Onboarding));
    await tick(20);
    const dialog = document.body.querySelector('[role="dialog"]');
    expect(dialog?.textContent).toContain(FLAG_INFO.signUps.off);
    expect(dialog?.querySelector('#ob-name')).not.toBeNull();
    await m?.unmount();
    useFlagsStore.setState({ flags: { ...FLAG_DEFAULTS } });
    await show(createElement(Onboarding));
    await tick(20);
    expect(document.body.querySelector('[role="dialog"]')?.textContent).not.toContain('New sign-ups are paused');
    useUserStore.setState({ onboarded: true });
    useProfileSync.setState({ ready: false });
  });
});
