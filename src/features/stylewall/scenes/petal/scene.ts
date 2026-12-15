/**
 * Scene "Soft Garden" (Petal): a blush page with big, soft fields of pink, baby blue, lilac and cream that wander very slowly, and a few small
 * things — bubbles, hearts, sparkles — drifting up through them. Light is blush paper; dark is the same garden after dusk, in rose and plum.
 * Nothing in it is sharp-edged or loud: every field is a few percent from the page colour, and every little shape is a tint at about half
 * opacity, so the cards the page lays over it (and the words on them) stay the loudest thing on the screen.
 *
 * Technique. The fields are the cheap part: a handful of radial-gradient sprites (baked once, 64 px each) drawn at their moving positions into a
 * *tiny* buffer — one mesh pixel is 6 CSS pixels — which is then stretched over the canvas in a single smooth `drawImage`. The shapes are the
 * crisp part: each is drawn once, at the canvas's own resolution, into a small sprite (bubble, heart, sparkle: a few dozen distinct sprites
 * in all) and every frame is one `drawImage` each, placed by `field.ts` (pure: where, how bright, how tilted at time t). Nothing is allocated
 * in a frame, no gradient is created in a frame, and nothing is drawn outside it. The canvas has the viewport's CSS size times the device
 * pixel ratio, capped at about 2.6 megapixels, so the small shapes stay crisp on a retina screen without the stretch costing much.
 *
 * Light ↔ dark: both sets of sprites exist once the theme has flipped (the second is baked when it is first needed) and the ~½ s crossfade draws
 * the two at complementary opacities; in a steady state only one set is drawn.
 */
import { hexToRgb, mixRgb, rgbCss } from '../../colors';
import { makeCanvas, releaseCanvas } from '../../pixels';
import { clamp } from '../../rng';
import type { SceneFactory, SceneSize } from '../../types';
import { BLOBS, blobAt, type Item, type ItemKind, itemAt, makeItems, sizeBucket } from './field';
import { PETAL_DARK, PETAL_LIGHT, type PetalPalette, petalPalette } from './palette';

const TAU = Math.PI * 2;

/** The most canvas pixels the scene asks for (≈ 1.4× a 1440×900 screen, 1.6× a 1280×800 one): enough for crisp little shapes on a retina display. */
export const PETAL_MAX_PIXELS = 2_600_000;
/** CSS pixels per pixel of the mesh the fields are drawn into. */
export const MESH_DIV = 6;

export const petalScale = (vw: number, vh: number, dpr: number): number => clamp(Math.min(dpr, 2, Math.sqrt(PETAL_MAX_PIXELS / Math.max(1, vw * vh))), 0.75, 2);

export function petalSize(vw: number, vh: number, dpr: number): SceneSize {
  const k = petalScale(vw, vh, dpr);
  return { w: Math.max(8, Math.ceil(vw * k)), h: Math.max(8, Math.ceil(vh * k)), smooth: true };
}

const rgba = (hex: string, a: number): string => rgbCss(hexToRgb(hex), clamp(a, 0, 1));

/** A soft colour field: the colour at full strength in the middle, falling away smoothly to nothing (≈ a Gaussian), as a 64 px sprite. */
function bakeField(hex: string): HTMLCanvasElement {
  const c = makeCanvas(64, 64);
  const g = c.getContext('2d');
  if (!g) return c;
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  for (const [at, a] of [
    [0, 1],
    [0.2, 0.9],
    [0.4, 0.62],
    [0.6, 0.32],
    [0.8, 0.1],
    [1, 0],
  ] as const) {
    grad.addColorStop(at, rgba(hex, a));
  }
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  return c;
}

/** A plump heart, `s` wide, centred on the origin. */
function heartPath(g: CanvasRenderingContext2D, s: number) {
  g.beginPath();
  g.moveTo(0, 0.45 * s);
  g.bezierCurveTo(-0.15 * s, 0.3 * s, -0.5 * s, 0.1 * s, -0.5 * s, -0.15 * s);
  g.bezierCurveTo(-0.5 * s, -0.4 * s, -0.2 * s, -0.5 * s, 0, -0.28 * s);
  g.bezierCurveTo(0.2 * s, -0.5 * s, 0.5 * s, -0.4 * s, 0.5 * s, -0.15 * s);
  g.bezierCurveTo(0.5 * s, 0.1 * s, 0.15 * s, 0.3 * s, 0, 0.45 * s);
  g.closePath();
}

/** A four-point sparkle with softly curved sides, tip to tip `2r`, centred at (cx, cy). */
function sparklePath(g: CanvasRenderingContext2D, cx: number, cy: number, r: number) {
  const w = r * 0.2;
  g.moveTo(cx, cy - r);
  g.quadraticCurveTo(cx + w, cy - w, cx + r, cy);
  g.quadraticCurveTo(cx + w, cy + w, cx, cy + r);
  g.quadraticCurveTo(cx - w, cy + w, cx - r, cy);
  g.quadraticCurveTo(cx - w, cy - w, cx, cy - r);
  g.closePath();
}

