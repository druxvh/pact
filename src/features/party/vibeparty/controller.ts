/**
 * The brain of the party host, with no browser APIs in it: tabs are plain numbers, messages go out through an
 * injected `send`, and the network is an injected `Transport`. That makes the whole party lifecycle (join, ghost
 * cleanup, queue, ad-free sync, hub failover) unit-testable — see controller.test.ts.
 *
 * Who everyone is: a party needs a signed-in pact account, and the tabs of this browser all join as that account (the
 * `identity` dependency — the host page reads it from the stored session; a tab never gets to say who it is). Signed out =
 * nobody can join, and a party that is already open ends.
 *
 * Authority model, per room:
 *   • No live link (no backend, or still connecting / reconnecting) → this controller IS the room
 *     for the tabs of this browser ("local mode").
 *   • Link live → the room's hub is the authority (see hub.ts; the transport elects it). We still apply your own
 *     actions immediately (so chat and playback feel instant) and forward them; everything the hub sends back
 *     replaces/merges into our copy. Whether the queue advances when a video ends is decided by whoever is
 *     authoritative, never both.
 */

import {
  type AppRoomStatus,
  type AppStatus,
  type BackgroundToContent,
  type ChatMessage,
  type Identity,
  type JoinIntent,
  type JoinRefusal,
  type LinkStatus,
  parseYouTubeId,
  type QueueItem,
  type ReactionEvent,
  type RoomState,
  type ServerMessage,
  type TabParty,
} from './protocol.ts';
import type { Transport } from './realtime-client.ts';
import { Room, type SerializedRoom } from './room.ts';
import { cleanIdentity, cleanIntent, cleanRoom, makeIdentity, parseContentMessage } from './sanitize.ts';

type Member = { room: string; peerId: string; lastSeen: number } & Identity;
type Pending = { room: string; at: number; intent?: JoinIntent };
/** A chat message typed while the room's link was down, until the hub is known to have it. */
type UnsentChat = { room: string; message: ChatMessage; queuedAt: number; attempts: number };

export type ControllerDeps = {
  now: () => number;
  uuid: () => string;
  send: (tabId: number, msg: BackgroundToContent) => void;
  /** null = no backend in this build: every party is local. */
  transport: Transport | null;
  /** The signed-in account right now, which is who every tab joins as. `null` = signed out: nobody can join. */
  identity: () => Identity | null;
  /** Called after any state change worth persisting. */
  onChange?: () => void;
};

export type JoinResult = { ok: true } | { ok: false; reason: JoinRefusal };

const REFUSALS: Record<JoinRefusal, string> = {
  'signed-out': 'Sign in to pact to start or join a party.',
  'invalid-room': 'That room code isn’t valid.',
  full: 'This room is full.',
};

const sameIdentity = (a: Identity, b: Identity) => a.name === b.name && a.username === b.username && a.avatar === b.avatar;

export type PersistedController = {
  v: 1;
  rooms: SerializedRoom[];
  members: Array<[number, Member]>;
  pending: Array<[number, Pending]>;
};

/** Content scripts ping every 20 s; a tab silent for this long has navigated away or crashed. */
export const STALE_MEMBER_MS = 70_000;
/** How long a tab we opened for a party may take to load YouTube before we stop expecting it. */
export const PENDING_TTL_MS = 120_000;
/**
 * Chat typed while a room's connection is down (connecting, reconnecting, refused) is kept — at most this many messages per room, the
 * oldest let go first — and sent when the room is live again. Anything older than the TTL is let go: a message that arrives ten minutes
 * late is worse than one that never does.
 */
export const UNSENT_CHAT_MAX = 20;
export const UNSENT_CHAT_TTL_MS = 5 * 60_000;
/** Sent when the link came back, and again (at most this many times in all) each time the hub's picture of the room still lacks it. */
const UNSENT_CHAT_ATTEMPTS = 3;

/** A member's identity without its bookkeeping. */
const whoIs = (m: Member): Identity => makeIdentity(m.name, m.username, m.avatar);

export class PartyController {
  private readonly rooms = new Map<string, Room>();
  private readonly members = new Map<number, Member>();
  private readonly pending = new Map<number, Pending>();
  private unsent: UnsentChat[] = [];
  private latencyMs = 0;
  private prunedAt: number;

  constructor(private readonly deps: ControllerDeps) {
    this.prunedAt = deps.now();
  }

