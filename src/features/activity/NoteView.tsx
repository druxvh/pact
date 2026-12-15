import { Music2, Pencil } from 'lucide-react';
import { createContext, type ReactElement, useContext, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Avatar, Button, Popover, PopoverContent, PopoverTrigger } from '@/components/ui';
import { HoverLayer, useSuspendHoverCard } from '@/components/ui/HoverCard';
import { HOVER_TIMING } from '@/components/ui/hoverIntent';
import { useHoverIntent } from '@/components/ui/useHoverIntent';
import { useMotionOff } from '@/features/camera/useMotionOff';
import { TrackRow } from '@/features/nowplaying/TrackRow';
import { cleanText, parseTrack } from '@/features/nowplaying/track';
import { cn } from '@/lib/cn';
import { relativeTime } from '@/lib/format';
import './activity.css';
import './noteChip.css';
import { ActivityCard } from './ActivityCard';
import { useCardMore } from './cardMore';
import { contextOfNote, refOfNote, timeLeft } from './describe';
import { useMyId } from './hooks';
import { canonicalId, usePerson } from './people';
import { NOTE_MAX, NOTE_TTL_HOURS, type Note } from './types';
import { openNoteComposer, useNow } from './ui';

/** The text of a note, cleaned again (it is another person's input) and capped. */
export const noteText = (note: Pick<Note, 'text'>): string => cleanText(note.text, NOTE_MAX);

/** What a note says for the bubble: its text, or — for a song-only note — the song's title. */
export function bubbleText(note: Pick<Note, 'text' | 'track'>): string {
  return noteText(note) || parseTrack(note.track)?.title || '';
}

/**
 * How a note reads in a line under a card's words: "5m ago · 23h left". A note lives 24 hours, so a longer wait than that is not a real
 * countdown (the demo friends' notes never expire) — it is left out rather than shown as "8758h left".
 */
export function noteWhen(note: Pick<Note, 'createdAt' | 'expiresAt'>, now: number): string {
  const age = relativeTime(note.createdAt, now);
  const left = Date.parse(note.expiresAt) - now;
  return left > (NOTE_TTL_HOURS + 1) * 3_600_000 ? age : `${age} · ${timeLeft(note.expiresAt, now)}`;
}

/** Hand a node to the element's own `ref` (a function or an object) as well as ours. */
function setRef(ref: unknown, value: Element | null) {
  if (typeof ref === 'function') ref(value);
  else if (ref && typeof ref === 'object') (ref as { current: Element | null }).current = value;
}

/** Run what the trigger already did (a popover's click, for one), then ours. */
function both<E>(own: unknown, ours: (e: E) => void): (e: E) => void {
  return (e) => {
    if (typeof own === 'function') (own as (e: E) => void)(e);
    ours(e);
  };
}

/**
 * A note's whole story, in the layer the chip opens into: its words in full, its song, and when it was made and how long it has left.
 * (A note in a card has all of this on the card; this is for the chip, which shows one clipped line.)
 */
export function NotePeekContent({ note }: { note: Note }) {
  const now = useNow(30_000);
  const text = noteText(note);
  const track = parseTrack(note.track);
  return (
    <>
      {/* as wide as its words, up to a note-sized column (the layer's own max-width is set by where it is placed, so the cap is here) */}
      <div className="w-max max-w-[min(14.5rem,calc(100vw-3rem))]">
        {text && (
          <p className="whitespace-pre-line break-words text-[12.5px] leading-[1.4]" dir="auto">
            {text}
          </p>
        )}
        {track && <TrackRow track={track} size="sm" className={text ? 'mt-2' : undefined} />}
        <p className={cn('text-[10.5px] leading-none text-subtle-foreground', (text || track) && 'mt-2')}>{noteWhen(note, now)}</p>
      </div>
      <span aria-hidden="true" className="act-bubble-tail" />
    </>
  );
}

/** Where the quick look goes when there is no room above the chip: beside it, on the right, or on the left at the window's edge. */
const BESIDE = ['right', 'left'] as const;

