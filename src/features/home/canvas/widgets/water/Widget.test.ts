import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useWidgetDataStore } from '@/features/home/canvas/data';
import { WidgetFrame, type WidgetPlace } from '@/features/home/canvas/frame';
import { click, mount, run } from '@/test/render';
import Widget from './Widget';

const PLACE: WidgetPlace = { canvas: true, frame: 'card', title: true, preview: false, w: 212, h: 231 };
let unmount: (() => Promise<void>) | null = null;
const show = async (over: Partial<WidgetPlace> = {}, goal = 2) => {
  const m = await mount(
    createElement(WidgetFrame.Provider, { value: { ...PLACE, ...over } }, createElement(Widget, { id: 'w', config: { goal }, setConfig: () => {} })),
  );
  unmount = m.unmount;
  return m.container;
};
const button = (c: HTMLElement, name: string) => c.querySelector(`button[aria-label="${name}"]`) as HTMLButtonElement;
const count = (c: HTMLElement) => c.querySelector('[data-display]')?.textContent;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
  vi.setSystemTime(new Date(2026, 10, 30, 23, 58));
  useWidgetDataStore.setState({ data: {} });
});
afterEach(async () => {
  await unmount?.();
  unmount = null;
  document.body.innerHTML = '';
  vi.useRealTimers();
});

describe('water', () => {
  it('adds, takes away, and says when the goal is reached', async () => {
    const c = await show();
    expect(button(c, 'Take one away').disabled).toBe(true);
    await click(button(c, 'Add a glass'));
    await click(button(c, 'Add a glass'));
    expect(count(c)).toBe('2');
    expect(c.textContent).toContain('Goal reached');
    await click(button(c, 'Add a glass'));
    expect(c.textContent).toContain('1 over your goal');
    await click(button(c, 'Take one away'));
    expect(useWidgetDataStore.getState().data.w).toEqual({ days: { '2026-11-30': 2 } });
  });
  it('starts again at midnight under an open tab, on the last day of a month', async () => {
    const c = await show();
    await click(button(c, 'Add a glass'));
    await run(() => {
      vi.advanceTimersByTime(3 * 60_000);
    });
    expect(count(c)).toBe('0');
    await click(button(c, 'Add a glass'));
    expect(useWidgetDataStore.getState().data.w).toEqual({ days: { '2026-11-30': 1, '2026-12-01': 1 } });
  });
  it('shows the week when there is room', async () => {
    const c = await show({ w: 380, h: 366 });
    expect(c.querySelector('svg[role="img"]')?.getAttribute('aria-label')).toContain('The goal is 2');
  });
  it('the gallery saves nothing', async () => {
    const c = await show({ preview: true }, 8);
    await click(button(c, 'Add a glass'));
    expect(useWidgetDataStore.getState().data).toEqual({});
  });
  it('a glass can be added in the narrowest box a small window makes', async () => {
    for (const h of [88, 140, 300]) {
      const c = await show({ w: 80, h });
      await click(button(c, 'Add a glass'));
      expect(count(c)).toBe('1');
      expect(button(c, 'Take one away') === null).toBe(h === 88);
      await unmount?.();
      useWidgetDataStore.setState({ data: {} });
    }
    unmount = null;
  });
});
