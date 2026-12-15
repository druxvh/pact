import { describe, expect, it } from 'vitest';
import {
  abandonsPageSwipe,
  beginDrag,
  DRAG_SLOP,
  type Drag,
  decideRelease,
  endDrag,
  FLICK_MIN_PX,
  FLICK_VELOCITY,
  moveDrag,
  OVERPULL,
  REVERSAL_PX,
  rubberBand,
  type Sample,
  SETTLE_MAX_PX,
  startsPageSwipe,
  velocityY,
  WHEEL_GESTURE_GAP_MS,
  WHEEL_OPEN_PX,
  type WheelGesture,
  type WheelInput,
  wheelPixels,
  wheelStep,
} from './sheetGesture';

const EXTENT = 500;

/** A hand: press at y=300 (closed: the handle is at the bottom) and move through `ys` at `dt` ms apart; the state after each move. */
function run(from: 'closed' | 'open', ys: number[], dt = 16, extent = EXTENT, p0?: number) {
  let t = 0;
  let drag: Drag = beginDrag({ from, extent, y: 300, t, p0 });
  let progress = p0 ?? (from === 'open' ? 1 : 0);
  for (const y of ys) {
    t += dt;
    const m = moveDrag(drag, y, t);
    drag = m.drag;
    progress = m.progress;
  }
  return { drag, progress, t, end: (y = ys.at(-1) ?? 300) => endDrag(drag, y, t + dt) };
}

describe('rubberBand', () => {
  it('is nothing for no pull, grows with diminishing returns, and never reaches its limit', () => {
    expect(rubberBand(0, 40)).toBe(0);
    expect(rubberBand(-5, 40)).toBe(0);
    expect(rubberBand(10, 0)).toBe(0);
    const a = rubberBand(20, 40);
    const b = rubberBand(40, 40);
    const c = rubberBand(400, 40);
    expect(a).toBeGreaterThan(0);
    expect(b - a).toBeLessThan(a); // each further pixel of pull gives less
    expect(c).toBeLessThan(40);
    expect(c).toBeGreaterThan(b);
  });
  it('follows the hand at about 60% to begin with', () => {
    expect(rubberBand(1, 40) / 1).toBeGreaterThan(0.55);
    expect(rubberBand(1, 40) / 1).toBeLessThan(0.65);
  });
});

describe('a hand on the handle (closed → open)', () => {
  it('does not move the sheet until the press has clearly become a drag', () => {
    const r = run('closed', [300 - 2, 300 - DRAG_SLOP]);
    expect(r.progress).toBe(0);
    expect(r.drag.peak).toBeLessThanOrEqual(DRAG_SLOP);
    expect(moveDrag(r.drag, 300 - DRAG_SLOP - 1, 50).engaged).toBe(true);
  });

  it('then follows the hand one to one, upward', () => {
    const r = run('closed', [300 - 106]); // 106 px up: 100 of them after the slop
    expect(r.progress).toBeCloseTo((106 - DRAG_SLOP) / EXTENT, 5);
    const more = run('closed', [300 - 256]);
    expect(more.progress - r.progress).toBeCloseTo(150 / EXTENT, 5);
  });

  it('stretches (rather than stops) when pulled past open, and a little when pushed down', () => {
    const past = run('closed', [300 - (EXTENT + 200)]);
    expect(past.progress).toBeGreaterThan(1);
    expect(past.progress).toBeLessThan(1 + OVERPULL.open / EXTENT);
    const down = run('closed', [300 + 200]);
    expect(down.progress).toBeLessThan(0);
    expect(down.progress).toBeGreaterThan(-OVERPULL.closed / EXTENT);
  });

  it('opens on a flick, even a short one', () => {
    // 60 px in 48 ms ≈ 1.25 px/ms
    const r = run('closed', [280, 260, 240], 16);
    expect(r.end().settle).toBe('open');
  });

  it('does not open on a twitch (fast but hardly anywhere)', () => {
    const r = run('closed', [296, 291, 286], 8); // ~2 px/ms but 14 px in all
    expect(r.end().settle).toBe('closed');
  });

  it('opens on a slow drag past the settle point, and returns from a slow drag that stopped short', () => {
    const far = run('closed', [300 - 170], 400);
    expect(far.end().settle).toBe('open');
    const short = run('closed', [300 - 80], 400);
    expect(short.end().settle).toBe('closed');
  });

  it('goes by speed at the end, not by the average: a hand that stopped before letting go is not flicking', () => {
    const samples: Sample[] = [
      { t: 0, y: 300 },
      { t: 16, y: 200 },
      { t: 32, y: 100 }, // fast…
    ];
    expect(velocityY(samples, 40)).toBeLessThan(-FLICK_VELOCITY);
    expect(velocityY(samples, 500)).toBe(0); // …then it rested for 450 ms
  });

  it('cancels when the hand turns back before letting go', () => {
    // 200 px up (past the settle point), then 60 px back down, slowly
    let r = run('closed', [100], 100);
    const back = moveDrag(r.drag, 160, r.t + 400);
    const end = endDrag(back.drag, 160, r.t + 800);
    expect(back.drag.peakShare).toBeGreaterThan(back.progress);
    expect(end.settle).toBe('closed');
    // the same hand letting go at the top would have opened
    r = run('closed', [100], 100);
    expect(r.end().settle).toBe('open');
  });

  it('cancels on a flick back down even from far up', () => {
    const r = run('closed', [150, 100], 100);
    const m = moveDrag(r.drag, 130, r.t + 16);
    const m2 = moveDrag(m.drag, 170, r.t + 32);
    expect(endDrag(m2.drag, 170, r.t + 40).settle).toBe('closed');
  });

  it('a press that never moved is not a drag at all (it is a click)', () => {
    const r = run('closed', [300, 299]);
    const e = r.end(299);
    expect(e.engaged).toBe(false);
    expect(e.settle).toBe('closed');
  });
});

