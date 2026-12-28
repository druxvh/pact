import { Check, Globe, KeyRound, Plus, RotateCcw, Search, X } from 'lucide-react';
import { useMemo, useState } from 'react';
import { GroupLabel, IconButton, Input, Segmented, Slider, Switch } from '@/components/ui';
import { cn } from '@/lib/cn';
import { useFlag } from '@/lib/flags';
import { CATALOG, limitsFor, metaOf } from './catalog';
import { dragNew } from './drag';
import { type EditorPanel, hasRoom, useEditor } from './editor';
import { bottomOf, type Item, type Place, type SizeClass } from './model';
import { addItem, setOptions } from './ops';
import { WidgetPreview } from './Preview';
import { stage } from './stage';
import { newItemId, simpleSeeds, useHomeCanvasStore } from './store';
import { applyTemplate, TEMPLATES } from './templates';
import { CATEGORIES, CATEGORY_LABEL, type Category, type WidgetMeta } from './types';

function newItem(meta: WidgetMeta): Item {
  const item: Item = { id: newItemId(), type: meta.id, frame: meta.frame ?? 'card', title: meta.title ?? true, zoom: 1, config: {} };
  useEditor.getState().noteMade([item.id]);
  return item;
}

/** Puts an item in the first free spot and shows it. */
function place(item: Item, meta: WidgetMeta, cls: SizeClass) {
  const { change, select } = useEditor.getState();
  if (!hasRoom()) return;
  change((c) => addItem(c, item, meta.size, cls, limitsFor([...c.items, item])));
  select(item.id);
}

function Card({ meta, cls, taken }: { meta: WidgetMeta; cls: SizeClass; taken: boolean }) {
  const Icon = meta.icon;
  const note = meta.key?.required ? 'Needs your own API key' : meta.online ? 'Uses the internet' : null;
  return (
    // The button lies over the card instead of round it: the miniature holds real buttons, and one can't be inside another.
    <div
      className={cn(
        'group relative flex min-w-0 flex-col rounded-lg border p-2 transition-[border-color,background-color] duration-150',
        taken ? 'opacity-55' : 'hover:border-brand/50 hover:bg-accent/40',
      )}
    >
      <span className="grid h-28 w-full place-items-center overflow-hidden rounded-md bg-background">
        {/* (two cards side by side on a phone are narrower than the usual miniature) */}
        <WidgetPreview type={meta.id} w={Math.min(168, (window.innerWidth - 96) / 2)} h={104} />
      </span>
      <span className="mt-2 flex w-full items-center gap-1.5 text-[13px] font-medium">
        <Icon className="size-3.5 shrink-0 text-brand-text" aria-hidden="true" />
        <span className="min-w-0 flex-1 truncate">{meta.label}</span>
        {meta.key?.required ? (
          <KeyRound className="size-3 shrink-0 text-muted-foreground" aria-hidden="true" />
        ) : (
          meta.online && <Globe className="size-3 shrink-0 text-muted-foreground" aria-hidden="true" />
        )}
        {taken ? (
          <Check className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
        ) : (
          <Plus className="size-3.5 shrink-0 opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100" aria-hidden="true" />
        )}
      </span>
      <span className="mt-0.5 line-clamp-2 text-xs leading-snug text-muted-foreground">{meta.description}</span>
      <button
        type="button"
        disabled={taken}
        title={note ? `${meta.description} (${note})` : meta.description}
        aria-label={`${taken ? `${meta.label}, already on your Home` : `Add ${meta.label}`}${note ? `. ${note}` : ''}`}
        // (a disabled button still gets pointer events)
        onPointerDown={taken ? undefined : (e) => dragNew(e, meta.id, () => newItem(meta))}
        onClick={() => place(newItem(meta), meta, cls)}
        className={cn('absolute inset-0 rounded-lg', !taken && 'cursor-grab active:cursor-grabbing')}
      />
    </div>
  );
}