/** The layer itself: grows out of the chip it is drawn on, bottom edges level, so the chip seems to open up. Only mounted while open. */
function NotePeekLayer({
  note,
  anchor,
  interactive,
  state,
  id,
  layerId,
  handlers,
  contentRef,
}: {
  note: Note;
  anchor: Element;
  interactive: boolean;
  state: 'open' | 'closing';
  id: string;
  layerId: string;
  handlers: ReturnType<typeof useHoverIntent>['content'];
  contentRef: { current: Element | null };
}) {
  const person = usePerson(note.ownerId);
  const me = useMyId();
  const mine = me !== null && canonicalId(note.ownerId) === me;
  return (
    <HoverLayer
      anchor={anchor}
      side="top"
      align="start"
      cover
      grow
      // (near the top of the window there is no room above the chip: it opens beside it instead — right, or left at the window's edge — never over the avatar)
      fallback={BESIDE}
      state={state}
      id={id}
      layerId={layerId}
      // A decorative chip lives inside a button (a chat row) whose own name already carries the note: the layer is for the eyes only.
      role={interactive ? 'note' : 'none'}
      label={mine ? 'Your note' : `${person.name}’s note`}
      handlers={handlers}
      contentRef={contentRef}
      className="note-peek rounded-lg px-2.5 py-2 text-popover-foreground shadow-pop"
    >
      <NotePeekContent note={note} />
    </HoverLayer>
  );
}

/** Set by a note's popover around its trigger, so the chip inside knows a click opens that (and the quick look gets out of its way). */
const PopoverState = createContext<{ open: boolean } | null>(null);

/**
 * The speech bubble above an avatar: a small chip with the note, cut to one line (a music note in front when a song is pinned).
 *
 * It answers a pointer at once — the chip's fill deepens a little — and, once the pointer has RESTED on it (350 ms; passing through opens
 * nothing; the avatar under it never opens anything on its own), it opens out into the whole note: a layer that grows from the chip, with the
 * full text, the song and how long the note has left. It stays while the pointer is on the chip or on the layer, goes a moment after it
 * leaves (so crossing from one to the other never flickers it shut), and at once on Escape, on a scroll or on a press elsewhere. Keyboard
 * focus and a tap open it immediately (only a chip that is a button can be focused or tapped), and with animations off it just appears.
 *
 * `interactive` makes the chip a button (named by the note, `aria-expanded` for the layer) — the trigger of a note's popover, or of the
 * quick look on its own. Without it the chip is decoration, so it can sit inside another button like a row of the chat list; the text is
 * still there for screen readers, and a click on it is a click on the row.
 * `peek={false}` keeps it a plain chip, with nothing to open.
 *
 * Inside a profile card's trigger (an avatar's wrapper) the person's card keeps still while the chip is pointed at, so only one thing
 * unfolds; inside the card itself the layer is drawn above it, and a press on it is not a press outside the card.
 */
