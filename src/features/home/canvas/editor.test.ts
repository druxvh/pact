import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useAuthStore } from '@/store/useAuthStore';
import { cleanData, MAX_DATA, useWidgetDataStore } from './data';
import { openItemSettings, setItemConfig, useEditor } from './editor';
import { cleanCanvas } from './model';
import { patchItem, placeItem, removeItem } from './ops';
import { newItemId, useHomeCanvasStore } from './store';

const deleted = vi.hoisted(() => vi.fn(async (_: readonly string[]) => {}));
vi.mock('@/lib/assets', async (real) => ({ ...(await real<typeof import('@/lib/assets')>()), deleteAssets: deleted }));

const home = () => useHomeCanvasStore.getState();
const ed = () => useEditor.getState();
const idOf = (type: string) => (ed().draft ?? home().canvas).items.find((i) => i.type === type)?.id ?? '';

beforeEach(() => {
  localStorage.clear();
  deleted.mockClear();
  if (ed().open) ed().cancel();
  useHomeCanvasStore.setState({ mode: 'simple', started: false, canvas: cleanCanvas(null), removed: [] });
  useWidgetDataStore.setState({ data: {} });
  useAuthStore.setState({ status: 'signedIn', user: { id: 'u', email: 'a@b.c', provider: 'github', name: 'A' } });
});

describe('the first time', () => {
  it('starts from the page as it is, once', () => {
    home().setMode('custom');
    expect(home().canvas.items.map((i) => i.type)).toEqual(expect.arrayContaining(['clock', 'search', 'shortcuts']));
    const first = home().canvas;
    home().setMode('simple');
    home().setMode('custom');
    expect(home().canvas).toBe(first);
  });

  it('makes ids the sanitiser accepts', () => {
    for (let i = 0; i < 50; i++) expect(newItemId()).toMatch(/^[A-Za-z0-9_-]{1,40}$/);
  });
});

describe('editing', () => {
  it('saves nothing until Done', () => {
    ed().start();
    const clock = idOf('clock');
    const before = home().canvas;
    ed().change((c) => removeItem(c, clock));
    expect(home().canvas).toBe(before);
    ed().done();
    expect(home().canvas.items.some((i) => i.id === clock)).toBe(false);
    expect(home().removed.map((i) => i.id)).toEqual([clock]);
    expect(home().mode).toBe('custom');
  });

  it('cancel puts everything back, the simple Home included', () => {
    ed().start();
    ed().change((c) => removeItem(c, idOf('clock')));
    ed().cancel();
    expect(home().mode).toBe('simple');
    expect(home().canvas.items.some((i) => i.type === 'clock')).toBe(true);
    expect(ed().open).toBe(false);
  });

  it('undoes and redoes; steps with one mark are one', () => {
    ed().start();
    const clock = idOf('clock');
    const start = ed().draft;
    for (const zoom of [1.1, 1.2, 1.3]) ed().change((c) => patchItem(c, clock, { zoom }), 'zoom');
    ed().change((c) => removeItem(c, clock));
    expect(ed().past).toHaveLength(2);
    ed().undo();
    expect(ed().draft?.items.find((i) => i.id === clock)?.zoom).toBe(1.3);
    ed().undo();
    expect(ed().draft).toBe(start);
    ed().undo();
    ed().redo();
    ed().redo();
    ed().redo();
    expect(ed().draft?.items.some((i) => i.id === clock)).toBe(false);
  });

  it('a change that changes nothing is not a step', () => {
    ed().start();
    ed().change((c) => placeItem(c, 'wide', 'nobody', { x: 0, y: 0, w: 1, h: 1 }, () => ({ minW: 1, minH: 1 })));
    expect(ed().past).toHaveLength(0);
  });

  it('lets go of an item that is no longer there', () => {
    ed().start();
    ed().select(idOf('clock'), true);
    ed().change((c) => removeItem(c, idOf('clock')));
    expect(ed()).toMatchObject({ selected: null, settings: false });
  });

  it('a widget asks for its settings', () => {
    home().setMode('custom');
    const clock = idOf('clock');
    openItemSettings(clock);
    expect(ed()).toMatchObject({ open: true, selected: clock, settings: true });
  });

  it('settings go to the working copy while editing, and to the store otherwise', () => {
    home().setMode('custom');
    const clock = idOf('clock');
    setItemConfig(clock, { seconds: true });
    expect(home().canvas.items.find((i) => i.id === clock)?.config.seconds).toBe(true);
    ed().start();
    setItemConfig(clock, { seconds: false });
    expect(home().canvas.items.find((i) => i.id === clock)?.config.seconds).toBe(true);
    ed().done();
    expect(home().canvas.items.find((i) => i.id === clock)?.config.seconds).toBe(false);
  });
});

