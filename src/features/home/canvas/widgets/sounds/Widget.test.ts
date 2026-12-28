import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { click, mount, run } from '@/test/render';
import { useWidgetDataStore } from '../../data';
import { WidgetFrame } from '../../frame';
import type { Engine } from './engine';
import { clean } from './logic';
import { setEngine, useMixer } from './mixer';
import Widget from './Widget';

vi.mock('@/components/omnibox/useMotionOff', () => ({ useMotionOff: () => true }));

const engine = { play: vi.fn(async () => true), pause: vi.fn(), set: vi.fn(), bands: (n: number) => Array(n).fill(0) };
const cleanup: Array<() => Promise<void>> = [];
const show = async (id = 's1', preview = false) => {
  const m = await mount(
    createElement(
      WidgetFrame.Provider,
      { value: { canvas: true, frame: 'card', title: true, preview, w: 352, h: 204 } },
      createElement(Widget, { id, config: {}, setConfig: () => {} }),
    ),
  );
  cleanup.push(m.unmount);
  return m;
};
const playOf = (c: Element) => c.querySelector('[data-play]') as Element;
const tile = (c: Element, name: string) => c.querySelector(`[data-level="${name}"]`) as HTMLElement;
const tap = (el: Element, dx = 0) =>
  run(() => {
    const at = (type: string, x: number) => el.dispatchEvent(new PointerEvent(type, { bubbles: true, button: 0, clientX: x, clientY: 5, pointerId: 1 }));
    at('pointerdown', 10);
    if (dx) at('pointermove', 10 + dx);
    at('pointerup', 10 + dx);
  });
const saved = (id = 's1') => clean(useWidgetDataStore.getState().data[id]);

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
  vi.setSystemTime(new Date(2026, 11, 28, 9));
  engine.play.mockResolvedValue(true);
  setEngine(engine as unknown as Engine);
  useWidgetDataStore.setState({ data: {} });
});
afterEach(async () => {
  for (const u of cleanup.splice(0)) await u();
  setEngine(null);
  vi.useRealTimers();
});

describe('Background sounds', () => {
  it('is silent until it is asked, plays, pauses, and stops when it leaves', async () => {
    const { container: c } = await show();
    expect(engine.play).not.toHaveBeenCalled();
    await click(playOf(c));
    expect(engine.play).toHaveBeenCalledWith(clean(null).levels, 70);
    expect(c.querySelector('[data-status]')?.textContent).toBe('Playing');
    await click(playOf(c));
    expect(engine.pause).toHaveBeenCalledTimes(1);
    await click(playOf(c));
    await cleanup.pop()?.();
    expect(engine.pause).toHaveBeenCalledTimes(2);
    expect(useMixer.getState().owner).toBeNull();
  });
  it('a tap on a silent sound switches it on and starts; a drag sets its level without starting', async () => {
    useWidgetDataStore.setState({ data: { s1: { levels: {} } } });
    const { container: c } = await show();
    expect(c.querySelector('[data-status]')?.textContent).toBe('Tap a sound to start');
    vi.spyOn(tile(c, 'Wind'), 'getBoundingClientRect').mockReturnValue({ width: 100 } as DOMRect);
    await tap(tile(c, 'Wind'), 30);
    expect(saved().levels.wind).toBe(30);
    expect(engine.play).not.toHaveBeenCalled();
    await tap(tile(c, 'Rain'));
    expect(saved().levels.rain).toBe(60);
    expect(engine.play).toHaveBeenCalledTimes(1);
    // the last sound off: the machine rests
    await tap(tile(c, 'Rain'));
    await tap(tile(c, 'Wind'));
    expect(useMixer.getState().owner).toBeNull();
  });
  it('two fingers on two sounds at once: neither undoes the other', async () => {
    useWidgetDataStore.setState({ data: { s1: { levels: {} } } });
    const { container: c } = await show();
    for (const name of ['Wind', 'Fire']) vi.spyOn(tile(c, name), 'getBoundingClientRect').mockReturnValue({ width: 100 } as DOMRect);
    await run(() => {
      const at = (type: string, name: string, x: number, pointerId: number) =>
        tile(c, name).dispatchEvent(new PointerEvent(type, { bubbles: true, button: 0, clientX: x, clientY: 5, pointerId }));
      at('pointerdown', 'Wind', 10, 1);
      at('pointerdown', 'Fire', 10, 2);
      at('pointermove', 'Wind', 40, 1);
      at('pointermove', 'Fire', 60, 2);
    });
    expect(saved().levels).toMatchObject({ wind: 30, fire: 50 });
  });
  it('works from the keyboard', async () => {
    const { container: c } = await show();
    const input = tile(c, 'Waves').querySelector('input') as HTMLInputElement;
    expect(input.getAttribute('aria-valuetext')).toBe('Off');
    await run(() => {
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    });
    expect(saved().levels.waves).toBe(60);
    expect(input.getAttribute('aria-valuetext')).toBe('60%');
  });
  it('only one plays: the second takes over', async () => {
    const a = (await show('s1')).container;
    const b = (await show('s2')).container;
    await click(playOf(a));
    await click(playOf(b));
    expect(playOf(a).getAttribute('aria-pressed')).toBe('false');
    expect(playOf(b).getAttribute('aria-pressed')).toBe('true');
    // the first one leaving does not silence the second
    engine.pause.mockClear();
    await cleanup.shift()?.();
    expect(engine.pause).not.toHaveBeenCalled();
  });
  it('stops by itself after the time that was chosen, by the clock', async () => {
    useWidgetDataStore.setState({ data: { s1: { stop: 15 } } });
    const { container: c } = await show();
    await click(playOf(c));
    expect(c.querySelector('[data-status]')?.textContent).toBe('15 min left');
    await run(() => void vi.advanceTimersByTime(14 * 60_000));
    expect(useMixer.getState().owner).toBe('s1');
    await run(() => void vi.advanceTimersByTime(61_000));
    expect(useMixer.getState().owner).toBeNull();
    expect(engine.pause).toHaveBeenCalledWith(6);
  });
  it('says so when the browser keeps it quiet', async () => {
    engine.play.mockResolvedValue(false);
    const { container: c } = await show();
    await click(playOf(c));
    expect(playOf(c).getAttribute('aria-pressed')).toBe('false');
    expect(c.querySelector('[data-status]')?.textContent).toContain('Try again');
  });
  it('makes no sound and saves nothing in the gallery', async () => {
    const { container: c } = await show('s1', true);
    await click(playOf(c));
    await tap(tile(c, 'Waves'));
    expect(engine.play).not.toHaveBeenCalled();
    expect(useWidgetDataStore.getState().data).toEqual({});
  });
});
