import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { click, type Mounted, run, type as typeIn } from '@/test/render';
import { useKeysStore } from '../../keys';
import { network, reset, show } from '../crypto/testing';
import Widget from './Widget';

const said = vi.hoisted(() => ({ list: [] as string[], undo: null as null | (() => void) }));
vi.mock('@/lib/toast', () => {
  const say = (a: string, b?: string) => said.list.push([a, b].filter(Boolean).join(' '));
  return {
    notify: {
      success: say,
      error: say,
      info: say,
      undo: (a: string, fn: () => void) => {
        say(a);
        said.undo = fn;
      },
    },
  };
});
let m: Mounted;
const KEY = 'a'.repeat(40);
const BOX = { w: 320, h: 330 };
beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(2026, 1, 12, 8));
  useKeysStore.setState({ keys: { todoist: KEY } });
  said.list = [];
  said.undo = null;
});
afterEach(async () => {
  await m.unmount();
  vi.useRealTimers();
  useKeysStore.setState({ keys: {} });
  reset();
});
const t = (id: string, content: string, over: object = {}) => ({
  id,
  content,
  project_id: 'p1',
  priority: 1,
  due: { date: '2026-02-12', is_recurring: false },
  ...over,
});
/** A little Todoist: tasks that can be closed, reopened and added. */
function server(
  tasks = [t('a', 'Call Sam'), t('b', 'Water plants', { due: { date: '2026-02-12', is_recurring: true } })],
  fail: (url: string) => unknown = () => undefined,
) {
  const done = new Set<string>();
  const calls = network((url) => {
    const no = fail(url);
    if (no !== undefined) return no;
    if (url.includes('/projects')) return { results: [{ id: 'p1', name: 'Home', color: 'green' }], next_cursor: null };
    const [, id, what] = /\/tasks\/(\w+)\/(close|reopen)$/.exec(url) ?? [];
    if (id) {
      if (what === 'close') done.add(id);
      else done.delete(id);
      return Promise.resolve(new Response(null, { status: 204 }));
    }
    if (url.endsWith('/quick')) {
      const made = t('new', 'Buy milk');
      tasks.push(made);
      return made;
    }
    return { results: tasks.filter((x) => !done.has(x.id)), next_cursor: null };
  });
  return { done, calls, posts: () => calls.filter((c) => c.init.method === 'POST').map((c) => c.url.replace('https://api.todoist.com/api/v1', '')) };
}
const tick = (ms = 1) =>
  run(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
const box = (name: string) => m.container.querySelector(`button[aria-label^="Complete: ${name}"]`) as HTMLElement | null;
const field = () => m.container.querySelector('form input') as HTMLInputElement;
const submit = () =>
  run(() => {
    m.container.querySelector('form')?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
  });

it('needs a key, and asks nothing without one', async () => {
  useKeysStore.setState({ keys: {} });
  const { calls } = server();
  m = await show(Widget, { show: 'today' }, BOX);
  await tick();
  expect(m.container.textContent).toContain('Connect Todoist');
  expect(calls).toHaveLength(0);
});
it('lists what is due, the key only in a header', async () => {
  const { calls } = server();
  m = await show(Widget, { show: 'today' }, BOX);
  await tick();
  expect(m.container.textContent).toContain('Call Sam');
  expect(m.container.querySelector('[title="Home"]')).toBeTruthy();
  expect(calls.every((c) => !c.url.includes(KEY) && new Headers(c.init.headers).get('authorization') === `Bearer ${KEY}`)).toBe(true);
  expect(localStorage.getItem('pact-widget-cache')).not.toContain(KEY);
});
it('ticks at once, sends it once, and brings it back on undo', async () => {
  const s = server();
  m = await show(Widget, { show: 'today' }, BOX);
  await tick();
  const b = box('Call Sam') as HTMLElement;
  await click(b);
  await click(b);
  expect(box('Call Sam')?.getAttribute('aria-pressed')).toBe('true');
  await tick(700);
  expect(box('Call Sam')).toBeNull();
  expect(s.posts()).toEqual(['/tasks/a/close']);
  expect(localStorage.getItem('pact-widget-cache')).not.toContain('Call Sam');
  await run(() => said.undo?.());
  await tick();
  expect(box('Call Sam')?.getAttribute('aria-pressed')).toBe('false');
  await tick(3000);
  expect(s.posts()).toEqual(['/tasks/a/close', '/tasks/a/reopen']);
  expect(box('Call Sam')).toBeTruthy();
});
it('can be undone before the tick has left', async () => {
  const s = server();
  m = await show(Widget, { show: 'today' }, BOX);
  await tick();
  await click(box('Call Sam') as HTMLElement);
  await tick(50);
  await run(() => said.undo?.());
  await tick(5000);
  expect(box('Call Sam')?.getAttribute('aria-pressed')).toBe('false');
  expect(s.posts()).toEqual(['/tasks/a/close', '/tasks/a/reopen']);
});
it('says that a repeating task moves on, since Todoist can’t undo that', async () => {
  server();
  m = await show(Widget, { show: 'today' }, BOX);
  await tick();
  await click(box('Water plants') as HTMLElement);
  await tick(700);
  expect(said.list[0]).toContain('next date');
  expect(said.undo).toBeNull();
});
it('takes the tick back when Todoist refuses, and doesn’t try again by itself', async () => {
  const s = server(undefined, (url) => (url.endsWith('/close') ? 500 : undefined));
  m = await show(Widget, { show: 'today' }, BOX);
  await tick();
  await click(box('Call Sam') as HTMLElement);
  await tick(5000);
  expect(box('Call Sam')?.getAttribute('aria-pressed')).toBe('false');
  expect(said.list[0]).toContain('Not ticked off');
  expect(s.posts()).toHaveLength(1);
});
it('adds what is typed, once, and shows it', async () => {
  const s = server();
  m = await show(Widget, { show: 'today' }, BOX);
  await tick();
  await submit();
  expect(s.posts()).toHaveLength(0);
  await typeIn(field(), ' Buy milk today ');
  await submit();
  await submit();
  await tick(10);
  expect(s.posts()).toEqual(['/tasks/quick']);
  expect(s.calls.find((c) => c.url.endsWith('/quick'))?.init.body).toBe('{"text":"Buy milk today"}');
  expect(field().value).toBe('');
  expect(box('Buy milk')).toBeTruthy();
  await tick(3000);
  expect(m.container.querySelectorAll('[aria-label^="Complete: Buy milk"]')).toHaveLength(1);
});
it('keeps the words when nobody knows whether they arrived', async () => {
  const s = server(undefined, (url) => (url.endsWith('/quick') ? new Error('cut off') : undefined));
  m = await show(Widget, { show: 'today' }, BOX);
  await tick();
  await typeIn(field(), 'Buy milk');
  await submit();
  await tick(3000);
  expect(field().value).toBe('Buy milk');
  expect(said.list[0]).toContain('may not have been added');
  expect(s.posts()).toHaveLength(1);
});
it('has a calm word for an empty day', async () => {
  server([]);
  m = await show(Widget, { show: 'today' }, BOX);
  await tick();
  expect(m.container.textContent).toContain('Nothing left for today');
});
it('leads a refused key to its settings', async () => {
  server(undefined, () => 401);
  m = await show(Widget, { show: 'today' }, BOX);
  await tick();
  expect(m.container.textContent).toContain('didn’t accept your key');
});
it('changes nothing in the gallery', async () => {
  const { calls } = server();
  m = await show(Widget, { show: 'today' }, { ...BOX, preview: true });
  await click(box('Call the dentist') as HTMLElement);
  await typeIn(field(), 'x');
  await submit();
  await tick(2000);
  expect(calls).toHaveLength(0);
  expect(said.list).toEqual([]);
});
it('keeps every tick of a burst out of the kept answer', async () => {
  server([t('a', 'Call Sam'), t('b', 'Buy milk')]);
  m = await show(Widget, { show: 'today' }, BOX);
  await tick();
  await click(box('Call Sam') as HTMLElement);
  await tick(5);
  await click(box('Buy milk') as HTMLElement);
  await tick(5);
  const kept = localStorage.getItem('pact-widget-cache');
  expect(kept).not.toContain('Buy milk');
  expect(kept).not.toContain('Call Sam');
});
it('shows a task again that was brought back elsewhere, and it can be ticked again', async () => {
  const s = server([t('a', 'Call Sam')]);
  m = await show(Widget, { show: 'today' }, BOX);
  await tick();
  await click(box('Call Sam') as HTMLElement);
  await tick(3000);
  expect(box('Call Sam')).toBeNull();
  s.done.clear();
  await tick(7 * 60_000);
  expect(box('Call Sam')?.getAttribute('aria-pressed')).toBe('false');
  await click(box('Call Sam') as HTMLElement);
  await tick(5);
  expect(s.posts()).toEqual(['/tasks/a/close', '/tasks/a/close']);
});
it('doesn’t close a repeating task again that was done elsewhere: a date would be skipped', async () => {
  const due = { date: '2026-02-12', is_recurring: true };
  const s = server([t('b', 'Water plants', { due })], (url) =>
    url.endsWith('/tasks/b') ? t('b', 'Water plants', { due: { ...due, date: '2026-02-13' } }) : undefined,
  );
  m = await show(Widget, { show: 'today' }, BOX);
  await tick();
  await click(box('Water plants') as HTMLElement);
  await tick(700);
  expect(s.posts()).toEqual([]);
  expect(box('Water plants')).toBeNull();
  expect(said.list[0]).toContain('another date');
});
it('has what was added ready for the next tab, which asks again', async () => {
  const s = server();
  m = await show(Widget, { show: 'today' }, BOX);
  await tick();
  await typeIn(field(), 'Buy milk today');
  await submit();
  await tick(5);
  await m.unmount();
  const before = s.calls.length;
  m = await show(Widget, { show: 'today' }, BOX);
  expect(box('Buy milk')).toBeTruthy();
  await tick();
  expect(s.calls.length).toBeGreaterThan(before);
});
it('hands the focus on when the ticked row leaves', async () => {
  server([t('a', 'Call Sam'), t('b', 'Buy milk')]);
  m = await show(Widget, { show: 'today' }, BOX);
  await tick();
  box('Call Sam')?.focus();
  await click(box('Call Sam') as HTMLElement);
  await tick(700);
  expect(document.activeElement).toBe(box('Buy milk'));
  await click(box('Buy milk') as HTMLElement);
  await tick(700);
  expect(document.activeElement).toBe(field());
});
