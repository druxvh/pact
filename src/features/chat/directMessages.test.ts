/**
 * Direct messages is one chat: the simulated friends and the real people (likes, comments, replies) in ONE list, and a real person's
 * conversation drawn with the same header, bubbles and message box as every other chat — nothing centred in the middle of the thread.
 */
import { createElement, useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setActivityApiForTesting, useActivityStore } from '@/features/activity/hooks';
import { MemoryActivityServer } from '@/features/activity/memoryApi';
import { usePeopleStore } from '@/features/activity/people';
import type { ActivityMessage, MessageContext } from '@/features/activity/types';
import { MemoryServer } from '@/features/community/memoryApi';
import { setCommunityApiForTesting } from '@/features/community/useCommunityStore';
import { setNowPlayingApiForTesting } from '@/features/nowplaying/hooks';
import { MemoryNowPlayingServer } from '@/features/nowplaying/memoryApi';
import type { Track } from '@/features/nowplaying/track';
import { connectivity } from '@/lib/offline';
import { useAuthStore } from '@/store/useAuthStore';
import { useNavStore } from '@/store/useNavStore';
import { ME_ID } from '@/store/useUserStore';
import { click, mount, run, type as typeInto } from '@/test/render';
import { ChatView } from './ChatView';
import { ConversationList } from './ConversationList';
import { mergeInbox } from './inbox';
import { forgetThreadDrafts, PersonThread } from './PersonThread';
import { buildRows, joinsRun } from './rows';
import { useChatStore } from './store';
import { useStickToBottom } from './ThreadParts';
import { aboutLine, groupItems, likeSentence, orderedThread, subjectNoun, threadItems } from './threadItems';

const ME = '11111111-1111-4111-8111-111111111111';
const MAYA = '22222222-2222-4222-8222-222222222222';
const THEO = '33333333-3333-4333-8333-333333333333';
const M = 60_000;
const song = (over: Partial<Track> = {}): Track => ({
  title: 'Night Drive',
  artist: 'The Tests',
  album: '',
  artworkUrl: 'https://i.scdn.co/image/abc',
  trackUrl: 'https://open.spotify.com/track/abc',
  source: 'spotify',
  ...over,
});
const wait = (ms = 120) => run(() => new Promise<void>((r) => setTimeout(r, ms)));

let seq = 0;
/** An activity message `ago` ms before `at` (default: now). */
const msg = (
  from: string,
  to: string,
  kind: ActivityMessage['kind'],
  ago: number,
  body = '',
  context: MessageContext | null = null,
  readAt: string | null = null,
  at = Date.now(),
): ActivityMessage => ({ id: `m-${++seq}`, senderId: from, recipientId: to, kind, body, context, createdAt: new Date(at - ago).toISOString(), readAt });
const note = (text = 'my note', track?: Track): MessageContext => ({ kind: 'note', text, ...(track ? { track } : {}) });
const live = (track: Track = song()): MessageContext => ({ kind: 'listening', track });

// ── the pure parts ───────────────────────────────────────────────────────────────────────────────────

describe('a real person’s thread, as entries', () => {
  it('is the messages both ways, oldest first, and nobody else’s', () => {
    const all = [msg(MAYA, ME, 'reply', 3 * M, 'second'), msg(ME, MAYA, 'reply', 5 * M, 'first'), msg(THEO, ME, 'reply', 4 * M, 'not hers')];
    const items = threadItems(all, ME, MAYA);
    expect(items.map((i) => (i.kind === 'text' ? i.message.body : ''))).toEqual(['first', 'second']);
  });

  it('several likes in a row from one person become ONE entry (a burst of hearts is one tidy bubble)', () => {
    const items = threadItems(
      [msg(MAYA, ME, 'like', 4 * M, '', note()), msg(MAYA, ME, 'like', 3 * M, '', live()), msg(MAYA, ME, 'like', 2 * M, '', note('another'))],
      ME,
      MAYA,
    );
    expect(items).toHaveLength(1);
    const group = items[0];
    expect(group?.kind).toBe('likes');
    expect(group?.kind === 'likes' && group.messages).toHaveLength(3);
  });

  it('but a comment in between, another sender, or a long pause starts a new entry', () => {
    const at = Date.parse('2026-11-19T12:00:00Z');
    const items = threadItems(
      [
        msg(MAYA, ME, 'like', 60 * M, '', note(), null, at),
        msg(MAYA, ME, 'like', 59 * M, '', live(), null, at),
        msg(MAYA, ME, 'comment', 58 * M, 'nice', note(), null, at),
        msg(MAYA, ME, 'like', 57 * M, '', note('x'), null, at),
        msg(ME, MAYA, 'like', 56 * M, '', note('mine'), null, at),
        msg(MAYA, ME, 'like', 30 * M, '', note('later'), null, at),
      ],
      ME,
      MAYA,
    );
    expect(items.map((i) => i.kind)).toEqual(['likes', 'text', 'likes', 'likes', 'likes']);
    expect(items[0]?.kind === 'likes' && items[0].messages).toHaveLength(2);
  });

  it('a group starts at its first like and ends at its last — and keeps its first like’s id as its key', () => {
    const a = msg(MAYA, ME, 'like', 4 * M, '', note());
    const b = msg(MAYA, ME, 'like', 2 * M, '', live());
    const [g] = threadItems([b, a], ME, MAYA);
    expect(g?.id).toBe(a.id);
    expect(g?.createdAt).toBe(a.createdAt);
    expect(g?.kind === 'likes' && g.endsAt).toBe(b.createdAt);
  });

  it('what a group says: one like, several of a kind, a mix — and whose they are', () => {
    const n = msg(MAYA, ME, 'like', 1, '', note());
    const s = msg(MAYA, ME, 'like', 2, '', live());
    expect(likeSentence([n], false)).toBe('liked your note');
    expect(likeSentence([s], false)).toBe('liked your song');
    expect(likeSentence([n, n], false)).toBe('liked 2 of your notes');
    expect(likeSentence([s, s, s], false)).toBe('liked 3 of your songs');
    expect(likeSentence([n, s], false)).toBe('liked 2 of your notes and songs');
    expect(likeSentence([s], true)).toBe('You liked their song');
    expect(likeSentence([n, s], true)).toBe('You liked 2 of their notes and songs');
    // nothing readable attached: taken to be a note
    expect(likeSentence([msg(MAYA, ME, 'like', 1)], false)).toBe('liked your note');
  });

  it('the title of a quote says whether it is a comment or a private reply, and about what', () => {
    expect(aboutLine('comment', note(), false)).toBe('Comment on your note');
    expect(aboutLine('reply', live(), true)).toBe('Reply to their song');
    expect(subjectNoun(null)).toBe('note');
    expect(subjectNoun(live())).toBe('song');
  });
});

