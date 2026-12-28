import { expect, it, vi } from 'vitest';
import type { Ask } from '../../remote';
import { countOf } from '../hackernews/link';
import { busyDays, cleanUser, demoProfile, isProfile, langColour, loadProfile, planFor, readEvents, readRepos } from './logic';

const ev = (type: string, payload: object = {}, repo = 'a/b', created_at = '2026-02-03T10:00:00Z') => ({ type, payload, repo: { name: repo }, created_at });

it('takes a name however it is pasted, and refuses what GitHub has no names like', () => {
  for (const t of ['octocat', ' octocat ', '@octocat', 'https://github.com/octocat', 'github.com/octocat/hello?x=1', 'http://www.github.com/octocat/'])
    expect(cleanUser(t)).toBe('octocat');
  expect(cleanUser('a-b-1')).toBe('a-b-1');
  for (const t of ['', '-a', 'a-', 'a--b', 'a b', 'a.b', '../users', 'a/../b?', 'x'.repeat(40), 'é'])
    expect([t, cleanUser(t)]).toEqual([t, t === 'a/../b?' ? 'a' : null]);
  expect(cleanUser('x'.repeat(39))).toHaveLength(39);
});
it('tells events in words', () => {
  const say = (type: string, payload?: object) => readEvents([ev(type, payload)]).acts[0];
  expect(say('PushEvent')).toMatchObject({ verb: 'Pushed to', url: 'https://github.com/a/b' });
  expect(say('PullRequestEvent', { action: 'opened', number: 7, pull_request: { number: 7 } })).toMatchObject({
    kind: 'pr',
    verb: 'Opened #7 in',
    url: 'https://github.com/a/b/pull/7',
  });
  expect(say('PullRequestEvent', { action: 'closed', number: 7, pull_request: { merged: true } })).toMatchObject({ kind: 'merge', verb: 'Merged #7 in' });
  expect(say('PullRequestEvent', { action: 'merged', number: 7 })?.verb).toBe('Merged #7 in');
  expect(say('PullRequestEvent', { action: 'labeled' })?.verb).toBe('Updated a pull request in');
  expect(say('IssuesEvent', { action: 'closed', issue: { number: 3 } })?.verb).toBe('Closed #3 in');
  expect(say('IssueCommentEvent', { issue: { number: 3 } })?.verb).toBe('Commented on #3 in');
  expect(say('WatchEvent')?.verb).toBe('Starred');
  expect(say('ReleaseEvent', { release: { tag_name: 'v1/2' } })).toMatchObject({ verb: 'Released v1/2 of', url: 'https://github.com/a/b/releases/tag/v1%2F2' });
  expect(say('CreateEvent', { ref_type: 'repository' })?.verb).toBe('Created');
  expect(say('CreateEvent', { ref_type: 'branch' })?.verb).toBe('New branch in');
  expect(say('SomethingNewEvent')?.verb).toBe('Worked on');
});
it('tells a run once, and drops junk', () => {
  const { acts, times } = readEvents([
    ev('PushEvent'),
    ev('PushEvent'),
    ev('PushEvent', {}, 'a/c'),
    ev('PushEvent'),
    null,
    {},
    ev('PushEvent', {}, '../../x y'),
    ev('PushEvent', {}, 'a/b', 'soon'),
  ]);
  expect(acts.map((a) => [a.repo, a.n])).toEqual([
    ['a/b', 2],
    ['a/c', 1],
    ['a/b', 1],
  ]);
  expect(times).toHaveLength(4);
  expect(readEvents('junk')).toEqual({ acts: [], times: [] });
});
it('shows a person’s own repositories, or copies when there is nothing else', () => {
  const r = (name: string, over: object = {}) => ({
    name,
    description: null,
    stargazers_count: 2,
    language: null,
    pushed_at: '2026-01-01T00:00:00Z',
    fork: false,
    ...over,
  });
  expect(readRepos([r('a', { fork: true }), r('b'), r('c', { private: true }), r('bad name')]).map((x) => x.name)).toEqual(['b']);
  expect(readRepos([r('a', { fork: true })]).map((x) => x.name)).toEqual(['a']);
  expect(readRepos([r('b')])[0]).toEqual({ name: 'b', about: '', stars: 2, lang: '', at: Date.UTC(2026, 0, 1) });
  expect(readRepos(null)).toEqual([]);
});
it('asks three things, with the key only in a header', async () => {
  const ask = vi.fn(async (url: string) =>
    url.includes('/repos') || url.includes('/events')
      ? []
      : { login: 'octocat', name: null, followers: 3, public_repos: 1, avatar_url: 'https://avatars.githubusercontent.com/u/1' },
  );
  const p = await loadProfile(ask as unknown as Ask, null, 'secret');
  expect(ask.mock.calls.map((c) => c[0])).toEqual([
    'https://api.github.com/user',
    'https://api.github.com/users/octocat/repos?sort=pushed&per_page=50',
    'https://api.github.com/users/octocat/events/public?per_page=100',
  ]);
  expect((ask.mock.calls as unknown as Array<[string, { headers: Record<string, string> }]>)[0]?.[1].headers.Authorization).toBe('Bearer secret');
  expect(p).toMatchObject({ login: 'octocat', name: 'octocat', followers: 3, more: false });
  expect(isProfile(p)).toBe(true);
  expect(JSON.stringify(p)).not.toContain('secret');
  await expect(loadProfile((async () => ({ login: '../x' })) as unknown as Ask, 'x', null)).rejects.toThrow();
});
it('guards the cache', () => {
  const p = demoProfile(1_800_000_000_000);
  expect(isProfile(p)).toBe(true);
  for (const bad of [
    null,
    {},
    { ...p, avatar: 'https://evil.example/a.png' },
    { ...p, acts: [{ ...p.acts[0], url: 'https://evil.example' }] },
    { ...p, times: ['x'] },
    { ...p, login: 'a b' },
  ])
    expect(isProfile(bad)).toBe(false);
});
it('counts by the day where the person is, over month ends and changes of the clocks', () => {
  const at = (...a: [number, number, number, number, number?]) => new Date(...a).getTime();
  const now = new Date(2024, 2, 1, 0, 5); // five past midnight, the day after 29 February
  const days = busyDays({ times: [at(2024, 2, 1, 0, 1), at(2024, 1, 29, 23, 59), at(2024, 1, 29, 0, 0), at(2024, 1, 20, 1)], more: false }, 3, now);
  expect(days.map((d) => [d.key, d.n])).toEqual([
    ['2024-02-28', 0],
    ['2024-02-29', 2],
    ['2024-03-01', 1],
  ]);
  const long = busyDays({ times: [], more: false }, 400, new Date(2026, 11, 28, 23, 30));
  expect(new Set(long.map((d) => d.key)).size).toBe(400);
});
it('doesn’t call days idle that GitHub said nothing about', () => {
  const now = new Date(2026, 5, 20, 12);
  const times = [new Date(2026, 5, 20, 9).getTime(), new Date(2026, 5, 18, 9).getTime()];
  expect(busyDays({ times, more: true }, 14, now).map((d) => d.key)).toEqual(['2026-06-18', '2026-06-19', '2026-06-20']);
  expect(busyDays({ times, more: false }, 14, now)).toHaveLength(14);
});
it('says small things right', () => {
  expect([countOf(1, 'follower'), countOf(0, 'repo'), countOf(1300, 'follower')]).toEqual(['1 follower', '0 repos', '1.3k followers']);
  expect(langColour('Rust')).toMatch(/^#/);
  expect(langColour('Nothing')).toContain('var(');
});
it('fits every box', () => {
  for (let w = 180; w < 1900; w += 37)
    for (let h = 96; h < 1300; h += 29) {
      const p = planFor(w, h);
      const used = p.avatar + 10 + (p.chart ? p.chart + 14 : 0) + (p.heads ? 26 : 0) + p.rows * p.rowH;
      expect(used, `${w}×${h}`).toBeLessThanOrEqual(h + 0.01);
      expect(p.rowH, `${w}×${h}`).toBeGreaterThanOrEqual(p.tall ? 38 : 28);
    }
});
it('leads to a release whatever the length of its tag', () => {
  const tag = '@backstage/plugin-catalog-backend-module-github@0.7.0';
  const [a] = readEvents([ev('ReleaseEvent', { release: { tag_name: tag } })]).acts;
  expect(a?.url).toBe(`https://github.com/a/b/releases/tag/${encodeURIComponent(tag)}`);
  expect(a?.verb.length).toBeLessThan(60);
  const half = `${'x'.repeat(199)}\u{1F600}`;
  expect(() => readEvents([ev('ReleaseEvent', { release: { tag_name: half } })])).not.toThrow();
});
it('knows the names companies give their people', () => {
  expect(cleanUser('mona-cat_acme')).toBe('mona-cat_acme');
  for (const bad of ['_acme', 'mona_', 'a_b_c', `${'x'.repeat(38)}_ab`]) expect(cleanUser(bad)).toBeNull();
});
it('refuses a kept kind of event it can’t draw', () => {
  const p = demoProfile(0);
  expect(isProfile({ ...p, acts: [{ ...p.acts[0], kind: 'constructor' }] })).toBe(false);
});
