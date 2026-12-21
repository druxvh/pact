import { Copy, CornerUpLeft, Disc3, Smile, Trash2 } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useState } from 'react';
import { IconButton, Popover, PopoverContent, PopoverTrigger } from '@/components/ui';
import { AttachmentView } from '@/features/chat/AttachmentView';
import { BubbleRow, bubbleBox, bubbleSurface, quoteBox, quoteTone } from '@/features/chat/Bubble';
import { EmojiPicker } from '@/features/chat/EmojiPicker';
import { QUICK_REACTIONS } from '@/features/chat/emoji-data';
import { GifImage } from '@/features/chat/GifImage';
import { gifUrl, snippet } from '@/features/chat/gif';
import { Linkified } from '@/features/chat/Linkified';
import { PersonHover } from '@/features/chat/PersonHover';
import type { RunPosition } from '@/features/chat/rows';
import type { Message } from '@/features/chat/types';
import { PersonAvatar } from '@/features/nowplaying/PersonAvatar';
import { findRoomCode } from '@/features/party/roomCode';
import { copyText } from '@/lib/clipboard';
import { cn } from '@/lib/cn';
import { FLAG_INFO, useFlag } from '@/lib/flags';
import { spring } from '@/lib/motion';
import { ME_ID } from '@/store/useUserStore';
import type { Person } from '@/types/user';

type Props = {
  message: Message;
  sender?: Person;
  position: RunPosition;
  showName: boolean;
  replyTarget?: Message;
  replyAuthor?: string;
  onReply: (m: Message) => void;
  onReact: (m: Message, emoji: string) => void;
  onDelete: (m: Message) => void;
  onJump: (id: string) => void;
  onJoinParty: (code: string) => void;
};

