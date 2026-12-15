import { describe, expect, it } from 'vitest';
import { LIMITS, parseYouTubeId, watchUrlFor } from './protocol';
import {
  cleanAvatar,
  cleanChatMessage,
  cleanEmoji,
  cleanIdentity,
  cleanName,
  cleanPeers,
  cleanRoom,
  cleanText,
  cleanUsername,
  jsonBytes,
  parseAppMessage,
  parseClientEnvelope,
  parseClientMessage,
  parseContentMessage,
  parseHostCommand,
  parsePresenceMeta,
  parseServerEnvelope,
  parseServerMessage,
} from './sanitize';

// Invisible characters are built from code points so this source never contains them literally.
const NUL = String.fromCodePoint(0x00);
const ZWSP = String.fromCodePoint(0x200b);
const RLO = String.fromCodePoint(0x202e); // right-to-left override
const ZWJ = String.fromCodePoint(0x200d);

const VID = 'dQw4w9WgXcQ';

describe('text cleaning', () => {
  it('strips control, zero-width and bidi-override characters and collapses whitespace', () => {
    expect(cleanText(`  hi${NUL} there${ZWSP}${RLO}  you\n\n ok `, 100)).toBe('hi there you ok');
    expect(cleanName(`${RLO}evilcorp`)).toBe('evilcorp'); // a bidi override can make a name lie about itself
  });

  it('truncates by code point so an emoji is never cut in half', () => {
    const out = cleanText(`${'a'.repeat(LIMITS.name - 1)}🔥🔥🔥`, LIMITS.name);
    expect(Array.from(out)).toHaveLength(LIMITS.name);
    expect(out.endsWith('🔥')).toBe(true);
    expect(out).not.toMatch(/[\ud800-\udbff](?![\udc00-\udfff])/); // no lone high surrogate
  });

  it('a display name is never cut shorter than the account’s own limit (40), and there is no "guest" any more', () => {
    expect(LIMITS.name).toBe(40);
    expect(cleanName('x'.repeat(40))).toBe('x'.repeat(40));
    expect(cleanName('   ')).toBe('Someone');
    expect(cleanName(42)).toBe('Someone');
    expect(cleanText({}, 10)).toBe('');
  });
});

describe('room codes & emoji', () => {
  it('normalises codes and rejects junk', () => {
    expect(cleanRoom('  Amber Lofi K7Q2X9DM ')).toBe('amber-lofi-k7q2x9dm');
    expect(cleanRoom('ab')).toBeNull();
    expect(cleanRoom('<script>')).toBe('script'); // brackets stripped, still a valid (harmless) slug
    expect(cleanRoom(null)).toBeNull();
  });

  it('accepts real emoji (incl. skin tones, ZWJ sequences, variation selectors) and nothing else', () => {
    for (const ok of ['🔥', '❤️', '👍🏽', `👨${ZWJ}👩${ZWJ}👧`, '🫡']) expect(cleanEmoji(ok)).toBe(ok);
    for (const bad of ['', 'a', '<b>', '🔥a', '🔥'.repeat(10), 5, null]) expect(cleanEmoji(bad)).toBeNull();
  });
});

describe('YouTube ids', () => {
  it.each([
    [`https://www.youtube.com/watch?v=${VID}`, VID],
    [`https://www.youtube.com/watch?v=${VID}&t=42s&list=PL123`, VID],
    [`https://youtu.be/${VID}?si=abc`, VID],
    [`https://m.youtube.com/watch?v=${VID}`, VID],
    [`https://music.youtube.com/watch?v=${VID}`, VID],
    [`https://www.youtube.com/shorts/${VID}`, VID],
    [`https://www.youtube.com/embed/${VID}`, VID],
    [`https://www.youtube.com/live/${VID}?feature=share`, VID],
    [VID, VID],
  ])('parses %s', (input, expected) => {
    expect(parseYouTubeId(input)).toBe(expected);
  });

  it.each([
    'https://evil.com/watch?v=dQw4w9WgXcQ',
    'https://youtube.com.evil.com/watch?v=dQw4w9WgXcQ',
    'javascript:alert(1)',
    'https://www.youtube.com/watch?v=short',
    'https://www.youtube.com/watch?v=dQw4w9WgXcQx', // 12 characters
    'not a url',
    '',
  ])('rejects %s', (input) => {
    expect(parseYouTubeId(input)).toBeNull();
  });
});

