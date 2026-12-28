/** Every change the editor makes, as a function from one canvas to the next. The canvas given is never modified, so undo is a list of old ones. */
import {
  bounded,
  type Canvas,
  type CanvasOptions,
  CLASSES,
  COLS,
  cleanOptions,
  findSpace,
  type Item,
  type Limits,
  type LimitsOf,
  MAX_ITEMS,
  moveTo,
  type Place,
  type Places,
  placesFor,
  type SizeClass,
  samePlaces,
  tidy,
} from './model';

const without = (p: Places | null, id: string): Places | null => p && Object.fromEntries(Object.entries(p).filter(([k]) => k !== id));

/** `was`: the places before. Where nothing moved it is no change at all: no step to undo, and a phone goes on following the desktop. */
export const setPlaces = (c: Canvas, cls: SizeClass, places: Places, was: Places): Canvas => (samePlaces(was, places) ? c : { ...c, [cls]: places });

export function addItem(c: Canvas, item: Item, size: { w: number; h: number }, cls: SizeClass, limits: LimitsOf, at?: Place): Canvas {
  if (c.items.length >= MAX_ITEMS || c.items.some((i) => i.id === item.id)) return c;
  const next: Canvas = { ...c, items: [...c.items, item] };
  const lim = limits(item.id);
  const put = (places: Places, on: SizeClass): Places => {
    const cols = COLS[on];
    if (on === cls && at) return moveTo(places, item.id, bounded(at, cols, lim), c.options.overlap);
    const { w, h } = bounded({ x: 0, y: 0, ...size }, cols, lim);
    return { ...places, [item.id]: findSpace(places, w, h, cols) };
  };
  // dropped by hand on a phone-sized window: it goes where it was put there, and into free room everywhere else
  next.wide = put(c.wide, 'wide');
  next.medium = c.medium || (cls === 'medium' && at) ? put(c.medium ?? placesFor(c, 'medium', limits), 'medium') : null;
  next.small = c.small || (cls === 'small' && at) ? put(c.small ?? placesFor(c, 'small', limits), 'small') : null;
  return next;
}

export const removeItem = (c: Canvas, id: string): Canvas => ({
  ...c,
  items: c.items.filter((i) => i.id !== id),
  wide: without(c.wide, id) as Places,
  medium: without(c.medium, id),
  small: without(c.small, id),
});

export const patchItem = (c: Canvas, id: string, patch: Partial<Pick<Item, 'frame' | 'title' | 'zoom' | 'config'>>): Canvas => ({
  ...c,
  items: c.items.map((i) => (i.id === id ? { ...i, ...patch } : i)),
});

export const placeItem = (c: Canvas, cls: SizeClass, id: string, to: Place, limits: LimitsOf, lim: Limits = limits(id)): Canvas => {
  const places = placesFor(c, cls, limits);
  return places[id] ? setPlaces(c, cls, moveTo(places, id, bounded(to, COLS[cls], lim), c.options.overlap), places) : c;
};

/** Text size. Larger text needs a larger box (`limitsFor`), in every arrangement made by hand. */
export function zoomItem(c: Canvas, id: string, zoom: number, limitsOf: (items: Canvas['items']) => LimitsOf): Canvas {
  let next = patchItem(c, id, { zoom });
  const limits = limitsOf(next.items);
  for (const cls of CLASSES) {
    const at = next[cls]?.[id];
    if (at) next = placeItem(next, cls, id, at, limits);
  }
  return next;
}

export function toLayer(c: Canvas, id: string, where: 'front' | 'back'): Canvas {
  const it = c.items.find((i) => i.id === id);
  if (!it) return c;
  const rest = c.items.filter((i) => i.id !== id);
  return { ...c, items: where === 'front' ? [...rest, it] : [it, ...rest] };
}

export const tidyClass = (c: Canvas, cls: SizeClass, limits: LimitsOf): Canvas => {
  const places = placesFor(c, cls, limits);
  return setPlaces(c, cls, tidy(places), places);
};

/** Forget the hand-made arrangement of a class: it follows the wide one again. */
export const followWide = (c: Canvas, cls: Exclude<SizeClass, 'wide'>): Canvas => ({ ...c, [cls]: null });

export function setOptions(c: Canvas, patch: Partial<CanvasOptions>, limits: LimitsOf): Canvas {
  const options = cleanOptions({ ...c.options, ...patch });
  if (!c.options.overlap || options.overlap) return { ...c, options };
  // overlapping was switched off: pull apart what lies on top of each other, top item first
  const apart = (p: Places): Places =>
    Object.entries(p)
      .sort((a, b) => b[1].y - a[1].y)
      .reduce<Places>((acc, [id]) => moveTo(acc, id, acc[id] as Place, false), p);
  return {
    ...c,
    options,
    wide: apart(c.wide),
    medium: c.medium && apart(placesFor(c, 'medium', limits)),
    small: c.small && apart(placesFor(c, 'small', limits)),
  };
}
