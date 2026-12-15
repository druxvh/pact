import { useEffect, useMemo, useState } from 'react';
import { useOffline, useOnlineEpoch } from '@/lib/offlineHooks';
import type { SlotMap } from './cache';
import { CATALOG } from './catalog';
import { AUTO_REFRESH_MS, useFeedStore } from './feedStore';
import { feedsForView, languageName, rankEntries, refOfCustom, refOfSource, savedToEntry, toEntries } from './logic';
import { useDiscoverStore } from './store';
import type { CustomFeed, Entry, FeedRef, SavedArticle, View } from './types';

/** Re-render every `ms` (so "3m ago" keeps up) — returns the current time. */
export function useNow(ms = 60_000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), ms);
    return () => window.clearInterval(t);
  }, [ms]);
  return now;
}

/** One listed source that couldn't be read at its last attempt. `hasStories` = earlier stories from it are still on the page. */
export type FeedProblem = { feed: FeedRef; reason: string; hasStories: boolean };

export type DiscoverFeed = {
  /** The feeds this view is made of, before the language filter. */
  feeds: FeedRef[];
  /** The feeds actually listed: `feeds` narrowed to the chosen language. */
  listed: FeedRef[];
  entries: Entry[];
  /** The languages this view has sources in, when more than one (otherwise there is nothing to choose between). English first. */
  languages: string[];
  /** The language in effect: 'all', or one of `languages`. */
  language: string;
  /** Listed feeds whose last attempt failed, with why. */
  problems: FeedProblem[];
  /** The problems that left a feed with nothing to show (never loaded). */
  failed: FeedRef[];
  loading: boolean;
  /** There is no connection right now (the page shows what is saved on this device and says so; it loads again by itself when it is back). */
  offline: boolean;
  error: ReturnType<typeof useFeedStore.getState>['error'];
  /** When the newest data in this view was read by the server (ms), or null. */
  updatedAt: number | null;
  /** The function asked us to slow down: refreshing does nothing for a minute. */
  paused: boolean;
  /** Read everything again now (the person pressed refresh). */
  refresh: () => void;
  /** Read again only what failed. */
  retryFailed: () => void;
};

/** A feed's language: the catalog's for a catalog source, the feed's own declaration (else English) for one the person added. */
const languageOf = (feed: FeedRef, slots: SlotMap): string => (feed.custom ? slots[feed.url]?.language || feed.language : feed.language) || 'en';

/**
 * The articles for one view, painted from what is already on the device and refreshed in the background — on arrival (for
 * anything stale), when the tab becomes visible again, and every ~15 minutes while open.
 */