describe('content-script messages', () => {
  it('accepts well-formed messages and cleans their fields', () => {
    // who you are is never part of a join: a tab can't say it (the host knows the account)
    expect(parseContentMessage({ type: 'vibeparty:join', room: 'Friday Vibes', name: '  Sam ', username: 'sam', avatar: 'x' })).toEqual({
      type: 'vibeparty:join',
      room: 'friday-vibes',
    });
    expect(parseContentMessage({ type: 'vibeparty:ping', room: 'Friday Vibes', name: 'Sam' })).toEqual({ type: 'vibeparty:ping', room: 'friday-vibes' });
    expect(parseContentMessage({ type: 'vibeparty:media', ev: 'seek', mediaTime: 12.5, playing: true, videoId: VID })).toEqual({
      type: 'vibeparty:media',
      ev: 'seek',
      mediaTime: 12.5,
      playing: true,
      videoId: VID,
    });
    expect(parseContentMessage({ type: 'vibeparty:chat', text: '  hello\u0000  world ' })).toEqual({ type: 'vibeparty:chat', text: 'hello world' });
  });

  it('canonicalises queue URLs and refuses anything that is not a YouTube video', () => {
    const ok = parseContentMessage({ type: 'vibeparty:queue:add', url: `https://youtu.be/${VID}?si=tracking`, title: ' Song ' });
    expect(ok).toEqual({ type: 'vibeparty:queue:add', url: watchUrlFor(VID), title: 'Song' });
    for (const url of ['javascript:alert(1)', 'https://evil.com/x', 'data:text/html,hi', 42]) {
      expect(parseContentMessage({ type: 'vibeparty:queue:add', url, title: 'x' })).toBeNull();
    }
  });

  it('rejects malformed, hostile or unknown messages without throwing', () => {
    const bad: unknown[] = [
      null,
      'string',
      [],
      {},
      { type: 5 },
      { type: 'vibeparty:nope' },
      { type: 'vibeparty:join', room: '!!', name: 'x' },
      { type: 'vibeparty:media', ev: 'state', mediaTime: 1, playing: true, videoId: null }, // the dead heartbeat event
      { type: 'vibeparty:media', ev: 'play', mediaTime: Number.NaN, playing: true, videoId: null },
      { type: 'vibeparty:media', ev: 'play', mediaTime: -1, playing: true, videoId: null },
      { type: 'vibeparty:media', ev: 'play', mediaTime: 1e12, playing: true, videoId: null },
      { type: 'vibeparty:chat', text: '   ' },
      { type: 'vibeparty:reaction', emoji: '<img src=x onerror=1>', messageId: null },
      { type: 'vibeparty:queue:vote', id: '../../etc' },
    ];
    for (const m of bad) expect(parseContentMessage(m)).toBeNull();
  });

  it('drops an invalid videoId rather than forwarding it', () => {
    const m = parseContentMessage({ type: 'vibeparty:media', ev: 'play', mediaTime: 1, playing: true, videoId: 'x'.repeat(40) });
    expect(m).toMatchObject({ videoId: null });
  });

  it('parses app messages', () => {
    expect(parseAppMessage({ type: 'vibeparty:app-status' })).toEqual({ type: 'vibeparty:app-status' });
    expect(parseAppMessage({ type: 'vibeparty:open', room: 'amber-lofi-k7q2x9dm', name: 'A' })).toEqual({
      type: 'vibeparty:open',
      room: 'amber-lofi-k7q2x9dm',
    });
    expect(parseAppMessage({ type: 'vibeparty:open', room: '', name: 'A' })).toBeNull();
    expect(parseAppMessage({ type: 'vibeparty:join', room: 'abcd' })).toBeNull();
  });

  it('parses the popup’s messages: a real tab id is required, an intent is one of two words', () => {
    expect(parseAppMessage({ type: 'vibeparty:open', room: 'friday-vibes', tabId: 7, intent: 'start' })).toEqual({
      type: 'vibeparty:open',
      room: 'friday-vibes',
      tabId: 7,
      intent: 'start',
    });
    expect(parseAppMessage({ type: 'vibeparty:open', room: 'friday-vibes', intent: 'whatever' })).toEqual({ type: 'vibeparty:open', room: 'friday-vibes' });
    for (const tabId of [-1, 1.5, '7', null, Number.NaN]) expect(parseAppMessage({ type: 'vibeparty:open', room: 'friday-vibes', tabId })).toBeNull(); // present but wrong: not "no tab"
    for (const type of ['vibeparty:tab-status', 'vibeparty:tab-reveal', 'vibeparty:tab-leave'] as const) {
      expect(parseAppMessage({ type, tabId: 4 })).toEqual({ type, tabId: 4 });
      expect(parseAppMessage({ type })).toBeNull();
      expect(parseAppMessage({ type, tabId: '4' })).toBeNull();
    }
  });

  it('open-pact may carry the room to fill in on pact’s page — a malformed one is simply dropped', () => {
    expect(parseContentMessage({ type: 'vibeparty:open-pact', room: 'Friday Vibes' })).toEqual({ type: 'vibeparty:open-pact', room: 'friday-vibes' });
    expect(parseContentMessage({ type: 'vibeparty:open-pact', room: '!!' })).toEqual({ type: 'vibeparty:open-pact' });
  });
});

