import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { browser } from 'wxt/browser';
import { type CardProps, loadPopupInit, PartyPopupCard, PartyPopupCardView, type PopupInit, type VideoInfo } from './PopupCard';
import type { StoredIdentity } from './vibeparty/identity';
import { type TabParty, VIBEPARTY_IDENTITY_MIRROR_KEY } from './vibeparty/protocol';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const UID = '8c2f7b8e-1d2a-4c3b-9a41-5d6e7f8091a2';
const video: VideoInfo = { tabId: 7, videoId: 'dQw4w9WgXcQ', title: 'Big Buck Bunny' };
const alex: StoredIdentity = { v: 1, userId: UID, name: 'Alex Rivera', username: 'alex' };
const ready: Extract<PopupInit, { kind: 'video' }> = { kind: 'video', video, identity: alex, party: null, scripted: true };
const party: TabParty = {
  room: 'amber-lofi-k7q2x9dm',
  mode: 'live',
  peers: [
    { id: 'a', name: 'Alex Rivera', username: 'alex' },
    { id: 'b', name: 'Sam Okafor' },
    { id: 'c', name: 'Riley Chen' },
  ],
};

let host: HTMLDivElement;
let root: Root;
const handlers = () => ({ onStart: vi.fn(), onJoin: vi.fn(), onOpenPanel: vi.fn(), onLeave: vi.fn(), onCopyInvite: vi.fn(), onSignIn: vi.fn() });
const props = (over: Partial<CardProps> = {}): CardProps => ({ init: ready, party: null, busy: null, problem: null, copied: false, ...handlers(), ...over });
const mount = (p: CardProps) => act(async () => root.render(createElement(PartyPopupCardView, p)));
const button = (text: string) => [...host.querySelectorAll('button')].find((b) => b.textContent?.trim().includes(text)) as HTMLButtonElement | undefined;
const click = (el: Element | null | undefined) => act(async () => el?.dispatchEvent(new MouseEvent('click', { bubbles: true })));
const typeInto = (el: HTMLInputElement, value: string) =>
  act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(el, value);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
const submit = () => act(async () => host.querySelector('form')?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })));

beforeEach(() => {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.restoreAllMocks();
});

describe('over a YouTube video, signed in', () => {
  it('leads with the video (title, thumbnail), a primary "Watch together", a place for a friend’s code, and who you will appear as', async () => {
    await mount(props());
    const section = host.querySelector('section[aria-label="VibeParty"]') as HTMLElement;
    expect(section).not.toBeNull();
    expect(section.querySelector('h2')?.textContent).toContain('VibeParty');
    expect(section.textContent).toContain('Big Buck Bunny');
    expect(section.querySelector('img')?.getAttribute('src')).toBe('https://i.ytimg.com/vi/dQw4w9WgXcQ/mqdefault.jpg');
    expect(section.querySelector('img')?.getAttribute('referrerpolicy')).toBe('no-referrer');
    expect(button('Watch together')).toBeDefined();
    expect(section.querySelector('input')?.getAttribute('aria-label')).toBe('A friend’s room code or invite link');
    expect(section.textContent).toContain('Alex Rivera');
    expect(host.textContent).not.toMatch(/In party/);
  });

  it('falls back to a generic title when the tab has none yet', async () => {
    await mount(props({ init: { ...ready, video: { ...video, title: '' } } }));
    expect(host.textContent).toContain('This YouTube video');
  });

  it('"Watch together" starts a party', async () => {
    const p = props();
    await mount(p);
    await click(button('Watch together'));
    expect(p.onStart).toHaveBeenCalledTimes(1);
  });

  it('"Join" takes a code — or a whole invite — and passes the code on; junk gets a message instead', async () => {
    const p = props();
    await mount(p);
    const input = host.querySelector('input') as HTMLInputElement;
    expect((button('Join') as HTMLButtonElement).disabled).toBe(true); // nothing typed yet

    await typeInto(input, '!!');
    await submit();
    expect(p.onJoin).not.toHaveBeenCalled();
    expect(host.querySelector('[role=alert]')?.textContent).toMatch(/4–32 letters/);
    expect(input.getAttribute('aria-invalid')).toBe('true');

    await typeInto(input, '🍿 Join my VibeParty — room code: friday-vibes-q7w8e9r2\nhttps://www.youtube.com/watch?v=dQw4w9WgXcQ&pact=friday-vibes-q7w8e9r2');
    expect(host.querySelector('[role=alert]')).toBeNull(); // typing clears the message
    await submit();
    expect(p.onJoin).toHaveBeenCalledWith('friday-vibes-q7w8e9r2');

    await typeInto(input, 'Friday Vibes');
    await submit();
    expect(p.onJoin).toHaveBeenLastCalledWith('friday-vibes');
  });

  it('while one thing is in flight the other can’t be started, and the busy one shows it (and swallows clicks)', async () => {
    const p = props({ busy: 'start' });
    await mount(p);
    const start = button('Watch together') as HTMLButtonElement;
    expect(start.getAttribute('aria-busy')).toBe('true');
    await click(start);
    expect(p.onStart).not.toHaveBeenCalled();
    expect((button('Join') as HTMLButtonElement).disabled).toBe(true);
    await typeInto(host.querySelector('input') as HTMLInputElement, 'friday-vibes');
    await submit();
    expect(p.onJoin).not.toHaveBeenCalled();

    const q = props({ busy: 'join' });
    await mount(q);
    expect((button('Watch together') as HTMLButtonElement).disabled).toBe(true);
    expect((button('Join') as HTMLButtonElement).getAttribute('aria-busy')).toBe('true');
  });

  it('says a tab opened before pact was added will reload once (only then)', async () => {
    await mount(props({ init: { ...ready, scripted: false } }));
    expect(host.textContent).toMatch(/open before pact was added, so it reloads once/);
    await mount(props());
    expect(host.textContent).not.toMatch(/reloads once/);
  });

  it('shows why a start failed — with a Sign in button when the reason is the account', async () => {
    const p = props({ problem: { text: 'This room is full.', signIn: false } });
    await mount(p);
    expect(host.querySelector('[role=alert]')?.textContent).toContain('This room is full.');
    expect(host.querySelector('[role=alert] button')).toBeNull();

    const q = props({ problem: { text: 'Sign in to pact to start or join a party.', signIn: true } });
    await mount(q);
    await click(host.querySelector('[role=alert] button'));
    expect(q.onSignIn).toHaveBeenCalledTimes(1);
  });
});

