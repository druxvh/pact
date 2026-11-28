/**
 * Hover intent — the timing rules behind everything that appears when you point at something (profile cards, the note chip that opens out
 * into the whole note, tooltips, the reply/comment pill on a note or a song). No DOM and no React in here, so the rules can be tested with
 * fake timers; `useHoverIntent` wires them to elements.
 *
 * The rules, in one place so every hover in the app feels the same:
 *  - Pointing at a trigger opens it only after the pointer has RESTED there for `openDelay` — a pointer that merely passes through, or
 *    sweeps down a list, opens nothing.
 *  - Leaving closes it after a short grace (`closeDelay`), cancelled by entering the card (or coming back) — so crossing the gap between a
 *    trigger and its card never flickers it shut.
 *  - Keyboard focus and a tap/click open it at once: nobody has to "rest" a keyboard.
 *  - Things that keep it open: the pointer on the trigger, the pointer on the card, focus inside. It closes when the last one lets go.
 *  - Escape, a scroll, a press outside, or the person doing the thing it offered (`close()`) close it immediately.
 *  - Only one open at a time per `group`: opening a second closes the first at once.
 */

/** Every timing and duration, so a card, a tooltip and a pill can't drift apart. Milliseconds. */
export const HOVER_TIMING = {
  /** Profile and note cards: how long the pointer rests on the trigger before the card opens. */
  cardOpen: 400,
  /** Plain tooltips. */
  tooltipOpen: 500,
  /** The reply/comment pill on a note or song card — it is small, so it can come sooner than a card. */
  menuOpen: 300,
  /** The note chip above an avatar: how long the pointer rests on it before it opens out into the whole note (a touch quicker than a card — it is only a line of text). */
  chipOpen: 350,
  /** Grace after the pointer leaves the trigger or the card: long enough to cross the gap, short enough to feel snappy. */
  close: 180,
  /** After keyboard focus leaves (nothing to cross, so a shorter grace). */
  blur: 120,
  /** How long the reply/comment pill stays after the pointer has left it, so it can be used as you like. */
  menuLinger: 4000,
  /** Enter and exit animations (the exit is a little faster than the enter). */
  enterMs: 160,
  exitMs: 110,
  /** A layer that grows out of what it belongs to (the note chip → the note) takes a little longer to open than a plain fade — it has a shape to travel. */
  growMs: 260,
} as const;

/** What can keep a hover thing open. */
export type HoverSource = 'pointer' | 'content' | 'focus';
/** Why it opened or closed (for the one who cares: a card that must not steal focus, a test). */
export type HoverReason = 'hover' | 'focus' | 'press' | 'escape' | 'scroll' | 'outside' | 'action' | 'replaced' | 'left';

export type HoverIntentOptions = {
  /** Rest time before opening, ms. */
  openDelay?: number;
  /** Grace after the pointer (or the card) is left, ms. */
  closeDelay?: number;
  /** Grace after keyboard focus leaves, ms. Defaults to `HOVER_TIMING.blur`. */
  blurDelay?: number;
  /** Things in one group are exclusive: when one opens, the open one of the same group closes at once. */
  group?: string;
  /** Called with every change of the open state. */
  onChange: (open: boolean, reason: HoverReason) => void;
};

export type HoverIntent = {
  readonly isOpen: boolean;
  /** The pointer reached the trigger (`'pointer'`) or the card (`'content'`). Opens after the rest time; cancels a pending close. */
  enter: (source?: Exclude<HoverSource, 'focus'>) => void;
  /** The pointer left the trigger or the card. Closes after the grace unless something else still holds it. */
  leave: (source?: Exclude<HoverSource, 'focus'>) => void;
  /** Keyboard focus arrived (on a keyboard focus the card opens at once) / left. */
  focus: () => void;
  blur: () => void;
  /** A tap or click: opens at once, or closes when it is open. With nothing holding it (touch) it then closes after the grace (`linger` ms, default the usual grace). */
  toggle: (linger?: number) => void;
  /** Close now, whatever holds it (Escape, scroll, a press outside, the thing was done). It opens again only on a fresh enter or focus. */
  close: (reason?: HoverReason) => void;
  /** Something happened on the open card (a press, a key): start the grace again if nothing is holding it. */
  poke: () => void;
  /** Stop every timer and drop out of the group, without announcing anything. The intent stays usable. */
  cancel: () => void;
  /** Change the timings (a component re-rendered with other props). */
  configure: (next: Partial<Pick<HoverIntentOptions, 'openDelay' | 'closeDelay' | 'blurDelay'>>) => void;
};

/** The open one of each group. */
const openInGroup = new Map<string, HoverIntent>();

