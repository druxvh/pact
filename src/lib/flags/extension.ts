/**
 * (This file is imported by the YouTube content script: keep it free of the store and the Supabase client — a content script is one bundle.)
 *
 * The switches, for the parts of the extension that cannot read the new tab's localStorage: the YouTube content script (a web page's origin) and the
 * service worker. The new-tab page copies the answer it has into `chrome.storage.local` whenever it changes; those parts only ever READ it — they
 * make no request of their own (the one shared Supabase client lives in the pages, and a service worker has no session).
 *
 * The new-tab page writes it (mirror.ts). A copy that has never been written (no new tab opened yet) or that is older than a week means "everything on". Content scripts apply a change the
 * next time a YouTube page loads — and an open one is closed down when `party` goes off (see vibeparty.content.ts).
 */
import { browser } from 'wxt/browser';
import { FLAG_DEFAULTS, FLAGS_CACHE_MAX_AGE_MS, type FlagKey, type Flags } from './keys';
import { isFlagsPayload, parseFlags } from './parse';

/** chrome.storage.local key. (Listed in storageLifecycle.test.ts with the other extension-storage keys.) */
export const FLAGS_EXT_KEY = 'flags:cache';

export type StoredFlags = { flags: Flags; at: number };

export function parseStoredFlags(raw: unknown, now: number = Date.now()): Flags {
  if (!isFlagsPayload(raw)) return { ...FLAG_DEFAULTS };
  const v = raw as { flags?: unknown; at?: unknown };
  const at = typeof v.at === 'number' && Number.isFinite(v.at) ? v.at : 0;
  if (at <= 0 || at > now + 60_000 || now - at >= FLAGS_CACHE_MAX_AGE_MS) return { ...FLAG_DEFAULTS };
  return parseFlags(v.flags);
}

/** A content script / the service worker: is this feature on, according to the page's last answer? */
export async function extensionFlag(key: FlagKey): Promise<boolean> {
  try {
    const stored = await browser.storage.local.get(FLAGS_EXT_KEY);
    return parseStoredFlags((stored as Record<string, unknown>)[FLAGS_EXT_KEY])[key];
  } catch {
    return true;
  }
}

/** Is `key` switched off in this storage change? (For `storage.onChanged` listeners.) */
export function flagTurnedOff(changes: Record<string, { newValue?: unknown }>, area: string, key: FlagKey): boolean {
  if (area !== 'local' || !(FLAGS_EXT_KEY in changes)) return false;
  return !parseStoredFlags(changes[FLAGS_EXT_KEY]?.newValue)[key];
}
