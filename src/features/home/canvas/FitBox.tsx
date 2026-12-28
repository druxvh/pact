import { type ReactNode, useLayoutEffect, useRef, useState } from 'react';

const JUSTIFY = { start: 'flex-start', center: 'center', end: 'flex-end' } as const;

/** Draws its content at its natural size and scales the whole of it to fill a w × h box, whatever the content is. */
export function FitBox({
  w,
  h,
  max = 8,
  align = 'center',
  onScale,
  children,
}: {
  w: number;
  h: number;
  max?: number;
  align?: keyof typeof JUSTIFY;
  /** Told what it came to, before the browser paints. */
  onScale?: (scale: number) => void;
  children: ReactNode;
}) {
  const inner = useRef<HTMLDivElement>(null);
  const [natural, setNatural] = useState<{ w: number; h: number } | null>(null);
  useLayoutEffect(() => {
    const el = inner.current;
    if (!el) return;
    // offset sizes: what the content takes before the transform
    const read = () => {
      const next = { w: el.offsetWidth, h: el.offsetHeight };
      setNatural((was) => (was && Math.abs(was.w - next.w) < 2 && Math.abs(was.h - next.h) < 2 ? was : next));
    };
    read();
    const ro = new ResizeObserver(read);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const scale = natural?.w && natural.h ? Math.min(max, w / natural.w, h / natural.h) : 1;
  useLayoutEffect(() => {
    if (natural) onScale?.(scale);
  }, [natural, scale, onScale]);
  return (
    <div className="flex size-full items-center" style={{ justifyContent: JUSTIFY[align] }}>
      <div
        ref={inner}
        className="w-max shrink-0"
        style={{
          transform: `scale(${scale})`,
          transformOrigin: align === 'start' ? 'left center' : align === 'end' ? 'right center' : 'center',
          visibility: natural ? undefined : 'hidden',
        }}
      >
        {children}
      </div>
    </div>
  );
}
