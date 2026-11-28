import { ChevronDown } from 'lucide-react';
import { type MotionStyle, motion } from 'motion/react';
import { type KeyboardEvent, type PointerEvent, type RefObject, useRef, useState } from 'react';
import { IconButton, Segmented } from '@/components/ui';
import { ActivityFeedBody } from './ActivityFeed';
import { useActivityEntries } from './digest';
import { type ActivityFilter, FILTER_OPTIONS, filterEarnsItsPlace, resolveFilter } from './entries';
import type { SheetDrag } from './useSheet';
import './activitySheet.css';

/**
 * Pointer handlers that let a hand pull the sheet: put them on whatever should be grabbable (the handle at the foot of Home, the sheet's
 * header). `from` is the side the thing is picked up from; `skip` says a press doesn't start a pull (a button inside the header). The pointer
 * is taken at once, so the release always arrives here and nothing is left half-held.
 */
export function dragHandlers(
  drag: SheetDrag,
  from: 'closed' | 'open',
  o: {
    /** A press that doesn't start a pull. */
    skip?: (e: PointerEvent<HTMLElement>) => boolean;
    /** The hand let go: `true` when it was a drag, `false` when it was only a press. */
    onEnd?: (dragged: boolean) => void;
  } = {},
) {
  return {
    onPointerDown: (e: PointerEvent<HTMLElement>) => {
      if ((e.pointerType === 'mouse' && e.button !== 0) || o.skip?.(e)) return;
      drag.begin(from, e.clientY, e.timeStamp);
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        /* a pointer that has already gone: the release won't come, the next press starts afresh */
      }
    },
    onPointerMove: (e: PointerEvent<HTMLElement>) => {
      // a mouse that is no longer pressed is not pulling anything (a release that happened elsewhere)
      if (e.pointerType === 'mouse' && e.buttons === 0) drag.cancel();
      else drag.move(e.clientY, e.timeStamp);
    },
    onPointerUp: (e: PointerEvent<HTMLElement>) => {
      const dragged = drag.end(e.clientY, e.timeStamp); // (before `onEnd?.()`: an optional call skips evaluating its arguments)
      o.onEnd?.(dragged);
    },
    onPointerCancel: () => drag.cancel(),
  };
}

/** Controls inside the header that are not part of a drag (a press on them is a press on them). */
const OWN_JOB = 'button, a, input, textarea, select, [role="tab"], [role="switch"], [role="menuitem"]';

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';

/** The tab stops inside `panel`, in order. */
export const tabStops = (panel: HTMLElement): HTMLElement[] =>
  Array.from(panel.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
    (el) => el.tabIndex >= 0 && !el.closest('[inert]') && el.getAttribute('aria-hidden') !== 'true',
  );

/**
 * Tab and Shift+Tab stay inside the sheet: the page behind is out of reach while it is open. From the last control Tab goes to the first;
 * from the first (or from the title, which the sheet focuses when it opens, or from the sheet itself) Shift+Tab goes to the last. Everything
 * in between is left to the browser.
 */
export function trapTab(
  e: Pick<KeyboardEvent, 'key' | 'shiftKey' | 'preventDefault'>,
  panel: HTMLElement | null,
  active: Element | null = document.activeElement,
): void {
  if (e.key !== 'Tab' || !panel) return;
  const items = tabStops(panel);
  const first = items[0];
  const last = items.at(-1);
  if (!first || !last) {
    e.preventDefault();
    panel.focus({ preventScroll: true });
    return;
  }
  const at = active instanceof HTMLElement ? items.indexOf(active) : -1;
  if (e.shiftKey) {
    if (at <= 0) {
      e.preventDefault();
      last.focus({ preventScroll: true });
    }
  } else if (at === items.length - 1 || !panel.contains(active)) {
    e.preventDefault();
    first.focus({ preventScroll: true });
  }
}

/**
 * The Activity sheet: a panel that rises from the bottom of Home, a sticky header (the title, a line about what is here, the filter when
 * it has something to choose between, and a way out) over the feed, which scrolls inside it. Pressing and dragging the header pulls it
 * back down (the controller does the physics). It is a dialog while the person is in it: it names itself by its title, and `Escape`
 * closes it.
 */
