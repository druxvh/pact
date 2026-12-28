import { describe, expect, it } from 'vitest';
import { PRESETS } from '@/features/home/layout';
import { limitsFor, metaOf } from './catalog';
import {
  bottomOf,
  bounded,
  type Canvas,
  COLS,
  classFor,
  cleanCanvas,
  collides,
  DEFAULT_OPTIONS,
  derive,
  dragMove,
  dragResize,
  findSpace,
  fromSeeds,
  guidesFor,
  HANDLES,
  type Limits,
  MAX_ITEMS,
  moveTo,
  type Place,
  type Places,
  placesFor,
  rowHeight,
  seedsFromSimple,
  tidy,
} from './model';
import { addItem, followWide, patchItem, placeItem, removeItem, setOptions, tidyClass, toLayer, zoomItem } from './ops';
import { applyTemplate, TEMPLATES } from './templates';

const LIM: Limits = { minW: 2, minH: 1 };
const p = (x: number, y: number, w: number, h: number): Place => ({ x, y, w, h });
let n = 0;
const id = () => `i${++n}`;
/** A small repeatable generator, so a failure can be run again. */
function rng(seed: number) {
  let s = seed;
  return (max: number) => {
    s = (s * 1103515245 + 12345) & 0x7fffffff;
    return s % max;
  };
}
function scatter(seed: number, count: number, cols = 48): Places {
  const r = rng(seed);
  let out: Places = {};
  for (let i = 0; i < count; i++) out = moveTo(out, `k${i}`, bounded(p(r(cols), r(30), 2 + r(16), 1 + r(9)), cols, LIM), false);
  return out;
}
function noOverlap(places: Places) {
  const all = Object.entries(places);
  for (const [i, [a, pa]] of all.entries()) for (const [b, pb] of all.slice(i + 1)) if (collides(pa, pb)) throw new Error(`${a} and ${b} overlap`);
}
function inside(places: Places, cols: number) {
  for (const [k, q] of Object.entries(places))
    if (q.x < 0 || q.y < 0 || q.x + q.w > cols + 1e-9 || q.w <= 0 || q.h <= 0) throw new Error(`${k} is outside: ${JSON.stringify(q)}`);
}
const canvas = (over = false): Canvas =>
  fromSeeds(
    [
      { type: 'clock', ...p(12, 2, 24, 6) },
      { type: 'search', ...p(12, 9, 24, 2) },
      { type: 'water', ...p(0, 12, 8, 9) },
      { type: 'mood', ...p(8, 12, 14, 8) },
    ],
    id,
    { ...DEFAULT_OPTIONS, overlap: over },
  );

describe('grid', () => {
  it('has a class for every width, and rows that follow the window within limits', () => {
    expect([1600, 900, 899, 520, 519, 0].map(classFor)).toEqual(['wide', 'wide', 'medium', 'medium', 'small', 'small']);
    expect(rowHeight('wide', 900)).toBe(30);
    expect(rowHeight('wide', 300)).toBe(20);
    expect(rowHeight('wide', 4000)).toBe(44);
    expect(rowHeight('small', 4000)).toBe(28);
  });

  it('touching edges are not a collision', () => {
    expect(collides(p(0, 0, 4, 4), p(4, 0, 4, 4))).toBe(false);
    expect(collides(p(0, 0, 4, 4), p(3.75, 3.75, 4, 4))).toBe(true);
  });

  it('keeps a place inside the grid and its limits', () => {
    expect(bounded(p(-5, -5, 100, 0), 48, { minW: 4, minH: 3 })).toEqual(p(0, 0, 48, 3));
    expect(bounded(p(47, 3, 1, 1), 48, { minW: 6, minH: 2 })).toEqual(p(42, 3, 6, 2));
    // a minimum wider than a phone's grid is the whole grid, not more
    expect(bounded(p(3, 0, 20, 2), 12, { minW: 14, minH: 2 })).toEqual(p(0, 0, 12, 2));
  });
});

