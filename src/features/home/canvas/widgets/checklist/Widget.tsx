import { Plus } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Button, Popover, PopoverContent, PopoverTrigger } from '@/components/ui';
import { WidgetCard } from '@/features/home/widgets/WidgetCard';
import { cn } from '@/lib/cn';
import { useWidgetData } from '../../data';
import { useBody } from '../../frame';
import type { WidgetProps } from '../../types';
import { type Actions, AddRow, Items, Struck, TickBox, useActions } from './Items';
import { cleanList, columnsFor, type List, layoutFor, progressOf } from './logic';
import { meta } from './meta';
import { Ring } from './Ring';

const DEMO: List = {
  items: [
    { id: 'a', text: 'Oat milk', done: true },
    { id: 'b', text: 'Good coffee', done: true },
    { id: 'c', text: 'Lemons', done: false },
    { id: 'd', text: 'Bread from the corner place', done: false },
    { id: 'e', text: 'Something for Friday', done: false },
  ],
};

const wordsOf = ({ done, total, all }: ReturnType<typeof progressOf>) => (all ? 'All done' : `${done} of ${total} done`);

/** The list, scrolling once it is longer than its room, with the line for the next item right under it. */
function Full({ list, actions, columns, narrow, tight }: { list: List; actions: Actions; columns: number; narrow: boolean; tight?: boolean }) {
  const scroller = useRef<HTMLDivElement>(null);
  const last = list.items.at(-1)?.id;
  const count = useRef(list.items.length);
  // biome-ignore lint/correctness/useExhaustiveDependencies: what was just added comes into view
  useEffect(() => {
    const el = scroller.current;
    if (el && list.items.length > count.current) el.scrollTop = el.scrollHeight;
    count.current = list.items.length;
  }, [last, list.items.length]);
  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      {list.items.length > 0 && (
        <div ref={scroller} className="relative min-h-0 overflow-y-auto overflow-x-hidden">
          <Items list={list} actions={actions} columns={columns} narrow={narrow} tight={tight} />
        </div>
      )}
      <AddRow list={list} actions={actions} narrow={narrow} tight={tight} />
    </div>
  );
}

/** Too small for a list: what comes next, one thing at a time. The ring opens the whole list. */
function Mini({ list, actions, w, h }: { list: List; actions: Actions; w: number; h: number }) {
  const [adding, setAdding] = useState(false);
  // a ticked item stays a moment, struck through, before the next one takes its place (and a slip can be ticked back)
  const [leaving, setLeaving] = useState<string | null>(null);
  useEffect(() => {
    if (!leaving) return;
    const t = setTimeout(() => setLeaving(null), 1100);
    return () => clearTimeout(t);
  }, [leaving]);
  const p = progressOf(list);
  const next = list.items.find((i) => i.id === leaving) ?? list.items.find((i) => !i.done);
  const size = Math.max(24, Math.min(64, Math.max(h - 14, Math.min(44, h))));
  return (
    <div className="flex min-h-0 flex-1 items-center gap-3">
      <Popover>
        <PopoverTrigger
          aria-label={`${p.total ? wordsOf(p) : 'Nothing on the list'}. Show the list`}
          className="shrink-0 rounded-full transition-transform hover:scale-105"
        >
          <Ring share={p.share} all={p.all} size={size}>
            {p.total === 0 ? (
              <Plus className="size-4 text-muted-foreground" />
            ) : (
              size >= 36 && (
                <span className="tabular text-[13px] font-semibold">
                  {p.done}/{p.total}
                </span>
              )
            )}
          </Ring>
        </PopoverTrigger>
        <PopoverContent align="start" className="flex max-h-80 w-72 flex-col p-2">
          <Full list={list} actions={actions} columns={1} narrow={false} />
        </PopoverContent>
      </Popover>
      {/* magnified in the smallest box, the ring is all there is room for; it opens the list */}
      <div className={cn('flex min-w-0 flex-1 flex-col justify-center gap-0.5', w < 120 && 'hidden')}>
        {adding ? (
          <AddRow list={list} actions={actions} narrow autoFocus onClose={() => setAdding(false)} />
        ) : (
          <>
            {next ? (
              <div key={next.id} className="flex animate-fade-up items-start gap-2">
                <TickBox
                  entry={next}
                  onTick={() => {
                    setLeaving(next.done ? null : next.id);
                    actions.tick(next);
                  }}
                />
                <span dir="auto" className="line-clamp-2 min-w-0 text-[13px] leading-[18px]">
                  <Struck entry={next} />
                </span>
              </div>
            ) : (
              <p className="text-[13px] leading-[18px] text-muted-foreground">{p.all ? 'All done' : 'Nothing here yet'}</p>
            )}
            <Button size="xs" variant="ghost" className="-ml-1 self-start px-1" onClick={() => setAdding(true)}>
              <Plus />
              Add
            </Button>
          </>
        )}
      </div>
    </div>
  );
}

export default function Widget({ id, config }: WidgetProps<{ name: string }>) {
  const [list, set] = useWidgetData(id, cleanList, DEMO);
  const actions = useActions(set);
  const { w, h } = useBody();
  const layout = layoutFor(w, h);
  const p = progressOf(list);
  const ring = Math.min(92, h);
  const big = (
    <span role="img" aria-label={wordsOf(p)}>
      <Ring share={p.share} all={p.all} size={layout === 'band' ? ring : 60}>
        <span className="tabular text-sm font-semibold">
          {p.done}/{p.total}
        </span>
      </Ring>
    </span>
  );
  return (
    <WidgetCard
      icon={meta.icon}
      title={config.name.trim() || meta.label}
      action={
        layout === 'plain' && p.total > 0 ? (
          <span className="flex shrink-0 items-center gap-1.5 text-xs text-muted-foreground">
            <Ring share={p.share} all={p.all} size={16} />
            <span className="tabular" aria-hidden="true">
              {p.done}/{p.total}
            </span>
            <span className="sr-only">{wordsOf(p)}</span>
          </span>
        ) : undefined
      }
    >
      {layout === 'mini' && <Mini list={list} actions={actions} w={w} h={h} />}
      {layout === 'band' && (
        <div className="flex min-h-0 flex-1 gap-4">
          {p.total > 0 && <div className="self-center">{big}</div>}
          <Full list={list} actions={actions} columns={columnsFor(w - ring - 16)} narrow={false} tight={h < 116} />
        </div>
      )}
      {layout === 'hero' && p.total > 0 && (
        <div className="mb-3 flex shrink-0 items-center gap-3.5 border-b pb-3">
          {big}
          <p>
            <span className="block text-xl font-semibold leading-tight tracking-tight">{p.all ? 'All done' : `${p.total - p.done} to go`}</span>
            <span className="text-[13px] text-muted-foreground">
              {p.done} of {p.total} done
            </span>
          </p>
        </div>
      )}
      {(layout === 'plain' || layout === 'hero') && <Full list={list} actions={actions} columns={columnsFor(w) > 1 && w >= 560 ? 2 : 1} narrow={w < 220} />}
    </WidgetCard>
  );
}
