import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mountStyleWallpaper } from '../../engine';
import { hasScene, loadScene } from '../../registry';
import { clearStills, renderStill } from '../../still';
import { must } from '../../testUtil';
import type { Scene, SceneOptions } from '../../types';
import { BLOBS, blobAt, type Item, itemAt, itemCounts, makeItems, sizeBucket } from './field';
import { PETAL_DARK, PETAL_LIGHT, petalPalette } from './palette';
import { create, MESH_DIV, PETAL_MAX_PIXELS, petalScale, petalSize } from './scene';

// ───────────────────────── a canvas context that counts what it is asked to do ─────────────────────────
type Counts = Record<string, number>;
function countingContext(counts: Counts) {
  const props: Record<string, unknown> = {};
  const gradient = { addColorStop: () => undefined };
  return new Proxy(
    {},
    {
      get: (_t, p: string) => {
        if (p in props) return props[p];
        return (..._args: unknown[]) => {
          counts[p] = (counts[p] ?? 0) + 1;
          return p.startsWith('create') && p.endsWith('Gradient') ? gradient : undefined;
        };
      },
      set: (_t, p: string, v) => {
        props[p] = v;
        return true;
      },
    },
  ) as unknown as CanvasRenderingContext2D;
}

const options = (over: Partial<SceneOptions> = {}): SceneOptions => ({ dark: 0, accent: '#ec6f9f', plate: '', still: false, px: 0, py: 0, ...over });

/** A scene sized and resized for a viewport, drawing into a context that counts. */
function build(vw: number, vh: number, dpr: number, opt: SceneOptions = options()) {
  const counts: Counts = {};
  const ctx = countingContext(counts);
  const scene = create({ canvas: document.createElement('canvas'), ctx, options: opt, seed: 0x5ca1ab1e });
  const size = scene.size(vw, vh, dpr);
  scene.resize(size.w, size.h, dpr);
  return { scene, counts, size, opt };
}
const reset = (c: Counts) => {
  for (const k of Object.keys(c)) delete c[k];
};

let ctxCounts: Counts[] = [];
beforeEach(() => {
  ctxCounts = [];
  // every canvas the scene makes (sprites, the mesh) gets a counting context of its own
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation((() => {
    const c: Counts = {};
    ctxCounts.push(c);
    return countingContext(c);
  }) as never);
  vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockImplementation(() => 'data:image/webp;base64,AAAA');
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});
const total = (op: string) => ctxCounts.reduce((n, c) => n + (c[op] ?? 0), 0);

// ───────────────────────── the pure layout ─────────────────────────
describe('Petal field: the soft colour fields', () => {
  it('there are six, in the palette’s order, all inside the screen’s neighbourhood and all with a slow lap (a minute or more)', () => {
    expect(BLOBS).toHaveLength(6);
    expect(PETAL_LIGHT.blob).toHaveLength(BLOBS.length);
    expect(PETAL_DARK.blob).toHaveLength(BLOBS.length);
    expect(PETAL_LIGHT.blobAlpha).toHaveLength(BLOBS.length);
    for (const b of BLOBS) {
      expect(b.x).toBeGreaterThanOrEqual(0);
      expect(b.x).toBeLessThanOrEqual(1);
      expect(b.y).toBeGreaterThanOrEqual(0);
      expect(b.y).toBeLessThanOrEqual(1);
      expect(Math.min(b.tx, b.ty)).toBeGreaterThanOrEqual(60);
      expect(b.ax + b.ay).toBeLessThan(0.2); // wanders a little, never leaves its corner
    }
  });

  it('a field is where it is at time t, wanders by less than its reach, repeats after one lap, and slides a little with the pointer', () => {
    const b = must(BLOBS[0]);
    const at0 = blobAt(b, 0, 1280, 800);
    expect(blobAt(b, 0, 1280, 800)).toEqual(at0);
    for (let t = 0; t < 600; t += 17) {
      const p = blobAt(b, t, 1280, 800);
      expect(Math.abs(p.x - b.x * 1280)).toBeLessThanOrEqual(b.ax * 1280 + 1);
      expect(Math.abs(p.y - b.y * 800)).toBeLessThanOrEqual(b.ay * 800 + 1);
      expect(p.r).toBeGreaterThan(b.r * 1280 * 0.9);
      expect(p.r).toBeLessThan(b.r * 1280 * 1.1);
    }
    const moved = blobAt(b, 5, 1280, 800, 1, 0);
    const still = blobAt(b, 5, 1280, 800, 0, 0);
    expect(Math.abs(moved.x - still.x)).toBeGreaterThan(5);
    expect(Math.abs(moved.x - still.x)).toBeLessThan(30);
  });
});

