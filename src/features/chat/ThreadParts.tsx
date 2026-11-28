/**
 * What every conversation in Direct messages is made of besides its bubbles — so a simulated friend's thread and a real person's are the
 * same screen: the header, the date chip, the "jump to latest" pill, and the scrolling (stay at the bottom as messages arrive, count what
 * came in while you were reading above, keep your place when older messages are added on top).
 */
import { ArrowDown, ArrowLeft } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { type ReactNode, type UIEvent, useCallback, useLayoutEffect, useRef, useState } from 'react';
import { IconButton } from '@/components/ui';
import { cn } from '@/lib/cn';
import { spring } from '@/lib/motion';

export function ThreadHeader({
  onBack,
  avatar,
  title,
  subtitle,
  actions,
}: {
  onBack?: () => void;
  avatar: ReactNode;
  title: ReactNode;
  subtitle: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <header className="flex h-14 shrink-0 items-center gap-3 border-b px-3 md:px-4">
      {onBack && (
        <IconButton label="Back to chats" size="icon-sm" onClick={onBack} className="md:hidden">
          <ArrowLeft />
        </IconButton>
      )}
      {avatar}
      <div className="min-w-0 flex-1">
        <h2 className="truncate text-sm font-semibold leading-tight tracking-tight">{title}</h2>
        <p className="truncate text-xs text-muted-foreground">{subtitle}</p>
      </div>
      {actions}
    </header>
  );
}

/** The day label that sticks to the top while that day's messages scroll under it. */
export function DateChip({ label }: { label: string }) {
  return (
    <div className="sticky top-0 z-[1] my-3 flex justify-center">
      <span className="rounded-lg border bg-background/90 px-3 py-0.5 text-[11px] font-medium text-muted-foreground shadow-xs backdrop-blur">{label}</span>
    </div>
  );
}

/** "Jump to latest", or "3 new messages" (in the accent) when some came in while you were reading above. */
export function JumpToLatest({ show, fresh, onClick }: { show: boolean; fresh: number; onClick: () => void }) {
  return (
    <AnimatePresence>
      {show && (
        <motion.button
          type="button"
          initial={{ opacity: 0, y: 12, scale: 0.9 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: 12, scale: 0.9 }}
          transition={spring.snappy}
          onClick={onClick}
          className={cn(
            'absolute bottom-[8.5rem] left-1/2 z-10 flex -translate-x-1/2 items-center gap-1.5 rounded-lg border bg-popover px-3 py-1.5 text-xs font-medium shadow-lg',
            fresh > 0 && 'border-brand/50 bg-brand text-brand-foreground',
          )}
        >
          <ArrowDown className="size-3.5" />
          {fresh > 0 ? `${fresh} new ${fresh === 1 ? 'message' : 'messages'}` : 'Jump to latest'}
        </motion.button>
      )}
    </AnimatePresence>
  );
}

/**
 * The scrolling of a thread. `resetKey` identifies the conversation (switching goes straight to the bottom, with nothing "new"); `count` and
 * `lastKey` are how many messages there are and the id of the last one: a different last message with more of them is something new — the
 * view follows it when you are at the bottom or it is yours, and otherwise counts it for the "N new messages" pill — while the same last
 * message with more of them means older ones were added on top (see `holdPlace`). Content that grows after the fact (a picture loading) keeps
 * you pinned if you were at the bottom. Only the thread's own container ever scrolls, never the page.
 */
export function useStickToBottom({
  resetKey,
  count,
  lastKey,
  lastIsMine,
  firstKey,
}: {
  resetKey: string;
  count: number;
  lastKey: string | undefined;
  lastIsMine: boolean;
  firstKey?: string;
}) {
  const scroller = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const [atBottom, setAtBottom] = useState(true);
  const atBottomRef = useRef(true);
  atBottomRef.current = atBottom;
  const [fresh, setFresh] = useState(0);
  const seen = useRef({ count, lastKey });
  const placeHeight = useRef<number | null>(null);

  const toBottom = useCallback((behavior: ScrollBehavior = 'smooth') => {
    const el = scroller.current;
    if (el) el.scrollTo({ top: el.scrollHeight, behavior });
  }, []);

  // another conversation: straight to its bottom, nothing counts as new
  // biome-ignore lint/correctness/useExhaustiveDependencies: reset only when switching conversation
  useLayoutEffect(() => {
    toBottom('instant');
    setAtBottom(true);
    setFresh(0);
    seen.current = { count, lastKey };
    placeHeight.current = null;
  }, [resetKey]);

  // something new at the end
  // biome-ignore lint/correctness/useExhaustiveDependencies: `lastIsMine` only matters at the moment a message arrives
  useLayoutEffect(() => {
    const prev = seen.current;
    seen.current = { count, lastKey };
    const added = count - prev.count;
    if (added <= 0 || lastKey === prev.lastKey) return;
    if (atBottomRef.current || lastIsMine) requestAnimationFrame(() => toBottom('smooth'));
    else setFresh((n) => n + added);
  }, [count, lastKey, toBottom]);

  // older messages were added on top: stay on what was being read
  // biome-ignore lint/correctness/useExhaustiveDependencies: `firstKey` is the trigger
  useLayoutEffect(() => {
    const el = scroller.current;
    const before = placeHeight.current;
    if (!el || before === null) return;
    placeHeight.current = null;
    el.scrollTop += el.scrollHeight - before;
  }, [firstKey]);

  useLayoutEffect(() => {
    const node = content.current;
    if (!node || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => atBottomRef.current && toBottom('instant'));
    ro.observe(node);
    return () => ro.disconnect();
  }, [toBottom]);

  return {
    scroller,
    content,
    atBottom,
    fresh,
    toBottom,
    onScroll: (e: UIEvent<HTMLDivElement>) => {
      const el = e.currentTarget;
      const near = el.scrollHeight - el.scrollTop - el.clientHeight < 90;
      setAtBottom(near);
      if (near) setFresh(0);
    },
    /** Call just before older messages are added on top: the view then keeps what you were reading in place. */
    holdPlace: () => {
      placeHeight.current = scroller.current?.scrollHeight ?? null;
    },
    /** Nothing was added after all. */
    releasePlace: () => {
      placeHeight.current = null;
    },
  };
}
