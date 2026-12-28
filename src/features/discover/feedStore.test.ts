import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { connectivity } from '@/lib/offline';
import { freezePersistence, resetPersistenceForTests } from '@/lib/persist';
import { type DiscoverApi, FeedsError, setDiscoverApi } from './api';
import { DISCOVER_CACHE_KEY, loadCache, parseCache, saveCache, trimForCache } from './cache';
import { CATALOG } from './catalog';
import { RATE_LIMIT_PAUSE_MS, RETRY_AFTER_MS, STALE_MS, useFeedStore } from './feedStore';
import { FEEDS_PER_REQUEST, refOfSource, toArticle, URLS_PER_REQUEST } from './logic';
import { fixtureArticles, memoryDiscoverApi, svgImage } from './memoryApi';
import type { Article, FeedsResponse } from './types';

const ref = (id: string) => refOfSource(CATALOG.find((s) => s.id === id) as (typeof CATALOG)[number]);
const spy = (api: DiscoverApi = memoryDiscoverApi({ delayMs: 0 })) => {
  const calls: string[][] = [];
  const wrapped: DiscoverApi = {
    fetchFeeds: (urls, opts) => {
      calls.push(urls);
      return api.fetchFeeds(urls, opts);
    },
  };
  return { api: wrapped, calls };
};

describe('feed store (stale-while-revalidate)', () => {
  beforeEach(() => {
    localStorage.clear();
    useFeedStore.getState().reset();
  });
  afterEach(() => {
    setDiscoverApi(null);
    vi.useRealTimers();
  });

  it('loads feeds into slots, with their articles', async () => {
    const { api, calls } = spy();
    setDiscoverApi(api);
    await useFeedStore.getState().load([ref('bbc-news'), ref('the-verge')]);
    const { slots, pending, error } = useFeedStore.getState();
    expect(calls).toHaveLength(1);
    expect(Object.keys(slots)).toEqual([ref('bbc-news').url, ref('the-verge').url]);
    expect(slots[ref('bbc-news').url]?.items.length).toBeGreaterThan(3);
    expect(pending).toBe(0);
    expect(error).toBeNull();
  });

  it('does not fetch again while the data is fresh, but does once it is stale, or when forced', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const { api, calls } = spy();
    setDiscoverApi(api);
    const feeds = [ref('nasa')];
    await useFeedStore.getState().load(feeds);
    await useFeedStore.getState().load(feeds);
    expect(calls).toHaveLength(1);
    vi.setSystemTime(Date.now() + STALE_MS - 1000);
    await useFeedStore.getState().load(feeds);
    expect(calls).toHaveLength(1);
    vi.setSystemTime(Date.now() + 2000);
    await useFeedStore.getState().load(feeds);
    expect(calls).toHaveLength(2);
    await useFeedStore.getState().load(feeds, { force: true });
    expect(calls).toHaveLength(3);
  });

  it('shares one request between overlapping loads of the same feed', async () => {
    const { api, calls } = spy(memoryDiscoverApi({ delayMs: 5 }));
    setDiscoverApi(api);
    await Promise.all([useFeedStore.getState().load([ref('nasa')]), useFeedStore.getState().load([ref('nasa')])]);
    expect(calls).toHaveLength(1);
  });

  it('asks for six feeds per request, so one slow publisher holds up few others (and never more than the function takes)', async () => {
    const { api, calls } = spy();
    setDiscoverApi(api);
    await useFeedStore.getState().load(CATALOG.slice(0, 30).map(refOfSource));
    expect(calls.length).toBe(5);
    for (const urls of calls) expect(urls.length).toBeLessThanOrEqual(FEEDS_PER_REQUEST);
    expect(FEEDS_PER_REQUEST).toBeLessThanOrEqual(URLS_PER_REQUEST);
  });

  it('keeps showing the old articles when a refresh fails, and says so', async () => {
    setDiscoverApi(memoryDiscoverApi({ delayMs: 0 }));
    const feeds = [ref('wired')];
    await useFeedStore.getState().load(feeds);
    const before = useFeedStore.getState().slots[feeds[0]?.url as string];
    expect(before?.items.length).toBeGreaterThan(0);

    setDiscoverApi({ fetchFeeds: () => Promise.reject(new FeedsError('offline')) });
    await useFeedStore.getState().load(feeds, { force: true });
    const after = useFeedStore.getState();
    expect(after.error).toBe('offline');
    expect(after.slots[feeds[0]?.url as string]?.items).toEqual(before?.items);
    expect(after.slots[feeds[0]?.url as string]?.error).toBe('offline'); // why, not a made-up per-feed reason
    expect(after.pending).toBe(0);
  });

  it('marks single feeds that fail while the rest load', async () => {
    const partial: DiscoverApi = {
      fetchFeeds: async (urls) => {
        const all = await memoryDiscoverApi({ delayMs: 0 }).fetchFeeds(urls.slice(0, 1));
        return { feeds: all.feeds, failed: urls.slice(1).map((url) => ({ url, reason: 'not_found' })) } satisfies FeedsResponse;
      },
    };
    setDiscoverApi(partial);
    await useFeedStore.getState().load([ref('nasa'), ref('quanta')]);
    const { slots, error } = useFeedStore.getState();
    expect(slots[ref('nasa').url]?.error).toBeUndefined();
    expect(slots[ref('quanta').url]).toMatchObject({ error: 'not_found', items: [] });
    expect(error).toBeNull();
  });

  it('does not hammer a feed that just failed, then retries after a minute', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    let n = 0;
    setDiscoverApi({
      fetchFeeds: async (urls) => {
        n++;
        return { feeds: [], failed: urls.map((url) => ({ url, reason: 'unreachable' })) };
      },
    });
    const feeds = [ref('nasa')];
    await useFeedStore.getState().load(feeds);
    await useFeedStore.getState().load(feeds);
    expect(n).toBe(1);
    vi.setSystemTime(Date.now() + 61_000);
    await useFeedStore.getState().load(feeds);
    expect(n).toBe(2);
  });

  it('writes a slim cache soon after loading and paints from it on the next start', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
    setDiscoverApi(memoryDiscoverApi({ delayMs: 0 }));
    await useFeedStore.getState().load([ref('the-verge')]);
    expect(localStorage.getItem(DISCOVER_CACHE_KEY)).toBeNull();
    vi.advanceTimersByTime(500);
    const raw = localStorage.getItem(DISCOVER_CACHE_KEY) as string;
    expect(raw).toBeTruthy();
    expect(raw).not.toContain('<p>'); // no article bodies on disk
    const cached = loadCache();
    expect(cached[ref('the-verge').url]?.items.length).toBeGreaterThan(0);
    expect(cached[ref('the-verge').url]?.items.every((a) => a.contentHtml === '')).toBe(true);
  });

  it('can be seeded with an already-fetched feed', () => {
    useFeedStore.getState().seed({ feeds: [{ url: 'https://example.com/feed.xml', title: 'Ex', items: [] }], failed: [] });
    expect(useFeedStore.getState().slots['https://example.com/feed.xml']?.title).toBe('Ex');
  });
});

