import { Avatar, type AvatarProps } from '@/components/ui/Avatar';
import { useNote } from '@/features/activity/hooks';
import { NoteBubble, NotePopover } from '@/features/activity/NoteView';
import { cn } from '@/lib/cn';
import { useListening } from './hooks';

/**
 * An `Avatar` that also shows the "listening now" badge when that person is. Pass the account id; without one it is a plain avatar.
 *
 * `note` also shows their note (24 hours, see features/activity) as a small chip above the avatar when they have one. Every kind of chip
 * opens out into the whole note when it is pointed at for a moment (350 ms of rest — never at once, and never just because the avatar was
 * touched) — see `NoteBubble`. What differs is what else a chip is:
 *  - `"bubble"`: decoration, safe inside a button (a chat-list row); a click on it is a click on the row.
 *  - `"peek"`: a button of its own (keyboard focus and a tap open the note too) — for places that aren't a button, like a profile card.
 *  - `"tap"`: a button that also opens the note's card, with the heart, comments and a private reply, when it is pressed.
 * Off by default — a long list of messages shouldn't sprout a chip on every line.
 */
export function PersonAvatar({ userId, note, ...props }: AvatarProps & { userId: string | null | undefined; note?: 'bubble' | 'peek' | 'tap' }) {
  const listening = useListening(userId);
  const current = useNote(note ? userId : null);
  const avatar = <Avatar {...props} listening={listening !== null} />;
  if (!note || !current) return avatar;
  return (
    // A row gets a little taller when the person has a note: the chip has its own space above the avatar and never sits on the row above.
    <span className={cn('act-bubble-host relative inline-flex shrink-0', props.size !== 'xl' && 'mt-[19px]')}>
      {avatar}
      {note === 'tap' ? (
        <NotePopover note={current}>
          <NoteBubble note={current} interactive />
        </NotePopover>
      ) : (
        <NoteBubble note={current} interactive={note === 'peek'} />
      )}
    </span>
  );
}
