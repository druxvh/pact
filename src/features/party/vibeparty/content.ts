/**
 * Runs on youtube.com. Connects four things: the panel (overlay), the "Watch together" button, the player (sync
 * engine) and the party host that owns the party. It holds almost no party state itself — the host does, which
 * is what lets a full-page navigation (playing a queued video) pick up exactly where it left off: a fresh
 * content script says hello and the host hands the party straight back.
 *
 * Starting a party is one click on the button (or the panel): a room code is made here, the invite is copied
 * while the click's permission to use the clipboard is still valid, the tab joins, and the video's current position
 * is put into the room. Invites come back in through the address bar — `…#pact=<code>` — and are only ever
 * *offered*: a link is untrusted input, so nothing joins without a click.
 *
 * Who you are: the signed-in pact account. This script never says so — it only reads the account's published identity
 * (chrome.storage.local) to decide what to offer (the form, or the way to sign in) and to show "you'll appear as"; the party
 * host, which holds the real session, is what joins you, and refuses when nobody is signed in. A party can also be started from
 * the toolbar popup or from pact's page: the host then tells this tab (`joined` with an `intent`) to show its panel.
 */
import { browser } from 'wxt/browser';
import type { ContentScriptContext } from 'wxt/utils/content-script-context';
import { generateRoomCode } from '../roomCode.ts';
import { parseStoredIdentity } from './identity.ts';
import { readInviteCode, withoutInvite } from './invite.ts';
import { type OverlayPrefs, VibePartyOverlay } from './overlay.ts';
import {
  type BackgroundToContent,
  type ContentToBackground,
  type Identity,
  type MediaSnapshot,
  parseYouTubeId,
  VIBEPARTY_IDENTITY_KEY,
  VIBEPARTY_PREFS_KEY,
  watchUrlFor,
} from './protocol.ts';
import { makeIdentity } from './sanitize.ts';
import { getYouTubeVideoId, SyncEngine } from './sync-engine.ts';
import { fetchTitle } from './title.ts';
import { WatchTogetherButton } from './watch-button.ts';

const PING_MS = 20_000;

const currentTitle = () =>
  document.title
    .replace(/^\(\d+\)\s*/, '')
    .replace(/\s*-\s*YouTube$/, '')
    .trim();

/** The published identity → what the panel shows (never trusted for joining: the host decides). */
function readIdentity(raw: unknown): Identity | null {
  const stored = parseStoredIdentity(raw);
  return stored ? makeIdentity(stored.name, stored.username, stored.avatar) : null;
}

function readPrefs(raw: unknown): OverlayPrefs {
  const p = (typeof raw === 'object' && raw !== null ? raw : {}) as Partial<OverlayPrefs>;
  return { collapsed: p.collapsed === true, autoFollow: p.autoFollow === true };
}

/** Seams for the dev harness (dev/vibeparty-harness.html) and tests; the extension passes nothing. */
export type ContentHooks = {
  getVideoId?(): string | null;
  navigate?(videoId: string): void;
  /** The address bar (the invite link). */
  getHref?(): string;
  /** Rewrite the address bar without navigating (to drop the invite code once read). */
  replaceHref?(href: string): void;
  isWatchPage?(): boolean;
};

