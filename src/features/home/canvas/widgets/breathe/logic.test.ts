import { describe, expect, it } from 'vitest';
import { blobPath, clean, credit, cycleOf, momentAt, PATTERN_IDS, sessionSeconds, todayWords } from './logic';

describe('breathe', () => {
  it('a session is whole breaths, near the length asked for', () => {
    expect(sessionSeconds('box', 1)).toBe(64);
    expect(sessionSeconds('calm', 1)).toBe(57);
    expect(sessionSeconds('even', 5)).toBe(300);
    for (const p of PATTERN_IDS)
      for (const m of [1, 2, 3, 5]) {
        expect(sessionSeconds(p, m) % cycleOf(p)).toBe(0);
        expect(Math.abs(sessionSeconds(p, m) - m * 60)).toBeLessThanOrEqual(cycleOf(p) / 2);
      }
    expect(sessionSeconds('box', 0)).toBe(16);
  });
  it('walks through the phases and counts each down', () => {
    expect(momentAt('box', 0)).toMatchObject({ step: 0, kind: 'in', left: 4, air: 0 });
    expect(momentAt('box', 3.2)).toMatchObject({ kind: 'in', left: 1 });
    expect(momentAt('box', 4)).toMatchObject({ step: 1, kind: 'hold', left: 4, air: 1 });
    expect(momentAt('box', 12)).toMatchObject({ step: 3, kind: 'rest', air: 0 });
    expect(momentAt('box', 16)).toMatchObject({ step: 4, kind: 'in', left: 4 });
    expect(momentAt('calm', 11)).toMatchObject({ kind: 'out', left: 8, seconds: 8 });
    expect(momentAt('even', 7.5).air).toBeCloseTo(0.5);
    expect(momentAt('even', -3)).toMatchObject({ step: 0, kind: 'in' });
  });
  it('the lungs never jump', () => {
    for (const p of PATTERN_IDS) for (let t = 0; t < 40; t += 0.05) expect(Math.abs(momentAt(p, t + 0.05).air - momentAt(p, t).air)).toBeLessThan(0.05);
  });
  it('draws a closed shape', () => {
    expect(blobPath(40, 12.3, 2)).toMatch(/^M[\d.-]+ [\d.-]+(C[\d. -]+){9}Z$/);
  });
  it('adds up the day and survives junk', () => {
    let s = credit(clean('junk'), '2026-03-28', 57.4);
    s = credit(s, '2026-03-28', 64);
    expect(s).toEqual({ days: { '2026-03-28': 121 } });
    expect(credit(s, '2026-03-28', 0.4)).toBe(s);
    expect(clean({ days: { nope: 4, '2026-03-28': Number.NaN, '2026-03-29': 9e9 } })).toEqual({ days: { '2026-03-29': 86_400 } });
    expect(todayWords(0)).toBe('');
    expect(todayWords(57)).toBe('1 min today');
    expect(todayWords(121)).toBe('2 min today');
  });
});
