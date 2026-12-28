/**
 * The Activity state: my note, the feed, hearts and comments, and the small real inbox (likes, comments and private replies).
 * Built over `ActivityApi`, like the Now playing store, and — like it — it routes by who a thing is about:
 *
 *   • a real account id → the signed-in user's API (Supabase, via `getApi`);
 *   • a simulated person's id (`alex`… — not an account id) → the in-memory demo API (`demo.ts`), never the network.
 *
 * What it promises:
 *   • hearts are optimistic: the count and the "liked by you" state change at once, a burst of clicks is folded into one request
 *     per direction, and a failure puts back exactly what the server last confirmed (and tells the caller);
 *   • every list is de-duplicated by id, and a late answer that belongs to an account that has since signed out is thrown away
 *     (`epoch`), so one person's activity can never land in another person's state;
 *   • a note counts only while it is unexpired, by OUR clock too: a sweep drops it at its end time, since a "delete" can't be
 *     pushed to someone who is offline;
 *   • bubbles on avatars come from the feed's first page(s) — notes of people I may see — so only someone on screen costs anything,
 *     and the feed is loaded once, not once per avatar;
 *   • people I muted or blocked (`deps.hidden`, from features/blocks) never reach the state: the database already leaves them out of every
 *     read, and this is the second lock — whatever an older answer, a cache or a Realtime event brings about them is dropped, and when
 *     someone is added to the list everything already held about them goes at once (`hiddenChanged`);
 *   • nothing here renders anything: every string is text from other people and is cleaned again where it is shown.
 */
import { create, type StoreApi, type UseBoundStore } from 'zustand';
import { isUserId } from '@/features/nowplaying/api';
import type { Track } from '@/features/nowplaying/track';
import { connectivity } from '@/lib/offline';
import { failureKind, retryDelay } from '@/lib/retry';
import { visiblePoll } from '@/lib/visiblePoll';
import type { ActivityApi, ActivityEvent } from './api';
import { counterpart, isUnreadForMe, noticeFor, refOfNote, threadLink, unreadTotal } from './describe';
import { commentsWithout, feedWithout, type Hidden, messagesWithout, peersWithout } from './hidden';
import {
  ActivityError,
  type ActivityMessage,
  type Comment,
  type Engagement,
  type FeedItem,
  type MessageContext,
  NO_ENGAGEMENT,
  type Note,
  refKey,
  type SubjectRef,
  type Visibility,
} from './types';

export const FEED_PAGE = 40;
export const COMMENTS_PAGE = 20;
export const MESSAGES_PAGE = 100;
const MESSAGES_KEPT = 400;
const SWEEP_MS = 30_000;
const REFRESH_DEBOUNCE_MS = 400;
const RETRY_MS = 30_000;
const UNAVAILABLE_MS = 10 * 60_000;
/** Hearts and comment counts on screen are re-read when they are this old (the poll below, or a fresh look). */
const ENGAGEMENT_STALE_MS = 60_000;
/** While the page is visible the feed, the counts on screen and open comment threads are re-read this often — instead of a Realtime stream. */
const POLL_MS = 60_000;
/** Comment threads the poll keeps fresh at once. */
const POLL_THREADS = 5;
/** Coming back after the inbox stream may have missed something (sleep, offline): re-read the inbox, but not more often than this. */
const INBOX_RESYNC_MS = 120_000;
const ENGAGEMENT_BATCH_MS = 60;
const ENGAGEMENT_CHUNK = 50;
const RECENT_MAX = 5;
const TOAST_GAP_MS = 8000;

export type Status = 'idle' | 'loading' | 'ready' | 'error' | 'unavailable';
export type CommentList = { items: Comment[]; status: Status; more: boolean; loadingMore: boolean };
const NO_COMMENTS: CommentList = { items: [], status: 'idle', more: false, loadingMore: false };

/** How the store reaches the notification centre and toasts (so it stays testable without them). */
export type ActivitySink = {
  /** One bell entry per `key` (a message). */
  notice(n: { key: string; title: string; body: string; sub: string }): void;
  /** Everything whose key starts with `keyPrefix` has been seen. */
  resolve(keyPrefix: string): void;
  toast?(t: { title: string; body: string; sub: string }): void;
  /** Remove the bell entries whose key starts with `keyPrefix` (what a person I just muted or blocked sent). */
  dismiss?(keyPrefix: string): void;
};

export type ActivityDeps = {
  now?: () => number;
  /** The API for simulated people (their ids aren't accounts). */
  demo?: () => ActivityApi;
  /** A display name for a notice. May be slow; failures fall back to "Someone". */
  names?: (id: string) => Promise<string>;
  /** The ids of the people in my communities (who the feed is about). */
  peers?: () => Promise<string[]>;
  sink?: ActivitySink;
  visible?: () => boolean;
  /** Everyone I muted or blocked (account ids). Read at the moment something arrives, so it is always the current list. */
  hidden?: () => Hidden;
  /** Tells when the connection is back (default: the app's `connectivity`). What gave up while it was gone is read again then. */
  net?: { onBackOnline(fn: () => void): () => void };
};

export type MineState = { note: Note | null; loaded: boolean; visibility: Visibility | null; unavailable: boolean };

