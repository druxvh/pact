import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryBlocksServer } from '@/features/blocks/memoryApi';
import { createBlocksStore } from '@/features/blocks/store';
import { BlocksError } from '@/features/blocks/types';
import type { ActivityApi, ActivityEvent } from './api';
import { MemoryActivityServer } from './memoryApi';
import { type ActivitySink, type ActivityStore, createActivityStore, FEED_PAGE } from './store';
import { type ActivityMessage, refKey, type SubjectRef } from './types';

/**
 * People I muted or blocked never reach the Activity state — whether the database already left them out (the normal case) or an older
 * answer, a cache or a live event brings them anyway ("defense in depth") — and they come back, read afresh, when they are taken off.
 */

const uid = () => crypto.randomUUID();
const settle = async (ms = 100) => {
  await vi.advanceTimersByTimeAsync(ms);
};
const code = async (p: Promise<unknown>) => ((await p.then(() => null).catch((e) => e)) as { code?: string } | null)?.code ?? null;
const noteRef = (ownerId: string, key: string): SubjectRef => ({ ownerId, kind: 'note', key });

let server: MemoryActivityServer;
let blocks: MemoryBlocksServer;
let me: string;
let api: ActivityApi;
let store: ActivityStore;
let blocksStore: ReturnType<typeof createBlocksStore>;
let sink: { notice: ReturnType<typeof vi.fn>; resolve: ReturnType<typeof vi.fn>; toast: ReturnType<typeof vi.fn>; dismiss: ReturnType<typeof vi.fn> };
let events: ((e: ActivityEvent) => void) | null;
let peers: string[];
let stopWatching: () => void;
/** When set, an unmute / unblock waits on this instead of going straight to the server. */
let holdClear: ((id: string) => Promise<void>) | null = null;

/** `leaky`: the in-memory server is told nobody is hidden, so it sends everything a hidden person has — the client must drop it itself. */
function build(leaky = true) {
  server = new MemoryActivityServer();
  blocks = new MemoryBlocksServer();
  if (!leaky) {
    server.hides = blocks.hides;
    blocks.onBlock = (a, b) => server.dropTies(a, b);
  }
  me = uid();
  const inner = server.api(me);
  api = {
    ...inner,
    subscribe: (cb) => {
      events = cb;
      return inner.subscribe(cb);
    },
  };
  holdClear = null;
  blocksStore = createBlocksStore(() => {
    const b = blocks.api(me);
    return { ...b, clear: (id) => (holdClear ? holdClear(id) : b.clear(id)) };
  });
  sink = { notice: vi.fn(), resolve: vi.fn(), toast: vi.fn(), dismiss: vi.fn() };
  peers = [];
  store = createActivityStore(() => api, {
    names: async () => 'Maya',
    peers: async () => peers,
    sink: sink as unknown as ActivitySink,
    visible: () => true,
    hidden: () => blocksStore.getState().hidden,
  });
  stopWatching = blocksStore.subscribe((s, prev) => {
    if (s.hidden !== prev.hidden) store.getState().hiddenChanged();
    if (s.settled !== prev.settled) store.getState().hiddenSettled();
  });
}

beforeEach(() => {
  vi.useFakeTimers();
  events = null;
  build();
});
afterEach(() => {
  stopWatching();
  store.getState().reset();
  blocksStore.getState().reset();
  vi.useRealTimers();
});

/** Another person with a note I can see. */
function person(text = 'hello') {
  const id = uid();
  const note = server.seedNote(id, text, null, 0, 'everyone');
  return { id, note, ref: noteRef(id, note.id) };
}

