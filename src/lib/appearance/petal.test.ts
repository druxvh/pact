import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { hasScene } from '@/features/stylewall/registry';
import { PETAL_DARK, PETAL_LIGHT, type PetalPalette } from '@/features/stylewall/scenes/petal/palette';
import { contrast, type Oklch, oklchToRgb, parseHex, type Rgb, rgbToOklch } from '@/lib/oklch';
import { APPEARANCE_DEFAULTS, useAppearanceStore } from '@/store/useAppearanceStore';
import { ACCENT_PRESETS, type AccentChoice, accentCss, baseColor, deriveAccent } from './accent';
import { appearanceCss, applyAppearance, BOOT_KEY, wallpaperMode } from './apply';
import { fontById, interfaceFonts, monoFonts } from './fonts';
import { activeStyleWallpaper, coerceThemeStyle, PETAL_PINK, styleBundle, styleCss, styleSurfaces, THEME_STYLE_IDS, themeStyleById } from './themeStyle';
import { NO_WALLPAPER } from './wallpaper';

const read = (rel: string) => readFileSync(resolve(__dirname, rel), 'utf8');
const css = read('../../styles/petal.css');

/** The custom properties declared in the block that starts with `selector`. */
function tokens(selector: string): Record<string, string> {
  const start = css.indexOf(`${selector} {`);
  expect(start, `block ${selector}`).toBeGreaterThanOrEqual(0);
  const body = css.slice(css.indexOf('{', start) + 1, css.indexOf('\n}', start));
  return Object.fromEntries([...body.matchAll(/(--[a-z0-9-]+):\s*([^;]+);/g)].map((m) => [m[1] as string, (m[2] as string).trim()]));
}
const LIGHT = tokens("html[data-style='petal']:root");
const DARK = tokens("html.dark[data-style='petal']");

