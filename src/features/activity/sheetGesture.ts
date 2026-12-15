/**
 * How the Activity sheet answers a hand. Pure functions only — no DOM, no React, no clock — so the feel can be tested to the pixel:
 *
 *   - `progressAt` — where the sheet is while a pointer holds it: 1:1 with the pointer once the press has clearly become a drag (a few
 *     pixels of slop first), and a rubber band past either end, so pulling too far feels like stretching rather than hitting a wall;
 *   - `endDrag` / `decideRelease` — where it settles when let go: a flick decides by speed, a slow drag by how far it got, and a drag that
 *     was pulled back before letting go is a change of mind (cancelled);
 *   - `wheelStep` — the scroll wheel (or a trackpad) at the end of Home: opens it once, on a deliberate push, never on the tail of a scroll
 *     that merely reached the end;
 *   - `startsPageSwipe` — a finger on the page itself: an upward, mostly vertical move.
 *
 * "Progress" is how open the sheet is: 0 closed, 1 open (a little past either while the band stretches). Up is open.
 */

export type SheetSide = 'closed' | 'open';

/** px a press must move before it is a drag at all (below it, it is a click) — also taken off the sheet's movement, so it starts from rest. */
export const DRAG_SLOP = 6;
/** px/ms toward the other side that counts as a flick (0.5 px/ms = 500 px/s). */
export const FLICK_VELOCITY = 0.5;
/** A flick must also have travelled this far (px): a twitch of the wrist is not a decision. */
export const FLICK_MIN_PX = 24;
/** Without a flick: the share of the way (and at most `SETTLE_MAX_PX`) a drag must get to settle on the other side. */
export const SETTLE_SHARE = 0.3;
export const SETTLE_MAX_PX = 140;
/** Pulling back this far (px) from the farthest point reached, before letting go, cancels the drag. */
export const REVERSAL_PX = 32;
/** How far (px) the sheet may be pulled past each end, at most — the rubber band's reach. */
export const OVERPULL = { open: 36, closed: 12 } as const;
/** Speed is measured over this much of the end of the drag (ms); a hand that rested longer than `STOPPED_MS` before letting go has none. */
export const VELOCITY_WINDOW_MS = 100;
export const STOPPED_MS = 90;

const clamp01 = (n: number): number => Math.min(1, Math.max(0, n));

/** Stretch: `over` px of pull beyond an end becomes at most `limit` px of movement, with diminishing returns (a little over 60% at the start). */
export function rubberBand(over: number, limit: number): number {
  if (!(over > 0) || !(limit > 0)) return 0;
  return limit * (1 - 1 / (over / (limit * 1.6) + 1));
}

/** Where the sheet is (in px of openness) for a pointer that has moved `dy` px (screen coordinates, down positive) from a sheet that was `p0` open. */
function opennessPx(p0: number, extent: number, dy: number): number {
  const effective = Math.sign(dy) * Math.max(0, Math.abs(dy) - DRAG_SLOP);
  const px = p0 * extent - effective;
  if (px < 0) return -rubberBand(-px, OVERPULL.closed);
  if (px > extent) return extent + rubberBand(px - extent, OVERPULL.open);
  return px;
}

export type Sample = { t: number; y: number };

export type Drag = {
  /** The side the hand picked the sheet up from. */
  from: SheetSide;
  /** px between closed and open (the sheet's height). */
  extent: number;
  /** How open it was when picked up: 0 or 1, or in between when it was grabbed in flight. */
  p0: number;
  /** The pointer's y when picked up. */
  y0: number;
  /** The last moments of the pointer (for its speed). */
  samples: readonly Sample[];
  /** The farthest the pointer got toward the other side, in px (negative-free: 0 until it moves that way). */
  peak: number;
  /** The farthest the sheet got toward the other side, as a share of the way (0…1). */
  peakShare: number;
};

export function beginDrag(o: { from: SheetSide; extent: number; y: number; t: number; p0?: number }): Drag {
  return { from: o.from, extent: o.extent, p0: o.p0 ?? (o.from === 'open' ? 1 : 0), y0: o.y, samples: [{ t: o.t, y: o.y }], peak: 0, peakShare: 0 };
}

/** The pointer moved to `y`: the new drag state, how open the sheet should be now, and whether the press has become a drag. */
export function moveDrag(d: Drag, y: number, t: number): { drag: Drag; progress: number; engaged: boolean } {
  const samples = [...d.samples.filter((s) => t - s.t <= VELOCITY_WINDOW_MS * 2), { t, y }];
  const px = opennessPx(d.p0, d.extent, y - d.y0);
  const progress = d.extent > 0 ? px / d.extent : d.p0;
  const toward = d.from === 'closed' ? d.y0 - y : y - d.y0;
  const share = d.from === 'closed' ? clamp01(progress) : 1 - clamp01(progress);
  const next: Drag = { ...d, samples, peak: Math.max(d.peak, toward), peakShare: Math.max(d.peakShare, share) };
  return { drag: next, progress, engaged: next.peak > DRAG_SLOP };
}

