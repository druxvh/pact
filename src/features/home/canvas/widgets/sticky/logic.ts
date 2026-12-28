export type Note = { text: string };

export const MAX_NOTE = 20_000;
export function cleanNote(raw: unknown): Note {
  const text = raw && typeof raw === 'object' && 'text' in raw ? raw.text : '';
  return {
    text:
      typeof text === 'string'
        ? text
            .replaceAll('\u0000', '')
            .slice(0, MAX_NOTE)
            .replace(/[\ud800-\udbff]$/, '')
        : '',
  };
}

/** What `to` changed in `from`: the letters from `start` to `end` became `put`. */
function change(from: string, to: string): { start: number; end: number; put: string } {
  const a = [...from];
  const b = [...to];
  let head = 0;
  while (head < a.length && head < b.length && a[head] === b[head]) head++;
  let tail = 0;
  while (tail < a.length - head && tail < b.length - head && a[a.length - 1 - tail] === b[b.length - 1 - tail]) tail++;
  return { start: head, end: a.length - tail, put: b.slice(head, b.length - tail).join('') };
}
/** Two tabs changed the note `base` at the same time: everything either wrote stays, everything either took out goes. */
export function merge(base: string, mine: string, theirs: string): string {
  if (theirs === base || theirs === mine) return mine;
  if (mine === base) return theirs;
  const m = change(base, mine);
  const t = change(base, theirs);
  const all = [...base];
  const cut = (from: number, to?: number) => all.slice(from, to).join('');
  if (t.end <= m.start) return cut(0, t.start) + t.put + cut(t.end, m.start) + m.put + cut(m.end);
  if (m.end <= t.start) return cut(0, m.start) + m.put + cut(m.end, t.start) + t.put + cut(t.end);
  return cut(0, Math.min(m.start, t.start)) + t.put + m.put + cut(Math.max(m.end, t.end));
}

/** In the order the fold turns through them. */
export const COLORS = ['yellow', 'orange', 'pink', 'lilac', 'blue', 'green', 'white', 'theme'] as const;
export type Color = (typeof COLORS)[number];
export const COLOR_LABEL: Record<Color, string> = {
  yellow: 'Yellow',
  orange: 'Orange',
  pink: 'Pink',
  lilac: 'Lilac',
  blue: 'Blue',
  green: 'Green',
  white: 'White',
  theme: 'Match the style',
};
export const colorOf = (v: unknown): Color | null => ((COLORS as readonly unknown[]).includes(v) ? (v as Color) : null);
export const nextColor = (c: Color): Color => COLORS[(COLORS.indexOf(c) + 1) % COLORS.length] as Color;

export const MIN_TYPE = 13;
/** The largest the words may get in a box of this size: a short note fills it like a headline, without one word filling a line. */
export const maxType = (w: number, h: number): number => Math.round(Math.max(MIN_TYPE, Math.min(44, w / 6.5, h / 3)));

/** The largest whole size from MIN_TYPE to `max` at which it fits (bigger never fits where smaller doesn't); MIN_TYPE when none does, and the note scrolls. */
export function fitType(max: number, fits: (px: number) => boolean): number {
  let lo = MIN_TYPE;
  let hi = Math.max(MIN_TYPE, Math.floor(max));
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (fits(mid)) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}
