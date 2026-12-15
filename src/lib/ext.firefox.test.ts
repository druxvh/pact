import { beforeEach, describe, expect, it, vi } from 'vitest';

// What `ext.ts` does in a Firefox build (no `favicon` permission / `_favicon` endpoint; data-collection consent for parties).
const requestDataConsent = vi.fn(async (_categories: readonly string[]) => true);
vi.mock('@/lib/browserSupport', () => ({ hasFaviconApi: false }));
vi.mock('@/lib/dataConsent', () => ({
  CONSENT: { party: ['browsingActivity', 'websiteContent', 'websiteActivity'] },
  CONSENT_DECLINED_MESSAGE: 'declined',
  requestDataConsent: (c: readonly string[]) => requestDataConsent(c),
}));

import { fakeBrowser } from 'wxt/testing/fake-browser';
import { faviconUrl, sendToBackground } from './ext';

beforeEach(() => {
  fakeBrowser.reset();
  requestDataConsent.mockClear();
});

describe('faviconUrl in Firefox', () => {
  it('is empty, so every caller falls back to the letter tile', () => {
    expect(faviconUrl('https://example.com/')).toBe('');
  });
});

describe('sendToBackground in Firefox', () => {
  it('asks for the data-collection consent before starting a party, and sends nothing when it is declined', async () => {
    const send = vi.spyOn(fakeBrowser.runtime, 'sendMessage');
    requestDataConsent.mockResolvedValueOnce(false);
    const res = await sendToBackground<{ ok: boolean; error?: string }>({ type: 'vibeparty:open', room: 'abc', intent: 'join' });
    expect(requestDataConsent).toHaveBeenCalledWith(['browsingActivity', 'websiteContent', 'websiteActivity']);
    expect(res).toMatchObject({ ok: false, error: 'declined' });
    expect(send).not.toHaveBeenCalled();
  });

  it('does not ask for anything else (a status query is not data leaving the browser)', async () => {
    vi.spyOn(fakeBrowser.runtime, 'sendMessage').mockResolvedValue({ online: false } as never);
    await sendToBackground({ type: 'vibeparty:app-status' });
    expect(requestDataConsent).not.toHaveBeenCalled();
  });
});
