import { useEffect, useMemo, useRef, useState } from 'react';
import { Avatar, Button, Skeleton } from '@/components/ui';
import { explainError } from '@/features/activity/describe';
import { useActivityStore, useMyId } from '@/features/activity/hooks';
import { usePerson } from '@/features/activity/people';
import { MESSAGES_PAGE } from '@/features/activity/store';
import { MESSAGE_MAX } from '@/features/activity/types';
import { useHiddenIds } from '@/features/blocks/hooks';
import { PersonSafetyMenu } from '@/features/blocks/PersonSafetyMenu';
import { AccountHover } from '@/features/chat/AccountHover';
import { ActivityBubble } from '@/features/chat/ActivityBubble';
import { ComposerFrame, typedSince } from '@/features/chat/ComposerFrame';
import { buildRows } from '@/features/chat/rows';
import { DateChip, JumpToLatest, ThreadHeader, useStickToBottom } from '@/features/chat/ThreadParts';
import { groupItems, orderedThread } from '@/features/chat/threadItems';
import { PersonAvatar } from '@/features/nowplaying/PersonAvatar';
import { isImeEvent } from '@/lib/hotkeys';
import { useOnlineEpoch } from '@/lib/offlineHooks';
import { notify } from '@/lib/toast';
import { useDayKey } from '@/lib/useDayKey';

/** Text typed to a person and not yet sent, kept while you look at another conversation (this session only, nothing is stored). Per account. */
const drafts = new Map<string, string>();
/** Forget every unsent draft (the tests do; so could a sign-out). */
export const forgetThreadDrafts = () => drafts.clear();

/** The message box of a real person's thread: text up to 500 characters, sent as a private reply. If sending fails the text stays. */
function PersonComposer({ personId, name }: { personId: string; name: string }) {
  const key = `${useMyId() ?? ''}:${personId}`;
  const [text, setText] = useState(() => drafts.get(key) ?? '');
  const [sending, setSending] = useState(false);
  const field = useRef<HTMLTextAreaElement>(null);

  // another person: their draft, and the cursor in the box
  useEffect(() => {
    setText(drafts.get(key) ?? '');
    field.current?.focus();
  }, [key]);

  const change = (next: string) => {
    setText(next);
    if (next) drafts.set(key, next);
    else drafts.delete(key);
  };

  const clean = text.replace(/\s+/g, ' ').trim();
  const canSend = clean.length > 0 && clean.length <= MESSAGE_MAX && !sending;
  const send = async () => {
    if (!canSend) return;
    setSending(true);
    try {
      await useActivityStore.getState().sendReply(personId, clean, null);
      change(typedSince(text, drafts.get(key) ?? ''));
    } catch (err) {
      notify.error('Couldn’t send that', explainError(err));
    } finally {
      setSending(false);
      field.current?.focus();
    }
  };

  /** A GIF is sent as a private reply of its own (its link is the text); what is typed stays in the box. */
  const sendGif = async (url: string) => {
    if (sending) return;
    setSending(true);
    try {
      await useActivityStore.getState().sendReply(personId, url, null);
    } catch (err) {
      notify.error('Couldn’t send that', explainError(err));
    } finally {
      setSending(false);
      field.current?.focus();
    }
  };

  return (
    <ComposerFrame
      value={text}
      onValueChange={change}
      onGif={(url) => void sendGif(url)}
      gifDisabled={sending}
      onSend={() => void send()}
      canSend={canSend}
      textareaRef={field}
      placeholder={`Message ${name.split(' ')[0]}…`}
      limit={MESSAGE_MAX}
      warnWithin={50}
      hardLimit
      onKeyDown={(e) => {
        // one line of text: a line break would be flattened anyway, so Enter always sends
        if (e.key === 'Enter' && !isImeEvent(e.nativeEvent)) {
          e.preventDefault();
          void send();
        }
      }}
      hint={
        <>
          <kbd className="font-mono">Enter</kbd> to send · up to {MESSAGE_MAX} characters
        </>
      }
    />
  );
}

function ThreadSkeleton() {
  return (
    <div role="status" aria-label="Loading messages" className="space-y-3 px-1 pt-2">
      <Skeleton className="h-10 w-48" />
      <div className="flex justify-end">
        <Skeleton className="h-10 w-40" />
      </div>
      <Skeleton className="h-16 w-56" />
    </div>
  );
}

/**
 * A real person's conversation: their likes, comments and private replies about your notes and songs, and yours, as chat bubbles — the same
 * screen as the other chats (header, bubbles, date separators, jump-to-latest, message box), not a separate world. Opening it marks what is
 * addressed to you as read, and anything that arrives while it is open (and the tab is visible) is read as it arrives.
 */
