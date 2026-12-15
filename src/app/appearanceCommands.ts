/**
 * Theme, style, style tone and search bar effect as omnibox commands — what `appearanceProvider` (paletteSources) lists under "Appearance".
 *
 * Each command does exactly what its picker in Settings → Appearance does, through the same store action (`setMode` / `toggle` with
 * the circular reveal growing from the middle of the screen, `setStyle` which puts the style's accent, fonts and roundness in place,
 * `setStyleTone`, `setOmniEffect`), and says so in a small toast. The styles, their tones and the effects are read from their registries
 * when asked, so a style, a tone or an effect added later appears here without a change. Tones belong to the style in use: they are
 * listed only while it has two or more ("tone black" while Ultramarine is on).
 */
import {
  Ban,
  Binary,
  CloudFog,
  Contrast,
  Flame,
  Flower2,
  Gem,
  Grip,
  Hammer,
  Lightbulb,
  type LucideIcon,
  Monitor,
  Moon,
  Mountain,
  Orbit,
  Palette,
  Sparkles,
  Stars,
  Sun,
  SunMoon,
  Sunset,
  Type,
  Waves,
  Zap,
} from 'lucide-react';
import { OMNI_EFFECTS, type OmniEffectDef, type OmniEffectId } from '@/lib/appearance/omniEffect';
import { coerceTone, type StyleToneDef, styleTones, THEME_STYLES, type ThemeStyleDef, type ThemeStyleId, themeStyleById } from '@/lib/appearance/themeStyle';
import { scoreFields } from '@/lib/omnibox/engine';
import { notify } from '@/lib/toast';
import { useAppearanceStore } from '@/store/useAppearanceStore';
import { type ThemeMode, useThemeStore } from '@/store/useThemeStore';

export type AppearanceKind = 'theme' | 'style' | 'tone' | 'effect';

export type AppearanceCommand = {
  /** The result id — and the frecency / pin key. The two theme commands that predate the group keep their old `action:` ids (aliases, pins and history refer to them). */
  id: string;
  kind: AppearanceKind;
  /** Position within its kind, in the order Settings shows it. */
  order: number;
  /** What the person types to find it ("Dusk", "Dark", "Fire") — what the search ranks and highlights. */
  label: string;
  title: string;
  subtitle?: string;
  /** Extra words the search matches (not shown). Never "search": ten rows would answer every web search that starts with it. */
  keywords: string;
  icon: LucideIcon;
  /** What ↵ does, short: it is printed beside the key. */
  action: string;
  /** This is the one in use right now. */
  current: boolean;
  /** Also listed in an empty ⌘K palette (the others are one search away, or pinned). */
  empty?: boolean;
  run: () => void;
};

/* ───────────────────────────── doing it ───────────────────────────── */

const THEME_NAME: Record<ThemeMode, string> = { light: 'Light', dark: 'Dark', system: 'System' };

/** Light, dark or follow the system. Like Settings → Theme; the reveal grows from the middle of the screen (there is no click to start it from). */
export function setThemeMode(mode: ThemeMode): void {
  const store = useThemeStore.getState();
  if (store.mode === mode) {
    notify.info(mode === 'system' ? 'Already following your system theme' : `${THEME_NAME[mode]} theme is already on`);
    return;
  }
  store.setMode(mode);
  notify.success(mode === 'system' ? 'Following your system theme' : `${THEME_NAME[mode]} theme on`);
}

export function toggleTheme(): void {
  const store = useThemeStore.getState();
  store.toggle();
  notify.success(`${THEME_NAME[useThemeStore.getState().resolved]} theme on`);
}

/**
 * Pick a style, as Settings → Style does: its accent, fonts and roundness replace the current ones (`setStyle`). That overwrites what the
 * person may have tuned by hand, so the toast carries an Undo that puts every one of them back.
 */
export function applyStyle(id: ThemeStyleId): void {
  const def = themeStyleById(id);
  const store = useAppearanceStore.getState();
  if (store.style === def.id) {
    notify.info(`${def.label} is already your style`);
    return;
  }
  // everything `setStyle` replaces, so Undo can put it all back
  const { style, accent, font, monoFont, radius, styleWallpaper, plate, styleTone } = store;
  const before = { style, accent, font, monoFont, radius, styleWallpaper, plate, styleTone };
  store.setStyle(def.id);
  notify.undo(`${def.label} style on`, () => useAppearanceStore.setState(before), 'Its accent, fonts and roundness came with it.');
}

