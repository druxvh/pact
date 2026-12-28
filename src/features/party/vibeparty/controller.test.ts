import { describe, expect, it } from 'vitest';
import { PartyController, PENDING_TTL_MS, STALE_MEMBER_MS, UNSENT_CHAT_MAX, UNSENT_CHAT_TTL_MS } from './controller';
import {
  type BackgroundToContent,
  type ClientMessage,
  type ConnectionMode,
  type Identity,
  type LinkReason,
  type LinkStatus,
  type ServerMessage,
  watchUrlFor,
} from './protocol';
import type { Transport } from './realtime-client';

const ROOM = 'friday-vibes';
const VID = 'dQw4w9WgXcQ';
const VID2 = 'jNQXAC9IVRw';
const AVATAR = '8c2f7b8e-1d2a-4c3b-9a41-5d6e7f8091a2/ab12cd34ef56ab12.webp';

/**
 * Who the signed-in account is right now. Every tab of one browser joins as the SAME account, so a test that wants several people
 * changes this between joins (`join(c, tab, 'Sam')` does) — what a member recorded at join time is what the room keeps.
 */
let who: Identity | null;

type Msg<T extends BackgroundToContent['type']> = Extract<BackgroundToContent, { type: T }>;

/** A transport whose connection state the test controls. Joins and leaves are always accepted, like the real one. */
class FakeTransport implements Transport {
  mode: ConnectionMode = 'live';
  reason: LinkReason | undefined;
  sent: ClientMessage[] = [];
  retries = 0;
  status(): LinkStatus {
    return this.reason ? { mode: this.mode, reason: this.reason } : { mode: this.mode };
  }
  availability() {
    return this.mode === 'local' ? { online: false, reason: this.reason } : { online: true };
  }
  send(m: ClientMessage): boolean {
    if (m.t !== 'join' && m.t !== 'leave' && this.mode !== 'live') return false;
    this.sent.push(m);
    return true;
  }
  retry() {
    this.retries++;
  }
}

function setup(opts: { relay?: boolean } = {}) {
  who = { name: 'Alex' };
  let now = 1_000_000;
  let n = 0;
  const sent: Array<{ tabId: number; msg: BackgroundToContent }> = [];
  const relay = opts.relay ? new FakeTransport() : null;
  let changes = 0;
  const c = new PartyController({
    now: () => now,
    uuid: () => `id-${++n}`,
    send: (tabId, msg) => sent.push({ tabId, msg }),
    transport: relay,
    identity: () => who,
    onChange: () => {
      changes++;
    },
  });
  /** Messages delivered to a tab, optionally filtered by type. */
  const to = <T extends BackgroundToContent['type']>(tabId: number, type: T): Array<Msg<T>> =>
    sent.filter((s) => s.tabId === tabId && s.msg.type === type).map((s) => s.msg as Msg<T>);
  return {
    c,
    relay,
    sent,
    to,
    advance: (ms: number) => {
      now += ms;
    },
    clear: () => {
      sent.length = 0;
      if (relay) relay.sent.length = 0;
    },
    changes: () => changes,
  };
}

const join = (c: PartyController, tab: number, name: string, room = ROOM) => {
  who = { name };
  c.handleContent(tab, { type: 'vibeparty:join', room });
};

