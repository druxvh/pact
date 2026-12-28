import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { click, type Mounted, press } from '@/test/render';
import { useWidgetDataStore } from '../../data';
import { network, reset, show } from '../crypto/testing';
import Widget from './Widget';

let m: Mounted;
/** happy-dom would really go where a clicked link leads. */
const stay = (e: Event) => e.preventDefault();
beforeEach(() => {
  document.addEventListener('click', stay);
  useWidgetDataStore.setState({ data: {} });
});
afterEach(async () => {
  await m.unmount();
  document.removeEventListener('click', stay);
  reset();
  useWidgetDataStore.setState({ data: {} });
});
const hn = (url: string) =>
  url.includes('stories')
    ? [11, 12, 13, 14, 15, 16]
    : {
        id: Number(/item\/(\d+)/.exec(url)?.[1]),
        title: `Story ${/item\/(\d+)/.exec(url)?.[1]}`,
        url: 'https://a.example',
        score: 1500,
        descendants: 7,
        time: 1_700_000_000,
      };
const stories = () => [...m.container.querySelectorAll<HTMLAnchorElement>('[data-story]')];
const settled = () => vi.waitFor(() => expect(stories().length).toBeGreaterThan(0));
const BOX = { w: 460, h: 290 };

it('lists the stories, with their comments a link of their own', async () => {
  const calls = network(hn);
  m = await show(Widget, { list: 'top' }, BOX);
  await settled();
  expect(calls).toHaveLength(6); // the list and five stories, not all six
  expect(stories().map((a) => a.textContent)).toEqual(['Story 11', 'Story 12', 'Story 13', 'Story 14', 'Story 15']);
  expect(stories()[0]?.rel).toBe('noreferrer noopener');
  expect(m.container.querySelector('[aria-label="7 comments on Story 11"]')?.getAttribute('href')).toBe('https://news.ycombinator.com/item?id=11');
  expect(m.container.textContent).toContain('1.5k');
});
it('remembers what was opened', async () => {
  network(hn);
  m = await show(Widget, { list: 'top' }, BOX);
  await settled();
  await click(stories()[1] as Element);
  expect(stories()[1]?.textContent).toContain('(read)');
  expect(useWidgetDataStore.getState().data.t1).toEqual({ read: [12] });
  await m.unmount();
  m = await show(Widget, { list: 'top' }, BOX);
  expect(stories().filter((a) => a.textContent?.includes('(read)'))).toHaveLength(1);
});
it('walks with the arrow keys', async () => {
  network(hn);
  m = await show(Widget, { list: 'top' }, BOX);
  await settled();
  stories()[0]?.focus();
  await press(document.activeElement as Element, 'ArrowDown');
  expect(document.activeElement).toBe(stories()[1]);
  await press(document.activeElement as Element, 'ArrowUp');
  await press(document.activeElement as Element, 'ArrowUp');
  expect(document.activeElement).toBe(stories()[0]);
});
it('changes the list from the title row', async () => {
  const calls = network(hn);
  m = await show(Widget, { list: 'top' }, BOX);
  await settled();
  await click([...m.container.querySelectorAll('button')].find((b) => b.textContent === 'Ask') as Element);
  await vi.waitFor(() => expect(calls.some((c) => c.url.endsWith('/askstories.json'))).toBe(true));
});
it('asks and saves nothing in the gallery', async () => {
  const calls = network(hn);
  m = await show(Widget, { list: 'top' }, { ...BOX, preview: true });
  await click(stories()[0] as Element);
  expect(calls).toHaveLength(0);
  expect(useWidgetDataStore.getState().data).toEqual({});
});
it('shows the waiting and the trouble', async () => {
  network(() => new Promise(() => {}));
  m = await show(Widget, { list: 'top' }, BOX);
  expect(m.container.querySelector('[role="status"][aria-label="Loading"]')).toBeTruthy();
  await m.unmount();
  reset();
  network(() => 500);
  m = await show(Widget, { list: 'top' }, BOX);
  await vi.waitFor(() => expect(m.container.textContent).toContain('didn’t answer'));
});
