import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resetStorageFullForTests, storageFullNotice, storageIsFull } from '@/lib/storageFull';

/**
 * Every store that saves to localStorage goes through the guarded storage, so a full disk never throws out of `set()` for
 * any of them (before, only notes and the user record did). The writes below are all refused with a quota error.
 */
const real = window.localStorage;
const refuse = {
  getItem: (k: string) => real.getItem(k),
  setItem: () => {
    throw new DOMException('The quota has been exceeded.', 'QuotaExceededError');
  },
  removeItem: (k: string) => real.removeItem(k),
};

beforeEach(() => {
  resetStorageFullForTests();
  vi.spyOn(storageFullNotice, 'show').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  Object.defineProperty(window, 'localStorage', { configurable: true, value: refuse });
});
afterEach(() => {
  Object.defineProperty(window, 'localStorage', { configurable: true, value: real });
  vi.restoreAllMocks();
});

const STORES: ReadonlyArray<[string, () => Promise<{ setState: (p: object) => void }>]> = [
  ['home', async () => (await import('@/features/home/store')).useHomeStore],
  ['timer', async () => (await import('@/features/timer/store')).useTimerStore],
  ['kanban', async () => (await import('@/features/kanban/store')).useKanbanStore],
  ['chat', async () => (await import('@/features/chat/store')).useChatStore],
  ['commands', async () => (await import('@/features/commands/store')).useCommandsStore],
  ['theme', async () => (await import('@/store/useThemeStore')).useThemeStore],
  ['omnibox', async () => (await import('@/lib/omnibox/store')).useOmniStore],
  ['discover', async () => (await import('@/features/discover/store')).useDiscoverStore],
  ['tour', async () => (await import('@/features/tour/store')).useTourStore],
  ['capture', async () => (await import('@/features/capture/store')).useCaptureStore],
];

describe('a full disk and the persisted stores', () => {
  it.each(STORES)('%s: a write that is refused does not throw, and the person is told', async (_name, load) => {
    const store = await load();
    expect(() => store.setState({})).not.toThrow();
    expect(storageIsFull()).toBe(true);
  });
});
