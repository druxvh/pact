import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AREA_BY_KEY } from '@/lib/backup/areas';

/** A fresh copy of the store, as after a reload (it reads localStorage while it is created). */
async function loadStore() {
  vi.resetModules();
  return (await import('./useSettingsStore')).useSettingsStore;
}

const stored = (state: Record<string, unknown>) => localStorage.setItem('pact-settings', JSON.stringify({ state, version: 1 }));
const persisted = () => (JSON.parse(localStorage.getItem('pact-settings') ?? '{}') as { state?: Record<string, unknown> }).state ?? {};

describe('auto-hide sidebar and top bar', () => {
  beforeEach(() => localStorage.clear());

  it('are off by default, so nobody loses the navigation without asking', async () => {
    const s = (await loadStore()).getState();
    expect(s.autoHideSidebar).toBe(false);
    expect(s.autoHideTopBar).toBe(false);
  });

  it('each switch is its own setting and does not touch the other preferences', async () => {
    const store = await loadStore();
    const before = { ...store.getState() };
    store.getState().set('autoHideSidebar', true);
    expect(store.getState()).toMatchObject({ autoHideSidebar: true, autoHideTopBar: false, clock: before.clock, sounds: before.sounds, motion: before.motion });
    store.getState().set('autoHideTopBar', true);
    store.getState().set('autoHideSidebar', false);
    expect(store.getState()).toMatchObject({ autoHideSidebar: false, autoHideTopBar: true });
  });

  it('are saved, and still on after a reload', async () => {
    const first = await loadStore();
    first.getState().set('autoHideTopBar', true);
    expect(persisted()).toMatchObject({ autoHideSidebar: false, autoHideTopBar: true });
    const reloaded = (await loadStore()).getState();
    expect(reloaded.autoHideTopBar).toBe(true);
    expect(reloaded.autoHideSidebar).toBe(false);
  });

  it('an install from before they existed starts with both off and keeps what it had', async () => {
    stored({ clock: '24h', sounds: false, motion: 'reduced' });
    const s = (await loadStore()).getState();
    expect(s).toMatchObject({ clock: '24h', sounds: false, motion: 'reduced', autoHideSidebar: false, autoHideTopBar: false });
  });

  it('anything that is not exactly true counts as off (a bad value can never hide the navigation)', async () => {
    stored({ autoHideSidebar: 'yes', autoHideTopBar: 1 });
    const s = (await loadStore()).getState();
    expect(s.autoHideSidebar).toBe(false);
    expect(s.autoHideTopBar).toBe(false);
    stored({ autoHideSidebar: true, autoHideTopBar: null });
    const t = (await loadStore()).getState();
    expect(t.autoHideSidebar).toBe(true);
    expect(t.autoHideTopBar).toBe(false);
  });

  it('are part of the Preferences backup: a boolean is restored, anything else is dropped', () => {
    const area = AREA_BY_KEY['pact-settings'];
    const counter = { dropped: 0 } as never;
    expect(area?.parse({ autoHideSidebar: true, autoHideTopBar: false }, true, counter)).toMatchObject({ autoHideSidebar: true, autoHideTopBar: false });
    const bad = area?.parse({ autoHideSidebar: 'yes', autoHideTopBar: 1 }, true, counter);
    expect(bad).not.toHaveProperty('autoHideSidebar');
    expect(bad).not.toHaveProperty('autoHideTopBar');
  });
});
