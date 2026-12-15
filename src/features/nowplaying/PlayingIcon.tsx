import type { CSSProperties } from 'react';
import { useMotionOff } from '@/features/camera/useMotionOff';
import { cn } from '@/lib/cn';
import './nowplaying.css';

/**
 * The "music is playing" badge: a small vinyl record — a near-black disc with two soft highlights that turn slowly, a label in the
 * accent colour and, behind it, a ring of the accent that breathes out and fades. It sits on avatars, in "Listening now" rows, in the
 * Home widget. Decorative (aria-hidden): whatever shows it says "listening" in words too.
 *
 * Still — the disc at rest, a faint steady halo — when the person turned animations off (Settings → Animations, or the OS setting);
 * and when `playing` is false (a paused track: also dimmed, no halo).
 *
 * `size` is the disc's width in px, or "fill" to take the size of whatever holds it (the avatar badge does).
 */
export function PlayingIcon({ size = 14, playing = true, className }: { size?: number | 'fill'; playing?: boolean; className?: string }) {
  const motionOff = useMotionOff();
  const px = size === 'fill' ? null : size;
  return (
    <span
      aria-hidden="true"
      data-playing-icon=""
      data-state={playing && !motionOff ? 'live' : 'still'}
      data-dim={playing ? undefined : ''}
      // grooves only where there are enough pixels to draw them without a moiré
      data-detail={px !== null && px >= 16 ? '' : undefined}
      className={cn('np-vinyl', size === 'fill' && 'np-vinyl-fill', className)}
      style={px === null ? undefined : ({ '--np-size': `${px}px` } as CSSProperties)}
    >
      <span className="np-disc" />
    </span>
  );
}
