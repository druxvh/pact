import { memo, useMemo } from 'react';
import { monthOf, sayDay, weekdayOf } from './days';

const GAP = 2;
const HEAD = 15;
/** How many weeks fit `width`, and how large a day is then. */
export function weekGridSize(width: number, max = 53, min = 9, big = 15): { cell: number; weeks: number; height: number } {
  const cell = Math.min(big, Math.max(min, Math.floor(((width + GAP) / max - GAP) * 4) / 4));
  const weeks = Math.max(1, Math.min(max, Math.floor((width + GAP) / (cell + GAP))));
  return { cell, weeks, height: HEAD + 7 * (cell + GAP) - GAP };
}

/** The first day drawn: the start of the week `weeks - 1` weeks before today's. */
export const gridStart = (today: number, weeks: number, weekStart: number): number => today - ((weekdayOf(today) - weekStart + 7) % 7) - (weeks - 1) * 7;

export type Paint = { fill: string; opacity?: number } | null;

/** The last weeks as columns of days, month names above. A drawing: the days are too small to be buttons, so `onDay` only follows the mouse. */
export const WeekGrid = memo(function WeekGrid({
  width,
  today,
  weekStart,
  paint,
  label,
  onDay,
}: {
  width: number;
  today: number;
  weekStart: number;
  /** null = nothing that day. */
  paint: (n: number) => Paint;
  label: string;
  onDay?: (n: number | null) => void;
}) {
  const { cell, weeks, height } = weekGridSize(width);
  const step = cell + GAP;
  const start = gridStart(today, weeks, weekStart);
  const wide = weeks * step - GAP;
  const months = useMemo(() => {
    const out: Array<{ x: number; text: string }> = [];
    let last = -9;
    for (let c = 0; c < weeks; c++) {
      const n = start + c * 7;
      // named at its first whole week; a name needs about three columns, also before the right edge
      if ((c === 0 || monthOf(n) !== monthOf(n - 7)) && c - last >= 3 && (weeks - c) * step >= 24) {
        if (c === 0 && monthOf(n + 14) !== monthOf(n)) continue;
        out.push({ x: c * step, text: sayDay(n, { month: 'short' }) });
        last = c;
      }
    }
    return out;
  }, [start, weeks, step]);
  const at = (e: React.PointerEvent<SVGSVGElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const k = r.width / wide || 1; // (the canvas may be zoomed)
    const c = Math.floor((e.clientX - r.left) / k / step);
    const row = Math.floor(((e.clientY - r.top) / k - HEAD) / step);
    const n = start + c * 7 + row;
    onDay?.(row >= 0 && row < 7 && c >= 0 && c < weeks && n <= today ? n : null);
  };
  return (
    <svg
      role="img"
      aria-label={label}
      width={wide}
      height={height}
      className="block shrink-0"
      onPointerMove={onDay && at}
      onPointerLeave={onDay && (() => onDay(null))}
    >
      {months.map((m) => (
        <text key={m.x} x={m.x} y={10} fontSize={11} fill="var(--muted-foreground)">
          {m.text}
        </text>
      ))}
      {Array.from({ length: today - start + 1 }, (_, i) => {
        const n = start + i;
        const p = paint(n);
        return (
          <rect
            key={n}
            x={Math.floor(i / 7) * step}
            y={HEAD + (i % 7) * step}
            width={cell}
            height={cell}
            style={{ rx: 'max(0px, min(3px, var(--radius-xs)))' }}
            fill={p?.fill ?? 'var(--foreground)'}
            fillOpacity={p ? (p.opacity ?? 1) : 0.08}
            stroke={n === today ? 'var(--foreground)' : undefined}
            strokeWidth={n === today ? 1 : undefined}
          />
        );
      })}
    </svg>
  );
});
