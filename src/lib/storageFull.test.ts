import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  guardedStorage,
  isQuotaError,
  reportStorageFull,
  reportStorageOk,
  resetStorageFullForTests,
  storageFullNotice,
  storageIsFull,
  useStorageFull,
} from '@/lib/storageFull';

const full = () => new DOMException('The quota has been exceeded.', 'QuotaExceededError');
let shown: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  resetStorageFullForTests();
  shown = vi.spyOn(storageFullNotice, 'show').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  roomAgain();
  vi.restoreAllMocks();
});

const real = window.localStorage;
/** `window.localStorage` that refuses every write (reads and removals work), until `restore()`. */
const failWith = (make: () => Error) => {
  const fake = {
    getItem: (k: string) => real.getItem(k),
    setItem: () => {
      throw make();
    },
    removeItem: (k: string) => real.removeItem(k),
  };
  Object.defineProperty(window, 'localStorage', { configurable: true, value: fake });
  return { restore: () => Object.defineProperty(window, 'localStorage', { configurable: true, value: real }) };
};
let disk: { restore: () => void } | null = null;
const diskFull = () => {
  disk?.restore();
  disk = failWith(full);
};
const roomAgain = () => {
  disk?.restore();
  disk = null;
};

describe('isQuotaError', () => {
  it('knows every browser’s way of saying "no room"', () => {
    expect(isQuotaError(new DOMException('x', 'QuotaExceededError'))).toBe(true);
    expect(isQuotaError({ name: 'NS_ERROR_DOM_QUOTA_REACHED' })).toBe(true); // Firefox
    expect(isQuotaError({ code: 22 })).toBe(true);
    expect(isQuotaError({ code: 1014 })).toBe(true);
    expect(isQuotaError(new Error('The quota has been exceeded'))).toBe(true);
  });
  it('does not take other failures for it', () => {
    expect(isQuotaError(new Error('SecurityError: denied'))).toBe(false);
    expect(isQuotaError(null)).toBe(false);
    expect(isQuotaError('quota')).toBe(false);
    expect(isQuotaError(new TypeError('x'))).toBe(false);
  });
});

describe('guardedStorage', () => {
  it('writes normally, and says nothing', () => {
    guardedStorage.setItem('k', 'v');
    expect(localStorage.getItem('k')).toBe('v');
    expect(guardedStorage.getItem('k')).toBe('v');
    expect(storageIsFull()).toBe(false);
    expect(shown).not.toHaveBeenCalled();
  });

  it('a full disk does not throw (so typing is never interrupted), and the person is told once however many writes fail', () => {
    diskFull();
    expect(() => guardedStorage.setItem('pact-notes', '{}')).not.toThrow();
    expect(() => guardedStorage.setItem('pact-notes', '{"more":1}')).not.toThrow();
    expect(() => guardedStorage.setItem('pact-user', '{}')).not.toThrow(); // a second key: still the same notice
    expect(shown).toHaveBeenCalledTimes(1);
    expect(useStorageFull.getState().keys.sort()).toEqual(['pact-notes', 'pact-user']);
    expect(storageIsFull()).toBe(true);
  });

  it('is told again only after a write has worked in between', () => {
    diskFull();
    guardedStorage.setItem('pact-notes', 'a');
    expect(shown).toHaveBeenCalledTimes(1);
    roomAgain(); // room again (the person deleted something)
    guardedStorage.setItem('pact-notes', 'b');
    expect(storageIsFull()).toBe(false);
    diskFull(); // …and full once more
    guardedStorage.setItem('pact-notes', 'c');
    expect(shown).toHaveBeenCalledTimes(2);
  });

  it('any other error is still an error', () => {
    disk = failWith(() => new Error('SecurityError'));
    expect(() => guardedStorage.setItem('k', 'v')).toThrow('SecurityError');
    expect(storageIsFull()).toBe(false);
  });

  it('reportStorageFull / reportStorageOk track keys independently', () => {
    reportStorageFull('a');
    reportStorageFull('b');
    reportStorageOk('a');
    expect(useStorageFull.getState().keys).toEqual(['b']);
    expect(shown).toHaveBeenCalledTimes(1);
  });
});

describe('the notes store on a full disk', () => {
  it('keeps the edit in memory, does not throw out of the action, and tells the person', async () => {
    vi.resetModules();
    const { useNotesStore } = await import('@/features/notes/store');
    const storage = await import('@/lib/storageFull');
    const spy = vi.spyOn(storage.storageFullNotice, 'show').mockImplementation(() => {});
    diskFull();
    let id = '';
    expect(() => {
      id = useNotesStore.getState().addNote({ title: 'typed on a full disk', body: 'still here' });
    }).not.toThrow();
    expect(useNotesStore.getState().notes.find((n) => n.id === id)?.body).toBe('still here');
    useNotesStore.getState().updateNote(id, { body: 'still here, and more' });
    expect(useNotesStore.getState().notes.find((n) => n.id === id)?.body).toBe('still here, and more');
    expect(spy).toHaveBeenCalledTimes(1);
    expect(storage.storageIsFull()).toBe(true);
  });
});