export function NoteBubble({
  note,
  interactive,
  peek = true,
  className,
  ...rest
}: {
  note: Note;
  interactive?: boolean;
  peek?: boolean;
  className?: string;
} & Record<string, unknown>) {
  const motionOff = useMotionOff();
  const layerId = useId();
  const chip = useRef<Element | null>(null);
  const layer = useRef<Element | null>(null);
  const popover = useContext(PopoverState);
  const text = bubbleText(note);
  const can = peek && !!text && !popover?.open;
  const hi = useHoverIntent({
    openDelay: HOVER_TIMING.chipOpen,
    closeDelay: HOVER_TIMING.close,
    group: 'note-chip',
    disabled: !can,
    trigger: chip,
    content: layer,
  });

  // While the chip (or what it opened) is pointed at, a person's card around it keeps still.
  const suspend = useSuspendHoverCard();
  const [over, setOver] = useState(false);
  const busy = over || hi.mounted;
  useEffect(() => {
    if (!suspend || !busy) return;
    return suspend();
  }, [suspend, busy]);

  // Closing a popover hands focus back to the chip: that is not someone arriving on it, so the quick look must not pop up behind it.
  const closedAt = useRef(0);
  const wasOpen = useRef(false);
  useEffect(() => {
    if (popover?.open) wasOpen.current = true;
    else if (wasOpen.current) {
      wasOpen.current = false;
      closedAt.current = Date.now();
    }
  }, [popover?.open]);

  if (!text) return null;
  const hasSong = parseTrack(note.track) !== null;
  const shell = cn(
    'act-bubble absolute left-0 z-10 flex min-h-4 items-center gap-1 rounded-md px-1.5 text-[10px] font-medium leading-4 text-popover-foreground',
    'bottom-[calc(100%+3px)]',
    interactive && 'cursor-pointer outline-offset-2',
    className,
  );
  const { ref: outerRef, onPointerEnter, onPointerLeave, onFocus, onBlur, ...others } = rest as Record<string, unknown> & { ref?: unknown };
  const handlers = {
    onPointerEnter: both(onPointerEnter, (e: Parameters<typeof hi.trigger.onPointerEnter>[0]) => {
      if (e.pointerType !== 'touch') setOver(true);
      hi.trigger.onPointerEnter(e);
    }),
    onPointerLeave: both(onPointerLeave, (e: Parameters<typeof hi.trigger.onPointerLeave>[0]) => {
      setOver(false);
      hi.trigger.onPointerLeave(e);
    }),
  };
  const common = {
    ref: (el: Element | null) => {
      chip.current = el;
      setRef(outerRef, el);
    },
    className: shell,
    'data-motion': motionOff ? 'off' : 'on',
    'data-open': hi.open ? '' : undefined,
    ...handlers,
  };
  const inner = (
    <>
      {hasSong && <Music2 className="size-2.5 shrink-0 text-brand-text" aria-hidden="true" />}
      <span data-clip="" className="min-w-0 truncate" dir="auto">
        {text}
      </span>
      <span aria-hidden="true" className="act-bubble-tail" />
    </>
  );
  const anchor = chip.current;
  const quickLook =
    hi.mounted && can && anchor ? (
      <NotePeekLayer
        note={note}
        anchor={anchor}
        interactive={!!interactive}
        state={hi.presence === 'open' ? 'open' : 'closing'}
        id={layerId}
        layerId={hi.id}
        handlers={hi.content}
        contentRef={layer}
      />
    ) : null;

  if (interactive) {
    return (
      <>
        <button
          type="button"
          {...common}
          aria-label={`Note: ${text}`}
          // a note's popover supplies its own aria-expanded (through `others`, which wins); on its own the chip shows whether its layer is open
          aria-expanded={popover ? undefined : hi.open}
          aria-controls={hi.mounted && !popover ? layerId : undefined}
          {...others}
          onClick={both(others.onClick, () => {
            if (popover) hi.intent.close('press');
            else if (can) hi.intent.toggle(HOVER_TIMING.menuLinger);
          })}
          onFocus={both(onFocus, (e: Parameters<typeof hi.trigger.onFocus>[0]) => {
            // (focus handed back by a closing popover is not an arrival)
            if (Date.now() - closedAt.current > 400) hi.trigger.onFocus(e);
          })}
          onBlur={both(onBlur, hi.trigger.onBlur)}
        >
          {inner}
        </button>
        {quickLook}
      </>
    );
  }
  return (
    <>
      <span {...common} {...others}>
        <span className="sr-only">Note: </span>
        {inner}
      </span>
      {quickLook}
    </>
  );
}

/**
 * A note's words, held to two lines. If they run longer (a narrow card, a long unbroken string) the text becomes the way to read the rest:
 * a tap unfolds it, another folds it again. Text that fits is just text — nothing to press.
 */
