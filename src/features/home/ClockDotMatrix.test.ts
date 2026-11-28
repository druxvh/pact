import { MotionConfig } from 'motion/react';
import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { THEME_STYLE_IDS } from '@/lib/appearance/themeStyle';
import { useAppearanceStore } from '@/store/useAppearanceStore';
import { useSettingsStore } from '@/store/useSettingsStore';
import { mount, run } from '@/test/render';
import { Clock } from './Clock';
import { DEFAULT_LAYOUT, type HomeLayout, presetLayout, useHomeLayoutStore } from './layout';

let unmount: (() => Promise<void>) | null = null;
const show = async () => {
  const m = await mount(createElement(Clock));
  unmount = m.unmount;
  return m.container;
};
const layout = (over: Partial<HomeLayout>) => useHomeLayoutStore.setState({ layout: { ...DEFAULT_LAYOUT, ...over } });
const dial = (c: HTMLElement) => c.querySelector('[data-dotclock]');
const readout = (c: HTMLElement) => c.querySelector('[data-dotclock-readout]');
/** The weekday as the date line writes it, whatever language the machine runs in. */
const weekday = new Intl.DateTimeFormat(undefined, { weekday: 'long' }).format(new Date(2026, 10, 19));

beforeEach(() => {
  // a fixed moment, 22:42:17 on a Thursday; only Date is faked so React's timers keep working
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2026, 10, 19, 22, 42, 17));
  useAppearanceStore.setState({ style: 'dotmatrix' });
  useSettingsStore.setState({ clock: '24h' });
  layout({});
});
afterEach(async () => {
  await unmount?.();
  unmount = null;
  document.body.innerHTML = '';
  vi.useRealTimers();
  useAppearanceStore.setState({ style: 'default' });
  useSettingsStore.setState({ clock: 'auto' });
  useHomeLayoutStore.setState({ layout: presetLayout('classic') });
});

describe('Home’s clock in the Dot Matrix style', () => {
  it('is the wall clock for the digital clock: the dial, the digits under it, the date line, and the time as the page heading', async () => {
    const c = await show();
    expect(dial(c)).not.toBeNull();
    expect(readout(c)?.textContent).toBe('22:42');
    expect(c.querySelector('h1.sr-only')?.textContent).toBe('22:42');
    expect(dial(c)?.getAttribute('aria-hidden')).toBe('true'); // the heading says the time; the dial and digits are pictures of it
    expect(c.querySelector('[data-greeting]')?.textContent).toContain(weekday);
    // seconds are off in Classic: the 12 marker is the red dot and nothing ticks
    expect(c.querySelector('[data-layer="comet"]')).toBeNull();
    expect(c.querySelectorAll('h1')).toHaveLength(1);
  });

  it('is the dial alone for the analog clock, named with the time', async () => {
    layout({ clockStyle: 'analog' });
    const c = await show();
    expect(dial(c)?.getAttribute('role')).toBe('img');
    expect(dial(c)?.getAttribute('aria-label')).toBe('22:42');
    expect(readout(c)).toBeNull();
    expect(c.querySelector('h1')).toBeNull();
    expect(c.querySelector('[data-greeting]')).not.toBeNull();
  });

  it('follows the 12/24-hour setting in the digits', async () => {
    useSettingsStore.setState({ clock: '12h' });
    const c = await show();
    expect(readout(c)?.textContent).toBe('10:42PM');
    expect(c.querySelector('h1.sr-only')?.textContent).toContain('10:42');
    await unmount?.();
    useSettingsStore.setState({ clock: '24h' });
    expect(readout(await show())?.textContent).toBe('22:42');
  });

  it('follows “show seconds”: the red head ticks on the second and the digits carry it', async () => {
    layout({ showSeconds: true });
    const c = await show();
    expect(readout(c)?.textContent).toBe('22:42:17');
    const comet = [...c.querySelectorAll('[data-layer="comet"] > circle')];
    expect(comet.findIndex((n) => n.getAttribute('data-lit') === '1')).toBe(17);
    await unmount?.();
    layout({ showSeconds: true, clockStyle: 'analog' });
    const analog = await show();
    expect([...analog.querySelectorAll('[data-layer="comet"] > circle')].findIndex((n) => n.getAttribute('data-lit') === '1')).toBe(17);
  });

  it('follows “show date”', async () => {
    layout({ showDate: false });
    useSettingsStore.setState({ clock: '24h' });
    const c = await show();
    expect(c.querySelector('[data-greeting]')?.textContent).not.toContain(weekday); // the greeting stays, the date goes
  });

  it('leaves the compact clock small digits and “none” as no clock — neither draws a dial', async () => {
    layout({ clockStyle: 'compact' });
    const compact = await show();
    expect(dial(compact)).toBeNull();
    expect(compact.querySelector('h1[data-display]')?.textContent).toContain('22');
    await unmount?.();

    layout({ clockStyle: 'none' });
    const none = await show();
    expect(dial(none)).toBeNull();
    expect(none.querySelector('h1')).toBeNull();
    expect(none.querySelector('[data-greeting]')).not.toBeNull();
  });

  it('gives the dial the room the layout leaves it: Classic normal, Dashboard tight, Zen roomy', async () => {
    const sizeOf = async (name: Parameters<typeof presetLayout>[0]) => {
      useHomeLayoutStore.setState({ layout: presetLayout(name) });
      const c = await show();
      const cls = c.querySelector('[data-dotclock-block]')?.getAttribute('class') ?? '';
      await unmount?.();
      return cls;
    };
    expect(await sizeOf('classic')).toContain('min(26vw,25vh)');
    expect(await sizeOf('dashboard')).toContain('min(22vw,20vh)');
    expect(await sizeOf('zen')).toContain('min(32vw,30vh)');
  });

  it('switches with the style, live', async () => {
    const c = await show();
    expect(dial(c)).not.toBeNull();
    await run(() => {
      useAppearanceStore.setState({ style: 'default' });
    });
    expect(dial(c)).toBeNull();
    expect(c.querySelector('h1[data-display]')).not.toBeNull();
    await run(() => {
      useAppearanceStore.setState({ style: 'dotmatrix' });
    });
    expect(dial(c)).not.toBeNull();
  });
});

