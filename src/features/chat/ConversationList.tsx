import { Heart, MessageCirclePlus, Search, UserPlus, Users, X } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useMemo } from 'react';
import { IconButton, InputGroup } from '@/components/ui';
import { previewParts } from '@/features/activity/describe';
import { useMyId, useThreads } from '@/features/activity/hooks';
import { personInfo, usePeopleStore, usePerson } from '@/features/activity/people';
import { useNow } from '@/features/activity/ui';
import { AccountHover } from '@/features/chat/AccountHover';
import { ConversationRow } from '@/features/chat/ConversationRow';
import { snippet } from '@/features/chat/gif';
import { mergeInbox } from '@/features/chat/inbox';
import { PersonHover } from '@/features/chat/PersonHover';
import { isSampleConversation, SampleTag } from '@/features/chat/sample';
import { lastMessageOf, unreadCount, useChatStore } from '@/features/chat/store';
import type { Conversation, Message } from '@/features/chat/types';
import { useCommunityStore } from '@/features/community/useCommunityStore';
import { PersonAvatar } from '@/features/nowplaying/PersonAvatar';
import { relativeTime } from '@/lib/format';
import { spring } from '@/lib/motion';
import { ME_ID, useUserStore } from '@/store/useUserStore';
import type { Person } from '@/types/user';

function previewOf(m: Message | undefined, conv: Conversation, people: Map<string, Person>): string {
  if (!m) return 'No messages yet';
  const body = snippet(m.body.trim()) || (m.attachments?.[0]?.kind === 'video' ? '🎬 Video' : m.attachments?.length ? '📷 Photo' : '');
  if (m.senderId === ME_ID) return `You: ${body}`;
  if (conv.kind === 'group') return `${people.get(m.senderId)?.displayName.split(' ')[0] ?? 'Someone'}: ${body}`;
  return body;
}

/** A simulated friend's or group's entry: what the row needs, worked out once. */
type ChatItem = { at: string; c: Conversation; peer: Person | undefined; title: string; last: Message | undefined };
/** A real person's entry (likes, comments, replies): the thread, with the name it was found by. */
type PersonItem = { at: string; thread: ReturnType<typeof useThreads>[number]; name: string };

/**
 * The one list of conversations in Direct messages: the simulated friends and groups together with the real people who have liked,
 * commented on or replied about your notes and songs — one row per person or group, whichever is most recent first, the same row, the
 * same unread count, the same search. Opening a real person is `onSelectThread` (their id); anything else is `onSelect` (a chat id).
 */
