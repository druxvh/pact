import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ActivityApi } from './api';
import { buildThreads, unreadTotal } from './describe';
import { MemoryActivityServer } from './memoryApi';
import { type ActivityStore, createActivityStore, FEED_PAGE } from './store';
import { toActivityError } from './supabaseApi';
import { ActivityError, type ActivityMessage, type FeedItem, refKey, type SubjectRef, trackKey } from './types';

/** Answers that arrive late, out of order, or for somebody else: what the person did (or what is already known) must win. */
const uid = () => crypto.randomUUID();
const settle = async (ms = 100) => {
  await vi.advanceTimersByTimeAsync(ms);
};
const noteRef = (ownerId: string, key: string): SubjectRef => ({ ownerId, kind: 'note', key });

let server: MemoryActivityServer;
let me: string;
let api: ActivityApi;
let store: ActivityStore;
let visible: boolean;
/** Replaces single calls of the API for one test. */
let swap: Partial<ActivityApi>;

beforeEach(() => {
  vi.useFakeTimers();
  server = new MemoryActivityServer();
  me = uid();
  const real = server.api(me);
  swap = {};
  visible = true;
  api = new Proxy(real, { get: (t, p, r) => (swap as Record<PropertyKey, unknown>)[p] ?? Reflect.get(t, p, r) });
  store = createActivityStore(() => api, { peers: async () => [], names: async () => 'Maya', visible: () => visible, net: { onBackOnline: () => () => {} } });
});
afterEach(() => {
  store.getState().reset();
  vi.useRealTimers();
});

/** The next call of `name` works out its answer now but hands it over only when told to. */
function holdAnswer<K extends 'messages' | 'comments' | 'getMyNote' | 'like' | 'deleteMyNote' | 'setNotesVisibility' | 'getNotesVisibility'>(
  name: K,
): () => void {
  let release = () => {};
  const gate = new Promise<void>((r) => {
    release = r;
  });
  const real = server.api(me)[name] as (...a: unknown[]) => Promise<unknown>;
  (swap as Record<string, unknown>)[name] = async (...a: unknown[]) => {
    delete swap[name];
    // (a copy: the answer is what the server knew at that moment)
    const answer = structuredClone(await real(...a));
    await gate;
    return answer;
  };
  return release;
}
const other = (text = 'hello') => {
  const id = uid();
  const note = server.seedNote(id, text, null, 0, 'everyone');
  return { id, note, ref: noteRef(id, note.id) };
};
const wroteToMe = async (from: string, text = 'hi') => server.api(from).sendReply(me, text, null);
const unread = () => unreadTotal(store.getState().messages, me);

describe('reading a thread', () => {
  beforeEach(() => server.seedNote(me, 'mine', null, 0, 'everyone'));

  it('an answer from before the thread was read does not make it unread again', async () => {
    const maya = uid();
    await wroteToMe(maya);
    await store.getState().loadMessages();
    expect(unread()).toBe(1);
    const release = holdAnswer('messages');
    const late = store.getState().loadThread(maya); // asked while still unread on the server
    store.getState().setViewing(maya);
    expect(unread()).toBe(0);
    await settle();
    release();
    await late;
    expect(unread()).toBe(0);
  });

  it('a thread opened from a link before anything was loaded is read when its messages arrive — here and on the server', async () => {
    const maya = uid();
    await wroteToMe(maya);
    store.getState().setViewing(maya);
    await store.getState().loadThread(maya);
    await settle();
    expect(unread()).toBe(0);
    expect(server.messages[0]?.readAt).not.toBeNull();
  });

  it('…but not while the page is hidden, and not anybody else’s', async () => {
    const [maya, theo] = [uid(), uid()];
    await wroteToMe(maya);
    await wroteToMe(theo);
    visible = false;
    store.getState().setViewing(maya);
    await store.getState().loadMessages();
    expect(unread()).toBe(2);
    visible = true;
    await store.getState().loadMessages();
    expect(buildThreads(store.getState().messages, me).map((t) => [t.personId === maya, t.unread])).toEqual([
      [false, 1],
      [true, 0],
    ]);
  });

  it('a long conversation can be paged back past the messages that are kept', async () => {
    const maya = uid();
    const all: ActivityMessage[] = Array.from({ length: 650 }, (_, i) => ({
      id: `m${i}`,
      senderId: maya,
      recipientId: me,
      kind: 'reply',
      body: `n${i}`,
      context: null,
      createdAt: new Date(Date.UTC(2026, 0, 1, 0, i)).toISOString(),
      readAt: '2026-02-01T00:00:00.000Z',
    }));
    server.messages = all;
    store.getState().setViewing(maya);
    await store.getState().loadThread(maya);
    for (let i = 0; i < 8; i++) await store.getState().loadThread(maya, store.getState().messages.at(-1)?.createdAt);
    expect(store.getState().messages).toHaveLength(650);
  });
});

