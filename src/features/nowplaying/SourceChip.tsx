import { siApplemusic, siDeezer, siSoundcloud, siSpotify, siTidal, siYoutubemusic } from 'simple-icons';
import { cn } from '@/lib/cn';
import { type SourceId, sourceLabel } from './sources';

/** Each player's own mark (from simple-icons, like the social links), drawn in the current text colour so it follows every style. */
const GLYPH: Record<SourceId, string> = {
  spotify: siSpotify.path,
  'youtube-music': siYoutubemusic.path,
  soundcloud: siSoundcloud.path,
  'apple-music': siApplemusic.path,
  deezer: siDeezer.path,
  tidal: siTidal.path,
};

export function SourceGlyph({ source, className }: { source: SourceId; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" className={cn('size-3 shrink-0', className)}>
      <path d={GLYPH[source]} />
    </svg>
  );
}

/**
 * Where a song is playing, as the smallest thing that says it: the player's mark, quiet, at the end of the artist line. The name is there for
 * screen readers (and the row's link says "Open on …" when pointed at), so nothing is lost by it being a glyph.
 */
export function SourceMark({ source, className }: { source: SourceId; className?: string }) {
  return (
    <span className={cn('inline-flex shrink-0 items-center text-subtle-foreground', className)} data-source-mark="">
      <SourceGlyph source={source} className="size-[11px]" />
      <span className="sr-only">, {sourceLabel(source)}</span>
    </span>
  );
}

/**
 * Where a song is playing: the player's mark and name, as quiet text (no chip, no fill — it sits on a tinted tile, where a second tint
 * would only be noise).
 */
export function SourceChip({ source, className }: { source: SourceId; className?: string }) {
  return (
    <span className={cn('inline-flex max-w-full items-center gap-1 text-[11.5px] font-medium leading-none text-muted-foreground', className)}>
      <SourceGlyph source={source} />
      <span className="truncate">{sourceLabel(source)}</span>
    </span>
  );
}
