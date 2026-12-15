import { afterEach, describe, expect, it } from 'vitest';
import { keepAnalyticsOff } from './areas';
import { prepareBundle } from './prepare';
import type { Bundle } from './types';

const NOW = '2026-11-20T12:00:00.000Z';
const KEY = 'pact-settings';
const env = (state: unknown) => JSON.stringify({ state, version: 1 });
const bundle = (state: unknown): Bundle => ({ exportedAt: NOW, appVersion: 't', account: null, data: { [KEY]: env(state) }, wallpaper: null });
const restored = (state: unknown) => (prepareBundle(bundle(state), NOW).areas[0]?.state ?? {}) as Record<string, unknown>;

afterEach(() => localStorage.removeItem(KEY));

describe('restoring a backup and anonymous usage counting', () => {
  it('can carry "don\'t count me" to another install', () => {
    expect(restored({ clock: '24h', analytics: false }).analytics).toBe(false);
  });

  it('never switches counting back on for an install that has it off — whatever the file says', () => {
    localStorage.setItem(KEY, env({ analytics: false }));
    expect(restored({ analytics: true }).analytics).toBe(false);
    // a file made before the setting existed would otherwise fall back to the default (on)
    expect(restored({ clock: '12h' }).analytics).toBe(false);
  });

  it('leaves the file alone when this install has it on, or has never said', () => {
    expect(restored({ analytics: true }).analytics).toBe(true);
    localStorage.setItem(KEY, env({ analytics: true }));
    expect(restored({ analytics: true }).analytics).toBe(true);
    expect('analytics' in restored({ clock: '12h' })).toBe(false);
  });

  it('copes with unreadable local storage', () => {
    localStorage.setItem(KEY, '{not json');
    expect(keepAnalyticsOff({ analytics: true })).toEqual({ analytics: true });
    localStorage.setItem(KEY, 'null');
    expect(keepAnalyticsOff({ analytics: true })).toEqual({ analytics: true });
  });
});