describe('Petal field: the things that float', () => {
  it('the same viewport and seed make the same garden; another seed makes another', () => {
    expect(makeItems(1280, 800, 7)).toEqual(makeItems(1280, 800, 7));
    expect(makeItems(1280, 800, 7)).not.toEqual(makeItems(1280, 800, 8));
  });

  it('a laptop screen gets 9 bubbles, 6 hearts and 6 sparkles; a phone fewer, an ultrawide a few more — never a crowd', () => {
    expect(itemCounts(1440, 900)).toEqual({ bubble: 9, heart: 6, star: 6 });
    const phone = itemCounts(375, 812);
    expect(phone.bubble + phone.heart + phone.star).toBeLessThan(15);
    expect(phone.bubble).toBeGreaterThanOrEqual(3);
    const wide = itemCounts(3440, 1440);
    expect(wide.bubble + wide.heart + wide.star).toBeLessThanOrEqual(27);
    const items = makeItems(1440, 900, 3);
    expect(items.filter((i) => i.kind === 'bubble')).toHaveLength(9);
    expect(items.filter((i) => i.kind === 'heart')).toHaveLength(6);
    expect(items.filter((i) => i.kind === 'star')).toHaveLength(6);
  });

  it('every thing is small and slow, and nothing is born in the middle of the screen, where the content sits', () => {
    for (const seed of [1, 2, 3, 99, 12345]) {
      for (const it of makeItems(1440, 900, seed)) {
        expect(it.size).toBeGreaterThanOrEqual(11);
        expect(it.size).toBeLessThanOrEqual(58);
        expect(it.speed).toBeGreaterThanOrEqual(3);
        expect(it.speed).toBeLessThanOrEqual(13); // px a second: a laptop height in about a minute and a half at the quickest
        expect(it.alpha).toBeGreaterThan(0.4);
        expect(it.alpha).toBeLessThanOrEqual(0.95);
        expect(it.x < 0.33 || it.x > 0.67, `x ${it.x}`).toBe(true);
        expect(it.tint).toBeGreaterThanOrEqual(0);
        expect(it.tint).toBeLessThan(3);
      }
    }
  });

  it('the colours are used as weighted: mostly the pink, a little of the others', () => {
    const counts = [0, 0, 0];
    for (let seed = 1; seed <= 60; seed++) for (const it of makeItems(1440, 900, seed)) if (it.kind === 'heart') counts[it.tint] = (counts[it.tint] ?? 0) + 1;
    expect(must(counts[0])).toBeGreaterThan(must(counts[1]));
    expect(must(counts[1])).toBeGreaterThan(must(counts[2]));
  });

  const bubble: Item = {
    kind: 'bubble',
    tint: 0,
    size: 20,
    x: 0.1,
    sway: 10,
    swayT: 12,
    speed: 10,
    phase: 0,
    alpha: 0.8,
    tilt: 0,
    twinkleT: 4,
    ph: 0,
    depth: 6,
  };

  it('a thing rises, fades in over the first tenth of its trip and out over the last fifth, and starts and ends off the screen', () => {
    const vh = 800;
    const span = vh + 2 * (bubble.size * 1.2 + 24);
    const born = itemAt(bubble, 0, 1280, vh);
    expect(born.alpha).toBe(0);
    expect(born.y).toBeGreaterThan(vh); // below the bottom edge
    const mid = itemAt(bubble, (span * 0.45) / bubble.speed, 1280, vh);
    expect(mid.alpha).toBeCloseTo(bubble.alpha, 5);
    expect(mid.y).toBeGreaterThan(0);
    expect(mid.y).toBeLessThan(vh);
    const gone = itemAt(bubble, (span * 0.999) / bubble.speed, 1280, vh);
    expect(gone.alpha).toBeLessThan(0.01);
    expect(gone.y).toBeLessThan(0);
    // it only ever goes up
    let last = Number.POSITIVE_INFINITY;
    for (let t = 0; t < span / bubble.speed - 1; t += 3) {
      const y = itemAt(bubble, t, 1280, vh).y;
      expect(y).toBeLessThan(last);
      last = y;
    }
  });

  it('wraps without a jump in place or in light: one trip later the thing is exactly where it was (nothing pops)', () => {
    const vh = 800;
    const span = vh + 2 * (bubble.size * 1.2 + 24);
    const trip = span / bubble.speed;
    const a = itemAt(bubble, 20, 1280, vh);
    const b = itemAt(bubble, 20 + trip, 1280, vh);
    expect(b.y).toBeCloseTo(a.y, 6);
    expect(b.alpha).toBeCloseTo(a.alpha, 6);
    // the opacity is continuous across the wrap
    const before = itemAt(bubble, trip - 0.01, 1280, vh);
    const after = itemAt(bubble, trip + 0.01, 1280, vh);
    expect(Math.abs(before.alpha - after.alpha)).toBeLessThan(0.02);
  });

  it('a heart tilts a little each way, a sparkle breathes in size and light, and a bubble does neither', () => {
    const heart: Item = { ...bubble, kind: 'heart', tilt: 0.2, phase: 0.4 };
    const star: Item = { ...bubble, kind: 'star', phase: 0.4, twinkleT: 4 };
    let tiltMax = 0;
    const scales = new Set<number>();
    for (let t = 0; t < 60; t += 0.37) {
      tiltMax = Math.max(tiltMax, Math.abs(itemAt(heart, t, 1280, 800).rot));
      scales.add(Math.round(itemAt(star, t, 1280, 800).scale * 1000));
      expect(itemAt(bubble, t, 1280, 800).rot).toBe(0);
      expect(itemAt(bubble, t, 1280, 800).scale).toBe(1);
    }
    expect(tiltMax).toBeGreaterThan(0.1);
    expect(tiltMax).toBeLessThanOrEqual(0.2 + 1e-9);
    expect(scales.size).toBeGreaterThan(5);
    for (const s of scales) {
      expect(s).toBeGreaterThanOrEqual(780);
      expect(s).toBeLessThanOrEqual(1000);
    }
  });

  it('the pointer moves a thing by a few pixels, in proportion to its depth', () => {
    const still = itemAt(bubble, 30, 1280, 800, 0, 0);
    const moved = itemAt(bubble, 30, 1280, 800, 1, 0);
    expect(moved.x - still.x).toBeCloseTo(bubble.depth, 6);
    expect(Math.abs(moved.x - still.x)).toBeLessThan(15);
  });

  it('sizes fall into buckets of four, so a handful of sprites serve every item', () => {
    expect(sizeBucket(8)).toBe(8);
    expect(sizeBucket(13)).toBe(12);
    expect(sizeBucket(14.1)).toBe(16);
    const buckets = new Set(makeItems(1440, 900, 5).map((i) => `${i.kind}${sizeBucket(i.size)}`));
    expect(buckets.size).toBeLessThanOrEqual(21);
  });

  it('the still frame (reduced motion) is a composed garden: plenty of things in view, spread over the screen, whatever the viewport', () => {
    for (const [w, h] of [
      [1440, 900],
      [1280, 800],
      [375, 812],
      [1920, 1080],
    ] as const) {
      const items = makeItems(w, h, 0x5ca1ab1e);
      const visible = items.map((i) => itemAt(i, 31, w, h)).filter((s) => s.alpha > 0.05 && s.y > 0 && s.y < h);
      expect(visible.length, `${w}×${h}`).toBeGreaterThanOrEqual(Math.ceil(items.length * 0.5));
      const ys = visible.map((s) => s.y);
      expect(Math.max(...ys) - Math.min(...ys), `${w}×${h} spread`).toBeGreaterThan(h * 0.4);
    }
  });
});

