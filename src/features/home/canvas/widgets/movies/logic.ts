import type { Ask } from '../../remote';
import { isRec, shorten, str } from '../hackernews/link';

/** TMDB's API v3, by its documentation (developer.themoviedb.org/reference/trending-movies). */
export type Film = {
  id: number;
  title: string;
  year: string;
  /** 0 … 10; 0 = nobody has rated it yet. */
  rating: number;
  about: string;
  /** Paths on image.tmdb.org, "/abc.jpg". */
  poster: string | null;
  backdrop: string | null;
};
export type Kind = 'movie' | 'tv';
export type Span = 'day' | 'week';
export const NOTICE = 'This product uses the TMDB API but is not endorsed or certified by TMDB.';
const MAX = 20;

const PATH = /^\/[A-Za-z0-9_-]{4,80}\.(?:jpg|jpeg|png|webp)$/;
const picture = (v: unknown): string | null => (typeof v === 'string' && PATH.test(v) ? v : null);

export function request(key: string, kind: Kind, span: Span): { url: string; init?: { headers: Record<string, string> } } {
  const url = `https://api.themoviedb.org/3/trending/${kind}/${span}?language=en-US`;
  // the long token can travel in a header; the short key only works in the address, that is how TMDB made it
  return key.startsWith('eyJ') ? { url, init: { headers: { Authorization: `Bearer ${key}` } } } : { url: `${url}&api_key=${encodeURIComponent(key)}` };
}
export function readFilms(raw: unknown): Film[] {
  const list = isRec(raw) && Array.isArray(raw.results) ? raw.results : [];
  const seen = new Set<number>();
  return list
    .flatMap((r): Film[] => {
      if (!isRec(r) || r.adult === true || !Number.isSafeInteger(r.id) || (r.id as number) <= 0 || seen.has(r.id as number)) return [];
      // series have a name and a first air date where films have a title and a release date
      const title = str(r.title, 160) || str(r.name, 160);
      if (!title) return [];
      seen.add(r.id as number);
      const date = str(r.release_date, 10) || str(r.first_air_date, 10);
      const votes = typeof r.vote_count === 'number' ? r.vote_count : 0;
      const rating = typeof r.vote_average === 'number' && votes > 0 ? Math.min(10, Math.max(0, r.vote_average)) : 0;
      return [
        {
          id: r.id as number,
          title,
          year: /^\d{4}/.exec(date)?.[0] ?? '',
          rating: Math.round(rating * 10) / 10,
          about: shorten(str(r.overview, 2000), 320),
          poster: picture(r.poster_path),
          backdrop: picture(r.backdrop_path),
        },
      ];
    })
    .slice(0, MAX);
}
export const loadFilms = async (ask: Ask, key: string, kind: Kind, span: Span): Promise<Film[]> => {
  const { url, init } = request(key, kind, span);
  return readFilms(await ask<unknown>(url, init));
};
export const isFilms = (v: unknown): v is Film[] =>
  Array.isArray(v) &&
  v.length > 0 &&
  v.length <= MAX &&
  v.every(
    (f) =>
      isRec(f) &&
      Number.isSafeInteger(f.id) &&
      typeof f.title === 'string' &&
      typeof f.year === 'string' &&
      typeof f.about === 'string' &&
      typeof f.rating === 'number' &&
      Number.isFinite(f.rating) &&
      (f.poster === null || picture(f.poster) !== null) &&
      (f.backdrop === null || picture(f.backdrop) !== null),
  );

export const pageUrl = (kind: Kind, id: number): string => `https://www.themoviedb.org/${kind}/${id}`;
/** The smallest picture TMDB has that is still sharp at `w` px on this screen. */
export function posterUrl(path: string, w: number, density = 1): string {
  const want = w * Math.min(2, density);
  const size = [154, 185, 342, 500, 780].find((s) => s >= want * 0.92) ?? 780;
  return `https://image.tmdb.org/t/p/w${size}${path}`;
}
export function backdropUrl(path: string, w: number, density = 1): string {
  const want = w * Math.min(2, density);
  return `https://image.tmdb.org/t/p/w${want <= 330 ? 300 : want <= 860 ? 780 : 1280}${path}`;
}

// ── fitting ──────────────────────────────────────────────────────────────────

