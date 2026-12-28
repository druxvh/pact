import { isRec, pictureLink, shorten, str, webLink } from '../hackernews/link';

export type Entry = {
  /** Below zero = BC. */
  y: number;
  text: string;
  /** The article. */
  url: string;
  title: string;
  /** What the article says first. */
  more: string;
  img: string | null;
};
export const KINDS = ['events', 'births', 'deaths'] as const;
export type Kind = (typeof KINDS)[number];
/** The answer is about half a megabyte a list; this many short entries are what is kept of it. */
export const KEEP = 40;
const HOSTS = ['.wikimedia.org'];

/** "2026-02-29" → "02/29" */
export const dayPath = (day: string): string => `${day.slice(5, 7)}/${day.slice(8, 10)}`;
export const feedUrl = (kind: Kind, day: string): string => `https://api.wikimedia.org/feed/v1/wikipedia/en/onthisday/${kind}/${dayPath(day)}`;

/** Without the tracking words Wikipedia adds to its addresses. */
const bare = (url: string | null): string | null => url?.split('?')[0] ?? null;

function readEntry(raw: unknown): Entry | null {
  if (!isRec(raw) || !Number.isInteger(raw.year) || Math.abs(raw.year as number) > 9999) return null;
  const text = shorten(str(raw.text, 1000), 260);
  const page = (Array.isArray(raw.pages) ? raw.pages : []).find(isRec);
  const urls = isRec(page?.content_urls) && isRec(page.content_urls.desktop) ? page.content_urls.desktop : null;
  const url = webLink(urls?.page);
  if (!text || !page || !url || new URL(url).hostname !== 'en.wikipedia.org') return null;
  return {
    y: raw.year as number,
    text,
    url,
    title: str(isRec(page.titles) ? page.titles.normalized : '', 120) || 'Wikipedia',
    more: shorten(str(page.extract, 1000), 220),
    img: bare(pictureLink(isRec(page.thumbnail) ? page.thumbnail.source : null, HOSTS)),
  };
}

/** Oldest first. A list of two hundred births is thinned evenly, those with a picture first, so that every century keeps a voice. */
export function readFeed(raw: unknown, kind: Kind): Entry[] {
  const list = isRec(raw) && Array.isArray(raw[kind]) ? raw[kind] : [];
  const seen = new Set<string>();
  const all = list
    .map(readEntry)
    .filter((e): e is Entry => e !== null && !seen.has(`${e.y}${e.text}`) && Boolean(seen.add(`${e.y}${e.text}`)))
    .sort((a, b) => a.y - b.y);
  if (all.length <= KEEP) return all;
  const pictured = all.filter((e) => e.img);
  return thin(pictured.length >= KEEP ? pictured : all, KEEP);
}
/** `n` of them, evenly spread, the first and the last included. */
export const thin = <T>(list: readonly T[], n: number): T[] =>
  list.length <= n ? [...list] : Array.from({ length: n }, (_, i) => list[Math.round((i * (list.length - 1)) / (n - 1))] as T);

export const isFeed = (v: unknown): v is Entry[] =>
  Array.isArray(v) &&
  v.length > 0 &&
  v.length <= KEEP &&
  v.every(
    (e) =>
      isRec(e) &&
      Number.isInteger(e.y) &&
      typeof e.text === 'string' &&
      typeof e.title === 'string' &&
      typeof e.more === 'string' &&
      webLink(e.url) !== null &&
      (e.img === null || pictureLink(e.img, HOSTS) !== null),
  );

export const yearText = (y: number): string => (y <= 0 ? `${Math.max(1, -y)} BC` : String(y));
/** There is no year 0: 1 BC is followed by AD 1. */
export function yearsAgo(y: number, thisYear: number): string {
  const n = thisYear - y - (y < 0 ? 1 : 0);
  return n <= 0 ? 'This year' : n === 1 ? 'Last year' : `${n.toLocaleString('en-US')} years ago`;
}

