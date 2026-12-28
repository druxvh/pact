import { Disc3, MoreHorizontal, Trash2, Users } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Avatar,
  AvatarGroup,
  confirm,
  DropdownContent,
  DropdownItem,
  DropdownMenu,
  DropdownTrigger,
  IconButton,
  Popover,
  PopoverContent,
  PopoverTrigger,
  TypingDots,
} from '@/components/ui';
import { Composer } from '@/features/chat/Composer';
import { MessageBubble } from '@/features/chat/MessageBubble';
import { PersonHover } from '@/features/chat/PersonHover';
import { buildRows } from '@/features/chat/rows';
import { isSampleConversation, SampleTag } from '@/features/chat/sample';
import { useChatStore } from '@/features/chat/store';
import { DateChip, JumpToLatest, ThreadHeader, useStickToBottom } from '@/features/chat/ThreadParts';
import type { Conversation, Message } from '@/features/chat/types';
import { PersonAvatar } from '@/features/nowplaying/PersonAvatar';
import { generateRoomCode } from '@/features/party/roomCode';
import { useFlag } from '@/lib/flags';
import { scrollToElement } from '@/lib/scroll';
import { notify } from '@/lib/toast';
import { useDayKey } from '@/lib/useDayKey';
import { sendMessage } from '@/store/demoServer';
import { useNavStore } from '@/store/useNavStore';
import { useUiStore } from '@/store/useUiStore';
import { ME_ID, useUserStore } from '@/store/useUserStore';
import type { Person } from '@/types/user';

const EMPTY: string[] = [];

