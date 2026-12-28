import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { click, type Mounted, run, type as typeIn } from '@/test/render';
import { useKeysStore } from '../../keys';
import { POPULAR, priceText } from './logic';
import { network, reset, show } from './testing';
import Widget, { Settings } from './Widget';

let m: Mounted;
beforeEach(() => {
  localStorage.clear();
  useKeysStore.setState({ keys: {} });
});
afterEach(async () => {
  await m.unmount();
  vi.useRealTimers();
  useKeysStore.setState({ keys: {} });
  reset();
});
const CONFIG = { coins: POPULAR.slice(0, 2), currency: 'usd' };
const KEY = `CG-${'a'.repeat(24)}`;
const market = () => [{ id: 'bitcoin', current_price: 50_000, price_change_percentage_24h: -3, sparkline_in_7d: { price: [1, 2, 3] } }];

it('shows prices from one request, in the person’s order, with the credit', async () => {
  const calls = network(market);
  m = await show(Widget, CONFIG);
  expect(calls).toHaveLength(1);
  expect(new Headers(calls[0]?.init.headers).has('x-cg-demo-api-key')).toBe(false);
  const rows = [...m.container.querySelectorAll('li')].map((l) => l.textContent);
  expect(rows[0]).toContain(priceText(50_000, 'usd'));
  expect(rows[1]).toContain('No price');
  expect(m.container.textContent).toContain('Data by CoinGecko');
});
it('sends the key as a header and never stores it with the answer', async () => {
  useKeysStore.setState({ keys: { coingecko: KEY } });
  const calls = network(market);
  m = await show(Widget, CONFIG);
  expect(calls[0]?.url).not.toContain(KEY);
  expect(new Headers(calls[0]?.init.headers).get('x-cg-demo-api-key')).toBe(KEY);
  expect(localStorage.getItem('pact-widget-cache')).not.toContain(KEY);
});
it('says what is wrong', async () => {
  useKeysStore.setState({ keys: { coingecko: KEY } });
  network(() => 401);
  m = await show(Widget, CONFIG);
  expect(m.container.textContent).toContain('didn’t accept your key');
  await m.unmount();
  reset();
  useKeysStore.setState({ keys: {} });
  network(() => 429);
  m = await show(Widget, CONFIG);
  expect(m.container.textContent).toContain('short break');
  await m.unmount();
  m = await show(Widget, { coins: [], currency: 'usd' });
  expect(m.container.textContent).toContain('Choose coins');
});
it('leaves the symbol its room before it draws a line', async () => {
  network(market);
  m = await show(Widget, CONFIG, { w: 240, h: 150 }); // two rows of 208 × 40 at most
  expect(m.container.querySelector('svg[role=img]')).toBeNull();
  expect(m.container.textContent).toContain('BTC');
});
it('keeps the keyboard’s place in the list when a button has done its work', async () => {
  m = await show(Settings, CONFIG);
  const button = (l: string) => m.container.querySelector(`[aria-label="${l}"]`) as HTMLButtonElement;
  button('Move ETH up').focus();
  await click(button('Move ETH up'));
  expect(button('Move ETH up').disabled).toBe(false);
  button('Remove ETH').focus();
  await click(button('Remove ETH'));
  expect(document.activeElement).toBe(button('Remove BTC'));
});
it('asks nothing in the gallery', async () => {
  const calls = network(market);
  m = await show(Widget, { coins: POPULAR.slice(0, 3), currency: 'usd' }, { preview: true });
  expect(calls).toHaveLength(0);
  expect(m.container.querySelectorAll('svg[role=img]')).toHaveLength(3);
});
it('searches once the typing pauses, and adds what is picked', async () => {
  vi.useFakeTimers();
  const calls = network(() => ({ coins: [{ id: 'monero', symbol: 'xmr', name: 'Monero' }] }));
  m = await show(Settings, CONFIG);
  const field = m.container.querySelector('input') as HTMLInputElement;
  for (const t of ['mo', 'mon', 'mone']) await typeIn(field, t);
  expect(calls).toHaveLength(0);
  await run(async () => {
    await vi.advanceTimersByTimeAsync(600);
  });
  expect(calls.map((c) => c.url)).toEqual(['https://api.coingecko.com/api/v3/search?query=mone']);
  await click([...m.container.querySelectorAll('li button')].find((b) => b.textContent?.includes('Monero')) as Element);
  expect(m.container.querySelector('[aria-label="Remove XMR"]')).toBeTruthy();
  await click(m.container.querySelector('[aria-label="Move XMR up"]') as Element);
  expect([...m.container.querySelectorAll('li > span.font-medium')].slice(0, 3).map((x) => x.textContent)).toEqual(['BTC', 'XMR', 'ETH']);
});
