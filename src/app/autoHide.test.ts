import { MotionConfig } from 'motion/react';
import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { type ChromeId, useAutoHide } from '@/app/autoHide';
import { HIDE_DELAY_MS, REVEAL_DELAY_MS } from '@/app/reveal';
import { useTourStore } from '@/features/tour/store';
import { useSettingsStore } from '@/store/useSettingsStore';
import { mount, run } from '@/test/render';

/** The one thing the hook asks the browser: which media queries match (a wide window with a mouse, by default). */
let queries: Record<string, boolean>;
const stubMatchMedia = () => {
  window.matchMedia = ((query: string) => ({
    matches: queries[query] ?? false,
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
    onchange: null,
    dispatchEvent: () => false,
  })) as typeof window.matchMedia;
};

/** A stand-in chrome: what Sidebar and TopBar do with the hook, without their content. */
function Probe({ which }: { which: ChromeId }) {
  const hide = useAutoHide(which);
  return createElement(
    'div',
    null,
    hide.zone,
    createElement(
      'aside',
      { 'data-testid': 'chrome', 'data-autohide': hide.state, className: hide.floating, ...hide.chromeProps },
      createElement('button', { type: 'button', 'aria-label': 'inside' }, 'inside'),
      createElement('button', { type: 'button', 'aria-label': 'menu', 'aria-expanded': 'false' }, 'menu'),
    ),
  );
}

let unmount: (() => Promise<void>) | null = null;
const show = async (which: ChromeId = 'sidebar', reduced?: 'always') => {
  const m = await mount(reduced ? createElement(MotionConfig, { reducedMotion: reduced }, createElement(Probe, { which })) : createElement(Probe, { which }));
  unmount = m.unmount;
  return m.container;
};
const chrome = (c: HTMLElement) => c.querySelector('[data-testid=chrome]') as HTMLElement;
const zone = (c: HTMLElement) => c.querySelector('[data-edge-zone]') as HTMLElement | null;
const state = (c: HTMLElement) => chrome(c).dataset.autohide;
const pointer = (el: Element, type: 'pointerover' | 'pointerout', init: PointerEventInit = {}) =>
  run(() => {
    el.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, relatedTarget: null, ...init }));
  });
const advance = (ms: number) => run(() => void vi.advanceTimersByTime(ms));

/** happy-dom does not know `:focus-visible`: say whether the browser would have drawn the focus ring (keyboard) or not (a click). */
const focusRing = (visible: boolean) => {
  const real = Element.prototype.matches;
  vi.spyOn(Element.prototype, 'matches').mockImplementation(function (this: Element, selector: string) {
    return selector === ':focus-visible' ? visible : real.call(this, selector);
  });
};

beforeEach(() => {
  vi.useFakeTimers();
  queries = { '(min-width: 768px)': true, '(hover: hover)': true };
  stubMatchMedia();
  useSettingsStore.setState({ autoHideSidebar: true, autoHideTopBar: true });
  useTourStore.setState({ active: false, kind: 'full', index: 0 });
});
afterEach(async () => {
  await unmount?.();
  unmount = null;
  vi.useRealTimers();
  vi.restoreAllMocks();
  useSettingsStore.setState({ autoHideSidebar: false, autoHideTopBar: false });
  useTourStore.setState({ active: false, index: 0 });
  document.body.innerHTML = '';
});

describe('when auto-hide is not in force', () => {
  it('does nothing while the setting is off: no hot zone, in the flow, nothing to slide', async () => {
    useSettingsStore.setState({ autoHideSidebar: false });
    const c = await show('sidebar');
    expect(zone(c)).toBeNull();
    expect(state(c)).toBeUndefined();
    expect(chrome(c).className).not.toMatch(/absolute|translate|opacity-0/);
  });

  it('never hides on a narrow window — the bottom bar and the top bar stay (they carry the account menu there)', async () => {
    queries['(min-width: 768px)'] = false;
    for (const which of ['sidebar', 'topBar'] as const) {
      await unmount?.();
      const c = await show(which);
      expect(zone(c), which).toBeNull();
      expect(state(c), which).toBeUndefined();
      expect(chrome(c).className, which).not.toMatch(/absolute|translate|opacity-0/);
    }
  });

  it('never hides for a pointer that cannot hover (a touch screen has no edge to rest at)', async () => {
    queries['(hover: hover)'] = false;
    const c = await show('topBar');
    expect(zone(c)).toBeNull();
    expect(state(c)).toBeUndefined();
  });

  it('the two pieces follow their own setting', async () => {
    useSettingsStore.setState({ autoHideSidebar: true, autoHideTopBar: false });
    const c = await show('topBar');
    expect(state(c)).toBeUndefined();
    await unmount?.();
    const d = await show('sidebar');
    expect(state(d)).toBe('hidden');
  });
});