export function Thread({ conversation, onBack }: { conversation: Conversation; onBack?: () => void }) {
  const go = useNavStore((s) => s.go);
  const me = useUserStore((s) => s.currentUser);
  const teammates = useUserStore((s) => s.teammates);
  const allMessages = useChatStore((s) => s.messages);
  const typingIds = useChatStore((s) => s.typing[conversation.id]) ?? EMPTY;
  const markRead = useChatStore((s) => s.markRead);
  const toggleReaction = useChatStore((s) => s.toggleReaction);
  const deleteMessage = useChatStore((s) => s.deleteMessage);
  const restoreMessage = useChatStore((s) => s.restoreMessage);
  const setReplyingTo = useChatStore((s) => s.setReplyingTo);
  const deleteConversation = useChatStore((s) => s.deleteConversation);
  const replyingId = useChatStore((s) => s.replyingTo[conversation.id] ?? null);

  const isGroup = conversation.kind === 'group';
  const people = useMemo(() => new Map<string, Person>([[me.id, me], ...teammates.map((t) => [t.id, t] as const)]), [me, teammates]);
  const others = conversation.participantIds
    .filter((id) => id !== ME_ID)
    .map((id) => people.get(id))
    .filter((p): p is Person => Boolean(p));
  const peer = !isGroup ? others[0] : undefined;
  const title = isGroup ? (conversation.name ?? 'Group') : (peer?.displayName ?? 'Conversation');
  const sample = isSampleConversation(conversation, ME_ID);

  const msgs = useMemo(() => allMessages.filter((m) => m.conversationId === conversation.id), [allMessages, conversation.id]);
  const today = useDayKey();
  // biome-ignore lint/correctness/useExhaustiveDependencies: `today` is the trigger — “Today” becomes “Yesterday” at midnight
  const rows = useMemo(() => buildRows(msgs, isGroup), [msgs, isGroup, today]);
  const byId = useMemo(() => new Map(msgs.map((m) => [m.id, m])), [msgs]);

  // ── scrolling ──
  const lastMsg = msgs.at(-1);
  const { scroller, content, atBottom, fresh, toBottom, onScroll } = useStickToBottom({
    resetKey: conversation.id,
    count: msgs.length,
    lastKey: lastMsg?.id,
    lastIsMine: lastMsg?.senderId === ME_ID,
  });

  // keep the view pinned when the typing indicator appears
  // biome-ignore lint/correctness/useExhaustiveDependencies: only reacts to typing changes
  useEffect(() => {
    if (atBottom && typingIds.length) requestAnimationFrame(() => toBottom('smooth'));
  }, [typingIds.length]);

  // mark read whenever you're looking at the latest messages
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new message (msgs.length) while you're at the bottom must re-mark as read
  useEffect(() => {
    const read = () => {
      if (atBottom && document.visibilityState === 'visible') markRead(conversation.id);
    };
    read();
    document.addEventListener('visibilitychange', read); // (what came in while the tab was hidden is read when you are back)
    return () => document.removeEventListener('visibilitychange', read);
  }, [atBottom, msgs.length, conversation.id, markRead]);

  const jumpTo = (id: string) => {
    const el = scroller.current?.querySelector<HTMLElement>(`[data-message-id="${CSS.escape(id)}"]`);
    scrollToElement(el, { behavior: 'smooth', block: 'center' });
    el?.animate([{ backgroundColor: 'var(--brand-soft)' }, { backgroundColor: 'transparent' }], { duration: 1400 });
  };

  // ── drag & drop attach ──
  const addFilesRef = useRef<(f: File[]) => void>(() => {});
  const [over, setOver] = useState(false);

  const onReact = (m: Message, emoji: string) => toggleReaction(m.id, emoji, ME_ID);
  const onDelete = (m: Message) => {
    deleteMessage(m.id);
    notify.undo('Message deleted', () => restoreMessage(m.id));
  };
  const onReply = (m: Message) => {
    setReplyingTo(conversation.id, m.id);
  };

  const partyOn = useFlag('party');

  const joinParty = (code: string) => {
    useUiStore.getState().setPartyRoom(code);
    go('party');
  };

  const watchTogether = () => {
    const code = generateRoomCode();
    sendMessage({ conversationId: conversation.id, body: `🍿 Join my VibeParty — room code: ${code}` });
    useUiStore.getState().setPartyRoom(code);
    notify.success('Party room created', 'The code was posted in this chat.');
    go('party');
  };

  const removeConversation = async () => {
    const ok = await confirm({
      title: `Delete ${isGroup ? 'group' : 'conversation'}?`,
      description: 'All messages and attachments in it will be removed from this device.',
      confirmLabel: 'Delete',
      destructive: true,
    });
    if (!ok) return;
    deleteConversation(conversation.id);
  };

  const typingNames = typingIds.map((id) => people.get(id)?.displayName.split(' ')[0]).filter(Boolean);
  const subtitle = typingNames.length ? (
    <span className="flex items-center gap-1.5 text-brand-text">
      <TypingDots /> {typingNames.join(', ')} {typingNames.length > 1 ? 'are' : 'is'} typing
    </span>
  ) : sample ? (
    'Sample chat · replies are made up on your device'
  ) : isGroup ? (
    `${others.length + 1} members · ${others.filter((o) => o.isOnline).length + 1} online`
  ) : peer?.isOnline ? (
    <span className="flex items-center gap-1.5">
      <span className="size-1.5 rounded-full bg-success" /> online
    </span>
  ) : (
    'offline · they’ll see your messages later'
  );

  const offlineEverywhere = others.length > 0 && others.every((o) => !o.isOnline);

  return (
    <section
      aria-label={`Conversation with ${title}`}
      className="relative flex min-w-0 flex-1 flex-col"
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes('Files')) {
          e.preventDefault();
          setOver(true);
        }
      }}
      // (leaving the thread — for the page around it or out of the window — not going from one thing in it to another)
      onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget as Node | null) && setOver(false)}
      onDrop={(e) => {
        if (!e.dataTransfer.types.includes('Files')) return; // dragged text goes where it is dropped
        e.preventDefault();
        setOver(false);
        addFilesRef.current([...e.dataTransfer.files]);
      }}
    >
      <ThreadHeader
        onBack={onBack}
        avatar={
          isGroup ? (
            <span className="grid size-9 place-items-center rounded-lg bg-brand-soft text-brand-text">
              <Users className="size-[18px]" />
            </span>
          ) : (
            <PersonHover person={peer} side="bottom">
              <span className="inline-flex">
                <PersonAvatar userId={peer?.id} name={title} src={peer?.avatarUrl} size="lg" status={peer?.isOnline ? 'online' : 'offline'} />
              </span>
            </PersonHover>
          )
        }
        title={
          <>
            {isGroup ? (
              title
            ) : (
              <PersonHover person={peer} focusable side="bottom">
                <span className="rounded-sm focus-visible:outline-offset-[-1px]">{title}</span>
              </PersonHover>
            )}
            {sample && <SampleTag className="ml-2" />}
          </>
        }
        subtitle={subtitle}
        actions={
          <>
            {isGroup && (
              <Popover>
                <PopoverTrigger render={<IconButton label="Members" />}>
                  <AvatarGroup people={[me, ...others].map((p) => ({ id: p.id, name: p.displayName }))} max={3} size="sm" />
                </PopoverTrigger>
                <PopoverContent align="end" className="w-64 p-2">
                  <p className="px-2 pb-1 pt-1 text-xs font-medium text-muted-foreground">{others.length + 1} members</p>
                  {[me, ...others].map((p) => (
                    <PersonHover key={p.id} person={p} focusable side="left">
                      <div className="flex items-center gap-3 rounded-lg px-2 py-1.5">
                        <PersonAvatar userId={p.id} name={p.displayName} size="md" status={p.isOnline ? 'online' : 'offline'} />
                        <div className="min-w-0">
                          <p className="truncate text-[13px] font-medium">{p.id === ME_ID ? 'You' : p.displayName}</p>
                          <p className="truncate text-xs text-muted-foreground">@{p.username}</p>
                        </div>
                      </div>
                    </PersonHover>
                  ))}
                </PopoverContent>
              </Popover>
            )}
            {partyOn && (
              <IconButton label="Start a watch party (VibeParty)" onClick={watchTogether}>
                <Disc3 />
              </IconButton>
            )}
            <DropdownMenu>
              <DropdownTrigger render={<IconButton label="Conversation options" />}>
                <MoreHorizontal />
              </DropdownTrigger>
              <DropdownContent align="end">
                <DropdownItem destructive icon={<Trash2 />} onClick={() => void removeConversation()}>
                  Delete conversation
                </DropdownItem>
              </DropdownContent>
            </DropdownMenu>
          </>
        }
      />

      {/* messages */}
      <div
        ref={scroller}
        onScroll={onScroll}
        className="min-h-0 flex-1 overflow-y-auto px-2 py-4 md:px-4"
        role="log"
        aria-live="polite"
        aria-relevant="additions"
      >
        <div ref={content}>
          {rows.length === 0 ? (
            <div className="grid h-full place-items-center">
              <div className="max-w-xs text-center">
                {isGroup ? (
                  <span className="mx-auto mb-3 grid size-14 place-items-center rounded-lg bg-brand-soft text-brand-text">
                    <Users className="size-7" />
                  </span>
                ) : (
                  <Avatar name={title} size="xl" className="mx-auto mb-3" />
                )}
                <p className="text-sm font-semibold">{isGroup ? `Welcome to ${title}` : `Say hi to ${title.split(' ')[0]} 👋`}</p>
                <p className="mt-1 text-[13px] text-muted-foreground">
                  {offlineEverywhere ? 'They’re offline right now, but they’ll see your message later.' : 'Your messages, reactions and images show up here.'}
                </p>
                <div className="mt-4 flex flex-wrap justify-center gap-2">
                  {['👋 Say hi', '🍿 Watch something?', '🔥 What are you building?'].map((t) => (
                    <button
                      key={t}
                      type="button"
                      onClick={() => sendMessage({ conversationId: conversation.id, body: t.replace(/^\S+\s/, '') })}
                      className="rounded-lg border px-3 py-1.5 text-xs transition-colors hover:bg-accent"
                    >
                      {t}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          ) : (
            rows.map((row) =>
              row.kind === 'date' ? (
                <DateChip key={row.key} label={row.label} />
              ) : (
                <MessageBubble
                  key={row.key}
                  message={row.m}
                  sender={people.get(row.m.senderId)}
                  position={row.position}
                  showName={row.showName}
                  replyTarget={row.m.replyTo ? byId.get(row.m.replyTo) : undefined}
                  replyAuthor={
                    row.m.replyTo
                      ? byId.get(row.m.replyTo)?.senderId === ME_ID
                        ? 'You'
                        : people.get(byId.get(row.m.replyTo)?.senderId ?? '')?.displayName
                      : undefined
                  }
                  onReply={onReply}
                  onReact={onReact}
                  onDelete={onDelete}
                  onJump={jumpTo}
                  onJoinParty={joinParty}
                />
              ),
            )
          )}

          <AnimatePresence>
            {typingIds.length > 0 && (
              <motion.div
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: 4 }}
                className="mt-3 flex items-center gap-2 pl-11 text-muted-foreground"
                aria-live="off"
              >
                <span className="rounded-lg border bg-muted/70 px-3 py-2.5">
                  <TypingDots />
                </span>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </div>

      <JumpToLatest show={!atBottom} fresh={fresh} onClick={() => toBottom('smooth')} />

      <Composer
        conversationId={conversation.id}
        replyAuthor={(() => {
          const sid = replyingId ? byId.get(replyingId)?.senderId : undefined;
          return sid === ME_ID ? 'yourself' : sid ? people.get(sid)?.displayName : undefined;
        })()}
        disabledHint={offlineEverywhere ? `Message ${title.split(' ')[0]} — they’re offline` : undefined}
        registerAddFiles={(fn) => {
          addFilesRef.current = fn;
        }}
      />

      {/* drop overlay */}
      <AnimatePresence>
        {over && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="pointer-events-none absolute inset-2 z-20 grid place-items-center rounded-lg border-2 border-dashed border-brand bg-brand-soft/80 backdrop-blur-sm"
          >
            <p className="text-sm font-medium text-brand-text">Drop to attach · images &amp; video up to 5 MB</p>
          </motion.div>
        )}
      </AnimatePresence>
    </section>
  );
}
