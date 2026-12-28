/**
 * Cross-tab sync for zustand `persist` stores.
 *
 * A new-tab extension routinely has several pact tabs open at once. Without this,
 * each tab keeps its own in-memory copy and the *last tab to write wins* — silently
 * erasing notes/tasks created in another tab. The `storage` event fires in every
 * *other* same-origin document whenever localStorage changes, so we simply rehydrate.
 * (Rehydrating writes identical JSON back, which does not re-fire the event, so
 * there is no ping-pong between tabs.)
 */
import { createJSONStorage } from 'zustand/middleware';
import { useStorageFull } from '@/lib/storageFull';

type Persistable = {
  persist: {
    rehydrate: () => Promise<void> | void;
    /** Present on every zustand persist store; used by `freezePersistence`. */
    setOptions: (options: never) => void;
  };
};

const registry = new Map<string, Persistable>();
let frozen = false;

export function syncAcrossTabs(storageKey: string, store: Persistable): void {
  if (typeof window === 'undefined') return;
  registry.set(storageKey, store);
  listenForDeviceWipe();
  window.addEventListener('storage', (e) => {
    if (frozen) return; // this tab is about to reload — don't rehydrate from storage that is being rewritten
    if (e.storageArea !== window.localStorage) return;
    // key === null means localStorage.clear() — let the stores fall back to defaults on next load.
    // The disk refused this page's last write to this store: what is in memory is newer than what the other tab left there.
    if (useStorageFull.getState().keys.includes(storageKey)) return;
    if (e.key === storageKey) void store.persist.rehydrate();
  });
}

const NOOP_STORAGE = { getItem: () => null, setItem: () => {}, removeItem: () => {} };

/**
 * Stop every registered store from writing to localStorage (and from rehydrating) for the rest of this page's life.
 *
 * Used right before the page rewrites persisted data and reloads — restoring a backup, switching accounts, signing
 * out — so a store that still holds the *old* in-memory data can't write it back over (or into) the new data in the
 * few milliseconds before the reload. Reads still work; there is no way to un-freeze other than reloading.
 */
export function freezePersistence(): void {
  if (frozen) return;
  frozen = true;
  for (const store of registry.values()) {
    try {
      store.persist.setOptions({ storage: createJSONStorage(() => NOOP_STORAGE) } as never);
    } catch {
      /* a store without the persist API (persistence disabled) has nothing to freeze */
    }
  }
}

export const persistenceFrozen = (): boolean => frozen;

/** Test helper: forget frozen state and registered stores. */
export function resetPersistenceForTests(): void {
  frozen = false;
  registry.clear();
}

// ── "this device was wiped": sign-out and "Erase everything" in ANOTHER tab ──────────────────────────────────────────────────────────────

/**
 * Signing out (or erasing everything) in one tab removes the account's notes and bookkeeping from disk and reloads THAT tab. Every other
 * open pact tab still holds the old data in memory — and would write it straight back (a store writes its whole state on the next change,
 * and rehydrating after the removal writes it too), so the notes of the account that just signed out came back to life on a signed-out
 * device, or kept uploading from a tab that believes it is still signed in.
 *
 * So the tab that wipes announces it, AFTER the data is gone (a tab that reloads before that would read the old data back): every other
 * tab freezes its persistence and reloads. `BroadcastChannel` carries it; where that isn't available, a throw-away localStorage key does
 * (the `storage` event reaches every other tab). A tab never reacts to its own announcement.
 */
const WIPE_CHANNEL = 'pact-device-wiped';
const WIPE_KEY = 'pact-device-wiped';
const TAB_ID = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;

/** Swappable so tests don't try to reload happy-dom. */
export const deviceWipe = { reload: (): void => window.location.reload() };

const wipeHooks = new Set<() => void>();
/** Run `fn` (in this tab) when another tab announces a wipe, before the page reloads — e.g. to stop the sync engine. Returns the remover. */
export function onDeviceWiped(fn: () => void): () => void {
  wipeHooks.add(fn);
  return () => wipeHooks.delete(fn);
}

/** This tab's data was wiped by someone else: nothing here may be written back any more, then start over from what is on disk. */
export function handleDeviceWiped(): void {
  if (wiped) return; // (two announcements — the broadcast and the storage key — reload once)
  wiped = true;
  freezePersistence();
  for (const fn of wipeHooks) {
    try {
      fn();
    } catch {
      /* a hook must never keep the page from reloading */
    }
  }
  deviceWipe.reload();
}

let wiped = false;
let wipeListening = false;
let wipeChannel: BroadcastChannel | null = null;
let wipeStorageListener: ((e: StorageEvent) => void) | null = null;

/** Hear other tabs' announcements. Idempotent; called by `syncAcrossTabs`. */
export function listenForDeviceWipe(): void {
  if (wipeListening || typeof window === 'undefined') return;
  wipeListening = true;
  try {
    wipeChannel = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel(WIPE_CHANNEL);
    wipeChannel?.addEventListener('message', (e: MessageEvent<{ from?: string }>) => {
      if (e.data?.from !== TAB_ID) handleDeviceWiped();
    });
  } catch {
    wipeChannel = null;
  }
  wipeStorageListener = (e) => {
    if (e.key !== WIPE_KEY || !e.newValue || e.storageArea !== window.localStorage) return;
    if (e.newValue.split(':')[0] !== TAB_ID) handleDeviceWiped();
  };
  window.addEventListener('storage', wipeStorageListener);
}

/** Tell every other pact tab that this device's data was just wiped (call AFTER removing it). */
export function announceDeviceWipe(): void {
  if (typeof window === 'undefined') return;
  try {
    if (typeof BroadcastChannel !== 'undefined') {
      // (a separate instance: one never hears its own messages, and this tab's listener must not either)
      const out = new BroadcastChannel(WIPE_CHANNEL);
      out.postMessage({ from: TAB_ID });
      out.close();
    }
  } catch {
    /* the localStorage route below still reaches the others */
  }
  try {
    localStorage.setItem(WIPE_KEY, `${TAB_ID}:${Date.now()}`);
    localStorage.removeItem(WIPE_KEY); // (the event has been queued for the other tabs; nothing is left behind)
  } catch {
    /* storage unavailable or full: the broadcast above is what there is */
  }
}

/** Test helper. */
export function resetWipeListeningForTests(): void {
  wipeChannel?.close();
  wipeChannel = null;
  if (wipeStorageListener) window.removeEventListener('storage', wipeStorageListener);
  wipeStorageListener = null;
  wipeListening = false;
  wiped = false;
  wipeHooks.clear();
}