/** One little shape drawn at `k` canvas pixels per CSS pixel, on a transparent square with a few pixels to spare. */
function bakeSprite(kind: ItemKind, tint: string, size: number, k: number, dark: boolean, pal: PetalPalette): HTMLCanvasElement {
  const pad = 3;
  const full = size + pad * 2;
  const c = makeCanvas(full * k, full * k);
  const g = c.getContext('2d');
  if (!g) return c;
  g.scale(k, k);
  g.translate(full / 2, full / 2);
  const r = size / 2;
  if (kind === 'bubble') {
    const grad = g.createRadialGradient(-r * 0.25, -r * 0.3, r * 0.1, 0, 0, r);
    grad.addColorStop(0, rgba('#ffffff', dark ? 0.1 : 0.6));
    grad.addColorStop(0.6, rgba(tint, pal.shape.bubbleBody * 0.45));
    grad.addColorStop(1, rgba(tint, pal.shape.bubbleBody));
    g.fillStyle = grad;
    g.beginPath();
    g.arc(0, 0, r, 0, TAU);
    g.fill();
    const lw = Math.max(1, r * 0.07);
    g.lineWidth = lw;
    g.strokeStyle = rgba(tint, pal.shape.bubbleRing);
    g.beginPath();
    g.arc(0, 0, r - lw / 2, 0, TAU);
    g.stroke();
    if (r >= 7) {
      // the glint: a short arc of light on the upper left, as a soap bubble has
      g.lineWidth = Math.max(1, r * 0.09);
      g.lineCap = 'round';
      g.strokeStyle = rgba('#ffffff', dark ? 0.8 : 0.95);
      g.beginPath();
      g.arc(0, 0, r * 0.7, Math.PI * 1.12, Math.PI * 1.4);
      g.stroke();
    }
  } else if (kind === 'heart') {
    heartPath(g, size);
    g.fillStyle = rgba(tint, pal.shape.heart);
    g.fill();
    g.lineWidth = 1;
    g.strokeStyle = rgba(tint, Math.min(1, pal.shape.heart + 0.3));
    g.stroke();
    g.fillStyle = rgba('#ffffff', dark ? 0.55 : 0.8);
    g.beginPath();
    g.ellipse(-size * 0.22, -size * 0.2, size * 0.085, size * 0.14, -0.6, 0, TAU);
    g.fill();
  } else {
    g.fillStyle = rgba(tint, pal.shape.star);
    g.beginPath();
    sparklePath(g, 0, 0, r);
    g.fill();
    // a small companion, as a sparkle usually has one
    g.fillStyle = rgba(tint, pal.shape.star * 0.7);
    g.beginPath();
    sparklePath(g, r * 0.78, -r * 0.7, r * 0.34);
    g.fill();
  }
  return c;
}

type Variant = {
  pal: PetalPalette;
  dark: boolean;
  fields: HTMLCanvasElement[];
  sprites: HTMLCanvasElement[];
};

