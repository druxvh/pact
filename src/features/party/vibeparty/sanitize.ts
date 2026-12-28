/**
 * Everything that crosses a trust boundary is validated here before it touches state:
 *   • content-script messages (a compromised/odd page context, or a bug),
 *   • room messages — everything other members' clients send over Realtime (assume hostile: anyone holding the room code
 *     can join and send arbitrary JSON, and the hub applies member messages to the room's state).
 *
 * The contract is "never throw, return null / a cleaned value". Callers drop what comes back null.
 * Pure and dependency-free so every context (and the tests) can import it.
 */
import { isValidRoomCode, normalizeRoomCode } from '../roomCode.ts';
import {
  type AppToBackground,
  type ChatMessage,
  type ClientMessage,
  type ContentToBackground,
  type HostCommand,
  type Identity,
  type JoinIntent,
  LIMITS,
  type MediaEventName,
  type MediaSnapshot,
  type PeerInfo,
  type PresenceMeta,
  parseYouTubeId,
  type QueueItem,
  type ReactionEvent,
  type ServerMessage,
  watchUrlFor,
} from './protocol.ts';

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

// Control characters, zero-width characters and bidi overrides (the last kind lets a name render as something
// it is not). Built from code points rather than a regex literal so no invisible character lives in this file.
const INVISIBLE_RANGES: ReadonlyArray<readonly [number, number]> = [
  [0x00, 0x1f], // C0 controls (newline and tab included — they collapse to spaces later)
  [0x7f, 0x9f], // DEL + C1 controls
  [0x200b, 0x200b], // zero-width space (ZWNJ / ZWJ, U+200C / U+200D, stay: emoji sequences and Persian / Indic words need them)
  [0x200e, 0x200f], // LRM / RLM
  [0x2028, 0x2029], // line / paragraph separators
  [0x202a, 0x202e], // bidi embeddings and overrides
  [0x2060, 0x2069], // word joiner, invisible operators, bidi isolates
  [0xfeff, 0xfeff], // BOM / zero-width no-break space
];
const INVISIBLE = new RegExp(`[${INVISIBLE_RANGES.map(([a, b]) => `${String.fromCodePoint(a)}-${String.fromCodePoint(b)}`).join('')}]`, 'g');

// ZWNJ / ZWJ are kept only between two ordinary characters (never at an edge, beside a space or doubled) — the same rule as the text in notes.
const JOINERS = `${String.fromCodePoint(0x200c)}${String.fromCodePoint(0x200d)}`;
const JOINER_RUN = new RegExp(`([${JOINERS}])[${JOINERS}]+`, 'g');
const JOINER_AFTER_SPACE = new RegExp(`(^|\\s)[${JOINERS}]+`, 'g');
const JOINER_BEFORE_SPACE = new RegExp(`[${JOINERS}]+(?=\\s|$)`, 'g');

/** Truncate by code point so we never cut an emoji (surrogate pair) in half. */
function truncate(s: string, max: number): string {
  if (s.length <= max) return s;
  return Array.from(s).slice(0, max).join('');
}

export function cleanText(v: unknown, max: number): string {
  if (typeof v !== 'string') return '';
  return truncate(
    v.replace(INVISIBLE, ' ').replace(JOINER_RUN, '$1').replace(JOINER_AFTER_SPACE, '$1').replace(JOINER_BEFORE_SPACE, '').replace(/\s+/g, ' ').trim(),
    max,
  ).replace(JOINER_BEFORE_SPACE, '');
}

/** A display name. It comes from the account, so an empty one only arrives from a broken or hostile client. */
export function cleanName(v: unknown): string {
  return cleanText(v, LIMITS.name) || 'Someone';
}

const USERNAME = /^[a-z0-9_]{3,20}$/;
/** A pact @username (without the @): exactly what `profiles.username` allows, or null. */
export function cleanUsername(v: unknown): string | null {
  return typeof v === 'string' && v.length <= LIMITS.username && USERNAME.test(v) ? v : null;
}