describe('already in a party on this tab', () => {
  it('says "In party · <code> · N watching", names who is there, and offers Open panel / Leave / Copy', async () => {
    const p = props({ party });
    await mount(p);
    const text = host.textContent ?? '';
    expect(text).toMatch(/In party\s*·\s*amber-lofi-k7q2x9dm\s*·\s*3 watching/);
    expect(text).toContain('Alex Rivera, Sam Okafor and Riley Chen');
    expect(host.textContent).toContain('Live');
    expect(button('Watch together')).toBeUndefined(); // not a second party
    await click(button('Open panel'));
    await click(button('Leave'));
    await click(host.querySelector('button[aria-label="Copy invite"]'));
    expect(p.onOpenPanel).toHaveBeenCalledTimes(1);
    expect(p.onLeave).toHaveBeenCalledTimes(1);
    expect(p.onCopyInvite).toHaveBeenCalledTimes(1);
  });

  it('says so honestly when the connection isn’t up, and confirms a copy', async () => {
    await mount(props({ party: { ...party, mode: 'reconnecting' }, copied: true }));
    expect(host.textContent).toContain('Reconnecting…');
    expect(host.querySelector('button[aria-label="Invite copied"]')).not.toBeNull();
    await mount(props({ party: { ...party, mode: 'error', message: 'Can’t reach the party' } }));
    expect(host.textContent).toContain('Offline');
  });

  it('one watcher reads "1 watching"', async () => {
    await mount(props({ party: { ...party, peers: party.peers.slice(0, 1) } }));
    expect(host.textContent).toContain('1 watching');
  });
});

describe('signed out', () => {
  it('says "Sign in to use VibeParty" with one button — no Watch together, no code field', async () => {
    const p = props({ init: { ...ready, identity: null } });
    await mount(p);
    expect(host.textContent).toContain('Sign in to use VibeParty');
    expect(button('Watch together')).toBeUndefined();
    expect(host.querySelector('input')).toBeNull();
    await click(button('Sign in'));
    expect(p.onSignIn).toHaveBeenCalledTimes(1);
  });
});

describe('not on a video', () => {
  it('is a single quiet line', async () => {
    await mount(props({ init: { kind: 'hint' } }));
    expect(host.textContent).toBe('Open a YouTube video to watch it together with friends.');
    expect(host.querySelector('button')).toBeNull();
  });
});

// ── gathering what the card needs, before the popup's first paint ─────────────

