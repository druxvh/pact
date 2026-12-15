/**
 * The service worker's share of VibeParty: a thin router. It holds no party state and no connection.
 *
 *   YouTube tab ──content script──▶ service worker ──runtime messages──▶ party host ──Realtime──▶ the room
 *                                         ▲                                   │
 *                                         └──────────── deliver(tab, msg) ◀───┘
 *
 * Why not run the party in the service worker? It needs the user's Supabase session, which lives in `localStorage` — and a
 * service worker has none — and an MV3 worker is torn down when idle, which would drop the connection mid-movie. The host
 * (host.ts) runs in a long-lived extension page instead: an offscreen document in Chromium (created when a party starts,
 * closed when it has been idle for a while), or this very background page in Firefox. What only the worker can do stays
 * here: the `tabs` API (find / open / reload a YouTube tab, deliver messages to content scripts).
 */
import { browser } from 'wxt/browser';
import type { NowPlayingHostCommand } from '@/features/nowplaying/protocol.ts';
import { hostsInBackgroundPage } from '@/lib/browserSupport.ts';
import { CONSENT, CONSENT_DECLINED_MESSAGE, hasDataConsent } from '@/lib/dataConsent.ts';
import type { JoinResult } from './controller.ts';
import type { PartyHost } from './host.ts';
import type { AppStatus, BackgroundToContent, HostCommand, Identity, JoinIntent, JoinRefusal, OpenResult, TabStatus } from './protocol.ts';
import { VIBEPARTY_HANDOFF_KEY } from './protocol.ts';
import { cleanRoom, parseAppMessage, parseContentMessage } from './sanitize.ts';

const HOST_PATH = '/party-host.html';
/** storage.session: is a party (or one about to start) expected? Lets a content script's `hello` be ignored when there is nothing to restore. */
const WANTED_KEY = 'vibeparty:host-wanted';

const getUrl = (path: string) => (browser.runtime.getURL as (p: string) => string)(path);
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

// ── talking to the host ──────────────────────────────────────────────────────

type SendOptions = { /** false = don't start a host just for this (it would have nothing to say). */ create?: boolean };

/**
 * The host is the one long-lived page that holds the Supabase session, so it also carries "Now playing"'s publisher
 * (src/features/nowplaying): that feature talks to it through this same bridge with its own `nowplaying-host:*` commands.
 */
export type AnyHostCommand = HostCommand | NowPlayingHostCommand;

export type HostBridge = {
  send<T = unknown>(cmd: AnyHostCommand, options?: SendOptions): Promise<T | undefined>;
  /** Stop the host (it has been idle). */
  close(): Promise<void>;
};

type OffscreenApi = {
  createDocument(options: { url: string; reasons: string[]; justification: string }): Promise<void>;
  closeDocument(): Promise<void>;
};

/** Chromium: the host is an offscreen document. */
function offscreenBridge(offscreen: OffscreenApi | undefined): HostBridge {
  let known = false;
  let creating: Promise<boolean> | null = null;

  const exists = async (): Promise<boolean> => {
    try {
      const contexts = await browser.runtime.getContexts({ contextTypes: ['OFFSCREEN_DOCUMENT' as never] });
      return contexts.length > 0;
    } catch {
      return false;
    }
  };
  const ping = async (): Promise<boolean> => {
    try {
      const reply = (await browser.runtime.sendMessage({ type: 'vibeparty-host:ping' } satisfies HostCommand)) as { ok?: boolean } | undefined;
      return reply?.ok === true;
    } catch {
      return false; // no receiver: no host (yet)
    }
  };

  /** Make sure a host exists and answers. */
  const ensure = (): Promise<boolean> => {
    creating ??= (async () => {
      if (await ping()) return true;
      if (!offscreen) return false;
      if (!(await exists())) {
        try {
          await offscreen.createDocument({
            url: HOST_PATH,
            reasons: ['LOCAL_STORAGE'],
            justification:
              'Holds the watch-party connection and publishes the optional “now playing” track. Both need the signed-in session, which is kept in this extension’s localStorage (not available to the service worker), and must stay alive while a party or a shared track is running.',
          });
        } catch (err) {
          // Another call created it a moment ago — fine; anything else is a real failure.
          if (!/single|already|exists/i.test(err instanceof Error ? err.message : String(err))) return false;
        }
      }
      for (let i = 0; i < 50; i++) {
        if (await ping()) return true;
        await sleep(100);
      }
      return false;
    })().finally(() => {
      creating = null;
    });
    return creating;
  };

  return {
    async send<T>(cmd: AnyHostCommand, { create = true }: SendOptions = {}) {
      for (let attempt = 0; attempt < 2; attempt++) {
        if (!known) {
          if (!(create ? await ensure() : await exists())) {
            if (!create) return undefined;
            continue; // e.g. the host was being closed as we asked: look again, it can be created now
          }
          known = true;
        }
        try {
          return (await browser.runtime.sendMessage(cmd)) as T | undefined;
        } catch {
          known = false; // the host went away (or isn't listening yet): look again
        }
      }
      return undefined;
    },
    async close() {
      known = false;
      await offscreen?.closeDocument().catch(() => {});
    },
  };
}