/**
 * The only shape of profile-picture reference that is accepted: the object path in the `avatars` bucket, `<user id>/<random>.webp`
 * — the very format the database enforces on `profiles.avatar_path`. A PATH, so a member can never make anyone's browser load
 * an address of its choosing (that would reveal everyone's IP address to it); each receiver builds the URL itself (`avatarSrc`).
 * No slashes beyond the one, no dots beyond the extension, no `%`, `?` or `#`: nothing that could climb out of the bucket or add a query.
 */
const AVATAR_PATH = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/[a-z0-9_-]{8,40}\.webp$/;
export function cleanAvatar(v: unknown): string | null {
  return typeof v === 'string' && v.length <= 82 && AVATAR_PATH.test(v) ? v : null;
}

/** Build an identity with only the fields that are set (the wire stays small and `undefined` never travels). */
export function makeIdentity(name: string, username?: string | null, avatar?: string | null): Identity {
  return { name, ...(username ? { username } : null), ...(avatar ? { avatar } : null) };
}

/** Who a member says it is: a name, and — when they are valid — a @username and a picture path. Never throws. */
export function cleanIdentity(v: unknown): Identity {
  const o = isObj(v) ? v : {};
  const username = cleanUsername(o.username);
  return makeIdentity(cleanText(o.name, LIMITS.name) || username || 'Someone', username, cleanAvatar(o.avatar));
}

export function cleanRoom(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  const code = normalizeRoomCode(v);
  return isValidRoomCode(code) ? code : null;
}

export function cleanId(v: unknown): string | null {
  return typeof v === 'string' && /^[\w-]{1,64}$/.test(v) ? v : null;
}

export function cleanVideoId(v: unknown): string | null {
  return typeof v === 'string' && /^[\w-]{11}$/.test(v) ? v : null;
}

const VS16 = String.fromCodePoint(0xfe0f); // emoji presentation selector
const ZWJ = String.fromCodePoint(0x200d); // zero-width joiner (family / profession emoji)
const EMOJI = new RegExp(`^(?:\\p{Extended_Pictographic}(?:${VS16}|${ZWJ}|\\p{Emoji_Modifier})*)+$`, 'u');
export function cleanEmoji(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  const s = v.trim();
  return s.length > 0 && s.length <= LIMITS.emoji && EMOJI.test(s) ? s : null;
}

const MAX_MEDIA_SECONDS = 60 * 60 * 48;
export function cleanMediaTime(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= MAX_MEDIA_SECONDS ? v : null;
}

export function cleanMediaEvent(v: unknown): MediaEventName | null {
  return v === 'play' || v === 'pause' || v === 'seek' || v === 'ended' ? v : null;
}

/** The last moment a `Date` can hold: anything later throws in `toISOString()`, wherever the message is shown. */
const MAX_DATE_MS = 8.64e15;
const cleanTimestamp = (v: unknown): number | null => (typeof v === 'number' && v >= 0 && v <= MAX_DATE_MS ? v : null);

// ── data shapes ──────────────────────────────────────────────────────────────

export function cleanPeers(v: unknown): PeerInfo[] {
  if (!Array.isArray(v)) return [];
  const out: PeerInfo[] = [];
  const seen = new Set<string>();
  for (const p of v) {
    if (!isObj(p)) continue;
    const id = cleanId(p.id);
    if (!id || seen.has(id)) continue;
    seen.add(id);
    out.push({ id, ...cleanIdentity(p) });
    if (out.length >= LIMITS.peersPerRoom) break;
  }
  return out;
}

export function cleanQueueItem(v: unknown): QueueItem | null {
  if (!isObj(v)) return null;
  const id = cleanId(v.id);
  const videoId = cleanVideoId(v.videoId);
  const addedBy = cleanId(v.addedBy);
  const createdAt = cleanTimestamp(v.createdAt);
  if (!id || !videoId || !addedBy || createdAt === null) return null;
  const voters = Array.isArray(v.voters) ? [...new Set(v.voters.map(cleanId).filter((x): x is string => x !== null))].slice(0, LIMITS.votersPerItem) : [];
  return {
    id,
    videoId,
    url: watchUrlFor(videoId), // never trust a URL from the wire
    title: cleanText(v.title, LIMITS.title) || videoId,
    addedBy,
    addedByName: cleanName(v.addedByName),
    voters,
    createdAt,
  };
}