describe('joining & presence', () => {
  it('puts a tab in the room and tells everyone who is there', () => {
    const { c, to } = setup();
    join(c, 1, 'Alex');
    const joined = to(1, 'vibeparty:joined')[0];
    expect(joined).toMatchObject({ selfId: 'id-1', mode: 'local', state: { room: ROOM, peers: [{ id: 'id-1', name: 'Alex' }] } });

    join(c, 2, 'Sam');
    expect(
      to(1, 'vibeparty:presence')
        .at(-1)
        ?.peers.map((p) => p.name),
    ).toEqual(['Alex', 'Sam']);
    expect(to(2, 'vibeparty:joined')[0]?.state.peers).toHaveLength(2);
    expect(to(2, 'vibeparty:presence')).toHaveLength(0); // the joiner gets `joined`, not a redundant presence
  });

  it('is idempotent: joining the same room again keeps the peer id and takes the account’s current name', () => {
    const { c, to } = setup();
    join(c, 1, 'Alex');
    join(c, 1, 'Alexandra');
    const joined = to(1, 'vibeparty:joined');
    expect(joined).toHaveLength(2);
    expect(joined[1]).toMatchObject({ selfId: 'id-1', state: { peers: [{ id: 'id-1', name: 'Alexandra' }] } });
  });

  it('moving to another room leaves the old one', () => {
    const { c, to } = setup();
    join(c, 1, 'Alex');
    join(c, 2, 'Sam');
    join(c, 1, 'Alex', 'other-room');
    expect(
      to(2, 'vibeparty:presence')
        .at(-1)
        ?.peers.map((p) => p.name),
    ).toEqual(['Sam']);
    expect(
      c
        .appStatus()
        .rooms.map((r) => r.room)
        .sort(),
    ).toEqual(['friday-vibes', 'other-room']);
  });

  it('reports an invalid code and ignores hostile input without throwing', () => {
    const { c, sent, to } = setup();
    expect(c.joinTab(1, '!!')).toEqual({ ok: false, reason: 'invalid-room' });
    expect(to(1, 'vibeparty:error')[0]).toMatchObject({ code: 'invalid-room', message: expect.stringMatching(/isn’t valid/) });
    sent.length = 0;
    for (const junk of [null, 'x', 5, [], {}, { type: 'vibeparty:media' }, { type: 'vibeparty:chat', text: 5 }])
      expect(() => c.handleContent(1, junk)).not.toThrow();
    expect(sent).toHaveLength(0);
  });

  it('leaving tells the others, and the last one out removes the room', () => {
    const { c, to } = setup();
    join(c, 1, 'Alex');
    join(c, 2, 'Sam');
    c.handleContent(2, { type: 'vibeparty:leave' });
    expect(to(2, 'vibeparty:left')).toHaveLength(1);
    expect(
      to(1, 'vibeparty:presence')
        .at(-1)
        ?.peers.map((p) => p.name),
    ).toEqual(['Alex']);
    c.tabClosed(1);
    expect(c.appStatus().rooms).toEqual([]);
  });

  it('heals after the host lost its state (ping re-joins) and re-syncs after a page navigation (hello)', () => {
    const { c, to } = setup();
    who = { name: 'Zed' };
    c.handleContent(7, { type: 'vibeparty:ping', room: ROOM });
    expect(to(7, 'vibeparty:joined')).toHaveLength(1);
    c.handleContent(7, { type: 'vibeparty:ping', room: ROOM }); // already a member → no-op
    expect(to(7, 'vibeparty:joined')).toHaveLength(1);

    c.handleContent(7, { type: 'vibeparty:hello' }); // the page reloaded; fresh content script
    expect(to(7, 'vibeparty:joined')).toHaveLength(2);
    c.handleContent(99, { type: 'vibeparty:hello' }); // tab that was never in a party
    expect(to(99, 'vibeparty:joined')).toHaveLength(0);
  });

  it('joins a tab we opened for the party as soon as it says hello — but not if it took too long', () => {
    const { c, to, advance } = setup();
    who = { name: 'Zed' };
    expect(c.expectTab(5, 'Friday Vibes')).toEqual({ ok: true });
    c.handleContent(5, { type: 'vibeparty:hello' });
    expect(to(5, 'vibeparty:joined')[0]).toMatchObject({ state: { room: ROOM, peers: [{ name: 'Zed' }] } });

    c.expectTab(6, ROOM);
    advance(PENDING_TTL_MS + 1);
    c.handleContent(6, { type: 'vibeparty:hello' });
    expect(to(6, 'vibeparty:joined')).toHaveLength(0);
    expect(c.expectTab(8, '!')).toEqual({ ok: false, reason: 'invalid-room' });
  });

  it('drops tabs that stopped pinging (navigated away, crashed) so they cannot haunt the room', () => {
    const { c, to, advance } = setup();
    join(c, 1, 'Alex');
    join(c, 2, 'Ghost');
    advance(STALE_MEMBER_MS - 1000);
    c.handleContent(1, { type: 'vibeparty:ping', room: ROOM }); // Alex is alive, Ghost isn't
    advance(2000);
    c.prune();
    expect(
      to(1, 'vibeparty:presence')
        .at(-1)
        ?.peers.map((p) => p.name),
    ).toEqual(['Alex']);
  });
});

describe('playback sync', () => {
  it('fans a player event out to the other tabs only, and late joiners get the extrapolated position', () => {
    const { c, to, advance } = setup();
    join(c, 1, 'Alex');
    join(c, 2, 'Sam');
    c.handleContent(1, { type: 'vibeparty:media', ev: 'play', mediaTime: 10, playing: true, videoId: VID });
    expect(to(1, 'vibeparty:media')).toHaveLength(0);
    expect(to(2, 'vibeparty:media')[0]).toMatchObject({ from: 'id-1', media: { playing: true, mediaTime: 10, videoId: VID } });

    advance(4000);
    join(c, 3, 'Riley');
    const media = to(3, 'vibeparty:joined')[0]?.state.media;
    expect(media?.mediaTime).toBeCloseTo(14, 5);
    expect(media?.playing).toBe(true);
  });

  it('resync returns the current position on demand', () => {
    const { c, to, advance } = setup();
    join(c, 1, 'Alex');
    join(c, 2, 'Sam');
    c.handleContent(1, { type: 'vibeparty:media', ev: 'play', mediaTime: 0, playing: true, videoId: VID });
    advance(3000);
    c.handleContent(2, { type: 'vibeparty:resync' });
    expect(to(2, 'vibeparty:media').at(-1)?.media.mediaTime).toBeCloseTo(3, 5);
  });

  it('keeps tabs in other rooms out of it', () => {
    const { c, to } = setup();
    join(c, 1, 'Alex');
    join(c, 2, 'Sam', 'other-room');
    c.handleContent(1, { type: 'vibeparty:media', ev: 'play', mediaTime: 1, playing: true, videoId: VID });
    expect(to(2, 'vibeparty:media')).toHaveLength(0);
  });
});

