import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TooltipProvider } from '@/components/ui';
import { SettingsView } from '@/features/settings/SettingsView';
import { useNavStore } from '@/store/useNavStore';
import { type Mounted, mount, run } from '@/test/render';

const scrolled = vi.hoisted(() => [] as Array<{ id: string | undefined; behavior: string | undefined }>);
vi.mock('@/lib/scroll', () => ({
  scrollToElement: (el: HTMLElement | null | undefined, opts: { behavior?: string } = {}) => {
    if (el) scrolled.push({ id: el.id, behavior: opts.behavior });
  },
}));

let view: Mounted | null = null;
let main: HTMLElement;

const open = async (sub: string | null) => {
  useNavStore.setState({ section: 'settings', sub });
  view = await mount(createElement(TooltipProvider, null, createElement(SettingsView)));
};
const current = () => view?.container.querySelector('[aria-current="true"]')?.getAttribute('data-nav');

const ORDER = ['profile', 'appearance', 'home', 'commands', 'data', 'about'];

beforeEach(() => {
  scrolled.length = 0;
  // happy-dom lays nothing out (every rect is 0), so say where the sections are: each a screen further down, the first below the reading line
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    const i = ORDER.indexOf(this.id);
    const top = i < 0 ? 0 : 500 + i * 1000;
    return { top, bottom: top + 900, left: 0, right: 0, width: 0, height: 900, x: 0, y: top, toJSON: () => ({}) };
  });
  main = document.createElement('main');
  main.id = 'main';
  document.body.append(main);
  for (const C of ['IntersectionObserver', 'ResizeObserver'])
    if (!(C in globalThis))
      (globalThis as Record<string, unknown>)[C] = class {
        observe() {}
        unobserve() {}
        disconnect() {}
      };
});
afterEach(async () => {
  vi.restoreAllMocks();
  await view?.unmount();
  view = null;
  main.remove();
  useNavStore.setState({ section: 'home', sub: null });
});

describe('Settings deep links', () => {
  it('#/settings/appearance opens at Appearance — it used to ignore the section and stay on Profile', async () => {
    await open('appearance');
    expect(scrolled).toEqual([{ id: 'appearance', behavior: 'auto' }]);
    expect(current()).toBe('appearance');
  });

  it('every section can be linked to', async () => {
    for (const id of ['profile', 'appearance', 'home', 'commands', 'data', 'about']) {
      scrolled.length = 0;
      await open(id);
      expect(scrolled.at(-1)?.id, id).toBe(id);
      expect(current(), id).toBe(id);
      await view?.unmount();
    }
  });

  it('a plain #/settings, or a name that is not a section, scrolls nowhere and starts on Profile', async () => {
    await open(null);
    expect(scrolled).toEqual([]);
    expect(current()).toBe('profile');
    await view?.unmount();
    await open('nonsense');
    expect(scrolled).toEqual([]);
    expect(current()).toBe('profile');
  });

  it('follows the link when it changes while Settings is open (back/forward, a pasted hash)', async () => {
    await open('home');
    scrolled.length = 0;
    await run(() => useNavStore.setState({ sub: 'about' }));
    expect(scrolled).toEqual([{ id: 'about', behavior: 'auto' }]);
    expect(current()).toBe('about');
  });
});