export type ActivityState = {
  mine: MineState;
  /** Current, unexpired notes by owner — what the bubbles on avatars show. Mine, the feed's, and the simulated people's. */
  notes: Record<string, Note>;
  feed: FeedItem[];
  feedStatus: Status;
  /** More (older) notes can be asked for. */
  hasMore: boolean;
  loadingMore: boolean;
  engagement: Record<string, Engagement>;
  comments: Record<string, CommentList>;
  /** Messages in both directions, newest first (at most the latest few hundred). */
  messages: ActivityMessage[];
  messagesStatus: Status;
  /** Whose thread is open and on screen right now: their new messages are read as they arrive. */
  viewing: string | null;
  peers: string[];
  /** Songs this browser played lately (this session only — nothing is kept), to pick one for a note. */
  recent: Track[];

  loadMine(): Promise<void>;
  postNote(input: { text: string; track: Track | null; visibility?: Visibility }): Promise<Note>;
  deleteNote(): Promise<void>;
  setVisibility(v: Visibility): Promise<void>;

  /** Load the feed's first page if it hasn't been (idempotent; retries after a failure only every 30 s). */
  ensureFeed(): Promise<void>;
  refreshFeed(): Promise<void>;
  loadMoreFeed(): Promise<void>;
  loadPeers(): Promise<void>;
  /** An avatar or card for this person is on screen: make sure their note is known. Returns a no-op. */
  watchNote(ownerId: string): () => void;
  /** Someone cares about these counts: fetch them (batched) unless they are fresh. Returns the function that stops caring. */
  watchEngagement(ref: SubjectRef): () => void;
  /** Heart or un-heart. Optimistic; rejects (after putting the previous state back) when the server says no. */
  toggleLike(ref: SubjectRef, context: MessageContext): Promise<void>;

  loadComments(ref: SubjectRef): Promise<void>;
  loadMoreComments(ref: SubjectRef): Promise<void>;
  addComment(ref: SubjectRef, body: string, context: MessageContext): Promise<void>;
  deleteComment(ref: SubjectRef, id: string): Promise<void>;

  loadMessages(): Promise<void>;
  /** Fetch one thread's messages (the latest page, or older ones `before` a time). Returns how many were new. */
  loadThread(personId: string, before?: string): Promise<number>;
  sendReply(to: string, body: string, context: MessageContext | null): Promise<ActivityMessage>;
  markThreadRead(personId: string): Promise<void>;
  setViewing(personId: string | null): void;

  noteRecent(track: Track | null): void;
  /** Signed in: follow live changes, sweep expired notes, load my note and my messages. Idempotent. */
  start(): Promise<void>;
  /** The mute / block list changed: forget at once what is held about people just added (and follow the ones just removed again). */
  hiddenChanged(): void;
  /** The server has caught up with the list (a change was confirmed): read again what people taken off it bring back. */
  hiddenSettled(): void;
  /** Sign-in, sign-out or account switch: stop following and forget every person's activity. */
  reset(): void;
};

export type ActivityStore = UseBoundStore<StoreApi<ActivityState>>;

const emptyMine: MineState = { note: null, loaded: false, visibility: null, unavailable: false };
const NOBODY: Hidden = new Set();

/** `rank(a) > rank(b)` iff `a` is newer. */
const newestFirst = (a: { createdAt: string; id: string }, b: { createdAt: string; id: string }) =>
  b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id);

/** Merge a freshly fetched FIRST page into what we have: the page wins; older items we already loaded stay (when the page was full). */
export function mergeFeedHead(existing: readonly FeedItem[], page: readonly FeedItem[], full: boolean): FeedItem[] {
  const cut = page.at(-1)?.at;
  const kept = full && cut ? existing.filter((i) => i.at < cut) : [];
  return dedupeFeed([...page, ...kept]);
}

/** One note per person (the newest) and one entry per subject, newest first. */
export function dedupeFeed(items: readonly FeedItem[]): FeedItem[] {
  const seen = new Set<string>();
  const owners = new Set<string>();
  const out: FeedItem[] = [];
  for (const i of [...items].sort((a, b) => b.at.localeCompare(a.at))) {
    const k = refKey(i.ref);
    if (seen.has(k) || (i.kind === 'note' && owners.has(i.ref.ownerId))) continue;
    seen.add(k);
    if (i.kind === 'note') owners.add(i.ref.ownerId);
    out.push(i);
  }
  return out;
}

const expired = (n: Note, now: number) => Date.parse(n.expiresAt) <= now;

/** `refKey` read back: `owner|kind|key` (the key may itself hold a `|`). */
function refFromKey(k: string): SubjectRef | null {
  const [ownerId, kind, ...rest] = k.split('|');
  const key = rest.join('|');
  return ownerId && (kind === 'note' || kind === 'listening') && key ? { ownerId, kind, key } : null;
}
const ownerOfKey = (k: string): string => k.split('|')[0] ?? '';

/** What a failed call means for asking again (`ActivityError` codes are coarser than HTTP: "unavailable" is a missing table, or a server that is down). */
function kindOfError(err: unknown) {
  if (err instanceof ActivityError) {
    if (err.code === 'not_signed_in') return 'auth';
    if (err.code === 'network') return 'network';
    if (err.code === 'unavailable') return 'missing';
    return 'other';
  }
  return failureKind(err);
}