describe('comments', () => {
  it('a comment posted while the thread was being read stays', async () => {
    const { ref } = other();
    const release = holdAnswer('comments');
    const loading = store.getState().loadComments(ref);
    await settle(0);
    await store.getState().addComment(ref, 'me too', { kind: 'note' });
    release();
    await loading;
    await settle();
    expect(store.getState().comments[refKey(ref)]?.items.map((c) => c.body)).toEqual(['me too']);
  });

  it('a comment deleted while the thread was being read again stays deleted', async () => {
    const { ref } = other();
    const mine = await server.api(me).addComment(ref, 'oops', { kind: 'note' });
    await store.getState().loadComments(ref);
    const release = holdAnswer('comments');
    const loading = store.getState().loadComments(ref);
    await settle(0);
    await store.getState().deleteComment(ref, mine.id);
    release();
    await loading;
    await settle();
    expect(store.getState().comments[refKey(ref)]?.items).toEqual([]);
  });

  it('one failed refresh of an open thread does not end its refreshing', async () => {
    const { ref } = other();
    server.seedComment(ref, uid(), 'first');
    await store.getState().loadComments(ref);
    swap.comments = async () => {
      delete swap.comments;
      throw new ActivityError('network');
    };
    await store.getState().loadComments(ref);
    expect(store.getState().comments[refKey(ref)]?.status).toBe('ready');
  });
});

describe('my note', () => {
  it('an answer from before I changed who sees my notes does not put the old choice back', async () => {
    const release = holdAnswer('getNotesVisibility');
    const loading = store.getState().loadMine();
    await settle(0);
    await store.getState().setVisibility('off');
    release();
    await loading;
    expect(store.getState().mine.visibility).toBe('off');
  });

  it('an answer from before I posted does not take the new note away', async () => {
    const release = holdAnswer('getMyNote');
    const loading = store.getState().loadMine();
    await settle(0);
    await store.getState().postNote({ text: 'new', track: null });
    release();
    await loading;
    expect(store.getState().mine.note?.text).toBe('new');
  });

  it('deleting it, or changing the setting, that finishes after another account signed in changes nothing of theirs', async () => {
    server.seedNote(me, 'A’s');
    for (const [name, act] of [
      ['deleteMyNote', () => store.getState().deleteNote()],
      ['setNotesVisibility', () => store.getState().setVisibility('off')],
    ] as const) {
      const release = holdAnswer(name);
      const late = act();
      await settle(0);
      store.getState().reset();
      const theirs = server.seedNote(uid(), 'B’s');
      store.setState({ mine: { note: theirs, loaded: true, visibility: 'everyone', unavailable: false } });
      release();
      await late;
      expect(store.getState().mine).toMatchObject({ note: { text: 'B’s' }, visibility: 'everyone' });
    }
  });
});

describe('hearts', () => {
  it('a burst still being sent when the account changes sends nothing more (it would be the next account’s)', async () => {
    const { ref } = other();
    const release = holdAnswer('like');
    const unlike = vi.fn(async () => {});
    swap.unlike = unlike;
    const first = store.getState().toggleLike(ref, { kind: 'note' });
    await store.getState().toggleLike(ref, { kind: 'note' }); // taken back at once: an "unlike" is due after the like
    store.getState().reset();
    release();
    await first;
    expect(unlike).not.toHaveBeenCalled();
  });

  it('a song’s key is never cut in the middle of an emoji (the database refuses the whole batch of counts)', () => {
    for (const pad of ['', 'x']) {
      const key = trackKey({ source: 'spotify', title: pad + '🎧'.repeat(149), artist: 'a' });
      expect(key.length).toBeLessThanOrEqual(200);
      expect(encodeURIComponent(key)).toBeTruthy(); // (throws on half a pair)
    }
  });
});

describe('the feed', () => {
  it('“Load more” does not come back once the end has been reached', async () => {
    for (let i = 0; i < FEED_PAGE + 5; i++) server.seedNote(uid(), `n${i}`, null, (i + 1) * 60_000, 'everyone');
    await store.getState().refreshFeed();
    expect(store.getState().hasMore).toBe(true);
    await store.getState().loadMoreFeed();
    expect(store.getState().hasMore).toBe(false);
    await store.getState().refreshFeed();
    expect(store.getState().feed).toHaveLength(FEED_PAGE + 5);
    expect(store.getState().hasMore).toBe(false);
  });

  it('a server that was briefly down is not a server without the feature, and is asked again', async () => {
    server.seedNote(uid(), 'hello', null, 0, 'everyone');
    let answers = 0;
    swap.feed = async (): Promise<FeedItem[]> => {
      if (++answers < 2) throw toActivityError({ code: '57014', message: 'canceling statement due to statement timeout' });
      delete swap.feed;
      return api.feed();
    };
    await store.getState().start();
    await store.getState().ensureFeed();
    expect(store.getState().feedStatus).toBe('error');
    await settle(130_000);
    expect(store.getState().feedStatus).toBe('ready');
    expect(store.getState().feed).toHaveLength(1);
  });
});
