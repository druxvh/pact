// @vitest-environment node
// The "download one feed" pipeline of the `feeds` Edge Function (loadFeed in supabase/functions/feeds/lib.ts), run against a
// scripted fetch: redirects, status codes, DNS answers, odd content types and charsets, size and time limits.
import { describe, expect, it } from 'vitest';
import {
  classifyStatus,
  FEED_ACCEPT,
  FEED_USER_AGENT,
  type HostCheck,
  type LoadDeps,
  type LoadInit,
  loadFeed,
  MAX_BODY_BYTES,
  MAX_REDIRECTS,
  readLimited,
} from '../../../supabase/functions/feeds/lib';

const RSS = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:media="http://search.yahoo.com/mrss/"><channel><title>Example</title><language>en-GB</language>
<item><title>First story</title><link>https://example.com/a</link><pubDate>Tue, 17 Nov 2026 15:54:53 GMT</pubDate><description>One.</description><media:thumbnail url="https://img.example.com/a.jpg" width="240"/></item>
<item><title>Second story</title><link>https://example.com/b</link><pubDate>Tue, 17 Nov 2026 14:00:00 GMT</pubDate><description>Two.</description></item>
</channel></rss>`;

const FEED = 'https://example.com/feed.xml';

type Route = (url: string, init: LoadInit) => Response | Promise<Response>;
const xml =
  (body: BodyInit = RSS, type = 'application/rss+xml; charset=utf-8', status = 200): Route =>
  () =>
    new Response(body, { status, headers: { 'content-type': type } });
const redirect =
  (to: string | null, status = 301): Route =>
  () =>
    new Response(null, { status, headers: to === null ? {} : { location: to } });

/** A fetch that answers from a table of URL → route (a list is used in order, the last one repeating) and remembers what was asked. */
function scripted(routes: Record<string, Route | Route[]>, over: Partial<LoadDeps> = {}) {
  const calls: string[] = [];
  const inits: LoadInit[] = [];
  const queues = new Map(Object.entries(routes).map(([k, v]) => [k, Array.isArray(v) ? [...v] : [v]]));
  const deps: LoadDeps = {
    fetch: async (url, init) => {
      calls.push(url);
      inits.push(init);
      const q = queues.get(url);
      const route = q && q.length > 1 ? q.shift() : q?.[0];
      if (!route) throw new TypeError('fetch failed');
      return route(url, init);
    },
    resolveHost: async () => 'public',
    ...over,
  };
  return { deps, calls, inits };
}

/** A body that delivers `parts`, then either ends or breaks the connection (an error replaces anything still queued, so it waits for the reader). */
const stream = (parts: Uint8Array[], end: 'close' | 'break' = 'close') =>
  new ReadableStream<Uint8Array>({
    start(c) {
      for (const p of parts) c.enqueue(p);
      if (end === 'close') c.close();
    },
    pull(c) {
      if (end === 'break') c.error(new Error('connection reset'));
    },
  });

const bytesOf = (s: string) => new TextEncoder().encode(s);

describe('loadFeed: the happy path', () => {
  it('fetches, parses and reports what happened on the way', async () => {
    const { deps, calls, inits } = scripted({ [FEED]: xml() });
    const r = await loadFeed(FEED, deps);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.feed.title).toBe('Example');
    expect(r.feed.language).toBe('en');
    expect(r.feed.items.map((i) => i.title)).toEqual(['First story', 'Second story']);
    expect(r.feed.items[0]?.image).toBe('https://img.example.com/a.jpg');
    expect(r.meta).toMatchObject({
      status: 200,
      finalUrl: FEED,
      contentType: 'application/rss+xml; charset=utf-8',
      redirects: 0,
      truncated: false,
      hostCheck: 'public',
    });
    expect(r.meta.bytes).toBe(bytesOf(RSS).length);
    expect(calls).toEqual([FEED]);
    // what publishers see: a descriptive agent, feed types first, and manual redirects (every hop is checked by us)
    expect(inits[0]?.redirect).toBe('manual');
    expect(inits[0]?.headers['User-Agent']).toBe(FEED_USER_AGENT);
    expect(inits[0]?.headers.Accept).toBe(FEED_ACCEPT);
    expect(FEED_ACCEPT.startsWith('application/rss+xml')).toBe(true);
    expect(FEED_ACCEPT).toContain('*/*');
  });

  it('reads a feed whose server labels it wrongly: text/html, text/plain, octet-stream, no type at all', async () => {
    for (const type of ['text/html; charset=utf-8', 'text/plain', 'application/octet-stream', '']) {
      const r = await loadFeed(FEED, scripted({ [FEED]: xml(RSS, type) }).deps);
      expect(r.ok, type).toBe(true);
    }
  });

  it('decodes the declared charset: the header, the XML declaration, a byte-order mark', async () => {
    const latin1 = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0));
    const body = (decl: string) =>
      `${decl}<rss version="2.0"><channel><title>Café</title><item><title>Crème brûlée</title><link>https://example.com/a</link></item></channel></rss>`;
    const viaHeader = await loadFeed(FEED, scripted({ [FEED]: xml(latin1(body('<?xml version="1.0"?>')), 'text/xml; charset=ISO-8859-1') }).deps);
    const viaDecl = await loadFeed(FEED, scripted({ [FEED]: xml(latin1(body('<?xml version="1.0" encoding="windows-1252"?>')), 'text/xml') }).deps);
    for (const r of [viaHeader, viaDecl]) {
      expect(r.ok).toBe(true);
      if (r.ok) expect([r.feed.title, r.feed.items[0]?.title]).toEqual(['Café', 'Crème brûlée']);
    }
    // UTF-16 with a BOM, whatever the header says
    const text = body('<?xml version="1.0" encoding="UTF-16"?>');
    const utf16 = new Uint8Array(2 + text.length * 2);
    utf16.set([0xff, 0xfe]);
    for (let i = 0; i < text.length; i++) {
      utf16[2 + i * 2] = text.charCodeAt(i) & 255;
      utf16[3 + i * 2] = text.charCodeAt(i) >> 8;
    }
    const viaBom = await loadFeed(FEED, scripted({ [FEED]: xml(utf16, 'application/xml; charset=utf-8') }).deps);
    expect(viaBom.ok && viaBom.feed.title).toBe('Café');
    // a charset nobody has heard of falls back to UTF-8 instead of failing
    const odd = await loadFeed(FEED, scripted({ [FEED]: xml(bytesOf(RSS), 'text/xml; charset=klingon-9') }).deps);
    expect(odd.ok).toBe(true);
  });
});

