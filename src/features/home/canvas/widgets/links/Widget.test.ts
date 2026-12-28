import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as ui from '@/components/ui/confirm';
import * as ext from '@/lib/ext';
import { notify } from '@/lib/toast';
import { click, mount, press, run, type } from '@/test/render';
import { useWidgetDataStore } from '../../data';
import { WidgetFrame, type WidgetPlace } from '../../frame';
import type { Folder } from './logic';
import Widget from './Widget';

vi.mock('@/lib/ext', async (original) => ({ ...(await original<typeof import('@/lib/ext')>()), openUrl: vi.fn() }));
vi.mock('@/components/ui/confirm', async (original) => ({ ...(await original<typeof import('@/components/ui/confirm')>()), confirm: vi.fn() }));
const openUrl = vi.mocked(ext.openUrl);
const confirm = vi.mocked(ui.confirm);

const PLACE: WidgetPlace = { canvas: true, frame: 'card', title: true, preview: false, w: 268, h: 258 };
let unmount: (() => Promise<void>) | null = null;
const show = async (place: Partial<WidgetPlace> = {}, look: 'list' | 'icons' = 'list') => {
  const m = await mount(
    createElement(
      WidgetFrame.Provider,
      { value: { ...PLACE, ...place } },
      createElement(Widget, { id: 'w1', config: { name: 'Work', look }, setConfig: () => {} }),
    ),
  );
  unmount = m.unmount;
  return m.container;
};
const seed = (n: number) =>
  useWidgetDataStore.setState({ data: { w1: { links: Array.from({ length: n }, (_, i) => ({ id: `l${i}`, title: `L${i}`, url: `https://l${i}.com/` })) } } });
const saved = () => (useWidgetDataStore.getState().data.w1 as Folder | undefined)?.links.map((l) => `${l.title} ${l.url}`);
const openAll = (c: Element) => c.querySelector('button[aria-label="Open all"]') as Element;
const drop = (c: Element, data: Record<string, string>) =>
  run(() => {
    const e = new Event('drop', { bubbles: true, cancelable: true });
    Object.assign(e, { dataTransfer: { types: Object.keys(data), getData: (t: string) => data[t] ?? '' } });
    c.querySelector('section')?.dispatchEvent(e);
  });

beforeEach(() => {
  useWidgetDataStore.setState({ data: {} });
  openUrl.mockClear();
  confirm.mockReset();
});
afterEach(async () => {
  await unmount?.();
  unmount = null;
  vi.restoreAllMocks();
});

describe('links', () => {
  it('opens here, or in a new tab with a modifier or the middle button', async () => {
    seed(1);
    const c = await show();
    const a = c.querySelector('li a') as HTMLAnchorElement;
    expect(a.href).toBe('https://l0.com/');
    await click(a);
    for (const e of [
      new MouseEvent('click', { metaKey: true, bubbles: true, cancelable: true }),
      new MouseEvent('auxclick', { button: 1, bubbles: true, cancelable: true }),
    ]) {
      await run(() => {
        a.dispatchEvent(e);
      });
      expect(e.defaultPrevented).toBe(true);
    }
    expect(openUrl.mock.calls.map((x) => x[1]?.newTab)).toEqual([false, true, true]);
  });
  it('opens five at once, but asks before six', async () => {
    seed(5);
    let c = await show();
    await click(openAll(c));
    expect(openUrl).toHaveBeenCalledTimes(5);
    expect(confirm).not.toHaveBeenCalled();
    await unmount?.();
    seed(6);
    c = await show();
    confirm.mockResolvedValueOnce(false);
    await click(openAll(c));
    expect(openUrl).toHaveBeenCalledTimes(5);
    confirm.mockResolvedValueOnce(true);
    await click(openAll(c));
    expect(openUrl).toHaveBeenCalledTimes(11);
  });
  it('adds from the dialog, and refuses what may not be opened', async () => {
    const c = await show();
    await click(c.querySelector('button') as Element);
    const url = document.querySelector('#cl-url') as HTMLInputElement;
    const submit = () =>
      run(() => {
        url.form?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      });
    await type(url, 'javascript:alert(1)');
    await submit();
    expect(document.querySelector('#cl-bad')).not.toBeNull();
    expect(saved()).toBeUndefined();
    await type(url, 'github.com');
    await submit();
    expect(saved()).toEqual(['GitHub https://github.com/']);
  });
  it('takes a dropped link once', async () => {
    const info = vi.spyOn(notify, 'info').mockReturnValue('');
    const c = await show();
    const link = { 'text/uri-list': 'https://x.org/p', 'text/html': '<a href="https://x.org/p">A page</a>' };
    await drop(c, link);
    expect(saved()).toEqual(['A page https://x.org/p']);
    await drop(c, link);
    expect(saved()).toHaveLength(1);
    expect(info).toHaveBeenLastCalledWith('That link is already here');
    await drop(c, { 'text/plain': 'just words' });
    expect(info).toHaveBeenLastCalledWith('That isn’t a link', 'Drop a web address.');
  });
  it('leaves a drop on its dialog to the dialog', async () => {
    const c = await show();
    await click(c.querySelector('button') as Element);
    const e = new Event('drop', { bubbles: true, cancelable: true });
    Object.assign(e, { dataTransfer: { types: ['text/plain'], getData: () => 'https://x.org/p' } });
    await run(() => {
      document.querySelector('#cl-url')?.dispatchEvent(e);
    });
    expect(e.defaultPrevented).toBe(false);
    expect(saved()).toBeUndefined();
  });
  it('a drag given up with Escape does not open the link when the button is let go', async () => {
    seed(3);
    const c = await show();
    const a = c.querySelector('li a') as HTMLAnchorElement;
    const point = (name: string, y: number) =>
      a.dispatchEvent(new PointerEvent(name, { bubbles: true, cancelable: true, pointerId: 1, pointerType: 'mouse', isPrimary: true, button: 0, clientY: y }));
    await run(() => {
      point('pointerdown', 0);
      point('pointermove', 9);
    });
    expect(a.closest('li')?.className).toContain('shadow-lg');
    await press(a, 'Escape');
    await run(() => new Promise((r) => setTimeout(r, 10)));
    await run(() => {
      point('pointerup', 9);
      a.click();
    });
    expect(openUrl).not.toHaveBeenCalled();
    await run(() => new Promise((r) => setTimeout(r, 10)));
    await click(a);
    expect(openUrl).toHaveBeenCalledTimes(1);
  });
  it('is reordered with Alt and the arrows', async () => {
    seed(3);
    const c = await show();
    await press(c.querySelector('li a') as Element, 'ArrowDown', { altKey: true });
    expect(saved()?.map((s) => s.slice(0, 2))).toEqual(['L1', 'L0', 'L2']);
  });
  it('shows icons when asked, or when there is no room for rows', async () => {
    seed(3);
    let c = await show({}, 'icons');
    expect(c.querySelector('li a')?.getAttribute('title')).toBe('L0\nl0.com');
    await unmount?.();
    c = await show({ w: 128, h: 96 });
    expect(c.querySelector('li a')?.getAttribute('title')).toBe('L0\nl0.com');
    expect(openAll(c)).toBeNull(); // it is in each link's menu then
  });
  it('in the gallery shows a sample and saves nothing', async () => {
    const c = await show({ preview: true });
    expect(c.querySelectorAll('li a').length).toBeGreaterThan(3);
    await drop(c, { 'text/uri-list': 'https://x.org/p' });
    expect(useWidgetDataStore.getState().data).toEqual({});
  });
});
