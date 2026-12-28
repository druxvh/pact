import { createElement } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useSettingsStore } from '@/store/useSettingsStore';
import { click, mount, press, run } from '@/test/render';
import { useEditor } from '../../editor';
import { WidgetFrame, type WidgetPlace } from '../../frame';
import { nextSun, sunDay } from './logic';
import Widget from './Widget';

const PLACE: WidgetPlace = { canvas: true, frame: 'card', title: true, preview: false, w: 600, h: 460 };
const LONDON = { name: 'London', lat: 51.51, lon: -0.13, tz: 'Europe/London' };
let unmount: (() => Promise<void>) | null = null;
const show = async (place: unknown, over: Partial<WidgetPlace> = {}) => {
  const m = await mount(
    createElement(WidgetFrame.Provider, { value: { ...PLACE, ...over } }, createElement(Widget, { id: 'w1', config: { place } as never, setConfig: () => {} })),
  );
  unmount = m.unmount;
  return m.container;
};
const fetcher = vi.fn();

beforeEach(() => {
  vi.useFakeTimers({ now: Date.parse('2024-06-20T12:00:00Z') });
  vi.stubGlobal('fetch', fetcher);
  useSettingsStore.setState({ clock: '24h' });
});
afterEach(async () => {
  await unmount?.();
  unmount = null;
  document.body.innerHTML = '';
  vi.unstubAllGlobals();
  vi.useRealTimers();
  useEditor.setState({ open: false, selected: null, settings: false });
  expect(fetcher).not.toHaveBeenCalled(); // the sky is worked out here, always
});

it('without a place it is the moon, with a way to add one', async () => {
  const c = await show(null);
  expect(c.querySelector('[role=img]')?.getAttribute('aria-label')).toMatch(/^Waxing gibbous, 9\d% lit$/);
  expect(c.textContent).toContain('Full moon');
  expect(c.querySelector('[aria-label="The sun through the day"]')).toBeNull();
  const add = [...c.querySelectorAll('button')].find((b) => b.textContent?.includes('Add a place')) as HTMLButtonElement;
  await click(add);
  expect(useEditor.getState().open).toBe(true);
});
it('with a place: today’s sun there, in its time, and what comes next', async () => {
  const c = await show(LONDON);
  expect(c.textContent).toMatch(/Sunset in 8h 2\dm/);
  expect(c.textContent).toMatch(/16h 3[89]m of daylight/);
  expect(c.textContent).toMatch(/Sunrise 0?4:43\. Sunset 21:2[12]\./);
});
it('the minutes pass, and not while the page is hidden', async () => {
  const c = await show(LONDON);
  const read = () => /Sunset in (\S+ \S+)/.exec(c.textContent ?? '')?.[1];
  const first = read();
  await run(async () => void (await vi.advanceTimersByTimeAsync(5 * 60_000)));
  const later = read();
  expect(later).not.toBe(first);
  const hidden = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
  await run(async () => void (await vi.advanceTimersByTimeAsync(10 * 60_000)));
  expect(read()).toBe(later);
  hidden.mockRestore();
  await run(() => void document.dispatchEvent(new Event('visibilitychange')));
  expect(read()).not.toBe(later);
});
it('looks through the day and the nights with the arrow keys', async () => {
  const c = await show(LONDON);
  const sun = c.querySelector('[aria-label="The sun through the day"]') as HTMLElement;
  await press(sun, 'Home');
  expect(c.textContent).toMatch(/0?0:00 · \d+° below the horizon/);
  expect(c.querySelector('.wx-sky')?.hasAttribute('data-night')).toBe(true);
  await press(sun, 'Escape');
  expect(c.querySelector('.wx-sky')?.hasAttribute('data-night')).toBe(false);
  const nights = c.querySelector('[aria-label="The moon over the next nights"]') as HTMLElement;
  await press(nights, 'ArrowRight');
  await press(nights, 'ArrowRight');
  expect(nights.getAttribute('aria-valuetext')).toContain('Full moon');
});
it('the moon hangs the other way up in the south', async () => {
  const north = await show(LONDON);
  expect(north.querySelector('.sky-moon g[transform]')).toBeNull();
  await unmount?.();
  const south = await show({ name: 'Sydney', lat: -33.87, lon: 151.21, tz: 'Australia/Sydney' });
  expect(south.querySelector('.sky-moon g[transform="rotate(180)"]')).not.toBeNull();
});
it('polar day and polar night have no sunrise to promise', async () => {
  const c = await show({ name: 'Tromsø', lat: 69.65, lon: 18.96, tz: 'Europe/Oslo' });
  expect(c.textContent).toContain('The sun stays up');
  await unmount?.();
  const s = await show({ name: 'South Pole', lat: -90, lon: 0, tz: 'Antarctica/McMurdo' }, { w: 160, h: 123 });
  expect(s.textContent).toContain('The sun stays down');
});
it('after the last sunset of the year the sun stays down', async () => {
  const tromso = { name: 'Tromsø', lat: 69.65, lon: 18.96, tz: 'Europe/Oslo' };
  // the last day with a sunset: the first whose afternoon has no crossing ahead of it
  const DAY = 86_400_000;
  let t = Date.parse('2024-11-20T14:00:00Z');
  while (nextSun(t, tromso)) t += DAY;
  expect(sunDay(t, tromso).kind).toBe('normal');
  vi.setSystemTime(t);
  const c = await show(tromso);
  expect(c.textContent).toContain('The sun stays down');
});
it('every night has its own date, on a day of 25 hours too', async () => {
  vi.setSystemTime(Date.parse('2024-10-26T23:15:00Z')); // 0:15 on October 27 in London, whose clocks go back at 2
  const c = await show(LONDON);
  const nights = c.querySelector('[aria-label="The moon over the next nights"]') as HTMLElement;
  const dates = [nights.getAttribute('aria-valuetext')];
  for (let i = 0; i < 2; i++) {
    await press(nights, 'ArrowRight');
    dates.push(nights.getAttribute('aria-valuetext'));
  }
  expect(dates.map((d) => /\b2\d\b/.exec(d ?? '')?.[0])).toEqual(['27', '28', '29']);
});
it('in the gallery it stands still and shows a place', async () => {
  const c = await show(null, { preview: true });
  const text = c.textContent;
  expect(text).toContain('Lisbon');
  await run(async () => void (await vi.advanceTimersByTimeAsync(10 * 60_000)));
  expect(c.textContent).toBe(text);
});
