import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { OMNI_EFFECTS } from '@/lib/appearance/omniEffect';
import { stylePreview, THEME_STYLES, themeStyleById } from '@/lib/appearance/themeStyle';
import { APPEARANCE_DEFAULTS, useAppearanceStore } from '@/store/useAppearanceStore';
import { useThemeStore } from '@/store/useThemeStore';
import { AccentRow, INLINE_ACCENTS } from './AccentPicker';
import { OmniEffectRow } from './OmniEffectPicker';
import { StyleRow, ToneRow } from './StylePicker';

// The search bar effects draw on canvases through a shared engine; these tests are about what the rows say, not about pixels.
vi.mock('@/features/home/effects/engine', () => ({ LINE_HEIGHT: 34, mountEffect: () => ({ destroy() {} }) }));

let root: Root;
let host: HTMLElement;

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
  useAppearanceStore.setState({ ...APPEARANCE_DEFAULTS });
  useThemeStore.setState({ resolved: 'dark' });
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

const show = (el: Parameters<typeof createElement>[0]) =>
  act(async () => {
    root.render(createElement(el));
  });
const use = async (style: Parameters<ReturnType<typeof useAppearanceStore.getState>['setStyle']>[0], tone?: string) => {
  await act(async () => {
    useAppearanceStore.getState().setStyle(style);
    if (tone) useAppearanceStore.getState().setStyleTone(tone);
  });
};
const tabs = () => [...host.querySelectorAll('[role="tab"]')];

describe('Settings → Appearance → Tone', () => {
  it('is not there at all for a style with one look', async () => {
    for (const id of ['default', 'dotmatrix', 'dusk', 'grind', 'petal', 'stark'] as const) {
      await use(id);
      await show(ToneRow);
      expect(host.innerHTML, id).toBe('');
    }
  });

  it('is a compact Blue | Black switch for Ultramarine, with the style’s own tone chosen to begin with', async () => {
    await use('ultramarine');
    await show(ToneRow);
    expect(tabs().map((t) => t.textContent)).toEqual(['Blue', 'Black']);
    expect(tabs().map((t) => t.getAttribute('aria-selected'))).toEqual(['true', 'false']);
    expect(host.querySelector('[role="tablist"]')?.getAttribute('aria-label')).toBe('Tone');
    expect(host.textContent).toContain('Ultramarine in blue or black');
  });

  it('shows the tone that is set, and changes it through the store (the same action the omnibox command and a backup restore use)', async () => {
    await use('ultramarine', 'black');
    await show(ToneRow);
    expect(tabs().map((t) => t.getAttribute('aria-selected'))).toEqual(['false', 'true']);
    await act(async () => {
      useAppearanceStore.getState().setStyleTone('blue');
    });
    expect(tabs().map((t) => t.getAttribute('aria-selected'))).toEqual(['true', 'false']);
  });
});

describe('Settings → Appearance → Style', () => {
  it('has a card for every style in the registry (however many there are), the one in use pressed, each named from the registry', async () => {
    await use('stark');
    await show(StyleRow);
    const cards = [...host.querySelectorAll('fieldset button')];
    expect(cards).toHaveLength(THEME_STYLES.length);
    expect(cards.map((c) => c.lastElementChild?.textContent?.trim())).toEqual(THEME_STYLES.map((s) => s.label));
    expect(cards.filter((c) => c.getAttribute('aria-pressed') === 'true')).toHaveLength(1);
    expect(cards[THEME_STYLES.findIndex((s) => s.id === 'stark')]?.getAttribute('aria-pressed')).toBe('true');
  });

  it('picking a card picks the style, with its bundle and its own tone', async () => {
    await use('ultramarine', 'black');
    await show(StyleRow);
    const stark = [...host.querySelectorAll('fieldset button')][THEME_STYLES.findIndex((s) => s.id === 'stark')] as HTMLElement;
    await act(async () => stark.click());
    const s = useAppearanceStore.getState();
    expect(s.style).toBe('stark');
    expect(s.styleTone).toBe('');
    expect(s.font).toBe('inter');
    expect(s.radius).toBe('none');
  });

  it('the picture of the style in use is drawn in its tone; the other cards keep their own look', async () => {
    const bg = (label: string) =>
      (host.querySelector(`fieldset button[title="${themeStyleById(label).description}"] [aria-hidden="true"]`) as HTMLElement | null)?.style.background;
    await use('ultramarine', 'black');
    await show(StyleRow);
    expect(bg('ultramarine')).toBe(stylePreview('ultramarine', 'black').dark.bg);
    expect(bg('dusk')).toBe(themeStyleById('dusk').preview.dark.bg);
    await act(async () => {
      useAppearanceStore.getState().setStyleTone('blue');
    });
    expect(bg('ultramarine')).toBe(themeStyleById('ultramarine').preview.dark.bg);
    // the style drawn in ink is a black page (and a white ink) in dark
    expect(bg('stark')).toBe(themeStyleById('stark').preview.dark.bg);
  });
});

describe('Settings → Appearance → Accent colour', () => {
  it('offers swatches in a style that has an accent, and says there is none in a style drawn in ink', async () => {
    await show(AccentRow);
    expect([...host.querySelectorAll('fieldset button')]).toHaveLength(INLINE_ACCENTS.length);
    await use('stark');
    expect(host.querySelectorAll('button')).toHaveLength(0);
    expect(host.textContent).toContain(`${themeStyleById('stark').label} is drawn in black and white`);
    await use('dusk');
    expect([...host.querySelectorAll('fieldset button')]).toHaveLength(INLINE_ACCENTS.length);
  });
});

describe('Settings → Appearance → Search bar effect', () => {
  it('shows every effect as a picture in a style that draws one, and a plain sentence in a style that draws none — keeping what was chosen', async () => {
    useAppearanceStore.setState({ omniEffect: 'aurora' });
    await show(OmniEffectRow);
    expect([...host.querySelectorAll('fieldset button')]).toHaveLength(OMNI_EFFECTS.length);
    await use('stark');
    expect(host.querySelectorAll('button')).toHaveLength(0);
    expect(host.textContent).toContain(`${themeStyleById('stark').label} keeps the search box plain`);
    expect(host.textContent).toContain('Aurora effect comes back with another style');
    expect(useAppearanceStore.getState().omniEffect).toBe('aurora'); // the choice is kept for the next style
    await use('dusk');
    expect([...host.querySelectorAll('fieldset button')]).toHaveLength(OMNI_EFFECTS.length);
  });
});
