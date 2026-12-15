#!/usr/bin/env bun
/**
 * Checks Discover's sources against the real internet. For every source in the catalog (or the ones you name) it downloads the
 * feed the way the `feeds` Edge Function does — the very same code: `loadFeed` from supabase/functions/feeds/lib.ts, with the
 * same request headers, redirect rules, size cap, charset handling and parser — and prints one row per source:
 *
 *   HTTP status · final URL (when it differs from the catalog's) · content type · bytes · articles · newest article · how many
 *   carry a picture / the full text · time · verdict
 *
 * Verdicts: OK, WARN (works, but look at the flags), STALE (the newest article is older than --stale-days), FAIL.
 * The exit code is 1 when any source is FAIL or STALE, so this can gate a release.
 *
 *   bun scripts/check-feeds.ts                       every catalog source
 *   bun scripts/check-feeds.ts --only=bbc-news,nasa  just those ids
 *   bun scripts/check-feeds.ts --topic=tech          just one topic's sources
 *   bun scripts/check-feeds.ts --url=https://example.com/feed.xml   any feed address (repeatable) — what "Add a feed" would do
 *   bun scripts/check-feeds.ts --images              also request each feed's first pictures (referrer-less, like the app does)
 *   bun scripts/check-feeds.ts --ua-probe            also compare the answer with other User-Agents: sources whose answer changes
 *                                                    are the ones likely to turn a datacenter connection away (see the notes below)
 *   bun scripts/check-feeds.ts --save=./out          keep every answer as <id>.xml (for fixtures)
 *   bun scripts/check-feeds.ts --json                machine-readable rows
 *   options: --stale-days=30 --concurrency=6 --timeout=8000 --no-dns
 *
 * What this cannot tell you: it runs from THIS machine's connection. A publisher that serves a residential address but turns a
 * cloud provider's address away (bot protection: Cloudflare, Akamai, DataDome…) looks fine here. The `cdn` column names the
 * network in front of each feed and `--ua-probe` shows which ones react to who is asking; the real test of those is the deployed
 * function (Supabase → Edge Functions → feeds → Logs, or just open Discover while signed in).
 */
import { resolve4, resolve6 } from 'node:dns/promises';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { CATALOG, type Source, TOPIC_FOLLOW_SOURCES, TOPICS, sourcesForTopic } from '../src/features/discover/catalog';
import { addressesArePublic, cleanUrls, FEED_TIMEOUT_MS, type HostCheck, type Item, type LoadResult, loadFeed } from '../supabase/functions/feeds/lib';

// ── options ───────────────────────────────────────────────────────────────────

const args = process.argv.slice(2);
const flag = (name: string) => args.includes(`--${name}`);
const opt = (name: string): string | undefined => args.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);
const all = (name: string): string[] => args.filter((a) => a.startsWith(`--${name}=`)).map((a) => a.slice(name.length + 3));

const STALE_DAYS = Number(opt('stale-days') ?? 30);
const CONCURRENCY = Math.max(1, Number(opt('concurrency') ?? 6));
const TIMEOUT = Number(opt('timeout') ?? FEED_TIMEOUT_MS);
const JSON_OUT = flag('json');
const WITH_IMAGES = flag('images');
const UA_PROBE = flag('ua-probe');
const NO_DNS = flag('no-dns');
const SAVE = opt('save');
const DAY = 86_400_000;
const NOW = Date.now();

const color = process.stdout.isTTY && !process.env.NO_COLOR && !JSON_OUT;
const paint = (code: number, s: string) => (color ? `\u001b[${code}m${s}\u001b[0m` : s);
const green = (s: string) => paint(32, s);
const yellow = (s: string) => paint(33, s);
const red = (s: string) => paint(31, s);
const dim = (s: string) => paint(2, s);
const bold = (s: string) => paint(1, s);

// ── what to check ─────────────────────────────────────────────────────────────

type Target = { id: string; name: string; feed: string; language: string; topics: readonly string[]; custom: boolean };
const fromSource = (s: Source): Target => ({ id: s.id, name: s.name, feed: s.feed, language: s.language, topics: s.topics, custom: false });

