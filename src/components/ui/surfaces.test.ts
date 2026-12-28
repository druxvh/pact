import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { HOVER_TIMING } from './hoverIntent';
import { motionReduced } from './useHoverIntent';

const read = (rel: string) => readFileSync(resolve(__dirname, rel), 'utf8');
const strip = (css: string) => css.replace(/\/\*[\s\S]*?\*\//g, '');

describe('the soft surface (notes and songs): one look for every style', () => {
  const css = strip(read('./softSurface.css'));

  it('is a tint of the page’s own tokens: no literal colours, no outline, no gradient, no shadow of its own', () => {
    expect(css).not.toMatch(/#[0-9a-f]{3,8}\b/i);
    expect(css).not.toMatch(/\b(rgb|rgba|hsl|oklch|oklab)\(/);
    expect(css).not.toMatch(/(^|[\s;{])border(-(?!radius)[a-z]+)*\s*:/); // no border of any kind
    expect(css).not.toMatch(/gradient/);
    expect(css).not.toMatch(/box-shadow/);
    expect(css).toContain('var(--foreground)');
    expect(css).toContain('var(--card)');
    expect(css).toContain('var(--popover)');
  });

  it('takes its corners from the roundness setting, so "None" (and Grind) are square and nothing is rounder than rounded-lg', () => {
    const radii = [...css.matchAll(/border-radius:\s*([^;]+);/g)].map((m) => m[1]);
    expect(radii).toEqual(['var(--radius-lg)']);
  });

  it('lets a style’s own card opacity through (so Dusk and Ultramarine wallpapers show as they do through their other cards), and is solid otherwise', () => {
    expect(css).toMatch(/var\(--sw-card,\s*100%\)/);
  });

  it('the focus ring is the style’s ring colour, drawn only for keyboard focus', () => {
    expect(css).toMatch(/:focus-visible\)\s*\{\s*outline:\s*2px solid var\(--ring\)/);
  });
});

describe('the hover motion: one enter and one exit for everything', () => {
  const css = strip(read('./hover.css'));

  it('fades in over the enter time with a 4px slide and a 2% scale, and out a little quicker', () => {
    expect(css).toContain(`animation: hm-in ${HOVER_TIMING.enterMs}ms`);
    expect(css).toContain(`animation: hm-out ${HOVER_TIMING.exitMs}ms`);
    expect(css).toMatch(/translate\(var\(--hm-x, 0px\), var\(--hm-y, 4px\)\) scale\(0\.98\)/);
    for (const side of ['top', 'bottom', 'left', 'right']) expect(css).toContain(`[data-side='${side}']`);
    expect(css).toMatch(/--hm-y:\s*-4px/);
    expect(css).toMatch(/--hm-x:\s*-4px/);
  });

  it('plays nothing at all — not a shorter animation — when animations are reduced, by setting or by the OS', () => {
    expect(css).toMatch(/html\[data-motion='reduced'\] :is\(\.hover-layer, \.hover-motion\)\s*\{\s*animation: none !important;\s*transition: none !important;/);
    expect(css).toMatch(/@media \(prefers-reduced-motion: reduce\)/);
  });

  it('a card on its way out does not catch the pointer', () => {
    expect(css).toMatch(/\.hover-layer\[data-state='closed'\]\s*\{[^}]*pointer-events: none/);
  });

  it('a layer that grows out of its anchor opens from the anchor’s rectangle over the grow time, and lets go of the clip at the end (so its shadow shows)', () => {
    expect(css).toContain(`animation: hm-grow-in ${HOVER_TIMING.growMs}ms var(--hm-grow-ease) backwards`);
    expect(css).toMatch(/animation: hm-grow-out \d+ms ease-in both/);
    expect(css).toMatch(/clip-path: var\(--hm-from, inset\(0 round 6px\)\)/);
    // the contents come a beat after the box
    expect(css).toMatch(/\.hover-layer\[data-grow\]\[data-state='open'\] > \*\s*\{\s*animation: hm-grow-content/);
    expect(Number(/hm-grow-out (\d+)ms/.exec(css)?.[1])).toBeLessThanOrEqual(HOVER_TIMING.exitMs);
  });

  it('plays nothing of it — the box or the contents — when animations are reduced, by setting or by the OS', () => {
    expect(css).toMatch(/html\[data-motion='reduced'\] \.hover-layer\[data-grow\] > \*\s*\{\s*animation: none !important/);
    expect(css).toMatch(/@media \(prefers-reduced-motion: reduce\)\s*\{[\s\S]*\.hover-layer\[data-grow\] > \*\s*\{\s*animation: none !important/);
  });
});

describe('the note chip: one look for every style', () => {
  const css = strip(read('../../features/activity/noteChip.css'));

  it('is a tint of the page’s own tokens — no literal colours, no outline, no gradient — and its corners come from the roundness setting (Tailwind classes), not from here', () => {
    expect(css).not.toMatch(/#[0-9a-f]{3,8}\b/i);
    expect(css).not.toMatch(/\b(rgb|rgba|hsl|oklch|oklab)\(/);
    expect(css).not.toMatch(/(^|[\s;{])border(-(?!radius)[a-z]+)*\s*:/);
    expect(css).not.toMatch(/gradient/);
    expect(css).not.toMatch(/border-radius/);
    expect(css).toContain('var(--foreground)');
    expect(css).toContain('var(--popover)');
  });

  it('deepens when pointed at or open, and the layer it opens into has the same fill', () => {
    expect(css).toMatch(/\.act-bubble:is\(:hover, \[data-open\]\)\s*\{\s*--act-chip-ink: 13%/);
    expect(css).toMatch(/\.note-peek\s*\{\s*--act-chip-ink: 13%/);
  });

  it('does not animate at all when animations are off, and the hover target is a little bigger than the chip', () => {
    expect(css).toMatch(/\.act-bubble\[data-motion='off'\]\s*\{\s*transition: none/);
    expect(css).toMatch(/\.act-bubble::before\s*\{[^}]*inset: -4px/);
  });
});

describe('the cards that show a note or a song have no outline of their own', () => {
  // a class on a note/song card, not a divider inside it: `border` alone, a ring, or the old one-pixel elevation
  const outline = /["'` ](border|ring-1|ring-border|border-border|shadow-xs)["'` ]/;
  const files = [
    '../../features/activity/ActivityCard.tsx',
    '../../features/nowplaying/ListeningRow.tsx',
    '../../features/nowplaying/TrackRow.tsx',
    '../../features/nowplaying/SourceChip.tsx',
    '../../features/nowplaying/TrackArt.tsx',
    '../../features/activity/NoteView.tsx',
    '../../features/activity/PersonActivity.tsx',
    '../../features/activity/ActivityHeader.tsx',
    '../../features/activity/ReactionBar.tsx',
    '../../features/activity/HeartButton.tsx',
  ];
  it.each(files)('%s', (file) => {
    const src = read(file);
    expect(src.match(outline), `${file}: ${src.match(outline)?.[0]}`).toBeNull();
  });

  it('the Home feed’s note and song cards (its dashed empty and error boxes are not cards)', () => {
    const feed = read('../../features/activity/ActivityFeed.tsx');
    const cards = feed.slice(feed.indexOf('function NoteCard'), feed.indexOf('function Skeletons'));
    expect(cards.length).toBeGreaterThan(200);
    expect(cards.match(outline)).toBeNull();
  });
});

describe('rules that must reach the property Tailwind really sets', () => {
  // Tailwind v4 moves, lifts and scales with the `translate` and `scale` properties: a `transition-[…,transform]` eases nothing, and
  // `transform: none` in a style takes no lift away.
  const files = import.meta.glob<string>(['../**/*.tsx', '../../features/{camera,discover,settings}/**/*.tsx', '!../omnibox/**'], {
    query: '?raw',
    import: 'default',
    eager: true,
  });
  it('no component lists `transform` in a transition of its own', () => {
    expect(Object.keys(files).length).toBeGreaterThan(40);
    const bad = Object.entries(files).filter(([, src]) => /transition-\[[^\]]*\btransform\b/.test(src));
    expect(bad.map(([f]) => f)).toEqual([]);
  });
  it('the switch thumb is moved with `translate` in every style (a `transform` adds to it, and the thumb left the track)', () => {
    for (const style of ['dusk', 'petal', 'grind', 'stark', 'ultramarine']) {
      const css = strip(read(`../../styles/${style}.css`));
      for (const [, selector, body] of css.matchAll(/([^{}]*\[role='switch'\][^{}]*> span\s*)\{([^}]*)\}/g)) {
        expect(body, `${style}: ${selector}`).not.toMatch(/translateX|transition-property:\s*transform/);
      }
    }
  });
  it('a card in Ultramarine does not lift', () => {
    const css = strip(read('../../styles/ultramarine.css'));
    expect(css).toMatch(/\[class\*='cursor-pointer'\]:hover\s*\{\s*translate: none;/);
    expect(css).not.toMatch(/transform: none/);
  });
  it('the story J and K have reached is marked in Grind, whose hard shadow replaces the ring (a shadow too)', () => {
    expect(strip(read('../../styles/grind.css'))).toMatch(/\[data-entry\]\[data-selected\]\s*\{\s*outline: 3px solid/);
  });
  it('Animations = Full wins over the OS for the hover motion too', () => {
    const media = /@media \(prefers-reduced-motion: reduce\) \{([\s\S]*)\}\s*$/.exec(strip(read('./hover.css')))?.[1] ?? '';
    const selectors = [...media.matchAll(/([^{}]+)\{/g)].map((m) => (m[1] ?? '').trim());
    expect(selectors.length).toBe(2);
    for (const s of selectors) expect(s).toMatch(/^html:not\(\[data-motion='full'\]\) /);
    vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener() {}, removeEventListener() {} }));
    document.documentElement.dataset.motion = 'full';
    expect(motionReduced()).toBe(false);
    document.documentElement.dataset.motion = 'system';
    expect(motionReduced()).toBe(true);
    delete document.documentElement.dataset.motion;
    vi.unstubAllGlobals();
  });
});
