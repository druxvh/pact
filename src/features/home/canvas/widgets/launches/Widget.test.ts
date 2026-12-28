import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useSettingsStore } from '@/store/useSettingsStore';
import { click, mount, run } from '@/test/render';
import { WidgetFrame, type WidgetPlace } from '../../frame';
import { resetRemote, writeCache } from '../../remote';
import { demoLaunches, type Launch } from './logic';
import Widget from './Widget';

const NOW = Date.parse('2026-12-28T08:00:00Z');
const PLACE: WidgetPlace = { canvas: true, frame: 'card', title: true, preview: false, w: 680, h: 340 };
let unmount: (() => Promise<void>) | null = null;
const show = async (over: Partial<WidgetPlace> = {}) => {
  const m = await mount(
    createElement(WidgetFrame.Provider, { value: { ...PLACE, ...over } }, createElement(Widget, { id: 'w1', config: {}, setConfig: () => {} })),
  );
  unmount = m.unmount;
  return m.container;
};
const fetcher = vi.fn<(url: string) => Promise<Response>>();
const flush = (ms = 0) => run(async () => void (await vi.advanceTimersByTimeAsync(ms)));
const digits = (c: HTMLElement) => [...c.querySelectorAll('p[data-display]')].map((e) => e.textContent).join(':');
const RAW = {
  id: 'a',
  name: 'Vega-C | IRIDE 1',
  status: { id: 5 },
  net: '2026-12-28T09:00:00Z',
  net_precision: { id: 1 },
  vid_urls: [{ url: 'https://www.youtube.com/watch?v=x' }],
};

beforeEach(() => {
  vi.useFakeTimers({ now: NOW });
  vi.stubGlobal('fetch', fetcher);
  localStorage.removeItem('pact-widget-cache');
  resetRemote();
  useSettingsStore.setState({ clock: '24h' });
});
afterEach(async () => {
  await unmount?.();
  unmount = null;
  document.body.innerHTML = '';
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('states', () => {
  it('waits, then shows the launch, its state in words and a safe link', async () => {
    let answer = (_: Response) => {};
    fetcher.mockImplementation(() => new Promise((r) => (answer = r)));
    const c = await show();
    expect(c.querySelector('[role=status]')).not.toBeNull();
    await run(() => answer(new Response(JSON.stringify({ results: [RAW] }))));
    await flush();
    expect(c.textContent).toContain('IRIDE 1');
    expect(c.textContent).toContain('On hold');
    expect(digits(c)).toBe('01:00:00');
    const a = c.querySelector('a') as HTMLAnchorElement;
    expect([a.href, a.target, a.rel]).toEqual(['https://www.youtube.com/watch?v=x', '_blank', 'noreferrer noopener']);
    // an hour's worth of new tabs costs one question
    await unmount?.();
    await show();
    await flush(50 * 60_000);
    expect(fetcher).toHaveBeenCalledTimes(1);
  });
  it('asked too often: says it waits; nothing planned: says that', async () => {
    fetcher.mockImplementation(async () => new Response('{}', { status: 429 }));
    const c = await show();
    await flush();
    expect(c.textContent).toContain('short break');
    await unmount?.();
    writeCache('launches:next', [], NOW);
    expect((await show()).textContent).toContain('No launches are planned');
  });
  it('in the gallery: sample launches that stand still, no requests', async () => {
    const c = await show({ preview: true });
    const before = digits(c);
    await flush(5000);
    expect(digits(c)).toBe(before);
    expect(fetcher).not.toHaveBeenCalled();
  });
});

describe('counting', () => {
  beforeEach(() => writeCache('launches:next', demoLaunches(NOW), NOW));
  it('ticks, sleeps while the page is hidden, and is right when it is back', async () => {
    const c = await show();
    expect(digits(c)).toBe('02:36:08');
    await flush(3010); // (a tick comes a few ms into its second)
    expect(digits(c)).toBe('02:36:05');
    const hidden = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    await flush(60_000);
    const frozen = digits(c);
    await flush(60_000);
    expect(digits(c)).toBe(frozen);
    hidden.mockRestore();
    await run(() => void document.dispatchEvent(new Event('visibilitychange')));
    expect(digits(c)).toBe('02:34:05');
  });
  it('after the moment: up, on a flame', async () => {
    const [first] = demoLaunches(NOW) as [Launch];
    vi.setSystemTime(first.t + 65_000);
    writeCache('launches:next', demoLaunches(NOW), first.t);
    const c = await show();
    expect(digits(c)).toBe('+00:01:05');
    expect(c.textContent).toContain('Lift-off time reached');
    expect(c.querySelector('.rocket-flying')).not.toBeNull();
  });
  it('another launch from the list takes the stage; a rough date is not counted to the second', async () => {
    const c = await show();
    const row = (name: string) => [...c.querySelectorAll('li button')].find((b) => b.textContent?.includes(name)) as Element;
    await click(row('Night Owl'));
    expect(c.querySelector('[role=img]')?.getAttribute('aria-label')).toBe('Lift-off in 1 day, 5 hours');
    await click(row('Kite 7'));
    expect(c.querySelector('p[data-display]')).toBeNull();
    await click(row('Dawn Relay 4'));
    expect(digits(c)).toBe('02:36:08');
  });
});

describe('the list', () => {
  const [a, b, d] = demoLaunches(NOW) as [Launch, Launch, Launch];
  const rows = (c: HTMLElement) => [...c.querySelectorAll<HTMLButtonElement>('li button')];
  it('says in words what the dot says in colour', async () => {
    writeCache('launches:next', [a, { ...b, state: 'hold' }, { ...d, sure: 'exact' }], NOW);
    const c = await show();
    expect(rows(c)[0]?.textContent).toContain('On hold');
    expect(rows(c)[1]?.textContent).toContain('To be confirmed');
  });
  it('the keyboard keeps its place when a launch is picked', async () => {
    writeCache('launches:next', demoLaunches(NOW), NOW);
    const c = await show();
    const row = rows(c)[1] as HTMLButtonElement;
    row.focus();
    await click(row);
    expect(document.activeElement).toBe(rows(c)[1]);
  });
  it('an old list whose launches have all flown is not "nothing planned"', async () => {
    fetcher.mockRejectedValue(new TypeError('down'));
    writeCache('launches:next', [a], NOW - 40 * 86_400_000);
    vi.setSystemTime(a.t + 86_400_000);
    const c = await show();
    await flush();
    expect(c.textContent).not.toContain('No launches are planned');
    expect(c.textContent).toContain('have flown');
  });
});
