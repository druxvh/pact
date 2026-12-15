import { ChevronUp } from 'lucide-react';
import { motion, useTransform } from 'motion/react';
import { type RefObject, useEffect, useId, useLayoutEffect, useRef } from 'react';
import { Avatar } from '@/components/ui';
import { useMotionOff } from '@/features/camera/useMotionOff';
import { PlayingIcon } from '@/features/nowplaying/PlayingIcon';
import { useTourStore } from '@/features/tour/store';
import { cn } from '@/lib/cn';
import { useHotkeys } from '@/lib/hotkeys';
import { useUiStore } from '@/store/useUiStore';
import { ActivitySheet, dragHandlers, trapTab } from './ActivitySheet';
import { useActivityDigest } from './digest';
import { badgeText, type ListeningEntry } from './entries';
import { useActivityStore, useMyId } from './hooks';
import { usePerson } from './people';
import { isModal, isMounted } from './sheetMachine';
import { usePageGestures } from './usePageGestures';
import { useSheet } from './useSheet';
import './activitySheet.css';

/** px of Home left above the sheet when it is open: the page is still there behind it, and the sheet's top edge reads as an edge. */
const GAP_PX = 8;
/** How many people listening are shown on the handle. */
const FACES = 3;

const clamp01 = (n: number): number => Math.min(1, Math.max(0, n));

/** Another dialog (the note composer, a confirmation…) is open: the page's keys are not for the sheet now. */
const otherDialogOpen = (): boolean => document.querySelector('[role="dialog"]:not([data-activity-sheet]), [role="alertdialog"]') !== null;

function Face({ entry }: { entry: ListeningEntry }) {
  const person = usePerson(entry.ownerId);
  return <Avatar name={person.name} src={person.avatarUrl} size="xs" className="ring-2 ring-card" />;
}

/**
 * Activity on Home: a tab on the bottom edge of the page — a chevron and the word, a count when something is new, and the faces of up to
 * three people listening right now — and the sheet it pulls up. The page leaves room for the tab (the caller reserves it), so nothing is
 * ever under it.
 *
 * Open it by pressing the tab (or Enter, Space, ↑, or `A` on Home), by dragging it up, by a swipe up or a push of the wheel at the end of the page
 * (`usePageGestures`). Close it by Escape, the chevron in its header, or by dragging its header down. While it is open the page behind is inert
 * and hidden from assistive technology, focus is in the sheet (it lands on the title) and stays there, and when it closes focus comes back to
 * the tab. A closed sheet isn't in the page at all; all that is there is the tab.
 *
 * `scroller` is the element that scrolls Home (what the wheel and the swipe are read on, and what is made inert).
 */