function Widgets({ cls }: { cls: SizeClass }) {
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<Category | 'all'>('all');
  const items = useEditor((s) => s.draft?.items);
  const removed = useHomeCanvasStore((s) => s.removed);
  const nowPlaying = useFlag('nowPlaying');
  const present = useMemo(() => new Set(items?.map((i) => i.type)), [items]);
  const here = useMemo(() => new Set(items?.map((i) => i.id)), [items]);
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const found = CATALOG.filter((m) => {
    if (!nowPlaying && m.id === 'nowPlaying') return false;
    if (category !== 'all' && m.category !== category) return false;
    const text = `${m.label} ${m.description} ${m.keywords ?? ''} ${CATEGORY_LABEL[m.category]}`.toLowerCase();
    return words.every((w) => text.includes(w));
  });
  const back = removed.filter((r) => !here.has(r.id) && metaOf(r.type) && !(metaOf(r.type)?.single && present.has(r.type)));

  return (
    <>
      <div className="space-y-2 px-3 pb-2">
        <div className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
          <Input aria-label="Search widgets" placeholder="Search widgets" value={query} onChange={(e) => setQuery(e.target.value)} className="h-8 pl-8" />
        </div>
        <fieldset className="no-scrollbar m-0 flex min-w-0 gap-1 overflow-x-auto border-0 p-0">
          <legend className="sr-only">Category</legend>
          {(['all', ...CATEGORIES] as const).map((c) => (
            <button
              key={c}
              type="button"
              aria-pressed={category === c}
              onClick={() => setCategory(c)}
              className={cn(
                'shrink-0 rounded-md px-2 py-1 text-xs font-medium outline-offset-[-2px] transition-colors',
                category === c ? 'bg-brand-soft text-brand-text' : 'text-muted-foreground hover:bg-accent hover:text-foreground',
              )}
            >
              {c === 'all' ? 'All' : CATEGORY_LABEL[c]}
            </button>
          ))}
        </fieldset>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 pb-3">
        {back.length > 0 && !query && category === 'all' && (
          <div className="mb-3">
            <GroupLabel className="mb-1.5">Recently removed</GroupLabel>
            <div className="flex flex-wrap gap-1.5">
              {back.slice(0, 8).map((r) => {
                const meta = metaOf(r.type) as WidgetMeta;
                return (
                  <button
                    key={r.id}
                    type="button"
                    title={`Bring back ${meta.label}, with what was in it`}
                    onClick={() => place(r, meta, cls)}
                    className="inline-flex items-center gap-1.5 rounded-md border px-2 py-1 text-xs font-medium transition-colors hover:border-brand/50 hover:bg-accent"
                  >
                    <RotateCcw className="size-3 text-muted-foreground" aria-hidden="true" />
                    {meta.label}
                  </button>
                );
              })}
            </div>
          </div>
        )}
        {found.length === 0 ? (
          <p className="py-10 text-center text-[13px] text-muted-foreground">No widget matches “{query.trim()}”.</p>
        ) : (
          <div className="grid grid-cols-2 gap-2">
            {found.map((m) => (
              <Card key={m.id} meta={m} cls={cls} taken={Boolean(m.single && present.has(m.id))} />
            ))}
          </div>
        )}
      </div>
    </>
  );
}

/** A picture of a layout, drawn from its places. */
export function LayoutThumb({ places, className }: { places: readonly Place[]; className?: string }) {
  const rows = Math.max(30, bottomOf(Object.fromEntries(places.map((p, i) => [i, p]))));
  return (
    <span aria-hidden="true" className={cn('relative block aspect-[16/10] w-full overflow-hidden rounded-md border bg-background', className)}>
      {places.map((p) => (
        <span
          key={`${p.x}-${p.y}-${p.w}-${p.h}`}
          className="absolute p-px"
          style={{ left: `${(p.x / 48) * 100}%`, top: `${(p.y / rows) * 100}%`, width: `${(p.w / 48) * 100}%`, height: `${(p.h / rows) * 100}%` }}
        >
          <span className="block size-full rounded-sm border border-brand/40 bg-brand-soft" />
        </span>
      ))}
    </span>
  );
}

