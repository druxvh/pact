/**
 * Where a floating card goes, as pure arithmetic: next to the thing it belongs to, on the preferred side if there is room for it and on the
 * opposite side if there is not, slid along that side so it never leaves the window. (No DOM in here — the component measures, this decides.)
 */

export type Side = 'top' | 'right' | 'bottom' | 'left';
export type Align = 'start' | 'center' | 'end';

/** A box in viewport coordinates (what `getBoundingClientRect()` gives, reduced to what we use). */
export type Box = { left: number; top: number; width: number; height: number };

export type Placement = {
  /** Top-left corner of the card, viewport coordinates. */
  x: number;
  y: number;
  /** The side it ended up on (it flips when the preferred side has no room). */
  side: Side;
  /** The most the card may take, so a tall one scrolls inside itself instead of leaving the window. */
  maxWidth: number;
  maxHeight: number;
};

const OPPOSITE: Record<Side, Side> = { top: 'bottom', bottom: 'top', left: 'right', right: 'left' };

/** Room on a side of the anchor, between the anchor (plus the gap) and the window's padded edge. */
function room(anchor: Box, viewport: { width: number; height: number }, side: Side, gap: number, pad: number): number {
  switch (side) {
    case 'top':
      return anchor.top - gap - pad;
    case 'bottom':
      return viewport.height - (anchor.top + anchor.height) - gap - pad;
    case 'left':
      return anchor.left - gap - pad;
    case 'right':
      return viewport.width - (anchor.left + anchor.width) - gap - pad;
  }
}

const clamp = (v: number, min: number, max: number) => Math.min(Math.max(v, min), Math.max(min, max));

export function computePlacement(
  anchor: Box,
  size: { width: number; height: number },
  viewport: { width: number; height: number },
  {
    side = 'right',
    align = 'start',
    gap = 8,
    pad = 12,
    fallback,
    fallbackGap = gap,
  }: {
    side?: Side;
    align?: Align;
    gap?: number;
    pad?: number;
    /** Where to go, before the opposite side, when the preferred side has no room — the first of them (in order) where it fits. */
    fallback?: Side | readonly Side[];
    /** The gap to use on the fallback side (a layer that covers its anchor on one side sits beside it on another). */
    fallbackGap?: number;
  } = {},
): Placement {
  const need = (s: Side) => (s === 'top' || s === 'bottom' ? size.height : size.width);
  let chosen = side;
  let g = gap;
  if (room(anchor, viewport, side, gap, pad) < need(side)) {
    const instead = (fallback === undefined ? [] : Array.isArray(fallback) ? fallback : [fallback]).find(
      (s: Side) => s !== side && room(anchor, viewport, s, fallbackGap, pad) >= need(s),
    );
    if (instead) {
      chosen = instead;
      g = fallbackGap;
    } else {
      const other = OPPOSITE[side];
      // flip only when the other side is genuinely better; when neither fits, the roomier one wins (the card then scrolls inside itself)
      if (room(anchor, viewport, other, gap, pad) > room(anchor, viewport, side, gap, pad)) chosen = other;
    }
  }

  // beside the anchor the card may use the whole window height; above or below it, only the room it has there
  const vertical = chosen === 'top' || chosen === 'bottom';
  const maxWidth = Math.max(0, vertical ? viewport.width - pad * 2 : room(anchor, viewport, chosen, g, pad));
  const maxHeight = Math.max(0, vertical ? room(anchor, viewport, chosen, g, pad) : viewport.height - pad * 2);
  // the card may be taller than the room (it will be capped): size it as it will really be
  const w = Math.min(size.width, maxWidth);
  const h = Math.min(size.height, maxHeight);

  let x: number;
  let y: number;
  if (vertical) {
    y = chosen === 'top' ? anchor.top - g - h : anchor.top + anchor.height + g;
    x = align === 'start' ? anchor.left : align === 'end' ? anchor.left + anchor.width - w : anchor.left + anchor.width / 2 - w / 2;
  } else {
    x = chosen === 'left' ? anchor.left - g - w : anchor.left + anchor.width + g;
    y = align === 'start' ? anchor.top : align === 'end' ? anchor.top + anchor.height - h : anchor.top + anchor.height / 2 - h / 2;
  }
  x = clamp(x, pad, viewport.width - pad - w);
  y = clamp(y, pad, viewport.height - pad - h);
  return { x: Math.round(x), y: Math.round(y), side: chosen, maxWidth, maxHeight };
}