describe('the tick', () => {
  const head = (c: HTMLElement) => [...c.querySelectorAll('[data-layer="comet"] > circle')].findIndex((n) => n.getAttribute('data-lit') === '1');

  it('moves the red dot on once a second — with animations on or off — and the digits with it', async () => {
    for (const motion of ['never', 'always'] as const) {
      vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
      vi.setSystemTime(new Date(2026, 10, 19, 22, 42, 17));
      layout({ showSeconds: true });
      const m = await mount(createElement(MotionConfig, { reducedMotion: motion }, createElement(Clock)));
      unmount = m.unmount;
      expect(head(m.container)).toBe(17);
      expect(m.container.querySelector('svg')?.getAttribute('data-motion')).toBe(motion === 'always' ? 'off' : 'on');
      await run(async () => {
        await vi.advanceTimersByTimeAsync(1100);
      });
      expect(head(m.container)).toBe(18);
      expect(readout(m.container)?.textContent).toBe('22:42:18');
      await run(async () => {
        await vi.advanceTimersByTimeAsync(2000);
      });
      expect(head(m.container)).toBe(20);
      await unmount();
      unmount = null;
    }
  });

  it('ticks once a minute (not every second) when seconds are hidden, and the hands move with it', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
    vi.setSystemTime(new Date(2026, 10, 19, 22, 42, 17));
    const c = await show();
    const hands = () => c.querySelector('[data-layer="field"]')?.innerHTML;
    const before = hands();
    await run(async () => {
      await vi.advanceTimersByTimeAsync(30_000); // 22:42:47 — still the same minute
    });
    expect(hands()).toBe(before);
    expect(readout(c)?.textContent).toBe('22:42');
    await run(async () => {
      await vi.advanceTimersByTimeAsync(31_000); // 22:43:18
    });
    expect(readout(c)?.textContent).toBe('22:43');
    expect(hands()).not.toBe(before);
  });
});

describe('every other style keeps its own clocks', () => {
  for (const id of THEME_STYLE_IDS.filter((s) => s !== 'dotmatrix')) {
    it(`${id}: the digital clock is the page-heading digits and the analog clock is the plain face — no dot dial`, async () => {
      useAppearanceStore.setState({ style: id });
      const digital = await show();
      expect(digital.querySelector('[data-dotclock], [data-dotclock-block], [data-dotclock-readout]')).toBeNull();
      const h1 = digital.querySelector('h1[data-display]');
      expect(h1?.querySelector('.sr-only')?.textContent).toBe('22:42');
      await unmount?.();

      layout({ clockStyle: 'analog' });
      const analog = await show();
      expect(analog.querySelector('[data-dotclock], [data-dotclock-block]')).toBeNull();
      expect(analog.querySelectorAll('svg [data-tick]')).toHaveLength(60);
      expect(analog.querySelector('svg')?.getAttribute('aria-label')).toBe('22:42');
    });
  }
});
