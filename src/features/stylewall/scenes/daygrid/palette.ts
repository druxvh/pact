/**
 * Day Grid's colours. Ink and bone with one yellow, the same tokens as the Grind style (styles/grind.css): page, the squares that are
 * gone, the ones still to come, the hour marks and the hour you are burning. If a token there changes, change it here. The loud colour is
 * the user's accent (the style's bundle sets it to safety yellow), passed in per frame.
 */
import { hexToRgb, mixRgb, type RGB, rgbCss } from '../../colors';

type Tones = { bg: string; past: string; future: string; tick: string };

const LIGHT: Tones = { bg: '#ece8dc', past: '#dcd7c8', future: '#d2cdbd', tick: '#a29e8e' };
const DARK: Tones = { bg: '#0b0b0b', past: '#1f1f1c', future: '#2a2a26', tick: '#58564c' };
/** The hour in progress on bone is solid ink; on black it is the accent burned down to a glow. */
const INK: RGB = [11, 11, 11];

export type DayGridColors = {
  bg: string;
  /** A minute that is over. */
  past: string;
  /** A minute still to come (drawn as an outline). */
  future: string;
  /** The first square of each hour. */
  tick: string;
  /** The minutes already gone in the current hour. */
  burn: string;
  /** The minute you are in, at its brightest. */
  now: string;
  /** The minute you are in while it blinks off: ink on bone (the burned hour's own colour), a dark gap on black. */
  off: string;
};

/** `dark` is 0 (light) … 1 (dark), as the engine eases it; `accent` is `#rrggbb`. */
export function dayGridColors(dark: number, accent: string): DayGridColors {
  const m = Math.min(1, Math.max(0, dark));
  const mix = (a: string, b: string) => mixRgb(hexToRgb(a), hexToRgb(b), m);
  const bg = mix(LIGHT.bg, DARK.bg);
  const glow = mixRgb(hexToRgb(DARK.bg), hexToRgb(accent), 0.55);
  return {
    bg: rgbCss(bg),
    past: rgbCss(mix(LIGHT.past, DARK.past)),
    future: rgbCss(mix(LIGHT.future, DARK.future)),
    tick: rgbCss(mix(LIGHT.tick, DARK.tick)),
    burn: rgbCss(mixRgb(INK, glow, m)),
    now: rgbCss(hexToRgb(accent)),
    off: rgbCss(mix('#0b0b0b', DARK.past)),
  };
}
