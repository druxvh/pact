import { LayoutDashboard, Plus } from 'lucide-react';
import { type RefObject, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ErrorBoundary } from '@/app/ErrorBoundary';
import { Button, EmptyState } from '@/components/ui';
import { useHomeLinks } from '@/features/home/ShortcutGrid';
import { cn } from '@/lib/cn';
import { useFlag } from '@/lib/flags';
import { lazyComponent } from '@/lib/lazyComponent';
import { limitsFor } from './catalog';
import { setItemConfig, useEditor } from './editor';
import { HomeLinksContext } from './homeLinks';
import { ItemView } from './ItemView';
import { bottomOf, COLS, classFor, placesFor, rowHeight } from './model';
import './canvas.css';
import { type Geo, stage, toPx } from './stage';
import { useHomeCanvasStore } from './store';

const EditorLayer = lazyComponent(() => import('./EditorLayer'));
const EditorChrome = lazyComponent(() => import('./EditorChrome'));

/** Width of the canvas when another window class is being arranged. */
const DEVICE_WIDTH = { wide: undefined, medium: 768, small: 390 } as const;

function useSize(ref: RefObject<HTMLElement | null>): { w: number; h: number } | null {
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const read = () => {
      const next = { w: el.clientWidth, h: el.clientHeight };
      setSize((was) => (was && was.w === next.w && was.h === next.h ? was : next));
    };
    read();
    const ro = new ResizeObserver(read);
    ro.observe(el);
    return () => ro.disconnect();
  }, [ref]);
  return size;
}

/** The custom Home: the person's items where they put them. The same tree draws it while it is being edited, so nothing reloads when the editor opens. */
export default function HomeCanvas({ scroller, className }: { scroller: RefObject<HTMLDivElement | null>; className?: string }) {
  const editing = useEditor((s) => s.open);
  const draft = useEditor((s) => s.draft);
  const drag = useEditor((s) => s.drag);
  const device = useEditor((s) => s.device);
  const start = useEditor((s) => s.start);
  const saved = useHomeCanvasStore((s) => s.canvas);
  const canvas = (editing && draft) || saved;
  const links = useHomeLinks();
  const nowPlaying = useFlag('nowPlaying');

  const area = useRef<HTMLDivElement>(null);
  const size = useSize(scroller);
  const cls = (editing && device) || classFor(size?.w ?? 1200);
  const gap = canvas.options.gap;
  const width = Math.min(size?.w ?? 0, (editing && device && DEVICE_WIDTH[device]) || Number.POSITIVE_INFINITY) - 16;
  const height = size?.h ?? 0;
  const geo = useMemo<Geo>(() => ({ cls, cols: COLS[cls], cw: width / COLS[cls], rh: rowHeight(cls, height), gap }), [cls, width, height, gap]);

  const limits = useMemo(() => limitsFor(canvas.items), [canvas.items]);
  const places = useMemo(() => placesFor(canvas, cls, limits), [canvas, cls, limits]);
  const shown = drag?.places ?? places;
  // switched off by the owner (lib/flags): not there, except in the editor where its place can still be changed
  const items = nowPlaying || editing ? canvas.items : canvas.items.filter((i) => i.type !== 'nowPlaying');
  // while editing there is always a screenful of free room underneath
  const rows = bottomOf(shown) + (editing ? 14 : 0);

  useLayoutEffect(() => {
    stage.el = area.current;
    stage.scroller = scroller.current;
    stage.geo = geo;
    return () => {
      stage.el = null;
      stage.geo = null;
      stage.scroller = null;
    };
  }, [geo, scroller]);

  return (
    <HomeLinksContext.Provider value={links}>
      {/* overflow-x-hidden: the search bar effect's glow reaches past its box */}
      <div ref={scroller} className={cn('relative isolate overflow-y-auto overflow-x-hidden', className)}>
        {size && items.length === 0 && !editing && (
          <div className="grid h-full place-items-center">
            <EmptyState
              icon={LayoutDashboard}
              title="A blank Home"
              description="Put anything you like on it, anywhere you like."
              action={
                <Button variant="primary" onClick={() => start({ panel: 'widgets' })}>
                  <Plus />
                  Add widgets
                </Button>
              }
            />
          </div>
        )}
        <div
          ref={area}
          data-home-canvas={cls}
          data-editing={editing || undefined}
          className={cn(
            'relative mx-auto',
            canvas.options.dots && !editing && 'home-canvas-dots',
            editing && device && device !== 'wide' && 'rounded-lg outline-1 outline-border outline-dashed',
          )}
          style={
            {
              width,
              height: Math.max(items.length || editing ? height - 1 : 0, Math.ceil(rows * geo.rh + gap)),
              '--cell-w': `${geo.cw}px`,
              '--cell-h': `${geo.rh}px`,
            } as React.CSSProperties
          }
        >
          {size &&
            items.map((item, i) => {
              const place = shown[item.id];
              if (!place) return null;
              const held = drag?.id === item.id;
              const box = held ? drag.at : toPx(place, geo);
              // Pushed aside, it keeps its size to the pixel (rounding would change it by one now and then, and its widget would be drawn anew at every step).
              const rest = drag && !held ? places[item.id] : undefined;
              if (rest && rest.w === place.w && rest.h === place.h) {
                const { width: w, height: h } = toPx(rest, geo);
                Object.assign(box, { width: w, height: h });
              }
              return (
                <div
                  key={item.id}
                  data-canvas-item={item.type}
                  inert={editing}
                  className={cn('absolute focus-within:z-(--front)!', editing && !held && 'home-canvas-settle', held && 'opacity-90 drop-shadow-xl')}
                  style={{ ...box, zIndex: held ? 200 : i + 1, '--front': 150 } as React.CSSProperties}
                >
                  <ItemView item={item} w={Math.round(box.width)} h={Math.round(box.height)} setConfig={setItemConfig} />
                </div>
              );
            })}
          {editing && size && (
            <ErrorBoundary label="the editor">
              <EditorLayer items={items} places={shown} geo={geo} />
            </ErrorBoundary>
          )}
        </div>
      </div>
      {editing && <EditorChrome cls={cls} natural={classFor(size?.w ?? 1200)} />}
    </HomeLinksContext.Provider>
  );
}
