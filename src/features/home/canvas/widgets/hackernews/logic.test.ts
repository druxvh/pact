import { expect, it, vi } from 'vitest';
import type { Ask } from '../../remote';
import { batchFor, cleanRead, demoStories, isStories, listUrl, loadStories, MAX, markRead, planFor, readStory, siteOf, talkUrl } from './logic';

const item = (id: number, over: object = {}) => ({
  id,
  title: `Story ${id}`,
  url: `https://s${id}.example/a`,
  score: 10,
  descendants: 3,
  time: 1_700_000_000,
  type: 'story',
  ...over,
});
const asker = (answer: (url: string) => unknown) => vi.fn(async (url: string) => answer(url)) as unknown as Ask & ReturnType<typeof vi.fn>;

it('reads a story, a question and junk', () => {
  expect(readStory(item(7))).toEqual({ id: 7, title: 'Story 7', url: 'https://s7.example/a', points: 10, comments: 3, at: 1_700_000_000_000 });
  expect(readStory(item(7, { url: undefined, descendants: undefined }))).toMatchObject({ url: null, comments: 0 });
  expect(readStory(item(7, { url: 'javascript:alert(1)' }))?.url).toBeNull();
  for (const bad of [null, 'x', [], {}, item(0), item(1.5), item(3, { title: '' }), item(3, { dead: true }), item(3, { deleted: true })])
    expect(readStory(bad)).toBeNull();
});
it('asks for the list, then only for as many stories as are wanted, never more than four at once', async () => {
  let now = 0;
  let most = 0;
  const ask = vi.fn(async (url: string) => {
    if (url.endsWith('/topstories.json')) return Array.from({ length: 500 }, (_, i) => i + 1);
    now++;
    most = Math.max(most, now);
    await new Promise((r) => setTimeout(r, 1));
    now--;
    return item(Number(/item\/(\d+)/.exec(url)?.[1]));
  });
  const got = await loadStories(ask as unknown as Ask, 'top', 10);
  expect(got.map((s) => s.id)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  expect(ask).toHaveBeenCalledTimes(11);
  expect(most).toBe(4);
});
it('leaves out what can’t be had, and fails only when nothing can', async () => {
  const some = asker((u) => {
    if (u.includes('stories')) return [1, 'x', 2, 3];
    if (u.includes('/2.')) throw new Error('no');
    return u.includes('/3.') ? null : item(1);
  });
  expect((await loadStories(some, 'new', 5)).map((s) => s.id)).toEqual([1]);
  const none = asker((u) => {
    if (u.includes('stories')) return [1, 2];
    throw new Error('no');
  });
  await expect(loadStories(none, 'new', 5)).rejects.toThrow('no');
  expect(
    await loadStories(
      asker(() => ({ junk: 1 })),
      'ask',
      5,
    ),
  ).toEqual([]);
});
it('guards the cache', () => {
  expect(isStories(demoStories(1_800_000_000_000))).toBe(true);
  expect(isStories([])).toBe(true);
  const [s] = demoStories(0);
  for (const bad of [null, {}, [null], [{ ...s, url: 'javascript:1' }], [{ ...s, points: '4' }], Array(MAX + 1).fill(s)]) expect(isStories(bad)).toBe(false);
});
it('names the place a story comes from', () => {
  expect(siteOf('https://www.a.example/b/c')).toBe('a.example');
  expect(siteOf('https://github.com/someone/thing')).toBe('github.com/someone');
  expect(siteOf('https://github.com')).toBe('github.com');
  expect(siteOf(null)).toBe('news.ycombinator.com');
  expect(listUrl('top')).toBe('https://news.ycombinator.com/news');
  expect(talkUrl(5)).toBe('https://news.ycombinator.com/item?id=5');
});
it('remembers what was read, within bounds', () => {
  for (const junk of [undefined, null, 3, [], { read: 'x' }]) expect(cleanRead(junk)).toEqual({ read: [] });
  expect(cleanRead({ read: [3, 3, -1, 'a', 2.5, 4] })).toEqual({ read: [3, 4] });
  expect(markRead({ read: [1, 2] }, 1)).toEqual({ read: [2, 1] });
  const many = Array.from({ length: 1000 }, (_, i) => i + 1);
  expect(cleanRead({ read: many }).read).toHaveLength(300);
  const after = markRead({ read: many.slice(0, 300) }, 999).read;
  expect([after.length, after[0], after.at(-1)]).toEqual([300, 2, 999]);
});
it('fits every box', () => {
  for (let w = 180; w < 1900; w += 37)
    for (let h = 100; h < 1300; h += 29) {
      const p = planFor(w, h);
      const at = `${w}×${h}`;
      expect(p.fit, at).toBeGreaterThan(0);
      expect(p.fit, at).toBeLessThanOrEqual(MAX);
      expect(p.lead + p.rows[0] * p.rowH, at).toBeLessThanOrEqual(h + 0.01);
      expect(p.rows[1] * p.rowH, at).toBeLessThanOrEqual(h + 0.01);
      expect(p.rowH, at).toBeGreaterThanOrEqual(p.lines === 2 ? 54 : 42);
      expect(batchFor(p.fit), at).toBeGreaterThanOrEqual(p.fit);
    }
});
it('doesn’t take a list cut off half-way for the front page', async () => {
  let n = 0;
  const cut = asker((u) => {
    if (u.includes('stories')) return Array.from({ length: 20 }, (_, i) => i + 1);
    if (++n > 2) throw new Error('gone');
    return item(n);
  });
  await expect(loadStories(cut, 'top', 20)).rejects.toThrow('gone');
});