/** Pick one of the style's tones (Ultramarine's Black), as Settings → Style → Tone does. */
export function applyTone(id: string): void {
  const store = useAppearanceStore.getState();
  const style = themeStyleById(store.style);
  const def = styleTones(store.style).find((t) => t.id === id);
  if (!def) {
    notify.info(`${style.label} has no ${id} tone`);
    return;
  }
  if (coerceTone(store.style, store.styleTone) === def.id) {
    notify.info(`${style.label} is already in ${def.label.toLowerCase()}`);
    return;
  }
  const before = store.styleTone;
  store.setStyleTone(def.id);
  notify.undo(`${def.label} tone on`, () => useAppearanceStore.setState({ styleTone: before }), `${style.label}, recoloured.`);
}

/** Pick a search bar effect, as Settings → Search bar effect does. */
export function applyEffect(id: OmniEffectId): void {
  const store = useAppearanceStore.getState();
  const def = OMNI_EFFECTS.find((e) => e.id === id) ?? (OMNI_EFFECTS[0] as OmniEffectDef);
  if (store.omniEffect === def.id) {
    notify.info(def.id === 'none' ? 'The search bar effect is already off' : `${def.label} effect is already on`);
    return;
  }
  store.setOmniEffect(def.id);
  if (def.id === 'none') notify.success('Search bar effect off');
  else if (themeStyleById(store.style).noEffects) {
    // a style that draws no effect (its registry entry says `noEffects`) keeps the choice for the next style, as Settings says: this must not claim the box now shows it
    notify.success(`${def.label} effect chosen`, `${themeStyleById(store.style).label} keeps the search box plain; it shows with another style.`);
  } else notify.success(`${def.label} effect on`, 'Shown around the Home search box.');
}

/* ───────────────────────────── the list ───────────────────────────── */

const STYLE_ICON: Readonly<Record<string, LucideIcon>> = {
  default: Palette,
  dotmatrix: Grip,
  ultramarine: Gem,
  dusk: Sunset,
  grind: Hammer,
  petal: Flower2,
  stark: Type,
};
const EFFECT_ICON: Readonly<Record<string, LucideIcon>> = {
  none: Ban,
  beam: Orbit,
  fire: Flame,
  electric: Zap,
  haze: CloudFog,
  neon: Lightbulb,
  aurora: Waves,
  stardust: Stars,
  matrix: Binary,
  lava: Mountain,
};
/**
 * Other words for an effect (the registry only has its name and a sentence). Only words that rarely mean something else: each one is
 * matched as a search of its own, and "code" or "light" (→ "lightning") would put an effect row above the web search for them. An
 * effect added later is found by its name and by "effect".
 */
const EFFECT_WORDS: Readonly<Record<string, string>> = {
  none: 'disable',
  fire: 'flame flames',
  haze: 'mist smoke',
  aurora: 'northern borealis',
  stardust: 'galaxy',
  lava: 'magma molten volcano',
};

const styleCommand = (s: ThemeStyleDef, order: number, current: ThemeStyleId): AppearanceCommand => ({
  id: `style:${s.id}`,
  kind: 'style',
  order,
  label: s.label,
  title: `Use ${s.label} style`,
  subtitle: s.description,
  keywords: s.id,
  icon: STYLE_ICON[s.id] ?? Palette,
  action: `Use ${s.label}`,
  current: s.id === current,
  run: () => applyStyle(s.id),
});

const toneCommand = (t: StyleToneDef, order: number, style: ThemeStyleDef, current: string): AppearanceCommand => ({
  id: `tone:${t.id}`,
  kind: 'tone',
  order,
  label: t.label,
  title: `Use ${t.label} tone`,
  subtitle: `${style.label} tone · the same style, recoloured`,
  keywords: t.id,
  icon: Contrast,
  action: `Use ${t.label}`,
  current: t.id === current,
  run: () => applyTone(t.id),
});

const effectCommand = (e: OmniEffectDef, order: number, current: OmniEffectId): AppearanceCommand => ({
  id: `effect:${e.id}`,
  kind: 'effect',
  order,
  label: e.label,
  title: e.id === 'none' ? 'Turn off the effect' : `Use ${e.label} effect`,
  subtitle: `Search bar effect · ${e.description}`,
  keywords: `${e.id} ${EFFECT_WORDS[e.id] ?? ''}`.trim(),
  icon: EFFECT_ICON[e.id] ?? Sparkles,
  action: e.id === 'none' ? 'Turn off' : `Use ${e.label}`,
  current: e.id === current,
  run: () => applyEffect(e.id),
});