describe('someone is added to the list', () => {
  it('everything held about them goes at once: their note, bubble, counts, thread and comments — nobody else’s', async () => {
    const x = person('x note');
    const y = person('y note');
    await store.getState().start();
    await store.getState().refreshFeed();
    await store.getState().loadComments(x.ref);
    server.seedComment(x.ref, y.id, 'y on x');
    server.seedComment(y.ref, x.id, 'x on y');
    server.seedComment(y.ref, y.id, 'y on y');
    await store.getState().loadComments(y.ref);
    await server.api(x.id).sendReply(me, 'hi from x', null);
    await server.api(y.id).sendReply(me, 'hi from y', null);
    await store.getState().loadMessages();
    store.getState().watchEngagement(x.ref);
    store.getState().setViewing(x.id);
    await settle();
    expect(Object.keys(store.getState().notes).sort()).toEqual([x.id, y.id].sort());
    expect(
      store
        .getState()
        .messages.map((m) => m.senderId)
        .sort(),
    ).toEqual([x.id, y.id].sort());

    await blocksStore.getState().set(x.id, 'mute', 'X');
    const s = store.getState();
    expect(s.feed.map((i) => i.ref.ownerId)).toEqual([y.id]);
    expect(Object.keys(s.notes)).toEqual([y.id]);
    expect(s.messages.map((m) => m.senderId)).toEqual([y.id]);
    expect(s.comments[refKey(x.ref)]).toBeUndefined();
    expect(s.comments[refKey(y.ref)]?.items.map((c) => c.body)).toEqual(['y on y']); // x's comment under y's note is gone
    expect(s.engagement[refKey(x.ref)]).toBeUndefined();
    expect(s.viewing).toBeNull();
    expect(sink.dismiss).toHaveBeenCalledWith(`activity:${x.id}:`);
  });

  it('their people are not followed for "listening now" either', async () => {
    const x = person();
    const y = person();
    peers = [x.id, y.id];
    await store.getState().refreshFeed();
    expect(store.getState().peers).toEqual([x.id, y.id]);
    await blocksStore.getState().set(x.id, 'block', 'X');
    expect(store.getState().peers).toEqual([y.id]);
    await blocksStore.getState().clear(x.id);
    expect(store.getState().peers).toEqual([x.id, y.id]); // without asking the communities again
  });

  it('does nothing visible for someone the state never held, and does not announce twice', async () => {
    await store.getState().start();
    const before = store.getState().feed;
    await blocksStore.getState().set(uid(), 'mute', 'Nobody');
    expect(store.getState().feed).toEqual(before);
    expect(sink.dismiss).toHaveBeenCalledTimes(1);
    blocksStore.getState().reset();
    store.getState().hiddenChanged();
  });
});

