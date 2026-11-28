import {
  type CSSProperties,
  cloneElement,
  createContext,
  type ReactElement,
  type ReactNode,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';
import { cn } from '@/lib/cn';
import './hover.css';
import { HOVER_TIMING } from './hoverIntent';
import { type Align, computePlacement, type Placement, type Side } from './placement';
import { HoverChainContext, type HoverHandlers, type Presence, useHoverChain, useHoverIntent } from './useHoverIntent';

/** Run the child's own handler first, then ours — the trigger keeps whatever it already did. */
function chain<E>(own: unknown, ours: (e: E) => void): (e: E) => void {
  return (e) => {
    if (typeof own === 'function') (own as (e: E) => void)(e);
    ours(e);
  };
}

function setRef(ref: unknown, value: Element | null) {
  if (typeof ref === 'function') ref(value);
  else if (ref && typeof ref === 'object') (ref as { current: Element | null }).current = value;
}

/** `:hover` on an element, where the platform knows it (false where it doesn't — a test DOM). */
function isHovered(el: Element): boolean {
  try {
    return el.matches(':hover');
  } catch {
    return false;
  }
}

/** Where the open card's trigger sits: the one a small thing inside it (a note chip) can ask to look away while it is being pointed at. */
type TriggerControl = { suspend: () => () => void };
const TriggerContext = createContext<TriggerControl | null>(null);

/**
 * For a small hover thing drawn INSIDE a hover card's trigger (the note chip above an avatar, which sits in the avatar's wrapper): call the
 * returned `suspend()` while it is pointed at, and the card around it keeps still — it neither opens nor stays open — until you release.
 * Without it a pointer resting on the chip would also start the person's card, and two things would unfold at once. `null` outside a card.
 */
export const useSuspendHoverCard = (): TriggerControl['suspend'] | null => useContext(TriggerContext)?.suspend ?? null;

/** A box in viewport coordinates, as an inset from the layer's own box (what `clip-path: inset()` wants). */
function insetFrom(anchor: DOMRect, x: number, y: number, w: number, h: number): string {
  const top = Math.max(0, anchor.top - y);
  const left = Math.max(0, anchor.left - x);
  const right = Math.max(0, w - (anchor.left - x) - anchor.width);
  const bottom = Math.max(0, h - (anchor.top - y) - anchor.height);
  return `inset(${top}px ${right}px ${bottom}px ${left}px round 6px)`;
}

export type HoverLayerProps = {
  anchor: Element;
  side: Side;
  align: Align;
  /** Space between the anchor and the layer. */
  gap?: number;
  /** The layer sits ON its anchor — its edge level with the anchor's far edge, covering it — rather than beside it (a note that grows out of its chip). */
  cover?: boolean;
  /** The layer opens out of the anchor's own rectangle instead of fading in beside it (hover.css, `data-grow`) — when it is on `side`, covering the anchor. */
  grow?: boolean;
  /** Where it goes when `side` has no room — the first of these that fits (it is then beside the anchor, `fallbackGap` away, and no longer grows out of it). */
  fallback?: Side | readonly Side[];
  fallbackGap?: number;
  state: Presence;
  id: string;
  /** This layer's own identity, so what it opens inside itself is counted as part of it (see `HoverChainContext`). */
  layerId: string;
  label?: string;
  /** `dialog` (a card), `note`, … — or `none` to leave the layer out of the accessibility tree (what it shows is already in the page's own words). */
  role?: string;
  handlers: HoverHandlers;
  contentRef: { current: Element | null };
  /** The classes of the layer's surface. */
  className: string;
  children: ReactNode;
};

/** The floating layer: placed beside its anchor, kept inside the window, animated in and out. Portalled, so nothing clips it. */
export function HoverLayer({
  anchor,
  side,
  align,
  gap = 8,
  cover = false,
  grow = false,
  fallback,
  fallbackGap = 6,
  state,
  id,
  layerId,
  label,
  role = 'dialog',
  handlers,
  contentRef,
  className,
  children,
}: HoverLayerProps) {
  const box = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState<(Placement & { from: string }) | null>(null);
  // a layer drawn inside another one (a note chip in a profile card) says so, so the outer one doesn't mistake a press in here for a press outside
  const parents = useHoverChain();
  const chainIds = useMemo(() => [...parents, layerId], [parents, layerId]);
  // (an inline array of sides is a new array every render: what matters is which sides)
  const fallbackKey = Array.isArray(fallback) ? fallback.join() : (fallback ?? '');

  // measured before the first paint, so the card never shows at 0,0
  // biome-ignore lint/correctness/useExhaustiveDependencies: `fallbackKey` stands for `fallback` (which may be a fresh array each render)
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const measure = () => {
      const a = anchor.getBoundingClientRect();
      setPlace((prev) => {
        const next = computePlacement(
          { left: a.left, top: a.top, width: a.width, height: a.height },
          { width: el.offsetWidth, height: el.offsetHeight },
          { width: window.innerWidth, height: window.innerHeight },
          { side, align, gap: cover ? -(side === 'top' || side === 'bottom' ? a.height : a.width) : gap, fallback, fallbackGap },
        );
        // (it only opens out of the anchor while it is still on top of it; moved to the fallback side it fades in beside it like any card)
        const from = grow && next.side === side ? insetFrom(a, next.x, next.y, el.offsetWidth, el.offsetHeight) : '';
        return prev &&
          prev.x === next.x &&
          prev.y === next.y &&
          prev.side === next.side &&
          prev.maxHeight === next.maxHeight &&
          prev.maxWidth === next.maxWidth &&
          prev.from === from
          ? prev
          : { ...next, from };
      });
    };
    measure();
    window.addEventListener('resize', measure);
    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure);
    ro?.observe(el);
    return () => {
      window.removeEventListener('resize', measure);
      ro?.disconnect();
    };
  }, [anchor, side, align, gap, cover, grow, fallbackKey, fallbackGap]);

  // a card is a labelled dialog (or note…); a layer that says nothing the page doesn't already say is kept out of the accessibility tree
  const semantics = role === 'none' ? ({ 'aria-hidden': true } as const) : ({ role, 'aria-label': label } as const);

  return createPortal(
    // biome-ignore lint/a11y/useKeyWithClickEvents: not a control — it only keeps a click inside the card from reaching the card's React ancestors (below)
    // biome-ignore lint/a11y/noStaticElementInteractions: same
    <div
      ref={box}
      {...handlers}
      data-hover-chain={parents.length > 0 ? parents.join(' ') : undefined}
      // A portal hands its events to its React parents, and the trigger usually sits inside a row or a button: a click on the card's own
      // heart or Reply must not also open that row.
      onClick={(e) => e.stopPropagation()}
      className="fixed left-0 top-0 z-[90]"
      style={{ transform: `translate(${place?.x ?? 0}px, ${place?.y ?? 0}px)`, visibility: place ? 'visible' : 'hidden' }}
    >
      <HoverChainContext.Provider value={chainIds}>
        <div
          ref={(el) => {
            contentRef.current = el;
          }}
          id={id}
          {...semantics}
          data-hover-card=""
          data-state={state === 'open' ? 'open' : 'closed'}
          data-side={place?.side ?? side}
          data-grow={(place ? place.from !== '' : grow) ? '' : undefined}
          className={cn('hover-layer outline-none', className)}
          style={{ maxHeight: place?.maxHeight, maxWidth: place?.maxWidth, ...(place?.from ? ({ '--hm-from': place.from } as CSSProperties) : null) }}
        >
          {children}
        </div>
      </HoverChainContext.Provider>
    </div>,
    document.body,
  );
}