const rgbOf = (hex: string): Rgb => parseHex(hex) as Rgb;
const ink = (hex: string): Oklch => rgbToOklch(rgbOf(hex));
const hex = (t: Record<string, string>, k: string) => {
  const v = t[k];
  expect(v, k).toMatch(/^#[0-9a-f]{6}$/i);
  return v as string;
};
const parseOklch = (s: string): Oklch => {
  const m = /oklch\(([\d.]+) ([\d.]+) ([\d.]+)/.exec(s) as RegExpExecArray;
  return { l: Number(m[1]), c: Number(m[2]), h: Number(m[3]) };
};
/** `rgb(r g b / a%)` laid over an opaque surface. */
function over(alphaRgb: string, surface: string): Oklch {
  const m = /rgb\((\d+) (\d+) (\d+) \/ (\d+)%\)/.exec(alphaRgb) as RegExpExecArray;
  const a = Number(m[4]) / 100;
  const s = rgbOf(surface);
  const mix = (top: string | undefined, under: number) => Math.round(Number(top) * a + under * (1 - a));
  return rgbToOklch({ r: mix(m[1], s.r), g: mix(m[2], s.g), b: mix(m[3], s.b) });
}
/** An opaque colour at `a` over another one. */
const blend = (top: Rgb, a: number, under: Rgb): Rgb => ({
  r: Math.round(top.r * a + under.r * (1 - a)),
  g: Math.round(top.g * a + under.g * (1 - a)),
  b: Math.round(top.b * a + under.b * (1 - a)),
});
const ok = (c: Rgb): Oklch => rgbToOklch(c);

const SURFACES = ['--background', '--card', '--popover', '--muted', '--secondary'];
const INKS = ['--foreground', '--card-foreground', '--popover-foreground', '--secondary-foreground', '--muted-foreground', '--subtle-foreground'];
const STATUS_TEXT = ['--success-text', '--warning-text', '--destructive-text'];

// ── a tiny CSS reader: every style rule with the at-rules it sits in ──────────────────────────────────────────────────────────
type Rule = { selector: string; at: string[]; decls: string[] };
function parseRules(source: string): Rule[] {
  // `;` inside a data: URI never occurs here, but keep url(...) bodies out of the scan anyway
  const text = source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/url\("[^"]*"\)/g, 'url(x)');
  const rules: Rule[] = [];
  const stack: Array<{ prelude: string; decls: string[] }> = [];
  let buf = '';
  for (const ch of text) {
    if (ch === '{') {
      stack.push({ prelude: buf.trim(), decls: [] });
      buf = '';
    } else if (ch === ';') {
      if (buf.trim()) stack[stack.length - 1]?.decls.push(buf.trim());
      buf = '';
    } else if (ch === '}') {
      if (buf.trim()) stack[stack.length - 1]?.decls.push(buf.trim());
      buf = '';
      const top = stack.pop();
      if (top && !top.prelude.startsWith('@')) rules.push({ selector: top.prelude, at: stack.map((s) => s.prelude), decls: top.decls });
    } else buf += ch;
  }
  return rules;
}
/** Split a selector list on the commas that are not inside parentheses (`:is(a, b)`). */
function selectors(list: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let cur = '';
  for (const ch of list) {
    if (ch === '(' || ch === '[') depth++;
    if (ch === ')' || ch === ']') depth--;
    if (ch === ',' && depth === 0) {
      out.push(cur.trim());
      cur = '';
    } else cur += ch;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}
const RULES = parseRules(css).filter((r) => !r.at.some((a) => a.startsWith('@keyframes')));
const NO_PREF = '@media (prefers-reduced-motion: no-preference)';

describe('Petal in the registry', () => {
  const p = themeStyleById('petal');

  it('is named Petal in exactly one place, listed after the others, with a description that names no company', () => {
    expect(THEME_STYLE_IDS).toContain('petal');
    expect(THEME_STYLE_IDS.indexOf('petal')).toBeGreaterThan(THEME_STYLE_IDS.indexOf('grind'));
    expect(p.label).toBe('Petal');
    expect(p.description.length).toBeGreaterThan(20);
    // the label is spelled out in the registry only: the picker, the store and the apply step all read it from there
    for (const f of ['./apply.ts', '../../store/useAppearanceStore.ts', '../../features/settings/StylePicker.tsx']) expect(read(f), f).not.toContain('Petal');
    // a style is named for what it is: nothing a person reads (the registry text, the stylesheet, the scene) may name a brand
    const BRANDS = /powerpuff|barbie|mattel|cartoon network|hello kitty|sanrio/i;
    expect(`${p.label} ${p.description} ${p.wallpaper?.label} ${p.wallpaper?.description}`).not.toMatch(new RegExp(`${BRANDS.source}|\\bnothing\\b`, 'i'));
    expect(css).not.toMatch(BRANDS);
    for (const f of ['field.ts', 'palette.ts', 'scene.ts']) expect(read(`../../features/stylewall/scenes/petal/${f}`), f).not.toMatch(BRANDS);
  });

  it('is a candy pink in Nunito over Geist Mono, with large corners, and brings no display face of its own', () => {
    expect(p.bundle).toEqual({ accent: { kind: 'custom', hex: PETAL_PINK }, font: 'nunito', monoFont: 'geist-mono', radius: 'lg' });
    expect(PETAL_PINK).toBe('#EC6F9F');
    expect(p.fonts).toEqual([]);
    expect(styleCss('petal')).toBe('');
    expect(fontById(p.bundle.font)?.category).toBe('sans');
    expect(fontById(p.bundle.monoFont)?.category).toBe('mono');
    expect(p.preview.displayFont).toBe('nunito');
  });

  it('Nunito is an ordinary interface font (the picker lists it, the code font list does not), bundled with its licence, and the loader finds its file', () => {
    const f = fontById('nunito');
    expect(f?.category).toBe('sans');
    expect(f?.source).toBe('variable');
    expect(interfaceFonts().some((x) => x.id === 'nunito')).toBe(true);
    expect(monoFonts().some((x) => x.id === 'nunito')).toBe(false);
    const pkg = JSON.parse(read('../../../node_modules/@fontsource-variable/nunito/package.json')) as { license: string };
    expect(pkg.license).toBe('OFL-1.1');
    expect(() => readFileSync(resolve(__dirname, '../../../node_modules/@fontsource-variable/nunito/files/nunito-latin-wght-normal.woff2'))).not.toThrow();
    // not one of the faces the loader keeps out of the plain-weight glob
    expect(read('./fontLoader.ts')).not.toMatch(/!\/node_modules\/@fontsource-variable\/\{[^}]*\bnunito\b[^}]*\}/);
  });

  it('declares the surfaces the accent is adapted to, and they are exactly the ones the CSS paints', () => {
    const { surfaces } = p;
    expect(surfaces?.light).toEqual(SURFACES.map((k) => hex(LIGHT, k)));
    expect(surfaces?.dark).toEqual(SURFACES.map((k) => hex(DARK, k)));
    expect(styleSurfaces('petal')?.light).toHaveLength(5);
    expect(styleSurfaces('petal')?.dark).toHaveLength(5);
  });

  it('the picker preview draws the same palette as the CSS (so the card shows what you get)', () => {
    for (const [pal, t] of [
      [p.preview.light, LIGHT],
      [p.preview.dark, DARK],
    ] as const) {
      expect(pal.bg).toBe(t['--background']);
      expect(pal.card).toBe(t['--card']);
      expect(pal.ink).toBe(t['--foreground']);
      expect(pal.muted).toBe(t['--muted-foreground']);
    }
    expect(p.preview.wallpaperStill).toBe(true);
    expect(p.preview.pill).toBe(true);
  });

  it('has the Soft Garden wallpaper, the scene is registered, and a wallpaper of your own still wins', () => {
    expect(p.wallpaper).toMatchObject({ scene: 'petal', label: 'Soft Garden' });
    expect(p.wallpaper?.plates).toBeUndefined();
    expect(hasScene('petal')).toBe(true);
    expect(activeStyleWallpaper('petal', NO_WALLPAPER, true)?.scene).toBe('petal');
    expect(activeStyleWallpaper('petal', NO_WALLPAPER, false)).toBeNull();
    expect(activeStyleWallpaper('petal', { kind: 'solid', color: '#112233' }, true)).toBeNull();
  });

  it('is a known style to every reader of a stored id: exact id only, anything else is Default', () => {
    expect(coerceThemeStyle('petal')).toBe('petal');
    expect(coerceThemeStyle('Petal')).toBe('default');
    expect(coerceThemeStyle('petals')).toBe('default');
  });

  it('picking it puts its whole bundle in place and the wallpaper on; the others keep the stock surfaces', () => {
    useAppearanceStore.setState({ ...APPEARANCE_DEFAULTS });
    useAppearanceStore.getState().setStyle('petal');
    const s = useAppearanceStore.getState();
    expect({ accent: s.accent, font: s.font, monoFont: s.monoFont, radius: s.radius }).toEqual(styleBundle('petal'));
    expect(s.style).toBe('petal');
    expect(s.styleWallpaper).toBe(true);
    expect(s.plate).toBe('');
    useAppearanceStore.setState({ ...APPEARANCE_DEFAULTS });
    expect(styleSurfaces('default')).toBeUndefined();
    expect(styleSurfaces('dotmatrix')).toBeUndefined();
  });
});

describe('Petal in the first-paint pipeline', () => {
  beforeEach(() => {
    localStorage.clear();
    document.getElementById('pact-appearance')?.remove();
    delete document.documentElement.dataset.style;
    delete document.documentElement.dataset.wallpaper;
  });

  it('hands the CSS layer the interface font, the large roundness and the accent derived against its own surfaces, in both themes', () => {
    const out = appearanceCss({ style: 'petal', ...styleBundle('petal'), wallpaper: { kind: 'none' }, dim: { light: 0, dark: 0 } });
    expect(out).toContain("--pact-font-sans:'Nunito Variable'");
    expect(out).toContain('--radius:16px');
    expect(out).toContain('html.dark{');
    expect(out).toContain(accentCss(styleBundle('petal').accent, styleSurfaces('petal')));
  });

  it('writes data-style and data-wallpaper="style" for the garden, caches both for first paint, and a wallpaper of your own wins', () => {
    const state = { ...APPEARANCE_DEFAULTS, ...styleBundle('petal'), style: 'petal' as const, styleWallpaper: true };
    applyAppearance(state);
    expect(document.documentElement.dataset.style).toBe('petal');
    expect(document.documentElement.dataset.wallpaper).toBe('style');
    const boot = JSON.parse(localStorage.getItem(BOOT_KEY) ?? '{}');
    expect(boot.style).toBe('petal');
    expect(boot.mode).toBe('style');
    expect(boot.css).toContain('--brand:');
    expect(wallpaperMode(state.wallpaper, true)).toBe('style');
    applyAppearance({ ...state, wallpaper: { kind: 'solid', color: '#101820' } });
    expect(document.documentElement.dataset.wallpaper).toBe('color');
  });

  it('public/theme-init.js puts the cached style (and the style wallpaper mode) on <html> before anything paints, and keeps it as it is', () => {
    const script = read('../../../public/theme-init.js');
    localStorage.setItem(BOOT_KEY, JSON.stringify({ css: 'html:root{--brand:pink}', mode: 'style', fonts: '', style: 'petal' }));
    new Function(script)();
    expect(document.documentElement.dataset.style).toBe('petal');
    expect(document.documentElement.dataset.wallpaper).toBe('style');
    expect(document.getElementById('pact-appearance')?.textContent).toContain('--brand:pink');
    document.getElementById('pact-appearance')?.remove();
  });

  it('theme-init.js does not treat Petal as a retired style, so nothing remaps it', () => {
    const script = read('../../../public/theme-init.js');
    const renamed = /var renamed = (\{[^}]*\})/.exec(script)?.[1] ?? '';
    expect(renamed).not.toMatch(/petal/);
    delete document.documentElement.dataset.style;
    localStorage.setItem(BOOT_KEY, JSON.stringify({ css: '', mode: '', fonts: '', style: 'petal' }));
    new Function(script)();
    expect(document.documentElement.dataset.style).toBe('petal');
    document.getElementById('pact-appearance')?.remove();
  });
});