  /** Where a room's connection stands. */
  linkOf(roomId: string): LinkStatus {
    return this.deps.transport?.status(roomId) ?? { mode: 'local', reason: 'unconfigured' };
  }

  private isLive(roomId: string): boolean {
    return this.linkOf(roomId).mode === 'live';
  }

  /** The room as this browser has it — what a newly elected hub continues from. */
  stateOf(roomId: string): RoomState | null {
    return this.rooms.get(roomId)?.state() ?? null;
  }

  retry(): void {
    this.deps.transport?.retry();
  }

  /** Nobody is in a party and no tab is on its way to one. */
  get idle(): boolean {
    return this.members.size === 0 && this.pending.size === 0;
  }

  // ── from YouTube tabs ───────────────────────────────────────────────────────

  handleContent(tabId: number, raw: unknown): void {
    const msg = parseContentMessage(raw);
    if (!msg) return;
    const member = this.members.get(tabId);
    if (member) member.lastSeen = this.deps.now(); // before pruning: a tab that speaks is not a silent one
    this.prune();

    switch (msg.type) {
      case 'vibeparty:hello':
        this.onHello(tabId);
        return;
      case 'vibeparty:join':
        this.joinTab(tabId, msg.room);
        return;
      case 'vibeparty:ping':
        if (!member) this.joinTab(tabId, msg.room); // the host lost its state — heal
        return;
      case 'vibeparty:leave':
        this.leaveTab(tabId);
        return;
      case 'vibeparty:retry':
        this.retry();
        return;
      case 'vibeparty:open-pact':
        return; // the service worker opens pact's page; it needs the tabs API
      default:
        break;
    }

    if (!member) return; // everything below needs a party
    const room = this.rooms.get(member.room);
    if (!room) return;
    const { peerId } = member;

    switch (msg.type) {
      case 'vibeparty:media': {
        if (msg.ev === 'ended') {
          this.onEnded(tabId, room, member, msg.mediaTime, msg.videoId);
          return;
        }
        const snap = room.applyMedia(peerId, msg.ev, msg.mediaTime, msg.playing, msg.videoId);
        this.broadcast(room.id, { type: 'vibeparty:media', from: peerId, media: snap }, { tabId });
        this.deps.transport?.send({ t: 'media', room: room.id, peerId, ev: msg.ev, mediaTime: msg.mediaTime, playing: msg.playing, videoId: msg.videoId });
        this.changed();
        return;
      }
      case 'vibeparty:resync': {
        const snap = room.snapshot();
        if (snap) this.deps.send(tabId, { type: 'vibeparty:media', from: snap.controllerPeerId, media: snap });
        return;
      }
      case 'vibeparty:chat': {
        const message: ChatMessage = { id: this.deps.uuid(), peerId, ...whoIs(member), text: msg.text, at: this.deps.now() };
        room.addChat(message);
        this.broadcast(room.id, { type: 'vibeparty:chat', message });
        // The sender sees their own message at once. If the room's link is down it cannot have left, so it waits for the link
        // (the hub's picture of the room would otherwise replace this copy, and the message would vanish for everybody).
        if (this.deps.transport && !this.sendChat(message, room.id) && this.linkExpected(room.id)) this.holdChat(room.id, message);
        this.changed();
        return;
      }
      case 'vibeparty:reaction': {
        const reaction: ReactionEvent = { id: this.deps.uuid(), peerId, name: member.name, emoji: msg.emoji, messageId: msg.messageId, at: this.deps.now() };
        this.broadcast(room.id, { type: 'vibeparty:reaction', reaction }, { tabId });
        this.deps.transport?.send({ t: 'reaction', room: room.id, peerId, id: reaction.id, emoji: msg.emoji, messageId: msg.messageId });
        return;
      }
      case 'vibeparty:queue:add': {
        const videoId = parseYouTubeId(msg.url) ?? ''; // parseContentMessage already guaranteed a valid watch URL
        const item: QueueItem = {
          id: this.deps.uuid(),
          url: msg.url,
          videoId,
          title: msg.title,
          addedBy: peerId,
          addedByName: member.name,
          voters: [peerId],
          createdAt: this.deps.now(),
        };
        const result = room.addQueue(item);
        if (result !== 'added') {
          this.deps.send(tabId, {
            type: 'vibeparty:error',
            message: result === 'duplicate' ? 'That video is already in the queue.' : 'The queue is full.',
          });
          return;
        }
        this.broadcastQueue(room);
        this.deps.transport?.send({ t: 'queue:add', room: room.id, peerId, id: item.id, url: item.url, title: item.title });
        this.changed();
        return;
      }
      case 'vibeparty:queue:vote': {
        if (!room.vote(msg.id, peerId)) return;
        this.broadcastQueue(room);
        this.deps.transport?.send({ t: 'queue:vote', room: room.id, peerId, id: msg.id });
        this.changed();
        return;
      }
      case 'vibeparty:queue:remove': {
        if (!room.removeQueue(msg.id, peerId)) return;
        this.broadcastQueue(room);
        this.deps.transport?.send({ t: 'queue:remove', room: room.id, peerId, id: msg.id });
        this.changed();
        return;
      }
      default:
        return;
    }
  }

