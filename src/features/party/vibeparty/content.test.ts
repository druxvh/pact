// The content script end to end, in a DOM: the "Watch together" button, invites from the address bar, and what the script
// says to the host. The host side is a plain recorder here (host.ts / realtime.test.ts cover the other half).

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { browser } from 'wxt/browser';
import { shadowOf } from '@/test/setup';
import { initVibeParty } from './content';
import { OVERLAY_HOST_ID } from './overlay';
import type { BackgroundToContent, ContentToBackground, RoomState } from './protocol';
import { VIBEPARTY_IDENTITY_KEY } from './protocol';
import { parseServerMessage } from './sanitize';
import { WATCH_BUTTON_ID } from './watch-button';

const VID = 'dQw4w9WgXcQ';
const ROOM = 'amber-lofi-k7q2x9dm';
const UID = '8c2f7b8e-1d2a-4c3b-9a41-5d6e7f8091a2';
const AVATAR = `${UID}/ab12cd34ef56ab12.webp`;
/** What pact's pages publish when somebody is signed in (features/party/identitySync.ts). */
const ACCOUNT = { v: 1, userId: UID, name: 'Alex Rivera', username: 'alex', avatar: AVATAR };

type Listener = (message: unknown, sender: unknown, sendResponse: (r?: unknown) => void) => void;

let sent: ContentToBackground[];
let listener: Listener | null;
let teardown: (() => void) | null;
let href: string;
let clipboard: ReturnType<typeof vi.fn>;

const overlayRoot = () => shadowOf(document.getElementById(OVERLAY_HOST_ID)) as ShadowRoot;
const buttonRoot = () => shadowOf(document.getElementById(WATCH_BUTTON_ID)) as ShadowRoot;
const click = (el: Element | null | undefined) => el?.dispatchEvent(new MouseEvent('click', { bubbles: true, composed: true }));
const fromHost = (msg: BackgroundToContent) => listener?.(msg, {}, () => {});
const last = <T extends ContentToBackground['type']>(type: T) =>
  sent.filter((m) => m.type === type).at(-1) as Extract<ContentToBackground, { type: T }> | undefined;

function state(over: Partial<RoomState> = {}): RoomState {
  return { room: ROOM, peers: [{ id: 'me', name: 'Alex' }], queue: [], chat: [], media: null, ...over };
}

/** `signedIn: false` = nothing published (nobody is signed in). Waits for the script to read storage, like a page that has just loaded. */
async function start(opts: { href?: string; watch?: boolean; signedIn?: boolean } = {}) {
  if (opts.signedIn !== false) await browser.storage.local.set({ [VIBEPARTY_IDENTITY_KEY]: ACCOUNT });
  href = opts.href ?? `https://www.youtube.com/watch?v=${VID}`;
  document.body.innerHTML =
    '<div id="movie_player"><video></video></div><ytd-watch-metadata><div id="actions"><div id="top-level-buttons-computed"></div></div></ytd-watch-metadata>';
  const video = document.querySelector('video') as HTMLVideoElement;
  Object.defineProperty(video, 'currentTime', { value: 83.5, writable: true, configurable: true });
  Object.defineProperty(video, 'readyState', { value: 4, configurable: true });
  initVibeParty({ onInvalidated: (cb: () => void) => (teardown = cb) } as never, {
    getVideoId: () => VID,
    getHref: () => href,
    replaceHref: (h) => {
      href = h;
    },
    isWatchPage: () => opts.watch ?? true,
    navigate: vi.fn(),
  });
  await vi.advanceTimersByTimeAsync(10);
}

beforeEach(async () => {
  await browser.storage.local.clear(); // nobody is signed in until a test publishes an account
  vi.useFakeTimers();
  sent = [];
  listener = null;
  teardown = null;
  vi.spyOn(browser.runtime, 'sendMessage').mockImplementation((async (msg: ContentToBackground) => {
    sent.push(msg);
  }) as never);
  vi.spyOn(browser.runtime.onMessage, 'addListener').mockImplementation(((fn: Listener) => {
    listener = fn;
  }) as never);
  clipboard = vi.fn(async () => {});
  Object.defineProperty(navigator, 'clipboard', { value: { writeText: clipboard }, configurable: true });
  Element.prototype.scrollTo ??= () => {};
});
afterEach(() => {
  teardown?.();
  document.getElementById(OVERLAY_HOST_ID)?.remove();
  document.body.innerHTML = '';
  vi.useRealTimers();
});

