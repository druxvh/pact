// The service worker's share of VibeParty: who may ask it for what, and which tab it puts in a party. The host is a plain recorder here
// (host.test.ts / controller.test.ts cover the other half); the `tabs` API is a set of spies.

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { browser } from 'wxt/browser';
import { type AnyHostCommand, type HostBridge, initVibePartyBackground } from './background';
import type { AppStatus, TabParty, TabStatus } from './protocol';
import { VIBEPARTY_HANDOFF_KEY } from './protocol';

type Listener = (message: unknown, sender: unknown, sendResponse: (r?: unknown) => void) => boolean | undefined;

const ROOM = 'friday-vibes-q7w8e9r2';
const WATCH = 'https://www.youtube.com/watch?v=dQw4w9WgXcQ';
const alex = { name: 'Alex Rivera', username: 'alex' };

let listener: Listener;
let hostCalls: Array<{ cmd: AnyHostCommand; create: boolean | undefined }>;
let host: (cmd: AnyHostCommand) => unknown;

const bridge: HostBridge = {
  async send(cmd, options) {
    hostCalls.push({ cmd, create: options?.create });
    return host(cmd) as never;
  },
  async close() {},
};
const cmds = (type: string) => hostCalls.filter((c) => c.cmd.type === type).map((c) => c.cmd);

// (A real browser gives an extension address an origin of its own; the test environment's URL class doesn't, so the extension's pages live on a
// stand-in https origin here — what matters is that the worker compares a sender's address with the extension's.)
const EXT = 'https://pact-extension.test';
const fromApp = { id: undefined as unknown as string, url: `${EXT}/capture.html` };
const fromContentScript = (tabId = 3) => ({ id: browser.runtime.id, tab: { id: tabId }, url: WATCH });

/** Send a message the way the browser would, and wait for the answer. `undefined` = the worker didn't answer (ignored it). */
async function ask(message: unknown, sender: unknown = fromApp): Promise<{ answered: boolean; response?: unknown }> {
  return new Promise((resolve) => {
    const async = listener(message, sender, (response) => resolve({ answered: true, response }));
    if (!async) setTimeout(() => resolve({ answered: false }), 20);
    else setTimeout(() => resolve({ answered: false }), 500);
  });
}

type TabLike = { id?: number; url?: string; windowId?: number };
const spies = {} as Record<string, ReturnType<typeof vi.spyOn>>;

function tabs(opts: { get?: Record<number, TabLike>; query?: TabLike[]; alive?: boolean | Record<number, boolean>; created?: TabLike }) {
  spies.get = vi.spyOn(browser.tabs, 'get').mockImplementation((async (id: number) => {
    const t = opts.get?.[id];
    if (!t) throw new Error('No tab with id');
    return t;
  }) as never);
  spies.query = vi.spyOn(browser.tabs, 'query').mockResolvedValue((opts.query ?? []) as never);
  spies.update = vi.spyOn(browser.tabs, 'update').mockResolvedValue({} as never);
  spies.create = vi.spyOn(browser.tabs, 'create').mockResolvedValue((opts.created ?? { id: 99 }) as never);
  spies.reload = vi.spyOn(browser.tabs, 'reload').mockResolvedValue(undefined as never);
  spies.send = vi.spyOn(browser.tabs, 'sendMessage').mockImplementation((async (id: number) => {
    const alive = typeof opts.alive === 'object' ? opts.alive[id] : (opts.alive ?? true);
    if (!alive) throw new Error('Could not establish connection. Receiving end does not exist.');
    return { ok: true };
  }) as never);
  spies.windowUpdate = vi.spyOn(browser.windows, 'update').mockResolvedValue({} as never);
}
const delivered = (type: string) =>
  (spies.send.mock.calls as unknown as Array<[number, { type: string }]>).filter(([, m]) => m.type === type).map(([id]) => id);

beforeEach(async () => {
  vi.restoreAllMocks();
  await browser.storage.local.clear();
  hostCalls = [];
  host = (cmd) => {
    switch (cmd.type) {
      case 'vibeparty-host:identity':
        return { identity: alex };
      case 'vibeparty-host:join-tab':
      case 'vibeparty-host:expect-tab':
        return { ok: true };
      case 'vibeparty-host:status':
        return { hostRunning: true, idle: true, online: true, rooms: [] } satisfies AppStatus;
      default:
        return undefined;
    }
  };
  vi.spyOn(browser.runtime, 'getURL').mockImplementation(((path: string) => `${EXT}${path}`) as never);
  vi.spyOn(browser.runtime.onMessage, 'addListener').mockImplementation(((fn: Listener) => {
    listener = fn;
  }) as never);
  vi.spyOn(browser.tabs.onRemoved, 'addListener').mockImplementation((() => {}) as never);
  initVibePartyBackground(bridge);
  fromApp.id = browser.runtime.id;
  tabs({});
});

