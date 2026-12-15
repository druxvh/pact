/**
 * Theme styles: a whole look — palette, texture, type — that sits next to Light / Dark / System.
 *
 * A style is two things:
 *   1. a **bundle** of the settings the appearance pipeline already has (accent, interface font, code font, roundness),
 *      applied once when the style is picked, and
 *   2. a **CSS layer** in `styles/<id>.css`, keyed on `html[data-style="<id>"]`, for what the pipeline can't express
 *      (neutral palette, page texture, dotted separators, display type…).
 *
 * Picking a style overwrites the bundle's settings; changing accent / font / roundness afterwards is allowed and the style
 * stays selected (only the style's own CSS layer and its palette remain). Picking Default restores the stock look. "Reset" in
 * Appearance also returns to Default. Nothing here is specific to one style — add an entry to `THEME_STYLES`, a CSS file
 * keyed on its id, and (if it has display type) the font to `fonts` and the preview palette; the picker, store, first-paint
 * cache and backups all follow from the registry.
 */
import { parseHex, rgbToOklch } from '@/lib/oklch';
import { type AccentChoice, DEFAULT_ACCENT_ID, type TextSurfaces } from './accent';
import { DEFAULT_MONO, DEFAULT_SANS, fontById, fontStack } from './fonts';
import { DEFAULT_RADIUS, type RadiusId } from './radius';
import type { Wallpaper } from './wallpaper';

export const THEME_STYLE_IDS = ['default', 'dotmatrix', 'ultramarine', 'dusk', 'grind', 'petal', 'stark'] as const;
export type ThemeStyleId = (typeof THEME_STYLE_IDS)[number];

export const DEFAULT_THEME_STYLE: ThemeStyleId = 'default';

export const isThemeStyleId = (v: unknown): v is ThemeStyleId => (THEME_STYLE_IDS as readonly unknown[]).includes(v);

/**
 * Styles that were renamed or replaced while in development: what a stored id of the old name becomes. Stoic became Ultramarine, Terminal
 * became Dusk, and Kailash (a mountain-night look) was dropped for Stark, the quiet black-and-white one that took its place in the list.
 */
const RETIRED_STYLES: Readonly<Record<string, ThemeStyleId>> = { stoic: 'ultramarine', terminal: 'dusk', kailash: 'stark' };

/** The style that took the place of a retired one (undefined for anything else): its whole bundle should replace what the old one had stored. */
export const retiredStyleSuccessor = (v: unknown): ThemeStyleId | undefined =>
  typeof v === 'string' && Object.hasOwn(RETIRED_STYLES, v) ? RETIRED_STYLES[v] : undefined;

/** Anything from storage or a file → a valid style; unknown or missing values (an older install) mean Default; a retired style maps to its successor. */
export const coerceThemeStyle = (v: unknown): ThemeStyleId =>
  isThemeStyleId(v) ? v : typeof v === 'string' && Object.hasOwn(RETIRED_STYLES, v) ? (RETIRED_STYLES[v] as ThemeStyleId) : DEFAULT_THEME_STYLE;

/**
 * The settings a style sets when it is picked. `font` is the interface font: usually a sans/serif/system face, but a style may set a
 * monospace one — the Font picker keeps listing only the usual choices, plus the current one marked "Set by the style".
 */
export type StyleBundle = { accent: AccentChoice; font: string; monoFont: string; radius: RadiusId };

/** Colours for the picker's drawn preview (so a card can show a style in the *current* light/dark whatever style is active). */
export type StylePalette = { bg: string; card: string; ink: string; muted: string; line: string };

