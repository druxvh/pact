import { type AccentChoice, baseColor } from '@/lib/appearance/accent';
import { oklchToHex, parseHex } from '@/lib/oklch';
import { rgbToHex } from './colors';

/** The accent as `#rrggbb` for a scene: a custom accent exactly as typed (the pipeline clamps its lightness for *text*; a wallpaper wants the pure colour), a preset in the current theme. */
export function accentHex(choice: AccentChoice, dark: boolean): string {
  if (choice.kind !== 'custom') return oklchToHex(baseColor(choice, dark ? 'dark' : 'light'));
  const rgb = parseHex(choice.hex); // "#f0a" is a valid accent too; the scenes read six digits
  return rgb ? rgbToHex([rgb.r, rgb.g, rgb.b]) : choice.hex;
}
