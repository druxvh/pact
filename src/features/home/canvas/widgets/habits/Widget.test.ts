import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useWidgetDataStore } from '@/features/home/canvas/data';
import { WidgetFrame, type WidgetPlace } from '@/features/home/canvas/frame';
import { click, mount, press, run, type } from '@/test/render';
import { clean } from './logic';
import Widget, { Settings } from './Widget';

const PLACE: WidgetPlace = { canvas: true, frame: 'card', title: true, preview: false, w: 408, h: 258 };
let unmount: (() => Promise<void>) | null = null;
const show = async (over: Partial<WidgetPlace> = {}, what = Widget) => {
  const m = await mount(
    createElement(WidgetFrame.Provider, { value: { ...PLACE, ...over } }, createElement(what, { id: 'w', config: {}, setConfig: () => {} })),
  );
  unmount = m.unmount;
  return m.container;
};
const put = (names: string[], marks: string[] = []) =>
  useWidgetDataStore.setState({
    data: { w: { habits: names.map((name, i) => ({ id: `h${i}`, name, icon: 'book', plan: [{ from: '2026-01-01', days: 127 }], marks, base: null })) } },
  });
const saved = () => clean(useWidgetDataStore.getState().data.w).habits;
const button = (root: ParentNode, name: string) =>
  [...root.querySelectorAll('button')].find((b) => (b.getAttribute('aria-label') ?? b.textContent ?? '').startsWith(name)) as HTMLButtonElement;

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

describe('habits', () => {
  it('starts with a line to type into, and one more habit is one Enter', async () => {
    const c = await show();
    await type(c.querySelector('input') as HTMLInputElement, 'Read a chapter');
    await run(() => {
      c.querySelector('form')?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    expect(saved()).toMatchObject([{ name: 'Read a chapter', icon: 'book', plan: [{ from: '2026-11-19' }] }]);
  });
  it('one tap ticks today, another takes it back', async () => {
    put(['Read'], ['2026-11-18']);
    const c = await show();
    const b = button(c, 'Read, today');
    expect(b.getAttribute('aria-pressed')).toBe('false');
    await click(b);
    expect(saved()[0]?.marks).toEqual(['2026-11-18', '2026-11-19']);
    expect(b.getAttribute('aria-pressed')).toBe('true');
    expect(c.textContent).toContain('All done');
    await click(b);
    expect(saved()[0]?.marks).toEqual(['2026-11-18']);
  });
  it('an earlier day can be ticked, and the arrows walk along the days', async () => {
    put(['Read']);
    const c = await show();
    const cells = [...c.querySelectorAll('fieldset button')] as HTMLButtonElement[];
    expect(cells.length).toBeGreaterThanOrEqual(7);
    expect(cells.filter((x) => x.tabIndex === 0)).toHaveLength(1);
    const last = cells.at(-1) as HTMLButtonElement;
    await run(() => last.focus());
    await press(last, 'ArrowLeft');
    expect(document.activeElement).toBe(cells.at(-2));
    await click(cells.at(-2) as Element);
    expect(saved()[0]?.marks).toEqual(['2026-11-18']);
  });
  it('a small box shows every habit as a button', async () => {
    put(Array.from({ length: 12 }, (_, i) => `Habit ${i}`));
    const c = await show({ w: 240, h: 123 });
    expect(c.querySelectorAll('button[aria-pressed]')).toHaveLength(12);
  });
  it('settings: rename, weekdays, delete', async () => {
    put(['Read', 'Walk']);
    const c = await show({}, Settings);
    await click(button(c, 'Read'));
    const name = c.querySelector('input[aria-label="Name"]') as HTMLInputElement;
    await type(name, '');
    expect(saved()[0]?.name).toBe('Read');
    await type(name, 'Read more');
    expect(saved()[0]?.name).toBe('Read more');
    const day = [...c.querySelectorAll('.grid-cols-7 button')][0] as HTMLButtonElement;
    await click(day);
    expect(day.getAttribute('aria-pressed')).toBe('false');
    expect(saved()[0]?.plan.at(-1)?.days).not.toBe(127);
    await click(button(c, 'Delete'));
    expect(saved().map((h) => h.name)).toEqual(['Walk']);
  });
  it('the gallery shows the sample and saves nothing', async () => {
    const c = await show({ preview: true });
    expect(c.textContent).toContain('Gym');
    await click(button(c, 'Gym, today'));
    expect(useWidgetDataStore.getState().data).toEqual({});
  });
});
