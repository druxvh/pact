import { describe, expect, it } from 'vitest';
import {
  bloom,
  current,
  fadeLife,
  fingerprint,
  gridFor,
  launch,
  newField,
  newLife,
  newOrbits,
  place,
  population,
  put,
  type Rand,
  reach,
  seedLife,
  speedOf,
  stale,
  stepField,
  stepLife,
  stepOrbits,
  system,
  TRAIL,
} from './logic';

/** Chance that is the same every time. */
const seeded = (seed = 7): Rand => {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};
const cells = (l: ReturnType<typeof newLife>) =>
  [...l.cells]
    .flatMap((c, i) => (c ? [`${i % l.cols},${Math.floor(i / l.cols)}`] : []))
    .sort()
    .join(' ');

describe('the flow field', () => {
  it('has no sources and no sinks: what flows into a spot flows out of it', () => {
    const e = 0.01;
    for (const [x, y, t] of [
      [10, 10, 0],
      [200, 90, 3],
      [777, 333, 120],
    ] as const) {
      const div = (current(x + e, y, t)[0] - current(x - e, y, t)[0] + current(x, y + e, t)[1] - current(x, y - e, t)[1]) / (2 * e);
      expect(Math.abs(div)).toBeLessThan(0.012);
    }
  });
  it('turns round the pointer, more so near it, and not at all without force', () => {
    const plain = current(120, 100, 1);
    expect(current(120, 100, 1, { x: 100, y: 100, force: 0 })).toEqual(plain);
    const near = current(120, 100, 1, { x: 100, y: 100, force: 1 });
    expect(near[1] - plain[1]).toBeGreaterThan(0.5);
    const far = current(900, 100, 1, { x: 100, y: 100, force: 1 });
    expect(far[1]).toBeCloseTo(current(900, 100, 1)[1], 5);
  });
  it('keeps its lines in or near the box for a long time, at every size', () => {
    for (const [w, h] of [
      [40, 40],
      [360, 220],
      [2560, 1400],
    ] as const) {
      const rand = seeded();
      const f = newField(w, h, rand);
      expect(f.dots.length).toBeGreaterThanOrEqual(36);
      expect(f.dots.length).toBeLessThanOrEqual(440);
      for (let i = 0; i < 400; i++) stepField(f, 1 / 30, rand, { x: w / 2, y: h / 2, force: 1 });
      for (const d of f.dots) {
        expect(Number.isFinite(d.x) && Number.isFinite(d.y)).toBe(true);
        expect(d.x).toBeGreaterThan(-70);
        expect(d.x).toBeLessThan(w + 70);
        expect(d.n).toBeLessThanOrEqual(TRAIL);
      }
    }
  });
  it('lines grow at birth and are reeled in at the end', () => {
    expect(reach({ age: 0, span: 8, n: TRAIL })).toBe(0);
    expect(reach({ age: 4, span: 8, n: TRAIL })).toBe(TRAIL);
    expect(reach({ age: 8, span: 8, n: TRAIL })).toBe(0);
    expect(reach({ age: 9, span: 8, n: TRAIL })).toBe(0);
  });
  it('a tap grows new lines round the spot and adds none', () => {
    const rand = seeded();
    const f = newField(400, 300, rand);
    const before = f.dots.length;
    bloom(f, 200, 150, rand);
    expect(f.dots).toHaveLength(before);
    expect(f.dots.filter((d) => d.age === 0 && Math.hypot(d.x - 200, d.y - 150) <= 33).length).toBeGreaterThanOrEqual(28);
  });
});

