import { Moon, RotateCcw, Sun } from 'lucide-react';
import { type PointerEvent, useMemo, useState } from 'react';
import { WidgetCard, WidgetEmpty } from '@/features/home/widgets/WidgetCard';
import { cn } from '@/lib/cn';
import { type ClockFormat, useSettingsStore } from '@/store/useSettingsStore';
import { useBody } from '../../frame';
import type { WidgetProps } from '../../types';
import { useNow } from '../progress/useNow';
import type { City } from './cities';
import {
  type Axis,
  axisOf,
  dayWord,
  diffLabel,
  fractionOf,
  hereOffset,
  isDaylight,
  momentAt,
  offsetAt,
  QUARTER,
  runsOf,
  ticksOf,
  timeParts,
  wall,
} from './logic';
import { meta } from './meta';

export { CitySettings as Settings } from './CitySettings';

type Config = { cities: City[]; from: number; to: number };

const FOOT = 26;
const PHASE_FILL = {
  work: 'var(--brand)',
  day: 'color-mix(in oklab, var(--foreground) 24%, transparent)',
  night: 'color-mix(in oklab, var(--foreground) 9%, transparent)',
};

function Time({ ms, zone, clock, size, className }: { ms: number; zone: string; clock: ClockFormat; size: number; className?: string }) {
  const { time, period } = timeParts(ms, zone, clock);
  return (
    <span className={cn('flex shrink-0 items-baseline justify-end gap-1 whitespace-nowrap', className)}>
      <span data-display className="tabular font-light leading-none tracking-tighter" style={{ fontSize: size }}>
        {time}
      </span>
      {period && <span className="text-[11px] font-medium text-muted-foreground">{period}</span>}
    </span>
  );
}

function Strip({ city, axis, at, config, height, knob }: { city: City; axis: Axis; at: number; config: Config; height: number; knob: boolean }) {
  const runs = useMemo(() => runsOf(city.zone, axis, config.from, config.to), [city.zone, axis, config.from, config.to]);
  return (
    <div className="relative w-full" style={{ height }} aria-hidden="true">
      {runs.map((r) => (
        <span
          key={r.from}
          className="absolute inset-y-0 rounded-[2px]"
          style={{
            // a wider break where the city's new day begins
            left: `calc(${r.from * 100}% + ${r.midnight ? 2 : r.from ? 0.5 : 0}px)`,
            right: `calc(${(1 - r.to) * 100}% + ${r.to < 1 ? 0.5 : 0}px)`,
            background: PHASE_FILL[r.phase],
          }}
        />
      ))}
      {knob && (
        <span
          className="absolute -inset-y-1 w-[3px] -translate-x-1/2 rounded-full bg-foreground ring-2 ring-card"
          style={{ left: `clamp(2px, ${fractionOf(at, axis) * 100}%, calc(100% - 2px))` }}
        />
      )}
    </div>
  );
}