export type StylePreview = {
  light: StylePalette;
  dark: StylePalette;
  /** Page texture behind the little Home: nothing, a dot grid or a dithered edge. */
  texture: 'none' | 'dots' | 'dither' | 'grid';
  /** An engraved plate drawn in the card's corner: Ultramarine's radiating halo (see features/ultramarine). */
  art?: 'halo';
  /** …drawn in greys instead of cobalt (Ultramarine's Black tone). */
  greyArt?: boolean;
  /** A thin frame in the accent round the card, as Ultramarine draws round the window. */
  frame?: boolean;
  /** The little search box ends in a small filled button (white on dark, the accent on light) instead of a swatch. */
  button?: boolean;
  /** A small uppercase label above the digits (Ultramarine's micro-label type). */
  eyebrow?: string;
  /** Weight of the digits in a variable display face (a light cut: Oswald at 250, Fraunces at 360); default is a firm 600. */
  displayWeight?: number;
  /** Draw the style's real wallpaper (a still of its stylewall scene) behind the little Home. */
  wallpaperStill?: boolean;
  /** Display font id for the clock digits (otherwise the interface font). */
  displayFont?: string;
  /** `font-variation-settings` for the digits (Fraunces' SOFT axis). */
  displayVariation?: string;
  /** The accent control in the picture is a pill (Dusk) rather than a rounded square. */
  pill?: boolean;
  /** Printed-plate geometry: 2px solid frames and a hard offset shadow in place of hairlines (the clock sits on a plate, the fields are boxed). */
  plate?: boolean;
  /** A hazard-stripe bar along the foot of the little Home. */
  hazard?: boolean;
  /** A row of 24 cells under the digits, the first `burn` of them filled (the day-burn strip); 0 draws none. */
  burn?: number;
  /** Everything is drawn in the page's ink (Stark): the colon and the little control take the ink, the search box is a bare hairline and the little cards are outlines. */
  bare?: boolean;
};

/** The surface colours (hex) a style paints, in the order background, card, popover, muted, secondary. */
export type StyleSurfaces = { light: readonly string[]; dark: readonly string[] };

/**
 * One colour treatment of a style — Ultramarine's Blue and Black. The first one listed is the style's own look (and the default); the
 * others are the same style recoloured. The chosen tone is the `styleTone` appearance setting, written to `<html data-tone>` for every
 * tone but the first, so a stylesheet is `html[data-style='ultramarine'][data-tone='black'] { … }`; a scene is handed it as `options.tone`.
 */
export type StyleToneDef = {
  id: string;
  label: string;
  /** The surfaces this tone paints when they differ from the style's own: the accent's text colour is adapted to *these*. Absent on the first tone. */
  surfaces?: StyleSurfaces;
  /** The picker's drawn palette in this tone, when it differs from the style's own (and whether its engraved plate is drawn in greys). Absent on the first tone. */
  preview?: { light: StylePalette; dark: StylePalette; greyArt?: boolean };
};

export type ThemeStyleDef = {
  id: ThemeStyleId;
  label: string;
  description: string;
  bundle: StyleBundle;
  /** Display fonts the style's CSS layer uses (loaded, and cached for first paint, while the style is on). */
  fonts: readonly string[];
  /**
   * The surface colours (hex) the style paints in light and dark, when they differ from the stock ones. The accent's text colour
   * (`--brand-text`) is adapted to stay ≥ 4.5:1 on *these* — a darker "paper" needs darker accent text than white does.
   */
  surfaces?: StyleSurfaces;
  /** Colour treatments of the style (Blue / Black); the first is the default. Absent = one look. Settings → Appearance shows a Tone control only when there are two or more. */
  tones?: readonly StyleToneDef[];
  /** The style draws everything in its own ink and ignores the accent colour (Stark): Settings → Accent colour says so instead of offering swatches that would do nothing. */
  inkOnly?: boolean;
  /** The style draws no search bar effect (Stark): the Home box and ⌘K stay plain, whatever is chosen, and the effect comes back with another style. */
  noEffects?: boolean;
  /** An animated wallpaper the style paints behind the app, drawn by features/stylewall. Absent = the style has none. */
  wallpaper?: StyleWallpaperDef;
  preview: StylePreview;
};

/** A style's animated wallpaper (the renderer lives in `features/stylewall/scenes/<scene>`; see its README for the contract). */
export type StyleWallpaperDef = {
  /** Key in the stylewall scene registry. */
  scene: string;
  /** What it is called in Settings, e.g. "Engraved Halo". */
  label: string;
  description: string;
  /** Variants the user can choose between (Ultramarine's engraving plates); the first is the default. Absent = a single scene. */
  plates?: ReadonlyArray<{ id: string; label: string }>;
};

/** Nothing's signal red as it appears on their own community site's theme (`themePrimaryColor`). See the report for sources. */
export const DOT_MATRIX_RED = '#D71921';

/** Ultramarine's electric blue, as saturated as the accent pipeline allows (it keeps an accent's lightness ≥ 0.5). Adapted lighter for text on the navy dark. */
export const ULTRAMARINE_BLUE = '#3A3AFF';

