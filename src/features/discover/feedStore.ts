import { create } from 'zustand';
import { isOffline } from '@/lib/offline';
import { describeFeedsError, type FeedsError, type FeedsErrorCode, getDiscoverApi } from './api';
import { loadCache, type Slot, type SlotMap, saveCache } from './cache';
import { chunk, FEEDS_PER_REQUEST, ITEMS_PER_FEED } from './logic';
import type { FeedRef, FeedsResponse } from './types';

/** Fetched feeds younger than this aren't fetched again on navigation (the server caches for 10 minutes too). */
export const STALE_MS = 8 * 60_000;
/** How often an open page checks whether anything is stale. */
export const AUTO_REFRESH_MS = 15 * 60_000;
/** After the function answers "too many requests", nothing more is asked of it for this long (its limit is per minute). */
export const RATE_LIMIT_PAUSE_MS = 60_000;
/** A feed that failed is not asked for again for this long, unless the person asks (a dead feed shouldn't be retried on every click). */
export const RETRY_AFTER_MS = 60_000;
/** Story bodies fetched on demand are kept in memory for this many stories. */
const BODIES_KEPT = 30;

export type BodyState = { status: 'loading' } | { status: 'failed' } | { status: 'ready'; html: string };

type FeedState = {
  slots: SlotMap;
  /** Requests in flight. */
  pending: number;
  /** The last whole-request failure, until a request succeeds. */
  error: FeedsErrorCode | null;
  /** While `Date.now()` is before this, nothing is asked of the function (it said "rate_limited"). */
  pausedUntil: number;
  /** Full texts fetched on demand for stories that came without one, by story id. In memory only. */
  bodies: Record<string, BodyState>;
  /** Read feeds (only the stale or missing ones, or all of them with `force` = the person pressed refresh). Resolves when every group has answered. */
  load: (feeds: readonly FeedRef[], opts?: { force?: boolean }) => Promise<void>;
  /** Ask for one story's full text, when its feed carries it but the list came without it. */
  loadBody: (story: { id: string; feedUrl: string }) => Promise<void>;
  /** Put an already-fetched feed in (the "add a feed" probe fetched it). */
  seed: (response: FeedsResponse) => void;
  reset: () => void;
};

/** Never fetched, or old — or a failed one, once a minute has passed (a feed that failed only because there was no connection is not "dead": it is asked again as soon as it is allowed).
 * A time still to come (the device's clock was wrong when it was written) says nothing about how fresh the stories are. */
const needsFetch = (slot: Slot | undefined, now: number): boolean =>
  !slot || (slot.error ? slot.error === 'offline' || now - (slot.triedAt ?? 0) > RETRY_AFTER_MS : slot.at > now || now - slot.at > STALE_MS);

const initialSlots = (): SlotMap => (typeof localStorage === 'undefined' ? {} : loadCache());

const loading = new Set<string>();
let saveTimer: ReturnType<typeof setTimeout> | undefined;
const saveSoon = (get: () => FeedState) => {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => saveCache(get().slots), 400);
};

/**
 * Put an answer into the slots. A feed that was read keeps the time the SERVER read it (it can answer from memory, so this is how
 * old the stories really are) — never newer than now, and never older than what is already shown. A feed that failed keeps its old
 * stories and says why it failed.
 */
const merge = (slots: SlotMap, response: FeedsResponse, now: number): SlotMap => {
  const next: SlotMap = { ...slots };
  for (const f of response.feeds) {
    const at = Math.min(f.fetchedAt ?? now, now);
    const old = next[f.url];
    if (old && !old.error && old.items.length && old.at > at && old.at <= now) continue; // an older copy than the one on screen
    next[f.url] = { at, title: f.title, ...(f.language ? { language: f.language } : {}), items: f.items };
  }
  for (const f of response.failed) {
    const old = next[f.url];
    next[f.url] = {
      at: old?.at ?? 0,
      title: old?.title ?? '',
      ...(old?.language ? { language: old.language } : {}),
      items: old?.items ?? [],
      error: f.reason,
      triedAt: now,
    };
  }
  return next;
};

