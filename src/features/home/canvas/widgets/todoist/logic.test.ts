import { expect, it, vi } from 'vitest';
import { type Ask, RemoteError } from '../../remote';
import {
  belongs,
  closeTask,
  colourOf,
  daysBetween,
  demoTasks,
  dueText,
  groupTasks,
  HEAD_H,
  isProjects,
  isTasks,
  loadProjects,
  loadTasks,
  NEW_H,
  plain,
  planFor,
  quickAdd,
  readTask,
  sortTasks,
  surelyNot,
  type Task,
  tickKey,
  whenOf,
} from './logic';

const raw = (id: string, over: object = {}) => ({
  id,
  content: `Task ${id}`,
  project_id: 'p1',
  priority: 1,
  due: null,
  checked: false,
  is_deleted: false,
  ...over,
});
const task = (id: string, due: string | null = null, p: Task['p'] = 4): Task => ({ id, text: id, project: '', p, due, repeats: false, fixed: false });

it('reads a task, with priorities as people know them', () => {
  expect(readTask(raw('a', { priority: 4, due: { date: '2026-02-12', is_recurring: true } }))).toEqual({
    id: 'a',
    text: 'Task a',
    project: 'p1',
    p: 1,
    due: '2026-02-12',
    repeats: true,
    fixed: false,
  });
  expect([1, 2, 3, 4, 9].map((priority) => readTask(raw('a', { priority }))?.p)).toEqual([4, 3, 2, 1, 4]);
  expect(readTask(raw('a', { content: '* A heading' }))).toMatchObject({ text: 'A heading', fixed: true });
  expect(readTask(raw('a', { due: { date: 'soon' } }))?.due).toBeNull();
  expect(readTask(raw('a', { due: { date: '2026-02-12T09:00:00' } }))?.due).toBe('2026-02-12T09:00:00');
  expect(readTask(raw('a', { due: { date: '2026-02-12T09:00:00Z' } }))?.due).toBe('2026-02-12T09:00:00Z');
  for (const bad of [null, [], raw(''), raw('../x'), raw('a', { content: ' ' }), raw('a', { checked: true }), raw('a', { is_deleted: true })])
    expect(readTask(bad)).toBeNull();
});
it('turns a little Markdown into words, and leaves other marks alone', () => {
  expect(plain('Read [the plan](https://a.example/x) **today**')).toBe('Read the plan today');
  expect(plain('`npm` and __bold__ and ~~gone~~ and *this* and _that_')).toBe('npm and bold and gone and this and that');
  expect(plain('2 * 3 * 4, snake_case_name')).toBe('2 * 3 * 4, snake_case_name');
});
it('goes from page to page by the cursor, and knows when there is more', async () => {
  const ask = vi.fn(async (url: string) => ({
    results: [raw(`t${ask.mock.calls.length}`), raw('same')],
    next_cursor: url.includes('cursor=c%2F2') ? null : ask.mock.calls.length === 1 ? 'c/1' : 'c/2',
  }));
  const got = await loadTasks(ask as unknown as Ask, 'secret', 'today');
  expect(ask.mock.calls.map((c) => c[0])).toEqual([
    'https://api.todoist.com/api/v1/tasks/filter?query=today%20%7C%20overdue&lang=en&limit=200',
    'https://api.todoist.com/api/v1/tasks/filter?query=today%20%7C%20overdue&lang=en&limit=200&cursor=c%2F1',
    'https://api.todoist.com/api/v1/tasks/filter?query=today%20%7C%20overdue&lang=en&limit=200&cursor=c%2F2',
  ]);
  expect((ask.mock.calls as unknown as Array<[string, { headers: object }]>)[0]?.[1].headers).toEqual({ Authorization: 'Bearer secret' });
  expect(got.list.map((t) => t.id).sort()).toEqual(['same', 't1', 't2', 't3']);
  expect([got.more, isTasks(got)]).toEqual([false, true]);
  const endless = vi.fn(async () => ({ results: Array.from({ length: 200 }, (_, i) => raw(`${endless.mock.calls.length}x${i}`)), next_cursor: 'more' }));
  const big = await loadTasks(endless as unknown as Ask, 'k', 'all');
  expect([endless.mock.calls.length, big.list.length, big.more]).toEqual([3, 200, true]);
  await expect(loadTasks((async () => ({ error: 'x' })) as unknown as Ask, 'k', 'all')).rejects.toBeInstanceOf(RemoteError);
});
it('reads projects', async () => {
  const p = await loadProjects((async () => ({ results: [{ id: 'p1', name: 'Home', color: 'green' }, { id: 4 }], next_cursor: null })) as unknown as Ask, 'k');
  expect(p).toEqual({ p1: { name: 'Home', colour: 'green' } });
  expect(isProjects(p)).toBe(true);
  expect(isProjects({ a: 1 })).toBe(false);
  expect([colourOf('green'), colourOf('constructor'), colourOf('new_colour')]).toEqual(['#369307', '#808080', '#808080']);
});
it('sends a change once, and takes an empty yes for a yes', async () => {
  const empty = vi.fn(async () => {
    throw new SyntaxError('Unexpected end of JSON input');
  });
  await expect(closeTask(empty as unknown as Ask, 'k', 'a')).resolves.toBeUndefined();
  expect(empty).toHaveBeenCalledTimes(1);
  expect((empty.mock.calls as unknown as Array<[string, object]>)[0]).toEqual([
    'https://api.todoist.com/api/v1/tasks/a/close',
    { method: 'POST', headers: { Authorization: 'Bearer k' } },
  ]);
  const fails = vi.fn(async () => {
    throw new RemoteError('failed');
  });
  await expect(quickAdd(fails as unknown as Ask, 'k', 'Buy milk today')).rejects.toBeInstanceOf(RemoteError);
  expect(fails).toHaveBeenCalledTimes(1);
  expect((fails.mock.calls as unknown as Array<[string, object]>)[0]?.[1]).toMatchObject({ body: '{"text":"Buy milk today"}' });
});
it('knows when nobody knows whether a change went through', () => {
  expect(surelyNot(new RemoteError('offline'))).toBe(true);
  expect(surelyNot(new RemoteError('refused'))).toBe(true);
  expect(surelyNot(new RemoteError('failed'))).toBe(false);
  expect(surelyNot(new Error('x'))).toBe(false);
});
it('sorts by day, hour, then priority', () => {
  const list = [
    task('none'),
    task('b', '2026-02-12'),
    task('urgent', '2026-02-12', 1),
    task('ten', '2026-02-12T10:00:00'),
    task('nine', '2026-02-12T09:00:00'),
    task('late', '2026-01-31'),
  ];
  expect(sortTasks(list).map((t) => t.id)).toEqual(['late', 'nine', 'ten', 'urgent', 'b', 'none']);
});
it('groups round today, over month and leap ends', () => {
  const list = [task('l', '2024-02-28'), task('t', '2024-02-29'), task('m', '2024-03-01'), task('w', '2024-03-04'), task('f', '2024-04-01'), task('n')];
  expect(groupTasks(list, '2024-02-29', 'en-US').map((g) => g.label)).toEqual(['Overdue', 'Today', 'Tomorrow', 'Monday', 'Later', 'No date']);
  expect(groupTasks([], '2024-02-29')).toEqual([]);
  expect([daysBetween('2024-02-28', '2024-03-01'), daysBetween('2026-03-28', '2026-03-30'), daysBetween('2027-01-01', '2026-12-31')]).toEqual([2, 2, -1]);
});
it('writes only what the heading leaves open', () => {
  const time = () => '09:00';
  const say = (t: Task, group: string) => dueText(t, group, '2026-02-12', time, 'en-US');
  expect(say(task('a', '2026-02-11'), 'late')).toBe('Yesterday');
  expect(say(task('a', '2026-02-09'), 'late')).toBe('3 days ago');
  expect(say(task('a', '2025-12-31'), 'late')).toBe('Dec 31');
  expect(say(task('a', '2026-02-12'), 'today')).toBe('');
  expect(say(task('a', '2026-02-12T09:00:00'), 'today')).toBe('09:00');
  expect(say(task('a', '2026-05-01'), 'later')).toBe('May 1');
  expect(say(task('a'), 'none')).toBe('');
});
it('reads a day as a day here, whatever the zone', () => {
  const d = whenOf('2026-03-29');
  expect([d.getFullYear(), d.getMonth(), d.getDate(), d.getHours()]).toEqual([2026, 2, 29, 0]);
  expect(whenOf('2026-02-12T09:00:00Z').getTime()).toBe(Date.UTC(2026, 1, 12, 9));
  expect(whenOf('2026-02-12T09:00:00').getHours()).toBe(9);
});
it('knows what belongs, and which date a tick was for', () => {
  expect(belongs(task('a', '2026-02-12'), 'today', '2026-02-12')).toBe(true);
  expect(belongs(task('a', '2026-02-13'), 'today', '2026-02-12')).toBe(false);
  expect(belongs(task('a'), 'today', '2026-02-12')).toBe(false);
  expect(belongs(task('a'), 'all', '2026-02-12')).toBe(true);
  expect(tickKey(task('a', '2026-02-12'))).not.toBe(tickKey(task('a', '2026-02-13')));
});
it('guards the cache', () => {
  const d = demoTasks(new Date(2026, 1, 12));
  expect(isTasks(d)).toBe(true);
  for (const bad of [null, [], { list: [] }, { more: false, list: [{ ...d.list[0], p: 7 }] }, { more: false, list: [{ ...d.list[0], due: 'x' }] }])
    expect(isTasks(bad)).toBe(false);
});
it('gives few tasks air and many a list that scrolls', () => {
  expect(planFor(290, 280, 6, 2).rowH).toBeGreaterThanOrEqual(28);
  expect(planFor(290, 280, 60, 2).rowH).toBe(28);
  expect(planFor(180, 460, 6, 2)).toMatchObject({ under: true, rowH: 44 });
  expect(planFor(620, 105, 6, 2)).toMatchObject({ pair: true, heads: false });
  const p = planFor(570, 440, 6, 2);
  expect(6 * p.rowH + 2 * HEAD_H + NEW_H).toBeLessThanOrEqual(440);
});
it('doesn’t call a change unsent when the connection went while it travelled', async () => {
  const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
  const cut = vi.fn(async () => {
    throw new RemoteError('offline'); // what askWith says when it finds the browser offline afterwards
  });
  const during = await quickAdd(cut as unknown as Ask, 'k', 'Buy milk').catch((e: unknown) => e);
  expect(surelyNot(during)).toBe(false);
  online.mockReturnValue(false);
  const before = await quickAdd(cut as unknown as Ask, 'k', 'Buy milk').catch((e: unknown) => e);
  expect([surelyNot(before), cut.mock.calls.length]).toEqual([true, 1]);
  online.mockRestore();
});
it('refuses a kept hour that is none', () => {
  expect(isTasks({ more: false, list: [task('a', '2026-02-12T99:00:00')] })).toBe(false);
});