describe('chat, reactions & queue', () => {
  it('chat reaches everyone including the sender; reactions skip the sender', () => {
    const { c, to } = setup();
    join(c, 1, 'Alex');
    join(c, 2, 'Sam');
    c.handleContent(1, { type: 'vibeparty:chat', text: 'hello  there' });
    expect(to(1, 'vibeparty:chat')[0]?.message).toMatchObject({ text: 'hello there', name: 'Alex', peerId: 'id-1' });
    expect(to(2, 'vibeparty:chat')).toHaveLength(1);

    c.handleContent(2, { type: 'vibeparty:reaction', emoji: '🔥', messageId: null });
    expect(to(2, 'vibeparty:reaction')).toHaveLength(0);
    expect(to(1, 'vibeparty:reaction')[0]?.reaction).toMatchObject({ emoji: '🔥', name: 'Sam' });
  });

  it('new joiners see the chat history', () => {
    const { c, to } = setup();
    join(c, 1, 'Alex');
    c.handleContent(1, { type: 'vibeparty:chat', text: 'first' });
    join(c, 2, 'Sam');
    expect(to(2, 'vibeparty:joined')[0]?.state.chat.map((m) => m.text)).toEqual(['first']);
  });

  it('queue: add, vote re-sorts for everyone, duplicates are refused, only owners remove', () => {
    const { c, to } = setup();
    join(c, 1, 'Alex');
    join(c, 2, 'Sam');
    c.handleContent(1, { type: 'vibeparty:queue:add', url: `https://youtu.be/${VID}`, title: 'One' });
    c.handleContent(2, { type: 'vibeparty:queue:add', url: watchUrlFor(VID2), title: 'Two' });
    const q = to(1, 'vibeparty:queue').at(-1)?.items ?? [];
    expect(q.map((i) => i.title)).toEqual(['One', 'Two']);
    expect(q[0]?.url).toBe(watchUrlFor(VID));

    const twoId = q[1]?.id ?? '';
    c.handleContent(1, { type: 'vibeparty:queue:vote', id: twoId });
    expect(
      to(2, 'vibeparty:queue')
        .at(-1)
        ?.items.map((i) => i.title),
    ).toEqual(['Two', 'One']); // 2 votes now leads
    expect(to(2, 'vibeparty:queue').at(-1)?.items[0]?.voters).toEqual(['id-2', 'id-1']);

    c.handleContent(1, { type: 'vibeparty:queue:add', url: watchUrlFor(VID), title: 'Again' });
    expect(to(1, 'vibeparty:error').at(-1)?.message).toMatch(/already in the queue/);

    c.handleContent(1, { type: 'vibeparty:queue:remove', id: twoId }); // Sam's item
    expect(to(1, 'vibeparty:queue').at(-1)?.items).toHaveLength(2);
    c.handleContent(2, { type: 'vibeparty:queue:remove', id: twoId });
    expect(
      to(1, 'vibeparty:queue')
        .at(-1)
        ?.items.map((i) => i.title),
    ).toEqual(['One']);
  });
});

describe('local mode: the queue advances when a video ends', () => {
  it('moves every tab (including the one that finished) to the next video, once', () => {
    const { c, to, clear } = setup();
    join(c, 1, 'Alex');
    join(c, 2, 'Sam');
    c.handleContent(1, { type: 'vibeparty:queue:add', url: watchUrlFor(VID), title: 'One' });
    c.handleContent(1, { type: 'vibeparty:queue:add', url: watchUrlFor(VID2), title: 'Two' });
    c.handleContent(1, { type: 'vibeparty:media', ev: 'play', mediaTime: 0, playing: true, videoId: VID });
    clear();

    c.handleContent(1, { type: 'vibeparty:media', ev: 'ended', mediaTime: 212, playing: false, videoId: VID });
    for (const tab of [1, 2]) {
      expect(to(tab, 'vibeparty:media')[0]?.media).toMatchObject({ videoId: VID2, playing: true, reason: 'advance' });
      expect(
        to(tab, 'vibeparty:queue')
          .at(-1)
          ?.items.map((i) => i.title),
      ).toEqual(['Two']);
    }

    clear();
    c.handleContent(2, { type: 'vibeparty:media', ev: 'ended', mediaTime: 212, playing: false, videoId: VID }); // Sam's player ends a moment later
    expect(to(1, 'vibeparty:media')).toHaveLength(0);
    expect(to(2, 'vibeparty:media')).toHaveLength(0);
    expect(to(1, 'vibeparty:queue')).toHaveLength(0);
  });
});

