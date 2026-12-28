import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useKanbanStore } from '@/features/kanban/store';
import { useTimerStore } from '@/features/timer/store';
import { type Mounted, press, run } from '@/test/render';
import { reset, show } from '../crypto/testing';
import Widget from './Widget';

let m: Mounted;
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2026, 11, 28, 12));
  useKanbanStore.setState({ tasks: [] });
  useTimerStore.setState({
    sessions: [0, 1, 3].map((d) => ({
      id: `s${d}`,
      phase: 'focus',
      minutes: 50,
      completedAt: new Date(2026, 11, 28 - d, 9).toISOString(),
      intent: null,
      taskId: null,
    })),
  });
});
afterEach(async () => {
  await m.unmount();
  vi.useRealTimers();
  useTimerStore.setState({ sessions: [] });
  reset();
});
const map = () => m.container.querySelector('[role=slider]') as HTMLElement;

it('shows the days, the streak and the total', async () => {
  m = await show(Widget, { what: 'both' }, { w: 492, h: 204 });
  expect(m.container.querySelector('[data-day="2026-12-28"]')?.getAttribute('data-level')).toBe('4');
  expect(m.container.querySelector('[data-day="2026-12-26"]')?.getAttribute('data-level')).toBe('0');
  expect(m.container.textContent).toContain('2-day streak · 2h 30m');
});
it('is one stop for Tab, walked with the arrows', async () => {
  m = await show(Widget, { what: 'both' }, { w: 492, h: 204 });
  expect(m.container.querySelectorAll('[tabindex="0"]')).toHaveLength(1);
  await run(() => map().focus());
  await press(map(), 'ArrowUp');
  expect(map().getAttribute('aria-valuetext')).toContain('50m of focus');
  await press(map(), 'ArrowUp');
  expect(map().getAttribute('aria-valuetext')).toContain('nothing');
  await press(map(), 'End');
  await press(map(), 'ArrowRight');
  expect(map().getAttribute('aria-valuenow')).toBe(map().getAttribute('aria-valuemax'));
});
it('says what to do while empty', async () => {
  useTimerStore.setState({ sessions: [] });
  m = await show(Widget, { what: 'tasks' }, { w: 492, h: 204 });
  expect(m.container.textContent).toContain('Finish a task');
});
it('shows a sample in the gallery', async () => {
  useTimerStore.setState({ sessions: [] });
  m = await show(Widget, { what: 'both' }, { w: 492, h: 204, preview: true });
  expect(m.container.querySelectorAll('[data-level="4"]').length).toBeGreaterThan(5);
});