/** Firefox (and anything without offscreen documents): the host runs right here, in the persistent background page. */
function inProcessBridge(deliver: (tabId: number, msg: BackgroundToContent) => void): HostBridge {
  let host: Promise<PartyHost> | null = null;
  const get = (): Promise<PartyHost> => {
    host ??= import('./host-page.ts').then(({ createPageHost }) => {
      const created = createPageHost(deliver);
      created.start();
      return created;
    });
    return host;
  };
  return {
    async send<T>(cmd: AnyHostCommand) {
      if (cmd.type.startsWith('nowplaying-host:')) {
        const { pagePublisher } = await import('@/features/nowplaying/publisher-page.ts');
        return (await pagePublisher().handle(cmd as NowPlayingHostCommand)) as T | undefined;
      }
      return (await get()).handle(cmd as HostCommand) as T | undefined;
    },
    async close() {},
  };
}

// ── the worker ───────────────────────────────────────────────────────────────

const deliverToTab = (tabId: number, msg: BackgroundToContent) => {
  // A tab with no content script (closed, navigated away) rejects — that's fine, the host's prune() cleans up.
  void browser.tabs.sendMessage(tabId, msg).catch(() => {});
};

const YOUTUBE_ORIGIN = 'https://www.youtube.com/';
const isYouTubeUrl = (url: string | undefined): boolean => url?.startsWith(YOUTUBE_ORIGIN) === true;
/** A video's own page — the only place the panel's sync can run. */
const isWatchUrl = (url: string | undefined): boolean => {
  try {
    const u = new URL(url ?? '');
    return u.origin === 'https://www.youtube.com' && u.pathname === '/watch' && u.searchParams.has('v');
  } catch {
    return false;
  }
};

const REFUSALS: Record<JoinRefusal, string> = {
  'signed-out': 'Sign in to pact to start or join a party.',
  'invalid-room': 'That room code isn’t valid.',
  full: 'This room is full.',
};
const refused = (reason: JoinRefusal): OpenResult => ({ ok: false, reason, error: REFUSALS[reason] });
const HOST_TROUBLE: OpenResult = { ok: false, reason: 'unavailable', error: 'Couldn’t start the party. Try again in a moment.' };

type OpenArgs = { room: string; tabId?: number; intent?: JoinIntent };

/**
 * Put a YouTube tab into a party — as the signed-in account. The host is the one that knows who that is (it holds the session), so
 * it is asked first: a person who is signed out never causes a tab to be opened, focused or reloaded.
 *
 * Which tab: the one named by `tabId` (the toolbar popup is showing it), else an open YouTube tab (preferring a watch page), else
 * a new one. Either way the tab is joined to the room — no hand-off through storage, no race between two tabs.
 */
