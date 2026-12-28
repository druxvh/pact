import { useId, useMemo, useState } from 'react';
import { useMotionOff } from '@/components/omnibox/useMotionOff';
import { WidgetCard } from '@/features/home/widgets/WidgetCard';
import { cn } from '@/lib/cn';
import { useAppearanceStore } from '@/store/useAppearanceStore';
import { useBody } from '../../frame';
import type { WidgetProps } from '../../types';
import { dotAt, dotGrid, type Layout, type Progress, percent, progressOf, SPAN_LABEL, SPANS, type Span } from './logic';
import { meta } from './meta';
import { useNow } from './useNow';

type Config = { span: Span; monday: boolean };

const AHEAD = 'color-mix(in oklab, var(--foreground) 14%, transparent)';
const GONE = 'color-mix(in oklab, var(--foreground) 60%, transparent)';

const write = (d: Date, opts: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat(undefined, opts).format(d);

function titleOf(p: Progress): string {
  const now = p.unitStart(p.index);
  if (p.span === 'year') return String(now.getFullYear());
  if (p.span === 'month') return write(now, { month: 'long' });
  if (p.span === 'week') return 'This week';
  return write(now, { weekday: 'long' });
}
function unitName(p: Progress, i: number): string {
  const d = p.unitStart(i);
  return p.span === 'week' ? write(d, { weekday: 'narrow' }) : String(p.span === 'day' ? d.getHours() : d.getDate());
}
/** The dot under the pointer, in words. */
function unitTitle(p: Progress, i: number): string {
  const d = p.unitStart(i);
  return p.span === 'day' ? write(d, { hour: 'numeric', minute: '2-digit' }) : write(d, { weekday: 'short', day: 'numeric', month: 'short' });
}
function unitNote(p: Progress, i: number): string {
  const n = i - p.index;
  const unit = p.span === 'day' ? 'hour' : 'day';
  if (n === 0) return p.span === 'day' ? 'This hour' : 'Today';
  const text = `${Math.abs(n)} ${unit}${Math.abs(n) === 1 ? '' : 's'}`;
  return n > 0 ? `In ${text}` : `${text} ago`;
}

function Big({ fraction, size, digits = 0 }: { fraction: number; size: number; digits?: 0 | 1 }) {
  // Dot Matrix' letters are a 5 × 7 grid: its point looks like a comma and a small % like an ×
  const dots = useAppearanceStore((s) => s.style === 'dotmatrix');
  const sign = <span style={{ fontSize: Math.max(12, size * (dots ? 0.36 : 0.5)), marginLeft: '0.08em' }}>%</span>;
  return (
    <span className="whitespace-nowrap font-light leading-none">
      <span data-display className="tabular font-light leading-none tracking-tighter" style={{ fontSize: size }}>
        {percent(fraction, dots ? 0 : digits)}
        {!dots && sign}
      </span>
      {dots && sign}
    </span>
  );
}

function Dots({ p, w, h, onPoint }: { p: Progress; w: number; h: number; onPoint: (i: number | null) => void }) {
  const still = useMotionOff();
  const square = useAppearanceStore((s) => s.style === 'grind');
  const g = useMemo(() => dotGrid(p.units, w, h), [p.units, w, h]);
  const { ahead, gone } = useMemo(() => paths(g, p.units, p.index, square), [g, p.units, p.index, square]);
  const r = g.dot / 2;
  const [cx, cy] = [r + (p.index % g.cols) * g.dx, r + Math.floor(p.index / g.cols) * g.dy];
  const named = g.dot >= 24;
  const clip = useId();
  const height = (g.rows - 1) * g.dy + g.dot;
  const width = (g.cols - 1) * g.dx + g.dot;
  // (a name cut in two inks can only be read when it is large)
  const fill = g.dot >= 38 ? g.dot * p.within : g.dot;
  const round = square ? 0 : r;
  return (
    <svg
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      role="img"
      aria-label={`${p.index} of ${p.units} ${p.span === 'day' ? 'hours' : 'days'} gone`}
      className="block overflow-visible"
      onPointerMove={(e) => {
        const box = e.currentTarget.getBoundingClientRect();
        const k = box.width ? width / box.width : 1; // (the item may be zoomed)
        onPoint(dotAt(g, p.units, (e.clientX - box.left) * k, (e.clientY - box.top) * k));
      }}
      onPointerLeave={() => onPoint(null)}
    >
      <rect width={width} height={height} fill="transparent" />
      <path d={ahead} fill={AHEAD} />
      <path d={gone} fill={GONE} />
      {!still && !named && (
        <rect
          x={cx - r}
          y={cy - r}
          width={g.dot}
          height={g.dot}
          rx={round}
          fill="var(--brand)"
          className="pointer-events-none origin-center animate-ping [animation-duration:2.6s] [transform-box:fill-box]"
          opacity={0.5}
        />
      )}
      {/* a large dot fills up as its day goes by */}
      <rect
        x={cx - r}
        y={cy - r}
        width={g.dot}
        height={g.dot}
        rx={round}
        fill={named ? 'color-mix(in oklab, var(--brand) 30%, var(--card))' : 'var(--brand)'}
      />
      {named && (
        <rect x={cx - r} y={cy - r} width={g.dot} height={g.dot} rx={round} fill="var(--brand)" style={{ clipPath: `inset(${g.dot - fill}px 0 0 0)` }} />
      )}
      {named && !still && (
        <rect
          x={cx - r - 2}
          y={cy - r - 2}
          width={g.dot + 4}
          height={g.dot + 4}
          rx={square ? 0 : r + 2}
          fill="none"
          stroke="var(--brand)"
          strokeWidth={1.5}
          className="animate-pulse [animation-duration:2.6s]"
        />
      )}
      {named &&
        Array.from({ length: p.units }, (_, i) => {
          const name = (fillWith: string) => (
            <text
              x={r + (i % g.cols) * g.dx}
              y={r + Math.floor(i / g.cols) * g.dy}
              dy="0.36em"
              textAnchor="middle"
              fontSize={Math.max(11, Math.min(18, g.dot * 0.36))}
              fontWeight={i === p.index ? 600 : 500}
              fill={fillWith}
            >
              {unitName(p, i)}
            </text>
          );
          return (
            // biome-ignore lint/suspicious/noArrayIndexKey: the dots are their places
            <g key={i} className="pointer-events-none">
              {name(i < p.index ? 'var(--card)' : 'var(--foreground)')}
              {/* the part of the name that the filling has reached changes ink */}
              {i === p.index && <g clipPath={`url(#${clip})`}>{name('var(--brand-foreground)')}</g>}
            </g>
          );
        })}
      {named && (
        <clipPath id={clip}>
          <rect x={cx - r} y={cy + r - fill} width={g.dot} height={fill} />
        </clipPath>
      )}
    </svg>
  );
}

/** Two shapes for up to 366 dots, rather than 366 elements. */
function paths(g: Layout, n: number, index: number, square: boolean): { gone: string; ahead: string } {
  const r = g.dot / 2;
  const f = (v: number) => v.toFixed(2);
  let gone = '';
  let ahead = '';
  for (let i = 0; i < n; i++) {
    if (i === index) continue;
    const x = (i % g.cols) * g.dx;
    const y = Math.floor(i / g.cols) * g.dy;
    const d = square
      ? `M${f(x)} ${f(y)}h${f(g.dot)}v${f(g.dot)}h${f(-g.dot)}z`
      : `M${f(x)} ${f(y + r)}a${f(r)} ${f(r)} 0 1 1 ${f(g.dot)} 0a${f(r)} ${f(r)} 0 1 1 ${f(-g.dot)} 0z`;
    if (i < index) gone += d;
    else ahead += d;
  }
  return { gone, ahead };
}

function Bar({ fraction, height, on = true }: { fraction: number; height: number; on?: boolean }) {
  return (
    <span aria-hidden="true" className="block w-full overflow-hidden rounded-full" style={{ height, background: AHEAD }}>
      <span className="block h-full rounded-full" style={{ width: `${fraction * 100}%`, background: on ? 'var(--brand)' : GONE }} />
    </span>
  );
}

export default function Widget({ config, setConfig }: WidgetProps<Config>) {
  const body = useBody();
  // (Grind's border is a pixel thicker on every side than the frame reckons with)
  const [w, h] = [body.w - 2, body.h - 2];
  const now = useNow();
  const p = progressOf(config.span, now, config.monday);
  const [point, setPoint] = useState<number | null>(null);
  const over = point !== null && point < p.units ? point : null;
  const title = over === null ? titleOf(p) : unitTitle(p, over);
  const note = over === null ? p.left : unitNote(p, over);
  const whole = percent(p.fraction);
  const spoken = `${titleOf(p)}: ${whole}% gone. ${p.left}.`;
  const frame = (children: React.ReactNode) => (
    <WidgetCard icon={meta.icon} title={meta.label}>
      {children}
    </WidgetCard>
  );

  const narrow = w < 170;
  if (h < 74 || (narrow && h < 230)) {
    const words = h - w >= 40;
    const ring = Math.min(w, words ? h - 40 : h, 200);
    if (ring >= 84) {
      const stroke = Math.max(6, ring * 0.075);
      const r = (ring - stroke) / 2;
      const c = 2 * Math.PI * r;
      return frame(
        <div className="flex h-full flex-col items-center justify-center gap-1.5">
          <div role="img" aria-label={spoken} className="relative grid place-items-center" style={{ width: ring, height: ring }}>
            <svg width={ring} height={ring} className="absolute inset-0 -rotate-90" aria-hidden="true">
              <circle cx={ring / 2} cy={ring / 2} r={r} fill="none" stroke={AHEAD} strokeWidth={stroke} />
              <circle
                cx={ring / 2}
                cy={ring / 2}
                r={r}
                fill="none"
                stroke="var(--brand)"
                strokeWidth={stroke}
                strokeLinecap="butt"
                strokeDasharray={`${c * p.fraction} ${c}`}
              />
            </svg>
            <Big fraction={p.fraction} size={ring * 0.31} />
          </div>
          {words && (
            <p className="w-full truncate text-center text-xs leading-4">
              <span className="block truncate font-semibold">{titleOf(p)}</span>
              <span className="block truncate text-muted-foreground">{p.left}</span>
            </p>
          )}
        </div>,
      );
    }
    const under = h >= 62;
    const size = Math.min(48, under ? h - 34 : h * 0.62, w * 0.3);
    return frame(
      <div role="img" aria-label={spoken} className="flex h-full flex-col justify-center gap-1.5">
        <span className="flex items-end justify-between gap-2">
          <Big fraction={p.fraction} size={size} />
          <span className="min-w-0 text-right text-[11px] leading-[14px]">
            <span className="block truncate font-semibold">{titleOf(p)}</span>
            {!under && w >= 130 && <span className="block truncate text-muted-foreground">{p.left}</span>}
          </span>
        </span>
        <Bar fraction={p.fraction} height={6} />
        {under && <span className="block truncate text-[11px] leading-[14px] text-muted-foreground">{p.left}</span>}
      </div>,
    );
  }

  const digits = w >= 210 ? 1 : 0;
  const side = h < 130 && w >= 300;
  const switcher = !side && w >= 250 && h >= 170 ? 44 : 0;
  const big = side ? Math.min(h * 0.46, 56) : narrow ? w * 0.36 : Math.min(92, w * 0.17, h * 0.27);
  const words = (
    <div className={cn('min-w-0 leading-5', !side && !narrow && 'text-right')}>
      <p className="truncate text-sm font-semibold tracking-tight">{title}</p>
      <p className="truncate text-xs text-muted-foreground">{note}</p>
    </div>
  );
  if (side) {
    const left = Math.max(120, big * 2.9);
    return frame(
      <div className="flex h-full items-center gap-5">
        <div className="shrink-0 space-y-1.5" style={{ width: left }}>
          <Big fraction={p.fraction} digits={1} size={big} />
          {words}
        </div>
        <Dots p={p} w={w - left - 20} h={h} onPoint={setPoint} />
      </div>,
    );
  }
  const head = narrow ? big + 58 : Math.max(big, 40) + 14;
  return frame(
    <div className="flex h-full flex-col">
      <div className={cn('flex shrink-0', narrow ? 'flex-col gap-1' : 'items-start justify-between gap-3')} style={{ height: head }}>
        <Big fraction={p.fraction} digits={digits} size={big} />
        {words}
      </div>
      <div className="flex min-h-0 flex-1 flex-col justify-center">
        <Dots p={p} w={w} h={h - head - switcher} onPoint={setPoint} />
      </div>
      {switcher > 0 && (
        <div className="flex shrink-0 items-end gap-3" style={{ height: switcher }}>
          {SPANS.map((s) => {
            const q = progressOf(s, now, config.monday);
            const on = s === config.span;
            return (
              <button
                key={s}
                type="button"
                aria-pressed={on}
                aria-label={`${SPAN_LABEL[s]}, ${percent(q.fraction)}%`}
                onClick={() => {
                  setPoint(null);
                  setConfig({ span: s });
                }}
                className="group flex min-w-0 flex-1 flex-col justify-end gap-1.5 rounded-sm pt-2 text-left text-[11px] leading-4"
              >
                <span className="flex justify-between gap-1">
                  <span className={cn('truncate font-medium transition-colors', on ? 'text-foreground' : 'text-muted-foreground group-hover:text-foreground')}>
                    {SPAN_LABEL[s]}
                  </span>
                  {w >= 300 && <span className="tabular text-muted-foreground">{percent(q.fraction)}%</span>}
                </span>
                <Bar fraction={q.fraction} height={4} on={on} />
              </button>
            );
          })}
        </div>
      )}
    </div>,
  );
}
