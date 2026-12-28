// Discover's states, rendered for real (happy-dom) against the in-memory API: partial failures, retrying only what failed, the language
// filter, pausing after "too many requests", and what the reader says about a story's text.
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { TooltipProvider } from '@/components/ui';
import { useNavStore } from '@/store/useNavStore';
import { type DiscoverApi, FeedsError, setDiscoverApi } from './api';
import { CATALOG, STARTER_SOURCES } from './catalog';
import { DiscoverView } from './DiscoverView';
import { RATE_LIMIT_PAUSE_MS, useFeedStore } from './feedStore';
import { EXCERPT_WORDS } from './logic';
import { memoryDiscoverApi } from './memoryApi';
import { Reader } from './Reader';
import { SourcesPopover } from './SourcesPopover';
import { Cover } from './SourceTile';
import { useDiscoverStore } from './store';
import type { Entry } from './types';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const flush = () => act(async () => void (await new Promise((r) => setTimeout(r, 0))));

// An animation's `finished` promise rejects when it is cancelled (in a browser too), and the sliding thumb of the layout switch never listens:
// mark it handled, or unmounting a page mid-animation is reported as an unhandled rejection.
beforeAll(() => {
  const cancel = Animation.prototype.cancel;
  Animation.prototype.cancel = function (this: Animation) {
    this.finished.catch(() => {});
    cancel.call(this);
  };
});

const starterUrls = STARTER_SOURCES.map((id) => CATALOG.find((s) => s.id === id)?.feed as string);