describe('Watch together', () => {
  it('puts the button next to the like / share buttons on a watch page, and says hello to the host', async () => {
    await start();
    expect(document.getElementById('top-level-buttons-computed')?.contains(document.getElementById(WATCH_BUTTON_ID))).toBe(true);
    expect(buttonRoot().querySelector('button')?.textContent).toBe('Watch together');
    expect(last('vibeparty:hello')).toBeDefined();
  });

  it('is not shown off the watch page', async () => {
    await start({ watch: false });
    expect(document.getElementById(WATCH_BUTTON_ID)).toBeNull();
  });

  it('one click: new room, invite on the clipboard, join — then the video’s position goes into the room and the panel opens', async () => {
    await start();
    click(buttonRoot().querySelector('button'));

    const join = last('vibeparty:join');
    expect(join?.room).toMatch(/^[a-z]+-[a-z]+-[a-z2-9]{8}$/);
    expect(join).toEqual({ type: 'vibeparty:join', room: join?.room }); // who you are is the host's business, never sent from here
    expect(clipboard).toHaveBeenCalledTimes(1);
    expect(clipboard.mock.calls[0]?.[0]).toContain(`room code: ${join?.room}`);
    expect(clipboard.mock.calls[0]?.[0]).toContain(`https://www.youtube.com/watch?v=${VID}#pact=${join?.room}`);

    sent.length = 0;
    fromHost({ type: 'vibeparty:joined', selfId: 'me', mode: 'connecting', state: state({ room: join?.room ?? ROOM }) });
    expect(last('vibeparty:media')).toEqual({ type: 'vibeparty:media', ev: 'seek', mediaTime: 83.5, playing: false, videoId: VID });
    expect(overlayRoot().querySelector('.vp')?.getAttribute('data-view')).toBe('party');
    expect(buttonRoot().querySelector('button')?.textContent).toBe('In party');
    expect(document.getElementById(OVERLAY_HOST_ID)?.style.display).toBe('block');
  });

  it('a double click starts one party, not two', async () => {
    await start();
    click(buttonRoot().querySelector('button'));
    click(buttonRoot().querySelector('button'));
    expect(sent.filter((m) => m.type === 'vibeparty:join')).toHaveLength(1);
    expect(clipboard).toHaveBeenCalledTimes(1);
  });

  it('clicking again while in the party just shows the panel instead of starting another', async () => {
    await start();
    click(buttonRoot().querySelector('button'));
    const join = last('vibeparty:join');

    fromHost({ type: 'vibeparty:joined', selfId: 'me', mode: 'live', state: state({ room: join?.room ?? ROOM }) });
    sent.length = 0;
    click(buttonRoot().querySelector('button'));
    expect(sent.filter((m) => m.type === 'vibeparty:join')).toHaveLength(0);
    expect(clipboard).toHaveBeenCalledTimes(1);
  });

  it('shows the room and the people from the host, and goes back to "Watch together" when the party ends', async () => {
    await start();
    fromHost({
      type: 'vibeparty:joined',
      selfId: 'me',
      mode: 'live',
      state: state({
        peers: [
          { id: 'me', name: 'Alex' },
          { id: 'p2', name: 'Sam' },
        ],
      }),
    });
    expect(buttonRoot().querySelector('button')?.textContent).toBe('In party · 2');
    expect(overlayRoot().querySelector('.vp-room')?.textContent).toBe(ROOM);
    fromHost({ type: 'vibeparty:presence', peers: [{ id: 'me', name: 'Alex' }] });
    expect(buttonRoot().querySelector('button')?.textContent).toBe('In party');
    fromHost({ type: 'vibeparty:left' });
    expect(buttonRoot().querySelector('button')?.textContent).toBe('Watch together');
    expect(document.getElementById(OVERLAY_HOST_ID)?.style.display).toBe('none');
  });
});

