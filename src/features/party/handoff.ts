/**
 * A room code on its way from the YouTube panel ("Send in pact") to pact's VibeParty page. The service worker leaves it in
 * `chrome.storage.local` (a room code is a password: it never goes through an address bar, which history and bookmarks keep); the
 * page takes it once, if it is fresh.
 */
import { browser } from 'wxt/browser';
import { VIBEPARTY_HANDOFF_KEY } from './vibeparty/protocol';
import { cleanRoom } from './vibeparty/sanitize';

/** How long a handed-over code stays good: long enough to sign in first, short enough not to surprise anyone later. */
export const HANDOFF_TTL_MS = 2 * 60_000;

/** The waiting room code, if there is a fresh one. Doesn't remove it — call `clearHandoff` once it has been used. */
export async function peekHandoff(now = Date.now()): Promise<string | null> {
  try {
    const stored = (await browser.storage?.local?.get(VIBEPARTY_HANDOFF_KEY))?.[VIBEPARTY_HANDOFF_KEY] as { room?: unknown; at?: unknown } | undefined;
    if (!stored || typeof stored.at !== 'number' || now - stored.at > HANDOFF_TTL_MS || stored.at > now + 60_000) return null;
    return cleanRoom(stored.room);
  } catch {
    return null;
  }
}

export async function clearHandoff(): Promise<void> {
  try {
    await browser.storage?.local?.remove(VIBEPARTY_HANDOFF_KEY);
  } catch {
    /* storage unavailable */
  }
}