export function initVibeParty(ctx?: ContentScriptContext, hooks: ContentHooks = {}): void {
  const videoId = hooks.getVideoId ?? getYouTubeVideoId;
  const navigate = hooks.navigate ?? ((id: string) => location.assign(watchUrlFor(id)));
  const getHref = hooks.getHref ?? (() => location.href);
  const replaceHref =
    hooks.replaceHref ??
    ((href: string) => {
      try {
        history.replaceState(history.state, '', href);
      } catch {
        /* the page owns its history; leaving the code in the address bar is harmless */
      }
    });
  const isWatchPage = hooks.isWatchPage ?? (() => location.pathname === '/watch' && videoId() !== null);
  let joinedRoom: string | null = null;
  /** A party this tab just created: once joined, the video's position goes into the room. */
  let startedRoom: string | null = null;
  let startedAt = 0;
  let people = 0;
  /** An invite offered before we knew which party this tab is in (the host's answer to our hello comes a moment later). */
  let earlyInvite: string | null = null;
  /** The signed-in account, as published by pact (null = signed out, or pact hasn't published it yet). Only decides what the panel offers. */
  let identity: Identity | null = null;
  let roomVideoId: string | null = null;
  let prefs: OverlayPrefs = { collapsed: false, autoFollow: false };
  let pingTimer: ReturnType<typeof setInterval> | undefined;
  let dead = false;

  const send = (message: ContentToBackground) => {
    if (dead) return;
    if (message.type === 'vibeparty:join') earlyInvite = null; // they chose a party themselves
    try {
      void browser.runtime.sendMessage(message).catch(() => {});
    } catch {
      dead = true; // "Extension context invalidated" — the extension was reloaded under us
    }
  };

  const goTo = (id: string) => {
    if (videoId() !== id) navigate(id);
  };

  const setIdentity = (next: Identity | null) => {
    identity = next;
    overlay.setIdentity(next);
  };

  /** One click: new room, invite on the clipboard (while the click's permission lasts), join. */
  const startParty = () => {
    if (joinedRoom) {
      overlay.reveal();
      return;
    }
    if (identity === null) {
      overlay.openJoin(); // a party needs the account: the panel offers the way to sign in
      return;
    }
    if (startedRoom && Date.now() - startedAt < 4_000) return; // a double click: one party is already on its way
    const room = generateRoomCode();
    startedRoom = room;
    startedAt = Date.now();
    void overlay.copyInvite(room); // first: the clipboard needs the user gesture this call is still inside
    send({ type: 'vibeparty:join', room });
  };

  /** The party is over for this tab (we left, the host ended it, or the account signed out). */
  const partyEnded = () => {
    joinedRoom = null;
    startedRoom = null;
    roomVideoId = null;
    people = 0;
    engine.setActive(false);
    stopPing();
    overlay.setRoom(null);
    syncButton();
  };

  const syncButton = () => button.setState({ inParty: joinedRoom !== null, people });

  const overlay = new VibePartyOverlay({
    onJoin: (room) => send({ type: 'vibeparty:join', room }),
    onStart: () => startParty(),
    onRetry: () => send({ type: 'vibeparty:retry' }),
    onOpenPact: (room) => send(room ? { type: 'vibeparty:open-pact', room } : { type: 'vibeparty:open-pact' }),
    onLeave: () => send({ type: 'vibeparty:leave' }),
    onChat: (text) => send({ type: 'vibeparty:chat', text }),
    onReaction: (emoji, messageId) => send({ type: 'vibeparty:reaction', emoji, messageId }),
    onQueueAdd: async (input) => {
      const id = parseYouTubeId(input);
      if (!id) return 'That doesn’t look like a YouTube link.';
      const title = (await fetchTitle(id)) ?? id;
      send({ type: 'vibeparty:queue:add', url: watchUrlFor(id), title });
      return null;
    },
    onQueueAddCurrent: async () => {
      const id = videoId();
      if (!id) return 'Open a video first.';
      const title = currentTitle() || (await fetchTitle(id)) || id;
      send({ type: 'vibeparty:queue:add', url: watchUrlFor(id), title });
      return null;
    },
    onQueueVote: (id) => send({ type: 'vibeparty:queue:vote', id }),
    onQueueRemove: (id) => send({ type: 'vibeparty:queue:remove', id }),
    onQueuePlay: goTo,
    onFollow: goTo,
    onPrefsChange: (next) => {
      prefs = next;
      void browser.storage.local.set({ [VIBEPARTY_PREFS_KEY]: next }).catch(() => {});
    },
  });

  const engine = new SyncEngine({
    getVideoId: videoId,
    onLocalEvent: (e) => {
      if (e.ev === 'play') overlay.clearNotice('blocked');
      overlay.clearNotice('mismatch'); // the viewer is steering now
      send({ type: 'vibeparty:media', ev: e.ev, mediaTime: e.mediaTime, playing: e.playing, videoId: e.videoId });
    },
    onVideoMismatch: (videoId) => {
      if (prefs.autoFollow) goTo(videoId);
      else overlay.setNotice({ kind: 'mismatch', videoId });
    },
    onAdChange: (showing) => (showing ? overlay.setNotice({ kind: 'ad' }) : overlay.clearNotice('ad')),
    onNeedResync: () => send({ type: 'vibeparty:resync' }),
    onPlayBlocked: () => overlay.setNotice({ kind: 'blocked' }),
  });

  const applyMedia = (media: MediaSnapshot) => {
    roomVideoId = media.videoId;
    const local = videoId();
    // The queue moved on: everyone goes to the next video, no questions asked.
    if (media.reason === 'advance' && media.videoId && media.videoId !== local) {
      goTo(media.videoId);
      return;
    }
    if (!media.videoId || media.videoId === local) overlay.clearNotice('mismatch');
    engine.applyRemote({ playing: media.playing, mediaTime: media.mediaTime, videoId: media.videoId });
  };

  const onMessage = (message: unknown, _sender: unknown, sendResponse: (response?: unknown) => void) => {
    const msg = message as BackgroundToContent | null;
    if (!msg || typeof msg.type !== 'string' || !msg.type.startsWith('vibeparty:')) return;

    switch (msg.type) {
      case 'vibeparty:probe':
        sendResponse({ ok: true });
        return;
      case 'vibeparty:joined': {
        joinedRoom = msg.state.room;
        people = msg.state.peers.length;
        overlay.setSelf(msg.selfId);
        overlay.setRoom(msg.state.room);
        overlay.setLink(msg);
        overlay.setPresence(msg.state.peers);
        overlay.resetChat(msg.state.chat);
        overlay.setQueue(msg.state.queue);
        overlay.setCurrentVideo(videoId());
        engine.setActive(true);
        if (startedRoom === msg.state.room || msg.intent === 'start') {
          // We made this party (here, or from the toolbar popup): the room starts where our player is, and the panel opens.
          startedRoom = null;
          const here = engine.currentState();
          if (here) send({ type: 'vibeparty:media', ev: here.ev, mediaTime: here.mediaTime, playing: here.playing, videoId: here.videoId });
          overlay.reveal();
        } else if (msg.state.media) {
          applyMedia(msg.state.media);
        }
        if (msg.intent) overlay.reveal(); // someone asked for this tab to join (popup, pact's page): show it
        if (earlyInvite) overlay.setInvite(earlyInvite); // we were in another party all along: ask before leaving it
        earlyInvite = null;
        syncButton();
        startPing();
        return;
      }
      case 'vibeparty:left':
        partyEnded();
        return;
      case 'vibeparty:reveal':
        if (joinedRoom) overlay.reveal();
        else overlay.openJoin();
        return;
      case 'vibeparty:media':
        if (joinedRoom) applyMedia(msg.media);
        return;
      case 'vibeparty:chat':
        overlay.pushChat(msg.message);
        return;
      case 'vibeparty:reaction':
        overlay.spawnReaction(msg.reaction);
        return;
      case 'vibeparty:queue':
        overlay.setQueue(msg.items);
        return;
      case 'vibeparty:presence':
        people = msg.peers.length;
        overlay.setPresence(msg.peers);
        syncButton();
        return;
      case 'vibeparty:status':
        overlay.setLink(msg);
        return;
      case 'vibeparty:error':
        startedRoom = null; // e.g. "that room is full": the next click may try again
        if (msg.code === 'signed-out') {
          // The host says nobody is signed in (whatever was published is stale): offer the way to sign in, and drop a party we think we're in.
          setIdentity(null);
          if (joinedRoom) partyEnded();
          overlay.setSignInReason(msg.message);
          overlay.openJoin();
          return;
        }
        if (!joinedRoom) overlay.openJoin(); // with no panel open there would be nowhere to read it
        overlay.flash('error', msg.message);
        return;
      default:
        return;
    }
  };

  const startPing = () => {
    if (pingTimer) return;
    pingTimer = setInterval(() => {
      if (joinedRoom) send({ type: 'vibeparty:ping', room: joinedRoom });
    }, PING_MS);
  };
  const stopPing = () => {
    clearInterval(pingTimer);
    pingTimer = undefined;
  };

  /** An invite link (`…#pact=<code>`): take the code out of the address bar and offer it — never join on our own. */
  const checkInvite = () => {
    const code = readInviteCode(getHref());
    if (!code) return;
    replaceHref(withoutInvite(getHref())); // a room code is a password: don't leave it in history
    if (code === joinedRoom) return;
    if (!joinedRoom) earlyInvite = code;
    overlay.setInvite(code);
  };

  // YouTube is a single-page app: moving between videos doesn't reload this script.
  const onNavigate = () => {
    const id = videoId();
    overlay.setCurrentVideo(id);
    overlay.setStartable(id !== null);
    if (roomVideoId && id === roomVideoId) overlay.clearNotice('mismatch');
    button.refresh();
    checkInvite();
  };

  const button = new WatchTogetherButton({ onClick: () => startParty(), isWatchPage });

  // pact's pages publish who is signed in (and remove it on sign-out): follow it, so signing in elsewhere unlocks this panel.
  const onStorage = (changes: Record<string, { newValue?: unknown }>, area: string) => {
    if (area === 'local' && VIBEPARTY_IDENTITY_KEY in changes) setIdentity(readIdentity(changes[VIBEPARTY_IDENTITY_KEY]?.newValue));
  };

  browser.runtime.onMessage.addListener(onMessage);
  browser.storage.onChanged.addListener(onStorage);
  overlay.mount();
  overlay.setCurrentVideo(videoId());
  overlay.setStartable(videoId() !== null);
  button.mount();
  document.addEventListener('yt-navigate-finish', onNavigate);
  window.addEventListener('hashchange', checkInvite); // an invite for the video already open here changes nothing but the fragment
  checkInvite();

  void browser.storage.local
    .get([VIBEPARTY_PREFS_KEY, VIBEPARTY_IDENTITY_KEY])
    .then((stored) => {
      prefs = readPrefs(stored[VIBEPARTY_PREFS_KEY]);
      overlay.setPrefs(prefs);
      setIdentity(readIdentity(stored[VIBEPARTY_IDENTITY_KEY]));
    })
    .catch(() => {});

  // Tell the background we exist. If this tab is already in a party (we just navigated), it hands the party back.
  send({ type: 'vibeparty:hello' });

  ctx?.onInvalidated(() => {
    dead = true;
    browser.runtime.onMessage.removeListener(onMessage);
    browser.storage.onChanged.removeListener(onStorage);
    document.removeEventListener('yt-navigate-finish', onNavigate);
    window.removeEventListener('hashchange', checkInvite);
    stopPing();
    engine.dispose();
    button.unmount();
    overlay.unmount();
  });
}