describe('moving', () => {
  it('pushes only what is in the way, and what that hits in turn', () => {
    const places = { a: p(0, 0, 4, 4), b: p(0, 4, 4, 4), c: p(0, 8, 4, 4), far: p(20, 0, 4, 4) };
    const out = moveTo(places, 'far', p(0, 2, 4, 4), false);
    expect(out).toEqual({ far: p(0, 2, 4, 4), a: p(0, 6, 4, 4), b: p(0, 10, 4, 4), c: p(0, 14, 4, 4) });
    expect(places.a).toEqual(p(0, 0, 4, 4));
  });

  it('leaves everybody alone when items may overlap', () => {
    const places = { a: p(0, 0, 4, 4), b: p(9, 0, 4, 4) };
    expect(moveTo(places, 'b', p(1, 1, 4, 4), true)).toEqual({ a: p(0, 0, 4, 4), b: p(1, 1, 4, 4) });
  });

  it('never leaves two items on top of each other, whatever is thrown at it', () => {
    for (let seed = 1; seed <= 150; seed++) {
      const places = scatter(seed, 14);
      noOverlap(places);
      inside(places, 48);
      expect(Object.keys(places)).toHaveLength(14);
    }
  });

  it('sticks to the exact middle of the page and snaps to cells elsewhere', () => {
    expect(dragMove(p(0, 0, 7, 3), 20.3, 2.4, 1, 48, LIM)).toEqual(p(20.5, 2, 7, 3));
    expect(dragMove(p(0, 0, 7, 3), 10.3, 2.6, 1, 48, LIM)).toEqual(p(10, 3, 7, 3));
    expect(dragMove(p(0, 0, 7, 3), 10.3, 2.6, 0.25, 48, LIM)).toEqual(p(10.25, 2.5, 7, 3));
    expect(dragMove(p(0, 0, 7, 3), -99, -99, 1, 48, LIM)).toEqual(p(0, 0, 7, 3));
  });

  it('lets something be put right next to the middle', () => {
    // 7 wide on 48: the middle is 20.5, and 20 and 21 are places too
    expect(dragMove(p(0, 0, 7, 3), 20, 0, 1, 48, LIM).x).toBe(20);
    expect(dragMove(p(0, 0, 7, 3), 21.1, 0, 1, 48, LIM).x).toBe(21);
    expect(dragMove(p(0, 0, 7, 3), 20.25, 0, 0.25, 48, LIM).x).toBe(20.25);
  });

  it('draws guides for the middle and for shared edges', () => {
    expect(guidesFor(p(20, 0, 8, 4), [], 48)).toEqual([{ axis: 'x', at: 24, centre: true }]);
    expect(guidesFor(p(2, 5, 6, 4), [p(2, 20, 9, 4)], 48)).toEqual([{ axis: 'x', at: 2 }]);
  });
});

describe('resizing', () => {
  it.each(HANDLES)('the side opposite %s stays put, at any distance', (h) => {
    const start = p(10, 10, 12, 8);
    const lim: Limits = { minW: 4, minH: 3, maxW: 20, maxH: 14 };
    for (const dx of [-99, -5.4, 0, 3.6, 99])
      for (const dy of [-99, -4.6, 0, 2.2, 99]) {
        const q = dragResize(start, h, dx, dy, 1, 48, lim);
        inside({ q }, 48);
        expect(q.w).toBeGreaterThanOrEqual(4);
        expect(q.w).toBeLessThanOrEqual(20);
        expect(q.h).toBeGreaterThanOrEqual(3);
        expect(q.h).toBeLessThanOrEqual(14);
        expect(h.includes('w') ? q.x + q.w : q.x).toBe(h.includes('w') ? 22 : 10);
        expect(h.includes('n') ? q.y + q.h : q.y).toBe(h.includes('n') ? 18 : 10);
        if (!/[ew]/.test(h)) expect(q.w).toBe(12);
        if (!/[ns]/.test(h)) expect(q.h).toBe(8);
      }
  });
});

describe('finding room', () => {
  it('uses the first gap that is big enough, else the bottom', () => {
    const places = { a: p(0, 0, 20, 5), b: p(30, 0, 18, 5) };
    expect(findSpace(places, 10, 5, 48)).toEqual(p(20, 0, 10, 5));
    expect(findSpace(places, 11, 5, 48)).toEqual(p(0, 5, 11, 5));
    expect(findSpace({}, 99, 5, 48)).toEqual(p(0, 0, 48, 5));
  });

  it('closes gaps without changing the order in a column', () => {
    expect(tidy({ a: p(0, 5, 4, 2), b: p(2, 20, 4, 3), c: p(30, 9, 4, 1) })).toEqual({ a: p(0, 0, 4, 2), b: p(2, 2, 4, 3), c: p(30, 0, 4, 1) });
    for (let seed = 1; seed <= 60; seed++) noOverlap(tidy(scatter(seed, 12)));
  });
});

