/**
 * The pieces every chat bubble is made of, so that a simulated friend's message and a real person's like or comment are the SAME bubble:
 * the row (an avatar column for the other side, a column no wider than 34 rem or 78 %), the coloured box (yours on the accent, theirs on a
 * soft surface, corners squared where a run of messages joins), the quote that sits at the top of a bubble, and the time under a run.
 */
import { motion } from 'motion/react';
import type { ReactNode } from 'react';
import { cn } from '@/lib/cn';
import { spring } from '@/lib/motion';
import type { RunPosition } from './rows';

/** "10:05 AM" — the time shown under the last bubble of a run. */
export const clockTime = (iso: string): string => new Date(iso).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });

/** The text size, padding and clipping of a bubble's box. It never grows past the column it is in, whatever is inside (a long title is cut, not wider). */
export const bubbleBox = 'max-w-full overflow-hidden rounded-lg px-3 py-2 text-[14px] leading-relaxed';

/** The colours of a bubble's box and which corners are squared where it joins its neighbours in a run. */
export function bubbleSurface({ mine, position }: { mine: boolean; position: RunPosition }): string {
  const joinedAbove = position === 'middle' || position === 'last';
  const joinedBelow = position === 'first' || position === 'middle';
  return cn(
    mine ? 'bg-brand text-brand-foreground' : 'border bg-muted/70 text-foreground',
    mine && [joinedAbove && 'rounded-tr-sm', joinedBelow && 'rounded-br-sm'],
    !mine && [joinedAbove && 'rounded-tl-sm', joinedBelow && 'rounded-bl-sm'],
  );
}

/** What a quote inside a bubble looks like (a reply's original, or the note / song an activity message is about). */
export const quoteBox = 'block w-full rounded-lg border-l-2 px-2 py-1 text-left text-xs';
export const quoteTone = (mine: boolean): string => (mine ? 'border-brand-foreground/60 bg-brand-foreground/10' : 'border-brand bg-background/60');

/** One message in a thread. `avatar` fills the other side's avatar column (the column is always reserved, so a run lines up). */
export function BubbleRow({
  mine,
  position,
  avatar,
  name,
  below,
  time,
  messageId,
  children,
}: {
  mine: boolean;
  position: RunPosition;
  avatar?: ReactNode;
  /** The sender's name above the first bubble of a run (groups). */
  name?: ReactNode;
  /** Reactions and the like, under the bubble. */
  below?: ReactNode;
  /** An ISO time: shown under the last bubble of a run. */
  time?: string;
  messageId?: string;
  children: ReactNode;
}) {
  const joinedAbove = position === 'middle' || position === 'last';
  return (
    <motion.div
      initial={{ opacity: 0, y: 8, scale: 0.97 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      transition={spring.soft}
      data-message-id={messageId}
      className={cn('relative flex items-end gap-2 px-1', mine ? 'justify-end' : 'justify-start', joinedAbove ? 'mt-0.5' : 'mt-3')}
    >
      {!mine && <span className="w-8 shrink-0">{avatar}</span>}
      <div className={cn('flex max-w-[min(34rem,78%)] flex-col', mine ? 'items-end' : 'items-start')}>
        {name}
        {children}
        {below}
        {(position === 'last' || position === 'single') && time && <span className="mt-1 px-1 text-[10px] text-subtle-foreground">{clockTime(time)}</span>}
      </div>
    </motion.div>
  );
}
