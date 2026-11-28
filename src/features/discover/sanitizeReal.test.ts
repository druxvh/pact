// The MARKUP of real article bodies, as publishers' feeds deliver them (trimmed, kept in __fixtures__/*.html.txt — text files, so no formatter or linter touches them), run through the sanitiser the
// reader uses and through the Edge Function's parser — the markup the hand-written cases in sanitize.test.ts only imagine. The words are same-length filler: this repository is public, and no
// publisher's text belongs in it (links, picture addresses and the structure are kept exactly; a few generic phrases the tests look for are too). Keep it that way when adding a fixture.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseFeed } from '../../../supabase/functions/feeds/lib';
import { parseSrcset, type SafeElement, type SafeNode, sanitizeHtml, textOf } from './sanitize';

// (vitest runs from the project root)
const fixture = (name: string) => readFileSync(join(process.cwd(), 'src/features/discover/__fixtures__', name), 'utf8');
const BASE = 'https://example.com/story/';

const FIXTURES = [
  'nasa-lake-pelku.html.txt',
  'ars-mouse-fight-club.html.txt',
  'mit-roundtable.html.txt',
  'pcgamer-wooting.html.txt',
  'pcgamer-gta6-airport.html.txt',
  'spacecom-supernova.html.txt',
  'dezeen-events-guide.html.txt',
  'uxcollective-pixel.html.txt',
  'smashing-container-queries.html.txt',
  'verge-tweet.html.txt',
  'businessinsider-tweet.html.txt',
] as const;

const SAFE_TAGS = new Set([
  'p',
  'div',
  'h1',
  'h2',
  'h3',
  'h4',
  'ul',
  'ol',
  'li',
  'blockquote',
  'pre',
  'code',
  'strong',
  'em',
  'b',
  'i',
  'a',
  'img',
  'figure',
  'figcaption',
  'br',
  'hr',
  'table',
  'thead',
  'tbody',
  'tfoot',
  'tr',
  'th',
  'td',
  'caption',
  'sup',
  'sub',
  'del',
  's',
  'mark',
  'abbr',
  'cite',
  'kbd',
  'small',
  'dl',
  'dt',
  'dd',
  'time',
]);

function all(nodes: readonly SafeNode[]): SafeElement[] {
  return nodes.flatMap((n) => (typeof n === 'string' ? [] : [n, ...all(n.children)]));
}
const imgs = (nodes: readonly SafeNode[]) => all(nodes).filter((e) => e.tag === 'img');
const tagsOf = (nodes: readonly SafeNode[]) => new Set(all(nodes).map((e) => e.tag as string));
const clean = (name: string) => sanitizeHtml(fixture(name), { base: BASE });

