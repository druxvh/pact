import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { notify } from '@/lib/toast';
import { click, mount, press, run, type } from '@/test/render';
import { useWidgetDataStore } from '../../data';
import { WidgetFrame, type WidgetPlace } from '../../frame';
import type { List } from './logic';
import Widget from './Widget';

const PLACE: WidgetPlace = { canvas: true, frame: 'card', title: true, preview: false, w: 268, h: 258 };
let unmount: (() => Promise<void>) | null = null;
const show = async (place: Partial<WidgetPlace> = {}, name = '') => {
  const m = await mount(
    createElement(WidgetFrame.Provider, { value: { ...PLACE, ...place } }, createElement(Widget, { id: 'w1', config: { name }, setConfig: () => {} })),
  );
  unmount = m.unmount;
  return m.container;
};
const saved = () => (useWidgetDataStore.getState().data.w1 as List | undefined)?.items.map((i) => (i.done ? `${i.text}*` : i.text));
const put = (...t: string[]) => useWidgetDataStore.setState({ data: { w1: { items: t.map((x) => ({ id: x, text: x, done: false })) } } });
const field = (c: Element) => c.querySelector('input[aria-label="Add an item"]') as HTMLInputElement;
const named = (c: Element, start: string) =>
  [...c.querySelectorAll('button')].find((b) => (b.getAttribute('aria-label') ?? b.textContent)?.startsWith(start)) as HTMLButtonElement;

beforeEach(() => useWidgetDataStore.setState({ data: {} }));
afterEach(async () => {
  await unmount?.();
  unmount = null;
  vi.restoreAllMocks();
});

describe('checklist', () => {
  it('adds with Enter, not while an input method is composing', async () => {
    const c = await show({}, 'Groceries');
    expect(c.querySelector('h2')?.textContent).toBe('Groceries');
    await type(field(c), 'milk');
    await press(field(c), 'Enter', { isComposing: true });
    expect(saved()).toBeUndefined();
    await press(field(c), 'Enter');
    expect(saved()).toEqual(['milk']);
    expect(field(c).value).toBe('');
  });
  it('ticks, and clears what is done with an undo', async () => {
    put('a', 'b');
    const undo = vi.spyOn(notify, 'undo').mockReturnValue('');
    const c = await show();
    await click(c.querySelector('input[type="checkbox"]') as Element);
    expect(saved()).toEqual(['a*', 'b']);
    await click(named(c, 'Clear 1 done'));
    expect(saved()).toEqual(['b']);
    await run(() => undo.mock.calls[0]?.[1]());
    expect(saved()).toEqual(['a*', 'b']);
  });
  it('edits in place: Enter saves, Escape leaves it, nothing removes it', async () => {
    put('a', 'b');
    vi.spyOn(notify, 'undo').mockReturnValue('');
    const c = await show();
    const edit = async (from: string, to: string, key: string) => {
      await click(named(c, `Edit ${from}`));
      const t = c.querySelector('textarea') as HTMLTextAreaElement;
      await type(t, to);
      await press(t, key);
      expect(c.querySelector('textarea')).toBeNull();
    };
    await edit('a', 'x', 'Escape');
    expect(saved()).toEqual(['a', 'b']);
    await edit('a', 'x', 'Enter');
    expect(saved()).toEqual(['x', 'b']);
    await edit('x', ' ', 'Enter');
    expect(saved()).toEqual(['b']);
  });
  it('reorders with the arrow keys and says so', async () => {
    put('a', 'b', 'c');
    const c = await show();
    await press(named(c, 'Move a'), 'ArrowDown');
    expect(saved()).toEqual(['b', 'a', 'c']);
    expect(c.querySelector('[aria-live]')?.textContent).toBe('Moved to 2 of 3');
    await press(named(c, 'Move a'), 'End');
    expect(saved()).toEqual(['b', 'c', 'a']);
  });
  it('in a small box shows the ring and the next thing to do', async () => {
    put('a', 'b');
    const c = await show({ w: 184, h: 123 });
    expect(c.querySelector('ul')).toBeNull();
    expect(named(c, '0 of 2 done')).toBeTruthy();
    await click(c.querySelector('input[type="checkbox"]') as Element);
    expect(saved()).toEqual(['a*', 'b']);
  });
  it('magnified in the smallest box is only the ring, no wider than its room', async () => {
    put('a', 'b');
    const c = await show({ w: 102, h: 68, title: false });
    const ring = named(c, '0 of 2 done');
    expect(Number.parseFloat((ring.firstElementChild as HTMLElement).style.height)).toBeLessThanOrEqual(68 - 28);
    expect(ring.nextElementSibling?.className).toContain('hidden');
  });
  it('in the gallery shows a sample and saves nothing', async () => {
    const c = await show({ preview: true });
    expect(c.querySelectorAll('li').length).toBeGreaterThan(3);
    await click(c.querySelector('input[type="checkbox"]') as Element);
    await type(field(c), 'x');
    await press(field(c), 'Enter');
    expect(useWidgetDataStore.getState().data).toEqual({});
  });
});
