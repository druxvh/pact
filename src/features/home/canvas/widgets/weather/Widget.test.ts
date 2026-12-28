import { createElement, useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useSettingsStore } from '@/store/useSettingsStore';
import { click, mount, press, run, type } from '@/test/render';
import { useEditor } from '../../editor';
import { WidgetFrame, type WidgetPlace } from '../../frame';
import { useKeysStore } from '../../keys';
import type { Config } from '../../model';
import { resetRemote, writeCache } from '../../remote';
import { demoWeather, type Weather } from './logic';
import { meta } from './meta';
import Widget, { Settings } from './Widget';

const NOW = Date.parse('2026-03-10T14:20:00Z');
const LISBON = { name: 'Lisbon', admin: 'Lisbon District', country: 'Portugal', lat: 38.73, lon: -9.15, tz: 'Europe/Lisbon' };
const CACHE = 'weather:om:38.73,-9.15,Europe/Lisbon';
const PLACE: WidgetPlace = { canvas: true, frame: 'card', title: true, preview: false, w: 700, h: 480 };

let unmount: (() => Promise<void>) | null = null;
type Shown = { config: Config; place: Partial<WidgetPlace>; el: typeof Widget };
/** Keeps the settings, as the canvas does. */
let resize: (over: Partial<WidgetPlace>) => void = () => {};
function Host({ config, place: first, el }: Shown) {
  const [c, set] = useState(config);
  const [place, setPlace] = useState(first);
  resize = setPlace;
  const widget = createElement(el, { id: 'w1', config: c as never, setConfig: (p) => set((o) => ({ ...o, ...p }) as Config) });
  return createElement(WidgetFrame.Provider, { value: { ...PLACE, ...place } }, widget);
}
const show = async (config: Config, place: Partial<WidgetPlace> = {}, el: typeof Widget = Widget) => {
  const m = await mount(createElement(Host, { config, place, el }));
  unmount = m.unmount;
  return m.container;
};
const flush = (ms = 0) => run(async () => void (await vi.advanceTimersByTimeAsync(ms)));
const fetcher = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>();
const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status, headers: { 'content-type': 'application/json' } });
const meteo = (w: Weather) => ({
  current: { temperature_2m: 17.6, apparent_temperature: 16, relative_humidity_2m: 50, is_day: 1, weather_code: 61, wind_speed_10m: 10 },
  hourly: {
    time: w.hours.map((p) => p.t / 1000),
    temperature_2m: w.hours.map((p) => p.c),
    weather_code: w.hours.map((p) => p.k),
    precipitation_probability: w.hours.map((p) => p.r),
    is_day: w.hours.map((p) => Number(p.day)),
  },
  daily: {
    time: w.days.map((d) => d.t / 1000 - 43_200),
    temperature_2m_max: w.days.map((d) => d.hi),
    temperature_2m_min: w.days.map((d) => d.lo),
    weather_code: w.days.map((d) => d.k),
    precipitation_probability_max: w.days.map((d) => d.r),
  },
});

beforeEach(() => {
  vi.useFakeTimers({ now: NOW });
  vi.stubGlobal('fetch', fetcher);
  fetcher.mockImplementation(async (url) => (url.includes('air-quality') ? json({ current: { european_aqi: 12 } }) : json(meteo(demoWeather(NOW)))));
  localStorage.removeItem('pact-widget-cache');
  resetRemote();
  useSettingsStore.setState({ clock: '24h' });
  useKeysStore.setState({ keys: {} });
});
afterEach(async () => {
  await unmount?.();
  unmount = null;
  document.body.innerHTML = '';
  vi.unstubAllGlobals();
  vi.useRealTimers();
  useKeysStore.setState({ keys: {} });
  useEditor.setState({ open: false, selected: null, settings: false });
});

