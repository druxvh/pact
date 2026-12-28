import { create, type StoreApi, type UseBoundStore } from 'zustand';
import { connectivity } from '@/lib/offline';
import { visiblePoll } from '@/lib/visiblePoll';
import type { CommunityApi, TypingChannel } from './api';
import { describeError } from './mapping';
import { channelKey, communityKey, communityLink, describeMessage, mentionKey, mentionsUser, type NotificationSink, noopSink } from './notifications';
import { isMuted, type PrefsStore, useCommunityPrefs } from './prefs';
import {
  type ActivityEvent,
  type Attachment,
  type Channel,
  type Community,
  CommunityError,
  type CommunityEvent,
  type CommunityMessage,
  type Member,
  type Profile,
  type Reaction,
} from './types';
import { TYPING_ANNOUNCE_MS, TYPING_TTL_MS, type TypingMap } from './typing';

const PAGE = 50;
const LAST_KEY = 'pact-community-last';
/** At most one toast per channel in this window, however fast the replies and mentions come. */
const TOAST_GAP_MS = 8000;
/** The open channel's reactions are re-read this often while the page is visible (removals aren't pushed). */
const REACTION_POLL_MS = 45_000;
/** A first load that has not answered after this long is a failure with a Retry button, not a skeleton that never ends. */
const LOAD_TIMEOUT_MS = 20_000;
/** Coming back to the tab retries a failed load after this pause, and never more often than `VISIBLE_RETRY_GAP_MS`. */
const VISIBLE_RETRY_DELAY_MS = 500;
const VISIBLE_RETRY_GAP_MS = 5_000;
/** Catching up on what a closed stream missed reads at most this many pages; more than that and the list starts again from the newest page. */
const CATCHUP_PAGES = 4;

/** What failed to load and is waiting for a retry: the whole list of communities, one community (channels + members), or one channel's messages. */
export type LoadFailure = { scope: 'communities' | 'community' | 'channel'; message: string };

/** Reject with a `network` error if `p` has not settled within `ms` (the timer never outlives the call). */
function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new CommunityError('network')), ms);
  });
  return Promise.race([p, timeout]).finally(() => clearTimeout(timer));
}

export type CommunityState = {
  ready: boolean;
  loading: boolean;
  /** The first load of the communities list failed (what to tell the person). */
  error: string | null;
  /** The newest load that failed and is waiting for a retry (null = nothing). Retried by `retryLoad`, and by itself when the connection or the tab comes back. */
  loadFailure: LoadFailure | null;
  communities: Community[];
  activeId: string | null;
  activeChannelId: string | null;
  channels: Record<string, Channel[]>;
  members: Record<string, Member[]>;
  /** Oldest → newest. */
  messages: Record<string, CommunityMessage[]>;
  hasMore: Record<string, boolean>;
  reactions: Record<string, Reaction[]>;
  profiles: Record<string, Profile>;
  replyTo: CommunityMessage | null;
  /** Unread messages per channel (only channels that have some). */
  unread: Record<string, { communityId: string; count: number }>;
  /** Who is typing, per channel. Entries expire on their own; readers filter with `activeTypers`. */
  typing: Record<string, TypingMap>;
  /** The person is looking at the newest messages of the open channel (the pane is on screen and scrolled to the bottom). */
  reading: boolean;
  /** channelId → when (this computer's clock, ms) my slowmode wait ends. Only ever measures elapsed time, so a wrong system clock can't skew it. */
  cooldownUntil: Record<string, number>;
  /** True while the app-wide activity subscription (unread counts, notifications) is running. */
  activityOn: boolean;

  init(): Promise<void>;
  /** Keep unread counts and notifications live app-wide (idempotent: never a second subscription). */
  startActivity(): Promise<void>;
  stopActivity(): void;
  /** Sign-out or account switch: stop everything and forget everything. */
  reset(): void;
  refreshCommunities(): Promise<void>;
  /** Open a community (its channels and members, then its first channel). Never rejects: a failure lands in `loadFailure`. */
  select(communityId: string | null): Promise<void>;
  /** Open a channel (its newest messages). Never rejects: a failure lands in `loadFailure`. */
  selectChannel(channelId: string): Promise<void>;
  /** Try again whatever `loadFailure` says failed. Never rejects. */
  retryLoad(): Promise<void>;
  loadOlder(): Promise<void>;
  send(body: string, attachments: Attachment[]): Promise<void>;
  setReplyTo(m: CommunityMessage | null): void;
  edit(id: string, body: string): Promise<void>;
  remove(id: string): Promise<void>;
  hide(id: string, reason: string): Promise<void>;
  restore(id: string): Promise<void>;
  stripLinks(id: string): Promise<void>;
  toggleReaction(m: CommunityMessage, emoji: string): Promise<void>;
  /** Moderators and the admin. */
  setSlowmode(channelId: string, seconds: number): Promise<void>;
  refreshMembers(): Promise<void>;
  refreshChannels(): Promise<void>;
  refreshUnread(): Promise<void>;
  /** Mark the open channel read up to its newest message (if you are reading the newest and the window is visible). */
  markActiveRead(): void;
  setReading(open: boolean): void;
  /** The person muted/unmuted a community: its existing notification entries are marked read. */
  noteMuteChanged(communityId: string, muted: boolean): void;
  /** Tell the others I'm typing in the open channel (rate-limited). */
  announceTyping(): void;
  noteTyping(channelId: string, userId: string): void;
  /** The Communities view closed: stop the per-community live channels. (The app-wide activity feed keeps running.) */
  dispose(): void;
};

