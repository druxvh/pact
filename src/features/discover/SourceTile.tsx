import { type CSSProperties, useState } from 'react';
import { cn } from '@/lib/cn';
import { initialsOf, sourceHue } from './logic';

const SIZES = { xs: 'size-5 text-[9px]', sm: 'size-6 text-[10px]', md: 'size-8 text-xs', lg: 'size-10 text-sm' } as const;

/** A publication's mark: its initials on a quiet tint of a colour that is always the same for that source. No network, no logos to license. */
export function SourceTile({ source, size = 'sm', className }: { source: { id: string; name: string }; size?: keyof typeof SIZES; className?: string }) {
  return (
    <span
      aria-hidden="true"
      style={{ '--h': sourceHue(source.id) } as CSSProperties}
      className={cn(
        'inline-grid shrink-0 select-none place-items-center rounded-md font-semibold tracking-tight',
        'bg-[oklch(0.93_0.05_var(--h))] text-[oklch(0.4_0.11_var(--h))] dark:bg-[oklch(0.32_0.07_var(--h))] dark:text-[oklch(0.88_0.08_var(--h))]',
        SIZES[size],
        className,
      )}
    >
      {initialsOf(source.name)}
    </span>
  );
}

/**
 * What stands in for a missing picture (many feeds ship none — DW, CNBC, ESPN, Hacker News…): a tinted tile in the source's colour with
 * a soft glow, the page's own dotted grid fading across it, and the source's initials — so a card never looks broken, and a row of them
 * looks like a design rather than a gap. Light and dark each get their own tones.
 */
export function CoverPlaceholder({ source, className }: { source: { id: string; name: string }; className?: string }) {
  return (
    <div
      aria-hidden="true"
      style={{ '--h': sourceHue(source.id) } as CSSProperties}
      className={cn(
        'relative grid size-full select-none place-items-center overflow-hidden',
        'bg-[oklch(0.95_0.025_var(--h))] dark:bg-[oklch(0.27_0.04_var(--h))]',
        className,
      )}
    >
      <span
        className={cn(
          'absolute inset-0',
          'bg-[radial-gradient(120%_95%_at_8%_0%,oklch(0.82_0.11_var(--h)/0.55),transparent_62%),radial-gradient(90%_80%_at_100%_100%,oklch(0.78_0.1_calc(var(--h)+55)/0.4),transparent_65%)]',
          'dark:bg-[radial-gradient(120%_95%_at_8%_0%,oklch(0.5_0.12_var(--h)/0.55),transparent_62%),radial-gradient(90%_80%_at_100%_100%,oklch(0.42_0.1_calc(var(--h)+55)/0.5),transparent_65%)]',
        )}
      />
      <span
        className={cn(
          'absolute inset-0 [background-size:14px_14px] [mask-image:linear-gradient(135deg,black,transparent_75%)]',
          'bg-[radial-gradient(oklch(0.45_0.08_var(--h)/0.4)_1px,transparent_1.3px)] dark:bg-[radial-gradient(oklch(0.85_0.06_var(--h)/0.32)_1px,transparent_1.3px)]',
        )}
      />
      <span className="relative text-4xl font-semibold tracking-tight text-[oklch(0.45_0.12_var(--h)/0.7)] dark:text-[oklch(0.86_0.09_var(--h)/0.62)]">
        {initialsOf(source.name)}
      </span>
    </div>
  );
}

/** A story's picture, loaded lazily and without a Referer; falls back to the placeholder if it can't be loaded. */
export function Cover({
  src,
  source,
  className,
  imgClassName,
  priority,
}: {
  src: string | null;
  source: { id: string; name: string };
  className?: string;
  imgClassName?: string;
  priority?: boolean;
}) {
  // What is known is about ONE address: the reader (and the top story) show the next story in the same place, and its picture starts over.
  const [seen, setSeen] = useState<{ src: string | null; state: 'ok' | 'failed' } | null>(null);
  const state = seen?.src === src ? seen.state : 'loading';
  return (
    <div className={cn('relative overflow-hidden bg-muted', className)}>
      {(!src || state === 'failed') && <CoverPlaceholder source={source} className="absolute inset-0" />}
      {src && state !== 'failed' && (
        <img
          src={src}
          alt=""
          loading={priority ? 'eager' : 'lazy'}
          decoding="async"
          referrerPolicy="no-referrer"
          draggable={false}
          onLoad={() => setSeen({ src, state: 'ok' })}
          onError={() => setSeen({ src, state: 'failed' })}
          className={cn(
            'size-full object-cover transition-[opacity,scale] duration-500 ease-out-expo',
            state === 'ok' ? 'opacity-100' : 'opacity-0',
            imgClassName,
          )}
        />
      )}
    </div>
  );
}
