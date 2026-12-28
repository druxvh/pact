import { BringToFront, Copy, SendToBack, Settings2, Trash2 } from 'lucide-react';
import { Fragment, type KeyboardEvent, memo, useEffect, useRef } from 'react';
import { IconButton, Popover, PopoverContent, PopoverTrigger } from '@/components/ui';
import { cn } from '@/lib/cn';
import { limitsFor, metaOf } from './catalog';
import { dragItem } from './drag';
import { hasRoom, useEditor } from './editor';
import { ItemSettings } from './ItemSettings';
import { HANDLES, type Handle, type Item, type Place, type Places, type SizeClass } from './model';
import { addItem, placeItem, removeItem, toLayer } from './ops';
import { type Box, type Geo, stage, toPx } from './stage';
import { describe, labelOf } from './words';

const HANDLE_CLASS: Record<Handle, string> = {
  n: 'left-3 right-3 -top-1.5 h-3 cursor-ns-resize',
  s: 'left-3 right-3 -bottom-1.5 h-3 cursor-ns-resize',
  e: 'top-3 bottom-3 -right-1.5 w-3 cursor-ew-resize',
  w: 'top-3 bottom-3 -left-1.5 w-3 cursor-ew-resize',
  ne: '-right-2 -top-2 size-4 cursor-nesw-resize',
  nw: '-left-2 -top-2 size-4 cursor-nwse-resize',
  se: '-right-2 -bottom-2 size-4 cursor-nwse-resize',
  sw: '-left-2 -bottom-2 size-4 cursor-nesw-resize',
};
const ARROWS: Record<string, readonly [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };

const onKey = (e: KeyboardEvent, item: Item, place: Place, cls: SizeClass) => {
  const { select, change } = useEditor.getState();
  const arrow = ARROWS[e.key];
  if (e.key === 'Enter' || e.key === ' ') {
    e.preventDefault();
    select(item.id, true);
    return;
  }
  if (!arrow || e.metaKey || e.ctrlKey) return;
  e.preventDefault();
  const step = e.altKey ? 0.25 : 1;
  const [dx, dy] = [arrow[0] * step, arrow[1] * step];
  const to = e.shiftKey ? { ...place, w: place.w + dx, h: place.h + dy } : { ...place, x: place.x + dx, y: place.y + dy };
  change((c) => placeItem(c, cls, item.id, to, limitsFor(c.items)), `nudge:${item.id}`);
};

/** A copy of an item with everything in it, in the first free room. Its size is the desktop's, which the other windows follow. */
export function duplicate(item: Item, cls: SizeClass): void {
  const { draft, copyOf, change, select } = useEditor.getState();
  if (!draft || !hasRoom()) return;
  const p = draft.wide[item.id];
  const copy = copyOf(item);
  change((c) => addItem(c, copy, { w: p?.w ?? 12, h: p?.h ?? 7 }, cls, limitsFor([...c.items, copy])));
  select(copy.id);
}

/** The surface to grab one item by, and its handles. On its own, so that a drag redraws the few that move and not all of them at every step. */
const Grip = memo(function Grip({ item, place, geo, at, layer, on }: { item: Item; place: Place; geo: Geo; at: Box | null; layer: number; on: boolean }) {
  const { select } = useEditor.getState();
  return (
    <div className={cn('group/edit absolute', !at && 'home-canvas-settle')} style={{ ...(at ?? toPx(place, geo)), zIndex: at ? 201 : on ? 180 : layer }}>
      <button
        type="button"
        data-edit-item={item.id}
        aria-label={describe(item, place)}
        aria-pressed={on}
        aria-describedby="home-editor-help"
        onPointerDown={(e) => dragItem(e, item.id, null)}
        onDoubleClick={() => select(item.id, true)}
        onFocus={(e) => e.currentTarget.matches(':focus-visible') && select(item.id)}
        onKeyDown={(e) => onKey(e, item, place, geo.cls)}
        className={cn(
          'absolute inset-0 touch-none rounded-lg outline-offset-0 transition-shadow',
          at ? 'cursor-grabbing' : 'cursor-grab',
          on ? 'ring-2 ring-brand' : 'ring-1 ring-foreground/15 hover:ring-2 hover:ring-brand/50',
        )}
      />
      {HANDLES.map((h) => (
        <span
          key={h}
          aria-hidden="true"
          onPointerDown={(e) => {
            e.stopPropagation();
            dragItem(e, item.id, h);
          }}
          className={cn(
            'absolute touch-none',
            HANDLE_CLASS[h],
            h.length === 2 && 'rounded-full border-2 border-brand bg-background shadow-sm transition-opacity',
            h.length === 2 && !on && 'opacity-0 group-hover/edit:opacity-100',
          )}
        />
      ))}
    </div>
  );
});