describe('live mode (the room link is up)', () => {
  it('forwards your actions to the hub and applies them locally straight away', () => {
    const { c, relay, to } = setup({ relay: true });
    join(c, 1, 'Alex');
    expect(relay?.sent[0]).toEqual({ t: 'join', room: ROOM, peerId: 'id-1', name: 'Alex' });
    expect(to(1, 'vibeparty:joined')[0]?.mode).toBe('live');

    c.handleContent(1, { type: 'vibeparty:chat', text: 'hi' });
    expect(to(1, 'vibeparty:chat')).toHaveLength(1); // optimistic
    expect(relay?.sent.at(-1)).toMatchObject({ t: 'chat', room: ROOM, peerId: 'id-1', text: 'hi' });

    c.handleContent(1, { type: 'vibeparty:media', ev: 'play', mediaTime: 5, playing: true, videoId: VID });
    expect(relay?.sent.at(-1)).toEqual({ t: 'media', room: ROOM, peerId: 'id-1', ev: 'play', mediaTime: 5, playing: true, videoId: VID });

    c.handleContent(1, { type: 'vibeparty:queue:add', url: watchUrlFor(VID), title: 'One' });
    expect(relay?.sent.at(-1)).toMatchObject({ t: 'queue:add', url: watchUrlFor(VID), title: 'One' });
  });

  it('lets the hub — not this browser — decide whether the queue advances', () => {
    const { c, relay, to, clear } = setup({ relay: true });
    join(c, 1, 'Alex');
    c.handleContent(1, { type: 'vibeparty:queue:add', url: watchUrlFor(VID2), title: 'Two' });
    c.handleContent(1, { type: 'vibeparty:media', ev: 'play', mediaTime: 0, playing: true, videoId: VID });
    clear();

    c.handleContent(1, { type: 'vibeparty:media', ev: 'ended', mediaTime: 90, playing: false, videoId: VID });
    expect(relay?.sent).toEqual([{ t: 'media', room: ROOM, peerId: 'id-1', ev: 'ended', mediaTime: 90, playing: false, videoId: VID }]);
    expect(to(1, 'vibeparty:media')).toHaveLength(0); // no local advance
    expect(to(1, 'vibeparty:queue')).toHaveLength(0);

    // …the hub's verdict arrives and reaches every local tab, including the origin
    c.transportMessage({ t: 'queue', room: ROOM, items: [] });
    c.transportMessage({
      t: 'media',
      room: ROOM,
      from: null,
      media: { playing: true, mediaTime: 0, videoId: VID2, controllerPeerId: null, reason: 'advance' },
    });
    expect(to(1, 'vibeparty:media')[0]?.media).toMatchObject({ videoId: VID2, reason: 'advance' });
    expect(to(1, 'vibeparty:queue')[0]?.items).toEqual([]);
  });

  it('ignores a duplicate `ended` for a video the room has already moved on from', () => {
    const { c, relay, to, clear } = setup({ relay: true });
    join(c, 1, 'Alex');
    c.transportMessage({
      t: 'media',
      room: ROOM,
      from: null,
      media: { playing: true, mediaTime: 0, videoId: VID2, controllerPeerId: null, reason: 'advance' },
    });
    clear();
    c.handleContent(1, { type: 'vibeparty:media', ev: 'ended', mediaTime: 200, playing: false, videoId: VID }); // the old video's late echo
    expect(relay?.sent).toEqual([]);
    c.handleContent(1, { type: 'vibeparty:resync' });
    expect(to(1, 'vibeparty:media').at(-1)?.media).toMatchObject({ videoId: VID2, playing: true }); // our copy wasn't regressed
  });

  it('merges hub traffic without echoing your own actions back at you', () => {
    const { c, to } = setup({ relay: true });
    join(c, 1, 'Alex');
    join(c, 2, 'Sam');
    c.handleContent(1, { type: 'vibeparty:chat', text: 'mine' });
    const mine = to(1, 'vibeparty:chat')[0]?.message;
    expect(mine).toBeDefined();

    // the hub echoing our own message back is ignored (de-duplicated by id)…
    c.transportMessage({ t: 'chat', room: ROOM, message: mine as NonNullable<typeof mine> });
    expect(to(1, 'vibeparty:chat')).toHaveLength(1);
    // …a new message from someone else is delivered to both local tabs
    c.transportMessage({ t: 'chat', room: ROOM, message: { id: 'r1', peerId: 'remote-1', name: 'Remote', text: 'yo', at: 1 } });
    expect(to(1, 'vibeparty:chat')).toHaveLength(2);
    expect(to(2, 'vibeparty:chat')).toHaveLength(2);

    // a remote player event reaches both tabs; one that originated from a local peer skips that peer
    c.transportMessage({ t: 'media', room: ROOM, from: 'remote-1', media: { playing: true, mediaTime: 1, videoId: VID, controllerPeerId: 'remote-1' } });
    expect(to(1, 'vibeparty:media')).toHaveLength(1);
    expect(to(2, 'vibeparty:media')).toHaveLength(1);
    c.transportMessage({ t: 'media', room: ROOM, from: 'id-1', media: { playing: false, mediaTime: 2, videoId: VID, controllerPeerId: 'id-1' } });
    expect(to(1, 'vibeparty:media')).toHaveLength(1);
    expect(to(2, 'vibeparty:media')).toHaveLength(2);

    c.transportMessage({ t: 'reaction', room: ROOM, reaction: { id: 'x', peerId: 'id-2', name: 'Sam', emoji: '🎉', messageId: null, at: 1 } });
    expect(to(2, 'vibeparty:reaction')).toHaveLength(0);
    expect(to(1, 'vibeparty:reaction')).toHaveLength(1);

    c.transportMessage({
      t: 'presence',
      room: ROOM,
      peers: [
        { id: 'id-1', name: 'Alex' },
        { id: 'remote-1', name: 'Remote' },
      ],
    });
    expect(
      to(2, 'vibeparty:presence')
        .at(-1)
        ?.peers.map((p) => p.name),
    ).toEqual(['Alex', 'Remote']);
  });

  it('a hub `state` replaces the room and re-sends `joined` to every local tab', () => {
    const { c, to } = setup({ relay: true });
    join(c, 1, 'Alex');
    const state: Extract<ServerMessage, { t: 'state' }> = {
      t: 'state',
      room: ROOM,
      peers: [
        { id: 'id-1', name: 'Alex' },
        { id: 'r', name: 'Remote' },
      ],
      queue: [],
      chat: [{ id: 'old', peerId: 'r', name: 'Remote', text: 'earlier', at: 1 }],
      media: { playing: false, mediaTime: 33, videoId: VID, controllerPeerId: 'r' },
    };
    c.transportMessage(state);
    const joined = to(1, 'vibeparty:joined').at(-1);
    expect(joined?.state.chat.map((m) => m.text)).toEqual(['earlier']);
    expect(joined?.state.media).toMatchObject({ mediaTime: 33, playing: false });
    expect(joined?.state.peers).toHaveLength(2);
  });

  it('back-dates hub snapshots by the measured latency (clock-skew proof)', () => {
    const { c, to } = setup({ relay: true });
    join(c, 1, 'Alex');
    c.setLatency(300);
    c.transportMessage({ t: 'media', room: ROOM, from: 'remote', media: { playing: true, mediaTime: 50, videoId: VID, controllerPeerId: 'remote' } });
    expect(to(1, 'vibeparty:media')[0]?.media.mediaTime).toBeCloseTo(50.3, 5);
  });

  it('tells the overlay about every change of the connection, and keeps offline changes local', () => {
    const { c, relay, to, clear } = setup({ relay: true });
    join(c, 1, 'Alex');
    join(c, 2, 'Sam');
    clear();

    const t = relay as FakeTransport;
    t.mode = 'reconnecting';
    c.transportStatus(ROOM, t.status());
    expect(to(1, 'vibeparty:status')[0]).toMatchObject({ mode: 'reconnecting', room: ROOM });
    expect(to(2, 'vibeparty:status')[0]).toMatchObject({ mode: 'reconnecting', room: ROOM });
    expect(c.appStatus().rooms[0]).toMatchObject({ room: ROOM, mode: 'reconnecting' });

    // changes made while offline stay local…
    c.handleContent(1, { type: 'vibeparty:chat', text: 'offline' });
    expect(to(2, 'vibeparty:chat')).toHaveLength(1);
    expect(t.sent.filter((m) => m.t === 'chat')).toHaveLength(0);
    // …and a video that ends while offline advances the local room, since nobody else is deciding
    c.handleContent(1, { type: 'vibeparty:queue:add', url: watchUrlFor(VID2), title: 'Two' });
    c.handleContent(1, { type: 'vibeparty:media', ev: 'play', mediaTime: 0, playing: true, videoId: VID });
    c.handleContent(1, { type: 'vibeparty:media', ev: 'ended', mediaTime: 9, playing: false, videoId: VID });
    expect(to(2, 'vibeparty:media').at(-1)?.media).toMatchObject({ videoId: VID2, reason: 'advance' });

    t.mode = 'error';
    t.reason = 'denied';
    c.transportStatus(ROOM, { mode: 'error', reason: 'denied', message: 'nope' });
    expect(to(1, 'vibeparty:status').at(-1)).toMatchObject({ mode: 'error', reason: 'denied', message: 'nope' });

    t.mode = 'live';
    t.reason = undefined;
    c.transportStatus(ROOM, t.status());
    expect(to(2, 'vibeparty:status').at(-1)).toMatchObject({ mode: 'live' });
  });

  it('puts the link state in `joined`, and reports the sign-in requirement when there is no account', () => {
    const { c, relay, to } = setup({ relay: true });
    const t = relay as FakeTransport;
    t.mode = 'local';
    t.reason = 'signed-out';
    join(c, 1, 'Alex');
    expect(to(1, 'vibeparty:joined')[0]).toMatchObject({ mode: 'local', reason: 'signed-out' });
    expect(c.appStatus()).toMatchObject({ online: false, reason: 'signed-out' });
    c.handleContent(1, { type: 'vibeparty:retry' });
    expect(t.retries).toBe(1);
  });

  it('is a plain local room when there is no transport at all', () => {
    const { c, to } = setup();
    join(c, 1, 'Alex');
    expect(to(1, 'vibeparty:joined')[0]).toMatchObject({ mode: 'local', reason: 'unconfigured' });
    expect(c.appStatus()).toMatchObject({ online: false, reason: 'unconfigured' });
  });

  it('re-announces its tabs after a restart (stable peer ids) and exposes its copy of the room for a new hub', () => {
    const a = setup({ relay: true });
    join(a.c, 1, 'Alex');
    join(a.c, 2, 'Sam');
    a.c.handleContent(1, { type: 'vibeparty:chat', text: 'kept' });
    const snapshot = JSON.parse(JSON.stringify(a.c.serialize()));

    const b = setup({ relay: true });
    b.c.restore(snapshot);
    b.c.announceMembers();
    expect(b.relay?.sent).toEqual([
      { t: 'join', room: ROOM, peerId: 'id-1', name: 'Alex' },
      { t: 'join', room: ROOM, peerId: 'id-2', name: 'Sam' },
    ]);
    expect(b.c.stateOf(ROOM)?.chat.map((m) => m.text)).toEqual(['kept']);
    expect(b.c.stateOf('nowhere')).toBeNull();
  });

  it('forwards error messages to the overlay', () => {
    const { c, to } = setup({ relay: true });
    join(c, 1, 'Alex');
    c.transportMessage({ t: 'error', code: 'room_full', message: 'This room is full.' });
    expect(to(1, 'vibeparty:error')[0]?.message).toBe('This room is full.');
  });
});

