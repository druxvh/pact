import { createElement, useState } from 'react';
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

import { Settings } from './Widget';

it('shows each city’s time, day and difference', async () => {
  const c = await show(700, 360, { cities: ['Asia/Tokyo', 'America/New_York', 'Pacific/Auckland'] });
  const text = c.textContent ?? '';
  for (const t of ['21:00', '+9 h', '07:00', '−5 h', '01:00', 'Tomorrow']) expect(text).toContain(t);
});
it('the slider plans another time and goes back to now', async () => {
  const c = await show(700, 360, { cities: ['Asia/Tokyo'] });
  const s = c.querySelector('[role=slider]') as HTMLElement;
  await press(s, 'ArrowRight');
  expect(s.getAttribute('aria-valuetext')).toBe('12:15 here. Tokyo 21:15');
  await press(s, 'Home');
  expect(s.getAttribute('aria-valuetext')).toContain('00:00 here');
  await click(c.querySelector('button') as Element);
  expect(s.getAttribute('aria-valuetext')).toContain('12:00 here');
});
it('says what to do without cities, and drops the strip in a small box', async () => {
  expect((await show(300, 200, { cities: [] })).textContent).toContain('Add a city');
  await unmount?.();
  expect((await show(156, 123)).querySelector('[role=slider]')).toBeNull();
});
it('settings: search, add, reorder, rename, remove', async () => {
  const cities = [
    { zone: 'Europe/London', label: 'London' },
    { zone: 'Asia/Tokyo', label: 'Tokyo' },
  ];
  const m = await mount(createElement(Settings, { id: 'x', config: { cities } as never, setConfig }));
  unmount = m.unmount;
  const box = m.container.querySelector('[role=combobox]') as HTMLInputElement;
  await type(box, 'mumbai');
  await press(box, 'Enter');
  expect(setConfig).toHaveBeenLastCalledWith({ cities: [...cities, { zone: 'Asia/Kolkata', label: 'Mumbai' }] });
  await click(by(m.container, 'Move Tokyo up'));
  expect(setConfig).toHaveBeenLastCalledWith({ cities: [cities[1], cities[0]] });
  await click(by(m.container, 'Remove London'));
  expect(setConfig).toHaveBeenLastCalledWith({ cities: [cities[1]] });
  const name = by(m.container, 'Name of Tokyo') as HTMLInputElement;
  await type(name, 'Mum');
  await press(name, 'Enter');
  expect(setConfig).toHaveBeenLastCalledWith({ cities: [cities[0], { zone: 'Asia/Tokyo', label: 'Mum' }] });
});

it('an arrow goes to the next quarter hour, whatever the minute', async () => {
  vi.setSystemTime(new Date('2026-12-28T12:10:00Z'));
  const c = await show(700, 360, { cities: ['Asia/Tokyo'] });
  const s = c.querySelector('[role=slider]') as HTMLElement;
  await press(s, 'ArrowRight');
  expect(s.getAttribute('aria-valuetext')).toContain('12:15 here');
  await press(s, 'Escape');
  await press(s, 'ArrowLeft');
  expect(s.getAttribute('aria-valuetext')).toContain('12:00 here');
});
it('a computer that changes its time zone gets the day of the new one', async () => {
  const c = await show(700, 360, { cities: ['Asia/Tokyo'] });
  const s = c.querySelector('[role=slider]') as HTMLElement;
  expect(s.getAttribute('aria-valuenow')).toBe('720');
  process.env.TZ = 'Asia/Dubai';
  vi.setSystemTime(new Date('2026-12-28T12:01:00Z'));
  await run(() => {
    window.dispatchEvent(new Event('focus'));
  });
  expect(s.getAttribute('aria-valuetext')).toContain('16:01 here');
  expect(s.getAttribute('aria-valuenow')).toBe('961');
});
function Host() {
  const [cities, setCities] = useState([
    { zone: 'Europe/London', label: 'London' },
    { zone: 'Asia/Tokyo', label: 'Tokyo' },
  ]);
  return createElement(Settings, { id: 'x', config: { cities } as never, setConfig: (p: { cities?: typeof cities }) => setCities(p.cities ?? []) });
}
it('settings: renaming a city keeps its row, so the focus and the click that ended it are not lost', async () => {
  const m = await mount(createElement(Host));
  unmount = m.unmount;
  const name = by(m.container, 'Name of London') as HTMLInputElement;
  const down = by(m.container, 'Move London down');
  await run(() => name.focus());
  await type(name, 'Mum');
  await run(() => down.focus());
  expect(by(m.container, 'Move Mum down')).toBe(down);
  expect(document.activeElement).toBe(down);
});
it('a drag that began elsewhere and passes over the strips plans nothing', async () => {
  const c = await show(700, 360, { cities: ['Asia/Tokyo'] });
  const s = c.querySelector('[role=slider]') as HTMLElement;
  s.getBoundingClientRect = () => ({ left: 0, top: 0, width: 400, height: 300, right: 400, bottom: 300, x: 0, y: 0, toJSON: () => '' });
  await run(() => {
    s.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, pointerId: 1, buttons: 1, clientX: 100 }));
  });
  expect(s.getAttribute('aria-valuetext')).toContain('12:00 here');
});