describe('what a hidden person sends or is still in', () => {
  it('a note in a feed page is dropped even when the server sent it — and a full page still counts as full', async () => {
    const hiddenOne = person('hidden');
    for (let i = 0; i < FEED_PAGE; i++) person(`n${i}`);
    await blocksStore.getState().set(hiddenOne.id, 'mute', 'H');
    await store.getState().refreshFeed();
    const s = store.getState();
    expect(s.feed.some((i) => i.ref.ownerId === hiddenOne.id)).toBe(false);
    expect(s.feed).toHaveLength(FEED_PAGE - 1); // (the server's page of 40 held the hidden one)
    expect(s.hasMore).toBe(true); // …but that page WAS full, whatever was left after hiding
    expect(s.notes[hiddenOne.id]).toBeUndefined();
  });

  it('a live message from them is neither kept nor announced; one from anybody else is', async () => {
    const x = person();
    const y = person();
    await store.getState().start();
    await blocksStore.getState().set(x.id, 'mute', 'X');
    const message = (from: string, id: string): ActivityMessage => ({
      id,
      senderId: from,
      recipientId: me,
      kind: 'reply',
      body: 'psst',
      context: null,
      createdAt: new Date().toISOString(),
      readAt: null,
    });
    events?.({ type: 'message', message: message(x.id, 'm-x') });
    events?.({ type: 'message', message: message(y.id, 'm-y') });
    await settle();
    expect(store.getState().messages.map((m) => m.id)).toEqual(['m-y']);
    expect(sink.notice).toHaveBeenCalledTimes(1);
    expect(sink.notice.mock.calls[0]?.[0].key).toBe(`activity:${y.id}:m-y`);
  });

  it('a message list read later (a resync, a thread) never brings them back', async () => {
    const x = person();
    await server.api(x.id).sendReply(me, 'hello', null);
    await blocksStore.getState().set(x.id, 'mute', 'X');
    await store.getState().loadMessages();
    expect(store.getState().messages).toEqual([]);
    expect(await store.getState().loadThread(x.id)).toBe(0);
    expect(store.getState().messages).toEqual([]);
  });

  it('comments by them are dropped from a thread read, and a hidden owner’s note has no thread asked for at all', async () => {
    const x = person();
    const y = person();
    server.seedComment(y.ref, x.id, 'by x');
    server.seedComment(y.ref, y.id, 'by y');
    await blocksStore.getState().set(x.id, 'mute', 'X');
    await store.getState().loadComments(y.ref);
    expect(store.getState().comments[refKey(y.ref)]?.items.map((c) => c.body)).toEqual(['by y']);
    const spy = vi.spyOn(api, 'comments');
    await store.getState().loadComments(x.ref);
    expect(spy).not.toHaveBeenCalled();
    expect(store.getState().comments[refKey(x.ref)]).toBeUndefined();
  });

  it('counts are not asked for about them', async () => {
    const x = person();
    await blocksStore.getState().set(x.id, 'block', 'X');
    const spy = vi.spyOn(api, 'engagement');
    store.getState().watchEngagement(x.ref);
    await settle(200);
    expect(spy).not.toHaveBeenCalled();
  });

  it('a heart, a comment or a reply toward them is refused without asking the server — with the same plain "not allowed"', async () => {
    const x = person();
    await blocksStore.getState().set(x.id, 'mute', 'X');
    const like = vi.spyOn(api, 'like');
    const comment = vi.spyOn(api, 'addComment');
    const reply = vi.spyOn(api, 'sendReply');
    expect(await code(store.getState().toggleLike(x.ref, { kind: 'note' }))).toBe('not_allowed');
    expect(await code(store.getState().addComment(x.ref, 'hi', { kind: 'note' }))).toBe('not_allowed');
    expect(await code(store.getState().sendReply(x.id, 'hi', null))).toBe('not_allowed');
    expect(like).not.toHaveBeenCalled();
    expect(comment).not.toHaveBeenCalled();
    expect(reply).not.toHaveBeenCalled();
    expect(store.getState().engagement[refKey(x.ref)]).toBeUndefined();
  });
});

describe('someone is taken off the list', () => {
  it('their notes and messages come back, read afresh, and their comments can be read again — only what had been read before', async () => {
    const x = person('x note');
    const y = person('y note');
    server.seedComment(x.ref, y.id, 'y on x');
    await server.api(x.id).sendReply(me, 'hi from x', null);
    await store.getState().start();
    await store.getState().refreshFeed();
    await store.getState().loadComments(x.ref);
    await settle();
    await blocksStore.getState().set(x.id, 'mute', 'X');
    expect(store.getState().feed.map((i) => i.ref.ownerId)).toEqual([y.id]);
    expect(store.getState().messages).toEqual([]);

    await blocksStore.getState().clear(x.id);
    await settle(500);
    const s = store.getState();
    expect(s.feed.map((i) => i.ref.ownerId).sort()).toEqual([x.id, y.id].sort());
    expect(s.notes[x.id]?.text).toBe('x note');
    expect(s.messages.map((m) => m.body)).toEqual(['hi from x']);
    expect(s.comments[refKey(x.ref)]).toBeUndefined(); // (a thread is read when its card is opened: nothing was open while they were hidden)
    await store.getState().loadComments(x.ref);
    expect(store.getState().comments[refKey(x.ref)]?.items.map((c) => c.body)).toEqual(['y on x']);
  });

  it('nothing is started that wasn’t running: an unread feed stays unread', async () => {
    const x = person();
    const spy = vi.spyOn(api, 'feed');
    await blocksStore.getState().set(x.id, 'mute', 'X');
    await blocksStore.getState().clear(x.id);
    await settle(500);
    expect(spy).not.toHaveBeenCalled();
  });
});

