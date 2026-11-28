// Edge Function: link-preview
//
// Given a URL a member pasted into a message, fetch it *on the server* and return its title / description / image, so
// the app can show a preview card without every viewer's browser contacting the linked site (which would leak their IP
// to it). The thumbnail is copied into our own public `link-previews` bucket for the same reason.
//
// Safety: the caller must be a signed-in user; only public http(s) hosts are fetched (see lib.ts — private/loopback/
// link-local addresses are refused, DNS answers are checked, every redirect is re-checked); responses are size- and
// time-limited; results are cached in `link_previews`.
//
// DNS: if the runtime cannot look names up at all, only https addresses are fetched (otherwise every link would be refused). Known limit: DNS is resolved once to check it and again by fetch(); a hostile DNS server could answer differently the
// second time (rebinding). Supabase Edge Functions run in an isolated network, which is the backstop.
import { createClient } from 'jsr:@supabase/supabase-js@2';
import { addressesArePublic, checkUrl, dnsLookupUnavailable, normalizeUrl, overLimit, parsePage } from './lib.ts';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

const HTML_LIMIT = 600_000;
const IMAGE_LIMIT = 1_500_000;
const TIMEOUT_MS = 6000;
const MAX_REDIRECTS = 3;
const CACHE_DAYS = 7;
const IMAGE_TYPES: Record<string, string> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/gif': 'gif', 'image/webp': 'webp' };

// Answers for a URL asked again soon are served from memory (skipping the database read); the table `link_previews` is the durable cache.
const MEMORY_MS = 10 * 60_000;
const MEMORY_MAX = 300;
const memory = new Map<string, { at: number; body: unknown }>();
function remember(key: string, body: unknown) {
  memory.delete(key);
  memory.set(key, { at: Date.now(), body });
  while (memory.size > MEMORY_MAX) {
    const oldest = memory.keys().next().value;
    if (oldest === undefined) break;
    memory.delete(oldest);
  }
}

// A new link costs a fetch and (often) a stored thumbnail, so each person gets 20 of those per 5 minutes (answers from memory or the
// `link_previews` cache are free). Per function instance — enough to stop one account filling the bucket, not a hard quota.
const FETCH_MAX = 20;
const FETCH_WINDOW_MS = 5 * 60_000;
const fetches = new Map<string, number[]>();

const admin = createClient(Deno.env.get('SUPABASE_URL') as string, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') as string, { auth: { persistSession: false } });

async function sha256(text: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

async function sha256Bytes(bytes: Uint8Array): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** Every address the name points to is public. If lookups can't be done in this runtime at all, only `https` is let through (see lib.ts). */
async function resolvesPublic(host: string, https: boolean): Promise<boolean> {
  if (/^[\d.]+$/.test(host) || host.includes(':')) return true; // literal IPs were already checked by checkUrl
  try {
    const settled = await Promise.allSettled([Deno.resolveDns(host, 'A'), Deno.resolveDns(host, 'AAAA')]);
    const answers = settled.flatMap((r) => (r.status === 'fulfilled' ? r.value : []));
    if (answers.length > 0) return addressesArePublic(answers);
    return https && settled.every((r) => r.status === 'rejected' && dnsLookupUnavailable(r.reason));
  } catch (err) {
    return https && dnsLookupUnavailable(err);
  }
}

/** fetch() that re-validates the target at every hop and gives up quickly. */
async function safeFetch(start: string, accept: string): Promise<Response | null> {
  let url = start;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const check = checkUrl(url);
    if (!check.ok || !(await resolvesPublic(check.url.hostname, check.url.protocol === 'https:'))) return null;
    const res = await fetch(check.url, {
      redirect: 'manual',
      signal: AbortSignal.timeout(TIMEOUT_MS),
      headers: { Accept: accept, 'User-Agent': 'Mozilla/5.0 (compatible; pact-link-preview/1.0)', 'Accept-Language': 'en' },
    }).catch(() => null);
    if (!res) return null;
    if (res.status >= 300 && res.status < 400) {
      const loc = res.headers.get('location');
      await res.body?.cancel();
      if (!loc) return null;
      url = new URL(loc, check.url).toString();
      continue;
    }
    return res.ok ? res : null;
  }
  return null;
}

async function readLimited(res: Response, limit: number): Promise<Uint8Array | null> {
  const reader = res.body?.getReader();
  if (!reader) return null;
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.length;
    if (total > limit) {
      await reader.cancel();
      return limit === HTML_LIMIT ? concat(chunks, total - value.length) : null; // HTML: keep what we have (the <head> is early)
    }
    chunks.push(value);
  }
  return concat(chunks, total);
}
function concat(chunks: Uint8Array[], total: number): Uint8Array {
  const out = new Uint8Array(total);
  let off = 0;
  for (const c of chunks) {
    out.set(c.subarray(0, Math.min(c.length, total - off)), off);
    off += c.length;
    if (off >= total) break;
  }
  return out;
}