/** The pointer's speed over the last moments, in px/ms with screen coordinates (down positive); 0 when it had stopped. */
export function velocityY(samples: readonly Sample[], releasedAt: number): number {
  const last = samples.at(-1);
  if (!last || releasedAt - last.t > STOPPED_MS) return 0;
  let first = last;
  for (let i = samples.length - 2; i >= 0; i--) {
    const s = samples[i];
    if (!s || last.t - s.t > VELOCITY_WINDOW_MS) break;
    first = s;
  }
  const dt = last.t - first.t;
  return dt < 8 ? 0 : (last.y - first.y) / dt;
}

export type Release = {
  from: SheetSide;
  /** How far toward the other side it got, as a share (0…1), at the moment of letting go. */
  toward: number;
  /** The farthest it got, same units. */
  peak: number;
  /** px/ms toward the other side (negative = coming back). */
  velocity: number;
  extent: number;
};

/** Where the sheet settles. A flick goes by its speed, otherwise by how far it got; pulling back before letting go cancels. */
export function decideRelease(r: Release): SheetSide {
  const other: SheetSide = r.from === 'closed' ? 'open' : 'closed';
  if (r.peak <= 0) return r.from;
  const px = r.toward * r.extent;
  if (r.velocity >= FLICK_VELOCITY && px >= FLICK_MIN_PX) return other;
  if (r.velocity <= -FLICK_VELOCITY) return r.from;
  if ((r.peak - r.toward) * r.extent >= REVERSAL_PX) return r.from;
  return px >= Math.min(r.extent * SETTLE_SHARE, SETTLE_MAX_PX) ? other : r.from;
}

/** The hand let go at `y`: where to settle, how fast the hand was going (px/ms toward the other side), and whether this was a drag at all (else a click). */
export function endDrag(d: Drag, y: number, t: number): { settle: SheetSide; velocity: number; progress: number; engaged: boolean } {
  const moved = moveDrag(d, y, t);
  const engaged = moved.engaged;
  const vy = velocityY(moved.drag.samples, t);
  const velocity = d.from === 'closed' ? -vy : vy;
  const progress = moved.progress;
  const toward = d.from === 'closed' ? clamp01(progress) : 1 - clamp01(progress);
  const settle = engaged ? decideRelease({ from: d.from, toward, peak: moved.drag.peakShare, velocity, extent: d.extent }) : d.from;
  return { settle, velocity, progress, engaged };
}

// ── the scroll wheel, at the end of Home ──────────────────────────────────────────────────────────────────────────────────────

/** Wheel events closer together than this (ms) are one gesture; a trackpad's momentum tail is part of the gesture that started it. */
export const WHEEL_GESTURE_GAP_MS = 180;
/** A push of this many px (a notch of a mouse wheel is ~100) opens it. */
export const WHEEL_OPEN_PX = 56;

export type WheelGesture = { at: number; sum: number; skip: boolean; fired: boolean; top: number };
export type WheelInput = { t: number; deltaY: number; deltaMode: number; ctrl: boolean; atEnd: boolean; scrollTop: number };

/** A wheel delta in px (some mice report lines or pages). */
export const wheelPixels = (deltaY: number, deltaMode: number): number => (deltaMode === 1 ? deltaY * 16 : deltaMode === 2 ? deltaY * 400 : deltaY);

/**
 * Feed it every wheel event over Home; it says when to open. A gesture only counts if it STARTED with Home already at its end — scrolling
 * down to the end and carrying on (momentum) is still that scroll — and it must keep going down: a turn back, a pinch (ctrl) or the page
 * moving under it means the hand is scrolling, not opening.
 */
export function wheelStep(prev: WheelGesture | null, e: WheelInput): { gesture: WheelGesture; open: boolean } {
  const dy = wheelPixels(e.deltaY, e.deltaMode);
  let g: WheelGesture;
  if (!prev || e.t - prev.at > WHEEL_GESTURE_GAP_MS) {
    g = { at: e.t, sum: 0, skip: e.ctrl || !e.atEnd || dy <= 0, fired: false, top: e.scrollTop };
  } else {
    g = { ...prev, at: e.t, skip: prev.skip || e.ctrl || dy < 0 || e.scrollTop !== prev.top };
  }
  if (g.skip || g.fired) return { gesture: g, open: false };
  const sum = g.sum + Math.max(0, dy);
  return sum >= WHEEL_OPEN_PX ? { gesture: { ...g, sum, fired: true }, open: true } : { gesture: { ...g, sum }, open: false };
}

// ── a finger on the page ──────────────────────────────────────────────────────────────────────────────────────────────────────

/** Has a finger on the page started a swipe UP (not a scroll sideways, not a tap)? `dx`, `dy` are from where it touched down. */
export function startsPageSwipe(dx: number, dy: number): boolean {
  return -dy > DRAG_SLOP && Math.abs(dy) > Math.abs(dx) * 1.25;
}

/** Has a finger given up on a swipe up — gone clearly sideways instead? (Before it began: then it is left to the page.) */
export function abandonsPageSwipe(dx: number, dy: number): boolean {
  return Math.abs(dx) > DRAG_SLOP * 2 && Math.abs(dx) > Math.abs(dy) * 1.25;
}