describe('states', () => {
  it('without a place: asks for one, and nobody else for anything', async () => {
    const c = await show({ place: null, unit: 'c' });
    expect(c.textContent).toContain('Choose a place');
    expect(fetcher).not.toHaveBeenCalled();
  });
  it('waits, then shows the answer in the person’s unit', async () => {
    let answer = (_: Response) => {};
    fetcher.mockImplementation((url) => (url.includes('air-quality') ? Promise.resolve(json({})) : new Promise((r) => (answer = r))));
    const c = await show({ place: LISBON, unit: 'f' });
    expect(c.querySelector('[role=status]')).not.toBeNull();
    await run(() => answer(json(meteo(demoWeather(NOW)))));
    await flush();
    expect(c.querySelector('[data-display]')?.textContent).toBe('64°');
    expect(c.textContent).toContain('Light rain');
    expect(c.querySelector('.wx-sky')?.getAttribute('data-kind')).toBe('rain');
    expect(c.textContent).toContain('Open-Meteo');
  });
  it('a fresh answer on the device is used without asking', async () => {
    writeCache(CACHE, demoWeather(NOW), NOW - 60_000);
    const c = await show({ place: LISBON, unit: 'c' });
    expect(c.querySelectorAll('[aria-label="The next days"] button')).toHaveLength(7);
    expect(fetcher).not.toHaveBeenCalled();
  });
  it('a service that fails: says so and offers another try', async () => {
    fetcher.mockImplementation(async () => json({}, 500));
    const c = await show({ place: LISBON, unit: 'c' });
    await flush();
    expect(c.textContent).toContain('didn’t answer');
    expect(c.textContent).toContain('Try again');
  });
  it('offline with an old answer: shows it and how old it is', async () => {
    writeCache(CACHE, demoWeather(NOW), NOW - 3 * 3_600_000);
    fetcher.mockRejectedValue(new TypeError('offline'));
    const c = await show({ place: LISBON, unit: 'c' });
    await flush();
    expect(c.querySelector('[data-display]')).not.toBeNull();
    expect(c.textContent).toMatch(/From /);
  });
  it('a refused key leads to the key, and the key goes to OpenWeather alone', async () => {
    useKeysStore.setState({ keys: { openweather: 'a'.repeat(32) } });
    fetcher.mockImplementation(async () => json({}, 401));
    const c = await show({ place: LISBON, unit: 'c' });
    await flush();
    expect(c.textContent).toContain('Check the key');
    expect(fetcher.mock.calls.every(([u]) => new URL(u).host === 'api.openweathermap.org')).toBe(true);
    expect(localStorage.getItem('pact-widget-cache') ?? '').not.toContain('aaaa');
  });
  it('in the gallery: sample weather, no question to anybody, nothing to focus in the drawing', async () => {
    const c = await show({ place: null, unit: 'c' }, { preview: true });
    await flush(120_000);
    expect(c.textContent).toContain('Lisbon');
    expect(c.querySelector('[role=slider]')?.getAttribute('tabindex')).toBe('-1');
    expect(fetcher).not.toHaveBeenCalled();
    expect(localStorage.getItem('pact-widget-cache')).toBeNull();
  });
});

describe('looking around', () => {
  beforeEach(() => writeCache(CACHE, demoWeather(NOW), NOW));
  it('along the hours with the keyboard, and back', async () => {
    const c = await show({ place: LISBON, unit: 'c' });
    const s = c.querySelector('[role=slider]') as HTMLElement;
    const before = c.textContent;
    await press(s, 'ArrowRight');
    await press(s, 'ArrowRight');
    expect(s.getAttribute('aria-valuenow')).toBe('2');
    expect(s.getAttribute('aria-valuetext')).toMatch(/^16:00, \d+°, .+ chance of rain$/);
    expect(c.textContent).toContain('% rain');
    await press(s, 'Escape');
    expect(c.textContent).toBe(before);
  });
  it('a day shows its own hours; pressed again, the present', async () => {
    const c = await show({ place: LISBON, unit: 'c' });
    const day = () => c.querySelectorAll<HTMLButtonElement>('[aria-label="The next days"] button')[2] as HTMLButtonElement;
    await click(day());
    expect(day().getAttribute('aria-pressed')).toBe('true');
    expect(c.querySelector('[role=slider]')?.getAttribute('aria-valuemax')).toBe('23');
    expect(c.querySelector('[data-display]')?.textContent).toBe('18°');
    await click(day());
    expect(day().getAttribute('aria-pressed')).toBe('false');
  });
});

describe('looking around, when something changes meanwhile', () => {
  beforeEach(() => writeCache(CACHE, demoWeather(NOW), NOW));
  it('a widget made narrower while its last hour is looked at shows its new last hour, and does not crash', async () => {
    const c = await show({ place: LISBON, unit: 'c' });
    const s = () => c.querySelector('[role=slider]') as HTMLElement;
    await press(s(), 'End');
    const last = Number(s().getAttribute('aria-valuenow'));
    await run(() => resize({ w: 560 }));
    expect(Number(s().getAttribute('aria-valuemax'))).toBeLessThan(last);
    expect(s().getAttribute('aria-valuenow')).toBe(s().getAttribute('aria-valuemax'));
  });
  it('without its curve it is back to the present', async () => {
    const c = await show({ place: LISBON, unit: 'c' }, { w: 240 });
    const number = () => c.querySelector('[data-display]')?.textContent;
    const now = number();
    await press(c.querySelector('[role=slider]') as Element, 'End');
    expect(number()).not.toBe(now);
    await run(() => resize({ w: 240, h: 130 }));
    expect(c.querySelector('[role=slider]')).toBeNull();
    expect(number()).toBe(now);
  });
  it('leaves the browser’s own shortcuts alone', async () => {
    const c = await show({ place: LISBON, unit: 'c' });
    const s = c.querySelector('[role=slider]') as HTMLElement;
    for (const mod of ['altKey', 'metaKey', 'ctrlKey']) {
      const e = new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true, cancelable: true, [mod]: true });
      await run(() => void s.dispatchEvent(e));
      expect(e.defaultPrevented, mod).toBe(false);
    }
  });
  it('calls snow snow', async () => {
    const w = demoWeather(NOW);
    writeCache(CACHE, { ...w, hours: w.hours.map((p) => ({ ...p, k: 73, r: 80 })), days: w.days.map((d) => ({ ...d, k: 73 })) }, NOW);
    const c = await show({ place: LISBON, unit: 'c' });
    await press(c.querySelector('[role=slider]') as Element, 'ArrowRight');
    expect(c.textContent).toContain('80% snow');
    expect(c.querySelector('[role=slider]')?.getAttribute('aria-valuetext')).toContain('80% chance of snow');
    expect(c.querySelector('[aria-label="The next days"] button')?.getAttribute('aria-label')).toContain('chance of snow');
  });
});

