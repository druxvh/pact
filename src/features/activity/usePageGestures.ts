import { type RefObject, useEffect, useRef } from 'react';
import { abandonsPageSwipe, startsPageSwipe, type WheelGesture, wheelStep } from './sheetGesture';
import type { SheetDrag } from './useSheet';

/** Is Home scrolled to its end (or does it have no more to scroll)? */
export const atScrollEnd = (el: HTMLElement): boolean => el.scrollTop + el.clientHeight >= el.scrollHeight - 1;

/** Is something between `target` and `root` — a widget with a scrollbar of its own — still able to scroll down? Then the hand is scrolling that. */
export function innerScrollerCanScrollDown(target: EventTarget | null, root: HTMLElement): boolean {
  let el: Element | null = target instanceof Element ? target : null;
  while (el && el !== root) {
    if (el instanceof HTMLElement) {
      const overflowY = getComputedStyle(el).overflowY;
      if ((overflowY === 'auto' || overflowY === 'scroll') && el.scrollHeight > el.clientHeight + 1 && !atScrollEnd(el)) return true;
    }
    el = el.parentElement;
  }
  return false;
}

/**
 * The ways to open the sheet from the page itself, on the element that scrolls Home:
 *   - the scroll wheel (or a trackpad) pushed down once Home is at its end — see `wheelStep` for what counts;
 *   - a finger swiping up while Home is at its end: the sheet follows the finger (`drag`), exactly like a drag on the handle.
 * Neither takes anything from the page: a wheel or a finger on a widget that is still scrolling goes on scrolling it, a swipe that
 * goes sideways (or begins while Home still has more to scroll) is left alone, and nothing happens while something on the page is open.
 */
export function usePageGestures({
  scroller,
  wheel,
  touch,
  onWheelOpen,
  drag,
}: {
  scroller: RefObject<HTMLElement | null>;
  /** The wheel opens it (not while the sheet is open or busy). */
  wheel: boolean;
  /** A swipe drags it (not while open, busy, or with reduced motion — there is nothing to drag). */
  touch: boolean;
  onWheelOpen: () => void;
  drag: SheetDrag;
}): void {
  const live = useRef({ wheel, touch, onWheelOpen, drag });
  live.current = { wheel, touch, onWheelOpen, drag };

  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    let gesture: WheelGesture | null = null;
    let start: { x: number; y: number; t: number; ok: boolean } | null = null;
    let swiping = false;

    // Something on the page is open (the search box's suggestions, a widget's menu): the hand is working with that, not leaving the page.
    const busy = () => el.querySelector('[aria-expanded="true"]') !== null;

    const onWheel = (e: WheelEvent) => {
      if (!live.current.wheel) return;
      if (busy() || innerScrollerCanScrollDown(e.target, el)) {
        gesture = null;
        return;
      }
      const r = wheelStep(gesture, {
        t: e.timeStamp,
        deltaY: e.deltaY,
        deltaMode: e.deltaMode,
        ctrl: e.ctrlKey,
        atEnd: atScrollEnd(el),
        scrollTop: el.scrollTop,
      });
      gesture = r.gesture;
      if (r.open) live.current.onWheelOpen();
    };

    const reset = () => {
      start = null;
      swiping = false;
    };
    const onTouchStart = (e: TouchEvent) => {
      const t = e.touches[0];
      if (!live.current.touch || e.touches.length !== 1 || !t) return reset();
      swiping = false;
      start = { x: t.clientX, y: t.clientY, t: e.timeStamp, ok: atScrollEnd(el) && !busy() && !innerScrollerCanScrollDown(e.target, el) };
    };
    const onTouchMove = (e: TouchEvent) => {
      const t = e.touches[0];
      if (!start || !t) return;
      if (e.touches.length !== 1) {
        if (swiping) live.current.drag.cancel();
        return reset();
      }
      if (!swiping) {
        const dx = t.clientX - start.x;
        const dy = t.clientY - start.y;
        if (!start.ok || abandonsPageSwipe(dx, dy)) return reset(); // the page's own scroll (or a sideways swipe): not ours
        if (!startsPageSwipe(dx, dy)) return;
        swiping = true;
        live.current.drag.begin('closed', start.y, start.t);
      }
      if (e.cancelable) e.preventDefault(); // the page has nothing more to scroll: don't let the browser stretch or chain it
      live.current.drag.move(t.clientY, e.timeStamp);
    };
    const onTouchEnd = (e: TouchEvent) => {
      if (swiping) {
        const t = e.changedTouches[0];
        live.current.drag.end(t ? t.clientY : (start?.y ?? 0), e.timeStamp);
      }
      reset();
    };
    const onTouchCancel = () => {
      if (swiping) live.current.drag.cancel();
      reset();
    };

    el.addEventListener('wheel', onWheel, { passive: true });
    el.addEventListener('touchstart', onTouchStart, { passive: true });
    el.addEventListener('touchmove', onTouchMove, { passive: false });
    el.addEventListener('touchend', onTouchEnd, { passive: true });
    el.addEventListener('touchcancel', onTouchCancel, { passive: true });
    return () => {
      el.removeEventListener('wheel', onWheel);
      el.removeEventListener('touchstart', onTouchStart);
      el.removeEventListener('touchmove', onTouchMove);
      el.removeEventListener('touchend', onTouchEnd);
      el.removeEventListener('touchcancel', onTouchCancel);
    };
  }, [scroller]);
}
