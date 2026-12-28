import { useEffect, useMemo, useRef, useState } from 'react';
import { Skeleton } from '@/components/ui';
import { metaOf } from './catalog';
import { ItemView } from './ItemView';
import { type Config, type Item, ROWS_PER_SCREEN } from './model';

const CELL = 27;
const ROW = 810 / ROWS_PER_SCREEN;
const none = () => {};

/** A live miniature of a widget at its usual size, with sample content: it asks no server, saves nothing and can't be focused. Drawn once it scrolls into view. */
export function WidgetPreview({ type, w, h, config }: { type: string; w: number; h: number; config?: Config }) {
  const ref = useRef<HTMLDivElement>(null);
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || seen) return;
    const io = new IntersectionObserver((entries) => entries.some((e) => e.isIntersecting) && setSeen(true), { rootMargin: '200px' });
    io.observe(el);
    return () => io.disconnect();
  }, [seen]);
  const meta = metaOf(type);
  const item = useMemo<Item>(
    () => ({ id: `preview-${type}`, type, frame: meta?.frame ?? 'card', title: meta?.title ?? true, zoom: 1, config: config ?? {} }),
    [type, meta, config],
  );
  if (!meta) return null;
  const fullW = meta.size.w * CELL;
  const fullH = meta.size.h * ROW;
  const scale = Math.min(1, w / fullW, h / fullH);
  return (
    <div
      ref={ref}
      inert
      aria-hidden="true"
      className="pointer-events-none relative overflow-hidden"
      style={{ width: Math.round(fullW * scale), height: Math.round(fullH * scale) }}
    >
      {seen ? (
        <div className="absolute left-0 top-0 origin-top-left" style={{ width: fullW, height: fullH, transform: `scale(${scale})` }}>
          <ItemView item={item} w={fullW} h={fullH} preview setConfig={none} />
        </div>
      ) : (
        <Skeleton className="size-full" />
      )}
    </div>
  );
}
