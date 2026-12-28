import { afterEach, beforeEach, expect, it } from 'vitest';
import { click, type Mounted, type as typeIn } from '@/test/render';
import { useWidgetDataStore } from '../../data';
import { network, reset, show } from '../crypto/testing';
import { money } from './logic';
import Widget, { Settings } from './Widget';

let m: Mounted;
beforeEach(() => {
  localStorage.clear();
  useWidgetDataStore.setState({ data: {} });
});
afterEach(async () => {
  await m.unmount();
  reset();
});
const CONFIG = { from: 'USD', to: ['EUR', 'GBP'] };
const RATES: Record<string, Record<string, number>> = { USD: { EUR: 0.5, GBP: 0.25 }, GBP: { EUR: 2, USD: 4 } };
const answer = (url: string) => {
  const from = /base=([A-Z]{3})/.exec(url)?.[1] ?? '';
  return url.includes('latest')
    ? { amount: 1, base: from, date: '2026-12-24', rates: RATES[from] }
    : { rates: { '2026-12-01': { EUR: 1 }, '2026-12-02': { EUR: 2 } } };
};

it('converts, remembers the amount and turns round', async () => {
  const calls = network(answer);
  m = await show(Widget, CONFIG);
  expect(m.container.textContent).toContain(money(50, 'EUR'));
  await typeIn(m.container.querySelector('input') as HTMLInputElement, '2*100');
  expect(m.container.textContent).toContain(money(100, 'EUR'));
  expect(useWidgetDataStore.getState().data.t1).toEqual({ amount: '2*100' });
  await click(m.container.querySelectorAll('li button')[1] as Element);
  expect(m.container.textContent).toContain(money(800, 'USD'));
  expect(calls.filter((c) => c.url.includes('latest'))).toHaveLength(2);
});
it('asks for the history only when there is room', async () => {
  const small = network(answer);
  m = await show(Widget, CONFIG, { w: 184, h: 150 });
  expect(small.some((c) => c.url.includes('symbols='))).toBe(false);
  await m.unmount();
  reset();
  const big = network(answer);
  m = await show(Widget, CONFIG, { w: 548, h: 366 });
  expect(big.filter((c) => c.url.includes('symbols=EUR'))).toHaveLength(1);
  expect(m.container.querySelector('svg[role=img]')).toBeTruthy();
});
it('says so when the service is down, while it waits, and when nothing is chosen', async () => {
  network(() => 500);
  m = await show(Widget, CONFIG);
  expect(m.container.textContent).toContain('didn’t answer');
  await m.unmount();
  reset();
  network(() => new Promise(() => {}));
  m = await show(Widget, CONFIG);
  expect(m.container.querySelector('[aria-label="Loading"]')).toBeTruthy();
  await m.unmount();
  m = await show(Widget, { from: 'USD', to: ['USD'] });
  expect(m.container.textContent).toContain('Choose currencies');
});
it('asks and saves nothing in the gallery', async () => {
  const calls = network(answer);
  m = await show(Widget, CONFIG, { preview: true, w: 548, h: 366 });
  await typeIn(m.container.querySelector('input') as HTMLInputElement, '7');
  expect(calls).toHaveLength(0);
  expect(useWidgetDataStore.getState().data).toEqual({});
});
it('adds and removes currencies in the settings', async () => {
  m = await show(Settings, CONFIG);
  await typeIn(m.container.querySelector('[aria-label="Find a currency"]') as HTMLInputElement, 'JPY');
  await click([...m.container.querySelectorAll('li button')].find((b) => b.textContent?.startsWith('JPY')) as Element);
  expect(m.container.querySelector('[aria-label="Remove JPY"]')).toBeTruthy();
  await click(m.container.querySelector('[aria-label="Remove EUR"]') as Element);
  expect(m.container.querySelector('[aria-label="Remove EUR"]')).toBeNull();
});
