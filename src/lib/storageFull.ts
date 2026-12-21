/**
 * What happens when this browser has no room left to save something.
 *
 * pact keeps its data in `localStorage`, which a browser caps at a few megabytes for the whole page (the extension's `unlimitedStorage`
 * permission does not lift it for `localStorage`; only IndexedDB / `chrome.storage` get that). The notes alone may be allowed 30 MB in
 * an account. When a write fails, zustand's `persist` used to let the `QuotaExceededError` escape from `set()` — an uncaught error in
 * the middle of typing — while the edit stayed only in memory and was gone after a reload, with nothing said.
 *
 * `guardedStorage` is `localStorage` that never throws for a full disk. The write is dropped on purpose (the edit is still in memory, and a
 * signed-in person's notes keep uploading from there), the person is told ONCE — a toast with a way to export a backup, and a standing mark
 * (`useStorageFull`, shown by the sync badge) — and told again only after a write has worked again. Any other error is still thrown.
 */
import { create } from 'zustand';
import { createJSONStorage } from 'zustand/middleware';
import { notify } from '@/lib/toast';

/** A write that failed for want of room (Chrome and Safari: `QuotaExceededError`, Firefox: `NS_ERROR_DOM_QUOTA_REACHED`, legacy code 22 / 1014). */
export function isQuotaError(e: unknown): boolean {
  if (!e || typeof e !== 'object') return false;
  const x = e as { name?: unknown; code?: unknown; message?: unknown };
  return (
    x.name === 'QuotaExceededError' ||
    x.name === 'NS_ERROR_DOM_QUOTA_REACHED' ||
    x.code === 22 ||
    x.code === 1014 ||
    (typeof x.message === 'string' && /quota|exceeded the storage|storage is full/i.test(x.message))
  );
}

/** Which keys could not be written just now (empty = everything saves). */
export const useStorageFull = create<{ keys: string[] }>(() => ({ keys: [] }));

export const storageIsFull = (): boolean => useStorageFull.getState().keys.length > 0;

export const STORAGE_FULL_TITLE = 'This device’s storage is full';
export const STORAGE_FULL_BODY =
  'Your latest changes are on screen but can’t be saved here. Export a backup, then delete notes or other things you no longer need. If you’re signed in, your notes keep syncing to your account while this tab stays open.';

/** Swappable so a test can watch what the person is told. */
export const storageFullNotice = {
  show: (): void => {
    notify.action(STORAGE_FULL_TITLE, 'Export backup', () => void import('@/lib/backup').then((m) => m.exportBackupFile()), STORAGE_FULL_BODY);
  },
};

/** A write to `key` failed for want of room. Tells the person once, until some write has worked again. */
export function reportStorageFull(key: string): void {
  const { keys } = useStorageFull.getState();
  if (keys.includes(key)) return;
  useStorageFull.setState({ keys: [...keys, key] });
  if (keys.length === 0) storageFullNotice.show();
  console.warn(`[pact] couldn’t save “${key}”: this browser’s storage is full. The change is kept in memory only.`);
}

/** A write to `key` worked: it isn't stuck any more. */
export function reportStorageOk(key: string): void {
  const { keys } = useStorageFull.getState();
  if (keys.includes(key)) useStorageFull.setState({ keys: keys.filter((k) => k !== key) });
}

/** Test helper. */
export function resetStorageFullForTests(): void {
  useStorageFull.setState({ keys: [] });
}

/** `localStorage` whose `setItem` swallows (and reports) a full disk. Reads and removals are unchanged. */
export const guardedStorage = {
  getItem: (key: string): string | null => window.localStorage.getItem(key),
  setItem: (key: string, value: string): void => {
    try {
      window.localStorage.setItem(key, value);
      reportStorageOk(key);
    } catch (e) {
      if (!isQuotaError(e)) throw e;
      reportStorageFull(key);
    }
  },
  removeItem: (key: string): void => window.localStorage.removeItem(key),
};

/** For a zustand `persist({ storage })` option. */
export const safeJSONStorage = <S>() => createJSONStorage<S>(() => guardedStorage);