  private onHello(tabId: number): void {
    const pending = this.pending.get(tabId);
    if (pending) {
      this.pending.delete(tabId);
      if (this.deps.now() - pending.at <= PENDING_TTL_MS) {
        this.joinTab(tabId, pending.room, pending.intent ? { intent: pending.intent } : {});
        return;
      }
    }
    // A full-page navigation (e.g. playing a queued video) reloads the content script; hand it the party back.
    if (this.members.has(tabId)) this.sendJoined(tabId);
  }

  private onEnded(tabId: number, room: Room, member: Member, mediaTime: number, videoId: string | null): void {
    const { peerId } = member;
    if (this.deps.transport && this.isLive(room.id)) {
      // Every viewer's player fires `ended` at about the same moment. If the room already moved on from this
      // video, this one is a duplicate: don't regress our copy of the room, and don't bother the hub.
      const current = room.snapshot();
      if (current && current.videoId !== videoId) return;
      // The hub decides whether the queue advances. Record "paused at the end" meanwhile.
      const snap = room.applyMedia(peerId, 'ended', mediaTime, false, videoId);
      this.broadcast(room.id, { type: 'vibeparty:media', from: peerId, media: snap }, { tabId });
      this.deps.transport.send({ t: 'media', room: room.id, peerId, ev: 'ended', mediaTime, playing: false, videoId });
      this.changed();
      return;
    }
    const res = room.onEnded(peerId, videoId, mediaTime);
    if (res.queueChanged) this.broadcastQueue(room);
    if (res.snapshot) {
      // On advance everybody (including the tab whose video just ended) must navigate to the next video.
      this.broadcast(room.id, { type: 'vibeparty:media', from: res.advanced ? null : peerId, media: res.snapshot }, res.advanced ? {} : { tabId });
    }
    this.changed();
  }

  // ── joining & leaving ───────────────────────────────────────────────────────

  private refuse(tabId: number, reason: JoinRefusal): JoinResult {
    this.deps.send(tabId, { type: 'vibeparty:error', message: REFUSALS[reason], code: reason });
    return { ok: false, reason };
  }

  /**
   * Put a tab into a party as the signed-in account (idempotent: calling it again for the same room just re-sends the state).
   * `intent` is passed on to the tab with the first `joined`, so it knows to show its panel.
   */
  joinTab(tabId: number, rawRoom: string, opts: { intent?: JoinIntent } = {}): JoinResult {
    const roomId = cleanRoom(rawRoom);
    if (!roomId) return this.refuse(tabId, 'invalid-room');
    const who = this.deps.identity();
    if (!who) return this.refuse(tabId, 'signed-out');
    const existing = this.members.get(tabId);
    if (existing && existing.room !== roomId) this.leaveTab(tabId, true);

    let room = this.rooms.get(roomId);
    if (!room) {
      room = new Room(roomId, this.deps.now);
      this.rooms.set(roomId, room);
    }

    let member = this.members.get(tabId);
    if (member) {
      member = { room: roomId, peerId: member.peerId, lastSeen: this.deps.now(), ...who };
      this.members.set(tabId, member);
      room.join(member.peerId, who);
    } else {
      const peerId = this.deps.uuid();
      if (room.join(peerId, who) === 'full') {
        if (room.size === 0) this.rooms.delete(roomId);
        return this.refuse(tabId, 'full');
      }
      member = { room: roomId, peerId, lastSeen: this.deps.now(), ...who };
      this.members.set(tabId, member);
    }

    this.deps.transport?.send({ t: 'join', room: roomId, peerId: member.peerId, ...who });
    this.sendJoined(tabId, opts.intent);
    this.broadcast(roomId, { type: 'vibeparty:presence', peers: room.peers() }, { tabId });
    this.changed();
    return { ok: true };
  }