describe('who you are: the signed-in account', () => {
  it('the start / join panel says who you will appear as, and has no name field to fill in', async () => {
    await start();
    fromHost({ type: 'vibeparty:reveal' }); // no party: this opens the start / join panel
    const root = overlayRoot();
    expect(root.querySelector('#vp-name')).toBeNull();
    expect(root.textContent).not.toMatch(/How should friends see you|Your name/);
    const who = root.querySelector('.vp-who') as HTMLElement;
    expect(who.hidden).toBe(false);
    expect(who.textContent).toContain('You’ll appear as');
    expect(who.textContent).toContain('Alex Rivera');
    expect(who.textContent).toContain('@alex');
    expect((root.querySelector('.vp-signin') as HTMLElement).hidden).toBe(true);
  });

  it('signed out: the button opens the panel with the way to sign in — it starts nothing, copies nothing', async () => {
    await start({ signedIn: false });
    click(buttonRoot().querySelector('button'));
    expect(sent.filter((m) => m.type === 'vibeparty:join')).toHaveLength(0);
    expect(clipboard).not.toHaveBeenCalled();
    const root = overlayRoot();
    expect(document.getElementById(OVERLAY_HOST_ID)?.style.display).toBe('block');
    expect((root.querySelector('.vp-signin') as HTMLElement).hidden).toBe(false);
    expect((root.querySelector('.vp-join-form') as HTMLElement).hidden).toBe(true);
    expect(root.querySelector('.vp-signin')?.textContent).toMatch(/sign in to use vibeparty/i);

    click(root.querySelector('.vp-signin button'));
    expect(last('vibeparty:open-pact')).toEqual({ type: 'vibeparty:open-pact' });
  });

  it('signing in somewhere else unlocks the panel at once (and signing out locks it again)', async () => {
    await start({ signedIn: false });
    click(buttonRoot().querySelector('button'));
    const root = overlayRoot();
    expect((root.querySelector('.vp-join-form') as HTMLElement).hidden).toBe(true);

    await browser.storage.local.set({ [VIBEPARTY_IDENTITY_KEY]: ACCOUNT });
    await vi.advanceTimersByTimeAsync(10);
    expect((root.querySelector('.vp-join-form') as HTMLElement).hidden).toBe(false);
    expect((root.querySelector('.vp-signin') as HTMLElement).hidden).toBe(true);
    const who = root.querySelector('.vp-who') as HTMLElement;
    expect(who.hidden).toBe(false);
    expect(who.textContent).toContain('Alex Rivera');
    expect(who.textContent).toContain('@alex');

    await browser.storage.local.remove(VIBEPARTY_IDENTITY_KEY);
    await vi.advanceTimersByTimeAsync(10);
    expect((root.querySelector('.vp-signin') as HTMLElement).hidden).toBe(false);
  });

  it('ignores a published identity that isn’t valid (hand-edited storage) — it is the same as being signed out', async () => {
    await browser.storage.local.set({
      [VIBEPARTY_IDENTITY_KEY]: { v: 1, userId: 'x', name: '<img src=x onerror=alert(1)>', avatar: 'https://evil.example/a.png' },
    });
    await start({ signedIn: false });
    click(buttonRoot().querySelector('button'));
    expect((overlayRoot().querySelector('.vp-signin') as HTMLElement).hidden).toBe(false);
  });

  it('when the host says nobody is signed in (what was published is stale), the panel offers sign-in and a party we thought we were in ends', async () => {
    await start();
    fromHost({ type: 'vibeparty:joined', selfId: 'me', mode: 'live', state: state() });
    expect(buttonRoot().querySelector('button')?.textContent).toBe('In party');

    fromHost({ type: 'vibeparty:left' });
    fromHost({ type: 'vibeparty:error', code: 'signed-out', message: 'You signed out of pact, so the party ended.' });
    const root = overlayRoot();
    expect(buttonRoot().querySelector('button')?.textContent).toBe('Watch together');
    expect(root.querySelector('.vp')?.getAttribute('data-view')).toBe('join');
    expect((root.querySelector('.vp-signin') as HTMLElement).hidden).toBe(false);
    expect(root.querySelector('.vp-signin-why')?.textContent).toMatch(/signed out/i); // the reason is in the card — not a toast that would cover its button
    expect((root.querySelector('.vp-signin-why') as HTMLElement).hidden).toBe(false);
    expect((root.querySelector('.vp-toast') as HTMLElement).hidden).toBe(true);

    // a heal-ping that was refused while we still believed we were in a party
    fromHost({ type: 'vibeparty:joined', selfId: 'me', mode: 'live', state: state() });
    fromHost({ type: 'vibeparty:error', code: 'signed-out', message: 'Sign in to pact to start or join a party.' });
    expect(buttonRoot().querySelector('button')?.textContent).toBe('Watch together');
    expect(last('vibeparty:ping')).toBeUndefined();
  });

  it('keeps pinging with just the room — never a name', async () => {
    await start();
    fromHost({ type: 'vibeparty:joined', selfId: 'me', mode: 'live', state: state() });
    sent.length = 0;
    await vi.advanceTimersByTimeAsync(20_100);
    expect(last('vibeparty:ping')).toEqual({ type: 'vibeparty:ping', room: ROOM });
  });
});

