import { MessageCircleMore, UserPlus, Users } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Badge, Button, EmptyState } from '@/components/ui';
import { threadFromSub, threadLink } from '@/features/activity/describe';
import { useThreads, useUnreadActivity } from '@/features/activity/hooks';
import { ConversationList } from '@/features/chat/ConversationList';
import { FriendsDialog } from '@/features/chat/FriendsDialog';
import { NewGroupDialog } from '@/features/chat/NewGroupDialog';
import { PersonThread } from '@/features/chat/PersonThread';
import { selectTotalUnread, useChatStore } from '@/features/chat/store';
import { Thread } from '@/features/chat/Thread';
import { CommunitiesView, inviteCodeFromSub } from '@/features/community/CommunitiesView';
import { communityLinkFromSub } from '@/features/community/notifications';
import { useCommunityUnreadTotal } from '@/features/community/useCommunityStore';
import { FeatureOff, useFlag } from '@/lib/flags';
import { useMediaQuery } from '@/lib/useMediaQuery';
import { useNavStore } from '@/store/useNavStore';
import { ME_ID, useUserStore } from '@/store/useUserStore';

/**
 * The direct-message experience: ONE list of conversations — the simulated friends and group chats together with the real people who have liked,
 * commented on or replied about your notes and songs — and the open conversation beside it (a chat, or a real person's thread: the same screen).
 */
function DirectMessages() {
  const conversations = useChatStore((s) => s.conversations);
  const activeId = useChatStore((s) => s.activeId);
  const setActive = useChatStore((s) => s.setActive);
  const sub = useNavStore((s) => s.sub);
  const go = useNavStore((s) => s.go);
  const requests = useUserStore((s) => s.friendRequests);
  const people = useThreads();
  const isDesktop = useMediaQuery('(min-width: 768px)');

  const [friendsOpen, setFriendsOpen] = useState(false);
  const [groupOpen, setGroupOpen] = useState(false);
  const [mobileThread, setMobileThread] = useState(false);
  /** A real person's conversation, when one is open (instead of a simulated chat). */
  const [threadId, setThreadId] = useState<string | null>(null);

  const pendingRequests = requests.filter((r) => r.status === 'pending' && r.toId === ME_ID).length;

  // Deep link: #/chat/<conversationId> (notifications use this), or #/chat/a:<personId> for a real person's conversation.
  useEffect(() => {
    if (sub && conversations.some((c) => c.id === sub)) {
      setActive(sub);
      setThreadId(null);
      setMobileThread(true);
    }
    const person = threadFromSub(sub);
    if (person) {
      setThreadId(person);
      setMobileThread(true);
    }
  }, [sub, conversations, setActive]);

  // On desktop show the last open conversation, or the most recent one.
  useEffect(() => {
    if (!isDesktop || activeId || conversations.length === 0) return;
    const latest = [...conversations].sort((a, b) => b.lastMessageAt.localeCompare(a.lastMessageAt))[0];
    if (latest) setActive(latest.id);
  }, [isDesktop, activeId, conversations, setActive]);

  const active = conversations.find((c) => c.id === activeId) ?? null;
  const hasAny = conversations.length > 0 || people.length > 0;

  const open = (id: string) => {
    setActive(id);
    setThreadId(null);
    setMobileThread(true);
    go('chat', id, { replace: true });
  };

  const openThread = (personId: string) => {
    setThreadId(personId);
    setMobileThread(true);
    go('chat', threadLink(personId), { replace: true });
  };

  // Going back to the list also forgets the link: otherwise the deep-link effect above (it re-runs whenever a chat changes) would pull you back in.
  const backToList = () => {
    setMobileThread(false);
    go('chat', null, { replace: true });
  };

  // On a phone the thread shows only while there is something open (a deleted conversation falls back to the list). Derived, not an effect:
  // an effect would run with the values of the render BEFORE a deep link took effect, and undo it.
  const phoneThread = mobileThread && (active !== null || threadId !== null);
  const showList = isDesktop || !phoneThread;
  const showThread = isDesktop || phoneThread;

  return (
    <div className="flex min-h-0 min-w-0 flex-1 bg-background/40">
      {showList && (
        <ConversationList
          activeId={threadId ? null : (active?.id ?? null)}
          activeThreadId={threadId}
          onSelectThread={openThread}
          onSelect={open}
          onNewGroup={() => setGroupOpen(true)}
          onFriends={() => setFriendsOpen(true)}
          pendingRequests={pendingRequests}
        />
      )}

      {showThread &&
        (threadId ? (
          <PersonThread key={threadId} personId={threadId} onBack={backToList} />
        ) : active ? (
          <Thread key={active.id} conversation={active} onBack={backToList} />
        ) : (
          <div className="grid flex-1 place-items-center p-6">
            <EmptyState
              icon={MessageCircleMore}
              title={hasAny ? 'Pick a conversation' : 'No conversations yet'}
              description={hasAny ? 'Choose a chat on the left to read it.' : 'Add a friend by username and say hi.'}
              action={
                <Button variant="primary" onClick={() => setFriendsOpen(true)}>
                  <UserPlus /> Add a friend
                </Button>
              }
              className="max-w-sm border-0"
            />
          </div>
        ))}

      <FriendsDialog open={friendsOpen} onOpenChange={setFriendsOpen} onOpenChat={open} />
      <NewGroupDialog open={groupOpen} onOpenChange={setGroupOpen} onCreated={open} />
    </div>
  );
}

