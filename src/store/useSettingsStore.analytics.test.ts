import { beforeEach, describe, expect, it } from 'vitest';
import { useSettingsStore } from './useSettingsStore';

beforeEach(() => localStorage.clear());

const load = async (state: unknown) => {
  localStorage.setItem('pact-settings', JSON.stringify({ state, version: 1 }));
  await useSettingsStore.persist.rehydrate();
  return useSettingsStore.getState();
};

describe('the "anonymous usage statistics" setting', () => {
  it('is on by default, including for an install from before it existed (no value stored)', async () => {
    expect((await load({ clock: '24h' })).analytics).toBe(true);
    expect((await load({})).analytics).toBe(true);
  });

  it('keeps an explicit choice either way', async () => {
    expect((await load({ analytics: false })).analytics).toBe(false);
    expect((await load({ analytics: true })).analytics).toBe(true);
  });

  it('treats a value that is not a boolean (a hand-edited file) as the default, and never lets it disturb the other settings', async () => {
    const s = await load({ analytics: 'no', clock: '12h' });
    expect(s.analytics).toBe(true);
    expect(s.clock).toBe('12h');
  });

  it('can be switched and is written to storage', async () => {
    useSettingsStore.getState().set('analytics', false);
    expect(JSON.parse(localStorage.getItem('pact-settings') ?? '{}').state.analytics).toBe(false);
    useSettingsStore.getState().set('analytics', true);
    expect(JSON.parse(localStorage.getItem('pact-settings') ?? '{}').state.analytics).toBe(true);
  });
});