/** `one`: a single film with its words. `strip`: words on the left, posters on the right. `wall`: posters. `hero`: a wide picture over a row of posters. */
export type Mode = 'one' | 'strip' | 'wall' | 'hero';
export type Plan = {
  mode: Mode;
  cols: number;
  rows: number;
  /** One poster. */
  pw: number;
  ph: number;
  gap: number;
  /** Height of the two lines under a poster; 0 = none. */
  caption: number;
  heroH: number;
  /** Width of the words in `strip`. */
  textW: number;
};
const CAPTION = 36;
export const FOOT = 18;
function row(w: number, ph: number, gap: number): { cols: number; pw: number } {
  const cols = Math.max(1, Math.min(MAX, Math.round((w + gap) / (ph / 1.5 + gap))));
  return { cols, pw: (w - gap * (cols - 1)) / cols };
}
export function planFor(w: number, full: number): Plan {
  const h = full - FOOT;
  const gap = w >= 420 ? 12 : 8;
  const base = { rows: 1, gap, caption: 0, heroH: 0, textW: 0 };
  if (w < 230 && h < 190) return { ...base, mode: 'one', cols: 1, ph: h, pw: Math.min(w * 0.45, h / 1.5) };
  if (w >= 480 && h < 170) {
    const textW = Math.round(Math.min(280, w * 0.36));
    return { ...base, mode: 'strip', textW, ph: h, ...row(w - textW - 20, h, gap) };
  }
  if (w >= 520 && h >= 300) {
    const heroH = Math.round(h * 0.6);
    const ph = h - heroH - gap;
    return { ...base, mode: 'hero', heroH, ph, ...row(w, ph, gap) };
  }
  // as many rows as leave posters worth looking at
  const rows = Math.max(1, Math.min(5, Math.round((h + gap) / 210)));
  const cell = (h - gap * (rows - 1)) / rows;
  const caption = cell >= 150 ? CAPTION : 0;
  const fit = row(w, cell - caption, gap);
  const cols = Math.max(1, Math.min(fit.cols, Math.floor(MAX / rows)));
  return { ...base, mode: 'wall', rows, caption, cols, ph: cell - caption, pw: (w - gap * (cols - 1)) / cols };
}

// ── the gallery ──────────────────────────────────────────────────────────────

const film = (id: number, title: string, year: string, rating: number, about: string): Film => ({
  id,
  title,
  year,
  rating,
  about,
  poster: null,
  backdrop: null,
});
/** The numbers choose the drawing (PosterArt). None of these exist: the gallery loads nothing, so it can't show anyone's real poster. */
export const DEMO: Film[] = [
  film(2, 'The Quiet Orbit', '2026', 8.1, 'The last keeper of an empty space station hears a knock on the outer door, and has to decide whom to tell.'),
  film(1, 'Salt Road', '2026', 7.6, 'Two sisters drive their father’s truck across a desert that was once a sea, and find what he hid there.'),
  film(5, 'Nine Lanterns', '2025', 7.9, 'Each winter a village lights nine lanterns. This year there is a tenth.'),
  film(3, 'Paper City', '2026', 6.8, 'An architect wakes in the model she built, one hour before it is to be taken down.'),
  film(4, 'Low Tide', '2025', 7.2, 'A lighthouse, a storm, and a boat that has been missing for thirty years.'),
  film(6, 'Marigold', '2026', 8.4, 'A gardener and a retired boxer share a wall, a feud and, in the end, a prize.'),
  film(12, 'The Long Noon', '2025', 6.9, 'The sun stops over a border town, and nobody can agree what time it is.'),
  film(10, 'Undertow', '2026', 7.4, 'A swimmer who never loses begins to race against the sea itself.'),
  film(7, 'Winter Garden', '2025', 7.7, 'Snow falls inside a greenhouse, and only one child can see it.'),
  film(8, 'Second Moon', '2026', 7.1, 'It appeared on a Tuesday. By Friday, people had begun to move there.'),
  film(9, 'Clockwork Harbour', '2025', 6.6, 'A port where every ship leaves on time, until the day one comes back.'),
  film(11, 'Ember', '2026', 7.8, 'The smallest dragon in the valley is afraid of the dark.'),
];
