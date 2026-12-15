// Edge Function: feeds
//
// Fetches RSS 2.0 / Atom / RSS 1.0 feeds *on the server* for pact's Discover page and returns them as one plain JSON
// shape. Browsers can't read arbitrary feeds cross-origin without broad host permissions (which the extension doesn't
// ask for), and doing it here also keeps the reader's IP address from every publisher.
//
// Request:  POST { urls: string[] (≤ 12, https), limit?: number (1–50, default 20), fresh?: boolean, full?: string[] (≤ 10 story ids) }
//           `fresh` = "the person pressed refresh": a feed we fetched less than 45 s ago is still served from memory (so refresh
//           can't be used to hammer a publisher), anything older is fetched again instead of waiting out the 10-minute cache.
//           `full` = stories whose complete text is wanted: a response gives out article text only up to a size budget per feed
//           (the newest stories first), and a story that missed it is asked for by id — it is returned complete even beyond `limit`.
// Response: { ok: true, feeds: [{ url, title, language, fetchedAt, items: Item[] }], failed: [{ url, reason }] }
//           | { error } | { ok: false, error: 'rate_limited' }
//           (Item is defined in ./lib.ts: id, title, url, summary, contentHtml, image, author, publishedAt, categories, words;
//            `fetchedAt` is when WE read the feed (ms) — the app's "Updated 4m ago" is honest even when the answer came from memory;
//            `reason` is one of blocked · unreachable · timeout · not_found · refused · server_error · too_many_redirects ·
//            not_a_feed · empty · invalid_url)
//
// Safety: the caller must be a signed-in user (the anon key alone is not enough) with a per-user rate limit. Only public
// https hosts on the standard port are fetched — private/loopback/link-local addresses are refused, and every redirect (max 3) is
// re-checked (see lib.ts). Answers are read up to 1.5 MB, the whole fetch of one feed (redirects + download) times out after 8 s, and
// results are cached in memory (10 minutes, bounded by size). No secrets are involved and nothing is stored.
//
// DNS and the trade-off. For a host *name* the strongest check is to look up where it points and refuse private answers (so
// `evil.example → 169.254.169.254` is stopped before any request is made). That needs `Deno.resolveDns`, and the hosted Edge runtime
// is not guaranteed to implement or permit it (the docs say nothing either way). So the lookup is best-effort:
//   - answers found and public   → fetch;
//   - any answer private         → refuse ('blocked');
//   - lookup unavailable, slow, failing or empty → fetch anyway, never block. A runtime where lookups don't work must still show
//     every feed; one broken API must not make the whole page "unreachable".
// What still holds when the lookup is skipped: https only (an internal service would need a certificate that is valid for the
// public name we asked for), standard port only, literal private IPs and internal-looking names refused, every redirect hop
// re-validated, size and time caps, no credentials forwarded — and Supabase runs functions in an isolated network that cannot
// reach the project's own infrastructure. The remaining gap is DNS rebinding (a name that answers differently the second time),
// which the lookup can't close either, since fetch() resolves again by itself.
import { createClient } from 'jsr:@supabase/supabase-js@2';
import {
  addressesArePublic,
  applyContentBudget,
  CONTENT_BUDGET_PARSED,
  CONTENT_BUDGET_PER_FEED,
  cleanIds,
  cleanLimit,
  cleanUrls,
  type HostCheck,
  isIPv4Literal,
  type Item,
  type LoadFailure,
  loadFeed,
} from './lib.ts';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

const CACHE_MS = 10 * 60_000;
/** A failed feed is remembered briefly so a dead one in someone's list doesn't cost a timeout on every refresh. */
const ERROR_MS = 60_000;
/** `fresh` requests still can't reach a publisher more often than this (or, for a failure, this). */
const MIN_REFETCH_MS = 45_000;
const MIN_RETRY_MS = 15_000;
const CACHE_MAX_ENTRIES = 150;
/** Cap on the text held in memory by the cache (characters, ≈ twice that in bytes) — the runtime has 256 MB in all. */
const CACHE_MAX_CHARS = 20_000_000;
const CONCURRENCY = 5;
const KEPT_IN_CACHE = 50;
const DNS_TIMEOUT_MS = 2500;

