/**
 * Petal's colours. Light is blush paper with soft pastel fields of pink, baby blue, lilac, cream and a breath of mint; dark is the same
 * garden after dusk (rose, indigo and plum on a dusky plum). The `base` is the page background of the style (styles/petal.css
 * `--background`; a test compares them) — the scene paints its own base so the page colour never flashes behind it.
 *
 * Everything is low contrast on purpose: fields are a few percent away from the base, and the little shapes that float over them (bubbles,
 * hearts, sparkles) are tints of the same family at about half opacity. The page lays its cards over all of this, so none of it may compete
 * with text.
 */
import { hexToRgb, mixRgb, rgbToHex } from '../../colors';

export type PetalPalette = {
  /** The page colour. */
  base: string;
  /** Soft colour fields, in the order of `BLOBS` (field.ts): pink, blue, lilac, cream, a blush in the middle, a second pink. */
  blob: readonly string[];
  /** How strong each field is at its centre (0…1). */
  blobAlpha: readonly number[];
  /** Ring colours of the bubbles (pink, blue, mint). */
  bubble: readonly string[];
  /** Heart fills (pink, light pink, lilac). */
  heart: readonly string[];
  /** Sparkle fills (warm gold, pink, blue). */
  star: readonly string[];
  /** How much of its colour a bubble's body, a heart and a sparkle keep (0…1). */
  shape: { bubbleBody: number; bubbleRing: number; heart: number; star: number };
};

export const PETAL_LIGHT: PetalPalette = {
  base: '#fff4f8',
  blob: ['#f8c8db', '#b9ddfa', '#decaf9', '#ffeccf', '#ffd9e8', '#fad7e4'],
  blobAlpha: [0.56, 0.5, 0.34, 0.62, 0.3, 0.45],
  bubble: ['#ec6f9f', '#6fb2e8', '#4fbf9b'],
  heart: ['#ec6f9f', '#f4abc7', '#b99af0'],
  star: ['#f0a063', '#ec6f9f', '#6fb2e8'],
  shape: { bubbleBody: 0.2, bubbleRing: 0.6, heart: 0.5, star: 0.78 },
};

export const PETAL_DARK: PetalPalette = {
  base: '#2a1a2c',
  blob: ['#93427b', '#3d4f9e', '#6c3d8f', '#8a4a6a', '#a14577', '#833a75'],
  blobAlpha: [0.5, 0.44, 0.36, 0.28, 0.14, 0.32],
  bubble: ['#f29abc', '#8fb8ec', '#5fc9a8'],
  heart: ['#ee7ba7', '#f4a9c5', '#c8a8f2'],
  star: ['#f5b98f', '#f5b0ca', '#9ec3ef'],
  shape: { bubbleBody: 0.18, bubbleRing: 0.62, heart: 0.5, star: 0.48 },
};

const WHITE = '#ffffff';
/** What the pink fields are mixed toward in dark: a deep violet-plum, so they sink into the page as a dusky rose rather than a muddy brown. */
const DEEP_PLUM = '#4a1d5e';
const mixHex = (a: string, b: string, t: number): string => rgbToHex(mixRgb(hexToRgb(a), hexToRgb(b), t));

/**
 * The palette for a theme with the person's accent worked into the pink slots (a pink field, the pink bubbles, hearts and sparkles), so the
 * garden follows the accent the way the buttons do: pastel pink for the bundle's pink, pastel green if they pick green. (The pink
 * slots of the two tables above are what this makes of the bundle's own pink — a test holds them equal — so they are also the fallback.) The blue, lilac,
 * cream and mint stay as they are. A string that is not a colour leaves the table untouched.
 */
export function petalPalette(dark: boolean, accent: string): PetalPalette {
  const base = dark ? PETAL_DARK : PETAL_LIGHT;
  if (!/^#[0-9a-f]{6}$/i.test(accent)) return base;
  const blob = [...base.blob];
  const heart = [...base.heart];
  const bubble = [...base.bubble];
  const star = [...base.star];
  if (dark) {
    blob[0] = mixHex(accent, DEEP_PLUM, 0.55);
    blob[5] = mixHex(accent, DEEP_PLUM, 0.65);
    heart[0] = mixHex(accent, WHITE, 0.08);
    heart[1] = mixHex(accent, WHITE, 0.4);
    bubble[0] = mixHex(accent, WHITE, 0.3);
    star[1] = mixHex(accent, WHITE, 0.45);
  } else {
    blob[0] = mixHex(accent, WHITE, 0.62);
    blob[5] = mixHex(accent, WHITE, 0.72);
    heart[0] = accent;
    heart[1] = mixHex(accent, WHITE, 0.42);
    bubble[0] = accent;
    star[1] = accent;
  }
  return { ...base, blob, heart, bubble, star };
}
