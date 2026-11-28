/**
 * Auto-hide for the rail and the top bar (Settings → Appearance). The rule — when to show, when to hide — is `reveal.ts`; this
 * file connects it to the page: the setting, the window, the pointer, keyboard focus, popups and the first-run tour.
 *
 * What it does for a piece of chrome while auto-hide is on:
 *   - the chrome floats over the page (out of the layout flow, so the page uses the freed space and nothing jumps when it slides
 *     out) and is moved off-screen and faded when hidden;
 *   - a thin invisible strip at its edge (the "hot zone") shows it when the pointer rests there;
 *   - it stays while the pointer is over it, while keyboard focus is inside it, while a popup opened from it is open and while a
 *     tour step points at it. Keyboard users: it is still in the Tab order, and focusing anything in it brings it out;
 *   - narrow windows and touch screens (no edge to point at) never hide it: the bottom tab bar and the top bar stay.
 */
import { type FocusEvent, type PointerEvent, type ReactNode, type RefObject, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { createReveal } from '@/app/reveal';
import { useMotionOff } from '@/components/omnibox/useMotionOff';
import { useTourChrome } from '@/features/tour/reveal';
import { cn } from '@/lib/cn';
import { useMediaQuery } from '@/lib/useMediaQuery';
import { useSettingsStore } from '@/store/useSettingsStore';

export type ChromeId = 'sidebar' | 'topBar';

/**
 * Auto-hide needs an edge to point at: a window wide enough to have the rail (`md`; below it the bottom tab bar is the
 * navigation and the top bar carries the account menu), and a pointer that can hover (a touch screen cannot "rest" at an edge).
 */
export function useCanAutoHide(): boolean {
  const wide = useMediaQuery('(min-width: 768px)');
  const hover = useMediaQuery('(hover: hover)');
  return wide && hover;
}

/**
 * Where each piece floats, and which way it slides to leave. (Whole class names, so Tailwind finds them.) The rail sits above the top
 * bar — where they meet it is the rail that is whole — and both above the hot zones, which sit above the page.
 */
const FLOAT: Record<ChromeId, { place: string; zone: string; shown: string; away: string }> = {
  // The hot zone is 16px (w-4 / h-4): near enough that the pointer doesn't have to hit the very edge, and no wider than the padding
  // every page keeps at its edges, so the strip never covers anything you'd click.
  sidebar: { place: 'absolute inset-y-0 left-0 z-[45]', zone: 'inset-y-0 left-0 w-4', shown: 'translate-x-0', away: '-translate-x-full' },
  topBar: { place: 'absolute inset-x-0 top-0 z-40', zone: 'inset-x-0 top-0 h-4', shown: 'translate-y-0', away: '-translate-y-full' },
};

/** A control that took focus by keyboard (`:focus-visible`), as opposed to a click — a clicked rail button keeps focus, but must not pin the rail open. */
function focusedByKeyboard(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  try {
    return target.matches(':focus-visible');
  } catch {
    return true; // a browser without :focus-visible: better a rail that lingers than one a keyboard user can't see
  }
}

export type AutoHide = {
  /** Auto-hide is in force for this chrome right now (see `useAutoHideActive`). */
  active: boolean;
  /** For `data-autohide` on the chrome element: undefined while not active. */
  state: 'shown' | 'hidden' | undefined;
  /** Classes for the chrome while `active` (empty otherwise): floating over the page, and sliding out of / back into view. */
  floating: string;
  /** Spread onto the chrome element (the `aside` / `header`) — it carries the pointer and focus handlers and the ref. */
  chromeProps: {
    ref: RefObject<HTMLElement | null>;
    onPointerEnter: () => void;
    onPointerLeave: () => void;
    onFocus: (e: FocusEvent<HTMLElement>) => void;
    onBlur: (e: FocusEvent<HTMLElement>) => void;
  };
  /** The hot zone, to render next to the chrome (null while not active). */
  zone: ReactNode;
};

/** Is auto-hide in force for this piece of chrome: the setting is on, and this window and pointer can use it. */
export function useAutoHideActive(which: ChromeId): boolean {
  const wanted = useSettingsStore((s) => (which === 'sidebar' ? s.autoHideSidebar : s.autoHideTopBar));
  const usable = useCanAutoHide();
  return wanted && usable;
}

export function useAutoHide(which: ChromeId): AutoHide {
  const active = useAutoHideActive(which);
  const tourPointsHere = useTourChrome() === which;
  const motionOff = useMotionOff();

  const [reveal] = useState(() => createReveal({ enabled: active }));
  const shown = useSyncExternalStore(reveal.subscribe, reveal.visible, reveal.visible);
  const chromeRef = useRef<HTMLElement | null>(null);

  // (An effect, not a layout effect: switching it on first paints the chrome where it was, then it slides away.)
  useEffect(() => reveal.setEnabled(active), [reveal, active]);
  useEffect(() => reveal.hold('tour', tourPointsHere), [reveal, tourPointsHere]);
  useEffect(() => () => reveal.cancel(), [reveal]);

  // A popover or menu opened from inside the chrome (the bell, the account menu) keeps it on screen until it closes — also when
  // the pointer has gone to the popup, which is drawn in a portal outside the chrome. Base UI marks its trigger `aria-expanded`.
  useEffect(() => {
    const el = chromeRef.current;
    if (!el) return;
    const sync = () => reveal.hold('popup', el.querySelector('[aria-expanded="true"]') !== null);
    sync();
    const observer = new MutationObserver(sync);
    observer.observe(el, { subtree: true, childList: true, attributes: true, attributeFilter: ['aria-expanded'] });
    return () => {
      observer.disconnect();
      reveal.hold('popup', false);
    };
  }, [reveal]);

  const edge = FLOAT[which];
  return {
    active,
    state: active ? (shown ? 'shown' : 'hidden') : undefined,
    floating: active
      ? cn(
          'shadow-md',
          edge.place,
          // a touch slower than a snap, so it reads as gliding in rather than popping
          !motionOff && 'transition-[translate,opacity] duration-[260ms] ease-out-expo',
          shown ? ['opacity-100', edge.shown] : [edge.away, 'pointer-events-none opacity-0'],
        )
      : '',
    chromeProps: {
      ref: chromeRef,
      onPointerEnter: () => reveal.hold('chrome', true),
      onPointerLeave: () => reveal.hold('chrome', false),
      onFocus: (e) => reveal.hold('focus', focusedByKeyboard(e.target)),
      onBlur: (e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) reveal.hold('focus', false);
      },
    },
    zone: active ? (
      <div
        aria-hidden="true"
        data-edge-zone={which}
        className={cn('absolute z-30', edge.zone)}
        // a button held down means a drag or a text selection that happens to reach the edge: that is not a request for the bar
        onPointerEnter={(e: PointerEvent) => {
          if (e.buttons === 0) reveal.hold('zone', true);
        }}
        onPointerLeave={() => reveal.hold('zone', false)}
      />
    ) : null,
  };
}
