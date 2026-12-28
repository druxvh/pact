import { Heart } from 'lucide-react';
import { type CSSProperties, useState } from 'react';
import { Tooltip } from '@/components/ui/Tooltip';
import { useMotionOff } from '@/features/camera/useMotionOff';
import { cn } from '@/lib/cn';
import { notify } from '@/lib/toast';
import './activity.css';
import { heartFailure } from './describe';
import { useActivityStore, useEngagement, useMyId } from './hooks';
import { canonicalId } from './people';
import type { MessageContext, SubjectRef } from './types';

const ANGLES = [0, 60, 120, 180, 240, 300];

/** How a count is drawn on a small control: the number, or "99+" from a hundred up (the accessible name keeps the real number). */
export const countLabel = (n: number): string => (n > 99 ? '99+' : String(n));

/** The two sizes of a heart control: `sm` is the compact card's (24px tall, 14px heart), `md` the roomy one's. */
const SIZES = { sm: { box: 'h-6 text-[11.5px]', glyph: 14 }, md: { box: 'h-7 text-xs', glyph: 16 } } as const;
export type HeartSize = keyof typeof SIZES;

/** The heart itself: an outline, or filled when liked; when it is given it pops and six dots fly out. Decorative — the button names it. */
export function HeartGlyph({ liked, burst = 0, motionOff, size = 16 }: { liked: boolean; burst?: number; motionOff: boolean; size?: number }) {
  return (
    <span
      key={burst}
      aria-hidden="true"
      className="act-heart"
      data-liked={liked ? '' : undefined}
      data-pop={burst > 0 ? '' : undefined}
      data-burst={burst > 0 ? '' : undefined}
      data-motion={motionOff ? 'off' : 'on'}
      style={size === 16 ? undefined : ({ '--act-heart-size': `${size}px` } as CSSProperties)}
    >
      <Heart strokeWidth={2} />
      {ANGLES.map((a) => (
        <i key={a} style={{ '--a': `${a}deg` } as CSSProperties} />
      ))}
    </span>
  );
}

/** "3 hearts" — for the accessible name. */
const hearts = (n: number) => `${n} ${n === 1 ? 'heart' : 'hearts'}`;

/**
 * A heart on a note or on someone's song. Everyone sees how many people gave one; you see whether you did. It is optimistic: the count
 * moves at once, and if the server says no, the count goes back and you are told. It never offers a heart on your own things — you see the
 * number, not a button. A small icon button with its count beside it (nothing for none, "99+" past a hundred).
 *
 * `what` completes the accessible name ("Like Maya’s note"); `aria-pressed` carries whether you already did.
 */
export function HeartButton({
  subject,
  context,
  what,
  size = 'sm',
  className,
}: {
  subject: SubjectRef;
  context: MessageContext;
  what: string;
  size?: HeartSize;
  className?: string;
}) {
  const e = useEngagement(subject);
  const me = useMyId();
  const motionOff = useMotionOff();
  const [burst, setBurst] = useState(0);
  const own = me !== null && canonicalId(subject.ownerId) === me;
  const dim = SIZES[size];

  if (own) {
    return (
      <Tooltip content={`Hearts on your ${subject.kind === 'note' ? 'note' : 'song'}`}>
        <span className={cn('inline-flex items-center gap-1 px-1.5 text-muted-foreground', dim.box, className)}>
          <Heart className="shrink-0" style={{ width: dim.glyph, height: dim.glyph }} aria-hidden="true" />
          <span className="tabular-nums">
            {countLabel(e.likes)}
            <span className="sr-only">
              {' '}
              {e.likes === 1 ? 'heart' : 'hearts'} on your {subject.kind === 'note' ? 'note' : 'song'}
            </span>
          </span>
        </span>
      </Tooltip>
    );
  }

  const liked = e.likedByMe;
  const press = () => {
    if (!liked) setBurst((n) => n + 1);
    useActivityStore
      .getState()
      .toggleLike(subject, context)
      .catch((err) => {
        const f = heartFailure(err, subject.kind);
        notify.error(f.title, f.description);
      });
  };

  return (
    <button
      type="button"
      aria-pressed={liked}
      aria-label={`Like ${what}${e.likes > 0 ? `, ${hearts(e.likes)}` : ''}`}
      onClick={press}
      className={cn(
        'inline-flex items-center gap-1 rounded-md px-1.5 font-medium transition-[background-color,color,transform,translate,scale] duration-150 hover:bg-accent active:scale-95',
        dim.box,
        liked ? 'text-destructive-text' : 'text-muted-foreground hover:text-foreground',
        className,
      )}
    >
      <HeartGlyph liked={liked} burst={burst} motionOff={motionOff} size={dim.glyph} />
      {e.likes > 0 && <span className="tabular-nums">{countLabel(e.likes)}</span>}
    </button>
  );
}
