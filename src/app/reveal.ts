/**
 * Auto-hiding chrome (the rail, the top bar): when it is on screen and when it goes away again — the whole rule, with no DOM
 * and no React in it, so every case is a unit test with fake timers. `autoHide.tsx` feeds it the pointer, focus and popups.
 *
 *   - Off (the setting is off, or the window can't use it): always shown.
 *   - On: hidden. The pointer resting in the thin hot zone at the window's edge shows it after a moment (`REVEAL_DELAY_MS`) — long
 *     enough that sweeping the pointer up to the browser's tabs doesn't make the bar flash. The pointer over the chrome itself,
 *     keyboard focus inside it, a popup opened from it (the bell, the account menu) or a tour step pointing at it hold it open
 *     at once. When the last hold is released it goes away `HIDE_DELAY_MS` later, so crossing the gap between the zone and the
 *     chrome, or a pointer that slips off for a moment, never makes it flicker.
 *   - Switching it on hides the chrome at once (nothing is holding it open), unless something is.
 */

/** Why the chrome is (or is about to be) shown. `zone` waits for the reveal delay; every other hold shows it immediately. */
export type Hold = 'zone' | 'chrome' | 'focus' | 'popup' | 'tour';

/** How long the pointer must rest in the hot zone before the chrome slides out. */
export const REVEAL_DELAY_MS = 100;
/** How long after the last hold is released the chrome waits before sliding away. */
export const HIDE_DELAY_MS = 350;

export type Reveal = {
  /** Is the chrome on screen? Always true while auto-hide is off. */
  visible: () => boolean;
  /** Called after every change of `visible()`; returns the unsubscribe function. */
  subscribe: (listener: () => void) => () => void;
  /** Turn auto-hide on or off (the setting, or the window growing / shrinking past what the feature needs). */
  setEnabled: (enabled: boolean) => void;
  /** Something starts or stops holding the chrome open. */
  hold: (kind: Hold, on: boolean) => void;
  /** Drop a pending reveal or hide (the owner is unmounting). Safe to keep using the controller afterwards. */
  cancel: () => void;
};

export function createReveal(opts: { enabled: boolean; revealDelay?: number; hideDelay?: number }): Reveal {
  const revealDelay = opts.revealDelay ?? REVEAL_DELAY_MS;
  const hideDelay = opts.hideDelay ?? HIDE_DELAY_MS;
  const holds: Record<Hold, boolean> = { zone: false, chrome: false, focus: false, popup: false, tour: false };
  const listeners = new Set<() => void>();
  let enabled = opts.enabled;
  // hidden from the very first frame when auto-hide is on: no flash of chrome that is about to leave
  let shown = !enabled;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const stopTimer = () => {
    clearTimeout(timer);
    timer = undefined;
  };
  const show = (next: boolean) => {
    if (next === shown) return;
    shown = next;
    for (const l of [...listeners]) l();
  };
  const holdingOpen = () => holds.chrome || holds.focus || holds.popup || holds.tour;

  /** Work out what should happen now, given the holds and whether it is already shown. */
  function settle() {
    stopTimer();
    if (!enabled || holdingOpen()) return show(true);
    if (holds.zone) {
      if (shown) return;
      timer = setTimeout(() => {
        timer = undefined;
        show(true);
      }, revealDelay);
      return;
    }
    if (shown) {
      timer = setTimeout(() => {
        timer = undefined;
        show(false);
      }, hideDelay);
    }
  }

  return {
    visible: () => shown,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    setEnabled: (next) => {
      if (next === enabled) return;
      enabled = next;
      // the hot zone only exists while auto-hide is on, so a hover it was tracking can't be trusted across a switch
      holds.zone = false;
      stopTimer();
      show(!enabled || holdingOpen());
    },
    hold: (kind, on) => {
      if (holds[kind] === on) return;
      holds[kind] = on;
      settle();
    },
    cancel: stopTimer,
  };
}