export type HoverCardProps = {
  /** What the card shows. */
  content: ReactNode;
  /** The thing to point at — one element, used as the trigger itself so it keeps its own layout and clicks. */
  children: ReactElement<Record<string, unknown>>;
  side?: Side;
  align?: Align;
  openDelay?: number;
  closeDelay?: number;
  /** Nothing to show (yet): the trigger stays as it is and does nothing. */
  disabled?: boolean;
  /** Keep the card open while something drawn outside it, on its behalf, is in use (a menu opened from it). */
  hold?: boolean;
  /** Make the trigger a tab stop, so the card opens on keyboard focus too (names — not avatars, and not things that are already buttons). */
  focusable?: boolean;
  /** What assistive technology calls the card. */
  label?: string;
  /** Extra classes for the card's surface (its width, mostly). */
  className?: string;
};

/**
 * A card that appears next to what you point at. The hover-intent rules (`hoverIntent.ts`): it opens after the pointer has rested on the
 * trigger (never for a pointer passing through, never for touch), stays while the pointer is on the trigger or the card or focus is in the
 * card, closes after a short grace, and at once on Escape, on a scroll, or on a press outside. It opens at once for keyboard focus, and only
 * one profile-style card is open at a time. It is portalled, so no `overflow-hidden` ancestor clips it, and placed to stay inside the window.
 *
 * Something small inside the trigger that has a hover life of its own (the note chip on an avatar) can ask the card to keep still while it
 * is pointed at: `useSuspendHoverCard`.
 */
