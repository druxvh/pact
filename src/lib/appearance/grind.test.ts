import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { hasScene } from '@/features/stylewall/registry';
import { contrast, fitToGamut, type Oklch, oklchToRgb, parseHex, type Rgb, rgbToOklch } from '@/lib/oklch';
import { APPEARANCE_DEFAULTS, useAppearanceStore } from '@/store/useAppearanceStore';
import { ACCENT_PRESETS, type AccentChoice, baseColor, deriveAccent } from './accent';
import { appearanceCss, applyAppearance, BOOT_KEY } from './apply';
import { fontById, interfaceFonts, monoFonts } from './fonts';
import { coerceThemeStyle, GRIND_YELLOW, styleBundle, styleCss, styleSurfaces, styleWallpaperDef, THEME_STYLE_IDS, themeStyleById } from './themeStyle';

const read = (rel: string) => readFileSync(resolve(__dirname, rel), 'utf8');
const css = read('../../styles/grind.css');
const code = css.replace(/\/\*[\s\S]*?\*\//g, '');

/** The custom properties declared in the block that starts with `selector`. */
function tokens(selector: string): Record<string, string> {
  const start = css.indexOf(`${selector} {`);
  expect(start, `block ${selector}`).toBeGreaterThanOrEqual(0);
  const body = css.slice(css.indexOf('{', start) + 1, css.indexOf('\n}', start));
  return Object.fromEntries([...body.matchAll(/(--[a-z0-9-]+):\s*([^;]+);/g)].map((m) => [m[1] as string, (m[2] as string).trim()]));
}
const LIGHT = tokens("html[data-style='grind']:root");
/** What only bone gets: the accent as text and the focus ring are ink (on black they are the accent pipeline's own). */
const LIGHT_ONLY = tokens("html[data-style='grind']:root:not(.dark)");
const DARK = tokens("html.dark[data-style='grind']");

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

const SURFACES = ['--background', '--card', '--popover', '--muted', '--secondary'];
const INKS = ['--foreground', '--card-foreground', '--popover-foreground', '--secondary-foreground', '--muted-foreground', '--subtle-foreground'];
const STATUS_TEXT = ['--success-text', '--warning-text', '--destructive-text'];

/** Every accent the pipeline might hand the style: the bundle's yellow, every preset, and the colours that stress contrast the most. */
const ACCENTS: AccentChoice[] = [
  { kind: 'custom', hex: GRIND_YELLOW },
  ...ACCENT_PRESETS.map((p): AccentChoice => ({ kind: 'preset', id: p.id })),
  ...['#ff0000', '#00ff00', '#0000ff', '#ffff00', '#ffffff', '#000000', '#808080', '#3a3aff', '#d71921'].map((h): AccentChoice => ({ kind: 'custom', hex: h })),
];

// ── a tiny CSS reader: every style rule with the at-rules it sits in ──────────────────────────────────────────────────────────
type Rule = { selector: string; at: string[]; decls: string[] };
function parseRules(source: string): Rule[] {
  const text = source.replace(/\/\*[\s\S]*?\*\//g, '');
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
/** Split a selector list on the commas that are not inside parentheses or brackets. */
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
const ALL_RULES = parseRules(css);
const RULES = ALL_RULES.filter((r) => !r.at.some((a) => a.startsWith('@keyframes')));

/** The blur radius of every shadow in a `box-shadow` value (the third length), 0 when a shadow has fewer. */
const shadowBlurs = (value: string): number[] =>
  selectors(value).map((sh) => {
    const lengths = sh
      .replace(/(var|rgb|oklch|color-mix)\([^)]*\)/g, '')
      .split(/\s+/)
      .filter((t) => /^-?[\d.]+(px)?$/.test(t));
    return lengths.length >= 3 ? Number.parseFloat(lengths[2] as string) : 0;
  });

describe('Grind in the registry', () => {
  const g = themeStyleById('grind');

  it('is named Grind (in exactly one place), listed after the others, with a description', () => {
    // (a style added later goes after it, so what is pinned is its place among the ones that came before)
    expect(THEME_STYLE_IDS.slice(0, 5)).toEqual(['default', 'dotmatrix', 'ultramarine', 'dusk', 'grind']);
    expect(g.id).toBe('grind');
    expect(g.label).toBe('Grind');
    expect(g.description.length).toBeGreaterThan(20);
    // the label is spelled out in the registry only: the picker, the store and the apply step all read it from there
    for (const f of [
      './apply.ts',
      '../../store/useAppearanceStore.ts',
      '../../features/settings/StylePicker.tsx',
      '../../features/stylewall/StyleWallpaper.tsx',
    ]) {
      expect(read(f), f).not.toContain('Grind');
    }
    expect(read('./themeStyle.ts').match(/label: 'Grind'/g)).toHaveLength(1);
  });

  it('its bundle is safety yellow, Archivo over IBM Plex Mono, square corners; Big Shoulders Stencil is the display face', () => {
    expect(g.bundle).toEqual({ accent: { kind: 'custom', hex: GRIND_YELLOW }, font: 'archivo', monoFont: 'ibm-plex-mono', radius: 'none' });
    expect(GRIND_YELLOW).toBe('#F5C400');
    expect(g.fonts).toEqual(['big-shoulders-stencil-display']);
    expect(g.preview.displayFont).toBe('big-shoulders-stencil-display');
    expect(fontById('archivo')?.category).toBe('sans');
    expect(fontById('ibm-plex-mono')?.category).toBe('mono');
    expect(fontById('big-shoulders-stencil-display')?.category).toBe('display');
  });

  it('the stencil is a display face the pickers never offer (it falls back to a sans while loading); Archivo is an ordinary interface font', () => {
    expect(interfaceFonts().some((f) => f.id === 'big-shoulders-stencil-display')).toBe(false);
    expect(monoFonts().some((f) => f.id === 'big-shoulders-stencil-display')).toBe(false);
    expect(interfaceFonts().some((f) => f.id === 'archivo')).toBe(true);
    expect(styleCss('grind')).toContain("--pact-font-display:'Big Shoulders Stencil Display Variable', ui-sans-serif");
  });

  it('both fonts are bundled (Fontsource, SIL OFL) and the loader finds their files', () => {
    const root = '../../../node_modules/@fontsource-variable';
    for (const pkg of ['archivo', 'big-shoulders-stencil-display']) {
      expect(() => read(`${root}/${pkg}/files/${pkg}-latin-wght-normal.woff2`), pkg).not.toThrow();
      expect((JSON.parse(read(`${root}/${pkg}/package.json`)) as { license: string }).license, pkg).toBe('OFL-1.1');
    }
    // the loader globs every variable family's weight file and only excludes the ones that need their "full" file (neither of these does)
    const loader = read('./fontLoader.ts');
    const excluded = /'!\/node_modules\/@fontsource-variable\/\{([^}]*)\}/.exec(loader)?.[1] ?? '';
    expect(excluded).not.toMatch(/archivo|big-shoulders/);
    expect(JSON.parse(read('../../../package.json')).dependencies['@fontsource-variable/archivo']).toBeDefined();
    expect(JSON.parse(read('../../../package.json')).dependencies['@fontsource-variable/big-shoulders-stencil-display']).toBeDefined();
  });

  it('the bundle’s yellow is the fill the pipeline makes (it caps an accent’s lightness at 0.84, and this yellow sits right at it)', () => {
    const base = baseColor(g.bundle.accent, 'dark');
    const wanted = ink(GRIND_YELLOW);
    expect(wanted.l).toBeLessThanOrEqual(0.84);
    expect(Math.abs(base.l - wanted.l)).toBeLessThan(0.004);
    expect(Math.abs(base.h - wanted.h)).toBeLessThan(1);
    expect(Math.abs(base.c - wanted.c)).toBeLessThan(0.004);
  });

  it('declares the surfaces the accent is adapted to, and they are exactly the ones the CSS paints', () => {
    expect(g.surfaces?.light).toEqual(SURFACES.map((k) => hex(LIGHT, k)));
    expect(g.surfaces?.dark).toEqual(SURFACES.map((k) => hex(DARK, k)));
    expect(styleSurfaces('grind')?.light).toHaveLength(5);
    expect(styleSurfaces('grind')?.dark).toHaveLength(5);
  });

  it('the picker preview draws the same palette as the CSS (so the card shows what you get), and says what the style is made of', () => {
    for (const [p, t] of [
      [g.preview.light, LIGHT],
      [g.preview.dark, DARK],
    ] as const) {
      expect(p.bg).toBe(t['--background']);
      expect(p.card).toBe(t['--card']);
      expect(p.ink).toBe(t['--gr-ink']);
      expect(p.line).toBe(t['--gr-ink']); // frames are solid ink, not hairlines
      expect(p.muted).toBe(t['--muted-foreground']);
    }
    expect(g.preview.texture).toBe('grid');
    expect(g.preview.plate).toBe(true);
    expect(g.preview.hazard).toBe(true);
    expect(g.preview.burn).toBeGreaterThan(0);
    expect(g.preview.burn).toBeLessThan(24);
  });

  it('has the Day Grid wallpaper, and the scene is registered', () => {
    const w = styleWallpaperDef('grind');
    expect(w?.scene).toBe('daygrid');
    expect(w?.label).toBe('Day Grid');
    expect(hasScene('daygrid')).toBe(true);
    expect(w?.plates).toBeUndefined();
  });

  it('only the styles that opt in change how the accent is adapted: Default and Dot Matrix keep the stock surfaces', () => {
    expect(styleSurfaces('default')).toBeUndefined();
    expect(styleSurfaces('dotmatrix')).toBeUndefined();
    expect(coerceThemeStyle('grind')).toBe('grind');
    expect(coerceThemeStyle('Grind')).toBe('default');
  });

  it('picking it puts its whole bundle in place, the wallpaper on, and a stored one keeps what you changed afterwards', async () => {
    useAppearanceStore.setState({ ...APPEARANCE_DEFAULTS });
    useAppearanceStore.getState().setStyle('grind');
    const s = useAppearanceStore.getState();
    expect({ accent: s.accent, font: s.font, monoFont: s.monoFont, radius: s.radius }).toEqual(styleBundle('grind'));
    expect(s.style).toBe('grind');
    expect(s.styleWallpaper).toBe(true);
    expect(s.plate).toBe('');
    useAppearanceStore.setState({ ...APPEARANCE_DEFAULTS });
  });
});

describe('Grind in the first-paint pipeline', () => {
  beforeEach(() => {
    localStorage.clear();
    document.getElementById('pact-appearance')?.remove();
    delete document.documentElement.dataset.style;
    delete document.documentElement.dataset.wallpaper;
  });

  it('hands the CSS layer its display font and the accent, derived against its own surfaces, in both themes', () => {
    const out = appearanceCss({ style: 'grind', ...styleBundle('grind'), wallpaper: { kind: 'none' }, dim: { light: 0, dark: 0 } });
    expect(out).toContain("--pact-font-display:'Big Shoulders Stencil Display Variable'");
    expect(out).toContain('--brand:oklch(0.84 0.172 90.4)');
    expect(out).toContain('html.dark{');
    expect(out).toContain('--pact-font-sans:');
    expect(out).toContain('--pact-font-mono:');
    expect(out).toContain('--radius:0px');
  });

  it('writes data-style and data-wallpaper="style" for the Day Grid, caches both for first paint, and a wallpaper of your own wins', () => {
    const state = { ...APPEARANCE_DEFAULTS, ...styleBundle('grind'), style: 'grind' as const, styleWallpaper: true };
    applyAppearance(state);
    expect(document.documentElement.dataset.style).toBe('grind');
    expect(document.documentElement.dataset.wallpaper).toBe('style');
    const boot = JSON.parse(localStorage.getItem(BOOT_KEY) ?? '{}');
    expect(boot.style).toBe('grind');
    expect(boot.mode).toBe('style');
    expect(boot.css).toContain('--pact-font-display');
    applyAppearance({ ...state, wallpaper: { kind: 'solid', color: '#101820' } });
    expect(document.documentElement.dataset.wallpaper).toBe('color');
  });

  it('public/theme-init.js puts the cached style on <html> before anything paints', () => {
    const script = read('../../../public/theme-init.js');
    localStorage.setItem(BOOT_KEY, JSON.stringify({ css: 'html:root{--brand:red}', mode: 'style', fonts: '', style: 'grind' }));
    new Function(script)();
    expect(document.documentElement.dataset.style).toBe('grind');
    expect(document.documentElement.dataset.wallpaper).toBe('style');
    document.getElementById('pact-appearance')?.remove();
  });
});

describe('Grind palette (styles/grind.css)', () => {
  it('dark only re-declares tokens light has (it never invents one), and both define every surface, ink, status and ink-block token', () => {
    for (const k of Object.keys(DARK)) expect(Object.keys(LIGHT), k).toContain(k);
    for (const k of [
      ...SURFACES,
      ...INKS,
      ...STATUS_TEXT,
      '--border',
      '--input',
      '--accent',
      '--gr-ink',
      '--gr-paper',
      '--gr-shadow',
      '--gr-focus',
      '--gr-block',
      '--gr-block-ink',
      '--gr-head',
      '--gr-key-shadow',
      '--gr-grid',
      '--gr-grid-major',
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

    it(`${name}: a field’s border (--input) and the frame ink read ≥ 3:1 on the page, cards and popovers`, () => {
      for (const s of ['--background', '--card', '--popover']) {
        expect(contrast(ink(hex(t, '--input')), ink(hex(t, s))), `--input on ${s}`).toBeGreaterThanOrEqual(3);
        expect(contrast(ink(hex(t, '--gr-ink')), ink(hex(t, s))), `--gr-ink on ${s}`).toBeGreaterThanOrEqual(3);
      }
      expect(contrast(ink(hex(t, '--gr-paper')), ink(hex(t, '--gr-ink'))), 'paper lettering on an ink block').toBeGreaterThanOrEqual(4.5);
    });

    it(`${name}: the hard shadow is visible against the page and the cards (≥ 1.5:1), so a card reads as raised`, () => {
      for (const s of ['--background', '--card']) {
        expect(contrast(ink(hex(t, '--gr-shadow')), ink(hex(t, s))), `shadow on ${s}`).toBeGreaterThanOrEqual(1.5);
      }
    });

    it(`${name}: a destructive button’s label reads on its fill, and the hazard colours read on each other`, () => {
      expect(contrast(ink(hex(t, '--destructive-foreground')), ink(hex(t, '--destructive')))).toBeGreaterThanOrEqual(4.5);
      expect(contrast(ink(hex(LIGHT, '--gr-hazard')), ink(hex(LIGHT, '--gr-hazard-ink')))).toBeGreaterThanOrEqual(7);
    });

    it(`${name}: the accent as TEXT — for the bundle’s yellow AND any accent picked afterwards — stays ≥ 4.5:1 on every surface and its soft tint`, () => {
      const surfaces = styleSurfaces('grind');
      const pct = Number(/var\(--brand\) ([\d.]+)%/.exec(t['--brand-soft'] ?? '')?.[1]) / 100;
      expect(pct, '--brand-soft is a percentage of --brand').toBeGreaterThan(0);
      for (const choice of ACCENTS) {
        const label = choice.kind === 'preset' ? choice.id : choice.hex;
        const t2 = deriveAccent(baseColor(choice, name), name, surfaces?.[name]);
        const brand = oklchToRgb(parseOklch(t2['--brand']));
        // light: the style makes accent text ink; dark: the pipeline's own text colour, adapted to this style's surfaces
        const text = name === 'light' ? ink(hex(LIGHT_ONLY, '--brand-text')) : parseOklch(t2['--brand-text']);
        if (name === 'dark') expect(DARK['--brand-text'], 'dark leaves --brand-text to the accent pipeline').toBeUndefined();
        for (const s of SURFACES) {
          expect(contrast(text, ink(hex(t, s))), `${name} ${label} text on ${s}`).toBeGreaterThanOrEqual(4.5);
          const surface = rgbOf(hex(t, s));
          const mix = (a: number, b: number) => Math.round(a * (1 - pct) + b * pct);
          const tinted = rgbToOklch({ r: mix(surface.r, brand.r), g: mix(surface.g, brand.g), b: mix(surface.b, brand.b) });
          expect(contrast(text, tinted), `${name} ${label} text on its soft tint over ${s}`).toBeGreaterThanOrEqual(4.5);
        }
        expect(contrast(parseOklch(t2['--brand-foreground']), parseOklch(t2['--brand'])), `${name} ${label} label on the fill`).toBeGreaterThanOrEqual(4.5);
      }
    });

    it(`${name}: the accent holds ≥ 3:1 against the page where it is the focus ring and the selected block (the yellow, on black)`, () => {
      const t2 = deriveAccent(baseColor(themeStyleById('grind').bundle.accent, name), name, styleSurfaces('grind')?.[name]);
      if (name === 'dark') {
        for (const s of ['--background', '--card', '--popover'])
          expect(contrast(parseOklch(t2['--brand']), ink(hex(t, s))), `brand on ${s}`).toBeGreaterThanOrEqual(3);
        expect(t['--gr-focus']).toBe('var(--brand)');
        expect(t['--gr-block']).toBe('var(--brand)');
      } else {
        // on bone the loud colour is a legend on an ink block, never a fill against the page: the focus ring is ink
        expect(contrast(ink(hex(LIGHT_ONLY, '--ring')), ink(hex(t, '--background')))).toBeGreaterThanOrEqual(3);
        expect(contrast(ink(hex(t, '--gr-focus')), ink(hex(t, '--background')))).toBeGreaterThanOrEqual(3);
        expect(t['--gr-block']).toBe('#0b0b0b');
      }
    });
  }

  it('the tokens the accent pipeline owns in dark (accent text, focus ring) are declared only for bone: a :root declaration would out-rank the pipeline’s html.dark and leave black text on black', () => {
    for (const k of ['--brand-text', '--ring']) {
      expect(LIGHT[k], `${k} in the :root block`).toBeUndefined();
      expect(DARK[k], `${k} in the dark block`).toBeUndefined();
      expect(LIGHT_ONLY[k], `${k} for bone`).toMatch(/^#[0-9a-f]{6}$/i);
    }
    expect(Object.keys(LIGHT_ONLY).sort()).toEqual(['--brand-text', '--ring']);
    expect(css).toContain("html[data-style='grind']:root:not(.dark) {");
    // and nothing the pipeline derives (fill, label on it) is re-declared at all
    for (const k of ['--brand', '--brand-foreground', '--brand-glow']) {
      expect(LIGHT[k], k).toBeUndefined();
      expect(DARK[k], k).toBeUndefined();
    }
  });

  it('in light, the accent as a block legend is lightened to read on ink, whatever accent was picked (≥ 4.5:1 on #0b0b0b)', () => {
    expect(LIGHT['--gr-block-ink']).toBe('oklch(from var(--brand) max(l, 0.84) c h)');
    expect(ink(hex(LIGHT, '--gr-block')).l).toBeLessThan(0.2);
    for (const choice of ACCENTS) {
      const b = fitToGamut(baseColor(choice, 'light'));
      const legend = fitToGamut({ ...b, l: Math.max(b.l, 0.84) });
      expect(contrast(legend, ink('#0b0b0b')), JSON.stringify(choice)).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('ink and bone: black is black, bone is warm paper, the text is the other one; the surfaces are neutral, so the yellow is the only colour', () => {
    expect(ink(hex(DARK, '--background')).l).toBeLessThan(0.2);
    expect(ink(hex(DARK, '--foreground')).l).toBeGreaterThan(0.92);
    expect(ink(hex(LIGHT, '--foreground')).l).toBeLessThan(0.2);
    const bone = ink(hex(LIGHT, '--background'));
    expect(bone.l).toBeGreaterThan(0.9);
    expect(bone.h).toBeGreaterThan(70);
    expect(bone.h).toBeLessThan(110);
    for (const t of [LIGHT, DARK]) {
      for (const k of [...SURFACES, ...INKS]) expect(ink(hex(t, k)).c, k).toBeLessThan(0.03);
    }
    expect(LIGHT['--gr-ink']).toBe(LIGHT['--foreground']);
    expect(DARK['--gr-ink']).toBe(DARK['--foreground']);
  });

  it('dark surfaces step up in lightness: page < card < popover < muted < secondary', () => {
    const ls = SURFACES.map((k) => ink(hex(DARK, k)).l);
    expect(ls).toEqual([...ls].sort((a, b) => a - b));
  });

  it('one signal colour for danger and overdue (a red-orange, hue 20–45), the warning is the hazard yellow, and there is no green', () => {
    for (const t of [LIGHT, DARK]) {
      expect(ink(hex(t, '--destructive')).h).toBeGreaterThan(20);
      expect(ink(hex(t, '--destructive')).h).toBeLessThan(45);
      expect(ink(hex(t, '--destructive-text')).h).toBeGreaterThan(20);
      expect(ink(hex(t, '--destructive-text')).h).toBeLessThan(45);
      expect(hex(t, '--warning').toLowerCase()).toBe(GRIND_YELLOW.toLowerCase());
      // "good" is plain ink: success is neutral
      expect(ink(hex(t, '--success')).c).toBeLessThan(0.02);
      expect(ink(hex(t, '--success-text')).c).toBeLessThan(0.02);
    }
    expect(hex(LIGHT, '--gr-hazard').toLowerCase()).toBe(GRIND_YELLOW.toLowerCase());
    expect(hex(LIGHT, '--gr-hazard-ink')).toBe('#0b0b0b');
    expect(LIGHT['--gr-stripes']).toMatch(/^repeating-linear-gradient\(-45deg, var\(--gr-hazard\) 0 \d+px, var\(--gr-hazard-ink\) \d+px \d+px\)$/);
  });
});

describe('Grind CSS rules', () => {
  it('everything is keyed on html[data-style="grind"], so the other styles are untouched', () => {
    expect(RULES.length).toBeGreaterThan(150);
    for (const r of RULES) {
      for (const sel of selectors(r.selector)) expect(sel, `selector: ${sel}`).toMatch(/^html(\.dark)?\[data-style='grind'\]/);
    }
    const unkeyed = code
      .split('\n')
      .filter((l) => /^[^\s@}].*\{$/.test(l) && !l.includes("[data-style='grind']"))
      .map((l) => l.trim());
    for (const sel of unkeyed) expect(sel, 'unkeyed selector').toMatch(/^(html\[data-style='grind'\]$|50% \{)/);
  });

  it('is printed, not lit: no blur, no glow, no text-shadow, and every shadow is hard (zero blur radius)', () => {
    expect(code).not.toMatch(/(?<![-\w])blur\(/);
    expect(code).not.toMatch(/text-shadow\s*:/);
    expect(code).not.toMatch(/drop-shadow\(/);
    expect(code).not.toMatch(/var\(--[a-z-]*glow\)/);
    for (const r of RULES) {
      for (const d of r.decls) {
        const m = /^box-shadow:\s*(.+)$/.exec(d);
        if (m) for (const blur of shadowBlurs(m[1] as string)) expect(blur, `${r.selector}: ${d}`).toBe(0);
        const bf = /^(-webkit-)?backdrop-filter:\s*(.+)$/.exec(d);
        if (bf) expect(bf[2], `${r.selector} backdrop-filter`).toBe('none');
      }
    }
    for (const t of [LIGHT, DARK]) {
      expect(t['--elev-1']).toBe('0 0 #0000');
      expect(t['--elev-brand']).toMatch(/^\d+px \d+px 0 var\(--gr-shadow\)$/);
      for (const k of ['--elev-2', '--elev-3', '--elev-pop']) expect(shadowBlurs(t[k] as string), k).toEqual([0]);
      for (const k of ['--elev-2', '--elev-3', '--elev-pop']) expect(t[k], k).toMatch(/^\d+px \d+px 0 var\(--gr-shadow\)$/);
      expect(t['--ambient-1']).toBe('transparent');
      expect(t['--ambient-2']).toBe('transparent');
    }
    expect(LIGHT['--sw-blur']).toBe('0px');
  });

  it('has no gradients but the page’s hairline grid and the hazard stripes (hard 45° bands, nothing that fades)', () => {
    const all = [...code.matchAll(/((?:repeating-)?(?:linear|radial|conic)-gradient)\(((?:[^()]|\([^()]*\))*)\)/g)];
    expect(all.length).toBeGreaterThanOrEqual(5);
    for (const m of all) {
      const [, kind, args] = m as unknown as [string, string, string];
      const ok =
        (kind === 'repeating-linear-gradient' && /^-45deg, var\(--gr-hazard\) 0 \d+px, var\(--gr-hazard-ink\) \d+px \d+px$/.test(args)) ||
        (kind === 'linear-gradient' && /^(90deg, )?var\(--gr-grid(-major)?\) 1px, transparent 1px$/.test(args));
      expect(ok, `${kind}(${args})`).toBe(true);
    }
    expect(code).not.toMatch(/radial-gradient|conic-gradient|mask-image/);
    // the only filter is the photocopy on a photo (greyscale, a little harder); nothing blurs, glows or tints
    for (const m of code.matchAll(/(?<![-\w])filter:\s*([^;]+);/g)) expect(m[1], 'filter').toMatch(/^(none( !important)?|grayscale\(1\) contrast\([\d.]+\))$/);
  });

  it('squares everything: every border-radius is 0, and the round things (avatars, dots, pills, the switch) are squared', () => {
    for (const m of code.matchAll(/(?<![-\w])border-radius:\s*([^;]+);/g)) expect(m[1], 'border-radius').toBe('0');
    expect(code).toMatch(/\[class\*='rounded-full'\]\s*\{\s*border-radius: 0;/);
    expect(code).toContain("[role='switch']");
    expect(code).not.toMatch(/9999px|50%\s*;/);
  });

  it('only ever sets text colour from a token (a literal would not follow light/dark or the accent)', () => {
    for (const m of code.matchAll(/(?<![-\w])color:\s*([^;]+);/g)) expect(m[1], 'color value').toMatch(/^(var\(|inherit$)/);
  });

  it('hazard tape appears only where it means something: an overdue task, an overdue row, a destructive confirm, the last minute of a timer', () => {
    const striped = RULES.filter((r) => r.decls.some((d) => d.includes('var(--gr-stripes)')));
    expect(striped.length).toBeGreaterThanOrEqual(4);
    for (const r of striped)
      expect(r.selector, r.selector).toMatch(
        /data-overdue|data-bucket='overdue'|alertdialog'\]:has\(\[data-variant='destructive'\]\)|data-focus-bar\]\[data-low\]/,
      );
    expect(code.match(/var\(--gr-stripes\)/g)?.length).toBe(striped.length);
  });

  it('keys: a frame, a hard shadow, and pressed = 2px down and across with the shadow collapsing', () => {
    const base = RULES.find((r) => r.selector.includes("[data-variant='destructive']") && r.decls.some((d) => d.startsWith('box-shadow')));
    expect(base?.decls).toContain('border: 2px solid var(--gr-ink)');
    expect(base?.decls).toContain('box-shadow: 3px 3px 0 var(--gr-shadow)');
    const pressed = RULES.find((r) => r.selector.includes(':active:not(:disabled)') && r.decls.includes('translate: 2px 2px'));
    expect(pressed).toBeDefined();
    expect(pressed?.decls).toContain('box-shadow: 1px 1px 0 var(--gr-shadow)');
    expect(pressed?.decls).toContain('scale: 1');
  });

  it('fields are boxed with a heavy bottom edge, and the focus is a heavy underline (a bar that grows beneath the box)', () => {
    const field = RULES.find((r) => r.selector.includes('input:not') && r.decls.includes('border-bottom-width: 4px'));
    expect(field?.decls).toContain('border: 2px solid var(--gr-ink)');
    expect(field?.decls).toContain('border-radius: 0');
    const focus = RULES.find((r) => r.selector.includes(':focus-visible') && r.decls.includes('box-shadow: 0 5px 0 0 var(--gr-focus)'));
    expect(focus).toBeDefined();
    expect(RULES.some((r) => r.selector.endsWith(':focus-visible') && r.decls.includes('outline: 3px solid var(--gr-focus)'))).toBe(true);
  });

  it('checkboxes are big squares with an X, and the tick is drawn, never ticked off in a circle', () => {
    const box = RULES.find((r) => r.selector.endsWith("input[type='checkbox']:not(.sr-only)"));
    expect(box?.decls).toContain('width: 1.25em');
    expect(box?.decls).toContain('border-radius: 0');
    const x = RULES.find((r) => r.selector.endsWith("input[type='checkbox']:not(.sr-only)::before"));
    expect(x?.decls.join(';')).toContain('clip-path: polygon(');
  });

  it('a graph-paper grid, 1px lines every 24px and heavier every 96px, on the page when no wallpaper is behind it', () => {
    const grid = RULES.find((r) => r.selector === "html[data-style='grind']:not([data-wallpaper]) body");
    expect(grid?.decls.join(';')).toContain('background-size: 96px 96px, 96px 96px, 24px 24px, 24px 24px');
    expect(grid?.decls.join(';')).toContain('var(--gr-grid-major) 1px');
  });

  it('type: the stencil for the clock, titles and big numbers; tabular numerals everywhere; labels are bold capitals; data is mono', () => {
    const display = RULES.find((r) => r.selector === "html[data-style='grind'] [data-display]");
    expect(display?.decls).toContain('font-family: var(--gr-display)');
    expect(display?.decls).toContain('text-transform: uppercase');
    expect(display?.decls.join(';')).toContain('tabular-nums');
    expect(RULES.find((r) => r.selector === "html[data-style='grind'] body")?.decls).toContain('font-variant-numeric: tabular-nums');
    expect(css).toContain("--gr-display: var(--pact-font-display, 'Big Shoulders Stencil Display Variable'");
    // the stencil's digits are proportional, so a clock digit sits in a fixed cell
    expect(RULES.find((r) => r.selector === "html[data-style='grind'] [data-display] [data-cell]")?.decls).toContain('display: inline-block');
    expect(code).toMatch(/\.font-mono, kbd, code, pre, samp/);
  });

  it('keeps the hooks the components expose', () => {
    for (const hook of [
      '[data-display]',
      '[data-colon]',
      '[data-cell]',
      '[data-logo]',
      '[data-page-header]',
      '[data-ring]',
      '[data-day-burn]',
      '[data-burn-cells]',
      '[data-focus-bar]',
      '[data-overdue]',
      "[data-bucket='overdue']",
      '[data-empty]',
      '[data-gate-icon]',
      '[data-dragging]',
      "[role='tablist']",
      "[role='switch']",
      "[data-variant='primary']",
      '[data-tick',
    ]) {
      expect(css, hook).toContain(hook);
    }
  });

  it('wires into its components: digits in cells, the day-burn strip, the focus bar, the overdue and bucket hooks', () => {
    expect(read('../../features/home/Clock.tsx')).toContain('GrindDigits');
    expect(read('../../features/home/HomeView.tsx')).toContain('<GrindDayBar />');
    expect(read('../../features/timer/TimerView.tsx')).toContain('<GrindFocusBar />');
    expect(read('../../features/kanban/TaskCard.tsx')).toContain("data-overdue={due?.tone === 'overdue' || undefined}");
    expect(read('../../features/home/widgets/TodayWidget.tsx')).toContain('data-bucket={bucket}');
    expect(read('../../features/timer/AnimatedDigits.tsx')).toContain('data-display');
    expect(read('../../features/timer/TimerRing.tsx')).toContain('data-ring');
    expect(read('../../styles/globals.css')).toContain("@import './grind.css'");
  });

  it('respects reduced motion: the only animation is the skeleton’s blink, and it stops under Settings → Animations = Reduced (the OS setting is globals.css’s)', () => {
    const animated = RULES.filter((r) => r.decls.some((d) => /^animation(-name)?\s*:/.test(d) && d !== 'animation: none'));
    expect(animated.map((r) => r.selector)).toEqual(["html[data-style='grind'] .animate-shimmer"]);
    expect(animated[0]?.decls).toContain('animation: gr-blink 1.4s steps(1, end) infinite');
    expect(code).toContain("html[data-style='grind'][data-motion='reduced']");
    expect(RULES.some((r) => r.selector.includes("[data-motion='reduced']") && r.decls.includes('animation: none'))).toBe(true);
    // the clock colon's pulse and the empty-state float are switched off outright
    expect(RULES.some((r) => r.selector.includes('.animate-pulse') && r.decls.includes('animation: none'))).toBe(true);
    expect(read('../../styles/globals.css')).toContain('prefers-reduced-motion: reduce');
    // the style's own 2px key press and the blink are the only motion: no transitions longer than a heartbeat
    for (const m of code.matchAll(/transition-duration:\s*(\d+)ms/g)) expect(Number(m[1])).toBeLessThanOrEqual(100);
  });

  it('lets the wallpaper be the page: cards are opaque (no bleed-through), no blur, and work pages draw the grid behind a heavier veil than Home', () => {
    expect(LIGHT['--sw-card']).toBe('100%');
    expect(LIGHT['--sw-blur']).toBe('0px');
    const home = Number(LIGHT['--sw-scrim']);
    const work = Number(/:has\(main:not\(\[data-section='home'\]\)\) \{[^}]*--sw-scrim:\s*([\d.]+)/.exec(css)?.[1]);
    expect(home).toBeLessThan(0.5);
    expect(work).toBeGreaterThan(home);
    expect(css).toMatch(/html\[data-style='grind'\]\[data-wallpaper\] \.bg-card/);
  });

  describe('Settings → Home → Clock size = Large on a short window', () => {
    /** The caps this style sets on the clock frame, by the window height under which each applies. */
    const caps = RULES.filter((r) => r.selector === "html[data-style='grind'] .home-clock-zoom")
      .map((r) => ({ below: Number(/max-height:\s*(\d+)px/.exec(r.at.join(' '))?.[1]), cap: Number(/--clock-cap-h:\s*([\d.]+)/.exec(r.decls.join(';'))?.[1]) }))
      .sort((a, b) => b.below - a.below);

    // Measured in the browser with Large on (×1.3), at widths where the digits are at their 280px ceiling (a window ≥ 1273px wide):
    //   what sits above the search box, unscaled: the digits + date frame (272px) and the day bar's (132px) → FRAMES
    //   what is fixed: the top bar (56) + the page's top padding (24) + the gap to the box (40) + the box (56) → CHROME
    //   what the page keeps below the box: the Activity tab's strip (36) and a margin of 12 → FOOT
    const FRAMES = 405;
    const CHROME = 176;
    const FOOT = 48;
    const searchBottomFits = (windowHeight: number, zoom: number) => CHROME + FRAMES * zoom + FOOT <= windowHeight;

    it('holds the clock frame back by the window’s height, in steps that never loosen as the window gets shorter, and never below Medium', () => {
      expect(caps.map((c) => c.below)).toEqual([759, 719, 679, 649]);
      expect(caps.map((c) => c.cap)).toEqual([1.2, 1.1, 1.04, 1]);
      for (const c of caps) expect(c.cap, `cap under ${c.below}px`).toBeGreaterThanOrEqual(1); // a cap only ever stops growth: Medium (1) and Small (0.75) are never touched
      expect(caps.map((c) => c.cap)).toEqual([...caps.map((c) => c.cap)].sort((a, b) => b - a));
    });

    it('keeps the search box in view at the bottom edge of every step (1366×650 and 1280×720 included), and a window tall enough for Large gets Large', () => {
      expect(searchBottomFits(760, 1.3)).toBe(true); // no cap from 760px up: ×1.3 fits (it needs ~751)…
      expect(searchBottomFits(740, 1.3)).toBe(false); // …and a window a little shorter than that needs one, so the first cap starts at 759
      expect(searchBottomFits(759 - 39, 1.2), '720px, the lowest window of the 1.2 step').toBe(true);
      expect(searchBottomFits(719 - 39, 1.1), '680px, the lowest window of the 1.1 step').toBe(true);
      expect(searchBottomFits(679 - 29, 1.04), '650px, the lowest window of the 1.04 step').toBe(true);
      expect(searchBottomFits(650, 1.04)).toBe(true); // 1366×650
      expect(searchBottomFits(720, 1.2)).toBe(true); // 1280×720
      expect(searchBottomFits(720, 1.3), 'without the cap 1280×720 would push it out of view').toBe(false);
      expect(searchBottomFits(650, 1.3), 'without the cap 1366×650 would push it out of view').toBe(false);
      // under 650px it is Medium, which is what the page was before sizes existed (and no cap here can make that fit a shorter window)
      expect(caps.at(-1)?.cap).toBe(1);
    });

    it('speaks the contract homeSize.css offers a style: it sets --clock-cap-h on the frame and the frame reads it', () => {
      const sizes = read('../../features/home/homeSize.css');
      expect(sizes).toContain('--clock-cap-h');
      expect(sizes).toMatch(/--clock-z:\s*min\((?:[^()]|\([^()]*\))*var\(--clock-cap-h\)/);
      expect(sizes).toMatch(/\.home-clock-zoom \{[^}]*zoom:\s*var\(--clock-z\)/);
      // …and nowhere is it looser than homeSize.css's own at the heights where both apply (it caps at 1.15 under 560px and 1 under 480px)
      for (const c of caps.filter((x) => x.below <= 559)) expect(c.cap).toBeLessThanOrEqual(1.15);
      expect(read('../../features/home/ClockFrame.tsx')).toContain('home-clock-zoom');
    });
  });
});
