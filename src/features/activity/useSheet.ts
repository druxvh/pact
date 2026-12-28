import { type AnimationPlaybackControls, animate, MotionGlobalConfig, type MotionValue, useMotionValue } from 'motion/react';
import { useCallback, useEffect, useMemo, useReducer, useRef } from 'react';
import { spring } from '@/lib/motion';
import { beginDrag, type Drag, endDrag, moveDrag, type SheetSide } from './sheetGesture';
import { CLOSED, type SheetState, sheetReducer, wantsOpen } from './sheetMachine';

/** Opening is the page's `soft` spring (≈ 300 ms to rest); closing is a touch quicker, since a person who is leaving is not waiting for it. */
const OPEN_SPRING = spring.soft;
const CLOSE_SPRING = { type: 'spring', stiffness: 340, damping: 34 } as const;
/** With reduced motion nothing travels: the sheet and the handle crossfade. */
const FADE = { duration: 0.16, ease: 'easeOut' } as const;

const clamp01 = (n: number): number => Math.min(1, Math.max(0, n));

export type SheetDrag = {
  /** A finger or pointer went down on the sheet (or the handle). It is only a drag once it has moved a few pixels. */
  begin(from: SheetSide, y: number, t: number): void;
  /** It moved. */
  move(y: number, t: number): void;
  /** It let go. Returns true when it was a drag (so the click that follows should be ignored), false when it was a plain press. */
  end(y: number, t: number): boolean;
  /** It was taken away (the system took the pointer): settle back where it was. */
  cancel(): void;
  /** True between the first drag movement and the letting go. */
  active(): boolean;
};

export type Sheet = {
  state: SheetState;
  /** How open it is: 0 closed … 1 open (the sheet and the handle are drawn from this, without re-rendering React). */
  progress: MotionValue<number>;
  open(): void;
  close(): void;
  toggle(): void;
  drag: SheetDrag;
};

/**
 * The Activity sheet's behaviour: the state machine (`sheetMachine.ts`) and one number, `progress`, that springs between 0 and 1. A hand
 * (`drag`) sets `progress` directly — 1:1 with the pointer, with the rubber band of `sheetGesture.ts` — and on letting go the same number
 * springs to wherever `endDrag` decided, carrying the speed of the hand; a click, a key or the wheel simply springs it. With reduced motion
 * it crossfades instead and a drag does nothing (a click still works).
 *
 * `extent` is how far (px) the sheet travels between closed and open, i.e. its height; read when a hand picks it up.
 */
export function useSheet({ extent, motionOff }: { extent: () => number; motionOff: boolean }): Sheet {
  const [state, dispatch] = useReducer(sheetReducer, CLOSED);
  const progress = useMotionValue(0);
  const stateRef = useRef(state);
  stateRef.current = state;
  const motionOffRef = useRef(motionOff);
  motionOffRef.current = motionOff;
  const extentRef = useRef(extent);
  extentRef.current = extent;
  const playing = useRef<AnimationPlaybackControls | null>(null);
  /** The hand that holds the sheet right now, if any (see `drag` below). */
  const held = useRef<{ drag: Drag; engaged: boolean } | null>(null);

  const settle = useCallback(
    (to: SheetSide, vy = 0) => {
      playing.current?.stop();
      const end = to === 'open' ? 1 : 0;
      if (MotionGlobalConfig.skipAnimations) {
        // Motion has been asked for no animation at all (tests do, so that nothing waits on a frame): arrive at once.
        playing.current = null;
        progress.set(end);
        dispatch({ type: 'settled' });
        return;
      }
      const height = extentRef.current();
      const controls = motionOffRef.current
        ? animate(progress, end, FADE)
        : animate(progress, end, {
            ...(to === 'open' ? OPEN_SPRING : CLOSE_SPRING),
            // a hand going up (negative y) carries the sheet toward open: px/ms of the hand, as progress per second
            velocity: height > 0 ? (-vy * 1000) / height : 0,
            restDelta: 0.0005,
            restSpeed: 0.02,
          });
      playing.current = controls;
      void controls.then(() => {
        if (playing.current !== controls) return; // a newer movement took over
        progress.set(end);
        dispatch({ type: 'settled' });
      });
    },
    [progress],
  );

  // A key or a click that says where the sheet goes while a hand is still holding it (A pressed mid-drag) wins: the hand is let go of, so
  // its release can't send the sheet the other way afterwards — that would leave the machine saying "open" over a sheet drawn closed (or the reverse).
  const open = useCallback(() => {
    if (stateRef.current.phase === 'opening' || stateRef.current.phase === 'open') return;
    held.current = null;
    dispatch({ type: 'open' });
    settle('open');
  }, [settle]);

  const close = useCallback(() => {
    if (stateRef.current.phase === 'closed' || stateRef.current.phase === 'closing') return;
    held.current = null;
    dispatch({ type: 'close' });
    settle('closed');
  }, [settle]);

  const toggle = useCallback(() => (wantsOpen(stateRef.current) ? close() : open()), [open, close]);

  // ── a hand ──

  const drag = useMemo<SheetDrag>(
    () => ({
      begin(from, y, t) {
        if (motionOffRef.current || held.current?.engaged) return; // (a second finger while one is already pulling: the sheet is taken)
        const height = extentRef.current();
        if (!(height > 0)) return;
        // picked up where it is (in flight, it may be neither closed nor open)
        const p0 = stateRef.current.phase === 'closed' ? 0 : clamp01(progress.get());
        held.current = { drag: beginDrag({ from, extent: height, y, t, p0 }), engaged: false };
      },
      move(y, t) {
        const h = held.current;
        if (!h) return;
        const r = moveDrag(h.drag, y, t);
        h.drag = r.drag;
        if (!r.engaged) return;
        if (!h.engaged) {
          h.engaged = true;
          playing.current?.stop();
          dispatch({ type: 'dragStart', from: h.drag.from });
        }
        progress.set(r.progress);
      },
      end(y, t) {
        const h = held.current;
        held.current = null;
        if (!h) return false;
        const r = endDrag(h.drag, y, t);
        if (!h.engaged) return false;
        dispatch({ type: 'dragEnd', settle: r.settle });
        // (the hand's speed back in screen terms — down positive — for the spring)
        settle(r.settle, h.drag.from === 'closed' ? -r.velocity : r.velocity);
        return true;
      },
      cancel() {
        const h = held.current;
        held.current = null;
        if (!h?.engaged) return;
        dispatch({ type: 'dragEnd', settle: h.drag.from });
        settle(h.drag.from);
      },
      active: () => held.current?.engaged === true,
    }),
    [progress, settle],
  );

  useEffect(
    () => () => {
      playing.current?.stop();
      held.current = null;
    },
    [],
  );

  return { state, progress, open, close, toggle, drag };
}
