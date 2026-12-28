/**
 * The dashboard's charts, drawn with HTML and SVG — no chart library — and with the app's own colour tokens only, so they follow the
 * style, accent and light / dark choice like everything else.
 *
 * The rules they keep (dataviz): thin marks (columns at most 24 px wide, a 4 px rounded data end and a square baseline, a 2 px gap of surface
 * between touching marks), hairline recessive gridlines, one accent plus a neutral grey (never a rainbow), a legend whenever there are two
 * series, text always in text colours (the colour sits on the mark beside it), a tooltip that appears on hover AND on keyboard focus, and
 * a table twin for every chart so no number depends on hovering.
 */

import { Table } from 'lucide-react';
import { type KeyboardEvent, type ReactNode, useId, useRef, useState } from 'react';
import { Button } from '@/components/ui';
import { cn } from '@/lib/cn';
import { axisTicks, compact, full, longDate, niceMax, shortDate } from './derive';

/** The two series colours: the accent, and a neutral that adapts to light and dark (a mix of the text colour into the card). */
export const COLOR = {
  primary: 'var(--brand)',
  neutral: 'color-mix(in oklab, var(--foreground) 42%, var(--card))',
} as const;

export type Series = { label: string; color: string; values: readonly number[] };

/** A small coloured swatch that names a series (the legend's, and the tooltip's line key). */
function Key({ color, line }: { color: string; line?: boolean }) {
  return <span aria-hidden="true" className={cn('inline-block shrink-0 rounded-[2px]', line ? 'h-0.5 w-3' : 'size-2')} style={{ background: color }} />;
}

export function Legend({ series }: { series: readonly Series[] }) {
  return (
    <ul className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
      {series.map((s) => (
        <li key={s.label} className="flex items-center gap-1.5">
          <Key color={s.color} />
          {s.label}
        </li>
      ))}
    </ul>
  );
}

/** A card with a title, a one-line explanation, and — for a chart — the switch to its table twin. */
export function ChartCard({
  title,
  description,
  legend,
  table,
  className,
  children,
  busy,
}: {
  title: string;
  description?: string;
  legend?: readonly Series[];
  /** The same numbers as a table (columns, rows): shown instead of the chart when the switch is on. */
  table?: { columns: readonly string[]; rows: readonly (readonly (string | number)[])[] };
  className?: string;
  children: ReactNode;
  busy?: boolean;
}) {
  const [asTable, setAsTable] = useState(false);
  const id = useId();
  return (
    <section aria-labelledby={`${id}-t`} className={cn('rounded-lg border bg-card p-4 shadow-xs transition-opacity', busy && 'opacity-60', className)}>
      <header className="mb-3 flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
        <div className="min-w-[14rem] flex-1">
          <h3 id={`${id}-t`} className="text-[13px] font-semibold tracking-tight">
            {title}
          </h3>
          {description && <p className="text-xs leading-snug text-muted-foreground">{description}</p>}
        </div>
        <div className="flex shrink-0 items-center gap-3">
          {legend && legend.length > 1 && !asTable && <Legend series={legend} />}
          {table && (
            <Button
              variant="ghost"
              size="xs"
              aria-pressed={asTable}
              onClick={() => setAsTable((v) => !v)}
              title={asTable ? 'Show the chart' : 'Show these numbers as a table'}
            >
              <Table /> {asTable ? 'Chart' : 'Table'}
            </Button>
          )}
        </div>
      </header>
      {asTable && table ? <DataTable columns={table.columns} rows={table.rows} /> : children}
    </section>
  );
}