/** Dusk's rose: a shade deeper than Rosé Pine's "love" (#eb6f92), so the button fill holds 3:1 on dawn's cream as well as on dusk's plum. */
export const DUSK_ROSE = '#DE5A84';

/** Grind's safety yellow: the lightest yellow the accent pipeline keeps as typed (it caps an accent's lightness at 0.84), so the swatch is the fill. Ink on it reads 12:1. */
export const GRIND_YELLOW = '#F5C400';

/** Petal's pink: a candy pink as soft as still holds its own on blush paper (2.7:1), with plum ink on it (white would be 2.9:1; the pipeline picks the ink that reads). Accent text derives from it against the style's own surfaces. */
export const PETAL_PINK = '#EC6F9F';

export const THEME_STYLES: readonly ThemeStyleDef[] = [
  {
    id: 'default',
    label: 'Default',
    description: 'The classic pact look: soft surfaces and an orange accent.',
    bundle: { accent: { kind: 'preset', id: DEFAULT_ACCENT_ID }, font: DEFAULT_SANS, monoFont: DEFAULT_MONO, radius: DEFAULT_RADIUS },
    fonts: [],
    preview: {
      light: { bg: 'oklch(0.985 0 0)', card: 'oklch(1 0 0)', ink: 'oklch(0.15 0 0)', muted: 'oklch(0.46 0 0)', line: 'oklch(0 0 0 / 12%)' },
      dark: { bg: 'oklch(0 0 0)', card: 'oklch(0.155 0 0)', ink: 'oklch(0.985 0 0)', muted: 'oklch(0.72 0 0)', line: 'oklch(1 0 0 / 14%)' },
      texture: 'none',
    },
  },
  {
    id: 'dotmatrix',
    // Rename the style here and nowhere else: the picker and its hint read this entry.
    label: 'Dot Matrix',
    description: 'Black, white and one red dot. Flat, technical, dot-matrix type.',
    bundle: {
      accent: { kind: 'custom', hex: DOT_MATRIX_RED },
      font: 'space-grotesk',
      monoFont: 'space-mono',
      radius: 'sm',
    },
    fonts: ['doto'],
    // Keep in step with the tokens in styles/dotmatrix.css (a test compares them).
    preview: {
      light: { bg: '#f3f3f3', card: '#ffffff', ink: '#050505', muted: '#575757', line: 'rgb(0 0 0 / 22%)' },
      dark: { bg: '#040404', card: '#0d0d0d', ink: '#ffffff', muted: '#a3a3a3', line: 'rgb(255 255 255 / 22%)' },
      texture: 'dots',
      displayFont: 'doto',
    },
  },
  {
    id: 'ultramarine',
    label: 'Ultramarine',
    description: 'Ink-navy, electric blue and fine engraved line art, set in tall light capitals. Comes in blue or black.',
    // Mona Sans is the interface face (a refined grotesque — the one the reference site itself falls back to), Oswald the display face
    // (the clock, titles, micro-labels), JetBrains Mono the code face. Square corners; buttons keep a 3px edge in the CSS layer.
    bundle: { accent: { kind: 'custom', hex: ULTRAMARINE_BLUE }, font: 'mona-sans', monoFont: 'jetbrains-mono', radius: 'none' },
    fonts: ['oswald'],
    // Keep in step with the tokens in styles/ultramarine.css (a test compares them): background, card, popover, muted, secondary.
    surfaces: {
      light: ['#eceaf7', '#f6f5fc', '#fbfbff', '#e2e0f3', '#d8d6ee'],
      dark: ['#0d0d24', '#13132f', '#181838', '#1b1b3d', '#22224a'],
    },
    // Blue is the look as it always was; Black is the same style on graphite and bone, the cobalt kept only as the accent. The Black tone's
    // surfaces and preview follow `html[data-style='ultramarine'][data-tone='black']` in styles/ultramarine.css (a test compares them).
    tones: [
      { id: 'blue', label: 'Blue' },
      {
        id: 'black',
        label: 'Black',
        surfaces: {
          light: ['#f2f2f0', '#fafaf9', '#ffffff', '#e7e7e4', '#dcdcd9'],
          dark: ['#0a0a0a', '#111111', '#171717', '#1a1a1a', '#222222'],
        },
        preview: {
          light: { bg: '#f2f2f0', card: '#fafaf9', ink: '#0a0a0a', muted: '#4a4a47', line: 'rgb(10 10 10 / 28%)' },
          dark: { bg: '#0a0a0a', card: '#111111', ink: '#f1f0ec', muted: '#a9a8a3', line: 'rgb(255 255 255 / 30%)' },
          greyArt: true,
        },
      },
    ],
    wallpaper: {
      scene: 'ultramarine',
      label: 'Engraved Halo',
      description:
        'A halo of engraved hairlines round an engraving plate — a stippled bust, Doré’s celestial rose or Dürer’s Melencolia — in ultramarine and lavender over ink-navy (navy ink on lavender paper in light). In the Black tone the lines are bone and graphite on black.',
      plates: [
        { id: 'halo', label: 'Marcus' },
        { id: 'rose', label: 'Rose' },
        { id: 'melencolia', label: 'Melencolia' },
      ],
    },
    preview: {
      light: { bg: '#eceaf7', card: '#f6f5fc', ink: '#0d0d24', muted: '#44446e', line: 'rgb(26 26 140 / 28%)' },
      dark: { bg: '#0d0d24', card: '#13132f', ink: '#f2f2fa', muted: '#a6a6cf', line: 'rgb(133 133 249 / 34%)' },
      texture: 'none',
      art: 'halo',
      frame: false,
      button: true,
      eyebrow: '#1 Home',
      displayFont: 'oswald',
      displayWeight: 250,
      wallpaperStill: true,
    },
  },
  {
    id: 'dusk',
    label: 'Dusk',
    description: 'Plum and rose after sunset, a soft serif clock and a dithered sky. Light mode is dawn on cream.',
    // Instrument Sans for the interface (a warm, slightly narrow grotesque), Fraunces — set soft — for the clock and page titles.
    bundle: { accent: { kind: 'custom', hex: DUSK_ROSE }, font: 'instrument-sans', monoFont: 'geist-mono', radius: 'lg' },
    fonts: ['fraunces'],
    // Keep in step with the tokens in styles/dusk.css (a test compares them): background, card, popover, muted, secondary.
    surfaces: {
      light: ['#faf4ed', '#fffaf3', '#fffdf9', '#f2e9e1', '#ebe1d8'],
      dark: ['#191724', '#1f1d2e', '#26233a', '#2a273f', '#322e49'],
    },
    wallpaper: {
      scene: 'dusk',
      label: 'Dithered Dusk',
      description: 'Layered ridgelines under a dithered sunset sky, with drifting clouds and stars. Dawn in light mode.',
    },
    preview: {
      light: { bg: '#faf4ed', card: '#fffaf3', ink: '#46415f', muted: '#5c5877', line: 'rgb(110 80 120 / 18%)' },
      dark: { bg: '#191724', card: '#1f1d2e', ink: '#e6e2f4', muted: '#aca8c6', line: 'rgb(214 184 232 / 16%)' },
      texture: 'none',
      // the real Dithered Dusk still (features/stylewall) is the picture behind the little Home
      wallpaperStill: true,
      displayFont: 'fraunces',
      displayWeight: 360,
      displayVariation: "'SOFT' 100, 'WONK' 0",
      pill: true,
    },
  },
  {
    id: 'grind',
    // Rename the style here and nowhere else: the picker, its hint and the wallpaper row read this entry.
    label: 'Grind',
    description: 'Ink black, bone paper and one safety yellow: hard edges, hazard tape, stencil digits and a day that burns down.',
    // Archivo (a blunt Swiss grotesque) for the interface, IBM Plex Mono for data, Big Shoulders Stencil for the clock, titles and big
    // numbers. Square corners; 2px frames and hard offset shadows live in the CSS layer.
    bundle: { accent: { kind: 'custom', hex: GRIND_YELLOW }, font: 'archivo', monoFont: 'ibm-plex-mono', radius: 'none' },
    fonts: ['big-shoulders-stencil-display'],
    // Keep in step with the tokens in styles/grind.css (a test compares them): background, card, popover, muted, secondary.
    surfaces: {
      light: ['#ece8dc', '#f6f3ea', '#fbf9f2', '#e1ddcf', '#d8d3c2'],
      dark: ['#0b0b0b', '#141413', '#1b1b19', '#1d1d1b', '#272724'],
    },
    wallpaper: {
      scene: 'daygrid',
      label: 'Day Grid',
      description:
        'Today as 1,440 squares, one per minute: the minutes gone are filled, the one you are in blinks, the rest are outlined. It fills once a minute.',
    },
    preview: {
      light: { bg: '#ece8dc', card: '#f6f3ea', ink: '#0b0b0b', muted: '#4a4943', line: '#0b0b0b' },
      dark: { bg: '#0b0b0b', card: '#141413', ink: '#efece2', muted: '#b4b0a3', line: '#efece2' },
      texture: 'grid',
      displayFont: 'big-shoulders-stencil-display',
      displayWeight: 800,
      plate: true,
      hazard: true,
      burn: 14,
    },
  },
  {
    id: 'petal',
    // Rename the style here and nowhere else: the picker, its hint and the wallpaper row read this entry.
    label: 'Petal',
    description: 'Blush pink, baby blue and plum ink: soft, rounded and light, with a few small hearts and sparkles drifting up the page.',
    // Nunito (rounded terminals) for the interface and the clock, Geist Mono for code; large corners, and pill buttons in the CSS layer.
    bundle: { accent: { kind: 'custom', hex: PETAL_PINK }, font: 'nunito', monoFont: 'geist-mono', radius: 'lg' },
    fonts: [],
    // Keep in step with the tokens in styles/petal.css (a test compares them): background, card, popover, muted, secondary.
    surfaces: {
      light: ['#fff4f8', '#fffafc', '#fffdfe', '#fdebf2', '#fadeea'],
      dark: ['#2a1a2c', '#331f35', '#3c2540', '#402a45', '#4a3050'],
    },
    wallpaper: {
      scene: 'petal',
      label: 'Soft Garden',
      description: 'Slow fields of blush pink, baby blue and lilac, with small bubbles, hearts and sparkles drifting up. Dusky plum and rose in dark mode.',
    },
    preview: {
      light: { bg: '#fff4f8', card: '#fffafc', ink: '#4a2440', muted: '#7a4c69', line: 'rgb(190 90 135 / 24%)' },
      dark: { bg: '#2a1a2c', card: '#331f35', ink: '#fdeef5', muted: '#e2c9d8', line: 'rgb(255 190 225 / 20%)' },
      texture: 'none',
      // the real Soft Garden still (features/stylewall) is the picture behind the little Home
      wallpaperStill: true,
      displayFont: 'nunito',
      displayWeight: 300,
      pill: true,
    },
  },
  {
    id: 'stark',
    // Rename the style here and nowhere else: the picker, its hint, the commands and the accent row read this entry.
    label: 'Stark',
    description: 'Pure white or pure black, one quiet typeface and hairlines: no colour, no shadows, no decoration. The type does the work.',
    // Inter (the plainest of the bundled grotesques, with the light weights a huge clock wants) for the interface and the clock, Geist Mono for
    // code. Square corners. The accent is the ink itself, so the near-black graphite preset stands in for it here; the CSS layer paints
    // every accent token in ink whatever is picked afterwards (hence `inkOnly`). A light show round the search box would be the opposite of
    // it, so there is none (`noEffects`: components/omnibox/OmniFx.tsx).
    bundle: { accent: { kind: 'preset', id: 'graphite' }, font: 'inter', monoFont: 'geist-mono', radius: 'none' },
    fonts: [],
    inkOnly: true,
    noEffects: true,
    // Keep in step with the tokens in styles/stark.css (a test compares them): background, card, popover, muted, secondary.
    surfaces: {
      light: ['#ffffff', '#ffffff', '#ffffff', '#f5f5f5', '#ececec'],
      dark: ['#000000', '#000000', '#000000', '#121212', '#1c1c1c'],
    },
    preview: {
      light: { bg: '#ffffff', card: '#ffffff', ink: '#000000', muted: '#595959', line: 'rgb(0 0 0 / 16%)' },
      dark: { bg: '#000000', card: '#000000', ink: '#ffffff', muted: '#a3a3a3', line: 'rgb(255 255 255 / 20%)' },
      texture: 'none',
      displayFont: 'inter',
      displayWeight: 200,
      bare: true,
    },
  },
];