export function cleanQueue(v: unknown): QueueItem[] {
  if (!Array.isArray(v)) return [];
  const out: QueueItem[] = [];
  const seen = new Set<string>();
  for (const raw of v) {
    const item = cleanQueueItem(raw);
    if (!item || seen.has(item.id)) continue;
    seen.add(item.id);
    out.push(item);
    if (out.length >= LIMITS.queue) break;
  }
  return out;
}

export function cleanChatMessage(v: unknown): ChatMessage | null {
  if (!isObj(v)) return null;
  const id = cleanId(v.id);
  const peerId = cleanId(v.peerId);
  const at = cleanTimestamp(v.at);
  const text = cleanText(v.text, LIMITS.chat);
  if (!id || !peerId || at === null || !text) return null;
  return { id, peerId, ...cleanIdentity(v), text, at };
}

export function cleanChat(v: unknown): ChatMessage[] {
  if (!Array.isArray(v)) return [];
  return v
    .map(cleanChatMessage)
    .filter((m): m is ChatMessage => m !== null)
    .slice(-LIMITS.chatHistory);
}

export function cleanReaction(v: unknown): ReactionEvent | null {
  if (!isObj(v)) return null;
  const id = cleanId(v.id);
  const peerId = cleanId(v.peerId);
  const emoji = cleanEmoji(v.emoji);
  const at = cleanTimestamp(v.at);
  if (!id || !peerId || !emoji || at === null) return null;
  return { id, peerId, name: cleanName(v.name), emoji, messageId: cleanId(v.messageId), at };
}

export function cleanSnapshot(v: unknown): MediaSnapshot | null {
  if (!isObj(v)) return null;
  const mediaTime = cleanMediaTime(v.mediaTime);
  if (mediaTime === null || typeof v.playing !== 'boolean') return null;
  const snap: MediaSnapshot = {
    playing: v.playing,
    mediaTime,
    videoId: cleanVideoId(v.videoId),
    controllerPeerId: cleanId(v.controllerPeerId),
  };
  if (v.reason === 'advance') snap.reason = 'advance';
  return snap;
}

// ── message parsers ──────────────────────────────────────────────────────────

/** Messages from a YouTube tab's content script → background. */
export function parseContentMessage(raw: unknown): ContentToBackground | null {
  if (!isObj(raw) || typeof raw.type !== 'string') return null;
  switch (raw.type) {
    case 'vibeparty:hello':
    case 'vibeparty:leave':
    case 'vibeparty:resync':
    case 'vibeparty:retry':
      return { type: raw.type };
    case 'vibeparty:open-pact': {
      const room = cleanRoom(raw.room);
      return room ? { type: raw.type, room } : { type: raw.type };
    }
    case 'vibeparty:join':
    case 'vibeparty:ping': {
      const room = cleanRoom(raw.room);
      return room ? { type: raw.type, room } : null;
    }
    case 'vibeparty:media': {
      const ev = cleanMediaEvent(raw.ev);
      const mediaTime = cleanMediaTime(raw.mediaTime);
      if (!ev || mediaTime === null || typeof raw.playing !== 'boolean') return null;
      return { type: raw.type, ev, mediaTime, playing: raw.playing, videoId: cleanVideoId(raw.videoId) };
    }
    case 'vibeparty:chat': {
      const text = cleanText(raw.text, LIMITS.chat);
      return text ? { type: raw.type, text } : null;
    }
    case 'vibeparty:reaction': {
      const emoji = cleanEmoji(raw.emoji);
      return emoji ? { type: raw.type, emoji, messageId: cleanId(raw.messageId) } : null;
    }
    case 'vibeparty:queue:add': {
      const videoId = typeof raw.url === 'string' ? parseYouTubeId(raw.url) : null;
      return videoId ? { type: raw.type, url: watchUrlFor(videoId), title: cleanText(raw.title, LIMITS.title) || videoId } : null;
    }
    case 'vibeparty:queue:vote':
    case 'vibeparty:queue:remove': {
      const id = cleanId(raw.id);
      return id ? { type: raw.type, id } : null;
    }
    default:
      return null;
  }
}

