import { MotionGlobalConfig } from 'motion/react';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TooltipProvider } from '@/components/ui';
import { HomeView } from '@/features/home/HomeView';
import { notify } from '@/lib/toast';
import { useAuthStore } from '@/store/useAuthStore';
import { LOADERS, limitsFor } from './catalog';
import { hasRoom, useEditor } from './editor';
import { cleanCanvas, type Item, MAX_ITEMS, placesFor } from './model';
import { useHomeCanvasStore } from './store';

vi.mock('@/features/activity/ActivityDock', () => ({ ActivityDock: () => null }));

let root: Root;
let box: HTMLElement;
const $ = <T extends HTMLElement>(sel: string) => box.querySelector<T>(sel);
const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 60))));
const ids = () => [...box.querySelectorAll<HTMLElement>('[data-canvas-item]')].map((e) => e.dataset.canvasItem);
async function show() {
  await act(async () => root.render(createElement(TooltipProvider, null, createElement(HomeView))));
  await vi.waitFor(async () => {
    await settle();
    if (!$('[data-home-canvas], .home-search')) throw new Error('not yet');
  });
}
const signIn = (yes: boolean) =>
  useAuthStore.setState(yes ? { status: 'signedIn', user: { id: 'u', email: 'a@b.c', provider: 'github', name: 'A' } } : { status: 'guest', user: null });
const page = (items: Array<{ id: string; type: string; config?: object }>) =>
  useHomeCanvasStore.setState({ mode: 'custom', started: true, removed: [], canvas: cleanCanvas({ items }) });

beforeEach(() => {
  MotionGlobalConfig.skipAnimations = true;
  localStorage.clear();
  signIn(true);
  box = document.createElement('div');
  document.body.append(box);
  root = createRoot(box);
});
afterEach(async () => {
  MotionGlobalConfig.skipAnimations = false;
  if (useEditor.getState().open) act(() => useEditor.getState().cancel());
  await act(async () => root.unmount());
  box.remove();
  vi.restoreAllMocks();
});