describe('rows of any thread', () => {
  const at = (h: number, m = 0, day = 14) => new Date(2026, 10, day, h, m).toISOString();
  const item = (id: string, senderId: string, createdAt: string, endsAt?: string) => ({ id, senderId, createdAt, ...(endsAt ? { endsAt } : {}) });

  it('say which side a message is on with `isMine` — the simulated chats’ “me” is not a real account’s id', () => {
    const rows = buildRows([item('a', ME, at(10)), item('b', MAYA, at(10, 1))], true, (m) => m.senderId === ME);
    expect(rows.filter((r) => r.kind === 'msg').map((r) => (r.kind === 'msg' ? r.showName : null))).toEqual([false, true]);
    // with the default (the simulated “me”), the real account is somebody else
    const other = buildRows([item('a', ME, at(10))], true);
    expect(other.find((r) => r.kind === 'msg' && r.showName)).toBeDefined();
  });

  it('an entry that stands for several messages joins what follows from where it ENDS', () => {
    const group = item('g', MAYA, at(10, 0), at(10, 8));
    const next = item('n', MAYA, at(10, 11));
    expect(joinsRun(group, next)).toBe(true); // three minutes after the last like
    expect(joinsRun(item('g', MAYA, at(10, 0)), next)).toBe(false); // …but eleven after a single message
    const rows = buildRows([group, next], false, () => false);
    expect(rows.filter((r) => r.kind === 'msg').map((r) => (r.kind === 'msg' ? r.position : ''))).toEqual(['first', 'last']);
  });

  it('never join across days or senders', () => {
    expect(joinsRun(item('a', MAYA, at(23, 59, 13)), item('b', MAYA, at(0, 1, 14)))).toBe(false);
    expect(joinsRun(item('a', MAYA, at(10)), item('b', ME, at(10, 1)))).toBe(false);
    expect(joinsRun(undefined, item('b', ME, at(10, 1)))).toBe(false);
  });
});

describe('one list, newest first', () => {
  it('puts the simulated chats and the real people in one order, newest first; ties keep the chats first', () => {
    const merged = mergeInbox(
      [
        { at: '2026-11-19T10:00:00.000Z', id: 'c-old' },
        { at: '2026-11-19T12:00:00.000Z', id: 'c-new' },
      ],
      [
        { at: '2026-11-19T11:00:00.000Z', id: 'p-mid' },
        { at: '2026-11-19T12:00:00.000Z', id: 'p-tie' },
        { at: '2026-11-19T09:00:00.000+00:00', id: 'p-oldest' },
      ],
    );
    expect(merged.map((e) => e.item.id)).toEqual(['c-new', 'p-tie', 'p-mid', 'c-old', 'p-oldest']);
  });

  it('compares real times, not strings (a server’s +00:00 and microseconds against our Z)', () => {
    const merged = mergeInbox([{ at: '2026-11-19T10:00:00.500Z', id: 'c' }], [{ at: '2026-11-19T10:00:00.123456+00:00', id: 'p' }]);
    expect(merged.map((e) => e.item.id)).toEqual(['c', 'p']);
  });

  it('an unreadable time sorts last, and nothing is nothing', () => {
    expect(mergeInbox([{ at: 'garbage', id: 'x' }], [{ at: '2026-11-19T10:00:00Z', id: 'p' }]).map((e) => e.item.id)).toEqual(['p', 'x']);
    expect(mergeInbox([], [])).toEqual([]);
  });
});

