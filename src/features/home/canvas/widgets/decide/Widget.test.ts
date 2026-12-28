import { createElement, useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { click, mount, run, type } from '@/test/render';
import { useWidgetDataStore } from '../../data';
import { WidgetFrame } from '../../frame';
import { clean } from './logic';
import { DEFAULT_OPTIONS } from './options';
import Widget, { Settings } from './Widget';

const motion = vi.hoisted(() => ({ off: true }));
vi.mock('@/components/omnibox/useMotionOff', () => ({ useMotionOff: () => motion.off }));
const chance = vi.hoisted(() => ({ next: [] as number[] }));
vi.mock('@/lib/random', () => ({ randomInt: (max: number) => (chance.next.shift() ?? 0) % max }));

let unmount: (() => Promise<void>) | null = null;
let options: string[] = [];
function Host({ of, preview = false, start, w = 280 }: { of: typeof Widget | typeof Settings; preview?: boolean; start?: string[]; w?: number }) {
  const [config, set] = useState({ options: start ?? [...DEFAULT_OPTIONS] });
  options = config.options;
  return createElement(
    WidgetFrame.Provider,
    { value: { canvas: true, frame: 'card', title: true, preview, w, h: 330 } },
    createElement(of, { id: 'd1', config, setConfig: (p) => set((c) => ({ ...c, ...p })) }),
  );
}
const show = async (props: Partial<Parameters<typeof Host>[0]> = {}) => {
  const m = await mount(createElement(Host, { of: Widget, ...props }));
  unmount = m.unmount;
  return m.container;
};
const saved = () => clean(useWidgetDataStore.getState().data.d1);
const answer = (c: Element) => c.querySelector('[data-answer]')?.textContent;
const tab = (c: Element, name: string) =>
  [...c.querySelectorAll('[role=tab]')].find((t) => (t.getAttribute('aria-label') ?? t.textContent) === name) as Element;

beforeEach(() => {
  motion.off = true;
  chance.next = [];
  useWidgetDataStore.setState({ data: {} });
});
afterEach(async () => {
  await unmount?.();
  unmount = null;
  vi.useRealTimers();
});

describe('Decide for me', () => {
  it('shows the option that was drawn, says it, and remembers it', async () => {
    const c = await show();
    expect(answer(c)).toBe('Tap the wheel');
    chance.next = [3];
    await click(c.querySelector('[data-wheel]') as Element);
    expect(answer(c)).toBe('Salad');
    chance.next = [3];
    await click(c.querySelector('[data-wheel]') as Element);
    expect(saved().last.wheel).toEqual(['Salad', 'Salad']);
  });
  it('decides at the end of the spin, once, however often it is pressed', async () => {
    motion.off = false;
    vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'cancelAnimationFrame', 'performance', 'setTimeout', 'clearTimeout', 'Date'] });
    const c = await show();
    chance.next = [1];
    const wheel = c.querySelector('[data-wheel]') as Element;
    await click(wheel);
    await run(() => void vi.advanceTimersByTime(1000));
    await click(wheel);
    expect(saved().last.wheel).toEqual([]);
    await run(() => void vi.advanceTimersByTime(5000));
    expect(answer(c)).toBe('Sushi');
    expect(saved().last.wheel).toEqual(['Sushi']);
  });
  it('edits the options in place; with fewer than two it says what to do', async () => {
    const c = await show();
    await click(c.querySelector('[data-edit]') as Element);
    await type(c.querySelector('textarea') as HTMLTextAreaElement, 'Only one\n\n');
    expect(options).toEqual(['Only one']);
    expect(c.querySelector('textarea')?.value).toBe('Only one\n\n'); // what is being typed is left alone
    await click(c.querySelector('[data-edit]') as Element);
    expect(c.querySelector('[data-wheel]')).toBeNull();
    expect(c.textContent).toContain('at least two options');
  });
  it('throws the dice it was asked for and adds them up', async () => {
    const c = await show();
    await click(tab(c, 'Dice'));
    await click(c.querySelector('[aria-label="One die more"]') as Element);
    await click([...c.querySelectorAll('fieldset button')].find((b) => b.textContent === 'd20') as Element);
    chance.next = [19, 0, 9];
    await click(c.querySelector('[data-tray]') as Element);
    expect(answer(c)).toBe('31');
    expect(saved()).toMatchObject({ mode: 'dice', sides: 20, count: 3, last: { dice: ['31'] } });
  });
  it('does not show the last total for dice that are still rolling, or for others', async () => {
    const c = await show();
    await click(tab(c, 'Dice'));
    chance.next = [5, 5];
    await click(c.querySelector('[data-tray]') as Element);
    expect(answer(c)).toBe('12');
    await click(c.querySelector('[aria-label="One die more"]') as Element);
    expect(answer(c)).toBe('Tap to roll');
    await click(c.querySelector('[data-tray]') as Element);
    expect(answer(c)).toBe('3');
    motion.off = false;
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    await click(tab(c, 'Coin'));
    await click(tab(c, 'Dice'));
    await click(c.querySelector('[data-tray]') as Element);
    await run(() => void vi.advanceTimersByTime(3000));
    expect(answer(c)).toBe('3');
    await click(c.querySelector('[data-tray]') as Element);
    expect(answer(c)).toBe('Tap to roll');
  });
  it('a list changed in the middle of a spin puts the wheel and its pointer back to rest', async () => {
    motion.off = false;
    vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'cancelAnimationFrame', 'performance', 'setTimeout', 'clearTimeout', 'Date'] });
    const c = await show({ w: 700 }); // wide: the wheel stays beside the editor
    const [disc, flap] = [...c.querySelectorAll('[data-wheel] svg > g')] as [Element, Element];
    const rest = [disc.getAttribute('transform'), flap.getAttribute('transform')?.replace(/ rotate\(0\)/, '')];
    chance.next = [1];
    await click(c.querySelector('[data-wheel]') as Element);
    await run(() => void vi.advanceTimersByTime(700));
    expect(flap.getAttribute('transform')).toMatch(/rotate\(-/);
    await click(c.querySelector('[data-edit]') as Element);
    await type(c.querySelector('textarea') as HTMLTextAreaElement, 'Ada\nGrace\nEdsger');
    expect([disc.getAttribute('transform'), flap.getAttribute('transform')?.replace(/ rotate\(0\)/, '')]).toEqual(rest);
  });
  it('flips the coin', async () => {
    const c = await show();
    await click(tab(c, 'Coin'));
    chance.next = [1];
    await click(c.querySelector('[data-coin]') as Element);
    expect(answer(c)).toBe('Tails');
    expect(saved().last.coin).toEqual(['tails']);
  });
  it('saves nothing in the gallery', async () => {
    const c = await show({ preview: true });
    await click(c.querySelector('[data-wheel]') as Element);
    expect(useWidgetDataStore.getState().data).toEqual({});
  });
  it('its settings change the same list, by hand or from an idea', async () => {
    const c = await show({ of: Settings });
    await type(c.querySelector('textarea') as HTMLTextAreaElement, 'Ada\nGrace');
    expect(options).toEqual(['Ada', 'Grace']);
    await click([...c.querySelectorAll('button')].find((b) => b.textContent === 'Yes or no') as Element);
    expect(options).toEqual(['Yes', 'No']);
    expect(c.querySelector('textarea')?.value).toBe('Yes\nNo');
  });
});
