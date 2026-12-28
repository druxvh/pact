/** Pointer dragging on the canvas: moving and resizing an item, and bringing a new one in from the gallery. */
import { limitsFor, metaOf } from './catalog';
import { type Drag, hasRoom, useEditor } from './editor';
import { bounded, dragMove, dragResize, guidesFor, type Handle, type Item, moveTo, type Place, type Places, placesFor } from './model';
import { addItem, setPlaces } from './ops';
import { stage, toPx } from './stage';

const THRESHOLD = 4;
const EDGE = 48;
const NEW = '__new';

type Point = { x: number; y: number };
/** Pointer → px on the canvas (which scrolls under it). */
function onCanvas(e: Point): Point | null {
  const r = stage.el?.getBoundingClientRect();
  return r ? { x: e.x - r.left, y: e.y - r.top } : null;
}

/**
 * Follows the pointer from a press until it is let go: `move` for every step once it has really moved (and while the page scrolls under a still pointer),
 * `end(true)` when it is dropped, `end(false)` when it is called off (Escape, a second touch, the window losing it).
 */
function follow(e: React.PointerEvent, move: (at: Point, fine: boolean) => void, end: (dropped: boolean, moved: boolean) => void): void {
  const from = { x: e.clientX, y: e.clientY };
  const pointer = e.pointerId;
  let last = from;
  let fine = e.altKey;
  let moved = false;
  let frame = 0;

  const scroll = () => {
    frame = 0;
    const s = stage.scroller;
    if (!s || !moved) return;
    const r = s.getBoundingClientRect();
    const by = last.y < r.top + EDGE ? -(r.top + EDGE - last.y) : last.y > r.bottom - EDGE ? last.y - (r.bottom - EDGE) : 0;
    if (!by) return;
    const was = s.scrollTop;
    s.scrollTop += Math.max(-18, Math.min(18, by / 3));
    if (s.scrollTop !== was) {
      move(last, fine);
      frame = requestAnimationFrame(scroll);
    }
  };
  const onMove = (ev: PointerEvent) => {
    if (ev.pointerId !== pointer) return;
    last = { x: ev.clientX, y: ev.clientY };
    fine = ev.altKey;
    if (!moved && Math.hypot(last.x - from.x, last.y - from.y) < THRESHOLD) return;
    moved = true;
    move(last, fine);
    if (!frame) frame = requestAnimationFrame(scroll);
  };
  const stop = (dropped: boolean) => {
    stage.held = false;
    cancelAnimationFrame(frame);
    window.removeEventListener('pointermove', onMove);
    window.removeEventListener('pointerup', onUp);
    window.removeEventListener('pointercancel', onCancel);
    window.removeEventListener('blur', onBlur);
    window.removeEventListener('keydown', onKey, true);
    end(dropped, moved);
  };
  const onUp = (ev: PointerEvent) => ev.pointerId === pointer && stop(true);
  const onCancel = (ev: PointerEvent) => ev.pointerId === pointer && stop(false);
  const onBlur = () => stop(false);
  const onKey = (ev: KeyboardEvent) => {
    if (ev.key !== 'Escape') return;
    ev.preventDefault();
    ev.stopPropagation();
    stop(false);
  };
  stage.held = true;
  window.addEventListener('pointermove', onMove);
  window.addEventListener('pointerup', onUp);
  window.addEventListener('pointercancel', onCancel);
  window.addEventListener('blur', onBlur);
  window.addEventListener('keydown', onKey, true);
}

const others = (places: Places, id: string): Place[] => Object.entries(places).flatMap(([k, p]) => (k === id ? [] : [p]));

/** Press on an item (or one of its handles). A press that never moves only selects it. */
export function dragItem(e: React.PointerEvent, id: string, handle: Handle | null): void {
  const { draft, select, setDrag, change } = useEditor.getState();
  const geo = stage.geo;
  if (e.button !== 0 || !draft || !geo) return;
  const { cls, cols } = geo;
  const limits = limitsFor(draft.items);
  const from = placesFor(draft, cls, limits);
  const place0 = from[id];
  const press = onCanvas({ x: e.clientX, y: e.clientY });
  if (!place0 || !press) return;
  stage.held = true; // (before it is selected: its toolbar would scroll into view, and the item away from under the pointer)
  if (useEditor.getState().selected !== id) select(id);
  const px0 = toPx(place0, geo);
  const lim = limits(id);
  follow(
    e,
    (at, fine) => {
      const p = onCanvas(at);
      if (!p) return;
      const dx = p.x - press.x;
      const dy = p.y - press.y;
      const step = fine ? 0.25 : 1;
      const place = handle
        ? dragResize(place0, handle, dx / geo.cw, dy / geo.rh, step, cols, lim)
        : dragMove(place0, dx / geo.cw, dy / geo.rh, step, cols, lim);
      setDrag({
        id,
        place,
        places: moveTo(from, id, place, draft.options.overlap),
        at: handle ? toPx(place, geo) : { ...px0, left: px0.left + dx, top: px0.top + dy },
        guides: handle ? [] : guidesFor(place, others(from, id), cols),
      });
    },
    (dropped, moved) => {
      const { drag } = useEditor.getState();
      setDrag(null);
      if (dropped && drag) change((c) => setPlaces(c, cls, drag.places, from));
      if (!moved) stage.el?.querySelector('[data-item-tools]')?.scrollIntoView({ block: 'nearest' });
    },
  );
}

/** Press on a gallery card. Let go over the canvas, it lands there; a plain click is the caller's (`onClick`). */
export function dragNew(e: React.PointerEvent, type: string, make: () => Item): void {
  const { draft, setDrag } = useEditor.getState();
  const geo = stage.geo;
  const meta = metaOf(type);
  if (e.button !== 0 || e.pointerType === 'touch' || !draft || !geo || !meta) return; // (a finger scrolls the gallery; it adds with a tap)
  const { cols, cls } = geo;
  const from = placesFor(draft, cls, limitsFor(draft.items));
  const size = bounded({ x: 0, y: 0, ...meta.size }, cols, meta.limits);
  const px = toPx(size, geo);
  follow(
    e,
    (at, fine) => {
      const p = onCanvas(at);
      if (!p) return;
      const left = p.x - px.width / 2;
      const top = p.y - Math.min(24, px.height / 2);
      const place = dragMove({ ...size, x: 0, y: 0 }, left / geo.cw, top / geo.rh, fine ? 0.25 : 1, cols, meta.limits);
      const { [NEW]: _new, ...places } = moveTo(from, NEW, place, draft.options.overlap);
      setDrag({ id: null, type, place, places, at: { ...px, left, top }, guides: guidesFor(place, others(from, NEW), cols) } satisfies Drag);
    },
    (dropped, moved) => {
      const { drag, change, select } = useEditor.getState();
      setDrag(null);
      if (!moved || !dropped || !drag) return;
      swallowClick();
      if (!hasRoom()) return;
      const item = make();
      change((c) => addItem(c, item, meta.size, cls, limitsFor([...c.items, item]), drag.place));
      select(item.id);
    },
  );
}

/** The browser sends a click after the drop; it must not add the widget a second time. */
function swallowClick(): void {
  const eat = (ev: MouseEvent) => {
    ev.stopPropagation();
    ev.preventDefault();
  };
  window.addEventListener('click', eat, { capture: true, once: true });
  window.setTimeout(() => window.removeEventListener('click', eat, true), 0);
}