const auth = createClient(Deno.env.get('SUPABASE_URL') as string, Deno.env.get('SUPABASE_ANON_KEY') as string, { auth: { persistSession: false } });

// A polite per-person limit (per function instance — enough to stop a runaway loop, not a hard quota).
const hits = new Map<string, number[]>();
function limited(user: string): boolean {
  const now = Date.now();
  const recent = (hits.get(user) ?? []).filter((t) => now - t < 60_000);
  recent.push(now);
  hits.set(user, recent);
  if (hits.size > 2000) for (const [k, v] of hits) if (!v.some((t) => now - t < 60_000)) hits.delete(k);
  return recent.length > 30;
}

type Cached = { at: number; title: string; language: string; items: Item[]; chars: number } | { at: number; error: LoadFailure };
const cache = new Map<string, Cached>();
const inflight = new Map<string, Promise<Cached>>();
let cacheChars = 0;

const charsOf = (v: Cached | undefined): number => (v && 'chars' in v ? v.chars : 0);
const itemChars = (items: Item[]): number => items.reduce((n, it) => n + it.contentHtml.length + it.summary.length + it.title.length + it.url.length + (it.image?.length ?? 0) + 200, 0);

function remember(url: string, value: Cached) {
  cacheChars -= charsOf(cache.get(url));
  cache.delete(url);
  cache.set(url, value);
  cacheChars += charsOf(value);
  while (cache.size > CACHE_MAX_ENTRIES || cacheChars > CACHE_MAX_CHARS) {
    const oldest = cache.keys().next().value;
    if (oldest === undefined) break;
    cacheChars -= charsOf(cache.get(oldest));
    cache.delete(oldest);
  }
}

// ── DNS (best effort, see the header) ────────────────────────────────────────

let dnsUsable = typeof Deno.resolveDns === 'function';
let dnsTimeouts = 0;

/** A lookup that *can't be done here* (as opposed to a name that doesn't exist, which Deno reports as `NotFound`). */
function dnsIsUnavailable(err: unknown): boolean {
  if (err instanceof TypeError) return true; // not a function / not implemented
  const e = err as { name?: string; message?: string } | null;
  return e?.name === 'PermissionDenied' || e?.name === 'NotCapable' || /not (?:implemented|supported|allowed)|unsupported|permission|capab/i.test(e?.message ?? '');
}

function switchDnsOff(err: unknown) {
  if (!dnsUsable) return;
  dnsUsable = false;
  console.warn(`feeds: DNS lookups are unavailable in this runtime (${(err as { message?: string } | null)?.message ?? String(err)}); fetching without them — see the header of index.ts`);
}

function within<T>(p: Promise<T>, ms: number, fallback: T): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return Promise.race([p, new Promise<T>((resolve) => (timer = setTimeout(() => resolve(fallback), ms)))]).finally(() => clearTimeout(timer));
}

