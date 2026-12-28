import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { notify } from '@/lib/toast';
import { click, mount, run } from '@/test/render';
import { useWidgetDataStore } from '../../data';
import { WidgetFrame, type WidgetPlace } from '../../frame';
import { shrink } from './album';
import { type Album, type Every, MAX_PICTURES } from './logic';
import Widget from './Widget';

// happy-dom has no IndexedDB
const disk = vi.hoisted(() => ({ files: new Map<string, Blob>(), full: false, broken: '' }));
vi.mock('@/lib/assets', async (original) => ({
  ...(await original<typeof import('@/lib/assets')>()),
  putAsset: async (id: string, blob: Blob) => {
    if (disk.full) throw new DOMException('full', 'QuotaExceededError');
    disk.files.set(id, blob);
  },
  getAsset: async (id: string) => {
    if (disk.broken === id) throw new DOMException('broken', 'UnknownError');
    return disk.files.get(id);
  },
  hasAsset: async (id: string) => disk.files.has(id),
  deleteAssets: async (ids: readonly string[]) => {
    for (const id of ids) disk.files.delete(id);
  },
}));

const PLACE: WidgetPlace = { canvas: true, frame: 'bare', title: false, preview: false, w: 324, h: 258 };
let unmount: (() => Promise<void>) | null = null;
let live = new Set<string>();
const settle = () => run(() => new Promise((r) => setTimeout(r, 20)));
const show = async (place: Partial<WidgetPlace> = {}, every: Every = 'tab') => {
  const m = await mount(
    createElement(
      WidgetFrame.Provider,
      { value: { ...PLACE, ...place } },
      createElement(Widget, { id: 'w1', config: { every, fit: true }, setConfig: () => {} }),
    ),
  );
  unmount = m.unmount;
  await settle();
  return m.container;
};
const saved = () => useWidgetDataStore.getState().data.w1 as Album | undefined;
const seed = (...n: string[]) => {
  for (const x of n) disk.files.set(`widget-${x}`, new Blob([x], { type: 'image/webp' }));
  useWidgetDataStore.setState({ data: { w1: { assets: n.map((x) => `widget-${x}`), last: '', day: '' } } });
};
const file = (name: string, type = 'image/png') => new File(['x'], name, { type });
const drop = async (c: Element, files: File[]) => {
  await run(() => {
    const e = new Event('drop', { bubbles: true, cancelable: true });
    Object.assign(e, { dataTransfer: { types: ['Files'], files } });
    c.querySelector('[aria-label="Pictures"]')?.dispatchEvent(e);
  });
  await settle();
};
const button = (c: Element, name: string) => c.querySelector(`button[aria-label="${name}"]`) as HTMLButtonElement;
const alt = (c: Element) => [...c.querySelectorAll('img[alt]')].at(-1)?.getAttribute('alt');

beforeEach(() => {
  disk.files.clear();
  disk.full = false;
  disk.broken = '';
  live = new Set();
  let n = 0;
  vi.spyOn(URL, 'createObjectURL').mockImplementation(() => {
    const u = `blob:test/${++n}`;
    live.add(u);
    return u;
  });
  vi.spyOn(URL, 'revokeObjectURL').mockImplementation((u) => void live.delete(u));
  vi.spyOn(HTMLImageElement.prototype, 'decode').mockResolvedValue(undefined);
  vi.spyOn(shrink, 'run').mockImplementation(async (f) => f);
  useWidgetDataStore.setState({ data: {} });
});
afterEach(async () => {
  await unmount?.();
  unmount = null;
  expect(live.size, 'object URLs left behind').toBe(0);
  vi.restoreAllMocks();
});

