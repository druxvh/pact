import { describe, expect, it } from 'vitest';
import { stillBands } from './Bars';
import { clean, nameOf, PRESETS, presetOf, SOUNDS, setLevel, silent, tileGrid, timeLeft, toggle } from './logic';

const none = Object.fromEntries(SOUNDS.map((s) => [s, 0])) as ReturnType<typeof clean>['levels'];

describe('what is stored', () => {
  it('nothing and junk become the first preset, quietly', () => {
    for (const raw of [undefined, null, 1, 'x', [], { levels: 5, volume: 'loud', stop: 7 }]) {
      const d = clean(raw);
      expect(presetOf(d.levels)?.id).toBe('cabin');
      expect(d).toMatchObject({ volume: 70, stop: 0 });
    }
  });
  it('levels are whole and between 0 and 100, unknown sounds are dropped, a silent mix stays silent', () => {
    const d = clean({ levels: { rain: 500, waves: -3, wind: 12.6, fire: Number.NaN, whale: 50 }, volume: 0, stop: 30 });
    expect(d.levels).toEqual({ ...none, rain: 100, wind: 13 });
    expect(d).toMatchObject({ volume: 0, stop: 30 });
    expect(silent(clean({ levels: {} }).levels)).toBe(true);
    expect(clean(JSON.parse(JSON.stringify(d)))).toEqual(d);
  });
});

describe('mixing', () => {
  it('a sound that is switched off and on again comes back as it was', () => {
    let d = setLevel(clean({ levels: {} }), 'waves', 35);
    d = toggle(d, 'waves');
    expect(d.levels.waves).toBe(0);
    expect(toggle(d, 'waves').levels.waves).toBe(35);
    // a quiet one that was tapped off comes back just as quiet
    expect(toggle(toggle(setLevel(d, 'fire', 4), 'fire'), 'fire').levels.fire).toBe(4);
    // dragged down to nothing step by step: it returns to a level that can be heard, not to the last 1 % of the way
    let f = d;
    for (let v = 60; v >= 0; v--) f = setLevel(f, 'fire', v);
    expect(f.levels.fire).toBe(0);
    expect(toggle(f, 'fire').levels.fire).toBeGreaterThanOrEqual(20);
    expect(toggle(clean({ before: { wind: 0 } }), 'night').levels.night).toBeGreaterThan(0);
  });
  it('is named after its preset or after what is in it', () => {
    for (const p of PRESETS) expect(nameOf(p.levels)).toBe(p.label);
    expect(nameOf(none)).toBe('Nothing on');
    expect(nameOf({ ...none, brown: 10 })).toBe('Deep noise');
    expect(nameOf({ ...none, rain: 10, fire: 60 })).toBe('Fire and rain');
    expect(nameOf({ ...none, rain: 1, fire: 1, wind: 1 })).toBe('Your mix of 3');
  });
  it('tells the time that is left', () => {
    expect([3_600_000, 61_000, 60_000, 900, 0, -5].map(timeLeft)).toEqual(['60 min', '2 min', '60 s', '1 s', '0 s', '0 s']);
  });
});

describe('drawing', () => {
  it('tiles fit their box at every size', () => {
    for (const [w, h] of [
      [156, 170],
      [314, 88],
      [184, 330],
      [600, 130],
      [900, 240],
    ] as const) {
      const { cols, tw, th } = tileGrid(8, w, h, 6);
      const rows = Math.ceil(8 / cols);
      expect(cols * tw + (cols - 1) * 6).toBeLessThanOrEqual(w);
      expect(rows * th + (rows - 1) * 6).toBeLessThanOrEqual(h);
      expect(Math.min(tw, th)).toBeGreaterThanOrEqual(26);
    }
  });
  it('or there are none', () => {
    expect(tileGrid(8, 156, 32, 6).th).toBe(0);
    expect(tileGrid(8, 300, 0, 6).th).toBe(0);
  });
  it('the still picture is flat for silence and never overflows', () => {
    expect(stillBands(20, none)).toEqual(Array(20).fill(0));
    const all = stillBands(40, Object.fromEntries(SOUNDS.map((s) => [s, 100])) as typeof none);
    expect(Math.max(...all)).toBeLessThanOrEqual(1);
    expect(Math.min(...all)).toBeGreaterThan(0);
  });
});
