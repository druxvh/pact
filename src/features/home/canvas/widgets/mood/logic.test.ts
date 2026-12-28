import { describe, expect, it } from 'vitest';
import { dayNum, keyOf } from '../habits/days';
import { clean, clearDay, demoMoods, MAX_NOTE, type Moods, monthGrid, setMood, setNote, summary } from './logic';

const of = (o: Record<string, number>): Moods => clean({ days: Object.fromEntries(Object.entries(o).map(([k, mood]) => [k, { mood }])) });

describe('mood', () => {
  it('one answer a day, changed without losing its line', () => {
    let s = setMood({ days: {} }, '2026-03-28', 4);
    s = setNote(s, '2026-03-28', 'Long walk ');
    s = setMood(s, '2026-03-28', 2);
    expect(s).toEqual({ days: { '2026-03-28': { mood: 2, note: 'Long walk ' } } });
    expect(setNote(s, '2026-03-29', 'x')).toBe(s);
    expect(clearDay(s, '2026-03-28')).toEqual({ days: {} });
  });
  it('survives junk and keeps a line one line', () => {
    for (const v of [null, 4, { days: 4 }, { days: { a: { mood: 3 }, '2026-01-01': { mood: 9 }, '2026-01-02': null, '2026-01-03': { mood: '3' } } }])
      expect(clean(v)).toEqual({ days: {} });
    const e = clean({ days: { '2026-01-01': { mood: 1, note: `a\nb${'c'.repeat(500)}` } } }).days['2026-01-01'];
    expect(e?.note.startsWith('a b')).toBe(true);
    expect(e?.note).toHaveLength(MAX_NOTE);
  });
  it('always fits in what a widget may keep: the oldest go', () => {
    const days = Object.fromEntries(Array.from({ length: 1500 }, (_, i) => [keyOf(dayNum('2023-01-01') + i), { mood: 3, note: '"'.repeat(MAX_NOTE) }]));
    const s = clean({ days });
    expect(JSON.stringify(s).length).toBeLessThan(200_000);
    expect(s.days[keyOf(dayNum('2023-01-01') + 1499)]).toBeDefined();
    expect(Object.keys(s.days).length).toBeGreaterThan(400);
    expect(clean(s)).toEqual(s);
  });
  it('sums up a month and nothing else; the later one wins a tie', () => {
    const s = of({ '2026-02-28': 5, '2026-03-01': 3, '2026-03-02': 4, '2026-03-31': 3, '2026-03-30': 4, '2026-04-01': 1 });
    expect(summary(s, '2026-03')).toEqual({ total: 4, counts: { 1: 0, 2: 0, 3: 2, 4: 2, 5: 0 }, most: 3 });
    expect(summary(s, '2025-03').most).toBeNull();
  });
  it('lays out months of every shape', () => {
    const feb = monthGrid(dayNum('2026-02-10'), 0); // exactly four weeks from a Sunday
    expect(feb).toHaveLength(4);
    expect(feb.flat().every((n) => n !== null)).toBe(true);
    const leap = monthGrid(dayNum('2024-02-29'), 1)
      .flat()
      .filter((n) => n !== null);
    expect(leap).toHaveLength(29);
    const long = monthGrid(dayNum('2026-08-31'), 1); // from a Saturday to a Monday
    expect(long).toHaveLength(6);
    expect(long[0]?.filter((n) => n !== null)).toHaveLength(2);
  });
  it('the sample is valid', () => {
    const d = demoMoods('2026-12-28');
    expect(clean(d)).toEqual(d);
  });
});
