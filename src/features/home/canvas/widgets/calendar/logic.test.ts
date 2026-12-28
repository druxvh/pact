import { describe, expect, it } from 'vitest';
import type { Task } from '@/features/kanban/store';
import { addDays, addMonths, distance, dueByDay, isoWeek, keyTo, monthGrid, rowWeek, upcoming, weekStart } from './logic';

const task = (id: string, due: string | null, over: Partial<Task> = {}): Task => ({
  id,
  boardId: 'b',
  columnId: 'todo',
  number: 1,
  title: id,
  description: '',
  assigneeId: null,
  priority: 'none',
  due,
  order: 0,
  createdAt: '',
  updatedAt: '',
  completedAt: null,
  ...over,
});

describe('days and months', () => {
  it('crosses months, years, leap days and clock changes', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2028-02-28', 1)).toBe('2028-02-29');
    expect(addDays('2026-02-28', 1)).toBe('2026-03-01');
    expect(addDays('2026-03-28', 2)).toBe('2026-03-30');
  });
  it('a month on from the 31st is the last day of a shorter month', () => {
    expect(addMonths('2027-01-31', 1)).toBe('2027-02-28');
    expect(addMonths('2028-01-31', 1)).toBe('2028-02-29');
    expect(addMonths('2027-01-15', -1)).toBe('2026-12-15');
  });
  it('draws six whole weeks from the chosen first day', () => {
    for (const start of [0, 1, 6]) {
      const g = monthGrid('2026-02-10', start);
      expect(g).toHaveLength(6);
      expect(new Set(g.flat()).size).toBe(42);
      expect(g[0]).toContain('2026-02-01');
      expect(g[0]?.[0]).toBe(weekStart('2026-02-01', start));
    }
  });
  it('numbers weeks as ISO 8601 does', () => {
    expect(['2026-12-28', '2027-01-03', '2027-01-04', '2024-12-30', '2026-01-01', '2021-01-01'].map(isoWeek)).toEqual([53, 53, 1, 1, 1, 53]);
    expect(rowWeek(monthGrid('2027-01-01', 0)[1] ?? [])).toBe(1);
  });
  it('says how far away a day is', () => {
    expect(['2026-12-28', '2026-12-29', '2026-12-27', '2027-01-02', '2026-12-01'].map((d) => distance('2026-12-28', d))).toEqual([
      'Today',
      'Tomorrow',
      'Yesterday',
      'In 5 days',
      '27 days ago',
    ]);
  });
});

it('keys move by day, week and month', () => {
  const to = (k: string) => keyTo(k, '2026-12-30', 1);
  expect([to('ArrowRight'), to('ArrowDown'), to('Home'), to('End'), to('PageDown'), to('a')]).toEqual([
    '2026-12-31',
    '2027-01-06',
    '2026-12-28',
    '2027-01-03',
    '2027-01-30',
    null,
  ]);
});

it('collects open tasks by day, important first; the next ones before the missed', () => {
  const due = dueByDay([
    task('low', '2026-12-28', { priority: 'low' }),
    task('high', '2026-12-28', { priority: 'high' }),
    task('done', '2026-12-28', { columnId: 'done' }),
    task('none', null),
    task('late', '2026-12-01'),
    task('soon', '2026-12-30'),
  ]);
  expect(due.get('2026-12-28')?.map((t) => t.id)).toEqual(['high', 'low']);
  expect(upcoming(due, '2026-12-28', 9).map((t) => t.id)).toEqual(['high', 'low', 'soon', 'late']);
  expect(upcoming(due, '2026-12-28', -1)).toEqual([]);
});
