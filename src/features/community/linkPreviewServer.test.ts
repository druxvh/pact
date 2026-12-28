import { describe, expect, it } from 'vitest';
import {
  addressesArePublic,
  checkUrl,
  decodeEntities,
  decodePage,
  dnsLookupUnavailable,
  isPrivateIPv4,
  isPrivateIPv6,
  metaTags,
  normalizeUrl,
  overLimit,
  parsePage,
  readLimited,
} from '../../../supabase/functions/link-preview/lib';

describe('SSRF guard: addresses', () => {
  it('refuses every private / special IPv4 range, including the cloud metadata address', () => {
    for (const ip of [
      '127.0.0.1',
      '10.1.2.3',
      '172.16.0.1',
      '172.31.255.255',
      '192.168.1.1',
      '169.254.169.254',
      '0.0.0.0',
      '100.64.0.1',
      '224.0.0.1',
      '255.255.255.255',
      '192.0.0.8',
      '192.0.2.7',
      '198.51.100.1',
      '203.0.113.9',
      '198.18.0.1',
    ]) {
      expect(isPrivateIPv4(ip), ip).toBe(true);
    }
  });
  it('allows ordinary public IPv4', () => {
    for (const ip of ['8.8.8.8', '1.1.1.1', '172.15.0.1', '172.32.0.1', '93.184.216.34', '100.63.255.255', '192.0.66.8', '192.0.64.1', '192.0.127.254'])
      expect(isPrivateIPv4(ip), ip).toBe(false); // 192.0.64.0/18 is WordPress.com: real sites live there
  });
  it('refuses malformed addresses rather than guessing', () => {
    for (const ip of ['', '1.2.3', '1.2.3.4.5', '256.1.1.1', 'a.b.c.d', '1.2.3.-4']) expect(isPrivateIPv4(ip), ip).toBe(true);
  });
  it('refuses private IPv6, including IPv4 hidden inside IPv6', () => {
    for (const ip of [
      '::1',
      '::',
      'fe80::1',
      'fc00::1',
      'fd12:3456::1',
      'ff02::1',
      '::ffff:127.0.0.1',
      '::ffff:10.0.0.1',
      '::ffff:7f00:1',
      '::ffff:a9fe:a9fe',
      '[::1]',
      '64:ff9b::1',
      '2001:db8::1',
      '::7f00:1', // IPv4-compatible loopback
      '::ffff:0:7f00:1',
      'fec0::1', // deprecated site-local
      '2002:7f00:1::', // 6to4 wrapping 127.0.0.1
      '2001::1', // Teredo
      '100::1', // discard-only
    ]) {
      expect(isPrivateIPv6(ip), ip).toBe(true);
    }
  });
  it('allows public IPv6', () => {
    for (const ip of ['2606:4700:4700::1111', '2a00:1450:4001:81b::200e', '::ffff:8.8.8.8']) expect(isPrivateIPv6(ip), ip).toBe(false);
  });
  it('after DNS, one private answer is enough to refuse, and no answers is a refusal', () => {
    expect(addressesArePublic(['8.8.8.8', '2606:4700:4700::1111'])).toBe(true);
    expect(addressesArePublic(['8.8.8.8', '10.0.0.1'])).toBe(false);
    expect(addressesArePublic([])).toBe(false);
  });
});