describe('started from the toolbar popup or from pact’s page (the host says why a tab joined)', () => {
  it('intent "start": the video’s position goes into the room and the panel opens — even if it was minimised', async () => {
    await browser.storage.local.set({ 'vibeparty:prefs': { collapsed: true, autoFollow: false } });
    await start();
    sent.length = 0;
    fromHost({ type: 'vibeparty:joined', selfId: 'me', mode: 'connecting', intent: 'start', state: state() });
    expect(last('vibeparty:media')).toEqual({ type: 'vibeparty:media', ev: 'seek', mediaTime: 83.5, playing: false, videoId: VID });
    expect(overlayRoot().querySelector('.vp')?.getAttribute('data-collapsed')).toBe('false');
    expect(document.getElementById(OVERLAY_HOST_ID)?.style.display).toBe('block');
  });

  it('intent "join": the panel opens and the room’s position is followed — ours isn’t pushed into it', async () => {
    await browser.storage.local.set({ 'vibeparty:prefs': { collapsed: true, autoFollow: false } });
    await start();
    sent.length = 0;
    fromHost({
      type: 'vibeparty:joined',
      selfId: 'me',
      mode: 'live',
      intent: 'join',
      state: state({ media: { playing: false, mediaTime: 12, videoId: VID, controllerPeerId: 'p2' } }),
    });
    expect(sent.filter((m) => m.type === 'vibeparty:media')).toHaveLength(0);
    expect(overlayRoot().querySelector('.vp')?.getAttribute('data-collapsed')).toBe('false');
  });

  it('a `joined` without an intent (a page reload, a hub state) does not pop a minimised panel open', async () => {
    await browser.storage.local.set({ 'vibeparty:prefs': { collapsed: true, autoFollow: false } });
    await start();
    fromHost({ type: 'vibeparty:joined', selfId: 'me', mode: 'live', state: state() });
    expect(overlayRoot().querySelector('.vp')?.getAttribute('data-collapsed')).toBe('true');
  });

  it('"Open panel" (reveal): un-minimises a party, or opens the start / join panel when there is none', async () => {
    await browser.storage.local.set({ 'vibeparty:prefs': { collapsed: true, autoFollow: false } });
    await start();
    fromHost({ type: 'vibeparty:reveal' });
    expect(overlayRoot().querySelector('.vp')?.getAttribute('data-view')).toBe('join'); // no party: the way to start one
    fromHost({ type: 'vibeparty:joined', selfId: 'me', mode: 'live', state: state() });
    fromHost({ type: 'vibeparty:reveal' });
    expect(overlayRoot().querySelector('.vp')?.getAttribute('data-collapsed')).toBe('false');
  });
});