/** My own membership row in a community (carries my timeout). */
export const myMembership = (s: Pick<CommunityState, 'members'>, communityId: string, me: string): Member | undefined =>
  s.members[communityId]?.find((m) => m.userId === me);

/** Total unread in a community (for its badge). */
export const communityUnread = (unread: CommunityState['unread'], communityId: string): number =>
  Object.values(unread).reduce((n, u) => (u.communityId === communityId ? n + u.count : n), 0);

const isVisible = () => typeof document === 'undefined' || document.visibilityState !== 'hidden';

const byTime = (a: CommunityMessage, b: CommunityMessage) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id);

function upsert(list: CommunityMessage[], m: CommunityMessage): CommunityMessage[] {
  const i = list.findIndex((x) => x.id === m.id);
  if (i >= 0) {
    const next = [...list];
    next[i] = m;
    return next;
  }
  return [...list, m].sort(byTime);
}

/**
 * A page of messages as the server had it, with what happened live while it was on its way (a new message, an edit, a deletion) kept on
 * top: `before` is what we had when we asked, `now` what we have; anything in `now` that is not that same object arrived since.
 */
function withLive(page: CommunityMessage[], before: readonly CommunityMessage[], now: readonly CommunityMessage[]): CommunityMessage[] {
  const known = new Set(before);
  const oldest = page[0];
  const live = now.filter((m) => !known.has(m) && (!oldest || byTime(m, oldest) >= 0));
  if (!live.length) return page;
  const merged = new Map(page.map((m) => [m.id, m]));
  for (const m of live) merged.set(m.id, m);
  return [...merged.values()].sort(byTime);
}

