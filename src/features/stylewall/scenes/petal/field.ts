/**
 * Petal's layout and motion, as pure functions (no canvas): the six soft colour fields and the few small things that drift up the screen.
 * Everything is in CSS pixels of the viewport, so the scene looks the same on a laptop and on a retina phone (scene.ts scales it to the canvas).
 *
 * Motion is slow on purpose: a field takes a minute and a half to two minutes to go once round its path, and a bubble about a minute and a half to
 * rise the height of a laptop screen. A thing is placed by *distance risen* (`phase × span + speed × t`, wrapped), so a still frame (reduced motion)
 * is simply the same function at a fixed time, and nothing ever pops in or out: it fades in over the first tenth of its trip and out over the last fifth.
 */
import { clamp, mulberry32, smoothstep } from '../../rng';

export type Blob = {
  /** Centre as a fraction of the viewport. */
  x: number;
  y: number;
  /** Radius as a fraction of the longer side. */
  r: number;
  /** How far the centre wanders (fraction of the viewport) and how long one lap of each axis takes (s). */
  ax: number;
  ay: number;
  tx: number;
  ty: number;
  /** Where on its path it starts (radians). */
  ph: number;
  /** How strongly the pointer moves it (a nearer field moves more). */
  depth: number;
};

/** Pink, blue, lilac, cream, a blush in the middle, pink: colours are in palette.ts in this order. */
export const BLOBS: readonly Blob[] = [
  { x: 0.13, y: 0.17, r: 0.5, ax: 0.05, ay: 0.06, tx: 97, ty: 131, ph: 0.4, depth: 1 },
  { x: 0.9, y: 0.12, r: 0.46, ax: 0.06, ay: 0.05, tx: 113, ty: 89, ph: 2.1, depth: 0.7 },
  { x: 0.82, y: 0.88, r: 0.52, ax: 0.07, ay: 0.05, tx: 127, ty: 101, ph: 4.0, depth: 1.2 },
  { x: 0.1, y: 0.92, r: 0.42, ax: 0.05, ay: 0.06, tx: 83, ty: 137, ph: 5.2, depth: 0.9 },
  { x: 0.52, y: 0.5, r: 0.3, ax: 0.08, ay: 0.07, tx: 149, ty: 109, ph: 1.3, depth: 0.5 },
  { x: 0.52, y: 0.02, r: 0.36, ax: 0.07, ay: 0.03, tx: 107, ty: 79, ph: 3.3, depth: 0.6 },
];

/** Where a field is, in CSS px, at time `t` (s): its home plus a slow lap, and a small slide with the pointer. */
export function blobAt(b: Blob, t: number, vw: number, vh: number, px = 0, py = 0): { x: number; y: number; r: number } {
  const tau = Math.PI * 2;
  const reach = Math.max(vw, vh);
  return {
    x: (b.x + b.ax * Math.sin((tau * t) / b.tx + b.ph) - px * 0.012 * b.depth) * vw,
    y: (b.y + b.ay * Math.sin((tau * t) / b.ty + b.ph * 1.7) - py * 0.012 * b.depth) * vh,
    r: b.r * reach * (1 + 0.05 * Math.sin((tau * t) / (b.tx * 0.8) + b.ph)),
  };
}

export type ItemKind = 'bubble' | 'heart' | 'star';

export type Item = {
  kind: ItemKind;
  /** Index into the palette list for its kind. */
  tint: number;
  /** Diameter in CSS px (a sparkle's tip to tip). */
  size: number;
  /** Where across the screen it rises (fraction of the width). */
  x: number;
  /** Sideways sway (px) and the seconds one sway takes. */
  sway: number;
  swayT: number;
  /** Rises this many px a second. */
  speed: number;
  /** Where on its trip it starts (0…1). */
  phase: number;
  /** Greatest opacity (0…1). */
  alpha: number;
  /** A heart tilts this far each way (radians); a sparkle breathes in size and light every `twinkleT` seconds. */
  tilt: number;
  twinkleT: number;
  /** Random offset (radians) for the sway and the twinkle. */
  ph: number;
  /** How much the pointer moves it (px at the screen's edge). */
  depth: number;
};