describe('feed store: partial failures, honest times, slowing down, story text on demand', () => {
  const story = (id: string, over: Partial<Article> = {}): Article => ({
    ...(toArticle(fixtureArticles(CATALOG[0] as (typeof CATALOG)[number])[0]) as Article),
    id,
    title: `Story ${id}`,
    url: `https://example.com/${id}`,
    ...over,
  });
  const answer = (urls: readonly string[], over: Partial<FeedsResponse['feeds'][number]> = {}): FeedsResponse => ({
    feeds: urls.map((url) => ({ url, title: 'T', items: [story(`s${url.length}x${url.slice(-4)}`.replace(/\W/g, 'a'))], ...over })),
    failed: [],
  });

  beforeEach(() => {
    localStorage.clear();
    useFeedStore.getState().reset();
  });
  afterEach(() => {
    setDiscoverApi(null);
    vi.useRealTimers();
  });

  it('puts each group of feeds on the page as it answers, so a slow publisher holds up only its own group', async () => {
    const first = ['bbc-news', 'npr-news', 'the-guardian', 'nyt', 'pbs-newshour', 'al-jazeera'].map(ref);
    const second = ['the-verge', 'wired'].map(ref);
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    setDiscoverApi({
      fetchFeeds: async (urls) => {
        if (urls.includes(second[0]?.url as string)) await gate;
        return answer(urls);
      },
    });
    const done = useFeedStore.getState().load([...first, ...second]);
    await vi.waitFor(() => expect(useFeedStore.getState().slots[first[0]?.url as string]).toBeDefined());
    expect(useFeedStore.getState().slots[second[0]?.url as string]).toBeUndefined();
    expect(useFeedStore.getState().pending).toBe(1);
    release();
    await done;
    expect(useFeedStore.getState().slots[second[0]?.url as string]).toBeDefined();
    expect(useFeedStore.getState().pending).toBe(0);
  });

  it('when one group fails and another answers, only the failed group’s feeds are marked, and there is no page-level error', async () => {
    const feeds = ['bbc-news', 'npr-news', 'the-guardian', 'nyt', 'pbs-newshour', 'al-jazeera', 'the-verge', 'wired'].map(ref);
    setDiscoverApi({ fetchFeeds: async (urls) => answer(urls) });
    await useFeedStore.getState().load(feeds.slice(6));
    const before = useFeedStore.getState().slots;
    setDiscoverApi({
      fetchFeeds: async (urls) => {
        if (urls.includes(feeds[6]?.url as string)) throw new FeedsError('unavailable');
        return answer(urls);
      },
    });
    await useFeedStore.getState().load(feeds, { force: true });
    const { slots, error } = useFeedStore.getState();
    expect(error).toBeNull();
    for (const f of feeds.slice(0, 6)) expect(slots[f.url]?.error, f.id).toBeUndefined();
    for (const f of feeds.slice(6)) expect(slots[f.url], f.id).toMatchObject({ error: 'unavailable', items: before[f.url]?.items });
  });

  it('keeps the time the server read each feed, never newer than now and never swapping in an older copy', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const f = [ref('nasa'), ref('quanta')];
    const t0 = Date.now();
    setDiscoverApi({
      fetchFeeds: async (urls) => ({
        feeds: urls.map((url, i) => ({ url, title: 'T', items: [story('one')], fetchedAt: i === 0 ? t0 - 9 * 60_000 : t0 + 3_600_000 })),
        failed: [],
      }),
    });
    await useFeedStore.getState().load(f);
    expect(useFeedStore.getState().slots[f[0]?.url as string]?.at).toBe(t0 - 9 * 60_000);
    expect(useFeedStore.getState().slots[f[1]?.url as string]?.at).toBe(t0); // a wrong clock can't make it newer than now
    // an answer from a server instance that read the feed earlier than what is on screen doesn't replace it
    setDiscoverApi({
      fetchFeeds: async (urls) => ({ feeds: urls.map((url) => ({ url, title: 'Older', items: [story('old')], fetchedAt: t0 - 30 * 60_000 })), failed: [] }),
    });
    await useFeedStore.getState().load(f, { force: true });
    expect(useFeedStore.getState().slots[f[0]?.url as string]).toMatchObject({ title: 'T', at: t0 - 9 * 60_000 });
    expect(useFeedStore.getState().slots[f[0]?.url as string]?.items[0]?.id).toBe('one');
    // no time sent (an older function version): now
    setDiscoverApi({ fetchFeeds: async (urls) => answer(urls) });
    await useFeedStore.getState().load([ref('wired')]);
    expect(useFeedStore.getState().slots[ref('wired').url]?.at).toBe(t0);
  });

  it('keeps each feed’s declared language with its stories, and across a refresh that fails', async () => {
    const f = [ref('bbc-mundo')];
    setDiscoverApi({ fetchFeeds: async (urls) => answer(urls, { language: 'es' }) });
    await useFeedStore.getState().load(f);
    expect(useFeedStore.getState().slots[f[0]?.url as string]?.language).toBe('es');
    setDiscoverApi({ fetchFeeds: async (urls) => ({ feeds: [], failed: urls.map((url) => ({ url, reason: 'timeout' })) }) });
    await useFeedStore.getState().load(f, { force: true });
    expect(useFeedStore.getState().slots[f[0]?.url as string]).toMatchObject({ language: 'es', error: 'timeout' });
  });

  it('asks the function to read again ("fresh") only when the person pressed refresh', async () => {
    const seen: Array<boolean | undefined> = [];
    setDiscoverApi({
      fetchFeeds: async (urls, opts) => {
        seen.push(opts?.fresh);
        return answer(urls);
      },
    });
    const f = [ref('nasa')];
    await useFeedStore.getState().load(f);
    await useFeedStore.getState().load(f, { force: true });
    expect(seen).toEqual([undefined, true]);
  });

  it('slows down for a minute when the function says "too many requests": nothing is asked, what is on screen stays, then it asks again', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const f = [ref('nasa')];
    let calls = 0;
    setDiscoverApi({ fetchFeeds: async (urls) => answer(urls) });
    await useFeedStore.getState().load(f);
    const shown = useFeedStore.getState().slots[f[0]?.url as string]?.items;
    setDiscoverApi({
      fetchFeeds: async () => {
        calls++;
        throw new FeedsError('rate_limited');
      },
    });
    await useFeedStore.getState().load(f, { force: true });
    expect(calls).toBe(1);
    expect(useFeedStore.getState().error).toBe('rate_limited');
    expect(useFeedStore.getState().pausedUntil).toBeGreaterThan(Date.now());
    expect(useFeedStore.getState().slots[f[0]?.url as string]?.items).toEqual(shown);
    // pressing refresh again, or navigating, asks nothing
    await useFeedStore.getState().load(f, { force: true });
    await useFeedStore.getState().load([ref('quanta')]);
    expect(calls).toBe(1);
    vi.setSystemTime(Date.now() + RATE_LIMIT_PAUSE_MS + 1000);
    await useFeedStore.getState().load(f, { force: true });
    expect(calls).toBe(2);
  });

  it('retries a failed feed after a minute on its own, but not on every navigation', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    let calls = 0;
    setDiscoverApi({
      fetchFeeds: async (urls) => {
        calls++;
        return { feeds: [], failed: urls.map((url) => ({ url, reason: 'refused' })) };
      },
    });
    const f = [ref('nasa')];
    await useFeedStore.getState().load(f);
    await useFeedStore.getState().load(f);
    expect(calls).toBe(1);
    vi.setSystemTime(Date.now() + RETRY_AFTER_MS + 1000);
    await useFeedStore.getState().load(f);
    expect(calls).toBe(2);
    await useFeedStore.getState().load(f, { force: true }); // the person's "Try again" always asks
    expect(calls).toBe(3);
  });

  describe('a story’s full text, on demand', () => {
    const entry = { id: 'abcd1234', feedUrl: ref('nasa').url };

    it('asks for just that story, keeps its text, and does not ask twice', async () => {
      const asked: Array<{ urls: string[]; opts: unknown }> = [];
      setDiscoverApi({
        fetchFeeds: async (urls, opts) => {
          asked.push({ urls, opts });
          return answer(urls, { items: [story('abcd1234', { contentHtml: '<p>Full text</p>', words: 400 })] });
        },
      });
      await useFeedStore.getState().loadBody(entry);
      expect(asked).toEqual([{ urls: [entry.feedUrl], opts: { limit: 25, full: ['abcd1234'] } }]);
      expect(useFeedStore.getState().bodies.abcd1234).toEqual({ status: 'ready', html: '<p>Full text</p>' });
      await useFeedStore.getState().loadBody(entry);
      expect(asked).toHaveLength(1);
    });

    it('says "failed" when the text isn’t in the answer, when the request fails, or when there is no feed to ask — and a failure can be retried', async () => {
      setDiscoverApi({ fetchFeeds: async (urls) => answer(urls, { items: [story('abcd1234', { contentHtml: '' })] }) });
      await useFeedStore.getState().loadBody(entry);
      expect(useFeedStore.getState().bodies.abcd1234).toEqual({ status: 'failed' });
      setDiscoverApi({ fetchFeeds: async () => Promise.reject(new FeedsError('offline')) });
      await useFeedStore.getState().loadBody(entry);
      expect(useFeedStore.getState().bodies.abcd1234).toEqual({ status: 'failed' });
      await useFeedStore.getState().loadBody({ id: 'saved123', feedUrl: '' });
      expect(useFeedStore.getState().bodies.saved123).toEqual({ status: 'failed' });
      setDiscoverApi({ fetchFeeds: async (urls) => answer(urls, { items: [story('abcd1234', { contentHtml: '<p>Now it works</p>' })] }) });
      await useFeedStore.getState().loadBody(entry);
      expect(useFeedStore.getState().bodies.abcd1234).toMatchObject({ status: 'ready' });
    });

    it('asks nothing while slowing down, and remembers only the last 30 stories', async () => {
      useFeedStore.setState({ pausedUntil: Date.now() + 60_000 });
      let calls = 0;
      setDiscoverApi({
        fetchFeeds: async (urls) => {
          calls++;
          return answer(urls);
        },
      });
      await useFeedStore.getState().loadBody(entry);
      expect(calls).toBe(0);
      expect(useFeedStore.getState().bodies.abcd1234).toEqual({ status: 'failed' });
      useFeedStore.setState({ pausedUntil: 0, bodies: {} });
      for (let i = 0; i < 40; i++) await useFeedStore.getState().loadBody({ id: `story${String(i).padStart(3, '0')}`, feedUrl: entry.feedUrl });
      const kept = Object.keys(useFeedStore.getState().bodies);
      expect(kept).toHaveLength(30);
      expect(kept[0]).toBe('story010');
      expect(kept.at(-1)).toBe('story039');
    });
  });
});

