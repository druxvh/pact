import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_HOME_SIZE,
  HOME_SIZE_LABEL,
  HOME_SIZES,
  isHomeSize,
  SEARCH_NARROW_CAP,
  SEARCH_NARROW_QUERY,
  sanitizeSize,
  searchScale,
  sizeScale,
  sizeVar,
  sizeVars,
} from './homeSize';

describe('the three sizes', () => {
  it('are Small, Medium and Large — and Medium is the default (what every install had before sizes existed)', () => {
    expect([...HOME_SIZES]).toEqual(['sm', 'md', 'lg']);
    expect(DEFAULT_HOME_SIZE).toBe('md');
    expect(HOME_SIZES.map((s) => HOME_SIZE_LABEL[s])).toEqual(['Small', 'Medium', 'Large']);
  });

  it('sanitizeSize keeps a real size and turns anything else into Medium', () => {
    for (const s of HOME_SIZES) expect(sanitizeSize(s)).toBe(s);
    for (const junk of [undefined, null, 0, 1, true, '', 'XL', 'LG', 'large', ' md', ['lg'], { size: 'lg' }, '__proto__']) {
      expect(sanitizeSize(junk), JSON.stringify(junk)).toBe('md');
      expect(isHomeSize(junk), JSON.stringify(junk)).toBe(false);
    }
  });
});

describe('sizeScale (the steps)', () => {
  it('Medium is exactly 1 for both parts: that is what keeps Medium exactly the old look', () => {
    expect(sizeScale('md')).toBe(1);
    expect(sizeScale('md', 'clock')).toBe(1);
    expect(sizeScale('md', 'search')).toBe(1);
  });

  it('the clock steps are 0.75 · 1 · 1.3, and the clock is what sizeScale means when no part is named', () => {
    expect(HOME_SIZES.map((s) => sizeScale(s))).toEqual([0.75, 1, 1.3]);
    for (const s of HOME_SIZES) expect(sizeScale(s)).toBe(sizeScale(s, 'clock'));
  });

  it('the search box steps are 0.75 · 1 · 1.25 — Large is a little gentler than the clock’s', () => {
    expect(HOME_SIZES.map((s) => sizeScale(s, 'search'))).toEqual([0.75, 1, 1.25]);
    expect(sizeScale('lg', 'search')).toBeLessThan(sizeScale('lg', 'clock'));
  });

  it('the search box is a whole number of pixels tall and wide at every size (an effect is laid over it and must line up with its border)', () => {
    for (const s of HOME_SIZES) {
      const k = sizeScale(s, 'search');
      expect(56 * k, `${s} height`).toBe(Math.round(56 * k));
      expect(680 * k, `${s} width`).toBe(Math.round(680 * k));
    }
  });

  it('each step is bigger than the one before, and Small never goes so small it cannot be read', () => {
    for (const part of ['clock', 'search'] as const) {
      expect(sizeScale('sm', part)).toBeLessThan(sizeScale('md', part));
      expect(sizeScale('md', part)).toBeLessThan(sizeScale('lg', part));
      expect(sizeScale('sm', part)).toBeGreaterThanOrEqual(0.7);
      expect(sizeScale('lg', part)).toBeLessThanOrEqual(1.5);
    }
  });
});

describe('the search box on a narrow window', () => {
  it('holds Large back (there is little room for what you type), and touches nothing else', () => {
    expect(searchScale('lg', false)).toBe(sizeScale('lg', 'search'));
    expect(searchScale('lg', true)).toBe(SEARCH_NARROW_CAP);
    expect(SEARCH_NARROW_CAP).toBeGreaterThan(1); // still a little bigger than Medium
    expect(SEARCH_NARROW_CAP).toBeLessThan(sizeScale('lg', 'search'));
    for (const s of ['sm', 'md'] as const) expect(searchScale(s, true)).toBe(sizeScale(s, 'search'));
  });

  it('means a window narrower than 520px', () => {
    expect(SEARCH_NARROW_QUERY).toBe('(max-width: 519px)');
  });
});

describe('the custom properties', () => {
  it('are --clock-scale and --search-scale, set inline as plain numbers', () => {
    expect(sizeVar('clock')).toBe('--clock-scale');
    expect(sizeVar('search')).toBe('--search-scale');
    expect(sizeVars('clock', sizeScale('lg'))).toEqual({ '--clock-scale': 1.3 });
    expect(sizeVars('search', 1)).toEqual({ '--search-scale': 1 });
  });
});