describe('with a server that does its part (the real thing)', () => {
  beforeEach(() => {
    stopWatching();
    store.getState().reset();
    build(false);
  });

  it('a block cuts what the two left on each other’s notes, and nothing about them reaches the state either way', async () => {
    const x = person('x note');
    const mine = await api.postNote({ text: 'mine', track: null });
    await server.api(x.id).like(noteRef(me, mine.id), { kind: 'note' });
    await server.api(x.id).addComment(noteRef(me, mine.id), 'from x', { kind: 'note' });
    await store.getState().start();
    await store.getState().refreshFeed();
    expect(
      store
        .getState()
        .feed.map((i) => i.ref.ownerId)
        .sort(),
    ).toEqual([x.id, me].sort());
    await blocksStore.getState().set(x.id, 'block', 'X');
    await store.getState().refreshFeed();
    await settle();
    expect(store.getState().feed.map((i) => i.ref.ownerId)).toEqual([me]);
    expect(server.comments).toEqual([]);
    expect(await code(server.api(x.id).like(noteRef(me, mine.id), { kind: 'note' }))).toBe('not_allowed');
    // a heart someone else sends still shows
    const z = person();
    await server.api(z.id).like(noteRef(me, mine.id), { kind: 'note' });
    await store.getState().refreshFeed();
    expect(store.getState().feed.find((i) => i.ref.ownerId === me)?.engagement.likes).toBe(1);
    // and the bell hears of the heart, not of the blocked person
    expect(sink.notice.mock.calls.map((c) => c[0].key).some((k: string) => k.startsWith(`activity:${x.id}:`))).toBe(false);
  });

  it('what a person brings back is read only after the server has really let go of them — not at the moment Unmute is tapped', async () => {
    const x = person('x note');
    await store.getState().start();
    await store.getState().refreshFeed();
    await blocksStore.getState().set(x.id, 'mute', 'X');
    expect(store.getState().feed.map((i) => i.ref.ownerId)).not.toContain(x.id);
    const feed = vi.spyOn(api, 'feed');
    let release = () => {};
    holdClear = (id) =>
      new Promise((resolve) => {
        release = () => resolve(blocks.api(me).clear(id));
      });
    const unmuting = blocksStore.getState().clear(x.id);
    await settle();
    expect(blocksStore.getState().hidden.has(x.id)).toBe(false); // the list shows it at once…
    expect(feed).not.toHaveBeenCalled(); // …but nothing is re-read while the server still hides them
    release();
    await unmuting;
    await settle(500);
    expect(feed).toHaveBeenCalled();
    expect(store.getState().feed.map((i) => i.ref.ownerId)).toContain(x.id);
  });

  it('the hearts and comments counted under a note that stays are read again once the server has let go of the person — not a minute later', async () => {
    const x = person('x note');
    const mine = await api.postNote({ text: 'mine', track: null });
    const ref = noteRef(me, mine.id);
    await server.api(x.id).like(ref, { kind: 'note' });
    await server.api(x.id).addComment(ref, 'from x', { kind: 'note' });
    await store.getState().start();
    await store.getState().refreshFeed();
    store.getState().watchEngagement(ref);
    await settle(200);
    expect(store.getState().engagement[refKey(ref)]).toMatchObject({ likes: 1, comments: 1 });
    await blocksStore.getState().set(x.id, 'mute', 'X');
    await settle(200);
    // (the count the server gives now leaves them out; a count held from before would have kept showing their heart and their comment)
    expect(store.getState().engagement[refKey(ref)]).toMatchObject({ likes: 0, comments: 0 });
  });

  it('a mute the server refused puts the person back, and their activity with them', async () => {
    const x = person('x note');
    await store.getState().start();
    await store.getState().refreshFeed();
    blocks.failNext = new BlocksError('rate_limited');
    expect(await code(blocksStore.getState().set(x.id, 'mute', 'X'))).toBe('rate_limited');
    await settle(500);
    expect(store.getState().feed.map((i) => i.ref.ownerId)).toContain(x.id);
    expect(store.getState().notes[x.id]?.text).toBe('x note');
  });
});