/** Every appearance command, in display order: the four theme ones, then each style, then the tones of the style in use (if it has any), then each search bar effect. */
export function appearanceCommands(): AppearanceCommand[] {
  const { mode, resolved } = useThemeStore.getState();
  const { style, omniEffect, styleTone } = useAppearanceStore.getState();
  const tones = styleTones(style);
  const tone = coerceTone(style, styleTone);
  const theme = (c: Omit<AppearanceCommand, 'kind'>): AppearanceCommand => ({ kind: 'theme', ...c });
  return [
    theme({
      id: 'action:theme',
      order: 0,
      label: 'Toggle',
      title: 'Toggle light / dark theme',
      subtitle: `${THEME_NAME[resolved]} now`,
      keywords: 'switch light dark mode',
      icon: SunMoon,
      action: 'Toggle theme',
      current: false,
      empty: true,
      run: toggleTheme,
    }),
    theme({
      id: 'theme:light',
      order: 1,
      label: 'Light',
      title: 'Use light theme',
      keywords: 'light mode',
      icon: Sun,
      action: 'Use light theme',
      current: mode === 'light',
      run: () => setThemeMode('light'),
    }),
    theme({
      id: 'theme:dark',
      order: 2,
      label: 'Dark',
      title: 'Use dark theme',
      keywords: 'dark mode night',
      icon: Moon,
      action: 'Use dark theme',
      current: mode === 'dark',
      run: () => setThemeMode('dark'),
    }),
    theme({
      id: 'action:system-theme',
      order: 3,
      label: 'System',
      title: 'Use system theme',
      subtitle: 'Follows your OS, light or dark',
      keywords: 'system mode',
      icon: Monitor,
      action: 'Use system theme',
      current: mode === 'system',
      empty: true,
      run: () => setThemeMode('system'),
    }),
    ...THEME_STYLES.map((s, i) => styleCommand(s, i, style)),
    ...(tones.length > 1 ? tones.map((t, i) => toneCommand(t, i, themeStyleById(style), tone)) : []),
    ...OMNI_EFFECTS.map((e, i) => effectCommand(e, i, omniEffect)),
  ];
}

/* ───────────────────────────── finding them ───────────────────────────── */

const KIND_WORD: Record<AppearanceKind, string> = { theme: 'theme', style: 'style', tone: 'tone', effect: 'effect' };

/** Words that name a whole kind of option. Typing one (or its first four letters or more) lists that kind. */
const KIND_WORDS: Record<AppearanceKind, readonly string[]> = {
  theme: ['theme', 'themes', 'mode'],
  style: ['style', 'styles', 'look'],
  tone: ['tone', 'tones'],
  effect: ['effect', 'effects'],
};

/** With "appearance" typed, the kinds follow each other in this order. */
const KIND_RANK: Record<AppearanceKind, number> = { theme: 0, style: 0.1, tone: 0.15, effect: 0.2 };

/** The shortest query that looks at appearance commands at all: one or two letters would drag a dozen rows into every search. */
export const MIN_QUERY = 3;

/**
 * Three letters are enough to find an option by its own name ("dus", "fir", "dar"), but the other ways in — a kind word, "dusk style",
 * a synonym — start at four: the start of an ordinary word ("com", "eff", "dis", "the") must not call up a row.
 */
export const MIN_WORDS_QUERY = 4;

/** Which kinds a query names as a whole ("style" → the styles), or 'all' ("appearance"); null when it names none. */
function kindsNamed(q: string): ReadonlySet<AppearanceKind> | 'all' | null {
  const t = q.toLowerCase();
  if (t.length < MIN_WORDS_QUERY) return null;
  if (t.length >= 5 && 'appearance'.startsWith(t)) return 'all';
  const named = new Set<AppearanceKind>();
  for (const kind of Object.keys(KIND_WORDS) as AppearanceKind[]) {
    if (KIND_WORDS[kind].some((w) => w.startsWith(t))) named.add(kind);
  }
  return named.size ? named : null;
}

/** How well a command answers the (trimmed) query: score 0 = not at all; `matches` are the positions in its title to highlight. */
export function matchAppearance(q: string, c: AppearanceCommand): { score: number; matches: number[] } {
  if (!q) return { score: 1, matches: [] };
  if (q.length < MIN_QUERY) return { score: 0, matches: [] };

  // "style", "effect", "theme", "appearance": the whole kind, in Settings' order — except that the one already in use comes first, so
  // pressing ↵ on a word you only meant to explore changes nothing.
  const named = kindsNamed(q);
  if (named !== null && (named === 'all' || named.has(c.kind))) {
    return { score: 700 + (c.current ? 40 : 0) - c.order * 0.01 - (named === 'all' ? KIND_RANK[c.kind] : 0), matches: [] };
  }

  // Otherwise by what it is called (not by the verb in "Use … style"): "dusk", "fire", and from four letters "dark mode", "style dusk".
  const found = q.length >= MIN_WORDS_QUERY ? scoreFields(q, c.label, [`${c.label} ${KIND_WORD[c.kind]}`, c.keywords]) : scoreFields(q, c.label);
  if (found.score <= 0) return found;
  const at = c.title.toLowerCase().indexOf(c.label.toLowerCase());
  return { score: found.score, matches: at < 0 ? [] : found.matches.map((i) => i + at) };
}
