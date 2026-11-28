// Where the long-lived host (VibeParty's connection, "Now playing" publishing) runs:
//   Chromium  an offscreen document, declared with the one reason that is true of it (LOCAL_STORAGE) and a justification;
//   Firefox   no offscreen API — the same host code runs inside the persistent background page, and `browser.offscreen` is never touched.

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { browser } from 'wxt/browser';

const state = { inBackgroundPage: false };
vi.mock('@/lib/browserSupport.ts', () => ({
  get hostsInBackgroundPage() {
    return state.inBackgroundPage;
  },
}));

const pageHandle = vi.fn((cmd: { type: string }) => (cmd.type === 'vibeparty-host:ping' ? { ok: true } : undefined));
const start = vi.fn();
vi.mock('./host-page.ts', () => ({ createPageHost: vi.fn(() => ({ start, handle: pageHandle })) }));
const publisherHandle = vi.fn(async () => 'ok');
vi.mock('@/features/nowplaying/publisher-page.ts', () => ({ pagePublisher: () => ({ handle: publisherHandle }) }));

import { createHostBridge } from './background';

type Offscreen = { createDocument: ReturnType<typeof vi.fn>; closeDocument: ReturnType<typeof vi.fn> };
const withOffscreen = (): Offscreen => {
  const offscreen: Offscreen = { createDocument: vi.fn(async () => {}), closeDocument: vi.fn(async () => {}) };
  (browser as unknown as { offscreen?: Offscreen }).offscreen = offscreen;
  return offscreen;
};

beforeEach(() => {
  vi.clearAllMocks();
  delete (browser as unknown as { offscreen?: unknown }).offscreen;
});

describe('Firefox (background page host)', () => {
  beforeEach(() => {
    state.inBackgroundPage = true;
  });

  it('answers host commands in-process and never touches the offscreen API', async () => {
    const offscreen = withOffscreen();
    const bridge = createHostBridge();
    expect(await bridge.send({ type: 'vibeparty-host:ping' })).toEqual({ ok: true });
    expect(start).toHaveBeenCalledTimes(1);
    expect(offscreen.createDocument).not.toHaveBeenCalled();
  });

  it('publishes "Now playing" through the page publisher', async () => {
    const bridge = createHostBridge();
    await bridge.send({ type: 'nowplaying-host:clear' });
    expect(publisherHandle).toHaveBeenCalledWith({ type: 'nowplaying-host:clear' });
  });

  it('builds the host once for any number of commands', async () => {
    const bridge = createHostBridge();
    await bridge.send({ type: 'vibeparty-host:ping' });
    await bridge.send({ type: 'vibeparty-host:ping' });
    expect(start).toHaveBeenCalledTimes(1);
  });
});

describe('Chromium (offscreen document)', () => {
  beforeEach(() => {
    state.inBackgroundPage = false;
  });

  it('creates the offscreen document with reason LOCAL_STORAGE and a justification, then talks to it', async () => {
    const offscreen = withOffscreen();
    vi.spyOn(browser.runtime, 'getContexts').mockResolvedValue([] as never);
    // 1st ping: nobody home → create; every later message gets an answer.
    const send = vi
      .spyOn(browser.runtime, 'sendMessage')
      .mockRejectedValueOnce(new Error('Could not establish connection'))
      .mockResolvedValue({ ok: true } as never);
    const bridge = createHostBridge();
    await bridge.send({ type: 'vibeparty-host:ping' });
    expect(offscreen.createDocument).toHaveBeenCalledTimes(1);
    const options = offscreen.createDocument.mock.calls[0]?.[0] as { url: string; reasons: string[]; justification: string };
    expect(options.url).toBe('/party-host.html');
    expect(options.reasons).toEqual(['LOCAL_STORAGE']);
    expect(options.justification.length).toBeGreaterThan(40);
    expect(send).toHaveBeenCalled();
    expect(pageHandle).not.toHaveBeenCalled();
  });
});