export const themeStyleById = (id: unknown): ThemeStyleDef => THEME_STYLES.find((s) => s.id === id) ?? (THEME_STYLES[0] as ThemeStyleDef);

/** The wallpaper entry of a style (undefined for a style without one). */
export const styleWallpaperDef = (id: unknown): StyleWallpaperDef | undefined => themeStyleById(coerceThemeStyle(id)).wallpaper;

/**
 * The style wallpaper that is painting right now, or null: the style has one, the "Style wallpaper" setting is on, and the user has not
 * picked a wallpaper of their own (a colour, gradient, mesh or picture always wins).
 */
export function activeStyleWallpaper(style: unknown, wallpaper: Wallpaper, enabled: boolean): StyleWallpaperDef | null {
  return enabled && wallpaper.kind === 'none' ? (styleWallpaperDef(style) ?? null) : null;
}

/** A stored plate id → one the style offers (the first, i.e. the default, for anything unknown). '' for a style without plates. */
export function coercePlate(style: unknown, plate: unknown): string {
  const plates = styleWallpaperDef(style)?.plates;
  if (!plates?.length) return '';
  return plates.find((p) => p.id === plate)?.id ?? (plates[0] as { id: string }).id;
}

/** Every tone id any style offers (a backup file's `styleTone` is checked against these: it ends up in an attribute that selects CSS). */
export const THEME_TONE_IDS: readonly string[] = [...new Set(THEME_STYLES.flatMap((s) => (s.tones ?? []).map((t) => t.id)))];

