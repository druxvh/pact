import { beforeEach, describe, expect, it } from 'vitest';
import { browser } from 'wxt/browser';
import { clearHandoff, HANDOFF_TTL_MS, peekHandoff } from './handoff';
import { VIBEPARTY_HANDOFF_KEY } from './vibeparty/protocol';

const NOW = 1_700_000_000_000;
const put = (value: unknown) => browser.storage.local.set({ [VIBEPARTY_HANDOFF_KEY]: value });

beforeEach(async () => {
  await browser.storage.local.clear();
});

describe('a room code handed from the YouTube panel to pact’s page', () => {
  it('is a fresh, valid code — read without using it up, until the page clears it', async () => {
    await put({ room: 'amber-lofi-k7q2x9dm', at: NOW - 1000 });
    expect(await peekHandoff(NOW)).toBe('amber-lofi-k7q2x9dm');
    expect(await peekHandoff(NOW)).toBe('amber-lofi-k7q2x9dm');
    await clearHandoff();
    expect(await peekHandoff(NOW)).toBeNull();
  });

  it('is cleaned like any room code', async () => {
    await put({ room: '  Amber Lofi K7Q2X9DM ', at: NOW });
    expect(await peekHandoff(NOW)).toBe('amber-lofi-k7q2x9dm');
  });

  it('goes stale: long enough to sign in first, not long enough to surprise anyone later', async () => {
    await put({ room: 'amber-lofi-k7q2x9dm', at: NOW - HANDOFF_TTL_MS + 1000 });
    expect(await peekHandoff(NOW)).toBe('amber-lofi-k7q2x9dm');
    await put({ room: 'amber-lofi-k7q2x9dm', at: NOW - HANDOFF_TTL_MS - 1000 });
    expect(await peekHandoff(NOW)).toBeNull();
    await put({ room: 'amber-lofi-k7q2x9dm', at: NOW + 3_600_000 }); // from the future: not trusted
    expect(await peekHandoff(NOW)).toBeNull();
  });

  it('ignores anything that is not a code with a time', async () => {
    for (const junk of [
      null,
      'x',
      5,
      [],
      {},
      { room: 5, at: NOW },
      { room: '!!', at: NOW },
      { room: 'amber-lofi-k7q2x9dm' },
      { room: 'amber-lofi-k7q2x9dm', at: 'now' },
    ]) {
      await put(junk);
      expect(await peekHandoff(NOW)).toBeNull();
    }
  });
});