/** What the editor draws over the items: a surface to grab each one by, its handles and toolbar, the grid and the guides. */
export default function EditorLayer({ items, places, geo }: { items: readonly Item[]; places: Places; geo: Geo }) {
  const selected = useEditor((s) => s.selected);
  const drag = useEditor((s) => s.drag);
  const select = useEditor((s) => s.select);

  const incoming = drag?.type ? metaOf(drag.type) : undefined;

  return (
    <>
      {/* a press on the empty page lets go of the selected item (from the keyboard: Escape) */}
      <div className="home-canvas-grid absolute inset-0 rounded-lg" onPointerDown={() => select(null)} />
      {drag && (
        <div
          aria-hidden="true"
          className="absolute z-[190] flex items-center justify-center gap-2 overflow-hidden rounded-lg border-2 border-dashed border-brand/60 bg-brand-soft/60 p-2 text-sm font-medium text-brand-text"
          style={toPx(drag.place, geo)}
        >
          {incoming && (
            <>
              <incoming.icon className="size-4 shrink-0" />
              <span className="truncate">{incoming.label}</span>
            </>
          )}
        </div>
      )}
      {drag?.guides.map((g) => (
        <div
          key={`${g.axis}${g.at}`}
          aria-hidden="true"
          className={cn('pointer-events-none absolute z-[195]', g.axis === 'x' ? 'inset-y-0 w-px' : 'inset-x-0 h-px', g.centre ? 'bg-brand' : 'bg-brand/50')}
          style={g.axis === 'x' ? { left: g.at * geo.cw } : { top: g.at * geo.rh }}
        />
      ))}
      {items.map((item, i) => {
        const place = places[item.id];
        if (!place) return null;
        const on = selected === item.id;
        return (
          <Fragment key={item.id}>
            <Grip item={item} place={place} geo={geo} at={drag?.id === item.id ? drag.at : null} layer={i + 1} on={on} />
            {/* right behind its item, so Tab leads from one to the other */}
            {on && !drag && <Toolbar item={item} place={place} box={toPx(place, geo)} geo={geo} />}
          </Fragment>
        );
      })}
    </>
  );
}

const BAR = 36;

function Toolbar({ item, place, box, geo }: { item: Item; place: Place; box: Box; geo: Geo }) {
  const settings = useEditor((s) => s.settings);
  const overlap = useEditor((s) => s.draft?.options.overlap);
  const { select, change } = useEditor.getState();
  const single = metaOf(item.type)?.single;
  const known = metaOf(item.type) !== undefined;
  const wide = geo.cw * geo.cols;
  const width = 40 + (known ? 32 : 0) + (single || !known ? 0 : 32) + (overlap ? 64 : 0);
  const top = box.top >= BAR + 10 ? box.top - BAR - 8 : box.top + 8;
  const left = Math.max(4, Math.min(wide - width - 4, box.left + box.width / 2 - width / 2));

  // chosen from outside (a widget's own "Choose a place"): bring it into view
  const bar = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!stage.held) void bar.current?.scrollIntoView({ block: 'nearest' }); // (returns a promise in new browsers)
  }, []);

  return (
    <div
      ref={bar}
      role="toolbar"
      data-item-tools=""
      aria-label={`${labelOf(item)} tools`}
      className="absolute z-[210] flex h-9 items-center gap-0.5 rounded-lg border bg-popover px-1 shadow-pop"
      style={{ left, top }}
    >
      {known && (
        <Popover open={settings} onOpenChange={(open) => select(item.id, open)}>
          <PopoverTrigger render={<IconButton label="Settings" size="icon-sm" />}>
            <Settings2 />
          </PopoverTrigger>
          <PopoverContent side="bottom" align="center" className="w-[min(20rem,calc(100vw-1.5rem))] p-3">
            <ItemSettings item={item} place={place} geo={geo} />
          </PopoverContent>
        </Popover>
      )}
      {known && !single && (
        <IconButton label="Duplicate" size="icon-sm" onClick={() => duplicate(item, geo.cls)}>
          <Copy />
        </IconButton>
      )}
      {overlap && (
        <>
          <IconButton label="Bring to front" size="icon-sm" onClick={() => change((c) => toLayer(c, item.id, 'front'))}>
            <BringToFront />
          </IconButton>
          <IconButton label="Send to back" size="icon-sm" onClick={() => change((c) => toLayer(c, item.id, 'back'))}>
            <SendToBack />
          </IconButton>
        </>
      )}
      <IconButton label="Remove" size="icon-sm" onClick={() => change((c) => removeItem(c, item.id))}>
        <Trash2 />
      </IconButton>
    </div>
  );
}