/** The Communities state, parameterised over the data layer so it can be tested (and demoed) without a backend. */
export function createCommunityStore(
  getApi: () => CommunityApi,
  deps: { prefs?: PrefsStore; sink?: NotificationSink; net?: { onBackOnline(fn: () => void): () => void }; now?: () => number } = {},
): UseBoundStore<StoreApi<CommunityState>> {
  const prefs = deps.prefs ?? useCommunityPrefs;
  const sink = deps.sink ?? noopSink;
  const net = deps.net ?? connectivity;
  const now = deps.now ?? Date.now;
  let unsubscribe: (() => void) | null = null;
  let stopReactionPoll: (() => void) | null = null;
  let unsubscribeActivity: (() => void) | null = null;
  let stopResync: (() => void) | null = null;
  /** The Communities view is open: a failed load is retried when the connection or the tab comes back. */
  let viewOpen = false;
  let stopRecovery: (() => void) | null = null;
  let recoverTimer: ReturnType<typeof setTimeout> | undefined;
  let lastAutoRetry = 0;
  let retrying = false;
  /** Catch-ups asked for / already covered by a run (the open stream's events arrive in a burst — one run answers them all). */
  let resyncAsked = 0;
  let resyncSeen = 0;
  let resyncBusy = false;
  let typingChannel: TypingChannel | null = null;
  /** channelId → when I last told the others I was typing there (one signal per channel per TYPING_ANNOUNCE_MS). */
  const announced = new Map<string, number>();
  /** channelId → the newest createdAt we've already told the server about, so we don't repeat ourselves. */
  const marked = new Map<string, string>();
  /** channelId → when we last toasted, and replied-to authors we've already looked up. */
  const toasted = new Map<string, number>();
  const authors = new Map<string, string | null>();
  /** Bumped by `reset()`: an answer that arrives after an account switch must not land in the new account's state. */
  let epoch = 0;
  /** Bumped by everything that opens or closes the view or a community: a load that finds it changed was overtaken, and must not subscribe or select. */
  let opening = 0;

  return create<CommunityState>()((set, get) => {
    const api = () => getApi();

    async function ensureProfiles(ids: string[]) {
      const known = get().profiles;
      // (a message of a deleted account has no author: '' is not an id to look up)
      const missing = [...new Set(ids)].filter((id) => id && !known[id]);
      if (!missing.length) return;
      const era = epoch;
      const found = await api().getProfiles(missing);
      if (era !== epoch) return;
      set((s) => ({ profiles: { ...s.profiles, ...Object.fromEntries(found.map((p) => [p.id, p])) } }));
    }

    /** Names and pictures are a nicety: a failed lookup (offline) is tried again with the next message, and is never an unhandled rejection. */
    const fillProfiles = (ids: string[]) => ensureProfiles(ids).catch(() => {});

    async function loadReactions(ids: string[]) {
      if (!ids.length) return;
      // (the ids go into the request's address: a long list is asked for a page at a time)
      const chunks: string[][] = [];
      for (let i = 0; i < ids.length; i += PAGE) chunks.push(ids.slice(i, i + PAGE));
      const rows = (await Promise.all(chunks.map((c) => api().listReactions(c)))).flat();
      set((s) => {
        const next = { ...s.reactions };
        for (const id of ids) next[id] = rows.filter((r) => r.messageId === id);
        return { reactions: next };
      });
    }

    /**
     * Realtime can't tell us when someone *removes* a reaction (delete events aren't filterable, so they're not subscribed
     * to). A light re-read of the visible channel's reactions every 45 s while the window is showing covers it; nothing runs
     * while the page is hidden.
     */
    const stopReactionSync = () => {
      stopReactionPoll?.();
      stopReactionPoll = null;
    };
    const startReactionSync = () => {
      stopReactionSync();
      stopReactionPoll = visiblePoll(
        () => {
          const ch = get().activeChannelId;
          const ids = ch ? (get().messages[ch] ?? []).map((m) => m.id) : [];
          if (ids.length) return loadReactions(ids).catch(() => {});
        },
        REACTION_POLL_MS,
        { resumeAfterMs: REACTION_POLL_MS, visible: isVisible },
      );
    };

    /**
     * What the open channel may have missed while nothing was listening: the page hidden for a while, the connection down, or the live
     * stream not yet open when the channel was first read. Reads the newest page and merges it by id, so nothing doubles and edits,
     * deletions and hides are picked up too. If that page does not reach back to the newest message we already had (a busy channel,
     * a long absence) the pages before it are read, up to `CATCHUP_PAGES`; past that the list starts again from the newest page (with
     * "Load older messages" for the rest) rather than showing a silent hole in the middle of the history.
     */
    async function catchUp() {
      const era = epoch;
      const channelId = get().activeChannelId;
      const known = channelId ? get().messages[channelId] : undefined;
      if (!channelId || !known) return; // not loaded yet: its own first read runs this again if the stream came up meanwhile
      const stale = () => era !== epoch || get().activeChannelId !== channelId;
      try {
        const newestKnown = known.at(-1);
        let fetched = [...(await api().listMessages(channelId, { limit: PAGE }))].sort(byTime);
        if (stale()) return;
        const reached = (page: CommunityMessage[], size: number) => size < PAGE || !newestKnown || (page[0] !== undefined && byTime(page[0], newestKnown) <= 0);
        let last = fetched.length;
        for (let pages = 1; !reached(fetched, last) && pages < CATCHUP_PAGES; pages++) {
          const oldest = fetched[0];
          if (!oldest) break;
          const older = await api().listMessages(channelId, { before: { createdAt: oldest.createdAt, id: oldest.id }, limit: PAGE });
          if (stale()) return;
          last = older.length;
          fetched = [...older, ...fetched].sort(byTime);
        }
        const joined = reached(fetched, last);
        set((s) => {
          const have = s.messages[channelId] ?? [];
          const fresh = withLive(fetched, known, have);
          if (!joined) return { messages: { ...s.messages, [channelId]: fresh }, hasMore: { ...s.hasMore, [channelId]: true } };
          const merged = new Map(have.map((m) => [m.id, m]));
          for (const m of fresh) merged.set(m.id, m);
          return { messages: { ...s.messages, [channelId]: [...merged.values()].sort(byTime) } };
        });
        await Promise.all([ensureProfiles(fetched.map((m) => m.authorId)), loadReactions(fetched.map((m) => m.id))]);
        get().markActiveRead();
      } catch {
        /* the next live event or the reaction poll catches up */
      }
    }

    /** `catchUp`, with the burst of resume/open signals a stream gives (one per kind of change it carries) answered by one run, not five. */
    async function resyncActive() {
      resyncAsked++;
      if (resyncBusy) return;
      resyncBusy = true;
      try {
        await Promise.resolve(); // let the signals of this moment gather
        while (resyncSeen < resyncAsked) {
          resyncSeen = resyncAsked;
          await catchUp();
        }
      } finally {
        resyncBusy = false;
      }
    }

    function applyEvent(e: CommunityEvent) {
      if (e.type === 'message') {
        const m = e.message;
        set((s) => {
          const typers = s.typing[m.channelId];
          const { [m.authorId]: _gone, ...rest } = typers ?? {};
          return {
            messages: { ...s.messages, [m.channelId]: upsert(s.messages[m.channelId] ?? [], m) },
            replyTo: s.replyTo?.id === m.id ? m : s.replyTo,
            typing: typers && m.authorId in typers ? { ...s.typing, [m.channelId]: rest } : s.typing,
          };
        });
        void fillProfiles([m.authorId]);
      } else if (e.type === 'reaction-added') {
        set((s) => {
          const cur = s.reactions[e.reaction.messageId] ?? [];
          if (cur.some((r) => r.userId === e.reaction.userId && r.emoji === e.reaction.emoji)) return s;
          return { reactions: { ...s.reactions, [e.reaction.messageId]: [...cur, e.reaction] } };
        });
      } else if (e.type === 'reaction-removed') {
        set((s) => ({
          reactions: {
            ...s.reactions,
            [e.reaction.messageId]: (s.reactions[e.reaction.messageId] ?? []).filter((r) => !(r.userId === e.reaction.userId && r.emoji === e.reaction.emoji)),
          },
        }));
      } else if (e.type === 'members-changed') void get().refreshMembers();
      else if (e.type === 'resync') void resyncActive();
      else void get().refreshChannels();
    }

    /** Remember what failed to load, in words, so the screen can say so and offer a Retry instead of a skeleton that never ends. */
    const loadFailed = (scope: LoadFailure['scope'], err: unknown) => {
      const message = describeError(err);
      set({ loadFailure: { scope, message }, loading: false, ...(scope === 'communities' ? { error: message } : null) });
    };

    /**
     * A failed load is tried again when the browser comes back online (at once) and when the tab becomes visible (after a short pause,
     * and not more often than every few seconds: flicking between tabs must not turn into a request each time). Only while the Communities
     * view is open, and only when something failed — a healthy view has its live stream (which re-reads what it missed by itself).
     */
    const retryNow = () => {
      lastAutoRetry = now();
      void get().retryLoad();
    };
    function recover(why: 'online' | 'visible') {
      if (!viewOpen || !isVisible() || get().loadFailure === null) return;
      if (why === 'online') {
        clearTimeout(recoverTimer);
        recoverTimer = undefined;
        retryNow();
        return;
      }
      if (recoverTimer !== undefined) return;
      const wait = Math.max(VISIBLE_RETRY_DELAY_MS, lastAutoRetry + VISIBLE_RETRY_GAP_MS - now());
      recoverTimer = setTimeout(() => {
        recoverTimer = undefined;
        if (viewOpen && isVisible() && get().loadFailure !== null) retryNow();
      }, wait);
    }
    function startRecovery() {
      if (stopRecovery) return;
      const offNet = net.onBackOnline(() => recover('online'));
      const onVisible = () => recover('visible');
      document.addEventListener('visibilitychange', onVisible);
      stopRecovery = () => {
        offNet();
        document.removeEventListener('visibilitychange', onVisible);
        clearTimeout(recoverTimer);
        recoverTimer = undefined;
      };
    }
    function endRecovery() {
      viewOpen = false;
      stopRecovery?.();
      stopRecovery = null;
    }

    const patchMessage = (m: CommunityMessage) => set((s) => ({ messages: { ...s.messages, [m.channelId]: upsert(s.messages[m.channelId] ?? [], m) } }));

    /** Is the person looking at this channel's newest messages right now? (Then a new message is read as it arrives.) */
    const looking = (channelId: string) => {
      const s = get();
      return s.activeChannelId === channelId && s.reading && isVisible();
    };

    /** Names for a notification. Fetched only when needed, and kept (the Communities view reuses them). */
    async function namesFor(e: ActivityEvent) {
      if (!get().communities.some((c) => c.id === e.communityId)) await get().refreshCommunities();
      if (!get().channels[e.communityId]?.some((c) => c.id === e.channelId)) {
        // never loaded, or a channel created since: ask once
        const channels = await api().listChannels(e.communityId);
        set((s) => ({ channels: { ...s.channels, [e.communityId]: channels } }));
      }
      await ensureProfiles([e.authorId, api().me]);
      const s = get();
      return {
        community: s.communities.find((c) => c.id === e.communityId)?.name ?? 'A community',
        channel: s.channels[e.communityId]?.find((c) => c.id === e.channelId)?.name ?? 'channel',
        author: s.profiles[e.authorId]?.displayName || s.profiles[e.authorId]?.username || 'Someone',
        myUsername: s.profiles[api().me]?.username,
      };
    }

    /** Is this message a reply to something I wrote? (Looks in what's loaded first, then asks the server once.) */
    async function isReplyToMe(e: ActivityEvent) {
      if (!e.replyTo) return false;
      const local = get().messages[e.channelId]?.find((m) => m.id === e.replyTo)?.authorId;
      let author = local ?? authors.get(e.replyTo);
      if (author === undefined) {
        author = await api()
          .getMessageAuthor(e.replyTo)
          .catch(() => null);
        authors.set(e.replyTo, author);
      }
      return author === api().me;
    }

    /** A message arrived in a channel the person isn't looking at: tell them, quietly (one entry per channel), or loudly if it's for them. */
    async function announce(e: ActivityEvent) {
      const era = epoch;
      try {
        const [names, reply] = await Promise.all([namesFor(e), isReplyToMe(e)]);
        // things may have changed while we looked names up
        if (era !== epoch || looking(e.channelId) || isMuted(prefs.getState().muted, e.communityId)) return;
        const mention = mentionsUser(e.body, names.myUsername);
        const line = describeMessage(names.author, e.body, e.hasAttachments);
        const sub = communityLink(e.communityId, e.channelId);
        const count = get().unread[e.channelId]?.count ?? 1;
        sink.upsert({
          key: channelKey(e.communityId, e.channelId),
          title: `${names.community} · #${names.channel}`,
          body: count > 1 ? `${count} new messages — ${line}` : line,
          sub,
        });
        if (!reply && !mention) return;
        const title = `${names.author} ${reply ? 'replied to you' : 'mentioned you'}`;
        const body = `#${names.channel} · ${names.community}: ${e.body.trim().replace(/\s+/g, ' ').slice(0, 120) || (e.hasAttachments ? 'an attachment' : '')}`;
        sink.upsert({ key: mentionKey(e.communityId, e.channelId, e.messageId), title, body, sub });
        const last = toasted.get(e.channelId) ?? 0;
        if (isVisible() && Date.now() - last >= TOAST_GAP_MS) {
          toasted.set(e.channelId, Date.now());
          sink.toast({ title, body, sub });
        }
      } catch {
        /* notifications are a nicety — a failed name lookup must never surface an error */
      }
    }

    function onActivity(e: ActivityEvent) {
      if (e.authorId === api().me) return;
      if (looking(e.channelId)) {
        // You're looking at it: it's read as it arrives (the 'message' event adds it to the list).
        void api()
          .markRead({ id: e.channelId, communityId: e.communityId }, e.createdAt)
          .catch(() => {});
        marked.set(e.channelId, e.createdAt);
        return;
      }
      set((st) => ({
        unread: { ...st.unread, [e.channelId]: { communityId: e.communityId, count: Math.min(100, (st.unread[e.channelId]?.count ?? 0) + 1) } },
      }));
      // Muted communities still count (so unmuting shows the truth) but never badge, notify or toast.
      if (!isMuted(prefs.getState().muted, e.communityId)) void announce(e);
    }

    const initial: Pick<
      CommunityState,
      | 'ready'
      | 'loading'
      | 'error'
      | 'loadFailure'
      | 'communities'
      | 'activeId'
      | 'activeChannelId'
      | 'channels'
      | 'members'
      | 'messages'
      | 'hasMore'
      | 'reactions'
      | 'profiles'
      | 'replyTo'
      | 'unread'
      | 'typing'
      | 'reading'
      | 'cooldownUntil'
      | 'activityOn'
    > = {
      ready: false,
      loading: false,
      error: null,
      loadFailure: null,
      communities: [],
      activeId: null,
      activeChannelId: null,
      channels: {},
      members: {},
      messages: {},
      hasMore: {},
      reactions: {},
      profiles: {},
      replyTo: null,
      unread: {},
      typing: {},
      reading: true,
      cooldownUntil: {},
      activityOn: false,
    };

    return {
      ...initial,

      async init() {
        viewOpen = true;
        startRecovery();
        const era = epoch;
        const turn = ++opening;
        set({ loading: true, error: null, loadFailure: null });
        try {
          await withTimeout(get().refreshCommunities(), LOAD_TIMEOUT_MS);
          if (era !== epoch) return; // signed out (or another account) meanwhile
          const communities = get().communities;
          let last: string | null = null;
          try {
            last = localStorage.getItem(LAST_KEY);
          } catch {
            /* ignore */
          }
          const first = communities.find((c) => c.id === last) ?? communities[0] ?? null;
          set({ ready: true, loading: false });
          // (not awaited: unread counts and names fill in while the first channel loads)
          void get()
            .startActivity()
            .catch(() => {});
          // (the view closed, or the person picked a community, while the list was on its way: nothing to open)
          if (first && turn === opening) await get().select(first.id);
        } catch (err) {
          if (era !== epoch) return;
          loadFailed('communities', err);
          throw err;
        }
      },

      async startActivity() {
        if (get().activityOn) {
          void get().refreshUnread();
          return;
        }
        // The stream closes while the page has been hidden for a minute; coming back, `onResume` re-reads the unread counts once.
        unsubscribeActivity = api().subscribeActivity(onActivity, () => void get().refreshUnread());
        set({ activityOn: true });
        // Coming back online re-syncs too (Realtime only pushes what arrives while it is connected).
        const online = () => void get().refreshUnread();
        window.addEventListener('online', online);
        stopResync = () => window.removeEventListener('online', online);
        await Promise.all([
          get().refreshUnread(),
          get().communities.length
            ? Promise.resolve()
            : get()
                .refreshCommunities()
                .catch(() => {}),
          fillProfiles([api().me]),
        ]);
      },

      stopActivity() {
        unsubscribeActivity?.();
        unsubscribeActivity = null;
        stopResync?.();
        stopResync = null;
        if (get().activityOn) set({ activityOn: false });
      },

      reset() {
        stopReactionSync();
        endRecovery();
        epoch++;
        opening++;
        get().stopActivity();
        unsubscribe?.();
        unsubscribe = null;
        typingChannel?.stop();
        typingChannel = null;
        marked.clear();
        toasted.clear();
        authors.clear();
        announced.clear();
        set({ ...initial });
      },

      async refreshCommunities() {
        const era = epoch;
        const communities = await api().listCommunities();
        if (era !== epoch) return;
        set((s) => ({ communities, activeId: s.activeId && communities.some((c) => c.id === s.activeId) ? s.activeId : null }));
      },

      async select(communityId) {
        stopReactionSync();
        unsubscribe?.();
        unsubscribe = null;
        typingChannel?.stop();
        typingChannel = null;
        const turn = ++opening;
        set({ activeId: communityId, activeChannelId: null, replyTo: null, loadFailure: null });
        if (!communityId) return;
        try {
          localStorage.setItem(LAST_KEY, communityId);
        } catch {
          /* ignore */
        }
        try {
          const [channels, members] = await withTimeout(Promise.all([api().listChannels(communityId), api().listMembers(communityId)]), LOAD_TIMEOUT_MS);
          if (turn !== opening) return; // switched away, opened again or closed while loading
          set((s) => ({ channels: { ...s.channels, [communityId]: channels }, members: { ...s.members, [communityId]: members } }));
          void fillProfiles(members.map((m) => m.userId));
          unsubscribe = api().subscribe(communityId, applyEvent);
          typingChannel = api().subscribeTyping(communityId, (t) => get().noteTyping(t.channelId, t.userId));
          startReactionSync();
          const first = channels.find((c) => c.name === 'general') ?? channels[0];
          if (first) await get().selectChannel(first.id);
        } catch (err) {
          if (turn === opening) loadFailed('community', err);
        }
      },

      async selectChannel(channelId) {
        set({ activeChannelId: channelId, replyTo: null, loadFailure: null });
        const era = epoch;
        const asked = resyncAsked;
        const before = get().messages[channelId] ?? [];
        try {
          const page = await withTimeout(api().listMessages(channelId, { limit: PAGE }), LOAD_TIMEOUT_MS);
          if (era !== epoch || get().activeChannelId !== channelId) return;
          const asc = [...page].sort(byTime);
          set((s) => ({
            messages: { ...s.messages, [channelId]: withLive(asc, before, s.messages[channelId] ?? []) },
            hasMore: { ...s.hasMore, [channelId]: page.length === PAGE },
          }));
          // The live stream came up while this page was on its way: anything written between the read and the stream's start is in neither.
          if (resyncAsked !== asked) void resyncActive();
        } catch (err) {
          if (era === epoch && get().activeChannelId === channelId) loadFailed('channel', err);
          return;
        }
        // (names and reactions are a nicety: the messages are already on screen, and the next catch-up asks for them again)
        const shown = get().messages[channelId] ?? [];
        await Promise.all([fillProfiles(shown.map((m) => m.authorId)), loadReactions(shown.map((m) => m.id)).catch(() => {})]);
        get().markActiveRead();
      },

      async retryLoad() {
        const failure = get().loadFailure;
        if (!failure || retrying) return;
        retrying = true;
        try {
          const { activeId, activeChannelId } = get();
          if (failure.scope === 'communities') await get().init();
          else if (failure.scope === 'community' && activeId) await get().select(activeId);
          else if (failure.scope === 'channel' && activeChannelId) await get().selectChannel(activeChannelId);
        } catch {
          /* the failure is in `loadFailure` again */
        } finally {
          retrying = false;
        }
      },

      async loadOlder() {
        const channelId = get().activeChannelId;
        if (!channelId || !get().hasMore[channelId]) return;
        const oldest = get().messages[channelId]?.[0];
        if (!oldest) return;
        const page = await api().listMessages(channelId, { before: { createdAt: oldest.createdAt, id: oldest.id }, limit: PAGE });
        // (asked twice, or the list started again from the newest page meanwhile: this page no longer continues it)
        if (get().messages[channelId]?.[0]?.id !== oldest.id) return;
        set((s) => {
          const cur = s.messages[channelId] ?? [];
          const have = new Set(cur.map((m) => m.id));
          return {
            messages: { ...s.messages, [channelId]: [...page.filter((m) => !have.has(m.id)), ...cur].sort(byTime) },
            hasMore: { ...s.hasMore, [channelId]: page.length === PAGE },
          };
        });
        await Promise.all([fillProfiles(page.map((m) => m.authorId)), loadReactions(page.map((m) => m.id)).catch(() => {})]);
      },

      async send(body, attachments) {
        const { activeId, activeChannelId, replyTo } = get();
        if (!activeId || !activeChannelId) return;
        let m: CommunityMessage;
        try {
          m = await api().sendMessage({ communityId: activeId, channelId: activeChannelId, body, attachments, replyTo: replyTo?.id ?? null });
        } catch (err) {
          if (err instanceof CommunityError) {
            // The server's answer is the truth about the clock: wait exactly as long as it says (and never trust our own sums).
            if (err.code === 'slowmode' && err.detail?.seconds)
              set((s) => ({ cooldownUntil: { ...s.cooldownUntil, [activeChannelId]: Date.now() + (err.detail?.seconds ?? 0) * 1000 } }));
            // We thought we could post, but a moderator has timed us out: pick that up now.
            if (err.code === 'timed_out') void get().refreshMembers();
          }
          throw err;
        }
        patchMessage(m);
        const gap = get().channels[activeId]?.find((c) => c.id === activeChannelId)?.slowmodeSeconds ?? 0;
        if (gap > 0) set((s) => ({ cooldownUntil: { ...s.cooldownUntil, [activeChannelId]: Date.now() + gap * 1000 } }));
        // (a reply picked while this one was on its way is for the next message)
        set((s) => (s.replyTo?.id === replyTo?.id ? { replyTo: null } : s));
        void fillProfiles([m.authorId]); // (not awaited: it is sent, whether or not we can read a name)
      },

      setReplyTo: (m) => set({ replyTo: m }),
      edit: async (id, body) => patchMessage(await api().editMessage(id, body)),
      remove: async (id) => patchMessage(await api().deleteMessage(id)),
      hide: async (id, reason) => patchMessage(await api().hideMessage(id, reason)),
      restore: async (id) => patchMessage(await api().restoreMessage(id)),
      stripLinks: async (id) => patchMessage(await api().stripLinks(id)),

      async toggleReaction(m, emoji) {
        const me = api().me;
        const mine = (get().reactions[m.id] ?? []).some((r) => r.userId === me && r.emoji === emoji);
        const reaction = { messageId: m.id, userId: me, emoji };
        // optimistic, then let the server confirm
        applyEvent({ type: mine ? 'reaction-removed' : 'reaction-added', reaction });
        try {
          if (mine) await api().removeReaction(m.id, emoji);
          else await api().addReaction({ id: m.id, communityId: m.communityId }, emoji);
        } catch (err) {
          applyEvent({ type: mine ? 'reaction-added' : 'reaction-removed', reaction });
          if (err instanceof CommunityError && err.code === 'timed_out') void get().refreshMembers();
          throw err;
        }
      },

      async setSlowmode(channelId, seconds) {
        const ch = await api().setSlowmode(channelId, seconds);
        set((s) => ({ channels: { ...s.channels, [ch.communityId]: (s.channels[ch.communityId] ?? []).map((c) => (c.id === ch.id ? ch : c)) } }));
      },

      async refreshMembers() {
        const id = get().activeId;
        if (!id) return;
        const era = epoch;
        /** Not in it any more? Then drop back to the community list — unless another community has been opened since. */
        const leftIt = async () => {
          await get().refreshCommunities();
          const s = get();
          if (era !== epoch || s.communities.some((c) => c.id === id)) return false;
          if (s.activeId === null || s.activeId === id) void s.select(null);
          return true;
        };
        try {
          const members = await api().listMembers(id);
          if (era !== epoch) return;
          // Removed or banned: the database then simply shows us nobody (it doesn't error), which used to leave a blank pane
          // until a reload. Not being in the list ourselves means we're out.
          if (!members.some((m) => m.userId === api().me) && (await leftIt())) return;
          set((s) => ({ members: { ...s.members, [id]: members } }));
          void fillProfiles(members.map((m) => m.userId));
          await get().refreshCommunities(); // my own role may have changed
        } catch {
          // we may have been removed; or there is no connection, which is not worth an unhandled rejection (called with `void` from live events)
          await leftIt().catch(() => {});
        }
      },

      async refreshChannels() {
        const id = get().activeId;
        if (!id) return;
        try {
          const channels = await api().listChannels(id);
          set((s) => ({ channels: { ...s.channels, [id]: channels } }));
          if (get().activeId !== id) return; // another community has been opened since
          const cur = get().activeChannelId;
          if (!cur || !channels.some((c) => c.id === cur)) {
            const first = channels[0];
            if (first) await get().selectChannel(first.id);
            else set({ activeChannelId: null });
          }
        } catch {
          // called from realtime events with `void`: a failed refresh (offline, just removed) must not become an unhandled rejection
        }
      },

      async refreshUnread() {
        const era = epoch;
        try {
          const rows = await api().unreadCounts();
          if (era !== epoch) return;
          const before = get().unread;
          const next = Object.fromEntries(rows.map((r) => [r.channelId, { communityId: r.communityId, count: r.count }]));
          set({ unread: next });
          // read on another device (or here): the notification entries for those channels are done
          for (const [channelId, u] of Object.entries(before)) if (!next[channelId]) sink.resolve(channelKey(u.communityId, channelId));
          // counted before the open channel was marked read: it is on screen, so it is read
          const open = get().activeChannelId;
          if (open && next[open] && get().messages[open] && looking(open)) get().markActiveRead();
        } catch {
          /* badges are a nicety — never surface an error for them */
        }
      },

      markActiveRead() {
        const { activeChannelId, activeId, reading, messages } = get();
        if (!activeChannelId || !activeId || !reading || !isVisible()) return;
        const newest = messages[activeChannelId]?.at(-1)?.createdAt;
        if (get().unread[activeChannelId]) {
          set((s) => {
            const { [activeChannelId]: _read, ...rest } = s.unread;
            return { unread: rest };
          });
        }
        sink.resolve(channelKey(activeId, activeChannelId));
        if (!newest || (marked.get(activeChannelId) ?? '') >= newest) return;
        marked.set(activeChannelId, newest);
        void api()
          .markRead({ id: activeChannelId, communityId: activeId }, newest)
          .catch(() => marked.delete(activeChannelId));
      },

      setReading(open) {
        set({ reading: open });
        if (open) get().markActiveRead();
      },

      announceTyping() {
        const channelId = get().activeChannelId;
        const now = Date.now();
        // At most one signal per channel per TYPING_ANNOUNCE_MS (receivers show "typing" for TYPING_TTL_MS), and none from a hidden page.
        if (!channelId || !typingChannel || !isVisible() || now - (announced.get(channelId) ?? 0) < TYPING_ANNOUNCE_MS) return;
        announced.set(channelId, now);
        typingChannel.announce(channelId);
      },

      noteTyping(channelId, userId) {
        const { activeId, members } = get();
        if (userId === api().me) return;
        // Only people who are really in this community can show up as typing (the signal itself is unauthenticated text).
        if (activeId && members[activeId] && !members[activeId].some((m) => m.userId === userId)) return;
        const now = Date.now();
        set((s) => {
          const live = Object.fromEntries(Object.entries(s.typing[channelId] ?? {}).filter(([, until]) => until > now));
          return { typing: { ...s.typing, [channelId]: { ...live, [userId]: now + TYPING_TTL_MS } } };
        });
      },

      noteMuteChanged(communityId, muted) {
        if (muted) sink.resolve(communityKey(communityId));
      },

      dispose() {
        opening++;
        stopReactionSync();
        endRecovery();
        unsubscribe?.();
        unsubscribe = null;
        typingChannel?.stop();
        typingChannel = null;
      },
    };
  });
}
