import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import {
  announceDeviceWipe,
  deviceWipe,
  freezePersistence,
  handleDeviceWiped,
  onDeviceWiped,
  persistenceFrozen,
  resetPersistenceForTests,
  resetWipeListeningForTests,
  syncAcrossTabs,
} from '@/lib/persist';

const make = (name: string) => {
  const useStore = create<{ n: number; set: (n: number) => void }>()(persist((set) => ({ n: 0, set: (n) => set({ n }) }), { name, version: 1 }));
  syncAcrossTabs(name, useStore);
  return useStore;
};

describe('freezePersistence', () => {
  beforeEach(() => resetPersistenceForTests());

  it('stops every registered store from writing, so stale in-memory data can’t be written back before a reload', () => {
    const a = make('t-a');
    const b = make('t-b');
    a.getState().set(1);
    b.getState().set(1);
    expect(JSON.parse(localStorage.getItem('t-a') as string).state.n).toBe(1);

    freezePersistence();
    expect(persistenceFrozen()).toBe(true);
    // something else (a restore, an account switch) rewrites the data…
    localStorage.setItem('t-a', JSON.stringify({ state: { n: 99 }, version: 1 }));
    // …and the old in-memory store changing must not clobber it
    a.getState().set(2);
    b.getState().set(2);
    expect(JSON.parse(localStorage.getItem('t-a') as string).state.n).toBe(99);
    expect(JSON.parse(localStorage.getItem('t-b') as string).state.n).toBe(1);
    expect(a.getState().n).toBe(2); // memory still works — only the writes are cut
  });

  it('stops following other tabs’ writes while frozen', () => {
    const a = make('t-c');
    freezePersistence();
    localStorage.setItem('t-c', JSON.stringify({ state: { n: 5 }, version: 1 }));
    window.dispatchEvent(new StorageEvent('storage', { key: 't-c', storageArea: window.localStorage }));
    expect(a.getState().n).toBe(0);
  });
});

describe('another tab signed out or erased everything', () => {
  const realReload = deviceWipe.reload;
  beforeEach(() => {
    resetPersistenceForTests();
    resetWipeListeningForTests();
    deviceWipe.reload = vi.fn();
  });
  afterEach(() => {
    deviceWipe.reload = realReload;
    resetWipeListeningForTests();
  });
  const fire = (key: string, newValue: string | null) => window.dispatchEvent(new StorageEvent('storage', { key, newValue, storageArea: window.localStorage }));
  const later = (ms = 30) => new Promise((r) => setTimeout(r, ms));

  it('freezes this tab (nothing is written back) and reloads it', () => {
    const notes = make('t-wiped');
    notes.getState().set(7);
    handleDeviceWiped();
    expect(persistenceFrozen()).toBe(true);
    expect(deviceWipe.reload).toHaveBeenCalledOnce();
    // the other tab removed the data; this tab's old copy must not reappear
    localStorage.removeItem('t-wiped');
    window.dispatchEvent(new StorageEvent('storage', { key: 't-wiped', newValue: null, storageArea: window.localStorage }));
    notes.getState().set(8);
    expect(localStorage.getItem('t-wiped')).toBeNull();
  });

  it('runs the hooks first (the sync engine stops), and a failing hook cannot keep the page from reloading', () => {
    const order: string[] = [];
    onDeviceWiped(() => order.push('first'));
    onDeviceWiped(() => {
      throw new Error('boom');
    });
    onDeviceWiped(() => order.push('third'));
    (deviceWipe.reload as ReturnType<typeof vi.fn>).mockImplementation(() => order.push('reload'));
    handleDeviceWiped();
    expect(order).toEqual(['first', 'third', 'reload']);
  });

  it('hears the localStorage announcement of another tab (where BroadcastChannel is not available)', () => {
    make('t-listen'); // (registering a store starts listening)
    fire('pact-device-wiped', 'some-other-tab:1700000000000');
    expect(deviceWipe.reload).toHaveBeenCalledOnce();
    expect(persistenceFrozen()).toBe(true);
  });

  it('ignores the removal of that key (the announcer removes it right after setting it) and other keys', () => {
    make('t-listen2');
    fire('pact-device-wiped', null);
    fire('something-else', 'some-other-tab:1');
    expect(deviceWipe.reload).not.toHaveBeenCalled();
    expect(persistenceFrozen()).toBe(false);
  });

  it('a tab never reacts to its own announcement, and leaves nothing behind in storage', async () => {
    make('t-own');
    announceDeviceWipe();
    await later();
    expect(deviceWipe.reload).not.toHaveBeenCalled();
    expect(persistenceFrozen()).toBe(false);
    expect(localStorage.getItem('pact-device-wiped')).toBeNull();
  });

  it('reaches ANOTHER tab through BroadcastChannel', async () => {
    make('t-bc');
    // (a second page: its own announcement, heard by the first)
    const other = new BroadcastChannel('pact-device-wiped');
    other.postMessage({ from: 'another-tab' });
    await vi.waitFor(() => expect(deviceWipe.reload).toHaveBeenCalledOnce());
    other.close();
  });

  it('end to end: a second page announces after wiping, the first one stops writing and reloads', async () => {
    const reloadsHere = vi.fn();
    deviceWipe.reload = reloadsHere;
    const notes = make('t-e2e');
    notes.getState().set(3);
    vi.resetModules();
    const signedOutTab = await import('@/lib/persist'); // a second copy of the module = a second tab (its own tab id)
    signedOutTab.deviceWipe.reload = vi.fn();
    localStorage.removeItem('t-e2e'); // the tab that signs out wipes the data…
    signedOutTab.announceDeviceWipe(); // …and then says so
    await vi.waitFor(() => expect(reloadsHere).toHaveBeenCalledOnce());
    notes.getState().set(4); // the stale tab can no longer write its copy back
    expect(localStorage.getItem('t-e2e')).toBeNull();
    expect(signedOutTab.deviceWipe.reload).not.toHaveBeenCalled(); // (the announcing tab reloads itself on its own terms)
    signedOutTab.resetWipeListeningForTests();
  });
});