describe('cache', () => {
  const slot = (n: number, at: number) => ({
    at,
    title: 'T',
    items: Array.from({ length: n }, (_, i) => ({
      ...(toArticle(fixtureArticles(CATALOG[0] as (typeof CATALOG)[number])[0]) as NonNullable<ReturnType<typeof toArticle>>),
      id: `id${at}x${i}`,
      contentHtml: '<p>body</p>',
    })),
  });

  it('trims to the item cap, keeping the most recently fetched feeds, and drops bodies', () => {
    const trimmed = trimForCache(
      { 'https://a.example.com/f': slot(30, 1), 'https://b.example.com/f': slot(30, 3), 'https://c.example.com/f': slot(30, 2) },
      50,
    );
    expect(Object.keys(trimmed)).toEqual(['https://b.example.com/f', 'https://c.example.com/f']);
    expect(trimmed['https://c.example.com/f']?.items).toHaveLength(20);
    expect(Object.values(trimmed).every((s) => s.items.every((a) => a.contentHtml === ''))).toBe(true);
  });

  it('reads a cache defensively', () => {
    expect(parseCache(null)).toEqual({});
    expect(parseCache('{broken')).toEqual({});
    expect(parseCache(JSON.stringify({ v: 99, feeds: {} }))).toEqual({});
    expect(
      parseCache(
        JSON.stringify({ v: 1, feeds: { 'http://insecure.example.com/f': { at: 1, items: [] }, 'https://ok.example.com/f': { at: 'x', items: [] } } }),
      ),
    ).toEqual({});
    const good = parseCache(JSON.stringify({ v: 1, feeds: { 'https://ok.example.com/f': { at: 5, title: 'Ok', items: [{ junk: 1 }, slot(1, 1).items[0]] } } }));
    expect(good['https://ok.example.com/f']?.items).toHaveLength(1);
  });

  it('survives storage that throws', () => {
    const set = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('quota');
    });
    expect(() => saveCache({ 'https://a.example.com/f': slot(1, 1) })).not.toThrow();
    set.mockRestore();
  });
});