describe('hub messages (untrusted)', () => {
  const peer = { id: 'peer-1', name: 'Alex' };

  it('rebuilds queue URLs from the video id and drops invalid items', () => {
    const msg = parseServerMessage({
      t: 'queue',
      room: 'friday-vibes',
      items: [
        { id: 'q1', videoId: VID, url: 'https://evil.example/phish', title: 'Good', addedBy: 'p', addedByName: 'A', voters: ['p', 'p', 'q'], createdAt: 5 },
        { id: 'q2', videoId: 'bad', url: 'x', title: 't', addedBy: 'p', addedByName: 'A', voters: [], createdAt: 5 },
        { id: 'q1', videoId: VID, title: 'dup id', addedBy: 'p', createdAt: 6 },
        'garbage',
      ],
    });
    expect(msg).toEqual({
      t: 'queue',
      room: 'friday-vibes',
      items: [{ id: 'q1', videoId: VID, url: watchUrlFor(VID), title: 'Good', addedBy: 'p', addedByName: 'A', voters: ['p', 'q'], createdAt: 5 }],
    });
  });

  it('cleans chat text and rejects empty/invalid messages', () => {
    const ok = parseServerMessage({ t: 'chat', room: 'friday-vibes', message: { id: 'm1', peerId: 'p', name: `${RLO}Bob`, text: 'hi\u0000!', at: 1 } });
    expect(ok).toEqual({ t: 'chat', room: 'friday-vibes', message: { id: 'm1', peerId: 'p', name: 'Bob', text: 'hi !', at: 1 } });
    expect(parseServerMessage({ t: 'chat', room: 'friday-vibes', message: { id: 'm1', peerId: 'p', text: '', at: 1 } })).toBeNull();
    expect(parseServerMessage({ t: 'chat', room: 'nope!', message: {} })).toBeNull();
  });

  it('validates state, presence caps and media snapshots', () => {
    const state = parseServerMessage({
      t: 'state',
      room: 'friday-vibes',
      peers: [peer, peer, { id: 'bad id!', name: 'x' }, ...Array.from({ length: 200 }, (_, i) => ({ id: `p${i}`, name: `n${i}` }))],
      queue: [],
      chat: [],
      media: { playing: true, mediaTime: 12, videoId: VID, controllerPeerId: 'peer-1', reason: 'advance' },
    });
    expect(state?.t).toBe('state');
    if (state?.t === 'state') {
      expect(state.peers.length).toBe(LIMITS.peersPerRoom);
      expect(new Set(state.peers.map((p) => p.id)).size).toBe(state.peers.length); // de-duplicated
      expect(state.media).toEqual({ playing: true, mediaTime: 12, videoId: VID, controllerPeerId: 'peer-1', reason: 'advance' });
    }
    expect(parseServerMessage({ t: 'media', room: 'friday-vibes', from: null, media: { playing: 'yes', mediaTime: 1 } })).toBeNull();
    expect(parseServerMessage({ t: 'media', room: 'friday-vibes', from: null, media: { playing: true, mediaTime: Number.POSITIVE_INFINITY } })).toBeNull();
  });

  it('handles pong/error and unknown types', () => {
    expect(parseServerMessage({ t: 'pong', ts: 123 })).toEqual({ t: 'pong', ts: 123 });
    expect(parseServerMessage({ t: 'pong' })).toBeNull();
    expect(parseServerMessage({ t: 'error', code: 'room_full', message: 'Full' })).toEqual({ t: 'error', code: 'room_full', message: 'Full' });
    expect(parseServerMessage({ t: 'hax' })).toBeNull();
    expect(parseServerMessage('{"t":"pong"}')).toBeNull();
  });

  it('client messages (as seen by the hub) are validated too', () => {
    expect(parseClientMessage({ t: 'ping', ts: 5 })).toEqual({ t: 'ping', ts: 5 });
    expect(parseClientMessage({ t: 'join', room: 'friday-vibes', peerId: 'abc-123', name: 'Z' })).toMatchObject({ t: 'join' });
    expect(parseClientMessage({ t: 'join', room: 'friday-vibes', peerId: 'has space', name: 'Z' })).toBeNull();
    expect(parseClientMessage({ t: 'queue:add', room: 'friday-vibes', peerId: 'p', id: 'i', url: 'javascript:1', title: 't' })).toBeNull();
    expect(parseClientMessage({ t: 'chat', room: 'friday-vibes', peerId: 'p', id: 'i', text: 'hey', at: 1 })).toMatchObject({ t: 'chat', text: 'hey' });
  });
});