describe('starting a party from pact’s own pages (the toolbar popup, the new tab)', () => {
  it('signed out: refused with a reason — and not one tab is opened, focused, reloaded or told anything', async () => {
    host = (cmd) => (cmd.type === 'vibeparty-host:identity' ? { identity: null } : { ok: true });
    tabs({ get: { 7: { id: 7, url: WATCH } } });
    for (const message of [
      { type: 'vibeparty:open', room: ROOM, intent: 'join' },
      { type: 'vibeparty:open', room: ROOM, tabId: 7, intent: 'start' },
    ]) {
      expect((await ask(message)).response).toMatchObject({ ok: false, reason: 'signed-out', error: expect.stringMatching(/sign in/i) });
    }
    for (const spy of [spies.create, spies.update, spies.reload, spies.send, spies.windowUpdate]) expect(spy).not.toHaveBeenCalled();
    expect(cmds('vibeparty-host:join-tab')).toEqual([]);
    expect(cmds('vibeparty-host:expect-tab')).toEqual([]);
  });

  it('the host can’t be reached: a plain "try again", not a crash', async () => {
    host = () => undefined;
    expect((await ask({ type: 'vibeparty:open', room: ROOM })).response).toMatchObject({ ok: false, reason: 'unavailable' });
  });

  it('refuses a room code that isn’t one, before talking to the host', async () => {
    expect((await ask({ type: 'vibeparty:open', room: '!!' })).answered).toBe(false); // not even a valid message
    expect(hostCalls).toEqual([]);
  });

  it('with the popup’s tab: joins exactly that tab as the account, with the reason (`start`), without moving any window', async () => {
    tabs({ get: { 7: { id: 7, url: WATCH, windowId: 2 } } });
    expect((await ask({ type: 'vibeparty:open', room: ROOM, tabId: 7, intent: 'start' })).response).toEqual({ ok: true, reusedTab: true });
    expect(cmds('vibeparty-host:join-tab')).toEqual([{ type: 'vibeparty-host:join-tab', tabId: 7, room: ROOM, intent: 'start' }]);
    expect(spies.update).not.toHaveBeenCalled();
    expect(spies.windowUpdate).not.toHaveBeenCalled();
    expect(spies.create).not.toHaveBeenCalled();
  });

  it('asks the host who is signed in BEFORE touching any tab, and never sends a name', async () => {
    tabs({ get: { 7: { id: 7, url: WATCH } } });
    await ask({ type: 'vibeparty:open', room: ROOM, tabId: 7, intent: 'join', name: 'Mallory' });
    expect(hostCalls[0]?.cmd.type).toBe('vibeparty-host:identity');
    expect(JSON.stringify(hostCalls)).not.toContain('Mallory');
  });

  it('a tab that isn’t YouTube (it changed under the popup) is refused; so is "start" on a page that is not a video', async () => {
    tabs({ get: { 7: { id: 7, url: 'https://example.com/' }, 8: { id: 8, url: 'https://www.youtube.com/' } } });
    expect((await ask({ type: 'vibeparty:open', room: ROOM, tabId: 7, intent: 'join' })).response).toMatchObject({
      ok: false,
      error: expect.stringMatching(/YouTube video/),
    });
    expect((await ask({ type: 'vibeparty:open', room: ROOM, tabId: 8, intent: 'start' })).response).toMatchObject({
      ok: false,
      error: expect.stringMatching(/Open a video/),
    });
    expect((await ask({ type: 'vibeparty:open', room: ROOM, tabId: 404, intent: 'join' })).response).toMatchObject({ ok: false });
    expect(cmds('vibeparty-host:join-tab')).toEqual([]);
    // …but "join" is fine on any YouTube page
    expect((await ask({ type: 'vibeparty:open', room: ROOM, tabId: 8, intent: 'join' })).response).toMatchObject({ ok: true });
  });

  it('a tab that predates the install (no content script): the host waits for it, and it is reloaded once', async () => {
    tabs({ get: { 7: { id: 7, url: WATCH } }, alive: false });
    expect((await ask({ type: 'vibeparty:open', room: ROOM, tabId: 7, intent: 'start' })).response).toMatchObject({ ok: true });
    expect(cmds('vibeparty-host:expect-tab')).toEqual([{ type: 'vibeparty-host:expect-tab', tabId: 7, room: ROOM, intent: 'start' }]);
    expect(cmds('vibeparty-host:join-tab')).toEqual([]);
    expect(spies.reload).toHaveBeenCalledWith(7);
  });

  it('the host’s refusal (a full room, a code it doesn’t accept) comes back as the answer, and a refused wait does not reload the tab', async () => {
    tabs({ get: { 7: { id: 7, url: WATCH } } });
    host = (cmd) => (cmd.type === 'vibeparty-host:identity' ? { identity: alex } : { ok: false, reason: 'full' });
    expect((await ask({ type: 'vibeparty:open', room: ROOM, tabId: 7, intent: 'join' })).response).toMatchObject({
      ok: false,
      reason: 'full',
      error: 'This room is full.',
    });
    tabs({ get: { 7: { id: 7, url: WATCH } }, alive: false });
    await ask({ type: 'vibeparty:open', room: ROOM, tabId: 7, intent: 'join' });
    expect(spies.reload).not.toHaveBeenCalled();
  });
});