export function HoverCard({
  content,
  children,
  side = 'right',
  align = 'start',
  openDelay = HOVER_TIMING.cardOpen,
  closeDelay = HOVER_TIMING.close,
  disabled,
  hold,
  focusable,
  label,
  className,
}: HoverCardProps) {
  const id = useId();
  const triggerRef = useRef<Element | null>(null);
  const contentRef = useRef<Element | null>(null);
  // how many small things inside the trigger have asked the card to keep still
  const [paused, setPaused] = useState(0);
  const control = useMemo<TriggerControl>(
    () => ({
      suspend: () => {
        let released = false;
        setPaused((n) => n + 1);
        return () => {
          if (released) return;
          released = true;
          setPaused((n) => Math.max(0, n - 1));
        };
      },
    }),
    [],
  );
  const off = !!disabled || paused > 0;
  const hi = useHoverIntent({ openDelay, closeDelay, group: 'hover-card', disabled: off, hold, trigger: triggerRef, content: contentRef });
  const own = children.props;

  // When the small thing lets go and the pointer is still somewhere on the trigger, the rest starts over: the card comes as it always did.
  const wasPaused = useRef(false);
  useEffect(() => {
    if (paused > 0) {
      wasPaused.current = true;
      return;
    }
    if (!wasPaused.current) return;
    wasPaused.current = false;
    const el = triggerRef.current;
    if (!disabled && el && isHovered(el)) hi.intent.enter('pointer');
  }, [paused, disabled, hi.intent]);

  const trigger = cloneElement(children, {
    ref: (el: Element | null) => {
      triggerRef.current = el;
      setRef(own.ref, el);
    },
    onPointerEnter: chain(own.onPointerEnter, hi.trigger.onPointerEnter),
    onPointerLeave: chain(own.onPointerLeave, hi.trigger.onPointerLeave),
    onFocus: chain(own.onFocus, hi.trigger.onFocus),
    onBlur: chain(own.onBlur, hi.trigger.onBlur),
    tabIndex: focusable && !disabled ? 0 : own.tabIndex,
    'aria-describedby': hi.open && !off ? id : own['aria-describedby'],
  });

  return (
    <>
      <TriggerContext.Provider value={control}>{trigger}</TriggerContext.Provider>
      {hi.mounted && !disabled && triggerRef.current && (
        <HoverLayer
          anchor={triggerRef.current}
          side={side}
          align={align}
          state={hi.presence}
          id={id}
          layerId={hi.id}
          label={label}
          handlers={hi.content}
          contentRef={contentRef}
          className={cn('overflow-y-auto rounded-lg border bg-popover text-popover-foreground shadow-pop', className)}
        >
          {content}
        </HoverLayer>
      )}
    </>
  );
}