export function ActivitySheet({
  id,
  headingId,
  panelRef,
  headingRef,
  style,
  modal,
  drag,
  onClose,
}: {
  id: string;
  headingId: string;
  panelRef: RefObject<HTMLElement | null>;
  headingRef: RefObject<HTMLHeadingElement | null>;
  style: MotionStyle;
  modal: boolean;
  drag: SheetDrag;
  onClose: () => void;
}) {
  const entries = useActivityEntries();
  const [chosen, setChosen] = useState<ActivityFilter>('all');
  const counts = { notes: entries.notes.length, listening: entries.listening.length };
  const filter = resolveFilter(chosen, counts);

  // A pull on the header ends with a click on what was pulled (the grabber is a button too): that click is not "close".
  const pulled = useRef(false);
  const header = dragHandlers(drag, 'open', {
    // (the grabber is the one button that is also a place to take hold)
    skip: (e) => {
      const target = e.target as Element;
      return target.closest(OWN_JOB) !== null && target.closest('[data-grabber]') === null;
    },
    onEnd: (dragged) => {
      if (!dragged) return;
      pulled.current = true;
      window.setTimeout(() => {
        pulled.current = false;
      }, 0);
    },
  });

  return (
    <motion.section
      ref={panelRef as RefObject<HTMLElement>}
      id={id}
      role={modal ? 'dialog' : undefined}
      aria-modal={modal || undefined}
      aria-labelledby={headingId}
      tabIndex={-1}
      data-activity-sheet=""
      style={style}
      onKeyDown={(e) => {
        if (e.key === 'Escape' && !e.defaultPrevented) {
          e.preventDefault();
          e.stopPropagation();
          onClose();
        } else trapTab(e, panelRef.current);
      }}
      className="pointer-events-auto absolute inset-x-0 bottom-0 top-2 flex min-h-0 flex-col rounded-t-lg border border-b-0 bg-card text-card-foreground shadow-lg outline-none"
    >
      <header {...header} className="shrink-0 cursor-grab touch-none select-none border-b px-4 pb-2.5 pt-2 active:cursor-grabbing">
        {/* the grabber: take hold of it to pull the sheet down, or just tap it — a way out for the pointer, beside the chevron (which is for everyone) */}
        <button
          type="button"
          tabIndex={-1}
          aria-hidden="true"
          data-grabber=""
          onClick={() => {
            if (!pulled.current) onClose();
          }}
          className="group mx-auto -mb-0.5 -mt-1 grid h-5 w-16 cursor-pointer place-items-center rounded-md outline-none"
        >
          <span className="h-1 w-9 rounded-sm bg-foreground/15 transition-colors group-hover:bg-foreground/30" />
        </button>
        {/* title and the way out; the filter beside them when there is room, on a row of its own when there isn't */}
        <div className="mx-auto grid w-full max-w-3xl grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-2 min-[34rem]:grid-cols-[minmax(0,1fr)_auto_auto]">
          <div className="min-w-0">
            <h2 ref={headingRef} id={headingId} tabIndex={-1} className="text-[15px] font-semibold leading-tight tracking-tight outline-none">
              Activity
            </h2>
            <p className="truncate text-xs text-muted-foreground">Notes and music from your communities</p>
          </div>
          {filterEarnsItsPlace(counts) && (
            <div className="col-span-2 row-start-2 min-[34rem]:col-span-1 min-[34rem]:col-start-2 min-[34rem]:row-start-1">
              <Segmented size="sm" aria-label="Show" value={filter} onValueChange={setChosen} options={FILTER_OPTIONS} />
            </div>
          )}
          <IconButton label="Close" shortcut="Esc" size="icon-sm" onClick={onClose} className="col-start-2 row-start-1 min-[34rem]:col-start-3">
            <ChevronDown />
          </IconButton>
        </div>
      </header>
      <div className="act-sheet-body min-h-0 flex-1 overflow-y-auto">
        <ActivityFeedBody entries={entries} filter={filter} />
      </div>
    </motion.section>
  );
}
