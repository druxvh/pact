import { CornerUpLeft, MessageCircle } from 'lucide-react';
import { type ReactNode, useEffect, useId, useRef, useState } from 'react';
import { HOVER_TIMING } from '@/components/ui/hoverIntent';
import { useHoverIntent } from '@/components/ui/useHoverIntent';
import { cn } from '@/lib/cn';
import '@/components/ui/hover.css';
import '@/components/ui/softSurface.css';
import { ACTION_WORD, actionName, type CardPanel, cardActions, isCardPress, isTextField, triggerName } from './cardActions';
import { useMyId } from './hooks';
import { canonicalId } from './people';
import { type ActivityDensity, ReactionPanels, ReactionRow } from './ReactionBar';
import type { MessageContext, SubjectRef } from './types';

export type { ActivityDensity };

const ICON = { reply: CornerUpLeft, comments: MessageCircle } as const;

const pillButton =
  'inline-flex h-6 items-center gap-1 rounded-md px-1.5 text-xs font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-foreground aria-expanded:text-foreground';

/**
 * A note or a song as a card: a soft filled tile (no outline) with what it shows as `children`, and a heart that is always there — in a slim
 * row at the foot, or (`inline`) at the right end of a one-row body such as a song. What else you can do — a private Reply, a public
 * Comment (notes only) — is not drawn on the card: pointing at it for a moment, focusing it or tapping it shows a small floating pill, which
 * fades in, stays while the pointer or focus is on it, and goes about four seconds after both have left, or when you pick something. Escape
 * closes it too. The pill sits at the right end of the slim row; for an `inline` card, which has no row of its own, it floats just above the
 * card's top-right corner, in the space between cards, so it never covers the song.
 *
 * Keyboard: the card holds one visually hidden button ("Actions for Maya’s note", `aria-expanded`) that shows or hides the pill; arriving
 * on the card with the keyboard shows it at once (the card gets the focus ring), and the pill's buttons follow the heart in the tab order. A
 * tap on the card (not on a link or a button in it) toggles the pill, which is how touch gets it.
 *
 * `more` is the place for a "more" menu (block, mute…) at the end of the pill: whatever is passed is shown there, and a card that has
 * nothing else to offer (your own song) still gets a pill when `more` is given.
 *
 * `density`: `compact` (the default — a tight tile, 24px controls) or `comfortable` (more air). Padding classes passed in `className` win.
 * `meta` is small print on the slim row, after the counts ("5m ago · 23h left").
 */