export function createActivityStore(getApi: () => ActivityApi | null, deps: ActivityDeps = {}): ActivityStore {
  const now = deps.now ?? Date.now;
  const visible = deps.visible ?? (() => typeof document === 'undefined' || document.visibilityState === 'visible');
  const sink = deps.sink;
  const hiddenNow = (): Hidden => deps.hidden?.() ?? NOBODY;

  return create<ActivityState>((set, get) => {
    let epoch = 0;
    let unsubscribe: (() => void) | null = null;
    let stopSweep: (() => void) | null = null;
    let stopPoll: (() => void) | null = null;
    let refreshTimer: ReturnType<typeof setTimeout> | undefined;
    let removeListeners: (() => void) | null = null;
    let stopNet: (() => void) | null = null;
    /** My note or its setting could not be read (offline, a server error) — as opposed to "no note". Read again when the connection is back. */
    let mineFailed = false;
    let feedPromise: Promise<void> | null = null;
    /** A change arrived while the feed was loading: ask once more when it is done. */
    let feedAgain = false;
    let lastFeedTry = 0;
    let unavailableUntil = 0;
    /** Counts that couldn't be read (offline, a refused session, a missing function): how many in a row, and not asking again before… */
    let engagementFails = 0;
    let engagementRetryAt = 0;
    let demoLoaded = false;
    /** The people in my communities as last read — `state.peers` is this without the ones I muted or blocked. */
    let allPeers: string[] | null = null;
    /** Who was hidden when `hiddenChanged` last looked. */
    let lastHidden: Hidden = NOBODY;
    /** People taken off the list whose activity hasn't been read again yet (it waits for `hiddenSettled`: the server may not have let go yet). */
    let toRestore = new Set<string>();
    let lastToast = 0;
    const engagementAt = new Map<string, number>();
    const wanted = new Map<string, { ref: SubjectRef; n: number }>();
    let engagementTimer: ReturnType<typeof setTimeout> | undefined;
    const likes = new Map<string, { base: Engagement; wanted: boolean; running: boolean }>();
    /** When a heart on this subject was last pressed or finished: an answer that was REQUESTED before that is older than what the person did. */
    const heartTouched = new Map<string, number>();
    /** Bumped when I write my note or its setting (before and after): an answer asked for in between is older than what I did. */
    let mineEdits = 0;
    /** The same for the comments under a subject, by its key. */
    const commentEdits = new Map<string, number>();
    const commentsEdited = (k: string) => commentEdits.set(k, (commentEdits.get(k) ?? 0) + 1);
    const staleFor = (k: string, requestedAt: number) => likes.has(k) || (heartTouched.get(k) ?? 0) >= requestedAt;

    const me = (): string | null => getApi()?.me ?? null;
    const isHiddenId = (id: string) => hiddenNow().has(id);
    /** A write toward someone I muted or blocked: the database refuses it too, with the same plain answer. */
    const refuseHidden = (id: string) => {
      if (isHiddenId(id)) throw new ActivityError('not_allowed');
    };
    const requireApi = (): ActivityApi => {
      const api = getApi();
      if (!api) throw new ActivityError('not_signed_in');
      return api;
    };
    /** Real accounts go to the real API; simulated people to the demo one. */
    const apiFor = (ownerId: string): ActivityApi => {
      if (isUserId(ownerId)) return requireApi();
      const demo = deps.demo?.();
      if (!demo) throw new ActivityError('unavailable');
      return demo;
    };
    const setEngagement = (k: string, e: Engagement) => set((s) => ({ engagement: { ...s.engagement, [k]: e } }));

    // ── notes ──

    /** Notes by owner from what we hold: the feed's, mine, and the simulated people's (kept from before). */
    const deriveNotes = (s: Pick<ActivityState, 'notes' | 'feed' | 'mine'>, myId: string | null): Record<string, Note> => {
      const next: Record<string, Note> = {};
      for (const [id, n] of Object.entries(s.notes)) if (!isUserId(id)) next[id] = n;
      for (const i of s.feed) if (i.kind === 'note') next[i.ref.ownerId] = i.note;
      if (s.mine.note && myId) next[myId] = s.mine.note;
      return next;
    };

    const seedEngagement = (items: readonly FeedItem[], requestedAt = now()) => {
      const t = now();
      set((s) => {
        const next = { ...s.engagement };
        for (const i of items) {
          const k = refKey(i.ref);
          if (staleFor(k, requestedAt)) continue; // an optimistic change is in flight, or happened after this was asked: don't overwrite it
          next[k] = i.engagement;
          engagementAt.set(k, t);
        }
        return { engagement: next };
      });
    };

    const applyFeed = (feed: FeedItem[], extra: Partial<ActivityState> = {}, requestedAt = now()) => {
      set((s) => ({ feed, notes: deriveNotes({ ...s, feed }, me()), ...extra }));
      seedEngagement(feed, requestedAt);
    };

    async function loadDemoNotes() {
      if (demoLoaded || !deps.demo) return;
      demoLoaded = true;
      try {
        const items = await deps.demo().feed({ limit: 100 });
        set((s) => ({
          notes: {
            ...s.notes,
            ...Object.fromEntries(items.filter((i) => i.kind === 'note').map((i) => [i.ref.ownerId, (i as Extract<FeedItem, { kind: 'note' }>).note])),
          },
        }));
        seedEngagement(items);
      } catch {
        demoLoaded = false;
      }
    }

    // ── engagement ──

    async function fetchEngagement(refs: SubjectRef[]) {
      if (now() < engagementRetryAt) return; // it failed lately: avatars coming and going must not turn into a request each time
      const era = epoch;
      const requestedAt = now();
      const groups = new Map<ActivityApi, SubjectRef[]>();
      const hidden = hiddenNow();
      for (const r of refs) {
        if (hidden.has(r.ownerId)) continue; // nothing of theirs is shown, so nothing is asked about it
        let api: ActivityApi;
        try {
          api = apiFor(r.ownerId);
        } catch {
          continue;
        }
        groups.set(api, [...(groups.get(api) ?? []), r]);
      }
      await Promise.all(
        [...groups].map(async ([api, list]) => {
          for (let i = 0; i < list.length; i += ENGAGEMENT_CHUNK) {
            const chunk = list.slice(i, i + ENGAGEMENT_CHUNK);
            try {
              const got = await api.engagement(chunk);
              if (era !== epoch) return;
              engagementFails = 0;
              engagementRetryAt = 0;
              const t = now();
              set((s) => {
                const next = { ...s.engagement };
                for (const r of chunk) {
                  const k = refKey(r);
                  if (staleFor(k, requestedAt)) continue; // an optimistic change is in flight, or was made after this was asked
                  next[k] = got[k] ?? NO_ENGAGEMENT;
                  engagementAt.set(k, t);
                }
                return { engagement: next };
              });
            } catch (err) {
              /* counts are a nicety — keep what we show, and wait longer each time it fails */
              if (era === epoch) {
                engagementFails++;
                engagementRetryAt = now() + retryDelay(kindOfError(err), engagementFails);
              }
              return;
            }
          }
        }),
      );
    }

    const scheduleEngagement = () => {
      if (engagementTimer) return;
      engagementTimer = setTimeout(() => {
        engagementTimer = undefined;
        const t = now();
        const due = [...wanted.values()].map((w) => w.ref).filter((r) => t - (engagementAt.get(refKey(r)) ?? 0) >= ENGAGEMENT_STALE_MS);
        if (due.length > 0) void fetchEngagement(due);
      }, ENGAGEMENT_BATCH_MS);
    };

    // ── messages ──

    const putMessages = (incoming: readonly ActivityMessage[]) => {
      const mine = me();
      const wanted = mine ? messagesWithout(incoming, mine, hiddenNow()) : incoming;
      set((s) => {
        const byId = new Map(s.messages.map((m) => [m.id, m]));
        for (const m of wanted) {
          const had = byId.get(m.id);
          // (read stays read: an answer asked for before the thread was opened still says "unread")
          byId.set(m.id, had ? { ...had, ...m, readAt: m.readAt ?? had.readAt } : m);
        }
        // the open thread is kept whole, so that it can be paged back as far as it goes
        const keep = (m: ActivityMessage, i: number) => i < MESSAGES_KEPT || (mine !== null && counterpart(m, mine) === s.viewing);
        return { messages: [...byId.values()].sort(newestFirst).filter(keep) };
      });
    };

    /** Messages were read from the server: those of the thread on screen are being looked at (it may have been opened before they were here). */
    const readOnScreen = () => {
      const { viewing } = get();
      if (viewing && visible()) void get().markThreadRead(viewing);
    };

    async function announce(m: ActivityMessage) {
      const era = epoch;
      const mine = me();
      if (!mine || !isUnreadForMe(m, mine)) return;
      if (get().viewing === m.senderId && visible()) {
        void get().markThreadRead(m.senderId);
        return;
      }
      let name = 'Someone';
      try {
        name = (await deps.names?.(m.senderId)) || name;
      } catch {
        /* a name is a nicety */
      }
      if (era !== epoch || get().messages.find((x) => x.id === m.id)?.readAt) return; // read (or signed out) while we looked the name up
      const text = noticeFor(m, name);
      const sub = threadLink(m.senderId);
      sink?.notice({ key: `activity:${m.senderId}:${m.id}`, ...text, sub });
      if (m.kind !== 'like' && visible() && now() - lastToast >= TOAST_GAP_MS) {
        lastToast = now();
        sink?.toast?.({ ...text, sub });
      }
    }

    const ingest = (m: ActivityMessage) => {
      const mine = me();
      if (mine && isHiddenId(counterpart(m, mine))) return; // from someone I muted or blocked: not kept, not announced
      const known = get().messages.some((x) => x.id === m.id);
      putMessages([m]);
      if (!known) void announce(m);
    };

    // ── live ──

    const onEvent = (e: ActivityEvent) => {
      if (e.type === 'resync') {
        void get().loadMessages();
      } else if (e.type === 'message') {
        ingest(e.message);
      } else if (e.type === 'note') {
        if (e.ownerId === me()) void get().loadMine();
        clearTimeout(refreshTimer);
        refreshTimer = setTimeout(() => void get().refreshFeed(), REFRESH_DEBOUNCE_MS);
      } else if (e.type === 'engagement' && e.ref) {
        const k = refKey(e.ref);
        if (wanted.has(k) || get().engagement[k]) {
          engagementAt.delete(k);
          void fetchEngagement([e.ref]);
        }
        if (get().comments[k]) void get().loadComments(e.ref);
      }
    };

    const sweep = () => {
      const t = now();
      const s = get();
      const feed = s.feed.filter((i) => i.kind !== 'note' || !expired(i.note, t));
      const gone = Object.entries(s.notes).filter(([id, n]) => isUserId(id) && expired(n, t));
      const mineExpired = s.mine.note && expired(s.mine.note, t);
      if (feed.length === s.feed.length && gone.length === 0 && !mineExpired) return;
      set((cur) => {
        const mine = mineExpired ? { ...cur.mine, note: null } : cur.mine;
        const notes = Object.fromEntries(Object.entries(cur.notes).filter(([id, n]) => !isUserId(id) || !expired(n, t)));
        return { feed, mine, notes };
      });
    };

    /**
     * The low-urgency data is polled, not pushed: the first page of the feed (which carries the hearts and comment counts of what it
     * lists), the counts of anything else on screen, and the few comment threads that are open. Only while the page is visible.
     */
    const poll = () => {
      if (!getApi()) return;
      recover();
      if (get().feedStatus === 'ready') void get().refreshFeed();
      const t = now();
      const due = [...wanted.values()].map((w) => w.ref).filter((r) => t - (engagementAt.get(refKey(r)) ?? 0) >= ENGAGEMENT_STALE_MS);
      if (due.length > 0) void fetchEngagement(due);
      const threads = [...wanted.values()].map((w) => w.ref).filter((r) => r.kind === 'note' && get().comments[refKey(r)]?.status === 'ready');
      for (const ref of threads.slice(0, POLL_THREADS)) void get().loadComments(ref);
    };

    const stop = () => {
      unsubscribe?.();
      unsubscribe = null;
      stopSweep?.();
      stopSweep = null;
      stopPoll?.();
      stopPoll = null;
      clearTimeout(refreshTimer);
      removeListeners?.();
      removeListeners = null;
      stopNet?.();
      stopNet = null;
    };

    /** The connection is back (or it is time for another look): read again what gave up — only that; nothing that loaded is asked twice. */
    const recover = () => {
      if (!getApi()) return;
      const s = get();
      if (s.messagesStatus === 'error') void s.loadMessages();
      if (s.feedStatus === 'error') void s.refreshFeed();
      if (mineFailed) void s.loadMine();
    };

    const initial = () => ({
      mine: emptyMine,
      notes: {} as Record<string, Note>,
      feed: [] as FeedItem[],
      feedStatus: 'idle' as Status,
      hasMore: false,
      loadingMore: false,
      engagement: {} as Record<string, Engagement>,
      comments: {} as Record<string, CommentList>,
      messages: [] as ActivityMessage[],
      messagesStatus: 'idle' as Status,
      viewing: null as string | null,
      peers: [] as string[],
      recent: [] as Track[],
    });

    const statusOf = (err: unknown): Status => (err instanceof ActivityError && err.code === 'unavailable' ? 'unavailable' : 'error');

    return {
      ...initial(),

      // ── my note ──

      async loadMine() {
        const api = getApi();
        if (!api) return;
        const era = epoch;
        const edits = mineEdits;
        const [note, visibility] = await Promise.allSettled([api.getMyNote(), api.getNotesVisibility()]);
        if (era !== epoch) return;
        if (edits !== mineEdits) return get().loadMine();
        const unavailable = [note, visibility].some((r) => r.status === 'rejected' && (r.reason as { code?: string })?.code === 'unavailable');
        mineFailed = [note, visibility].some((r) => r.status === 'rejected') && !unavailable;
        set((s) => {
          const mine: MineState = {
            note: note.status === 'fulfilled' ? note.value : s.mine.note,
            visibility: visibility.status === 'fulfilled' ? visibility.value : s.mine.visibility,
            loaded: true,
            unavailable,
          };
          return { mine, notes: deriveNotes({ ...s, mine }, api.me) };
        });
        if (unavailable) unavailableUntil = now() + UNAVAILABLE_MS;
      },

      async postNote({ text, track, visibility }) {
        const api = requireApi();
        const era = epoch;
        mineEdits++;
        if (visibility && visibility !== get().mine.visibility) {
          await api.setNotesVisibility(visibility);
          mineEdits++;
          if (era === epoch) set((s) => ({ mine: { ...s.mine, visibility } }));
        }
        const note = await api.postNote({ text, track });
        mineEdits++;
        if (era !== epoch) return note;
        const item: FeedItem = { kind: 'note', ref: refOfNote(note), at: note.createdAt, note, engagement: NO_ENGAGEMENT };
        set((s) => ({ mine: { ...s.mine, note, loaded: true } }));
        applyFeed(dedupeFeed([item, ...get().feed.filter((i) => i.ref.ownerId !== api.me || i.kind !== 'note')]));
        return note;
      },

      async deleteNote() {
        const api = requireApi();
        const era = epoch;
        mineEdits++;
        await api.deleteMyNote();
        mineEdits++;
        if (era !== epoch) return;
        set((s) => ({ mine: { ...s.mine, note: null } }));
        applyFeed(get().feed.filter((i) => !(i.kind === 'note' && i.ref.ownerId === api.me)));
      },

      async setVisibility(v) {
        const api = requireApi();
        const era = epoch;
        mineEdits++;
        await api.setNotesVisibility(v);
        mineEdits++;
        if (era !== epoch) return;
        set((s) => ({ mine: { ...s.mine, visibility: v, note: v === 'off' ? null : s.mine.note } }));
        if (v === 'off') applyFeed(get().feed.filter((i) => !(i.kind === 'note' && i.ref.ownerId === api.me)));
      },

      // ── the feed ──

      ensureFeed() {
        const t = now();
        if (!getApi() || t < unavailableUntil) return Promise.resolve();
        if (feedPromise) return feedPromise;
        const { feedStatus } = get();
        if (feedStatus === 'ready' || feedStatus === 'unavailable' || (feedStatus === 'error' && t - lastFeedTry < RETRY_MS)) return Promise.resolve();
        return get().refreshFeed();
      },

      refreshFeed() {
        const api = getApi();
        if (!api || now() < unavailableUntil) return Promise.resolve();
        if (feedPromise) {
          feedAgain = true;
          return feedPromise;
        }
        const era = epoch;
        lastFeedTry = now();
        if (get().feedStatus !== 'ready') set({ feedStatus: 'loading' });
        const requestedAt = now();
        const run = (async () => {
          try {
            const raw = await api.feed({ limit: FEED_PAGE });
            if (era !== epoch) return;
            const full = raw.length >= FEED_PAGE; // (a page is full by what the server sent, not by what is left after hiding)
            const page = feedWithout(raw, hiddenNow());
            const merged = mergeFeedHead(get().feed, page, full);
            // (older pages were loaded already: whether there is more after them is known, and this page says nothing about it)
            applyFeed(merged, { feedStatus: 'ready', hasMore: merged.length > page.length ? get().hasMore : full }, requestedAt);
            void get().loadPeers();
          } catch (err) {
            if (era !== epoch) return;
            const status = statusOf(err);
            if (status === 'unavailable') unavailableUntil = now() + UNAVAILABLE_MS;
            set((s) => ({ feedStatus: s.feed.length > 0 && status === 'error' ? 'ready' : status }));
          } finally {
            feedPromise = null;
            if (feedAgain && era === epoch) {
              feedAgain = false;
              void get().refreshFeed();
            }
          }
        })();
        feedPromise = run;
        return run;
      },

      async loadMoreFeed() {
        const api = getApi();
        const { feed, hasMore, loadingMore } = get();
        const last = feed.at(-1);
        if (!api || !hasMore || loadingMore || !last) return;
        const era = epoch;
        set({ loadingMore: true });
        const requestedAt = now();
        try {
          const raw = await api.feed({ limit: FEED_PAGE, before: last.at });
          if (era !== epoch) return;
          const page = feedWithout(raw, hiddenNow());
          applyFeed(dedupeFeed([...get().feed, ...page]), { hasMore: raw.length >= FEED_PAGE, loadingMore: false }, requestedAt);
        } catch (err) {
          if (era === epoch) set({ loadingMore: false });
          throw err;
        }
      },

      async loadPeers() {
        if (!deps.peers || allPeers) return;
        const era = epoch;
        try {
          const peers = await deps.peers();
          if (era !== epoch) return;
          allPeers = peers;
          set({ peers: peersWithout(peers, hiddenNow()) });
        } catch {
          /* the feed still works without "listening now" */
        }
      },

      watchNote(ownerId) {
        if (!isUserId(ownerId)) void loadDemoNotes();
        else if (getApi()) void get().ensureFeed();
        return () => {};
      },

      // ── hearts ──

      watchEngagement(ref) {
        const k = refKey(ref);
        wanted.set(k, { ref, n: (wanted.get(k)?.n ?? 0) + 1 });
        scheduleEngagement();
        let released = false;
        return () => {
          if (released) return;
          released = true;
          const w = wanted.get(k);
          if (!w || w.n <= 1) wanted.delete(k);
          else w.n -= 1;
        };
      },

      async toggleLike(ref, context) {
        refuseHidden(ref.ownerId);
        const api = apiFor(ref.ownerId);
        const k = refKey(ref);
        const era = epoch;
        const current = get().engagement[k] ?? NO_ENGAGEMENT;
        const want = !current.likedByMe;
        heartTouched.set(k, now());
        setEngagement(k, { ...current, likedByMe: want, likes: Math.max(0, current.likes + (want ? 1 : -1)) });
        const running = likes.get(k);
        if (running) {
          running.wanted = want; // the request in flight picks up the latest wish when it finishes
          return;
        }
        const st = { base: current, wanted: want, running: true };
        likes.set(k, st);
        let serverLiked = current.likedByMe;
        try {
          while (serverLiked !== st.wanted) {
            const target = st.wanted;
            if (target) await api.like(ref, context);
            else await api.unlike(ref);
            if (era !== epoch) return; // signed out meanwhile: what is left would be sent as the next account
            serverLiked = target;
            st.base = { ...st.base, likedByMe: target, likes: Math.max(0, st.base.likes + (target ? 1 : -1)) };
          }
        } catch (err) {
          if (era === epoch) setEngagement(k, st.base); // what the server last confirmed
          throw err;
        } finally {
          if (era === epoch) {
            likes.delete(k);
            heartTouched.set(k, now());
          }
        }
      },

      // ── comments ──

      async loadComments(ref) {
        const k = refKey(ref);
        const era = epoch;
        if (isHiddenId(ref.ownerId)) return; // someone I muted or blocked: nothing under their note is shown (or asked for)
        const edits = commentEdits.get(k);
        const had = get().comments[k];
        set((s) => ({ comments: { ...s.comments, [k]: { ...(had ?? NO_COMMENTS), status: had?.status === 'ready' ? 'ready' : 'loading' } } }));
        try {
          const raw = await apiFor(ref.ownerId).comments(ref, { limit: COMMENTS_PAGE });
          if (era !== epoch) return;
          if (edits !== commentEdits.get(k)) return get().loadComments(ref); // I wrote or deleted one meanwhile: this answer is older than that
          const page = commentsWithout(raw, hiddenNow()); // (a page is full by what the server sent, not by what is left after hiding)
          set((s) => {
            const cur = s.comments[k] ?? NO_COMMENTS;
            // keep what we hold that is older than this page (loaded earlier) and anything still being sent
            const oldest = raw.length >= COMMENTS_PAGE ? ([...raw].map((c) => c.createdAt).sort()[0] ?? '') : '';
            const keep = commentsWithout(cur.items, hiddenNow()).filter(
              (c) => c.id.startsWith('pending:') || (oldest && c.createdAt < oldest && !page.some((p) => p.id === c.id)),
            );
            const items = [...new Map([...keep, ...page].map((c) => [c.id, c])).values()].sort(
              (a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id),
            );
            return {
              comments: {
                ...s.comments,
                [k]: {
                  items,
                  status: 'ready',
                  more: raw.length >= COMMENTS_PAGE ? (keep.some((c) => !c.id.startsWith('pending:')) ? cur.more : true) : false,
                  loadingMore: false,
                },
              },
            };
          });
        } catch (err) {
          if (era === epoch)
            set((s) => {
              const cur = s.comments[k] ?? NO_COMMENTS;
              const status = statusOf(err);
              // (a refresh that failed leaves the thread as it was, so the poll goes on trying)
              return {
                comments: { ...s.comments, [k]: { ...cur, status: cur.status === 'ready' && status === 'error' ? 'ready' : status, loadingMore: false } },
              };
            });
        }
      },

      async loadMoreComments(ref) {
        const k = refKey(ref);
        const cur = get().comments[k];
        const oldest = cur?.items.find((c) => !c.id.startsWith('pending:'));
        if (!cur?.more || cur.loadingMore || !oldest) return;
        const era = epoch;
        set((s) => ({ comments: { ...s.comments, [k]: { ...cur, loadingMore: true } } }));
        try {
          const raw = await apiFor(ref.ownerId).comments(ref, { limit: COMMENTS_PAGE, before: oldest.createdAt });
          if (era !== epoch) return;
          const page = commentsWithout(raw, hiddenNow());
          set((s) => {
            const c = s.comments[k] ?? NO_COMMENTS;
            const items = [...new Map([...page, ...c.items].map((x) => [x.id, x])).values()].sort(
              (a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id),
            );
            return { comments: { ...s.comments, [k]: { ...c, items, more: raw.length >= COMMENTS_PAGE, loadingMore: false } } };
          });
        } catch (err) {
          if (era === epoch) set((s) => ({ comments: { ...s.comments, [k]: { ...(s.comments[k] ?? NO_COMMENTS), loadingMore: false } } }));
          throw err;
        }
      },

      async addComment(ref, body, context) {
        refuseHidden(ref.ownerId);
        const api = apiFor(ref.ownerId);
        const k = refKey(ref);
        const era = epoch;
        const pending: Comment = {
          id: `pending:${now()}:${Math.random().toString(36).slice(2, 8)}`,
          ref,
          authorId: api.me,
          body,
          createdAt: new Date(now()).toISOString(),
        };
        const bump = (d: number) =>
          set((s) => {
            const e = s.engagement[k] ?? NO_ENGAGEMENT;
            return { engagement: { ...s.engagement, [k]: { ...e, comments: Math.max(0, e.comments + d) } } };
          });
        set((s) => {
          const cur = s.comments[k] ?? { ...NO_COMMENTS, status: 'ready' as Status };
          return { comments: { ...s.comments, [k]: { ...cur, items: [...cur.items, pending] } } };
        });
        bump(1);
        commentsEdited(k);
        try {
          const saved = await api.addComment(ref, body, context);
          if (era !== epoch) return;
          commentsEdited(k);
          set((s) => {
            const cur = s.comments[k] ?? NO_COMMENTS;
            const items = [...cur.items.filter((c) => c.id !== pending.id && c.id !== saved.id), saved].sort(
              (a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id),
            );
            return { comments: { ...s.comments, [k]: { ...cur, items } } };
          });
        } catch (err) {
          if (era === epoch) {
            set((s) => {
              const cur = s.comments[k];
              return cur ? { comments: { ...s.comments, [k]: { ...cur, items: cur.items.filter((c) => c.id !== pending.id) } } } : s;
            });
            bump(-1);
          }
          throw err;
        }
      },

      async deleteComment(ref, id) {
        const k = refKey(ref);
        const era = epoch;
        const before = get().comments[k];
        const removed = before?.items.find((c) => c.id === id);
        if (!before || !removed) return;
        set((s) => ({ comments: { ...s.comments, [k]: { ...before, items: before.items.filter((c) => c.id !== id) } } }));
        setEngagement(k, { ...(get().engagement[k] ?? NO_ENGAGEMENT), comments: Math.max(0, (get().engagement[k] ?? NO_ENGAGEMENT).comments - 1) });
        commentsEdited(k);
        try {
          if (!id.startsWith('pending:')) await apiFor(ref.ownerId).deleteComment(id);
          if (era !== epoch) return;
          commentsEdited(k);
          // (a refresh that was answered before the server let go of it may have brought it back)
          set((s) => {
            const cur = s.comments[k];
            return cur ? { comments: { ...s.comments, [k]: { ...cur, items: cur.items.filter((c) => c.id !== id) } } } : s;
          });
        } catch (err) {
          if (era === epoch) {
            set((s) => {
              const cur = s.comments[k] ?? before;
              const items = [...cur.items.filter((c) => c.id !== id), removed].sort(
                (a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id),
              );
              return { comments: { ...s.comments, [k]: { ...cur, items } } };
            });
            setEngagement(k, { ...(get().engagement[k] ?? NO_ENGAGEMENT), comments: (get().engagement[k] ?? NO_ENGAGEMENT).comments + 1 });
          }
          throw err;
        }
      },

      // ── messages ──

      async loadMessages() {
        const api = getApi();
        if (!api) return;
        const era = epoch;
        if (get().messagesStatus !== 'ready') set({ messagesStatus: 'loading' });
        try {
          const page = await api.messages({ limit: MESSAGES_PAGE });
          if (era !== epoch) return;
          putMessages(page);
          set({ messagesStatus: 'ready' });
          readOnScreen();
        } catch (err) {
          if (era === epoch) set({ messagesStatus: statusOf(err) });
        }
      },

      async loadThread(personId, before) {
        const api = getApi();
        // a simulated person has no activity messages: never ask the database about an id that isn't an account
        if (!api || !isUserId(personId) || isHiddenId(personId)) return 0;
        const era = epoch;
        const page = await api.messages({ with: personId, limit: MESSAGES_PAGE, before });
        if (era !== epoch) return 0;
        const have = new Set(get().messages.map((m) => m.id));
        putMessages(page);
        readOnScreen();
        return page.filter((m) => !have.has(m.id)).length;
      },

      async sendReply(to, body, context) {
        refuseHidden(to);
        const api = apiFor(to);
        const era = epoch;
        const sent = await api.sendReply(to, body, context);
        if (era === epoch) putMessages([sent]);
        return sent;
      },

      async markThreadRead(personId) {
        const api = getApi();
        const mine = me();
        if (!api || !mine || !isUserId(personId)) return;
        const unread = get().messages.filter((m) => counterpart(m, mine) === personId && isUnreadForMe(m, mine));
        sink?.resolve(`activity:${personId}:`);
        if (unread.length === 0) return;
        const at = new Date(now()).toISOString();
        set((s) => ({ messages: s.messages.map((m) => (unread.some((u) => u.id === m.id) ? { ...m, readAt: at } : m)) }));
        try {
          await api.markRead({ with: personId });
        } catch {
          /* still unread on the server: it shows again next time; nothing to tell the person */
        }
      },

      setViewing(personId) {
        set({ viewing: personId });
        if (personId) void get().markThreadRead(personId);
      },

      noteRecent(track) {
        if (!track) return;
        set((s) => {
          const same = (t: Track) => t.source === track.source && t.title === track.title && t.artist === track.artist;
          if (s.recent[0] && same(s.recent[0])) return s;
          return { recent: [track, ...s.recent.filter((t) => !same(t))].slice(0, RECENT_MAX) };
        });
      },

      hiddenChanged() {
        const hidden = hiddenNow();
        const before = lastHidden;
        lastHidden = new Set(hidden);
        const added = [...hidden].filter((id) => !before.has(id));
        const removed = [...before].filter((id) => !hidden.has(id));
        if (added.length > 0) {
          const mine = me();
          set((s) => {
            const feed = feedWithout(s.feed, hidden);
            const comments: Record<string, CommentList> = {};
            for (const [k, list] of Object.entries(s.comments)) {
              if (hidden.has(ownerOfKey(k))) continue;
              comments[k] = { ...list, items: commentsWithout(list.items, hidden) };
            }
            const engagement = Object.fromEntries(Object.entries(s.engagement).filter(([k]) => !hidden.has(ownerOfKey(k))));
            return {
              feed,
              notes: deriveNotes({ notes: s.notes, feed, mine: s.mine }, mine),
              comments,
              engagement,
              messages: mine ? messagesWithout(s.messages, mine, hidden) : s.messages,
              peers: peersWithout(s.peers, hidden),
              viewing: s.viewing && hidden.has(s.viewing) ? null : s.viewing,
            };
          });
          for (const id of added) sink?.dismiss?.(`activity:${id}:`);
          for (const k of [...engagementAt.keys()]) if (hidden.has(ownerOfKey(k))) engagementAt.delete(k); // (so counts are read afresh if they come back)
        }
        for (const id of added) toRestore.delete(id);
        if (removed.length > 0) {
          for (const id of removed) toRestore.add(id);
          // (the people to follow are known already; everything else waits for the server — see `hiddenSettled`)
          if (allPeers) set({ peers: peersWithout(allPeers, hidden) });
        }
      },

      hiddenSettled() {
        const hidden = hiddenNow();
        // The server has caught up with the list. What it counts under a note that stays (mine, someone else's) no longer holds a heart or a comment
        // from a person just hidden — or does again for one just taken off — and counts held from before say otherwise: read the ones on screen now,
        // and any other when it is next looked at, instead of leaving them wrong until the next poll.
        if (engagementAt.size > 0) {
          engagementAt.clear();
          if (wanted.size > 0) scheduleEngagement();
        }
        const back = [...toRestore].filter((id) => !hidden.has(id));
        toRestore = new Set();
        if (back.length === 0) return;
        // what they sent while hidden was kept by the server: read it again (only what has been read at all — nothing new is started)
        if (get().feedStatus === 'ready') void get().refreshFeed();
        if (get().messagesStatus === 'ready') void get().loadMessages();
        for (const k of Object.keys(get().comments)) {
          const ref = refFromKey(k);
          if (ref && back.includes(ref.ownerId)) void get().loadComments(ref);
        }
        for (const w of wanted.values()) if (back.includes(w.ref.ownerId)) engagementAt.delete(refKey(w.ref));
        if (wanted.size > 0) scheduleEngagement();
      },

      reset() {
        epoch++;
        stop();
        wanted.clear();
        engagementAt.clear();
        likes.clear();
        heartTouched.clear();
        commentEdits.clear();
        clearTimeout(engagementTimer);
        engagementTimer = undefined;
        feedPromise = null;
        feedAgain = false;
        unavailableUntil = 0;
        lastFeedTry = 0;
        engagementFails = 0;
        engagementRetryAt = 0;
        demoLoaded = false;
        mineFailed = false;
        allPeers = null;
        lastHidden = NOBODY;
        toRestore = new Set();
        // the simulated people's notes stay known: they are not this account's data
        set((s) => ({ ...initial(), notes: Object.fromEntries(Object.entries(s.notes).filter(([id]) => !isUserId(id))) }));
      },

      async start() {
        const api = getApi();
        if (!api || unsubscribe) return;
        unsubscribe = api.subscribe(onEvent);
        stopSweep ??= visiblePoll(sweep, SWEEP_MS, { resumeAfterMs: 0, visible });
        stopPoll ??= visiblePoll(poll, POLL_MS, { visible });
        if (!removeListeners && typeof document !== 'undefined') {
          // The inbox stream stays open while the page is hidden, so a return only needs a re-read after a long absence (sleep, offline).
          let at = now();
          const back = () => {
            if (visible() && now() - at >= INBOX_RESYNC_MS) {
              at = now();
              void get().loadMessages();
            }
          };
          document.addEventListener('visibilitychange', back);
          window.addEventListener('focus', back);
          removeListeners = () => {
            document.removeEventListener('visibilitychange', back);
            window.removeEventListener('focus', back);
          };
        }
        stopNet ??= (deps.net ?? connectivity).onBackOnline(recover);
        await Promise.all([get().loadMine(), get().loadMessages()]);
      },
    };
  });
}

export const selectUnreadActivity = (me: string | null) => (s: Pick<ActivityState, 'messages'>) => (me ? unreadTotal(s.messages, me) : 0);