describe('Discover page (smoke)', () => {
  let host: HTMLDivElement;
  let root: Root;
  const text = () => host.textContent ?? '';
  const button = (label: RegExp | string) =>
    [...host.querySelectorAll<HTMLButtonElement>('button')].find((b) =>
      typeof label === 'string' ? b.textContent?.trim() === label : label.test(b.textContent ?? ''),
    );

  const mount = async () => {
    await act(async () => {
      root.render(createElement(TooltipProvider, null, createElement(DiscoverView)));
    });
    await flush();
  };

  /** The in-memory API, remembering what it was asked. */
  const spy = (api: DiscoverApi) => {
    const calls: Array<{ urls: string[]; opts: unknown }> = [];
    const wrapped: DiscoverApi = {
      fetchFeeds: (urls, opts) => {
        calls.push({ urls, opts });
        return api.fetchFeeds(urls, opts);
      },
    };
    return { calls, api: wrapped };
  };

  beforeEach(() => {
    localStorage.clear();
    useFeedStore.getState().reset();
    useDiscoverStore.setState({
      followedSources: [...STARTER_SOURCES],
      followedTopics: [],
      customFeeds: [],
      hiddenSources: [],
      saved: [],
      read: [],
      density: 'grid',
      topic: 'foryou',
      language: 'all',
    });
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
  });
  afterEach(async () => {
    await act(async () => root.unmount());
    host.remove();
    setDiscoverApi(null);
    vi.useRealTimers();
  });

  it('a link to a story opens it once its feed has been read, though nothing was here on arrival', async () => {
    setDiscoverApi(memoryDiscoverApi({ delayMs: 20 }));
    const source = CATALOG.find((c) => c.feed === starterUrls[0]) as (typeof CATALOG)[number];
    const id = (await memoryDiscoverApi({ delayMs: 0 }).fetchFeeds([source.feed])).feeds[0]?.items[0]?.id as string;
    useNavStore.setState({ section: 'discover', sub: id });
    await mount();
    expect(useNavStore.getState().sub).toBe(id);
    await vi.waitFor(() => expect(document.querySelector('[role="dialog"] article')).not.toBeNull());
    await act(async () => useNavStore.setState({ sub: null }));
  });

  it('a feed of your own that you hid can be shown again in Sources', async () => {
    setDiscoverApi(memoryDiscoverApi({ delayMs: 0 }));
    const id = useDiscoverStore.getState().addCustomFeed('https://example.com/feed.xml', 'My blog') as string;
    useDiscoverStore.getState().hideSource(id);
    await act(async () => {
      root.render(createElement(TooltipProvider, null, createElement(SourcesPopover, { open: true, onOpenChange: () => {} })));
    });
    await flush();
    const show = [...document.querySelectorAll<HTMLButtonElement>('ul[aria-label="Your feeds"] button')].find((b) => b.textContent?.includes('Show'));
    expect(show).toBeDefined();
    await act(async () => show?.click());
    expect(useDiscoverStore.getState().hiddenSources).toEqual([]);
  });

  it('a picture that failed says nothing about the next story’s picture shown in the same place', async () => {
    const source = { id: 'x', name: 'X' };
    const cover = (src: string) => act(async () => root.render(createElement(Cover, { src, source })));
    await cover('https://example.com/broken.jpg');
    await act(async () => void host.querySelector('img')?.dispatchEvent(new Event('error')));
    expect(host.querySelector('img')).toBeNull();
    await cover('https://example.com/fine.jpg');
    expect(host.querySelector('img')?.getAttribute('src')).toBe('https://example.com/fine.jpg');
  });

  it('shows the stories, and when sources fail says "Couldn’t load N of M sources", which ones and why — and retries only those', async () => {
    const partial = memoryDiscoverApi({ delayMs: 0, mode: 'partial' });
    const expectedFailures = (await partial.fetchFeeds(starterUrls)).failed;
    expect(expectedFailures.length).toBeGreaterThan(0);
    expect(expectedFailures.length).toBeLessThan(starterUrls.length);
    const { api, calls } = spy(partial);
    setDiscoverApi(api);
    await mount();
    await vi.waitFor(() => expect(text()).toContain(`Couldn’t load ${expectedFailures.length} of ${starterUrls.length} sources`));
    expect(host.querySelectorAll('article').length).toBeGreaterThan(5);

    // which ones, in words
    await act(async () => button(/Which\?/)?.click());
    const list = host.querySelector('ul[aria-label="Sources that didn’t load"]');
    expect(list?.querySelectorAll('li').length).toBe(expectedFailures.length);
    expect(list?.textContent).toMatch(/wouldn’t let pact read it|took too long|feed address not found|site error|didn’t answer/);

    // "Try again" reads just those, and (the sources being fine now) the banner goes away
    calls.length = 0;
    setDiscoverApi(spy(memoryDiscoverApi({ delayMs: 0 })).api);
    const retry = spy(memoryDiscoverApi({ delayMs: 0 }));
    setDiscoverApi(retry.api);
    await act(async () => button('Try again')?.click());
    await flush();
    await vi.waitFor(() => expect(text()).not.toContain('Couldn’t load'));
    expect(retry.calls.flatMap((c) => c.urls).sort()).toEqual(expectedFailures.map((f) => f.url).sort());
    expect(retry.calls.every((c) => (c.opts as { fresh?: boolean }).fresh === true)).toBe(true);
  });

  it('with nothing to show and every source failing, says so instead of an empty page', async () => {
    setDiscoverApi({ fetchFeeds: async (urls) => ({ feeds: [], failed: urls.map((url) => ({ url, reason: 'refused' })) }) });
    await mount();
    await vi.waitFor(() => expect(text()).toContain('Couldn’t load articles'));
    expect(host.querySelectorAll('article')).toHaveLength(0);
  });

  it('offers a language choice only when the view has more than one, and narrows the page to it', async () => {
    useDiscoverStore.setState({ followedSources: [...STARTER_SOURCES, 'bbc-mundo', 'le-monde'] });
    setDiscoverApi(memoryDiscoverApi({ delayMs: 0 }));
    await mount();
    await vi.waitFor(() => expect(host.querySelectorAll('article').length).toBeGreaterThan(8));
    expect(host.querySelector('[aria-label="Language"]')).not.toBeNull();
    const sources = () => [...host.querySelectorAll('article')].map((a) => a.querySelector('.truncate.font-medium')?.textContent ?? '');
    await act(async () => useDiscoverStore.getState().setLanguage('es'));
    await flush();
    expect(sources().length).toBeGreaterThan(0);
    expect(new Set(sources())).toEqual(new Set(['BBC Mundo']));
    await act(async () => useDiscoverStore.getState().setLanguage('en'));
    await flush();
    expect(sources()).not.toContain('BBC Mundo');
    expect(sources()).not.toContain('Le Monde');
    expect(sources().length).toBeGreaterThan(8);
    // a language nothing in this view uses doesn't empty the page: it shows everything
    await act(async () => useDiscoverStore.getState().setLanguage('ja'));
    await flush();
    expect(sources().length).toBeGreaterThan(8);
  });

  it('has no language choice for an English-only page', async () => {
    setDiscoverApi(memoryDiscoverApi({ delayMs: 0 }));
    await mount();
    await vi.waitFor(() => expect(host.querySelectorAll('article').length).toBeGreaterThan(5));
    expect(host.querySelector('[aria-label="Language"]')).toBeNull();
  });

  it('after "too many requests" says so, keeps the stories, and turns refresh off until the minute is up', async () => {
    const api = memoryDiscoverApi({ delayMs: 0 });
    setDiscoverApi(api);
    await mount();
    await vi.waitFor(() => expect(host.querySelectorAll('article').length).toBeGreaterThan(5));
    const shown = host.querySelectorAll('article').length;
    let asked = 0;
    setDiscoverApi({
      fetchFeeds: async () => {
        asked++;
        throw new FeedsError('rate_limited');
      },
    });
    const refresh = () => host.querySelector<HTMLButtonElement>('button[aria-label^="Refresh"]');
    await act(async () => refresh()?.click());
    await flush();
    await vi.waitFor(() => expect(text()).toContain('Too many refreshes'));
    expect(host.querySelectorAll('article').length).toBe(shown);
    expect(refresh()?.disabled).toBe(true);
    expect(asked).toBeGreaterThan(0);
    const before = asked;
    await act(async () => refresh()?.click());
    expect(asked).toBe(before);
    expect(useFeedStore.getState().pausedUntil).toBeGreaterThan(Date.now() + RATE_LIMIT_PAUSE_MS - 5000);
  });

  it('never shows a date from the far future on a card', async () => {
    const nextYear = new Date(Date.now() + 365 * 86_400_000).toISOString();
    setDiscoverApi({
      fetchFeeds: async (urls) => {
        const real = await memoryDiscoverApi({ delayMs: 0 }).fetchFeeds(urls);
        return { ...real, feeds: real.feeds.map((f) => ({ ...f, items: f.items.map((i) => ({ ...i, publishedAt: nextYear })) })) };
      },
    });
    await mount();
    await vi.waitFor(() => expect(host.querySelectorAll('article').length).toBeGreaterThan(5));
    expect(host.querySelectorAll('article time')).toHaveLength(0);
  });
});

