import { beforeEach, describe, expect, it } from 'vitest';
import { useSettingsStore } from '@/store/useSettingsStore';
import { usageStatsProvider } from './palette';

const ctx = { surface: 'palette', now: new Date(), signedIn: false, refresh: () => {}, scope: null, pinned: [] } as never;

beforeEach(() => useSettingsStore.setState({ analytics: true }));

describe('"turn off anonymous usage statistics" in the search box', () => {
  it('shows up when something like it is typed — for a guest too, who cannot open Settings — and not otherwise', () => {
    const p = usageStatsProvider();
    expect(p('', ctx)).toEqual([]);
    expect(p('xyzzy', ctx)).toEqual([]);
    for (const q of ['statistics', 'analytics', 'telemetry', 'tracking', 'opt out', 'usage']) {
      const [r] = p(q, ctx);
      expect(r?.title, q).toBe('Turn off anonymous usage statistics');
      expect(r?.group).toBe('actions');
    }
  });

  it('flips the setting when chosen, and then offers to turn it back on', async () => {
    const p = usageStatsProvider();
    const [off] = p('analytics', ctx);
    await off?.primary.run();
    expect(useSettingsStore.getState().analytics).toBe(false);
    const [on] = p('analytics', ctx);
    expect(on?.title).toBe('Turn on anonymous usage statistics');
    await on?.primary.run();
    expect(useSettingsStore.getState().analytics).toBe(true);
  });

  it('does not count towards "recently used" and never records what was typed', () => {
    const [r] = usageStatsProvider()('analytics', ctx);
    expect(r?.frecencyKey).toBeNull();
    expect(r?.primary.record).toBe(false);
  });
});
