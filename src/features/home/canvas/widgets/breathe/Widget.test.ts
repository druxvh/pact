import { MotionConfig } from 'motion/react';
import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useWidgetDataStore } from '@/features/home/canvas/data';
import { WidgetFrame, type WidgetPlace } from '@/features/home/canvas/frame';
import { click, mount, run } from '@/test/render';
import Widget from './Widget';

const PLACE: WidgetPlace = { canvas: true, frame: 'card', title: true, preview: false, w: 240, h: 258 };
let unmount: (() => Promise<void>) | null = null;
const setConfig = vi.fn();
const show = async (over: Partial<WidgetPlace> = {}, motion: 'always' | 'never' = 'always') => {
  const widget = createElement(Widget, { id: 'w', config: { pattern: 'box', minutes: '1' }, setConfig });
  const m = await mount(createElement(MotionConfig, { reducedMotion: motion }, createElement(WidgetFrame.Provider, { value: { ...PLACE, ...over } }, widget)));
  unmount = m.unmount;
  return m.container;
};
const main = (c: HTMLElement) => c.querySelector('button[data-breath]') as HTMLButtonElement;
const says = (c: HTMLElement) => c.querySelector('[role="status"]')?.textContent;
const wait = (ms: number) =>
  run(() => {
    vi.advanceTimersByTime(ms);
  });
const visible = (state: 'visible' | 'hidden') => {
  Object.defineProperty(document, 'visibilityState', { configurable: true, value: state });
  document.dispatchEvent(new Event('visibilitychange'));
};
const saved = () => useWidgetDataStore.getState().data.w;

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(2026, 10, 19, 12));
  useWidgetDataStore.setState({ data: {} });
});
afterEach(async () => {
  await unmount?.();
  unmount = null;
  Reflect.deleteProperty(document, 'visibilityState');
  document.body.innerHTML = '';
  vi.useRealTimers();
});

describe('breathe', () => {
  for (const motion of ['always', 'never'] as const)
    it(`guides with words and a count, to the end (reduced motion: ${motion})`, async () => {
      const c = await show({}, motion);
      expect(says(c)).toBe('');
      await click(main(c));
      expect(says(c)).toBe('Breathe in, 4');
      await wait(2100);
      expect(c.querySelector('[data-display]')?.textContent).toBe('2');
      await wait(2000);
      expect(says(c)).toBe('Hold, 4');
      await wait(4000);
      expect(says(c)).toBe('Breathe out, 4');
      await wait(60_000);
      expect(says(c)).toBe('Done. 1 minute.');
      expect(saved()).toEqual({ days: { '2026-11-19': 64 } });
      expect(c.textContent).toContain('1 min today');
    });
  it('leaving the tab pauses it; only what was breathed counts', async () => {
    const c = await show();
    await click(main(c));
    await wait(10_000);
    await run(() => visible('hidden'));
    await wait(300_000);
    expect(says(c)).toBe('Paused');
    await run(() => visible('visible'));
    await click(main(c));
    await wait(5000);
    await click([...c.querySelectorAll('button')].find((b) => b.textContent === 'Stop') as Element);
    expect(saved()).toEqual({ days: { '2026-11-19': 15 } });
    expect(main(c).getAttribute('aria-label')).toContain('Start');
  });
  it('taken away in the middle, it still counts', async () => {
    const c = await show();
    await click(main(c));
    await wait(9000);
    await unmount?.();
    unmount = null;
    expect(saved()).toEqual({ days: { '2026-11-19': 9 } });
  });
  it('the length is chosen in place', async () => {
    const c = await show();
    await click(c.querySelector('button[aria-label="3 minutes"]') as Element);
    expect(setConfig).toHaveBeenCalledWith({ minutes: '3' });
  });
  it('the gallery does not start and saves nothing', async () => {
    const c = await show({ preview: true });
    await click(main(c));
    await wait(5000);
    expect(says(c)).toBe('');
    expect(useWidgetDataStore.getState().data).toEqual({});
  });
  it('leaves out what a narrow or low box has no room for', async () => {
    const c = await show({ w: 156, h: 231 });
    expect(c.querySelectorAll('fieldset button')).toHaveLength(4);
    expect(c.querySelector('fieldset')?.textContent).toBe('1235');
    await unmount?.();
    const low = await show({ w: 440, h: 108 });
    expect(low.textContent).not.toContain('Take a moment');
    expect(low.querySelector('fieldset')?.textContent).toBe('1235min');
    await click(main(low));
    expect(low.textContent).toContain('Stop');
  });
});
