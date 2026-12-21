import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { hasScene } from '@/features/stylewall/registry';
import { contrast, type Oklch, parseHex, type Rgb, rgbToOklch } from '@/lib/oklch';
import { APPEARANCE_DEFAULTS, useAppearanceStore } from '@/store/useAppearanceStore';
import { ACCENT_PRESETS, type AccentChoice, accentCss, baseColor, deriveAccent } from './accent';
import { appearanceCss, applyAppearance, BOOT_KEY } from './apply';
import { fontById, interfaceFonts } from './fonts';
import { RADIUS_SCALE } from './radius';
import {
  coerceThemeStyle,
  isThemeStyleId,
  retiredStyleSuccessor,
  styleBundle,
  styleCss,
  styleSurfaces,
  styleTones,
  styleWallpaperDef,
  THEME_STYLE_IDS,
  themeStyleById,
  toneAttribute,
} from './themeStyle';

const read = (rel: string) => readFileSync(resolve(__dirname, rel), 'utf8');
const css = read('../../styles/stark.css');
const code = css.replace(/\/\*[\s\S]*?\*\//g, '');

/** The custom properties declared in the block that starts with `selector`. */
function tokens(selector: string): Record<string, string> {
  const start = css.indexOf(`${selector} {`);
  expect(start, `block ${selector}`).toBeGreaterThanOrEqual(0);
  const body = css.slice(css.indexOf('{', start) + 1, css.indexOf('\n}', start));
  return Object.fromEntries([...body.matchAll(/(--[a-z0-9-]+):\s*([^;]+);/g)].map((m) => [m[1] as string, (m[2] as string).trim()]));
}
const LIGHT = tokens("html[data-style='stark']:root");
const DARK = tokens("html.dark[data-style='stark']");

const rgbOf = (hex: string): Rgb => parseHex(hex) as Rgb;
const ink = (hex: string): Oklch => rgbToOklch(rgbOf(hex));
const hex = (t: Record<string, string>, k: string) => {
  const v = t[k];
  expect(v, k).toMatch(/^#[0-9a-f]{6}$/i);
  return v as string;
};
/** `rgb(r g b / a%)` laid over an opaque surface. */
function over(alphaRgb: string, surface: string): Oklch {
  const m = /rgb\((\d+) (\d+) (\d+) \/ (\d+)%\)/.exec(alphaRgb) as RegExpExecArray;
  const a = Number(m[4]) / 100;
  const s = rgbOf(surface);
  const mix = (top: string | undefined, under: number) => Math.round(Number(top) * a + under * (1 - a));
  return rgbToOklch({ r: mix(m[1], s.r), g: mix(m[2], s.g), b: mix(m[3], s.b) });
}

const SURFACES = ['--background', '--card', '--popover', '--muted', '--secondary'];
const INKS = ['--foreground', '--card-foreground', '--popover-foreground', '--secondary-foreground', '--muted-foreground', '--subtle-foreground'];
const STATUS_TEXT = ['--success-text', '--warning-text', '--destructive-text'];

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
const NO_PREF = '@media (prefers-reduced-motion: no-preference)';

/** The only shadows the layer draws: none, the search box's second pixel of underline, a pressed button's frame, the current section's bar (left in a column, under it in a strip). All ink, none blurred. */
const HAIRLINES = ['none', '0 1px 0 0 var(--st-ink)', 'inset 0 0 0 1px var(--st-ink)', 'inset 2px 0 0 var(--st-ink)', 'inset 0 -2px 0 var(--st-ink)'];

/** The blur radius of every shadow in a `box-shadow` value (the third length), 0 when a shadow has fewer. */
const shadowBlurs = (value: string): number[] =>
  selectors(value).map((sh) => {
    const lengths = sh
      .replace(/(var|rgb|oklch|color-mix)\([^)]*\)/g, '')
      .split(/\s+/)
      .filter((t) => /^-?[\d.]+(px)?$/.test(t));
    return lengths.length >= 3 ? Number.parseFloat(lengths[2] as string) : 0;
  });

describe('Stark in the registry', () => {
  const st = themeStyleById('stark');

  it('is named Stark in exactly one place, listed last (where the retired Kailash stood), with a plain description that names no company', () => {
    expect(THEME_STYLE_IDS.at(-1)).toBe('stark');
    expect(THEME_STYLE_IDS.slice(0, 6)).toEqual(['default', 'dotmatrix', 'ultramarine', 'dusk', 'grind', 'petal']);
    expect(isThemeStyleId('stark')).toBe(true);
    expect(coerceThemeStyle('stark')).toBe('stark');
    expect(coerceThemeStyle('Stark')).toBe('default'); // ids are exact
    expect(st.id).toBe('stark');
    expect(st.label).toBe('Stark');
    expect(st.description.length).toBeGreaterThan(40);
    expect(st.description).not.toMatch(/nothing|nous|hermes|spotify|google|apple|microsoft|netflix|marvel|disney|muji|helvetica/i);
    // the label is spelled out in the registry only: the picker, the store, the commands, the effect and the accent rows all read it from there
    for (const f of [
      './apply.ts',
      '../../store/useAppearanceStore.ts',
      '../../features/settings/StylePicker.tsx',
      '../../features/settings/AccentPicker.tsx',
      '../../features/settings/OmniEffectPicker.tsx',
      '../../components/omnibox/OmniFx.tsx',
      '../../app/appearanceCommands.ts',
      '../../features/stylewall/StyleWallpaper.tsx',
    ]) {
      expect(read(f), f).not.toMatch(/\bStark\b/);
    }
    expect(read('./themeStyle.ts').match(/label: 'Stark'/g)).toHaveLength(1);
  });

  it('its bundle is the ink: the graphite accent, Inter over Geist Mono, square corners; it asks for no display face (the clock is Inter, light)', () => {
    expect(st.bundle).toEqual({ accent: { kind: 'preset', id: 'graphite' }, font: 'inter', monoFont: 'geist-mono', radius: 'none' });
    expect(fontById(st.bundle.font)?.category).toBe('sans');
    expect(interfaceFonts().some((f) => f.id === 'inter')).toBe(true);
    expect(fontById(st.bundle.monoFont)?.category).toBe('mono');
    expect(st.fonts).toEqual([]);
    expect(styleCss('stark')).toBe('');
    expect(RADIUS_SCALE[st.bundle.radius].lg).toBe(0);
    // the weights the CSS layer asks for exist in the face (a variable font: every weight from 100 to 900)
    expect(fontById('inter')?.source).toBe('variable');
    const weights = [...code.matchAll(/font-weight:\s*(\d+)/g)].map((m) => Number(m[1]));
    expect(Math.min(...weights)).toBeGreaterThanOrEqual(100);
    expect(Math.max(...weights)).toBeLessThanOrEqual(900);
    expect(code).toMatch(/\[data-display\] \{[^}]*font-weight: 200/);
  });

  it('Inter is bundled (Fontsource, SIL OFL) and the loader finds its file', () => {
    const root = '../../../node_modules/@fontsource-variable/inter';
    expect(() => read(`${root}/files/inter-latin-wght-normal.woff2`)).not.toThrow();
    expect((JSON.parse(read(`${root}/package.json`)) as { license: string }).license).toBe('OFL-1.1');
    expect(JSON.parse(read('../../../package.json')).dependencies['@fontsource-variable/inter']).toBeDefined();
    expect(read('./fontLoader.ts')).not.toMatch(/'!\/node_modules\/@fontsource-variable\/\{[^}]*inter/);
  });

  it('has no wallpaper scene, no tones and no plates: the page is flat colour, and the usual solid / gradient / picture wallpapers are all it offers', () => {
    expect(st.wallpaper).toBeUndefined();
    expect(styleWallpaperDef('stark')).toBeUndefined();
    expect(st.tones).toBeUndefined();
    expect(styleTones('stark')).toEqual([]);
    expect(toneAttribute('stark', 'black')).toBe('');
    expect(hasScene('stark')).toBe(false);
    expect(hasScene('kailash')).toBe(false);
  });

  it('draws in ink alone and draws no search bar effect — and says so, so no row offers what would do nothing', () => {
    expect(st.inkOnly).toBe(true);
    expect(st.noEffects).toBe(true);
    for (const id of THEME_STYLE_IDS) if (id !== 'stark') expect(themeStyleById(id).inkOnly, id).toBeUndefined();
    for (const id of THEME_STYLE_IDS) if (id !== 'stark') expect(themeStyleById(id).noEffects, id).toBeUndefined();
    expect(read('../../components/omnibox/OmniFx.tsx')).toContain('noEffects');
    expect(read('../../features/settings/OmniEffectPicker.tsx')).toContain('noEffects');
    expect(read('../../features/settings/AccentPicker.tsx')).toContain('inkOnly');
  });

  it('declares the surfaces the accent is adapted to, and they are exactly the ones the CSS paints', () => {
    expect(st.surfaces?.light).toEqual(SURFACES.map((k) => hex(LIGHT, k)));
    expect(st.surfaces?.dark).toEqual(SURFACES.map((k) => hex(DARK, k)));
    expect(styleSurfaces('stark')?.light).toHaveLength(5);
    expect(styleSurfaces('stark')?.dark).toHaveLength(5);
  });

  it('the picker preview draws the same palette as the CSS (so the card shows what you get), bare, in Inter', () => {
    for (const [p, t] of [
      [st.preview.light, LIGHT],
      [st.preview.dark, DARK],
    ] as const) {
      expect(p.bg).toBe(t['--background']);
      expect(p.card).toBe(t['--card']);
      expect(p.ink).toBe(t['--foreground']);
      expect(p.muted).toBe(t['--muted-foreground']);
      expect(over(p.line, hex(t, '--background')).l).not.toBe(ink(hex(t, '--background')).l); // a visible hairline
    }
    expect(st.preview.bare).toBe(true);
    expect(st.preview.displayFont).toBe('inter');
    expect(st.preview.displayWeight).toBe(200);
    expect(st.preview.texture).toBe('none');
    expect(st.preview.wallpaperStill).toBeUndefined();
    expect(st.preview.art).toBeUndefined();
  });

  it('a stored “kailash” (the style this one replaced) opens as Stark, and nothing else changes', () => {
    expect(retiredStyleSuccessor('kailash')).toBe('stark');
    expect(coerceThemeStyle('kailash')).toBe('stark');
    expect(retiredStyleSuccessor('stark')).toBeUndefined();
    expect(coerceThemeStyle('Kailash')).toBe('default');
    expect(coerceThemeStyle('stoic')).toBe('ultramarine');
    expect(coerceThemeStyle('terminal')).toBe('dusk');
    expect(coerceThemeStyle('constructor')).toBe('default');
  });

  it('picking it puts its whole bundle in place, and goes back to the stock look when another style is picked', () => {
    useAppearanceStore.setState({ ...APPEARANCE_DEFAULTS });
    useAppearanceStore.getState().setStyle('stark');
    const s = useAppearanceStore.getState();
    expect({ accent: s.accent, font: s.font, monoFont: s.monoFont, radius: s.radius }).toEqual(styleBundle('stark'));
    expect(s.style).toBe('stark');
    expect(s.plate).toBe('');
    expect(s.styleTone).toBe('');
    useAppearanceStore.getState().setStyle('default');
    expect(useAppearanceStore.getState().radius).toBe('md');
    useAppearanceStore.setState({ ...APPEARANCE_DEFAULTS });
  });
});

describe('Stark in the first-paint pipeline', () => {
  beforeEach(() => {
    localStorage.clear();
    document.getElementById('pact-appearance')?.remove();
    delete document.documentElement.dataset.style;
    delete document.documentElement.dataset.wallpaper;
    delete document.documentElement.dataset.tone;
  });

  it('hands the CSS layer the accent, the fonts and square corners — and no display face, no tone', () => {
    const out = appearanceCss({ style: 'stark', ...styleBundle('stark'), wallpaper: { kind: 'none' }, dim: { light: 0, dark: 0 } });
    expect(out).toContain('--brand:');
    expect(out).toContain('html.dark{');
    expect(out).toContain("--pact-font-sans:'Inter Variable'");
    expect(out).toContain('--radius:0px');
    expect(out).not.toContain('--pact-font-display');
    expect(out).not.toContain('--wp-dim'); // no wallpaper of its own: nothing to dim
  });

  it('writes data-style, and no wallpaper mode or tone, into the page and the boot cache', () => {
    applyAppearance({ ...APPEARANCE_DEFAULTS, ...styleBundle('stark'), style: 'stark' });
    expect(document.documentElement.dataset.style).toBe('stark');
    expect(document.documentElement.dataset.wallpaper).toBeUndefined();
    expect(document.documentElement.dataset.tone).toBeUndefined();
    const boot = JSON.parse(localStorage.getItem(BOOT_KEY) ?? '{}');
    expect(boot.style).toBe('stark');
    expect(boot.mode).toBe('');
    expect(boot.tone).toBeUndefined();
    expect(boot.css).toContain('--pact-font-sans');
  });

  it('a wallpaper of your own is the only wallpaper it has, and it wins as it does in every style', () => {
    applyAppearance({ ...APPEARANCE_DEFAULTS, ...styleBundle('stark'), style: 'stark', wallpaper: { kind: 'solid', color: '#101820' } });
    expect(document.documentElement.dataset.wallpaper).toBe('color');
    expect(document.documentElement.dataset.style).toBe('stark');
  });

  it('public/theme-init.js puts the cached style on <html> before anything paints, and maps a cached Kailash to Stark (without its tone)', () => {
    const script = read('../../../public/theme-init.js');
    localStorage.setItem(BOOT_KEY, JSON.stringify({ css: 'html:root{--brand:red}', mode: '', fonts: '', style: 'stark' }));
    new Function(script)();
    expect(document.documentElement.dataset.style).toBe('stark');
    expect(document.documentElement.dataset.tone).toBeUndefined();
    delete document.documentElement.dataset.style;
    document.getElementById('pact-appearance')?.remove();
    localStorage.setItem(BOOT_KEY, JSON.stringify({ css: '', mode: 'style', fonts: '', style: 'kailash', tone: 'black' }));
    new Function(script)();
    expect(document.documentElement.dataset.style).toBe('stark');
    expect(document.documentElement.dataset.tone).toBeUndefined();
    expect(script).toContain("kailash: 'stark'");
    document.getElementById('pact-appearance')?.remove();
  });
});

describe('Stark palette (styles/stark.css)', () => {
  it('dark only re-declares tokens light has (it never invents one), and both define every surface, ink, status and accent token that differs by theme', () => {
    for (const k of Object.keys(DARK)) expect(Object.keys(LIGHT), k).toContain(k);
    for (const k of [
      ...SURFACES,
      ...INKS,
      ...STATUS_TEXT,
      '--brand',
      '--brand-foreground',
      '--brand-text',
      '--brand-soft',
      '--ring',
      '--border',
      '--input',
      '--accent',
      '--st-ink',
      '--st-paper',
      '--st-veil',
    ]) {
      expect(Object.keys(LIGHT), `light ${k}`).toContain(k);
      expect(Object.keys(DARK), `dark ${k}`).toContain(k);
    }
    // what is the same in both themes is declared once, in the :root block
    for (const k of [
      '--brand-glow',
      '--elev-1',
      '--elev-2',
      '--elev-3',
      '--elev-pop',
      '--elev-brand',
      '--ambient-1',
      '--ambient-2',
      '--sw-card',
      '--sw-blur',
    ]) {
      expect(Object.keys(LIGHT), `light ${k}`).toContain(k);
      expect(Object.keys(DARK), `dark ${k}`).not.toContain(k);
    }
  });

  for (const [name, t] of [
    ['light', LIGHT],
    ['dark', DARK],
  ] as const) {
    const all = { ...LIGHT, ...t };

    it(`${name}: text stays ≥ 4.5:1 on every surface (ink, muted, subtle, status text)`, () => {
      for (const k of [...INKS, ...STATUS_TEXT]) {
        for (const s of SURFACES) expect(contrast(ink(hex(all, k)), ink(hex(all, s))), `${name} ${k} on ${s}`).toBeGreaterThanOrEqual(4.5);
      }
    });

    it(`${name}: a field’s border (--input), the ink and the ring read ≥ 3:1 on the page, cards and popovers`, () => {
      for (const s of ['--background', '--card', '--popover']) {
        expect(contrast(over(all['--input'] as string, hex(all, s)), ink(hex(all, s))), `--input on ${s}`).toBeGreaterThanOrEqual(3);
        expect(contrast(ink(hex(all, '--ring')), ink(hex(all, s))), `--ring on ${s}`).toBeGreaterThanOrEqual(3);
        expect(contrast(ink(hex(all, '--st-ink')), ink(hex(all, s))), `ink on ${s}`).toBeGreaterThanOrEqual(7);
      }
      expect(contrast(ink(hex(all, '--st-paper')), ink(hex(all, '--st-ink'))), 'paper lettering on an ink block').toBeGreaterThanOrEqual(7);
    });

    it(`${name}: a destructive button’s label reads on its fill`, () => {
      expect(contrast(ink(hex(all, '--destructive-foreground')), ink(hex(all, '--destructive')))).toBeGreaterThanOrEqual(4.5);
    });

    it(`${name}: the accent IS the ink — a fill, its lettering, the text colour, the ring — and every one of them reads whatever accent was picked`, () => {
      expect(all['--brand']).toBe(all['--st-ink']);
      expect(all['--brand-text']).toBe(all['--st-ink']);
      expect(all['--ring']).toBe(all['--st-ink']);
      expect(all['--brand-foreground']).toBe(all['--st-paper']);
      expect(contrast(ink(hex(all, '--brand-foreground')), ink(hex(all, '--brand')))).toBeGreaterThanOrEqual(7);
      for (const s of SURFACES) expect(contrast(ink(hex(all, '--brand-text')), ink(hex(all, s))), `${name} accent text on ${s}`).toBeGreaterThanOrEqual(7);
      // the quiet tint is ink at a few percent, never a colour, and the text on it still reads
      const soft = /^rgb\((\d+) (\d+) (\d+) \/ (\d+)%\)$/.exec(all['--brand-soft'] as string) as RegExpExecArray;
      expect(soft[1] === soft[2] && soft[2] === soft[3], 'a grey tint').toBe(true);
      expect(Number(soft[4])).toBeLessThanOrEqual(12);
      for (const s of SURFACES)
        expect(
          contrast(ink(hex(all, '--brand-text')), over(all['--brand-soft'] as string, hex(all, s))),
          `${name} text on the tint over ${s}`,
        ).toBeGreaterThanOrEqual(7);
      expect(all['--brand-glow']).toBe('transparent');
    });

    it(`${name}: flat — every elevation is "none" and there is no ambient wash`, () => {
      for (const k of ['--elev-1', '--elev-2', '--elev-3', '--elev-pop', '--elev-brand']) expect(all[k], `${name} ${k}`).toBe('0 0 #0000');
      expect(all['--ambient-1']).toBe('transparent');
      expect(all['--ambient-2']).toBe('transparent');
      expect(all['--sw-blur']).toBe('0px');
    });

    it(`${name}: the hairline is visible but faint, and a veil is the page colour`, () => {
      const m = /rgb\((\d+) (\d+) (\d+) \/ (\d+)%\)/.exec(all['--border'] as string) as RegExpExecArray;
      expect(Number(m[4])).toBeGreaterThanOrEqual(14);
      expect(Number(m[4])).toBeLessThanOrEqual(24);
      const v = /rgb\((\d+) (\d+) (\d+) \/ (\d+)%\)/.exec(all['--st-veil'] as string) as RegExpExecArray;
      const page = rgbOf(hex(all, '--background'));
      expect([Number(v[1]), Number(v[2]), Number(v[3])]).toEqual([page.r, page.g, page.b]);
    });
  }

  it('pure paper and pure ink: white and black in light, black and white in dark; the card and the popover ARE the page', () => {
    expect(LIGHT['--background']).toBe('#ffffff');
    expect(LIGHT['--foreground']).toBe('#000000');
    expect(DARK['--background']).toBe('#000000');
    expect(DARK['--foreground']).toBe('#ffffff');
    for (const t of [LIGHT, DARK]) {
      const all = { ...LIGHT, ...t };
      expect(all['--card']).toBe(all['--background']);
      expect(all['--popover']).toBe(all['--background']);
      expect(all['--card-foreground']).toBe(all['--foreground']);
    }
  });

  it('no colour: every surface and every ink is a neutral grey (chroma 0)', () => {
    for (const t of [LIGHT, DARK]) {
      const all = { ...LIGHT, ...t };
      for (const k of [...SURFACES, ...INKS, '--success', '--success-text', '--warning', '--warning-text', '--st-ink', '--st-paper'])
        expect(ink(hex(all, k)).c, k).toBeLessThan(0.002);
    }
  });

  it('danger is the one colour left: a plain red, never a wash (no tinted fill behind it)', () => {
    for (const t of [LIGHT, DARK]) {
      const all = { ...LIGHT, ...t };
      for (const k of ['--destructive', '--destructive-text']) {
        expect(ink(hex(all, k)).c, k).toBeGreaterThan(0.1);
        expect(ink(hex(all, k)).h, k).toBeGreaterThan(15);
        expect(ink(hex(all, k)).h, k).toBeLessThan(40);
      }
      expect(all['--destructive-soft']).toBe('transparent');
    }
  });

  it('dark surfaces step up in lightness: page < card ≤ popover < muted < secondary', () => {
    const ls = SURFACES.map((k) => ink(hex(DARK, k)).l);
    expect(ls).toEqual([...ls].sort((a, b) => a - b));
    expect(ink(hex(DARK, '--muted')).l).toBeGreaterThan(ink(hex(DARK, '--background')).l);
  });

  it('the accent the person picked changes nothing here: every token the pipeline writes for it is fixed again by this layer, which out-ranks the pipeline', () => {
    // the pipeline writes html:root / html.dark (0,1,1); this layer's blocks are html[data-style]:root / html.dark[data-style] (0,2,1)
    expect(css).toContain("html[data-style='stark']:root {");
    expect(css).toContain("html.dark[data-style='stark'] {");
    const choices: AccentChoice[] = [
      ...ACCENT_PRESETS.map((p): AccentChoice => ({ kind: 'preset', id: p.id })),
      ...['#ff0000', '#00ff00', '#0000ff', '#ffff00', '#ffffff', '#000000', '#808080', '#3a3aff', '#d71921'].map(
        (h): AccentChoice => ({ kind: 'custom', hex: h }),
      ),
    ];
    for (const choice of choices) {
      const light = Object.keys(deriveAccent(baseColor(choice, 'light'), 'light', styleSurfaces('stark')?.light));
      const dark = Object.keys(deriveAccent(baseColor(choice, 'dark'), 'dark', styleSurfaces('stark')?.dark));
      expect(dark, JSON.stringify(choice)).toEqual(light);
      // light's block fixes all of them (and it out-ranks the pipeline's html.dark block for the ones dark does not repeat); dark's block fixes the ones that differ
      for (const k of light) expect(Object.keys(LIGHT), `${k} in the :root block`).toContain(k);
    }
    for (const k of ['--brand', '--brand-foreground', '--brand-text', '--brand-soft', '--ring'])
      expect(Object.keys(DARK), `${k} in the dark block`).toContain(k);
    expect(accentCss({ kind: 'preset', id: 'orange' }, styleSurfaces('stark'))).toContain('--brand:');
  });
});

describe('Stark CSS rules', () => {
  it('everything is keyed on html[data-style="stark"], so the other styles are untouched', () => {
    expect(RULES.length).toBeGreaterThan(90);
    for (const r of RULES) {
      for (const sel of selectors(r.selector)) expect(sel, `selector: ${sel}`).toMatch(/^html(\.dark)?\[data-style='stark'\]/);
    }
    const unkeyed = code
      .split('\n')
      .filter((l) => /^[^\s@}].*\{$/.test(l) && !l.includes("[data-style='stark']"))
      .map((l) => l.trim());
    for (const sel of unkeyed) expect(sel, 'unkeyed selector').toMatch(/^(0%,$|50% \{)/);
  });

  it('is imported by globals.css, after the other styles — and the retired Kailash layer is gone', () => {
    const g = read('../../styles/globals.css');
    expect(g).toContain("@import './stark.css';");
    expect(g.indexOf("@import './stark.css'")).toBeGreaterThan(g.indexOf("@import './petal.css'"));
    expect(g).not.toMatch(/kailash/i);
  });

  it('has no gradient anywhere, no blur, no glow, no text-shadow, no drop shadow: it is printed, not lit', () => {
    const declared = RULES.flatMap((r) => r.decls).join(';'); // (a selector may mention the gradient it is flattening: an avatar's inline one)
    expect(declared).not.toMatch(/(?:linear|radial|conic)-gradient/);
    expect(code).not.toMatch(/mask-image/);
    expect(code).not.toMatch(/(?<![-\w])blur\(/);
    expect(code).not.toMatch(/text-shadow\s*:/);
    expect(code).not.toMatch(/drop-shadow\(/);
    expect(code).not.toMatch(/var\(--[a-z-]*glow\)/);
    for (const r of RULES) {
      for (const d of r.decls) {
        const bf = /^(-webkit-)?backdrop-filter:\s*(.+)$/.exec(d);
        if (bf) expect(bf[2], `${r.selector} backdrop-filter`).toBe('none');
      }
    }
  });

  it('the band on a profile card — a gradient of the accent in every other style — is a flat slab here, because the accent is ink and the gradient would be grey', () => {
    // (the component's gradient is the one place a Tailwind gradient utility reaches a card in a style whose accent has no colour; found in the
    // dev cards harness: a diagonal grey wash across the top of every profile card)
    expect(read('../../components/ProfileCard.tsx')).toMatch(/aria-hidden="true" className="h-14 bg-gradient-to-br from-brand\/35 /);
    const band = RULES.find((r) => r.selector === "html[data-style='stark'] [aria-hidden='true'][class*='bg-gradient-to-br'][class*='from-brand']");
    expect(band?.decls).toEqual(['background-image: none', 'background-color: var(--muted)']);
  });

  it('an avatar’s ink fill stops at its padding box, so the ring a profile card draws round it (border-4 in the card’s colour) does not show a hairline of ink at its edge', () => {
    const tile = RULES.find((r) => r.selector === "html[data-style='stark'] .text-white[style*='linear-gradient(135deg, oklch(']");
    expect(tile?.decls).toContain('background: var(--st-ink) padding-box !important');
    expect(read('../../components/ProfileCard.tsx')).toContain('border-4 border-popover');
  });

  it('every shadow is a hairline: no blur radius, never a spread of more than a pixel, only ink', () => {
    for (const r of RULES) {
      for (const d of r.decls) {
        const m = /^box-shadow:\s*(.+)$/.exec(d);
        if (!m) continue;
        const v = m[1] as string;
        for (const blur of shadowBlurs(v)) expect(blur, `${r.selector}: ${d}`).toBe(0);
        expect(HAIRLINES, `${r.selector}: ${d}`).toContain(v);
      }
    }
  });

  it('the only filters are none, the grey of a photograph (and the white-on-black of a mark) and the inversion of a mark in dark; nothing blurs, glows or tints', () => {
    for (const m of code.matchAll(/(?<![-\w])filter:\s*([^;]+);/g)) {
      expect(m[1], 'filter').toMatch(/^(none( !important)?|grayscale\(1\)( contrast\(1\.15\))?|grayscale\(1\) invert\(1\))$/);
    }
    expect(code).not.toMatch(/mix-blend-mode:\s*(?!normal)/);
  });

  it('corners come from the roundness setting (sharp by default), never from fixed radii: the round things (avatars, dots, the switch) follow it too', () => {
    for (const m of code.matchAll(/(?<![-\w])border-radius:\s*([^;]+);/g)) expect(m[1], 'radius').toMatch(/^(0|var\(--radius-(xs|sm|md|lg)\))$/);
    expect(code).toMatch(/\[class\*='rounded-full'\],[^{]*\[class\*='rounded-r-full'\][^{]*\{\s*border-radius: var\(--radius-sm\);/);
    expect(code).not.toMatch(/9999px|50%\s*;/);
  });

  it('only ever sets text colour from a token (a literal would not follow light/dark)', () => {
    for (const m of code.matchAll(/(?<![-\w])color:\s*([^;]+);/g)) expect(m[1], 'color value').toMatch(/^(var\(|inherit$|transparent$)/);
    // …and there is no colour literal of any kind in a rule: the palette lives in the token blocks
    const outsideTokens = RULES.filter((r) => !/^html(\.dark)?\[data-style='stark'\](:root)?$/.test(r.selector));
    for (const r of outsideTokens)
      for (const d of r.decls)
        expect(d.replace('#0000', ''), `${r.selector}: ${d}`).not.toMatch(/#[0-9a-f]{3,8}\b|(?<![-\w])(?:rgb|rgba|hsl|oklch)\((?!\s*from)/i);
  });

  it('selection and the primary button are inversions of ink on paper; the focus is a crisp 2px ink outline, 2px away', () => {
    expect(RULES.find((r) => r.selector === "html[data-style='stark'] ::selection")?.decls).toEqual(['background: var(--st-ink)', 'color: var(--st-paper)']);
    const primary = RULES.find((r) => r.selector === "html[data-style='stark'] [data-variant='primary']");
    expect(primary?.decls).toContain('background: var(--st-ink)');
    expect(primary?.decls).toContain('color: var(--st-paper)');
    const focus = RULES.find(
      (r) =>
        r.selector.startsWith("html[data-style='stark'] :focus-visible:not(:is(input, textarea)[class*='bg-transparent'])") &&
        r.decls.includes('outline: 2px solid var(--st-ink)'),
    );
    expect(focus).toBeDefined();
    expect(RULES.some((r) => r.decls.includes('outline-offset: 2px') && r.selector.includes(':focus-visible'))).toBe(true);
    // a control that draws its ring inside (the tabs, the bottom bar) keeps its own offset
    expect(css).toContain("[class*='-outline-offset-']");
  });

  it('the highlighted menu row, the chosen palette result and the tooltip are inversions; the one you are on in a tab list is heavier and underlined by a 2px ink rule', () => {
    for (const sel of [
      "[role='menuitem'], [role='option'], [role='menuitemradio'], [role='menuitemcheckbox'])[data-highlighted]",
      '.popup-motion[data-side]',
    ]) {
      const r = RULES.find((x) => x.selector.includes(sel));
      expect(r?.decls, sel).toContain('background: var(--st-ink)');
      expect(r?.decls, sel).toContain('color: var(--st-paper)');
    }
    const underline = RULES.find((r) => r.selector.endsWith("[role='tablist'] > span[class*='ring-1']"));
    expect(underline?.decls).toContain('height: 2px');
    expect(underline?.decls).toContain('background: var(--st-ink)');
    expect(RULES.find((r) => r.selector.endsWith("[role='tab'][data-active]"))?.decls).toContain('font-weight: 600');
  });

  it('links are underlined, and icons are drawn at 1.5', () => {
    const link = RULES.find((r) => r.selector.includes('text-brand-text') && r.selector.includes('a:where'));
    expect(link?.decls).toContain('text-decoration-line: underline');
    expect(RULES.find((r) => r.selector === "html[data-style='stark'] svg.lucide")?.decls).toContain('stroke-width: 1.5');
  });

  it('a card is the page colour inside a hairline, a settings list is no box at all (a rule of ink and rows between hairlines), a popup is framed in ink', () => {
    expect(RULES.find((r) => r.selector === "html[data-style='stark'] .bg-card.border")?.decls).toContain('border-color: var(--border)');
    const list = RULES.find((r) => r.selector.includes('section[aria-labelledby] > div.divide-y'));
    expect(list?.decls).toContain('border-width: 1px 0 0 0');
    expect(list?.decls).toContain('border-color: var(--st-ink)');
    expect(list?.decls).toContain('background: transparent');
    const popup = RULES.find(
      (r) => r.selector.includes("[role='dialog']") && r.selector.includes('.bg-popover.border') && r.decls.includes('border-color: var(--st-ink)'),
    );
    expect(popup).toBeDefined();
  });

  it('Home’s search box is a single line under the words (no box, no glow), the clock is the biggest and the lightest thing, the colon does not pulse', () => {
    const search = RULES.find((r) => r.selector === "html[data-style='stark'] form[role='search']");
    expect(search?.decls).toContain('border-width: 0 0 1px 0');
    expect(search?.decls).toContain('background: transparent');
    expect(search?.decls).toContain('box-shadow: none');
    expect(RULES.find((r) => r.selector === "html[data-style='stark'] [data-display]")?.decls).toContain('font-weight: 200');
    const colon = RULES.find((r) => r.selector.includes('[data-colon]'));
    expect(colon?.decls).toContain('animation: none');
    // (the rule finds the big digits by the class the digital clock gives them: if that markup changes, this says so)
    expect(read('../../features/home/Clock.tsx')).toContain('text-[clamp(64px,11vw,112px)]');
    const size = RULES.find((r) => r.selector.includes("main[data-section='home'] [data-display] > span[class*='11vw']"));
    expect(Number(/clamp\((\d+)px, [\d.]+vw, (\d+)px\)/.exec(size?.decls.join(' ') ?? '')?.[2])).toBeGreaterThan(112); // bigger than the default look's 112
  });

  it('labels are small tracked capitals; numbers are tabular; the interface face is the bundle’s, with no other family named', () => {
    const labels = RULES.find((r) => r.decls.includes('text-transform: uppercase') && r.selector.includes('th'));
    expect(labels?.decls).toContain('font-size: 11px');
    expect(labels?.decls).toContain('letter-spacing: 0.12em');
    expect(RULES.find((r) => r.selector === "html[data-style='stark'] [data-display]")?.decls).toContain('font-variant-numeric: tabular-nums');
    expect(code).not.toMatch(/font-family:/); // the face is --font-sans (the bundle), the mono is --font-mono: this layer names none
  });

  it('is calm: the only animation is the loading slab’s slow breathe, and it runs only when motion is welcome (OS) and not under the in-app “Reduced”', () => {
    const animated = RULES.filter((r) => r.decls.some((d) => /^animation(-name)?\s*:/.test(d) && d !== 'animation: none'));
    expect(animated).toHaveLength(1);
    const rule = animated[0] as Rule;
    expect(rule.at).toContain(NO_PREF);
    expect(rule.selector).toContain(":not([data-motion='reduced'])");
    const secs = Number(/animation: st-breathe ([\d.]+)s/.exec(rule.decls.find((d) => d.startsWith('animation:')) ?? '')?.[1]);
    expect(secs).toBeGreaterThanOrEqual(2);
    // everything else that animated in the default look is stilled outright (the colon's pulse, the empty-state float, the shimmer)
    expect(RULES.some((r) => r.selector.includes('.animate-pulse') && r.decls.includes('animation: none'))).toBe(true);
    expect(RULES.some((r) => r.selector.includes('[data-empty-icon]') && r.decls.includes('animation: none'))).toBe(true);
    expect(RULES.some((r) => r.selector.endsWith('.animate-shimmer') && r.decls.includes('animation: none'))).toBe(true);
    expect(read('../../styles/globals.css')).toContain('prefers-reduced-motion: reduce');
    // the shell hands the setting to `applyMotionPreference`, which is what writes <html data-motion> (and silences Motion)
    expect(read('../../app/AppShell.tsx')).toContain('applyMotionPreference(');
    expect(read('../../lib/motion.ts')).toContain('dataset.motion');
    // no transition is added by this style, and nothing is fixed or filtered page-wide
    expect(RULES.filter((r) => r.decls.some((d) => /^transition/.test(d)))).toHaveLength(0);
    expect(RULES.filter((r) => r.decls.some((d) => /^position:\s*fixed/.test(d)))).toHaveLength(0);
  });

  it('a wallpaper of the person’s own shows through a card a little, never blurred; the rail and the bar a little more', () => {
    expect(LIGHT['--sw-card']).toBe('90%');
    expect(LIGHT['--sw-blur']).toBe('0px');
    const r = RULES.find((x) => x.selector === "html[data-style='stark'][data-wallpaper] .bg-card");
    expect(r?.decls).toContain('backdrop-filter: none');
    expect(css).toMatch(/html\[data-style='stark'\]\[data-wallpaper\] \[class\*='bg-background\/'\]/);
    // type on a 90 % card over the darkest/lightest picture there can be stays readable (≥ 4.5:1)
    for (const [name, t, far] of [
      ['dark', { ...LIGHT, ...DARK }, '#ffffff'],
      ['light', LIGHT, '#000000'],
    ] as const) {
      const card = rgbOf(hex(t, '--card'));
      const behind = rgbOf(far);
      const mix = (a: number, b: number) => Math.round(a * 0.9 + b * 0.1);
      const seen = rgbToOklch({ r: mix(card.r, behind.r), g: mix(card.g, behind.g), b: mix(card.b, behind.b) });
      for (const k of INKS) expect(contrast(ink(hex(t, k)), seen), `${name} ${k} on a 90% card over ${far}`).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('draws no ornament: no generated content, no background picture, no dashed or dotted rule of its own (a dashed outline anywhere is made a plain hairline)', () => {
    expect([...code.matchAll(/(?<![-\w])content:\s*([^;]+);/g)].map((m) => m[1])).toEqual([]);
    expect(code).not.toMatch(/background-image:\s*url\(/);
    const declared = RULES.flatMap((r) => r.decls).join(';');
    expect(declared).not.toMatch(/(?:dashed|dotted)/);
    expect(RULES.find((r) => r.selector.endsWith("[class*='border-dashed']"))?.decls).toContain('border-style: solid');
  });

  it('keeps the hooks the components expose', () => {
    for (const hook of [
      '[data-display]',
      '[data-colon]',
      '[data-greeting]',
      '[data-logo]',
      '[data-page-header]',
      '[data-empty]',
      '[data-empty-icon]',
      '[data-gate-icon]',
      '[data-variant',
      "[role='tablist']",
      "[role='switch']",
      '#timer-ring',
      '.bg-ambient',
      "form[role='search']",
      "ul[aria-label='Shortcuts']",
      "nav[aria-label='Settings sections']",
      "aside[aria-label='Primary']",
    ]) {
      expect(css, hook).toContain(hook);
    }
    expect(read('../../components/Logo.tsx')).toContain('data-logo');
    expect(read('../../features/timer/AnimatedDigits.tsx')).toContain('data-display');
  });
});
