import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { activeCount } from '@/features/stylewall/loop';
import { click, mount, run } from '@/test/render';
import { WidgetFrame } from '../../frame';
import type { WidgetProps } from '../../types';
import Widget from './Widget';

const motion = vi.hoisted(() => ({ off: false }));
vi.mock('@/components/omnibox/useMotionOff', () => ({ useMotionOff: () => motion.off }));

// happy-dom has no canvas: a pen that counts what it is asked to do
const pen = { clearRect: vi.fn(), stroke: vi.fn(), fill: vi.fn() };
const ctx = new Proxy({} as Record<string, unknown>, {
  get: (t, k: string) =>
    k in pen
      ? pen[k as keyof typeof pen]
      : k === 'getImageData'
        ? () => ({ data: [200, 80, 10, 255] })
        : k === 'createRadialGradient'
          ? () => ({ addColorStop: () => {} })
          : k in t
            ? t[k]
            : () => {},
  set: (t, k: string, v) => {
    t[k] = v;
    return true;
  },
});
let seen: (on: boolean) => void = () => {};
let unmount: (() => Promise<void>) | null = null;

const show = async (config: Partial<{ scene: string; pace: string }> = {}, place = {}, setConfig = vi.fn()) => {
  const props = { id: 'f1', config: { scene: 'field', pace: 'calm', ...config }, setConfig } as unknown as WidgetProps<never>;
  const m = await mount(
    createElement(
      WidgetFrame.Provider,
      { value: { canvas: true, frame: 'card', title: false, preview: false, w: 380, h: 230, ...place } },
      createElement(Widget as never, props),
    ),
  );
  unmount = m.unmount;
  return m.container;
};

beforeEach(() => {
  motion.off = false;
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(ctx as never);
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      constructor(cb: (e: Array<{ isIntersecting: boolean }>) => void) {
        seen = (on) => cb([{ isIntersecting: on }]);
      }
      observe() {}
      disconnect() {}
    },
  );
});
afterEach(async () => {
  await unmount?.();
  unmount = null;
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('Flow', () => {
  it('draws a finished picture at once, moves only while it can be seen, and lets go of the loop', async () => {
    await show();
    expect(pen.clearRect).toHaveBeenCalledTimes(1);
    expect(pen.stroke.mock.calls.length).toBeGreaterThan(4);
    expect(activeCount()).toBe(0);
    await run(() => seen(true));
    expect(activeCount()).toBe(1);
    await run(() => seen(false));
    expect(activeCount()).toBe(0);
    await run(() => seen(true));
    await unmount?.();
    unmount = null;
    expect(activeCount()).toBe(0);
  });
  it('with motion off it is a still picture that a tap still changes', async () => {
    motion.off = true;
    const c = await show({ scene: 'life' });
    await run(() => seen(true));
    expect(activeCount()).toBe(0);
    pen.clearRect.mockClear();
    await run(() => {
      c.querySelector('canvas')?.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, clientX: 10, clientY: 10 }));
    });
    expect(pen.clearRect).toHaveBeenCalledTimes(1);
  });
  it('is redrawn in new colours when the theme or the style changes', async () => {
    await show({ scene: 'orbits' });
    pen.clearRect.mockClear();
    await run(async () => {
      document.documentElement.classList.toggle('dark');
      await new Promise((r) => setTimeout(r, 60));
    });
    expect(pen.clearRect).toHaveBeenCalled();
    document.documentElement.classList.remove('dark');
  });
  it('goes to the next scene and starts over from its buttons; a very small one has none', async () => {
    const setConfig = vi.fn();
    const c = await show({ scene: 'orbits' }, {}, setConfig);
    await click(c.querySelector('button[aria-label="Next: Flow field"]') as Element);
    expect(setConfig).toHaveBeenCalledWith({ scene: 'field' });
    pen.clearRect.mockClear();
    await click(c.querySelector('button[aria-label="Start over"]') as Element);
    expect(pen.clearRect).toHaveBeenCalledTimes(1);
    expect(c.querySelector('canvas')?.getAttribute('aria-label')).toContain('Orbits');
    await unmount?.();
    expect((await show({}, { w: 80, h: 60 })).querySelector('button')).toBeNull();
  });
});