export function DataTable({ columns, rows }: { columns: readonly string[]; rows: readonly (readonly (string | number)[])[] }) {
  return (
    <div className="max-h-64 overflow-auto rounded-md border">
      <table className="w-full border-collapse text-left text-xs tabular-nums">
        <thead className="sticky top-0 bg-card text-muted-foreground">
          <tr>
            {columns.map((c, i) => (
              <th key={c} scope="col" className={cn('border-b px-3 py-1.5 font-medium', i > 0 && 'text-right')}>
                {c}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={String(r[0])} className="border-b border-border/60 last:border-0">
              {r.map((cell, i) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: a table row's cells are positional
                <td key={i} className={cn('px-3 py-1', i > 0 && 'text-right')}>
                  {typeof cell === 'number' ? full(cell) : cell}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/**
 * Columns per day: one series, or two stacked. The slot under each column is its hit target (hover or arrow keys; Home / End jump),
 * and the tooltip names the day and every series at it.
 */
export function ColumnChart({ days, series, height = 168, noun }: { days: readonly string[]; series: readonly Series[]; height?: number; noun: string }) {
  const [active, setActive] = useState<number | null>(null);
  const [focused, setFocused] = useState(0);
  const slots = useRef<Array<HTMLButtonElement | null>>([]);
  const n = days.length;
  const tabStop = Math.min(focused, n - 1); // (a shorter range may have dropped the day that had it)
  const totals = days.map((_, i) => series.reduce((sum, s) => sum + (s.values[i] ?? 0), 0));
  const top = niceMax(Math.max(0, ...totals));
  const ticks = axisTicks(top);
  const stacked = series.length > 1;

  const move = (to: number) => {
    const i = Math.max(0, Math.min(n - 1, to));
    setFocused(i);
    setActive(i);
    slots.current[i]?.focus();
  };
  const onKey = (e: KeyboardEvent<HTMLButtonElement>, i: number) => {
    const next = e.key === 'ArrowRight' ? i + 1 : e.key === 'ArrowLeft' ? i - 1 : e.key === 'Home' ? 0 : e.key === 'End' ? n - 1 : null;
    if (next === null) return;
    e.preventDefault();
    move(next);
  };

  const label = (i: number) =>
    `${longDate(days[i] ?? '')}: ${full(totals[i] ?? 0)} ${noun}${stacked ? ` (${series.map((s) => `${full(s.values[i] ?? 0)} ${s.label.toLowerCase()}`).join(', ')})` : ''}`;

  const tip = active !== null && active < n ? active : null;
  const align = tip === null ? 'center' : tip < n * 0.18 ? 'start' : tip > n * 0.82 ? 'end' : 'center';

  return (
    <div className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-2 pb-5 pt-2">
      <div className="relative text-right text-[11px] tabular-nums text-subtle-foreground" style={{ height }} aria-hidden="true">
        {ticks.map((t) => (
          <span key={t} className="absolute right-0 -translate-y-1/2" style={{ bottom: `${(t / top) * 100}%` }}>
            {compact(t)}
          </span>
        ))}
      </div>
      <div className="relative" style={{ height }}>
        {ticks.map((t) => (
          <span key={t} aria-hidden="true" className="absolute inset-x-0 h-px bg-border" style={{ bottom: `${(t / top) * 100}%` }} />
        ))}
        <fieldset className="absolute inset-0 m-0 flex min-w-0 border-0 p-0" onPointerLeave={() => setActive(null)}>
          <legend className="sr-only">{noun} per day</legend>
          {days.map((day, i) => {
            // the topmost segment with something in it gets the rounded end
            const nonzero = series.filter((s) => (s.values[i] ?? 0) > 0).length;
            const rounded = series.reduce((last, s, k) => ((s.values[i] ?? 0) > 0 ? k : last), -1);
            return (
              <button
                key={day}
                ref={(el) => {
                  slots.current[i] = el;
                }}
                type="button"
                tabIndex={i === tabStop ? 0 : -1}
                aria-label={label(i)}
                onPointerEnter={() => setActive(i)}
                onFocus={() => {
                  setFocused(i);
                  setActive(i);
                }}
                onBlur={() => setActive((a) => (a === i ? null : a))}
                onKeyDown={(e) => onKey(e, i)}
                className={cn(
                  'group relative flex h-full min-w-0 flex-1 items-end justify-center rounded-md px-px outline-offset-0 transition-colors',
                  active === i && 'bg-accent',
                  'focus-visible:bg-accent focus-visible:-outline-offset-2',
                )}
              >
                <span className="flex w-full max-w-6 flex-col-reverse gap-[2px]" aria-hidden="true">
                  {series.map((s, k) => {
                    const v = s.values[i] ?? 0;
                    if (v <= 0) return null;
                    // the 2 px gap between stacked segments comes out of the top one, so the column never rises past its value
                    const h = (v / top) * height - (k === rounded && nonzero > 1 ? 2 : 0);
                    return (
                      <span
                        key={s.label}
                        className={cn('block w-full', k === rounded && 'rounded-t-[4px]')}
                        style={{ height: `${Math.max(2, h)}px`, background: s.color }}
                      />
                    );
                  })}
                </span>
              </button>
            );
          })}
        </fieldset>
        {tip !== null && (
          <div
            role="status"
            className={cn(
              'pointer-events-none absolute z-10 w-max min-w-32 max-w-56 rounded-lg border bg-popover px-3 py-2 text-xs text-popover-foreground shadow-pop',
              align === 'center' ? '-translate-x-1/2' : align === 'end' ? '-translate-x-full' : '',
            )}
            style={{ left: `${((tip + 0.5) / n) * 100}%`, bottom: `calc(${Math.min(100, ((totals[tip] ?? 0) / top) * 100)}% + 10px)` }}
          >
            <p className="text-muted-foreground">{longDate(days[tip] ?? '')}</p>
            <p className="mt-0.5 text-sm font-semibold tabular-nums">
              {full(totals[tip] ?? 0)} <span className="text-xs font-normal text-muted-foreground">{noun}</span>
            </p>
            {stacked && (
              <ul className="mt-1 space-y-0.5">
                {series.map((s) => (
                  <li key={s.label} className="flex items-center gap-2">
                    <Key color={s.color} line />
                    <span className="flex-1 text-muted-foreground">{s.label}</span>
                    <span className="font-medium tabular-nums">{full(s.values[tip] ?? 0)}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
        <div className="absolute inset-x-0 top-full mt-1.5 flex justify-between text-[11px] text-subtle-foreground" aria-hidden="true">
          <span>{shortDate(days[0] ?? '')}</span>
          {n > 12 && <span>{shortDate(days[Math.floor(n / 2)] ?? '')}</span>}
          <span>{shortDate(days[n - 1] ?? '')}</span>
        </div>
      </div>
    </div>
  );
}

/** A trend in a few pixels: a 2 px line with a 10 % wash under it and a marker on the latest value. No axes — the number beside it says the value. */
export function Spark({ values, className, label }: { values: readonly number[]; className?: string; label: string }) {
  const max = Math.max(1, ...values);
  const n = values.length;
  if (n < 2) return <span className={cn('block', className)} aria-hidden="true" />;
  const x = (i: number) => (i / (n - 1)) * 100;
  const y = (v: number) => 100 - (v / max) * 88 - 6;
  const line = values.map((v, i) => `${x(i).toFixed(2)},${y(v).toFixed(2)}`).join(' ');
  const last = values[n - 1] ?? 0;
  return (
    <span className={cn('relative block', className)} role="img" aria-label={label}>
      <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute inset-0 size-full overflow-visible" aria-hidden="true">
        <polygon points={`0,100 ${line} 100,100`} fill="var(--brand)" opacity="0.1" />
        <polyline
          points={line}
          fill="none"
          stroke="var(--brand)"
          strokeWidth="2"
          strokeLinejoin="round"
          strokeLinecap="round"
          vectorEffect="non-scaling-stroke"
        />
      </svg>
      <span
        aria-hidden="true"
        className="absolute size-2 -translate-x-1/2 -translate-y-1/2 rounded-full bg-brand ring-2 ring-card"
        style={{ left: '100%', top: `${y(last)}%` }}
      />
    </span>
  );
}

/** Ranked horizontal bars in one hue: a name, a track with the bar, the figure. For one thing split into parts (a tool, a style, a browser). */
export function RankedBars({
  rows,
  valueLabel,
}: {
  rows: readonly { label: string; value: number; note?: string }[];
  valueLabel?: (r: { value: number; note?: string }) => string;
}) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  return (
    <ul className="space-y-2">
      {rows.map((r) => (
        <li key={r.label} className="grid grid-cols-[minmax(0,9rem)_minmax(0,1fr)_auto] items-center gap-x-3 text-xs">
          <span className="truncate text-foreground" title={r.label}>
            {r.label}
          </span>
          <span className="h-2 rounded-[4px] bg-muted" aria-hidden="true">
            <span className="block h-full rounded-[4px]" style={{ width: `${Math.max(2, (r.value / max) * 100)}%`, background: COLOR.primary }} />
          </span>
          <span className="min-w-14 text-right tabular-nums text-muted-foreground">{valueLabel ? valueLabel(r) : full(r.value)}</span>
        </li>
      ))}
    </ul>
  );
}
