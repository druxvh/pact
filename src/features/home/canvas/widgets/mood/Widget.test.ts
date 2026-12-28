import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useWidgetDataStore } from '@/features/home/canvas/data';
import { WidgetFrame, type WidgetPlace } from '@/features/home/canvas/frame';
import { click, mount, run, type } from '@/test/render';
import Widget from './Widget';

const PLACE: WidgetPlace = { canvas: true, frame: 'card', title: true, preview: false, w: 380, h: 258 };
let unmount: (() => Promise<void>) | null = null;
const show = async (over: Partial<WidgetPlace> = {}) => {
  const m = await mount(
    createElement(WidgetFrame.Provider, { value: { ...PLACE, ...over } }, createElement(Widget, { id: 'w', config: {}, setConfig: () => {} })),
  );
  unmount = m.unmount;
  return m.container;
};
const face = (c: HTMLElement, name: string) => c.querySelector(`button[aria-label="${name}"]`) as HTMLButtonElement;
const saved = () => useWidgetDataStore.getState().data.w;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2026, 10, 19, 12));
  useWidgetDataStore.setState({ data: {} });
});
afterEach(async () => {
  await unmount?.();
  unmount = null;
  document.body.innerHTML = '';
  vi.useRealTimers();
});

describe('mood', () => {
  it('one tap answers, another changes it, the line stays', async () => {
    const c = await show();
    expect(c.textContent).toContain('How is today?');
    expect(c.querySelector('input')).toBeNull();
    await click(face(c, 'Good'));
    expect(face(c, 'Good').getAttribute('aria-pressed')).toBe('true');
    await type(c.querySelector('input') as HTMLInputElement, 'Long walk');
    await click(face(c, 'Low'));
    expect(c.textContent).toContain('Low today');
    expect(saved()).toEqual({ days: { '2026-11-19': { mood: 2, note: 'Long walk' } } });
  });
  it('tapping the chosen one takes the answer back', async () => {
    const c = await show();
    await click(face(c, 'Great'));
    await click(face(c, 'Great'));
    expect(saved()).toEqual({ days: {} });
  });
  it('an earlier day of the month can be filled in; a coming one cannot', async () => {
    const c = await show({ w: 240, h: 474 });
    const days = [...c.querySelectorAll('.grid-cols-7 button')] as HTMLButtonElement[];
    expect(days).toHaveLength(30);
    expect(days[19]?.disabled).toBe(true);
    await click(days[2] as Element);
    await click(face(c, 'Okay'));
    expect(saved()).toEqual({ days: { '2026-11-03': { mood: 3, note: '' } } });
    await click([...c.querySelectorAll('button')].find((b) => b.textContent === 'Back to today') as Element);
    expect(c.textContent).toContain('How is today?');
  });
  it('a large one draws the year', async () => {
    const c = await show({ w: 700, h: 420 });
    expect(c.querySelectorAll('svg[role="img"] rect').length).toBeGreaterThan(360);
  });
  it('the gallery saves nothing', async () => {
    const c = await show({ preview: true });
    await click(face(c, 'Rough'));
    expect(useWidgetDataStore.getState().data).toEqual({});
  });
  it('today picked in the month stays today: after midnight the faces ask about the new day', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
    vi.setSystemTime(new Date(2026, 10, 19, 23, 58));
    const c = await show({ w: 240, h: 474 });
    await click([...c.querySelectorAll('.grid-cols-7 button')][18] as Element);
    await run(() => {
      vi.advanceTimersByTime(3 * 60_000);
    });
    expect(c.textContent).toContain('How is today?');
    await click(face(c, 'Good'));
    expect(saved()).toEqual({ days: { '2026-11-20': { mood: 4, note: '' } } });
  });
  it('in the lowest box the faces are what is left, large enough to press', async () => {
    const c = await show({ w: 212, h: 88 });
    expect(c.textContent).not.toContain('How is today?');
    for (const s of c.querySelectorAll('[data-mood-face]')) expect(Number(s.getAttribute('width'))).toBeGreaterThanOrEqual(24);
  });
});