describe('the in-memory API', () => {
  const api = memoryDiscoverApi({ delayMs: 0, now: () => Date.parse('2026-11-17T12:00:00Z') });

  it('serves realistic, valid articles for every catalog source', async () => {
    for (const group of [CATALOG.slice(0, 12), CATALOG.slice(12, 24), CATALOG.slice(24, 36), CATALOG.slice(36, 48), CATALOG.slice(48, 60), CATALOG.slice(60)]) {
      if (!group.length) continue;
      const res = await api.fetchFeeds(
        group.map((s) => s.feed),
        { limit: 10 },
      );
      expect(res.failed).toEqual([]);
      expect(res.feeds).toHaveLength(group.length);
      for (const f of res.feeds) {
        expect(f.items.length, f.url).toBeGreaterThanOrEqual(5);
        for (const a of f.items) {
          expect(toArticle({ ...a, image: a.image?.startsWith('data:') ? null : a.image }), a.title).not.toBeNull();
          expect(Date.parse(a.publishedAt as string)).toBeLessThan(Date.parse('2026-11-17T12:00:00Z'));
        }
      }
    }
  });

  it('is deterministic, has unique ids across the catalog, and a mix of pictures, bodies and summaries', async () => {
    const all = CATALOG.flatMap((s) => fixtureArticles(s, 1_000_000_000_000));
    expect(all.length).toBeGreaterThanOrEqual(60);
    expect(new Set(all.map((a) => a.id)).size).toBe(all.length);
    expect(fixtureArticles(CATALOG[0] as (typeof CATALOG)[number], 5)).toEqual(fixtureArticles(CATALOG[0] as (typeof CATALOG)[number], 5));
    expect(all.some((a) => a.image === null)).toBe(true);
    expect(all.some((a) => a.image?.startsWith('data:image/svg+xml'))).toBe(true);
    expect(all.some((a) => a.contentHtml && a.words > 100)).toBe(true);
    expect(all.some((a) => !a.contentHtml)).toBe(true);
    expect(svgImage('x')).toBe(svgImage('x'));
  });

  it('honours the limit and answers the special addresses', async () => {
    const res = await api.fetchFeeds(
      [
        CATALOG[0]?.feed as string,
        'https://example.com/feed.xml',
        'https://example.com/hostile.xml',
        'https://example.com/broken.xml',
        'https://unknown.example.org/feed',
      ],
      { limit: 2 },
    );
    expect(res.feeds.map((f) => f.items.length)).toEqual([2, 3, 1]);
    expect(res.feeds[2]?.items[0]?.contentHtml).toContain('<script>');
    expect(res.failed).toEqual([
      { url: 'https://example.com/broken.xml', reason: 'not_a_feed' },
      { url: 'https://unknown.example.org/feed', reason: 'not_found' },
    ]);
  });
});