/** What the day opens with: something with a picture, another one each day, the same one all day. */
export function opening(list: readonly Entry[], day: string): number {
  const with_ = list.flatMap((e, i) => (e.img ? [i] : []));
  const from = with_.length ? with_ : list.map((_, i) => i);
  const seed = Number(day.replaceAll('-', '')) || 0;
  return from.length ? (from[(seed * 7919) % from.length] as number) : 0;
}

/**
 * Where a year stands on the line, 0 … 1. History is crowded at the end, so the line gives recent centuries more room (the square root of the age);
 * the order stays true.
 */
export function placeOf(y: number, first: number, last: number): number {
  if (last <= first) return 0.5;
  return 1 - Math.sqrt((last - y) / (last - first));
}
export function nearest(places: readonly number[], at: number): number {
  let best = 0;
  for (let i = 1; i < places.length; i++) if (Math.abs((places[i] as number) - at) < Math.abs((places[best] as number) - at)) best = i;
  return best;
}

// ── fitting ──────────────────────────────────────────────────────────────────

export type Plan = {
  /** The list of everything: beside the story, below it, or not at all. */
  list: 'side' | 'below' | null;
  /** Low and wide: the year stands beside the words, not above them. */
  row: boolean;
  /** The story's box. */
  w: number;
  h: number;
  /** The picture: a column on the right, a band on top, or none. */
  pic: 'side' | 'top' | null;
  picW: number;
  picH: number;
  year: number;
  lines: number;
  /** Lines of the article's own words. */
  more: number;
  size: number;
  line: boolean;
  foot: boolean;
};
export const LINE_H = 30;
export const FOOT_H = 26;
export function planFor(w: number, h: number, pictured: boolean): Plan {
  const list = w >= 560 && h >= 200 ? 'side' : h >= 460 ? 'below' : null;
  const row = !list && w >= 420 && h < 180;
  const foot = h >= (row ? 90 : 118);
  const line = h >= (row ? 130 : 150);
  const sw = list === 'side' ? Math.round(w * 0.58) - 24 : w;
  const all = h - (foot ? FOOT_H : 0) - (line ? LINE_H : 0);
  const sh = list === 'below' ? Math.round(all * 0.58) : all;
  const pic = !pictured
    ? null
    : sh >= 270 && sw < 520
      ? 'top'
      : sw >= 300 && sw > sh * 0.9
        ? 'side'
        : sh >= 210
          ? 'top'
          : sw >= 260 && sh >= 80
            ? 'side'
            : null;
  const picW = pic === 'side' ? Math.round(Math.min(sw * 0.4, (sh - 6) * (row ? 1.4 : 1.05))) : sw;
  const picH = pic === 'side' ? sh - 6 : pic === 'top' ? Math.round(sh * 0.45) : 0;
  const tw = pic === 'side' ? sw - picW - 16 : sw;
  const th = pic === 'top' ? sh - picH - 10 : sh;
  if (row) {
    const year = Math.round(Math.max(28, Math.min(84, (sh - 26) * 0.98, tw / 6)));
    const size = tw >= 440 && sh >= 60 ? 15 : 13;
    return {
      list,
      row,
      w: sw,
      h: sh,
      pic,
      picW,
      picH,
      year,
      lines: Math.max(1, Math.min(4, Math.floor((sh - 4) / Math.round(size * 1.4)))),
      more: 0,
      size,
      line,
      foot,
    };
  }
  const year = Math.round(Math.max(28, Math.min(104, tw / 3.6, th * 0.34)));
  const size = tw >= 340 && th >= 160 ? 17 : tw >= 280 && th >= 150 ? 15 : 13;
  const lh = Math.round(size * 1.4);
  const room = th - Math.round(year * 1.02) - (year >= 40 ? 20 : 0) - 6;
  const lines = Math.max(1, Math.min(8, Math.floor(room / lh)));
  // room for the article's own words, once the story itself has had three lines
  const more = Math.min(4, Math.floor((room - Math.min(lines, 3) * lh - 12) / 18));
  return { list, row, w: sw, h: sh, pic, picW, picH, year, lines: more >= 2 ? Math.min(lines, 3) : lines, more: more >= 2 ? more : 0, size, line, foot };
}