  /** A tab we're about to open (or reload) for a party: join it as soon as its content script says hello. */
  expectTab(tabId: number, rawRoom: string, opts: { intent?: JoinIntent } = {}): JoinResult {
    const room = cleanRoom(rawRoom);
    if (!room) return { ok: false, reason: 'invalid-room' };
    if (!this.deps.identity()) return { ok: false, reason: 'signed-out' }; // don't wait for a tab that could not be let in
    this.pending.set(tabId, { room, at: this.deps.now(), ...(opts.intent ? { intent: opts.intent } : null) });
    this.changed();
    return { ok: true };
  }

  /** Who the signed-in account is right now (the host page asks, before opening a tab for a party). `null` = signed out. */
  currentIdentity(): Identity | null {
    return this.deps.identity();
  }

  /**
   * The account behind this browser changed — a new name or picture, or it signed out. Every tab in a party follows: members
   * are re-announced under the new identity, and with no account left the parties end (a party needs someone to be).
   */
  refreshIdentity(): void {
    const who = this.deps.identity();
    if (!who) {
      this.endAll();
      return;
    }
    const touched = new Set<string>();
    for (const [tabId, m] of this.members) {
      if (sameIdentity(m, who)) continue;
      this.members.set(tabId, { room: m.room, peerId: m.peerId, lastSeen: m.lastSeen, ...who });
      this.rooms.get(m.room)?.join(m.peerId, who);
      this.deps.transport?.send({ t: 'join', room: m.room, peerId: m.peerId, ...who });
      touched.add(m.room);
    }
    for (const roomId of touched) {
      const room = this.rooms.get(roomId);
      if (room) this.broadcast(roomId, { type: 'vibeparty:presence', peers: room.peers() });
    }
    if (touched.size > 0) this.changed();
  }

  /** Signed out: every tab leaves its party and is told why. */
  private endAll(): void {
    this.pending.clear();
    for (const tabId of [...this.members.keys()]) {
      this.leaveTab(tabId);
      this.deps.send(tabId, { type: 'vibeparty:error', message: 'You signed out of pact, so the party ended.', code: 'signed-out' });
    }
    this.changed();
  }

  /** The party this tab is in, as this host has it — the toolbar popup's "In party · N watching". */
  tabParty(tabId: number): TabParty | null {
    const m = this.members.get(tabId);
    const room = m && this.rooms.get(m.room);
    if (!m || !room) return null;
    return { room: room.id, peers: room.peers(), ...this.linkOf(room.id) };
  }

  leaveTab(tabId: number, silent = false): void {
    const member = this.members.get(tabId);
    if (!member) return;
    this.members.delete(tabId);
    const room = this.rooms.get(member.room);
    room?.leave(member.peerId);
    this.deps.transport?.send({ t: 'leave', room: member.room, peerId: member.peerId });
    if (!silent) this.deps.send(tabId, { type: 'vibeparty:left' });
    if (room) {
      if (this.tabsIn(member.room).length === 0) {
        this.rooms.delete(member.room);
        this.unsent = this.unsent.filter((u) => u.room !== member.room);
      } else this.broadcast(member.room, { type: 'vibeparty:presence', peers: room.peers() });
    }
    this.changed();
  }

  tabClosed(tabId: number): void {
    this.pending.delete(tabId);
    this.leaveTab(tabId, true);
  }

  /** Drop tabs that stopped pinging (navigated away from YouTube, crashed…) so they don't haunt the room. */
  prune(): void {
    const now = this.deps.now();
    // The host looks every 30 s. If nobody looked for this long, the computer slept and the tabs could not ping either: they get a new chance.
    if (now - this.prunedAt > STALE_MEMBER_MS) for (const m of this.members.values()) m.lastSeen = now;
    this.prunedAt = now;
    for (const [tabId, m] of [...this.members]) {
      if (now - m.lastSeen > STALE_MEMBER_MS) this.leaveTab(tabId, true);
    }
    for (const [tabId, p] of [...this.pending]) {
      if (now - p.at > PENDING_TTL_MS) this.pending.delete(tabId);
    }
    if (this.unsent.length > 0) this.unsent = this.unsent.filter((u) => now - u.queuedAt <= UNSENT_CHAT_TTL_MS);
  }