/**
 * Copy a thumbnail into our public bucket. The object's name carries a hash of its CONTENT (`<url hash>-<content hash>.<ext>`), so a name
 * never changes what it holds and browsers/the CDN may keep it for a year (`cacheControl`); if the page's picture changes later the new
 * copy simply gets a new name. Egress from this bucket is what every viewer of a link preview downloads.
 */
async function storeImage(imageUrl: string, key: string): Promise<string | null> {
  const res = await safeFetch(imageUrl, 'image/*');
  if (!res) return null;
  const type = (res.headers.get('content-type') ?? '').split(';')[0]?.trim().toLowerCase() ?? '';
  const ext = IMAGE_TYPES[type];
  if (!ext) {
    await res.body?.cancel();
    return null;
  }
  const bytes = await readLimited(res, IMAGE_LIMIT);
  if (!bytes) return null;
  const path = `${key}-${(await sha256Bytes(bytes)).slice(0, 12)}.${ext}`;
  const { error } = await admin.storage.from('link-previews').upload(path, bytes, { contentType: type, upsert: true, cacheControl: '31536000' });
  return error ? null : path;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json({ error: 'method_not_allowed' }, 405);

  // Only real signed-in users (the anon key alone is not enough).
  const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '');
  const { data: auth } = await admin.auth.getUser(token);
  if (!auth.user) return json({ error: 'unauthorized' }, 401);

  let target: string;
  try {
    const body = (await req.json()) as { url?: unknown };
    if (typeof body.url !== 'string' || body.url.length > 2000) return json({ error: 'bad_request' }, 400);
    const check = checkUrl(body.url);
    if (!check.ok) return json({ ok: false, reason: check.reason });
    target = normalizeUrl(check.url.toString());
  } catch {
    return json({ error: 'bad_request' }, 400);
  }

  const key = await sha256(target);
  const publicBase = `${Deno.env.get('SUPABASE_URL')}/storage/v1/object/public/link-previews/`;
  const shape = (r: { title: string | null; description: string | null; site: string | null; image_path: string | null }) => ({
    ok: true,
    url: target,
    title: r.title,
    description: r.description,
    site: r.site,
    image: r.image_path ? `${publicBase}${r.image_path}` : null,
  });

  const warm = memory.get(key);
  if (warm && Date.now() - warm.at < MEMORY_MS) return json(warm.body);

  const { data: cached } = await admin.from('link_previews').select('title, description, site, image_path, fetched_at').eq('url_hash', key).maybeSingle();
  if (cached && Date.now() - Date.parse(cached.fetched_at) < CACHE_DAYS * 86_400_000) {
    const body = shape(cached);
    remember(key, body);
    return json(body);
  }

  if (overLimit(fetches, auth.user.id, Date.now(), FETCH_MAX, FETCH_WINDOW_MS)) return json({ ok: false, reason: 'rate_limited' });
  const res = await safeFetch(target, 'text/html,application/xhtml+xml');
  if (!res) return json({ ok: false, reason: 'unreachable' });
  const type = (res.headers.get('content-type') ?? '').split(';')[0]?.trim().toLowerCase() ?? '';

  let info: { title: string | null; description: string | null; site: string | null; image: string | null };
  if (type.startsWith('text/html') || type === 'application/xhtml+xml') {
    const bytes = await readLimited(res, HTML_LIMIT);
    if (!bytes) return json({ ok: false, reason: 'unreadable' });
    info = parsePage(new TextDecoder('utf-8', { fatal: false }).decode(bytes), res.url || target);
  } else if (IMAGE_TYPES[type]) {
    await res.body?.cancel();
    info = { title: null, description: null, site: new URL(target).hostname.replace(/^www\./, ''), image: target }; // a direct link to a picture
  } else {
    await res.body?.cancel();
    return json({ ok: false, reason: 'not_a_page' });
  }

  const image_path = info.image ? await storeImage(info.image, key) : null;
  if (!info.title && !info.description && !image_path) return json({ ok: false, reason: 'nothing_to_show' });

  const row = { url_hash: key, url: target, title: info.title, description: info.description, site: info.site, image_path, fetched_at: new Date().toISOString() };
  await admin.from('link_previews').upsert(row, { onConflict: 'url_hash' });
  const body = shape(row);
  remember(key, body);
  // The previous copy of this page's thumbnail (an older name) is no longer referenced.
  if (cached?.image_path && cached.image_path !== image_path) void admin.storage.from('link-previews').remove([cached.image_path]);
  return json(body);
});
