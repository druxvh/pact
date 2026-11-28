// Firefox lets a person decline, at install, to share what they watch. While that is declined the worker must not open, join or start
// anything — whether the request came from pact's page or from the "Watch together" button on YouTube.

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { browser } from 'wxt/browser';

let granted = false;
vi.mock('@/lib/dataConsent.ts', () => ({
  CONSENT: { party: ['browsingActivity', 'websiteContent', 'websiteActivity'] },
  CONSENT_DECLINED_MESSAGE: 'declined-message',
  hasDataConsent: async () => granted,
}));

import { type AnyHostCommand, type HostBridge, initVibePartyBackground } from './background';

type Listener = (message: unknown, sender: unknown, sendResponse: (r?: unknown) => void) => boolean | undefined;
const ROOM = 'friday-vibes-q7w8e9r2';
const EXT = 'https://pact-extension.test';

let listener: Listener;
let sent: AnyHostCommand[];
const bridge: HostBridge = {
  async send(cmd) {
    sent.push(cmd);
    return (cmd.type === 'vibeparty-host:identity' ? { identity: { name: 'Alex', username: 'alex' } } : { ok: true }) as never;
  },
  async close() {},
};

beforeEach(() => {
  granted = false;
  sent = [];
  vi.restoreAllMocks();
  vi.spyOn(browser.runtime.onMessage, 'addListener').mockImplementation(((cb: Listener) => {
    listener = cb;
  }) as never);
  vi.spyOn(browser.runtime, 'getURL').mockImplementation(((path: string) => `${EXT}${path}`) as never);
  vi.spyOn(browser.tabs, 'sendMessage').mockResolvedValue({ ok: true } as never);
  vi.spyOn(browser.tabs, 'query').mockResolvedValue([] as never);
  vi.spyOn(browser.tabs, 'create').mockResolvedValue({ id: 9 } as never);
  initVibePartyBackground(bridge);
});

const fromApp = { id: undefined as unknown as string, url: `${EXT}/newtab.html` };
beforeEach(() => {
  fromApp.id = browser.runtime.id;
});
const ask = (message: unknown, sender: unknown) =>
  new Promise<{ answered: boolean; response?: unknown }>((resolve) => {
    const async = listener(message, sender, (response) => resolve({ answered: true, response }));
    setTimeout(() => resolve({ answered: false }), async ? 500 : 20);
  });

describe('declined data collection', () => {
  it('refuses to open a party from pact’s page, and opens no tab', async () => {
    const res = await ask({ type: 'vibeparty:open', room: ROOM, intent: 'join' }, fromApp);
    expect(res.response).toMatchObject({ ok: false, reason: 'unavailable', error: 'declined-message' });
    expect(browser.tabs.create).not.toHaveBeenCalled();
    expect(sent.some((c) => c.type === 'vibeparty-host:join-tab' || c.type === 'vibeparty-host:expect-tab')).toBe(false);
  });

  it('tells a YouTube tab why when its "Watch together" button is pressed, and does not join', async () => {
    const sender = { id: browser.runtime.id, tab: { id: 3 }, url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ' };
    listener({ type: 'vibeparty:join', room: ROOM }, sender, () => {});
    await vi.waitFor(() => expect(browser.tabs.sendMessage).toHaveBeenCalledWith(3, { type: 'vibeparty:error', message: 'declined-message' }));
    expect(sent.some((c) => c.type === 'vibeparty-host:content')).toBe(false);
  });

  it('lets both through once it is granted', async () => {
    granted = true;
    const sender = { id: browser.runtime.id, tab: { id: 3 }, url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ' };
    listener({ type: 'vibeparty:join', room: ROOM }, sender, () => {});
    await vi.waitFor(() => expect(sent.some((c) => c.type === 'vibeparty-host:content')).toBe(true));
  });
});
