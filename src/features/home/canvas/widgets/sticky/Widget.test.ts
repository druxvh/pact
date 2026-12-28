import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { click, mount, run, type } from '@/test/render';
import { useWidgetDataStore } from '../../data';
import { WidgetFrame, type WidgetPlace } from '../../frame';
import type { Color } from './logic';
import Widget, { Settings } from './Widget';

const PLACE: WidgetPlace = { canvas: true, frame: 'card', title: false, preview: false, w: 212, h: 177 };
let unmount: (() => Promise<void>) | null = null;
const setConfig = vi.fn();
const show = async (place: Partial<WidgetPlace> = {}, color: Color = 'yellow', name = '', what = Widget) => {
  const m = await mount(
    createElement(WidgetFrame.Provider, { value: { ...PLACE, ...place } }, createElement(what, { id: 'w1', config: { color, name }, setConfig })),
  );
  unmount = m.unmount;
  return m.container;
};
const area = (c: Element) => c.querySelector('textarea') as HTMLTextAreaElement;
const saved = () => (useWidgetDataStore.getState().data.w1 as { text: string } | undefined)?.text;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  useWidgetDataStore.setState({ data: {} });
  setConfig.mockClear();
});
afterEach(async () => {
  await unmount?.();
  unmount = null;
  vi.useRealTimers();
});

describe('sticky note', () => {
  it('saves a moment after the last key', async () => {
    const c = await show();
    await type(area(c), 'one');
    await type(area(c), 'one two');
    expect(area(c).value).toBe('one two');
    expect(saved()).toBeUndefined();
    await run(() => {
      vi.advanceTimersByTime(500);
    });
    expect(saved()).toBe('one two');
  });
  it('loses nothing when the page goes away or the widget does', async () => {
    let c = await show();
    await type(area(c), 'closing');
    await run(() => {
      window.dispatchEvent(new Event('pagehide'));
    });
    expect(saved()).toBe('closing');
    await type(area(c), 'leaving');
    await unmount?.();
    expect(saved()).toBe('leaving');
    c = await show();
    expect(area(c).value).toBe('leaving');
  });
  it('writes nothing when nothing was written', async () => {
    await show();
    await unmount?.();
    unmount = null;
    expect(useWidgetDataStore.getState().data).toEqual({});
  });
  it('follows another tab', async () => {
    const c = await show();
    await run(() => {
      useWidgetDataStore.setState({ data: { w1: { text: 'from there' } } });
    });
    expect(area(c).value).toBe('from there');
  });
  it('keeps what another tab wrote while this one was writing', async () => {
    useWidgetDataStore.setState({ data: { w1: { text: 'milk' } } });
    const c = await show();
    await type(area(c), 'milk, eggs');
    await run(() => {
      useWidgetDataStore.setState({ data: { w1: { text: 'Buy: milk' } } });
    });
    expect(area(c).value).toBe('milk, eggs'); // nothing moves under one's hands
    await run(() => {
      vi.advanceTimersByTime(500);
    });
    expect(saved()).toBe('Buy: milk, eggs');
    expect(area(c).value).toBe('Buy: milk, eggs');
  });
  it('turns the corner to the next colour', async () => {
    const c = await show();
    await click(c.querySelector('.sticky-peel') as Element);
    expect(setConfig).toHaveBeenCalledWith({ color: 'orange' });
  });
  it('has its title only when wanted, and no paper without the card', async () => {
    const c = await show({ title: true }, 'pink', 'Ideas');
    expect(c.querySelector('h2')?.textContent).toBe('Ideas');
    await unmount?.();
    const g = await show({ frame: 'glass' });
    expect(g.querySelector('.sticky-sheet')).toBeNull();
    expect(g.querySelector('[data-widget-frame="glass"] textarea')).not.toBeNull();
  });
  it('drops its title rather than the note when there is room for one only', async () => {
    const c = await show({ title: true, w: 55, h: 38 }, 'pink', 'Ideas');
    expect(c.querySelector('h2')).toBeNull();
    expect(area(c).getAttribute('aria-label')).toBe('Ideas');
  });
  it('without its sheet writes in the ink of the page, selected words too', async () => {
    const c = await show({ frame: 'glass' });
    expect(c.querySelector('.sticky-paper')?.classList.contains('sticky-loose')).toBe(true);
  });
  it('picks a colour in the settings', async () => {
    const c = await show({}, 'yellow', '', Settings);
    await click(c.querySelector('input[aria-label="Blue"]') as Element);
    expect(setConfig).toHaveBeenCalledWith({ color: 'blue' });
  });
  it('in the gallery saves nothing', async () => {
    const c = await show({ preview: true });
    expect(area(c).value).not.toBe('');
    await type(area(c), 'x');
    await unmount?.();
    unmount = null;
    expect(useWidgetDataStore.getState().data).toEqual({});
  });
});
