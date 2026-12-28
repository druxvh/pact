import { useEffect, useRef, useState } from 'react';
import { type PdfDoc, pageSize, renderPage } from '@/features/tools/pdf/render';
import { cn } from '@/lib/cn';

/** One page, drawn only once it scrolls into view. `turn` rotates it visually (instant, no re-render). */
export function PageThumb({ doc, index, width = 140, turn = 0, className }: { doc: PdfDoc; index: number; width?: number; turn?: number; className?: string }) {
  const host = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [ratio, setRatio] = useState<number | null>(null); // height / width of the unrotated page
  const [visible, setVisible] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const el = host.current;
    if (!el) return;
    // both ways: a page that scrolls far away gives its canvas back (a 200-page file would otherwise hold 200 bitmaps)
    const io = new IntersectionObserver(([entry]) => entry && setVisible(entry.isIntersecting), { rootMargin: '300px' });
    io.observe(el);
    return () => io.disconnect();
  }, []);

  useEffect(() => {
    if (!visible) return; // asked for by every page of a long file at once, the sizes kept the pages on screen waiting
    let cancelled = false;
    pageSize(doc, index)
      .then((s) => !cancelled && setRatio(s.height / s.width))
      .catch(() => !cancelled && setFailed(true));
    return () => {
      cancelled = true;
    };
  }, [visible, doc, index]);

  useEffect(() => {
    const el = canvas.current;
    if (!visible || !el) return;
    let cancelled = false;
    const ac = new AbortController();
    renderPage(doc, index, el, width * 2, ac.signal).catch(() => !cancelled && setFailed(true)); // 2× → stays sharp when rotated/scaled
    return () => {
      cancelled = true;
      ac.abort();
      el.width = 0; // release the bitmap's memory (the element is sized by CSS, so nothing moves)
      el.height = 0;
    };
  }, [visible, doc, index, width]);

  const turned = turn % 180 !== 0;
  const h = (ratio ?? 1.41) * width;
  const boxW = turned ? h : width;
  const boxH = turned ? width : h;

  return (
    <div ref={host} className={cn('relative shrink-0 overflow-hidden rounded-md border bg-white shadow-xs', className)} style={{ width: boxW, height: boxH }}>
      {failed ? (
        <span className="absolute inset-0 grid place-items-center text-[11px] text-neutral-500">Can’t preview</span>
      ) : (
        <canvas
          ref={canvas}
          role="img"
          aria-label={`Page ${index + 1}`}
          className="absolute left-1/2 top-1/2 origin-center bg-white"
          style={{ width, height: h, transform: `translate(-50%, -50%) rotate(${turn}deg)` }}
        />
      )}
    </div>
  );
}