/** The tones a style offers, in order (the first is its own look and the default). Empty for a style with one look. */
export const styleTones = (style: unknown): readonly StyleToneDef[] => themeStyleById(coerceThemeStyle(style)).tones ?? [];

/** The tone a style starts in ('' for a style without tones). */
export const defaultTone = (style: unknown): string => styleTones(style)[0]?.id ?? '';

/** A stored tone → one the style offers (the style's default for anything unknown or missing). '' for a style without tones. */
export function coerceTone(style: unknown, tone: unknown): string {
  const tones = styleTones(style);
  return tones.find((t) => t.id === tone)?.id ?? tones[0]?.id ?? '';
}

/** The tone's registry entry (undefined for a style without tones). */
export const styleToneDef = (style: unknown, tone: unknown): StyleToneDef | undefined => styleTones(style).find((t) => t.id === coerceTone(style, tone));

/** What `<html data-tone>` says: the tone, unless it is the style's own look (the first), so a style that was never given a tone adds nothing to the page. '' = no attribute. */
export function toneAttribute(style: unknown, tone: unknown): string {
  const t = coerceTone(style, tone);
  return t && t !== defaultTone(style) ? t : '';
}

/** The settings a style puts in place when picked (a copy, safe to spread into the store). */
export const styleBundle = (id: unknown): StyleBundle => ({ ...themeStyleById(id).bundle });