type ProbeState = { ids: string[]; mine?: boolean };
/** What the scrolling probe is told, and how often it was asked to scroll. */
const probe = { set: (_next: ProbeState) => {}, scrolls: 0 };
/** The scrolling hook on a bare scroller, so the tests can move it and watch what it counts. */
function ScrollProbe() {
  const [state, setState] = useState<ProbeState>({ ids: ['b', 'c'] });
  probe.set = setState;
  const s = useStickToBottom({ resetKey: 'x', count: state.ids.length, lastKey: state.ids.at(-1), lastIsMine: !!state.mine, firstKey: state.ids[0] });
  return createElement(
    'div',
    {
      ref: (el: HTMLDivElement | null) => {
        (s.scroller as { current: HTMLDivElement | null }).current = el;
        if (el) el.scrollTo = (() => void probe.scrolls++) as never;
      },
      onScroll: s.onScroll,
      'data-testid': 'sc',
    },
    createElement('div', { ref: s.content }),
    createElement('output', { 'data-fresh': s.fresh, 'data-bottom': String(s.atBottom) }),
  );
}

describe('the scrolling every thread shares', () => {
  const scrollTo = async (c: HTMLElement, top: number) => {
    const el = c.querySelector('[data-testid="sc"]') as HTMLElement;
    for (const [k, v] of [
      ['scrollHeight', 1000],
      ['clientHeight', 300],
      ['scrollTop', top],
    ] as const)
      Object.defineProperty(el, k, { configurable: true, value: v });
    await run(() => void el.dispatchEvent(new Event('scroll', { bubbles: true })));
  };
  const out = (c: HTMLElement) => c.querySelector('output') as HTMLElement;

  it('follows what arrives while you are at the bottom, and counts it while you are reading above', async () => {
    probe.scrolls = 0;
    const c = await show(createElement(ScrollProbe));
    await run(() => probe.set({ ids: ['b', 'c', 'd'] })); // at the bottom: follow
    expect(out(c).getAttribute('data-fresh')).toBe('0');
    await wait(30);
    expect(probe.scrolls).toBeGreaterThan(0);
    await scrollTo(c, 100); // reading higher up
    expect(out(c).getAttribute('data-bottom')).toBe('false');
    await run(() => probe.set({ ids: ['b', 'c', 'd', 'e'] }));
    await run(() => probe.set({ ids: ['b', 'c', 'd', 'e', 'f'] }));
    expect(out(c).getAttribute('data-fresh')).toBe('2');
    await scrollTo(c, 705); // back at the bottom: nothing is new any more
    expect(out(c).getAttribute('data-fresh')).toBe('0');
    expect(out(c).getAttribute('data-bottom')).toBe('true');
  });

  it('your own message always brings you to the bottom, and older messages added on top are not "new"', async () => {
    probe.scrolls = 0;
    const c = await show(createElement(ScrollProbe));
    await scrollTo(c, 100);
    await run(() => probe.set({ ids: ['b', 'c', 'd'], mine: true }));
    await wait(30);
    expect(probe.scrolls).toBeGreaterThan(0);
    expect(out(c).getAttribute('data-fresh')).toBe('0');
    await run(() => probe.set({ ids: ['a', 'b', 'c', 'd'] })); // an older one appears at the top
    expect(out(c).getAttribute('data-fresh')).toBe('0');
  });
});

describe('ordering a thread', () => {
  it('is by real time, whatever format the server wrote it in', () => {
    const a = msg(MAYA, ME, 'reply', 0, 'a');
    const b = { ...msg(MAYA, ME, 'reply', 0, 'b'), createdAt: '2026-11-19T10:00:00.5Z' };
    const c = { ...msg(MAYA, ME, 'reply', 0, 'c'), createdAt: '2026-11-19T10:00:00.123456+00:00' };
    const ordered = orderedThread([b, c, { ...a, createdAt: '2026-11-19T09:59:59Z' }], ME, MAYA);
    expect(ordered.map((m) => m.body)).toEqual(['a', 'c', 'b']);
    expect(groupItems(ordered)).toHaveLength(3);
  });
});

// ── the screens ───────────────────────────────────────────────────────────────────────────────────────

let server: MemoryActivityServer;
let unmount: (() => Promise<void>) | null = null;
const show = async (node: Parameters<typeof mount>[0]) => {
  const m = await mount(node);
  unmount = m.unmount;
  return m.container;
};
const seed = (...ms: ActivityMessage[]) => {
  server.messages.push(...ms);
};

beforeEach(() => {
  seq = 0;
  forgetThreadDrafts();
  server = new MemoryActivityServer();
  setActivityApiForTesting(server.api(ME));
  setCommunityApiForTesting(new MemoryServer().api(ME));
  setNowPlayingApiForTesting(new MemoryNowPlayingServer().api(ME));
  useAuthStore.setState({ status: 'signedIn', user: { id: ME, email: null, provider: null, name: null } });
  useActivityStore.getState().reset();
  usePeopleStore.setState({ people: { [MAYA]: { name: 'Maya Lin', username: 'maya' }, [THEO]: { name: 'Theo' } } });
  useChatStore.setState({ conversations: [], messages: [], activeId: null, drafts: {}, typing: {}, replyingTo: {}, recentEmoji: [], search: '' });
  useNavStore.setState({ section: 'chat', sub: null });
  localStorage.removeItem('pact-chat-tab');
});
afterEach(async () => {
  await unmount?.();
  unmount = null;
  document.body.innerHTML = '';
  useActivityStore.getState().reset();
  setActivityApiForTesting(null);
  setCommunityApiForTesting(null);
  setNowPlayingApiForTesting(null);
  useAuthStore.setState({ status: 'guest', user: null });
  useNavStore.setState({ section: 'home', sub: null });
});

