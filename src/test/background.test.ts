import { beforeEach, describe, expect, it, vi } from 'vitest';
import { browser } from 'wxt/browser';

vi.mock('@/features/nowplaying/background', () => ({ initNowPlayingBackground: () => ({ keepsHost: () => false }) }));
vi.mock('@/features/party/vibeparty/background', () => ({ createHostBridge: () => ({}), initVibePartyBackground: () => {} }));
vi.mock('@/features/timer/background', () => ({ registerTimerBackground: () => {} }));
vi.mock('@/lib/analytics/extEvents', () => ({ registerExtensionEvents: () => {} }));

type Entered = (text: string, disposition: string) => Promise<void>;
let entered: Entered;
const search = vi.fn(async () => {});
const update = vi.fn(async () => {});

beforeEach(async () => {
  vi.resetModules();
  search.mockClear();
  update.mockClear();
  vi.stubGlobal('defineBackground', (d: unknown) => d);
  Object.assign(browser, {
    omnibox: { onInputChanged: { addListener: () => {} }, onInputEntered: { addListener: (fn: Entered) => (entered = fn) } },
    search: { query: search },
  });
  vi.spyOn(browser.tabs, 'update').mockImplementation(update as never);
  const { default: background } = (await import('@/entrypoints/background')) as unknown as { default: { main(): void } };
  background.main();
});

describe('the "pact" omnibox keyword', () => {
  it('opens the page of a picked suggestion', async () => {
    await entered('go:notes', 'currentTab');
    expect(update).toHaveBeenCalledWith({ url: expect.stringMatching(/newtab\.html#\/notes$/) });
    expect(search).not.toHaveBeenCalled();
  });

  it('searches for typed text that merely starts with "go:"', async () => {
    await entered('go:generate directive', 'currentTab');
    expect(search).toHaveBeenCalledWith({ text: 'go:generate directive', disposition: 'CURRENT_TAB' });
    expect(update).not.toHaveBeenCalled();
  });
});
