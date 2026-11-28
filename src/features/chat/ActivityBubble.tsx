import { Heart } from 'lucide-react';
import { useState } from 'react';
import { type ActivityMessage, MESSAGE_MAX } from '@/features/activity/types';
import { AccountHover } from '@/features/chat/AccountHover';
import { BubbleRow, bubbleBox, bubbleSurface } from '@/features/chat/Bubble';
import { ContextQuote } from '@/features/chat/ContextQuote';
import { GifImage } from '@/features/chat/GifImage';
import { gifUrl } from '@/features/chat/gif';
import type { RunPosition } from '@/features/chat/rows';
import { aboutLine, likeSentence, type ThreadItem } from '@/features/chat/threadItems';
import { PersonAvatar } from '@/features/nowplaying/PersonAvatar';
import { cleanText } from '@/features/nowplaying/track';
import { cn } from '@/lib/cn';

/** A message that is nothing but a GIF has no bubble round it (a GIF sent in reply to a note still carries the note's quote, so it keeps one). */
const isGifOnly = (item: ThreadItem): boolean => item.kind !== 'likes' && !item.message.context && gifUrl(cleanText(item.message.body, MESSAGE_MAX)) !== null;

/** A group of likes shows this many of the things liked; the rest are one tap away. */
export const LIKES_SHOWN = 3;

/** A like (or several in a row): "♥ liked your song" with what was liked set into the bubble. */
function LikesContent({ likes, mine }: { likes: readonly ActivityMessage[]; mine: boolean }) {
  const [all, setAll] = useState(false);
  const shown = all ? likes : likes.slice(0, LIKES_SHOWN);
  const single = likes.length === 1;
  return (
    <>
      <p className="flex items-center gap-1.5 text-[13px] font-medium leading-snug">
        <Heart className={cn('size-3.5 shrink-0 fill-current', !mine && 'text-destructive-text')} aria-hidden="true" />
        {likeSentence(likes, mine)}
      </p>
      <div className="mt-1.5 space-y-1.5">
        {shown.map((m) => (m.context ? <ContextQuote key={m.id} context={m.context} mine={mine} size={single ? 'md' : 'sm'} /> : null))}
      </div>
      {likes.length > LIKES_SHOWN && (
        <button
          type="button"
          aria-expanded={all}
          onClick={() => setAll((v) => !v)}
          className="mt-1.5 rounded-sm text-xs font-medium opacity-80 underline-offset-2 transition-opacity hover:underline hover:opacity-100"
        >
          {all ? 'Show fewer' : `Show ${likes.length - LIKES_SHOWN} more`}
        </button>
      )}
    </>
  );
}

/** A comment or a private reply: the quote of what it was about (when it was about something) over the words. */
function TextContent({ m, mine }: { m: ActivityMessage; mine: boolean }) {
  const text = cleanText(m.body, MESSAGE_MAX);
  const gif = gifUrl(text);
  return (
    <>
      {m.context && m.kind !== 'like' && <ContextQuote context={m.context} mine={mine} title={aboutLine(m.kind, m.context, mine)} className="mb-1.5" />}
      {gif ? <GifImage url={gif} /> : <p className="whitespace-pre-wrap break-words">{text}</p>}
    </>
  );
}

/**
 * One entry of a real person's thread, as a chat bubble: theirs on the left with their avatar, yours on the right, joined into runs, with the
 * time under the last of a run — exactly the bubbles of the other chats. A reply or comment carries the quote of the note or song it was
 * about; a like is a compact bubble with that quote inside it.
 */
export function ActivityBubble({
  item,
  position,
  personId,
  person,
  me,
}: {
  item: ThreadItem;
  position: RunPosition;
  /** The other person's account id, and who they are (name and picture, for their avatar). */
  personId: string;
  person: { name: string; avatarUrl?: string };
  me: string;
}) {
  const mine = item.senderId === me;
  const showAvatar = !mine && (position === 'last' || position === 'single');
  const stamp = item.kind === 'likes' ? (item.messages.at(-1)?.createdAt ?? item.createdAt) : item.createdAt;
  return (
    <BubbleRow
      mine={mine}
      position={position}
      messageId={item.id}
      time={stamp}
      avatar={
        showAvatar && (
          <AccountHover userId={personId}>
            <span className="inline-flex">
              <PersonAvatar userId={personId} name={person.name} src={person.avatarUrl} size="md" />
            </span>
          </AccountHover>
        )
      }
    >
      <div
        data-kind={item.kind === 'likes' ? 'like' : item.message.kind}
        className={cn(bubbleBox, bubbleSurface({ mine, position }), isGifOnly(item) && 'bg-transparent p-0')}
      >
        {item.kind === 'likes' ? <LikesContent likes={item.messages} mine={mine} /> : <TextContent m={item.message} mine={mine} />}
      </div>
    </BubbleRow>
  );
}
