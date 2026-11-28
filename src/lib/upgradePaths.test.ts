/**
 * Upgrading from the build before this one: what that build wrote to localStorage (and into a backup file) must open in this build
 * without errors, with sane defaults for everything new and with the migrations applied. The payloads below are the shapes the
 * previous builds persisted (ea2e591: appearance v3, settings v1, party v1 with a typed name, discover v1 with no language, a layout from
 * before Now playing; 52982cb: appearance v4 with the since-retired Stoic / Terminal styles; the build after it: appearance v4 with the
 * since-retired Kailash style and no style tone).
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { prepareBundle } from '@/lib/backup/prepare';
import type { Bundle } from '@/lib/backup/types';

const env = (state: unknown, version: number) => JSON.stringify({ state, version });
const seed = (key: string, state: unknown, version: number) => localStorage.setItem(key, env(state, version));

const PREVIOUS: Record<string, string> = {
  'pact-appearance': env(
    {
      accent: { kind: 'preset', id: 'blue' },
      font: 'inter',
      monoFont: 'jetbrains-mono',
      radius: 'lg',
      wallpaper: { kind: 'none' },
      dim: { light: 5, dark: 9 },
      blur: 0,
      imageLuminance: null,
    },
    3,
  ),
  'pact-settings': env({ clock: '24h', weekStart: 1, compact: false, showTopSites: true, sounds: true, motion: 'system' }, 1),
  'pact-party': env({ name: 'Ada', recent: [{ code: 'amber-lofi-k7q2x9dm', at: 1 }, { code: '!!', at: 2 }, 7] }, 1),
  'pact-discover': env(
    {
      followedSources: ['bbc-news', 'gone-from-the-catalog'],
      followedTopics: ['tech'],
      customFeeds: [],
      hiddenSources: [],
      saved: [],
      read: [],
      density: 'list',
      topic: 'foryou',
    },
    1,
  ),
  'pact-home-layout': env(
    {
      layout: {
        clockStyle: 'digital',
        showSeconds: false,
        showDate: true,
        showSearch: true,
        showShortcuts: true,
        showHints: false,
        widgets: ['mainFocus', 'today', 'focus', 'quote'],
      },
      countdown: { title: '', date: null },
      draft: 'half a thought',
    },
    1,
  ),
};

async function boot() {
  vi.resetModules();
  const [appearance, settings, party, discover, layout] = await Promise.all([
    import('@/store/useAppearanceStore'),
    import('@/store/useSettingsStore'),
    import('@/features/party/store'),
    import('@/features/discover/store'),
    import('@/features/home/layout'),
  ]);
  return {
    appearance: appearance.useAppearanceStore.getState(),
    settings: settings.useSettingsStore.getState(),
    party: party.usePartyStore.getState(),
    discover: discover.useDiscoverStore.getState(),
    layout: layout.useHomeLayoutStore.getState(),
    presetOf: layout.presetOf,
  };
}

describe('opening what the previous build stored', () => {
  beforeEach(() => {
    localStorage.clear();
    for (const [k, v] of Object.entries(PREVIOUS)) localStorage.setItem(k, v);
  });

  it('every store opens, keeps the person’s choices and defaults what is new', async () => {
    const s = await boot();
    // appearance v3: everything kept; style and the search bar effect did not exist (stock look, no effect)
    expect(s.appearance.accent).toEqual({ kind: 'preset', id: 'blue' });
    expect(s.appearance.font).toBe('inter');
    expect(s.appearance.radius).toBe('lg');
    expect(s.appearance.dim).toEqual({ light: 5, dark: 9 });
    expect(s.appearance.style).toBe('default');
    expect(s.appearance.omniEffect).toBe('none');
    expect(s.appearance.styleWallpaper).toBe(true);
    // settings v1: kept; analytics counting is on unless it was switched off, the rail and top bar stay visible, Activity follows the layout
    expect(s.settings.clock).toBe('24h');
    expect(s.settings.analytics).toBe(true);
    expect(s.settings.autoHideSidebar).toBe(false);
    expect(s.settings.autoHideTopBar).toBe(false);
    expect(s.settings.activityFeed).toBe('auto');
    // party v1: the typed name is gone (a party uses the account's name), rooms are cleaned
    expect(s.party).not.toHaveProperty('name');
    expect(s.party.recent.map((r) => r.code)).toEqual(['amber-lofi-k7q2x9dm']);
    // discover v1: no language yet = all; sources the catalog no longer has are forgotten
    expect(s.discover.language).toBe('all');
    expect(s.discover.density).toBe('list');
    expect(s.discover.followedSources).not.toContain('gone-from-the-catalog');
    // layout from before Now playing: still the Dashboard preset, widgets untouched (Now playing is opt-in), the draft survives
    expect(s.layout.layout.widgets).toEqual(['mainFocus', 'today', 'focus', 'quote']);
    expect(s.presetOf(s.layout.layout)).toBe('dashboard');
    expect(s.layout.draft).toBe('half a thought');
    // …and from before sizes: the clock and the search box open at Medium, which is exactly how that build drew them
    expect([s.layout.clockSize, s.layout.searchSize]).toEqual(['md', 'md']);
  });

  it('an install that switched counting off stays off', async () => {
    seed('pact-settings', { analytics: false, clock: 'auto' }, 1);
    expect((await boot()).settings.analytics).toBe(false);
  });
});

describe('opening what the build before the Stoic / Terminal retirement stored (appearance v4)', () => {
  beforeEach(() => localStorage.clear());

  it('Terminal becomes Dusk with Dusk’s own look and the same session keeps working', async () => {
    seed('pact-appearance', { style: 'terminal', accent: { kind: 'custom', hex: '#33ff33' }, font: 'jetbrains-mono', radius: 'none', omniEffect: 'matrix' }, 4);
    const s = await boot();
    expect(s.appearance.style).toBe('dusk');
    expect(s.appearance.accent).not.toEqual({ kind: 'custom', hex: '#33ff33' });
    expect(s.appearance.omniEffect).toBe('matrix');
  });
});

describe('opening what the build before the Kailash retirement and the style tones stored (appearance v4)', () => {
  beforeEach(() => localStorage.clear());

  it('Kailash becomes Stark with Stark’s own look (ink, Inter, square corners), keeps what is not the style’s, and has no wallpaper or tone', async () => {
    seed(
      'pact-appearance',
      {
        style: 'kailash',
        accent: { kind: 'custom', hex: '#5565D6' },
        font: 'manrope',
        monoFont: 'geist-mono',
        radius: 'sm',
        omniEffect: 'aurora',
        styleWallpaper: true,
        plate: '',
        wallpaper: { kind: 'none' },
        dim: { light: 12, dark: 20 },
      },
      4,
    );
    const s = (await boot()).appearance;
    expect(s.style).toBe('stark');
    expect(s.accent).toEqual({ kind: 'preset', id: 'graphite' });
    expect(s.font).toBe('inter');
    expect(s.radius).toBe('none');
    expect(s.styleTone).toBe('');
    expect(s.omniEffect).toBe('aurora');
    expect(s.dim).toEqual({ light: 12, dark: 20 });
  });

  it('an Ultramarine from before tones is the Blue it always was, with everything else as it was left', async () => {
    seed(
      'pact-appearance',
      { style: 'ultramarine', accent: { kind: 'custom', hex: '#3A3AFF' }, font: 'mona-sans', monoFont: 'jetbrains-mono', radius: 'none', plate: 'rose' },
      4,
    );
    const s = (await boot()).appearance;
    expect(s.style).toBe('ultramarine');
    expect(s.styleTone).toBe('blue');
    expect(s.plate).toBe('rose');
    expect(s.accent).toEqual({ kind: 'custom', hex: '#3A3AFF' });
  });
});

describe('a backup file made by the previous builds', () => {
  const NOW = '2026-11-18T12:00:00.000Z';
  const bundle = (data: Record<string, string>): Bundle => ({ exportedAt: NOW, appVersion: '0.1.0', account: null, data, wallpaper: null });

  it('reads every area without dropping anything it should keep, and drops the party name', () => {
    const p = prepareBundle(bundle(PREVIOUS), NOW);
    expect(p.rejected).toEqual([]);
    expect(p.warnings).toEqual([]);
    const byKey = Object.fromEntries(p.areas.map((a) => [a.spec.key, a]));
    expect(Object.keys(byKey).sort()).toEqual(Object.keys(PREVIOUS).sort());
    expect(byKey['pact-appearance']?.state.accent).toEqual({ kind: 'preset', id: 'blue' });
    expect(byKey['pact-appearance']?.state.dim).toEqual({ light: 5, dark: 9 });
    expect(byKey['pact-party']?.state).toEqual({});
    expect((byKey['pact-home-layout']?.state.layout as { widgets: string[] } | undefined)?.widgets).toEqual(['mainFocus', 'today', 'focus', 'quote']);
    // a layout from before sizes has none: the file gets none invented for it, and the store opens it at Medium (next test)
    expect(byKey['pact-home-layout']?.state).not.toHaveProperty('clockSize');
    expect(byKey['pact-home-layout']?.state).not.toHaveProperty('searchSize');
    expect(byKey['pact-discover']?.state.density).toBe('list');
  });

  it('a restored pre-sizes layout opens with a Medium clock and search box, like an in-place upgrade does', async () => {
    localStorage.clear();
    const p = prepareBundle(bundle({ 'pact-home-layout': PREVIOUS['pact-home-layout'] as string }), NOW);
    expect(p.areas[0]?.version).toBe(1);
    seed('pact-home-layout', p.areas[0]?.state, 1);
    const s = await boot();
    expect([s.layout.clockSize, s.layout.searchSize]).toEqual(['md', 'md']);
    expect(s.layout.layout.widgets).toEqual(['mainFocus', 'today', 'focus', 'quote']);
    expect(s.presetOf(s.layout.layout)).toBe('dashboard');
  });

  it('a backup made now (sizes chosen) restores with the sizes, and a bad size in it becomes Medium', async () => {
    localStorage.clear();
    const state = { layout: { clockStyle: 'digital', widgets: [] }, clockSize: 'lg', searchSize: 'huge', countdown: { title: '', date: null }, draft: '' };
    const p = prepareBundle(bundle({ 'pact-home-layout': env(state, 2) }), NOW);
    expect(p.areas[0]?.strict).toBe(true);
    seed('pact-home-layout', p.areas[0]?.state, 2);
    const s = await boot();
    expect([s.layout.clockSize, s.layout.searchSize]).toEqual(['lg', 'md']);
  });

  it('a Stoic, Terminal or Kailash style in a backup is kept for the store to migrate, not silently dropped', () => {
    for (const style of ['stoic', 'terminal', 'kailash']) {
      const p = prepareBundle(bundle({ 'pact-appearance': env({ style, font: 'inter' }, 4) }), NOW);
      expect(p.areas[0]?.state.style, style).toBe(style);
      expect(p.areas[0]?.dropped, style).toBe(0);
    }
    // …while a style nobody ever had is still dropped
    const bad = prepareBundle(bundle({ 'pact-appearance': env({ style: 'vaporwave' }, 4) }), NOW);
    expect(bad.areas[0]?.state).not.toHaveProperty('style');
  });

  it('a restored Stoic backup opens as Ultramarine with Ultramarine’s accent and fonts (the same as an in-place upgrade)', async () => {
    localStorage.clear();
    const p = prepareBundle(
      bundle({ 'pact-appearance': env({ style: 'stoic', accent: { kind: 'custom', hex: '#A8402A' }, font: 'source-serif-4', radius: 'none' }, 4) }),
      NOW,
    );
    seed('pact-appearance', p.areas[0]?.state, 4);
    const s = await boot();
    expect(s.appearance.style).toBe('ultramarine');
    expect(s.appearance.accent).not.toEqual({ kind: 'custom', hex: '#A8402A' });
    expect(s.appearance.font).toBe('mona-sans');
  });
});

describe('a Kailash backup restored in this build', () => {
  const NOW = '2026-11-20T12:00:00.000Z';

  it('opens as Stark, the same as an in-place upgrade does (Stark’s accent and fonts, not Kailash’s indigo and Manrope)', async () => {
    localStorage.clear();
    const p = prepareBundle(
      {
        exportedAt: NOW,
        appVersion: '0.2.0',
        account: null,
        data: { 'pact-appearance': env({ style: 'kailash', accent: { kind: 'custom', hex: '#5565D6' }, font: 'manrope', radius: 'sm' }, 4) },
        wallpaper: null,
      },
      NOW,
    );
    expect(p.areas[0]?.state.style).toBe('kailash');
    expect(p.areas[0]?.dropped).toBe(0);
    seed('pact-appearance', p.areas[0]?.state, 4);
    const s = (await boot()).appearance;
    expect(s.style).toBe('stark');
    expect(s.accent).toEqual({ kind: 'preset', id: 'graphite' });
    expect(s.font).toBe('inter');
    expect(s.radius).toBe('none');
  });

  it('a backup made with tones (v5) reads back with its tone', () => {
    const p = prepareBundle(
      {
        exportedAt: NOW,
        appVersion: '0.3.0',
        account: null,
        data: { 'pact-appearance': env({ style: 'ultramarine', styleTone: 'black' }, 5) },
        wallpaper: null,
      },
      NOW,
    );
    expect(p.areas[0]?.state).toEqual({ style: 'ultramarine', styleTone: 'black' });
    expect(p.areas[0]?.strict).toBe(true);
  });
});

describe('a video wallpaper (new in this build)', () => {
  const VIDEO = { kind: 'video', name: 'beach.mp4', v: 1700000000000, luminance: 0.4 };
  const NOW = '2026-11-20T12:00:00.000Z';

  it('opens as it was saved, with its dim, and the store does not turn it into anything else', async () => {
    localStorage.clear();
    seed('pact-appearance', { style: 'dusk', wallpaper: VIDEO, dim: { light: 45, dark: 55 }, blur: 0, imageLuminance: null }, 4);
    const s = await boot();
    expect(s.appearance.wallpaper).toEqual(VIDEO);
    expect(s.appearance.dim).toEqual({ light: 45, dark: 55 });
    expect(s.appearance.style).toBe('dusk');
  });

  it('a backup of it carries the description and no video, and reads back the same', () => {
    const p = prepareBundle(
      { exportedAt: NOW, appVersion: '0.2.0', account: null, data: { 'pact-appearance': env({ wallpaper: VIDEO }, 4) }, wallpaper: null },
      NOW,
    );
    expect(p.wallpaper).toBeNull();
    expect(p.areas[0]?.state.wallpaper).toEqual(VIDEO);
  });
});