describe('the conversation list', () => {
  const props = { activeId: null, onSelect: () => {}, onNewGroup: () => {}, onFriends: () => {}, pendingRequests: 0, onSelectThread: () => {} };
  const rows = (c: HTMLElement) => [...c.querySelectorAll('aside li button')] as HTMLButtonElement[];

  it('is ONE list: a real person and a simulated friend side by side, newest first, with no separate section or heading', async () => {
    const dm = useChatStore.getState().ensureDm('alex');
    useChatStore.getState().addMessage({ conversationId: dm, senderId: 'alex', body: 'standup in 10', createdAt: new Date(Date.now() - 60 * M).toISOString() });
    seed(msg(MAYA, ME, 'reply', 5 * M, 'got a minute?'));
    await useActivityStore.getState().loadMessages();
    const c = await show(createElement(ConversationList, props));
    const r = rows(c);
    expect(r).toHaveLength(2);
    expect(r[0]?.textContent).toContain('Maya Lin'); // five minutes ago
    expect(r[1]?.textContent).toContain('Alex Rivera'); // an hour ago
    expect(c.querySelectorAll('aside ul')).toHaveLength(1);
    expect(c.textContent).not.toContain('Notes & songs');
    expect(c.querySelector('aside h3')).toBeNull();
  });

  it('both kinds of row are the same row: name, when, a one-line preview, an unread count', async () => {
    const dm = useChatStore.getState().ensureDm('alex');
    useChatStore.getState().addMessage({ conversationId: dm, senderId: 'alex', body: 'standup in 10' });
    seed(msg(MAYA, ME, 'like', 5 * M, '', note('hello')), msg(MAYA, ME, 'reply', 4 * M, 'got a minute?'));
    await useActivityStore.getState().loadMessages();
    const c = await show(createElement(ConversationList, props));
    const [a, b] = rows(c);
    expect(a?.className).toBe(b?.className);
    for (const row of [a, b]) {
      expect(row?.querySelector('.truncate')).not.toBeNull();
      expect(row?.textContent).toMatch(/\d* ?unread/);
    }
    expect(rows(c).find((x) => x.textContent?.includes('Maya'))?.textContent).toContain('2 unread');
  });

  it('a like previews as a heart and "liked your note" (and yours as "You liked their song")', async () => {
    seed(msg(MAYA, ME, 'like', 5 * M, '', note()), msg(ME, THEO, 'like', 4 * M, '', live()));
    await useActivityStore.getState().loadMessages();
    const c = await show(createElement(ConversationList, props));
    const maya = rows(c).find((x) => x.textContent?.includes('Maya')) as HTMLElement;
    expect(maya.textContent).toContain('liked your note');
    expect(maya.querySelector('svg.fill-current')).not.toBeNull();
    expect(rows(c).find((x) => x.textContent?.includes('Theo'))?.textContent).toContain('You liked their song');
  });

  it('the search finds people by name and by what was said, and the simulated chats by theirs', async () => {
    const dm = useChatStore.getState().ensureDm('alex');
    useChatStore.getState().addMessage({ conversationId: dm, senderId: 'alex', body: 'standup' });
    seed(msg(MAYA, ME, 'reply', 5 * M, 'pizza on friday?'));
    await useActivityStore.getState().loadMessages();
    const c = await show(createElement(ConversationList, props));
    const search = async (q: string) => {
      useChatStore.setState({ search: q });
      await run(async () => {});
      return rows(c).map((x) => x.textContent ?? '');
    };
    expect((await search('maya')).join('|')).toContain('Maya');
    expect(await search('maya')).toHaveLength(1);
    expect(await search('pizza')).toHaveLength(1);
    expect(await search('alex')).toHaveLength(1);
    expect(await search('standup')).toHaveLength(1);
    expect(await search('zzz')).toHaveLength(0);
    expect(c.textContent).toContain('No chats match');
  });

  it('opening a real person asks for their thread; opening a friend asks for the chat', async () => {
    const dm = useChatStore.getState().ensureDm('alex');
    useChatStore.getState().addMessage({ conversationId: dm, senderId: 'alex', body: 'hi' });
    seed(msg(MAYA, ME, 'reply', 5 * M, 'hello'));
    await useActivityStore.getState().loadMessages();
    const opened: string[] = [];
    const c = await show(
      createElement(ConversationList, {
        ...props,
        onSelect: (id: string) => opened.push(`chat:${id}`),
        onSelectThread: (id: string) => opened.push(`person:${id}`),
      }),
    );
    await click(rows(c).find((x) => x.textContent?.includes('Maya')) as HTMLElement);
    await click(rows(c).find((x) => x.textContent?.includes('Alex')) as HTMLElement);
    expect(opened).toEqual([`person:${MAYA}`, `chat:${dm}`]);
  });

  it('marks the open conversation, whichever world it is from', async () => {
    seed(msg(MAYA, ME, 'reply', 5 * M, 'hello'));
    await useActivityStore.getState().loadMessages();
    const c = await show(createElement(ConversationList, { ...props, activeThreadId: MAYA }));
    expect(rows(c)[0]?.getAttribute('aria-current')).toBe('true');
    // and no unread badge on the one you are reading
    expect(rows(c)[0]?.textContent).not.toContain('unread');
  });

  it('a guest (or nothing yet) has just the simulated chats — and an honest empty state', async () => {
    useAuthStore.setState({ status: 'guest', user: null });
    const c = await show(createElement(ConversationList, props));
    expect(rows(c)).toHaveLength(0);
    expect(c.textContent).toContain('No conversations yet');
  });
});