describe('a hand on the header (open → closed)', () => {
  it('follows the hand down, one to one', () => {
    const r = run('open', [300 + 106]);
    expect(r.progress).toBeCloseTo(1 - (106 - DRAG_SLOP) / EXTENT, 5);
  });
  it('stretches when pulled up past open', () => {
    const r = run('open', [300 - 300]);
    expect(r.progress).toBeGreaterThan(1);
    expect(r.progress).toBeLessThan(1 + OVERPULL.open / EXTENT);
  });
  it('closes on a flick down or a long slow drag, and springs back from a short slow one', () => {
    expect(run('open', [320, 340, 360], 16).end().settle).toBe('closed');
    expect(run('open', [300 + 200], 400).end().settle).toBe('closed');
    expect(run('open', [300 + 60], 400).end().settle).toBe('open');
  });
  it('a flick up (back toward open) never closes it', () => {
    const r = run('open', [330, 330 - 80], 16);
    expect(r.end().settle).toBe('open');
  });
  it('can be picked up in flight: the sheet starts from where it was', () => {
    const r = run('open', [300 + 100], 16, EXTENT, 0.6);
    expect(r.progress).toBeCloseTo(0.6 - (100 - DRAG_SLOP) / EXTENT, 5);
  });
});

describe('decideRelease', () => {
  const base = { from: 'closed', toward: 0.5, peak: 0.5, velocity: 0, extent: EXTENT } as const;
  it('an untouched drag stays', () => {
    expect(decideRelease({ ...base, toward: 0, peak: 0 })).toBe('closed');
  });
  it('speed beats position, both ways', () => {
    expect(decideRelease({ ...base, toward: 0.06, peak: 0.06, velocity: FLICK_VELOCITY })).toBe('open'); // 30 px ≥ the flick minimum
    expect(decideRelease({ ...base, toward: 0.9, peak: 0.9, velocity: -FLICK_VELOCITY })).toBe('closed');
  });
  it('a flick has to have travelled', () => {
    const px = FLICK_MIN_PX - 1;
    expect(decideRelease({ ...base, toward: px / EXTENT, peak: px / EXTENT, velocity: 2 })).toBe('closed');
  });
  it('settles on the other side at 30% of the way…', () => {
    const short = 300; // 30% of it is 90 px
    expect(decideRelease({ ...base, extent: short, toward: 87 / short, peak: 87 / short })).toBe('closed');
    expect(decideRelease({ ...base, extent: short, toward: 90 / short, peak: 90 / short })).toBe('open');
  });
  it('…but never asks for more than 140 px, however tall the sheet', () => {
    const tall = 1400;
    expect(decideRelease({ ...base, extent: tall, toward: (SETTLE_MAX_PX - 2) / tall, peak: (SETTLE_MAX_PX - 2) / tall })).toBe('closed');
    expect(decideRelease({ ...base, extent: tall, toward: SETTLE_MAX_PX / tall, peak: SETTLE_MAX_PX / tall })).toBe('open');
  });
  it('a pull-back of REVERSAL_PX from the farthest point is a change of mind', () => {
    const px = (n: number) => n / EXTENT;
    expect(decideRelease({ ...base, toward: 0.6 - px(REVERSAL_PX + 1), peak: 0.6 })).toBe('closed'); // far enough to open, but it came back
    expect(decideRelease({ ...base, toward: 0.6 - px(REVERSAL_PX - 1), peak: 0.6 })).toBe('open');
  });
  it('is symmetric from the open side', () => {
    expect(decideRelease({ ...base, from: 'open', toward: 0.5, peak: 0.5 })).toBe('closed');
    expect(decideRelease({ ...base, from: 'open', toward: 0.1, peak: 0.1 })).toBe('open');
    expect(decideRelease({ ...base, from: 'open', toward: 0.1, peak: 0.1, velocity: 1 })).toBe('closed');
  });
});