describe('SSRF guard: URLs', () => {
  it('accepts normal public pages', () => {
    for (const u of ['https://example.com/a?b=1#c', 'https://sub.example.co.uk:443/x']) expect(checkUrl(u).ok, u).toBe(true);
  });
  it('is https only: a plain-http fetch has no certificate to check, so a rebinding name could reach an internal service', () => {
    for (const u of ['http://example.com', 'http://example.com:80/x']) expect(checkUrl(u), u).toEqual({ ok: false, reason: 'only https' });
  });
  it('refuses other schemes, credentials, odd ports and internal names', () => {
    const bad = [
      'file:///etc/passwd',
      'ftp://example.com',
      'javascript:alert(1)',
      'data:text/html,hi',
      'https://user:pw@example.com',
      'https://example.com:8080',
      'https://example.com:22',
      'http://localhost/',
      'http://app.localhost',
      'http://printer.local',
      'http://db.internal',
      'http://intranet',
      'http://127.0.0.1',
      'http://169.254.169.254/latest/meta-data',
      'http://[::1]/',
      'http://2130706433/',
      'not a url',
      '',
    ];
    for (const u of bad) expect(checkUrl(u).ok, u).toBe(false);
  });
  it('treats a numeric-only host (decimal/hex/octal tricks) as internal because the URL parser normalises it', () => {
    expect(checkUrl('http://2130706433/').ok).toBe(false); // 127.0.0.1
    expect(checkUrl('http://0x7f.0.0.1/').ok).toBe(false);
    expect(checkUrl('http://0177.0.0.1/').ok).toBe(false);
  });
  it('normalises urls for caching', () => {
    expect(normalizeUrl('https://EXAMPLE.com/a#frag')).toBe('https://example.com/a');
  });
});

describe('reading a page', () => {
  const html = `<!doctype html><html><head><title>Fallback &amp; title</title>
    <meta property="og:title" content="The &quot;real&quot; title &#x1F600;">
    <meta name='description' content='plain description'>
    <meta property="og:description" content="OG description">
    <meta property="og:image" content="/img/cover.png">
    <meta property="og:site_name" content="Example News">
    <meta property="og:title" content="duplicate ignored"></head><body>hi</body></html>`;
  it('prefers Open Graph, decodes entities, resolves relative image URLs and keeps the first of duplicates', () => {
    expect(parsePage(html, 'https://example.com/post/1')).toEqual({
      title: 'The "real" title 😀',
      description: 'OG description',
      site: 'Example News',
      image: 'https://example.com/img/cover.png',
    });
  });
  it('falls back to <title>, the description meta and the hostname', () => {
    const p = parsePage('<title>Only a title</title><meta name="description" content="d">', 'https://www.example.org/x');
    expect(p).toEqual({ title: 'Only a title', description: 'd', site: 'example.org', image: null });
  });
  it('clips long text and survives junk', () => {
    expect(parsePage(`<meta property="og:title" content="${'x'.repeat(500)}">`, 'https://a.com').title?.length).toBeLessThanOrEqual(140);
    expect(parsePage('', 'https://a.com')).toEqual({ title: null, description: null, site: 'a.com', image: null });
    expect(parsePage('<meta property="og:image" content="http://[bad">', 'https://a.com').image).toBeNull();
  });
  it('decodes entities safely (no surrogate halves, no huge code points)', () => {
    expect(decodeEntities('a&#55357;b&#99999999;c&amp;&unknown;')).toBe('abc&&unknown;');
    expect([...metaTags('<meta name="a" content="1"><meta name="A" content="2">').entries()]).toEqual([['a', '1']]);
  });
});

describe('parsePage: hostile pages cannot pin the CPU', () => {
  const timed = (html: string) => {
    const t = performance.now();
    const info = parsePage(html, 'https://example.com/');
    return { ms: performance.now() - t, info };
  };

  it('an unterminated <meta repeated 400 KB worth finishes quickly (it took over a minute before)', () => {
    const { ms } = timed('<meta '.repeat(70_000));
    expect(ms).toBeLessThan(1500);
  });

  it('tens of thousands of unclosed <title> tags finish quickly', () => {
    const { ms } = timed('<title>'.repeat(60_000));
    expect(ms).toBeLessThan(1500);
  });

  it('still reads a normal page, including after a long inline script, and ignores anything past </head>', () => {
    const html = `<html><head><script>${'x'.repeat(50_000)}</script><meta property="og:title" content="Real title"><title>fallback</title></head><body><meta property="og:title" content="from the body"></body></html>`;
    expect(parsePage(html, 'https://example.com/').title).toBe('Real title');
  });
});