export function PersonThread({ personId, onBack }: { personId: string; onBack?: () => void }) {
  const person = usePerson(personId);
  const me = useMyId();
  const messages = useActivityStore((s) => s.messages);
  const status = useActivityStore((s) => s.messagesStatus);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [exhausted, setExhausted] = useState(false);
  const [failed, setFailed] = useState(false);

  const mine = me ?? '';
  const thread = useMemo(() => (me ? orderedThread(messages, me, personId) : []), [messages, me, personId]);
  const items = useMemo(() => groupItems(thread), [thread]);
  const today = useDayKey();
  // biome-ignore lint/correctness/useExhaustiveDependencies: `today` is the trigger — “Today” becomes “Yesterday” at midnight
  const rows = useMemo(() => buildRows(items, false, (it) => it.senderId === mine), [items, mine, today]);
  // the ends of the thread
  const oldest = thread[0];
  const newest = thread.at(-1);

  const { scroller, content, atBottom, fresh, toBottom, onScroll, holdPlace, releasePlace } = useStickToBottom({
    resetKey: personId,
    count: thread.length,
    lastKey: newest?.id,
    lastIsMine: newest?.senderId === me,
    firstKey: oldest?.id,
  });

  const load = () => {
    setFailed(false);
    void useActivityStore
      .getState()
      .loadThread(personId)
      .catch(() => setFailed(true));
  };
  // muted or blocked from here: the store has let go of them; taken off the list again (Undo), the conversation is being looked at once more
  const hidden = useHiddenIds().has(personId);
  // biome-ignore lint/correctness/useExhaustiveDependencies: `load` only reads `personId`
  useEffect(() => {
    if (hidden) return;
    const store = useActivityStore.getState();
    store.setViewing(personId);
    load();
    // a message that came in while the tab was hidden is read when you are back
    const back = () => {
      if (document.visibilityState === 'visible') void useActivityStore.getState().markThreadRead(personId);
    };
    document.addEventListener('visibilitychange', back);
    return () => {
      document.removeEventListener('visibilitychange', back);
      useActivityStore.getState().setViewing(null);
    };
  }, [personId, hidden]);

  // the connection came back while the conversation could not be loaded: try again without waiting for a click
  const online = useOnlineEpoch();
  const seenOnline = useRef(online);
  // biome-ignore lint/correctness/useExhaustiveDependencies: only a new `online` epoch triggers it; the rest is read at that moment
  useEffect(() => {
    if (online === seenOnline.current) return;
    seenOnline.current = online;
    if (failed || status === 'error') load();
  }, [online]);

  const loadOlder = async () => {
    if (!oldest) return;
    setLoadingOlder(true);
    holdPlace();
    try {
      const n = await useActivityStore.getState().loadThread(personId, oldest.createdAt);
      if (n === 0) {
        setExhausted(true);
        releasePlace();
      }
    } catch (err) {
      releasePlace();
      notify.error('Couldn’t load earlier messages', explainError(err));
    } finally {
      setLoadingOlder(false);
    }
  };

  const name = person.name;
  const unavailable = status === 'unavailable';
  const loading = !failed && (status === 'idle' || status === 'loading');

  return (
    <section aria-label={`Conversation with ${name}`} className="relative flex min-w-0 flex-1 flex-col">
      <ThreadHeader
        onBack={onBack}
        avatar={
          <AccountHover userId={personId} side="bottom">
            <span className="inline-flex">
              <PersonAvatar userId={personId} name={name} src={person.avatarUrl} size="lg" />
            </span>
          </AccountHover>
        }
        title={
          <AccountHover userId={personId} focusable side="bottom">
            <span className="rounded-sm focus-visible:outline-offset-[-1px]">{name}</span>
          </AccountHover>
        }
        subtitle={person.username ? `@${person.username}` : 'pact member'}
        actions={<PersonSafetyMenu userId={personId} name={name} />}
      />

      <div
        ref={scroller}
        onScroll={onScroll}
        className="min-h-0 flex-1 overflow-y-auto px-2 py-4 md:px-4"
        role="log"
        aria-live="polite"
        aria-relevant="additions"
      >
        <div ref={content}>
          {thread.length >= MESSAGES_PAGE && !exhausted && (
            <div className="flex justify-center pb-2">
              <Button variant="ghost" size="xs" loading={loadingOlder} onClick={() => void loadOlder()}>
                Show earlier messages
              </Button>
            </div>
          )}
          {rows.length === 0 ? (
            loading && !unavailable ? (
              <ThreadSkeleton />
            ) : (failed || status === 'error') && !unavailable ? (
              <div role="status" className="grid h-full place-items-center py-10">
                <div className="max-w-xs text-center">
                  <p className="text-sm font-semibold">Couldn’t load this conversation</p>
                  <p className="mt-1 text-[13px] text-muted-foreground">Check your connection and try again.</p>
                  <Button variant="outline" size="sm" className="mt-3" onClick={load}>
                    Try again
                  </Button>
                </div>
              </div>
            ) : (
              <div className="grid h-full place-items-center py-10">
                <div className="max-w-xs text-center">
                  <Avatar name={name} src={person.avatarUrl} size="xl" className="mx-auto mb-3" />
                  <p className="text-sm font-semibold">{unavailable ? 'Messages aren’t available yet' : `Say hi to ${name.split(' ')[0]} 👋`}</p>
                  <p className="mt-1 text-[13px] text-muted-foreground">
                    {unavailable
                      ? explainError({ code: 'unavailable' })
                      : 'Their hearts and comments on your notes and songs show up here, and so do your replies to theirs.'}
                  </p>
                </div>
              </div>
            )
          ) : (
            rows.map((row) =>
              row.kind === 'date' ? (
                <DateChip key={row.key} label={row.label} />
              ) : (
                <ActivityBubble key={row.key} item={row.m} position={row.position} personId={personId} person={person} me={mine} />
              ),
            )
          )}
        </div>
      </div>

      <JumpToLatest show={!atBottom} fresh={fresh} onClick={() => toBottom('smooth')} />

      <PersonComposer personId={personId} name={name} />
    </section>
  );
}
