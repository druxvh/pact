import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useHomeLayoutStore } from '@/features/home/layout';
import { CountdownWidget } from '@/features/home/widgets/CountdownWidget';
import { QuoteWidget } from '@/features/home/widgets/QuoteWidget';
import { quoteOfTheDay } from '@/features/home/widgets/quotes';
import { TodayWidget } from '@/features/home/widgets/TodayWidget';
import { useKanbanStore } from '@/features/kanban/store';
import { type Mounted, mount, run } from '@/test/render';

/**
 * Home's widgets work things out from the clock while they render ("overdue", "days to go", the quote of the day). Nothing re-rendered them
 * when midnight passed under an open tab, so they kept yesterday's answers until something else touched them.
 */
let view: Mounted | null = null;

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(2026, 10, 19, 23, 59, 0));
});
afterEach(async () => {
  await view?.unmount();
  view = null;
  vi.useRealTimers();
});

const pastMidnight = () => run(() => void vi.advanceTimersByTime(61_000));

describe('Home widgets at midnight', () => {
  it('the quote of the day changes', async () => {
    view = await mount(createElement(QuoteWidget));
    const before = quoteOfTheDay(new Date(2026, 10, 19)).text;
    const after = quoteOfTheDay(new Date(2026, 10, 20)).text;
    expect(before).not.toBe(after);
    expect(view.container.textContent).toContain(before);
    await pastMidnight();
    expect(view.container.textContent).toContain(after);
    expect(view.container.textContent).not.toContain(before);
  });

  it('the countdown counts one day fewer', async () => {
    useHomeLayoutStore.getState().setCountdown({ title: 'Launch', date: '2026-11-25' });
    view = await mount(createElement(CountdownWidget));
    expect(view.container.textContent).toContain('6');
    await pastMidnight();
    expect(view.container.textContent).toContain('5');
    expect(view.container.textContent).not.toContain('6');
  });

  it('a task due on the old "today" turns overdue', async () => {
    const board = useKanbanStore.getState().activeBoardId;
    useKanbanStore.getState().addTask(board, 'todo', 'File the report', { due: '2026-11-19' });
    view = await mount(createElement(TodayWidget));
    expect(view.container.textContent).toContain('File the report');
    expect(view.container.textContent).toContain('Today');
    expect(view.container.textContent).not.toContain('Overdue');
    await pastMidnight();
    expect(view.container.textContent).toContain('Overdue');
  });
});
