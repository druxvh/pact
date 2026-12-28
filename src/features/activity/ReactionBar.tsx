import { MessageCircle } from 'lucide-react';
import type { ReactNode } from 'react';
import { cn } from '@/lib/cn';
import { CommentThread } from './CommentThread';
import { type CardPanel, commentsName } from './cardActions';
import { countLabel, HeartButton } from './HeartButton';
import { useEngagement, useMyId } from './hooks';
import { canonicalId } from './people';
import { ReplyBox } from './ReplyBox';
import type { MessageContext, SubjectRef } from './types';

/** How roomy a card is: `compact` (24px controls, tight rows) is what profile cards and feeds use; `comfortable` has more air. */
export type ActivityDensity = 'compact' | 'comfortable';

type CardProps = {
  subject: SubjectRef;
  context: MessageContext;
  ownerName: string;
  /** Completes the accessible names, e.g. "Maya’s note". */
  what: string;
  /** Which panel is open under the card, and a way to change it (the card owns it, so the pill and the count agree). */
  panel: CardPanel | null;
  onPanel: (next: CardPanel | null) => void;
  /** The ids of the two panels, for `aria-controls`. */
  ids: { comments: string; reply: string };
};

/** The quiet look shared by the heart and the comment count: a small muted control that only shows a fill when pointed at. */
const quiet = {
  compact: 'h-6 text-[11.5px] [&_svg]:size-3.5',
  comfortable: 'h-7 text-xs [&_svg]:size-3.5',
} as const;

/**
 * The row at the foot of a note or song card: the heart (always there, small and quiet, with its count), how many comments there are when
 * there are some, and — after them, still on the same row — `meta`, a quiet line of small print ("5m ago · 23h left"). What opens the
 * comments or a private reply lives in the card's pill (`ActivityCard`), which sits in `trailing` at the right end of the row. On your own
 * things it shows the numbers, but no heart to press and no one to reply to.
 */
export function ReactionRow({
  subject,
  context,
  what,
  panel,
  onPanel,
  ids,
  meta,
  trailing,
  density = 'compact',
  className,
}: Omit<CardProps, 'ownerName'> & {
  /** Small print after the counts. */
  meta?: ReactNode;
  /** The card's pill: it floats at the right end of the row. */
  trailing?: ReactNode;
  density?: ActivityDensity;
  className?: string;
}) {
  const e = useEngagement(subject);
  const canComment = subject.kind === 'note';
  return (
    <div className={cn('relative flex items-center gap-0.5', density === 'compact' ? 'min-h-6' : 'min-h-7', className)}>
      <HeartButton subject={subject} context={context} what={what} size={density === 'compact' ? 'sm' : 'md'} />
      {canComment && e.comments > 0 && (
        <button
          type="button"
          className={cn(
            'inline-flex items-center gap-1 rounded-md px-1.5 font-medium text-muted-foreground transition-[background-color,color,transform,translate,scale] duration-150 hover:bg-accent hover:text-foreground active:scale-95',
            quiet[density],
            panel === 'comments' && 'text-foreground',
          )}
          aria-expanded={panel === 'comments'}
          aria-controls={ids.comments}
          aria-label={commentsName(what, e.comments)}
          onClick={() => onPanel(panel === 'comments' ? null : 'comments')}
        >
          <MessageCircle aria-hidden="true" />
          <span className="tabular-nums">{countLabel(e.comments)}</span>
        </button>
      )}
      {meta && <span className="ml-1.5 min-w-0 truncate text-[11px] leading-none text-subtle-foreground">{meta}</span>}
      {trailing}
    </div>
  );
}

/** What a card has opened underneath: the comments under a note, or a private reply. */
export function ReactionPanels({ subject, context, ownerName, panel, onPanel, ids, className }: CardProps & { className?: string }) {
  const me = useMyId();
  const own = me !== null && canonicalId(subject.ownerId) === me;
  const canComment = subject.kind === 'note';
  return (
    <>
      {panel === 'comments' && canComment && (
        <div data-act-panel="comments" className={className}>
          <CommentThread id={ids.comments} subject={subject} context={context} className="mt-2 border-t border-border/50 pt-2" />
        </div>
      )}
      {panel === 'reply' && !own && (
        <div id={ids.reply} data-act-panel="reply" className={cn('mt-2 border-t border-border/50 pt-2.5', className)}>
          <ReplyBox to={subject.ownerId} name={ownerName} context={context} onDone={() => onPanel(null)} />
        </div>
      )}
    </>
  );
}

/** The row and, under it, what the card has opened (see `ReactionRow` and `ReactionPanels`). `what` completes the accessible names. */
export function ReactionBar({
  trailing,
  meta,
  density,
  className,
  ...card
}: CardProps & { trailing?: ReactNode; meta?: ReactNode; density?: ActivityDensity; className?: string }) {
  return (
    <div className={cn('min-w-0', className)}>
      <ReactionRow {...card} trailing={trailing} meta={meta} density={density} />
      <ReactionPanels {...card} />
    </div>
  );
}