export default function Widget({ config }: WidgetProps<Config>) {
  const { cities } = config;
  const body = useBody();
  // (Grind's border is a pixel thicker on every side than the frame reckons with)
  const [w, h] = [body.w - 2, body.h - 2];
  const clock = useSettingsStore((s) => s.clock);
  const now = useNow();
  // the same object all day; a new day, or another time zone on this device, is a new axis
  const { start, end } = axisOf(now);
  const axis = useMemo(() => ({ start, end }), [start, end]);
  const [picked, setPicked] = useState<number | null>(null);
  const scrub = picked !== null && picked >= axis.start && picked <= axis.end ? picked : null;
  const at = scrub ?? now;

  if (cities.length === 0) {
    return (
      <WidgetCard icon={meta.icon} title={meta.label}>
        <WidgetEmpty>Add a city in this widget’s settings.</WidgetEmpty>
      </WidgetCard>
    );
  }

  const n = cities.length;
  const wide = w >= 430 && h >= n * 34 + FOOT;
  const strips = wide || (w >= 130 && h >= n * 45 + FOOT);
  const rowH = strips ? (h - FOOT) / n : Math.max(24, h / n);
  // a low, wide box: the cities side by side
  const columns = !strips && w >= n * 118 && h >= 62;
  // room for the difference under the name; otherwise it stands beside it
  const twoLines = rowH >= (strips && !wide ? 62 : 38);
  // a narrow, tall box: name, then a big time under it
  const tower = !wide && w < 230 && rowH >= 88;
  const period = clock !== '24h' && timeParts(at, 'UTC', clock).period !== '';
  const size = Math.round(
    columns
      ? Math.min(48, h * 0.44, (w / n) * 0.23)
      : tower
        ? Math.min(44, w * 0.24, rowH * 0.36)
        : wide
          ? Math.min(44, Math.max(20, rowH * 0.42))
          : Math.min(34, w * 0.13, Math.max(14, rowH * (strips ? 0.44 : 0.5))),
  );
  const nameW = Math.min(210, Math.max(120, w * 0.24));
  const timeW = Math.ceil(size * 2.9) + (period ? 26 : 0);
  const stripH = wide ? Math.min(26, Math.max(8, rowH * 0.36)) : Math.min(16, Math.max(6, rowH * 0.14));
  const mine = hereOffset(at);

  const rows = cities.map((c) => {
    const theirs = offsetAt(c.zone, at);
    const there = wall(at, theirs);
    const days = there.day - wall(at, mine).day;
    const word = dayWord(days);
    const sun = isDaylight(there.minutes);
    const Glyph = sun ? Sun : Moon;
    const glyph = (
      <Glyph
        className={cn('size-3.5 shrink-0', sun ? 'text-brand-text' : 'text-muted-foreground')}
        fill={sun ? 'currentColor' : 'none'}
        role="img"
        aria-label={sun ? 'Day' : 'Night'}
      />
    );
    const diff = diffLabel(theirs - mine);
    const sub = (
      <span className="block truncate text-[11px] leading-4 text-muted-foreground">
        {word && <span className="font-medium text-foreground">{word} · </span>}
        {diff}
      </span>
    );
    const name = (
      <>
        <span className="flex items-center gap-1.5">
          {glyph}
          <span dir="auto" className="truncate text-[13px] font-medium leading-5">
            {c.label}
          </span>
        </span>
        {sub}
      </>
    );
    const key = `${c.zone}|${c.label}`;
    const time = <Time ms={at} zone={c.zone} clock={clock} size={size} />;
    if (columns) {
      return (
        <li key={key} className="flex min-w-0 flex-1 flex-col justify-center gap-1.5" style={{ height: h }}>
          <Time ms={at} zone={c.zone} clock={clock} size={size} className="justify-start" />
          <div className="min-w-0">{name}</div>
        </li>
      );
    }
    if (!twoLines && !strips) {
      return (
        <li key={key} className="flex items-center gap-1.5" style={{ height: rowH }}>
          {!(period && w < 150) && glyph}
          <span dir="auto" className="min-w-0 flex-1 truncate text-[13px] font-medium">
            {c.label}
          </span>
          {word && w >= 150 && (
            <span className="shrink-0 text-[11px] text-muted-foreground">{w < 210 ? `${days > 0 ? '+' : '−'}${Math.abs(days)} d` : word}</span>
          )}
          {time}
        </li>
      );
    }
    const strip = strips && <Strip city={c} axis={axis} at={at} config={config} height={stripH} knob={!wide} />;
    if (wide) {
      return (
        <li key={key} className="flex items-center gap-4" style={{ height: rowH }}>
          <div className="shrink-0" style={{ width: nameW }}>
            {name}
          </div>
          {strip}
          <div className="shrink-0" style={{ width: timeW }}>
            {time}
          </div>
        </li>
      );
    }
    return (
      <li key={key} className="flex flex-col justify-center" style={{ height: rowH, gap: tower ? 6 : Math.min(10, rowH * 0.13) }}>
        {tower ? (
          <>
            <div>{name}</div>
            <Time ms={at} zone={c.zone} clock={clock} size={size} className="justify-start" />
          </>
        ) : (
          <div className={cn('flex gap-2', twoLines ? 'items-center' : 'items-baseline')}>
            {twoLines ? (
              <div className="min-w-0 flex-1">{name}</div>
            ) : (
              <div className="flex min-w-0 flex-1 items-center gap-1.5">
                {glyph}
                <span dir="auto" className="min-w-0 truncate text-[13px] font-medium">
                  {c.label}
                </span>
                {w >= 210 && <div className="ml-0.5 min-w-0 shrink">{sub}</div>}
              </div>
            )}
            {time}
          </div>
        )}
        {strip}
      </li>
    );
  });

  const left = wide ? nameW + 16 : 0;
  const right = wide ? timeW + 16 : 0;
  const room = w - left - right;
  const here = timeParts(at, null, clock);
  const hereText = `${here.time}${here.period ? ` ${here.period}` : ''}`;
  const pillW = (hereText.length + 5) * 6.6 + (scrub === null ? 8 : 26);
  const x = fractionOf(at, axis) * room;
  const pillX = Math.min(Math.max(0, x - pillW / 2), room - pillW);
  const point = (e: PointerEvent<HTMLElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    if (box.width) setPicked(momentAt((e.clientX - box.left) / box.width, axis));
  };

  return (
    <WidgetCard icon={meta.icon} title={meta.label}>
      <div className={cn('relative', strips && 'h-full')}>
        <ul aria-label="Cities" className={cn(columns && 'flex gap-4')}>
          {rows}
        </ul>
        {strips && (
          <>
            <div
              role="slider"
              tabIndex={0}
              aria-label="Time here"
              aria-valuemin={0}
              aria-valuemax={(axis.end - axis.start) / 60_000}
              aria-valuenow={Math.round((at - axis.start) / 60_000)}
              aria-valuetext={`${hereText} here. ${cities
                .map(
                  (c) =>
                    `${c.label} ${Object.values(timeParts(at, c.zone, clock))
                      .join(' ')
                      .trim()}`,
                )
                .join(', ')}`}
              className="absolute top-0 cursor-ew-resize touch-pan-y select-none rounded-md"
              style={{ left, right, bottom: FOOT }}
              onPointerDown={(e) => {
                if (e.button !== 0) return;
                e.currentTarget.setPointerCapture?.(e.pointerId);
                point(e);
              }}
              // (only a drag that began here, not one that passes over)
              onPointerMove={(e) => e.currentTarget.hasPointerCapture?.(e.pointerId) && point(e)}
              onDoubleClick={() => setPicked(null)}
              onKeyDown={(e) => {
                const step = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1, PageUp: 4, PageDown: -4 }[e.key];
                const quarters = (at - axis.start) / QUARTER;
                // from between two quarter hours, the first step goes to the nearer end of this one
                if (step)
                  setPicked(Math.min(axis.end, Math.max(axis.start, ((step > 0 ? Math.floor(quarters) : Math.ceil(quarters)) + step) * QUARTER + axis.start)));
                else if (e.key === 'Home') setPicked(axis.start);
                else if (e.key === 'End') setPicked(axis.end);
                else if (e.key === 'Escape' && scrub !== null) setPicked(null);
                else return;
                e.preventDefault();
                e.stopPropagation();
              }}
            >
              {wide && <span className="absolute inset-y-0 w-0.5 -translate-x-1/2 rounded-full bg-foreground" style={{ left: x }} />}
            </div>
            <div className="absolute bottom-0 h-6" style={{ left, right }}>
              {ticksOf(axis, room, { from: pillX, to: pillX + pillW }).map((t) => (
                <span
                  key={t.hour}
                  aria-hidden="true"
                  className={cn('tabular absolute top-1 text-[11px] leading-4 text-muted-foreground', t.hour > 0 && '-translate-x-1/2')}
                  style={{ left: `${t.at * 100}%` }}
                >
                  {String(t.hour).padStart(2, '0')}
                </span>
              ))}
              <button
                type="button"
                disabled={scrub === null}
                aria-label={scrub === null ? `${hereText} here, now` : `${hereText} here. Back to now`}
                onClick={() => setPicked(null)}
                className={cn(
                  'tabular absolute top-0 flex h-6 items-center justify-center gap-1 whitespace-nowrap rounded-md text-[11px] font-semibold',
                  scrub === null ? 'text-foreground' : 'bg-foreground text-background',
                )}
                style={{ left: pillX, width: pillW }}
              >
                {hereText} here
                {scrub !== null && <RotateCcw className="size-3" aria-hidden="true" />}
              </button>
            </div>
            {wide && (
              <span className="absolute bottom-0 left-0 flex h-6 items-center gap-1.5 text-[11px] text-muted-foreground">
                <span className="size-2 rounded-[2px] bg-brand" aria-hidden="true" />
                Working hours
              </span>
            )}
          </>
        )}
      </div>
    </WidgetCard>
  );
}