describe('people, with their pictures', () => {
  afterEach(() => vi.unstubAllEnvs());

  const people = [
    { id: 'me', name: 'Alex Rivera', username: 'alex', avatar: AVATAR },
    { id: 'p2', name: 'Sam Okafor', username: 'sam' },
    { id: 'p3', name: 'Evil', username: 'evil', avatar: 'https://evil.example/track.gif' as never },
  ];

  it('shows each member’s picture over their initial — from OUR project’s avatars bucket, nowhere else', async () => {
    vi.stubEnv('WXT_SUPABASE_URL', 'https://abc.supabase.co');
    await start();
    fromHost({ type: 'vibeparty:joined', selfId: 'me', mode: 'live', state: state({ peers: people }) });
    const imgs = [...overlayRoot().querySelectorAll<HTMLImageElement>('.vp-people .vp-avatar img')];
    expect(imgs.map((i) => i.getAttribute('src'))).toEqual([`https://abc.supabase.co/storage/v1/object/public/avatars/${AVATAR}`]);
    expect(imgs[0]?.getAttribute('referrerpolicy')).toBe('no-referrer');
    expect(overlayRoot().innerHTML).not.toContain('evil.example'); // an address in the avatar field never became an <img>
    // everyone still has an initial underneath (and the one without a picture has nothing else)
    expect([...overlayRoot().querySelectorAll('.vp-people .vp-avatar')].map((a) => a.textContent)).toEqual(['A', 'S', 'E']);
  });

  it('a picture that fails to load removes itself, leaving the initial', async () => {
    vi.stubEnv('WXT_SUPABASE_URL', 'https://abc.supabase.co');
    await start();
    fromHost({ type: 'vibeparty:joined', selfId: 'me', mode: 'live', state: state({ peers: people.slice(0, 1) }) });
    const img = overlayRoot().querySelector<HTMLImageElement>('.vp-people .vp-avatar img');
    img?.dispatchEvent(new Event('error'));
    expect(overlayRoot().querySelector('.vp-people .vp-avatar img')).toBeNull();
    expect(overlayRoot().querySelector('.vp-people .vp-avatar')?.textContent).toBe('A');
  });

  it('chat shows the sender’s picture and @username; the member list shows name and @username', async () => {
    vi.stubEnv('WXT_SUPABASE_URL', 'https://abc.supabase.co');
    await start();
    fromHost({ type: 'vibeparty:joined', selfId: 'me', mode: 'live', state: state({ peers: people.slice(0, 2) }) });
    fromHost({ type: 'vibeparty:chat', message: { id: 'c1', peerId: 'p2', name: 'Sam Okafor', username: 'sam', avatar: AVATAR, text: 'hey', at: Date.now() } });
    const msg = overlayRoot().querySelector('.vp-msg') as HTMLElement;
    expect(msg.querySelector('.vp-msg-name')?.textContent).toBe('Sam Okafor');
    expect(msg.querySelector('.vp-msg-handle')?.textContent).toBe('@sam');
    expect(msg.querySelector('.vp-msg-pic img')?.getAttribute('src')).toContain(AVATAR);

    click(overlayRoot().querySelector('.vp-people'));
    const rows = [...overlayRoot().querySelectorAll('.vp-member-text')].map((r) => r.textContent);
    expect(rows).toEqual(['Alex Riverayou@alex', 'Sam Okafor@sam']);
  });
});