  // ── from the transport ──────────────────────────────────────────────────────

  setLatency(ms: number): void {
    this.latencyMs = ms;
  }

  /** The host restarted with members restored from storage: tell the transport who is here again. */
  announceMembers(): void {
    for (const m of this.members.values()) this.deps.transport?.send({ t: 'join', room: m.room, peerId: m.peerId, ...whoIs(m) });
  }

  /** A room's connection changed (connecting → live → reconnecting …). */
  transportStatus(roomId: string, status: LinkStatus): void {
    this.broadcast(roomId, { type: 'vibeparty:status', room: roomId, ...status });
    if (status.mode === 'live') this.flushChat(roomId);
  }

  transportMessage(msg: ServerMessage): void {
    if (msg.t === 'pong') return;
    if (msg.t === 'error') {
      for (const tabId of this.members.keys()) this.deps.send(tabId, { type: 'vibeparty:error', message: msg.message });
      return;
    }
    const room = this.rooms.get(msg.room);
    if (!room) return;

    switch (msg.t) {
      case 'state': {
        room.replace(msg, this.latencyMs);
        this.reconcileChat(room, msg.chat);
        for (const tabId of this.tabsIn(room.id)) this.sendJoined(tabId);
        break;
      }
      case 'media': {
        room.adoptSnapshot(msg.media, this.latencyMs);
        const snap = room.snapshot();
        if (snap) {
          const advance = msg.media.reason === 'advance';
          this.broadcast(
            room.id,
            { type: 'vibeparty:media', from: msg.from, media: advance ? { ...snap, reason: 'advance' } : snap },
            advance || !msg.from ? {} : { peerId: msg.from },
          );
        }
        break;
      }
      case 'chat':
        if (room.addChat(msg.message)) this.broadcast(room.id, { type: 'vibeparty:chat', message: msg.message });
        break;
      case 'reaction':
        this.broadcast(room.id, { type: 'vibeparty:reaction', reaction: msg.reaction }, { peerId: msg.reaction.peerId });
        break;
      case 'queue':
        room.setQueue(msg.items);
        this.broadcastQueue(room);
        break;
      case 'presence':
        room.setPeers(msg.peers);
        this.broadcast(room.id, { type: 'vibeparty:presence', peers: room.peers() });
        break;
      default:
        break;
    }
    this.changed();
  }

  // ── status & persistence ────────────────────────────────────────────────────

  appStatus(): AppStatus {
    const rooms: AppRoomStatus[] = [];
    for (const room of this.rooms.values()) {
      if (this.tabsIn(room.id).length === 0) continue;
      rooms.push({
        room: room.id,
        peers: room.size,
        members: room.peers(),
        tabs: this.tabsIn(room.id),
        queue: room.sortedQueue().length,
        playing: room.snapshot()?.playing ?? false,
        ...this.linkOf(room.id),
      });
    }
    rooms.sort((a, b) => b.peers - a.peers);
    const { online, reason } = this.deps.transport?.availability() ?? { online: false, reason: 'unconfigured' as const };
    return { hostRunning: true, idle: this.idle, online, ...(reason ? { reason } : {}), rooms };
  }

  serialize(): PersistedController {
    return {
      v: 1,
      rooms: [...this.rooms.values()].map((r) => r.toJSON()),
      members: [...this.members].map(([id, m]) => [id, { ...m }]),
      pending: [...this.pending].map(([id, p]) => [id, { ...p }]),
    };
  }

  /** Restore after the MV3 service worker was torn down and restarted. Never throws. */
  restore(data: unknown): void {
    try {
      if (typeof data !== 'object' || data === null || (data as PersistedController).v !== 1) return;
      const d = data as PersistedController;
      for (const raw of d.rooms ?? []) {
        const room = Room.fromJSON(raw, this.deps.now);
        if (room) this.rooms.set(room.id, room);
      }
      for (const [tabId, m] of d.members ?? []) {
        const roomId = cleanRoom(m?.room);
        if (typeof tabId !== 'number' || !roomId || !this.rooms.has(roomId) || typeof m.peerId !== 'string') continue;
        this.members.set(tabId, { room: roomId, peerId: m.peerId, lastSeen: Number.isFinite(m.lastSeen) ? m.lastSeen : 0, ...cleanIdentity(m) });
      }
      for (const [tabId, p] of d.pending ?? []) {
        const room = cleanRoom(p?.room);
        const intent = cleanIntent(p?.intent);
        if (typeof tabId === 'number' && room) this.pending.set(tabId, { room, at: Number.isFinite(p.at) ? p.at : 0, ...(intent ? { intent } : null) });
      }
      // Rooms nobody is in anymore aren't worth keeping.
      for (const id of [...this.rooms.keys()]) if (this.tabsIn(id).length === 0) this.rooms.delete(id);
      this.prune();
    } catch {
      /* corrupt snapshot: start clean */
    }
  }

