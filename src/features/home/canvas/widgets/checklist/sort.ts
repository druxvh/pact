/**
 * Putting a list in order by hand: with the mouse from anywhere on a row, by touch and keyboard from its grip. Used by the checklist and the links.
 * The rows are ordinary elements in a `position: relative` list, each marked `data-sort="<id>"`; the held one follows the pointer, the others glide.
 */
import { type KeyboardEvent, type PointerEvent, type RefObject, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';

export type Box = { x: number; y: number; w: number; h: number };

export function moveTo<T>(list: readonly T[], from: number, to: number): T[] {
  const out = [...list];
  if (from < 0 || from >= out.length) return out;
  const [it] = out.splice(from, 1);
  out.splice(Math.max(0, Math.min(out.length, to)), 0, it as T);
  return out;
}

/** `ids` in the order of `order`; ids that `order` doesn't know (added in another tab meanwhile) keep their turn at the end. */
export function inOrder(ids: readonly string[], order: readonly string[]): string[] {
  const has = new Set(ids);
  const known = new Set(order);
  return [...order.filter((id) => has.has(id)), ...ids.filter((id) => !known.has(id))];
}

/** Where the row held at `from`, its centre now at (cx, cy), belongs. */
export function slotAt(boxes: readonly Box[], from: number, cx: number, cy: number): number {
  const first = boxes[0];
  if (!first) return from;
  // One column: it goes after every row whose middle it has passed. (Rows differ in height; "the nearest one" would swap back and forth.)
  if (boxes.every((b) => Math.abs(b.x - first.x) < 1)) return boxes.filter((b, i) => i !== from && b.y + b.h / 2 < cy).length;
  let best = from;
  let least = Number.POSITIVE_INFINITY;
  boxes.forEach((b, i) => {
    const d = (b.x + b.w / 2 - cx) ** 2 + (b.y + b.h / 2 - cy) ** 2;
    if (d < least) {
      least = d;
      best = i;
    }
  });
  return best;
}

const GLIDE = { duration: 220, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)' } as const;
const EDGE = 26;

type Held = { id: string; el: HTMLElement; order: string[]; x: number; y: number; grabX: number; grabY: number };

const scrollerOf = (el: HTMLElement | null): HTMLElement | null => {
  for (let e = el; e; e = e.parentElement) if (/auto|scroll/.test(getComputedStyle(e).overflowY)) return e;
  return null;
};

export type Sort = {
  list: RefObject<HTMLUListElement | null>;
  order: readonly string[];
  held: string | null;
  /** What to tell a screen reader about the last move. */
  said: string;
  row: (id: string) => { 'data-sort': string; onPointerDown: (e: PointerEvent<HTMLElement>) => void };
  grip: (id: string) => {
    'data-grip': true;
    onPointerDown: (e: PointerEvent<HTMLElement>) => void;
    onKeyDown: (e: KeyboardEvent<HTMLElement>) => void;
    style: { touchAction: 'none' };
  };
  move: (id: string, to: number) => void;
};

export function useSort(ids: readonly string[], onSort: (order: string[]) => void, still: boolean): Sort {
  const list = useRef<HTMLUListElement>(null);
  const [drag, setDrag] = useState<{ id: string; order: string[] } | null>(null);
  const [said, say] = useState('');
  const held = useRef<Held | null>(null);
  const stop = useRef<(() => void) | null>(null);
  const refocus = useRef<string | null>(null);
  const was = useRef(new Map<string, { x: number; y: number }>());
  const latest = useRef({ ids, onSort, still });
  latest.current = { ids, onSort, still };
  const order = drag ? inOrder(ids, drag.order) : ids;

  const rows = useCallback(
    () => [...(list.current?.children ?? [])].filter((c): c is HTMLElement => c instanceof HTMLElement && c.dataset.sort !== undefined),
    [],
  );

  /** The held row under the pointer, wherever its slot is. offset* are the layout's own px, so this is right under the item's zoom too. */
  const follow = useCallback(() => {
    const h = held.current;
    const ul = list.current;
    if (!h || !ul) return null;
    const r = ul.getBoundingClientRect();
    const scale = r.width / (ul.offsetWidth || 1) || 1;
    const x = (h.x - r.left) / scale - h.grabX;
    const y = (h.y - r.top) / scale - h.grabY;
    h.el.style.transform = `translate(${x - h.el.offsetLeft}px, ${y - h.el.offsetTop}px)`;
    return { cx: x + h.el.offsetWidth / 2, cy: y + h.el.offsetHeight / 2 };
  }, []);

  const settle = useCallback(() => {
    const h = held.current;
    const at = follow();
    if (!h || !at) return;
    const els = rows();
    const from = els.indexOf(h.el);
    if (from < 0) return;
    const to = slotAt(
      els.map((e) => ({ x: e.offsetLeft, y: e.offsetTop, w: e.offsetWidth, h: e.offsetHeight })),
      from,
      at.cx,
      at.cy,
    );
    if (to === from) return;
    h.order = moveTo(
      els.map((e) => e.dataset.sort ?? ''),
      from,
      to,
    );
    setDrag({ id: h.id, order: h.order });
  }, [follow, rows]);

  const press = useCallback(
    (id: string, e: PointerEvent<HTMLElement>) => {
      if (e.button !== 0 || !e.isPrimary || latest.current.ids.length < 2) return;
      const el = e.currentTarget.closest<HTMLElement>('[data-sort]');
      if (!el) return;
      stop.current?.();
      const start = { x: e.clientX, y: e.clientY };
      const pointer = e.pointerId;
      let frame = 0;

      const lift = () => {
        const r = el.getBoundingClientRect();
        const scale = r.width / (el.offsetWidth || 1) || 1;
        held.current = {
          id,
          el,
          order: [...latest.current.ids],
          x: start.x,
          y: start.y,
          grabX: (start.x - r.left) / scale,
          grabY: (start.y - r.top) / scale,
        };
        setDrag({ id, order: held.current.order });
        const scroller = scrollerOf(list.current);
        const loop = () => {
          frame = requestAnimationFrame(loop);
          const h = held.current;
          if (!h || !scroller) return;
          const b = scroller.getBoundingClientRect();
          const push = h.y < b.top + EDGE ? h.y - b.top - EDGE : h.y > b.bottom - EDGE ? h.y - b.bottom + EDGE : 0;
          if (!push) return;
          const before = scroller.scrollTop;
          scroller.scrollTop += Math.max(-10, Math.min(10, push / 3));
          if (scroller.scrollTop !== before) settle();
        };
        frame = requestAnimationFrame(loop);
      };
      const onMove = (m: globalThis.PointerEvent) => {
        if (m.pointerId !== pointer) return;
        if (!held.current) {
          if (Math.hypot(m.clientX - start.x, m.clientY - start.y) < 5) return;
          lift();
        }
        const h = held.current;
        if (!h) return;
        m.preventDefault();
        h.x = m.clientX;
        h.y = m.clientY;
        settle();
      };
      const finish = (keep: boolean, letGo = true) => {
        stop.current = null;
        cancelAnimationFrame(frame);
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        window.removeEventListener('pointercancel', onCancel);
        window.removeEventListener('keydown', onKey, true);
        const h = held.current;
        held.current = null;
        if (!h) return;
        const from = h.el.style.transform;
        h.el.style.transform = '';
        if (!latest.current.still) h.el.animate?.([{ transform: from }, { transform: 'none' }], GLIDE);
        // the click that ends a drag must not also open or edit the row
        const swallow = (c: Event) => {
          c.preventDefault();
          c.stopPropagation();
        };
        const released = () => {
          window.removeEventListener('pointerup', released, true);
          window.removeEventListener('pointercancel', released, true);
          window.addEventListener('click', swallow, { capture: true, once: true });
          setTimeout(() => window.removeEventListener('click', swallow, true), 0);
        };
        if (letGo) released();
        else {
          // given up with Escape, the button still down: that click is yet to come
          window.addEventListener('pointerup', released, true);
          window.addEventListener('pointercancel', released, true);
        }
        if (keep) latest.current.onSort(inOrder(latest.current.ids, h.order));
        setDrag(null);
      };
      const onUp = (u: globalThis.PointerEvent) => u.pointerId === pointer && finish(true);
      const onCancel = (c: globalThis.PointerEvent) => c.pointerId === pointer && finish(false);
      const onKey = (k: globalThis.KeyboardEvent) => {
        if (k.key !== 'Escape' || !held.current) return;
        k.preventDefault();
        k.stopPropagation();
        finish(false, false);
      };
      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
      window.addEventListener('pointercancel', onCancel);
      window.addEventListener('keydown', onKey, true);
      stop.current = () => finish(false);
    },
    [settle],
  );
  useEffect(() => () => stop.current?.(), []);

  const move = useCallback((id: string, to: number) => {
    const { ids: now, onSort: save } = latest.current;
    const from = now.indexOf(id);
    const at = Math.max(0, Math.min(now.length - 1, to));
    if (from < 0 || at === from) return;
    refocus.current = id;
    save(moveTo(now, from, at));
    say(`Moved to ${at + 1} of ${now.length}`);
  }, []);

  // After every change of order: the held row back under the pointer, the others glide from where they were, new ones fade in.
  const key = order.join(' ');
  const shown = useRef(key);
  useLayoutEffect(() => {
    const changed = shown.current !== key;
    shown.current = key;
    const now = new Map<string, { x: number; y: number }>();
    for (const el of rows()) {
      const id = el.dataset.sort ?? '';
      const at = { x: el.offsetLeft, y: el.offsetTop };
      now.set(id, at);
      if (!changed || latest.current.still || held.current?.id === id) continue;
      const old = was.current.get(id);
      if (!old) {
        if (was.current.size) el.animate?.([{ opacity: 0 }, { opacity: 1 }], GLIDE);
      } else if (old.x !== at.x || old.y !== at.y) {
        // additive, so a row that is passed twice in a hurry doesn't jump
        el.animate?.([{ transform: `translate(${old.x - at.x}px, ${old.y - at.y}px)` }, { transform: 'translate(0px, 0px)' }], { ...GLIDE, composite: 'add' });
      }
    }
    was.current = now;
    if (changed) follow();
    if (refocus.current) {
      const el = rows().find((r) => r.dataset.sort === refocus.current);
      refocus.current = null;
      el?.querySelector<HTMLElement>('[data-grip]')?.focus();
    }
  });

  return {
    list,
    order,
    held: drag?.id ?? null,
    said,
    move,
    row: (id) => ({
      'data-sort': id,
      onPointerDown: (e) => {
        // a finger on a row scrolls the list; it lifts a row by its grip
        if (e.pointerType === 'mouse' && !(e.target as Element).closest('input, textarea, button[data-grip], [data-fixed]')) press(id, e);
      },
    }),
    grip: (id) => ({
      'data-grip': true,
      style: { touchAction: 'none' },
      onPointerDown: (e) => press(id, e),
      onKeyDown: (e) => {
        const at = latest.current.ids.indexOf(id);
        const to = { ArrowUp: at - 1, ArrowLeft: at - 1, ArrowDown: at + 1, ArrowRight: at + 1, Home: 0, End: latest.current.ids.length - 1 }[e.key];
        if (to === undefined || e.metaKey || e.ctrlKey) return;
        e.preventDefault();
        move(id, to);
      },
    }),
  };
}
