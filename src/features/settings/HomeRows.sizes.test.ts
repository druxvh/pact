import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { useHomeLayoutStore } from '@/features/home/layout';
import { useSettingsStore } from '@/store/useSettingsStore';
import { click, mount } from '@/test/render';
import { ClockSizeRow, SearchSizeRow } from './HomeRows';
import { HomeSection } from './HomeSection';

let unmount: (() => Promise<void>) | null = null;
const show = async (el: ReturnType<typeof createElement>) => {
  const m = await mount(el);
  unmount = m.unmount;
  return m.container;
};
const tabs = (c: HTMLElement, name: string) => [...c.querySelectorAll<HTMLElement>(`[role="tablist"][aria-label="${name}"] [role="tab"]`)];
const selected = (c: HTMLElement, name: string) =>
  tabs(c, name)
    .find((t) => t.getAttribute('aria-selected') === 'true')
    ?.getAttribute('aria-label');

beforeEach(() => {
  useHomeLayoutStore.getState().resetLayout();
  useSettingsStore.setState({ showGreeting: true });
});
afterEach(async () => {
  await unmount?.();
  unmount = null;
  document.body.innerHTML = '';
  useHomeLayoutStore.getState().resetLayout();
});

describe('Settings → Home: Clock size', () => {
  it('is one S · M · L control, named in words for screen readers, on Medium to begin with', async () => {
    const c = await show(createElement(ClockSizeRow));
    const t = tabs(c, 'Clock size');
    expect(t.map((x) => x.textContent)).toEqual(['S', 'M', 'L']);
    expect(t.map((x) => x.getAttribute('aria-label'))).toEqual(['Small', 'Medium', 'Large']);
    expect(selected(c, 'Clock size')).toBe('Medium');
    expect(c.textContent).toContain('Clock size');
    expect(c.textContent).toContain('Medium · the time, date and greeting');
  });

  it('changes the clock size, and only that', async () => {
    const c = await show(createElement(ClockSizeRow));
    await click(tabs(c, 'Clock size')[2] as HTMLElement);
    expect(useHomeLayoutStore.getState().clockSize).toBe('lg');
    expect(useHomeLayoutStore.getState().searchSize).toBe('md');
    expect(selected(c, 'Clock size')).toBe('Large');
    expect(c.textContent).toContain('Large · the time, date and greeting');
    await click(tabs(c, 'Clock size')[0] as HTMLElement);
    expect(useHomeLayoutStore.getState().clockSize).toBe('sm');
  });

  it('shows the size that is saved', async () => {
    useHomeLayoutStore.getState().setClockSize('sm');
    expect(selected(await show(createElement(ClockSizeRow)), 'Clock size')).toBe('Small');
  });

  it('still works with “No clock” while the date or the greeting shows (they are sized too), and says why it cannot when nothing shows', async () => {
    useHomeLayoutStore.getState().setLayout({ clockStyle: 'none', showDate: true });
    const c = await show(createElement(ClockSizeRow));
    expect(tabs(c, 'Clock size').every((t) => !t.hasAttribute('disabled') && t.getAttribute('aria-disabled') !== 'true')).toBe(true);
    await unmount?.();

    useHomeLayoutStore.getState().setLayout({ clockStyle: 'none', showDate: false });
    useSettingsStore.setState({ showGreeting: false });
    const off = await show(createElement(ClockSizeRow));
    expect(tabs(off, 'Clock size').every((t) => t.hasAttribute('disabled') || t.getAttribute('aria-disabled') === 'true')).toBe(true);
    expect(off.textContent).toContain('Nothing to resize');
  });
});

describe('Settings → Home: Search bar size', () => {
  it('is one S · M · L control on Medium to begin with, and changes the search box size only', async () => {
    const c = await show(createElement(SearchSizeRow));
    expect(tabs(c, 'Search bar size').map((x) => x.textContent)).toEqual(['S', 'M', 'L']);
    expect(selected(c, 'Search bar size')).toBe('Medium');
    expect(c.textContent).toContain('Medium · its height, text and width');
    await click(tabs(c, 'Search bar size')[2] as HTMLElement);
    expect(useHomeLayoutStore.getState().searchSize).toBe('lg');
    expect(useHomeLayoutStore.getState().clockSize).toBe('md');
    expect(selected(c, 'Search bar size')).toBe('Large');
  });

  it('is off, with the reason, when the search box is off', async () => {
    useHomeLayoutStore.getState().setLayout({ showSearch: false });
    const c = await show(createElement(SearchSizeRow));
    expect(tabs(c, 'Search bar size').every((t) => t.hasAttribute('disabled') || t.getAttribute('aria-disabled') === 'true')).toBe(true);
    expect(c.textContent).toContain('The search box is off');
  });
});

describe('Settings → Home', () => {
  it('lists the two sizes with the other Home rows, each beside the thing it sizes', async () => {
    const c = await show(createElement(HomeSection));
    const labels = [...c.querySelectorAll('p.text-\\[13px\\].font-medium')].map((p) => p.textContent);
    const at = (l: string) => labels.indexOf(l);
    expect(at('Clock size')).toBe(at('Clock') + 1);
    expect(at('Search bar size')).toBe(at('On the page') + 1);
    expect(labels.filter((l) => l === 'Clock size' || l === 'Search bar size')).toHaveLength(2);
  });

  it('Reset puts the sizes back to Medium along with the layout, and says so', async () => {
    useHomeLayoutStore.getState().setClockSize('lg');
    useHomeLayoutStore.getState().setSearchSize('sm');
    const c = await show(createElement(HomeSection));
    const reset = [...c.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Reset') as HTMLElement;
    expect(reset.getAttribute('title')).toContain('usual size');
    await click(reset);
    expect([useHomeLayoutStore.getState().clockSize, useHomeLayoutStore.getState().searchSize]).toEqual(['md', 'md']);
  });
});