export function useDiscoverFeed(view: View): DiscoverFeed {
  const followedSources = useDiscoverStore((s) => s.followedSources);
  const followedTopics = useDiscoverStore((s) => s.followedTopics);
  const customFeeds = useDiscoverStore((s) => s.customFeeds);
  const hiddenSources = useDiscoverStore((s) => s.hiddenSources);
  const saved = useDiscoverStore((s) => s.saved);
  const chosen = useDiscoverStore((s) => s.language);
  const slots = useFeedStore((s) => s.slots);
  const pending = useFeedStore((s) => s.pending);
  const error = useFeedStore((s) => s.error);
  const pausedUntil = useFeedStore((s) => s.pausedUntil);
  const load = useFeedStore((s) => s.load);
  const offline = useOffline();
  /** Changes each time the connection comes back: whatever could not be read while it was gone is read now. */
  const epoch = useOnlineEpoch();

  const feeds = useMemo(
    () => feedsForView(view, { followedSources, followedTopics, customFeeds, hiddenSources }),
    [view, followedSources, followedTopics, customFeeds, hiddenSources],
  );

  // The language filter: offered only when the view really has more than one language in it.
  const languages = useMemo(() => {
    const found = new Set(feeds.map((f) => languageOf(f, slots)));
    return found.size > 1 ? [...found].sort((a, b) => (a === 'en' ? -1 : b === 'en' ? 1 : languageName(a).localeCompare(languageName(b)))) : [];
  }, [feeds, slots]);
  const language = languages.includes(chosen) ? chosen : 'all';
  const listed = useMemo(() => (language === 'all' ? feeds : feeds.filter((f) => languageOf(f, slots) === language)), [feeds, language, slots]);
  const listedKey = listed.map((f) => f.url).join('\n');

  // biome-ignore lint/correctness/useExhaustiveDependencies: `listedKey` is the content of `listed`; the array identity changes more often than that; `epoch` is a trigger
  useEffect(() => {
    if (listed.length) void load(listed);
  }, [listedKey, load, epoch]);

  // Staying fresh: whenever the tab comes back, and every 15 minutes it stays open. Both only fetch what is stale.
  // biome-ignore lint/correctness/useExhaustiveDependencies: as above
  useEffect(() => {
    if (!listed.length) return;
    const refresh = () => {
      if (document.visibilityState === 'visible') void load(listed);
    };
    const t = window.setInterval(refresh, AUTO_REFRESH_MS);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      window.clearInterval(t);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [listedKey, load]);

  // re-render when a pause ends, so the refresh button comes back on time
  const [, wake] = useState(0);
  useEffect(() => {
    const ms = pausedUntil - Date.now();
    if (ms <= 0) return;
    const t = window.setTimeout(() => wake((n) => n + 1), ms + 50);
    return () => window.clearTimeout(t);
  }, [pausedUntil]);

  const entries = useMemo(() => {
    if (view === 'saved') return [...saved].sort((a, b) => Date.parse(b.savedAt) - Date.parse(a.savedAt)).map(savedToEntry);
    return rankEntries(listed.flatMap((f) => toEntries(f, slots[f.url]?.items ?? [])));
  }, [view, saved, listed, slots]);

  const updatedAt = useMemo(() => {
    const times = listed.map((f) => slots[f.url]?.at ?? 0).filter((t) => t > 0);
    return times.length ? Math.max(...times) : null;
  }, [listed, slots]);

  const problems = useMemo<FeedProblem[]>(
    () =>
      listed.flatMap((feed) => {
        const slot = slots[feed.url];
        return slot?.error ? [{ feed, reason: slot.error, hasStories: slot.items.length > 0 }] : [];
      }),
    [listed, slots],
  );
  const failed = useMemo(() => problems.filter((p) => !p.hasStories).map((p) => p.feed), [problems]);

  return {
    feeds,
    listed,
    entries,
    languages,
    language,
    problems,
    failed,
    loading: pending > 0 && view !== 'saved',
    offline: offline && view !== 'saved',
    error,
    updatedAt,
    paused: pausedUntil > Date.now(),
    refresh: () => void load(listed, { force: true }),
    retryFailed: () =>
      void load(
        problems.map((p) => p.feed),
        { force: true },
      ),
  };
}

/** Find the full article (with its body) for an id: this view's list first, then anything loaded, then the reading list. */
export function useArticleById(id: string | null, entries: readonly Entry[]): Entry | null {
  const slots = useFeedStore((s) => s.slots);
  const bodies = useFeedStore((s) => s.bodies);
  const saved = useDiscoverStore((s) => s.saved);
  const customFeeds = useDiscoverStore((s) => s.customFeeds);
  return useMemo(() => {
    if (!id) return null;
    const live = findLive(id, slots, customFeeds);
    const inView = entries.find((e) => e.id === id);
    const found = inView ? (inView.contentHtml || !live ? inView : { ...inView, contentHtml: live.contentHtml }) : (live ?? savedEntry(id, saved));
    if (!found) return null;
    const fetched = bodies[id];
    return found.contentHtml || fetched?.status !== 'ready' ? found : { ...found, contentHtml: fetched.html };
  }, [id, entries, slots, bodies, saved, customFeeds]);
}

const savedEntry = (id: string, saved: readonly SavedArticle[]): Entry | null => {
  const s = saved.find((x) => x.id === id);
  return s ? savedToEntry(s) : null;
};

/**
 * What the reader should say about the open story's text. A story whose feed carries the full text but whose list came without
 * it (the list gives out text only up to a size budget per feed, and the on-device cache keeps none) has it fetched on demand.
 * `null` = nothing to wait for or explain: it has its text, or its feed only ever gives a summary.
 */
export function useArticleBody(entry: Entry | null): 'loading' | 'failed' | null {
  const loadBody = useFeedStore((s) => s.loadBody);
  const state = useFeedStore((s) => (entry ? s.bodies[entry.id] : undefined));
  const wanted = !!entry && !entry.contentHtml && entry.words >= 40 && entry.feedUrl !== '';
  const id = entry?.id;
  const feedUrl = entry?.feedUrl ?? '';
  const epoch = useOnlineEpoch(); // the connection came back: ask again for a text that couldn't be fetched while it was gone
  // biome-ignore lint/correctness/useExhaustiveDependencies: `epoch` is a trigger
  useEffect(() => {
    if (wanted && id) void loadBody({ id, feedUrl });
  }, [wanted, id, feedUrl, loadBody, epoch]);
  if (!entry || entry.contentHtml) return null;
  if (!wanted) return entry.words >= 40 ? 'failed' : null; // from the reading list (no feed to ask) — or a summary-only feed
  return state?.status === 'failed' ? 'failed' : 'loading';
}

function findLive(id: string, slots: SlotMap, customFeeds: readonly CustomFeed[]): Entry | null {
  const refs = new Map<string, FeedRef>([...CATALOG.map(refOfSource), ...customFeeds.map(refOfCustom)].map((r) => [r.url, r]));
  for (const [url, slot] of Object.entries(slots)) {
    const a = slot.items.find((x) => x.id === id);
    const ref = refs.get(url);
    if (a && ref) return toEntries(ref, [a])[0] ?? null;
  }
  return null;
}
