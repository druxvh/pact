import { Headphones, Pause, Play } from 'lucide-react';
import { Button, Popover, PopoverContent, PopoverTrigger } from '@/components/ui';
import { useWidgetPlace } from '@/features/home/canvas/frame';
import { clamp, playerLayout } from '@/features/home/widgets/canvasLogic';
import { useRoom } from '@/features/home/widgets/useRoom';
import { OpenLink, WidgetCard } from '@/features/home/widgets/WidgetCard';
import { cn } from '@/lib/cn';
import { selectSignedIn, useAuthStore } from '@/store/useAuthStore';
import { useNavStore } from '@/store/useNavStore';
import { useLocalNow } from './localNow';
import { MarqueeText } from './MarqueeText';
import { PlayingIcon } from './PlayingIcon';
import { useNowPlayingPrefs } from './prefs';
import { safeTrackUrl, sourceLabel } from './sources';
import { TrackArt } from './TrackArt';
import type { Track } from './track';
import { PLAYERS, VISIBILITY_LABEL } from './words';

const DEMO: Track = { title: 'Harbour Lights', artist: 'Night Swim', album: 'Low Tide', artworkUrl: null, trackUrl: null, source: 'tidal' };

/** The cover with its record: playing, it slides out and turns; paused, it goes back in. */
function Sleeve({ track, playing, art, peek }: { track: Track; playing: boolean; art: number; peek: number }) {
  const disc = Math.round(art * 0.92);
  const href = safeTrackUrl(track.trackUrl, track.source);
  const cover = <TrackArt track={track} size={art} className="relative" />;
  return (
    // (contained: the corners of a turning square reach further than the disc drawn in it, and would make the card scroll)
    <span className="relative block shrink-0 contain-layout" style={{ width: art + peek, height: art }}>
      {peek > 0 && (
        <span
          aria-hidden="true"
          className="absolute transition-transform duration-700 ease-out-expo"
          style={{ top: (art - disc) / 2, left: art - disc + peek, transform: `translateX(${playing ? 0 : -peek * 0.7}px)` }}
        >
          {/* (its halo is for a badge: at this size it would wash over the words) */}
          <PlayingIcon size={disc} playing={playing} className="opacity-100! before:hidden!" />
        </span>
      )}
      {href ? (
        <a
          href={href}
          target="_blank"
          rel="noreferrer noopener"
          aria-label={`Open ${track.title} on ${sourceLabel(track.source)}`}
          className="absolute left-0 top-0 block rounded-lg outline-offset-2 transition-transform hover:scale-[1.02]"
        >
          {cover}
        </a>
      ) : (
        <span className="absolute left-0 top-0">{cover}</span>
      )}
    </span>
  );
}

function TurnOn({ size = 'sm' }: { size?: 'xs' | 'sm' }) {
  const enable = useNowPlayingPrefs((s) => s.enable);
  return (
    <Button variant="primary" size={size} onClick={() => void enable()}>
      Turn on
    </Button>
  );
}

function Note() {
  const note = useNowPlayingPrefs((s) => s.note);
  return note ? (
    <p role="status" className="text-xs leading-snug text-muted-foreground">
      {note}
    </p>
  ) : null;
}

const WHAT = `Shows the song playing in a music tab: ${PLAYERS}. Only the track name, artist and cover are read, and nothing leaves this device unless you choose to share it.`;

