import { describe, expect, it } from 'vitest';
import { focusCells, LOW_MS, MAX_CELLS } from './GrindFocusBar';

const MIN = 60_000;
const states = (cells: Array<{ state: string }>) => cells.map((c) => c.state[0]).join('');

describe('the focus bar: one cell per minute', () => {
  it('a 25-minute timer is 25 cells, all still ahead before it starts', () => {
    const { step, cells } = focusCells(25 * MIN, 0);
    expect(step).toBe(1);
    expect(cells).toHaveLength(25);
    expect(cells.every((c) => c.state === 'ahead' && c.fill === 0)).toBe(true);
  });

  it('fills a cell a minute: whole minutes are done, the minute under way is part full, the rest wait', () => {
    const { cells } = focusCells(25 * MIN, 3.5 * MIN);
    expect(states(cells)).toBe(`ddd${'n'}${'a'.repeat(21)}`);
    expect(cells.slice(0, 3).every((c) => c.fill === 1)).toBe(true);
    expect(cells[3]?.fill).toBeCloseTo(0.5, 10);
    expect(cells[4]?.fill).toBe(0);
  });

  it('is full when the time is up, and never fills past it', () => {
    expect(states(focusCells(5 * MIN, 5 * MIN).cells)).toBe('ddddd');
    expect(states(focusCells(5 * MIN, 99 * MIN).cells)).toBe('ddddd');
    expect(states(focusCells(5 * MIN, -4).cells)).toBe('aaaaa');
  });

  it('a timer that is not a whole number of minutes rounds up to the cell it ends in', () => {
    expect(focusCells(90_000, 0).cells).toHaveLength(2);
    expect(focusCells(1_000, 0).cells).toHaveLength(1);
    expect(focusCells(0, 0).cells).toHaveLength(1);
  });

  it('a long block is not a barcode: past 60 minutes a cell stands for several, and the bar still ends when the time does', () => {
    const { step, cells } = focusCells(120 * MIN, 0);
    expect(step).toBe(2);
    expect(cells).toHaveLength(60);
    expect(focusCells(61 * MIN, 0).step).toBe(2);
    // 90 minutes at two a cell is 45 cells; halfway is 22 and a half
    const half = focusCells(90 * MIN, 45 * MIN).cells;
    expect(half).toHaveLength(45);
    expect(half.filter((c) => c.state === 'done')).toHaveLength(22);
    expect(half[22]?.fill).toBeCloseTo(0.5, 10);
    for (const total of [1, 25, 60, 61, 90, 180, 600]) expect(focusCells(total * MIN, 0).cells.length).toBeLessThanOrEqual(MAX_CELLS);
  });

  it('the last minute is the “running low” zone', () => {
    expect(LOW_MS).toBe(60_000);
  });
});