/** Where does this name point? Never throws and never blocks on a lookup that doesn't work: only a *private answer* refuses. */
async function resolveHost(host: string): Promise<HostCheck> {
  if (isIPv4Literal(host) || host.includes(':')) return 'public'; // literal addresses were already judged by checkUrl
  if (!dnsUsable) return 'unchecked';
  let settled: PromiseSettledResult<string[]>[] | null;
  try {
    settled = await within(Promise.allSettled([Deno.resolveDns(host, 'A'), Deno.resolveDns(host, 'AAAA')]), DNS_TIMEOUT_MS, null);
  } catch (err) {
    switchDnsOff(err);
    return 'unchecked';
  }
  if (!settled) {
    // too slow: fetch() has its own deadline and will say what is wrong — and a resolver that keeps timing out is not worth waiting for
    if (++dnsTimeouts >= 3) switchDnsOff(new Error('lookups keep timing out'));
    return 'unchecked';
  }
  dnsTimeouts = 0;
  const answers: string[] = [];
  for (const r of settled) {
    if (r.status === 'fulfilled') answers.push(...r.value);
    else if (dnsIsUnavailable(r.reason)) {
      switchDnsOff(r.reason);
      return 'unchecked';
    }
  }
  if (!answers.length) return 'unchecked'; // no such name (fetch will fail by itself) — or a resolver with nothing to say
  return addressesArePublic(answers) ? 'public' : 'private';
}

// ── one feed ─────────────────────────────────────────────────────────────────

async function load(url: string): Promise<Cached> {
  const result = await loadFeed(url, { fetch: (u, init) => fetch(u, init), resolveHost });
  if (!result.ok) return { at: Date.now(), error: result.reason };
  // (bodies are kept for as long as the memory budget allows, so a story that missed a response's budget can still be asked for by id)
  const items = applyContentBudget(result.feed.items.slice(0, KEPT_IN_CACHE), CONTENT_BUDGET_PARSED);
  return { at: Date.now(), title: result.feed.title, language: result.feed.language, items, chars: itemChars(items) };
}

function get(url: string, fresh: boolean): Promise<Cached> {
  const hit = cache.get(url);
  if (hit) {
    const ttl = 'error' in hit ? (fresh ? MIN_RETRY_MS : ERROR_MS) : fresh ? MIN_REFETCH_MS : CACHE_MS;
    if (Date.now() - hit.at < ttl) return Promise.resolve(hit);
  }
  const running = inflight.get(url);
  if (running) return running;
  const p = load(url)
    .then((value) => {
      remember(url, value);
      return value;
    })
    .finally(() => inflight.delete(url));
  inflight.set(url, p);
  return p;
}

/** Run `fn` over `items` with at most `n` in flight. */
async function pool<T, R>(items: T[], n: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(n, items.length) }, async () => {
      while (next < items.length) {
        const i = next++;
        out[i] = await fn(items[i] as T);
      }
    }),
  );
  return out;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
  if (req.method !== 'POST') return json({ error: 'method_not_allowed' }, 405);

  const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '');
  const { data } = await auth.auth.getUser(token);
  if (!data.user) return json({ error: 'unauthorized' }, 401);
  if (limited(data.user.id)) return json({ ok: false, error: 'rate_limited' });

  const body = (await req.json().catch(() => null)) as { urls?: unknown; limit?: unknown; fresh?: unknown; full?: unknown } | null;
  if (!body || !Array.isArray(body.urls)) return json({ error: 'bad_request' }, 400);
  const { urls, rejected } = cleanUrls(body.urls);
  if (!urls.length && !rejected.length) return json({ error: 'bad_request' }, 400);
  const limit = cleanLimit(body.limit);
  const fresh = body.fresh === true;
  const full = cleanIds(body.full);

  const results = await pool(urls, CONCURRENCY, async (url) => ({ url, value: await get(url, fresh) }));
  const feeds: Array<{ url: string; title: string; language: string; fetchedAt: number; items: Item[] }> = [];
  const failed: Array<{ url: string; reason: string }> = [...rejected];
  for (const { url, value } of results) {
    if ('error' in value) failed.push({ url, reason: value.error });
    else {
      // the newest `limit` stories, plus any story asked for by id (the reader opening one that came without its text); only those are always complete
      const items = value.items.filter((it, i) => i < limit || full.has(it.id));
      feeds.push({ url, title: value.title, language: value.language, fetchedAt: value.at, items: applyContentBudget(items, CONTENT_BUDGET_PER_FEED, full) });
    }
  }
  return json({ ok: true, feeds, failed });
});