describe('Game of Life', () => {
  it('a blinker blinks, a block stays, a glider walks', () => {
    const l = newLife(12, 12);
    put(l, 4, 5);
    put(l, 5, 5);
    put(l, 6, 5);
    const first = cells(l);
    stepLife(l);
    expect(cells(l)).toBe('5,4 5,5 5,6');
    stepLife(l);
    expect(cells(l)).toBe(first);

    const b = newLife(8, 8);
    for (const [x, y] of [
      [2, 2],
      [3, 2],
      [2, 3],
      [3, 3],
    ] as const)
      put(b, x, y);
    const block = cells(b);
    stepLife(b);
    expect(cells(b)).toBe(block);
    expect(b.age[2 * 8 + 2]).toBe(1);

    const g = newLife(20, 20);
    for (const [x, y] of [
      [1, 0],
      [2, 1],
      [0, 2],
      [1, 2],
      [2, 2],
    ] as const)
      put(g, x, y);
    for (let i = 0; i < 4; i++) stepLife(g);
    expect(cells(g)).toBe('1,3 2,1 2,3 3,2 3,3'.split(' ').sort().join(' '));
  });
  it('has no edges: a glider comes back in on the other side', () => {
    const g = newLife(10, 10);
    for (const [x, y] of [
      [1, 0],
      [2, 1],
      [0, 2],
      [1, 2],
      [2, 2],
    ] as const)
      put(g, x, y);
    const start = cells(g);
    for (let i = 0; i < 40; i++) stepLife(g);
    expect(cells(g)).toBe(start);
    const n = newLife(5, 5);
    put(n, -1, -1);
    expect(cells(n)).toBe('4,4');
  });
  it('notices when it is empty, still or going round in circles', () => {
    const empty = newLife(20, 20);
    expect(stale(empty)).toBe(true);
    const l = newLife(20, 20);
    for (const x of [3, 4, 5, 6, 7, 8, 9, 10, 11, 12]) put(l, x, 5);
    let gen = 0;
    while (!stale(l) && gen < 500) {
      stepLife(l);
      gen++;
    }
    expect(gen).toBeLessThan(500);
    // new life starts the memory over
    seedLife(l, seeded());
    expect(l.seen).toEqual([]);
    expect(population(l)).toBeGreaterThan(5);
    expect(stale(l)).toBe(false);
  });
  it('two different boards have different fingerprints', () => {
    const a = new Uint8Array(300);
    const b = new Uint8Array(300);
    a[10] = 1;
    b[11] = 1;
    expect(fingerprint(a)).not.toBe(fingerprint(b));
    expect(fingerprint(a)).toBe(fingerprint(new Uint8Array(a)));
  });
  it('seeds even the smallest and the largest board, and cells fade rather than blink', () => {
    for (const [w, h] of [
      [98, 67],
      [700, 380],
      [2560, 1400],
    ] as const) {
      const g = gridFor(w, h);
      expect(g.cols * g.cell).toBeGreaterThanOrEqual(w);
      expect(g.rows * g.cell).toBeGreaterThanOrEqual(h);
      expect(g.ox).toBeLessThanOrEqual(0);
      const l = newLife(g.cols, g.rows);
      seedLife(l, seeded(3));
      expect(population(l)).toBeGreaterThan(3);
      fadeLife(l, 0.05);
      const some = l.cells.indexOf(1);
      expect(l.glow[some]).toBeCloseTo(0.35, 2);
      fadeLife(l, 5);
      expect(l.glow[some]).toBe(1);
      expect(Math.max(...l.glow)).toBeLessThanOrEqual(1);
    }
  });
});

describe('orbits', () => {
  it('lies along the long side of any box, with the outer orbit reaching past it', () => {
    for (const [w, h] of [
      [98, 67],
      [660, 95],
      [128, 447],
      [700, 380],
    ] as const) {
      const s = system({ w, h, lean: 0 });
      expect(s.reach * 2).toBeGreaterThan(Math.max(w, h));
      expect(Math.abs(s.tilt) > 1).toBe(h > w);
      // the short side is used too, and not left by most planets
      expect(s.reach * s.flat).toBeLessThan(Math.min(w, h) * 0.6);
      const p = place({ w, h, lean: 0 }, 0, 1);
      expect([p.x, p.y]).toEqual([w / 2, h / 2]);
    }
  });
  it('the inner planets hurry, and angles stay small numbers for ever', () => {
    expect(speedOf(0.2)).toBeGreaterThan(speedOf(1) * 5);
    const o = newOrbits(400, 250, seeded());
    for (let i = 0; i < 5000; i++) stepOrbits(o, 0.1);
    for (const p of o.planets) expect(p.at).toBeLessThan(Math.PI * 2);
  });
  it('comets fall round the sun, are few, and go away', () => {
    const o = newOrbits(400, 250, seeded());
    for (let i = 0; i < 9; i++) launch(o, 60 + i, 40);
    launch(o, 200, 125); // right into the sun: no division by nothing
    expect(o.comets).toHaveLength(6);
    for (let i = 0; i < 60; i++) stepOrbits(o, 1 / 30);
    expect(o.comets.every((c) => Number.isFinite(c.x) && c.xs.length <= 40)).toBe(true);
    for (let i = 0; i < 500; i++) stepOrbits(o, 1 / 30);
    expect(o.comets).toHaveLength(0);
  });
});