describe('real article bodies through the sanitiser', () => {
  it.each(FIXTURES)(
    '%s: only allowed elements, https pictures without a referrer, http(s) links, no handlers or styles, and the article is still there',
    (name) => {
      const tree = clean(name);
      expect(textOf(tree).length, name).toBeGreaterThan(300);
      for (const el of all(tree)) {
        expect(SAFE_TAGS.has(el.tag), `${name}: <${el.tag}>`).toBe(true);
        for (const [k, v] of Object.entries(el.attrs ?? {})) {
          expect(k, `${name}: ${el.tag}`).not.toMatch(/^on|^style$|^class$|^id$/i);
          if (typeof v === 'string') expect(v, `${name}: ${el.tag} ${k}`).not.toMatch(/javascript:|data:|vbscript:/i);
        }
        if (el.tag === 'img') {
          expect(el.attrs?.src, name).toMatch(/^https:\/\/[^/]+\.[^/]+\//);
          expect(el.attrs?.referrerPolicy, name).toBe('no-referrer');
          expect(el.attrs?.loading, name).toBe('lazy');
        }
        if (el.tag === 'a') expect(el.attrs?.href, name).toMatch(/^https?:\/\//);
      }
    },
  );

  it.each(FIXTURES)('%s: nothing that could run, embed or phone home survives', (name) => {
    const tags = tagsOf(clean(name));
    for (const bad of ['script', 'style', 'iframe', 'object', 'embed', 'video', 'audio', 'svg', 'form', 'input', 'button', 'noscript', 'source', 'picture'])
      expect(tags.has(bad), `${name}: ${bad}`).toBe(false);
  });

  it('NASA: a figure with a link-wrapped picture that has a srcset (whose URLs contain commas) and an inline style', () => {
    const tree = clean('nasa-lake-pelku.html.txt');
    const [first] = imgs(tree);
    expect(first?.attrs?.src).toBe('https://www.nasa.gov/wp-content/uploads/2026/11/iss075e0267074orig.jpg?w=2048');
    expect(String(first?.attrs?.alt)).toContain('C-shaped lake');
    expect(first?.attrs).toMatchObject({ width: 2048, height: 943 });
    expect(Object.keys(first?.attrs ?? {})).not.toContain('style');
    expect(tagsOf(tree).has('figure')).toBe(true);
    // the srcset, read as the HTML spec does: the commas inside ?resize=300,138 do not split a candidate
    const srcset = /srcset="([^"]+)"/.exec(fixture('nasa-lake-pelku.html.txt'))?.[1] ?? '';
    const candidates = parseSrcset(srcset);
    expect(candidates.length).toBeGreaterThan(6);
    expect(candidates.map((c) => c.width)).toEqual(expect.arrayContaining([300, 768, 1024, 1536, 2048, 3756]));
    for (const c of candidates) expect(c.url, String(c.width)).toMatch(/^https:\/\/www\.nasa\.gov\/wp-content\/uploads\/.+\.jpg(\?resize=\d+,\d+)?$/);
  });

  it('PC Gamer: the YouTube embed and the third-party script are gone, the lazy-loaded picture and the text stay', () => {
    const tree = clean('pcgamer-wooting.html.txt');
    expect(fixture('pcgamer-wooting.html.txt')).toMatch(/<iframe[^>]+youtube-nocookie\.com\/embed/);
    expect(JSON.stringify(tree)).not.toMatch(/youtube-nocookie|kwizly|iframe|widgets\.js/i);
    expect(tagsOf(tree).has('iframe')).toBe(false);
    // (the story's own links to YouTube are ordinary links and stay)
    expect(all(tree).some((e) => e.tag === 'a' && String(e.attrs?.href).startsWith('https://www.youtube.com/watch'))).toBe(true);
    expect(imgs(tree).length).toBeGreaterThan(0);
    expect(textOf(tree)).toMatch(/Wooting/);
  });

  it('PC Gamer: a table keeps its shape and its words', () => {
    const tree = clean('pcgamer-gta6-airport.html.txt');
    const tags = all(tree).map((e) => e.tag);
    expect(tags).toEqual(expect.arrayContaining(['table', 'tr', 'td']));
    const cells = all(tree).filter((e) => e.tag === 'td' || e.tag === 'th');
    expect(cells.length).toBeGreaterThan(3);
    for (const table of all(tree).filter((e) => e.tag === 'table' || e.tag === 'tbody' || e.tag === 'tr'))
      expect(table.children.every((c) => typeof c !== 'string')).toBe(true);
  });

  it('Smashing: code blocks stay code, with their line breaks', () => {
    const tree = clean('smashing-container-queries.html.txt');
    const pre = all(tree).find((e) => e.tag === 'pre');
    expect(pre).toBeDefined();
    const code = textOf(pre?.children ?? []);
    expect(code.length).toBeGreaterThan(20);
    expect(JSON.stringify(pre)).toContain('\\n'); // newlines inside <pre> are kept as text
  });

  it('Medium: the 1×1 tracking pixel at the end of the story is dropped, the story’s own pictures are not', () => {
    const html = fixture('uxcollective-pixel.html.txt');
    expect(html).toMatch(/medium\.com\/_\/stat\?[^"]*"[^>]*width="1"/);
    const srcs = imgs(clean('uxcollective-pixel.html.txt')).map((i) => String(i.attrs?.src));
    expect(srcs.some((s) => s.includes('/_/stat'))).toBe(false);
    expect(srcs.length).toBeGreaterThan(0);
  });

  it('embedded tweets lose their script and keep their words as a quote', () => {
    for (const name of ['verge-tweet.html.txt', 'businessinsider-tweet.html.txt']) {
      const tree = clean(name);
      expect(JSON.stringify(tree), name).not.toMatch(/widgets\.js|platform\.(?:twitter|x)\.com/);
      expect(tagsOf(tree).has('blockquote'), name).toBe(true);
    }
  });

  it('the audio player and the embed block on an MIT Technology Review page leave the text behind', () => {
    const tree = clean('mit-roundtable.html.txt');
    expect(JSON.stringify(tree)).not.toMatch(/\.m4a|audio/i);
    expect(textOf(tree)).toMatch(/Listen to the session/);
  });

  it('leaves out the hero picture the reader already shows above the text', () => {
    const tree = sanitizeHtml(fixture('nasa-lake-pelku.html.txt'), {
      base: BASE,
      skipImage: 'https://www.nasa.gov/wp-content/uploads/2026/11/iss075e0267074orig.jpg?w=1200',
    });
    expect(imgs(tree).map((i) => String(i.attrs?.src))).not.toContain('https://www.nasa.gov/wp-content/uploads/2026/11/iss075e0267074orig.jpg?w=2048');
  });
});

describe('srcset', () => {
  const sets = (raw: string) => parseSrcset(raw).map((c) => [c.url, c.width]);

  it('reads candidates with widths, densities and no descriptor, and commas inside addresses', () => {
    expect(sets('https://a.example/s.jpg 300w, https://a.example/m.jpg 768w')).toEqual([
      ['https://a.example/s.jpg', 300],
      ['https://a.example/m.jpg', 768],
    ]);
    expect(sets('https://a.example/x.jpg?resize=300,138 300w,https://a.example/x.jpg?resize=768,354 768w')).toEqual([
      ['https://a.example/x.jpg?resize=300,138', 300],
      ['https://a.example/x.jpg?resize=768,354', 768],
    ]);
    expect(sets('https://a.example/1x.jpg, https://a.example/2x.jpg 2x')).toEqual([
      ['https://a.example/1x.jpg', 0],
      ['https://a.example/2x.jpg', 1200],
    ]);
    expect(sets('https://res.example/w_1200,c_limit/a.jpg 1200w')).toEqual([['https://res.example/w_1200,c_limit/a.jpg', 1200]]);
    expect(sets('')).toEqual([]);
    expect(parseSrcset(null)).toEqual([]);
    expect(parseSrcset(' , , ')).toEqual([]);
  });

  it('is bounded: a hostile srcset cannot make it slow or huge', () => {
    const t0 = performance.now();
    expect(parseSrcset(`${'https://a.example/x.jpg 100w,'.repeat(5000)}`).length).toBeLessThanOrEqual(40);
    expect(parseSrcset(`${','.repeat(50_000)}${' '.repeat(50_000)}`)).toEqual([]);
    expect(performance.now() - t0).toBeLessThan(500);
  });

  it('a picture with only a srcset (lazy-loading plugins) gets the widest candidate up to 1600 px, as a safe https address', () => {
    const tree = sanitizeHtml(
      '<img srcset="https://img.example.com/a.jpg?resize=300,138 300w, https://img.example.com/a.jpg?resize=1024,472 1024w, https://img.example.com/a.jpg 3756w" alt="A">',
      { base: BASE },
    );
    expect(imgs(tree)[0]?.attrs?.src).toBe('https://img.example.com/a.jpg?resize=1024,472');
    // data-srcset works the same; unsafe candidates are skipped; relative ones resolve against the article
    expect(imgs(sanitizeHtml('<img data-srcset="javascript:alert(1) 400w, http://10.0.0.1/a.jpg 800w, /pic/b.jpg 600w">', { base: BASE }))[0]?.attrs?.src).toBe(
      'https://example.com/pic/b.jpg',
    );
    // only candidates larger than 1600: the smallest of them
    expect(imgs(sanitizeHtml('<img srcset="https://img.example.com/b.jpg 4000w, https://img.example.com/c.jpg 2000w">', { base: BASE }))[0]?.attrs?.src).toBe(
      'https://img.example.com/c.jpg',
    );
    // a real src wins over the srcset
    expect(
      imgs(sanitizeHtml('<img src="https://img.example.com/real.jpg" srcset="https://img.example.com/other.jpg 800w">', { base: BASE }))[0]?.attrs?.src,
    ).toBe('https://img.example.com/real.jpg');
    // nothing usable: no picture
    expect(imgs(sanitizeHtml('<img srcset="javascript:alert(1) 100w, data:image/png;base64,AAAA 200w">', { base: BASE }))).toEqual([]);
  });
});

describe('the same bodies through the Edge Function’s parser', () => {
  const NOW = Date.parse('2026-11-19T12:00:00Z');
  const wrap = (html: string) =>
    `<?xml version="1.0"?><rss version="2.0" xmlns:content="http://purl.org/rss/1.0/modules/content/"><channel><title>T</title><item><title>A story</title><link>https://example.com/story/</link><pubDate>Thu, 19 Nov 2026 10:00:00 GMT</pubDate><content:encoded><![CDATA[${html}]]></content:encoded></item></channel></rss>`;

  it.each(FIXTURES)('%s: nothing executable or embedded is forwarded, and the article is kept', (name) => {
    const item = parseFeed(wrap(fixture(name)), 'https://example.com/feed.xml', NOW)?.items[0];
    expect(item, name).toBeDefined();
    expect(item?.contentHtml, name).not.toMatch(/<\s*(?:script|style|iframe|object|embed)\b/i);
    expect(item?.words, name).toBeGreaterThan(40);
    expect(item?.contentHtml.length, name).toBeGreaterThan(300);
  });

  it('removes the "appeared first on" line WordPress adds to every post, from the body and the summary', () => {
    const item = parseFeed(wrap(fixture('dezeen-events-guide.html.txt')), 'https://example.com/feed.xml', NOW)?.items[0];
    expect(fixture('dezeen-events-guide.html.txt')).toMatch(/appeared first on/i);
    expect(item?.contentHtml).not.toMatch(/appeared first on/i);
    expect(item?.summary ?? '').not.toMatch(/appeared first on/i);
    expect(item?.image).toMatch(/^https:\/\//);
  });
});