function targets(): Target[] {
  const urls = all('url');
  if (urls.length) {
    const clean = cleanUrls(urls);
    for (const r of clean.rejected) console.error(`refused by the function's own rules: ${r.url} (${r.reason})`);
    return clean.urls.map((u) => ({ id: new URL(u).hostname, name: u, feed: u, language: '', topics: [], custom: true }));
  }
  let list: readonly Source[] = CATALOG;
  const only = opt('only');
  if (only) {
    const ids = new Set(only.split(',').map((x) => x.trim()));
    list = CATALOG.filter((s) => ids.has(s.id));
    const missing = [...ids].filter((id) => !CATALOG.some((s) => s.id === id));
    if (missing.length) console.error(`unknown source id(s): ${missing.join(', ')}`);
  }
  const topic = opt('topic');
  if (topic) list = list.filter((s) => s.topics.includes(topic as never));
  return list.map(fromSource);
}

// ── the runtime-specific part: DNS, like index.ts (private answer → refuse; no answer or no DNS → carry on) ──────────────

async function resolveHost(host: string): Promise<HostCheck> {
  if (NO_DNS || /^[\d.]+$/.test(host) || host.includes(':')) return 'public';
  const answers = await Promise.allSettled([resolve4(host), resolve6(host)]);
  const addrs = answers.flatMap((a) => (a.status === 'fulfilled' ? a.value : []));
  if (!addrs.length) return 'unchecked';
  return addressesArePublic(addrs) ? 'public' : 'private';
}

// ── reading one result ────────────────────────────────────────────────────────

/** Which network is in front of the feed, from its response headers (a hint about bot protection, not a verdict). */
function cdnOf(h: Headers | null): string {
  if (!h) return '';
  const server = (h.get('server') ?? '').toLowerCase();
  const via = `${h.get('via') ?? ''} ${h.get('x-served-by') ?? ''} ${h.get('x-cache') ?? ''}`.toLowerCase();
  if (h.has('x-datadome') || h.has('x-dd-b')) return 'datadome';
  if (h.has('x-iinfo') || h.has('x-cdn') || /incapsula|imperva/.test(`${h.get('x-cdn') ?? ''}`)) return 'imperva';
  if (h.has('cf-ray') || server.includes('cloudflare')) return h.get('cf-mitigated') ? 'cloudflare!challenge' : 'cloudflare';
  if (server.includes('akamai') || h.has('x-akamai-transformed') || h.has('akamai-grn') || h.has('x-akamai-request-id')) return 'akamai';
  if (h.has('x-fastly-request-id') || /fastly|cache-[a-z]{3}\d/.test(via) || h.has('x-served-by')) return 'fastly';
  if (h.has('x-amz-cf-id') || via.includes('cloudfront')) return 'cloudfront';
  if (h.has('x-sucuri-id') || server.includes('sucuri')) return 'sucuri';
  if (server.includes('gws') || server.includes('esf') || server.includes('sffe') || h.has('x-guploader-uploadid')) return 'google';
  if (server.includes('nginx') || server.includes('apache') || server.includes('openresty')) return server.split('/')[0] ?? '';
  return server.split('/')[0] ?? '';
}

type Row = {
  id: string;
  name: string;
  feed: string;
  custom: boolean;
  topics: readonly string[];
  verdict: 'OK' | 'WARN' | 'STALE' | 'FAIL';
  reason: string;
  flags: string[];
  status: number;
  finalUrl: string;
  contentType: string;
  bytes: number;
  truncated: boolean;
  ms: number;
  cdn: string;
  hostCheck: string;
  items: number;
  newest: string | null;
  ageDays: number | null;
  withImage: number;
  withBody: number;
  declaredLanguage: string;
  firstImages: string[];
  images?: string;
  uaProbe?: string;
};

/** Flags that make a working feed a WARN (the rest — no pictures, cut at the size cap — are facts about the feed, shown but not worrying). */
const WARN_FLAGS = new Set(['NO-DATES', 'FEW-ITEMS', 'SLOW', 'CHALLENGE', 'REDIRECTS', 'IMG-FAIL', 'UA-SENSITIVE']);

const normalizedFeedUrl = (u: string): string => {
  try {
    const x = new URL(u);
    x.hash = '';
    return x.toString();
  } catch {
    return u;
  }
};