describe('when it is on', () => {
  it('starts hidden: floating over the page, moved off its edge and faded, with a thin hot zone along that edge', async () => {
    const c = await show('sidebar');
    expect(state(c)).toBe('hidden');
    expect(chrome(c).className).toMatch(/absolute/);
    expect(chrome(c).className).toMatch(/-translate-x-full/);
    expect(chrome(c).className).toMatch(/pointer-events-none/);
    expect(chrome(c).className).toMatch(/opacity-0/);
    expect(zone(c)?.dataset.edgeZone).toBe('sidebar');
    expect(zone(c)?.className).toMatch(/left-0/);
    expect(zone(c)?.className).toMatch(/w-4/); // 16px: close, not the very edge
    expect(zone(c)?.getAttribute('aria-hidden')).toBe('true');
  });

  it('the top bar slides up and has its zone along the top edge', async () => {
    const c = await show('topBar');
    expect(state(c)).toBe('hidden');
    expect(chrome(c).className).toMatch(/-translate-y-full/);
    expect(zone(c)?.className).toMatch(/top-0/);
    expect(zone(c)?.className).toMatch(/h-4/);
  });

  it('shows once the pointer has rested in the zone, in place (translate 0, opaque, takes the pointer), and hides after it leaves', async () => {
    const c = await show('sidebar');
    await pointer(zone(c) as HTMLElement, 'pointerover');
    await advance(REVEAL_DELAY_MS - 1);
    expect(state(c)).toBe('hidden');
    await advance(1);
    expect(state(c)).toBe('shown');
    expect(chrome(c).className).toMatch(/translate-x-0/);
    expect(chrome(c).className).toMatch(/opacity-100/);
    expect(chrome(c).className).not.toMatch(/pointer-events-none/);
    await pointer(zone(c) as HTMLElement, 'pointerout');
    await advance(HIDE_DELAY_MS - 1);
    expect(state(c)).toBe('shown');
    await advance(1);
    expect(state(c)).toBe('hidden');
  });

  it('a pointer that only crosses the zone shows nothing', async () => {
    const c = await show('topBar');
    await pointer(zone(c) as HTMLElement, 'pointerover');
    await advance(REVEAL_DELAY_MS - 30);
    await pointer(zone(c) as HTMLElement, 'pointerout');
    await advance(10_000);
    expect(state(c)).toBe('hidden');
  });

  it('a held-down button (a drag, a text selection reaching the edge) is not a request for the chrome', async () => {
    const c = await show('sidebar');
    await pointer(zone(c) as HTMLElement, 'pointerover', { buttons: 1 });
    await advance(10_000);
    expect(state(c)).toBe('hidden');
  });

  it('stays while the pointer is on the chrome, however long, and goes HIDE_DELAY_MS after it leaves', async () => {
    const c = await show('sidebar');
    await pointer(zone(c) as HTMLElement, 'pointerover');
    await advance(REVEAL_DELAY_MS);
    await pointer(zone(c) as HTMLElement, 'pointerout');
    await pointer(chrome(c), 'pointerover'); // the chrome slid out under the pointer
    await advance(60_000);
    expect(state(c)).toBe('shown');
    await pointer(chrome(c), 'pointerout');
    await advance(HIDE_DELAY_MS);
    expect(state(c)).toBe('hidden');
  });

  it('keyboard focus inside it shows it at once — it is still in the Tab order — and releases it when focus leaves', async () => {
    focusRing(true);
    const c = await show('sidebar');
    const button = c.querySelector('button[aria-label=inside]') as HTMLElement;
    await run(() => {
      button.dispatchEvent(new FocusEvent('focusin', { bubbles: true, relatedTarget: null }));
    });
    expect(state(c)).toBe('shown');
    await run(() => {
      button.dispatchEvent(new FocusEvent('focusout', { bubbles: true, relatedTarget: document.body }));
    });
    await advance(HIDE_DELAY_MS);
    expect(state(c)).toBe('hidden');
  });

  it('focus that came from a click does not pin it open (a clicked rail button keeps focus but the pointer has left)', async () => {
    focusRing(false);
    const c = await show('sidebar');
    const button = c.querySelector('button[aria-label=inside]') as HTMLElement;
    await run(() => void button.dispatchEvent(new FocusEvent('focusin', { bubbles: true })));
    await advance(HIDE_DELAY_MS * 4);
    expect(state(c)).toBe('hidden');
  });

  it('a mouse-focused control does not keep it either when it was shown by keyboard before', async () => {
    focusRing(true);
    const c = await show('sidebar');
    const [a, b] = Array.from(c.querySelectorAll('button')) as HTMLElement[];
    await run(() => void a?.dispatchEvent(new FocusEvent('focusin', { bubbles: true })));
    expect(state(c)).toBe('shown');
    focusRing(false);
    await run(() => void a?.dispatchEvent(new FocusEvent('focusout', { bubbles: true, relatedTarget: b })));
    await run(() => void b?.dispatchEvent(new FocusEvent('focusin', { bubbles: true })));
    await advance(HIDE_DELAY_MS);
    expect(state(c)).toBe('hidden');
  });

  it('focus moving between two controls inside it does not let go', async () => {
    focusRing(true);
    const c = await show('sidebar');
    const [a, b] = Array.from(c.querySelectorAll('button')) as HTMLElement[];
    await run(() => void a?.dispatchEvent(new FocusEvent('focusin', { bubbles: true })));
    await run(() => void a?.dispatchEvent(new FocusEvent('focusout', { bubbles: true, relatedTarget: b })));
    await advance(HIDE_DELAY_MS * 4);
    expect(state(c)).toBe('shown');
  });

  it('a popup opened from it (aria-expanded on its trigger) keeps it, and its closing lets it go', async () => {
    const c = await show('topBar');
    const trigger = c.querySelector('button[aria-label=menu]') as HTMLElement;
    await run(() => trigger.setAttribute('aria-expanded', 'true'));
    // (the mutation observer reports on a microtask)
    await run(() => Promise.resolve());
    expect(state(c)).toBe('shown');
    await advance(60_000);
    expect(state(c)).toBe('shown');
    await run(() => trigger.setAttribute('aria-expanded', 'false'));
    await run(() => Promise.resolve());
    await advance(HIDE_DELAY_MS);
    expect(state(c)).toBe('hidden');
  });

  it('a tour step that points at it shows it; moving on to a step that does not lets it go', async () => {
    const sidebar = await show('sidebar');
    expect(state(sidebar)).toBe('hidden');
    await run(() => {
      useTourStore.setState({ active: true, kind: 'full', index: 0 });
    }); // "Your pages live here" → the rail
    expect(state(sidebar)).toBe('shown');
    await run(() => {
      useTourStore.setState({ index: 1 });
    }); // "Search or jump anywhere" → the top bar
    await advance(HIDE_DELAY_MS);
    expect(state(sidebar)).toBe('hidden');
    await run(() => {
      useTourStore.setState({ active: false });
    });
    expect(state(sidebar)).toBe('hidden');
  });

  it('the top bar is the one shown for the search step', async () => {
    const bar = await show('topBar');
    await run(() => {
      useTourStore.setState({ active: true, kind: 'full', index: 1 });
    });
    expect(state(bar)).toBe('shown');
    await run(() => {
      useTourStore.setState({ index: 2 });
    }); // the capture step points at nothing
    await advance(HIDE_DELAY_MS);
    expect(state(bar)).toBe('hidden');
  });

  it('switching the setting on hides it; switching it off puts it back in the flow, shown', async () => {
    useSettingsStore.setState({ autoHideSidebar: false });
    const c = await show('sidebar');
    expect(state(c)).toBeUndefined();
    await run(() => {
      useSettingsStore.setState({ autoHideSidebar: true });
    });
    expect(state(c)).toBe('hidden');
    await run(() => {
      useSettingsStore.setState({ autoHideSidebar: false });
    });
    expect(state(c)).toBeUndefined();
    expect(zone(c)).toBeNull();
    expect(chrome(c).className).not.toMatch(/absolute|translate|opacity-0/);
  });

  it('slides with a transition, unless animations are reduced (then it just appears)', async () => {
    const normal = await show('sidebar');
    expect(chrome(normal).className).toMatch(/transition-\[translate,opacity\]/);
    await unmount?.();
    const reduced = await show('sidebar', 'always');
    expect(chrome(reduced).className).not.toMatch(/transition/);
    expect(state(reduced)).toBe('hidden');
  });
});
