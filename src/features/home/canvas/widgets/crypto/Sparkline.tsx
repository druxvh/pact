import { useId, useState } from 'react';
import { cn } from '@/lib/cn';

/** The path of a series in a w × h box, with half a stroke of air so the peaks aren't cut. A flat series runs through the middle. */
export function linePath(values: readonly number[], w: number, h: number, pad = 2): { line: string; points: Array<[number, number]> } {
  const min = Math.min(...values);
  const span = Math.max(...values) - min;
  const points = values.map((v, i): [number, number] => [
    values.length > 1 ? (i / (values.length - 1)) * w : w / 2,
    span > 0 ? pad + (1 - (v - min) / span) * (h - pad * 2) : h / 2,
  ]);
  return { line: points.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`).join(''), points };
}

/** A small line of recent values. With `onPoint` it can be explored with the pointer; the reading belongs to whoever shows it. */
export function Sparkline({
  values,
  width,
  height,
  label,
  className,
  area = height >= 28,
  onPoint,
}: {
  values: readonly number[];
  width: number;
  height: number;
  label: string;
  /** The colour, as a text colour. */
  className?: string;
  area?: boolean;
  onPoint?: (index: number | null) => void;
}) {
  const id = useId();
  const [at, setAt] = useState<number | null>(null);
  if (values.length < 2 || width < 8 || height < 8) return null;
  const { line, points } = linePath(values, width, height);
  const move = (i: number | null) => {
    if (i === at) return;
    setAt(i);
    onPoint?.(i);
  };
  const dot = at === null ? undefined : points[at];
  return (
    <svg
      role="img"
      aria-label={label}
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      className={cn('block shrink-0 overflow-visible', className)}
      onPointerMove={
        onPoint &&
        ((e) => {
          const r = e.currentTarget.getBoundingClientRect();
          move(Math.min(values.length - 1, Math.max(0, Math.round(((e.clientX - r.left) / r.width) * (values.length - 1)))));
        })
      }
      onPointerLeave={onPoint && (() => move(null))}
    >
      {area && (
        <>
          <defs>
            <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="currentColor" stopOpacity="0.22" />
              <stop offset="1" stopColor="currentColor" stopOpacity="0" />
            </linearGradient>
          </defs>
          <path d={`${line}L${width} ${height}L0 ${height}Z`} fill={`url(#${id})`} />
        </>
      )}
      <path d={line} fill="none" stroke="currentColor" strokeWidth={height >= 60 ? 2 : 1.5} strokeLinejoin="round" strokeLinecap="round" />
      {dot && (
        <>
          <path d={`M${dot[0]} 0V${height}`} stroke="var(--border)" strokeWidth="1" />
          <circle cx={dot[0]} cy={dot[1]} r="3.5" fill="currentColor" stroke="var(--card)" strokeWidth="2" />
        </>
      )}
      {/* the whole box answers to the pointer, not just the ink */}
      {onPoint && <rect width={width} height={height} fill="transparent" />}
    </svg>
  );
}