describe('what the popup learns before it opens', () => {
  const signIn = (id = UID) => localStorage.setItem('pact-auth', JSON.stringify({ user: { id } }));
  const publish = () => localStorage.setItem(VIBEPARTY_IDENTITY_MIRROR_KEY, JSON.stringify(alex));
  const tab = (over: object) =>
    vi
      .spyOn(browser.tabs, 'query')
      .mockResolvedValue([{ id: 7, index: 0, pinned: false, highlighted: true, windowId: 1, active: true, incognito: false, ...over }] as never);
  const background = (impl: (m: { type: string }) => unknown) =>
    vi.spyOn(browser.runtime, 'sendMessage').mockImplementation((async (m: { type: string }) => impl(m)) as never);

  beforeEach(() => {
    localStorage.clear();
    vi.spyOn(browser.tabs, 'sendMessage').mockResolvedValue({ ok: true } as never);
  });

  it('a YouTube video, signed in: the video, who you are, and the party that tab is in', async () => {
    signIn();
    publish();
    tab({ url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=5', title: '(2) Big Buck Bunny - YouTube' });
    const ask = background((m) => (m.type === 'vibeparty:tab-status' ? { party } : undefined));
    const init = await loadPopupInit();
    expect(init).toMatchObject({ kind: 'video', video: { tabId: 7, videoId: 'dQw4w9WgXcQ', title: 'Big Buck Bunny' }, identity: alex, party, scripted: true });
    expect(ask).toHaveBeenCalledWith({ type: 'vibeparty:tab-status', tabId: 7 });
  });

  it('signed out: no question is asked of the background at all', async () => {
    tab({ url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', title: 'X - YouTube' });
    const ask = background(() => ({ party }));
    expect(await loadPopupInit()).toMatchObject({ kind: 'video', identity: null, party: null });
    expect(ask).not.toHaveBeenCalled();
  });

  it('a tab with no content script (open before pact was added) is noticed; a silent background means "no party", not a hang', async () => {
    signIn();
    publish();
    tab({ url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', title: 'X - YouTube' });
    vi.spyOn(browser.tabs, 'sendMessage').mockRejectedValue(new Error('Could not establish connection. Receiving end does not exist.'));
    background(() => undefined);
    expect(await loadPopupInit()).toMatchObject({ kind: 'video', identity: alex, party: null, scripted: false });
  });

  it.each([
    ['another site', { url: 'https://example.com/', title: 'Example' }],
    ['a page whose address can’t be read (any non-YouTube tab)', { url: undefined, title: undefined }],
    ['YouTube’s home page', { url: 'https://www.youtube.com/', title: 'YouTube' }],
    ['a Short', { url: 'https://www.youtube.com/shorts/dQw4w9WgXcQ', title: 'X - YouTube' }],
  ])('%s: just the hint, and nothing asked', async (_what, over) => {
    signIn();
    publish();
    tab(over);
    const ask = background(() => ({ party }));
    expect(await loadPopupInit()).toEqual({ kind: 'hint' });
    expect(ask).not.toHaveBeenCalled();
  });

  it('is "none" when the tabs can’t be read at all', async () => {
    vi.spyOn(browser.tabs, 'query').mockRejectedValue(new Error('no'));
    expect(await loadPopupInit()).toEqual({ kind: 'none' });
    vi.spyOn(browser.tabs, 'query').mockResolvedValue([] as never);
    expect(await loadPopupInit()).toEqual({ kind: 'hint' });
  });
});

// ── the live card: what the buttons actually do ──────────────────────────────

describe('the live card (what the popup runs)', () => {
  const sent: Array<{ type: string; [k: string]: unknown }> = [];
  let reply: (m: { type: string }) => unknown;
  let closed = 0;
  let copied: string[] = [];
  const mountLive = async (init: PopupInit) => {
    await act(async () => root.render(createElement(PartyPopupCard, { init })));
  };
  const flush = () => act(async () => void (await Promise.resolve()));

  beforeEach(() => {
    sent.length = 0;
    closed = 0;
    copied = [];
    reply = () => ({ ok: true, reusedTab: true });
    vi.spyOn(browser.runtime, 'sendMessage').mockImplementation((async (m: { type: string }) => {
      sent.push(m);
      return reply(m);
    }) as never);
    vi.spyOn(window, 'close').mockImplementation(() => {
      closed++;
    });
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: async (t: string) => void copied.push(t) }, configurable: true });
  });

  it('renders nothing at all when there is no extension to ask (a plain web page in development)', async () => {
    await mountLive({ kind: 'none' });
    expect(host.innerHTML).toBe('');
  });

  it('"Watch together": a new room, the invite copied on the press, handed to the background with THIS tab — then the popup closes', async () => {
    await mountLive(ready);
    await click(button('Watch together'));
    await flush();
    const open = sent.find((m) => m.type === 'vibeparty:open');
    expect(open).toMatchObject({ type: 'vibeparty:open', tabId: 7, intent: 'start' });
    expect(String(open?.room)).toMatch(/^[a-z]+-[a-z]+-[a-z2-9]{8}$/);
    expect(copied).toHaveLength(1);
    expect(copied[0]).toContain(`room code: ${open?.room}`);
    expect(copied[0]).toContain(`https://www.youtube.com/watch?v=dQw4w9WgXcQ&pact=${open?.room}`);
    expect(closed).toBe(1);
  });

  it('a refusal keeps the popup open and says why; "Sign in" then opens pact’s page', async () => {
    reply = () => ({ ok: false, reason: 'signed-out', error: 'Sign in to pact to start or join a party.' });
    const create = vi.spyOn(browser.tabs, 'create').mockResolvedValue({} as never);
    await mountLive(ready);
    await click(button('Watch together'));
    await flush();
    expect(closed).toBe(0);
    expect(host.querySelector('[role=alert]')?.textContent).toContain('Sign in to pact to start or join a party.');
    expect(button('Watch together')?.getAttribute('aria-busy')).toBeNull(); // ready to try again

    await click(host.querySelector('[role=alert] button'));
    expect(create).toHaveBeenCalledWith({ url: expect.stringMatching(/newtab\.html#\/party$/) });
    expect(closed).toBe(1);
  });

  it('a background that doesn’t answer is explained, not silent', async () => {
    reply = () => undefined;
    await mountLive(ready);
    await click(button('Watch together'));
    await flush();
    expect(host.querySelector('[role=alert]')?.textContent).toMatch(/Couldn’t reach pact’s background/);
    expect(closed).toBe(0);
  });

  it('"Join": the code goes to the background as a join on this tab', async () => {
    await mountLive(ready);
    await typeInto(host.querySelector('input') as HTMLInputElement, 'https://www.youtube.com/watch?v=dQw4w9WgXcQ&pact=friday-vibes-q7w8e9r2');
    await submit();
    await flush();
    expect(sent.find((m) => m.type === 'vibeparty:open')).toEqual({ type: 'vibeparty:open', room: 'friday-vibes-q7w8e9r2', tabId: 7, intent: 'join' });
    expect(copied).toEqual([]); // joining someone else's room copies nothing
    expect(closed).toBe(1);
  });

  it('in a party: "Open panel" shows it and closes the popup; "Leave" leaves and the card goes back to starting one', async () => {
    await mountLive({ ...ready, party });
    await click(button('Open panel'));
    await flush();
    expect(sent.find((m) => m.type === 'vibeparty:tab-reveal')).toEqual({ type: 'vibeparty:tab-reveal', tabId: 7 });
    expect(closed).toBe(1);

    await click(button('Leave'));
    await flush();
    expect(sent.find((m) => m.type === 'vibeparty:tab-leave')).toEqual({ type: 'vibeparty:tab-leave', tabId: 7 });
    expect(button('Watch together')).toBeDefined();
    expect(host.textContent).not.toMatch(/In party/);
    expect(closed).toBe(1); // Leave doesn't close the popup
  });

  it('"Copy invite" copies the code and a link to this video, and confirms', async () => {
    await mountLive({ ...ready, party });
    await click(host.querySelector('button[aria-label="Copy invite"]'));
    await flush();
    expect(copied).toEqual([`🍿 Join my VibeParty — room code: ${party.room}\nhttps://www.youtube.com/watch?v=dQw4w9WgXcQ&pact=${party.room}`]);
    expect(host.querySelector('button[aria-label="Invite copied"]')).not.toBeNull();
  });

  it('keeps "N watching" true while the popup is open', async () => {
    vi.useFakeTimers();
    reply = (m) => (m.type === 'vibeparty:tab-status' ? { party: { ...party, peers: [...party.peers, { id: 'd', name: 'Dana' }] } } : undefined);
    await mountLive({ ...ready, party });
    expect(host.textContent).toContain('3 watching');
    await act(async () => void (await vi.advanceTimersByTimeAsync(3_100)));
    expect(host.textContent).toContain('4 watching');
    vi.useRealTimers();
  });

  it('Esc closes the popup', async () => {
    await mountLive(ready);
    await act(async () => void host.querySelector('section')?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
    expect(closed).toBe(1);
  });

  it('signed out, the sign-in button opens pact’s VibeParty page (where the sign-in gate is)', async () => {
    const create = vi.spyOn(browser.tabs, 'create').mockResolvedValue({} as never);
    await mountLive({ ...ready, identity: null });
    await click(button('Sign in'));
    expect(create).toHaveBeenCalledTimes(1);
    expect(closed).toBe(1);
    expect(sent).toEqual([]); // nothing was sent to the background
  });
});
