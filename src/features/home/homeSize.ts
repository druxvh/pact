/**
 * How big Home's clock and Home's search box are drawn: two separate choices, each Small · Medium · Large.
 *
 * Medium is exactly the look before sizes existed (an install that has never chosen opens on it), so every number below is a multiplier of
 * that look. Nothing here knows about React or the DOM: the stores, the backup parser and the components share it, and a test pins the steps.
 */
import type { CSSProperties } from 'react';

export const HOME_SIZES = ['sm', 'md', 'lg'] as const;
export type HomeSize = (typeof HOME_SIZES)[number];

export const DEFAULT_HOME_SIZE: HomeSize = 'md';

/** In words, for Settings and screen readers. */
export const HOME_SIZE_LABEL: Record<HomeSize, string> = { sm: 'Small', md: 'Medium', lg: 'Large' };

export const isHomeSize = (v: unknown): v is HomeSize => typeof v === 'string' && (HOME_SIZES as readonly string[]).includes(v);

/** Anything — an old build, an import, a hand edit — becomes a valid size; what is not one of the three is Medium. */
export const sanitizeSize = (v: unknown): HomeSize => (isHomeSize(v) ? v : DEFAULT_HOME_SIZE);

/** The two things on Home that have a size. */
export type SizePart = 'clock' | 'search';

/**
 * The multiplier of each size, per part. The clock is display type, so it takes wide steps (the digits, the dial, the greeting and the date
 * line all grow together). The search box is a control with text in it, so Large stays a little gentler (it must stay a search box rather
 * than a banner) and its text and buttons have floors (see homeSize.css) so Small stays readable and easy to hit. The box's own steps are
 * chosen so that its height and width are whole pixels at each size (42 · 56 · 70, 510 · 680 · 850): the canvas of its effect is laid over
 * it, and a box on a half pixel would never quite line up with what is drawn round it.
 */
const SCALE: Record<SizePart, Record<HomeSize, number>> = {
  clock: { sm: 0.75, md: 1, lg: 1.3 },
  search: { sm: 0.75, md: 1, lg: 1.25 },
};

/** The multiplier for a size (the clock's unless the search box is asked for). Medium is exactly 1. */
export const sizeScale = (size: HomeSize, part: SizePart = 'clock'): number => SCALE[part][size];

/** Below this width the search field has little room left for what you type, so Large is held back there. */
export const SEARCH_NARROW_QUERY = '(max-width: 519px)';
export const SEARCH_NARROW_CAP = 1.1;

/** The search box's multiplier on this window: its size's step, held at `SEARCH_NARROW_CAP` on a narrow one (a cap only ever stops growth). */
export const searchScale = (size: HomeSize, narrow: boolean): number => {
  const step = SCALE.search[size];
  return narrow ? Math.min(step, SEARCH_NARROW_CAP) : step;
};

/** The search box's multiplier when it fills a given box (the custom Home): its height decides, held back where the box is too narrow for that much text. */
export const boxScale = ({ w, h }: { w: number; h: number }): number => {
  const cap = w < 360 ? 1 : w < 520 ? SEARCH_NARROW_CAP : 1.8;
  return Math.round(Math.min(cap, Math.max(0.7, h / 56)) * 100) / 100;
};

/** The CSS custom property a part reads its multiplier from (`--clock-scale`, `--search-scale`; registered in homeSize.css). */
export const sizeVar = (part: SizePart): `--${SizePart}-scale` => `--${part}-scale`;

/** Inline style that sets a part's multiplier on its root: `style={sizeVars('clock', sizeScale(size))}`. */
export const sizeVars = (part: SizePart, scale: number): CSSProperties => ({ [sizeVar(part)]: scale }) as CSSProperties;