export function ConversationList({
  activeId,
  onSelect,
  onNewGroup,
  onFriends,
  pendingRequests,
  activeThreadId = null,
  onSelectThread,
}: {
  activeId: string | null;
  onSelect: (id: string) => void;
  onNewGroup: () => void;
  onFriends: () => void;
  pendingRequests: number;
  /** The open real person's thread (their account id), if any. */
  activeThreadId?: string | null;
  onSelectThread?: (personId: string) => void;
}) {
  const conversations = useChatStore((s) => s.conversations);
  const messages = useChatStore((s) => s.messages);
  const typing = useChatStore((s) => s.typing);
  const search = useChatStore((s) => s.search);
  const setSearch = useChatStore((s) => s.setSearch);
  const me = useUserStore((s) => s.currentUser);
  const teammates = useUserStore((s) => s.teammates);
  const myId = useMyId();
  const threads = useThreads();
  // names arrive after the threads do: searching by name must follow them
  const knownPeople = usePeopleStore((s) => s.people);
  const communityProfiles = useCommunityStore((s) => s.profiles);
  const now = useNow(60_000);

  const people = useMemo(() => new Map<string, Person>([[me.id, me], ...teammates.map((t) => [t.id, t] as const)]), [me, teammates]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: `knownPeople` and `communityProfiles` are what `personInfo` reads — names found later re-run the search
  const entries = useMemo(() => {
    const q = search.trim().toLowerCase();
    const chats: ChatItem[] = conversations
      .map((c) => {
        const peer = c.kind === 'dm' ? people.get(c.participantIds.find((id) => id !== ME_ID) ?? '') : undefined;
        const title = c.kind === 'group' ? (c.name ?? 'Group') : (peer?.displayName ?? 'Conversation');
        return { at: c.lastMessageAt, c, peer, title, last: lastMessageOf(messages, c.id) };
      })
      .filter(({ title, last }) => !q || title.toLowerCase().includes(q) || last?.body.toLowerCase().includes(q));
    const real: PersonItem[] = myId
      ? threads
          .map((thread) => ({ at: thread.last.createdAt, thread, name: personInfo(thread.personId).name }))
          .filter(({ thread, name }) => !q || name.toLowerCase().includes(q) || previewParts(thread.last, myId).text.toLowerCase().includes(q))
      : [];
    return mergeInbox(chats, real);
  }, [conversations, messages, people, search, threads, myId, knownPeople, communityProfiles]);

  return (
    <aside aria-label="Conversations" className="flex w-full shrink-0 flex-col border-r md:w-[320px]">
      <div className="flex items-center gap-2 px-3 pb-2 pt-3">
        <h2 className="flex-1 pl-1 text-base font-semibold tracking-tight">Chats</h2>
        <IconButton label="New group" onClick={onNewGroup}>
          <MessageCirclePlus />
        </IconButton>
        <span className="relative">
          <IconButton label={pendingRequests ? `Friends (${pendingRequests} request${pendingRequests > 1 ? 's' : ''})` : 'Friends'} onClick={onFriends}>
            <UserPlus />
          </IconButton>
          {pendingRequests > 0 && (
            <motion.span
              initial={{ scale: 0 }}
              animate={{ scale: 1 }}
              transition={spring.bouncy}
              className="pointer-events-none absolute -right-0.5 -top-0.5 grid min-w-4 place-items-center rounded-full bg-brand px-1 text-[10px] font-bold leading-4 text-brand-foreground ring-2 ring-background"
            >
              {pendingRequests}
            </motion.span>
          )}
        </span>
      </div>

      <div className="px-3 pb-2">
        <InputGroup
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          leading={<Search />}
          trailing={
            search ? (
              <IconButton label="Clear search" size="icon-xs" tooltip={false} onClick={() => setSearch('')}>
                <X />
              </IconButton>
            ) : undefined
          }
          placeholder="Search chats and messages…"
          aria-label="Search chats"
          inputClassName="h-8 text-[13px]"
        />
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto pb-2">
        <ul className="space-y-0.5 px-1.5 pt-1">
          <AnimatePresence initial={false}>
            {entries.map((entry) => (
              <motion.li
                key={entry.source === 'chat' ? `c:${entry.item.c.id}` : `p:${entry.item.thread.personId}`}
                layout="position"
                transition={spring.soft}
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0, scale: 0.95 }}
              >
                {entry.source === 'chat' ? (
                  <ChatEntry
                    item={entry.item}
                    active={entry.item.c.id === activeId}
                    typers={typing[entry.item.c.id] ?? []}
                    people={people}
                    messages={messages}
                    now={now}
                    onSelect={() => onSelect(entry.item.c.id)}
                  />
                ) : (
                  <PersonEntry
                    thread={entry.item.thread}
                    active={entry.item.thread.personId === activeThreadId}
                    now={now}
                    onSelect={() => onSelectThread?.(entry.item.thread.personId)}
                  />
                )}
              </motion.li>
            ))}
          </AnimatePresence>
          {entries.length === 0 && (
            <li className="px-4 py-10 text-center text-[13px] text-muted-foreground">
              {search ? `No chats match “${search}”` : 'No conversations yet — add a friend to start one.'}
            </li>
          )}
        </ul>
      </div>
    </aside>
  );
}

function ChatEntry({
  item: { c, peer, title, last },
  active,
  typers,
  people,
  messages,
  now,
  onSelect,
}: {
  item: ChatItem;
  active: boolean;
  typers: string[];
  people: Map<string, Person>;
  messages: Message[];
  now: number;
  onSelect: () => void;
}) {
  const unread = unreadCount(c, messages);
  return (
    <ConversationRow
      active={active}
      onClick={onSelect}
      unread={unread}
      highlight={typers.length > 0}
      time={last ? relativeTime(last.createdAt, now) : ''}
      tag={isSampleConversation(c, ME_ID) ? <SampleTag /> : undefined}
      avatar={
        c.kind === 'group' ? (
          <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-muted text-muted-foreground">
            <Users className="size-5" />
          </span>
        ) : (
          <PersonHover person={peer}>
            <span className="inline-flex">
              <PersonAvatar userId={peer?.id} note="bubble" name={title} src={peer?.avatarUrl} size="lg" status={peer?.isOnline ? 'online' : 'offline'} />
            </span>
          </PersonHover>
        )
      }
      title={
        c.kind === 'dm' ? (
          <PersonHover person={peer} side="bottom">
            <span>{title}</span>
          </PersonHover>
        ) : (
          title
        )
      }
      preview={<span className="truncate">{typers.length ? 'typing…' : previewOf(last, c, people)}</span>}
    />
  );
}

function PersonEntry({ thread, active, now, onSelect }: { thread: ReturnType<typeof useThreads>[number]; active: boolean; now: number; onSelect: () => void }) {
  const person = usePerson(thread.personId);
  const myId = useMyId();
  const { heart, text } = previewParts(thread.last, myId ?? '');
  return (
    <ConversationRow
      active={active}
      onClick={onSelect}
      unread={thread.unread}
      time={relativeTime(thread.last.createdAt, now)}
      avatar={
        <AccountHover userId={thread.personId}>
          <span className="inline-flex">
            <PersonAvatar userId={thread.personId} note="bubble" name={person.name} src={person.avatarUrl} size="lg" />
          </span>
        </AccountHover>
      }
      title={
        <AccountHover userId={thread.personId} side="bottom">
          <span>{person.name}</span>
        </AccountHover>
      }
      preview={
        <>
          {heart && <Heart className="size-3 shrink-0 fill-current text-destructive-text" aria-hidden="true" />}
          <span className="truncate">{text}</span>
        </>
      }
    />
  );
}
