import { type CSSProperties, type KeyboardEvent, type PointerEvent, type ReactNode, useEffect, useRef } from 'react';
import { cn } from '@/lib/cn';
import { useWidgetPlace } from '../../frame';

/**
 * Look along a drawing: point at it (or drag a finger over it, or use the arrow keys) and the widget shows that moment; leave and it is back to now.
 * `value` is null while nobody looks.
 */
export function Scrub({
  label,
  count,
  value,
  rest,
  text,
  at,
  onChange,
  className,
  style,
  children,
}: {
  label: string;
  count: number;
  value: number | null;
  /** Where the arrow keys start from: the present. */
  rest: number;
  /** What the current position means, for a screen reader. */
  text: string;
  /** Which step is under a position 0…1 across. */
  at: (x: number) => number;
  onChange: (i: number | null) => void;
  className?: string;
  style?: CSSProperties;
  children: ReactNode;
}) {
  const { preview } = useWidgetPlace();
  const clamp = (n: number) => Math.max(0, Math.min(count - 1, n));
  const point = (e: PointerEvent<HTMLElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    if (box.width) onChange(clamp(at((e.clientX - box.left) / box.width)));
  };
  // a drawing that goes away while somebody looks along it (the widget got smaller) says no goodbye: neither blur nor leave
  const leave = useRef(onChange);
  leave.current = onChange;
  useEffect(() => () => leave.current(null), []);
  const key = (e: KeyboardEvent) => {
    if (e.altKey || e.ctrlKey || e.metaKey) return; // Alt + ← is the browser's
    const now = value ?? rest;
    const to = { ArrowRight: now + 1, ArrowUp: now + 1, ArrowLeft: now - 1, ArrowDown: now - 1, Home: 0, End: count - 1, Escape: null }[e.key];
    if (to === undefined || (to === null && value === null)) return;
    e.preventDefault();
    e.stopPropagation();
    onChange(to === null ? null : clamp(to));
  };
  return (
    <div
      role="slider"
      tabIndex={preview ? -1 : 0}
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={Math.max(0, count - 1)}
      aria-valuenow={value ?? rest}
      aria-valuetext={text}
      onPointerMove={point}
      onPointerDown={point}
      onPointerLeave={() => onChange(null)}
      onPointerCancel={() => onChange(null)}
      onBlur={() => onChange(null)}
      onKeyDown={key}
      style={style}
      // a finger going sideways looks along the drawing; up and down still scrolls the page
      className={cn('relative cursor-crosshair touch-pan-y rounded-sm outline-offset-0', className)}
    >
      {children}
    </div>
  );
}
