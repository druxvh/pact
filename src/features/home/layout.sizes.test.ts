import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_LAYOUT, PRESETS, presetLayout, presetOf, sanitizeLayout, selectClockSize, selectSearchSize, useHomeLayoutStore } from './layout';

const KEY = 'pact-home-layout';
const env = (state: unknown, version: number) => JSON.stringify({ state, version });
const stored = () => JSON.parse(localStorage.getItem(KEY) ?? 'null') as { state: Record<string, unknown>; version: number } | null;
const s = () => useHomeLayoutStore.getState();

/** A fresh copy of the module, so it reads whatever is in localStorage now (what opening a new tab does). */
async function boot() {
  vi.resetModules();
  return (await import('./layout')).useHomeLayoutStore;
}

/** What the build before sizes wrote: no `clockSize`, no `searchSize`, persist version 1. */
const V1_LAYOUT = {
  clockStyle: 'analog',
  showSeconds: true,
  showDate: false,
  showSearch: false,
  showShortcuts: false,
  showHints: false,
  widgets: ['quote'],
};

beforeEach(() => {
  localStorage.clear();
  s().resetLayout();
});

describe('the two sizes in the Home layout store', () => {
  it('start at Medium, and there is a selector for each', () => {
    expect(s().clockSize).toBe('md');
    expect(s().searchSize).toBe('md');
    expect(selectClockSize(s())).toBe('md');
    expect(selectSearchSize(s())).toBe('md');
  });

  it('are two separate choices', () => {
    s().setClockSize('lg');
    expect([s().clockSize, s().searchSize]).toEqual(['lg', 'md']);
    s().setSearchSize('sm');
    expect([s().clockSize, s().searchSize]).toEqual(['lg', 'sm']);
    s().setClockSize('sm');
    expect([s().clockSize, s().searchSize]).toEqual(['sm', 'sm']);
  });

  it('refuse anything that is not a size (a bad call becomes Medium, never a broken page)', () => {
    s().setClockSize('lg');
    s().setClockSize('huge' as never);
    expect(s().clockSize).toBe('md');
    s().setSearchSize(7 as never);
    expect(s().searchSize).toBe('md');
  });

  it('are not part of a layout: no preset carries one, and a layout never comes back with one', () => {
    for (const p of PRESETS) {
      expect(Object.keys(p.layout).sort(), p.id).toEqual(['clockStyle', 'showDate', 'showHints', 'showSearch', 'showSeconds', 'showShortcuts', 'widgets']);
      expect(Object.keys(sanitizeLayout({ ...p.layout, clockSize: 'lg', searchSize: 'sm' })).sort(), p.id).toEqual(Object.keys(p.layout).sort());
    }
  });
});

describe('layouts and sizes do not touch each other', () => {
  it('picking a layout keeps the person’s sizes, whichever layout it is', () => {
    s().setClockSize('lg');
    s().setSearchSize('sm');
    for (const p of PRESETS) {
      s().applyPreset(p.id);
      expect(s().layout, p.id).toEqual(p.layout);
      expect([s().clockSize, s().searchSize], p.id).toEqual(['lg', 'sm']);
    }
  });

  it('"which layout is this?" ignores the sizes: a Large clock on Classic is still Classic', () => {
    s().applyPreset('classic');
    expect(presetOf(s().layout)).toBe('classic');
    s().setClockSize('lg');
    s().setSearchSize('lg');
    expect(presetOf(s().layout)).toBe('classic');
    for (const p of PRESETS) {
      s().applyPreset(p.id);
      expect(presetOf(s().layout), p.id).toBe(p.id);
    }
  });

  it('tweaking the layout does not move a size, and a size does not turn a layout into "custom"', () => {
    s().setSearchSize('lg');
    s().setLayout({ showSeconds: true });
    expect(presetOf(s().layout)).toBe('custom');
    expect(s().searchSize).toBe('lg');
    s().setLayout({ showSeconds: false });
    expect(presetOf(s().layout)).toBe('classic');
  });

  it('Reset on the Home section is back to Classic at Medium sizes', () => {
    s().applyPreset('zen');
    s().setClockSize('lg');
    s().setSearchSize('sm');
    s().resetLayout();
    expect(s().layout).toEqual(DEFAULT_LAYOUT);
    expect(presetOf(s().layout)).toBe('classic');
    expect([s().clockSize, s().searchSize]).toEqual(['md', 'md']);
  });

  it('a layout copy never aliases the preset (so a size change cannot reach it either)', () => {
    s().setClockSize('lg');
    expect(presetLayout('classic')).toEqual(DEFAULT_LAYOUT);
  });
});