function NoteText({ text, density, clamp, className }: { text: string; density: 'compact' | 'comfortable'; clamp: boolean; className?: string }) {
  const el = useRef<HTMLElement | null>(null);
  const [expanded, setExpanded] = useState(false);
  // once the text has been seen to run past its two lines it stays "cut" (the unfolded text is longer than the clamp, by definition)
  const [cut, setCut] = useState(false);

  // biome-ignore lint/correctness/useExhaustiveDependencies: another text is another measure — start over
  useLayoutEffect(() => {
    setExpanded(false);
    setCut(false);
  }, [text]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: another text is another measure
  useLayoutEffect(() => {
    const node = el.current;
    if (!node || !clamp || cut) return;
    const measure = () => {
      if (node.scrollHeight > node.clientHeight + 1) setCut(true);
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(measure);
    ro.observe(node);
    return () => ro.disconnect();
  }, [text, clamp, cut]);

  const look = cn(
    'block w-full whitespace-pre-line break-words text-start',
    density === 'compact' ? 'text-[13px] leading-[1.4]' : 'text-[14px] leading-[1.45]',
    className,
  );
  const clamped = clamp && !expanded ? 'line-clamp-2' : undefined;
  if (cut) {
    return (
      <button
        type="button"
        ref={(n) => {
          el.current = n;
        }}
        dir="auto"
        aria-expanded={expanded}
        onClick={() => setExpanded((v) => !v)}
        className={cn(look, clamped, 'cursor-pointer rounded-sm outline-offset-2 transition-colors hover:text-foreground')}
      >
        {text}
      </button>
    );
  }
  return (
    <p
      ref={(n) => {
        el.current = n;
      }}
      dir="auto"
      className={cn(look, clamped)}
    >
      {text}
    </p>
  );
}

/**
 * A note's words and its song, as a block (feed cards, the profile card, the note popover). It sits straight on the card's soft tile; the
 * song is one compact row with its cover, no box of its own. `live` marks it as what the person is playing right now (their note carries
 * the song they are listening to). The words are held to two lines and open on a tap when they run longer (`clamp={false}` shows them all).
 */
export function NoteContent({
  note,
  size = 'md',
  live = false,
  density = 'compact',
  clamp = true,
  className,
  textClassName,
}: {
  note: Note;
  size?: 'md' | 'lg';
  live?: boolean;
  density?: 'compact' | 'comfortable';
  clamp?: boolean;
  className?: string;
  /** Extra classes for the words alone (room for a button at the corner of the card, say) — the song row keeps the full width. */
  textClassName?: string;
}) {
  const text = noteText(note);
  const track = parseTrack(note.track);
  return (
    <div className={cn(density === 'compact' ? 'space-y-2' : 'space-y-3', className)}>
      {text && <NoteText text={text} density={density} clamp={clamp} className={textClassName} />}
      {track && <TrackRow track={track} size={size} live={live} />}
    </div>
  );
}

/**
 * Tap a note's bubble: a small card with the note, its song and a heart, and a pill with comment and private reply (or, on your own note, how
 * long it has left and a way to change it). `children` is the bubble — the trigger. (Pointing at the bubble for a moment shows the quick look
 * of the whole note; opening this takes that away, and closing it doesn't bring it back.)
 */
export function NotePopover({ note, children }: { note: Note; children: ReactElement<Record<string, unknown>> }) {
  const person = usePerson(note.ownerId);
  const me = useMyId();
  const now = useNow(30_000);
  const mine = me !== null && canonicalId(note.ownerId) === me;
  const name = mine ? 'You' : person.name;
  const more = useCardMore(note.ownerId, person.name, { kind: 'note', target: note.id, snippet: noteText(note) });
  const [open, setOpen] = useState(false);
  const state = useMemo(() => ({ open }), [open]);
  return (
    <PopoverState.Provider value={state}>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger render={children} />
        <PopoverContent align="start" side="bottom" className="w-[min(20rem,calc(100vw-1.5rem))] p-2.5">
          <div className="flex items-center gap-2 px-0.5">
            <Avatar name={person.name} src={person.avatarUrl} size="md" className="size-7 text-[11px]" />
            <p className="flex min-w-0 flex-1 items-baseline gap-1.5">
              <span className="truncate text-[13px] font-medium leading-tight" dir="auto">
                {name}
              </span>
              <span className="shrink-0 text-[11px] text-subtle-foreground">{mine ? noteWhen(note, now) : relativeTime(note.createdAt, now)}</span>
            </p>
            {mine && (
              <Button variant="ghost" size="xs" onClick={openNoteComposer}>
                <Pencil aria-hidden="true" /> Edit
              </Button>
            )}
          </div>
          <ActivityCard
            more={more}
            className="mt-2"
            subject={refOfNote(note)}
            context={contextOfNote(note)}
            ownerName={person.name}
            what={mine ? 'your note' : `${person.name}’s note`}
          >
            <NoteContent note={note} />
          </ActivityCard>
        </PopoverContent>
      </Popover>
    </PopoverState.Provider>
  );
}