/** The stylesheet is where the multipliers become pixels, so the numbers that must not move are pinned here. */
describe('homeSize.css', () => {
  const css = readFileSync(resolve(__dirname, 'homeSize.css'), 'utf8');
  const body = (selector: string): string => {
    const start = css.indexOf(`${selector} {`);
    expect(start, selector).toBeGreaterThanOrEqual(0);
    return css.slice(css.indexOf('{', start) + 1, css.indexOf('\n}', start));
  };

  it('registers both multipliers as numbers (so a change of size can be animated), starting at Medium', () => {
    for (const name of ['--clock-scale', '--search-scale']) {
      const m = new RegExp(`@property ${name} \\{([^}]*)\\}`).exec(css);
      expect(m, name).not.toBeNull();
      expect(m?.[1]).toContain("syntax: '<number>'");
      expect(m?.[1]).toContain('initial-value: 1');
    }
  });

  it('Medium is the box as it was before sizes: every search token is its old pixel value times the multiplier', () => {
    // `calc(Npx * var(--search-scale))`, or the same inside a max() that gives it a floor
    const tokens = Object.fromEntries(
      [...body('.home-search').matchAll(/(--search-[a-z-]+):\s*(?:max\([^,]+, )?calc\((\d+)px \* var\(--search-scale\)\)/g)].map((m) => [m[1], Number(m[2])]),
    );
    expect(tokens).toEqual({
      '--search-w': 680, // max-w-[680px]
      '--search-h': 56, // h-14
      '--search-text': 15, // text-[15px]
      '--search-caret': 18,
      '--search-icon': 18,
      '--search-icon-box': 20, // size-5
      '--search-lead': 16, // left-4
      '--search-pad-l': 48, // pl-12
      '--search-pad-r': 96, // pr-24
      '--search-inset': 8, // right-2
      '--search-gap': 6, // gap-1.5
      '--search-submit': 36, // size-9
      '--search-clear': 28, // size-7
      '--search-clear-icon': 16, // size-4
    });
  });

  it('keeps the search text at 15px at Medium and never under 13px, and the clear button never under 24px', () => {
    expect(body('.home-search')).toContain('--search-text: max(13px, calc(15px * var(--search-scale)))');
    expect(body('.home-search')).toContain('--search-clear: max(24px, calc(28px * var(--search-scale)))');
  });

  it('the "/" hint is never made smaller than it was', () => {
    expect(body('.home-search')).toContain('--search-key: max(1, var(--search-scale))');
  });

  it('scales the clock frame with zoom, held back by the room there is (never below the multiplier it was given)', () => {
    const zoom = body('.home-clock-zoom');
    expect(zoom).toContain('--clock-z: min(var(--clock-scale), var(--clock-cap-w), var(--clock-cap-h))');
    expect(zoom).toContain('zoom: var(--clock-z)');
    // a cap is only ever 1 or more: it stops growth, so Small and Medium are never touched
    for (const m of css.matchAll(/--clock-cap-[wh]:\s*([\d.]+);/g)) expect(Number(m[1])).toBeGreaterThanOrEqual(1);
    // the clock frame is the size container the width cap asks
    expect(body('.home-clock')).toContain('container: home-clock / inline-size');
    expect(css).toContain('@container home-clock (max-width: 519px)');
  });

  it('lets the greeting and the date shrink less than the digits', () => {
    expect(body('.home-clock-zoom [data-greeting]')).toContain('zoom: max(1, calc(0.9 / var(--clock-z)))');
  });

  it('animates the change of size in 200 ms or less, and not at all when animations are reduced', () => {
    for (const m of css.matchAll(/transition:\s*--(?:clock|search)-scale ([\d.]+)s/g)) expect(Number(m[1])).toBeLessThanOrEqual(0.2);
    expect([...css.matchAll(/transition:\s*--(?:clock|search)-scale/g)]).toHaveLength(2);
    expect(css).toContain("html[data-motion='reduced'] :is(.home-clock, .home-search)");
    expect(css).toContain('@media (prefers-reduced-motion: reduce)');
    // …with the same “no transition” the in-app and the OS setting both get
    expect(css.match(/transition:\s*none/g)?.length).toBe(2);
  });
});