describe('the custom Home', () => {
  it('draws the items, and says so for one it doesn’t know', async () => {
    page([
      { id: 'a', type: 'clock' },
      { id: 'b', type: 'from-the-future' },
    ]);
    await show();
    await vi.waitFor(async () => {
      await settle();
      expect($('[data-canvas-item=clock] h1')).not.toBeNull();
    });
    expect(ids()).toEqual(['clock', 'from-the-future']);
    expect($('[data-canvas-item=from-the-future]')?.textContent).toContain('newer version');
  });

  it('is not for guests: they keep the simple Home and get no way into the editor', async () => {
    page([{ id: 'a', type: 'clock' }]);
    signIn(false);
    await show();
    expect($('[data-home-canvas]')).toBeNull();
    expect($('.home-search')).not.toBeNull();
    expect($('[aria-label="Customise Home"]')).toBeNull();
  });

  it('one broken widget leaves the others standing, and can be tried again', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    let broken = true;
    LOADERS.testBroken = async () => {
      if (broken) throw new Error('chunk');
      return { default: () => createElement('p', null, 'fine now') };
    };
    // (borrow a known type's description)
    const real = LOADERS.water as NonNullable<(typeof LOADERS)[string]>;
    LOADERS.water = LOADERS.testBroken;
    try {
      page([
        { id: 'a', type: 'clock' },
        { id: 'w', type: 'water' },
      ]);
      await show();
      await vi.waitFor(() => expect($('[data-canvas-item=water]')?.textContent).toContain('stopped working'));
      expect($('[data-canvas-item=clock]')).not.toBeNull();
      broken = false;
      await act(async () => $('[data-canvas-item=water] button')?.click());
      await vi.waitFor(async () => {
        await settle();
        expect($('[data-canvas-item=water]')?.textContent).toBe('fine now');
      });
    } finally {
      LOADERS.water = real;
      delete LOADERS.testBroken;
    }
  });

  it('is edited from the keyboard: select, move, resize, remove, undo, done', async () => {
    page([
      { id: 'a', type: 'clock' },
      { id: 'q', type: 'quote' },
    ]);
    await show();
    await act(async () => useEditor.getState().start());
    await vi.waitFor(async () => {
      await settle();
      expect($('[data-edit-item=q]')).not.toBeNull();
      expect(box.textContent).toContain('Done');
    });
    expect($('[data-canvas-item=quote]')?.hasAttribute('inert')).toBe(true);
    const item = () => $('[data-edit-item=q]') as HTMLElement;
    const press = (key: string, more: KeyboardEventInit = {}) =>
      act(async () => void item().dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...more })));
    const at = () => useEditor.getState().draft?.small?.q;
    await act(async () => item().focus());
    act(() => useEditor.getState().select('q'));
    await press('ArrowDown');
    const first = at();
    await press('ArrowDown');
    expect(at()?.y).toBe((first?.y ?? 0) + 1);
    await press('ArrowDown', { shiftKey: true });
    expect(at()?.h).toBe((first?.h ?? 0) + 1);
    // said aloud, and the item's own tools are the next stop of the Tab key
    expect($('#home-editor-help + [role=status]')?.textContent).toBe(item().getAttribute('aria-label'));
    expect(item().parentElement?.nextElementSibling?.hasAttribute('data-item-tools')).toBe(true);
    expect(useEditor.getState().past).toHaveLength(1); // one run of arrow keys is one step
    await press('Delete');
    expect(ids()).toEqual(['clock']);
    await act(async () => void window.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', code: 'KeyZ', ctrlKey: true, metaKey: true, bubbles: true })));
    act(() => useEditor.getState().past.length === 2 && useEditor.getState().undo());
    expect(ids()).toEqual(['clock', 'quote']);
    const done = [...box.querySelectorAll('button')].find((b) => b.textContent === 'Done');
    await act(async () => done?.click());
    expect(useEditor.getState().open).toBe(false);
    expect(useHomeCanvasStore.getState().canvas.small?.q).toEqual({ ...first, y: (first?.y ?? 0) + 1, h: (first?.h ?? 0) + 1 });
  });

  it('takes a size typed digit by digit, and says when the page is full', async () => {
    page([
      { id: 'q', type: 'quote' },
      { id: 'w', type: 'water' },
    ]);
    await show();
    await act(async () => useEditor.getState().start({ select: 'q' }));
    const field = () => [...document.querySelectorAll('label')].find((l) => l.textContent === 'Height')?.querySelector('input') as HTMLInputElement;
    await vi.waitFor(async () => {
      await settle();
      expect(field()).toBeTruthy();
    });
    const before = placesFor(useHomeCanvasStore.getState().canvas, 'small', limitsFor(useHomeCanvasStore.getState().canvas.items));
    const type = (value: string) =>
      act(async () => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(field(), value);
        field().dispatchEvent(new Event('input', { bubbles: true }));
      });
    await act(async () => field().focus());
    await type('60');
    await type('6');
    expect(field().value).toBe('6');
    await type('7');
    // the neighbour that a 60 had pushed away is back where it was
    expect(useEditor.getState().draft?.small).toEqual(before);
    expect(useEditor.getState().past).toHaveLength(1);

    const info = vi.spyOn(notify, 'info').mockImplementation(() => '');
    act(() =>
      useEditor.getState().change((c) => ({ ...c, items: Array.from({ length: MAX_ITEMS }, (_, i) => ({ ...(c.items[0] as Item), id: i ? `n${i}` : 'q' })) })),
    );
    expect(hasRoom()).toBe(false);
    expect(info).toHaveBeenCalledTimes(1);
  });

  it('a widget there can only be one of can’t be dragged in a second time', async () => {
    page([{ id: 'q', type: 'quote' }]);
    await show();
    await act(async () => useEditor.getState().start({ panel: 'widgets' }));
    const card = () => $<HTMLButtonElement>('[aria-label^="Quote of the day, already"]');
    await vi.waitFor(async () => {
      await settle();
      expect(card()).not.toBeNull();
    });
    const send = (target: EventTarget, type: string, x: number) =>
      act(
        async () =>
          void target.dispatchEvent(new PointerEvent(type, { bubbles: true, button: 0, pointerId: 1, pointerType: 'mouse', clientX: x, clientY: 50 })),
      );
    await send(card() as HTMLElement, 'pointerdown', 300);
    await send(window, 'pointermove', 100);
    await send(window, 'pointerup', 100);
    expect(useEditor.getState().draft?.items.map((i) => i.type)).toEqual(['quote']);
  });
});
