import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useAppearanceStore } from '@/store/useAppearanceStore';
import { useSettingsStore } from '@/store/useSettingsStore';
import { mount, run } from '@/test/render';
import { Clock } from './Clock';
import { GrindDayBar } from './GrindDayBar';
import { DEFAULT_LAYOUT, type HomeLayout, presetLayout, useHomeLayoutStore } from './layout';

let unmount: (() => Promise<void>) | null = null;
const show = async (el = createElement(Clock)) => {
  const m = await mount(el);
  unmount = m.unmount;
  return m.container;
};
const layout = (over: Partial<HomeLayout>) => useHomeLayoutStore.setState({ layout: { ...DEFAULT_LAYOUT, ...over } });
const frame = (c: HTMLElement) => c.querySelector<HTMLElement>('.home-clock');
const scaleOf = (c: HTMLElement) => frame(c)?.style.getPropertyValue('--clock-scale');

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2026, 10, 19, 22, 42, 17));
  useSettingsStore.setState({ clock: '24h' });
  useAppearanceStore.setState({ style: 'default' });
  useHomeLayoutStore.getState().resetLayout();
});
afterEach(async () => {
  await unmount?.();
  unmount = null;
  document.body.innerHTML = '';
  vi.useRealTimers();
  useSettingsStore.setState({ clock: 'auto' });
  useAppearanceStore.setState({ style: 'default' });
  useHomeLayoutStore.getState().resetLayout();
});

describe('every clock Home can show is drawn in the size frame', () => {
  const clocks: Array<[string, Partial<HomeLayout>, string]> = [
    ['digital', { clockStyle: 'digital' }, 'default'],
    ['digital with seconds', { clockStyle: 'digital', showSeconds: true }, 'default'],
    ['compact', { clockStyle: 'compact' }, 'default'],
    ['analog', { clockStyle: 'analog' }, 'default'],
    ['no clock (just the greeting and the date)', { clockStyle: 'none' }, 'default'],
    ['Dot Matrix digital', { clockStyle: 'digital' }, 'dotmatrix'],
    ['Dot Matrix analog', { clockStyle: 'analog', showSeconds: true }, 'dotmatrix'],
    ['Grind digital', { clockStyle: 'digital' }, 'grind'],
    ['Ultramarine analog', { clockStyle: 'analog' }, 'ultramarine'],
    ['Dusk compact', { clockStyle: 'compact' }, 'dusk'],
  ];

  for (const [name, over, style] of clocks) {
    it(`${name}: one frame, which holds the whole clock and its date line, and follows the size`, async () => {
      useAppearanceStore.setState({ style: style as never });
      layout(over);
      const c = await show();
      expect(c.querySelectorAll('.home-clock'), name).toHaveLength(1);
      const inner = c.querySelector('.home-clock > .home-clock-zoom');
      expect(inner, name).not.toBeNull();
      // the date line is inside the frame (it scales with the clock), and so is the clock itself
      expect(inner?.querySelector('[data-greeting]'), name).not.toBeNull();
      if (over.clockStyle !== 'none') expect(inner?.querySelector('h1, svg[role="img"]'), name).not.toBeNull();
      // Medium is exactly 1
      expect(frame(c)?.getAttribute('data-clock-size')).toBe('md');
      expect(scaleOf(c)).toBe('1');

      for (const [size, scale] of [
        ['sm', '0.75'],
        ['lg', '1.3'],
      ] as const) {
        await run(() => {
          useHomeLayoutStore.getState().setClockSize(size);
        });
        expect(frame(c)?.getAttribute('data-clock-size'), `${name} ${size}`).toBe(size);
        expect(scaleOf(c), `${name} ${size}`).toBe(scale);
      }
    });
  }

  it('the search box size does not move the clock', async () => {
    const c = await show();
    await run(() => {
      useHomeLayoutStore.getState().setSearchSize('lg');
    });
    expect(scaleOf(c)).toBe('1');
    expect(frame(c)?.getAttribute('data-clock-size')).toBe('md');
  });

  it('picking another layout leaves the clock at the size chosen', async () => {
    await run(() => {
      useHomeLayoutStore.getState().setClockSize('lg');
    });
    const c = await show();
    for (const p of ['minimal', 'zen', 'dashboard', 'focus', 'classic'] as const) {
      await run(() => {
        useHomeLayoutStore.getState().applyPreset(p);
      });
      expect(scaleOf(c), p).toBe('1.3');
    }
  });

  it('the clock markup the styles reach into is unchanged: the same h1, hooks and font-size classes as before sizes', async () => {
    const c = await show();
    const h1 = c.querySelector('h1[data-display]');
    expect(h1?.className).toContain('tabular flex items-baseline justify-center');
    expect(h1?.querySelector(':scope > span')?.className).toContain('text-[clamp(64px,11vw,112px)]'); // Grind's CSS finds the digits by this
    await unmount?.();
    layout({ clockStyle: 'compact' });
    const compact = await show();
    expect(compact.querySelector('h1 > span')?.className).toContain('text-[clamp(44px,7vw,64px)]');
  });
});

describe('Grind’s day bar belongs to the clock', () => {
  it('is drawn in its own frame at the clock’s size, and never below 90% (its labels are 10–12px at Medium)', async () => {
    useAppearanceStore.setState({ style: 'grind' });
    const c = await show(createElement(GrindDayBar));
    expect(c.querySelector('.home-clock [data-day-burn]')).not.toBeNull();
    expect(scaleOf(c)).toBe('1');
    for (const [size, scale] of [
      ['sm', '0.9'],
      ['lg', '1.3'],
      ['md', '1'],
    ] as const) {
      await run(() => {
        useHomeLayoutStore.getState().setClockSize(size);
      });
      expect(scaleOf(c), size).toBe(scale);
    }
  });

  it('draws nothing in any other style, and nothing with no clock', async () => {
    const c = await show(createElement(GrindDayBar));
    expect(c.querySelector('.home-clock')).toBeNull();
    useAppearanceStore.setState({ style: 'grind' });
    layout({ clockStyle: 'none' });
    await unmount?.();
    expect((await show(createElement(GrindDayBar))).querySelector('.home-clock')).toBeNull();
  });
});

describe('the classic layouts at each size still draw what the layout asks for', () => {
  it('Zen (analog, seconds) at every size keeps its seconds hand and its dial', async () => {
    useHomeLayoutStore.setState({ layout: presetLayout('zen') });
    for (const size of ['sm', 'md', 'lg'] as const) {
      await run(() => {
        useHomeLayoutStore.getState().setClockSize(size);
      });
      const c = await show();
      expect(c.querySelectorAll('svg [data-tick]'), size).toHaveLength(60);
      expect(c.querySelector('svg line.stroke-brand'), size).not.toBeNull();
      await unmount?.();
      unmount = null;
    }
  });
});
