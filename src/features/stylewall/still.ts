/**
 * One finished frame of a scene as an image: what the Style picker cards and the plate chooser show. It is the *real* renderer's still
 * frame (not a drawing that could drift from it), made once per (scene, size, theme, plate, accent) and cached as a data URL.
 */
import { DEFAULT_SEED } from './engine';
import { loadScene } from './registry';
import type { SceneOptions, StillRequest } from './types';

/** A cached still, and — for a scene that shows the time of day (`stillRefresh`) — how long it stays true. */
type Entry = { p: Promise<string | null>; at: number; maxAge: number };
const cache = new Map<string, Entry>();
/** Most stills kept (every picture Settings shows at once, in both themes, is about half of this): dragging a colour wheel makes a new one per colour. */
const MAX_STILLS = 64;

const keyOf = (r: StillRequest) =>
  `${r.scene}|${r.w}x${r.h}|${r.dark ? 'd' : 'l'}|${r.plate ?? ''}|${r.accent ?? ''}|${r.tone ?? ''}|${r.t ?? ''}|${r.seed ?? ''}`;

export function renderStill(req: StillRequest): Promise<string | null> {
  const key = keyOf(req);
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < hit.maxAge) return hit.p;
  const entry: Entry = { p: Promise.resolve(null), at: Date.now(), maxAge: Number.POSITIVE_INFINITY };
  entry.p = draw(req, (ms) => {
    entry.maxAge = ms;
  })
    .catch(() => null)
    .then((url) => {
      if (url === null && cache.get(key) === entry) cache.delete(key); // didn't load: ask again next time
      return url;
    });
  cache.delete(key); // (re-drawn ones count as new)
  cache.set(key, entry);
  if (cache.size > MAX_STILLS) cache.delete(cache.keys().next().value as string);
  return entry.p;
}

/** Stills are drawn for a viewport at least this wide and then scaled down by the browser: a pixel scene needs room for its pixels, and a thumbnail that is *downscaled* stays crisp. */
const MIN_VIEWPORT = 480;

async function draw(req: StillRequest, onRefresh: (ms: number) => void): Promise<string | null> {
  const factory = await loadScene(req.scene);
  if (!factory) return null;
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d', { alpha: false });
  if (!ctx) return null;
  const options: SceneOptions = {
    dark: req.dark ? 1 : 0,
    accent: req.accent ?? '#3a3aff',
    plate: req.plate ?? '',
    tone: req.tone ?? '',
    still: true,
    px: 0,
    py: 0,
  };
  const scene = factory({ canvas, ctx, options, seed: req.seed ?? DEFAULT_SEED });
  if (scene.stillRefresh) onRefresh(scene.stillRefresh);
  try {
    const k = Math.max(1, MIN_VIEWPORT / Math.max(1, req.w));
    const size = scene.size(Math.round(req.w * k), Math.round(req.h * k), 1);
    canvas.width = Math.max(1, Math.round(size.w));
    canvas.height = Math.max(1, Math.round(size.h));
    scene.resize(canvas.width, canvas.height, 1);
    if (scene.ready) await scene.ready;
    scene.frame(req.t ?? scene.stillTime, 0);
    return canvas.toDataURL('image/webp', 0.9);
  } finally {
    scene.dispose();
  }
}

/** Forget cached stills (tests). */
export const clearStills = (): void => cache.clear();
