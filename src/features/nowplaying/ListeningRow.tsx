import { type ReactNode, useMemo } from 'react';
import '@/components/ui/softSurface.css';
import { Tooltip } from '@/components/ui/Tooltip';
import { cn } from '@/lib/cn';
import { MarqueeText } from './MarqueeText';
import { PlayingIcon } from './PlayingIcon';
import { SourceMark } from './SourceChip';
import { safeTrackUrl, sourceLabel } from './sources';
import { TrackArt } from './TrackArt';
import { parseTrack, type Track } from './track';

/**
 * The "Listening now" card on a profile card and in the feed, as one compact row: a small cover, a very small "Listening now" label (the
 * turning record and the words), the title on one line (it slides on hover when it is too long), the artist with the player's mark at its
 * end — and whatever the place puts on the right (`actions`: a heart, say). The cover and the text are one tap target that opens the track
 * on the player's own site when we have an address there (and nothing else is a link). Another person's data: it is re-cleaned here (text
 * only, capped, invisible characters stripped), and the address is allow-listed again, so nothing reaches the page that the database and
 * the store didn't already vet.
 *
 * It is a soft filled tile — no outline (`components/ui/softSurface.css`) — about as tall as a line of chat.
 *
 * `actions` sit at the end of the row, OUTSIDE the link — a button can't live inside an anchor.
 * `status={false}` drops the label for a place that says it already (a feed card's header); `bare` drops the card's own surface for a place
 * that already is one.
 */
export function ListeningRow({
  track,
  className,
  actions,
  status = true,
  bare = false,
}: {
  track: Track;
  className?: string;
  actions?: ReactNode;
  status?: boolean;
  bare?: boolean;
}) {
  const t = useMemo(() => parseTrack(track), [track]);
  if (!t) return null;
  const href = safeTrackUrl(t.trackUrl, t.source);
  const player = sourceLabel(t.source);
  const body = (
    <>
      <TrackArt track={t} size={36} />
      <span className="min-w-0 flex-1">
        {status && (
          <span className="flex items-center gap-1 text-[9.5px] font-medium leading-[10px] text-brand-text">
            <PlayingIcon size={10} />
            Listening now
          </span>
        )}
        <MarqueeText text={t.title} className="text-[13px] font-semibold leading-[15px] tracking-tight" />
        <span className="flex min-w-0 items-center gap-1 text-[11.5px] leading-[13.5px] text-muted-foreground">
          {t.artist && (
            <span className="min-w-0 truncate" dir="auto">
              {t.artist}
            </span>
          )}
          <SourceMark source={t.source} />
        </span>
      </span>
    </>
  );
  const row = 'np-hover flex min-w-0 flex-1 items-center gap-2.5';
  return (
    <div data-listening="" className={cn('flex items-center gap-1.5', !bare && 'soft-surface px-3 py-[7px]', className)}>
      {href ? (
        <Tooltip content={`Open on ${player}`}>
          <a
            href={href}
            target="_blank"
            rel="noopener noreferrer nofollow"
            className={cn(row, '-m-1 rounded-md p-1 outline-offset-0 transition-colors hover:bg-accent')}
          >
            {body}
          </a>
        </Tooltip>
      ) : (
        <div className={row}>{body}</div>
      )}
      {actions}
    </div>
  );
}
