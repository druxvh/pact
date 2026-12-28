import { createElement } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useKanbanStore } from '@/features/kanban/store';
import { useSettingsStore } from '@/store/useSettingsStore';
import { click, mount, press, run, type } from '@/test/render';
import { configOf } from '../../catalog';
import { useWidgetDataStore } from '../../data';
import { WidgetFrame } from '../../frame';
import type { Config } from '../../model';
import { meta } from './meta';
import Widget from './Widget';

let unmount: (() => Promise<void>) | null = null;
const setConfig = vi.fn();
const show = async (w: number, h: number, config: Config = {}, preview = false) => {
  const place = { canvas: true, frame: 'card' as const, title: false, preview, w, h };
  const el = createElement(Widget, { id: 'x', config: configOf(meta, config) as never, setConfig });
  const m = await mount(createElement(WidgetFrame.Provider, { value: place }, el));
  unmount = m.unmount;
  return m.container;
};
const by = (c: Element, label: string) => c.querySelector(`[aria-label="${label}"]`) as HTMLElement;
beforeEach(() => {
  process.env.TZ = 'UTC';
  vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
  vi.setSystemTime(new Date('2026-12-28T12:00:00Z'));
  useSettingsStore.setState({ clock: '24h', sounds: true });
  useWidgetDataStore.setState({ data: {} });
  useKanbanStore.setState({ tasks: [] });
});
afterEach(async () => {
  await unmount?.();
  unmount = null;
  vi.useRealTimers();
});

const day = (c: Element, d: string) => c.querySelector(`[data-day="${d}"]`) as HTMLElement;

it('marks today; arrows move the one tab stop, also into the next month', async () => {
  const c = await show(300, 300);
  expect(day(c, '2026-12-28').getAttribute('aria-current')).toBe('date');
  expect(c.querySelectorAll('[data-day][tabindex="0"]')).toHaveLength(1);
  await press(day(c, '2026-12-28'), 'ArrowDown');
  expect(document.activeElement).toBe(day(c, '2027-01-04'));
  expect(c.querySelector('table')?.getAttribute('aria-label')).toContain('2027');
  await press(day(c, '2027-01-04'), 'PageUp');
  expect((document.activeElement as HTMLElement).dataset.day).toBe('2026-12-04');
});
it('turns pages, and the title leads back to today', async () => {
  const c = await show(300, 300);
  await click(by(c, 'Next month'));
  expect(day(c, '2027-01-31')).not.toBeNull();
  await click(c.querySelector('[aria-label*="Go to today"]') as Element);
  expect(day(c, '2026-12-28').tabIndex).toBe(0);
});
it('lists, adds and finishes the tasks of a day', async () => {
  const c = await show(560, 480);
  const input = c.querySelector('input') as HTMLInputElement;
  await type(input, 'Pay rent');
  await press(input, 'Enter');
  expect(useKanbanStore.getState().tasks[0]).toMatchObject({ title: 'Pay rent', due: '2026-12-28' });
  expect(day(c, '2026-12-28').getAttribute('aria-label')).toContain('1 due');
  await click(by(c, 'Mark “Pay rent” as done'));
  expect(useKanbanStore.getState().tasks[0]?.columnId).toBe('done');
  expect(c.textContent).toContain('Nothing due.');
});
it('a small box shows the date, a low one the week', async () => {
  expect((await show(128, 96)).querySelector('[role=img]')?.textContent).toContain('28');
  await unmount?.();
  expect((await show(660, 123)).querySelectorAll('[data-day]')).toHaveLength(7);
});
it('the preview shows samples and changes nothing', async () => {
  const c = await show(560, 480, {}, true);
  await click(by(c, 'Mark “Send the invoice” as done'));
  expect(useKanbanStore.getState().tasks).toEqual([]);
  expect(c.textContent).toContain('Send the invoice');
});

it('an arrow from another page back to the chosen day takes the focus there', async () => {
  vi.setSystemTime(new Date('2026-12-31T12:00:00Z'));
  const c = await show(300, 300);
  await click(by(c, 'Next month'));
  await run(() => day(c, '2027-01-01').focus());
  await press(day(c, '2027-01-01'), 'ArrowLeft');
  expect(c.querySelector('table')?.getAttribute('aria-label')).toContain('December 2026');
  expect(document.activeElement).toBe(day(c, '2026-12-31'));
});
it('a narrow box gives the week the same number as a wide one does', async () => {
  vi.setSystemTime(new Date('2027-01-03T12:00:00Z')); // a Sunday: ISO week 53, but the row that starts with it is week 1
  const c = await show(300, 123, { weeks: true, start: '0' });
  expect(c.querySelector('tbody th')?.textContent).toBe('1');
  await unmount?.();
  expect((await show(220, 123, { weeks: true, start: '0' })).textContent).toContain('W1');
});
it('the smallest box at the largest text shows the number alone', async () => {
  const c = await show(71, 53);
  expect(c.querySelector('[role=img]')?.getAttribute('aria-label')).toContain('Monday');
  expect(c.textContent).not.toContain('Monday');
});