describe('connection state', () => {
  it('shows what the host says: live, reconnecting, and why a party is only local', async () => {
    await start();
    fromHost({ type: 'vibeparty:joined', selfId: 'me', mode: 'local', reason: 'signed-out', state: state() });
    expect(overlayRoot().querySelector('.vp-mode')?.textContent).toBe('This browser');
    expect(overlayRoot().querySelector('.vp-link-notice')?.textContent).toMatch(/sign in to pact/i);

    fromHost({ type: 'vibeparty:status', room: ROOM, mode: 'live' });
    expect(overlayRoot().querySelector('.vp-mode')?.textContent).toBe('Live');
    expect((overlayRoot().querySelector('.vp-link-notice') as HTMLElement).hidden).toBe(true);
    fromHost({ type: 'vibeparty:status', room: ROOM, mode: 'reconnecting' });
    expect(overlayRoot().querySelector('.vp-mode')?.textContent).toBe('Reconnecting…');
  });

  it('Retry and "Sign in to pact" are passed on to the host', async () => {
    await start();
    fromHost({ type: 'vibeparty:joined', selfId: 'me', mode: 'error', reason: 'failed', message: 'Can’t reach the party server.', state: state() });
    click([...overlayRoot().querySelectorAll('.vp-link-notice button')].find((b) => b.textContent?.includes('Try again')));
    expect(last('vibeparty:retry')).toBeDefined();
    fromHost({ type: 'vibeparty:status', room: ROOM, mode: 'local', reason: 'signed-out' });
    click([...overlayRoot().querySelectorAll('.vp-link-notice button')].find((b) => b.textContent?.includes('Sign in')));
    expect(last('vibeparty:open-pact')).toBeDefined();
  });
});

describe('inviting a friend', () => {
  it('while you are alone in the party the panel offers the code, "Copy invite" and "Send in pact"; a friend arriving hides it', async () => {
    await start();
    fromHost({ type: 'vibeparty:joined', selfId: 'me', mode: 'live', intent: 'start', state: state() });
    const share = overlayRoot().querySelector('.vp-share') as HTMLElement;
    expect(share.hidden).toBe(false);
    expect(share.querySelector('.vp-share-code')?.textContent).toBe(ROOM);

    clipboard.mockClear();
    click([...share.querySelectorAll('button')].find((b) => b.textContent?.includes('Copy invite')));
    expect(clipboard).toHaveBeenCalledTimes(1);
    expect(clipboard.mock.calls[0]?.[0]).toContain(`pact=${ROOM}`);

    click([...share.querySelectorAll('button')].find((b) => b.textContent?.includes('Send in pact')));
    expect(last('vibeparty:open-pact')).toEqual({ type: 'vibeparty:open-pact', room: ROOM });

    fromHost({
      type: 'vibeparty:presence',
      peers: [
        { id: 'me', name: 'Alex Rivera' },
        { id: 'p2', name: 'Sam' },
      ],
    });
    expect(share.hidden).toBe(true);
  });

  it('can be dismissed, and stays dismissed for that party', async () => {
    await start();
    fromHost({ type: 'vibeparty:joined', selfId: 'me', mode: 'live', state: state() });
    const share = overlayRoot().querySelector('.vp-share') as HTMLElement;
    click(share.querySelector('.vp-share-x'));
    expect(share.hidden).toBe(true);
    fromHost({ type: 'vibeparty:presence', peers: [{ id: 'me', name: 'Alex Rivera' }] });
    expect(share.hidden).toBe(true);
  });

  it('is not shown when you join a room that already has people in it', async () => {
    await start();
    fromHost({
      type: 'vibeparty:joined',
      selfId: 'me',
      mode: 'live',
      state: state({
        peers: [
          { id: 'me', name: 'Alex Rivera' },
          { id: 'p2', name: 'Sam' },
        ],
      }),
    });
    expect((overlayRoot().querySelector('.vp-share') as HTMLElement).hidden).toBe(true);
  });
});

