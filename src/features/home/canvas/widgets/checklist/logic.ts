import type { Json } from '../../model';

export type Entry = { id: string; text: string; done: boolean };
export type List = { items: Entry[] };

export const MAX_ENTRIES = 200;
export const MAX_TEXT = 300;

/** One line, without control characters, cut between characters rather than through an emoji. */
export function tidy(text: string): string {
  const one = text
    .replace(/[\p{Cc}\u2028\u2029]+/gu, ' ')
    .replace(/ {2,}/g, ' ')
    .trim();
  return one.length <= MAX_TEXT ? one : one.slice(0, MAX_TEXT).replace(/[\ud800-\udbff]$/, '');
}

export function cleanList(raw: unknown): List {
  const src = raw && typeof raw === 'object' && 'items' in raw && Array.isArray(raw.items) ? (raw.items as unknown[]) : [];
  const seen = new Set<string>();
  const items: Entry[] = [];
  for (const v of src) {
    if (items.length >= MAX_ENTRIES) break;
    if (!v || typeof v !== 'object') continue;
    const { id, text, done } = v as Record<string, Json | undefined>;
    if (typeof id !== 'string' || !id || id.length > 40 || /\s/.test(id) || seen.has(id) || typeof text !== 'string') continue;
    const t = tidy(text);
    if (!t) continue;
    seen.add(id);
    items.push({ id, text: t, done: done === true });
  }
  return { items };
}

/** A line of a list from somewhere else: its bullet, number or tick box goes, a ticked box counts as done. */
export function parseLine(line: string): { text: string; done: boolean } | null {
  const bare = tidy(line).replace(/^(?:[-*+•◦▪‣–—]\s+|\d{1,3}[.)]\s+)/, '');
  const box = /^(?:\[( |x|X)?\]|([☐☑✓✔✅])\ufe0f?)\s*/.exec(bare);
  const text = (box ? bare.slice(box[0].length) : bare).trim();
  if (!text) return null;
  return { text, done: Boolean(box && (/x/i.test(box[1] ?? '') || (box[2] && box[2] !== '☐'))) };
}

/** Adds what was typed or pasted, one item per line. `left` counts the lines there was no room for. */
export function addText(list: List, text: string, newId: () => string): { list: List; added: number; left: number } {
  const lines = text.split(/\r\n|[\n\r\u2028\u2029]/);
  const found = lines.length > 1 ? lines.flatMap((l) => parseLine(l) ?? []) : [{ text: tidy(text), done: false }].filter((e) => e.text); // typed: "1. e4" stays what was written
  const fit = found.slice(0, Math.max(0, MAX_ENTRIES - list.items.length));
  return { list: { items: [...list.items, ...fit.map((e) => ({ id: newId(), ...e }))] }, added: fit.length, left: found.length - fit.length };
}

export const setDone = (list: List, id: string, done: boolean): List => ({ items: list.items.map((i) => (i.id === id ? { ...i, done } : i)) });
export const rename = (list: List, id: string, text: string): List => ({
  items: list.items.map((i) => (i.id === id ? { ...i, text: tidy(text) || i.text } : i)),
});

/** Taken out, with where each was, so that Undo can put them back among whatever has changed since. */
export type Taken = Array<{ at: number; entry: Entry }>;
export function take(list: List, gone: (e: Entry) => boolean): { list: List; taken: Taken } {
  return { list: { items: list.items.filter((e) => !gone(e)) }, taken: list.items.flatMap((entry, at) => (gone(entry) ? [{ at, entry }] : [])) };
}
export function putBack(list: List, taken: Taken): List {
  const items = [...list.items];
  for (const { at, entry } of taken)
    if (items.length < MAX_ENTRIES && !items.some((i) => i.id === entry.id)) items.splice(Math.min(at, items.length), 0, entry);
  return { items };
}

export function sortBy(list: List, order: readonly string[]): List {
  const at = new Map(order.map((id, i) => [id, i]));
  return { items: [...list.items].sort((a, b) => (at.get(a.id) ?? order.length) - (at.get(b.id) ?? order.length)) };
}

export function progressOf({ items }: List): { done: number; total: number; share: number; all: boolean } {
  const done = items.filter((i) => i.done).length;
  return { done, total: items.length, share: items.length ? done / items.length : 0, all: items.length > 0 && done === items.length };
}

export type Layout = 'mini' | 'band' | 'plain' | 'hero';
/** mini: a ring and the next thing to do. band: low and wide, the ring beside columns. hero: room for a header with the ring. */
export function layoutFor(w: number, h: number): Layout {
  if (h < 116) return w >= 300 ? 'band' : 'mini';
  if (h < 190 && w >= 420) return 'band';
  return h >= 280 && w >= 300 ? 'hero' : 'plain';
}
export const columnsFor = (w: number): number => Math.max(1, Math.min(4, Math.floor(w / 230)));
