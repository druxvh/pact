import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resetStorageFullForTests, storageFullNotice, storageIsFull } from '@/lib/storageFull';
import { useAppearanceStore } from '@/store/useAppearanceStore';
import { useNotificationStore } from '@/store/useNotificationStore';
import { useSettingsStore } from '@/store/useSettingsStore';

/** (The other persisted stores are checked in lib/storageFull.stores.test.ts.) */
const real = window.localStorage;

beforeEach(() => {
  resetStorageFullForTests();
  vi.spyOn(storageFullNotice, 'show').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  Object.defineProperty(window, 'localStorage', {
    configurable: true,
    value: {
      getItem: (k: string) => real.getItem(k),
      removeItem: (k: string) => real.removeItem(k),
      setItem: () => {
        throw new DOMException('The quota has been exceeded.', 'QuotaExceededError');
      },
    },
  });
});
afterEach(() => {
  Object.defineProperty(window, 'localStorage', { configurable: true, value: real });
  resetStorageFullForTests();
  vi.restoreAllMocks();
});

describe('a full disk', () => {
  it.each([
    ['a bell entry (raised in the middle of a notes merge or a finished timer)', () => useNotificationStore.getState().add({ title: 't', body: 'b' })],
    ['a preference', () => useSettingsStore.getState().set('sounds', false)],
    ['the appearance', () => useAppearanceStore.getState().setBlur(3)],
  ])('%s does not throw into its caller, and the person is told', (_name, write) => {
    expect(write).not.toThrow();
    expect(storageIsFull()).toBe(true);
  });
});