describe('narrower windows', () => {
  it('derives a layout with every item, inside the grid and with nothing overlapping', () => {
    for (let seed = 1; seed <= 150; seed++) {
      const wide = scatter(seed, 12);
      for (const cls of ['medium', 'small'] as const) {
        const out = derive(wide, cls, () => ({ minW: 7, minH: 4 }));
        expect(Object.keys(out).sort()).toEqual(Object.keys(wide).sort());
        noOverlap(out);
        inside(out, COLS[cls]);
        for (const q of Object.values(out)) expect(q.h).toBeGreaterThanOrEqual(4);
      }
    }
  });

  it('gives a phone full-width cards in reading order', () => {
    const out = derive({ b: p(24, 0, 12, 7), a: p(12, 0, 12, 7), top: p(12, -0, 0, 0), c: p(0, 9, 12, 7) }, 'small');
    expect([out.a, out.b, out.c].map((q) => [q?.x, q?.w])).toEqual([
      [0, 12],
      [0, 12],
      [0, 12],
    ]);
    expect((out.a as Place).y).toBeLessThan((out.b as Place).y);
  });
});

describe('what comes out of storage', () => {
  const junk = [null, undefined, 3, 'x', [], { items: 'no' }, { items: [null, 1, {}, { id: '__proto__', type: 'a' }, { id: 'a b', type: 'x' }] }];
  it.each(junk.map((j) => [j]))('makes an empty canvas of %j', (j) => {
    expect(cleanCanvas(j)).toEqual({ items: [], wide: {}, medium: null, small: null, options: DEFAULT_OPTIONS });
  });

  it('repairs: duplicate ids, missing and impossible places, wild numbers, unknown fields', () => {
    const c = cleanCanvas({
      items: [
        { id: 'a', type: 'clock', frame: 'neon', zoom: 99, title: 'yes', config: { deep: { ok: [1, Number.NaN, 'x'] }, fn: undefined }, evil: 1 },
        { id: 'a', type: 'water' },
        { id: 'b', type: 'from-the-future', config: [] },
      ],
      wide: { a: { x: -4, y: 1e9, w: 1e9, h: -2 }, ghost: p(0, 0, 4, 4) },
      medium: 7,
      small: { b: p(1, 1, 5, 5) },
      options: { gap: 1000, overlap: 'yes', dots: true },
    });
    expect(c.items).toEqual([
      { id: 'a', type: 'clock', frame: 'card', title: true, zoom: 1.8, config: { deep: { ok: [1, 'x'] } } },
      { id: 'b', type: 'from-the-future', frame: 'card', title: true, zoom: 1, config: {} },
    ]);
    expect(Object.keys(c.wide).sort()).toEqual(['a', 'b']);
    inside(c.wide, 48);
    expect(c.medium).toBeNull();
    expect(Object.keys(c.small ?? {}).sort()).toEqual(['a', 'b']);
    expect(c.options).toEqual({ gap: 32, overlap: false, dots: true });
  });

  it('is stable, and bounded', () => {
    const c = cleanCanvas(JSON.parse(JSON.stringify(canvas())));
    expect(cleanCanvas(JSON.parse(JSON.stringify(c)))).toEqual(c);
    expect(cleanCanvas({ items: Array.from({ length: 500 }, (_, i) => ({ id: `n${i}`, type: 'water' })) }).items).toHaveLength(MAX_ITEMS);
  });
});

describe('starting points', () => {
  it.each(PRESETS.map((x) => [x.id, x] as const))('turns the %s Home into items that do not overlap', (_, preset) => {
    const c = fromSeeds(seedsFromSimple(preset.layout, true, true), id);
    noOverlap(c.wide);
    inside(c.wide, 48);
    expect(c.items.some((i) => i.type === 'search')).toBe(preset.layout.showSearch);
    expect(c.items.filter((i) => preset.layout.widgets.includes(i.type as never))).toHaveLength(preset.layout.widgets.length);
  });

  it.each(TEMPLATES.map((t) => [t.id, t] as const))('template %s fits one screen with nothing overlapping', (_, t) => {
    const c = fromSeeds(t.seeds, id);
    noOverlap(c.wide);
    inside(c.wide, 48);
    expect(bottomOf(c.wide)).toBeLessThanOrEqual(30);
    for (const seed of t.seeds) {
      const meta = metaOf(seed.type);
      expect(meta, seed.type).toBeDefined();
      expect(seed.w, seed.type).toBeGreaterThanOrEqual(meta?.limits.minW ?? 0);
      expect(seed.h, seed.type).toBeGreaterThanOrEqual(meta?.limits.minH ?? 0);
    }
  });

  it('a template keeps the items it shares with the page, settings included', () => {
    const c = canvas();
    const water = c.items.find((i) => i.type === 'water');
    const before = patchItem(c, water?.id ?? '', { config: { goal: 12 } });
    const sides = TEMPLATES.find((t) => t.id === 'sides');
    const next = applyTemplate(before, sides?.seeds ?? [], id);
    expect(next.items.find((i) => i.type === 'water')).toMatchObject({ id: water?.id, config: { goal: 12 } });
    expect(next.wide[water?.id ?? '']).toEqual(p(1, 21, 11, 8));
    expect(next.items.map((i) => i.id).sort()).toEqual(Object.keys(next.wide).sort());
  });
});

