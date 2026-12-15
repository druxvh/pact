import type { ReactNode } from 'react';
import { Badge } from '@/components/ui';
import { cn } from '@/lib/cn';

/**
 * One row of the conversation list. A simulated friend or group and a real person (likes, comments, replies) are drawn by this same
 * component, so they cannot look different: the avatar, the name and when, a one-line preview, and the unread count.
 */
export function ConversationRow({
  active,
  onClick,
  avatar,
  title,
  tag,
  time,
  preview,
  highlight = false,
  unread,
}: {
  active: boolean;
  onClick: () => void;
  avatar: ReactNode;
  title: ReactNode;
  /** A small tag after the name ("Sample" for a simulated friend). */
  tag?: ReactNode;
  time: string;
  preview: ReactNode;
  /** The preview is something live ("typing…"): in the accent colour. */
  highlight?: boolean;
  unread: number;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-current={active ? 'true' : undefined}
      className={cn(
        'act-row relative flex w-full items-center gap-3 rounded-lg px-2.5 py-2 text-left outline-offset-[-2px] transition-colors duration-150 active:scale-[0.99]',
        active ? 'bg-brand-soft' : 'hover:bg-accent',
      )}
    >
      {active && <span className="absolute left-0 top-3 h-[calc(100%-1.5rem)] w-[3px] rounded-r-full bg-brand" />}
      {avatar}
      <span className="min-w-0 flex-1">
        <span className="flex items-baseline justify-between gap-2">
          <span className="flex min-w-0 items-center gap-1.5">
            <span className={cn('min-w-0 truncate text-[13.5px]', unread ? 'font-semibold' : 'font-medium')}>{title}</span>
            {tag}
          </span>
          <span className={cn('shrink-0 text-[11px]', unread ? 'font-medium text-brand-text' : 'text-subtle-foreground')}>{time}</span>
        </span>
        <span className="flex items-center justify-between gap-2">
          <span className={cn('flex min-w-0 items-center gap-1 text-xs', highlight ? 'text-brand-text' : unread ? 'text-foreground' : 'text-muted-foreground')}>
            {preview}
          </span>
          {unread > 0 && !active && (
            <Badge tone="brand" className="h-[18px] min-w-[18px] justify-center rounded-full bg-brand px-1.5 text-brand-foreground">
              <span className="sr-only">{unread} unread</span>
              <span aria-hidden="true">{unread > 99 ? '99+' : unread}</span>
            </Badge>
          )}
        </span>
      </span>
    </button>
  );
}
