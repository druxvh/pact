import { describe, expect, it } from 'vitest';
import { FLAGS_EXT_KEY, flagTurnedOff, parseStoredFlags } from './extension';
import { FLAG_DEFAULTS, FLAGS_CACHE_MAX_AGE_MS } from './keys';

const NOW = Date.parse('2026-11-25T10:00:00Z');

describe('the copy in extension storage (for the YouTube panel)', () => {
  it('reads what the new tab wrote', () => {
    expect(parseStoredFlags({ flags: { ...FLAG_DEFAULTS, party: false }, at: NOW - 1000 }, NOW).party).toBe(false);
  });

  it('means everything on when there is no copy, a week-old copy, a future-dated one or junk', () => {
    for (const raw of [
      undefined,
      null,
      'x',
      [],
      {},
      { flags: { party: false } },
      { flags: { party: false }, at: 'now' },
      { flags: { party: false }, at: NOW + 3_600_000 },
      { flags: { party: false }, at: NOW - FLAGS_CACHE_MAX_AGE_MS - 1 },
    ]) {
      expect(parseStoredFlags(raw, NOW), JSON.stringify(raw)).toEqual(FLAG_DEFAULTS);
    }
  });

  it('reads hostile flag values as enabled', () => {
    expect(parseStoredFlags({ flags: { party: 'false', gifs: 0 }, at: NOW }, NOW)).toEqual(FLAG_DEFAULTS);
  });

  it('notices the moment a switch goes off in a storage change, and only in the local area', () => {
    const off = { [FLAGS_EXT_KEY]: { newValue: { flags: { ...FLAG_DEFAULTS, party: false }, at: Date.now() } } };
    const on = { [FLAGS_EXT_KEY]: { newValue: { flags: FLAG_DEFAULTS, at: Date.now() } } };
    expect(flagTurnedOff(off, 'local', 'party')).toBe(true);
    expect(flagTurnedOff(off, 'local', 'gifs')).toBe(false);
    expect(flagTurnedOff(off, 'session', 'party')).toBe(false);
    expect(flagTurnedOff(on, 'local', 'party')).toBe(false);
    expect(flagTurnedOff({ other: { newValue: 1 } }, 'local', 'party')).toBe(false);
    expect(flagTurnedOff({ [FLAGS_EXT_KEY]: {} }, 'local', 'party')).toBe(false); // removed: back to everything on
  });
});
