import { Tooltip } from '@/components/ui/Tooltip';
import { PlayingIcon } from '@/features/nowplaying/PlayingIcon';
import { cn } from '@/lib/cn';
import { hueFrom, initials } from '@/lib/format';
import { useImageFallback } from '@/lib/offlineImage';

const SIZES = {
  xs: 'size-5 text-[9px]',
  sm: 'size-6 text-[10px]',
  md: 'size-8 text-xs',
  lg: 'size-10 text-sm',
  xl: 'size-14 text-lg',
} as const;

/** Corner radius scales with the avatar but never exceeds rounded-lg. */
const RADIUS = { xs: 'rounded-sm', sm: 'rounded-md', md: 'rounded-lg', lg: 'rounded-lg', xl: 'rounded-lg' } as const;

/**
 * The "listening now" badge sits on the top-right corner (the presence dot is bottom-right): the vinyl (PlayingIcon) at 12–20 px, set off from
 * the picture by a ring in the card colour (a ring, not a border, so the record itself keeps the whole size).
 */
const LISTENING = {
  xs: 'size-3 ring-1',
  sm: 'size-3.5 ring-1',
  md: 'size-4 ring-2',
  lg: 'size-[18px] ring-2',
  xl: 'size-5 ring-2',
} as const;

export type PresenceStatus = 'online' | 'away' | 'offline';

export type AvatarProps = {
  name: string;
  src?: string;
  size?: keyof typeof SIZES;
  status?: PresenceStatus;
  /** Music is playing in this person's browser right now (see features/nowplaying): adds a small spinning-record badge. */
  listening?: boolean;
  className?: string;
};

/** Deterministic gradient avatar — same name, same colour, everywhere. */
export function Avatar({ name, src, size = 'md', status, listening, className }: AvatarProps) {
  const hue = hueFrom(name || '?');
  const picture = useImageFallback(src);
  return (
    <span
      className={cn('relative inline-flex shrink-0 select-none items-center justify-center font-semibold text-white', RADIUS[size], SIZES[size], className)}
      style={{ background: `linear-gradient(135deg, oklch(0.6 0.15 ${hue}), oklch(0.46 0.16 ${(hue + 45) % 360}))` }}
      aria-hidden={status || listening ? undefined : true}
    >
      {src && picture.show ? (
        <img src={src} alt="" loading="lazy" decoding="async" onError={picture.onError} className="size-full rounded-[inherit] object-cover" />
      ) : (
        initials(name)
      )}
      {status && (
        <span
          role="img"
          aria-label={status}
          className={cn(
            'absolute -bottom-px -right-px size-[32%] min-h-2 min-w-2 rounded-full border-2 border-card',
            status === 'online' && 'bg-success',
            status === 'away' && 'bg-warning',
            status === 'offline' && 'bg-subtle-foreground',
          )}
        />
      )}
      {listening && (
        // the shared tooltip (500 ms rest, fades in) instead of the browser's own `title` bubble, which pops up unstyled and late
        <Tooltip content="Listening now" side="top">
          <span
            role="img"
            aria-label="Listening to music"
            className={cn('absolute -right-1 -top-1 grid place-items-center rounded-full ring-card', LISTENING[size])}
          >
            <PlayingIcon size="fill" />
          </span>
        </Tooltip>
      )}
    </span>
  );
}

export function AvatarGroup({ people, max = 4, size = 'sm' }: { people: Array<{ id: string; name: string }>; max?: number; size?: keyof typeof SIZES }) {
  const shown = people.slice(0, max);
  const extra = people.length - shown.length;
  return (
    <div className="flex items-center -space-x-1.5">
      {shown.map((p) => (
        <Avatar key={p.id} name={p.name} size={size} className="ring-2 ring-card" />
      ))}
      {extra > 0 && (
        <span className={cn('inline-flex items-center justify-center bg-muted font-medium text-muted-foreground ring-2 ring-card', RADIUS[size], SIZES[size])}>
          +{extra}
        </span>
      )}
    </div>
  );
}