describe('the room’s wire format', () => {
  it('reads a client envelope, and nothing that is not one', () => {
    const msg = { t: 'chat', room: 'friday-vibes', peerId: 'p-1', id: 'i-1', text: 'hey', at: 1 };
    expect(parseClientEnvelope({ from: 'client-a', msg })).toEqual({ from: 'client-a', msg });
    expect(parseClientEnvelope({ from: 'client-a', msg: { t: 'ping', ts: 7 } })).toEqual({ from: 'client-a', msg: { t: 'ping', ts: 7 } });
    for (const bad of [
      null,
      'x',
      5,
      [],
      {},
      { from: 'client-a' },
      { msg },
      { from: 'has space', msg },
      { from: 'x'.repeat(65), msg },
      { from: 'client-a', msg: { t: 'chat' } },
    ]) {
      expect(parseClientEnvelope(bad)).toBeNull();
    }
  });

  it('reads a server envelope with optional addressing', () => {
    const msg = { t: 'pong', ts: 9 };
    expect(parseServerEnvelope({ msg })).toEqual({ to: null, except: null, msg });
    expect(parseServerEnvelope({ to: 'client-a', except: 'client-b', msg })).toEqual({ to: 'client-a', except: 'client-b', msg });
    expect(parseServerEnvelope({ to: { evil: 1 }, msg })).toEqual({ to: null, except: null, msg }); // bad addressing is ignored, not obeyed
    for (const bad of [null, 'x', {}, { msg: { t: 'nope' } }, { msg: { t: 'media', room: '!!', media: {} } }]) expect(parseServerEnvelope(bad)).toBeNull();
  });

  it('cleans a Presence entry: peers are sanitised, the hub flag must be literally true, anything else is dropped', () => {
    expect(
      parsePresenceMeta({
        v: 1,
        seq: 5,
        hub: true,
        peers: [
          { id: 'p-1', name: `${RLO}Sam` },
          { id: 'bad id', name: 'x' },
          { id: 'p-1', name: 'dup' },
        ],
      }),
    ).toEqual({
      v: 1,
      seq: 5,
      hub: true,
      peers: [{ id: 'p-1', name: 'Sam' }],
    });
    expect(parsePresenceMeta({ v: 1, seq: 5, hub: 'yes', peers: 'nope' })).toEqual({ v: 1, seq: 5, hub: false, peers: [] });
    for (const bad of [null, 'x', {}, { v: 2, seq: 1, peers: [] }, { v: 1, seq: -1 }, { v: 1, seq: Number.NaN }, { v: 1 }])
      expect(parsePresenceMeta(bad)).toBeNull();
  });

  it('measures payloads in UTF-8 bytes, and treats the unmeasurable as too big', () => {
    expect(jsonBytes('ab')).toBe(4);
    expect(jsonBytes('🔥')).toBe(6); // 4 bytes + quotes
    const cyclic: Record<string, unknown> = {};
    cyclic.self = cyclic;
    expect(jsonBytes(cyclic)).toBe(Number.POSITIVE_INFINITY);
    expect(jsonBytes(undefined)).toBe(Number.POSITIVE_INFINITY);
  });

  it('parses the service worker’s commands to the host, rejecting anything malformed', () => {
    expect(parseHostCommand({ type: 'vibeparty-host:status' })).toEqual({ type: 'vibeparty-host:status' });
    expect(parseHostCommand({ type: 'vibeparty-host:content', tabId: 3, message: { type: 'vibeparty:hello' } })).toEqual({
      type: 'vibeparty-host:content',
      tabId: 3,
      message: { type: 'vibeparty:hello' },
    });
    expect(parseHostCommand({ type: 'vibeparty-host:join-tab', tabId: 3, room: 'Friday Vibes', name: ' Zed ' })).toEqual({
      type: 'vibeparty-host:join-tab',
      tabId: 3,
      room: 'friday-vibes',
    });
    expect(parseHostCommand({ type: 'vibeparty-host:expect-tab', tabId: 3, room: 'friday-vibes', intent: 'start' })).toMatchObject({ intent: 'start' });
    expect(parseHostCommand({ type: 'vibeparty-host:identity' })).toEqual({ type: 'vibeparty-host:identity' });
    expect(parseHostCommand({ type: 'vibeparty-host:tab-status', tabId: 3 })).toEqual({ type: 'vibeparty-host:tab-status', tabId: 3 });
    expect(parseHostCommand({ type: 'vibeparty-host:tab-status' })).toBeNull();
    for (const bad of [
      null,
      {},
      { type: 'vibeparty:hello' }, // content messages are not host commands
      { type: 'vibeparty-host:content', tabId: -1 },
      { type: 'vibeparty-host:content', tabId: 1.5 },
      { type: 'vibeparty-host:content', tabId: '3' },
      { type: 'vibeparty-host:join-tab', tabId: 3, room: '!!', name: 'x' },
      { type: 'vibeparty-host:nope' },
    ])
      expect(parseHostCommand(bad)).toBeNull();
  });

  it('accepts the new content / app messages', () => {
    expect(parseContentMessage({ type: 'vibeparty:retry' })).toEqual({ type: 'vibeparty:retry' });
    expect(parseContentMessage({ type: 'vibeparty:open-pact', extra: 1 })).toEqual({ type: 'vibeparty:open-pact' });
    expect(parseAppMessage({ type: 'vibeparty:retry' })).toEqual({ type: 'vibeparty:retry' });
  });
});