describe('feed store while offline', () => {
  beforeEach(() => {
    localStorage.clear();
    useFeedStore.getState().reset();
  });
  afterEach(() => {
    setDiscoverApi(null);
    connectivity.reset();
    vi.restoreAllMocks();
  });

  it('asks for nothing, marks nothing as failed, and keeps what it has', async () => {
    const { api, calls } = spy();
    setDiscoverApi(api);
    await useFeedStore.getState().load([ref('nasa')]);
    const before = useFeedStore.getState().slots;
    connectivity.markUnreachable();
    await useFeedStore.getState().load([ref('nasa'), ref('the-verge')], { force: true });
    expect(calls).toHaveLength(1);
    expect(useFeedStore.getState().slots).toBe(before);
    expect(useFeedStore.getState().pending).toBe(0);
    expect(useFeedStore.getState().error).toBeNull();
  });

  it('reads again as soon as it is allowed to: a feed that only failed for lack of a connection is not held back for a minute', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const failing: DiscoverApi = {
      fetchFeeds: async () => {
        throw new FeedsError('offline');
      },
    };
    setDiscoverApi(failing);
    await useFeedStore.getState().load([ref('nasa')]);
    expect(useFeedStore.getState().slots[ref('nasa').url]?.error).toBe('offline');
    const { api, calls } = spy();
    setDiscoverApi(api);
    await useFeedStore.getState().load([ref('nasa')]); // a moment later, the connection is back
    expect(calls).toHaveLength(1);
    expect(useFeedStore.getState().slots[ref('nasa').url]?.error).toBeUndefined();
    vi.useRealTimers();
  });

  it('a story’s full text is not requested while offline', async () => {
    const { api, calls } = spy();
    setDiscoverApi(api);
    connectivity.markUnreachable();
    await useFeedStore.getState().loadBody({ id: 'x', feedUrl: ref('nasa').url });
    expect(calls).toHaveLength(0);
    expect(useFeedStore.getState().bodies.x?.status).toBe('failed');
  });
});

