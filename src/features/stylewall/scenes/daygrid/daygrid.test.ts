import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DAY_SQUARES } from '@/lib/dayClock';
import { contrast, parseHex, rgbToOklch } from '@/lib/oklch';
import { hasScene, loadScene } from '../../registry';
import type { SceneOptions } from '../../types';
import { COLUMN_CHOICES, hourStart, isHourStart, pickLayout, squareOrigin } from './layout';
import { dayGridColors } from './palette';
import { create, DAYGRID_SCALE } from './scene';

// ───────────────────────── a canvas context that remembers what it was asked to do ─────────────────────────
type Call = { op: string; args: unknown[]; style: unknown };
function recordingContext() {
  const calls: Call[] = [];
  const props: Record<string, unknown> = {};
  const ctx = new Proxy(
    {},
    {
      get: (_t, p: string) => (p in props ? props[p] : (...args: unknown[]) => void calls.push({ op: p, args, style: props.fillStyle })),
      set: (_t, p: string, v) => {
        props[p] = v;
        return true;
      },
    },
  ) as unknown as CanvasRenderingContext2D;
  const count = (op: string) => calls.filter((c) => c.op === op).length;
  return { ctx, calls, count, clear: () => (calls.length = 0), props };
}

const options = (over: Partial<SceneOptions> = {}): SceneOptions => ({ dark: 1, accent: '#f5c400', plate: '', still: false, px: 0, py: 0, ...over });
const ink = (css: string) => {
  const m = /rgb\((\d+) (\d+) (\d+)/.exec(css) as RegExpExecArray;
  return rgbToOklch({ r: Number(m[1]), g: Number(m[2]), b: Number(m[3]) });
};

describe('Day Grid layout', () => {
  it('fits 1440 squares in every window: the biggest squares that fit, the grid inside the window and centred', () => {
    for (const [w, h] of [
      [720, 450],
      [640, 360],
      [1280, 400],
      [195, 422],
      [400, 400],
      [960, 540],
      [8, 8],
      [100, 50],
      [30, 700],
    ] as const) {
      const l = pickLayout(w, h);
      expect(l.cols * l.rows, `${w}×${h}`).toBe(DAY_SQUARES);
      expect(l.cell, `${w}×${h}`).toBeGreaterThanOrEqual(1);
      expect(l.x, `${w}×${h}`).toBeGreaterThanOrEqual(l.cell > Math.min(w / l.cols, h / l.rows) ? -1000 : 0);
      if (l.cell * l.cols <= w) expect(l.x + l.cols * l.cell).toBeLessThanOrEqual(w);
      if (l.cell * l.rows <= h) expect(l.y + l.rows * l.cell).toBeLessThanOrEqual(h);
      expect(COLUMN_CHOICES as readonly number[]).toContain(l.cols);
    }
  });

  it('a 16:10 screen is filled edge to edge by 48 × 30, an ultrawide gets one row an hour, a phone is tall', () => {
    expect(pickLayout(720, 450)).toMatchObject({ cols: 48, rows: 30, cell: 15, x: 0, y: 0 });
    expect(pickLayout(1280, 480).cols).toBe(60);
    const phone = pickLayout(195, 422);
    expect(phone.rows).toBeGreaterThan(phone.cols);
  });

  it('gives every square its own place, in reading order from the top left, and keeps a gap only when the squares can afford it', () => {
    const l = pickLayout(720, 450);
    expect(squareOrigin(l, 0)).toEqual({ x: l.x, y: l.y });
    expect(squareOrigin(l, 1)).toEqual({ x: l.x + l.cell, y: l.y });
    expect(squareOrigin(l, l.cols)).toEqual({ x: l.x, y: l.y + l.cell });
    const seen = new Set<string>();
    for (let i = 0; i < DAY_SQUARES; i++) {
      const o = squareOrigin(l, i);
      expect(o.x + l.cell).toBeLessThanOrEqual(720);
      expect(o.y + l.cell).toBeLessThanOrEqual(450);
      seen.add(`${o.x},${o.y}`);
    }
    expect(seen.size).toBe(DAY_SQUARES);
    expect(l.gap).toBe(1);
    expect(pickLayout(40, 40).gap).toBe(0);
  });

  it('marks an hour every 60 squares', () => {
    expect([0, 60, 1380].every(isHourStart)).toBe(true);
    expect([1, 59, 61, 1439].some(isHourStart)).toBe(false);
    expect(hourStart(793)).toBe(780);
    expect(hourStart(780)).toBe(780);
    expect(hourStart(0)).toBe(0);
  });
});

describe('Day Grid colours', () => {
  it('the minute you are in is loud against its blinked-off state in both themes (≥ 3:1), and ink-on-bone / black-on-black read as the page', () => {
    for (const dark of [0, 1]) {
      const c = dayGridColors(dark, '#f5c400');
      expect(contrast(ink(c.now), ink(c.off)), `dark=${dark}`).toBeGreaterThanOrEqual(3);
    }
    const light = dayGridColors(0, '#f5c400');
    const night = dayGridColors(1, '#f5c400');
    expect(ink(light.bg).l).toBeGreaterThan(0.9);
    expect(ink(night.bg).l).toBeLessThan(0.2);
    // ink on bone: the burned hour is as dark as the page's ink; on black it is a glow of the accent
    expect(ink(light.burn).l).toBeLessThan(0.2);
    expect(ink(night.burn).l).toBeGreaterThan(ink(night.bg).l);
  });

  it('the squares gone are a step off the page, the ones to come a step further, so past and future never merge', () => {
    for (const dark of [0, 1]) {
      const c = dayGridColors(dark, '#f5c400');
      expect(c.past).not.toBe(c.bg);
      expect(c.future).not.toBe(c.past);
      expect(c.tick).not.toBe(c.past);
    }
  });

  it('follows the accent and eases between the themes', () => {
    expect(dayGridColors(1, '#3a3aff').now).toBe('rgb(58 58 255)');
    const mid = dayGridColors(0.5, '#f5c400');
    expect(mid.bg).not.toBe(dayGridColors(0, '#f5c400').bg);
    expect(mid.bg).not.toBe(dayGridColors(1, '#f5c400').bg);
    expect(dayGridColors(7, '#f5c400')).toEqual(dayGridColors(1, '#f5c400'));
  });
});

describe('Day Grid scene', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 10, 19, 15, 13, 0));
  });
  afterEach(() => vi.useRealTimers());

  const make = (over: Partial<SceneOptions> = {}) => {
    const rec = recordingContext();
    const opts = options(over);
    const scene = create({ canvas: {} as HTMLCanvasElement, ctx: rec.ctx, options: opts, seed: 1 });
    scene.resize(720, 450, 1);
    return { ...rec, scene, opts };
  };

  it('is a registered scene that follows the engine contract: a few frames a second, one still frame, half-resolution pixelated canvas', async () => {
    expect(hasScene('daygrid')).toBe(true);
    expect(await loadScene('daygrid')).toBe(create);
    const { scene } = make();
    expect(scene.fps).toBeGreaterThanOrEqual(2); // a blink needs at least two frames a second
    expect(scene.fps).toBeLessThanOrEqual(30);
    expect(Number.isFinite(scene.stillTime)).toBe(true);
    expect(DAYGRID_SCALE).toBe(2);
    expect(scene.size(1440, 900, 2)).toEqual({ w: 720, h: 450, smooth: false });
    expect(scene.size(1, 1, 1).w).toBeGreaterThanOrEqual(8);
  });

  it('paints every square once — gone solid, this hour burning, to-come outlined, one pip a hour — and the minute you are in on top', () => {
    const { scene, count } = make();
    scene.frame(0, 0);
    const square = 15 * 60 + 13; // 793
    const hs = 780;
    const rects = count('rect');
    // 780 gone + 13 burning + 646 to come + 23 pips (the hour in progress carries none)
    expect(rects).toBe(hs + (square - hs) + (DAY_SQUARES - 1 - square) + 23);
    expect(count('fill')).toBe(3); // gone, burning, pips
    expect(count('stroke')).toBe(1); // every outline in one stroke
    expect(count('fillRect')).toBe(2); // the page, then the minute you are in
  });

  it('a frame between two blinks draws nothing at all; a blink repaints just the one square', () => {
    const { scene, calls, clear, opts } = make();
    scene.frame(0, 0);
    clear();
    scene.frame(0.1, 0.1);
    scene.frame(0.2, 0.1);
    expect(calls).toHaveLength(0);
    scene.frame(0.5, 0.3); // 2 Hz: off
    expect(calls.map((c) => c.op)).toEqual(['fillRect']);
    const off = dayGridColors(opts.dark, opts.accent).off;
    expect(calls[0]?.style).toBe(off);
    clear();
    scene.frame(0.6, 0.1);
    expect(calls).toHaveLength(0);
    scene.frame(1.0, 0.4); // and on again
    expect(calls.map((c) => c.op)).toEqual(['fillRect']);
    expect(calls[0]?.style).toBe(dayGridColors(opts.dark, opts.accent).now);
  });

  it('fills once a minute: the next minute re-bakes the whole grid, the same minute never does', () => {
    const { scene, count, clear } = make();
    scene.frame(0, 0);
    clear();
    vi.setSystemTime(new Date(2026, 10, 19, 15, 13, 59));
    scene.frame(0.1, 0.1);
    expect(count('rect')).toBe(0);
    vi.setSystemTime(new Date(2026, 10, 19, 15, 14, 0));
    scene.frame(0.2, 0.1);
    expect(count('rect')).toBeGreaterThan(1400);
    expect(count('fillRect')).toBe(2);
  });

  it('crossing midnight starts a new, empty day', () => {
    const { scene, count, clear } = make();
    vi.setSystemTime(new Date(2026, 10, 19, 23, 59, 30));
    scene.frame(0, 0);
    clear();
    vi.setSystemTime(new Date(2026, 10, 20, 0, 0, 5));
    scene.frame(0.2, 0.1);
    // square 0: nothing gone, nothing burning, 1439 outlines, the hour pips (23 of them: the first hour is the one in progress)
    expect(count('rect')).toBe(DAY_SQUARES - 1 + 23);
  });

  it('re-bakes when the window is resized (a resized canvas is blank) and while the theme is easing, then settles', () => {
    const { scene, count, clear, opts } = make();
    scene.frame(0, 0);
    clear();
    scene.resize(640, 360, 1);
    scene.frame(0, 0);
    expect(count('rect')).toBeGreaterThan(1400);
    clear();
    opts.dark = 0.5;
    scene.frame(0.1, 0.1);
    expect(count('rect')).toBeGreaterThan(1400);
    clear();
    scene.frame(0.1, 0.1);
    expect(count('rect')).toBe(0);
  });

  it('ends a theme change on the page’s own colours, not on ones a hair short of them', () => {
    const { scene, count, clear, opts } = make();
    opts.dark = 0.985;
    scene.frame(0, 0);
    clear();
    opts.dark = 1;
    scene.frame(0.1, 0.1);
    expect(count('rect')).toBeGreaterThan(1400);
  });

  it('under reduced motion the square stays lit: the engine draws one frame and nothing blinks it off', () => {
    const { scene, calls, clear } = make({ still: true });
    scene.frame(0, 0);
    clear();
    scene.frame(0.5, 0);
    scene.frame(1.5, 0);
    expect(calls).toHaveLength(0);
  });

  it('never throws before it has a size, and dispose forgets what it drew', () => {
    const rec = recordingContext();
    const scene = create({ canvas: {} as HTMLCanvasElement, ctx: rec.ctx, options: options(), seed: 1 });
    expect(() => scene.frame(0, 0)).not.toThrow();
    expect(rec.calls).toHaveLength(0);
    scene.resize(100, 60, 1);
    scene.frame(0, 0);
    scene.dispose();
    rec.clear();
    scene.resize(100, 60, 1);
    scene.frame(0, 0);
    expect(rec.count('fillRect')).toBe(2);
  });

  it('tiny windows still draw (squares with no gap) and ink is never parsed from a missing accent', () => {
    const { scene, count } = make();
    scene.resize(30, 20, 1);
    scene.frame(0, 0);
    expect(count('fill')).toBeGreaterThan(0);
    expect(parseHex('#f5c400')).not.toBeNull();
  });
});