/** The picker's drawn preview of a style in a tone (the style's own, with the tone's palette laid over it). */
export function stylePreview(id: unknown, tone?: unknown): StylePreview {
  const def = themeStyleById(coerceThemeStyle(id));
  const t = tone === undefined ? undefined : styleToneDef(id, tone);
  return t?.preview ? { ...def.preview, ...t.preview } : def.preview;
}

/** The style's own surfaces as the accent pipeline wants them (undefined for a style that keeps the stock ones); in a tone, that tone's. */
export function styleSurfaces(id: unknown, tone?: unknown): TextSurfaces | undefined {
  const surfaces = (tone === undefined ? undefined : styleToneDef(id, tone)?.surfaces) ?? themeStyleById(coerceThemeStyle(id)).surfaces;
  if (!surfaces) return undefined;
  const toOklch = (hex: string) => rgbToOklch(parseHex(hex) ?? { r: 255, g: 255, b: 255 });
  return { light: surfaces.light.map(toOklch), dark: surfaces.dark.map(toOklch) };
}

/**
 * CSS variables a style's layer reads that the appearance pipeline owns: today the display font (`--pact-font-display`).
 * '' for Default, so the stock look adds nothing.
 */
export function styleCss(id: unknown): string {
  const style = themeStyleById(coerceThemeStyle(id));
  const [display, ...others] = style.fonts.map((f) => fontById(f)).filter((f) => f?.category === 'display');
  // The first display face is `--pact-font-display`; a style with a second one gets `--pact-font-<id>`.
  return display ? `html:root{--pact-font-display:${fontStack(display)}${others.map((f) => (f ? `;--pact-font-${f.id}:${fontStack(f)}` : '')).join('')}}` : '';
}
