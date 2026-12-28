import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { Mounted } from '@/test/render';
import { useKeysStore } from '../../keys';
import { network, reset, show } from '../crypto/testing';
import { POPULAR, usd } from './logic';
import Widget from './Widget';

let m: Mounted;
const KEY = 'testkeytestkeytestkey';
const CONFIG = { symbols: POPULAR.slice(0, 2) };
const quote = { c: 200, d: 2, dp: 1, h: 202, l: 197, o: 198, pc: 198, t: 1_700_000_000 };
beforeEach(() => {
  localStorage.clear();
  useKeysStore.setState({ keys: { finnhub: KEY } });
});
afterEach(async () => {
  await m.unmount();
  vi.useRealTimers();
  useKeysStore.setState({ keys: {} });
  reset();
});

it('asks for a key first, and nothing else', async () => {
  useKeysStore.setState({ keys: {} });
  const calls = network(() => quote);
  m = await show(Widget, CONFIG);
  expect(m.container.textContent).toContain('Connect Finnhub');
  expect(calls).toHaveLength(0);
});
it('shows each quote with its day, and says prices may be delayed', async () => {
  const calls = network(() => quote);
  m = await show(Widget, CONFIG);
  expect(calls).toHaveLength(2);
  expect(m.container.textContent).toContain(usd(200));
  expect(m.container.querySelectorAll('[role=img][aria-label^="Today from"]')).toHaveLength(2);
  expect(m.container.textContent).toContain('Prices may be delayed');
  expect(localStorage.getItem('pact-widget-cache')).not.toContain(KEY);
});
it('lets one refused symbol not take the others with it', async () => {
  network((url) => (url.includes('MSFT') ? 403 : quote));
  m = await show(Widget, CONFIG);
  const rows = [...m.container.querySelectorAll('li')].map((l) => l.textContent);
  expect(rows[0]).toContain(usd(200));
  expect(rows[1]).toContain('No price');
});
it('keeps the last prices, and asks again soon, when a request is lost on the way', async () => {
  network(() => quote);
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-28T16:00:00Z'));
  m = await show(Widget, CONFIG);
  await m.unmount();
  vi.setSystemTime(new Date('2026-12-28T16:10:00Z'));
  network((url) => (url.includes('MSFT') ? 502 : quote));
  m = await show(Widget, CONFIG);
  expect(m.container.textContent).not.toContain('No price');
});
it('fetches the closing price after the bell', async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-28T20:58:00Z'));
  const calls = network(() => quote);
  m = await show(Widget, CONFIG);
  await m.unmount();
  vi.setSystemTime(new Date('2026-12-28T21:05:00Z'));
  m = await show(Widget, CONFIG);
  expect(calls).toHaveLength(4);
});
it('leads a bad key back to the settings, and takes a break when asked to', async () => {
  network(() => 401);
  m = await show(Widget, CONFIG);
  expect(m.container.textContent).toContain('Check the key');
  await m.unmount();
  reset();
  network((url) => (url.includes('MSFT') ? 429 : quote));
  m = await show(Widget, CONFIG);
  expect(m.container.textContent).toContain('short break');
});
it('shows a sample in the gallery without a key or a request', async () => {
  useKeysStore.setState({ keys: {} });
  const calls = network(() => quote);
  m = await show(Widget, { symbols: POPULAR.slice(0, 4) }, { preview: true });
  expect(calls).toHaveLength(0);
  expect(m.container.querySelectorAll('li')).toHaveLength(4);
  expect(m.container.textContent).not.toContain('No price');
});
