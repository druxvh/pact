import { useMemo } from 'react';
import { Tooltip } from '@/components/ui/Tooltip';
import { cn } from '@/lib/cn';
import { MarqueeText } from './MarqueeText';
import { PlayingIcon } from './PlayingIcon';
import { SourceMark } from './SourceChip';
import { safeTrackUrl, sourceLabel } from './sources';
import { TrackArt } from './TrackArt';
import { parseTrack, type Track } from './track';

const COVER = { sm: 32, md: 36, lg: 44 } as const;

/**
 * A song as one compact row: a small cover, the title on one line (it slides on hover when it is too long), the artist under it with the
 * player's mark at the end. The song pinned to a note, and the song a message was about, use this; the "Listening now" card is
 * `ListeningRow`, which sets the same row on a tile of its own. It is a link to the track when we have an address on the player's own site.
 * Another person's data: re-cleaned here (text only, capped, invisible characters stripped) and the address allow-listed again.
 *
 * `live` marks the song as what the person is playing right now (the vinyl in front of the artist). `tone="onBrand"` is for a row on the
 * accent colour (your own bubble in a chat): the text takes the ink colour instead of the page's.
 */
export function TrackRow({
  track,
  size = 'md',
  live = false,
  tone = 'default',
  className,
}: {
  track: Track;
  size?: keyof typeof COVER;
  live?: boolean;
  tone?: 'default' | 'onBrand';
  className?: string;
}) {
  const t = useMemo(() => parseTrack(track), [track]);
  if (!t) return null;
  const href = safeTrackUrl(t.trackUrl, t.source);
  const player = sourceLabel(t.source);
  const body = (
    <>
      <TrackArt track={t} size={COVER[size]} />
      <span className="min-w-0 flex-1">
        <MarqueeText text={t.title} className="text-[13px] font-semibold leading-[15px] tracking-tight" />
        <span className={cn('flex min-w-0 items-center gap-1 text-[11.5px] leading-[13.5px]', tone === 'onBrand' ? 'opacity-80' : 'text-muted-foreground')}>
          {live && (
            <>
              <PlayingIcon size={11} />
              <span className="sr-only">Listening now · </span>
            </>
          )}
          {t.artist && (
            <span className="min-w-0 truncate" dir="auto">
              {t.artist}
            </span>
          )}
          <SourceMark source={t.source} className={tone === 'onBrand' ? 'text-current opacity-70' : undefined} />
        </span>
      </span>
    </>
  );
  const row = 'np-hover flex min-w-0 items-center gap-2.5';
  return href ? (
    <Tooltip content={`Open on ${player}`}>
      <a
        href={href}
        target="_blank"
        rel="noopener noreferrer nofollow"
        data-track-row=""
        className={cn(row, '-m-1 rounded-md p-1 outline-offset-0 transition-colors hover:bg-accent', className)}
      >
        {body}
      </a>
    </Tooltip>
  ) : (
    <div data-track-row="" className={cn(row, className)}>
      {body}
    </div>
  );
}
