import { describe, expect, it } from 'vitest';
import { MAX_DATA } from '../../data';
import {
  addLinks,
  cleanFolder,
  editLink,
  type Folder,
  linksFromDrop,
  linkUrl,
  listColumns,
  MAX_LINKS,
  mustBeIcons,
  putLink,
  sortLinks,
  tilesFor,
  titleFor,
} from './logic';

const folder = (...n: string[]): Folder => ({ links: n.map((x) => ({ id: x, title: x, url: `https://${x}.com/` })) });
const drop = (d: Record<string, string>) => linksFromDrop((t) => d[t] ?? '');

describe('addresses', () => {
  it('are completed', () => {
    expect(linkUrl(' github.com/a ')).toBe('https://github.com/a');
    expect(linkUrl('localhost:3000')).toBe('http://localhost:3000/');
    expect(linkUrl('chrome://settings')).toMatch(/^chrome:\/\/settings/);
  });
  it('that could run or read something are refused', () => {
    for (const bad of [
      'javascript:alert(1)',
      'JavaScript://x%0aalert(1)',
      ' javascript:0',
      'data:text/html,x',
      'file:///etc/passwd',
      'mailto:me@x.com',
      'blob:https://x.com/1',
      'vbscript:x',
      'ftp://x.com',
      'two words',
      '',
      'https://',
    ])
      expect(linkUrl(bad), bad).toBeNull();
    expect(linkUrl(`https://x.com/${'a'.repeat(3000)}`)).toBeNull();
  });
});
describe('a folder', () => {
  it('is made of anything, without bad links', () => {
    for (const junk of [undefined, null, 1, [], {}, { links: {} }, { links: [null, { id: 'a', url: 'javascript:1' }, { id: '', url: 'https://x.com' }] }])
      expect(cleanFolder(junk)).toEqual({ links: [] });
    expect(
      cleanFolder({
        links: [
          { id: 'a', url: 'https://www.x.com' },
          { id: 'a', url: 'https://y.com' },
        ],
      }).links,
    ).toEqual([{ id: 'a', title: 'x.com', url: 'https://www.x.com/' }]);
  });
  it('at its largest fits what a widget may keep', () => {
    const big = cleanFolder({
      links: Array.from({ length: 99 }, (_, i) => ({ id: `l${i}`, title: 't'.repeat(500), url: `https://x.com/${i}/${'a'.repeat(1900)}` })),
    });
    expect(big.links).toHaveLength(MAX_LINKS);
    expect(JSON.stringify(big).length).toBeLessThan(MAX_DATA);
  });
  it('adds each address once, and says what it left out', () => {
    let n = 0;
    const id = () => `n${++n}`;
    const r = addLinks(
      folder('a'),
      [
        { title: '', url: 'https://a.com/' },
        { title: ' B ', url: 'https://b.com/' },
        { title: '', url: 'https://b.com/' },
      ],
      id,
    );
    expect([r.added.map((l) => l.title), r.known, r.left]).toEqual([['B'], 2, 0]);
    const full = folder(...Array.from({ length: MAX_LINKS }, (_, i) => `s${i}`));
    expect(addLinks(full, [{ title: '', url: 'https://b.com/' }], id)).toMatchObject({ added: [], left: 1 });
  });
  it('edits, sorts and puts back', () => {
    expect(editLink(folder('a', 'b'), 'b', { title: ' ', url: 'https://c.com/' }).links[1]).toEqual({ id: 'b', title: 'c.com', url: 'https://c.com/' });
    expect(sortLinks(folder('a', 'b', 'c'), ['c', 'a']).links.map((l) => l.id)).toEqual(['c', 'a', 'b']);
    const [b] = folder('b').links;
    if (b) expect(putLink(folder('a', 'c'), b, 1)).toEqual(folder('a', 'b', 'c'));
  });
  it('names a link', () => {
    expect([titleFor('  My  site ', 'https://x.com/'), titleFor('', 'https://github.com/', 'GitHub'), titleFor('', 'https://www.x.com/')]).toEqual([
      'My site',
      'GitHub',
      'x.com',
    ]);
  });
});
describe('drops', () => {
  it('a link from a page, with its words', () => {
    expect(
      drop({
        'text/uri-list': 'https://x.com/a',
        'text/plain': 'https://x.com/a',
        'text/html': '<meta><a href="https://x.com/a"><b>The</b> page</a><script>1</script>',
      }),
    ).toEqual([{ url: 'https://x.com/a', title: 'The page' }]);
  });
  it('several, with comments; Firefox’s own form', () => {
    expect(drop({ 'text/uri-list': '# note\r\nhttps://a.com/\r\nhttps://b.com/\r\n' }).map((l) => l.url)).toEqual(['https://a.com/', 'https://b.com/']);
    expect(drop({ 'text/x-moz-url': 'https://a.com/\nThe A' })).toEqual([{ url: 'https://a.com/', title: 'The A' }]);
  });
  it('text only when it is an address', () => {
    expect(drop({ 'text/plain': 'see github.com for more' })).toEqual([]);
    expect(drop({ 'text/plain': 'github.com/pact' })).toHaveLength(1);
    expect(drop({ 'text/uri-list': 'javascript:alert(1)', 'text/plain': 'javascript:alert(1)' })).toEqual([]);
  });
});
describe('layout', () => {
  it('icons shrink to stay in view, but not below a comfortable target', () => {
    expect(tilesFor(234, 192, 5)).toMatchObject({ size: 56, columns: 3, label: true });
    expect(tilesFor(102, 46, 5)).toMatchObject({ size: 36, columns: 2, label: false });
    expect(tilesFor(10, 10, 30).columns).toBe(1);
  });
  it('one column while it fits', () => {
    expect([listColumns(458, 350, 5), listColumns(626, 73, 5), listColumns(130, 73, 30)]).toEqual([1, 3, 1]);
    expect([mustBeIcons(102, 46), mustBeIcons(234, 192)]).toEqual([true, false]);
  });
});
