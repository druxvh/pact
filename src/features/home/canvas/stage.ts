import type { Place, SizeClass } from './model';

/** Cells → px, for the canvas as it is on screen. */
export type Geo = { cls: SizeClass; cols: number; cw: number; rh: number; gap: number };

export type Box = { left: number; top: number; width: number; height: number };
export function toPx(p: Place, g: Geo): Box {
  const left = Math.round(p.x * g.cw + g.gap / 2);
  const top = Math.round(p.y * g.rh + g.gap / 2);
  return {
    left,
    top,
    width: Math.max(8, Math.round((p.x + p.w) * g.cw - g.gap / 2) - left),
    height: Math.max(8, Math.round((p.y + p.h) * g.rh - g.gap / 2) - top),
  };
}

/** The canvas on the page right now, for the gallery (which is not inside it) to drop onto. */
export const stage: {
  el: HTMLElement | null;
  geo: Geo | null;
  scroller: HTMLElement | null;
  /** A pointer is down on something: the page must not scroll under it by itself. */
  held: boolean;
} = { el: null, geo: null, scroller: null, held: false };