describe('opening YouTube for a party from pact’s page', () => {
  it('prefers a watch page among the open YouTube tabs, focuses it and its window, and joins it', async () => {
    tabs({
      query: [
        { id: 1, url: 'https://www.youtube.com/', windowId: 1 },
        { id: 2, url: WATCH, windowId: 5 },
      ],
    });
    expect((await ask({ type: 'vibeparty:open', room: ROOM, intent: 'join' })).response).toEqual({ ok: true, reusedTab: true });
    expect(spies.update).toHaveBeenCalledWith(2, { active: true });
    expect(spies.windowUpdate).toHaveBeenCalledWith(5, { focused: true });
    expect(cmds('vibeparty-host:join-tab')).toEqual([{ type: 'vibeparty-host:join-tab', tabId: 2, room: ROOM, intent: 'join' }]);
  });

  it('with no YouTube tab: opens one and waits for its content script to say hello (as the account)', async () => {
    tabs({ query: [], created: { id: 99 } });
    expect((await ask({ type: 'vibeparty:open', room: ROOM, intent: 'join' })).response).toEqual({ ok: true, reusedTab: false });
    expect(spies.create).toHaveBeenCalledWith({ url: 'https://www.youtube.com/' });
    expect(cmds('vibeparty-host:expect-tab')).toEqual([{ type: 'vibeparty-host:expect-tab', tabId: 99, room: ROOM, intent: 'join' }]);
  });

  it('"go to it" for a room this browser is already in: shows the tab that is in it — it does not drag another tab into the room', async () => {
    host = (cmd) => {
      if (cmd.type === 'vibeparty-host:identity') return { identity: alex };
      if (cmd.type === 'vibeparty-host:status')
        return {
          hostRunning: true,
          idle: false,
          online: true,
          rooms: [{ room: ROOM, peers: 1, members: [], tabs: [4], queue: 0, playing: false, mode: 'live' }],
        } satisfies AppStatus;
      return { ok: true };
    };
    tabs({ get: { 4: { id: 4, url: WATCH, windowId: 9 } }, query: [{ id: 2, url: WATCH, windowId: 5 }] });
    expect((await ask({ type: 'vibeparty:open', room: ROOM, intent: 'join' })).response).toEqual({ ok: true, reusedTab: true });
    expect(spies.update).toHaveBeenCalledWith(4, { active: true });
    expect(spies.windowUpdate).toHaveBeenCalledWith(9, { focused: true });
    expect(delivered('vibeparty:reveal')).toEqual([4]);
    expect(cmds('vibeparty-host:join-tab')).toEqual([]);
    expect(cmds('vibeparty-host:expect-tab')).toEqual([]);
  });

  it('…but if that tab is gone, it falls back to the ordinary way', async () => {
    host = (cmd) => {
      if (cmd.type === 'vibeparty-host:identity') return { identity: alex };
      if (cmd.type === 'vibeparty-host:status')
        return {
          hostRunning: true,
          idle: false,
          online: true,
          rooms: [{ room: ROOM, peers: 1, members: [], tabs: [4], queue: 0, playing: false, mode: 'live' }],
        } satisfies AppStatus;
      return { ok: true };
    };
    tabs({ get: {}, query: [{ id: 2, url: WATCH, windowId: 5 }] });
    expect((await ask({ type: 'vibeparty:open', room: ROOM, intent: 'join' })).response).toMatchObject({ ok: true });
    expect(cmds('vibeparty-host:join-tab')).toMatchObject([{ tabId: 2 }]);
  });
});

