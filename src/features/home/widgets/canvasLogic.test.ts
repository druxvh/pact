import { describe, expect, it } from 'vitest';
import { dotGrid, focusDays, inWeeks, longDate, minuteParts, playerLayout, rowsFor, weekdayLetter } from './canvasLogic';
import { excerpt } from './noteText';

describe('focusDays', () => {
  it('ends today, oldest first, over a month end and a leap day', () => {
    const entries = [
      { day: '2028-02-29', text: 'Leap', doneAt: '2028-02-29T10:00:00Z' },
      { day: '2028-03-01', text: 'March', doneAt: null },
    ];
    const days = focusDays(entries, '2028-03-01', 3);
    expect(days.map((d) => [d.day, d.state, d.text])).toEqual([
      ['2028-02-28', 'none', ''],
      ['2028-02-29', 'done', 'Leap'],
      ['2028-03-01', 'open', 'March'],
    ]);
  });
  it('neither skips nor repeats a day when the clocks change', () => {
    for (const today of ['2026-03-31', '2026-04-08', '2026-11-04', '2026-10-27']) {
      const days = focusDays([], today, 14).map((d) => d.day);
      expect(new Set(days).size).toBe(14);
      expect(days.at(-1)).toBe(today);
    }
  });
  it('names the weekday of the date itself, whatever the time zone', () => {
    const monday = new Date(2026, 11, 28, 12).toLocaleDateString(undefined, { weekday: 'narrow' });
    expect(weekdayLetter('2026-12-28')).toBe(monday);
  });
});

describe('rowsFor', () => {
  it('gives few rows more air, and never more rows than fit', () => {
    expect(rowsFor(300, 3, 1)).toEqual({ rows: 3, height: 38 });
    expect(rowsFor(90, 20, 1)).toEqual({ rows: 3, height: 30 });
    expect(rowsFor(90, 4, 2)).toEqual({ rows: 2, height: 38 });
  });
  it('is nothing without room or without tasks', () => {
    expect(rowsFor(20, 5, 1).rows).toBe(0);
    expect(rowsFor(-10, 5, 1).rows).toBe(0);
    expect(rowsFor(300, 0, 2).rows).toBe(0);
  });
  it('always fits its room', () => {
    for (let room = 0; room < 400; room += 7)
      for (const n of [1, 2, 5, 40]) {
        const r = rowsFor(room, n, 1);
        expect(r.rows * r.height).toBeLessThanOrEqual(room);
      }
  });
});

describe('minuteParts', () => {
  it('splits hours and minutes and drops an empty half', () => {
    expect(minuteParts(0)).toEqual([[0, 'm']]);
    expect(minuteParts(59.6)).toEqual([[1, 'h']]);
    expect(minuteParts(60)).toEqual([[1, 'h']]);
    expect(minuteParts(85)).toEqual([[1, 'h'], [25, 'm']]); // biome-ignore format: a pair reads as a pair
    expect(minuteParts(-5)).toEqual([[0, 'm']]);
  });
});

describe('countdown', () => {
  it('says weeks only where they are easier to grasp than the days', () => {
    expect(inWeeks(13)).toBeNull();
    expect(inWeeks(14)).toBe('2 weeks');
    expect(inWeeks(15)).toBe('2 weeks and 1 day');
    expect(inWeeks(-24)).toBe('3 weeks and 3 days');
    expect(inWeeks(400)).toBeNull();
  });
  it('lays the dots out so that all of them fit, as large as they can be', () => {
    for (const n of [1, 6, 24, 100, 365])
      for (const [w, h] of [
        [160, 60],
        [300, 200],
        [180, 400],
      ] as const) {
        const g = dotGrid(n, w, h);
        if (!g) continue;
        expect(g.cols * g.pitch).toBeLessThanOrEqual(w);
        expect(Math.ceil(n / g.cols) * g.pitch).toBeLessThanOrEqual(h);
      }
    expect(dotGrid(5, 300, 200, 40)?.pitch).toBe(40);
  });
  it('gives up rather than drawing specks', () => {
    expect(dotGrid(5000, 100, 40)).toBeNull();
    expect(dotGrid(0, 100, 40)).toBeNull();
    expect(dotGrid(5, 0, -10)).toBeNull();
  });
  it('names the year only when it is another one', () => {
    expect(longDate('2026-12-25', '2026-12-01')).not.toContain('2026');
    expect(longDate('2027-01-21', '2026-12-28')).toContain('2027');
    expect(longDate('0026-05-01', '2026-12-28')).not.toContain('1926');
  });
});

describe('playerLayout', () => {
  it('drops the status line rather than running out of a small box', () => {
    for (const h of [76, 95, 117]) {
      const l = playerLayout(89, h);
      expect(l.status).toBe(false);
      expect(l.art + 12 + 45).toBeLessThanOrEqual(h + 1); // cover, gap, title and artist
    }
  });
  it('leaves the words room beside the cover and the cover room above them, at every size', () => {
    for (let w = 130; w <= 1200; w += 37)
      for (let h = 34; h <= 900; h += 31) {
        const l = playerLayout(w, h);
        expect(l.art).toBeGreaterThan(20);
        if (l.row) {
          expect(l.art).toBeLessThanOrEqual(Math.max(36, h));
          expect(w - l.art - l.peek).toBeGreaterThanOrEqual(90);
        } else {
          expect(l.art + l.peek).toBeLessThanOrEqual(w);
          expect(l.art).toBeLessThanOrEqual(Math.max(40, h - 60));
        }
      }
  });
});

describe('excerpt', () => {
  it('keeps the lines, drops the marks and the empty ones', () => {
    expect(excerpt('# Trip\n\n- [ ] pack\n- **tickets**\n1. go')).toBe('Trip\npack\ntickets\ngo');
  });
  it('stays short however long the note is', () => {
    expect(excerpt('word '.repeat(100_000), 100).length).toBeLessThanOrEqual(100);
    expect(excerpt('')).toBe('');
  });
});