const cleanTabId = (v: unknown): number | null => (typeof v === 'number' && Number.isInteger(v) && v >= 0 ? v : null);
export const cleanIntent = (v: unknown): JoinIntent | undefined => (v === 'start' || v === 'join' ? v : undefined);

/** Messages from pact's own pages (the new tab, the toolbar popup) → background. */
export function parseAppMessage(raw: unknown): AppToBackground | null {
  if (!isObj(raw) || typeof raw.type !== 'string') return null;
  switch (raw.type) {
    case 'vibeparty:app-status':
    case 'vibeparty:retry':
      return { type: raw.type };
    case 'vibeparty:open': {
      const room = cleanRoom(raw.room);
      if (!room) return null;
      const tabId = raw.tabId === undefined ? undefined : (cleanTabId(raw.tabId) ?? null);
      if (tabId === null) return null; // a tab id that is present must be a real one
      const intent = cleanIntent(raw.intent);
      return { type: raw.type, room, ...(tabId !== undefined ? { tabId } : null), ...(intent ? { intent } : null) };
    }
    case 'vibeparty:tab-status':
    case 'vibeparty:tab-reveal':
    case 'vibeparty:tab-leave': {
      const tabId = cleanTabId(raw.tabId);
      return tabId === null ? null : { type: raw.type, tabId };
    }
    default:
      return null;
  }
}

/** A member's message as the hub reads it. Run on every `c` event. */
export function parseClientMessage(raw: unknown): ClientMessage | null {
  if (!isObj(raw) || typeof raw.t !== 'string') return null;
  if (raw.t === 'ping') {
    const ts = cleanTimestamp(raw.ts);
    return ts === null ? null : { t: 'ping', ts };
  }
  const room = cleanRoom(raw.room);
  const peerId = cleanId(raw.peerId);
  if (!room || !peerId) return null;
  switch (raw.t) {
    case 'join':
      return { t: 'join', room, peerId, ...cleanIdentity(raw) };
    case 'leave':
      return { t: 'leave', room, peerId };
    case 'media': {
      const ev = cleanMediaEvent(raw.ev);
      const mediaTime = cleanMediaTime(raw.mediaTime);
      if (!ev || mediaTime === null || typeof raw.playing !== 'boolean') return null;
      return { t: 'media', room, peerId, ev, mediaTime, playing: raw.playing, videoId: cleanVideoId(raw.videoId) };
    }
    case 'chat': {
      const id = cleanId(raw.id);
      const text = cleanText(raw.text, LIMITS.chat);
      const at = cleanTimestamp(raw.at);
      return id && text && at !== null ? { t: 'chat', room, peerId, id, text, at } : null;
    }
    case 'reaction': {
      const id = cleanId(raw.id);
      const emoji = cleanEmoji(raw.emoji);
      return id && emoji ? { t: 'reaction', room, peerId, id, emoji, messageId: cleanId(raw.messageId) } : null;
    }
    case 'queue:add': {
      const id = cleanId(raw.id);
      const videoId = typeof raw.url === 'string' ? parseYouTubeId(raw.url) : null;
      return id && videoId ? { t: 'queue:add', room, peerId, id, url: watchUrlFor(videoId), title: cleanText(raw.title, LIMITS.title) || videoId } : null;
    }
    case 'queue:vote':
    case 'queue:remove': {
      const id = cleanId(raw.id);
      return id ? { t: raw.t, room, peerId, id } : null;
    }
    default:
      return null;
  }
}