export function ActivityCard({
  subject,
  context,
  ownerName,
  what,
  label,
  as = 'div',
  tail = false,
  more,
  density = 'compact',
  inline = false,
  meta,
  testId,
  className,
  children,
}: {
  subject: SubjectRef;
  context: MessageContext;
  ownerName: string;
  /** Completes the accessible names: "Maya’s note", "your note", "Maya’s song". */
  what: string;
  /** The card's own name for screen readers ("Maya’s note"). */
  label?: string;
  /** The element: a feed card is an `article`, a part of a profile card a `section`. */
  as?: 'div' | 'section' | 'article';
  /** A small notch on the top edge pointing at the person above (a note on their profile card). */
  tail?: boolean;
  /** Slot at the end of the pill for a "more" menu (block / mute). */
  more?: ReactNode;
  density?: ActivityDensity;
  /** The heart goes at the right end of the body, on its row, instead of in a row of its own under it (a song). */
  inline?: boolean;
  /** Small print on the slim row, after the counts. (Not used by an `inline` card, which has no slim row.) */
  meta?: ReactNode;
  testId?: string;
  className?: string;
  children: ReactNode;
}) {
  const me = useMyId();
  const own = me !== null && canonicalId(subject.ownerId) === me;
  const actions = cardActions({ kind: subject.kind, own });
  const hasPill = actions.length > 0 || !!more;
  const uid = useId();
  const ids = { comments: `${uid}-comments`, reply: `${uid}-reply`, pill: `${uid}-pill` };
  const root = useRef<HTMLDivElement>(null);
  const [panel, setPanel] = useState<CardPanel | null>(null);
  // the card is both the thing you point at and the thing that stays open: pointer or focus anywhere on it holds the pill
  const hi = useHoverIntent({
    openDelay: HOVER_TIMING.menuOpen,
    closeDelay: HOVER_TIMING.menuLinger,
    group: 'activity-pill',
    disabled: !hasPill,
    trigger: root,
    content: root,
  });

  // an opened panel takes the typing straight away (the private reply does it itself; the comment field is found here)
  useEffect(() => {
    if (panel !== 'comments') return;
    root.current?.querySelector<HTMLElement>('[data-act-panel="comments"] input')?.focus({ preventScroll: true });
  }, [panel]);

  const choose = (action: CardPanel) => {
    setPanel((cur) => (cur === action ? null : action));
    hi.intent.close('action');
  };

  const pill =
    hasPill && hi.mounted ? (
      <fieldset
        id={ids.pill}
        aria-label={triggerName(what)}
        data-state={hi.open ? 'open' : 'closed'}
        data-side="top"
        data-activity-pill=""
        className={cn(
          'hover-layer z-10 m-0 flex min-w-0 items-center gap-0.5 rounded-lg border-0 bg-popover p-0.5 text-popover-foreground shadow-md',
          // on the slim row it sits at the row's right end, centred on it; on a card without one it floats above the corner (positioned with
          // insets, not a transform: the layer's own animation owns the transform)
          inline ? 'absolute bottom-[calc(100%-8px)] right-2 h-fit' : 'absolute inset-y-0 right-0 my-auto h-fit',
        )}
      >
        {actions.map((a) => {
          const Icon = ICON[a];
          return (
            <button
              key={a}
              type="button"
              className={pillButton}
              aria-expanded={panel === a}
              aria-controls={ids[a]}
              aria-label={actionName(a, what)}
              onClick={() => choose(a)}
            >
              <Icon className="size-3.5" aria-hidden="true" />
              <span>{ACTION_WORD[a]}</span>
            </button>
          );
        })}
        {/* slot: a small "more" menu (block, mute) goes here */}
        {more}
      </fieldset>
    ) : null;

  const panelProps = { subject, context, ownerName, what, panel, onPanel: setPanel, ids };
  const Tag = as as 'div';
  return (
    <Tag
      ref={root}
      role={as === 'div' ? 'group' : undefined}
      aria-label={label}
      data-testid={testId}
      data-activity={subject.kind === 'note' ? 'note' : 'song'}
      data-density={density}
      data-lift={hasPill ? '' : undefined}
      data-open={hi.open ? '' : undefined}
      // (an inline card is one song row — its 36px cover sets the height, so its tile is about as tall as a line of chat)
      className={cn('soft-surface relative', density === 'compact' ? (inline ? 'px-3 py-[7px]' : 'px-3 py-2') : 'p-3.5', className)}
      {...(hasPill ? hi.trigger : {})}
      onFocus={hasPill ? (e) => !isTextField(e.target) && hi.trigger.onFocus(e) : undefined}
      onClick={
        hasPill
          ? (e) => {
              // text being selected is not a tap on the card
              if (isCardPress(e.target, e.currentTarget) && !window.getSelection()?.toString()) hi.intent.toggle();
            }
          : undefined
      }
    >
      {tail && <span aria-hidden="true" className="soft-tail" />}
      {hasPill && (
        <button
          type="button"
          data-act-trigger=""
          className="sr-only"
          aria-expanded={hi.open}
          aria-controls={hi.mounted ? ids.pill : undefined}
          onClick={() => hi.intent.toggle()}
        >
          {triggerName(what)}
        </button>
      )}
      {inline ? (
        <>
          {/* the heart is level with the LAST row of the body (the song), whatever sits above it — a 36px box, the height of a song row */}
          <div className="flex items-end gap-1">
            <div className="min-w-0 flex-1">{children}</div>
            <ReactionRow {...panelProps} density={density} className="h-9 shrink-0" />
          </div>
          {pill}
          <ReactionPanels {...panelProps} />
        </>
      ) : (
        <>
          {children}
          <div className="min-w-0">
            <ReactionRow {...panelProps} meta={meta} density={density} className={density === 'compact' ? 'mt-1.5' : 'mt-3'} trailing={pill} />
            <ReactionPanels {...panelProps} />
          </div>
        </>
      )}
    </Tag>
  );
}