/** The number of each kind for a viewport: the full set from about a laptop screen up, fewer on a phone so the screen stays calm. */
export function itemCounts(vw: number, vh: number): { bubble: number; heart: number; star: number } {
  const f = clamp((vw * vh) / (1440 * 900), 0.45, 1.25);
  return { bubble: Math.round(9 * f), heart: Math.round(6 * f), star: Math.round(6 * f) };
}

/** How often each colour of a kind is used (palette order): mostly the pink, a little of the others. */
const TINT_WEIGHTS: Readonly<Record<ItemKind, readonly number[]>> = {
  bubble: [0.45, 0.35, 0.2],
  heart: [0.55, 0.3, 0.15],
  star: [0.5, 0.3, 0.2],
};

/** The things that float, for a viewport and a seed: same inputs, same garden. Kept out of the middle of the screen, where the content sits. */
export function makeItems(vw: number, vh: number, seed: number): Item[] {
  const rnd = mulberry32((seed ^ 0x9e1a5) >>> 0);
  const n = itemCounts(vw, vh);
  const out: Item[] = [];
  const side = (): number => {
    // the outer 64 %, split between the two edges: nothing is born in the middle third
    const u = rnd();
    return u < 0.5 ? 0.02 + u * 0.6 : 0.98 - (u - 0.5) * 0.6;
  };
  const pickTint = (kind: ItemKind): number => {
    const w = TINT_WEIGHTS[kind];
    let u = rnd();
    for (let i = 0; i < w.length; i++) {
      u -= w[i] as number;
      if (u < 0) return i;
    }
    return w.length - 1;
  };
  const add = (kind: ItemKind, count: number, make: () => Partial<Item>) => {
    for (let i = 0; i < count; i++) {
      out.push({
        kind,
        tint: pickTint(kind),
        size: 16,
        x: side(),
        sway: 6 + rnd() * 12,
        swayT: 9 + rnd() * 9,
        speed: 8,
        phase: (i + rnd() * 0.8) / count,
        alpha: 0.7,
        tilt: 0,
        twinkleT: 4,
        ph: rnd() * Math.PI * 2,
        depth: 4 + rnd() * 8,
        ...make(),
      });
    }
  };
  add('bubble', n.bubble, () => ({ size: 12 + rnd() * rnd() * 46, speed: 6 + rnd() * 7, alpha: 0.55 + rnd() * 0.3 }));
  add('heart', n.heart, () => ({ size: 13 + rnd() * 14, speed: 5 + rnd() * 4, alpha: 0.55 + rnd() * 0.25, tilt: 0.12 + rnd() * 0.16, sway: 8 + rnd() * 12 }));
  add('star', n.star, () => ({ size: 11 + rnd() * 10, speed: 3 + rnd() * 3, alpha: 0.7 + rnd() * 0.25, twinkleT: 3 + rnd() * 3, sway: 3 + rnd() * 6 }));
  return out;
}

export type ItemState = { x: number; y: number; alpha: number; rot: number; scale: number };

/** A thing's place, opacity, tilt and size at time `t` (s). `margin` keeps it fully off-screen at both ends of its trip. */
export function itemAt(it: Item, t: number, vw: number, vh: number, px = 0, py = 0): ItemState {
  const tau = Math.PI * 2;
  const margin = it.size * 1.2 + 24;
  const span = vh + 2 * margin;
  const risen = (((it.phase * span + it.speed * t) % span) + span) % span;
  const p = risen / span;
  const fade = smoothstep(0, 0.1, p) * (1 - smoothstep(0.8, 1, p));
  const wave = Math.sin((tau * t) / it.swayT + it.ph);
  const twinkle = it.kind === 'star' ? 0.5 + 0.5 * Math.sin((tau * t) / it.twinkleT + it.ph) : 1;
  return {
    x: it.x * vw + it.sway * wave + px * it.depth,
    y: vh + margin - risen + py * it.depth * 0.5,
    alpha: it.alpha * fade * (it.kind === 'star' ? 0.35 + 0.65 * twinkle : 1),
    rot: it.kind === 'heart' ? it.tilt * Math.sin((tau * t) / (it.swayT * 1.3) + it.ph) : 0,
    scale: it.kind === 'star' ? 0.78 + 0.22 * twinkle : 1,
  };
}

/** Sizes are drawn from a few buckets, so a handful of baked sprites serves every item. */
export function sizeBucket(size: number): number {
  return Math.max(8, Math.round(size / 4) * 4);
}