describe('what is saved', () => {
  it('is written with the layout, as persist version 2', () => {
    s().setClockSize('lg');
    s().setSearchSize('sm');
    const saved = stored();
    expect(saved?.version).toBe(2);
    expect(saved?.state.clockSize).toBe('lg');
    expect(saved?.state.searchSize).toBe('sm');
    // exactly these (anything else persisted by this store must also be in its backup area — areas.test.ts checks that)
    expect(Object.keys(saved?.state ?? {}).sort()).toEqual(['clockSize', 'countdown', 'draft', 'layout', 'searchSize']);
  });

  it('opens as saved on the next tab', async () => {
    localStorage.setItem(KEY, env({ layout: V1_LAYOUT, clockSize: 'lg', searchSize: 'sm', countdown: { title: '', date: null }, draft: '' }, 2));
    const store = await boot();
    expect([store.getState().clockSize, store.getState().searchSize]).toEqual(['lg', 'sm']);
    expect(store.getState().layout).toEqual(V1_LAYOUT);
  });

  it('a layout saved before sizes existed (persist version 1) opens at Medium, with nothing else changed — not thrown away', async () => {
    localStorage.setItem(KEY, env({ layout: V1_LAYOUT, countdown: { title: 'Launch', date: '2026-12-25' }, draft: 'half a thought' }, 1));
    const store = await boot();
    const st = store.getState();
    expect([st.clockSize, st.searchSize]).toEqual(['md', 'md']);
    expect(st.layout).toEqual(V1_LAYOUT);
    expect(st.countdown).toEqual({ title: 'Launch', date: '2026-12-25' });
    expect(st.draft).toBe('half a thought');
    // and it is saved again in the new shape
    expect(stored()?.version).toBe(2);
    expect(stored()?.state.clockSize).toBe('md');
  });

  it('a stored size that is not one of the three opens as Medium, and a good one next to it is kept', async () => {
    for (const bad of ['huge', 'LG', 3, null, {}, ['lg']]) {
      localStorage.setItem(KEY, env({ layout: V1_LAYOUT, clockSize: bad, searchSize: 'lg' }, 2));
      const st = (await boot()).getState();
      expect(st.clockSize, JSON.stringify(bad)).toBe('md');
      expect(st.searchSize).toBe('lg');
    }
  });

  it('nothing stored at all is Medium and Classic', async () => {
    const st = (await boot()).getState();
    expect([st.clockSize, st.searchSize]).toEqual(['md', 'md']);
    expect(st.layout).toEqual(DEFAULT_LAYOUT);
  });

  it('a state from a build newer than this one is still opened (sizes it does not know become Medium)', async () => {
    localStorage.setItem(KEY, env({ layout: V1_LAYOUT, clockSize: 'xl', searchSize: 'lg' }, 3));
    const st = (await boot()).getState();
    expect([st.clockSize, st.searchSize]).toEqual(['md', 'lg']);
    expect(st.layout).toEqual(V1_LAYOUT);
  });

  it('another tab choosing a size reaches this one', async () => {
    const store = await boot();
    expect(store.getState().clockSize).toBe('md');
    localStorage.setItem(KEY, env({ layout: DEFAULT_LAYOUT, clockSize: 'lg', searchSize: 'lg', countdown: { title: '', date: null }, draft: '' }, 2));
    window.dispatchEvent(new StorageEvent('storage', { key: KEY, storageArea: localStorage }));
    await vi.waitFor(() => expect(store.getState().clockSize).toBe('lg'));
    expect(store.getState().searchSize).toBe('lg');
  });
});
