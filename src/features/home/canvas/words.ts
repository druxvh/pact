/** What the editor says about the items: the name of each one for a screen reader, and what a change did. */
import { limitsFor, metaOf } from './catalog';
import { type Canvas, type Item, type Place, placesFor, type SizeClass } from './model';

const cell = (n: number) => String(Math.round(n * 100) / 100);
export const labelOf = (item: Item): string => metaOf(item.type)?.label ?? 'Unknown widget';
export const describe = (item: Item, p: Place): string =>
  `${labelOf(item)}, column ${cell(p.x + 1)}, row ${cell(p.y + 1)}, ${cell(p.w)} wide, ${cell(p.h)} high`;

/** One step from `was` to `now` in words, for people who don't see it happen. Empty for what the control used says by itself (a slider, a switch). */
export function whatChanged(was: Canvas, now: Canvas, cls: SizeClass, selected: string | null): string {
  const gone = was.items.filter((i) => !now.items.some((n) => n.id === i.id));
  const came = now.items.filter((i) => !was.items.some((w) => w.id === i.id));
  if (gone.length + came.length > 1) return `Layout changed, ${now.items.length} widgets`;
  if (gone[0]) return `${labelOf(gone[0])} removed`;
  const item = came[0] ?? now.items.find((i) => i.id === selected);
  const place = item && placesFor(now, cls, limitsFor(now.items))[item.id];
  if (!item || !place) return '';
  if (came[0]) return `Added ${describe(item, place)}`;
  const before = placesFor(was, cls, limitsFor(was.items))[item.id];
  return before && describe(item, before) === describe(item, place) ? '' : describe(item, place);
}
