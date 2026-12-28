import { ArrowLeft, Hash, MessageCircleMore, Timer, Users } from 'lucide-react';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { Badge, Button, EmptyState, IconButton, Skeleton } from '@/components/ui';
import { useOffline } from '@/lib/offlineHooks';
import { scrollToElement } from '@/lib/scroll';
import { notify } from '@/lib/toast';
import { Composer } from './Composer';
import { LoadError, LoadErrorLine } from './LoadError';
import { DayDivider, MessageItem, sameDay } from './MessageItem';
import { describeError } from './mapping';
import { can } from './permissions';
import { slowmodeLabel, slowmodeShort } from './safety';
import { TypingLine } from './TypingLine';
import type { Community } from './types';
import { getCommunityApi, useCommunityStore } from './useCommunityStore';
import { useMyTimeout } from './useSafety';

const NEAR_BOTTOM = 120;

export function MessagePane({
  community,
  onBack,
  membersOpen,
  onToggleMembers,
}: {
  community: Community;
  onBack?: () => void;
  membersOpen: boolean;
  onToggleMembers: () => void;
}) {
  const channelId = useCommunityStore((s) => s.activeChannelId);
  const channel = useCommunityStore((s) => (s.activeChannelId ? s.channels[community.id]?.find((c) => c.id === s.activeChannelId) : undefined));
  const messages = useCommunityStore((s) => (s.activeChannelId ? s.messages[s.activeChannelId] : undefined));
  const hasMore = useCommunityStore((s) => (s.activeChannelId ? s.hasMore[s.activeChannelId] : false));
  const profiles = useCommunityStore((s) => s.profiles);
  const reactions = useCommunityStore((s) => s.reactions);
  const members = useCommunityStore((s) => s.members[community.id]);
  const loadOlder = useCommunityStore((s) => s.loadOlder);
  const loadFailure = useCommunityStore((s) => s.loadFailure);
  const channelsLoaded = useCommunityStore((s) => s.channels[community.id] !== undefined);
  const offline = useOffline();
  const setReading = useCommunityStore((s) => s.setReading);
  const me = getCommunityApi().me;
  const timedOut = useMyTimeout(community.id) !== null;

  const scroller = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  const firstId = useRef<string | null>(null);
  const height = useRef(0);
  const content = useRef<HTMLDivElement>(null);

  const memberOf = useMemo(() => new Map((members ?? []).map((m) => [m.userId, m])), [members]);
  const byId = useMemo(() => new Map((messages ?? []).map((m) => [m.id, m])), [messages]);

  // New channel → start at the bottom.
  // biome-ignore lint/correctness/useExhaustiveDependencies: the channel is the trigger
  useLayoutEffect(() => {
    stick.current = true;
    firstId.current = null;
  }, [channelId]);

  // Keep the newest message in view if you were already at the bottom; keep your place when older ones load above.
  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el || !messages) return;
    const oldest = messages[0]?.id ?? null;
    if (stick.current) el.scrollTop = el.scrollHeight;
    // The browser keeps your place by itself (scroll anchoring) — except at the very top, where "Load older messages" is.
    else if (firstId.current !== null && oldest !== firstId.current && el.scrollTop === 0) el.scrollTop = el.scrollHeight - height.current;
    firstId.current = oldest;
    height.current = el.scrollHeight;
  }, [messages]);

  // The newest message also stays in view when something grows after it was drawn (a GIF, a link's card, a reaction) or the box below does.
  useEffect(() => {
    const el = scroller.current;
    if (!el || !content.current || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => {
      if (stick.current) el.scrollTop = el.scrollHeight;
      height.current = el.scrollHeight;
    });
    observer.observe(el);
    observer.observe(content.current);
    return () => observer.disconnect();
  }, []);

  const onScroll = useCallback(() => {
    const el = scroller.current;
    if (!el) return;
    stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < NEAR_BOTTOM;
    height.current = el.scrollHeight;
    // Scrolled up into history = not reading the newest messages, so new ones stay unread until you come back down.
    if (useCommunityStore.getState().reading !== stick.current) setReading(stick.current);
  }, [setReading]);

  // On screen = reading (until you scroll up); coming back to the window counts as having read what arrived meanwhile.
  useEffect(() => {
    setReading(true);
    const back = () => useCommunityStore.getState().markActiveRead();
    document.addEventListener('visibilitychange', back);
    window.addEventListener('focus', back);
    return () => {
      document.removeEventListener('visibilitychange', back);
      window.removeEventListener('focus', back);
      setReading(false);
    };
  }, [setReading]);

  // A new channel opens at the bottom, so you're reading it.
  // biome-ignore lint/correctness/useExhaustiveDependencies: the channel is the trigger
  useEffect(() => {
    setReading(true);
  }, [channelId, setReading]);

  const retry = useCallback(() => void useCommunityStore.getState().retryLoad(), []);
  const olderFailed = useCallback((err: unknown) => notify.error('Couldn’t load older messages', describeError(err)), []);

  const jumpTo = useCallback((id: string) => {
    const el = document.getElementById(`msg-${id}`);
    if (!el) return;
    scrollToElement(el, { block: 'center', behavior: 'smooth' });
    el.classList.add('bg-brand-soft');
    window.setTimeout(() => el.classList.remove('bg-brand-soft'), 1400);
  }, []);

  useEffect(() => {
    const el = scroller.current;
    if (el) height.current = el.scrollHeight;
  });

  return (
    <section className="flex min-w-0 flex-1 flex-col" aria-label={channel ? `#${channel.name}` : 'Channel'}>
      <header className="flex h-12 shrink-0 items-center gap-2 border-b px-3">
        {onBack && (
          <IconButton label="Back to channels" size="icon-sm" onClick={onBack}>
            <ArrowLeft />
          </IconButton>
        )}
        <Hash className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
        <h2 className="shrink-0 text-sm font-semibold">{channel?.name ?? '…'}</h2>
        {channel && channel.slowmodeSeconds > 0 && (
          <Badge tone="neutral" title={`Slowmode: one message every ${slowmodeLabel(channel.slowmodeSeconds)} per member`}>
            <Timer aria-hidden="true" /> <span aria-hidden="true">{slowmodeShort(channel.slowmodeSeconds)}</span>
            <span className="sr-only">Slowmode, one message every {slowmodeLabel(channel.slowmodeSeconds)}</span>
          </Badge>
        )}
        {channel?.topic && <p className="hidden min-w-0 truncate border-l pl-2 text-[13px] text-muted-foreground sm:block">{channel.topic}</p>}
        <IconButton
          label={membersOpen ? 'Hide members' : 'Show members'}
          size="icon-sm"
          className="ml-auto"
          onClick={onToggleMembers}
          aria-pressed={membersOpen}
        >
          <Users />
        </IconButton>
      </header>

      <div ref={scroller} onScroll={onScroll} className="min-h-0 flex-1 overflow-y-auto py-2" aria-live="polite" aria-relevant="additions">
        <div ref={content}>
          {!messages ? (
            loadFailure && loadFailure.scope !== 'communities' ? (
              // never a skeleton that waits for ever: what failed, and a way to try again
              <LoadError
                title={loadFailure.scope === 'channel' ? 'Couldn’t load this channel' : 'Couldn’t load this community'}
                message={loadFailure.message}
                offline={offline}
                onRetry={retry}
              />
            ) : !channelId && channelsLoaded ? (
              <EmptyState
                icon={Hash}
                title="No channels yet"
                description="This community has no channels to read."
                className="mx-auto mt-10 max-w-sm border-0"
              />
            ) : (
              <div className="space-y-4 p-4" role="status" aria-label="Loading messages">
                {[0, 1, 2].map((i) => (
                  <div key={i} className="flex gap-3">
                    <Skeleton className="size-10" />
                    <div className="flex-1 space-y-2">
                      <Skeleton className="h-3 w-32" />
                      <Skeleton className="h-3 w-3/4" />
                    </div>
                  </div>
                ))}
              </div>
            )
          ) : (
            <>
              {loadFailure?.scope === 'channel' && <LoadErrorLine message={`Couldn’t refresh this channel. ${loadFailure.message}`} onRetry={retry} />}
              {hasMore && (
                <div className="flex justify-center py-2">
                  <Button variant="ghost" size="sm" onClick={() => void loadOlder().catch(olderFailed)}>
                    Load older messages
                  </Button>
                </div>
              )}
              {messages.length === 0 && (
                <EmptyState
                  icon={MessageCircleMore}
                  title={`Welcome to #${channel?.name ?? 'the channel'}`}
                  description="Nothing here yet. Say hello, or share a meme."
                  className="mx-auto mt-10 max-w-sm border-0"
                />
              )}
              {messages.map((m, i) => {
                const prev = messages[i - 1] ?? null;
                const replied = m.replyTo ? (byId.get(m.replyTo) ?? null) : undefined;
                return (
                  <div key={m.id}>
                    {(!prev || !sameDay(prev.createdAt, m.createdAt)) && <DayDivider iso={m.createdAt} />}
                    <MessageItem
                      message={m}
                      previous={prev && sameDay(prev.createdAt, m.createdAt) ? prev : null}
                      replied={replied}
                      author={profiles[m.authorId]}
                      repliedAuthor={replied ? profiles[replied.authorId] : undefined}
                      authorMember={memberOf.get(m.authorId)}
                      repliedMember={replied ? memberOf.get(replied.authorId) : undefined}
                      reactions={reactions[m.id] ?? []}
                      me={me}
                      myRole={community.role}
                      timedOut={timedOut}
                      onJumpTo={jumpTo}
                    />
                  </div>
                );
              })}
            </>
          )}
        </div>
      </div>

      {channel && <TypingLine channelId={channel.id} />}
      {can(community.role, 'post') && channel && <Composer key={channel.id} communityId={community.id} channel={channel} role={community.role} />}
    </section>
  );
}
