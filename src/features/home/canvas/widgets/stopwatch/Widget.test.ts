const chime = vi.hoisted(() => vi.fn());
vi.mock('@/lib/sound', () => ({ playChime: chime }));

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
  chime.mockClear();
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

const saved = () => useWidgetDataStore.getState().data.x as { watch: { laps: number[]; since: number | null }; timer: { ends: number | null; rang: number } };
const pass = (ms: number) =>
  run(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });

it('starts, laps, survives a reload, pauses and resets', async () => {
  let c = await show(300, 240);
  await click(by(c, 'Start'));
  await pass(2000);
  await click(by(c, 'Lap'));
  await unmount?.();
  await pass(60_000);
  c = await show(300, 240);
  await click(by(c, 'Pause'));
  expect(c.querySelector('[role=timer]')?.textContent).toBe('01:02.00');
  expect(saved().watch.laps).toEqual([2000]);
  await click(by(c, 'Reset'));
  expect(c.querySelector('[role=timer]')?.textContent).toBe('00:00.00');
});
it('counts down from a typed length, rings once and says so', async () => {
  useWidgetDataStore.setState({ data: { x: { mode: 'timer' } } });
  const c = await show(300, 240);
  const input = c.querySelector('input') as HTMLInputElement;
  await type(input, '0:05');
  await press(input, 'Enter');
  await pass(2010);
  expect(c.querySelector('[role=timer]')?.textContent).toBe('00:03');
  expect(chime).not.toHaveBeenCalled();
  await pass(4000);
  expect(c.querySelector('[role=status]')?.textContent).toBe('Time is up');
  expect(chime).toHaveBeenCalledTimes(1);
  expect(saved().timer.rang).toBe(saved().timer.ends);
  await unmount?.();
  await show(300, 240);
  await pass(1000);
  expect(chime).toHaveBeenCalledTimes(1);
  await click(by(document.body, 'Done'));
  expect(saved().timer.ends).toBeNull();
});
it('stays silent when sounds are off, and for a countdown that ended long ago', async () => {
  useSettingsStore.setState({ sounds: false });
  useWidgetDataStore.setState({ data: { x: { mode: 'timer', timer: { total: 5000, ends: Date.now() - 1000 } } } });
  await show(300, 240);
  await pass(1000);
  await unmount?.();
  useSettingsStore.setState({ sounds: true });
  useWidgetDataStore.setState({ data: { x: { mode: 'timer', timer: { total: 5000, ends: Date.now() - 600_000 } } } });
  const c = await show(300, 240);
  await pass(1000);
  expect(chime).not.toHaveBeenCalled();
  expect(c.textContent).toContain('Time’s up');
});
it('the preview saves nothing', async () => {
  const c = await show(300, 240, {}, true);
  await click(by(c, 'Resume'));
  expect(useWidgetDataStore.getState().data).toEqual({});
});

it('start, pause and resume keep the keyboard focus', async () => {
  const c = await show(300, 240);
  await run(() => by(c, 'Start').focus());
  await click(by(c, 'Start'));
  expect(document.activeElement).toBe(by(c, 'Pause'));
  await pass(1000);
  await click(by(c, 'Pause'));
  expect(document.activeElement).toBe(by(c, 'Resume'));
});
it('a countdown whose end was slept through changes its buttons and rings as soon as the page notices', async () => {
  useWidgetDataStore.setState({ data: { x: { mode: 'timer', timer: { total: 600_000, ends: Date.now() + 600_000 } } } });
  const c = await show(300, 240);
  vi.setSystemTime(Date.now() + 605_000); // the clock went on, the timers did not
  await pass(1100);
  expect(c.textContent).toContain('Time’s up');
  expect(by(c, 'Done')).not.toBeNull();
  expect(chime).toHaveBeenCalledTimes(1);
});
it('three buttons with words only where they fit', async () => {
  useWidgetDataStore.setState({ data: { x: { mode: 'timer', timer: { total: 300_000, ends: Date.now() + 200_000 } } } });
  expect((await show(268, 231)).textContent).not.toContain('Reset');
  await unmount?.();
  expect((await show(296, 231)).textContent).toContain('Reset');
});
it('a narrow list of laps keeps the arrow and drops the word', async () => {
  useWidgetDataStore.setState({ data: { x: { watch: { before: 9000, laps: [1000, 3000, 9000] } } } });
  const word = (c: Element) => [...c.querySelectorAll('li span')].find((e) => e.textContent === 'Fastest' && !e.children.length);
  expect(word(await show(156, 312))?.className).toBe('sr-only');
  await unmount?.();
  expect(word(await show(296, 312))?.className).not.toBe('sr-only');
});
