import type { ReactNode } from 'react';
import { PersonAvatar } from '@/features/nowplaying/PersonAvatar';
import { cn } from '@/lib/cn';
import { useMyId } from './hooks';
import { canonicalId, usePerson } from './people';

/**
 * The head of a feed card, on one line: a 28px avatar, the name, and a quiet line after it ("5m ago · 23h left", or "Listening now").
 * When the room is short the name gives way first (cut with an ellipsis, never wrapped); the quiet line stays whole.
 * `trailing` is at the far end (an "Edit" button on your own note). The avatar carries the "listening now" badge, like every avatar.
 */
export function ActivityHeader({ ownerId, line, trailing, className }: { ownerId: string; line?: ReactNode; trailing?: ReactNode; className?: string }) {
  const person = usePerson(ownerId);
  const me = useMyId();
  const mine = me !== null && canonicalId(ownerId) === me;
  return (
    <header className={cn('flex min-h-7 items-center gap-2', className)}>
      <PersonAvatar userId={ownerId} name={person.name} src={person.avatarUrl} size="md" className="size-7 text-[11px]" />
      <p className="flex min-w-0 flex-1 items-baseline gap-1.5">
        <span className="min-w-0 truncate text-[13px] font-medium leading-tight" dir="auto">
          {person.name}
          {/* (a profile with no name of its own is already called "You": no "You (you)") */}
          {mine && person.name !== 'You' && <span className="font-normal text-subtle-foreground"> (you)</span>}
        </span>
        {line && <span className="shrink-0 text-[11.5px] leading-none text-subtle-foreground">{line}</span>}
      </p>
      {trailing}
    </header>
  );
}