describe('choosing a place', () => {
  const FOUND = {
    results: [
      { name: 'Lisbon', latitude: 38.725, longitude: -9.1498, timezone: 'Europe/Lisbon', country: 'Portugal', admin1: 'Lisbon District' },
      { name: 'Lisbon', latitude: 40.77, longitude: -80.77, timezone: 'America/New_York', country: 'United States', admin1: 'Ohio' },
    ],
  };
  it('waits for a pause in the typing, asks once, and takes the picked one', async () => {
    fetcher.mockImplementation(async () => json(FOUND));
    const c = await show({ place: null, unit: 'c' }, {}, Settings as typeof Widget);
    const input = c.querySelector('input') as HTMLInputElement;
    for (const q of ['L', 'Li', 'Lis']) {
      await type(input, q);
      await flush(100);
    }
    expect(fetcher).not.toHaveBeenCalled();
    await flush(400);
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(fetcher.mock.calls[0]?.[0]).toContain('name=Lis&');
    await press(input, 'ArrowDown');
    expect(c.querySelector('[aria-selected=true]')?.textContent).toContain('Ohio');
    await press(input, 'Enter');
    expect(c.textContent).toContain('Ohio, United States');
    expect(c.querySelector('input')).toBeNull();
    expect(c.textContent).toContain('Open-Meteo.com');
    await click(c.querySelector('[aria-label="Remove the place"]') as Element);
    expect(c.querySelector('input')).not.toBeNull();
  });
  it('keys that belong to an input method pick nothing', async () => {
    fetcher.mockImplementation(async () => json(FOUND));
    const c = await show({ place: null, unit: 'c' }, {}, Settings as typeof Widget);
    const input = c.querySelector('input') as HTMLInputElement;
    await type(input, 'リスボン');
    await flush(400);
    expect(c.querySelectorAll('[role=option]')).toHaveLength(2);
    await press(input, 'Enter', { isComposing: true });
    expect(c.querySelector('input')).toBe(input);
    await press(input, 'Escape', { isComposing: true });
    expect(input.value).toBe('リスボン');
  });
  it('two places of one name a stone’s throw apart are two lines, and both go', async () => {
    const twin = { ...FOUND.results[0], latitude: 38.7251, admin1: 'Other' };
    fetcher.mockImplementation(async (url) => json({ results: url.includes('Lis') ? [FOUND.results[0], twin, twin] : [FOUND.results[1]] }));
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    const c = await show({ place: null, unit: 'c' }, {}, Settings as typeof Widget);
    await type(c.querySelector('input') as HTMLInputElement, 'Lis');
    await flush(400);
    expect(c.querySelectorAll('[role=option]')).toHaveLength(3);
    expect(errors).not.toHaveBeenCalled();
    errors.mockRestore();
  });
  it('the keyboard stays in the settings after picking and removing', async () => {
    fetcher.mockImplementation(async () => json(FOUND));
    const c = await show({ place: null, unit: 'c' }, {}, Settings as typeof Widget);
    const input = c.querySelector('input') as HTMLInputElement;
    expect(document.activeElement).toBe(document.body); // nothing takes focus by itself
    input.focus();
    await type(input, 'Lisbon');
    await flush(400);
    await press(input, 'Enter');
    await flush(50);
    expect(document.activeElement?.textContent).toBe('Change');
    const remove = c.querySelector('[aria-label="Remove the place"]') as HTMLElement;
    remove.focus();
    await click(remove);
    await flush(50);
    expect(document.activeElement).toBe(c.querySelector('input'));
  });
  it('an answer to an older question never shows', async () => {
    const wait: Array<(r: Response) => void> = [];
    const signals: Array<AbortSignal | null | undefined> = [];
    fetcher.mockImplementation((_, init) => {
      signals.push(init?.signal);
      return new Promise((r) => wait.push(r));
    });
    const c = await show({ place: null, unit: 'c' }, {}, Settings as typeof Widget);
    const input = c.querySelector('input') as HTMLInputElement;
    await type(input, 'Lisbon');
    await flush(400);
    await type(input, 'Oslo');
    await flush(400);
    expect(signals[0]?.aborted).toBe(true);
    await run(() => wait[1]?.(json({ results: [] })));
    await run(() => wait[0]?.(json(FOUND)));
    await flush();
    expect(c.querySelector('[role=option]')).toBeNull();
    expect(c.textContent).toContain('Nothing found for “Oslo”');
  });
});

it('the settings start empty and survive junk', () => {
  const place = meta.fields.find((f) => f.key === 'place');
  expect(place?.type === 'custom' && place.parse({ name: 'x' })).toBeUndefined();
  expect(place?.type === 'custom' && place.parse(LISBON)).toEqual(LISBON);
});