/** What you are listening to, on the custom Home: the cover as large as the box allows, its record looking out from behind it. */
export function NowPlayingCanvas() {
  const { preview } = useWidgetPlace();
  const { w, h } = useRoom();
  const detect = useNowPlayingPrefs((s) => s.detect) || preview;
  const share = useNowPlayingPrefs((s) => s.share);
  const paused = useNowPlayingPrefs((s) => s.paused);
  const setPaused = useNowPlayingPrefs((s) => s.setPaused);
  const signedIn = useAuthStore(selectSignedIn);
  const go = useNavStore((s) => s.go);
  const local = useLocalNow();
  const track = preview ? DEMO : local?.track;
  const playing = preview || (local?.playing ?? false);

  if (!detect) {
    // what is read has to be said before the switch: here if there is room, behind the button if not
    const high = w < 230 && h >= 140;
    const roomy = w * h >= 52_000 && h >= 130 && w >= 150;
    return (
      <WidgetCard icon={Headphones} title="Now playing">
        {roomy ? (
          <div className="flex flex-1 flex-col items-start justify-center gap-2.5">
            <p className="text-[13px] leading-snug text-muted-foreground">{WHAT}</p>
            <TurnOn />
            <Note />
          </div>
        ) : (
          <div className={cn('flex flex-1 items-center gap-3', high && 'flex-col justify-center text-center')}>
            {(w >= 230 || high) && <PlayingIcon size={clamp(28, h - (high ? 110 : 10), high ? Math.min(96, w) : 72)} playing={false} className="np-record" />}
            {(high || w >= 170) && (
              <p className={cn('min-w-0 text-[13px] leading-snug text-muted-foreground', !high && 'flex-1')}>
                {w < 330 ? 'See your music here' : 'The song in your music tab, with its cover.'}
              </p>
            )}
            <Popover>
              <PopoverTrigger render={<Button variant="primary" size={h < 60 ? 'xs' : 'sm'} />}>{w < 230 ? 'Set up' : 'Turn on…'}</PopoverTrigger>
              <PopoverContent align="end" className="w-72 space-y-2.5 p-3.5">
                <p className="text-[13px] leading-snug text-muted-foreground">{WHAT}</p>
                <TurnOn />
                <Note />
              </PopoverContent>
            </Popover>
          </div>
        )}
      </WidgetCard>
    );
  }

  const settings = <OpenLink to="settings" label="Settings" />;
  if (!track) {
    const more = h >= 110 && w * h >= 30_000;
    const column = w < h * 1.25;
    return (
      <WidgetCard icon={Headphones} title="Now playing" action={w >= 200 ? settings : undefined}>
        <div className={cn('flex flex-1 items-center gap-3.5', column && 'flex-col justify-center text-center')}>
          <PlayingIcon size={clamp(28, Math.round(Math.min(w * 0.4, h * (column ? 0.4 : 0.62))), 180)} playing={false} className="np-record" />
          <div className="min-w-0">
            <p className="text-sm font-medium">Nothing playing</p>
            {more && <p className="mt-0.5 text-balance text-[13px] leading-snug text-muted-foreground">Play something in {PLAYERS}.</p>}
          </div>
        </div>
      </WidgetCard>
    );
  }

  const l = playerLayout(w, h);
  const wordsW = l.row ? w - l.art - l.peek - 16 : w;
  const sharing = signedIn && share !== 'off' && !preview;
  const who = !signedIn
    ? 'Only on this device. Sign in to share it.'
    : !sharing
      ? 'Only you can see this.'
      : paused
        ? 'Sharing is paused.'
        : `Shared with ${VISIBILITY_LABEL[share]}.`;
  const aside = !l.status && w >= 320; // no room under the artist, but beside it
  const state = (className?: string) => (
    <p className={cn('flex max-w-full items-center gap-1.5 text-xs', playing ? 'text-brand-text' : 'text-subtle-foreground', className)}>
      {l.peek === 0 && <PlayingIcon size={12} playing={playing} />}
      <span className="truncate">
        {playing ? 'Playing' : 'Paused'} · {sourceLabel(track.source)}
      </span>
    </p>
  );
  return (
    <WidgetCard icon={Headphones} title="Now playing" action={w >= 200 ? settings : undefined}>
      <div className={cn('np-hover flex flex-1', l.row ? 'items-center gap-4' : 'flex-col items-center justify-center gap-3', w < 200 && 'gap-3')}>
        <Sleeve track={track} playing={playing} art={l.art} peek={l.peek} />
        <div className={cn('flex min-w-0 flex-col', l.row ? 'flex-1' : 'w-full items-center text-center')}>
          <div className="w-full" style={{ fontSize: l.title }}>
            <MarqueeText text={track.title} className="font-semibold leading-[1.35] tracking-tight" />
          </div>
          <p
            dir="auto"
            className={cn(
              'w-full truncate text-muted-foreground',
              l.title >= 20 ? 'text-[15px] leading-6' : h < 60 ? 'text-xs leading-4' : 'text-[13px] leading-5',
            )}
          >
            {track.artist || track.album || sourceLabel(track.source)}
          </p>
          {l.status ? state('mt-1') : !aside && <span className="sr-only">{playing ? 'Playing' : 'Paused'}</span>}
          {l.sharing && (
            <div className={cn('flex max-w-full flex-wrap items-center gap-x-2', l.row ? 'mt-2' : 'mt-1.5 justify-center')}>
              {sharing ? (
                <Button variant="soft" size="xs" onClick={() => setPaused(!paused)} aria-pressed={paused} title={who}>
                  {paused ? <Play aria-hidden="true" /> : <Pause aria-hidden="true" />}
                  {paused ? 'Resume' : 'Pause'}
                  <span className={wordsW < 156 ? 'sr-only' : undefined}> sharing</span>
                </Button>
              ) : (
                <>
                  <p className="min-w-0 truncate text-xs leading-6 text-muted-foreground" title={who}>
                    {who}
                  </p>
                  {signedIn && w >= 380 && (
                    <Button variant="ghost" size="xs" onClick={() => go('settings')}>
                      Share…
                    </Button>
                  )}
                </>
              )}
            </div>
          )}
        </div>
        {aside && state('shrink-0')}
      </div>
    </WidgetCard>
  );
}
