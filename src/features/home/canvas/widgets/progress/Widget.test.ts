import { createElement } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useKanbanStore } from '@/features/kanban/store';
import { useSettingsStore } from '@/store/useSettingsStore';
import { click, mount, run } from '@/test/render';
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

it('draws the year, and the row below switches to another span', async () => {
  const c = await show(380, 231);
  expect(c.querySelector('svg[role=img]')?.getAttribute('aria-label')).toBe('361 of 365 days gone');
  expect(c.textContent).toContain('3 days left');
  await click(by(c, 'Day, 50%'));
  expect(setConfig).toHaveBeenLastCalledWith({ span: 'day' });
});
it('is a bar or a ring in a small box, and says it in words', async () => {
  const c = await show(128, 96, { span: 'month' });
  expect(c.querySelector('[role=img]')?.getAttribute('aria-label')).toContain('88% gone. 3 days left.');
});
it('moves on at the next minute', async () => {
  const c = await show(380, 231, { span: 'day' });
  expect(c.textContent).toContain('12h left');
  await run(() => {
    vi.advanceTimersByTime(60_100);
  });
  expect(c.textContent).toContain('11h 59m left');
});
