/** The list on the wheel. Its own small file: the catalog reads it with every canvas, the rest of the widget is loaded later. */
export const MAX_OPTIONS = 24;
export const MAX_LENGTH = 40;
export const DEFAULT_OPTIONS = ['Pizza', 'Sushi', 'Tacos', 'Salad', 'Ramen', 'Leftovers'] as const;

/** Anything → up to 24 short, non-empty lines. The same line twice is fine: it simply has two chances. */
export function cleanOptions(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .slice(0, 500)
    .flatMap((o) => (typeof o === 'string' ? [[...o.replace(/\s+/g, ' ').trim()].slice(0, MAX_LENGTH).join('').trim()] : []))
    .filter(Boolean)
    .slice(0, MAX_OPTIONS);
}
export const parseLines = (text: string): string[] => cleanOptions(text.split(/\r?\n/));