describe('surviving a restart of the party host', () => {
  it('restores tabs, peer ids and room state from storage', () => {
    const a = setup();
    join(a.c, 1, 'Alex');
    join(a.c, 2, 'Sam');
    a.c.handleContent(1, { type: 'vibeparty:chat', text: 'before the restart' });
    a.c.handleContent(1, { type: 'vibeparty:queue:add', url: watchUrlFor(VID), title: 'One' });
    a.c.handleContent(1, { type: 'vibeparty:media', ev: 'play', mediaTime: 20, playing: true, videoId: VID });
    const snapshot = JSON.parse(JSON.stringify(a.c.serialize()));

    const b = setup();
    b.advance(0);
    b.c.restore(snapshot);
    b.c.handleContent(2, { type: 'vibeparty:hello' });
    const joined = b.to(2, 'vibeparty:joined')[0];
    expect(joined?.selfId).toBe('id-2');
    expect(joined?.state.peers.map((p) => p.name)).toEqual(['Alex', 'Sam']);
    expect(joined?.state.chat.map((m) => m.text)).toEqual(['before the restart']);
    expect(joined?.state.queue.map((q) => q.title)).toEqual(['One']);
    expect(joined?.state.media).toMatchObject({ playing: true, videoId: VID });
  });

  it('drops members that went stale while the host was down, and never throws on garbage', () => {
    const a = setup();
    join(a.c, 1, 'Alex');
    const snapshot = JSON.parse(JSON.stringify(a.c.serialize()));

    const b = setup();
    snapshot.members[0][1].lastSeen = 1_000_000 - STALE_MEMBER_MS * 3; // last heard from long before "now" (1_000_000)
    b.c.restore(snapshot);
    expect(b.c.appStatus().rooms).toEqual([]);

    for (const junk of [null, 'x', 5, [], { v: 2 }, { v: 1, rooms: 'x', members: 7 }, { v: 1, rooms: [null], members: [[1, null]], pending: [[2, 5]] }]) {
      expect(() => b.c.restore(junk)).not.toThrow();
    }
  });
});

