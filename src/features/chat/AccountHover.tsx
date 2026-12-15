import type { ReactElement } from 'react';
import { ProfileHover } from '@/components/ProfileCard';
import { usePerson } from '@/features/activity/people';
import { useListening } from '@/features/nowplaying/hooks';

/**
 * Hover a real person's avatar or name (in Direct messages) for their card — what they do, their bio and links when we may read their
 * profile, their note and what they are listening to now. Wraps one element (rendered as the trigger, so layout and clicks are untouched);
 * for someone we can't even name there is nothing to show, and it stays quiet. The simulated friends have `PersonHover`.
 */
export function AccountHover({
  userId,
  children,
  ...rest
}: {
  userId: string;
  children: ReactElement<Record<string, unknown>>;
  /** Make the trigger a tab stop so keyboard users get the card too (names; not things that are already buttons). */
  focusable?: boolean;
  side?: 'top' | 'right' | 'bottom' | 'left';
  align?: 'start' | 'center' | 'end';
}) {
  const person = usePerson(userId);
  const listening = useListening(userId);
  return (
    <ProfileHover
      person={{
        name: person.name,
        username: person.username,
        role: person.designation,
        bio: person.bio,
        avatarUrl: person.avatarUrl,
        links: person.links,
        listening,
        userId,
      }}
      disabled={!person.known}
      {...rest}
    >
      {children}
    </ProfileHover>
  );
}