export function MessageBubble({ message: m, sender, position, showName, replyTarget, replyAuthor, onReply, onReact, onDelete, onJump, onJoinParty }: Props) {
  const mine = m.senderId === ME_ID;
  const [pickerOpen, setPickerOpen] = useState(false);
  const partyOn = useFlag('party');
  const showAvatar = !mine && (position === 'last' || position === 'single');

  if (m.deleted) {
    return (
      <div className={cn('flex px-1', mine ? 'justify-end' : 'justify-start pl-10')}>
        <p className="rounded-lg border border-dashed px-3 py-1.5 text-xs italic text-subtle-foreground">Message deleted</p>
      </div>
    );
  }

  const gif = !m.attachments?.length ? gifUrl(m.body) : null;
  const hasText = m.body.trim().length > 0 && !gif;
  const partyCode = findRoomCode(m.body);
  const emojiOnly = hasText && !m.attachments?.length && /^(\p{Extended_Pictographic}|\p{Emoji_Component}|\s){1,6}$/u.test(m.body.trim());

  return (
    <BubbleRow
      mine={mine}
      position={position}
      messageId={m.id}
      time={m.createdAt}
      avatar={
        showAvatar &&
        sender && (
          <PersonHover person={sender}>
            <span className="inline-flex">
              <PersonAvatar userId={sender.id} name={sender.displayName} src={sender.avatarUrl} size="md" />
            </span>
          </PersonHover>
        )
      }
      name={
        showName &&
        sender && (
          <PersonHover person={sender} focusable side="bottom">
            <span className="mb-0.5 ml-1 rounded-sm text-[11px] font-medium text-muted-foreground">{sender.displayName}</span>
          </PersonHover>
        )
      }
      below={
        m.reactions &&
        m.reactions.length > 0 && (
          <div className="-mt-1 flex flex-wrap gap-1 px-1">
            <AnimatePresence initial={false}>
              {m.reactions.map((r) => {
                const reacted = r.by.includes(ME_ID);
                return (
                  <motion.button
                    key={r.emoji}
                    layout
                    initial={{ scale: 0.4, opacity: 0 }}
                    animate={{ scale: 1, opacity: 1 }}
                    exit={{ scale: 0.4, opacity: 0 }}
                    transition={spring.bouncy}
                    type="button"
                    onClick={() => onReact(m, r.emoji)}
                    aria-label={`${r.emoji} ${r.by.length} ${reacted ? '(you reacted)' : ''}`}
                    aria-pressed={reacted}
                    className={cn(
                      'flex h-6 items-center gap-1 rounded-lg border bg-card px-1.5 text-xs shadow-xs transition-colors',
                      reacted ? 'border-brand/50 bg-brand-soft text-brand-text' : 'hover:bg-accent',
                    )}
                  >
                    <span className="text-[13px]">{r.emoji}</span>
                    {r.by.length > 1 && <span className="tabular font-medium">{r.by.length}</span>}
                  </motion.button>
                );
              })}
            </AnimatePresence>
          </div>
        )
      }
    >
      <div className="group/bubble relative max-w-full">
        {/* hover actions: shown while the bubble (or something in it) is hovered or focused. They sit over the sender's name in groups, so
            while hidden they must not catch the pointer (or the name couldn't be hovered), and they don't follow the whole row. */}
        <div
          className={cn(
            'pointer-events-none absolute -top-4 z-10 flex items-center gap-0.5 rounded-lg border bg-popover p-0.5 opacity-0 shadow-md transition-opacity duration-150',
            'group-focus-within/bubble:pointer-events-auto group-focus-within/bubble:opacity-100 group-hover/bubble:pointer-events-auto group-hover/bubble:opacity-100',
            'data-[open=true]:pointer-events-auto data-[open=true]:opacity-100',
            mine ? 'right-1' : 'left-1',
          )}
          data-open={pickerOpen}
        >
          {QUICK_REACTIONS.slice(0, 3).map((e) => (
            <button
              key={e}
              type="button"
              onClick={() => onReact(m, e)}
              aria-label={`React ${e}`}
              className="grid size-7 place-items-center rounded-lg text-sm transition-transform hover:scale-125 hover:bg-accent"
            >
              {e}
            </button>
          ))}
          <Popover open={pickerOpen} onOpenChange={setPickerOpen}>
            <PopoverTrigger render={<IconButton label="More reactions" size="icon-sm" tooltip={false} />}>
              <Smile />
            </PopoverTrigger>
            <PopoverContent align={mine ? 'end' : 'start'} className="p-0">
              <EmojiPicker
                onPick={(e) => {
                  onReact(m, e);
                  setPickerOpen(false);
                }}
              />
            </PopoverContent>
          </Popover>
          <IconButton label="Reply" size="icon-sm" tooltip={false} onClick={() => onReply(m)}>
            <CornerUpLeft />
          </IconButton>
          {hasText && (
            <IconButton label="Copy text" size="icon-sm" tooltip={false} onClick={() => void copyText(m.body, 'Message copied')}>
              <Copy />
            </IconButton>
          )}
          {mine && (
            <IconButton label="Delete message" variant="danger" size="icon-sm" tooltip={false} onClick={() => onDelete(m)}>
              <Trash2 />
            </IconButton>
          )}
        </div>

        <div
          className={cn(
            'overflow-hidden text-[14px] leading-relaxed',
            emojiOnly ? 'bg-transparent text-4xl leading-none' : bubbleBox,
            !emojiOnly && bubbleSurface({ mine, position }),
            (m.attachments?.length || gif) && !hasText && 'bg-transparent p-0',
          )}
        >
          {replyTarget && (
            <button
              type="button"
              onClick={() => onJump(replyTarget.id)}
              className={cn(quoteBox, 'mb-1.5 transition-colors', quoteTone(mine), mine ? 'hover:bg-brand-foreground/15' : 'hover:bg-background')}
            >
              <span className="block font-medium opacity-80">{replyAuthor}</span>
              <span className="line-clamp-1 opacity-80">{replyTarget.deleted ? 'Message deleted' : snippet(replyTarget.body) || 'Attachment'}</span>
            </button>
          )}
          {m.attachments?.length ? (
            <div className={cn('flex flex-col gap-1.5', hasText && 'mb-1.5')}>
              {m.attachments.map((a) => (
                <AttachmentView key={a.id} attachment={a} />
              ))}
            </div>
          ) : null}
          {gif && <GifImage url={gif} />}
          {hasText && (
            <p dir="auto" className="whitespace-pre-wrap break-words">
              <Linkified text={m.body} />
            </p>
          )}
          {partyCode && !partyOn && <p className="mt-2 text-xs opacity-80">{FLAG_INFO.party.off}</p>}
          {partyCode && partyOn && (
            <button
              type="button"
              onClick={() => onJoinParty(partyCode)}
              className={cn(
                'mt-2 flex w-full items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-[filter,transform] active:scale-[0.97]',
                mine ? 'bg-brand-foreground text-brand hover:brightness-125' : 'bg-brand text-brand-foreground hover:brightness-110',
              )}
            >
              <Disc3 className="size-3.5" /> Join the party
            </button>
          )}
        </div>
      </div>
    </BubbleRow>
  );
}
