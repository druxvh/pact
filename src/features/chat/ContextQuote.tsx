import { type MessageContext, NOTE_MAX } from '@/features/activity/types';
import { TrackRow } from '@/features/nowplaying/TrackRow';
import { cleanText, parseTrack } from '@/features/nowplaying/track';
import { cn } from '@/lib/cn';
import { quoteBox, quoteTone } from './Bubble';

/**
 * What a message was about — the note's words and/or the song, with its cover — set into the top of a bubble the way the original of a
 * reply is. It is another person's data: text only (cleaned and capped again here), and the song's link is allow-listed again. A note that
 * has since expired still shows: the snapshot travels with the message. Renders nothing when there is nothing readable to show.
 */
export function ContextQuote({
  context,
  mine,
  title,
  size = 'sm',
  className,
}: {
  context: MessageContext;
  mine: boolean;
  /** A heading above it: "Comment on your note". */
  title?: string;
  size?: 'sm' | 'md';
  className?: string;
}) {
  const track = parseTrack(context.track);
  const text = cleanText(context.text, NOTE_MAX);
  if (!track && !text) return null;
  return (
    <div data-context={context.kind} className={cn(quoteBox, quoteTone(mine), 'space-y-1', className)}>
      {title && <p className="font-medium opacity-80">{title}</p>}
      {text && (
        <p className="line-clamp-3 break-words text-[13px] leading-snug">
          <span className="sr-only">Note: </span>
          {text}
        </p>
      )}
      {track && <TrackRow track={track} size={size} tone={mine ? 'onBrand' : 'default'} />}
    </div>
  );
}