export function createHoverIntent(options: HoverIntentOptions): HoverIntent {
  let openDelay = options.openDelay ?? HOVER_TIMING.cardOpen;
  let closeDelay = options.closeDelay ?? HOVER_TIMING.close;
  let blurDelay = options.blurDelay ?? HOVER_TIMING.blur;
  const { group, onChange } = options;
  const holds = new Set<HoverSource>();
  let open = false;
  let openTimer: ReturnType<typeof setTimeout> | undefined;
  let closeTimer: ReturnType<typeof setTimeout> | undefined;

  const stopOpen = () => {
    if (openTimer !== undefined) clearTimeout(openTimer);
    openTimer = undefined;
  };
  const stopClose = () => {
    if (closeTimer !== undefined) clearTimeout(closeTimer);
    closeTimer = undefined;
  };

  const commitClose = (reason: HoverReason) => {
    stopOpen();
    stopClose();
    // The card's own hold goes with it. A card that closes on Escape while the pointer is inside it is taken out of the page without a
    // "pointer left" ever being heard — a hold kept from then on would keep the NEXT opening open for ever. (The trigger's holds stay: it is
    // still in the page, so its own "left" / "blur" will arrive, and the pointer really is still on it when a click closed it.)
    holds.delete('content');
    if (!open) return;
    open = false;
    if (group && openInGroup.get(group) === api) openInGroup.delete(group);
    onChange(false, reason);
  };
  const commitOpen = (reason: HoverReason) => {
    stopOpen();
    stopClose();
    if (open) return;
    if (group) {
      const other = openInGroup.get(group);
      if (other && other !== api) other.close('replaced');
      openInGroup.set(group, api);
    }
    open = true;
    onChange(true, reason);
  };
  const scheduleClose = (ms: number, reason: HoverReason) => {
    stopClose();
    closeTimer = setTimeout(() => {
      closeTimer = undefined;
      if (holds.size === 0) commitClose(reason);
    }, ms);
  };

  const api: HoverIntent = {
    get isOpen() {
      return open;
    },
    enter(source = 'pointer') {
      holds.add(source);
      stopClose();
      if (open || openTimer !== undefined) return;
      openTimer = setTimeout(() => {
        openTimer = undefined;
        if (holds.size > 0) commitOpen('hover');
      }, openDelay);
    },
    leave(source = 'pointer') {
      // a leave with no enter before it (a touch that never counted as hovering) changes nothing
      if (!holds.delete(source) || holds.size > 0) return;
      stopOpen();
      if (open) scheduleClose(closeDelay, 'left');
    },
    focus() {
      holds.add('focus');
      stopClose();
      commitOpen('focus');
    },
    blur() {
      if (!holds.delete('focus') || holds.size > 0) return;
      stopOpen();
      if (open) scheduleClose(blurDelay, 'left');
    },
    toggle(linger = closeDelay) {
      if (open) {
        commitClose('press');
        return;
      }
      commitOpen('press');
      // a finger leaves no "pointer on it": give it the grace so it doesn't stay for ever (with a mouse on it, the hold keeps it)
      if (holds.size === 0) scheduleClose(linger, 'left');
    },
    close(reason = 'action') {
      commitClose(reason);
    },
    poke() {
      if (open && holds.size === 0) scheduleClose(closeDelay, 'left');
    },
    cancel() {
      stopOpen();
      stopClose();
      holds.clear();
      if (open) {
        open = false;
        if (group && openInGroup.get(group) === api) openInGroup.delete(group);
      }
    },
    configure(next) {
      if (next.openDelay !== undefined) openDelay = next.openDelay;
      if (next.closeDelay !== undefined) closeDelay = next.closeDelay;
      if (next.blurDelay !== undefined) blurDelay = next.blurDelay;
    },
  };
  return api;
}

/**
 * Escape goes to the most recently opened thing first: a reply pill inside a profile card closes before the card does, and the card before
 * a dialog underneath. A plain stack — `useHoverIntent` installs the one document listener.
 */
export function createDismissStack() {
  const stack: Array<() => void> = [];
  return {
    /** Register what Escape should close; returns the way to take it off again. */
    push(close: () => void): () => void {
      stack.push(close);
      return () => {
        const i = stack.lastIndexOf(close);
        if (i >= 0) stack.splice(i, 1);
      };
    },
    /** Close the top one. False when there is nothing to close (so Escape goes where it always went). */
    dismissTop(): boolean {
      const top = stack.pop();
      if (!top) return false;
      top();
      return true;
    },
    get size() {
      return stack.length;
    },
  };
}

/** Forget every group (tests). */
export function resetHoverGroups(): void {
  openInGroup.clear();
}