describe('a polite limit per person', () => {
  it('lets `max` turns through per window, then refuses until the oldest ones age out; people are counted separately', () => {
    const hits = new Map<string, number[]>();
    for (let i = 0; i < 3; i++) expect(overLimit(hits, 'a', 1000 + i, 3, 60_000)).toBe(false);
    expect(overLimit(hits, 'a', 1010, 3, 60_000)).toBe(true);
    expect(overLimit(hits, 'a', 1011, 3, 60_000)).toBe(true); // a refused call is not counted: it doesn't extend the wait
    expect(overLimit(hits, 'b', 1010, 3, 60_000)).toBe(false);
    expect(overLimit(hits, 'a', 1000 + 60_000, 3, 60_000)).toBe(false); // the first one has aged out
  });
  it('forgets people who have gone quiet, so the table cannot grow for ever', () => {
    const hits = new Map<string, number[]>();
    for (let i = 0; i < 2500; i++) overLimit(hits, `u${i}`, 0, 5, 1000);
    overLimit(hits, 'late', 5000, 5, 1000);
    expect(hits.size).toBeLessThan(10);
  });
});

describe('DNS lookups that cannot be made here', () => {
  it('tells "this runtime has no lookups" from "this name does not exist"', () => {
    expect(dnsLookupUnavailable(new TypeError('Deno.resolveDns is not a function'))).toBe(true);
    expect(dnsLookupUnavailable({ name: 'NotCapable', message: 'x' })).toBe(true);
    expect(dnsLookupUnavailable({ name: 'PermissionDenied', message: 'x' })).toBe(true);
    expect(dnsLookupUnavailable(new Error('resolveDns is not implemented'))).toBe(true);
    expect(dnsLookupUnavailable({ name: 'NotFound', message: 'no record found for Query' })).toBe(false);
    expect(dnsLookupUnavailable(new Error('timed out'))).toBe(false);
    expect(dnsLookupUnavailable(null)).toBe(false);
  });
});

describe('pages and pictures that are not perfect', () => {
  const body = (chunks: Uint8Array[], breaks = false) =>
    new Response(
      new ReadableStream({
        pull(c) {
          const next = chunks.shift();
          if (next) c.enqueue(next);
          else if (breaks) c.error(new DOMException('timed out', 'TimeoutError'));
          else c.close();
        },
      }),
    );
  const bytes = (s: string) => new TextEncoder().encode(s);

  it('a page that breaks off (the time limit) is read as far as it came; a picture that does is no picture. Neither throws.', async () => {
    const got = await readLimited(body([bytes('<title>Hi</title>'), bytes('<p>')], true), 1000, true);
    expect(new TextDecoder().decode(got as Uint8Array)).toBe('<title>Hi</title><p>');
    expect(await readLimited(body([bytes('abc')], true), 1000, false)).toBeNull();
    expect(await readLimited(body([], true), 1000, true)).toBeNull();
  });
  it('over the limit: a page keeps its start, a picture is refused', async () => {
    const two = () => body([new Uint8Array(6), new Uint8Array(6)]);
    expect((await readLimited(two(), 10, true))?.length).toBe(6);
    expect(await readLimited(two(), 10, false)).toBeNull();
    expect((await readLimited(two(), 12, false))?.length).toBe(12);
  });
  it('reads a page in the encoding it says it is in', () => {
    const cyrillic = new Uint8Array([0xcf, 0xf0, 0xe8, 0xe2, 0xe5, 0xf2]); // "Привет" in windows-1251
    const page = (meta: string) => new Uint8Array([...bytes(`<head>${meta}<title>`), ...cyrillic, ...bytes('</title></head>')]);
    const title = (b: Uint8Array, type: string | null) => parsePage(decodePage(b, type), 'https://a.ru/').title;
    expect(title(page(''), 'text/html; charset=windows-1251')).toBe('Привет');
    expect(title(page('<meta charset="windows-1251">'), 'text/html')).toBe('Привет');
    expect(title(page('<meta http-equiv="Content-Type" content="text/html; charset=windows-1251">'), null)).toBe('Привет');
    expect(title(bytes('<title>Grüße</title>'), 'text/html; charset=nonsense-9')).toBe('Grüße');
  });
  it('never cuts an emoji in half', () => {
    const title = parsePage(`<title>${'a'.repeat(138)}😀 and more</title>`, 'https://a.dev/').title as string;
    expect(title.isWellFormed()).toBe(true);
    expect(decodeEntities('&constructor;')).toBe('&constructor;');
  });
});