export function ActivityDock({ scroller }: { scroller: RefObject<HTMLElement | null> }) {
  const uid = useId();
  const sheetId = `${uid}-sheet`;
  const headingId = `${uid}-title`;
  const motionOff = useMotionOff();
  const rootRef = useRef<HTMLDivElement>(null);
  const chipRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  /** How far the sheet travels between closed and open: the height of the dock less the gap at the top. */
  const extent = useRef(0);
  const sheet = useSheet({ extent: () => extent.current, motionOff });
  const { state, progress } = sheet;
  const modal = isModal(state);
  const mounted = isMounted(state);
  const { fresh, listening, markSeen } = useActivityDigest();
  const unavailable = useActivityStore((s) => s.feedStatus === 'unavailable' || s.mine.unavailable);
  // The feed is read once for the page: it is what the handle's count and faces come from, and it is already there when the sheet opens.
  // (This is the one read the Home feed always made; a closed sheet asks for nothing more.) `status` is "idle" on arrival and again after
  // an account change — the store forgets everything — and either way it loads.
  const status = useActivityStore((s) => s.feedStatus);
  const me = useMyId();
  // biome-ignore lint/correctness/useExhaustiveDependencies: `me` is the trigger, not a value the effect reads
  useEffect(() => {
    if (status === 'idle') void useActivityStore.getState().ensureFeed();
  }, [status, me]);
  // while one of the shell's overlays (the palette, the shortcuts list, quick capture, the camera, the first-run tour) is up, the page's own keys stay quiet
  const shellOverlay = useUiStore((s) => s.paletteOpen || s.shortcutsOpen || s.captureOpen || s.cameraOpen);
  const touring = useTourStore((s) => s.active);
  const overlayOpen = shellOverlay || touring;

  useLayoutEffect(() => {
    const el = rootRef.current;
    if (!el) return;
    const measure = () => {
      extent.current = Math.max(0, el.clientHeight - GAP_PX);
    };
    measure();
    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', measure);
      return () => window.removeEventListener('resize', measure);
    }
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // What is drawn, from one number. The sheet climbs from below; with reduced motion nothing travels — it fades.
  const off = useRef(motionOff);
  off.current = motionOff;
  const sheetY = useTransform(progress, (v) => (off.current ? 0 : (1 - v) * extent.current));
  const sheetOpacity = useTransform(progress, (v) => (off.current ? clamp01(v) : 1));
  const chipOpacity = useTransform(progress, (v) => 1 - clamp01(v * (off.current ? 1.5 : 4)));
  const scrimOpacity = useTransform(progress, (v) => clamp01(v) * 0.5);

  // In the sheet, the page behind is out of reach — for the pointer (the sheet covers it), the keyboard and assistive technology.
  useEffect(() => {
    const page = scroller.current;
    if (!modal || !page) return;
    page.setAttribute('inert', '');
    page.setAttribute('aria-hidden', 'true');
    return () => {
      page.removeAttribute('inert');
      page.removeAttribute('aria-hidden');
    };
  }, [modal, scroller]);

  // Once the sheet has settled open, the page is not drawn at all: a sheet that lets its style's wallpaper show through (a card does, by the
  // amount the style chooses) must not also let the clock and the search box show through it — and nothing under it needs painting.
  // (As soon as it is let go of, or starts to leave, the page is back before the sheet has moved.)
  const covered = state.phase === 'open';
  useEffect(() => {
    const page = scroller.current;
    if (!covered || !page) return;
    page.style.visibility = 'hidden';
    return () => {
      page.style.visibility = '';
    };
  }, [covered, scroller]);

  // Focus goes to the title when the person is in the sheet, and back to the tab when they leave it (unless they have already gone somewhere else).
  const wasModal = useRef(false);
  useEffect(() => {
    if (modal === wasModal.current) return;
    wasModal.current = modal;
    markSeen();
    if (modal) {
      headingRef.current?.focus({ preventScroll: true });
    } else {
      const at = document.activeElement;
      if (!at || at === document.body || panelRef.current?.contains(at)) chipRef.current?.focus({ preventScroll: true });
    }
  }, [modal, markSeen]);

  // When focus has been lost (the control that had it went away — "Load more" turned into a card, the composer row into your note — and the
  // browser left it on the page), Escape still closes the sheet and Tab comes back into it, instead of going on to the page behind.
  const { close } = sheet;
  useEffect(() => {
    if (!modal) return;
    const onKey = (e: KeyboardEvent) => {
      const at = document.activeElement;
      if (e.defaultPrevented || (at && at !== document.body) || otherDialogOpen()) return;
      if (e.key === 'Escape') close();
      else trapTab(e, panelRef.current, at);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [modal, close]);

  usePageGestures({
    scroller,
    wheel: state.phase === 'closed',
    touch: state.phase === 'closed' && !motionOff,
    onWheelOpen: sheet.open,
    drag: sheet.drag,
  });

  useHotkeys([{ keys: 'a', enabled: !overlayOpen && !unavailable, ignoreInteractive: true, handler: () => !otherDialogOpen() && sheet.toggle() }]);

  // a pull that ends is followed by a click on what was pulled: that click is not "open"
  const pulled = useRef(false);
  const chipDrag = dragHandlers(sheet.drag, 'closed', {
    onEnd: (dragged) => {
      if (!dragged) return;
      pulled.current = true;
      window.setTimeout(() => {
        pulled.current = false;
      }, 0);
    },
  });

  const label = `Activity${fresh > 0 ? `, ${fresh} new` : ''}${listening.length > 0 ? `, ${listening.length} listening now` : ''}`;
  const showChip = !unavailable || mounted;

  return (
    <div ref={rootRef} data-activity-dock="" className="pointer-events-none absolute inset-0 z-10 overflow-clip">
      {mounted && (
        <motion.div
          aria-hidden="true"
          style={{ opacity: scrimOpacity }}
          onPointerDown={modal ? sheet.close : undefined}
          className={cn('absolute inset-0 bg-background', modal ? 'pointer-events-auto' : 'pointer-events-none')}
        />
      )}

      {showChip && (
        <motion.div style={{ opacity: chipOpacity }} inert={modal} className="absolute inset-x-0 bottom-0 flex justify-center px-4">
          <button
            ref={chipRef}
            type="button"
            aria-haspopup="dialog"
            aria-expanded={modal}
            aria-controls={mounted ? sheetId : undefined}
            aria-label={label}
            data-motion={motionOff ? 'off' : 'on'}
            data-activity-handle=""
            {...chipDrag}
            onClick={() => {
              if (!pulled.current) sheet.open();
            }}
            onKeyDown={(e) => {
              if (e.key === 'ArrowUp') {
                e.preventDefault();
                sheet.open();
              }
            }}
            className="act-chip pointer-events-auto flex h-9 max-w-full touch-none select-none items-center gap-2 rounded-t-lg border border-b-0 bg-card px-3.5 text-[13px] font-medium text-muted-foreground shadow-xs outline-offset-2 hover:text-foreground focus-visible:text-foreground"
          >
            <ChevronUp className="act-chevron size-3.5 shrink-0" aria-hidden="true" />
            <span>Activity</span>
            {fresh > 0 && (
              <span
                className="grid min-w-4 shrink-0 place-items-center rounded-full bg-brand px-1 text-[10px] font-bold leading-4 text-brand-foreground"
                aria-hidden="true"
              >
                {badgeText(fresh)}
              </span>
            )}
            {listening.length > 0 && (
              <span className="flex shrink-0 items-center gap-1.5 pl-0.5" aria-hidden="true">
                <PlayingIcon size={11} />
                <span className="flex -space-x-1.5">
                  {listening.slice(0, FACES).map((l) => (
                    <Face key={l.ownerId} entry={l} />
                  ))}
                </span>
              </span>
            )}
          </button>
        </motion.div>
      )}

      {mounted && (
        <ActivitySheet
          id={sheetId}
          headingId={headingId}
          panelRef={panelRef}
          headingRef={headingRef}
          style={{ y: sheetY, opacity: sheetOpacity }}
          modal={modal}
          drag={sheet.drag}
          onClose={sheet.close}
        />
      )}
    </div>
  );
}
