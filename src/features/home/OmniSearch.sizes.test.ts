import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useAppearanceStore } from '@/store/useAppearanceStore';
import { mount, run } from '@/test/render';
import { mountEffect } from './effects/engine';
import { useHomeLayoutStore } from './layout';
import { OmniSearch } from './OmniSearch';

// the engine draws on a canvas, which happy-dom does not have: record how it is asked to mount instead
vi.mock('./effects/engine', async (original) => ({
  ...(await original<typeof import('./effects/engine')>()),
  mountEffect: vi.fn(() => ({ destroy: () => {}, poke: () => {} })),
}));
const mounted = vi.mocked(mountEffect);

let unmount: (() => Promise<void>) | null = null;
const show = async () => {
  const m = await mount(createElement(OmniSearch, { links: [] }));
  unmount = m.unmount;
  return m.container;
};
const root = (c: HTMLElement) => c.querySelector<HTMLElement>('.home-search');
const scaleOf = (c: HTMLElement) => root(c)?.style.getPropertyValue('--search-scale');

beforeEach(() => {
  useHomeLayoutStore.getState().resetLayout();
  mounted.mockClear();
});
afterEach(async () => {
  await unmount?.();
  unmount = null;
  document.body.innerHTML = '';
  useHomeLayoutStore.getState().resetLayout();
  useAppearanceStore.setState({ omniEffect: 'none' });
});

describe('the Home search box at each size', () => {
  it('is drawn at Medium (multiplier 1) until a size is chosen, and follows the choice live', async () => {
    const c = await show();
    expect(root(c)?.getAttribute('data-search-size')).toBe('md');
    expect(scaleOf(c)).toBe('1');
    for (const [size, scale] of [
      ['sm', '0.75'],
      ['lg', '1.25'],
      ['md', '1'],
    ] as const) {
      await run(() => {
        useHomeLayoutStore.getState().setSearchSize(size);
      });
      expect(root(c)?.getAttribute('data-search-size'), size).toBe(size);
      expect(scaleOf(c), size).toBe(scale);
    }
  });

  it('is not moved by the clock size', async () => {
    const c = await show();
    await run(() => {
      useHomeLayoutStore.getState().setClockSize('lg');
    });
    expect(scaleOf(c)).toBe('1');
  });

  it('keeps one search form, one input and the "/" hint, whatever the size — and the size reaches its parts through tokens, not new markup', async () => {
    for (const size of ['sm', 'md', 'lg'] as const) {
      await run(() => {
        useHomeLayoutStore.getState().setSearchSize(size);
      });
      const c = await show();
      expect(c.querySelectorAll('form[role="search"]'), size).toHaveLength(1);
      expect(c.querySelectorAll('input[role="combobox"]'), size).toHaveLength(1);
      expect(c.querySelector('kbd')?.textContent, size).toBe('/');
      const form = c.querySelector('form[role="search"]');
      expect(form?.className, size).toContain('h-(--search-h)');
      expect(root(c)?.className, size).toContain('max-w-(--search-w)'); // the dropdown is as wide as this
      expect(c.querySelector('input')?.className, size).toContain('text-(length:--search-text)');
      await unmount?.();
      unmount = null;
    }
  });

  it('hands the effect the box’s own multiplier, so the glow is the size of the box and not of a Medium one', async () => {
    useAppearanceStore.setState({ omniEffect: 'fire' });
    const c = await show();
    const last = () => mounted.mock.calls.at(-1)?.[2];
    expect(last()).toMatchObject({ name: 'fire', scale: 1, mode: 'box' });
    // the engine measures the wrapper round the form, and the form fills it, so the canvas follows whatever size the box is
    expect(mounted.mock.calls.at(-1)?.[0]).toBe(c.querySelector('.home-search > .omni-fx'));
    for (const [size, scale] of [
      ['lg', 1.25],
      ['sm', 0.75],
    ] as const) {
      await run(() => {
        useHomeLayoutStore.getState().setSearchSize(size);
      });
      expect(last(), size).toMatchObject({ name: 'fire', scale, mode: 'box' });
    }
  });
});