// ── who people are: name, @username, picture ─────────────────────────────────

const UID = '8c2f7b8e-1d2a-4c3b-9a41-5d6e7f8091a2';
const PATH = `${UID}/ab12cd34ef56ab12.webp`;

describe('profile pictures are PATHS in our own bucket — never addresses', () => {
  it('accepts exactly what the database allows in profiles.avatar_path: <user id>/<8–40 of a–z 0–9 _ ->.webp', () => {
    expect(cleanAvatar(PATH)).toBe(PATH);
    expect(cleanAvatar(`${UID}/abcdefgh.webp`)).toBe(`${UID}/abcdefgh.webp`);
    expect(cleanAvatar(`${UID}/${'a'.repeat(40)}.webp`)).not.toBeNull();
    expect(cleanAvatar(`${UID}/a_b-c_d-e1.webp`)).not.toBeNull();
  });

  it.each([
    ['an address (this is what would reveal every member’s IP address)', 'https://evil.example/pixel.gif'],
    ['a protocol-relative address', '//evil.example/p.webp'],
    ['an address that ends in a valid-looking path', `https://evil.example/${PATH}`],
    ['a path that climbs out of the folder', `${UID}/../../secret.webp`],
    ['a path into someone else’s bucket', `../other/${PATH}`],
    ['no folder', 'ab12cd34ef56ab12.webp'],
    ['a folder that is not a user id', 'someone/ab12cd34ef56ab12.webp'],
    ['an upper-case user id', `${UID.toUpperCase()}/ab12cd34ef56ab12.webp`],
    ['another extension', `${UID}/ab12cd34ef56ab12.gif`],
    ['a second extension', `${UID}/ab12cd34ef56ab12.webp.html`],
    ['a query string', `${PATH}?x=https://evil.example`],
    ['a fragment', `${PATH}#x`],
    ['percent-encoding', `${UID}/ab12%2e%2e.webp`],
    ['a nested folder', `${UID}/a/ab12cd34ef56ab12.webp`],
    ['a name that is too short', `${UID}/abc.webp`],
    ['a name that is too long', `${UID}/${'a'.repeat(41)}.webp`],
    ['a trailing newline', `${PATH}\n`],
    ['whitespace around it', ` ${PATH} `],
    ['a backslash', `${UID}\\ab12cd34ef56ab12.webp`],
    ['a data: URL', 'data:image/webp;base64,AAAA'],
    ['an empty string', ''],
  ])('refuses %s', (_why, value) => {
    expect(cleanAvatar(value)).toBeNull();
  });

  it('refuses anything that is not a string', () => {
    for (const v of [null, undefined, 0, 5, {}, [PATH], { toString: () => PATH }]) expect(cleanAvatar(v)).toBeNull();
  });
});

