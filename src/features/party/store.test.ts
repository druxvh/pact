import { beforeEach, describe, expect, it } from 'vitest';
import { sanitizeRecent, usePartyStore } from './store';

beforeEach(() => {
  localStorage.clear();
  usePartyStore.setState({ recent: [] });
});

describe('recent rooms', () => {
  it('remembers a room (newest first, no duplicates, at most six), forgets one, clears all', () => {
    const { remember, forget, clearRecent } = usePartyStore.getState();
    for (const code of ['aaaa-one', 'bbbb-two', 'cccc-three', 'dddd-four', 'eeee-five', 'ffff-six', 'gggg-seven']) remember(code);
    expect(usePartyStore.getState().recent.map((r) => r.code)).toEqual(['gggg-seven', 'ffff-six', 'eeee-five', 'dddd-four', 'cccc-three', 'bbbb-two']);
    remember('cccc-three');
    expect(usePartyStore.getState().recent[0]?.code).toBe('cccc-three');
    expect(usePartyStore.getState().recent).toHaveLength(6);
    forget('cccc-three');
    expect(usePartyStore.getState().recent.some((r) => r.code === 'cccc-three')).toBe(false);
    clearRecent();
    expect(usePartyStore.getState().recent).toEqual([]);
    remember('!!'); // not a room code
    expect(usePartyStore.getState().recent).toEqual([]);
  });
});

describe('the stored state', () => {
  it('has no "name in the party" any more: the party uses the account (v2 drops what v1 stored)', async () => {
    expect(usePartyStore.persist.getOptions().version).toBe(2);
    expect(usePartyStore.getState()).not.toHaveProperty('name');
    expect(usePartyStore.getState()).not.toHaveProperty('setName');

    // what the previous version left in localStorage
    localStorage.setItem('pact-party', JSON.stringify({ state: { name: 'My Old Party Name', recent: [{ code: 'amber-lofi-k7q2x9dm', at: 5 }] }, version: 1 }));
    await usePartyStore.persist.rehydrate();
    expect(usePartyStore.getState().recent).toEqual([{ code: 'amber-lofi-k7q2x9dm', at: 5 }]);
    expect(usePartyStore.getState()).not.toHaveProperty('name');

    // …and once saved again, the old name is gone from storage too
    usePartyStore.getState().remember('friday-vibes');
    const saved = JSON.parse(localStorage.getItem('pact-party') ?? '{}');
    expect(saved.version).toBe(2);
    expect(saved.state).not.toHaveProperty('name');
  });

  it('survives garbage from an older build or a hand edit', async () => {
    for (const state of [null, 'x', 5, [], { recent: 'no' }, { recent: [null, 5, { code: 5 }, { code: '!!' }] }]) {
      localStorage.setItem('pact-party', JSON.stringify({ state, version: 1 }));
      await usePartyStore.persist.rehydrate();
      expect(usePartyStore.getState().recent).toEqual([]);
    }
  });

  it('keeps only well-formed rooms, normalised, once each, and no more than six', () => {
    const many = Array.from({ length: 9 }, (_, i) => ({ code: `room-${'abcdefghi'[i]}x`, at: i }));
    expect(sanitizeRecent(many)).toHaveLength(6);
    expect(
      sanitizeRecent([
        { code: 'Amber Lofi', at: 1 },
        { code: 'amber-lofi', at: 2 },
        { code: 'ok-room', at: Number.NaN },
      ]),
    ).toEqual([
      { code: 'amber-lofi', at: 1 },
      { code: 'ok-room', at: 0 },
    ]);
  });
});