describe('persistence hook', () => {
  it('flags state changes so the adapter can persist them', () => {
    const { c, changes } = setup();
    const before = changes();
    join(c, 1, 'Alex');
    c.handleContent(1, { type: 'vibeparty:chat', text: 'x' });
    expect(changes()).toBeGreaterThan(before);
  });
});

describe('who is in the party: the signed-in account', () => {
  const alex: Identity = { name: 'Alex Rivera', username: 'alex', avatar: AVATAR };

  it('refuses to join — and to wait for a tab — when nobody is signed in, with a reason the tab can act on', () => {
    const { c, to, sent, relay } = setup({ relay: true });
    who = null;
    expect(c.joinTab(1, ROOM)).toEqual({ ok: false, reason: 'signed-out' });
    expect(to(1, 'vibeparty:error')[0]).toMatchObject({ code: 'signed-out', message: expect.stringMatching(/sign in/i) });
    expect(c.appStatus().rooms).toEqual([]);
    expect(c.idle).toBe(true);
    expect(relay?.sent).toEqual([]); // nothing was announced

    expect(c.expectTab(2, ROOM)).toEqual({ ok: false, reason: 'signed-out' });
    expect(c.idle).toBe(true); // no tab is being waited for

    // a tab that was expected while signed in, but the account is gone by the time it says hello
    who = alex;
    expect(c.expectTab(3, ROOM, { intent: 'start' })).toEqual({ ok: true });
    who = null;
    sent.length = 0;
    c.handleContent(3, { type: 'vibeparty:hello' });
    expect(to(3, 'vibeparty:joined')).toHaveLength(0);
    expect(to(3, 'vibeparty:error')[0]).toMatchObject({ code: 'signed-out' });
    expect(c.appStatus().rooms).toEqual([]);
  });

  it('a full room is refused with its own reason', () => {
    const { c, to } = setup();
    for (let i = 0; i < 50; i++) join(c, 100 + i, `P${i}`);
    expect(c.joinTab(1, ROOM)).toEqual({ ok: false, reason: 'full' });
    expect(to(1, 'vibeparty:error')[0]).toMatchObject({ code: 'full', message: 'This room is full.' });
  });

  it('puts the account’s name, @username and picture path in the roster, in chat and in what it tells the room', () => {
    const { c, to, relay } = setup({ relay: true });
    who = alex;
    c.handleContent(1, { type: 'vibeparty:join', room: ROOM });
    expect(to(1, 'vibeparty:joined')[0]?.state.peers).toEqual([{ id: 'id-1', ...alex }]);
    expect(relay?.sent[0]).toEqual({ t: 'join', room: ROOM, peerId: 'id-1', ...alex });

    c.handleContent(1, { type: 'vibeparty:chat', text: 'hi' });
    expect(to(1, 'vibeparty:chat')[0]?.message).toMatchObject({ name: 'Alex Rivera', username: 'alex', avatar: AVATAR, text: 'hi' });
    expect(c.appStatus().rooms[0]?.members).toEqual([{ id: 'id-1', ...alex }]);
  });

  it('a name with no @username or picture stays just a name — no empty fields', () => {
    const { c, to } = setup();
    join(c, 1, 'Sam');
    expect(to(1, 'vibeparty:joined')[0]?.state.peers[0]).toStrictEqual({ id: 'id-1', name: 'Sam' });
  });

  it('tells a tab why it joined (`intent`) once — later `joined` messages (a hub state, a page reload) don’t say it again', () => {
    const { c, to } = setup({ relay: true });
    expect(c.joinTab(1, ROOM, { intent: 'start' })).toEqual({ ok: true });
    expect(to(1, 'vibeparty:joined')[0]?.intent).toBe('start');
    c.transportMessage({ t: 'state', room: ROOM, peers: [{ id: 'id-1', name: 'Alex' }], queue: [], chat: [], media: null });
    c.handleContent(1, { type: 'vibeparty:hello' });
    expect(to(1, 'vibeparty:joined').map((m) => m.intent)).toEqual(['start', undefined, undefined]);

    // and a tab we waited for gets it with its first `joined`
    c.expectTab(2, ROOM, { intent: 'join' });
    c.handleContent(2, { type: 'vibeparty:hello' });
    expect(to(2, 'vibeparty:joined')[0]?.intent).toBe('join');
  });

  describe('when the account changes', () => {
    it('a new name or picture follows every tab: the room and the other tabs are told, once', () => {
      const { c, to, relay, clear } = setup({ relay: true });
      join(c, 1, 'Alex');
      join(c, 2, 'Alex');
      clear();

      who = { name: 'Alexandra', username: 'alexandra', avatar: AVATAR };
      c.refreshIdentity();
      expect(relay?.sent).toEqual([
        { t: 'join', room: ROOM, peerId: 'id-1', name: 'Alexandra', username: 'alexandra', avatar: AVATAR },
        { t: 'join', room: ROOM, peerId: 'id-2', name: 'Alexandra', username: 'alexandra', avatar: AVATAR },
      ]);
      expect(
        to(1, 'vibeparty:presence')
          .at(-1)
          ?.peers.map((p) => p.name),
      ).toEqual(['Alexandra', 'Alexandra']);
      c.handleContent(1, { type: 'vibeparty:chat', text: 'renamed' });
      expect(to(1, 'vibeparty:chat').at(-1)?.message).toMatchObject({ name: 'Alexandra', username: 'alexandra' });

      clear();
      c.refreshIdentity(); // nothing changed: nothing is sent
      expect(relay?.sent).toEqual([]);
      expect(to(1, 'vibeparty:presence')).toHaveLength(0);
    });

    it('removing the picture really removes it (no stale field survives)', () => {
      const { c, to } = setup();
      who = alex;
      c.handleContent(1, { type: 'vibeparty:join', room: ROOM });
      who = { name: 'Alex Rivera', username: 'alex' };
      c.refreshIdentity();
      expect(to(1, 'vibeparty:presence').at(-1)?.peers[0]).toStrictEqual({ id: 'id-1', name: 'Alex Rivera', username: 'alex' });
    });

    it('signing out ends every party: the tabs leave and are told why, and nothing is left running', () => {
      const { c, to, relay, clear } = setup({ relay: true });
      join(c, 1, 'Alex');
      join(c, 2, 'Sam');
      join(c, 3, 'Riley', 'other-room');
      c.expectTab(9, ROOM);
      clear();

      who = null;
      c.refreshIdentity();
      for (const tab of [1, 2, 3]) {
        expect(to(tab, 'vibeparty:left')).toHaveLength(1);
        expect(to(tab, 'vibeparty:error').at(-1)).toMatchObject({ code: 'signed-out' });
      }
      expect(relay?.sent.filter((m) => m.t === 'leave')).toHaveLength(3);
      expect(c.appStatus().rooms).toEqual([]);
      expect(c.idle).toBe(true); // the tab we were waiting for is no longer expected either
    });
  });

  it('knows which party a tab is in (the toolbar popup asks), and says nothing for a tab that is in none', () => {
    const { c } = setup({ relay: true });
    who = alex;
    c.handleContent(1, { type: 'vibeparty:join', room: ROOM });
    join(c, 2, 'Sam');
    expect(c.tabParty(1)).toEqual({
      room: ROOM,
      mode: 'live',
      peers: [
        { id: 'id-1', ...alex },
        { id: 'id-2', name: 'Sam' },
      ],
    });
    expect(c.tabParty(3)).toBeNull();
    expect(c.appStatus().rooms[0]).toMatchObject({ room: ROOM, tabs: [1, 2] }); // so "go to it" can focus a tab that is in the party
    c.tabClosed(1);
    expect(c.tabParty(1)).toBeNull();
    expect(c.appStatus().rooms[0]?.tabs).toEqual([2]);
  });

  it('restores members from an older snapshot (name only) and sanitises identity fields from storage', () => {
    const a = setup();
    join(a.c, 1, 'Alex');
    const snapshot = JSON.parse(JSON.stringify(a.c.serialize()));
    snapshot.members[0][1].username = 'NOT A USERNAME';
    snapshot.members[0][1].avatar = 'https://evil.example/pixel.gif';

    const b = setup();
    b.c.restore(snapshot);
    b.c.handleContent(1, { type: 'vibeparty:hello' });
    expect(b.to(1, 'vibeparty:joined')[0]?.state.peers[0]).toStrictEqual({ id: 'id-1', name: 'Alex' });

    // …and a pending tab from before this version had a name, no intent
    const old = { v: 1, rooms: [], members: [], pending: [[4, { room: ROOM, name: 'Zed', at: 1_000_000 }]] };
    const d = setup();
    d.c.restore(old);
    d.c.handleContent(4, { type: 'vibeparty:hello' });
    expect(d.to(4, 'vibeparty:joined')[0]).toMatchObject({ state: { room: ROOM, peers: [{ name: 'Alex' }] } }); // joins as the account now, not the old name
  });
});