describe('velocityY', () => {
  it('is the speed over the last 100 ms, down positive', () => {
    const s: Sample[] = [
      { t: 0, y: 0 },
      { t: 50, y: 5 },
      { t: 100, y: 55 },
      { t: 150, y: 105 },
    ];
    expect(velocityY(s, 150)).toBeCloseTo(1, 5); // 100 px in 100 ms; the first sample is older than the window
  });
  it('is nothing with too little to go on', () => {
    expect(velocityY([], 0)).toBe(0);
    expect(velocityY([{ t: 0, y: 0 }], 0)).toBe(0);
    expect(
      velocityY(
        [
          { t: 0, y: 0 },
          { t: 3, y: 90 },
        ],
        3,
      ),
    ).toBe(0); // 3 ms apart is noise
  });
});

describe('wheelStep', () => {
  const at = (t: number, over: Partial<WheelInput> = {}): WheelInput => ({ t, deltaY: 30, deltaMode: 0, ctrl: false, atEnd: true, scrollTop: 100, ...over });
  const feed = (events: WheelInput[]) => {
    let g: WheelGesture | null = null;
    const opened: number[] = [];
    events.forEach((e, i) => {
      const r = wheelStep(g, e);
      g = r.gesture;
      if (r.open) opened.push(i);
    });
    return opened;
  };

  it('opens on a deliberate push at the end, once', () => {
    expect(feed([at(0), at(16), at(32), at(48), at(64), at(80)])).toEqual([1]); // 30+30 ≥ 56 on the second event; the rest of the gesture adds nothing
    expect(WHEEL_OPEN_PX).toBe(56);
  });
  it('opens on one notch of a mouse wheel', () => {
    expect(feed([at(0, { deltaY: 100 })])).toEqual([0]);
  });
  it('does not open on a nudge', () => {
    expect(feed([at(0, { deltaY: 10 }), at(30, { deltaY: 10 }), at(60, { deltaY: 10 })])).toEqual([]);
  });
  it('does not open while the page can still scroll — nor on the tail of a scroll that reached the end', () => {
    expect(feed([at(0, { atEnd: false }), at(16, { atEnd: false }), at(32, { atEnd: false })])).toEqual([]);
    // a scroll that arrives at the end part-way through: the gesture began away from it
    expect(feed([at(0, { atEnd: false, scrollTop: 40 }), at(16, { scrollTop: 100 }), at(32, { scrollTop: 100 }), at(48, { scrollTop: 100 })])).toEqual([]);
  });
  it('does not open when the page moved during the gesture, even if it started at the end', () => {
    expect(feed([at(0, { deltaY: 20 }), at(16, { deltaY: 20, scrollTop: 130 }), at(32, { deltaY: 100, scrollTop: 160 })])).toEqual([]);
  });
  it('a new gesture after a pause counts again', () => {
    const later = 16 + WHEEL_GESTURE_GAP_MS + 1;
    expect(feed([at(0), at(16), at(later), at(later + 16)])).toEqual([1, 3]);
  });
  it('ignores scrolling up, a turn back, and a pinch', () => {
    expect(feed([at(0, { deltaY: -100 }), at(16, { deltaY: 100 })])).toEqual([]);
    expect(feed([at(0, { deltaY: 20 }), at(16, { deltaY: -20 }), at(32, { deltaY: 100 })])).toEqual([]);
    expect(feed([at(0, { deltaY: 100, ctrl: true })])).toEqual([]);
  });
  it('understands wheels that report lines and pages', () => {
    expect(wheelPixels(3, 1)).toBe(48);
    expect(wheelPixels(1, 2)).toBe(400);
    expect(feed([at(0, { deltaY: 4, deltaMode: 1 })])).toEqual([0]);
  });
});

describe('a finger on the page', () => {
  it('a swipe up is up, past the slop, and mostly vertical', () => {
    expect(startsPageSwipe(0, -(DRAG_SLOP + 1))).toBe(true);
    expect(startsPageSwipe(0, -DRAG_SLOP)).toBe(false);
    expect(startsPageSwipe(0, 30)).toBe(false); // down is not it
    expect(startsPageSwipe(30, -32)).toBe(false); // diagonal, more sideways than up
    expect(startsPageSwipe(10, -40)).toBe(true);
  });
  it('gives up on a swipe that went sideways first', () => {
    expect(abandonsPageSwipe(30, -4)).toBe(true);
    expect(abandonsPageSwipe(4, -30)).toBe(false);
    expect(abandonsPageSwipe(0, 0)).toBe(false);
  });
});
