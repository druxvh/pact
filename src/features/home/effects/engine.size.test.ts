import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Rec } from '@/test/fxRecorder';
import { mountEffect } from './engine';

/**
 * The engine sizes a canvas round whatever box it is given. Home's search box is drawn at 0.75× and 1.25× (Settings → Home → Search bar
 * size), so a margin of `n * scale` is no longer a whole number and the box itself can change size every frame while a size is animating.
 */

type Observed = { fire: () => void };
let resizes: Observed[] = [];
const realRO = globalThis.ResizeObserver;

beforeEach(() => {
  resizes = [];
  globalThis.ResizeObserver = class {
    constructor(private cb: () => void) {
      resizes.push({ fire: () => this.cb() });
    }
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
});
afterEach(() => {
  globalThis.ResizeObserver = realRO;
});

/** A host box of the given size and a canvas whose context is a recorder (happy-dom has no canvas). */
function setup(w: number, h: number) {
  const host = document.createElement('div');
  const canvas = document.createElement('canvas');
  host.append(canvas);
  document.body.append(host);
  const size = { w, h };
  Object.defineProperty(host, 'offsetWidth', { get: () => size.w });
  Object.defineProperty(host, 'offsetHeight', { get: () => size.h });
  const ctx = new Rec(1, 1);
  const clears = vi.fn();
  const clearRect = ctx.clearRect.bind(ctx);
  ctx.clearRect = (...a: Parameters<Rec['clearRect']>) => {
    clears(...a);
    clearRect(...a);
  };
  canvas.getContext = (() => ctx) as unknown as typeof canvas.getContext;
  return { host, canvas, size, clears };
}

const px = (v: string) => Number.parseFloat(v);

describe('the canvas round the box', () => {
  // margins of the effects at Medium are all whole numbers; at 0.75× and 1.25× several are not (Fire 58.5 / 97.5, Electric 31.5 / 52.5, Stardust 40.5 / 67.5)
  for (const [name, scale] of [
    ['fire', 0.75],
    ['fire', 1.25],
    ['electric', 0.75],
    ['stardust', 1.25],
    ['haze', 1.1],
    ['beam', 1],
  ] as const) {
    it(`${name} at ${scale}×: sits a whole number of pixels outside the box, on each side`, () => {
      const { host, canvas } = setup(510, 42);
      const mounted = mountEffect(host, canvas, { name, scale, dark: true, still: true, mode: 'box' });
      const left = px(canvas.style.left);
      const top = px(canvas.style.top);
      expect(Number.isInteger(left), `${name} ${scale}: left ${canvas.style.left}`).toBe(true);
      expect(left).toBeLessThan(0);
      expect(top).toBe(left);
      // …and is exactly the box plus that margin on every side
      expect(px(canvas.style.width)).toBe(510 + 2 * -left);
      expect(px(canvas.style.height)).toBe(42 + 2 * -left);
      mounted.destroy();
    });
  }

  it('the margin at Medium is exactly what it always was', () => {
    for (const [name, margin] of [
      ['beam', 28],
      ['fire', 78],
      ['haze', 64],
      ['aurora', 92],
      ['neon', 36],
      ['lava', 40],
      ['matrix', 52],
    ] as const) {
      const { host, canvas } = setup(680, 56);
      mountEffect(host, canvas, { name, scale: 1, dark: true, still: true, mode: 'box' }).destroy();
      expect(px(canvas.style.left), name).toBe(-margin);
    }
  });
});

describe('a box that changes size while the effect is running', () => {
  it('is painted again at once, so the canvas is never left blank until the next frame (a size animating, a window being dragged)', () => {
    const { host, canvas, size, clears } = setup(680, 56);
    const mounted = mountEffect(host, canvas, { name: 'haze', scale: 1, dark: true, still: false, mode: 'box' });
    const before = clears.mock.calls.length;
    size.w = 700;
    size.h = 58;
    for (const r of resizes) r.fire();
    // the canvas was resized (which clears it) and drawn into straight away
    expect(clears.mock.calls.length).toBeGreaterThan(before);
    expect(px(canvas.style.width)).toBe(700 + 2 * 64);
    mounted.destroy();
  });

  it('is left alone when the callback only repeats the size it already has (nothing is cleared, nothing restarts)', () => {
    const { host, canvas, clears } = setup(680, 56);
    const mounted = mountEffect(host, canvas, { name: 'haze', scale: 1, dark: true, still: false, mode: 'box' });
    const before = clears.mock.calls.length;
    for (const r of resizes) r.fire();
    expect(clears.mock.calls.length).toBe(before);
    mounted.destroy();
  });
});