/** The whole request failed (offline, signed out, rate limited, function down): these feeds keep what they had, marked with why. */
const markFailed = (slots: SlotMap, urls: readonly string[], code: FeedsErrorCode, now: number): SlotMap =>
  merge(slots, { feeds: [], failed: urls.map((url) => ({ url, reason: code })) }, now);

export const useFeedStore = create<FeedState>()((set, get) => ({
  slots: initialSlots(),
  pending: 0,
  error: null,
  pausedUntil: 0,
  bodies: {},

  load: async (feeds, opts) => {
    const now = Date.now();
    if (now < get().pausedUntil) return; // it just told us to slow down; the page says so and keeps what it has
    const { slots } = get();
    const urls = [...new Set(feeds.map((f) => f.url).filter((url) => !loading.has(url) && (opts?.force || needsFetch(slots[url], now))))];
    if (!urls.length) return;
    // No connection: nothing is asked (and nothing is marked as failed) — the page shows what is saved, says so, and the view loads again by
    // itself when the connection is back (useDiscoverFeed).
    if (isOffline()) return;
    for (const u of urls) loading.add(u);
    set((s) => ({ pending: s.pending + 1 }));
    try {
      const api = await getDiscoverApi();
      const failures: FeedsErrorCode[] = [];
      let answered = 0;
      // Groups go out together and are put on the page as each one answers: a slow publisher holds up its own group, not the page.
      await Promise.all(
        chunk(urls, FEEDS_PER_REQUEST).map(async (group) => {
          try {
            const res = await api.fetchFeeds(group, { limit: ITEMS_PER_FEED, fresh: opts?.force || undefined });
            answered++;
            set((s) => ({ slots: merge(s.slots, res, Date.now()) }));
          } catch (err) {
            const code = (err as Partial<FeedsError>)?.code ?? 'unavailable';
            failures.push(code);
            if (code === 'rate_limited') set({ pausedUntil: Date.now() + RATE_LIMIT_PAUSE_MS });
            set((s) => ({ slots: markFailed(s.slots, group, code, Date.now()) }));
          }
          saveSoon(get);
        }),
      );
      // a whole-request problem is only worth a page-level message when nothing at all came back
      set({ error: answered > 0 ? null : (failures[0] ?? null) });
    } finally {
      for (const u of urls) loading.delete(u);
      set((s) => ({ pending: Math.max(0, s.pending - 1) }));
    }
  },

  loadBody: async (story) => {
    const now = Date.now();
    const current = get().bodies[story.id];
    if (current && current.status !== 'failed') return;
    // (the story being updated moves to the end, so the oldest ones are the ones dropped)
    const put = (state: BodyState) =>
      set((s) => ({ bodies: Object.fromEntries([...Object.entries(s.bodies).filter(([id]) => id !== story.id), [story.id, state]].slice(-BODIES_KEPT)) }));
    if (!story.feedUrl || now < get().pausedUntil || isOffline()) {
      put({ status: 'failed' });
      return;
    }
    put({ status: 'loading' });
    try {
      const api = await getDiscoverApi();
      const res = await api.fetchFeeds([story.feedUrl], { limit: ITEMS_PER_FEED, full: [story.id] });
      const html = res.feeds.flatMap((f) => f.items).find((a) => a.id === story.id)?.contentHtml ?? '';
      put(html ? { status: 'ready', html } : { status: 'failed' });
    } catch (err) {
      if ((err as Partial<FeedsError>)?.code === 'rate_limited') set({ pausedUntil: Date.now() + RATE_LIMIT_PAUSE_MS });
      put({ status: 'failed' });
    }
  },

  seed: (response) => {
    set((s) => ({ slots: merge(s.slots, { feeds: response.feeds, failed: [] }, Date.now()) }));
    saveSoon(get);
  },

  reset: () => {
    loading.clear();
    set({ slots: {}, pending: 0, error: null, pausedUntil: 0, bodies: {} });
  },
}));

/** What the page says when the whole request failed. */
export const errorMessage = (code: FeedsErrorCode | null): string | null => (code ? describeFeedsError(code) : null);

export type { Slot };