describe('loadFeed: redirects are followed one checked hop at a time', () => {
  it('follows relative and absolute Location headers and says where it ended up', async () => {
    const { deps, calls } = scripted({
      [FEED]: redirect('/moved.xml'),
      'https://example.com/moved.xml': redirect('https://feeds.example.org/real.xml', 302),
      'https://feeds.example.org/real.xml': xml(),
    });
    const r = await loadFeed(FEED, deps);
    expect(r.ok).toBe(true);
    expect(r.meta).toMatchObject({ finalUrl: 'https://feeds.example.org/real.xml', redirects: 2, status: 200 });
    expect(calls).toEqual([FEED, 'https://example.com/moved.xml', 'https://feeds.example.org/real.xml']);
  });

  it('resolves relative pictures and links against the address it ended up at', async () => {
    const body = `<rss version="2.0"><channel><title>T</title><item><title>S</title><link>/story/1</link><description>&lt;img src="/pic.jpg"&gt;</description></item></channel></rss>`;
    const { deps } = scripted({ [FEED]: redirect('https://feeds.example.org/real.xml'), 'https://feeds.example.org/real.xml': xml(body) });
    const r = await loadFeed(FEED, deps);
    expect(r.ok && [r.feed.items[0]?.url, r.feed.items[0]?.image]).toEqual(['https://feeds.example.org/story/1', 'https://feeds.example.org/pic.jpg']);
  });

  it.each([
    ['a private address', 'https://169.254.169.254/latest/meta-data'],
    ['a loopback address', 'https://127.0.0.1/feed'],
    ['an internal name', 'https://metadata.internal/feed'],
    ['plain http', 'http://example.org/feed'],
    ['an unusual port', 'https://example.org:8443/feed'],
    ['a file', 'file:///etc/passwd'],
    ['credentials in the address', 'https://user:pw@example.org/feed'],
  ])('refuses a redirect to %s without asking it anything', async (_label, target) => {
    const { deps, calls } = scripted({ [FEED]: redirect(target), [target]: xml() });
    const r = await loadFeed(FEED, deps);
    expect(r).toMatchObject({ ok: false, reason: 'blocked' });
    expect(calls).toEqual([FEED]);
  });

  it('stops after three redirects', async () => {
    const hops: Record<string, Route> = {};
    for (let i = 0; i <= MAX_REDIRECTS + 1; i++) hops[`https://example.com/${i === 0 ? 'feed.xml' : `r${i}`}`] = redirect(`https://example.com/r${i + 1}`);
    const r = await loadFeed(FEED, scripted(hops).deps);
    expect(r).toMatchObject({ ok: false, reason: 'too_many_redirects' });
    expect(r.meta.redirects).toBe(MAX_REDIRECTS + 1);
    // exactly three hops are allowed
    const ok = await loadFeed(
      FEED,
      scripted({ [FEED]: redirect('/1'), 'https://example.com/1': redirect('/2'), 'https://example.com/2': redirect('/3'), 'https://example.com/3': xml() })
        .deps,
    );
    expect(ok.ok).toBe(true);
  });

  it('gives up on a redirect with no usable Location', async () => {
    expect(await loadFeed(FEED, scripted({ [FEED]: redirect(null) }).deps)).toMatchObject({ ok: false, reason: 'unreachable' });
    expect(await loadFeed(FEED, scripted({ [FEED]: redirect('https://') }).deps)).toMatchObject({ ok: false, reason: 'unreachable' });
  });
});

