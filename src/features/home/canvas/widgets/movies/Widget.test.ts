import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { click, type Mounted, run } from '@/test/render';
import { useKeysStore } from '../../keys';
import { network, reset, show } from '../crypto/testing';
import { NOTICE } from './logic';
import Widget, { Settings } from './Widget';

let m: Mounted;
const KEY = 'b'.repeat(32);
beforeEach(() => useKeysStore.setState({ keys: { tmdb: KEY } }));
afterEach(async () => {
  await m.unmount();
  useKeysStore.setState({ keys: {} });
  reset();
});
const tmdb = () => ({
  results: Array.from({ length: 20 }, (_, i) => ({
    id: i + 1,
    title: `Film ${i + 1}`,
    release_date: '2026-01-01',
    vote_average: 7,
    vote_count: 4,
    overview: `About ${i + 1}.`,
    poster_path: '/abcd.jpg',
    backdrop_path: '/efgh.jpg',
  })),
});
const CONFIG = { kind: 'movie', span: 'week' };
const waitFor = (text: string) => vi.waitFor(() => expect(m.container.textContent).toContain(text));

it('needs a key', async () => {
  useKeysStore.setState({ keys: {} });
  const calls = network(tmdb);
  m = await show(Widget, CONFIG, { w: 436, h: 285 });
  expect(m.container.textContent).toContain('Connect TMDB');
  expect(calls).toHaveLength(0);
});
it('hangs the posters, credits TMDB and gives no address away', async () => {
  const calls = network(tmdb);
  m = await show(Widget, CONFIG, { w: 436, h: 285 });
  await waitFor('Film 1');
  expect(calls).toHaveLength(1);
  const img = m.container.querySelector('img') as HTMLImageElement;
  expect(img.src).toMatch(/^https:\/\/image\.tmdb\.org\/t\/p\/w\d+\/abcd\.jpg$/);
  expect(img.getAttribute('referrerpolicy')).toBe('no-referrer');
  expect(m.container.querySelector('li a')?.getAttribute('href')).toBe('https://www.themoviedb.org/movie/1');
  expect(m.container.textContent).toContain('Data by TMDB');
  expect(localStorage.getItem('pact-widget-cache')).not.toContain(KEY);
});
it('draws a poster when one doesn’t come', async () => {
  network(tmdb);
  m = await show(Widget, CONFIG, { w: 436, h: 285 });
  await waitFor('Film 1');
  const before = m.container.querySelectorAll('img').length;
  await run(() => {
    m.container.querySelector('img')?.dispatchEvent(new Event('error'));
  });
  expect(m.container.querySelectorAll('img')).toHaveLength(before - 1);
});
it('shows the film one points at or focuses in a big box', async () => {
  network(tmdb);
  m = await show(Widget, CONFIG, { w: 800, h: 474 });
  await waitFor('About 1.');
  await run(() => {
    m.container.querySelectorAll<HTMLElement>('li a')[2]?.focus();
  });
  expect(m.container.textContent).toContain('About 3.');
});
it('goes from film to film in a small box, and switches day and week', async () => {
  const calls = network(tmdb);
  m = await show(Widget, CONFIG, { w: 184, h: 150 });
  await waitFor('Film 1');
  await click(m.container.querySelector('[aria-label="Next film"]') as Element);
  expect(m.container.textContent).toContain('Film 2');
  await m.unmount();
  m = await show(Widget, CONFIG, { w: 436, h: 285 });
  await click([...m.container.querySelectorAll('button')].find((b) => b.textContent === 'Today') as Element);
  await vi.waitFor(() => expect(calls.at(-1)?.url).toContain('/trending/movie/day'));
});
it('says when the key is refused', async () => {
  network(() => 401);
  m = await show(Widget, CONFIG, { w: 436, h: 285 });
  await waitFor('didn’t accept your key');
});
it('asks nothing in the gallery and loads no picture; the settings carry the notice', async () => {
  const calls = network(tmdb);
  m = await show(Widget, CONFIG, { w: 800, h: 474, preview: true });
  expect(m.container.textContent).toContain('The Quiet Orbit');
  expect(m.container.querySelector('img')).toBeNull();
  expect(calls).toHaveLength(0);
  await m.unmount();
  m = await show(Settings, CONFIG);
  expect(m.container.textContent).toBe(NOTICE);
});
