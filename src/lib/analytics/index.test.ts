import { beforeEach, describe, expect, it } from 'vitest';
import { useSettingsStore } from '@/store/useSettingsStore';
import { INSTALL_KEY } from './identity';
import { analyticsEnabled, analyticsPending, resetAnalyticsAfterErase, track } from './index';
import { QUEUE_KEY } from './queue';

beforeEach(() => {
  localStorage.clear();
  useSettingsStore.setState({ analytics: true });
});

describe('the real wiring', () => {
  it('counts nothing in a development build, whatever the setting (the owner’s own tinkering never lands in the numbers)', () => {
    expect(import.meta.env.DEV).toBe(true);
    track('app_open');
    expect(analyticsPending()).toBe(0);
  });

  it('is on unless the person turned it off', () => {
    expect(analyticsEnabled()).toBe(true);
    useSettingsStore.setState({ analytics: false });
    expect(analyticsEnabled()).toBe(false);
  });
});

describe('Erase everything', () => {
  it('forgets the install id and anything waiting to be sent, so the next page is a new install', async () => {
    localStorage.setItem(INSTALL_KEY, '11111111-1111-4111-8111-111111111111');
    localStorage.setItem(QUEUE_KEY, JSON.stringify({ v: 1, e: [] }));
    localStorage.removeItem('pact-settings'); // (Erase has just removed the preferences)
    await resetAnalyticsAfterErase(false);
    expect(localStorage.getItem(INSTALL_KEY)).toBeNull();
    expect(localStorage.getItem(QUEUE_KEY)).toBeNull();
    expect(localStorage.getItem('pact-settings')).toBeNull();
  });

  it('keeps a choice to be left out: the preferences are erased, and counting must not quietly switch back on', async () => {
    await resetAnalyticsAfterErase(true);
    const stored = JSON.parse(localStorage.getItem('pact-settings') ?? '{}');
    expect(stored).toEqual({ state: { analytics: false }, version: 1 });
    // …and a fresh page reading it comes up with counting off and everything else at its default
    await useSettingsStore.persist.rehydrate();
    expect(useSettingsStore.getState().analytics).toBe(false);
    expect(useSettingsStore.getState().sounds).toBe(true);
  });
});