async function openParty(bridge: HostBridge, args: OpenArgs): Promise<OpenResult> {
  const room = cleanRoom(args.room);
  if (!room) return refused('invalid-room');
  const intent = args.intent ?? 'join';
  // Firefox: a person can decline, at install, to share what they watch. Nothing opens or joins then.
  if (!(await hasDataConsent(CONSENT.party))) return { ok: false, reason: 'unavailable', error: CONSENT_DECLINED_MESSAGE };

  const who = await bridge.send<{ identity: Identity | null }>({ type: 'vibeparty-host:identity' });
  if (!who) return HOST_TROUBLE;
  if (!who.identity) return refused('signed-out');

  let target: { id: number; windowId?: number; focus: boolean } | null = null;
  if (args.tabId === undefined) {
    // Already in this party in one of the tabs here? Then "go to it" means that tab — not moving some other YouTube tab into the room.
    const status = await bridge.send<AppStatus>({ type: 'vibeparty-host:status' }, { create: false });
    for (const id of status?.rooms.find((r) => r.room === room)?.tabs ?? []) {
      const tab = await browser.tabs.get(id).catch(() => undefined);
      if (tab?.id === undefined) continue;
      await browser.tabs.update(id, { active: true }).catch(() => {});
      if (tab.windowId !== undefined) await browser.windows.update(tab.windowId, { focused: true }).catch(() => {});
      deliverToTab(id, { type: 'vibeparty:reveal' });
      return { ok: true, reusedTab: true };
    }
  }
  if (args.tabId !== undefined) {
    const tab = await browser.tabs.get(args.tabId).catch(() => undefined);
    if (tab?.id === undefined || !isYouTubeUrl(tab.url)) return { ok: false, reason: 'unavailable', error: 'Open a YouTube video first.' };
    if (intent === 'start' && !isWatchUrl(tab.url)) return { ok: false, reason: 'unavailable', error: 'Open a video first — a party starts on one.' };
    target = { id: tab.id, windowId: tab.windowId, focus: false }; // the popup is over this tab already
  } else {
    const open = await browser.tabs.query({ url: `${YOUTUBE_ORIGIN}*` }).catch(() => []);
    const found = open.find((t) => t.url?.includes('/watch')) ?? open[0];
    if (found?.id !== undefined) target = { id: found.id, windowId: found.windowId, focus: true };
  }

  const joinOrExpect = async (type: 'vibeparty-host:join-tab' | 'vibeparty-host:expect-tab', tabId: number): Promise<OpenResult | null> => {
    const res = await bridge.send<JoinResult>({ type, tabId, room, intent });
    if (!res) return HOST_TROUBLE;
    return res.ok ? null : refused(res.reason);
  };

  if (target) {
    const { id } = target;
    if (target.focus) {
      await browser.tabs.update(id, { active: true }).catch(() => {});
      if (target.windowId !== undefined) await browser.windows.update(target.windowId, { focused: true }).catch(() => {});
    }
    const alive = await browser.tabs.sendMessage(id, { type: 'vibeparty:probe' } satisfies BackgroundToContent).then(
      () => true,
      () => false,
    );
    if (alive) {
      const problem = await joinOrExpect('vibeparty-host:join-tab', id);
      if (problem) return problem;
    } else {
      // The tab predates the extension install/update, so it has no content script. Reload it to inject one.
      const problem = await joinOrExpect('vibeparty-host:expect-tab', id);
      if (problem) return problem;
      await browser.tabs.reload(id).catch(() => {});
    }
    return { ok: true, reusedTab: true };
  }

  const tab = await browser.tabs.create({ url: YOUTUBE_ORIGIN });
  if (tab.id !== undefined) {
    const problem = await joinOrExpect('vibeparty-host:expect-tab', tab.id);
    if (problem) return problem;
  }
  return { ok: true, reusedTab: false };
}

/** Open pact's VibeParty page — with a room's code waiting for it, if one is named (handed over through storage, never the address bar). */
async function openPact(room?: string): Promise<void> {
  if (room) await browser.storage.local.set({ [VIBEPARTY_HANDOFF_KEY]: { room, at: Date.now() } }).catch(() => {});
  await browser.tabs.create({ url: `${getUrl('/newtab.html')}#/party` }).catch(() => {});
}

/** The one bridge to the host page. Decided at build time, so the Supabase client and the host never enter the service worker's bundle on Chromium. */
export function createHostBridge(): HostBridge {
  const offscreen = (browser as unknown as { offscreen?: OffscreenApi }).offscreen;
  return hostsInBackgroundPage ? inProcessBridge(deliverToTab) : offscreenBridge(offscreen);
}

