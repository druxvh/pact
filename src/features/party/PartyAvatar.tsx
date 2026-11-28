import { useEffect, useState } from 'react';
import { Avatar, type AvatarProps } from '@/components/ui';
import { cn } from '@/lib/cn';
import { avatarSrc } from './vibeparty/identity';

/**
 * `src` once it has really loaded — `undefined` while it loads and if it can't be (so a missing or broken picture shows the coloured
 * initials, never a broken-image icon). The browser keeps what it fetched here, so the `<img>` that follows is instant.
 */
export function useLoadedImage(src: string | undefined): string | undefined {
  const [loaded, setLoaded] = useState<string | undefined>(undefined);
  useEffect(() => {
    setLoaded(undefined);
    if (!src) return;
    let alive = true;
    const img = new Image();
    img.referrerPolicy = 'no-referrer';
    img.onload = () => alive && setLoaded(src);
    img.src = src;
    return () => {
      alive = false;
      img.onload = null;
    };
  }, [src]);
  return loaded;
}

export type Who = { name: string; username?: string; avatar?: string };

/** A picture (or the coloured initials until it has loaded, or when it can't). */
export function PictureAvatar({ name, src, size = 'sm', className }: Pick<AvatarProps, 'size' | 'className'> & { name: string; src?: string }) {
  return <Avatar name={name} src={useLoadedImage(src)} size={size} className={className} />;
}

/** A room member or the signed-in account: the picture comes from their avatar PATH, with an address built here (identity.ts `avatarSrc`). */
export function MemberAvatar({ who, size = 'sm', className }: { who: Who } & Pick<AvatarProps, 'size' | 'className'>) {
  return <PictureAvatar name={who.name} src={avatarSrc(who.avatar)} size={size} className={className} />;
}

/** A few members as an overlapping stack, with "+N" for the rest. */
export function MemberStack({
  members,
  max = 4,
  size = 'sm',
  className,
}: { members: ReadonlyArray<Who & { id: string }>; max?: number } & Pick<AvatarProps, 'size' | 'className'>) {
  const shown = members.slice(0, max);
  const extra = members.length - shown.length;
  return (
    <span className={cn('flex items-center -space-x-1', className)}>
      {shown.map((m) => (
        <MemberAvatar key={m.id} who={m} size={size} className="ring-2 ring-card" />
      ))}
      {extra > 0 && (
        <span
          className={cn(
            'inline-flex shrink-0 items-center justify-center rounded-md bg-muted text-[10px] font-medium text-muted-foreground ring-2 ring-card',
            size === 'xs' ? 'size-5' : 'size-6',
          )}
        >
          +{extra}
        </span>
      )}
    </span>
  );
}
