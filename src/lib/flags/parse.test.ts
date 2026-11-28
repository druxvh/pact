import { describe, expect, it } from 'vitest';
import { FLAG_DEFAULTS, FLAG_INFO, FLAG_KEYS } from './keys';
import { flagsEqual, isFlagsPayload, parseFlags, parseFlagsQuery } from './parse';
import { devPinnedFlags } from './store';

describe('the keys', () => {
  it('are the seven the server knows, all on by default, each with words for the owner and for the person', () => {
    expect([...FLAG_KEYS]).toEqual(['party', 'nowPlaying', 'activity', 'communities', 'gifs', 'discover', 'signUps']);
    expect(Object.values(FLAG_DEFAULTS).every((v) => v === true)).toBe(true);
    expect(Object.isFrozen(FLAG_DEFAULTS)).toBe(true);
    for (const k of FLAG_KEYS) {
      expect(FLAG_INFO[k].label.length).toBeGreaterThan(2);
      expect(FLAG_INFO[k].description.length).toBeGreaterThan(10);
      expect(FLAG_INFO[k].off.length).toBeGreaterThan(10);
    }
    expect(FLAG_INFO.party.off).toBe('Watch together is switched off for now. It will be back soon.');
    expect(FLAG_INFO.signUps.off).toBe('New sign-ups are paused. If you already have an account, sign in as usual.');
  });
});

describe('parseFlags (hostile input)', () => {
  it('reads real booleans for the known keys', () => {
    expect(parseFlags({ party: false, gifs: true, discover: false })).toEqual({ ...FLAG_DEFAULTS, party: false, discover: false });
  });

  it('a missing key means enabled', () => {
    expect(parseFlags({})).toEqual(FLAG_DEFAULTS);
    expect(parseFlags({ party: false })).toEqual({ ...FLAG_DEFAULTS, party: false });
  });

  it('anything that is not a real false means enabled: strings, numbers, null, objects, arrays', () => {
    for (const bad of ['false', 'off', 'FALSE', 0, '0', null, undefined, {}, [], [false], 'no', NaN, -1, { value: false }]) {
      expect(parseFlags({ party: bad, gifs: bad }), String(bad)).toEqual(FLAG_DEFAULTS);
    }
  });

  it('is not an answer at all for non-objects: everything stays enabled and nothing throws', () => {
    for (const bad of [null, undefined, 'party', 42, true, false, [], [{ party: false }], () => ({ party: false }), Symbol('x')]) {
      expect(parseFlags(bad)).toEqual(FLAG_DEFAULTS);
    }
  });

  it('reads only its own keys: unknown ones, prototype tricks and inherited values are ignored', () => {
    const evil = JSON.parse('{"__proto__":{"party":false},"constructor":{"party":false},"toString":false,"admin":false,"Party":false}') as object;
    expect(parseFlags(evil)).toEqual(FLAG_DEFAULTS);
    const inherited = Object.create({ party: false });
    expect(parseFlags(inherited)).toEqual(FLAG_DEFAULTS);
    const out = parseFlags({ party: false, admin: false, extra: 1 });
    expect(Object.keys(out).sort()).toEqual([...FLAG_KEYS].sort());
  });

  it('survives a throwing getter without throwing (a hostile object is "no answer")', () => {
    const trap = new Proxy(
      {},
      {
        get: () => {
          throw new Error('boom');
        },
        has: () => {
          throw new Error('boom');
        },
        getOwnPropertyDescriptor: () => {
          throw new Error('boom');
        },
      },
    );
    // a Proxy over a plain object is still an object; the point is that parsing never takes the page down
    expect(() => parseFlags(trap)).not.toThrow();
  });

  it('returns a new object each time, so nobody can edit the defaults through it', () => {
    const a = parseFlags({});
    a.party = false;
    expect(parseFlags({}).party).toBe(true);
    expect(FLAG_DEFAULTS.party).toBe(true);
  });

  it('isFlagsPayload: only a plain JSON object is an answer', () => {
    expect(isFlagsPayload({})).toBe(true);
    expect(isFlagsPayload({ party: false })).toBe(true);
    for (const no of [null, undefined, [], 'x', 3, true]) expect(isFlagsPayload(no)).toBe(false);
  });

  it('flagsEqual compares every key', () => {
    expect(flagsEqual(FLAG_DEFAULTS, { ...FLAG_DEFAULTS })).toBe(true);
    expect(flagsEqual(FLAG_DEFAULTS, { ...FLAG_DEFAULTS, signUps: false })).toBe(false);
  });
});

describe('?flags= (the harness)', () => {
  it('parses key:off pairs, ignoring unknown keys and words', () => {
    expect(parseFlagsQuery('?flags=party:off,gifs:off')).toEqual({ party: false, gifs: false });
    expect(parseFlagsQuery('?flags=party:off,gifs:on,nope:off,discover:maybe')).toEqual({ party: false, gifs: true });
    expect(parseFlagsQuery('?flags=party')).toEqual({ party: false });
    expect(parseFlagsQuery('?x=1')).toEqual({});
    expect(parseFlagsQuery('')).toEqual({});
    expect(parseFlagsQuery('?flags=__proto__:off,constructor:off')).toEqual({});
  });

  it('only a development build lets the address pin anything: a production build never does', () => {
    expect(devPinnedFlags('?flags=party:off', true)).toEqual({ party: false });
    expect(devPinnedFlags('?flags=party:off', false)).toBeNull();
    expect(devPinnedFlags('?flags=', true)).toBeNull();
    expect(devPinnedFlags('?mock=1', true)).toBeNull();
  });
});
