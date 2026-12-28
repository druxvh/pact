import { expect, it } from 'vitest';
import { DEMO, dayPath, type Entry, feedUrl, isFeed, KEEP, nearest, opening, placeOf, planFor, readFeed, thin, yearSize, yearsAgo, yearText } from './logic';

const raw = (year: unknown, text = `In ${year}`, over: object = {}) => ({
  year,
  text,
  pages: [
    {
      titles: { normalized: 'A thing' },
      extract: 'It was so.',
      content_urls: { desktop: { page: 'https://en.wikipedia.org/wiki/A_thing' } },
      thumbnail: { source: 'https://upload.wikimedia.org/a/330px-a.jpg?utm_source=x' },
      ...over,
    },
  ],
});

it('asks for the day, month first', () => {
  expect(dayPath('2024-02-29')).toBe('02/29');
  expect(feedUrl('births', '2026-12-01')).toBe('https://api.wikimedia.org/feed/v1/wikipedia/en/onthisday/births/12/01');
});
it('keeps only what is shown, oldest first', () => {
  const got = readFeed({ events: [raw(1969), raw(-44), raw(1492), raw(1492)] }, 'events');
  expect(got.map((e) => e.y)).toEqual([-44, 1492, 1969]);
  expect(got[2]).toEqual({
    y: 1969,
    text: 'In 1969',
    url: 'https://en.wikipedia.org/wiki/A_thing',
    title: 'A thing',
    more: 'It was so.',
    img: 'https://upload.wikimedia.org/a/330px-a.jpg',
  });
  expect(isFeed(got)).toBe(true);
});
it('refuses what it can’t trust', () => {
  const one = (r: unknown) => readFeed({ events: [r] }, 'events');
  expect(one(raw('1969'))).toEqual([]);
  expect(one({ year: 1969, text: 'x' })).toEqual([]);
  expect(one(raw(1969, ''))).toEqual([]);
  expect(one(raw(1969, 'x', { content_urls: { desktop: { page: 'https://evil.example/wiki' } } }))).toEqual([]);
  expect(one(raw(1969, 'x', { thumbnail: { source: 'https://evil.example/a.jpg' } }))[0]?.img).toBeNull();
  for (const junk of [null, [], 'x', { events: 'x' }, {}]) expect(readFeed(junk, 'events')).toEqual([]);
  expect(isFeed([])).toBe(false);
  expect(isFeed([{ ...DEMO[0], url: 'javascript:1' }])).toBe(false);
});
it('thins a crowd evenly, pictures first, and stays small enough to keep', () => {
  const births = Array.from({ length: 200 }, (_, i) => raw(1800 + i, 'x'.repeat(900) + i, i % 2 ? {} : { thumbnail: undefined }));
  const got = readFeed({ births }, 'births');
  expect(got).toHaveLength(KEEP);
  expect(got.every((e) => e.img)).toBe(true);
  expect([got[0]?.y, got.at(-1)?.y]).toEqual([1801, 1999]);
  expect(JSON.stringify(got).length).toBeLessThan(45_000);
  expect(thin([1, 2, 3], 5)).toEqual([1, 2, 3]);
});
it('counts the years, across the year that never was', () => {
  expect([yearText(1969), yearText(-44), yearText(0)]).toEqual(['1969', '44 BC', '1 BC']);
  expect(yearsAgo(1969, 2026)).toBe('57 years ago');
  expect(yearsAgo(-1, 1)).toBe('Last year');
  expect(yearsAgo(-44, 2026)).toBe('2,069 years ago');
  expect(yearsAgo(2026, 2026)).toBe('This year');
  expect(yearsAgo(2025, 2026)).toBe('Last year');
});
it('opens a day with one of its pictures, the same all day', () => {
  const list = DEMO.map((e, i): Entry => ({ ...e, img: i === 3 || i === 9 ? 'https://upload.wikimedia.org/a.jpg' : null }));
  const seen = new Set(Array.from({ length: 28 }, (_, i) => opening(list, `2026-02-${String(i + 1).padStart(2, '0')}`)));
  expect([...seen].sort()).toEqual([3, 9]);
  expect(opening(list, '2026-02-03')).toBe(opening(list, '2026-02-03'));
  expect(opening(DEMO, '2026-02-03')).toBeLessThan(DEMO.length);
  expect(opening([], '2026-02-03')).toBe(0);
});
it('lays the years on a line in their order', () => {
  const places = DEMO.map((e) => placeOf(e.y, 79, 2012));
  expect([places[0], places.at(-1)]).toEqual([0, 1]);
  expect([...places].sort((a, b) => a - b)).toEqual(places);
  expect(placeOf(5, 5, 5)).toBe(0.5);
  expect(nearest([0, 0.4, 1], 0.6)).toBe(1);
  expect(nearest([0, 0.4, 1], 9)).toBe(2);
});
it('fits every box', () => {
  for (let w = 180; w < 1900; w += 31)
    for (let h = 96; h < 1300; h += 23)
      for (const pictured of [true, false]) {
        const p = planFor(w, h, pictured);
        const at = `${w}×${h}`;
        const lh = Math.round(p.size * 1.4);
        const beside = p.pic === 'side';
        const room = p.pic === 'top' ? p.h - p.picH - 10 : p.h;
        const words = p.lines * lh + (p.more ? 10 + p.more * 18 : 0);
        const head = p.year * 1.02 + (p.year >= 40 ? 20 : 0);
        expect(p.row ? Math.max(words, head) : words + head + 2, at).toBeLessThanOrEqual(room + 4);
        expect(p.picW, at).toBeLessThanOrEqual(p.w * (beside ? 0.5 : 1));
        expect(p.w, at).toBeLessThanOrEqual(w);
      }
});
it('makes room for the long years before Christ, and leaves the others as they are', () => {
  for (let w = 180; w < 1900; w += 31)
    for (let h = 96; h < 1300; h += 23) {
      const p = planFor(w, h, false);
      if (p.row) continue;
      expect(yearSize(p, -1200, 0) * 7 * 0.62, `${w}×${h}`).toBeLessThanOrEqual(p.w);
      expect(yearSize(p, 1969, p.foot ? 0 : 85), `${w}×${h}`).toBe(p.year);
    }
});