describe('invite links', () => {
  it('offers the party from `&pact=<code>` without joining, and takes the code out of the address bar', async () => {
    await start({ href: `https://www.youtube.com/watch?v=${VID}&pact=${ROOM}&t=30s` });
    expect(href).toBe(`https://www.youtube.com/watch?v=${VID}&t=30s`); // a room code is a password: not left in history
    expect(sent.filter((m) => m.type === 'vibeparty:join')).toHaveLength(0);
    const banner = overlayRoot().querySelector('.vp-invite') as HTMLElement;
    expect(banner.hidden).toBe(false);
    expect(banner.textContent).toContain(ROOM);
    expect(document.getElementById(OVERLAY_HOST_ID)?.style.display).toBe('block');

    click(banner.querySelector('.vp-btn--primary'));
    expect(last('vibeparty:join')).toEqual({ type: 'vibeparty:join', room: ROOM });
  });

  it('signed out: the invite says to sign in first — the card below it is the one place to do that — and the code waits in the panel', async () => {
    await start({ href: `https://www.youtube.com/watch?v=${VID}&pact=${ROOM}`, signedIn: false });
    const banner = overlayRoot().querySelector('.vp-invite') as HTMLElement;
    expect(banner.hidden).toBe(false);
    expect(banner.textContent).toMatch(/sign in to join/i);
    expect(banner.querySelector('button')).toBeNull(); // no second, duplicate sign-in button
    click(overlayRoot().querySelector('.vp-signin button'));
    expect(sent.filter((m) => m.type === 'vibeparty:join')).toHaveLength(0);
    expect(last('vibeparty:open-pact')).toEqual({ type: 'vibeparty:open-pact' });

    await browser.storage.local.set({ [VIBEPARTY_IDENTITY_KEY]: ACCOUNT }); // …and once they have signed in, the same invite is one click away
    await vi.advanceTimersByTimeAsync(10);
    const again = overlayRoot().querySelector('.vp-invite') as HTMLElement;
    expect(again.textContent).toContain(ROOM);
    click(again.querySelector('.vp-btn--primary'));
    expect(last('vibeparty:join')).toEqual({ type: 'vibeparty:join', room: ROOM });
  });

  it('ignores a malformed code', async () => {
    await start({ href: `https://www.youtube.com/watch?v=${VID}&pact=!!` });
    expect((overlayRoot().querySelector('.vp-invite') as HTMLElement).hidden).toBe(true);
    expect(document.getElementById(OVERLAY_HOST_ID)?.style.display).toBe('none');
  });

  it('notices an invite that arrives while we are already watching (YouTube navigates without reloading)', async () => {
    await start();
    href = `https://www.youtube.com/watch?v=${VID}&pact=${ROOM}`;
    document.dispatchEvent(new Event('yt-navigate-finish'));
    expect((overlayRoot().querySelector('.vp-invite') as HTMLElement).hidden).toBe(false);
    expect(href).toBe(`https://www.youtube.com/watch?v=${VID}`);
  });
});

describe('regressions', () => {
  it('an invite opened in a tab that turns out to be in another party is still offered', async () => {
    await start({ href: `https://www.youtube.com/watch?v=${VID}#pact=other-room` });
    fromHost({ type: 'vibeparty:joined', selfId: 'me', mode: 'live', state: state() }); // the host hands the old party back
    const notice = overlayRoot().querySelector<HTMLElement>('.vp-notice[data-kind="invite"]');
    expect(notice?.hidden).toBe(false);
    click([...(notice?.querySelectorAll('button') ?? [])].find((b) => b.textContent === 'Switch party'));
    expect(last('vibeparty:join')?.room).toBe('other-room');
  });

  it('an invite for the video that is already open only changes the fragment: it is offered too', async () => {
    await start();
    href = `https://www.youtube.com/watch?v=${VID}#pact=${ROOM}`;
    window.dispatchEvent(new Event('hashchange'));
    expect(overlayRoot().querySelector('.vp-invite')?.textContent).toContain(ROOM);
    expect(href).not.toContain(ROOM);
  });

  it('a refused start is visible, although no panel was open', async () => {
    await start();
    click(buttonRoot().querySelector('button'));
    fromHost({ type: 'vibeparty:error', message: 'Not allowed.' });
    expect(document.getElementById(OVERLAY_HOST_ID)?.style.display).toBe('block');
    expect(overlayRoot().querySelector('.vp-toast')?.textContent).toBe('Not allowed.');
  });

  it('a hostile timestamp in the chat history cannot break the panel', async () => {
    await start();
    const parsed = parseServerMessage({
      t: 'state',
      room: ROOM,
      peers: [],
      queue: [],
      media: null,
      chat: [{ id: 'm1', peerId: 'x', name: 'X', text: 'boo', at: 1e300 }],
    });
    const chat = parsed?.t === 'state' ? parsed.chat : [];
    expect(() => fromHost({ type: 'vibeparty:joined', selfId: 'me', mode: 'live', state: state({ chat }) })).not.toThrow();
  });
});