export const create: SceneFactory = ({ ctx, options, seed }) => {
  let W = 0;
  let vw = 1280;
  let vh = 800;
  let k = 1;
  let items: Item[] = [];
  /** For each item, which baked sprite is its own (sprites are shared between items of one kind, tint and size bucket). */
  let spriteOf: number[] = [];
  let spriteKeys: Array<{ kind: ItemKind; tint: number; size: number }> = [];
  let mesh: HTMLCanvasElement | null = null;
  let meshCtx: CanvasRenderingContext2D | null = null;
  let light: Variant | null = null;
  let dark: Variant | null = null;
  let variantAccent = '';
  let baseKey = -1;
  let baseCss = '';
  let disposed = false;

  const releaseVariant = (v: Variant | null) => {
    if (!v) return;
    for (const c of v.fields) releaseCanvas(c);
    for (const c of v.sprites) releaseCanvas(c);
  };

  const build = (isDark: boolean): Variant => {
    const pal = petalPalette(isDark, options.accent);
    return {
      pal,
      dark: isDark,
      fields: pal.blob.map((hex) => bakeField(hex)),
      sprites: spriteKeys.map((s) => {
        const list = s.kind === 'bubble' ? pal.bubble : s.kind === 'heart' ? pal.heart : pal.star;
        return bakeSprite(s.kind, list[s.tint] as string, s.size, k, isDark, pal);
      }),
    };
  };

  /** The accent changed (or the sprites were dropped): what was baked from the old pinks is stale. */
  const dropVariants = () => {
    releaseVariant(light);
    releaseVariant(dark);
    light = dark = null;
    variantAccent = options.accent;
  };

  const ensure = (isDark: boolean): Variant => {
    if (variantAccent !== options.accent) dropVariants();
    if (isDark) {
      if (!dark) dark = build(true);
      return dark;
    }
    if (!light) light = build(false);
    return light;
  };

  /** After the first frame, bake the *other* theme while the browser is idle, so the first flip of light/dark costs no hitch (a still frame never needs it). */
  let idleHandle: number | null = null;
  const prebakeOther = () => {
    if (idleHandle !== null) return;
    const run = () => {
      idleHandle = null;
      if (disposed || W === 0) return;
      const wantDark = options.dark < 0.5;
      if (wantDark ? !dark : !light) ensure(wantDark);
    };
    const w = window as Window & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number };
    idleHandle = w.requestIdleCallback ? w.requestIdleCallback(run, { timeout: 2000 }) : window.setTimeout(run, 300);
  };

  const baseColour = (m: number): string => {
    const key = Math.round(m * 1000);
    if (key !== baseKey) {
      baseKey = key;
      baseCss = rgbCss(mixRgb(hexToRgb(PETAL_LIGHT.base), hexToRgb(PETAL_DARK.base), m));
    }
    return baseCss;
  };

  const drawMesh = (g: CanvasRenderingContext2D, mw: number, mh: number, t: number, m: number) => {
    g.globalAlpha = 1;
    g.fillStyle = baseColour(m);
    g.fillRect(0, 0, mw, mh);
    const l = m < 0.999 ? ensure(false) : null;
    const d = m > 0.001 ? ensure(true) : null;
    for (let i = 0; i < BLOBS.length; i++) {
      const b = blobAt(BLOBS[i] as (typeof BLOBS)[number], t, vw, vh, options.px, options.py);
      const x = b.x / MESH_DIV;
      const y = b.y / MESH_DIV;
      const r = b.r / MESH_DIV;
      if (l) {
        g.globalAlpha = (l.pal.blobAlpha[i] as number) * (1 - m);
        g.drawImage(l.fields[i] as HTMLCanvasElement, x - r, y - r, 2 * r, 2 * r);
      }
      if (d) {
        g.globalAlpha = (d.pal.blobAlpha[i] as number) * m;
        g.drawImage(d.fields[i] as HTMLCanvasElement, x - r, y - r, 2 * r, 2 * r);
      }
    }
    g.globalAlpha = 1;
  };

  const drawItems = (g: CanvasRenderingContext2D, v: Variant, t: number, weight: number) => {
    for (let i = 0; i < items.length; i++) {
      const it = items[i] as Item;
      const s = itemAt(it, t, vw, vh, options.px, options.py);
      const a = s.alpha * weight;
      if (a < 0.012) continue;
      const spr = v.sprites[spriteOf[i] as number] as HTMLCanvasElement;
      const half = spr.width / 2;
      g.globalAlpha = a;
      if (s.rot === 0 && s.scale === 1) {
        g.drawImage(spr, s.x * k - half, s.y * k - half);
      } else {
        const c = Math.cos(s.rot) * s.scale;
        const n = Math.sin(s.rot) * s.scale;
        g.setTransform(c, n, -n, c, s.x * k, s.y * k);
        g.drawImage(spr, -half, -half);
        g.setTransform(1, 0, 0, 1, 0, 0);
      }
    }
    g.globalAlpha = 1;
  };

  return {
    fps: 24,
    stillTime: 31,
    size(viewportW, viewportH, dpr) {
      // remembered for `resize`, which is told the canvas size but needs the CSS size the shapes are laid out in
      vw = Math.max(1, viewportW);
      vh = Math.max(1, viewportH);
      return petalSize(viewportW, viewportH, dpr);
    },
    resize(w) {
      W = w;
      k = W / vw;
      items = makeItems(vw, vh, seed);
      const keys = new Map<string, number>();
      spriteKeys = [];
      spriteOf = items.map((it) => {
        const size = sizeBucket(it.size);
        const id = `${it.kind}|${it.tint}|${size}`;
        let at = keys.get(id);
        if (at === undefined) {
          at = spriteKeys.length;
          keys.set(id, at);
          spriteKeys.push({ kind: it.kind, tint: it.tint, size });
        }
        return at;
      });
      dropVariants();
      releaseCanvas(mesh);
      mesh = makeCanvas(Math.ceil(vw / MESH_DIV) + 1, Math.ceil(vh / MESH_DIV) + 1);
      meshCtx = mesh.getContext('2d', { alpha: false });
    },
    frame(t) {
      if (disposed || W === 0 || !mesh || !meshCtx) return;
      const m = options.dark;
      drawMesh(meshCtx, mesh.width, mesh.height, t, m);
      ctx.globalAlpha = 1;
      ctx.imageSmoothingEnabled = true;
      // the whole mesh, stretched over the canvas (it covers a little more than the viewport; the extra falls off the edge)
      ctx.drawImage(mesh, 0, 0, mesh.width * MESH_DIV * k, mesh.height * MESH_DIV * k);
      if (m < 0.999) drawItems(ctx, ensure(false), t, 1 - m);
      if (m > 0.001) drawItems(ctx, ensure(true), t, m);
      if (!options.still) prebakeOther();
    },
    dispose() {
      disposed = true;
      if (idleHandle !== null) {
        const w = window as Window & { cancelIdleCallback?: (h: number) => void };
        if (w.cancelIdleCallback) w.cancelIdleCallback(idleHandle);
        else window.clearTimeout(idleHandle);
        idleHandle = null;
      }
      releaseVariant(light);
      releaseVariant(dark);
      releaseCanvas(mesh);
      light = dark = mesh = null;
      meshCtx = null;
    },
  };
};