describe('Petal palette (styles/petal.css)', () => {
  it('dark only re-declares tokens light has (it never invents one), and both define every surface, ink, status and ornament token', () => {
    for (const k of Object.keys(DARK)) expect(Object.keys(LIGHT), k).toContain(k);
    for (const k of [
      ...SURFACES,
      ...INKS,
      ...STATUS_TEXT,
      '--border',
      '--input',
      '--accent',
      '--ring',
      '--pt-blue',
      '--pt-lilac',
      '--pt-sel',
      '--pt-edge',
      '--pt-shade',
      '--pt-veil',
      '--elev-1',
      '--elev-2',
      '--elev-3',
      '--elev-pop',
    ]) {
      expect(Object.keys(LIGHT), `light ${k}`).toContain(k);
      expect(Object.keys(DARK), `dark ${k}`).toContain(k);
    }
  });

  for (const [name, t] of [
    ['light', LIGHT],
    ['dark', DARK],
  ] as const) {
    it(`${name}: text stays ≥ 4.5:1 on every surface (ink, muted, subtle, status text)`, () => {
      for (const k of [...INKS, ...STATUS_TEXT]) {
        for (const s of SURFACES) expect(contrast(ink(hex(t, k)), ink(hex(t, s))), `${name} ${k} on ${s}`).toBeGreaterThanOrEqual(4.5);
      }
    });

    it(`${name}: a field’s border (--input) reads ≥ 3:1 on the page, cards and popovers, and so does the blue focus ring on every surface`, () => {
      for (const s of ['--background', '--card', '--popover']) {
        expect(contrast(over(t['--input'] as string, hex(t, s)), ink(hex(t, s))), `${name} --input on ${s}`).toBeGreaterThanOrEqual(3);
      }
      for (const s of SURFACES) expect(contrast(ink(hex(t, '--ring')), ink(hex(t, s))), `${name} --ring on ${s}`).toBeGreaterThanOrEqual(3);
    });

    it(`${name}: a destructive button’s label reads on its fill`, () => {
      expect(contrast(ink(hex(t, '--destructive-foreground')), ink(hex(t, '--destructive')))).toBeGreaterThanOrEqual(4.5);
    });

    it(`${name}: the text under a baby-blue selection stays ≥ 4.5:1 (ink on the selection tint, on every surface)`, () => {
      for (const s of SURFACES) {
        expect(contrast(ink(hex(t, '--foreground')), over(t['--pt-sel'] as string, hex(t, s))), `${name} selection on ${s}`).toBeGreaterThanOrEqual(4.5);
      }
    });

    it(`${name}: the accent's text colour — for the bundle's pink AND any accent a user picks — stays ≥ 4.5:1 on every surface and its soft tint; the label on the fill reads`, () => {
      const surfaces = styleSurfaces('petal');
      const choices: AccentChoice[] = [
        themeStyleById('petal').bundle.accent,
        ...ACCENT_PRESETS.map((p): AccentChoice => ({ kind: 'preset', id: p.id })),
        ...['#ff0000', '#00ff00', '#0000ff', '#ffff00', '#ffffff', '#000000', '#808080', '#f6c177', '#ffb6d5', '#f8c8dc', '#ff69b4'].map(
          (h): AccentChoice => ({ kind: 'custom', hex: h }),
        ),
      ];
      const pct = Number(/var\(--brand\) ([\d.]+)%/.exec(t['--brand-soft'] ?? '')?.[1]) / 100;
      expect(pct, '--brand-soft is a percentage of --brand').toBeGreaterThan(0);
      for (const choice of choices) {
        const label = choice.kind === 'preset' ? choice.id : choice.hex;
        const t2 = deriveAccent(baseColor(choice, name), name, surfaces?.[name]);
        const text = parseOklch(t2['--brand-text']);
        const brand = oklchToRgb(parseOklch(t2['--brand']));
        for (const s of SURFACES) {
          expect(contrast(text, ink(hex(t, s))), `${name} ${label} text on ${s}`).toBeGreaterThanOrEqual(4.5);
          const tinted = rgbToOklch(blend(brand, pct, rgbOf(hex(t, s))));
          expect(contrast(text, tinted), `${name} ${label} text on its soft tint over ${s}`).toBeGreaterThanOrEqual(4.5);
        }
        expect(contrast(parseOklch(t2['--brand-foreground']), parseOklch(t2['--brand'])), `${name} ${label} label on the fill`).toBeGreaterThanOrEqual(4.5);
      }
    });

    it(`${name}: soft rose-plum shadows with a lip on top — never a coloured glow`, () => {
      for (const k of ['--elev-1', '--elev-2', '--elev-3', '--elev-pop']) {
        expect(t[k], `${name} ${k}`).toContain('var(--pt-edge)');
        expect(t[k], `${name} ${k}`).toContain('rgb(var(--pt-shade)');
      }
      expect(t['--elev-brand']).toBeUndefined(); // the accent pipeline owns it; a custom accent's shadow follows the accent
      expect(t['--ambient-1']).toBeUndefined();
    });
  }

  it('a pastel pink is not text-safe as it is: the raw pink fails on the surfaces and so does white on it — the pipeline’s tokens (a deep raspberry for text, plum ink on the fill) are what make it pass', () => {
    const { accent } = themeStyleById('petal').bundle;
    const light = baseColor(accent, 'light');
    expect(PETAL_PINK).toBe('#EC6F9F');
    for (const s of SURFACES) expect(contrast(light, ink(hex(LIGHT, s))), `raw pink on ${s}`).toBeLessThan(3.2);
    expect(contrast(ink('#ffffff'), light), 'white on the pink').toBeLessThan(4.5);
    const tokens2 = deriveAccent(light, 'light', styleSurfaces('petal')?.light);
    expect(parseOklch(tokens2['--brand-text']).l).toBeLessThan(0.56); // a deep raspberry
    expect(parseOklch(tokens2['--brand-foreground']).l).toBeLessThan(0.2); // plum ink, not white
    for (const s of SURFACES) expect(contrast(parseOklch(tokens2['--brand-text']), ink(hex(LIGHT, s)))).toBeGreaterThanOrEqual(4.5);
    expect(contrast(parseOklch(tokens2['--brand-foreground']), light)).toBeGreaterThanOrEqual(4.5);
  });

  it('the pink holds ≥ 2.5:1 against the page and the cards in light (a filled button and the active marker still read) and ≥ 4.5:1 in dark', () => {
    const { accent } = themeStyleById('petal').bundle;
    for (const s of ['--background', '--card']) {
      expect(contrast(baseColor(accent, 'light'), ink(hex(LIGHT, s))), `light on ${s}`).toBeGreaterThanOrEqual(2.5);
      expect(contrast(baseColor(accent, 'dark'), ink(hex(DARK, s))), `dark on ${s}`).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('blush and plum: light is a pale pink paper with plum (never black) ink, dark is a dusky plum, and neither is the Dusk style’s violet-black', () => {
    const hueIn = (h: number, lo: number, hi: number) => (lo <= hi ? h >= lo && h <= hi : h >= lo || h <= hi);
    const bg = ink(hex(LIGHT, '--background'));
    expect(bg.l).toBeGreaterThan(0.96);
    expect(bg.c).toBeGreaterThan(0.01); // a blush, not a grey
    expect(hueIn(bg.h, 340, 10)).toBe(true);
    const fg = ink(hex(LIGHT, '--foreground'));
    expect(fg.l).toBeGreaterThan(0.25); // plum ink, not black
    expect(fg.l).toBeLessThan(0.4);
    expect(hueIn(fg.h, 330, 360)).toBe(true);
    const night = ink(hex(DARK, '--background'));
    expect(night.l).toBeGreaterThan(0.2);
    expect(night.l).toBeLessThan(0.3);
    expect(hueIn(night.h, 320, 350)).toBe(true); // rose-plum
    const dusk = ink('#191724');
    expect(night.l).toBeGreaterThan(dusk.l + 0.025);
    expect(Math.abs(night.h - dusk.h)).toBeGreaterThan(15);
    const blushInk = ink(hex(DARK, '--foreground'));
    expect(blushInk.l).toBeGreaterThan(0.94);
    expect(blushInk.c).toBeGreaterThan(0.005);
  });

  it('the dark surfaces step up in lightness: page < card < popover < muted < secondary', () => {
    const ls = ['--background', '--card', '--popover', '--muted', '--secondary'].map((k) => ink(hex(DARK, k)).l);
    expect(ls).toEqual([...ls].sort((a, b) => a - b));
  });

  it('status colours are recognisable and stay clear of the pink: red-orange to destructive, amber to warning, green to success', () => {
    for (const t of [LIGHT, DARK]) {
      const d = ink(hex(t, '--destructive-text')).h;
      expect(d).toBeGreaterThan(10);
      expect(d).toBeLessThan(30);
      expect(ink(hex(t, '--warning-text')).h).toBeGreaterThan(55);
      expect(ink(hex(t, '--warning-text')).h).toBeLessThan(95);
      const s = ink(hex(t, '--success-text')).h;
      expect(s).toBeGreaterThan(150);
      expect(s).toBeLessThan(200);
    }
  });
});

describe('Petal over its wallpaper', () => {
  /** Every colour the scene can put behind a card or a word: the page, each field alone, all the fields stacked — and, apart, each little shape over the stack. */
  function behind(pal: PetalPalette): { fields: Rgb[]; shapes: Rgb[] } {
    const base = rgbOf(pal.base);
    const fields = pal.blob.map((h, i) => blend(rgbOf(h), pal.blobAlpha[i] as number, base));
    let stack = base;
    pal.blob.forEach((h, i) => {
      stack = blend(rgbOf(h), pal.blobAlpha[i] as number, stack);
    });
    // a shape's own opacity (palette.shape) times the most an item is ever drawn at (field.ts: 0.95 for a sparkle, 0.85 for the rest)
    const kinds: Array<[readonly string[], number]> = [
      [pal.bubble, pal.shape.bubbleRing * 0.85],
      [pal.heart, pal.shape.heart * 0.85],
      [pal.star, pal.shape.star * 0.95],
    ];
    const shapes = kinds.flatMap(([hexes, a]) => hexes.flatMap((h) => [blend(rgbOf(h), a, stack), blend(rgbOf(h), a, base)]));
    return { fields: [base, ...fields, stack], shapes };
  }
  const swCard = (t: Record<string, string>) => Number.parseFloat(t['--sw-card'] ?? '') / 100;
  const cssBlock = (sel: string) => RULES.filter((r) => r.selector === sel).flatMap((r) => r.decls);
  const SW = {
    light: Object.fromEntries(cssBlock("html[data-style='petal']").map((d) => d.split(/:\s*/) as [string, string])),
    dark: {
      ...Object.fromEntries(cssBlock("html[data-style='petal']").map((d) => d.split(/:\s*/) as [string, string])),
      ...Object.fromEntries(
        cssBlock("html.dark[data-style='petal']")
          .filter((d) => d.startsWith('--sw-'))
          .map((d) => d.split(/:\s*/) as [string, string]),
      ),
    },
  } as const;

  it('the scene’s page colour is the style’s --background, in both themes (so nothing flashes behind it)', () => {
    expect(PETAL_LIGHT.base).toBe(LIGHT['--background']);
    expect(PETAL_DARK.base).toBe(DARK['--background']);
  });

  for (const [name, pal, t] of [
    ['light', PETAL_LIGHT, LIGHT],
    ['dark', PETAL_DARK, DARK],
  ] as const) {
    it(`${name}: type on a card over the worst the garden can paint stays ≥ 4.5:1 (ink, muted, subtle; the card is ${name === 'light' ? 86 : 82}% opaque)`, () => {
      const a = swCard(SW[name]);
      expect(a, '--sw-card').toBeGreaterThanOrEqual(0.8);
      const card = rgbOf(hex(t, '--card'));
      const { fields, shapes } = behind(pal);
      for (const bg of [...fields, ...shapes]) {
        const seen = ok(blend(card, a, bg));
        for (const k of INKS) expect(contrast(ink(hex(t, k)), seen), `${name} ${k} on a card over rgb(${bg.r} ${bg.g} ${bg.b})`).toBeGreaterThanOrEqual(4.5);
      }
    });

    it(`${name}: words that sit straight on the garden (the clock, the rail, the greeting and shortcut pills) stay ≥ 4.5:1 too`, () => {
      const { fields, shapes } = behind(pal);
      const FAINT = ['--foreground', '--muted-foreground', '--subtle-foreground'];
      // the clock and anything with no plate: ink straight on the fields. A little shape (≤ 21 px, half see-through) can pass under a digit of the clock, which is large
      // text (≥ 3:1 is the bar); every smaller word is on a card or a plate, tested below.
      for (const bg of fields)
        for (const k of FAINT) expect(contrast(ink(hex(t, k)), ok(bg)), `${name} ${k} on rgb(${bg.r} ${bg.g} ${bg.b})`).toBeGreaterThanOrEqual(4.5);
      for (const bg of shapes)
        expect(contrast(ink(hex(t, '--foreground')), ok(bg)), `${name} --foreground on a shape rgb(${bg.r} ${bg.g} ${bg.b})`).toBeGreaterThanOrEqual(3);
      // the rail and the top bar (bg-background/70), the greeting and hint pill (66%), the shortcut label pill (70%): every ink, over everything
      for (const bg of [...fields, ...shapes]) {
        for (const a of [0.7, 0.66]) {
          const seen = ok(blend(rgbOf(hex(t, '--background')), a, bg));
          for (const k of FAINT) {
            expect(contrast(ink(hex(t, k)), seen), `${name} ${k} on the page colour at ${a} over rgb(${bg.r} ${bg.g} ${bg.b})`).toBeGreaterThanOrEqual(4.5);
          }
        }
      }
    });
  }

  it('the pink in the scene follows the accent, a bad value leaves the table alone, and the bundle’s own pink is a pastel in light', async () => {
    const { petalPalette } = await import('@/features/stylewall/scenes/petal/palette');
    expect(petalPalette(false, 'nonsense')).toBe(PETAL_LIGHT);
    expect(petalPalette(true, '')).toBe(PETAL_DARK);
    const pink = petalPalette(false, PETAL_PINK);
    const green = petalPalette(false, '#3aa86b');
    expect(pink.blob[0]).not.toBe(green.blob[0]);
    expect(pink.blob[1]).toBe(green.blob[1]); // blue stays blue
    expect(ink(pink.blob[0] as string).l).toBeGreaterThan(0.85); // a pastel field
    expect(ink(petalPalette(true, PETAL_PINK).blob[0] as string).l).toBeLessThan(0.55); // dusky rose in dark
    // the table's pink slots are what the bundle's own pink makes of them, so the table is also an honest fallback
    for (const [dark, table] of [
      [false, PETAL_LIGHT],
      [true, PETAL_DARK],
    ] as const) {
      const made = petalPalette(dark, PETAL_PINK);
      for (const key of ['blob', 'heart', 'bubble', 'star'] as const)
        expect(
          made[key].map((h) => h.toLowerCase()),
          `${dark ? 'dark' : 'light'} ${key}`,
        ).toEqual(table[key].map((h) => h.toLowerCase()));
    }
  });
});

describe('Petal CSS rules', () => {
  it('everything is keyed on html[data-style="petal"], so the other styles are untouched', () => {
    expect(RULES.length).toBeGreaterThan(40);
    for (const r of RULES) {
      for (const sel of selectors(r.selector)) expect(sel, `selector: ${sel}`).toMatch(/^html(\.dark)?\[data-style='petal'\]/);
    }
    // nothing leaks out of a rule through a bare at-rule either: every keyframe is namespaced
    for (const m of css.matchAll(/@keyframes\s+([\w-]+)/g)) expect(m[1], 'keyframes name').toMatch(/^pt-/);
  });

  it('every animation runs only when motion is welcome (OS preference), and never for the in-app “Reduced” setting', () => {
    const animated = RULES.filter((r) => r.decls.some((d) => /^animation(-name)?\s*:/.test(d) && d !== 'animation: none'));
    expect(animated.length).toBeGreaterThanOrEqual(1);
    for (const r of animated) {
      expect(r.at, r.selector).toContain(NO_PREF);
      expect(r.selector, `${r.selector} honours data-motion=reduced`).toContain(":not([data-motion='reduced'])");
    }
    // the springy toggles and the button lift are transitions: they too wait for motion to be welcome
    const springy = RULES.filter((r) => r.decls.some((d) => d.includes('var(--ease-spring)')));
    expect(springy.length).toBeGreaterThan(3);
    for (const r of springy) {
      expect(r.at, r.selector).toContain(NO_PREF);
      expect(r.selector, `${r.selector} honours data-motion=reduced`).toContain(":not([data-motion='reduced'])");
    }
    const lift = RULES.filter((r) => r.decls.some((d) => /^translate:\s*0 -1px/.test(d)));
    expect(lift.length).toBeGreaterThan(0);
    for (const r of lift) expect(r.at, r.selector).toContain(NO_PREF);
    // the one decorative animation is the sparkle on the rail, and it is slow
    const twinkle = RULES.find((r) => r.decls.some((d) => d.startsWith('animation: pt-twinkle')));
    const secs = Number(/animation: pt-twinkle ([\d.]+)s/.exec(twinkle?.decls.find((d) => d.startsWith('animation: pt-twinkle')) ?? '')?.[1]);
    expect(secs).toBeGreaterThanOrEqual(4);
  });

  it('nothing blurs what is behind it (the wallpaper animates, so a backdrop blur would repaint every frame), and the only filters are two soft ones', () => {
    for (const r of RULES) {
      for (const d of r.decls) {
        const m = /^(-webkit-)?backdrop-filter:\s*(.+)$/.exec(d);
        if (m) expect(m[2], `${r.selector} backdrop-filter`).toBe('none');
        const f = /^filter:\s*(.+)$/.exec(d);
        if (f) expect(f[1], `${r.selector} filter`).toMatch(/^(saturate\(1\.12\)( brightness\(0\.97\))?|drop-shadow\(0 4px 10px color-mix\(.*\)\))$/);
      }
    }
    expect(css).toMatch(/--sw-blur:\s*0px/);
    expect(css).not.toMatch(/mix-blend-mode:\s*(?!normal)/);
    // nothing page-wide is fixed or filtered: this style adds no layer over the app
    expect(RULES.filter((r) => r.decls.some((d) => /^position:\s*fixed/.test(d)))).toHaveLength(0);
  });

  it('obeys the radius rule: corners come from the roundness setting; the pills are the documented exceptions (buttons, segmented controls, plates behind loose words, the timer disc)', () => {
    const PILLS = [
      "[data-variant]:not([data-variant='link'])",
      "button.bg-brand[class*='size-[72px]']",
      "[role='tablist'].rounded-lg",
      '[data-greeting], [data-hint]',
      '.tile-label',
    ];
    for (const r of RULES) {
      for (const d of r.decls) {
        const m = /^border-radius:\s*(.+)$/.exec(d);
        if (!m) continue;
        const v = m[1] as string;
        if (v === '9999px')
          expect(
            PILLS.some((p) => r.selector.includes(p)),
            `${r.selector}: a pill outside the documented list`,
          ).toBe(true);
        else expect(v, `${r.selector} radius`).toMatch(/^(var\(--radius-(xs|sm|md|lg)\)|0\.4em|2px)$/);
      }
    }
    expect(css).not.toMatch(/rounded-(xl|2xl|3xl)/);
  });

  it('only ever sets text colour from a token (a literal would not follow light/dark or the accent)', () => {
    for (const m of css.matchAll(/(?<![-\w])color:\s*([^;]+);/g)) expect(m[1], 'color value').toMatch(/^var\(/);
  });

  it('keeps the hooks the components expose and the details the style needs', () => {
    for (const hook of [
      '[data-display]',
      '[data-colon]',
      '[data-logo]',
      '[data-page-header]',
      '[data-ring]',
      '#timer-ring',
      '::selection',
      "[role='switch']",
      "input[type='checkbox']",
      "[role='tablist']",
      '[data-variant',
      '[data-greeting]',
      '[data-hint]',
      '.tile-label',
      '[data-empty]',
      "aside[aria-label='Primary'] [aria-current='page']",
    ]) {
      expect(css, hook).toContain(hook);
    }
    expect(read('../../features/home/Clock.tsx')).toContain('<p data-greeting');
    expect(read('../../features/home/HomeView.tsx')).toContain('data-hint');
    expect(read('../../features/timer/AnimatedDigits.tsx')).toContain('data-display');
    expect(read('../../features/timer/TimerRing.tsx')).toContain('data-ring');
    expect(read('../../components/Logo.tsx')).toContain('data-logo');
    expect(read('../../app/Sidebar.tsx')).toContain("aria-current={active ? 'page' : undefined}");
    // the shell hands the setting to `applyMotionPreference`, which is what writes <html data-motion> (and silences Motion)
    expect(read('../../app/AppShell.tsx')).toContain('applyMotionPreference(');
    expect(read('../../lib/motion.ts')).toContain('dataset.motion');
  });

  it('buttons are pills, the rail’s active item carries one small sparkle, and nothing else is decorated', () => {
    const pill = RULES.find((r) => r.selector.includes("[data-variant]:not([data-variant='link'])"));
    expect(pill?.decls).toContain('border-radius: 9999px');
    const spark = RULES.find((r) => r.selector.includes("aside[aria-label='Primary'] [aria-current='page'] > span::after"));
    expect(spark?.decls.some((d) => d.startsWith('clip-path: polygon('))).toBe(true);
    expect(RULES.filter((r) => /::(before|after)/.test(r.selector) && !r.selector.includes('input[type'))).toHaveLength(2); // the sparkle and its twinkle
    expect(css).not.toMatch(/content:\s*['"][^'"]/); // no glyph or emoji sprinkled in as text
  });

  it('the wallpaper contract: card tint over the scene, no blur, Home shows the garden and every other page steps it back (see features/stylewall/README.md)', () => {
    expect(css).toMatch(/--sw-card:\s*8\d%/);
    expect(css).toMatch(/html\[data-style='petal'\]\[data-wallpaper\] \.bg-card/);
    const home = Number(/html\[data-style='petal'\] \{[^}]*--sw-scrim:\s*([\d.]+)/.exec(css)?.[1]);
    const work = Number(/html\[data-style='petal'\]:has\(main:not\(\[data-section='home'\]\)\) \{[^}]*--sw-scrim:\s*([\d.]+)/.exec(css)?.[1]);
    expect(home).toBeGreaterThan(0);
    expect(home).toBeLessThan(0.3);
    expect(work).toBeGreaterThanOrEqual(0.5);
    expect(work).toBeLessThanOrEqual(0.9);
    for (const hook of ['[data-greeting]', '[data-hint]', '.tile-label']) expect(css, hook).toContain(hook);
  });

  it('keeps the palette to pink and baby blue: the Kanban progress bar runs pink into blue, not green, and the timer arc does the same', () => {
    expect(css).toMatch(/\[class\*='from-brand'\]\[class\*='to-success'\][^}]*--tw-gradient-to:\s*var\(--pt-blue\)/);
    expect(css).toMatch(/#timer-ring stop:last-child[^}]*var\(--pt-blue\)/);
  });
});