// ───────────────────────── the palette ─────────────────────────
describe('Petal palette (the scene’s side)', () => {
  it('has a colour and a strength for every field, three tints per kind, and everything low in strength (a garden that stays behind the page)', () => {
    for (const p of [PETAL_LIGHT, PETAL_DARK]) {
      expect(p.blob).toHaveLength(6);
      expect(p.blobAlpha).toHaveLength(6);
      for (const a of p.blobAlpha) {
        expect(a).toBeGreaterThan(0);
        expect(a).toBeLessThanOrEqual(0.75);
      }
      for (const list of [p.bubble, p.heart, p.star]) expect(list).toHaveLength(3);
      for (const h of [...p.blob, ...p.bubble, ...p.heart, ...p.star, p.base]) expect(h).toMatch(/^#[0-9a-f]{6}$/i);
      for (const v of Object.values(p.shape)) expect(v).toBeLessThanOrEqual(0.8);
    }
  });

  it('an accent reaches only the pink slots', () => {
    const a = petalPalette(false, '#3aa86b');
    expect(a.blob[0]).not.toBe(PETAL_LIGHT.blob[0]);
    expect(a.blob[1]).toBe(PETAL_LIGHT.blob[1]);
    expect(a.blob[2]).toBe(PETAL_LIGHT.blob[2]);
    expect(a.heart[2]).toBe(PETAL_LIGHT.heart[2]);
    expect(a.star[0]).toBe(PETAL_LIGHT.star[0]);
    expect(a.base).toBe(PETAL_LIGHT.base);
  });
});

// ───────────────────────── the scene ─────────────────────────
describe('Petal scene: size', () => {
  it('is smooth (bilinear), one canvas pixel per CSS pixel at a normal screen and more on a dense one, capped near 2.6 megapixels', () => {
    expect(petalSize(1280, 800, 1)).toEqual({ w: 1280, h: 800, smooth: true });
    const retina = petalSize(1280, 800, 2);
    expect(retina.w).toBeGreaterThan(1280);
    expect(retina.w * retina.h).toBeLessThanOrEqual(PETAL_MAX_PIXELS * 1.01);
    for (const [w, h, d] of [
      [1440, 900, 2],
      [1920, 1080, 2],
      [2560, 1440, 3],
      [3840, 2160, 2],
    ] as const) {
      const s = petalSize(w, h, d);
      expect(s.w * s.h, `${w}×${h}@${d}`).toBeLessThanOrEqual(Math.max(PETAL_MAX_PIXELS * 1.01, w * h * 0.75 * 0.75 * 1.01));
    }
    expect(petalScale(375, 812, 3)).toBe(2); // a phone is small: the full 2× is cheap
    expect(petalScale(1000, 1000, 0.5)).toBe(0.75); // never blurrier than 0.75
  });

  it('the scene sizes itself through the same function (the engine and the picker stills both call it)', () => {
    const scene = create({ canvas: document.createElement('canvas'), ctx: countingContext({}), options: options(), seed: 1 });
    expect(scene.size(1280, 800, 1)).toEqual(petalSize(1280, 800, 1));
    expect(scene.fps).toBeGreaterThanOrEqual(20);
    expect(scene.fps).toBeLessThanOrEqual(30);
    expect(scene.stillRefresh).toBeUndefined();
  });
});

describe('Petal scene: a frame', () => {
  it('paints the mesh once, stretches it over the canvas, and draws each visible thing with one drawImage — nothing else', () => {
    const { scene, counts, opt } = build(1280, 800, 1);
    opt.dark = 0;
    scene.frame(31, 0);
    reset(counts);
    scene.frame(31.04, 0.04);
    const items = makeItems(1280, 800, 0x5ca1ab1e);
    // main canvas: one stretched mesh + at most one drawImage per item
    expect(counts.drawImage).toBeGreaterThanOrEqual(1 + 8);
    expect(counts.drawImage).toBeLessThanOrEqual(1 + items.length);
    expect(counts.fillRect ?? 0).toBe(0); // the base colour is painted into the mesh, not the main canvas
    for (const op of ['fill', 'stroke', 'beginPath', 'arc', 'clearRect']) expect(counts[op] ?? 0, op).toBe(0);
    // the mesh: its base fill and a drawImage per field
    const meshDraws = ctxCounts.map((c) => c.drawImage ?? 0).filter((n) => n === BLOBS.length || n === 2 * BLOBS.length);
    expect(meshDraws.length).toBeGreaterThanOrEqual(1);
  });

  it('allocates nothing in a steady frame: no canvas, no gradient, no path (everything was baked on the first)', () => {
    const { scene, counts } = build(1280, 800, 1);
    scene.frame(31, 0.04);
    const gradients = () =>
      total('createRadialGradient') + total('createLinearGradient') + (counts.createRadialGradient ?? 0) + (counts.createLinearGradient ?? 0);
    const before = gradients();
    expect(before).toBeGreaterThan(0); // they were made, once
    const canvases = vi.spyOn(document, 'createElement');
    for (let i = 0; i < 20; i++) scene.frame(31 + i * 0.05, 0.05);
    expect(gradients()).toBe(before);
    expect(canvases.mock.calls.filter((c) => c[0] === 'canvas')).toHaveLength(0);
  });

  it('does a bounded amount of work however long it runs: the same count of draw calls over a 20-minute simulated run', () => {
    const { scene, counts } = build(1440, 900, 1);
    scene.frame(0, 0);
    const per: number[] = [];
    for (let t = 1; t <= 1200; t += 60) {
      reset(counts);
      scene.frame(t, 0.04);
      per.push(counts.drawImage ?? 0);
    }
    expect(Math.max(...per)).toBeLessThanOrEqual(1 + 21);
    expect(Math.min(...per)).toBeGreaterThanOrEqual(1);
  });

  it('crossfades light ↔ dark by drawing both sets at complementary opacities, and only one set when it has settled', () => {
    const { scene, counts, opt } = build(1280, 800, 1);
    const draws = (dark: number) => {
      opt.dark = dark;
      reset(counts);
      scene.frame(31, 0.04);
      return counts.drawImage ?? 0;
    };
    scene.frame(31, 0);
    const lightOnly = draws(0);
    const mid = draws(0.5);
    const darkOnly = draws(1);
    expect(mid).toBeGreaterThan(lightOnly);
    expect(mid).toBeGreaterThan(darkOnly);
    expect(mid).toBeLessThanOrEqual(lightOnly + darkOnly);
  });

  it('bakes the other theme while the browser is idle after the first frame, so the first flip is free — and never for a still frame', () => {
    vi.useFakeTimers();
    try {
      const { scene, opt } = build(1280, 800, 1);
      scene.frame(31, 0.04);
      const baked = total('createRadialGradient');
      vi.runAllTimers();
      const afterIdle = total('createRadialGradient');
      expect(afterIdle).toBeGreaterThan(baked); // the dark set was made in the idle time
      opt.dark = 1;
      scene.frame(31.1, 0.04);
      expect(total('createRadialGradient')).toBe(afterIdle); // flipping bakes nothing more
      scene.dispose();
      expect(vi.getTimerCount()).toBe(0);
      // reduced motion: a still frame schedules nothing
      const still = build(1280, 800, 1, options({ still: true }));
      still.scene.frame(31, 0);
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it('rebuilds its colours once when the accent changes — not every frame', () => {
    const { scene, opt } = build(1280, 800, 1);
    scene.frame(31, 0);
    const baked = total('createRadialGradient');
    scene.frame(31.1, 0.1);
    expect(total('createRadialGradient')).toBe(baked);
    opt.accent = '#3aa86b';
    scene.frame(31.2, 0.1);
    const after = total('createRadialGradient');
    expect(after).toBeGreaterThan(baked);
    scene.frame(31.3, 0.1);
    scene.frame(31.4, 0.1);
    expect(total('createRadialGradient')).toBe(after);
  });

  it('draws nothing before it has a size, nothing after dispose, and frees what it baked', () => {
    const counts: Counts = {};
    const scene = create({ canvas: document.createElement('canvas'), ctx: countingContext(counts), options: options(), seed: 1 });
    scene.frame(1, 0.04);
    expect(counts.drawImage ?? 0).toBe(0);
    const size = scene.size(800, 600, 1);
    scene.resize(size.w, size.h, 1);
    scene.frame(1, 0.04);
    expect(counts.drawImage).toBeGreaterThan(0);
    scene.dispose();
    reset(counts);
    scene.frame(2, 0.04);
    expect(counts.drawImage ?? 0).toBe(0);
  });

  it('lays itself out in CSS pixels: the same garden at 1× and 2×, only sharper', () => {
    const a = build(1280, 800, 1);
    const b = build(1280, 800, 2);
    a.scene.frame(31, 0);
    b.scene.frame(31, 0);
    reset(a.counts);
    reset(b.counts);
    a.scene.frame(31.04, 0.04);
    b.scene.frame(31.04, 0.04);
    expect(a.counts.drawImage).toBe(b.counts.drawImage); // the same things are in view
    expect(b.size.w).toBeGreaterThan(a.size.w);
  });

  it('keeps the mesh small: one mesh pixel is six CSS pixels', () => {
    expect(MESH_DIV).toBe(6);
    const sizes: Array<[number, number]> = [];
    const spy = vi.spyOn(document, 'createElement');
    build(1200, 600, 1);
    for (const call of spy.mock.results) {
      const el = call.value as HTMLElement;
      if (el instanceof HTMLCanvasElement) sizes.push([el.width, el.height]);
    }
    expect(sizes.some(([w, h]) => w === 201 && h === 101)).toBe(true);
  });
});

describe('Petal scene: through the engine', () => {
  type Frame = FrameRequestCallback;
  let queue: Map<number, Frame>;
  let nextId: number;
  beforeEach(() => {
    queue = new Map();
    nextId = 1;
    vi.stubGlobal('requestAnimationFrame', (cb: Frame) => {
      const id = nextId++;
      queue.set(id, cb);
      return id;
    });
    vi.stubGlobal('cancelAnimationFrame', (id: number) => queue.delete(id));
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe() {}
        disconnect() {}
      },
    );
    Object.defineProperty(window, 'devicePixelRatio', { value: 1, configurable: true });
  });

  const host = () => {
    const h = document.createElement('div');
    Object.defineProperty(h, 'clientWidth', { value: 1000, configurable: true });
    Object.defineProperty(h, 'clientHeight', { value: 600, configurable: true });
    const canvas = document.createElement('canvas');
    h.append(canvas);
    document.body.append(h);
    return { h, canvas };
  };
  const tick = (now: number) => {
    const cbs = [...queue.values()];
    queue.clear();
    for (const cb of cbs) cb(now);
  };

  it('under reduced motion it draws ONE still frame and schedules nothing: no loop, no timer, no listener', async () => {
    const factory = must(await loadScene('petal'));
    const { h, canvas } = host();
    const setTimeoutSpy = vi.spyOn(window, 'setTimeout');
    const setIntervalSpy = vi.spyOn(window, 'setInterval');
    const m = mountStyleWallpaper(h, canvas, { factory, dark: false, accent: '#ec6f9f', plate: '', still: true });
    const drawsAfterMount = total('drawImage');
    expect(drawsAfterMount).toBeGreaterThan(8);
    expect(queue.size).toBe(0); // nothing asked for another frame
    for (let i = 0; i < 5; i++) tick(1000 + i * 40);
    expect(total('drawImage')).toBe(drawsAfterMount); // and nothing was drawn since
    expect(setIntervalSpy).not.toHaveBeenCalled(); // no timer of its own (the Day Grid's refresh is the only scene that has one)
    expect(setTimeoutSpy.mock.calls.length).toBe(0);
    m.dispose();
  });

  it('runs on the shared loop at its own frame rate, stops when disposed, and is the same picture again for the same time', async () => {
    const factory = must(await loadScene('petal'));
    const { h, canvas } = host();
    const m = mountStyleWallpaper(h, canvas, { factory, dark: true, accent: '#ec6f9f', plate: '', still: false });
    expect(queue.size).toBe(1);
    let drawn = 0;
    let last = total('drawImage');
    // 60 display frames over one second: the scene (≤ 30 fps) takes at most half of them
    for (let i = 1; i <= 60; i++) {
      tick(1000 + i * (1000 / 60));
      const now = total('drawImage');
      if (now !== last) drawn++;
      last = now;
    }
    expect(drawn).toBeGreaterThan(15);
    expect(drawn).toBeLessThanOrEqual(30);
    m.dispose();
    const after = total('drawImage');
    tick(5000);
    expect(total('drawImage')).toBe(after);
  });
});

describe('Petal scene: the picker thumbnail and the registry', () => {
  it('is a registered scene, and the picker’s still renderer draws it (light and dark) at its own composed moment and lets go of it', async () => {
    expect(hasScene('petal')).toBe(true);
    clearStills();
    const light = await renderStill({ scene: 'petal', w: 152, h: 104, dark: false, accent: '#ec6f9f' });
    const dark = await renderStill({ scene: 'petal', w: 152, h: 104, dark: true, accent: '#ec6f9f' });
    expect(light).toBe('data:image/webp;base64,AAAA');
    expect(dark).toBe('data:image/webp;base64,AAAA');
    expect(total('drawImage')).toBeGreaterThan(16); // two stills, each a mesh and a garden
  });

  it('the scene module exports create, and the still time is a moment with plenty in view', async () => {
    const factory = must(await loadScene('petal'));
    const scene: Scene = factory({ canvas: document.createElement('canvas'), ctx: countingContext({}), options: options(), seed: 1 });
    expect(scene.stillTime).toBeGreaterThan(0);
    expect(scene.ready).toBeUndefined(); // nothing to decode: it is drawn in code
    scene.dispose();
  });
});