describe('times and wipes', () => {
  const article = (id: string): Article => ({ ...(fixtureArticles(CATALOG[0] as (typeof CATALOG)[number], Date.now())[0] as Article), id });

  it('stories stamped with a time still to come (the clock was wrong when they were saved) are read again, and replaced', async () => {
    const feed = ref('nasa');
    useFeedStore.getState().reset();
    useFeedStore.setState({ slots: { [feed.url]: { at: Date.now() + 90 * 86_400_000, title: 'NASA', items: [article('stale-one')] } } });
    const { api, calls } = spy();
    setDiscoverApi(api);
    await useFeedStore.getState().load([feed]);
    expect(calls).toHaveLength(1);
    const slot = useFeedStore.getState().slots[feed.url];
    expect(slot?.at).toBeLessThanOrEqual(Date.now());
    expect(slot?.items.some((a) => a.id === 'stale-one')).toBe(false);
    setDiscoverApi(null);
  });

  it('a save still on its way when this device’s data is wiped does not bring the feeds back', () => {
    resetPersistenceForTests();
    localStorage.clear();
    freezePersistence();
    saveCache({ 'https://example.com/feed.xml': { at: 1, title: 'Mine', items: [] } });
    expect(localStorage.getItem(DISCOVER_CACHE_KEY)).toBeNull();
    resetPersistenceForTests();
  });
});