function Layouts() {
  const change = useEditor((s) => s.change);
  const mine = useMemo(simpleSeeds, []);
  const all = [{ id: 'mine', label: 'My simple Home', description: 'The Home you had before customising.', seeds: mine }, ...TEMPLATES];
  return (
    <div className="min-h-0 flex-1 overflow-y-auto px-3 pb-3">
      <p className="mb-2 text-xs leading-snug text-muted-foreground">
        Replaces what is on the page. Widgets you already have keep their content, and undo brings everything back.
      </p>
      <div className="grid grid-cols-2 gap-2">
        {all.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => {
              const made: string[] = [];
              change((c) =>
                applyTemplate(c, t.seeds, () => {
                  const id = newItemId();
                  made.push(id);
                  return id;
                }),
              );
              useEditor.getState().noteMade(made);
              useEditor.getState().select(null);
              stage.scroller?.scrollTo({ top: 0 });
            }}
            className="rounded-lg border p-2 text-left transition-colors hover:border-brand/50 hover:bg-accent/40"
          >
            <LayoutThumb places={t.seeds} />
            <span className="mt-2 block text-[13px] font-medium">{t.label}</span>
            <span className="mt-0.5 block text-xs leading-snug text-muted-foreground">{t.description}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

function Options() {
  const options = useEditor((s) => s.draft?.options);
  const change = useEditor((s) => s.change);
  if (!options) return null;
  const set = (p: Parameters<typeof setOptions>[1], mark?: string) => change((c) => setOptions(c, p, limitsFor(c.items)), mark);
  return (
    <div className="space-y-3 px-3 pb-4">
      <div>
        <p className="text-[13px] font-medium">Space between widgets: {options.gap} px</p>
        <Slider aria-label="Space between widgets" min={0} max={32} step={2} value={options.gap} onValueChange={(gap) => set({ gap }, 'gap')} />
      </div>
      <label htmlFor="canvas-overlap" className="flex items-center justify-between gap-3">
        <span className="text-[13px]">
          <span className="font-medium">Let widgets overlap</span>
          <span className="block text-xs text-muted-foreground">Lay them on top of each other, instead of pushing neighbours down.</span>
        </span>
        <Switch id="canvas-overlap" checked={options.overlap} onCheckedChange={(overlap) => set({ overlap })} aria-label="Let widgets overlap" />
      </label>
      <label htmlFor="canvas-dots" className="flex items-center justify-between gap-3">
        <span className="text-[13px]">
          <span className="font-medium">Keep the dotted grid</span>
          <span className="block text-xs text-muted-foreground">Show it behind your widgets when you’re done, too.</span>
        </span>
        <Switch id="canvas-dots" checked={options.dots} onCheckedChange={(dots) => set({ dots })} aria-label="Keep the dotted grid" />
      </label>
    </div>
  );
}

/** The side panel of the editor. It slides out of the way while something from it is being dragged onto the page. */
export function Gallery({ panel, cls }: { panel: EditorPanel; cls: SizeClass }) {
  const setPanel = useEditor((s) => s.setPanel);
  const away = useEditor((s) => s.drag !== null);
  return (
    <aside
      aria-label="Widgets and layouts"
      className={cn(
        'absolute right-3 top-3 z-40 flex w-[min(26rem,calc(100%-1.5rem))] flex-col rounded-lg border bg-popover text-popover-foreground shadow-pop transition-[translate,opacity] duration-200 ease-out-expo',
        panel === 'options' ? 'max-h-[calc(100%-5.5rem)]' : 'bottom-20 max-sm:bottom-24', // (the bar below takes two lines on a phone)
        away && 'pointer-events-none translate-x-[110%] opacity-0',
      )}
    >
      <div className="flex items-center gap-2 p-3">
        <Segmented<EditorPanel>
          size="sm"
          aria-label="Panel"
          value={panel}
          onValueChange={setPanel}
          options={[
            { value: 'widgets', label: 'Widgets' },
            { value: 'layouts', label: 'Layouts' },
            { value: 'options', label: 'Options' },
          ]}
        />
        <IconButton label="Close" size="icon-sm" className="ml-auto" onClick={() => setPanel(null)}>
          <X />
        </IconButton>
      </div>
      {panel === 'widgets' ? <Widgets cls={cls} /> : panel === 'layouts' ? <Layouts /> : <Options />}
    </aside>
  );
}
