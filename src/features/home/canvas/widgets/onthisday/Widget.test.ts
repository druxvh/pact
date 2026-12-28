import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { click, type Mounted, press, run } from '@/test/render';
import { network, reset, show } from '../crypto/testing';
import Widget from './Widget';

let m: Mounted;
beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(2026, 1, 28, 23, 59, 30));
});
afterEach(async () => {
  await m.unmount();
  vi.useRealTimers();
  reset();
});
const page = { titles: { normalized: 'Thing' }, extract: 'More.', content_urls: { desktop: { page: 'https://en.wikipedia.org/wiki/Thing' } } };
const feed = (url: string) => {
  const kind = /onthisday\/(\w+)\//.exec(url)?.[1] ?? '';
  return { [kind]: [1500, 1700, 1900].map((year) => ({ year, text: `${kind} of ${year}`, pages: [page] })) };
};
const BOX = { w: 380, h: 258 };
const slider = () => m.container.querySelector('[role="slider"]') as HTMLElement;
const tick = (ms: number) =>
  run(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });

it('tells the day, and moves through the years by keyboard', async () => {
  const calls = network(feed);
  m = await show(Widget, { kind: 'events' }, BOX);
  await tick(1);
  expect(calls.map((c) => c.url)).toEqual(['https://api.wikimedia.org/feed/v1/wikipedia/en/onthisday/events/02/28']);
  await press(slider(), 'Home');
  expect(slider().getAttribute('aria-valuetext')).toBe('1500: Thing');
  expect(m.container.textContent).toContain('events of 1500');
  await press(slider(), 'ArrowRight');
  expect(m.container.textContent).toContain('events of 1700');
  await press(slider(), 'End');
  await press(slider(), 'ArrowRight');
  expect(m.container.textContent).toContain('events of 1900');
  expect(m.container.textContent).toContain('126 years ago');
  expect(m.container.textContent).toContain('CC BY-SA');
});
it('always brings another one', async () => {
  network(feed);
  m = await show(Widget, { kind: 'events' }, BOX);
  await tick(1);
  for (let i = 0; i < 8; i++) {
    const was = slider().getAttribute('aria-valuenow');
    await click(m.container.querySelector('[aria-label="Another one"]') as Element);
    expect(slider().getAttribute('aria-valuenow')).not.toBe(was);
  }
});
it('changes at midnight', async () => {
  const calls = network(feed);
  m = await show(Widget, { kind: 'events' }, BOX);
  await tick(31_000);
  expect(calls.at(-1)?.url).toMatch(/\/events\/03\/01$/);
});
it('asks for births only when they are wanted', async () => {
  const calls = network(feed);
  m = await show(Widget, { kind: 'events' }, BOX);
  await tick(1);
  await click([...m.container.querySelectorAll('button')].find((b) => b.textContent === 'Births') as Element);
  await tick(1);
  expect(calls).toHaveLength(2);
  expect(m.container.textContent).toContain('births of');
});
it('asks nothing in the gallery, and loads no picture', async () => {
  const calls = network(feed);
  m = await show(Widget, { kind: 'events' }, { ...BOX, preview: true });
  expect(calls).toHaveLength(0);
  expect(m.container.querySelector('img')).toBeNull();
  expect(m.container.textContent).toContain('1969');
});
it('says so when Wikipedia is silent', async () => {
  network(() => 503);
  m = await show(Widget, { kind: 'events' }, BOX);
  await tick(1);
  expect(m.container.textContent).toContain('didn’t answer');
});