describe('photos', () => {
  it('keeps the pictures of a drop, and shows the first of them', async () => {
    const c = await show();
    expect(c.textContent).toContain('Add pictures');
    await drop(c, [file('a.png'), file('b.txt', 'text/plain'), file('c.jpg', 'image/jpeg')]);
    expect(saved()?.assets).toHaveLength(2);
    expect([...disk.files.keys()].sort()).toEqual([...(saved()?.assets ?? [])].sort());
    expect(alt(c)).toBe('Yours, 1 of 2');
  });
  it('says so when it is not a picture, or there is no room', async () => {
    const error = vi.spyOn(notify, 'error').mockReturnValue('');
    const c = await show();
    await drop(c, [file('b.txt', 'text/plain')]);
    expect(error.mock.calls[0]?.[0]).toBe('Those aren’t pictures');
    disk.full = true;
    await drop(c, [file('a.png'), file('b.png')]);
    expect(error).toHaveBeenCalledTimes(2);
    expect(error.mock.calls[1]?.[0]).toBe('There’s no room left for pictures');
    expect(saved()).toBeUndefined();
  });
  it('holds thirty, and leaves no file behind for the one too many', async () => {
    seed(...Array.from({ length: MAX_PICTURES }, (_, i) => `p${i}`));
    vi.spyOn(notify, 'info').mockReturnValue('');
    const c = await show();
    await drop(c, [file('a.png')]);
    expect(saved()?.assets).toHaveLength(MAX_PICTURES);
    expect(disk.files.size).toBe(MAX_PICTURES);
  });
  it('shows the next one in each new tab, and the same one all day', async () => {
    seed('a', 'b', 'c');
    await show();
    expect(saved()?.last).toBe('widget-a');
    await unmount?.();
    const c = await show();
    expect(saved()?.last).toBe('widget-b');
    await click(button(c, 'Next picture'));
    await settle();
    expect(alt(c)).toBe('Yours, 3 of 3');
    await unmount?.();
    await show({}, 'day');
    expect(saved()?.last).toBe('widget-c');
  });
  it('removes a picture with its file, and Undo brings both back', async () => {
    seed('a', 'b');
    const undo = vi.spyOn(notify, 'undo').mockReturnValue('');
    const c = await show();
    await click(button(c, 'Remove this picture'));
    await settle();
    expect(saved()?.assets).toEqual(['widget-b']);
    expect([...disk.files.keys()]).toEqual(['widget-b']);
    await run(() => undo.mock.calls[0]?.[1]());
    await settle();
    expect(saved()?.assets).toEqual(['widget-a', 'widget-b']);
    expect(disk.files.has('widget-a')).toBe(true);
  });
  it('keeps a file another frame still shows', async () => {
    seed('a', 'b');
    useWidgetDataStore.getState().put('copy', { assets: ['widget-a'] });
    vi.spyOn(notify, 'undo').mockReturnValue('');
    const c = await show();
    await click(button(c, 'Remove this picture'));
    await settle();
    expect(disk.files.has('widget-a')).toBe(true);
  });
  it('passes over missing files, and explains when all are missing', async () => {
    seed('a', 'b');
    disk.files.delete('widget-a');
    let c = await show();
    await settle();
    expect(alt(c)).toBe('Yours, 1 of 1');
    expect(saved()?.assets).toHaveLength(2); // nothing is thrown away unasked
    await unmount?.();
    disk.files.clear();
    c = await show();
    await settle();
    expect(c.textContent).toContain('2 pictures not on this device');
    await drop(c, [file('new.png')]);
    expect(saved()?.assets).toHaveLength(1);
  });
  it('takes new pictures though a full frame has lost all of its own', async () => {
    seed(...Array.from({ length: MAX_PICTURES }, (_, i) => `p${i}`));
    disk.files.clear();
    const info = vi.spyOn(notify, 'info').mockReturnValue('');
    const c = await show();
    await settle();
    await drop(c, [file('a.png')]);
    expect(info).not.toHaveBeenCalled();
    expect(saved()?.assets).toHaveLength(1);
    expect(alt(c)).toBe('Yours, 1 of 1');
  });
  it('takes a second drop while the first is being added', async () => {
    const c = await show();
    await run(() => {
      for (const name of ['a.png', 'b.png']) {
        const e = new Event('drop', { bubbles: true, cancelable: true });
        Object.assign(e, { dataTransfer: { types: ['Files'], files: [file(name)] } });
        c.querySelector('[aria-label="Pictures"]')?.dispatchEvent(e);
      }
    });
    await settle();
    expect(saved()?.assets).toHaveLength(2);
  });
  it('leaves no file behind when there is no place to put a picture back', async () => {
    seed(...Array.from({ length: MAX_PICTURES }, (_, i) => `p${i}`));
    const undo = vi.spyOn(notify, 'undo').mockReturnValue('');
    const c = await show();
    await click(button(c, 'Remove this picture'));
    await settle();
    await drop(c, [file('a.png')]);
    await run(() => undo.mock.calls[0]?.[1]());
    await settle();
    expect(saved()?.assets).toHaveLength(MAX_PICTURES);
    expect(disk.files.size).toBe(MAX_PICTURES);
  });
  it('never leaves another picture up in place of one that cannot be read', async () => {
    seed('a', 'b');
    disk.broken = 'widget-b';
    const c = await show();
    await click(button(c, 'Next picture'));
    await settle();
    expect(c.querySelector('img')).toBeNull();
    expect(c.textContent).toContain('couldn’t be read');
  });
  it('a new day begun by another tab shows the same picture here', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 2, 1, 12) });
    try {
      seed('a', 'b', 'c');
      const c = await show({}, 'day');
      expect(alt(c)).toBe('Yours, 1 of 3');
      await run(() => useWidgetDataStore.getState().put('w1', { ...(saved() as Album), last: 'widget-b', day: '2026-03-02' }));
      vi.setSystemTime(new Date(2026, 2, 2, 0, 1));
      await run(() => {
        window.dispatchEvent(new Event('focus'));
      });
      await settle();
      expect(alt(c)).toBe('Yours, 2 of 3');
      expect(saved()?.last).toBe('widget-b');
    } finally {
      vi.useRealTimers();
    }
  });
  it('a pasted picture goes to the frame under the pointer, not also to the one with the focus', async () => {
    seed('a', 'b');
    const frame = (id: string) => createElement(Widget, { key: id, id, config: { every: 'tab' as Every, fit: true }, setConfig: () => {} });
    const m = await mount(createElement(WidgetFrame.Provider, { value: PLACE }, frame('w1'), frame('w2')));
    unmount = m.unmount;
    await settle();
    const [one, two] = [...m.container.querySelectorAll('[aria-label="Pictures"]')] as [Element, Element];
    button(one, 'Next picture').focus();
    const matches = Element.prototype.matches;
    vi.spyOn(Element.prototype, 'matches').mockImplementation(function (this: Element, q: string) {
      return q === ':hover' ? this === two : matches.call(this, q);
    });
    const e = new Event('paste', { bubbles: true, cancelable: true });
    Object.assign(e, { clipboardData: { files: [file('a.png')] } });
    await run(() => {
      document.body.dispatchEvent(e);
    });
    await settle();
    expect(saved()?.assets).toHaveLength(2);
    expect((useWidgetDataStore.getState().data.w2 as Album | undefined)?.assets).toHaveLength(1);
  });
  it('shows only the buttons there is room for', async () => {
    seed('a', 'b');
    const c = await show({ w: 71, h: 53 }); // the smallest frame at the largest zoom
    expect([...c.querySelectorAll('button')].map((b) => b.getAttribute('aria-label'))).toEqual(['Next picture', 'Add pictures']);
  });
  it('in the gallery draws a picture of its own and touches nothing', async () => {
    const c = await show({ preview: true });
    expect(c.querySelector('[role="img"] svg')).not.toBeNull();
    expect(c.querySelector('img, input, button')).toBeNull();
    expect(useWidgetDataStore.getState().data).toEqual({});
  });
});