describe('the reader (smoke)', () => {
  let host: HTMLDivElement;
  let root: Root;

  const long = (n: number) => `<p>${'A sentence with enough words to count as part of the story. '.repeat(Math.ceil(n / 11))}</p>`;
  const story = (over: Partial<Entry> = {}): Entry => ({
    id: 'abc123',
    title: 'A story',
    url: 'https://news.example.com/story',
    summary: 'The summary of the story.',
    contentHtml: '',
    image: null,
    author: 'Writer',
    publishedAt: new Date(Date.now() - 3_600_000).toISOString(),
    categories: [],
    words: 0,
    source: { id: 'news', name: 'News Example', site: 'https://news.example.com' },
    feedUrl: 'https://news.example.com/feed',
    ...over,
  });
  const show = async (entry: Entry, bodyStatus: 'loading' | 'failed' | null = null) => {
    await act(async () => {
      root.render(
        createElement(
          TooltipProvider,
          null,
          createElement(Reader, {
            entry,
            bodyStatus,
            saved: false,
            hasPrev: false,
            hasNext: false,
            onClose: () => {},
            onPrev: () => {},
            onNext: () => {},
            onToggleSave: () => {},
          }),
        ),
      );
    });
    await flush();
  };
  const page = () => document.body.textContent ?? '';

  beforeEach(() => {
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
  });
  afterEach(async () => {
    await act(async () => root.unmount());
    host.remove();
  });

  it('a full article: the text, a quiet "Originally published on" footer, a read time', async () => {
    await show(story({ contentHtml: long(900), words: 900 }));
    expect(page()).toContain('A sentence with enough words');
    expect(page()).toContain('Originally published on');
    expect(page()).toMatch(/\d+ min read/);
    expect(page()).not.toContain('This is an excerpt');
  });

  it('an excerpt (what a feed shares of a long story): the text, said plainly, with a "Continue reading" button — and no read time', async () => {
    await show(story({ contentHtml: long(120), words: EXCERPT_WORDS - 100 }));
    expect(page()).toContain('This is an excerpt.');
    expect(page()).toContain('Continue reading');
    expect(page()).not.toMatch(/\d+ min read/);
    expect(page()).not.toContain('Originally published on');
  });

  it('a body the server had to cut is an excerpt too, however many words the feed counted', async () => {
    await show(story({ contentHtml: long(300), words: 5000 }));
    expect(page()).toContain('This is an excerpt.');
  });

  it('a story whose text is on its way says so instead of claiming the publisher only gives a summary', async () => {
    await show(story({ words: 800 }), 'loading');
    expect(page()).toContain('Loading the full article');
    expect(page()).not.toContain('only shares a short summary');
    expect(document.querySelector('[aria-busy="true"]')).not.toBeNull();
  });

  it('a story whose text could not be fetched says that, and offers the original', async () => {
    await show(story({ words: 800 }), 'failed');
    expect(page()).toContain('The full text isn’t available here right now.');
    expect(page()).toContain('Read the full article');
  });

  it('a story from a feed that only ever shares a summary says that', async () => {
    await show(story());
    expect(page()).toContain('News Example only shares a short summary of this story.');
    expect(page()).toContain('Read the full article');
    expect(page()).not.toMatch(/\d+ min read/);
  });

  it('shows no date when the feed’s date is not one (far in the future)', async () => {
    await show(story({ publishedAt: new Date(Date.now() + 400 * 86_400_000).toISOString() }));
    expect(document.querySelector('time')).toBeNull();
  });
});