type Tab = 'communities' | 'dms';
const TAB_KEY = 'pact-chat-tab';

function readTab(): Tab {
  try {
    return localStorage.getItem(TAB_KEY) === 'dms' ? 'dms' : 'communities';
  } catch {
    return 'communities';
  }
}

/** Two tabs: Communities (invite-only groups, first) and Direct messages (friends and small groups). */
export function ChatView() {
  const [tab, setTab] = useState<Tab>(readTab);
  const sub = useNavStore((s) => s.sub);
  const go = useNavStore((s) => s.go);
  /** The conversation that was linked to when the Direct messages tab was left. */
  const lastDm = useRef<string | null>(null);
  const conversations = useChatStore((s) => s.conversations);
  const unread = useChatStore(selectTotalUnread) + useUnreadActivity();
  const communityUnread = useCommunityUnreadTotal();
  const communitiesOn = useFlag('communities'); // switched off by the owner (lib/flags): the tab says so — invite and notification links land on that message too

  // Notification and invite links choose their own tab.
  useEffect(() => {
    if (inviteCodeFromSub(sub) || communityLinkFromSub(sub)) setTab('communities');
    else if ((sub && conversations.some((c) => c.id === sub)) || threadFromSub(sub)) setTab('dms');
  }, [sub, conversations]);

  const choose = (next: Tab) => {
    // The link belongs to the tab it opened: left in place, the effect above would pull you back to that tab with the next message, and
    // following the same link again would do nothing.
    if (next !== tab) {
      if (tab === 'dms') lastDm.current = sub;
      go('chat', next === 'dms' ? lastDm.current : null, { replace: true });
    }
    setTab(next);
    try {
      localStorage.setItem(TAB_KEY, next);
    } catch {
      /* ignore */
    }
  };

  return (
    <div className="flex h-full min-h-0 flex-col bg-background/40">
      <div role="tablist" aria-label="Chat" className="flex h-11 shrink-0 items-end gap-1 border-b px-3">
        {(
          [
            { id: 'communities', label: 'Communities', icon: <Users className="size-4" aria-hidden="true" /> },
            { id: 'dms', label: 'Direct messages', icon: <MessageCircleMore className="size-4" aria-hidden="true" /> },
          ] as const
        ).map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            id={`chat-tab-${t.id}`}
            aria-selected={tab === t.id}
            aria-controls="chat-panel"
            onClick={() => choose(t.id)}
            className={`-mb-px flex h-10 items-center gap-2 border-b-2 px-3 text-sm font-medium transition-colors ${tab === t.id ? 'border-brand text-foreground' : 'border-transparent text-muted-foreground hover:text-foreground'}`}
          >
            {t.icon}
            {t.label}
            {t.id === 'dms' && unread > 0 && <Badge tone="brand">{unread > 99 ? '99+' : unread}</Badge>}
            {t.id === 'communities' && communityUnread > 0 && <Badge tone="brand">{communityUnread > 99 ? '99+' : communityUnread}</Badge>}
          </button>
        ))}
      </div>
      <div id="chat-panel" role="tabpanel" aria-labelledby={`chat-tab-${tab}`} className="flex min-h-0 min-w-0 flex-1">
        {tab === 'communities' ? (
          communitiesOn ? (
            <CommunitiesView />
          ) : (
            <div className="grid flex-1 place-items-center p-6">
              <FeatureOff flag="communities" title="Communities are paused" className="border-0" />
            </div>
          )
        ) : (
          <DirectMessages />
        )}
      </div>
    </div>
  );
}

// Back-compat alias (the section loader and older code referred to this name).
export const ChatroomsView = ChatView;