function describe(t: Target, r: LoadResult): Row {
  const m = r.meta;
  const row: Row = {
    id: t.id,
    name: t.name,
    feed: t.feed,
    custom: t.custom,
    topics: t.topics,
    verdict: 'OK',
    reason: '',
    flags: [],
    status: m.status,
    finalUrl: m.finalUrl,
    contentType: m.contentType.split(';')[0]?.trim() ?? '',
    bytes: m.bytes,
    truncated: m.truncated,
    ms: m.ms,
    cdn: cdnOf(m.headers),
    hostCheck: m.hostCheck ?? '',
    items: 0,
    newest: null,
    ageDays: null,
    withImage: 0,
    withBody: 0,
    declaredLanguage: '',
    firstImages: [],
  };
  if (!r.ok) {
    row.verdict = 'FAIL';
    row.reason = r.reason;
    return row;
  }
  const items: Item[] = r.feed.items;
  row.items = items.length;
  row.declaredLanguage = r.feed.language;
  row.newest = items.find((i) => i.publishedAt)?.publishedAt ?? null; // (items come newest first)
  row.ageDays = row.newest ? (NOW - Date.parse(row.newest)) / DAY : null;
  row.withImage = items.filter((i) => i.image).length;
  row.withBody = items.filter((i) => i.contentHtml).length;
  row.firstImages = items.flatMap((i) => (i.image ? [i.image] : [])).slice(0, 3);

  if (row.ageDays === null) row.flags.push('NO-DATES');
  if (row.items < 5) row.flags.push('FEW-ITEMS');
  if (row.withImage === 0) row.flags.push('NO-IMAGES');
  else if (row.withImage < row.items / 2) row.flags.push('FEW-IMAGES');
  if (row.ms > 4000) row.flags.push('SLOW');
  if (row.truncated) row.flags.push('CUT-AT-CAP');
  if (!t.custom && normalizedFeedUrl(t.feed) !== normalizedFeedUrl(m.finalUrl)) row.flags.push('REDIRECTS');
  if (t.language && r.feed.language && r.feed.language !== t.language) row.flags.push(`LANG=${r.feed.language}`);
  if (row.cdn.includes('challenge')) row.flags.push('CHALLENGE');

  if (row.ageDays !== null && row.ageDays > STALE_DAYS) row.verdict = 'STALE';
  else if (row.flags.some((f) => WARN_FLAGS.has(f) || f.startsWith('LANG='))) row.verdict = 'WARN';
  return row;
}

// ── optional probes ───────────────────────────────────────────────────────────

const BROWSER_UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36';

/** Is this what a picture starts with? (Some CDNs label images `application/octet-stream`; browsers show them anyway.) */
function looksLikeImage(b: Uint8Array): string | null {
  const at = (i: number, s: string) => [...s].every((c, k) => b[i + k] === c.charCodeAt(0));
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpeg';
  if (b[0] === 0x89 && at(1, 'PNG')) return 'png';
  if (at(0, 'GIF8')) return 'gif';
  if (at(0, 'RIFF') && at(8, 'WEBP')) return 'webp';
  if (at(4, 'ftypavif') || at(4, 'ftypavis')) return 'avif';
  if (at(0, '<svg') || at(0, '<?xml')) return 'svg';
  return null;
}

/** What a browser on the reader's machine would get for one picture: status, type and size — requested without a Referer, as the app does. */
async function probeImage(url: string): Promise<string> {
  try {
    const res = await fetch(url, {
      redirect: 'follow',
      signal: AbortSignal.timeout(10_000),
      headers: { 'User-Agent': BROWSER_UA, Accept: 'image/avif,image/webp,image/apng,image/*,*/*;q=0.8' },
    });
    const type = (res.headers.get('content-type') ?? '').split(';')[0] ?? '';
    const bytes = new Uint8Array(await res.arrayBuffer());
    const sniffed = looksLikeImage(bytes);
    const ok = res.ok && (type.startsWith('image/') || sniffed !== null);
    const size = `${Math.round(bytes.length / 1024)} KB`;
    const note = res.ok && !type.startsWith('image/') && sniffed ? ` (labelled ${type || 'nothing'}, bytes are ${sniffed})` : '';
    return `${ok ? 'ok' : 'BAD'} ${res.status} ${type || '?'} ${size}${bytes.length > 1_500_000 ? ' HEAVY' : ''}${note}`;
  } catch (e) {
    return `BAD ${(e as Error).name}`;
  }
}