describe('a real person’s conversation', () => {
  const thread = async (personId = MAYA) => {
    await useActivityStore.getState().loadMessages();
    const c = await show(createElement(PersonThread, { personId }));
    await wait(300);
    return c;
  };

  it('looks like every other chat: the same header, message box and log', async () => {
    seed(msg(MAYA, ME, 'reply', 5 * M, 'hello'));
    const c = await thread();
    expect(c.querySelector('section')?.getAttribute('aria-label')).toBe('Conversation with Maya Lin');
    expect(c.querySelector('header h2')?.textContent).toBe('Maya Lin');
    expect(c.querySelector('header p')?.textContent).toBe('@maya');
    expect(c.querySelector('[role="log"]')).not.toBeNull();
    const box = c.querySelector('textarea') as HTMLTextAreaElement;
    expect(box.getAttribute('aria-label')).toBe('Message');
    expect(box.maxLength).toBe(500);
    expect(c.querySelector('button[aria-label="Send message"]')).not.toBeNull();
    expect(c.querySelector('button[aria-label="Emoji"]')).not.toBeNull();
    // no "this is a different world" banner
    expect(c.textContent).not.toContain('Notes & songs');
    expect(c.textContent).not.toContain('Likes, comments and private replies about notes and songs');
  });

  it('a like is a compact bubble from them — "liked your note" with the note set into it — on the left, with their avatar, NOT centred', async () => {
    seed(msg(MAYA, ME, 'like', 5 * M, '', note('Heads down until 3', song({ title: 'Pinned Song' }))));
    const c = await thread();
    const bubble = c.querySelector('[data-kind="like"]') as HTMLElement;
    expect(bubble.textContent).toContain('liked your note');
    expect(bubble.textContent).toContain('Heads down until 3');
    expect(bubble.textContent).toContain('Pinned Song');
    expect(bubble.querySelector('[data-context="note"] [data-track-art]')).not.toBeNull();
    expect(bubble.querySelector('svg.fill-current')).not.toBeNull(); // the heart
    // the row: theirs, on the left, with the avatar column — and nothing centred
    const row = bubble.closest('[data-message-id]') as HTMLElement;
    expect(row.className).toContain('justify-start');
    expect(row.className).not.toContain('justify-center');
    // everything directly in the log is a bubble row or a date chip — never a centred card
    const content = c.querySelector('[role="log"] > div') as HTMLElement;
    expect([...content.children].every((child) => child.matches('.sticky, [data-message-id]'))).toBe(true);
    expect(row.querySelector('[data-track-art]')).not.toBeNull();
  });

  it('a like of a song says "song" and shows its cover and title', async () => {
    seed(msg(MAYA, ME, 'like', 5 * M, '', live(song({ title: 'Live One' }))));
    const c = await thread();
    const bubble = c.querySelector('[data-kind="like"]') as HTMLElement;
    expect(bubble.textContent).toContain('liked your song');
    expect(bubble.textContent).toContain('Live One');
    expect(bubble.querySelector('[data-context="listening"] [data-track-art]')).not.toBeNull();
  });

  it('a comment and a private reply are normal bubbles with the quote of what they were about on top', async () => {
    seed(
      msg(MAYA, ME, 'comment', 6 * M, 'love it', note('my note')),
      msg(MAYA, ME, 'reply', 5 * M * 5, 'see you later', null),
      msg(ME, MAYA, 'reply', 1 * M, 'thanks!', note('their note')),
    );
    const c = await thread();
    const comment = [...c.querySelectorAll('[data-kind="comment"]')][0] as HTMLElement;
    expect(comment.textContent).toContain('Comment on your note');
    expect(comment.textContent).toContain('my note');
    expect(comment.textContent).toContain('love it');
    const plain = c.querySelector('[data-kind="reply"]') as HTMLElement;
    expect(plain.querySelector('[data-context]')).toBeNull(); // a message about nothing has no quote
    const mine = [...c.querySelectorAll('[data-kind="reply"]')].find((b) => b.textContent?.includes('thanks!')) as HTMLElement;
    expect(mine.textContent).toContain('Reply to their note');
    // yours are on the right, on the accent
    const row = mine.closest('[data-message-id]') as HTMLElement;
    expect(row.className).toContain('justify-end');
    expect(mine.className).toContain('bg-brand');
  });

  it('many likes in a row are one bubble: the first three, the rest one tap away', async () => {
    seed(...Array.from({ length: 7 }, (_, i) => msg(MAYA, ME, 'like', (10 - i) * 10_000, '', i % 2 ? live(song({ title: `Song ${i}` })) : note(`note ${i}`))));
    const c = await thread();
    expect(c.querySelectorAll('[data-kind="like"]')).toHaveLength(1);
    const bubble = c.querySelector('[data-kind="like"]') as HTMLElement;
    expect(bubble.textContent).toContain('liked 7 of your notes and songs');
    expect(bubble.querySelectorAll('[data-context]')).toHaveLength(3);
    const more = [...bubble.querySelectorAll('button')].find((b) => b.textContent?.includes('Show 4 more')) as HTMLButtonElement;
    expect(more.getAttribute('aria-expanded')).toBe('false');
    await click(more);
    expect(bubble.querySelectorAll('[data-context]')).toHaveLength(7);
    expect(more.textContent).toBe('Show fewer');
    await click(more);
    expect(bubble.querySelectorAll('[data-context]')).toHaveLength(3);
  });

  it('groups into runs like the other chats: one avatar and one time under the last bubble of a run, a date chip for a new day', async () => {
    const t = Date.parse('2026-11-19T12:00:00Z');
    seed(
      msg(MAYA, ME, 'reply', 2 * 24 * 60 * M, 'two days ago', null, null, t),
      msg(MAYA, ME, 'reply', 60 * M, 'one', null, null, t),
      msg(MAYA, ME, 'reply', 59 * M, 'two', null, null, t),
      msg(MAYA, ME, 'reply', 58 * M, 'three', null, null, t),
    );
    const c = await thread();
    const rowsOf = [...c.querySelectorAll('[data-message-id]')] as HTMLElement[];
    expect(rowsOf).toHaveLength(4);
    // the run of three: an avatar only on the last one, a time only on the last one
    const run = rowsOf.slice(1);
    expect(run.map((r) => r.querySelector('[data-track-art], span.w-8 > *') !== null)).toEqual([false, false, true]);
    expect(run.map((r) => r.querySelector('span.text-subtle-foreground') !== null)).toEqual([false, false, true]);
    // tighter spacing inside a run
    expect(run[1]?.className).toContain('mt-0.5');
    expect(run[0]?.className).toContain('mt-3');
    // a separate chip per day
    expect(c.querySelectorAll('[role="log"] .sticky')).toHaveLength(2);
  });

  it('opening it marks what is addressed to you as read, and clears the bell’s entries', async () => {
    seed(msg(MAYA, ME, 'reply', 5 * M, 'hello'), msg(MAYA, ME, 'like', 4 * M, '', note()));
    await useActivityStore.getState().loadMessages();
    expect(useActivityStore.getState().messages.filter((m) => !m.readAt)).toHaveLength(2);
    await thread();
    expect(useActivityStore.getState().messages.filter((m) => !m.readAt)).toHaveLength(0);
    expect(useActivityStore.getState().viewing).toBe(MAYA);
  });

  it('forgets who it was showing when it closes', async () => {
    const c = await thread();
    expect(c).toBeDefined();
    await unmount?.();
    unmount = null;
    expect(useActivityStore.getState().viewing).toBeNull();
  });

  it('sends what you type as a private reply (Enter), keeps your place, and shows it as your bubble', async () => {
    seed(msg(MAYA, ME, 'reply', 5 * M, 'hello'));
    const c = await thread();
    const box = c.querySelector('textarea') as HTMLTextAreaElement;
    await typeInto(box, 'on my way');
    await run(() => void box.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })));
    await wait();
    expect((await server.api(MAYA).messages({ with: ME })).some((m) => m.body === 'on my way' && m.senderId === ME)).toBe(true);
    expect(box.value).toBe('');
    const mine = [...c.querySelectorAll('[data-kind="reply"]')].find((b) => b.textContent?.includes('on my way')) as HTMLElement;
    expect(mine.closest('[data-message-id]')?.className).toContain('justify-end');
  });

  it('cannot send nothing, or more than 500 characters; the count shows near the limit', async () => {
    seed(msg(MAYA, ME, 'reply', 5 * M, 'hello'));
    const c = await thread();
    const send = c.querySelector('button[aria-label="Send message"]') as HTMLButtonElement;
    const box = c.querySelector('textarea') as HTMLTextAreaElement;
    expect(send.disabled).toBe(true);
    await typeInto(box, '   ');
    expect(send.disabled).toBe(true);
    await typeInto(box, 'x'.repeat(480));
    expect(send.disabled).toBe(false);
    expect(c.textContent).toContain('20'); // characters left
    expect(box.maxLength).toBe(500);
  });

  it('if sending fails the text stays and you are told', async () => {
    seed(msg(MAYA, ME, 'reply', 5 * M, 'hello'));
    const c = await thread();
    server.failNext = new (await import('@/features/activity/types')).ActivityError('not_allowed');
    const box = c.querySelector('textarea') as HTMLTextAreaElement;
    await typeInto(box, 'will not go');
    await click(c.querySelector('button[aria-label="Send message"]') as HTMLButtonElement);
    await wait();
    expect(box.value).toBe('will not go');
    expect((await server.api(MAYA).messages({ with: ME })).some((m) => m.body === 'will not go')).toBe(false);
  });

  it('a draft you leave behind is there when you come back (this session only)', async () => {
    seed(msg(MAYA, ME, 'reply', 5 * M, 'hello'), msg(THEO, ME, 'reply', 4 * M, 'hi'));
    await useActivityStore.getState().loadMessages();
    const c = await show(createElement(PersonThread, { personId: MAYA }));
    await wait();
    await typeInto(c.querySelector('textarea') as HTMLTextAreaElement, 'half a thought');
    await unmount?.();
    const again = await show(createElement(PersonThread, { personId: THEO }));
    await wait();
    expect((again.querySelector('textarea') as HTMLTextAreaElement).value).toBe('');
    await unmount?.();
    const back = await show(createElement(PersonThread, { personId: MAYA }));
    await wait();
    expect((back.querySelector('textarea') as HTMLTextAreaElement).value).toBe('half a thought');
  });

  it('shows loading, then the "say hi" state when there is nothing yet', async () => {
    const real = server.api(ME);
    setActivityApiForTesting({ ...real, messages: (o) => new Promise((r) => setTimeout(() => r(real.messages(o)), 150)) });
    const c = await show(createElement(PersonThread, { personId: MAYA }));
    expect(c.querySelector('[aria-label="Loading messages"]')).not.toBeNull();
    await run(() => useActivityStore.getState().loadMessages());
    await wait(300);
    expect(c.querySelector('[aria-label="Loading messages"]')).toBeNull();
    expect(c.textContent).toContain('Say hi to Maya');
  });

  it('says so, with a way to try again, when the conversation can’t be loaded', async () => {
    const real = server.api(ME);
    let fail = true;
    setActivityApiForTesting({ ...real, messages: (o) => (fail ? Promise.reject(new Error('offline')) : real.messages(o)) });
    const c = await show(createElement(PersonThread, { personId: MAYA }));
    await wait(200);
    expect(c.textContent).toContain('Couldn’t load this conversation');
    fail = false;
    seed(msg(MAYA, ME, 'reply', 5 * M, 'hello again'));
    await click([...c.querySelectorAll('button')].find((b) => b.textContent === 'Try again') as HTMLButtonElement);
    await wait(300);
    expect(c.textContent).toContain('hello again');
    expect(c.textContent).not.toContain('Couldn’t load this conversation');
  });

  it('tries again by itself when the connection is back, without a click', async () => {
    const real = server.api(ME);
    let fail = true;
    setActivityApiForTesting({ ...real, messages: (o) => (fail ? Promise.reject(new Error('offline')) : real.messages(o)) });
    const c = await show(createElement(PersonThread, { personId: MAYA }));
    await wait(200);
    expect(c.textContent).toContain('Couldn’t load this conversation');
    fail = false;
    seed(msg(MAYA, ME, 'reply', 5 * M, 'sent while you were offline'));
    await run(async () => {
      connectivity.markUnreachable();
      window.dispatchEvent(new Event('online'));
    });
    await wait(300);
    expect(c.textContent).toContain('sent while you were offline');
    expect(c.textContent).not.toContain('Couldn’t load this conversation');
    connectivity.reset();
  });

  it('a conversation that loaded is not read again when the connection comes back', async () => {
    seed(msg(MAYA, ME, 'reply', 5 * M, 'hello'));
    const real = server.api(ME);
    const reads = vi.fn(real.messages);
    setActivityApiForTesting({ ...real, messages: reads });
    await useActivityStore.getState().loadMessages();
    await show(createElement(PersonThread, { personId: MAYA }));
    await wait(300);
    const before = reads.mock.calls.length;
    await run(async () => {
      connectivity.markUnreachable();
      window.dispatchEvent(new Event('online'));
    });
    await wait(300);
    expect(reads.mock.calls.length).toBe(before);
    connectivity.reset();
  });

  it('with an old server (the migration missing) it says that, calmly', async () => {
    server.available = false;
    const c = await thread();
    expect(c.textContent).toContain('aren’t available');
  });

  it('shows hostile text as text, and a hostile link or picture is never one', async () => {
    seed(
      msg(MAYA, ME, 'reply', 5 * M, '<img src=x onerror=alert(1)>', {
        kind: 'listening',
        track: song({ title: '<b>t</b>', artworkUrl: 'https://attacker.example/p.gif', trackUrl: 'javascript:alert(1)' }),
        text: '<script>x</script>',
      }),
    );
    const c = await thread();
    expect(c.querySelector('script')).toBeNull();
    expect(c.querySelector('b')).toBeNull();
    expect(c.querySelectorAll('img')).toHaveLength(0);
    expect(c.textContent).toContain('<img src=x onerror=alert(1)>');
    expect(c.innerHTML).not.toContain('attacker.example');
    expect(c.querySelector('a')).toBeNull();
  });

  it('a song’s link in a quote is the player’s own page, opened safely', async () => {
    seed(msg(MAYA, ME, 'like', 5 * M, '', live()));
    const c = await thread();
    const a = c.querySelector('[data-kind="like"] a') as HTMLAnchorElement;
    expect(a.href).toBe('https://open.spotify.com/track/abc');
    expect(a.rel).toMatch(/noopener/);
    expect(a.target).toBe('_blank');
  });

  it('someone we can’t name is "Someone" — and it still works', async () => {
    const stranger = '55555555-5555-4555-8555-555555555555';
    seed(msg(stranger, ME, 'like', 5 * M, '', note()));
    const c = await thread(stranger);
    expect(c.querySelector('header h2')?.textContent).toBe('Someone');
    expect(c.querySelector('header p')?.textContent).toBe('pact member');
    expect(c.querySelector('[data-kind="like"]')).not.toBeNull();
  });

  it('has a back button for narrow screens when it is given one', async () => {
    let back = 0;
    seed(msg(MAYA, ME, 'reply', 5 * M, 'hello'));
    await useActivityStore.getState().loadMessages();
    const c = await show(createElement(PersonThread, { personId: MAYA, onBack: () => back++ }));
    await click(c.querySelector('button[aria-label="Back to chats"]') as HTMLButtonElement);
    expect(back).toBe(1);
  });
});