describe('@usernames', () => {
  it('are exactly what profiles.username allows: 3–20 of a–z, 0–9, underscore', () => {
    for (const ok of ['abc', 'alex_99', 'a'.repeat(20), 'user_ab12cd34']) expect(cleanUsername(ok)).toBe(ok);
    for (const bad of ['ab', 'a'.repeat(21), 'Alex', 'al ex', 'alex!', '@alex', 'alex\n', '', null, 5, 'éé_é']) expect(cleanUsername(bad)).toBeNull();
  });
});

describe('an identity from the wire', () => {
  it('keeps a valid name, @username and picture path — and only those fields', () => {
    expect(cleanIdentity({ name: '  Alex Rivera ', username: 'alex', avatar: PATH, email: 'a@b.c', url: 'https://x' })).toStrictEqual({
      name: 'Alex Rivera',
      username: 'alex',
      avatar: PATH,
    });
  });

  it('drops an invalid @username or picture instead of trusting it, and never leaves an empty field behind', () => {
    expect(cleanIdentity({ name: 'Sam', username: 'NOT VALID', avatar: 'https://evil.example/a.png' })).toStrictEqual({ name: 'Sam' });
    expect(cleanIdentity({ name: 'Sam', username: null, avatar: null })).toStrictEqual({ name: 'Sam' });
  });

  it('cleans the name like any other text, and falls back to the @username, then to "Someone" — never to "guest"', () => {
    expect(cleanIdentity({ name: `${RLO}Sam`, username: 'sam' }).name).toBe('Sam');
    expect(cleanIdentity({ name: '   ', username: 'sam' }).name).toBe('sam');
    expect(cleanIdentity({}).name).toBe('Someone');
    for (const junk of [null, 'x', 5, [], undefined]) expect(cleanIdentity(junk)).toStrictEqual({ name: 'Someone' });
  });

  it('peers carry it through Presence, a hub state and a join — a member can’t smuggle an address in', () => {
    const evil = { id: 'p-1', name: 'Mallory', username: 'mallory', avatar: 'https://evil.example/track.gif' };
    const good = { id: 'p-2', name: 'Alex', username: 'alex', avatar: PATH };
    expect(cleanPeers([evil, good])).toEqual([
      { id: 'p-1', name: 'Mallory', username: 'mallory' },
      { id: 'p-2', name: 'Alex', username: 'alex', avatar: PATH },
    ]);
    expect(parsePresenceMeta({ v: 1, seq: 1, hub: false, peers: [evil, good] })?.peers).toEqual(cleanPeers([evil, good]));
    expect(parseServerMessage({ t: 'presence', room: 'friday-vibes', peers: [evil, good] })).toMatchObject({ peers: cleanPeers([evil, good]) });
    expect(parseServerMessage({ t: 'state', room: 'friday-vibes', peers: [evil], queue: [], chat: [], media: null })).toMatchObject({
      peers: [{ id: 'p-1', name: 'Mallory', username: 'mallory' }],
    });
    expect(parseClientMessage({ t: 'join', room: 'friday-vibes', peerId: 'abc-123', ...evil })).toEqual({
      t: 'join',
      room: 'friday-vibes',
      peerId: 'abc-123',
      name: 'Mallory',
      username: 'mallory',
    });
    expect(parseClientMessage({ t: 'join', room: 'friday-vibes', peerId: 'abc-123', ...good })).toMatchObject({ name: 'Alex', username: 'alex', avatar: PATH });
  });

  it('chat messages carry the sender’s @username and picture path (so they still show after that person has left) — sanitised', () => {
    expect(cleanChatMessage({ id: 'm1', peerId: 'p', name: 'Alex', username: 'alex', avatar: PATH, text: 'hi', at: 1 })).toEqual({
      id: 'm1',
      peerId: 'p',
      name: 'Alex',
      username: 'alex',
      avatar: PATH,
      text: 'hi',
      at: 1,
    });
    expect(cleanChatMessage({ id: 'm1', peerId: 'p', name: 'Alex', avatar: '//evil.example/x.webp', text: 'hi', at: 1 })).toEqual({
      id: 'm1',
      peerId: 'p',
      name: 'Alex',
      text: 'hi',
      at: 1,
    });
  });
});
