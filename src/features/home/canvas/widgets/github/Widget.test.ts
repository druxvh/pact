import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { click, type Mounted, run } from '@/test/render';
import { useKeysStore } from '../../keys';
import { network, reset, show } from '../crypto/testing';
import Widget from './Widget';

let m: Mounted;
beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(2026, 5, 20, 12));
  useKeysStore.setState({ keys: {} });
});
afterEach(async () => {
  await m.unmount();
  vi.useRealTimers();
  useKeysStore.setState({ keys: {} });
  reset();
});
const KEY = `ghp_${'a'.repeat(36)}`;
const gh = (url: string) =>
  url.includes('/repos?')
    ? [{ name: 'hello', description: 'Says hello', stargazers_count: 1500, language: 'Ruby', pushed_at: '2026-06-19T10:00:00Z', fork: false }]
    : url.includes('/events')
      ? [{ type: 'PushEvent', payload: {}, repo: { name: 'octocat/hello' }, created_at: '2026-06-19T10:00:00Z' }]
      : { login: 'octocat', name: 'Mona', followers: 5, public_repos: 1, avatar_url: 'https://avatars.githubusercontent.com/u/1' };
const BOX = { w: 380, h: 258 };
const tick = (ms = 1) =>
  run(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });

it('asks for a name first, and asks GitHub nothing until there is a possible one', async () => {
  const calls = network(gh);
  m = await show(Widget, { user: '', first: 'activity' }, BOX);
  expect(m.container.textContent).toContain('Choose a username');
  await m.unmount();
  m = await show(Widget, { user: 'not a name', first: 'activity' }, BOX);
  expect(m.container.textContent).toContain('isn’t a GitHub username');
  await tick(5000);
  expect(calls).toHaveLength(0);
});
it('shows who, and what they did', async () => {
  const calls = network(gh);
  m = await show(Widget, { user: '@octocat', first: 'activity' }, BOX);
  await tick();
  expect(calls).toHaveLength(3);
  expect(calls.every((c) => !new Headers(c.init.headers).has('authorization'))).toBe(true);
  expect(m.container.textContent).toContain('Mona');
  expect(m.container.textContent).toContain('Pushed to octocat/hello');
  expect(m.container.querySelector('img')?.getAttribute('referrerpolicy')).toBe('no-referrer');
  expect(m.container.querySelector('svg[role="img"]')?.getAttribute('aria-label')).toBe('Public activity: 1 event in 14 days');
});
it('puts repositories first when asked, and switches in a tall box', async () => {
  network(gh);
  m = await show(Widget, { user: 'octocat', first: 'repos' }, { w: 240, h: 480 });
  await tick();
  expect(m.container.querySelector('section[aria-label="Repositories"]')?.textContent).toContain('1.5k');
  await click([...m.container.querySelectorAll('button')].find((b) => b.textContent === 'Activity') as Element);
  expect(m.container.querySelector('section[aria-label="Activity"]')?.textContent).toContain('hello');
});
it('with a key alone it shows its owner, and keeps the key out of what is saved', async () => {
  useKeysStore.setState({ keys: { github: KEY } });
  const calls = network(gh);
  m = await show(Widget, { user: '', first: 'activity' }, BOX);
  await tick();
  expect(calls[0]?.url).toBe('https://api.github.com/user');
  expect(new Headers(calls[0]?.init.headers).get('authorization')).toBe(`Bearer ${KEY}`);
  expect(m.container.textContent).toContain('Mona');
  expect(localStorage.getItem('pact-widget-cache')).not.toContain(KEY);
});
it('says what is wrong', async () => {
  network(() => 404);
  m = await show(Widget, { user: 'nobody', first: 'activity' }, BOX);
  await tick();
  expect(m.container.textContent).toContain('Nothing was found');
  await m.unmount();
  reset();
  useKeysStore.setState({ keys: { github: KEY } });
  network(() => 401);
  m = await show(Widget, { user: 'octocat', first: 'activity' }, BOX);
  await tick();
  expect(m.container.textContent).toContain('didn’t accept your key');
});
it('asks nothing in the gallery', async () => {
  const calls = network(gh);
  m = await show(Widget, { user: '', first: 'activity' }, { ...BOX, preview: true });
  await tick(2000);
  expect(calls).toHaveLength(0);
  expect(m.container.textContent).toContain('Ada Marlow');
});