describe('edits', () => {
  const limits = () => LIM;
  const item = { id: 'new', type: 'pet', frame: 'card', title: true, zoom: 1, config: {} } as const;

  it('adds to every arrangement there is, by hand only on the one on screen', () => {
    const c = { ...canvas(), small: derive(canvas().wide, 'small') };
    const base: Canvas = { ...c, small: derive(c.wide, 'small') };
    const out = addItem(base, item, { w: 9, h: 8 }, 'wide', limits, p(30, 12, 9, 8));
    expect(out.wide.new).toEqual(p(30, 12, 9, 8));
    expect(out.medium).toBeNull();
    noOverlap(out.wide);
    noOverlap(out.small as Places);
    expect(out.small?.new).toBeDefined();
    expect(addItem(out, item, { w: 9, h: 8 }, 'wide', limits)).toBe(out);
  });

  it('a move that ends where it began is no change, and a phone goes on following the desktop', () => {
    const c = canvas();
    const it0 = c.items[0]?.id ?? '';
    for (const cls of ['wide', 'small'] as const) expect(placeItem(c, cls, it0, placesFor(c, cls)[it0] as Place, limits)).toBe(c);
    expect(tidyClass(tidyClass(c, 'wide', limits), 'wide', limits).wide).toEqual(tidyClass(c, 'wide', limits).wide);
    const tight = tidyClass(c, 'wide', limits);
    expect(tidyClass(tight, 'wide', limits)).toBe(tight);
  });

  it('removes from every arrangement', () => {
    const c = canvas();
    const gone = c.items[2]?.id ?? '';
    const out = removeItem({ ...c, medium: derive(c.wide, 'medium') }, gone);
    expect(out.items).toHaveLength(3);
    expect(out.wide[gone]).toBeUndefined();
    expect(out.medium?.[gone]).toBeUndefined();
  });

  it('arranging a phone leaves the desktop alone, and can be given up again', () => {
    const c = canvas();
    const it0 = c.items[0]?.id ?? '';
    const out = placeItem(c, 'small', it0, p(0, 20, 12, 5), limits);
    expect(out.wide).toBe(c.wide);
    expect(out.small?.[it0]).toEqual(p(0, 20, 12, 5));
    expect(placesFor(followWide(out, 'small'), 'small')).toEqual(derive(c.wide, 'small'));
    expect(placeItem(c, 'wide', 'nobody', p(0, 0, 1, 1), limits)).toBe(c);
  });

  it('pulls items apart when overlapping is switched off', () => {
    let c = canvas(true);
    for (const i of c.items) c = placeItem(c, 'wide', i.id, p(5, 5, 9, 6), limits);
    expect(() => noOverlap(c.wide)).toThrow();
    noOverlap(setOptions(c, { overlap: false }, limits).wide);
  });

  it('larger text makes the box grow to its new minimum, and only then', () => {
    const c = canvas();
    const water = c.items.find((i) => i.type === 'water')?.id ?? '';
    expect(zoomItem(c, water, 1.1, limitsFor).wide[water]).toEqual(c.wide[water]);
    const big = zoomItem(placeItem(c, 'wide', water, p(0, 12, 5, 5), limitsFor(c.items)), water, 1.8, limitsFor);
    expect(big.wide[water]).toMatchObject({ w: 9, h: 9 });
    noOverlap(big.wide);
  });

  it('layers and tidies', () => {
    const c = canvas();
    const first = c.items[0]?.id ?? '';
    expect(toLayer(c, first, 'front').items.at(-1)?.id).toBe(first);
    expect(toLayer(toLayer(c, first, 'front'), first, 'back').items[0]?.id).toBe(first);
    noOverlap(tidyClass(c, 'medium', limits).medium as Places);
  });
});