describe('loadFeed: the address is judged before anything is asked', () => {
  it('refuses what checkUrl refuses, without a lookup or a request', async () => {
    let looked = 0;
    const { deps, calls } = scripted(
      {},
      {
        resolveHost: async () => {
          looked++;
          return 'public';
        },
      },
    );
    for (const url of [
      'http://example.com/feed',
      'https://localhost/feed',
      'https://10.0.0.1/feed',
      'https://example.com:8443/feed',
      'https://kubernetes.default.svc/feed',
      'not a url',
    ]) {
      expect(await loadFeed(url, deps), url).toMatchObject({ ok: false, reason: 'blocked' });
    }
    expect(looked).toBe(0);
    expect(calls).toEqual([]);
  });

  it('refuses a name that resolves to a private address — the request is never made', async () => {
    const { deps, calls } = scripted({ [FEED]: xml() }, { resolveHost: async () => 'private' });
    expect(await loadFeed(FEED, deps)).toMatchObject({ ok: false, reason: 'blocked', meta: { hostCheck: 'private' } });
    expect(calls).toEqual([]);
  });

  it('carries on when the lookup cannot say (unavailable, empty, or throwing) — one broken API must not hide every feed', async () => {
    for (const lookup of [async (): Promise<HostCheck> => 'unchecked', async (): Promise<HostCheck> => Promise.reject(new Error('NotCapable'))]) {
      const r = await loadFeed(FEED, scripted({ [FEED]: xml() }, { resolveHost: lookup }).deps);
      expect(r.ok).toBe(true);
      expect(r.meta.hostCheck).toBe('unchecked');
    }
  });

  it('looks the name up again at every hop', async () => {
    const asked: string[] = [];
    const { deps, calls } = scripted(
      { [FEED]: redirect('https://rebind.example.net/feed'), 'https://rebind.example.net/feed': xml() },
      {
        resolveHost: async (host) => {
          asked.push(host);
          return host === 'rebind.example.net' ? 'private' : 'public';
        },
      },
    );
    expect(await loadFeed(FEED, deps)).toMatchObject({ ok: false, reason: 'blocked' });
    expect(asked).toEqual(['example.com', 'rebind.example.net']);
    expect(calls).toEqual([FEED]);
  });
});

describe('loadFeed: why it failed', () => {
  it('classifies HTTP statuses', () => {
    const table: Array<[number[], string]> = [
      [[404, 410], 'not_found'],
      [[401, 403, 429, 451], 'refused'],
      [[408], 'timeout'],
      [[500, 502, 503, 504], 'server_error'],
      [[400, 405, 406, 418], 'unreachable'],
    ];
    for (const [codes, reason] of table) for (const c of codes) expect(classifyStatus(c), String(c)).toBe(reason);
  });

  it('reports the status of a refusal and never reads its body', async () => {
    for (const status of [403, 404, 429, 503]) {
      const r = await loadFeed(FEED, scripted({ [FEED]: xml('<html>Just a moment…</html>', 'text/html', status) }).deps);
      expect(r.ok).toBe(false);
      expect(r.meta.status).toBe(status);
      if (!r.ok) expect(r.reason).toBe(classifyStatus(status));
    }
  });

  it('tells a network failure from a deadline', async () => {
    expect(await loadFeed(FEED, scripted({}).deps)).toMatchObject({ ok: false, reason: 'unreachable' }); // fetch threw
    const hang: Route = (_url, init) => new Promise<Response>((_resolve, reject) => init.signal.addEventListener('abort', () => reject(init.signal.reason)));
    const slow = await loadFeed(FEED, scripted({ [FEED]: hang }, { timeoutMs: 30 }).deps);
    expect(slow).toMatchObject({ ok: false, reason: 'timeout' });
  });

  it('gives the whole feed — redirects and download together — one deadline', async () => {
    const stall: Route = (_url, init) => {
      const body = new ReadableStream<Uint8Array>({
        start(c) {
          c.enqueue(bytesOf('<?xml version="1.0"?><rss><channel><title>T</title>'));
          init.signal.addEventListener('abort', () => c.error(init.signal.reason));
        },
        pull: () => new Promise(() => {}),
      });
      return new Response(body, { headers: { 'content-type': 'application/xml' } });
    };
    const r = await loadFeed(FEED, scripted({ [FEED]: stall }, { timeoutMs: 40 }).deps);
    // a few bytes, then silence: not enough to be a feed
    expect(r).toMatchObject({ ok: false, reason: 'timeout' });
  });

  it('says "not a feed" for HTML pages, JSON, pictures and garbage — and "empty" for a feed with nothing in it', async () => {
    const page = '<!doctype html><html><head><title>Blog</title></head><body><a href="/feed.xml">RSS</a></body></html>';
    const cases: Array<[Route, string]> = [
      [xml(page, 'text/html; charset=utf-8'), 'not_a_feed'],
      [xml(page, 'application/xml'), 'not_a_feed'], // a lying type doesn't make a page a feed
      [xml('{"version":"https://jsonfeed.org/version/1.1","items":[]}', 'application/feed+json'), 'not_a_feed'],
      [xml('{"a":1}', 'application/json'), 'not_a_feed'],
      [xml('GIF89a', 'image/gif'), 'not_a_feed'],
      [xml('just words', 'text/plain'), 'not_a_feed'],
      [xml('<rss version="2.0"><channel><title>Empty</title></channel></rss>'), 'empty'],
      [xml(''), 'empty'],
    ];
    for (const [res, reason] of cases) expect(await loadFeed(FEED, scripted({ [FEED]: res }).deps), reason).toMatchObject({ ok: false, reason });
  });
});