describe('the popup asking about a tab', () => {
  it('"is this tab in a party?" is answered by the host — without starting one — and by "no party" when none is running', async () => {
    const party: TabParty = { room: ROOM, mode: 'live', peers: [{ id: 'a', ...alex }] };
    host = (cmd) => (cmd.type === 'vibeparty-host:tab-status' ? ({ party } satisfies TabStatus) : undefined);
    expect((await ask({ type: 'vibeparty:tab-status', tabId: 7 })).response).toEqual({ party });
    expect(hostCalls[0]).toEqual({ cmd: { type: 'vibeparty-host:tab-status', tabId: 7 }, create: false });

    host = () => undefined; // no host running
    expect((await ask({ type: 'vibeparty:tab-status', tabId: 7 })).response).toEqual({ party: null });
  });

  it('"Open panel" tells that tab to show its panel; "Leave" makes the tab leave (through the host, never starting one)', async () => {
    expect((await ask({ type: 'vibeparty:tab-reveal', tabId: 7 })).response).toEqual({ ok: true });
    expect(delivered('vibeparty:reveal')).toEqual([7]);
    expect((await ask({ type: 'vibeparty:tab-leave', tabId: 7 })).response).toEqual({ ok: true });
    expect(hostCalls.at(-1)).toEqual({ cmd: { type: 'vibeparty-host:content', tabId: 7, message: { type: 'vibeparty:leave' } }, create: false });
  });

  it('a message without a real tab id is ignored', async () => {
    for (const type of ['vibeparty:tab-status', 'vibeparty:tab-reveal', 'vibeparty:tab-leave']) {
      expect((await ask({ type })).answered).toBe(false);
      expect((await ask({ type, tabId: '7' })).answered).toBe(false);
    }
  });
});

describe('who may say what', () => {
  it('a YouTube page’s content script can’t start parties, read other tabs’ status, or make other tabs leave — those are for pact’s own pages', async () => {
    for (const message of [
      { type: 'vibeparty:open', room: ROOM, tabId: 7, intent: 'start' },
      { type: 'vibeparty:tab-status', tabId: 7 },
      { type: 'vibeparty:tab-reveal', tabId: 7 },
      { type: 'vibeparty:tab-leave', tabId: 7 },
      { type: 'vibeparty:app-status' },
    ]) {
      expect((await ask(message, fromContentScript())).answered).toBe(false);
    }
    expect(hostCalls).toEqual([]);
  });

  it('another extension, or a web page, is ignored altogether', async () => {
    for (const sender of [{ id: 'some-other-extension', url: fromApp.url }, { id: browser.runtime.id, url: 'https://evil.example/' }, {}]) {
      expect((await ask({ type: 'vibeparty:open', room: ROOM }, sender)).answered).toBe(false);
    }
    expect(hostCalls).toEqual([]);
  });

  it('a content script’s join reaches the host as that tab — and may start it', async () => {
    await ask({ type: 'vibeparty:join', room: ROOM, name: 'Mallory' }, fromContentScript(3));
    await vi.waitFor(() => expect(hostCalls.length).toBeGreaterThan(0));
    expect(hostCalls.at(-1)).toMatchObject({ cmd: { type: 'vibeparty-host:content', tabId: 3 }, create: true });
    expect(JSON.stringify(hostCalls)).not.toContain('Mallory'); // a name is not part of a join any more
  });
});

describe('sending a friend’s code to pact’s page from the YouTube panel', () => {
  it('opens pact’s VibeParty page with the code waiting in storage — never in the address', async () => {
    await ask({ type: 'vibeparty:open-pact', room: ROOM }, fromContentScript());
    await vi.waitFor(() => expect(spies.create).toHaveBeenCalled());
    const created = spies.create.mock.calls[0]?.[0] as { url: string } | undefined;
    const url = created?.url ?? '';
    expect(url).toMatch(/newtab\.html#\/party$/);
    expect(url).not.toContain(ROOM);
    const stored = (await browser.storage.local.get(VIBEPARTY_HANDOFF_KEY))[VIBEPARTY_HANDOFF_KEY] as { room: string; at: number };
    expect(stored.room).toBe(ROOM);
    expect(Math.abs(Date.now() - stored.at)).toBeLessThan(5_000);
  });

  it('without a room (just "sign in") it opens the page and leaves nothing behind', async () => {
    await ask({ type: 'vibeparty:open-pact' }, fromContentScript());
    await vi.waitFor(() => expect(spies.create).toHaveBeenCalled());
    expect((await browser.storage.local.get(VIBEPARTY_HANDOFF_KEY))[VIBEPARTY_HANDOFF_KEY]).toBeUndefined();
  });
});
