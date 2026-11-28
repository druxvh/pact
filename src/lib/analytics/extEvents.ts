/**
 * `ext_install` and `ext_update`: the one thing only the service worker sees (`runtime.onInstalled`).
 *
 * The worker has no localStorage, no install id and no business sending anything, so it only leaves a one-word note in
 * `chrome.storage.local`; the next new-tab page picks it up, and counts it through the normal path (so the person's setting is
 * honoured — with counting off the note is just deleted).
 */
import { browser } from 'wxt/browser';
import { type ExtStore, extStore } from './identity';

export const EXT_NOTE_KEY = 'pact-analytics-ext';

type InstallReason = 'install' | 'update' | string;

/** The service worker's half: call once from the background entrypoint. */
export function registerExtensionEvents(onInstalled = browser?.runtime?.onInstalled): void {
  try {
    onInstalled?.addListener((details: { reason?: InstallReason }) => {
      const reason = details?.reason;
      if (reason !== 'install' && reason !== 'update') return;
      try {
        void Promise.resolve(browser?.storage?.local?.set({ [EXT_NOTE_KEY]: reason })).catch(() => {});
      } catch {
        /* storage unavailable */
      }
    });
  } catch {
    /* no runtime (a plain web page) */
  }
}

/** The page's half: take the note (if any) and count it. */
export async function consumeExtensionNote(count: (name: 'ext_install' | 'ext_update') => void, store: ExtStore = extStore()): Promise<void> {
  try {
    const note = await store.get(EXT_NOTE_KEY);
    if (note === null) return;
    await store.remove(EXT_NOTE_KEY);
    if (note === 'install') count('ext_install');
    else if (note === 'update') count('ext_update');
  } catch {
    /* ignore */
  }
}