describe('the chat as a whole', () => {
  it('the old deep link #/chat/a:<person> opens that person’s conversation on the Direct messages tab', async () => {
    seed(msg(MAYA, ME, 'reply', 5 * M, 'hello from the bell'));
    await useActivityStore.getState().loadMessages();
    useNavStore.setState({ section: 'chat', sub: `a:${MAYA}` });
    const c = await show(createElement(ChatView));
    await wait(400);
    expect(c.querySelector('[role="tab"][aria-selected="true"]')?.textContent).toContain('Direct messages');
    expect(c.querySelector('section[aria-label="Conversation with Maya Lin"]')).not.toBeNull();
    expect(c.textContent).toContain('hello from the bell');
  });

  it('the Direct messages tab counts both worlds’ unread messages, and the list has them together', async () => {
    const dm = useChatStore.getState().ensureDm('alex');
    useChatStore.getState().addMessage({ conversationId: dm, senderId: 'alex', body: 'ping' });
    seed(msg(MAYA, ME, 'reply', 5 * M, 'hello'), msg(THEO, ME, 'like', 4 * M, '', note()));
    await useActivityStore.getState().loadMessages();
    useNavStore.setState({ section: 'chat', sub: null });
    localStorage.setItem('pact-chat-tab', 'dms');
    const c = await show(createElement(ChatView));
    await wait(200);
    // (the simulated chat that opens by itself on a wide screen is read at once; the two real people's messages are still waiting)
    expect(c.querySelector('#chat-tab-dms')?.textContent).toContain('2');
    expect(c.querySelectorAll('aside[aria-label="Conversations"] li button').length).toBe(3);
  });

  it('on a phone, Back returns to the list and stays there when another chat gets a message (the deep link is forgotten)', async () => {
    const original = window.matchMedia;
    window.matchMedia = ((query: string) => ({
      matches: false,
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
    })) as unknown as typeof window.matchMedia;
    try {
      const dm = useChatStore.getState().ensureDm('alex');
      useChatStore.getState().addMessage({ conversationId: dm, senderId: 'alex', body: 'ping from alex' });
      useNavStore.setState({ section: 'chat', sub: dm });
      const c = await show(createElement(ChatView));
      await wait(200);
      expect(c.querySelector('section[aria-label="Conversation with Alex Rivera"]')).not.toBeNull();
      await click(c.querySelector('button[aria-label="Back to chats"]') as HTMLButtonElement);
      expect(c.querySelector('section[aria-label="Conversation with Alex Rivera"]')).toBeNull();
      expect(useNavStore.getState().sub).toBeNull();
      await run(() => {
        useChatStore.getState().addMessage({ conversationId: dm, senderId: 'alex', body: 'another one' });
      });
      await wait(100);
      expect(c.querySelector('section[aria-label="Conversation with Alex Rivera"]')).toBeNull();
    } finally {
      window.matchMedia = original;
    }
  });

  it('opening a simulated friend still works (and a real person next to them does not leak into it)', async () => {
    const dm = useChatStore.getState().ensureDm('alex');
    useChatStore.getState().addMessage({ conversationId: dm, senderId: 'alex', body: 'ping from alex' });
    seed(msg(MAYA, ME, 'reply', 5 * M, 'hello'));
    await useActivityStore.getState().loadMessages();
    useNavStore.setState({ section: 'chat', sub: dm });
    const c = await show(createElement(ChatView));
    await wait(400);
    expect(c.querySelector('section[aria-label="Conversation with Alex Rivera"]')).not.toBeNull();
    expect(c.textContent).toContain('ping from alex');
    expect(c.querySelector('section[aria-label="Conversation with Maya Lin"]')).toBeNull();
    void ME_ID;
  });
});