/** Does the answer change with who is asking? (status only; the baseline is what the function sends). */
async function probeAgents(feed: string, baseline: number): Promise<string> {
  const agents: Array<[string, string]> = [
    ['curl', 'curl/8.7.1'],
    ['python', 'python-requests/2.32.3'],
    ['none', ''],
  ];
  const out: string[] = [];
  for (const [label, ua] of agents) {
    try {
      const res = await fetch(feed, { redirect: 'follow', signal: AbortSignal.timeout(10_000), headers: ua ? { 'User-Agent': ua } : { 'User-Agent': '' } });
      await res.body?.cancel().catch(() => {});
      if (res.status !== baseline) out.push(`${label}:${res.status}`);
    } catch {
      out.push(`${label}:ERR`);
    }
  }
  return out.join(' ');
}

// ── run ───────────────────────────────────────────────────────────────────────

async function pool<T, R>(items: readonly T[], n: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out = new Array<R>(items.length);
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

async function check(t: Target): Promise<Row> {
  // (for --save: keep a copy of every answer's bytes while loadFeed reads its own)
  const copies = new Map<string, Promise<ArrayBuffer>>();
  const result = await loadFeed(t.feed, {
    fetch: async (url, init) => {
      const res = await fetch(url, init);
      if (SAVE && res.status === 200) copies.set(url, res.clone().arrayBuffer());
      return res;
    },
    resolveHost,
    timeoutMs: TIMEOUT,
  });
  const row = describe(t, result);
  const saved = SAVE && result.ok ? await copies.get(result.meta.finalUrl)?.catch(() => null) : null;
  if (SAVE && saved) {
    mkdirSync(resolve(SAVE), { recursive: true });
    writeFileSync(resolve(SAVE, `${t.id}.xml`), new Uint8Array(saved));
  }
  if (WITH_IMAGES && result.ok) {
    const probes = await Promise.all(row.firstImages.slice(0, 2).map(probeImage));
    row.images = probes.join(' | ');
    if (probes.some((p) => p.startsWith('BAD'))) row.flags.push('IMG-FAIL');
    if (probes.some((p) => p.includes('HEAVY'))) row.flags.push('IMG-HEAVY');
    if (!probes.length) row.images = '-';
  }
  if (UA_PROBE) {
    row.uaProbe = await probeAgents(t.feed, result.meta.status || 200);
    if (row.uaProbe) row.flags.push('UA-SENSITIVE');
  }
  return row;
}

const list = targets();
if (!list.length) {
  console.error('nothing to check');
  process.exit(2);
}
if (!JSON_OUT) console.error(`checking ${list.length} feed${list.length === 1 ? '' : 's'} from this machine (${CONCURRENCY} at a time, ${TIMEOUT} ms each)…`);
const rows = await pool(list, CONCURRENCY, check);

// ── output ────────────────────────────────────────────────────────────────────

if (JSON_OUT) {
  console.log(JSON.stringify(rows, null, 2));
} else {
  const pad = (s: string, n: number, right = false) => (right ? s.padStart(n) : s.padEnd(n));
  const short = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);
  const kb = (n: number) => (n >= 1_000_000 ? `${(n / 1_000_000).toFixed(1)}M` : n >= 1000 ? `${Math.round(n / 1000)}K` : String(n));
  const idW = Math.max(...rows.map((r) => r.id.length), 2);
  const header = `${pad('source', idW)}  HTTP  ${pad('content-type', 22)} ${pad('bytes', 6, true)}  ${pad('n', 3, true)}  ${pad('newest', 11)} ${pad('img', 7)} ${pad('full', 4, true)}  ${pad('ms', 5, true)}  ${pad('cdn', 12)} verdict`;
  console.log(bold(header));
  console.log(dim('-'.repeat(header.length)));
  for (const r of rows) {
    const verdict = r.verdict === 'OK' ? green('OK') : r.verdict === 'FAIL' ? red(`FAIL ${r.reason}`) : r.verdict === 'STALE' ? red('STALE') : yellow('WARN');
    const newest = r.newest ? `${r.newest.slice(0, 10)}${r.ageDays !== null && r.ageDays > STALE_DAYS ? '!' : ''}` : '-';
    const flags = r.flags.length ? dim(` ${r.flags.join(' ')}`) : '';
    console.log(
      `${pad(r.id, idW)}  ${pad(r.status ? String(r.status) : '---', 4)}  ${pad(short(r.contentType || '-', 22), 22)} ${pad(kb(r.bytes), 6, true)}  ${pad(String(r.items), 3, true)}  ${pad(newest, 11)} ${pad(`${r.withImage}/${r.items}`, 7)} ${pad(String(r.withBody), 4, true)}  ${pad(String(Math.round(r.ms)), 5, true)}  ${pad(short(r.cdn || '-', 12), 12)} ${verdict}${flags}`,
    );
    const moved = !r.custom && normalizedFeedUrl(r.feed) !== normalizedFeedUrl(r.finalUrl);
    if (moved) console.log(dim(`${pad('', idW)}        ↳ ${r.finalUrl}`));
    if (r.images) console.log(dim(`${pad('', idW)}        ↳ pictures: ${r.images}`));
    if (r.uaProbe) console.log(dim(`${pad('', idW)}        ↳ other User-Agents get: ${r.uaProbe}`));
  }

  const failed = rows.filter((r) => r.verdict === 'FAIL');
  const stale = rows.filter((r) => r.verdict === 'STALE');
  const warn = rows.filter((r) => r.verdict === 'WARN');
  console.log('');
  console.log(
    `${bold(String(rows.length))} checked: ${green(`${rows.length - failed.length - stale.length - warn.length} ok`)}, ${yellow(`${warn.length} warn`)}, ${red(`${stale.length} stale`)}, ${red(`${failed.length} failed`)}`,
  );
  for (const r of failed) console.log(red(`  FAIL ${r.id}: ${r.reason}${r.status ? ` (HTTP ${r.status})` : ''} — ${r.finalUrl}`));
  for (const r of stale) console.log(red(`  STALE ${r.id}: newest article ${r.newest?.slice(0, 10)} (${Math.round(r.ageDays ?? 0)} days ago)`));

  // which feeds sit behind a network that sells bot protection (they answered this machine; a cloud address may get a different answer)
  const guarded = new Map<string, string[]>();
  for (const r of rows) {
    const key = ['datadome', 'imperva', 'akamai', 'sucuri'].includes(r.cdn) ? r.cdn : r.cdn.startsWith('cloudflare') ? 'cloudflare' : '';
    if (key) guarded.set(key, [...(guarded.get(key) ?? []), r.id]);
  }
  if (guarded.size) {
    console.log('');
    console.log(bold('behind bot-protection networks (answered here; a cloud address may be treated differently — verify with the deployed function):'));
    for (const [name, ids] of guarded) console.log(`  ${pad(name, 11)} ${ids.join(', ')}`);
  }

  // does every topic keep at least four live English sources — and are the ones that "following a topic" pulls in alive?
  if (!opt('only') && !opt('topic') && !all('url').length) {
    const live = new Set(rows.filter((r) => r.verdict === 'OK' || r.verdict === 'WARN').map((r) => r.id));
    console.log('');
    console.log(bold('topics (live English sources / total):'));
    for (const t of TOPICS) {
      const src = sourcesForTopic(t.id);
      const n = src.filter((s) => live.has(s.id)).length;
      const dead = src.slice(0, TOPIC_FOLLOW_SOURCES).filter((s) => !live.has(s.id));
      const line = `  ${pad(t.label, 26)} ${n}/${src.length}${dead.length ? `  (followed by default but not live: ${dead.map((s) => s.id).join(', ')})` : ''}`;
      console.log(n >= 4 && !dead.length ? green(line) : red(line));
    }
  }
}

process.exit(rows.some((r) => r.verdict === 'FAIL' || r.verdict === 'STALE') ? 1 : 0);
