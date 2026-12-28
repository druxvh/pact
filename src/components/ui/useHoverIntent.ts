import {
  createContext,
  type FocusEvent,
  type PointerEvent as ReactPointerEvent,
  type RefObject,
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import { createDismissStack, createHoverIntent, HOVER_TIMING, type HoverIntent, type HoverReason } from './hoverIntent';

/** Mounted state of a hover thing: it stays in the page while it plays its exit animation, then goes. */
export type Presence = 'closed' | 'open' | 'closing';

/** Animations are off when the person chose "Reduced" in Settings (`data-motion` on <html>) or, unless they chose "Full", the OS asks for less motion. */
export function motionReduced(): boolean {
  if (typeof document === 'undefined') return false;
  const chosen = document.documentElement.dataset.motion;
  if (chosen === 'reduced' || chosen === 'full') return chosen === 'reduced';
  try {
    return window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches === true;
  } catch {
    return false;
  }
}

/** Is there any pointer that can hover? Touch-only devices (phones, most tablets) can't, so they never get hover cards. */
const HOVER = '(any-hover: hover)';
let cached: { source: typeof window.matchMedia; list: MediaQueryList } | null = null;
/** One shared media query list (every trigger in a long message list asks on every render). */
function media(): MediaQueryList | null {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return null;
  if (cached?.source !== window.matchMedia) cached = { source: window.matchMedia, list: window.matchMedia(HOVER) };
  return cached.list;
}
function subscribeHover(onChange: () => void) {
  const mq = media();
  mq?.addEventListener('change', onChange);
  return () => mq?.removeEventListener('change', onChange);
}
const canHoverNow = () => media()?.matches ?? true;
export const useCanHover = () => useSyncExternalStore(subscribeHover, canHoverNow, () => true);

/** Escape closes the most recently opened hover thing first, and is not passed on while there is one (a dialog underneath stays open). */
const dismissals = createDismissStack();
let listening = false;
function onEscape(e: KeyboardEvent) {
  if (e.key !== 'Escape' || e.isComposing) return;
  if (dismissals.dismissTop()) e.stopPropagation();
}
function registerDismiss(close: () => void): () => void {
  const off = dismissals.push(close);
  if (!listening) {
    document.addEventListener('keydown', onEscape, true);
    listening = true;
  }
  return () => {
    off();
    if (dismissals.size === 0 && listening) {
      document.removeEventListener('keydown', onEscape, true);
      listening = false;
    }
  };
}

/** Keyboard focus (not a mouse click) — that is when a focus should open something at once. Browsers without `:focus-visible` count as yes. */
function focusIsVisible(target: EventTarget | null): boolean {
  const el = target as Element | null;
  if (!el || typeof el.matches !== 'function') return true;
  try {
    return el.matches(':focus-visible');
  } catch {
    return true;
  }
}

/**
 * The hover layers a layer is drawn inside of, outermost first (their ids). A note chip that opens inside a profile card is a layer of its own,
 * portalled out of the card — so the card must not take a press on it for a press "outside" (it would close under your finger). Every layer
 * stamps this chain on its root (`data-hover-chain`), and `useHoverIntent` counts anything stamped with its own id as inside.
 */
export const HoverChainContext = createContext<readonly string[]>([]);
export const useHoverChain = (): readonly string[] => useContext(HoverChainContext);

export type UseHoverIntentOptions = {
  openDelay?: number;
  closeDelay?: number;
  blurDelay?: number;
  group?: string;
  /** Nothing to show (yet): hovering and focusing do nothing, and an open one closes. */
  disabled?: boolean;
  /** Something outside the card is in use on its behalf (a menu opened from it, drawn in a layer of its own): the card stays, whatever the pointer does. */
  hold?: boolean;
  /** The trigger and the card: a press or a scroll inside them is not "outside", and focus moving between them is not "leaving". */
  trigger: RefObject<Element | null>;
  content: RefObject<Element | null>;
  onOpenChange?: (open: boolean, reason: HoverReason) => void;
};

/** The props to put on the trigger and on the card (or on one element that is both, like a note card with its own pill). */
export type HoverHandlers = {
  onPointerEnter: (e: ReactPointerEvent) => void;
  onPointerLeave: (e: ReactPointerEvent) => void;
  onFocus: (e: FocusEvent) => void;
  onBlur: (e: FocusEvent) => void;
};

/**
 * `createHoverIntent` (the timing rules) wired to React: the open state with a short exit phase for the exit animation, handlers for the
 * trigger and the card, and — only while it is open — Escape, scroll and press-outside listeners. Mouse and pen only: a finger leaves no
 * "hover", so touch is for the caller's own tap handler (`intent.toggle()`).
 */
export function useHoverIntent(options: UseHoverIntentOptions) {
  const id = useId();
  const [presence, setPresence] = useState<Presence>('closed');
  const latest = useRef(options);
  latest.current = options;
  const exitTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const [intent] = useState<HoverIntent>(() =>
    createHoverIntent({
      openDelay: options.openDelay,
      closeDelay: options.closeDelay,
      blurDelay: options.blurDelay,
      group: options.group,
      onChange: (open, reason) => {
        clearTimeout(exitTimer.current);
        if (open) setPresence('open');
        else if (motionReduced()) setPresence('closed');
        else {
          setPresence('closing');
          exitTimer.current = setTimeout(() => setPresence('closed'), HOVER_TIMING.exitMs);
        }
        latest.current.onOpenChange?.(open, reason);
      },
    }),
  );

  useEffect(() => {
    intent.configure({ openDelay: options.openDelay, closeDelay: options.closeDelay, blurDelay: options.blurDelay });
  }, [intent, options.openDelay, options.closeDelay, options.blurDelay]);

  // nothing to show any more: an open one goes (a profile that unloaded, a list that re-rendered)
  useEffect(() => {
    if (options.disabled) intent.close('action');
  }, [intent, options.disabled]);

  useEffect(
    () => () => {
      clearTimeout(exitTimer.current);
      intent.cancel();
    },
    [intent],
  );

  // a held card counts as pointed at, so the grace never starts while the menu is in use; it ends with the hold
  useEffect(() => {
    if (!options.hold) return;
    intent.enter('content');
    return () => intent.leave('content');
  }, [intent, options.hold]);

  const open = presence === 'open';
  useEffect(() => {
    if (!open) return;
    // The layer itself — or a layer opened from inside it (a note chip in a profile card): that one is portalled out of the DOM, but is part of this.
    const inLayer = (el: EventTarget | null) => {
      const n = el as Node | null;
      if (!n) return false;
      if (latest.current.content.current?.contains(n)) return true;
      const target = n.nodeType === 1 ? (n as Element) : n.parentElement;
      return !!target?.closest?.(`[data-hover-chain~="${id}"]`);
    };
    const inside = (el: EventTarget | null) => inLayer(el) || (!!el && !!latest.current.trigger.current?.contains(el as Node));
    const removeEscape = registerDismiss(() => intent.close('escape'));
    // scrolling anywhere but inside the card itself takes it away (the thing it pointed at has moved)
    const onScroll = (e: Event) => {
      if (latest.current.hold) return;
      if (!inLayer(e.target)) intent.close('scroll');
    };
    const onDown = (e: PointerEvent) => {
      if (latest.current.hold) return;
      if (!inside(e.target)) intent.close('outside');
    };
    window.addEventListener('scroll', onScroll, { capture: true, passive: true });
    document.addEventListener('pointerdown', onDown, true);
    return () => {
      removeEscape();
      window.removeEventListener('scroll', onScroll, true);
      document.removeEventListener('pointerdown', onDown, true);
    };
  }, [open, intent, id]);

  const handlers = (source: 'pointer' | 'content'): HoverHandlers => ({
    onPointerEnter: (e) => {
      if (latest.current.disabled || e.pointerType === 'touch') return;
      intent.enter(source);
    },
    onPointerLeave: () => intent.leave(source),
    onFocus: (e) => {
      if (latest.current.disabled || !focusIsVisible(e.target)) return;
      intent.focus();
    },
    onBlur: (e) => {
      const next = e.relatedTarget as Node | null;
      if (next && (latest.current.trigger.current?.contains(next) || latest.current.content.current?.contains(next))) return;
      intent.blur();
    },
  });

  return {
    intent,
    /** This one's identity, for `HoverChainContext` (what is drawn inside it) and `aria-controls`. */
    id,
    presence,
    open,
    /** In the page: open, or playing its exit. */
    mounted: presence !== 'closed',
    trigger: handlers('pointer'),
    content: handlers('content'),
  };
}