/** The hub's message as a member reads it. Treat the hub (any member of the room can claim to be it) as untrusted. */
export function parseServerMessage(raw: unknown): ServerMessage | null {
  if (!isObj(raw) || typeof raw.t !== 'string') return null;
  switch (raw.t) {
    case 'pong': {
      const ts = cleanTimestamp(raw.ts);
      return ts === null ? null : { t: 'pong', ts };
    }
    case 'error':
      return { t: 'error', code: cleanText(raw.code, 40) || 'error', message: cleanText(raw.message, 200) || 'Something went wrong.' };
    default:
      break;
  }
  const room = cleanRoom(raw.room);
  if (!room) return null;
  switch (raw.t) {
    case 'state':
      return {
        t: 'state',
        room,
        peers: cleanPeers(raw.peers),
        queue: cleanQueue(raw.queue),
        chat: cleanChat(raw.chat),
        media: cleanSnapshot(raw.media),
      };
    case 'media': {
      const media = cleanSnapshot(raw.media);
      return media ? { t: 'media', room, from: cleanId(raw.from), media } : null;
    }
    case 'chat': {
      const message = cleanChatMessage(raw.message);
      return message ? { t: 'chat', room, message } : null;
    }
    case 'reaction': {
      const reaction = cleanReaction(raw.reaction);
      return reaction ? { t: 'reaction', room, reaction } : null;
    }
    case 'queue':
      return { t: 'queue', room, items: cleanQueue(raw.items) };
    case 'presence':
      return { t: 'presence', room, peers: cleanPeers(raw.peers) };
    default:
      return null;
  }
}

// ── the room's wire format ───────────────────────────────────────────────────

/** UTF-8 size of the JSON form of `v` — what a payload cap is measured against. `Infinity` if it can't be serialised. */
export function jsonBytes(v: unknown): number {
  try {
    const json = JSON.stringify(v);
    if (json === undefined) return Number.POSITIVE_INFINITY;
    return typeof TextEncoder === 'undefined' ? json.length * 3 : new TextEncoder().encode(json).length;
  } catch {
    return Number.POSITIVE_INFINITY;
  }
}

/** `c` events (member → hub): `{ from: <client id>, msg: ClientMessage }`. */
export function parseClientEnvelope(raw: unknown): { from: string; msg: ClientMessage } | null {
  if (!isObj(raw)) return null;
  const from = cleanId(raw.from);
  const msg = parseClientMessage(raw.msg);
  return from && msg ? { from, msg } : null;
}

/** `s` events (hub → members): `{ to?: <client id>, except?: <client id>, msg: ServerMessage }`. */
export function parseServerEnvelope(raw: unknown): { to: string | null; except: string | null; msg: ServerMessage } | null {
  if (!isObj(raw)) return null;
  const msg = parseServerMessage(raw.msg);
  return msg ? { to: cleanId(raw.to), except: cleanId(raw.except), msg } : null;
}

/** One Presence entry. Anything that doesn't fit is dropped — a member can put whatever it likes in its own entry. */
export function parsePresenceMeta(raw: unknown): PresenceMeta | null {
  if (!isObj(raw) || raw.v !== 1) return null;
  const seq = cleanTimestamp(raw.seq);
  if (seq === null) return null;
  return { v: 1, seq, hub: raw.hub === true, peers: cleanPeers(raw.peers) };
}

/** Service worker → party host. */
export function parseHostCommand(raw: unknown): HostCommand | null {
  if (!isObj(raw) || typeof raw.type !== 'string' || !raw.type.startsWith('vibeparty-host:')) return null;
  const tabId = cleanTabId(raw.tabId);
  switch (raw.type) {
    case 'vibeparty-host:status':
    case 'vibeparty-host:retry':
    case 'vibeparty-host:ping':
    case 'vibeparty-host:identity':
      return { type: raw.type };
    case 'vibeparty-host:content':
      return tabId === null ? null : { type: raw.type, tabId, message: raw.message };
    case 'vibeparty-host:tab-closed':
    case 'vibeparty-host:tab-status':
      return tabId === null ? null : { type: raw.type, tabId };
    case 'vibeparty-host:join-tab':
    case 'vibeparty-host:expect-tab': {
      const room = cleanRoom(raw.room);
      const intent = cleanIntent(raw.intent);
      return tabId === null || !room ? null : { type: raw.type, tabId, room, ...(intent ? { intent } : null) };
    }
    default:
      return null;
  }
}