  // ── chat typed while the connection was down ────────────────────────────────

  private sendChat(message: ChatMessage, roomId: string): boolean {
    return this.deps.transport?.send({ t: 'chat', room: roomId, peerId: message.peerId, id: message.id, text: message.text, at: message.at }) ?? false;
  }

  /** Is the room's link one that comes back by itself (still connecting, dropped, refused)? Not "this browser only" — that has nobody to send to. */
  private linkExpected(roomId: string): boolean {
    const { mode } = this.linkOf(roomId);
    return mode === 'connecting' || mode === 'reconnecting' || mode === 'error';
  }

  private holdChat(roomId: string, message: ChatMessage): void {
    this.unsent.push({ room: roomId, message, queuedAt: this.deps.now(), attempts: 0 });
    const mine = this.unsent.filter((u) => u.room === roomId);
    if (mine.length > UNSENT_CHAT_MAX) {
      const drop = new Set(mine.slice(0, mine.length - UNSENT_CHAT_MAX));
      this.unsent = this.unsent.filter((u) => !drop.has(u));
    }
  }

  /** The room is live again: what was typed meanwhile goes out, oldest first. */
  private flushChat(roomId: string): void {
    const now = this.deps.now();
    this.unsent = this.unsent.filter((u) => now - u.queuedAt <= UNSENT_CHAT_TTL_MS);
    for (const u of this.unsent) {
      if (u.room !== roomId || u.attempts > 0) continue;
      if (this.sendChat(u.message, roomId)) u.attempts = 1;
    }
  }

  /**
   * The hub told us how the room stands. Our own messages that it does not have yet are kept in our copy (its picture replaced ours) and
   * sent again — it ignores one it already has, so this is safe — and the ones it has are done with. (A hub never echoes a message back to
   * the member who sent it, so this is the only way to know.)
   */
  private reconcileChat(room: Room, inState: ChatMessage[]): void {
    if (this.unsent.length === 0) return;
    const now = this.deps.now();
    const have = new Set(inState.map((m) => m.id));
    this.unsent = this.unsent.filter((u) => {
      if (u.room !== room.id) return true;
      if (have.has(u.message.id) || now - u.queuedAt > UNSENT_CHAT_TTL_MS) return false;
      room.addChat(u.message);
      if (u.attempts < UNSENT_CHAT_ATTEMPTS && this.sendChat(u.message, room.id)) u.attempts += 1;
      return true;
    });
  }

  // ── helpers ─────────────────────────────────────────────────────────────────

  private tabsIn(roomId: string): number[] {
    const ids: number[] = [];
    for (const [tabId, m] of this.members) if (m.room === roomId) ids.push(tabId);
    return ids;
  }

  private sendJoined(tabId: number, intent?: JoinIntent): void {
    const m = this.members.get(tabId);
    const room = m && this.rooms.get(m.room);
    if (!m || !room) return;
    this.deps.send(tabId, { type: 'vibeparty:joined', selfId: m.peerId, ...(intent ? { intent } : null), ...this.linkOf(m.room), state: room.state() });
  }

  private broadcast(roomId: string, msg: BackgroundToContent, except: { tabId?: number; peerId?: string } = {}): void {
    for (const [tabId, m] of this.members) {
      if (m.room !== roomId || tabId === except.tabId) continue;
      if (except.peerId !== undefined && m.peerId === except.peerId) continue;
      this.deps.send(tabId, msg);
    }
  }

  private broadcastQueue(room: Room): void {
    this.broadcast(room.id, { type: 'vibeparty:queue', items: room.sortedQueue() });
  }

  private changed(): void {
    this.deps.onChange?.();
  }
}