/** `keepHost`: something else (a track being shared) still needs the host page, so an idle party must not close it. */
export function initVibePartyBackground(bridge: HostBridge = createHostBridge(), options: { keepHost?: () => boolean } = {}): void {
  const session = (browser.storage as { session?: typeof browser.storage.local }).session;
  const extensionOrigin = new URL(getUrl('/newtab.html')).origin;

  let wanted: boolean | undefined;
  const isWanted = async (): Promise<boolean> => {
    if (wanted !== undefined) return wanted;
    try {
      wanted = (await session?.get(WANTED_KEY))?.[WANTED_KEY] === true;
    } catch {
      wanted = false;
    }
    return wanted;
  };
  const setWanted = async (value: boolean): Promise<void> => {
    wanted = value;
    try {
      await session?.set({ [WANTED_KEY]: value });
    } catch {
      /* in-memory only */
    }
  };

  browser.runtime.onMessage.addListener((message: unknown, sender, sendResponse) => {
    if (typeof message !== 'object' || message === null) return;
    const type = (message as { type?: unknown }).type;
    if (typeof type !== 'string') return;
    const fromExtension = sender.id === browser.runtime.id && !sender.tab;

    // From the host: a message for a YouTube tab, or "I've been idle".
    if (type === 'vibeparty-host:deliver') {
      const { tabId, msg } = message as { tabId?: unknown; msg?: { type?: unknown } };
      if (fromExtension && typeof tabId === 'number' && typeof msg?.type === 'string' && msg.type.startsWith('vibeparty:'))
        deliverToTab(tabId, msg as BackgroundToContent);
      return;
    }
    if (type === 'vibeparty-host:idle') {
      // Only close it if it still says it is idle: a party may have started since it sent this.
      if (fromExtension) {
        void bridge.send<AppStatus>({ type: 'vibeparty-host:status' }, { create: false }).then(async (status) => {
          if (status && !status.idle) return;
          if (options.keepHost?.()) return; // a shared "now playing" track still needs this page
          await setWanted(false);
          await bridge.close();
        });
      }
      return;
    }
    if (!type.startsWith('vibeparty:')) return;

    // From pact's own pages (new tab) …
    if (sender.id === browser.runtime.id && typeof sender.url === 'string' && sender.url.startsWith(`${extensionOrigin}/`)) {
      const app = parseAppMessage(message);
      if (!app) return;
      switch (app.type) {
        case 'vibeparty:app-status':
          // Don't start a host just to answer "is anything running?".
          void bridge
            .send<AppStatus>({ type: 'vibeparty-host:status' }, { create: false })
            .then((status) => sendResponse(status ?? ({ online: false, hostRunning: false, idle: true, rooms: [] } satisfies AppStatus)));
          break;
        case 'vibeparty:retry':
          void bridge.send({ type: 'vibeparty-host:retry' }, { create: false }).then(() => sendResponse({ ok: true }));
          break;
        case 'vibeparty:tab-status':
          // The toolbar popup, asking about the tab it is over. No host running = no party in that tab.
          void bridge
            .send<TabStatus>({ type: 'vibeparty-host:tab-status', tabId: app.tabId }, { create: false })
            .then((status) => sendResponse(status ?? ({ party: null } satisfies TabStatus)));
          break;
        case 'vibeparty:tab-reveal':
          deliverToTab(app.tabId, { type: 'vibeparty:reveal' });
          sendResponse({ ok: true });
          break;
        case 'vibeparty:tab-leave':
          void bridge
            .send({ type: 'vibeparty-host:content', tabId: app.tabId, message: { type: 'vibeparty:leave' } }, { create: false })
            .then(() => sendResponse({ ok: true }));
          break;
        default:
          void setWanted(true)
            .then(() => openParty(bridge, app))
            .then(sendResponse, () => sendResponse({ ok: false, reason: 'unavailable', error: 'Couldn’t open YouTube.' } satisfies OpenResult));
          break;
      }
      return true; // async response
    }

    // … or from a YouTube tab's content script.
    const tabId = sender.tab?.id;
    if (typeof tabId !== 'number' || sender.id !== browser.runtime.id) return;
    const content = parseContentMessage(message);
    if (!content) return;
    if (content.type === 'vibeparty:open-pact') {
      void openPact(content.room);
      return;
    }
    // Only a join / keep-alive may start a host; a page that merely says hello gets one only if a party is expected.
    const starts = content.type === 'vibeparty:join' || content.type === 'vibeparty:ping';
    void (async () => {
      // The "Watch together" button on YouTube joins without going through pact's page, so the Firefox consent is checked here too.
      if (content.type === 'vibeparty:join' && !(await hasDataConsent(CONSENT.party))) {
        deliverToTab(tabId, { type: 'vibeparty:error', message: CONSENT_DECLINED_MESSAGE });
        return;
      }
      if (starts) await setWanted(true);
      // What crosses to the host is the validated message, not the raw one (a field this worker didn't ask for never travels on).
      await bridge.send({ type: 'vibeparty-host:content', tabId, message: content }, { create: starts || (await isWanted()) });
    })();
    return;
  });

  browser.tabs.onRemoved.addListener((tabId) => {
    void bridge.send({ type: 'vibeparty-host:tab-closed', tabId }, { create: false });
  });
}
