import { describe, expect, it } from 'vitest';
import { dayNum, keyOf } from '../habits/days';
import { addGlasses, clean, glassesOn, glassShape, levelOf, MAX_GLASSES } from './logic';

describe('water', () => {
  it('counts per day, never below none or above the limit', () => {
    let s = addGlasses({ days: {} }, '2026-03-28', 1);
    s = addGlasses(s, '2026-03-28', 1);
    expect(glassesOn(s, '2026-03-28')).toBe(2);
    expect(glassesOn(s, '2026-03-29')).toBe(0);
    s = addGlasses(s, '2026-03-28', -5);
    expect(s).toEqual({ days: {} });
    expect(glassesOn(addGlasses(s, '2026-03-28', 500), '2026-03-28')).toBe(MAX_GLASSES);
  });
  it('survives junk and forgets old days', () => {
    for (const v of [undefined, null, 1, 'x', [], { days: [] }, { days: null }, { days: { x: 1, '2026-02-30': 2, '2026-03-01': 'a', '2026-03-02': -1 } }])
      expect(clean(v)).toEqual({ days: {} });
    const many = Object.fromEntries(Array.from({ length: 300 }, (_, i) => [keyOf(dayNum('2026-01-01') + i), 3.7]));
    const kept = clean({ days: many }).days;
    expect(Object.keys(kept)).toHaveLength(90);
    expect(kept[keyOf(dayNum('2026-01-01') + 299)]).toBe(3);
  });
  it('the level stays inside the glass', () => {
    expect(levelOf(0, 8)).toBe(0);
    expect(levelOf(4, 8)).toBe(0.5);
    expect(levelOf(12, 8)).toBe(1);
    expect(levelOf(1, 0)).toBe(1);
  });
  it('draws a glass at any size without breaking the path', () => {
    for (const [w, h] of [
      [20, 30],
      [120, 150],
      [230, 330],
    ] as const) {
      const g = glassShape(w, h);
      expect(g.outline + g.inside).not.toMatch(/NaN|Infinity/);
      expect(g.rim).toBeLessThan(g.floor);
    }
  });
});