describe('interruptions', () => {
  it('undo and redo wait until a drag is over', () => {
    ed().start();
    ed().change((c) => removeItem(c, idOf('clock')));
    const { draft } = ed();
    if (!draft) throw new Error('no draft');
    ed().setDrag({ id: idOf('search'), places: draft.wide, place: { x: 0, y: 0, w: 1, h: 1 }, at: { left: 0, top: 0, width: 1, height: 1 }, guides: [] });
    ed().undo();
    expect(ed().draft).toBe(draft); // (its places were worked out from this canvas: on another one, items would end up without a place)
    ed().setDrag(null);
    ed().undo();
    expect(ed().past).toHaveLength(0);
    // Saved (⌘S) with the button still down: what the pointer does next is nobody's
    ed().done();
    ed().setDrag({ id: null, places: {}, place: { x: 0, y: 0, w: 1, h: 1 }, at: { left: 0, top: 0, width: 1, height: 1 }, guides: [] });
    expect(ed().drag).toBeNull();
  });

  it('comes back when the simple Home was switched on in the meantime (Settings, another tab)', () => {
    ed().start();
    ed().change((c) => removeItem(c, idOf('clock')));
    const { draft } = ed();
    home().setMode('simple');
    ed().start({ panel: 'widgets' });
    expect(home().mode).toBe('custom');
    expect(ed()).toMatchObject({ open: true, draft, panel: 'widgets' });
  });

  it('changes undone after Cancel come back with what their widgets hold', () => {
    vi.useFakeTimers();
    try {
      ed().start();
      const clock = ed().draft?.items.find((i) => i.type === 'clock');
      if (!clock) throw new Error('no clock');
      useWidgetDataStore.getState().put(clock.id, { a: 1 });
      const copy = ed().copyOf(clock);
      ed().change((c) => ({ ...c, items: [...c.items, copy], wide: { ...c.wide, [copy.id]: { x: 0, y: 40, w: 9, h: 9 } } }));
      const left = ed().draft;
      const back = ed().cancel();
      expect(ed().open).toBe(false);
      back();
      expect(ed().draft).toEqual(left);
      vi.advanceTimersByTime(600_000);
      expect(useWidgetDataStore.getState().data[copy.id]).toEqual({ a: 1 });
      ed().cancel();
      vi.advanceTimersByTime(600_000);
      expect(Object.keys(useWidgetDataStore.getState().data)).toEqual([clock.id]);
    } finally {
      vi.useRealTimers();
    }
  });

  it('asks before the tab is closed on unsaved work, on whichever page it is; not when the page must start over', () => {
    const leaves = () => window.dispatchEvent(new Event('beforeunload', { cancelable: true }));
    ed().start();
    expect(leaves()).toBe(true);
    ed().change((c) => removeItem(c, idOf('clock')));
    expect(leaves()).toBe(false);
    ed().done();
    expect(leaves()).toBe(true);
  });
});

describe('what widgets hold', () => {
  it('is copied with a duplicate and dropped when the duplicate is given up', () => {
    ed().start();
    const clock = ed().draft?.items.find((i) => i.type === 'clock');
    if (!clock) throw new Error('no clock');
    useWidgetDataStore.getState().put(clock.id, { a: 1 });
    const copy = ed().copyOf(clock);
    expect(useWidgetDataStore.getState().data[copy.id]).toEqual({ a: 1 });
    ed().cancel();
    expect(Object.keys(useWidgetDataStore.getState().data)).toEqual([clock.id]);
  });

  it('survives a removal until it drops off the list, and pictures go only when nobody names them', () => {
    const it0 = { id: 'photo1', type: 'photo', frame: 'card', title: true, zoom: 1, config: {} } as const;
    useWidgetDataStore.setState({ data: { photo1: { assets: ['widget-a', 'widget-shared', 'wallpaper'] }, other: { assets: ['widget-shared'] } } });
    home().keepRemoved(it0);
    expect(useWidgetDataStore.getState().data.photo1).toBeDefined();
    for (let i = 0; i < 40; i++) home().keepRemoved({ ...it0, id: `r${i}` });
    expect(useWidgetDataStore.getState().data.photo1).toBeUndefined();
    expect(deleted.mock.calls).toEqual([[['widget-a']]]);
  });

  it('is cleaned on the way in and bounded', () => {
    expect(cleanData({ ok: { a: 1 }, 'bad id': 1, big: 'x'.repeat(10) })).toEqual({ ok: { a: 1 }, big: 'x'.repeat(10) });
    expect(cleanData([1])).toEqual({});
    useWidgetDataStore.getState().put(
      'huge',
      Array.from({ length: 20 }, () => 'x'.repeat(MAX_DATA / 10)),
    );
    expect(useWidgetDataStore.getState().data.huge).toBeUndefined();
  });
});