/** "1200 BC" is wider than "1969": the year's size, so that it fits beside `beside` px of other things in the widest of the display faces. */
export function yearSize(plan: Plan, y: number, beside: number): number {
  if (plan.row) return plan.year;
  const tw = plan.pic === 'side' ? plan.w - plan.picW - 16 : plan.w;
  return Math.min(plan.year, Math.floor((tw - beside) / (yearText(y).length * 0.62)));
}

// ── the gallery ──────────────────────────────────────────────────────────────

const e = (y: number, title: string, text: string, more: string): Entry => ({
  y,
  title,
  text,
  more,
  url: `https://en.wikipedia.org/wiki/${encodeURIComponent(title.replaceAll(' ', '_'))}`,
  img: null,
});
/** True ones, whatever their date: the gallery shows what the widget is like. */
export const DEMO: Entry[] = [
  e(
    79,
    'Mount Vesuvius',
    'Mount Vesuvius erupts and buries Pompeii and Herculaneum.',
    'A volcano on the Gulf of Naples, best known for its eruption in AD 79.',
  ),
  e(1066, 'Battle of Hastings', 'William of Normandy defeats King Harold at Hastings.', 'It began the Norman conquest of England.'),
  e(1215, 'Magna Carta', 'King John puts his seal to Magna Carta at Runnymede.', 'It set down that the king, too, is subject to the law.'),
  e(1492, 'Christopher Columbus', 'Columbus sights land in the Bahamas.', 'His voyages opened the way for the European colonisation of the Americas.'),
  e(
    1687,
    'Philosophiæ Naturalis Principia Mathematica',
    'Newton publishes the Principia, with the laws of motion.',
    'It explains the fall of an apple and the path of the Moon with one idea.',
  ),
  e(
    1783,
    'Montgolfier brothers',
    'A hot-air balloon by the Montgolfier brothers carries people for the first time.',
    'The brothers were paper makers from Annonay.',
  ),
  e(1826, 'View from the Window at Le Gras', 'Nicéphore Niépce makes the oldest photograph that survives.', 'The exposure took at least eight hours.'),
  e(1869, 'Periodic table', 'Dmitri Mendeleev presents his periodic table of the elements.', 'He left gaps for elements nobody had found yet.'),
  e(1889, 'Eiffel Tower', 'The Eiffel Tower opens to the public in Paris.', 'It was meant to stand for twenty years.'),
  e(1903, 'Wright Flyer', 'The Wright brothers make the first powered flight, near Kitty Hawk.', 'The first flight lasted twelve seconds.'),
  e(1928, 'Penicillin', 'Alexander Fleming notices that a mould has killed his bacteria.', 'The mould gave the first widely used antibiotic.'),
  e(1953, 'DNA', 'The double helix of DNA is described in Nature.', 'The paper is little more than one page long.'),
  e(
    1969,
    'Apollo 11',
    'Apollo 11 lands on the Moon, and two people walk there for the first time.',
    'Neil Armstrong and Buzz Aldrin spent two and a half hours outside, while Michael Collins stayed in orbit.',
  ),
  e(1989, 'Fall of the Berlin Wall', 'The Berlin Wall opens after twenty-eight years.', 'Crowds crossed that same night.'),
  e(1991, 'World Wide Web', 'The World Wide Web opens to everyone.', 'Tim Berners-Lee had proposed it two years earlier.'),
  e(2012, 'Higgs boson', 'CERN announces a particle that looks like the Higgs boson.', 'It had been predicted in 1964.'),
];
export const DEMO_AT = 12;