describe('chat typed while the connection is down', () => {
  type ChatOut = Extract<ClientMessage, { t: 'chat' }>;
  const chatsSent = (t: FakeTransport) => t.sent.filter((m): m is ChatOut => m.t === 'chat');
  const link = (c: PartyController, t: FakeTransport, mode: ConnectionMode) => {
    t.mode = mode;
    c.transportStatus(ROOM, t.status());
  };
  const say = (c: PartyController, tab: number, text: string) => c.handleContent(tab, { type: 'vibeparty:chat', text });
  const stateWith = (c: PartyController, chat: Array<{ id: string; text: string }>) =>
    c.transportMessage({
      t: 'state',
      room: ROOM,
      peers: c.stateOf(ROOM)?.peers ?? [],
      queue: [],
      chat: chat.map((m) => ({ id: m.id, peerId: 'remote', name: 'Sam', text: m.text, at: 1 })),
      media: null,
    });

  it('is kept while the link is down and goes out when it is live again — oldest first, the sender seeing it all along', () => {
    const { c, relay, to } = setup({ relay: true });
    const t = relay as FakeTransport;
    join(c, 1, 'Alex');
    link(c, t, 'reconnecting');
    say(c, 1, 'first');
    say(c, 1, 'second');
    expect(to(1, 'vibeparty:chat').map((m) => m.message.text)).toEqual(['first', 'second']);
    expect(chatsSent(t)).toEqual([]);

    link(c, t, 'live');
    expect(chatsSent(t).map((m) => m.text)).toEqual(['first', 'second']);
    expect(chatsSent(t).map((m) => m.id)).toEqual(to(1, 'vibeparty:chat').map((m) => m.message.id)); // the same messages, not copies
    link(c, t, 'live'); // a repeated "live" does not send them again
    expect(chatsSent(t)).toHaveLength(2);
  });

  it('also waits while the first connection is still being made, and while the room refuses us', () => {
    const { c, relay } = setup({ relay: true });
    const t = relay as FakeTransport;
    t.mode = 'connecting';
    join(c, 1, 'Alex');
    say(c, 1, 'early');
    link(c, t, 'error');
    say(c, 1, 'refused');
    link(c, t, 'live');
    expect(chatsSent(t).map((m) => m.text)).toEqual(['early', 'refused']);
  });

  it('what the hub does not have yet stays in the sender’s copy when its picture of the room arrives, and is sent again; what it has is done with', () => {
    const { c, relay, to } = setup({ relay: true });
    const t = relay as FakeTransport;
    join(c, 1, 'Alex');
    link(c, t, 'reconnecting');
    say(c, 1, 'typed offline');
    link(c, t, 'live');
    const id = chatsSent(t)[0]?.id as string;
    expect(chatsSent(t)).toHaveLength(1);

    // the hub answers our join with the room as it was before it processed our message: it replaces our copy…
    stateWith(c, [{ id: 'm9', text: 'someone else' }]);
    // …but ours is still there (and sent once more — a hub that already has it ignores the repeat)
    expect(
      to(1, 'vibeparty:joined')
        .at(-1)
        ?.state.chat.map((m) => m.text),
    ).toEqual(['someone else', 'typed offline']);
    expect(chatsSent(t).map((m) => m.id)).toEqual([id, id]);

    // once the hub's picture has it, it is not kept or sent any more
    stateWith(c, [
      { id: 'm9', text: 'someone else' },
      { id, text: 'typed offline' },
    ]);
    stateWith(c, [{ id: 'm9', text: 'someone else' }]);
    expect(
      to(1, 'vibeparty:joined')
        .at(-1)
        ?.state.chat.map((m) => m.text),
    ).toEqual(['someone else']);
    expect(chatsSent(t)).toHaveLength(2);
  });

  it('is not sent forever: at most three tries in all for a hub that keeps not having it', () => {
    const { c, relay } = setup({ relay: true });
    const t = relay as FakeTransport;
    join(c, 1, 'Alex');
    link(c, t, 'reconnecting');
    say(c, 1, 'stubborn');
    link(c, t, 'live');
    for (let i = 0; i < 6; i++) stateWith(c, []);
    expect(chatsSent(t)).toHaveLength(3);
  });

  it(`keeps at most ${UNSENT_CHAT_MAX} per room — the oldest are let go — and nothing older than five minutes`, () => {
    const { c, relay, advance } = setup({ relay: true });
    const t = relay as FakeTransport;
    join(c, 1, 'Alex');
    link(c, t, 'reconnecting');
    for (let i = 1; i <= UNSENT_CHAT_MAX + 5; i++) say(c, 1, `m${i}`);
    link(c, t, 'live');
    const sent = chatsSent(t).map((m) => m.text);
    expect(sent).toHaveLength(UNSENT_CHAT_MAX);
    expect(sent[0]).toBe('m6');
    expect(sent.at(-1)).toBe(`m${UNSENT_CHAT_MAX + 5}`);

    t.sent.length = 0;
    link(c, t, 'reconnecting');
    say(c, 1, 'too late');
    advance(UNSENT_CHAT_TTL_MS + 1);
    link(c, t, 'live');
    expect(chatsSent(t)).toEqual([]);
  });

  it('is not held when there is nobody to send to (this browser only), nor when the link is live', () => {
    const local = setup({ relay: true });
    const lt = local.relay as FakeTransport;
    lt.mode = 'local';
    lt.reason = 'signed-out';
    join(local.c, 1, 'Alex');
    say(local.c, 1, 'just here');
    link(local.c, lt, 'live');
    expect(chatsSent(lt)).toEqual([]);

    const live = setup({ relay: true });
    const t = live.relay as FakeTransport;
    join(live.c, 1, 'Alex');
    say(live.c, 1, 'now');
    expect(chatsSent(t).map((m) => m.text)).toEqual(['now']);
    link(live.c, t, 'reconnecting');
    link(live.c, t, 'live');
    expect(chatsSent(t)).toHaveLength(1); // not sent a second time when the link comes back
  });

  it('is dropped when the last tab leaves the party (it was never meant for another room)', () => {
    const { c, relay } = setup({ relay: true });
    const t = relay as FakeTransport;
    join(c, 1, 'Alex');
    link(c, t, 'reconnecting');
    say(c, 1, 'orphan');
    c.leaveTab(1);
    join(c, 1, 'Alex');
    link(c, t, 'live');
    expect(chatsSent(t)).toEqual([]);
  });

  it('is only sent to its own room', () => {
    const { c, relay } = setup({ relay: true });
    const t = relay as FakeTransport;
    join(c, 1, 'Alex', 'room-one');
    join(c, 2, 'Sam', 'room-two');
    t.mode = 'reconnecting';
    c.handleContent(1, { type: 'vibeparty:chat', text: 'for one' });
    c.handleContent(2, { type: 'vibeparty:chat', text: 'for two' });
    t.mode = 'live';
    c.transportStatus('room-two', t.status());
    expect(chatsSent(t).map((m) => `${m.room}: ${m.text}`)).toEqual(['room-two: for two']);
  });
});

describe('after the computer slept', () => {
  it('the tab that speaks first keeps its place, and what it says is not lost', () => {
    const { c, to, advance } = setup();
    join(c, 1, 'Alex');
    c.handleContent(1, { type: 'vibeparty:queue:add', url: watchUrlFor(VID), title: 'Song' });
    const before = to(1, 'vibeparty:joined').at(-1)?.selfId;
    advance(STALE_MEMBER_MS * 10);
    c.handleContent(1, { type: 'vibeparty:chat', text: 'back' });
    expect(to(1, 'vibeparty:chat').at(-1)?.message.text).toBe('back');
    c.handleContent(1, { type: 'vibeparty:hello' });
    expect(to(1, 'vibeparty:joined').at(-1)).toMatchObject({ selfId: before, state: { queue: [{ title: 'Song' }] } });
  });
});
