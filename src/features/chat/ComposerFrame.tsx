import { Send, Smile } from 'lucide-react';
import { type ClipboardEvent, type KeyboardEvent, type ReactNode, type RefObject, useState } from 'react';
import { IconButton, Popover, PopoverContent, PopoverTrigger } from '@/components/ui';
import { EmojiPicker } from '@/features/chat/EmojiPicker';
import { GifPicker } from '@/features/community/GifPicker';
import { cn } from '@/lib/cn';
import { GifOffButton, useFlag } from '@/lib/flags';

/** What is left in the box once `sent` has gone out: anything typed after it while it was on its way. */
export const typedSince = (sent: string, now: string): string => (now.startsWith(sent) ? now.slice(sent.length).trimStart() : now);

/**
 * How every message box in Direct messages looks: the bar on top, the rounded field with an emoji button, the text, a count of what is
 * left near the limit, and the round send button; a hint line underneath. The simulated chats' composer (drafts, replies, pictures) and a
 * real person's (text only) are both built on it, so they cannot drift apart. It owns the text field's look and the emoji picker;
 * everything about what is typed and sent belongs to the caller.
 */
export function ComposerFrame({
  value,
  onValueChange,
  onSend,
  canSend,
  textareaRef,
  placeholder = 'Message…',
  limit,
  warnWithin,
  hardLimit = false,
  onGif,
  gifDisabled = false,
  tools,
  above,
  hint,
  onKeyDown,
  onPaste,
}: {
  value: string;
  onValueChange: (next: string) => void;
  onSend: () => void;
  canSend: boolean;
  textareaRef: RefObject<HTMLTextAreaElement | null>;
  placeholder?: string;
  /** The longest the text may be. Within `warnWithin` characters of it a count of what is left shows (in red once over). */
  limit: number;
  warnWithin: number;
  /** The field refuses to grow past the limit, instead of letting it be passed (and the send button turning off). */
  hardLimit?: boolean;
  /** Shows a GIF button after the emoji one: the picked GIF's link, to be sent as a message of its own (what is typed stays in the box). */
  onGif?: (url: string) => void;
  gifDisabled?: boolean;
  /** More buttons after the emoji one (attach a picture…). */
  tools?: ReactNode;
  /** Above the field: the message being replied to, the pictures about to be sent. */
  above?: ReactNode;
  hint: ReactNode;
  onKeyDown?: (e: KeyboardEvent<HTMLTextAreaElement>) => void;
  onPaste?: (e: ClipboardEvent<HTMLTextAreaElement>) => void;
}) {
  const [pickerOpen, setPickerOpen] = useState(false);
  const [gifOpen, setGifOpen] = useState(false);
  const gifsOn = useFlag('gifs'); // switched off by the owner (lib/flags): the button explains itself and does nothing
  const left = limit - value.length;

  const insertEmoji = (emoji: string) => {
    const el = textareaRef.current;
    const s = el?.selectionStart ?? value.length;
    const e = el?.selectionEnd ?? value.length;
    onValueChange(value.slice(0, s) + emoji + value.slice(e));
    requestAnimationFrame(() => {
      el?.focus();
      el?.setSelectionRange(s + emoji.length, s + emoji.length);
    });
  };

  return (
    <div className="border-t bg-background/60 p-3">
      {above}
      <div
        className={cn(
          'flex items-end gap-1 rounded-lg border bg-card px-2 py-1.5 transition-[border-color,box-shadow] duration-150',
          'focus-within:border-ring focus-within:ring-4 focus-within:ring-ring/15',
        )}
      >
        <Popover open={pickerOpen} onOpenChange={setPickerOpen}>
          <PopoverTrigger render={<IconButton label="Emoji" size="icon" className="shrink-0" />}>
            <Smile />
          </PopoverTrigger>
          <PopoverContent side="top" align="start" className="p-0">
            <EmojiPicker onPick={insertEmoji} />
          </PopoverContent>
        </Popover>
        {onGif && !gifsOn && <GifOffButton />}
        {onGif && gifsOn && (
          <Popover open={gifOpen} onOpenChange={setGifOpen}>
            <PopoverTrigger render={<IconButton label="Add a GIF" size="icon" className="shrink-0" disabled={gifDisabled} />}>
              <span className="text-[11px] font-bold leading-none tracking-tight">GIF</span>
            </PopoverTrigger>
            <PopoverContent side="top" align="start" className="w-auto p-2">
              <GifPicker
                onPick={(gif) => {
                  setGifOpen(false);
                  onGif(gif.url);
                  textareaRef.current?.focus();
                }}
              />
            </PopoverContent>
          </Popover>
        )}
        {tools}

        <textarea
          dir="auto"
          ref={textareaRef}
          value={value}
          rows={1}
          maxLength={hardLimit ? limit : undefined}
          onChange={(e) => onValueChange(e.target.value)}
          onKeyDown={onKeyDown}
          onPaste={onPaste}
          placeholder={placeholder}
          aria-label="Message"
          className="max-h-40 min-h-9 flex-1 resize-none bg-transparent px-2 py-2 text-[14px] leading-snug outline-none [field-sizing:content] placeholder:text-subtle-foreground"
        />

        {left < warnWithin && (
          <span className={cn('tabular mb-2.5 text-[11px]', left < 0 ? 'text-destructive-text' : 'text-subtle-foreground')}>
            {left}
            <span className="sr-only"> {left < 0 ? 'characters over the limit' : 'characters left'}</span>
          </span>
        )}

        {/* the same send button as Communities: the kit's primary icon button */}
        <IconButton label="Send message" size="icon" variant="primary" disabled={!canSend} onClick={onSend} className="mb-1">
          <Send />
        </IconButton>
      </div>
      <p className="mt-1.5 px-2 text-[11px] text-subtle-foreground">{hint}</p>
    </div>
  );
}