describe('loadFeed: size limits and broken downloads', () => {
  it('cuts a huge feed at the cap but keeps every complete item before the cut', async () => {
    const item = (i: number) =>
      `<item><title>Story ${i}</title><link>https://example.com/s/${i}</link><pubDate>Tue, 17 Nov 2026 15:00:00 GMT</pubDate><description>${'text '.repeat(120)}</description></item>`;
    const big = `<?xml version="1.0"?><rss version="2.0"><channel><title>Big</title>${Array.from({ length: 4000 }, (_, i) => item(i)).join('')}</channel></rss>`;
    expect(big.length).toBeGreaterThan(MAX_BODY_BYTES);
    const r = await loadFeed(FEED, scripted({ [FEED]: xml(big) }).deps);
    expect(r.ok).toBe(true);
    expect(r.meta.truncated).toBe(true);
    expect(r.meta.bytes).toBe(MAX_BODY_BYTES);
    if (r.ok) {
      expect(r.feed.items.length).toBeGreaterThan(20);
      for (const it of r.feed.items) expect(it.title).toMatch(/^Story \d+$/); // no half-read item
    }
  });

  it('readLimited stops reading at the limit and keeps what it has when the stream breaks', async () => {
    const res = (parts: Uint8Array[], end?: 'close' | 'break') => new Response(stream(parts, end));
    const cut = await readLimited(res([bytesOf('abcdef'), bytesOf('ghijkl')]), 8);
    expect([new TextDecoder().decode(cut.bytes), cut.truncated, cut.broken]).toEqual(['abcdefgh', true, false]);
    const broken = await readLimited(res([bytesOf('abc')], 'break'), 100);
    expect([new TextDecoder().decode(broken.bytes), broken.truncated, broken.broken]).toEqual(['abc', true, true]);
    const exact = await readLimited(res([bytesOf('abcd')]), 4);
    expect([exact.bytes.length, exact.truncated]).toEqual([4, false]);
    expect((await readLimited(new Response(null), 10)).bytes.length).toBe(0);
  });

  it('still uses a download that broke off after a good part of the feed', async () => {
    const half = RSS.slice(0, RSS.indexOf('<item><title>Second')) + 'x'.repeat(3000);
    const dies: Route = () => new Response(stream([bytesOf(half)], 'break'), { headers: { 'content-type': 'application/rss+xml' } });
    const r = await loadFeed(FEED, scripted({ [FEED]: dies }).deps);
    expect(r.ok).toBe(true);
    expect(r.meta.truncated).toBe(true);
    if (r.ok) expect(r.feed.items.map((i) => i.title)).toEqual(['First story']);
  });

  it('fails when the connection died before anything useful arrived', async () => {
    const dies: Route = () => new Response(stream([bytesOf('<?xml')], 'break'), { headers: { 'content-type': 'application/rss+xml' } });
    expect(await loadFeed(FEED, scripted({ [FEED]: dies }).deps)).toMatchObject({ ok: false, reason: 'unreachable' });
  });

  it('reads only a small part of an answer that does not claim to be XML', async () => {
    const lots = `<!doctype html><html><body>${'x'.repeat(2_000_000)}</body></html>`;
    const r = await loadFeed(FEED, scripted({ [FEED]: xml(lots, 'text/html') }).deps);
    expect(r).toMatchObject({ ok: false, reason: 'not_a_feed' });
    expect(r.meta.bytes).toBeLessThanOrEqual(256_000);
  });
});
