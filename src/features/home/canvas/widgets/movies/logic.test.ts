import { expect, it } from 'vitest';
import { backdropUrl, DEMO, FOOT, isFilms, pageUrl, planFor, posterUrl, readFilms, request } from './logic';

const raw = (id: number, over: object = {}) => ({
  id,
  title: `Film ${id}`,
  release_date: '2026-02-03',
  vote_average: 7.456,
  vote_count: 9,
  overview: 'Words.',
  poster_path: '/abcd.jpg',
  backdrop_path: null,
  ...over,
});

it('sends the long token in a header and the short key the only way TMDB takes it', () => {
  expect(request('eyJabc', 'tv', 'day')).toEqual({
    url: 'https://api.themoviedb.org/3/trending/tv/day?language=en-US',
    init: { headers: { Authorization: 'Bearer eyJabc' } },
  });
  expect(request('a&b', 'movie', 'week')).toEqual({ url: 'https://api.themoviedb.org/3/trending/movie/week?language=en-US&api_key=a%26b' });
});
it('reads films and series', () => {
  expect(readFilms({ results: [raw(1)] })).toEqual([
    { id: 1, title: 'Film 1', year: '2026', rating: 7.5, about: 'Words.', poster: '/abcd.jpg', backdrop: null },
  ]);
  expect(readFilms({ results: [raw(1, { title: undefined, name: 'Show', release_date: undefined, first_air_date: '1999-01-01' })] })[0]).toMatchObject({
    title: 'Show',
    year: '1999',
  });
  expect(readFilms({ results: [raw(1, { vote_count: 0, release_date: '' })] })[0]).toMatchObject({ rating: 0, year: '' });
});
it('refuses junk', () => {
  expect(readFilms({ results: [raw(1), raw(1), null, raw(0), raw(2, { adult: true }), raw(3, { title: '' })] })).toHaveLength(1);
  expect(readFilms({ results: [raw(1, { poster_path: '/../../x.jpg' })] })[0]?.poster).toBeNull();
  expect(readFilms({ results: [raw(1, { poster_path: 'https://evil.example/a.jpg' })] })[0]?.poster).toBeNull();
  for (const bad of [null, [], {}, { results: 'x' }]) expect(readFilms(bad)).toEqual([]);
  expect(readFilms({ results: Array.from({ length: 50 }, (_, i) => raw(i + 1)) })).toHaveLength(20);
  expect(isFilms(DEMO)).toBe(true);
  expect(isFilms([])).toBe(false);
  expect(isFilms([{ ...DEMO[0], poster: 'https://x' }])).toBe(false);
});
it('asks for a picture that is sharp and no larger than needed', () => {
  expect(posterUrl('/a.jpg', 128)).toBe('https://image.tmdb.org/t/p/w154/a.jpg');
  expect(posterUrl('/a.jpg', 128, 2)).toBe('https://image.tmdb.org/t/p/w342/a.jpg');
  expect(posterUrl('/a.jpg', 900, 3)).toBe('https://image.tmdb.org/t/p/w780/a.jpg');
  expect(backdropUrl('/a.jpg', 700, 2)).toBe('https://image.tmdb.org/t/p/w1280/a.jpg');
  expect(pageUrl('tv', 5)).toBe('https://www.themoviedb.org/tv/5');
});
it('fits every box', () => {
  for (let w = 156; w < 1900; w += 31)
    for (let h = 96; h < 1300; h += 23) {
      const p = planFor(w, h);
      const at = `${w}×${h} ${p.mode}`;
      const tall = p.rows * (p.ph + p.caption) + p.gap * (p.rows - 1) + (p.heroH ? p.heroH + p.gap : 0) + FOOT;
      expect(tall, at).toBeLessThanOrEqual(h + 0.01);
      const wide = p.cols * p.pw + p.gap * (p.cols - 1) + (p.textW ? p.textW + 20 : 0);
      expect(wide, at).toBeLessThanOrEqual(w + 0.01);
      expect(p.cols * p.rows, at).toBeLessThanOrEqual(20);
      expect(p.pw, at).toBeGreaterThan(40);
    }
});
